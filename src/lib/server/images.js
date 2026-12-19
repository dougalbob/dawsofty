import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';

export const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024;

export class ImageValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'ImageValidationError';
    this.status = status;
  }
}

export function isJpegBuffer(buffer) {
  return Buffer.isBuffer(buffer)
    && buffer.length >= 4
    && buffer[0] === 0xff
    && buffer[1] === 0xd8
    && buffer[2] === 0xff;
}

export function resolveImagePath(dataDirectory, relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.startsWith('images/')) return null;
  const imageRoot = path.resolve(dataDirectory, 'images');
  const fullPath = path.resolve(dataDirectory, relativePath);
  if (!fullPath.startsWith(`${imageRoot}${path.sep}`)) return null;
  return fullPath;
}

export async function storeJpegImage(dataDirectory, productId, buffer) {
  if (buffer.length > MAX_PRODUCT_IMAGE_BYTES) throw new ImageValidationError('Product images must be 10 MB or smaller.', 413);
  if (!isJpegBuffer(buffer)) throw new ImageValidationError('The uploaded file is not a valid JPEG image.');

  const imageDirectory = path.resolve(dataDirectory, 'images');
  await mkdir(imageDirectory, { recursive: true });
  const filename = `${productId}-${randomUUID()}.jpg`;
  const relativePath = `images/${filename}`;
  const fullPath = resolveImagePath(dataDirectory, relativePath);
  await writeFile(fullPath, buffer, { flag: 'wx' });
  return relativePath;
}

export async function removeStoredImage(dataDirectory, relativePath) {
  const fullPath = resolveImagePath(dataDirectory, relativePath);
  if (!fullPath) return;
  try {
    await unlink(fullPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}

export async function readStoredImage(dataDirectory, relativePath) {
  const fullPath = resolveImagePath(dataDirectory, relativePath);
  if (!fullPath) return null;
  try {
    return await readFile(fullPath);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}
