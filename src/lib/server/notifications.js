import { randomUUID } from 'node:crypto';
import { getDatabase } from './database.js';
import { configuredAdminEmails, configuredUserEmails } from './personal-status.js';

export const NOTIFICATION_KINDS = ['ticket_created', 'ticket_updated', 'ticket_response', 'announcement', 'general', 'wish_added', 'wish_available', 'wish_declined'];

function normalizeEmail(email) {
  return typeof email === 'string' ? email.trim().toLowerCase() : '';
}

function cleanText(value, maxLength) {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

export function createNotification(db = getDatabase(), {
  recipientEmail,
  kind,
  title,
  body = '',
  ticketId = null,
  productId = null,
  wishId = null,
  createdBy = ''
}) {
  const recipient = normalizeEmail(recipientEmail);
  if (!recipient) return null;
  if (!NOTIFICATION_KINDS.includes(kind)) throw new Error(`Unsupported notification kind: ${kind}`);
  const cleanTitle = cleanText(title, 200);
  if (!cleanTitle) throw new Error('Notification title is required.');
  const id = randomUUID();
  const createdAt = new Date().toISOString();
  db.prepare(`
    INSERT INTO notifications (id, recipient_email, kind, title, body, ticket_id, product_id, wish_id, created_by, read_at, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(id, recipient, kind, cleanTitle, cleanText(body, 2000), ticketId || null, productId || null, wishId || null, normalizeEmail(createdBy), createdAt);
  return {
    id,
    recipientEmail: recipient,
    kind,
    title: cleanTitle,
    body: cleanText(body, 2000),
    ticketId: ticketId || null,
    productId: productId || null,
    wishId: wishId || null,
    createdBy: normalizeEmail(createdBy),
    readAt: null,
    createdAt
  };
}

export function notifyAdmins(db = getDatabase(), {
  excludeEmail = '',
  kind,
  title,
  body = '',
  ticketId = null,
  productId = null,
  wishId = null,
  createdBy = ''
}) {
  const excluded = normalizeEmail(excludeEmail);
  const recipients = configuredAdminEmails().filter((email) => email !== excluded);
  const created = [];
  for (const recipientEmail of recipients) {
    const item = createNotification(db, { recipientEmail, kind, title, body, ticketId, productId, wishId, createdBy });
    if (item) created.push(item);
  }
  return created;
}

// Reusable helper for future in-app news or general user messages.
export function broadcastNotification(db = getDatabase(), {
  kind = 'announcement',
  title,
  body = '',
  createdBy = '',
  excludeEmail = ''
}) {
  if (!['announcement', 'general'].includes(kind)) {
    throw new Error('Broadcast notifications must use kind announcement or general.');
  }
  const excluded = normalizeEmail(excludeEmail);
  const recipients = configuredUserEmails().filter((email) => email !== excluded);
  const insertAll = db.transaction(() => {
    const created = [];
    for (const recipientEmail of recipients) {
      const item = createNotification(db, { recipientEmail, kind, title, body, createdBy });
      if (item) created.push(item);
    }
    return created;
  });
  return insertAll();
}

export function getUnreadNotificationCount(db = getDatabase(), email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return 0;
  return db.prepare('SELECT COUNT(*) AS count FROM notifications WHERE recipient_email = ? AND read_at IS NULL').get(normalized).count;
}

export function listNotificationsForUser(db = getDatabase(), email, { limit = 40 } = {}) {
  const normalized = normalizeEmail(email);
  if (!normalized) return { notifications: [], unreadCount: 0 };
  const safeLimit = Math.max(1, Math.min(100, Number(limit) || 40));
  const rows = db.prepare(`
    SELECT id, kind, title, body, ticket_id, product_id, wish_id, created_by, read_at, created_at
    FROM notifications
    WHERE recipient_email = ?
    ORDER BY created_at DESC, rowid DESC
    LIMIT ?
  `).all(normalized, safeLimit);
  return {
    notifications: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      title: row.title,
      body: row.body,
      ticketId: row.ticket_id,
      productId: row.product_id,
      wishId: row.wish_id,
      createdBy: row.created_by,
      readAt: row.read_at,
      createdAt: row.created_at
    })),
    unreadCount: getUnreadNotificationCount(db, normalized)
  };
}

export function markNotificationRead(db = getDatabase(), id, email) {
  const normalized = normalizeEmail(email);
  if (!id || !normalized) return false;
  const now = new Date().toISOString();
  const result = db.prepare(`
    UPDATE notifications
    SET read_at = COALESCE(read_at, ?)
    WHERE id = ? AND recipient_email = ?
  `).run(now, id, normalized);
  return result.changes > 0;
}

export function markAllNotificationsRead(db = getDatabase(), email) {
  const normalized = normalizeEmail(email);
  if (!normalized) return 0;
  const now = new Date().toISOString();
  const result = db.prepare(`
    UPDATE notifications
    SET read_at = ?
    WHERE recipient_email = ? AND read_at IS NULL
  `).run(now, normalized);
  return result.changes;
}
