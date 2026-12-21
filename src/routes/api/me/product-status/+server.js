import { json } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/database.js';
import { getPersonalStatuses, provisionedEmails } from '#lib/server/personal-status.js';
import { requireSameOrigin } from '#lib/server/admin-auth.js';

export function GET({ locals }) {
  const identity = locals.access;
  if (!identity?.authenticated || !identity.role) return json({ error: 'A valid allowed identity is required.' }, { status: 403 });
  const db = getDatabase();
  const enabled = provisionedEmails(db).has(identity.email);
  return json({ enabled, statuses: enabled ? getPersonalStatuses(identity.email, db) : {} });
}

export async function PUT({ request, locals }) {
  const identity = locals.access;
  if (!identity?.authenticated || !identity.role) return json({ error: 'A valid allowed identity is required.' }, { status: 403 });
  const originDenied = requireSameOrigin(request); if (originDenied) return originDenied;
  const db = getDatabase();
  if (!provisionedEmails(db).has(identity.email)) return json({ error: 'Personal product tracking is not enabled for this account.' }, { status: 403 });
  let body; try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, { status: 400 }); }
  const productId = typeof body.productId === 'string' ? body.productId : '';
  const status = body.status;
  if (!db.prepare('SELECT 1 FROM products WHERE id = ? AND active = 1').get(productId)) return json({ error: 'Product not found.' }, { status: 404 });
  if (status !== null && !['interested', 'installed'].includes(status)) return json({ error: 'Invalid product status.' }, { status: 400 });
  if (status === null) db.prepare('DELETE FROM personal_product_status WHERE email = ? AND product_id = ?').run(identity.email, productId);
  else db.prepare(`INSERT INTO personal_product_status (email, product_id, status, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(email, product_id) DO UPDATE SET status = excluded.status, updated_at = excluded.updated_at`).run(identity.email, productId, status, new Date().toISOString());
  return json({ productId, status });
}
