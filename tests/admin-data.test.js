import assert from 'node:assert/strict';
import Database from 'better-sqlite3';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openDatabase } from '../src/lib/server/database.js';
import { isJpegBuffer, resolveImagePath, storeJpegImage } from '../src/lib/server/images.js';
import { ensureDeveloper, ensureReleaseGroup, MetadataValidationError, normalizeProductMetadata } from '../src/lib/server/product-metadata.js';
import { listUnmatchedMetadata, reassignMetadata, ReassignmentError } from '../src/lib/server/unmatched.js';

function addProduct(db, { id, relativePath, name, active, description = '', developerName = '' }) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO products (id, relative_path, name, active, description, developer_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, relativePath, name, active ? 1 : 0, description, developerName, now, now);
}

test('database migration adds product website, release-group, and GBP columns to existing product tables', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-migration-test-'));
  const filename = path.join(directory, 'legacy.sqlite');
  try {
    const legacy = new Database(filename);
    legacy.exec(`CREATE TABLE products (
      id TEXT PRIMARY KEY,
      relative_path TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      last_seen_scan_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    )`);
    legacy.close();

    const db = openDatabase(filename);
    const columns = new Set(db.pragma('table_info(products)').map((column) => column.name));
    assert.ok(columns.has('release_group_id'));
    assert.ok(columns.has('release_group_name'));
    assert.ok(columns.has('product_website'));
    assert.ok(columns.has('current_value_gbp'));
    db.close();
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('metadata normalization accepts only web URLs and bounded fields', () => {
  assert.throws(
    () => normalizeProductMetadata({ website: 'javascript:alert(1)' }),
    MetadataValidationError
  );
  assert.throws(
    () => normalizeProductMetadata({ description: 'x'.repeat(12001) }),
    /too long/
  );
  assert.throws(
    () => normalizeProductMetadata({ productWebsite: 'javascript:alert(1)' }),
    /HTTP or HTTPS/
  );
  assert.equal(normalizeProductMetadata({ productWebsite: 'https://example.invalid/product' }).productWebsite, 'https://example.invalid/product');
  assert.deepEqual(
    normalizeProductMetadata({ maker: 'Vendor', links: ['https://example.invalid/watch'] }).relatedUrls,
    ['https://example.invalid/watch']
  );
});

test('reusable developer records match names case-insensitively', () => {
  const db = openDatabase(':memory:');
  try {
    const first = ensureDeveloper(db, 'Sound Tools', 'https://sound.example.invalid');
    const second = ensureDeveloper(db, 'sound tools', 'https://updated.example.invalid');
    assert.equal(first, second);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM developers').get().count, 1);
    assert.equal(db.prepare('SELECT website FROM developers WHERE id = ?').get(first).website, 'https://updated.example.invalid');
  } finally {
    db.close();
  }
});

test('release group metadata is reusable case-insensitively and currency values are bounded GBP amounts', () => {
  const db = openDatabase(':memory:');
  try {
    const first = ensureReleaseGroup(db, 'Komplete 15');
    const second = ensureReleaseGroup(db, 'komplete 15');
    assert.equal(first, second);
    assert.equal(db.prepare('SELECT COUNT(*) AS count FROM release_groups').get().count, 1);
    assert.equal(normalizeProductMetadata({ currentValueGbp: '129.995' }).currentValueGbp, 130);
    assert.equal(normalizeProductMetadata({ currentValueGbp: '' }).currentValueGbp, null);
    assert.throws(() => normalizeProductMetadata({ currentValueGbp: -1 }), /non-negative GBP/);
    assert.throws(() => normalizeProductMetadata({ currentValueGbp: 'not a price' }), /non-negative GBP/);
    assert.throws(() => normalizeProductMetadata({ currentValueGbp: [100] }), /non-negative GBP/);
  } finally {
    db.close();
  }
});

test('unmatched metadata is manually transferable without replacing existing metadata', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'old', relativePath: 'Category/Old', name: 'Old Product', active: false, description: 'Saved notes' });
    addProduct(db, { id: 'new', relativePath: 'Category/New', name: 'New Product', active: true });
    const releaseGroupId = ensureReleaseGroup(db, 'Legacy Collection');
    db.prepare('UPDATE products SET release_group_id = ?, release_group_name = ?, current_value_gbp = ?, product_website = ? WHERE id = ?')
      .run(releaseGroupId, 'Legacy Collection', 42.5, 'https://vendor.example.invalid/product', 'old');
    assert.equal(listUnmatchedMetadata(db).length, 1);

    const product = reassignMetadata(db, 'old', 'new');
    assert.equal(product.description, 'Saved notes');
    assert.equal(product.releaseGroup, 'Legacy Collection');
    assert.equal(product.currentValueGbp, 42.5);
    assert.equal(product.productWebsite, 'https://vendor.example.invalid/product');
    assert.equal(listUnmatchedMetadata(db).length, 0);
    assert.equal(db.prepare('SELECT metadata_reassigned_to FROM products WHERE id = ?').get('old').metadata_reassigned_to, 'new');

    addProduct(db, { id: 'old-2', relativePath: 'Category/Old2', name: 'Old Product 2', active: false, description: 'More notes' });
    assert.throws(() => reassignMetadata(db, 'old-2', 'new'), ReassignmentError);
    assert.equal(db.prepare('SELECT description FROM products WHERE id = ?').get('new').description, 'Saved notes');
  } finally {
    db.close();
  }
});

test('uploaded images are constrained to JPEG signatures and the managed image directory', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-image-test-'));
  try {
    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0x00]);
    assert.equal(isJpegBuffer(jpeg), true);
    assert.equal(isJpegBuffer(Buffer.from('not a jpeg')), false);
    const storedPath = await storeJpegImage(directory, 'product-id', jpeg);
    assert.match(storedPath, /^images\/product-id-[\da-f-]+\.jpg$/i);
    assert.equal((await stat(path.join(directory, storedPath))).size, jpeg.length);
    assert.equal(resolveImagePath(directory, 'images/../../outside.jpg'), null);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
