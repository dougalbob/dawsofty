import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDatabaseForTests, getDatabase } from '../src/lib/server/database.js';
import { getProductDownloadCounts, recordProductDownload } from '../src/lib/server/product-downloads.js';
import { POST } from '../src/routes/api/me/product-download/+server.js';

const admin = { access: { authenticated: true, role: 'admin', email: 'admin@example.test' } };
const user = { access: { authenticated: true, role: 'user', email: 'person@example.test' } };

test('multipart parts count as one product download per user in the dedupe window', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-product-downloads-'));
  const old = { dir: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  const request = (body) => new Request('https://catalog.example.test/api/me/product-download', {
    method: 'POST', headers: { Origin: 'https://catalog.example.test', 'Content-Type': 'application/json' }, body: JSON.stringify(body)
  });
  try {
    const db = getDatabase();
    const files = [{ name: 'pack.part1.rar' }, { name: 'pack.part2.rar' }, { name: 'pack.part3.rar' }];
    db.prepare('INSERT INTO products (id, relative_path, name, files_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run('p1', 'packs/pack', 'Pack', JSON.stringify(files), new Date().toISOString(), new Date().toISOString());
    const start = new Date('2026-12-21T12:00:00.000Z');
    assert.deepEqual(recordProductDownload('p1', user.access.email, db, start), { recorded: true });
    assert.deepEqual(recordProductDownload('p1', user.access.email, db, new Date(start.getTime() + 60_000)), { recorded: false });
    assert.deepEqual(getProductDownloadCounts('p1', user.access.email, 'user', db), { total: null, mine: 1 });
    assert.deepEqual(getProductDownloadCounts('p1', admin.access.email, 'admin', db), { total: 1, mine: 0 });
    assert.deepEqual(recordProductDownload('p1', user.access.email, db, new Date(start.getTime() + 31 * 60_000)), { recorded: true });
    assert.deepEqual(getProductDownloadCounts('p1', admin.access.email, 'admin', db), { total: 2, mine: 0 });
    assert.equal((await POST({ locals: user, request: request({ productId: 'p1' }) })).status, 200);
    assert.equal((await POST({ locals: { access: { ...user.access, email: 'other@example.test' } }, request: request({ productId: 'missing' }) })).status, 404);
    assert.equal((await POST({ locals: user, request: request({ productId: 'p1' }) })).status, 200);
  } finally {
    closeDatabaseForTests();
    if (old.dir === undefined) delete process.env.SOUNDVAULT_DATA_DIR; else process.env.SOUNDVAULT_DATA_DIR = old.dir;
    if (old.db === undefined) delete process.env.SOUNDVAULT_DB_PATH; else process.env.SOUNDVAULT_DB_PATH = old.db;
    await rm(directory, { recursive: true, force: true });
  }
});
