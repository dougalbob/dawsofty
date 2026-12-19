import { randomUUID } from 'node:crypto';

export class MetadataValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'MetadataValidationError';
    this.status = 400;
  }
}

function readText(value, field, maxLength) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new MetadataValidationError(`${field} must be text.`);
  if (value.length > maxLength) throw new MetadataValidationError(`${field} is too long.`);
  return value.trim();
}

export function validateWebUrl(value, field) {
  const raw = readText(value, field, 2048);
  if (!raw) return '';
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new MetadataValidationError(`${field} must be a valid URL.`);
  }
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) {
    throw new MetadataValidationError(`${field} must use HTTP or HTTPS without embedded credentials.`);
  }
  return url.toString();
}

export function normalizeProductMetadata(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new MetadataValidationError('Product metadata must be an object.');
  }
  const links = input.relatedUrls ?? input.links ?? [];
  if (!Array.isArray(links) || links.length > 20) {
    throw new MetadataValidationError('Related URLs must be a list of at most 20 links.');
  }

  const imageAction = input.imageAction ?? 'keep';
  if (!['keep', 'replace', 'remove'].includes(imageAction)) {
    throw new MetadataValidationError('Image action must be keep, replace, or remove.');
  }

  return {
    description: readText(input.description, 'Description', 12000),
    instructions: readText(input.instructions, 'Installation instructions', 12000),
    softwareDate: readText(input.softwareDate ?? input.date, 'Software date/version', 120),
    developerName: readText(input.developerName ?? input.maker, 'Developer', 160),
    developerWebsite: validateWebUrl(input.developerWebsite ?? input.website, 'Developer website'),
    relatedUrls: links.map((url, index) => validateWebUrl(url, `Related URL ${index + 1}`)),
    imageAction
  };
}

export function normalizeDeveloperInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new MetadataValidationError('Developer details must be an object.');
  }
  const name = readText(input.name, 'Developer name', 160);
  if (!name) throw new MetadataValidationError('Developer name is required.');
  return {
    name,
    website: validateWebUrl(input.website, 'Developer website')
  };
}

export function ensureDeveloper(db, name, website) {
  if (!name) return null;
  const existing = db.prepare('SELECT id FROM developers WHERE name = ? COLLATE NOCASE').get(name);
  const now = new Date().toISOString();
  if (existing) {
    db.prepare('UPDATE developers SET website = ?, updated_at = ? WHERE id = ?').run(website, now, existing.id);
    return existing.id;
  }
  const id = randomUUID();
  db.prepare('INSERT INTO developers (id, name, website, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
    .run(id, name, website, now, now);
  return id;
}

export function createDeveloper(db, details) {
  const normalized = normalizeDeveloperInput(details);
  const now = new Date().toISOString();
  const id = randomUUID();
  try {
    db.prepare('INSERT INTO developers (id, name, website, created_at, updated_at) VALUES (?, ?, ?, ?, ?)')
      .run(id, normalized.name, normalized.website, now, now);
  } catch (error) {
    if (String(error?.code).startsWith('SQLITE_CONSTRAINT')) {
      const conflict = new Error('A developer with that name already exists.');
      conflict.code = 'DEVELOPER_CONFLICT';
      throw conflict;
    }
    throw error;
  }
  return { id, ...normalized, createdAt: now, updatedAt: now };
}

export function updateDeveloper(db, id, details) {
  const normalized = normalizeDeveloperInput(details);
  const now = new Date().toISOString();
  try {
    const result = db.prepare('UPDATE developers SET name = ?, website = ?, updated_at = ? WHERE id = ?')
      .run(normalized.name, normalized.website, now, id);
    if (result.changes === 0) return null;
  } catch (error) {
    if (String(error?.code).startsWith('SQLITE_CONSTRAINT')) {
      const conflict = new Error('A developer with that name already exists.');
      conflict.code = 'DEVELOPER_CONFLICT';
      throw conflict;
    }
    throw error;
  }
  return db.prepare('SELECT id, name, website, created_at AS createdAt, updated_at AS updatedAt FROM developers WHERE id = ?').get(id);
}

export function deleteDeveloper(db, id) {
  return db.prepare('DELETE FROM developers WHERE id = ?').run(id).changes > 0;
}
