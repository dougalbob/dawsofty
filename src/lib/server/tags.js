import { randomUUID } from 'node:crypto';
import { MAX_TAGS_PER_PRODUCT, MetadataValidationError, normalizeTagName, normalizeTagNames } from './product-metadata.js';

export function normalizeTagInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new MetadataValidationError('Tag details must be an object.');
  }
  return { name: normalizeTagName(input.name, 'Tag name') };
}

export function listTags(db, { search = '' } = {}) {
  const needle = typeof search === 'string' ? search.trim() : '';
  if (needle) {
    return db.prepare(`
      SELECT tags.id, tags.name, tags.created_at AS createdAt, tags.updated_at AS updatedAt,
        COUNT(products.id) AS productCount
      FROM tags
      LEFT JOIN product_tags ON product_tags.tag_id = tags.id
      LEFT JOIN products ON products.id = product_tags.product_id AND products.active = 1
      WHERE tags.name LIKE ? ESCAPE '\\'
      GROUP BY tags.id
      ORDER BY tags.name COLLATE NOCASE
    `).all(`%${needle.replace(/[\\%_]/g, (char) => `\\${char}`)}%`);
  }
  return db.prepare(`
    SELECT tags.id, tags.name, tags.created_at AS createdAt, tags.updated_at AS updatedAt,
      COUNT(products.id) AS productCount
    FROM tags
    LEFT JOIN product_tags ON product_tags.tag_id = tags.id
    LEFT JOIN products ON products.id = product_tags.product_id AND products.active = 1
    GROUP BY tags.id
    ORDER BY tags.name COLLATE NOCASE
  `).all();
}

export function searchTags(db, query, limit = 10) {
  const needle = typeof query === 'string' ? query.trim() : '';
  if (!needle) return listTags(db).slice(0, limit);
  return listTags(db, { search: needle }).slice(0, limit);
}

export function ensureTag(db, name) {
  const normalized = normalizeTagName(name, 'Tag');
  const existing = db.prepare('SELECT id FROM tags WHERE name = ? COLLATE NOCASE').get(normalized);
  if (existing) return existing.id;
  const now = new Date().toISOString();
  const id = randomUUID();
  db.prepare('INSERT INTO tags (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(id, normalized, now, now);
  return id;
}

export function createTag(db, input) {
  const { name } = normalizeTagInput(input);
  const now = new Date().toISOString();
  const id = randomUUID();
  try {
    db.prepare('INSERT INTO tags (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(id, name, now, now);
  } catch (error) {
    if (String(error?.code).startsWith('SQLITE_CONSTRAINT')) {
      const conflict = new Error('A tag with that name already exists.');
      conflict.code = 'TAG_CONFLICT';
      throw conflict;
    }
    throw error;
  }
  return { id, name, createdAt: now, updatedAt: now, productCount: 0 };
}

export function updateTag(db, id, input) {
  const { name } = normalizeTagInput(input);
  const now = new Date().toISOString();
  try {
    const result = db.prepare('UPDATE tags SET name = ?, updated_at = ? WHERE id = ?')
      .run(name, now, id);
    if (result.changes === 0) return null;
  } catch (error) {
    if (String(error?.code).startsWith('SQLITE_CONSTRAINT')) {
      const conflict = new Error('A tag with that name already exists.');
      conflict.code = 'TAG_CONFLICT';
      throw conflict;
    }
    throw error;
  }
  const row = db.prepare(`
    SELECT tags.id, tags.name, tags.created_at AS createdAt, tags.updated_at AS updatedAt,
      COUNT(products.id) AS productCount
    FROM tags
    LEFT JOIN product_tags ON product_tags.tag_id = tags.id
    LEFT JOIN products ON products.id = product_tags.product_id AND products.active = 1
    WHERE tags.id = ?
    GROUP BY tags.id
  `).get(id);
  return row;
}

export function deleteTag(db, id) {
  return db.prepare('DELETE FROM tags WHERE id = ?').run(id).changes > 0;
}

export function getProductTags(db, productId) {
  return db.prepare(`
    SELECT tags.id, tags.name
    FROM product_tags
    JOIN tags ON tags.id = product_tags.tag_id
    WHERE product_tags.product_id = ?
    ORDER BY tags.name COLLATE NOCASE
  `).all(productId);
}

export function setProductTags(db, productId, tagNames) {
  const normalized = normalizeTagNames(tagNames);
  const replace = db.transaction(() => {
    db.prepare('DELETE FROM product_tags WHERE product_id = ?').run(productId);
    const insert = db.prepare('INSERT OR IGNORE INTO product_tags (product_id, tag_id) VALUES (?, ?)');
    for (const name of normalized) {
      const tagId = ensureTag(db, name);
      insert.run(productId, tagId);
    }
  });
  replace();
  return getProductTags(db, productId);
}

export const MAX_BULK_PRODUCTS = 500;

export function bulkApplyProductTags(db, productIds, { add = [], remove = [] } = {}) {
  if (!Array.isArray(productIds) || productIds.length === 0) {
    throw new MetadataValidationError('Choose at least one product.');
  }
  if (productIds.length > MAX_BULK_PRODUCTS) {
    throw new MetadataValidationError(`Select ${MAX_BULK_PRODUCTS} products or fewer at a time.`);
  }
  const addNames = normalizeTagNames(add);
  const removeNames = normalizeTagNames(remove);
  if (!addNames.length && !removeNames.length) {
    throw new MetadataValidationError('Choose at least one tag to add or remove.');
  }
  const removeKeys = new Set(removeNames.map((name) => name.toLowerCase()));
  const findExistingTag = db.prepare('SELECT id FROM tags WHERE name = ? COLLATE NOCASE');
  const created = addNames.filter((name) => !findExistingTag.get(name));

  const apply = db.transaction(() => {
    let updated = 0;
    let unchanged = 0;
    const missing = [];
    for (const productId of productIds) {
      const product = db.prepare('SELECT id, name FROM products WHERE id = ? AND active = 1').get(productId);
      if (!product) {
        missing.push(productId);
        continue;
      }
      const current = getProductTags(db, product.id).map((tag) => tag.name);
      const next = current.filter((name) => !removeKeys.has(name.toLowerCase()));
      for (const name of addNames) {
        if (!next.some((existing) => existing.toLowerCase() === name.toLowerCase())) next.push(name);
      }
      if (next.length === current.length && next.every((name) => current.includes(name))) {
        unchanged += 1;
        continue;
      }
      if (next.length > MAX_TAGS_PER_PRODUCT) {
        throw new MetadataValidationError(`${product.name} would have more than ${MAX_TAGS_PER_PRODUCT} tags.`);
      }
      setProductTags(db, product.id, next);
      updated += 1;
    }
    return { updated, unchanged, missing, created };
  });
  return apply();
}
