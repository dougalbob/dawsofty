import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { readStoredSupportFile, supportDownloadName } from '#lib/server/support-files.js';

// Every signed-in user can download a product's installation files.
export async function GET({ params }) {
  const row = getDatabase().prepare(`
    SELECT product_support_files.stored_path, product_support_files.mime_type, product_support_files.extension,
      product_support_files.sequence, products.name
    FROM product_support_files
    JOIN products ON products.id = product_support_files.product_id
    WHERE product_support_files.id = ? AND product_support_files.product_id = ?
      AND product_support_files.usage = 'attachment' AND products.active = 1
  `).get(params.fileId, params.id);
  if (!row) return new Response('File not found.', { status: 404 });

  const bytes = await readStoredSupportFile(getDataDirectory(), row.stored_path);
  if (!bytes) return new Response('File not found.', { status: 404 });

  const filename = supportDownloadName(row.name, row.sequence, row.extension);
  const asciiFallback = filename.replace(/[^\x20-\x7e]|"/g, '_');
  return new Response(bytes, {
    headers: {
      'Content-Type': row.mime_type,
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodeURIComponent(filename)}`
    }
  });
}
