import { randomUUID } from 'node:crypto';
import {
  isOpenTicketStatus,
  isR2RReleaseGroup,
  MAX_TICKET_ATTACHMENTS,
  MAX_TICKET_DESCRIPTION_LENGTH,
  MAX_TICKET_RESPONSE_LENGTH,
  statusLabel,
  TICKET_OS_OPTIONS,
  TICKET_R2R_OPTIONS,
  TICKET_STATUS_OPTIONS
} from '../tickets.js';
import { getDatabase } from './database.js';
import { createNotification, notifyAdmins } from './notifications.js';
import {
  removeStoredTicketAttachment,
  sanitizeAttachmentName,
  storeTicketAttachment
} from './ticket-attachments.js';

const VALID_OS = new Set(TICKET_OS_OPTIONS.map((item) => item.value));
const VALID_R2R = new Set(TICKET_R2R_OPTIONS.map((item) => item.value));
const VALID_STATUS = new Set(TICKET_STATUS_OPTIONS.map((item) => item.value));

export class TicketValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'TicketValidationError';
    this.status = status;
  }
}

function summarize(text, max = 180) {
  const singleLine = String(text || '').replace(/\s+/g, ' ').trim();
  if (singleLine.length <= max) return singleLine;
  return `${singleLine.slice(0, max - 1).trimEnd()}…`;
}

export function normalizeTicketInput(input, { requireR2r = false } = {}) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TicketValidationError('Ticket details must be an object.');
  }
  const operatingSystem = typeof input.operatingSystem === 'string' ? input.operatingSystem.trim().toLowerCase() : '';
  if (!VALID_OS.has(operatingSystem)) {
    throw new TicketValidationError('Choose an operating system: Win, Mac, or Linux.');
  }

  let r2rToolsInstalled = null;
  if (requireR2r) {
    const answer = typeof input.r2rToolsInstalled === 'string' ? input.r2rToolsInstalled.trim().toLowerCase() : '';
    if (!VALID_R2R.has(answer)) {
      throw new TicketValidationError('Please answer whether you have installed the relevant R2R tools for this product.');
    }
    r2rToolsInstalled = answer;
  }

  const description = typeof input.description === 'string' ? input.description.trim() : '';
  if (!description) {
    throw new TicketValidationError('Please describe the issue.');
  }
  if (description.length > MAX_TICKET_DESCRIPTION_LENGTH) {
    throw new TicketValidationError(`Issue description must be ${MAX_TICKET_DESCRIPTION_LENGTH} characters or fewer.`);
  }

  return { operatingSystem, r2rToolsInstalled, description };
}

export function normalizeAdminTicketUpdate(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new TicketValidationError('Ticket update must be an object.');
  }
  const status = typeof input.status === 'string' ? input.status.trim().toLowerCase() : '';
  if (!VALID_STATUS.has(status)) {
    throw new TicketValidationError('Choose a valid ticket status.');
  }
  const adminResponse = typeof input.adminResponse === 'string' ? input.adminResponse.trim() : '';
  if (adminResponse.length > MAX_TICKET_RESPONSE_LENGTH) {
    throw new TicketValidationError(`Admin response must be ${MAX_TICKET_RESPONSE_LENGTH} characters or fewer.`);
  }
  return { status, adminResponse };
}

function hydrateRows(db, rows) {
  if (!rows.length) return [];
  const ids = rows.map((row) => row.id);
  const placeholders = ids.map(() => '?').join(',');
  const attachmentRows = db.prepare(`
    SELECT id, ticket_id, original_name, size_bytes, created_at
    FROM ticket_attachments
    WHERE ticket_id IN (${placeholders})
    ORDER BY created_at ASC, rowid ASC
  `).all(...ids);

  const byTicket = new Map();
  for (const attachment of attachmentRows) {
    if (!byTicket.has(attachment.ticket_id)) byTicket.set(attachment.ticket_id, []);
    byTicket.get(attachment.ticket_id).push({
      id: attachment.id,
      name: attachment.original_name,
      sizeBytes: attachment.size_bytes,
      createdAt: attachment.created_at,
      url: `/api/tickets/${encodeURIComponent(attachment.ticket_id)}/attachments/${encodeURIComponent(attachment.id)}`
    });
  }

  return rows.map((row) => ({
    id: row.id,
    ticketNumber: row.ticket_number,
    productId: row.product_id,
    productName: row.current_product_name || row.product_name,
    productActive: Boolean(row.product_active),
    releaseGroup: row.current_release_group || row.release_group_snapshot || '',
    isR2R: isR2RReleaseGroup(row.current_release_group || row.release_group_snapshot || ''),
    reporterEmail: row.reporter_email,
    reporterRole: row.reporter_role,
    operatingSystem: row.operating_system,
    r2rToolsInstalled: row.r2r_tools_installed,
    description: row.description,
    status: row.status,
    adminResponse: row.admin_response,
    adminRespondedBy: row.admin_responded_by,
    adminRespondedAt: row.admin_responded_at,
    resolvedAt: row.resolved_at,
    attachments: byTicket.get(row.id) || [],
    createdAt: row.created_at,
    updatedAt: row.updated_at
  }));
}

const ticketSelectSql = `
  SELECT
    tickets.*,
    products.name AS current_product_name,
    products.active AS product_active,
    COALESCE(NULLIF(release_groups.name, ''), products.release_group_name, '') AS current_release_group
  FROM tickets
  LEFT JOIN products ON products.id = tickets.product_id
  LEFT JOIN release_groups ON release_groups.id = products.release_group_id
`;

export function getTicketById(db = getDatabase(), id) {
  if (!id || typeof id !== 'string') return null;
  const row = db.prepare(`${ticketSelectSql} WHERE tickets.id = ?`).get(id);
  return row ? hydrateRows(db, [row])[0] : null;
}

export function getProductForTicket(db = getDatabase(), productId) {
  if (!productId || typeof productId !== 'string') return null;
  return db.prepare(`
    SELECT
      products.id,
      products.name,
      COALESCE(NULLIF(release_groups.name, ''), products.release_group_name, '') AS release_group
    FROM products
    LEFT JOIN release_groups ON release_groups.id = products.release_group_id
    WHERE products.id = ? AND products.active = 1
  `).get(productId) || null;
}

export function createTicket(db = getDatabase(), { productId, reporterEmail, reporterRole, input }) {
  const email = typeof reporterEmail === 'string' ? reporterEmail.trim().toLowerCase() : '';
  if (!email) throw new TicketValidationError('A valid account email is required.', 401);
  const role = reporterRole === 'admin' ? 'admin' : 'user';
  const product = getProductForTicket(db, productId);
  if (!product) throw new TicketValidationError('Active product not found.', 404);

  const existingOpen = db.prepare(`
    SELECT id FROM tickets
    WHERE product_id = ? AND reporter_email = ? AND status IN ('open', 'in_progress')
    LIMIT 1
  `).get(product.id, email);
  if (existingOpen) {
    throw new TicketValidationError('You already have an open ticket for this product. Edit your existing ticket instead.', 409);
  }

  const requireR2r = isR2RReleaseGroup(product.release_group);
  const normalized = normalizeTicketInput(input, { requireR2r });
  const now = new Date().toISOString();
  const id = randomUUID();

  const insert = db.transaction(() => {
    const ticketNumber = db.prepare('SELECT COALESCE(MAX(ticket_number), 0) + 1 AS next FROM tickets').get().next;
    db.prepare(`
      INSERT INTO tickets (
        id, ticket_number, product_id, product_name, release_group_snapshot,
        reporter_email, reporter_role, operating_system, r2r_tools_installed,
        description, status, admin_response, admin_responded_by, admin_responded_at,
        resolved_at, created_at, updated_at
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'open', '', '', NULL, NULL, ?, ?)
    `).run(
      id,
      ticketNumber,
      product.id,
      product.name,
      product.release_group || '',
      email,
      role,
      normalized.operatingSystem,
      normalized.r2rToolsInstalled,
      normalized.description,
      now,
      now
    );

    // Notify admins when a standard user raises a ticket (or notify fellow admins if another admin raises one).
    notifyAdmins(db, {
      excludeEmail: role === 'admin' ? email : '',
      kind: 'ticket_created',
      title: `New ticket #${ticketNumber} · ${product.name}`,
      body: `${email}: ${summarize(normalized.description)}`,
      ticketId: id,
      productId: product.id,
      createdBy: email
    });
  });
  insert();

  return getTicketById(db, id);
}

export function updateTicketByReporter(db = getDatabase(), ticketId, reporterEmail, reporterRole, input) {
  const email = typeof reporterEmail === 'string' ? reporterEmail.trim().toLowerCase() : '';
  const row = db.prepare(`${ticketSelectSql} WHERE tickets.id = ?`).get(ticketId);
  if (!row) throw new TicketValidationError('Ticket not found.', 404);
  if (row.reporter_email !== email) {
    throw new TicketValidationError('You can only edit tickets you raised.', 403);
  }
  if (!isOpenTicketStatus(row.status)) {
    throw new TicketValidationError('Resolved or closed tickets cannot be edited. Raise a new ticket if the issue persists.', 409);
  }

  const requireR2r = isR2RReleaseGroup(row.current_release_group || row.release_group_snapshot || '');
  const normalized = normalizeTicketInput(input, { requireR2r });
  const now = new Date().toISOString();

  const update = db.transaction(() => {
    db.prepare(`
      UPDATE tickets
      SET operating_system = ?, r2r_tools_installed = ?, description = ?, updated_at = ?
      WHERE id = ?
    `).run(normalized.operatingSystem, normalized.r2rToolsInstalled, normalized.description, now, ticketId);

    if (reporterRole !== 'admin') {
      notifyAdmins(db, {
        kind: 'ticket_updated',
        title: `Ticket #${row.ticket_number} updated · ${row.current_product_name || row.product_name}`,
        body: `${email} updated the report: ${summarize(normalized.description)}`,
        ticketId,
        productId: row.product_id,
        createdBy: email
      });
    }
  });
  update();

  return getTicketById(db, ticketId);
}

export function updateTicketByAdmin(db = getDatabase(), ticketId, adminEmail, input) {
  const actor = typeof adminEmail === 'string' ? adminEmail.trim().toLowerCase() : '';
  const row = db.prepare(`${ticketSelectSql} WHERE tickets.id = ?`).get(ticketId);
  if (!row) throw new TicketValidationError('Ticket not found.', 404);

  const normalized = normalizeAdminTicketUpdate(input);
  const now = new Date().toISOString();
  const statusChanged = row.status !== normalized.status;
  const responseChanged = row.admin_response !== normalized.adminResponse;
  const resolvedAt = isOpenTicketStatus(normalized.status)
    ? null
    : (row.resolved_at || now);
  const adminRespondedBy = responseChanged ? actor : row.admin_responded_by;
  const adminRespondedAt = responseChanged ? (normalized.adminResponse ? now : null) : row.admin_responded_at;

  const update = db.transaction(() => {
    db.prepare(`
      UPDATE tickets
      SET status = ?, admin_response = ?, admin_responded_by = ?, admin_responded_at = ?, resolved_at = ?, updated_at = ?
      WHERE id = ?
    `).run(
      normalized.status,
      normalized.adminResponse,
      adminRespondedBy,
      adminRespondedAt,
      resolvedAt,
      now,
      ticketId
    );

    if (row.reporter_email !== actor && (statusChanged || responseChanged)) {
      const productName = row.current_product_name || row.product_name;
      const title = statusChanged
        ? `Ticket #${row.ticket_number} (${productName}) — ${statusLabel(normalized.status)}`
        : `Response on ticket #${row.ticket_number} · ${productName}`;
      const body = normalized.adminResponse
        ? summarize(normalized.adminResponse, 300)
        : `Status updated to ${statusLabel(normalized.status)}.`;
      createNotification(db, {
        recipientEmail: row.reporter_email,
        kind: 'ticket_response',
        title,
        body,
        ticketId,
        productId: row.product_id,
        createdBy: actor
      });
    }
  });
  update();

  return getTicketById(db, ticketId);
}

export function listTicketsForUser(db = getDatabase(), email) {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalized) return [];
  const rows = db.prepare(`
    ${ticketSelectSql}
    WHERE tickets.reporter_email = ?
    ORDER BY
      CASE WHEN tickets.status IN ('open', 'in_progress') THEN 0 ELSE 1 END,
      tickets.updated_at DESC,
      tickets.ticket_number DESC
  `).all(normalized);
  return hydrateRows(db, rows);
}

export function getOpenTicketMapForUser(db = getDatabase(), email) {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (!normalized) return {};
  const rows = db.prepare(`
    ${ticketSelectSql}
    WHERE tickets.reporter_email = ? AND tickets.status IN ('open', 'in_progress') AND tickets.product_id IS NOT NULL
    ORDER BY tickets.updated_at DESC
  `).all(normalized);
  const tickets = hydrateRows(db, rows);
  const map = {};
  for (const ticket of tickets) {
    if (!map[ticket.productId]) map[ticket.productId] = ticket;
  }
  return map;
}

export function getAdminTicketCounts(db = getDatabase(), adminEmail = '') {
  const normalized = typeof adminEmail === 'string' ? adminEmail.trim().toLowerCase() : '';
  const allOpen = db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE status IN ('open', 'in_progress')").get().count;
  const openOnly = db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE status = 'open'").get().count;
  const inProgress = db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE status = 'in_progress'").get().count;
  const userOpen = db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE status IN ('open', 'in_progress') AND reporter_role = 'user'").get().count;
  const mineOpen = normalized
    ? db.prepare("SELECT COUNT(*) AS count FROM tickets WHERE status IN ('open', 'in_progress') AND reporter_email = ?").get(normalized).count
    : 0;
  return { totalOpenCount: allOpen, openCount: openOnly, inProgressCount: inProgress, userOpenCount: userOpen, mineOpenCount: mineOpen };
}

export function listTicketsForAdmin(db = getDatabase(), { status = 'active', scope = 'all', adminEmail = '' } = {}) {
  const clauses = [];
  const params = [];

  if (status === 'active') {
    clauses.push("tickets.status IN ('open', 'in_progress')");
  } else if (VALID_STATUS.has(status)) {
    clauses.push('tickets.status = ?');
    params.push(status);
  }

  const normalizedAdmin = typeof adminEmail === 'string' ? adminEmail.trim().toLowerCase() : '';
  if (scope === 'users') {
    clauses.push("tickets.reporter_role = 'user'");
  } else if (scope === 'mine' && normalizedAdmin) {
    clauses.push('tickets.reporter_email = ?');
    params.push(normalizedAdmin);
  }

  const where = clauses.length ? `WHERE ${clauses.join(' AND ')}` : '';
  const rows = db.prepare(`
    ${ticketSelectSql}
    ${where}
    ORDER BY
      CASE WHEN tickets.status = 'open' THEN 0 WHEN tickets.status = 'in_progress' THEN 1 WHEN tickets.status = 'resolved' THEN 2 ELSE 3 END,
      tickets.updated_at DESC,
      tickets.ticket_number DESC
  `).all(...params);

  return {
    tickets: hydrateRows(db, rows),
    counts: getAdminTicketCounts(db, normalizedAdmin)
  };
}

export function countTicketAttachments(db = getDatabase(), ticketId) {
  return db.prepare('SELECT COUNT(*) AS count FROM ticket_attachments WHERE ticket_id = ?').get(ticketId).count;
}

export async function addTicketAttachment(db = getDatabase(), dataDirectory, ticketId, buffer, filename) {
  const existingCount = countTicketAttachments(db, ticketId);
  if (existingCount >= MAX_TICKET_ATTACHMENTS) {
    throw new TicketValidationError(`You can attach up to ${MAX_TICKET_ATTACHMENTS} JPG screenshots per ticket.`, 400);
  }
  const storedPath = await storeTicketAttachment(dataDirectory, ticketId, buffer);
  const id = randomUUID();
  const originalName = sanitizeAttachmentName(filename);
  const createdAt = new Date().toISOString();
  try {
    db.prepare(`
      INSERT INTO ticket_attachments (id, ticket_id, original_name, stored_path, size_bytes, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(id, ticketId, originalName, storedPath, buffer.length, createdAt);
    db.prepare('UPDATE tickets SET updated_at = ? WHERE id = ?').run(createdAt, ticketId);
  } catch (error) {
    await removeStoredTicketAttachment(dataDirectory, storedPath).catch(() => {});
    throw error;
  }
  return {
    id,
    name: originalName,
    sizeBytes: buffer.length,
    createdAt,
    url: `/api/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(id)}`
  };
}

export async function removeTicketAttachment(db = getDatabase(), dataDirectory, ticketId, attachmentId) {
  const row = db.prepare('SELECT id, stored_path FROM ticket_attachments WHERE id = ? AND ticket_id = ?').get(attachmentId, ticketId);
  if (!row) return false;
  db.prepare('DELETE FROM ticket_attachments WHERE id = ? AND ticket_id = ?').run(attachmentId, ticketId);
  db.prepare('UPDATE tickets SET updated_at = ? WHERE id = ?').run(new Date().toISOString(), ticketId);
  await removeStoredTicketAttachment(dataDirectory, row.stored_path).catch(() => {});
  return true;
}
