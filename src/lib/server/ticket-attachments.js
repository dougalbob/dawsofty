import { randomUUID } from 'node:crypto';
import { mkdir, readFile, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isJpegBuffer, MAX_PRODUCT_IMAGE_BYTES } from './images.js';

export const MAX_TICKET_ATTACHMENT_BYTES = MAX_PRODUCT_IMAGE_BYTES;

export class TicketAttachmentError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'TicketAttachmentError';
    this.status = status;
  }
}

export function sanitizeAttachmentName(filename) {
  const base = typeof filename === 'string' ? path.basename(filename) : '';
  const cleaned = base
    .normalize('NFC')
    .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .slice(0, 120)
    .trim();
  if (!cleaned) return 'screenshot.jpg';
  return /\.jpe?g$/i.test(cleaned) ? cleaned : `${cleaned}.jpg`;
}

function ticketsRoot(dataDirectory) {
  return path.resolve(dataDirectory, 'tickets');
}

export function resolveTicketAttachmentPath(dataDirectory, relativePath) {
  if (typeof relativePath !== 'string' || !relativePath.startsWith('tickets/')) return null;
  const fullPath = path.resolve(dataDirectory, relativePath);
  if (!fullPath.startsWith(`${ticketsRoot(dataDirectory)}${path.sep}`)) return null;
  return fullPath;
}

export async function storeTicketAttachment(dataDirectory, ticketId, buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    throw new TicketAttachmentError('The screenshot file is empty.');
  }
  if (buffer.length > MAX_TICKET_ATTACHMENT_BYTES) {
    throw new TicketAttachmentError('Screenshots must be 10 MB or smaller.', 413);
  }
  if (!isJpegBuffer(buffer)) {
    throw new TicketAttachmentError('Only valid JPG screenshots are accepted.');
  }
  await mkdir(ticketsRoot(dataDirectory), { recursive: true });
  const relativePath = `tickets/${ticketId}-${randomUUID()}.jpg`;
  const fullPath = resolveTicketAttachmentPath(dataDirectory, relativePath);
  await writeFile(fullPath, buffer, { flag: 'wx' });
  return relativePath;
}

export async function readStoredTicketAttachment(dataDirectory, relativePath) {
  const fullPath = resolveTicketAttachmentPath(dataDirectory, relativePath);
  if (!fullPath) return null;
  try {
    return await readFile(fullPath);
  } catch (error) {
    if (error?.code === 'ENOENT') return null;
    throw error;
  }
}

export async function removeStoredTicketAttachment(dataDirectory, relativePath) {
  const fullPath = resolveTicketAttachmentPath(dataDirectory, relativePath);
  if (!fullPath) return;
  try {
    await unlink(fullPath);
  } catch (error) {
    if (error?.code !== 'ENOENT') throw error;
  }
}
