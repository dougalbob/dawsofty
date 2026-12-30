import { randomUUID } from 'node:crypto';
import { MAX_INSTRUCTION_LENGTH } from '../instructions.js';
import { isIsoDate } from '../version-check.js';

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

function readBoolean(value, field) {
  if (value === undefined || value === null) return false;
  if (typeof value !== 'boolean') throw new MetadataValidationError(`${field} must be true or false.`);
  return value;
}

function readIsoDate(value, field) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new MetadataValidationError(`${field} must be a valid date.`);
  const trimmed = value.trim();
  if (!trimmed) return '';
  if (!isIsoDate(trimmed)) throw new MetadataValidationError(`${field} must be a valid date.`);
  return trimmed;
}

export const MAX_TAG_NAME_LENGTH = 40;
export const MAX_TAGS_PER_PRODUCT = 20;

export function normalizeTagName(value, field = 'Tag') {
  if (typeof value !== 'string') throw new MetadataValidationError(`${field} must be text.`);
  const name = value.trim().replace(/\s+/g, ' ');
  if (!name) throw new MetadataValidationError(`${field} is required.`);
  if (name.length > MAX_TAG_NAME_LENGTH) throw new MetadataValidationError(`${field} is too long.`);
  return name;
}

export function normalizeTagNames(value) {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new MetadataValidationError('Tags must be a list of tag names.');
  if (value.length > MAX_TAGS_PER_PRODUCT) {
    throw new MetadataValidationError(`A product can have at most ${MAX_TAGS_PER_PRODUCT} tags.`);
  }
  const seen = new Set();
  const names = [];
  for (const entry of value) {
    const name = normalizeTagName(entry);
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    names.push(name);
  }
  return names;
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

  const rawValue = input.currentValueGbp;
  let currentValueGbp = null;
  if (rawValue !== undefined && rawValue !== null) {
    if (typeof rawValue !== 'number' && typeof rawValue !== 'string') {
      throw new MetadataValidationError('Current value must be a non-negative GBP amount.');
    }
    const normalizedValue = typeof rawValue === 'string' ? rawValue.trim() : rawValue;
    if (normalizedValue !== '') {
      currentValueGbp = typeof normalizedValue === 'number' ? normalizedValue : Number(normalizedValue);
      if (!Number.isFinite(currentValueGbp) || currentValueGbp < 0 || currentValueGbp > 1_000_000_000) {
        throw new MetadataValidationError('Current value must be a non-negative GBP amount.');
      }
      currentValueGbp = Math.round(currentValueGbp * 100) / 100;
    }
  }

  return {
    description: readText(input.description, 'Description', 12000),
    instructions: readText(input.instructions, 'Installation instructions', MAX_INSTRUCTION_LENGTH),
    // Version date: a calendar date stored as ISO YYYY-MM-DD ('' when unset), so it sorts chronologically.
    softwareDate: readIsoDate(input.softwareDate ?? input.date, 'Version date'),
    developerName: readText(input.developerName ?? input.maker, 'Developer', 160),
    releaseGroupName: readText(input.releaseGroupName, 'Release group', 160),
    currentValueGbp,
    testedInstall: readBoolean(input.testedInstall, 'Tested successful install'),
    versionCheckedOn: readIsoDate(input.versionCheckedOn, 'Version date checked'),
    developerWebsite: validateWebUrl(input.developerWebsite ?? input.website, 'Developer website'),
    productWebsite: validateWebUrl(input.productWebsite, 'Product website'),
    relatedUrls: links.map((url, index) => validateWebUrl(url, `Related URL ${index + 1}`)),
    tags: Object.hasOwn(input, 'tags') ? normalizeTagNames(input.tags) : undefined,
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

export function ensureReleaseGroup(db, name) {
  const normalizedName = readText(name, 'Release group', 160);
  if (!normalizedName) return null;
  const existing = db.prepare('SELECT id FROM release_groups WHERE name = ? COLLATE NOCASE').get(normalizedName);
  const now = new Date().toISOString();
  if (existing) {
    db.prepare('UPDATE release_groups SET updated_at = ? WHERE id = ?').run(now, existing.id);
    return existing.id;
  }
  const id = randomUUID();
  db.prepare('INSERT INTO release_groups (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
    .run(id, normalizedName, now, now);
  return id;
}

export function createReleaseGroup(db, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new MetadataValidationError('Release group details must be an object.');
  }
  const name = readText(input.name, 'Release group name', 160);
  if (!name) throw new MetadataValidationError('Release group name is required.');
  const now = new Date().toISOString();
  const id = randomUUID();
  try {
    db.prepare('INSERT INTO release_groups (id, name, created_at, updated_at) VALUES (?, ?, ?, ?)')
      .run(id, name, now, now);
  } catch (error) {
    if (String(error?.code).startsWith('SQLITE_CONSTRAINT')) {
      const conflict = new Error('A release group with that name already exists.');
      conflict.code = 'RELEASE_GROUP_CONFLICT';
      throw conflict;
    }
    throw error;
  }
  return { id, name, createdAt: now, updatedAt: now };
}

export function updateReleaseGroup(db, id, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new MetadataValidationError('Release group details must be an object.');
  }
  const name = readText(input.name, 'Release group name', 160);
  if (!name) throw new MetadataValidationError('Release group name is required.');
  const now = new Date().toISOString();
  try {
    const update = db.transaction(() => {
      const result = db.prepare('UPDATE release_groups SET name = ?, updated_at = ? WHERE id = ?')
        .run(name, now, id);
      if (result.changes === 0) return null;
      db.prepare('UPDATE products SET release_group_name = ?, updated_at = ? WHERE release_group_id = ?')
        .run(name, now, id);
      return db.prepare('SELECT id, name, created_at AS createdAt, updated_at AS updatedAt FROM release_groups WHERE id = ?').get(id);
    });
    return update();
  } catch (error) {
    if (String(error?.code).startsWith('SQLITE_CONSTRAINT')) {
      const conflict = new Error('A release group with that name already exists.');
      conflict.code = 'RELEASE_GROUP_CONFLICT';
      throw conflict;
    }
    throw error;
  }
}

export function deleteReleaseGroup(db, id) {
  return db.prepare('DELETE FROM release_groups WHERE id = ?').run(id).changes > 0;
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
