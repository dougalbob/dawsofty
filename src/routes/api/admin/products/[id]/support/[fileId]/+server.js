import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { listProducts } from '#lib/server/catalog.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { removeStoredSupportFile } from '#lib/server/support-files.js';

export async function DELETE({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = getDatabase();
  const file = db.prepare(`
    SELECT stored_path FROM product_support_files
    WHERE id = ? AND product_id = ? AND usage = 'attachment'
  `).get(params.fileId, params.id);
  if (!file) return json({ error: 'Support file not found.' }, { status: 404 });

  db.prepare("DELETE FROM product_support_files WHERE id = ? AND product_id = ? AND usage = 'attachment'")
    .run(params.fileId, params.id);
  await removeStoredSupportFile(getDataDirectory(), file.stored_path).catch(() => {});
  return json({ product: listProducts(db).find((item) => item.id === params.id) });
}
