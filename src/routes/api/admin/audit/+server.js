import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { listProducts } from '#lib/server/catalog.js';

export function GET({ locals, url }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;
  const includeIgnored = url.searchParams.get('includeIgnored') === '1';
  const db = getDatabase();
  const rows = db.prepare('SELECT id, audit_ignored FROM products WHERE active = 1').all();
  const ignored = new Set(rows.filter((row) => row.audit_ignored).map((row) => row.id));
  const products = listProducts(db).filter((product) => {
    if (!includeIgnored && ignored.has(product.id)) return false;
    const missing = [];
    if (!product.image) missing.push('Product image');
    if (!product.description?.trim()) missing.push('Description');
    if (!product.instructions?.trim()) missing.push('Installation instructions');
    if (!product.date?.trim()) missing.push('Software date / version');
    if (!product.maker?.trim()) missing.push('Developer');
    if (!product.website?.trim()) missing.push('Vendor website');
    if (!product.productWebsite?.trim()) missing.push('Product website');
    if (!product.releaseGroup?.trim()) missing.push('Release group');
    if (!product.tags?.length) missing.push('At least one tag');
    if (!product.versionCheckedOn?.trim()) missing.push('Version date checked');
    return includeIgnored ? ignored.has(product.id) || missing.length > 0 : missing.length > 0;
  }).map((product) => ({ ...product, auditIgnored: ignored.has(product.id), missing: auditMissing(product) }));
  return json({ products });
}
function auditMissing(product) {
  const checks = [['Product image', !product.image], ['Description', !product.description?.trim()], ['Installation instructions', !product.instructions?.trim()], ['Software date / version', !product.date?.trim()], ['Developer', !product.maker?.trim()], ['Vendor website', !product.website?.trim()], ['Product website', !product.productWebsite?.trim()], ['Release group', !product.releaseGroup?.trim()], ['At least one tag', !product.tags?.length], ['Version date checked', !product.versionCheckedOn?.trim()]];
  return checks.filter(([, missing]) => missing).map(([name]) => name);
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
