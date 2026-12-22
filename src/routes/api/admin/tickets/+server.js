import { json } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { listTicketsForAdmin } from '#lib/server/tickets.js';

export function GET({ locals, url }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const status = url.searchParams.get('status') || 'active';
  const scope = url.searchParams.get('scope') || 'all';
  const result = listTicketsForAdmin(getDatabase(), {
    status,
    scope,
    adminEmail: locals.access.email
  });
  return json(result);
}
