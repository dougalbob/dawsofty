import { formatArchiveSize, listProducts } from './catalog.js';

export function listUnmatchedMetadata(db) {
  const rows = db.prepare(`
    SELECT products.*, COALESCE(NULLIF(developers.name, ''), products.developer_name, '') AS maker
    FROM products
    LEFT JOIN developers ON developers.id = products.developer_id
    WHERE products.active = 0
      AND products.metadata_reassigned_to IS NULL
      AND (
        products.description <> '' OR products.instructions <> '' OR products.software_date <> '' OR
        products.developer_id IS NOT NULL OR products.developer_name <> '' OR
        products.developer_website <> '' OR products.product_website <> '' OR products.release_group_id IS NOT NULL OR
        products.release_group_name <> '' OR products.current_value_gbp IS NOT NULL OR
        products.image_path <> '' OR products.related_urls_json <> '[]' OR
        EXISTS (SELECT 1 FROM product_tags WHERE product_tags.product_id = products.id)
      )
    ORDER BY products.name COLLATE NOCASE, products.relative_path COLLATE NOCASE
  `).all();

  const tagRows = db.prepare(`
    SELECT product_tags.product_id, tags.id, tags.name
    FROM product_tags
    JOIN tags ON tags.id = product_tags.tag_id
    ORDER BY tags.name COLLATE NOCASE
  `).all();
  const tagsByProduct = new Map();
  for (const tag of tagRows) {
    if (!tagsByProduct.has(tag.product_id)) tagsByProduct.set(tag.product_id, []);
    tagsByProduct.get(tag.product_id).push({ id: tag.id, name: tag.name });
  }

  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    relativePath: row.relative_path,
    categoryPath: JSON.parse(row.category_path_json),
    files: JSON.parse(row.files_json),
    archiveSizeBytes: row.archive_size_bytes,
    size: formatArchiveSize(row.archive_size_bytes),
    description: row.description,
    instructions: row.instructions,
    softwareDate: row.software_date,
    developer: row.maker,
    developerWebsite: row.developer_website,
    productWebsite: row.product_website,
    releaseGroup: row.release_group_name,
    currentValueGbp: row.current_value_gbp,
    relatedUrls: JSON.parse(row.related_urls_json),
    tags: tagsByProduct.get(row.id) || [],
    hasImage: Boolean(row.image_path),
    updatedAt: row.updated_at
  }));
}

export class ReassignmentError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'ReassignmentError';
    this.status = status;
  }
}

export function reassignMetadata(db, unmatchedId, activeProductId) {
  if (!activeProductId || unmatchedId === activeProductId) {
    throw new ReassignmentError('Choose a different active product.', 400);
  }

  const source = db.prepare(`
    SELECT * FROM products WHERE id = ? AND active = 0 AND metadata_reassigned_to IS NULL
  `).get(unmatchedId);
  if (!source) throw new ReassignmentError('Unmatched record not found.', 404);

  const target = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1').get(activeProductId);
  if (!target) throw new ReassignmentError('Active product not found.', 404);

  const targetSupportCount = db.prepare('SELECT COUNT(*) AS n FROM product_support_files WHERE product_id = ?').get(activeProductId).n;
  const targetTagCount = db.prepare('SELECT COUNT(*) AS n FROM product_tags WHERE product_id = ?').get(activeProductId).n;
  const targetHasMetadata = Boolean(
    target.description || target.instructions || target.software_date || target.developer_id ||
      target.developer_name || target.developer_website || target.product_website || target.release_group_id ||
      target.release_group_name || target.current_value_gbp !== null || target.image_path ||
      target.tested_install || target.version_checked_on ||
      targetSupportCount > 0 || targetTagCount > 0 ||
      (target.related_urls_json && target.related_urls_json !== '[]')
  );
  if (targetHasMetadata) {
    throw new ReassignmentError('The selected product already has metadata. Clear or review it before reassignment.', 409);
  }

  const now = new Date().toISOString();
  const transfer = db.transaction(() => {
    db.prepare(`
      UPDATE products SET
        description = ?, instructions = ?, software_date = ?, developer_id = ?,
        developer_name = ?, developer_website = ?, product_website = ?, release_group_id = ?, release_group_name = ?,
        current_value_gbp = ?, image_path = ?, related_urls_json = ?, tested_install = ?, version_checked_on = ?, updated_at = ?
      WHERE id = ? AND active = 1
    `).run(
      source.description,
      source.instructions,
      source.software_date,
      source.developer_id,
      source.developer_name,
      source.developer_website,
      source.product_website,
      source.release_group_id,
      source.release_group_name,
      source.current_value_gbp,
      source.image_path,
      source.related_urls_json,
      source.tested_install,
      source.version_checked_on,
      now,
      activeProductId
    );
    db.prepare('UPDATE product_support_files SET product_id = ? WHERE product_id = ?').run(activeProductId, unmatchedId);
    db.prepare('UPDATE product_tags SET product_id = ? WHERE product_id = ?').run(activeProductId, unmatchedId);
    db.prepare('UPDATE wishes SET available_product_id = ? WHERE available_product_id = ?').run(activeProductId, unmatchedId);
    db.prepare('UPDATE products SET metadata_reassigned_to = ?, updated_at = ? WHERE id = ?')
      .run(activeProductId, now, unmatchedId);
  });
  transfer();

  return listProducts(db).find((product) => product.id === activeProductId);
}
