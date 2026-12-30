import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { readStoredSupportFile } from '#lib/server/support-files.js';

// Serves a screenshot shown inside a product's installation instructions.
// The URL carries a random id, so the bytes never change and may be cached.
export async function GET({ params }) {
  const row = getDatabase().prepare(`
    SELECT product_support_files.stored_path, product_support_files.mime_type
    FROM product_support_files
    JOIN products ON products.id = product_support_files.product_id
    WHERE product_support_files.id = ? AND product_support_files.product_id = ?
      AND product_support_files.usage = 'inline' AND products.active = 1
  `).get(params.fileId, params.id);
  if (!row) return new Response('Image not found.', { status: 404 });

  const bytes = await readStoredSupportFile(getDataDirectory(), row.stored_path);
  if (!bytes) return new Response('Image not found.', { status: 404 });

  return new Response(bytes, {
    headers: {
      'Content-Type': row.mime_type,
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, max-age=31536000, immutable',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': 'inline'
    }
  });
}
