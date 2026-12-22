import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { listProducts } from '#lib/server/catalog.js';
import { auditMissing } from '#lib/audit.js';

export function GET({ locals, url }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;
  const includeIgnored = url.searchParams.get('includeIgnored') === '1';
  const db = getDatabase();
  const rows = db.prepare('SELECT id, audit_ignored FROM products WHERE active = 1').all();
  const ignored = new Set(rows.filter((row) => row.audit_ignored).map((row) => row.id));
  const products = listProducts(db)
    .map((product) => ({ ...product, auditIgnored: ignored.has(product.id), missing: auditMissing(product) }))
    .filter((product) => (product.auditIgnored ? includeIgnored : product.missing.length > 0));
  return json({ products });
}
export async function PUT({ request, locals }) {
  const originDenied = requireSameOrigin(request); if (originDenied) return originDenied;
  const denied = requireAdmin(locals); if (denied) return denied;
  const body = await request.json().catch(() => null);
  if (!body || typeof body.productId !== 'string' || typeof body.ignored !== 'boolean') return json({ error: 'Invalid audit update.' }, { status: 400 });
  const result = getDatabase().prepare('UPDATE products SET audit_ignored = ?, updated_at = ? WHERE id = ? AND active = 1').run(body.ignored ? 1 : 0, new Date().toISOString(), body.productId);
  if (!result.changes) return json({ error: 'Active product not found.' }, { status: 404 });
  return json({ ok: true });
}
