import assert from 'node:assert/strict';
import { mkdtemp, rm, stat } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openDatabase } from '../src/lib/server/database.js';
import { isJpegBuffer, resolveImagePath, storeJpegImage } from '../src/lib/server/images.js';
import { ensureDeveloper, MetadataValidationError, normalizeProductMetadata } from '../src/lib/server/product-metadata.js';
import { listUnmatchedMetadata, reassignMetadata, ReassignmentError } from '../src/lib/server/unmatched.js';

function addProduct(db, { id, relativePath, name, active, description = '', developerName = '' }) {
  const now = new Date().toISOString();
  db.prepare(`
    INSERT INTO products (id, relative_path, name, active, description, developer_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(id, relativePath, name, active ? 1 : 0, description, developerName, now, now);
}

test('metadata normalization accepts only web URLs and bounded fields', () => {
  assert.throws(
    () => normalizeProductMetadata({ website: 'javascript:alert(1)' }),
    MetadataValidationError
  );
  assert.throws(
    () => normalizeProductMetadata({ description: 'x'.repeat(12001) }),
    /too long/
  );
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

test('unmatched metadata is manually transferable without replacing existing metadata', () => {
  const db = openDatabase(':memory:');
  try {
    addProduct(db, { id: 'old', relativePath: 'Category/Old', name: 'Old Product', active: false, description: 'Saved notes' });
    addProduct(db, { id: 'new', relativePath: 'Category/New', name: 'New Product', active: true });
    assert.equal(listUnmatchedMetadata(db).length, 1);

    const product = reassignMetadata(db, 'old', 'new');
    assert.equal(product.description, 'Saved notes');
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
