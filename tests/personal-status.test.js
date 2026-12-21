import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDatabaseForTests, getDatabase } from '../src/lib/server/database.js';
import { GET as getAccounts, PUT as updateAccount } from '../src/routes/api/admin/accounts/+server.js';
import { GET as getStatuses, PUT as updateStatus } from '../src/routes/api/me/product-status/+server.js';
import { GET as getCatalog } from '../src/routes/api/catalog/+server.js';

const admin = { access: { configured: true, authenticated: true, role: 'admin', email: 'admin@example.test' } };
const user = { access: { configured: true, authenticated: true, role: 'user', email: 'person@example.test' } };
const anon = { access: { configured: true, authenticated: true, role: 'user', email: 'other@example.test' } };

test('admins provision allowed emails; product status is private, exclusive, and retained when disabled', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-personal-status-'));
  const old = { dir: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH, admins: process.env.SOUNDVAULT_ADMIN_EMAILS, users: process.env.SOUNDVAULT_USER_EMAILS };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  process.env.SOUNDVAULT_ADMIN_EMAILS = 'admin@example.test';
  process.env.SOUNDVAULT_USER_EMAILS = 'person@example.test, other@example.test';
  const request = (url, method, body, origin = 'https://catalog.example.test') => new Request(url, { method, headers: { Origin: origin, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  try {
    const db = getDatabase();
    db.prepare(`INSERT INTO products (id, relative_path, name, created_at, updated_at) VALUES ('p1', 'folder/p1', 'Product', ?, ?)`).run(new Date().toISOString(), new Date().toISOString());
    assert.equal((await getAccounts({ locals: user })).status, 403);
    assert.equal((await updateAccount({ locals: admin, request: request('https://catalog.example.test/api/admin/accounts', 'PUT', { email: 'not-allowed@example.test', enabled: true }) })).status, 400);
    assert.equal((await updateAccount({ locals: admin, request: request('https://catalog.example.test/api/admin/accounts', 'PUT', { email: user.access.email, enabled: true }, 'https://evil.example.test') })).status, 403);
    assert.equal((await updateAccount({ locals: admin, request: request('https://catalog.example.test/api/admin/accounts', 'PUT', { email: user.access.email, enabled: true }) })).status, 200);
    assert.equal((await (await getStatuses({ locals: user })).json()).enabled, true);
    assert.equal((await updateStatus({ locals: anon, request: request('https://catalog.example.test/api/me/product-status', 'PUT', { productId: 'p1', status: 'installed' }) })).status, 403);
    const putStatus = (status) => updateStatus({ locals: user, request: request('https://catalog.example.test/api/me/product-status', 'PUT', { productId: 'p1', status }) });
    assert.equal((await putStatus('interested')).status, 200);
    assert.equal((await (await putStatus('installed')).json()).status, 'installed');
    assert.deepEqual((await (await getStatuses({ locals: user })).json()).statuses, { p1: 'installed' });
    const userCatalog = await (await getCatalog({ locals: user })).json();
    assert.equal(userCatalog.products.find((product) => product.id === 'p1').personalStatus, 'installed');
    const otherCatalog = await (await getCatalog({ locals: anon })).json();
    assert.equal(otherCatalog.products.find((product) => product.id === 'p1').personalStatus, null);
    assert.deepEqual((await (await getStatuses({ locals: anon })).json()).statuses, {});
    await updateAccount({ locals: admin, request: request('https://catalog.example.test/api/admin/accounts', 'PUT', { email: user.access.email, enabled: false }) });
    assert.equal((await (await getStatuses({ locals: user })).json()).enabled, false);
    assert.equal(db.prepare('SELECT status FROM personal_product_status WHERE email = ? AND product_id = ?').get(user.access.email, 'p1').status, 'installed');
  } finally {
    closeDatabaseForTests();
    for (const [key, value] of Object.entries({ SOUNDVAULT_DATA_DIR: old.dir, SOUNDVAULT_DB_PATH: old.db, SOUNDVAULT_ADMIN_EMAILS: old.admins, SOUNDVAULT_USER_EMAILS: old.users })) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
});
