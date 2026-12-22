import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isJpegBuffer } from './images.js';

export const MAX_SUPPORT_FILE_BYTES = 10 * 1024 * 1024;

const TYPES = {
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
  jpg: 'image/jpeg'
};

export class SupportFileValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'SupportFileValidationError';
    this.status = status;
  }
}

export function validateSupportFile(buffer, filename) {
  const rawExtension = typeof filename === 'string' ? path.extname(filename).slice(1).toLowerCase() : '';
  const extension = rawExtension === 'jpeg' ? 'jpg' : rawExtension;
  if (!Object.hasOwn(TYPES, extension)) throw new SupportFileValidationError('Only PDF, TXT or JPG files can be attached.');
  if (buffer.length === 0) throw new SupportFileValidationError('The file is empty.');
  if (buffer.length > MAX_SUPPORT_FILE_BYTES) throw new SupportFileValidationError('Support files must be 10 MB or smaller.', 413);

  if (extension === 'pdf') {
    if (!buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw new SupportFileValidationError('The uploaded file is not a valid PDF.');
  } else if (extension === 'jpg') {
    if (!isJpegBuffer(buffer)) throw new SupportFileValidationError('The uploaded file is not a valid JPG image.');
  } else {
    if (buffer.includes(0)) throw new SupportFileValidationError('The uploaded file is not plain text.');
    try {
      new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    } catch {
      throw new SupportFileValidationError('The uploaded file is not plain UTF-8 text.');
    }
  }
  return { extension, mimeType: TYPES[extension] };
}

// Removes characters that are unsafe in file names and keeps the name short.
export function sanitizeBaseName(name) {
  const cleaned = String(name ?? '')
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
    .trim();
  return cleaned || 'Product';
}

// Download name mirrors the product name: "<product> install instructions-01.pdf".
export function supportDownloadName(productName, sequence, extension) {
  return `${sanitizeBaseName(productName)} install instructions-${String(sequence).padStart(2, '0')}.${extension}`;
}

function supportRoot(dataDirectory) {
  return path.resolve(dataDirectory, 'support');
}

export function resolveSupportPath(dataDirectory, relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.startsWith('support/')) return null;
  const fullPath = path.resolve(dataDirectory, relativePath);
  if (!fullPath.startsWith(`${supportRoot(dataDirectory)}${path.sep}`)) return null;
  return fullPath;
}

export async function storeSupportFile(dataDirectory, productId, buffer, extension) {
  await mkdir(supportRoot(dataDirectory), { recursive: true });
  const relativePath = `support/${productId}-${randomUUID()}.${extension}`;
  await writeFile(resolveSupportPath(dataDirectory, relativePath), buffer, { flag: 'wx' });
  return relativePath;
}

export async function readStoredSupportFile(dataDirectory, relativePath) {
  const fullPath = resolveSupportPath(dataDirectory, relativePath);
  if (!fullPath) return null;
  try {
    return await readFile(fullPath);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

export async function removeStoredSupportFile(dataDirectory, relativePath) {
  const fullPath = resolveSupportPath(dataDirectory, relativePath);
  if (!fullPath) return;
  try {
    await unlink(fullPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}
