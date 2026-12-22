import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { getAdminTicketCounts, TicketValidationError, updateTicketByAdmin } from '#lib/server/tickets.js';

export async function PUT({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  try {
    const db = getDatabase();
    const ticket = updateTicketByAdmin(db, params.id, locals.access.email, body);
    const counts = getAdminTicketCounts(db, locals.access.email);
    return json({ ticket, counts });
  } catch (error) {
    if (error instanceof TicketValidationError) {
      return json({ error: error.message }, { status: error.status });
    }
    return json({ error: 'Could not update the ticket.' }, { status: 500 });
  }
}
