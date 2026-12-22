import { json } from '@sveltejs/kit';
import { requireSameOrigin, requireUser } from '#lib/server/admin-auth.js';
import { getDataDirectory, getDatabase } from '#lib/server/database.js';
import { isJpegBuffer } from '#lib/server/images.js';
import { MAX_TICKET_ATTACHMENT_BYTES, TicketAttachmentError } from '#lib/server/ticket-attachments.js';
import { addTicketAttachment, createTicket, getTicketById, listTicketsForUser, TicketValidationError } from '#lib/server/tickets.js';
import { readFormDataWithLimit } from '#lib/server/uploads.js';
import { MAX_TICKET_ATTACHMENTS } from '#lib/tickets.js';

const MAX_REQUEST_BYTES = MAX_TICKET_ATTACHMENTS * MAX_TICKET_ATTACHMENT_BYTES + 512 * 1024;

export function GET({ locals }) {
  const denied = requireUser(locals);
  if (denied) return denied;
  const tickets = listTicketsForUser(getDatabase(), locals.access.email);
  return json({ tickets });
}

export async function POST({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireUser(locals);
  if (denied) return denied;

  const contentType = request.headers.get('content-type') || '';
  let payload;
  const pendingImages = [];

  try {
    if (contentType.includes('multipart/form-data')) {
      const form = await readFormDataWithLimit(request, MAX_REQUEST_BYTES);
      const rawTicket = form.get('ticket');
      if (typeof rawTicket !== 'string') return json({ error: 'Ticket details are required.' }, { status: 400 });
      try {
        payload = JSON.parse(rawTicket);
      } catch {
        return json({ error: 'Ticket details must be valid JSON.' }, { status: 400 });
      }
      const files = form.getAll('images').filter((entry) => entry && typeof entry.arrayBuffer === 'function' && entry.size > 0);
      if (files.length > MAX_TICKET_ATTACHMENTS) {
        return json({ error: `You can attach up to ${MAX_TICKET_ATTACHMENTS} JPG screenshots per ticket.` }, { status: 400 });
      }
      for (const file of files) {
        if (file.size > MAX_TICKET_ATTACHMENT_BYTES) {
          return json({ error: 'Screenshots must be 10 MB or smaller.' }, { status: 413 });
        }
        if (file.type && file.type !== 'image/jpeg') {
          return json({ error: 'Only JPG screenshots are accepted.' }, { status: 400 });
        }
        const buffer = Buffer.from(await file.arrayBuffer());
        if (!isJpegBuffer(buffer)) {
          return json({ error: 'Only valid JPG screenshots are accepted.' }, { status: 400 });
        }
        pendingImages.push({ buffer, filename: file.name || 'screenshot.jpg' });
      }
    } else {
      try {
        payload = await request.json();
      } catch {
        return json({ error: 'Invalid JSON.' }, { status: 400 });
      }
    }

    const db = getDatabase();
    const productId = typeof payload?.productId === 'string' ? payload.productId : '';
    const ticket = createTicket(db, {
      productId,
      reporterEmail: locals.access.email,
      reporterRole: locals.access.role,
      input: payload
    });

    const dataDirectory = getDataDirectory();
    for (const file of pendingImages) {
      await addTicketAttachment(db, dataDirectory, ticket.id, file.buffer, file.filename);
    }

    const hydrated = getTicketById(db, ticket.id);
    return json({ ticket: hydrated }, { status: 201 });
  } catch (error) {
    if (error instanceof TicketValidationError || error instanceof TicketAttachmentError) {
      return json({ error: error.message }, { status: error.status });
    }
    if (error?.status === 413) return json({ error: error.message }, { status: 413 });
    return json({ error: 'Could not save the ticket.' }, { status: 500 });
  }
}
