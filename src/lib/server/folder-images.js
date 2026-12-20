import { removeStoredImage, storeJpegImage } from './images.js';

const MAX_FOLDER_PATH_LENGTH = 1024;
const MAX_FOLDER_SEGMENTS = 24;
const MAX_FOLDER_SEGMENT_LENGTH = 255;

export class FolderImageValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'FolderImageValidationError';
    this.status = status;
  }
}

export function normalizeFolderPath(value) {
  if (typeof value !== 'string') throw new FolderImageValidationError('Folder path must be text.');
  const trimmed = value.trim();
  if (!trimmed) throw new FolderImageValidationError('Folder path is required.');
  if (trimmed.length > MAX_FOLDER_PATH_LENGTH) throw new FolderImageValidationError('Folder path is too long.');
  if (trimmed.includes('\\')) throw new FolderImageValidationError('Folder path must use "/" separators.');

  const segments = trimmed.split('/').map((segment) => segment.trim());
  if (segments.length > MAX_FOLDER_SEGMENTS) throw new FolderImageValidationError('Folder path has too many levels.');
  for (const segment of segments) {
    if (!segment) throw new FolderImageValidationError('Folder path contains an empty level.');
    if (segment === '.' || segment === '..') throw new FolderImageValidationError('Folder path contains an invalid level.');
    if (segment.length > MAX_FOLDER_SEGMENT_LENGTH) throw new FolderImageValidationError('Folder path contains a level that is too long.');
  }
  return segments.join('/');
}

export function folderExists(db, folderPath) {
  const segments = folderPath.split('/');
  const rows = db.prepare(`
    SELECT category_path_json FROM products WHERE active = 1
  `).all();
  return rows.some((row) => {
    let categoryPath;
    try {
      categoryPath = JSON.parse(row.category_path_json);
    } catch {
      return false;
    }
    if (!Array.isArray(categoryPath) || categoryPath.length < segments.length) return false;
    return segments.every((segment, index) => categoryPath[index] === segment);
  });
}

export function getFolderImageRow(db, folderPath) {
  return db.prepare('SELECT folder_path, image_path, updated_at FROM folder_images WHERE folder_path = ?').get(folderPath);
}

export function listFolderImages(db) {
  const rows = db.prepare('SELECT folder_path, updated_at FROM folder_images').all();
  const images = {};
  for (const row of rows) {
    images[row.folder_path] = folderImageUrl(row.folder_path, row.updated_at);
  }
  return images;
}

export function folderImageUrl(folderPath, updatedAt) {
  return `/api/folders/image?path=${encodeURIComponent(folderPath)}&v=${encodeURIComponent(updatedAt)}`;
}

export async function saveFolderImage(db, dataDirectory, folderPath, buffer) {
  const existing = getFolderImageRow(db, folderPath);
  const storedPath = await storeJpegImage(dataDirectory, 'folder', buffer);
  const now = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO folder_images (folder_path, image_path, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(folder_path) DO UPDATE SET image_path = excluded.image_path, updated_at = excluded.updated_at
    `).run(folderPath, storedPath, now);
  } catch (error) {
    await removeStoredImage(dataDirectory, storedPath).catch(() => {});
    throw error;
  }
  if (existing?.image_path && existing.image_path !== storedPath) {
    await removeStoredImage(dataDirectory, existing.image_path).catch(() => {});
  }
  return { path: folderPath, url: folderImageUrl(folderPath, now), updatedAt: now };
}

export async function deleteFolderImage(db, dataDirectory, folderPath) {
  const existing = getFolderImageRow(db, folderPath);
  if (!existing) return false;
  db.prepare('DELETE FROM folder_images WHERE folder_path = ?').run(folderPath);
  await removeStoredImage(dataDirectory, existing.image_path).catch(() => {});
  return true;
}
