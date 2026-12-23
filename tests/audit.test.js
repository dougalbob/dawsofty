import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { auditMissing } from '../src/lib/audit.js';
import { closeDatabaseForTests, getDatabase } from '../src/lib/server/database.js';
import { londonToday } from '../src/lib/version-check.js';
import { GET as getAudit } from '../src/routes/api/admin/audit/+server.js';
import { PUT as saveProduct } from '../src/routes/api/admin/products/[id]/+server.js';

const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
const origin = 'https://catalog.example.invalid';

const complete = {
  image: '/api/products/example/image',
  description: 'Description',
  instructions: 'Instructions',
  date: '2026-01-15',
  maker: 'Developer',
  website: 'https://developer.example.invalid',
  productWebsite: 'https://product.example.invalid',
  releaseGroup: 'Group',
  currentValueGbp: 29,
  tags: [{ id: 'tag-1', name: 'Tag' }],
  versionCheckedOn: '2026-12-01'
};

test('a £0 current value is completed metadata', () => {
  assert.deepEqual(auditMissing(complete), []);
  assert.deepEqual(auditMissing({ ...complete, currentValueGbp: 0 }), []);
});

test('an unparseable version date is reported as missing, a UK-formatted one is not', () => {
  assert.deepEqual(auditMissing({ ...complete, date: '2.4.1' }), ['Version date']);
  assert.deepEqual(auditMissing({ ...complete, date: '2026' }), ['Version date']);
  assert.deepEqual(auditMissing({ ...complete, date: '15/01/2026' }), []);
  assert.deepEqual(auditMissing({ ...complete, date: '' }), ['Version date']);
});

test('a blank current value is reported as missing', () => {
  for (const currentValueGbp of [null, undefined, '']) {
    assert.deepEqual(auditMissing({ ...complete, currentValueGbp }), ['Current value']);
  }
});

test('every audited field is reported for an empty product', () => {
  assert.deepEqual(auditMissing({}), [
    'Product image', 'Description', 'Installation instructions', 'Version date', 'Developer',
    'Vendor website', 'Product website', 'Release group', 'Current value', 'At least one tag', 'Version date checked'
  ]);
});

test('the audit report lists products without a value, but not those saved as £0', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-audit-test-'));
  const previous = { data: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  try {
    const db = getDatabase();
    const now = new Date().toISOString();
    for (const [id, currentValueGbp] of [['free', 0], ['unpriced', null]]) {
      db.prepare(`INSERT INTO products (id, relative_path, name, active, image_path, created_at, updated_at)
        VALUES (?, ?, ?, 1, 'images/example.jpg', ?, ?)`).run(id, `Category/${id}`, id, now, now);
      const form = new FormData();
      form.append('metadata', JSON.stringify({
        description: 'Description', instructions: 'Instructions', softwareDate: '2026-01-15', developerName: 'Developer',
        developerWebsite: 'https://developer.example.invalid', productWebsite: 'https://product.example.invalid',
        releaseGroupName: 'Group', currentValueGbp, tags: ['Tag'], versionCheckedOn: londonToday()
      }));
      const saved = await saveProduct({
        params: { id },
        request: new Request(`${origin}/api/admin/products/${id}`, { method: 'PUT', headers: { Origin: origin }, body: form }),
        locals: adminLocals
      });
      assert.equal(saved.status, 200);
      assert.equal((await saved.json()).product.currentValueGbp, currentValueGbp);
    }

    const response = await getAudit({ locals: adminLocals, url: new URL(`${origin}/api/admin/audit`) });
    assert.equal(response.status, 200);
    const report = (await response.json()).products.map((product) => [product.id, product.missing]);
    assert.deepEqual(report, [['unpriced', ['Current value']]]);
  } finally {
    closeDatabaseForTests();
    for (const [key, value] of [['SOUNDVAULT_DATA_DIR', previous.data], ['SOUNDVAULT_DB_PATH', previous.db]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
});
