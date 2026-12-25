import { json } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/database.js';
import { getMyRatings, getProductRatingSummary } from '#lib/server/ratings.js';
import { provisionedEmails } from '#lib/server/personal-status.js';
import { requireSameOrigin } from '#lib/server/admin-auth.js';

export function GET({ locals }) {
  const identity = locals.access;
  if (!identity?.authenticated || !identity.role) return json({ error: 'A valid allowed identity is required.' }, { status: 403 });
  const db = getDatabase();
  const enabled = provisionedEmails(db).has(identity.email);
  return json({ enabled, ratings: enabled ? getMyRatings(identity.email, db) : {} });
}

export async function PUT({ request, locals }) {
  const identity = locals.access;
  if (!identity?.authenticated || !identity.role) return json({ error: 'A valid allowed identity is required.' }, { status: 403 });
  const originDenied = requireSameOrigin(request); if (originDenied) return originDenied;
  const db = getDatabase();
  if (!provisionedEmails(db).has(identity.email)) return json({ error: 'Star ratings are not enabled for this account.' }, { status: 403 });
  let body; try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, { status: 400 }); }
  const productId = typeof body.productId === 'string' ? body.productId : '';
  const rating = body.rating;
  if (!db.prepare('SELECT 1 FROM products WHERE id = ? AND active = 1').get(productId)) return json({ error: 'Product not found.' }, { status: 404 });
  if (rating !== null && (!Number.isInteger(rating) || rating < 1 || rating > 5)) return json({ error: 'Rating must be a whole number from 1 to 5.' }, { status: 400 });
  if (rating === null) db.prepare('DELETE FROM product_ratings WHERE email = ? AND product_id = ?').run(identity.email, productId);
  else db.prepare(`INSERT INTO product_ratings (email, product_id, rating, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(email, product_id) DO UPDATE SET rating = excluded.rating, updated_at = excluded.updated_at`).run(identity.email, productId, rating, new Date().toISOString());
  const summary = getProductRatingSummary(productId, db);
  return json({ productId, rating, ratingAverage: summary.average, ratingCount: summary.count });
}
