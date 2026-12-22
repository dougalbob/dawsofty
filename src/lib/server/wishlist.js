import { randomUUID } from 'node:crypto';
import {
  checkWishInput,
  displayName,
  findDuplicateWish,
  MAX_WISH_NOTE_LENGTH,
  WISH_STATUS_OPTIONS
} from '../wishlist.js';
import { getDatabase } from './database.js';
import { createNotification, notifyAdmins } from './notifications.js';

const VALID_STATUS = new Set(WISH_STATUS_OPTIONS.map((item) => item.value));

export class WishValidationError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'WishValidationError';
    this.status = status;
  }
}

const selectSql = `
  SELECT wishes.*, products.name AS available_product_name
  FROM wishes
  LEFT JOIN products ON products.id = wishes.available_product_id AND products.active = 1
`;

// Other people's full email addresses never leave the server; viewers only get display names.
function present(row, interested, viewer) {
  return {
    id: row.id,
    name: row.name,
    url: row.url,
    developer: row.developer,
    description: row.description,
    requestedBy: displayName(row.requester_email),
    alsoWantedBy: interested.map(displayName),
    isMine: row.requester_email === viewer.email,
    isInterested: interested.includes(viewer.email),
    status: row.status,
    note: row.admin_note,
    productId: row.available_product_name ? row.available_product_id : null,
    productName: row.available_product_name || '',
    createdAt: row.created_at
  };
}

function interestedEmails(db, wishId) {
  return db.prepare('SELECT email FROM wish_interest WHERE wish_id = ? ORDER BY created_at, rowid').all(wishId).map((row) => row.email);
}

function findRow(db, id) {
  const row = db.prepare(`${selectSql} WHERE wishes.id = ?`).get(id);
  if (!row) throw new WishValidationError('Wish not found. It may have been removed.', 404);
  return row;
}

function getWish(db, id, viewer) {
  return present(findRow(db, id), interestedEmails(db, id), viewer);
}

export function listWishes(db = getDatabase(), viewer) {
  const interest = new Map();
  for (const row of db.prepare('SELECT wish_id, email FROM wish_interest ORDER BY created_at, rowid').all()) {
    if (!interest.has(row.wish_id)) interest.set(row.wish_id, []);
    interest.get(row.wish_id).push(row.email);
  }
  return db.prepare(`${selectSql} ORDER BY wishes.created_at DESC, wishes.rowid DESC`).all()
    .map((row) => present(row, interest.get(row.id) || [], viewer));
}

function validInput(input) {
  const { problem, value } = checkWishInput(input);
  if (problem) throw new WishValidationError(problem);
  return value;
}

export function createWish(db = getDatabase(), viewer, input) {
  const value = validInput(input);
  if (input.allowDuplicate !== true && findDuplicateWish(listWishes(db, viewer), value)) {
    throw new WishValidationError('This looks like it is already on the wish list.', 409);
  }
  const id = randomUUID();
  const now = new Date().toISOString();
  db.transaction(() => {
    db.prepare(`
      INSERT INTO wishes (id, name, url, developer, description, requester_email, status, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, 'wanted', ?, ?)
    `).run(id, value.name, value.url, value.developer, value.description, viewer.email, now, now);
    notifyAdmins(db, {
      excludeEmail: viewer.email,
      kind: 'wish_added',
      title: `Wish list · ${value.name}`,
      body: `${displayName(viewer.email)} added ${value.name} by ${value.developer}.`,
      wishId: id,
      createdBy: viewer.email
    });
  })();
  return getWish(db, id, viewer);
}

// The requester may change their own wish while it is still wanted; admins may change any wish.
function assertCanChange(row, viewer) {
  if (viewer.role === 'admin') return;
  if (row.requester_email !== viewer.email) throw new WishValidationError('You can only change wishes you added.', 403);
  if (row.status !== 'wanted') throw new WishValidationError('Only an admin can change this wish now.', 409);
}

export function updateWish(db = getDatabase(), viewer, id, input) {
  assertCanChange(findRow(db, id), viewer);
  const value = validInput(input);
  db.prepare('UPDATE wishes SET name = ?, url = ?, developer = ?, description = ?, updated_at = ? WHERE id = ?')
    .run(value.name, value.url, value.developer, value.description, new Date().toISOString(), id);
  return getWish(db, id, viewer);
}

export function removeWish(db = getDatabase(), viewer, id) {
  assertCanChange(findRow(db, id), viewer);
  if (viewer.role !== 'admin' && interestedEmails(db, id).length) {
    throw new WishValidationError('Other people want this too, so only an admin can remove it.', 409);
  }
  db.prepare('DELETE FROM wishes WHERE id = ?').run(id);
}

export function setWishInterest(db = getDatabase(), viewer, id, interested) {
  const row = findRow(db, id);
  if (row.status !== 'wanted') throw new WishValidationError('This wish is no longer open.', 409);
  if (row.requester_email === viewer.email) throw new WishValidationError('You added this wish, so you are already counted.', 409);
  if (interested) {
    db.prepare('INSERT OR IGNORE INTO wish_interest (wish_id, email, created_at) VALUES (?, ?, ?)')
      .run(id, viewer.email, new Date().toISOString());
  } else {
    db.prepare('DELETE FROM wish_interest WHERE wish_id = ? AND email = ?').run(id, viewer.email);
  }
  return getWish(db, id, viewer);
}

export function setWishStatus(db = getDatabase(), viewer, id, input) {
  const status = input?.status;
  if (!VALID_STATUS.has(status)) throw new WishValidationError('Choose a valid wish status.');
  const note = status !== 'wanted' && typeof input.note === 'string' ? input.note.trim() : '';
  if (note.length > MAX_WISH_NOTE_LENGTH) throw new WishValidationError(`Note must be ${MAX_WISH_NOTE_LENGTH} characters or fewer.`);
  if (status === 'declined' && !note) throw new WishValidationError('Give a short reason for declining.');

  const row = findRow(db, id);
  let productId = null;
  if (status === 'available' && input.productId) {
    productId = db.prepare('SELECT id FROM products WHERE id = ? AND active = 1').get(String(input.productId))?.id;
    if (!productId) throw new WishValidationError('That library product was not found.', 404);
  }

  db.transaction(() => {
    db.prepare('UPDATE wishes SET status = ?, admin_note = ?, available_product_id = ?, updated_at = ? WHERE id = ?')
      .run(status, note, productId, new Date().toISOString(), id);
    // Only a change of status is news; editing the note or link does not notify again.
    if (status === row.status || status === 'wanted') return;
    const available = status === 'available';
    const headline = available
      ? `${row.name} from the wish list is now available.`
      : `${row.name} from the wish list was declined.`;
    for (const recipientEmail of new Set([row.requester_email, ...interestedEmails(db, id)])) {
      if (recipientEmail === viewer.email) continue;
      createNotification(db, {
        recipientEmail,
        kind: available ? 'wish_available' : 'wish_declined',
        title: `${available ? 'Now available' : 'Declined'} · ${row.name}`,
        body: note ? `${headline} ${note}` : headline,
        wishId: id,
        productId,
        createdBy: viewer.email
      });
    }
  })();
  return getWish(db, id, viewer);
}
