import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { openDatabase } from '../src/lib/server/database.js';
import { listNotificationsForUser } from '../src/lib/server/notifications.js';
import {
  createWish,
  listWishes,
  removeWish,
  setWishInterest,
  setWishStatus,
  updateWish
} from '../src/lib/server/wishlist.js';
import { checkWishInput, findDuplicateWish } from '../src/lib/wishlist.js';
import { PUT as adminStatusRoute } from '../src/routes/api/admin/wishlist/[id]/+server.js';
import { POST as createRoute } from '../src/routes/api/wishlist/+server.js';

const admin = { email: 'admin@example.test', role: 'admin' };
const alice = { email: 'alice.smith@example.test', role: 'user' };
const bob = { email: 'bob@example.test', role: 'user' };
const input = { name: 'Big Synth', developer: 'Acme Audio', url: 'example.test/big-synth' };

function withDatabase(fn) {
  const previous = process.env.SOUNDVAULT_ADMIN_EMAILS;
  process.env.SOUNDVAULT_ADMIN_EMAILS = admin.email;
  const db = openDatabase(':memory:');
  try {
    fn(db);
  } finally {
    db.close();
    if (previous === undefined) delete process.env.SOUNDVAULT_ADMIN_EMAILS;
    else process.env.SOUNDVAULT_ADMIN_EMAILS = previous;
  }
}

const notes = (db, user) => listNotificationsForUser(db, user.email).notifications;
const fails = (status, fn) => assert.throws(fn, (error) => error.status === status);

test('wish input requires name, developer and a web address', () => {
  assert.equal(checkWishInput(input).value.url, 'https://example.test/big-synth');
  for (const bad of [{ name: '' }, { developer: ' ' }, { url: '' }, { url: 'javascript:alert(1)' }, { url: 'nonsense' }]) {
    assert.notEqual(checkWishInput({ ...input, ...bad }).problem, '', JSON.stringify(bad));
  }
  assert.ok(findDuplicateWish([{ id: '1', name: 'big-synth', url: '' }], input));
  assert.ok(findDuplicateWish([{ id: '1', name: 'Other', url: 'https://www.example.test/big-synth/' }], input));
  assert.equal(findDuplicateWish([{ id: '1', name: 'Other', url: 'https://example.test/other' }], input), null);
});

test('wishes are shared, show names without email domains, and tell admins', () => withDatabase((db) => {
  createWish(db, alice, input);
  const [seen] = listWishes(db, bob);
  assert.equal(seen.requestedBy, 'alice.smith');
  assert.equal(seen.isMine, false);
  assert.equal(JSON.stringify(seen).includes('@'), false);
  assert.equal(notes(db, admin)[0].kind, 'wish_added');
  fails(409, () => createWish(db, bob, input));
  createWish(db, bob, { ...input, allowDuplicate: true });
  assert.equal(listWishes(db, bob).length, 2);
}));

test('only the requester or an admin can change a wish, and shared wishes stay', () => withDatabase((db) => {
  const wish = createWish(db, alice, input);
  fails(403, () => updateWish(db, bob, wish.id, input));
  fails(403, () => removeWish(db, bob, wish.id));
  assert.equal(updateWish(db, alice, wish.id, { ...input, description: 'Please' }).description, 'Please');
  fails(409, () => setWishInterest(db, alice, wish.id, true));
  assert.deepEqual(setWishInterest(db, bob, wish.id, true).alsoWantedBy, ['bob']);
  fails(409, () => removeWish(db, alice, wish.id));
  setWishInterest(db, bob, wish.id, false);
  removeWish(db, alice, wish.id);
  assert.equal(listWishes(db, alice).length, 0);
}));

test('a status change notifies everyone interested once and can link a product', () => withDatabase((db) => {
  db.prepare("INSERT INTO products (id, relative_path, name, created_at, updated_at) VALUES ('p1', 'a/b', 'Big Synth v2', 'x', 'x')").run();
  const wish = createWish(db, alice, input);
  setWishInterest(db, bob, wish.id, true);
  fails(404, () => setWishStatus(db, admin, wish.id, { status: 'available', productId: 'missing' }));
  const done = setWishStatus(db, admin, wish.id, { status: 'available', productId: 'p1', note: 'Enjoy.' });
  assert.equal(done.productName, 'Big Synth v2');
  setWishStatus(db, admin, wish.id, { status: 'available', productId: 'p1' });
  for (const user of [alice, bob]) {
    assert.equal(notes(db, user).length, 1);
    assert.equal(notes(db, user)[0].kind, 'wish_available');
    assert.equal(notes(db, user)[0].wishId, wish.id);
    assert.match(notes(db, user)[0].body, /now available\. Enjoy\./);
  }
  fails(409, () => updateWish(db, alice, wish.id, input));
  fails(400, () => setWishStatus(db, admin, wish.id, { status: 'declined' }));
  setWishStatus(db, admin, wish.id, { status: 'declined', note: 'Not on sale.' });
  assert.equal(notes(db, alice)[0].kind, 'wish_declined');
  removeWish(db, admin, wish.id);
  assert.equal(notes(db, alice)[0].wishId, null);
}));

test('wish routes reject cross-origin requests and non-admin status changes', async () => {
  const origin = 'https://catalog.example.test';
  const locals = { access: { configured: true, authenticated: true, ...alice } };
  const request = (headers) => new Request(`${origin}/api/wishlist`, { method: 'POST', headers, body: '{}' });
  assert.equal((await createRoute({ request: request({}), locals })).status, 403);
  assert.equal((await adminStatusRoute({ request: request({ Origin: origin }), locals, params: { id: 'x' } })).status, 403);
});

test('an existing database gains wish notifications without losing old ones', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-wishlist-test-'));
  const filename = path.join(directory, 'db.sqlite');
  try {
    openDatabase(filename).close();
    const old = new Database(filename);
    old.exec(`
      DROP TABLE notifications;
      CREATE TABLE notifications (
        id TEXT PRIMARY KEY, recipient_email TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('ticket_created', 'ticket_updated', 'ticket_response', 'announcement', 'general')),
        title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', ticket_id TEXT, product_id TEXT,
        created_by TEXT NOT NULL DEFAULT '', read_at TEXT, created_at TEXT NOT NULL
      );
      INSERT INTO notifications (id, recipient_email, kind, title, created_at)
      VALUES ('n1', 'alice.smith@example.test', 'general', 'Kept', 'x');
    `);
    old.close();
    const db = openDatabase(filename);
    assert.equal(notes(db, alice)[0].title, 'Kept');
    const wish = createWish(db, bob, input);
    setWishStatus(db, admin, wish.id, { status: 'declined', note: 'No.' });
    assert.equal(notes(db, bob)[0].kind, 'wish_declined');
    db.close();
    openDatabase(filename).close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
