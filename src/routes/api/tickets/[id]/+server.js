import { json } from '@sveltejs/kit';
import { requireSameOrigin, requireUser } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { getTicketById, TicketValidationError, updateTicketByReporter } from '#lib/server/tickets.js';

export function GET({ params, locals }) {
  const denied = requireUser(locals);
  if (denied) return denied;
  const ticket = getTicketById(getDatabase(), params.id);
  if (!ticket) return json({ error: 'Ticket not found.' }, { status: 404 });
  if (locals.access.role !== 'admin' && ticket.reporterEmail !== locals.access.email) {
    return json({ error: 'You do not have access to this ticket.' }, { status: 403 });
  }
  return json({ ticket });
}

export async function PUT({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireUser(locals);
  if (denied) return denied;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  try {
    const ticket = updateTicketByReporter(
      getDatabase(),
      params.id,
      locals.access.email,
      locals.access.role,
      body
    );
    return json({ ticket });
  } catch (error) {
    if (error instanceof TicketValidationError) {
      return json({ error: error.message }, { status: error.status });
    }
    return json({ error: 'Could not update the ticket.' }, { status: 500 });
  }
}
