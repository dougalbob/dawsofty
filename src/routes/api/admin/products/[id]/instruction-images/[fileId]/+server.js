import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { listProducts } from '#lib/server/catalog.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { removeStoredSupportFile } from '#lib/server/support-files.js';

// Removes an instruction screenshot. Any ![alt](img:<id>) reference left in the
// written instructions is reported by the editor, which also cleans the text.
export async function DELETE({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const db = getDatabase();
  const image = db.prepare(`
    SELECT stored_path FROM product_support_files
    WHERE id = ? AND product_id = ? AND usage = 'inline'
  `).get(params.fileId, params.id);
  if (!image) return json({ error: 'Instruction screenshot not found.' }, { status: 404 });

  db.prepare("DELETE FROM product_support_files WHERE id = ? AND product_id = ? AND usage = 'inline'")
    .run(params.fileId, params.id);
  await removeStoredSupportFile(getDataDirectory(), image.stored_path).catch(() => {});
  return json({ product: listProducts(db).find((item) => item.id === params.id) });
}
