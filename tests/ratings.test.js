import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDatabaseForTests, getDatabase } from '../src/lib/server/database.js';
import { GET as getAccounts, PUT as updateAccount } from '../src/routes/api/admin/accounts/+server.js';
import { GET as getRatings, PUT as updateRating } from '../src/routes/api/me/product-ratings/+server.js';
import { GET as getCatalog } from '../src/routes/api/catalog/+server.js';

const admin = { access: { configured: true, authenticated: true, role: 'admin', email: 'admin@example.test' } };
const user = { access: { configured: true, authenticated: true, role: 'user', email: 'person@example.test' } };
const anon = { access: { configured: true, authenticated: true, role: 'user', email: 'other@example.test' } };

test('ratings need provisioning, validate input, and compute community averages', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-ratings-'));
  const old = { dir: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH, admins: process.env.SOUNDVAULT_ADMIN_EMAILS, users: process.env.SOUNDVAULT_USER_EMAILS };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  process.env.SOUNDVAULT_ADMIN_EMAILS = 'admin@example.test';
  process.env.SOUNDVAULT_USER_EMAILS = 'person@example.test, other@example.test';
  const request = (url, method, body, origin = 'https://catalog.example.test') => new Request(url, { method, headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const db = getDatabase();
    db.prepare(`INSERT INTO products (id, relative_path, name, created_at, updated_at) VALUES ('p1', 'folder/p1', 'Product', ?, ?)`).run(new Date().toISOString(), new Date().toISOString());
    const putRating = (identity, body, origin) => updateRating({ locals: identity, request: request('https://catalog.example.test/api/me/product-ratings', 'PUT', body, origin) });

    // Not provisioned yet: readable flag, but no writes.
    assert.equal((await getRatings({ locals: user })).status, 200);
    assert.deepEqual(await (await getRatings({ locals: user })).json(), { enabled: false, ratings: {} });
    assert.equal((await putRating(user, { productId: 'p1', rating: 4 })).status, 403);

    // An admin provisions both standard accounts (same gate as personal tracking).
    for (const email of [user.access.email, anon.access.email]) {
      assert.equal((await updateAccount({ locals: admin, request: request('https://catalog.example.test/api/admin/accounts', 'PUT', { email, enabled: true }) })).status, 200);
    }
    assert.equal((await getAccounts({ locals: admin })).status, 200);
    assert.equal((await (await getRatings({ locals: user })).json()).enabled, true);

    // Input validation: whole numbers 1-5 only, active products only, same origin only.
    for (const rating of [0, 6, 2.5, 'four']) {
      assert.equal((await putRating(user, { productId: 'p1', rating })).status, 400);
    }
    assert.equal((await putRating(user, { productId: 'missing', rating: 3 })).status, 404);
    assert.equal((await putRating(user, { productId: 'p1', rating: 3 }, 'https://evil.example.test')).status, 403);

    // Two accounts rate: the community average includes both.
    const first = await (await putRating(user, { productId: 'p1', rating: 4 })).json();
    assert.deepEqual(first, { productId: 'p1', rating: 4, ratingAverage: 4, ratingCount: 1 });
    const second = await (await putRating(anon, { productId: 'p1', rating: 2 })).json();
    assert.deepEqual(second, { productId: 'p1', rating: 2, ratingAverage: 3, ratingCount: 2 });

    // Re-rating replaces without adding a row.
    await putRating(anon, { productId: 'p1', rating: 3 });
    assert.equal((await (await putRating(anon, { productId: 'p1', rating: 2 })).json()).ratingCount, 2);

    // Each account sees its own rating in the catalog payload, plus the shared average.
    const userCatalog = await (await getCatalog({ locals: user })).json();
    const userProduct = userCatalog.products.find((product) => product.id === 'p1');
    assert.equal(userProduct.myRating, 4);
    assert.equal(userProduct.ratingAverage, 3);
    assert.equal(userProduct.ratingCount, 2);
    const anonCatalog = await (await getCatalog({ locals: anon })).json();
    assert.equal(anonCatalog.products.find((product) => product.id === 'p1').myRating, 2);
    assert.deepEqual((await (await getRatings({ locals: user })).json()).ratings, { p1: 4 });

    // Clearing a rating drops it from the average; when only one rater remains the
    // community average equals that account's own rating (the agreed fallback).
    const cleared = await (await putRating(anon, { productId: 'p1', rating: null })).json();
    assert.equal(cleared.rating, null);
    assert.equal(cleared.ratingAverage, 4);
    assert.equal(cleared.ratingCount, 1);
    const fallbackCatalog = await (await getCatalog({ locals: user })).json();
    const fallbackProduct = fallbackCatalog.products.find((product) => product.id === 'p1');
    assert.equal(fallbackProduct.myRating, fallbackProduct.ratingAverage);
    assert.equal(fallbackProduct.ratingCount, 1);

    // Disabling an account blocks new ratings but keeps the stored rows.
    await updateAccount({ locals: admin, request: request('https://catalog.example.test/api/admin/accounts', 'PUT', { email: user.access.email, enabled: false }) });
    assert.equal((await (await getRatings({ locals: user })).json()).enabled, false);
    assert.equal((await putRating(user, { productId: 'p1', rating: 1 })).status, 403);
    assert.equal(db.prepare('SELECT rating FROM product_ratings WHERE email = ? AND product_id = ?').get(user.access.email, 'p1').rating, 4);
  } finally {
    closeDatabaseForTests();
    for (const [key, value] of Object.entries({ SOUNDVAULT_DATA_DIR: old.dir, SOUNDVAULT_DB_PATH: old.db, SOUNDVAULT_ADMIN_EMAILS: old.admins, SOUNDVAULT_USER_EMAILS: old.users })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
});
