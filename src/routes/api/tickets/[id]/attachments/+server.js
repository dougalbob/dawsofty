import { json } from '@sveltejs/kit';
import { requireSameOrigin, requireUser } from '#lib/server/admin-auth.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { MAX_TICKET_ATTACHMENT_BYTES, TicketAttachmentError } from '#lib/server/ticket-attachments.js';
import { addTicketAttachment, getTicketById, TicketValidationError } from '#lib/server/tickets.js';
import { readFormDataWithLimit } from '#lib/server/uploads.js';
import { isOpenTicketStatus } from '#lib/tickets.js';

const MAX_REQUEST_BYTES = MAX_TICKET_ATTACHMENT_BYTES + 256 * 1024;

export async function POST({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireUser(locals);
  if (denied) return denied;

  const db = getDatabase();
  const ticket = getTicketById(db, params.id);
  if (!ticket) return json({ error: 'Ticket not found.' }, { status: 404 });
  if (ticket.reporterEmail !== locals.access.email) {
    return json({ error: 'You can only add screenshots to tickets you raised.' }, { status: 403 });
  }
  if (!isOpenTicketStatus(ticket.status)) {
    return json({ error: 'Resolved or closed tickets cannot be modified.' }, { status: 409 });
  }

  try {
    const form = await readFormDataWithLimit(request, MAX_REQUEST_BYTES);
    const file = form.get('image');
    if (!file || typeof file.arrayBuffer !== 'function' || file.size === 0) {
      return json({ error: 'Choose a JPG screenshot to attach.' }, { status: 400 });
    }
    if (file.type && file.type !== 'image/jpeg') {
      return json({ error: 'Only JPG screenshots are accepted.' }, { status: 400 });
    }
    if (file.size > MAX_TICKET_ATTACHMENT_BYTES) {
      return json({ error: 'Screenshots must be 10 MB or smaller.' }, { status: 413 });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    await addTicketAttachment(db, getDataDirectory(), ticket.id, buffer, file.name || 'screenshot.jpg');
    return json({ ticket: getTicketById(db, ticket.id) }, { status: 201 });
  } catch (error) {
    if (error instanceof TicketValidationError || error instanceof TicketAttachmentError) {
      return json({ error: error.message }, { status: error.status });
    }
    if (error?.status === 413) return json({ error: error.message }, { status: 413 });
    return json({ error: 'Could not attach screenshot.' }, { status: 500 });
  }
}
