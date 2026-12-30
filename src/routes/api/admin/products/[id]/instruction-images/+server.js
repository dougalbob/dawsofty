import { json } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { listProducts } from '#lib/server/catalog.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import {
  MAX_INSTRUCTION_IMAGES_PER_PRODUCT,
  MAX_INSTRUCTION_IMAGE_BYTES,
  removeStoredSupportFile,
  storeSupportFile,
  SupportFileValidationError,
  validateInstructionImage
} from '#lib/server/support-files.js';
import { readFormDataWithLimit } from '#lib/server/uploads.js';

const MAX_REQUEST_BYTES = MAX_INSTRUCTION_IMAGE_BYTES + 256 * 1024;

// Uploads a JPG or PNG screenshot that the installation instructions can show
// in place. Screenshots share the support folder (and so backups and metadata
// reassignment) with the downloadable install files.
export async function POST({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = getDatabase();
  const product = db.prepare('SELECT id FROM products WHERE id = ? AND active = 1').get(params.id);
  if (!product) return json({ error: 'Active product not found.' }, { status: 404 });

  const existing = db.prepare(`
    SELECT COUNT(*) AS total FROM product_support_files WHERE product_id = ? AND usage = 'inline'
  `).get(product.id).total;
  if (existing >= MAX_INSTRUCTION_IMAGES_PER_PRODUCT) {
    return json({ error: `A product can hold at most ${MAX_INSTRUCTION_IMAGES_PER_PRODUCT} instruction screenshots.` }, { status: 400 });
  }

  let storedPath = '';
  let committed = false;
  try {
    const form = await readFormDataWithLimit(request, MAX_REQUEST_BYTES);
    const file = form.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') {
      return json({ error: 'Choose a JPG or PNG screenshot to insert.' }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    const { extension, mimeType } = validateInstructionImage(buffer, file.name);
    storedPath = await storeSupportFile(getDataDirectory(), product.id, buffer, extension);

    const now = new Date().toISOString();
    const imageId = randomUUID();
    db.transaction(() => {
      const { next } = db.prepare('SELECT COALESCE(MAX(sequence), 0) + 1 AS next FROM product_support_files WHERE product_id = ?').get(product.id);
      db.prepare(`
        INSERT INTO product_support_files (id, product_id, sequence, usage, extension, mime_type, stored_path, size_bytes, created_at)
        VALUES (?, ?, ?, 'inline', ?, ?, ?, ?, ?)
      `).run(imageId, product.id, next, extension, mimeType, storedPath, buffer.length, now);
    })();
    committed = true;

    const updated = listProducts(db).find((item) => item.id === product.id);
    const image = (updated?.instructionImages || []).find((item) => item.id === imageId) || null;
    return json({ product: updated, image }, { status: 201 });
  } catch (error) {
    if (storedPath && !committed) await removeStoredSupportFile(getDataDirectory(), storedPath).catch(() => {});
    if (error instanceof SupportFileValidationError) return json({ error: error.message }, { status: error.status });
    if (error?.status === 413) return json({ error: error.message }, { status: 413 });
    return json({ error: 'Could not upload the screenshot.' }, { status: 500 });
  }
}
