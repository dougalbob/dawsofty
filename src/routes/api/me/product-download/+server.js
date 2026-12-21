import { json } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/database.js';
import { requireSameOrigin } from '#lib/server/admin-auth.js';
import { getProductDownloadCounts, recordProductDownload } from '#lib/server/product-downloads.js';

export async function POST({ request, locals }) {
  const identity = locals.access;
  if (!identity?.authenticated || !identity.role || !identity.email) {
    return json({ error: 'A valid allowed identity is required.' }, { status: 403 });
  }
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  let body;
  try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, { status: 400 }); }
  const productId = typeof body.productId === 'string' ? body.productId : '';
  if (!productId || productId.length > 200) return json({ error: 'Invalid product.' }, { status: 400 });
  const db = getDatabase();
  const result = recordProductDownload(productId, identity.email.toLowerCase(), db);
  if (!result) return json({ error: 'Product not found or has no downloadable archives.' }, { status: 404 });
  return json({ ...result, counts: getProductDownloadCounts(productId, identity.email.toLowerCase(), identity.role, db) });
}
