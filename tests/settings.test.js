import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDatabaseForTests, getDatabase, openDatabase } from '../src/lib/server/database.js';
import { getEurToGbpRate, normalizeEurToGbpRate, setEurToGbpRate, SettingsValidationError } from '../src/lib/server/settings.js';
import { GET, PUT } from '../src/routes/api/admin/settings/+server.js';

const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
const userLocals = { access: { configured: true, authenticated: true, role: 'user' } };

test('EUR to GBP rate is validated, stored, and cleared', () => {
  const db = openDatabase(':memory:');
  try {
    assert.equal(getEurToGbpRate(db), null);
    assert.equal(normalizeEurToGbpRate('0.85551'), 0.8555);
    assert.throws(() => normalizeEurToGbpRate(0), SettingsValidationError);
    assert.throws(() => normalizeEurToGbpRate(-1), SettingsValidationError);
    assert.throws(() => normalizeEurToGbpRate('abc'), SettingsValidationError);
    assert.throws(() => normalizeEurToGbpRate({}), SettingsValidationError);
    assert.equal(setEurToGbpRate(db, '0.86'), 0.86);
    assert.equal(getEurToGbpRate(db), 0.86);
    assert.equal(setEurToGbpRate(db, ''), null);
    assert.equal(getEurToGbpRate(db), null);
  } finally {
    db.close();
  }
});

test('settings endpoint is admin-only, same-origin for writes, and persists the rate', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-settings-test-'));
  const previousDataDirectory = process.env.SOUNDVAULT_DATA_DIR;
  const previousDatabasePath = process.env.SOUNDVAULT_DB_PATH;
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  try {
    const put = (body, origin = 'https://catalog.example.invalid') => new Request('https://catalog.example.invalid/api/admin/settings', {
      method: 'PUT',
      headers: { Origin: origin, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    assert.equal(GET({ locals: userLocals }).status, 403);
    assert.equal((await PUT({ request: put({ eurToGbpRate: 0.85 }), locals: userLocals })).status, 403);
    assert.equal((await PUT({ request: put({ eurToGbpRate: 0.85 }, 'https://evil.example.invalid'), locals: adminLocals })).status, 403);

    const saved = await PUT({ request: put({ eurToGbpRate: '0.85' }), locals: adminLocals });
    assert.equal(saved.status, 200);
    assert.equal((await saved.json()).eurToGbpRate, 0.85);
    assert.equal((await (await GET({ locals: adminLocals })).json()).eurToGbpRate, 0.85);

    const invalid = await PUT({ request: put({ eurToGbpRate: -3 }), locals: adminLocals });
    assert.equal(invalid.status, 400);
    assert.equal(getDatabase().prepare("SELECT COUNT(*) AS n FROM settings WHERE key = 'eur_to_gbp_rate'").get().n, 1);
  } finally {
    closeDatabaseForTests();
    if (previousDataDirectory === undefined) delete process.env.SOUNDVAULT_DATA_DIR;
    else process.env.SOUNDVAULT_DATA_DIR = previousDataDirectory;
    if (previousDatabasePath === undefined) delete process.env.SOUNDVAULT_DB_PATH;
    else process.env.SOUNDVAULT_DB_PATH = previousDatabasePath;
    await rm(directory, { recursive: true, force: true });
  }
});

test('euro amounts convert to whole pounds using the admin rate', async () => {
  const { eurToWholePounds } = await import('../src/lib/currency.js');
  assert.equal(eurToWholePounds(200, 0.85), 170);
  assert.equal(eurToWholePounds(10, 0.86), 9);   // 8.6 rounds to 9
  assert.equal(eurToWholePounds(10, 0.84), 8);   // 8.4 rounds to 8
  assert.equal(eurToWholePounds('99.99', 0.5), 50);
  assert.equal(eurToWholePounds(100, null), null);
  assert.equal(eurToWholePounds('', 0.85), null);
});
