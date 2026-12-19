import { json } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/admin-auth.js';
import { listProducts } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';
import { listUnmatchedMetadata } from '#lib/server/unmatched.js';

export function GET({ locals }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;
  const db = getDatabase();
  return json({ unmatched: listUnmatchedMetadata(db), activeProducts: listProducts(db) });
}
