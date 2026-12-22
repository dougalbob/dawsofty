import { json } from '@sveltejs/kit';
import { requireSameOrigin, requireUser } from '#lib/server/admin-auth.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { readStoredTicketAttachment } from '#lib/server/ticket-attachments.js';
import { getTicketById, removeTicketAttachment } from '#lib/server/tickets.js';
import { isOpenTicketStatus } from '#lib/tickets.js';

export async function GET({ params, locals }) {
  const denied = requireUser(locals);
  if (denied) return denied;

  const db = getDatabase();
  const ticket = getTicketById(db, params.id);
  if (!ticket) return new Response('Screenshot not found.', { status: 404 });
  if (locals.access.role !== 'admin' && ticket.reporterEmail !== locals.access.email) {
    return new Response('Forbidden.', { status: 403 });
  }

  const row = db.prepare('SELECT stored_path, original_name FROM ticket_attachments WHERE id = ? AND ticket_id = ?').get(params.attachmentId, params.id);
  if (!row) return new Response('Screenshot not found.', { status: 404 });
  const bytes = await readStoredTicketAttachment(getDataDirectory(), row.stored_path);
  if (!bytes) return new Response('Screenshot not found.', { status: 404 });

  return new Response(bytes, {
    headers: {
      'Content-Type': 'image/jpeg',
      'Content-Length': String(bytes.length),
      'Cache-Control': 'private, max-age=300',
      'X-Content-Type-Options': 'nosniff',
      'Content-Disposition': `inline; filename="screenshot.jpg"; filename*=UTF-8''${encodeURIComponent(row.original_name || 'screenshot.jpg')}`
    }
  });
}

export async function DELETE({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireUser(locals);
  if (denied) return denied;

  const db = getDatabase();
  const ticket = getTicketById(db, params.id);
  if (!ticket) return json({ error: 'Ticket not found.' }, { status: 404 });
  if (ticket.reporterEmail !== locals.access.email) {
    return json({ error: 'You can only remove screenshots from tickets you raised.' }, { status: 403 });
  }
  if (!isOpenTicketStatus(ticket.status)) {
    return json({ error: 'Resolved or closed tickets cannot be modified.' }, { status: 409 });
  }

  const removed = await removeTicketAttachment(db, getDataDirectory(), ticket.id, params.attachmentId);
  if (!removed) return json({ error: 'Screenshot not found.' }, { status: 404 });
  return json({ ticket: getTicketById(db, ticket.id) });
}
