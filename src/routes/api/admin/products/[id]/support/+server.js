import { json } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { listProducts } from '#lib/server/catalog.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import {
  MAX_SUPPORT_FILE_BYTES,
  removeStoredSupportFile,
  storeSupportFile,
  SupportFileValidationError,
  validateSupportFile
} from '#lib/server/support-files.js';
import { readFormDataWithLimit } from '#lib/server/uploads.js';

const MAX_REQUEST_BYTES = MAX_SUPPORT_FILE_BYTES + 256 * 1024;

// Attaches a PDF, TXT or JPG file to a product's installation instructions.
export async function POST({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = getDatabase();
  const product = db.prepare('SELECT id FROM products WHERE id = ? AND active = 1').get(params.id);
  if (!product) return json({ error: 'Active product not found.' }, { status: 404 });

  let storedPath = '';
  let committed = false;
  try {
    const form = await readFormDataWithLimit(request, MAX_REQUEST_BYTES);
    const file = form.get('file');
    if (!file || typeof file.arrayBuffer !== 'function') return json({ error: 'Choose a PDF, TXT or JPG file to attach.' }, { status: 400 });

    const buffer = Buffer.from(await file.arrayBuffer());
    const { extension, mimeType } = validateSupportFile(buffer, file.name);
    storedPath = await storeSupportFile(getDataDirectory(), product.id, buffer, extension);

    const now = new Date().toISOString();
    db.transaction(() => {
      const { next } = db.prepare('SELECT COALESCE(MAX(sequence), 0) + 1 AS next FROM product_support_files WHERE product_id = ?').get(product.id);
      db.prepare(`
        INSERT INTO product_support_files (id, product_id, sequence, usage, extension, mime_type, stored_path, size_bytes, created_at)
        VALUES (?, ?, ?, 'attachment', ?, ?, ?, ?, ?)
      `).run(randomUUID(), product.id, next, extension, mimeType, storedPath, buffer.length, now);
    })();
    committed = true;

    return json({ product: listProducts(db).find((item) => item.id === product.id) }, { status: 201 });
  } catch (error) {
    if (storedPath && !committed) await removeStoredSupportFile(getDataDirectory(), storedPath).catch(() => {});
    if (error instanceof SupportFileValidationError) return json({ error: error.message }, { status: error.status });
    if (error?.status === 413) return json({ error: error.message }, { status: 413 });
    return json({ error: 'Could not attach the file.' }, { status: 500 });
  }
}
