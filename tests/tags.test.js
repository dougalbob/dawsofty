import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { DEFAULT_TAGS, openDatabase } from '../src/lib/server/database.js';
import { listProducts } from '../src/lib/server/catalog.js';
import {
  MetadataValidationError,
  normalizeProductMetadata,
  normalizeTagNames
} from '../src/lib/server/product-metadata.js';
import {
  bulkApplyProductTags,
  createTag,
  deleteTag,
  ensureTag,
  getProductTags,
  listTags,
  setProductTags,
  updateTag
} from '../src/lib/server/tags.js';
import { listUnmatchedMetadata, reassignMetadata } from '../src/lib/server/unmatched.js';

function addProduct(db, { id, relativePath = `Library/${id}`, name = id, active = true }) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO products (id, relative_path, name, active, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, relativePath, name, active ? 1 : 0, now, now);
}

test('tag tables are created and seeded with the starter tag list', () => {
  const db = openDatabase(':memory:');
  try {
    const tables = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all().map((row) => row.name));
    assert.ok(tables.has('tags'));
    assert.ok(tables.has('product_tags'));
    assert.equal(db.prepare('SELECT version FROM schema_migrations WHERE version = 8').get().version, 8);
    assert.deepEqual(listTags(db).map((tag) => tag.name), [...DEFAULT_TAGS].sort((a, b) => a.localeCompare(b)));
    assert.equal(listTags(db).length, DEFAULT_TAGS.length);
  } finally {
    db.close();
  }
});

test('tags are not re-seeded when the database is reopened', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-tags-')); 
  const filename = path.join(directory, 'tags.sqlite');
  try {
    const first = openDatabase(filename);
    deleteTag(first, listTags(first).find((tag) => tag.name === 'Reverb').id);
    first.close();

    const second = openDatabase(filename);
    assert.equal(listTags(second).some((tag) => tag.name === 'Reverb'), false);
    assert.equal(listTags(second).length, DEFAULT_TAGS.length - 1);
    second.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('product tag names are trimmed, de-duplicated case-insensitively, and capped', () => {
  assert.deepEqual(normalizeTagNames([' Reverb ', 'reverb', 'Delay  Pedal']), ['Reverb', 'Delay Pedal']);
  assert.deepEqual(normalizeProductMetadata({ tags: ['EQ', 'eq'] }).tags, ['EQ']);
  assert.equal(normalizeProductMetadata({}).tags, undefined);
  assert.deepEqual(normalizeProductMetadata({ tags: [] }).tags, []);
  assert.throws(() => normalizeTagNames('Reverb'), MetadataValidationError);
  assert.throws(() => normalizeTagNames(['']), /required/);
  assert.throws(() => normalizeTagNames(['x'.repeat(41)]), /too long/);
  assert.throws(() => normalizeTagNames(Array.from({ length: 21 }, (_, index) => `Tag ${index}`)), /at most 20/);
});

test('tag records can be created, renamed, and removed without duplicating names', () => {
  const db = openDatabase(':memory:');
  try {
    const created = createTag(db, { name: 'Tape Saturation' });
    assert.equal(created.name, 'Tape Saturation');
    assert.equal(created.productCount, 0);
    assert.equal(ensureTag(db, 'tape saturation'), created.id);
    assert.throws(() => createTag(db, { name: 'TAPE SATURATION' }), (error) => error.code === 'TAG_CONFLICT');

    const renamed = updateTag(db, created.id, { name: 'Tape and Console' });
    assert.equal(renamed.name, 'Tape and Console');
    assert.equal(updateTag(db, 'missing', { name: 'Nope' }), null);

    assert.equal(deleteTag(db, created.id), true);
    assert.equal(deleteTag(db, created.id), false);
    assert.equal(listTags(db).some((tag) => tag.name === 'Tape and Console'), false);
  } finally {
    db.close();
  }
});

test('product tags are replaced in one go and survive on the catalogue output', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'product-1', name: 'Total Bundle' });
    addProduct(db, { id: 'product-2', name: 'Dark Delay' });

    const saved = setProductTags(db, 'product-1', ['Reverb', 'Delay', 'Plugin bundle']);
    assert.deepEqual(saved.map((tag) => tag.name), ['Delay', 'Plugin bundle', 'Reverb']);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM tags').get().count, DEFAULT_TAGS.length);

    setProductTags(db, 'product-2', ['Delay']);
    assert.deepEqual(getProductTags(db, 'product-1').map((tag) => tag.name), ['Delay', 'Plugin bundle', 'Reverb']);
    assert.deepEqual(getProductTags(db, 'product-2').map((tag) => tag.name), ['Delay']);

    setProductTags(db, 'product-1', ['Delay']);
    assert.deepEqual(getProductTags(db, 'product-1').map((tag) => tag.name), ['Delay']);

    const products = listProducts(db);
    assert.deepEqual(products.find((product) => product.id === 'product-2').tags.map((tag) => tag.name), ['Delay']);
    assert.equal(listTags(db).find((tag) => tag.name === 'Delay').productCount, 2);

    const delayId = listTags(db).find((tag) => tag.name === 'Delay').id;
    deleteTag(db, delayId);
    assert.deepEqual(getProductTags(db, 'product-1'), []);
    assert.deepEqual(listProducts(db).find((product) => product.id === 'product-1').tags, []);
  } finally {
    db.close();
  }
});

test('unmatched metadata keeps tags and transfers them on reassignment', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'moved', relativePath: 'Old/Moved', name: 'Moved', active: false });
    addProduct(db, { id: 'fresh', relativePath: 'New/Fresh', name: 'Fresh' });
    setProductTags(db, 'moved', ['Synth', 'Samples']);

    const unmatched = listUnmatchedMetadata(db);
    assert.equal(unmatched.length, 1);
    assert.deepEqual(unmatched[0].tags.map((tag) => tag.name), ['Samples', 'Synth']);

    reassignMetadata(db, 'moved', 'fresh');
    assert.deepEqual(getProductTags(db, 'fresh').map((tag) => tag.name), ['Samples', 'Synth']);
    assert.deepEqual(getProductTags(db, 'moved'), []);
  } finally {
    db.close();
  }
});

test('a product with only tags counts as already having metadata during reassignment', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'moved', active: false });
    addProduct(db, { id: 'tagged' });
    setProductTags(db, 'moved', ['EQ']);
    setProductTags(db, 'tagged', ['Reverb']);
    assert.throws(() => reassignMetadata(db, 'moved', 'tagged'), /already has metadata/);
  } finally {
    db.close();
  }
});

test('the library ignores tags that belong to inactive products', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'gone', name: 'Gone', active: false });
    setProductTags(db, 'gone', ['Legacy']);
    const legacy = listTags(db).find((tag) => tag.name === 'Legacy');
    assert.equal(legacy.productCount, 0);
  } finally {
    db.close();
  }
});

test('tag search filters by partial name and escapes wildcards', () => {
  const db = openDatabase(':memory:');
  try {
    createTag(db, { name: '100% Wet' });
    assert.deepEqual(listTags(db, { search: 'rev' }).map((tag) => tag.name), ['Reverb']);
    assert.deepEqual(listTags(db, { search: '%' }).map((tag) => tag.name), ['100% Wet']);
    assert.equal(listTags(db, { search: '_' }).length, 0);
  } finally {
    db.close();
  }
});

test('catalogue listing gives untagged products an empty tag list', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'plain', name: 'Plain product' });
    assert.deepEqual(listProducts(db).find((product) => product.id === 'plain').tags, []);
  } finally {
    db.close();
  }
});

test('product metadata endpoint saves tags, creating new tag records on the way', async () => {
  const { PUT } = await import('../src/routes/api/admin/products/[id]/+server.js');
  const { closeDatabaseForTests, getDatabase } = await import('../src/lib/server/database.js');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-tag-route-'));
  const dbPath = path.join(directory, 'soundvault.sqlite');
  const previousDataDirectory = process.env.SOUNDVAULT_DATA_DIR;
  const previousDatabasePath = process.env.SOUNDVAULT_DB_PATH;
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = dbPath;
  try {
    const seed = openDatabase(dbPath);
    addProduct(seed, { id: 'product-1', relativePath: 'Mix/Reverb Thing', name: 'Reverb Thing' });
    seed.close();

    const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
    const form = new FormData();
    form.append('metadata', JSON.stringify({
      description: 'Tagged product',
      tags: ['Reverb', 'Tape Saturation', 'reverb'],
      imageAction: 'keep'
    }));
    const response = await PUT({
      params: { id: 'product-1' },
      request: new Request('https://catalog.example.invalid/api/admin/products/product-1', {
        method: 'PUT',
        headers: { Origin: 'https://catalog.example.invalid' },
        body: form
      }),
      locals: adminLocals
    });
    assert.equal(response.status, 200);
    const { product } = await response.json();
    assert.deepEqual(product.tags.map((tag) => tag.name), ['Reverb', 'Tape Saturation']);

    const db = getDatabase();
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM tags WHERE name = ?').get('Tape Saturation').count, 1);

    const clearing = new FormData();
    clearing.append('metadata', JSON.stringify({ description: 'Tagged product', tags: [], imageAction: 'keep' }));
    const cleared = await PUT({
      params: { id: 'product-1' },
      request: new Request('https://catalog.example.invalid/api/admin/products/product-1', {
        method: 'PUT',
        headers: { Origin: 'https://catalog.example.invalid' },
        body: clearing
      }),
      locals: adminLocals
    });
    assert.equal(cleared.status, 200);
    assert.deepEqual((await cleared.json()).product.tags, []);
  } finally {
    closeDatabaseForTests();
    if (previousDataDirectory === undefined) delete process.env.SOUNDVAULT_DATA_DIR;
    else process.env.SOUNDVAULT_DATA_DIR = previousDataDirectory;
    if (previousDatabasePath === undefined) delete process.env.SOUNDVAULT_DB_PATH;
    else process.env.SOUNDVAULT_DB_PATH = previousDatabasePath;
    await rm(directory, { recursive: true, force: true });
  }
});

test('admin tag routes list, create, rename, and remove tags with origin checks', async () => {
  const { GET, POST } = await import('../src/routes/api/admin/tags/+server.js');
  const { PUT, DELETE } = await import('../src/routes/api/admin/tags/[id]/+server.js');
  const { closeDatabaseForTests, getDatabase: freshDatabase } = await import('../src/lib/server/database.js');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-tag-admin-'));
  const dbPath = path.join(directory, 'soundvault.sqlite');
  const previousDataDirectory = process.env.SOUNDVAULT_DATA_DIR;
  const previousDatabasePath = process.env.SOUNDVAULT_DB_PATH;
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = dbPath;
  try {
    openDatabase(dbPath).close();
    const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
    const userLocals = { access: { configured: true, authenticated: true, role: 'user' } };
    const makeRequest = (url, method, body) => new Request(url, {
      method,
      headers: { Origin: 'https://catalog.example.invalid', 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });

    const listResponse = await GET({ locals: adminLocals, url: new URL('https://catalog.example.invalid/api/admin/tags?search=rev') });
    assert.equal(listResponse.status, 200);
    const listed = (await listResponse.json()).tags;
    assert.deepEqual(listed.map((tag) => tag.name), ['Reverb']);

    const createResponse = await POST({
      request: makeRequest('https://catalog.example.invalid/api/admin/tags', 'POST', { name: 'Tape Saturation' }),
      locals: adminLocals
    });
    assert.equal(createResponse.status, 201);
    const { tag } = await createResponse.json();

    const duplicateResponse = await POST({
      request: makeRequest('https://catalog.example.invalid/api/admin/tags', 'POST', { name: 'tape saturation' }),
      locals: adminLocals
    });
    assert.equal(duplicateResponse.status, 409);

    const blankResponse = await POST({
      request: makeRequest('https://catalog.example.invalid/api/admin/tags', 'POST', { name: '   ' }),
      locals: adminLocals
    });
    assert.equal(blankResponse.status, 400);

    const updateResponse = await PUT({
      params: { id: tag.id },
      request: makeRequest(`https://catalog.example.invalid/api/admin/tags/${tag.id}`, 'PUT', { name: 'Tape and Console' }),
      locals: adminLocals
    });
    assert.equal(updateResponse.status, 200);
    assert.equal((await updateResponse.json()).tag.name, 'Tape and Console');

    const missingResponse = await PUT({
      params: { id: 'missing' },
      request: makeRequest('https://catalog.example.invalid/api/admin/tags/missing', 'PUT', { name: 'Nope' }),
      locals: adminLocals
    });
    assert.equal(missingResponse.status, 404);

    const deleteResponse = await DELETE({
      params: { id: tag.id },
      request: makeRequest(`https://catalog.example.invalid/api/admin/tags/${tag.id}`, 'DELETE'),
      locals: adminLocals
    });
    assert.equal(deleteResponse.status, 200);
    assert.equal(freshDatabase().prepare('SELECT COUNT(*) AS count FROM tags WHERE id = ?').get(tag.id).count, 0);

    assert.equal((await GET({ locals: userLocals, url: new URL('https://catalog.example.invalid/api/admin/tags') })).status, 403);
    const crossOrigin = await POST({
      request: new Request('https://catalog.example.invalid/api/admin/tags', {
        method: 'POST',
        headers: { Origin: 'https://attacker.example.invalid', 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Sneaky' })
      }),
      locals: adminLocals
    });
    assert.equal(crossOrigin.status, 403);
  } finally {
    closeDatabaseForTests();
    if (previousDataDirectory === undefined) delete process.env.SOUNDVAULT_DATA_DIR;
    else process.env.SOUNDVAULT_DATA_DIR = previousDataDirectory;
    if (previousDatabasePath === undefined) delete process.env.SOUNDVAULT_DB_PATH;
    else process.env.SOUNDVAULT_DB_PATH = previousDatabasePath;
    await rm(directory, { recursive: true, force: true });
  }
});

test('bulk tag changes add and remove tags across several products at once', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'p1', name: 'Kick One' });
    addProduct(db, { id: 'p2', name: 'Kick Two' });
    addProduct(db, { id: 'p3', name: 'Snare' });
    setProductTags(db, 'p1', ['Drums']);
    setProductTags(db, 'p2', ['Drums', 'Reverb']);

    const added = bulkApplyProductTags(db, ['p1', 'p2', 'p3'], { add: ['Drum Library'] });
    assert.deepEqual(added, { updated: 3, unchanged: 0, missing: [], created: [] });
    assert.deepEqual(getProductTags(db, 'p1').map((tag) => tag.name), ['Drum Library', 'Drums']);
    assert.deepEqual(getProductTags(db, 'p3').map((tag) => tag.name), ['Drum Library']);

    const removed = bulkApplyProductTags(db, ['p1', 'p2'], { remove: ['Reverb', 'Drums'] });
    assert.equal(removed.updated, 2);
    assert.deepEqual(getProductTags(db, 'p1').map((tag) => tag.name), ['Drum Library']);
    assert.deepEqual(getProductTags(db, 'p2').map((tag) => tag.name), ['Drum Library']);

    const noop = bulkApplyProductTags(db, ['p3'], { add: ['drum library'] });
    assert.deepEqual(noop, { updated: 0, unchanged: 1, missing: [], created: [] });

    const skipped = bulkApplyProductTags(db, ['p3', 'ghost'], { add: ['Samples'] });
    assert.deepEqual(skipped.missing, ['ghost']);
    assert.equal(skipped.updated, 1);
  } finally {
    db.close();
  }
});

test('bulk tag changes create tags that have not been used before', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'p1', name: 'Kick One' });
    addProduct(db, { id: 'p2', name: 'Kick Two' });
    setProductTags(db, 'p1', ['Drums']);

    const fresh = 'Zeta Console Tape';
    const result = bulkApplyProductTags(db, ['p1', 'p2'], { add: [fresh] });
    assert.deepEqual(result.created, [fresh]);
    assert.equal(result.updated, 2);
    assert.ok(listTags(db).some((tag) => tag.name === fresh));
    assert.deepEqual(getProductTags(db, 'p2').map((tag) => tag.name), [fresh]);

    const again = bulkApplyProductTags(db, ['p2'], { add: [fresh.toLowerCase()] });
    assert.deepEqual(again.created, []);
    assert.equal(again.unchanged, 1);
  } finally {
    db.close();
  }
});

test('bulk tag changes reject empty selections, empty tag lists, and over-long products', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'p1', name: 'Crowded' });
    addProduct(db, { id: 'p2', name: 'Another' });
    assert.throws(() => bulkApplyProductTags(db, [], { add: ['Drums'] }), /at least one product/);
    assert.throws(() => bulkApplyProductTags(db, ['p1'], {}), /at least one tag/);
    setProductTags(db, 'p1', Array.from({ length: 20 }, (_, index) => `Bulk ${index}`));
    assert.throws(() => bulkApplyProductTags(db, ['p1'], { add: ['Drums'] }), /more than 20 tags/);
    assert.equal(getProductTags(db, 'p2').length, 0);
  } finally {
    db.close();
  }
});

test('bulk tag endpoint applies changes and enforces admin plus same-origin access', async () => {
  const { POST } = await import('../src/routes/api/admin/tags/bulk/+server.js');
  const { closeDatabaseForTests, getDatabase } = await import('../src/lib/server/database.js');
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-tag-bulk-'));
  const dbPath = path.join(directory, 'soundvault.sqlite');
  const previousDataDirectory = process.env.SOUNDVAULT_DATA_DIR;
  const previousDatabasePath = process.env.SOUNDVAULT_DB_PATH;
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = dbPath;
  try {
    const seed = openDatabase(dbPath);
    addProduct(seed, { id: 'p1', name: 'Kick One' });
    addProduct(seed, { id: 'p2', name: 'Kick Two' });
    seed.close();

    const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
    const makeRequest = (body) => new Request('https://catalog.example.invalid/api/admin/tags/bulk', {
      method: 'POST',
      headers: { Origin: 'https://catalog.example.invalid', 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });

    const response = await POST({
      request: makeRequest({ productIds: ['p1', 'p2'], add: ['Drums', 'Drum Library'], remove: [] }),
      locals: adminLocals
    });
    assert.equal(response.status, 200);
    const result = await response.json();
    assert.equal(result.updated, 2);
    assert.deepEqual(getProductTags(getDatabase(), 'p1').map((tag) => tag.name), ['Drum Library', 'Drums']);

    const invalid = await POST({ request: makeRequest({ productIds: [], add: ['Drums'] }), locals: adminLocals });
    assert.equal(invalid.status, 400);

    const removed = await POST({ request: makeRequest({ productIds: ['p1'], add: [], remove: ['Drums'] }), locals: adminLocals });
    assert.equal(removed.status, 200);
    assert.deepEqual(getProductTags(getDatabase(), 'p1').map((tag) => tag.name), ['Drum Library']);

    const userLocals = { access: { configured: true, authenticated: true, role: 'user' } };
    assert.equal((await POST({ request: makeRequest({ productIds: ['p1'], add: ['EQ'] }), locals: userLocals })).status, 403);

    const crossOrigin = await POST({
      request: new Request('https://catalog.example.invalid/api/admin/tags/bulk', {
        method: 'POST',
        headers: { Origin: 'https://attacker.example.invalid', 'Content-Type': 'application/json' },
        body: JSON.stringify({ productIds: ['p1'], add: ['EQ'] })
      }),
      locals: adminLocals
    });
    assert.equal(crossOrigin.status, 403);
  } finally {
    closeDatabaseForTests();
    if (previousDataDirectory === undefined) delete process.env.SOUNDVAULT_DATA_DIR;
    else process.env.SOUNDVAULT_DATA_DIR = previousDataDirectory;
    if (previousDatabasePath === undefined) delete process.env.SOUNDVAULT_DB_PATH;
    else process.env.SOUNDVAULT_DB_PATH = previousDatabasePath;
    await rm(directory, { recursive: true, force: true });
  }
});
