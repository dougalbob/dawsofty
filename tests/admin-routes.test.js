import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDatabaseForTests, getDatabase, openDatabase } from '../src/lib/server/database.js';
import { PUT } from '../src/routes/api/admin/products/[id]/+server.js';
import { GET as getDevelopers, POST as createDeveloper } from '../src/routes/api/admin/developers/+server.js';
import { GET as getUnmatched } from '../src/routes/api/admin/unmatched/+server.js';
import { POST as startScan } from '../src/routes/api/admin/scan/+server.js';
import { GET as getReleaseGroups, POST as createReleaseGroup } from '../src/routes/api/admin/release-groups/+server.js';
import { DELETE as deleteReleaseGroup, PUT as updateReleaseGroup } from '../src/routes/api/admin/release-groups/[id]/+server.js';
import { GET as getImage } from '../src/routes/api/products/[id]/image/+server.js';

const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };

async function setup() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-admin-route-test-'));
  const dbPath = path.join(directory, 'soundvault.sqlite');
  const previousDataDirectory = process.env.SOUNDVAULT_DATA_DIR;
  const previousDatabasePath = process.env.SOUNDVAULT_DB_PATH;
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = dbPath;

  const db = openDatabase(dbPath);
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO products (id, relative_path, name, active, created_at, updated_at)
    VALUES ('product-1', 'Category/Product', 'Product', 1, ?, ?)`).run(now, now);
  db.close();

  return async () => {
    closeDatabaseForTests();
    if (previousDataDirectory === undefined) delete process.env.SOUNDVAULT_DATA_DIR;
    else process.env.SOUNDVAULT_DATA_DIR = previousDataDirectory;
    if (previousDatabasePath === undefined) delete process.env.SOUNDVAULT_DB_PATH;
    else process.env.SOUNDVAULT_DB_PATH = previousDatabasePath;
    await rm(directory, { recursive: true, force: true });
  };
}

test('admin product endpoint persists validated metadata and JPG uploads', async () => {
  const cleanup = await setup();
  try {
    const form = new FormData();
    form.append('metadata', JSON.stringify({
      description: 'A saved product description',
      instructions: 'Install the plugin',
      softwareDate: '2026-02-01',
      releaseGroupName: 'Ultimate Series',
      currentValueGbp: 129.99,
      developerName: 'Sound Tools',
      developerWebsite: 'https://sound.example.invalid',
      productWebsite: 'https://sound.example.invalid/plugins/product',
      relatedUrls: ['https://sound.example.invalid/demo'],
      imageAction: 'replace'
    }));
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]);
    form.append('image', new Blob([jpeg], { type: 'image/jpeg' }), 'cover.jpg');

    const request = new Request('https://catalog.example.invalid/api/admin/products/product-1', {
      method: 'PUT',
      headers: { Origin: 'https://catalog.example.invalid' },
      body: form
    });
    const response = await PUT({ params: { id: 'product-1' }, request, locals: adminLocals });
    assert.equal(response.status, 200);
    const { product } = await response.json();
    assert.equal(product.description, 'A saved product description');
    assert.equal(product.maker, 'Sound Tools');
    assert.equal(product.website, 'https://sound.example.invalid/');
    assert.equal(product.productWebsite, 'https://sound.example.invalid/plugins/product');
    assert.equal(product.date, '2026-02-01');
    assert.equal(product.releaseGroup, 'Ultimate Series');
    assert.equal(product.currentValueGbp, 129.99);
    assert.equal(product.links.length, 1);
    assert.match(product.image, /^\/api\/products\/product-1\/image\?v=/);
    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS count FROM developers').get().count, 1);
    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS count FROM release_groups').get().count, 1);

    const imageResponse = await getImage({ params: { id: 'product-1' } });
    assert.equal(imageResponse.status, 200);
    assert.equal(imageResponse.headers.get('content-type'), 'image/jpeg');
    assert.deepEqual(new Uint8Array(await imageResponse.arrayBuffer()), jpeg);
  } finally {
    await cleanup();
  }
});

test('admin product endpoint rejects a version date that is not an ISO calendar date', async () => {
  const cleanup = await setup();
  try {
    for (const softwareDate of ['01/02/2026', '2026-02-30', '2.4.1']) {
      const form = new FormData();
      form.append('metadata', JSON.stringify({
        description: 'Description', instructions: 'Instructions', softwareDate,
        developerName: 'Sound Tools', developerWebsite: 'https://sound.example.invalid',
        releaseGroupName: '', currentValueGbp: null, relatedUrls: [], imageAction: 'keep'
      }));
      const response = await PUT({
        params: { id: 'product-1' },
        request: new Request('https://catalog.example.invalid/api/admin/products/product-1', {
          method: 'PUT', headers: { Origin: 'https://catalog.example.invalid' }, body: form
        }),
        locals: adminLocals
      });
      assert.equal(response.status, 400, softwareDate);
      assert.match((await response.json()).error, /Version date/);
    }
    // The rejected saves left the stored value untouched.
    assert.equal(getDatabase().prepare('SELECT software_date FROM products WHERE id = ?').get('product-1').software_date, '');
  } finally {
    await cleanup();
  }
});

test('release groups can be created, renamed, counted, and removed without losing product labels', async () => {
  const cleanup = await setup();
  try {
    const makeRequest = (url, method, body) => new Request(url, {
      method,
      headers: { Origin: 'https://catalog.example.invalid', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
    const createResponse = await createReleaseGroup({
      request: makeRequest('https://catalog.example.invalid/api/admin/release-groups', 'POST', { name: 'Komplete 15' }),
      locals: adminLocals
    });
    assert.equal(createResponse.status, 201);
    const { releaseGroup } = await createResponse.json();

    const db = getDatabase();
    db.prepare('UPDATE products SET release_group_id = ?, release_group_name = ? WHERE id = ?')
      .run(releaseGroup.id, releaseGroup.name, 'product-1');
    const listResponse = getReleaseGroups({ locals: adminLocals });
    assert.equal((await listResponse.json()).releaseGroups[0].productCount, 1);

    const updateResponse = await updateReleaseGroup({
      params: { id: releaseGroup.id },
      request: makeRequest(`https://catalog.example.invalid/api/admin/release-groups/${releaseGroup.id}`, 'PUT', { name: 'Komplete 15 Collection' }),
      locals: adminLocals
    });
    assert.equal(updateResponse.status, 200);

    const deleteResponse = deleteReleaseGroup({
      params: { id: releaseGroup.id },
      request: makeRequest(`https://catalog.example.invalid/api/admin/release-groups/${releaseGroup.id}`, 'DELETE'),
      locals: adminLocals
    });
    assert.equal(deleteResponse.status, 200);
    const retained = db.prepare('SELECT release_group_id, release_group_name FROM products WHERE id = ?').get('product-1');
    assert.equal(retained.release_group_id, null);
    assert.equal(retained.release_group_name, 'Komplete 15 Collection');
  } finally {
    await cleanup();
  }
});

test('admin endpoints deny unauthenticated and standard-user access', async () => {
  const userLocals = { access: { configured: true, authenticated: true, role: 'user' } };
  const unconfiguredLocals = { access: { configured: false, authenticated: false } };

  for (const handler of [getDevelopers, getUnmatched, getReleaseGroups]) {
    assert.equal(handler({ locals: userLocals }).status, 403);
    assert.equal(handler({ locals: unconfiguredLocals }).status, 503);
  }

  const requestFor = (url) => new Request(url, {
    method: 'POST', headers: { Origin: 'https://catalog.example.invalid' }
  });
  for (const [handler, url] of [
    [createDeveloper, 'https://catalog.example.invalid/api/admin/developers'],
    [createReleaseGroup, 'https://catalog.example.invalid/api/admin/release-groups'],
    [startScan, 'https://catalog.example.invalid/api/admin/scan']
  ]) {
    assert.equal((await handler({ request: requestFor(url), locals: userLocals })).status, 403);
    assert.equal((await handler({ request: requestFor(url), locals: unconfiguredLocals })).status, 503);
  }

  const groupUrl = 'https://catalog.example.invalid/api/admin/release-groups/missing';
  for (const [handler, method] of [[updateReleaseGroup, 'PUT'], [deleteReleaseGroup, 'DELETE']]) {
    const request = new Request(groupUrl, {
      method,
      headers: { Origin: 'https://catalog.example.invalid', 'Content-Type': 'application/json' },
      body: method === 'PUT' ? JSON.stringify({ name: 'Unauthorized' }) : undefined
    });
    assert.equal((await handler({ params: { id: 'missing' }, request, locals: userLocals })).status, 403);
  }
});

test('product metadata endpoint refuses non-admin and cross-origin requests', async () => {
  const deniedByRole = await PUT({
    params: { id: 'missing' },
    request: new Request('https://catalog.example.invalid/api/admin/products/missing', {
      method: 'PUT',
      headers: { Origin: 'https://catalog.example.invalid' },
      body: new FormData()
    }),
    locals: { access: { configured: true, authenticated: true, role: 'user' } }
  });
  assert.equal(deniedByRole.status, 403);

  const deniedByOrigin = await PUT({
    params: { id: 'missing' },
    request: new Request('https://catalog.example.invalid/api/admin/products/missing', {
      method: 'PUT',
      headers: { Origin: 'https://attacker.example.invalid' },
      body: new FormData()
    }),
    locals: adminLocals
  });
  assert.equal(deniedByOrigin.status, 403);
});
