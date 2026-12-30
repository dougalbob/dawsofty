import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  MAX_INSTRUCTION_IMAGES_PER_PRODUCT,
  MAX_INSTRUCTION_IMAGE_BYTES,
  isPngBuffer,
  SupportFileValidationError,
  validateInstructionImage
} from '../src/lib/server/support-files.js';
import { closeDatabaseForTests, getDatabase, getDataDirectory, openDatabase } from '../src/lib/server/database.js';
import { listProducts } from '../src/lib/server/catalog.js';
import { renderInstructions } from '../src/lib/instructions.js';
import { reassignMetadata } from '../src/lib/server/unmatched.js';
import { POST as uploadImage } from '../src/routes/api/admin/products/[id]/instruction-images/+server.js';
import { DELETE as deleteImage } from '../src/routes/api/admin/products/[id]/instruction-images/[fileId]/+server.js';
import { GET as serveImage } from '../src/routes/api/products/[id]/instructions/[fileId]/+server.js';
import { POST as uploadSupport } from '../src/routes/api/admin/products/[id]/support/+server.js';
import { GET as downloadSupport } from '../src/routes/api/products/[id]/support/[fileId]/+server.js';

const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
const userLocals = { access: { configured: true, authenticated: true, role: 'user' } };
const origin = 'https://catalog.example.invalid';

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);

function addProduct(db, id, name, extra = {}) {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO products (id, relative_path, name, active, created_at, updated_at, tested_install, version_checked_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, `Category/${name}`, name, extra.active ?? 1, now, now, 0, '');
}

async function withEnvironment(fn) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-instructions-test-'));
  const previous = { data: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  try {
    await fn(directory);
  } finally {
    closeDatabaseForTests();
    for (const [key, value] of [['SOUNDVAULT_DATA_DIR', previous.data], ['SOUNDVAULT_DB_PATH', previous.db]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
}

function uploadBody(name, bytes, type) {
  const form = new FormData();
  form.append('file', new File([bytes], name, { type }));
  return form;
}

function upload({ productId = 'product-1', file, filename, type, locals = adminLocals, originHeader = origin } = {}) {
  return uploadImage({
    params: { id: productId },
    request: new Request(`${origin}/api/admin/products/${productId}/instruction-images`, {
      method: 'POST',
      headers: originHeader ? { Origin: originHeader } : {},
      body: uploadBody(filename, file, type)
    }),
    locals
  });
}

test('instruction screenshots accept JPG and PNG by signature, and nothing else', () => {
  assert.deepEqual(validateInstructionImage(JPEG, 'step-one.jpg'), { extension: 'jpg', mimeType: 'image/jpeg' });
  assert.deepEqual(validateInstructionImage(JPEG, 'step-one.JPEG'), { extension: 'jpg', mimeType: 'image/jpeg' });
  assert.deepEqual(validateInstructionImage(PNG, 'step-one.png'), { extension: 'png', mimeType: 'image/png' });
  assert.equal(isPngBuffer(PNG), true);
  assert.equal(isPngBuffer(JPEG), false);

  assert.throws(() => validateInstructionImage(PNG, 'step-one.jpg'), /valid JPG/);
  assert.throws(() => validateInstructionImage(JPEG, 'step-one.png'), /valid PNG/);
  assert.throws(() => validateInstructionImage(Buffer.from('%PDF-1.7'), 'guide.pdf'), /JPG or PNG/);
  assert.throws(() => validateInstructionImage(Buffer.from('notes'), 'notes.txt'), /JPG or PNG/);
  assert.throws(() => validateInstructionImage(Buffer.from('MZ'), 'setup.exe'), SupportFileValidationError);
  assert.throws(() => validateInstructionImage(Buffer.alloc(0), 'empty.png'), /empty/);
  assert.throws(
    () => validateInstructionImage(Buffer.alloc(MAX_INSTRUCTION_IMAGE_BYTES + 1, 0x89), 'big.png'),
    (error) => error.status === 413
  );
});

test('admins upload screenshots that appear in the instructions and are served inline', async () => {
  await withEnvironment(async () => {
    const db = getDatabase();
    addProduct(db, 'product-1', 'Example pack');

    assert.equal((await upload({ file: PNG, filename: 'shot.png', type: 'image/png', locals: userLocals })).status, 403);
    assert.equal((await upload({ file: PNG, filename: 'shot.png', type: 'image/png', originHeader: 'https://evil.example.invalid' })).status, 403);
    assert.equal((await upload({ file: PNG, filename: 'shot.png', type: 'image/png', productId: 'missing' })).status, 404);

    const created = await upload({ file: PNG, filename: 'shot one.png', type: 'image/png' });
    assert.equal(created.status, 201);
    const body = await created.json();
    assert.equal(body.image.extension, 'png');
    assert.equal(body.product.instructionImages.length, 1);
    // Screenshots never appear in the downloadable file list.
    assert.deepEqual(body.product.supportFiles, []);

    const { id } = body.image;
    const served = await serveImage({ params: { id: 'product-1', fileId: id } });
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/png');
    assert.equal(served.headers.get('content-disposition'), 'inline');
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
    assert.match(served.headers.get('cache-control'), /immutable/);
    assert.deepEqual(Buffer.from(await served.arrayBuffer()), PNG);

    // The download route only serves attachments, so a screenshot cannot be fetched as a file.
    assert.equal((await downloadSupport({ params: { id: 'product-1', fileId: id } })).status, 404);
    // Nor can the screenshot route serve a downloadable attachment.
    const attachment = await uploadSupport({
      params: { id: 'product-1' },
      request: new Request(`${origin}/api/admin/products/product-1/support`, {
        method: 'POST',
        headers: { Origin: origin },
        body: uploadBody('guide.pdf', Buffer.from('%PDF-1.4 steps'), 'application/pdf')
      }),
      locals: adminLocals
    });
    assert.equal(attachment.status, 201);
    const attachmentId = (await attachment.json()).product.supportFiles[0].id;
    assert.equal((await serveImage({ params: { id: 'product-1', fileId: attachmentId } })).status, 404);

    // Stored next to the other install files, in the support folder.
    assert.ok((await readdir(path.join(getDataDirectory(), 'support'))).some((name) => name.endsWith('.png')));

    // Deleting removes the row, the bytes, and leaves the attachment alone.
    const removed = await deleteImage({
      params: { id: 'product-1', fileId: id },
      request: new Request(`${origin}/api/admin/products/product-1/instruction-images/${id}`, {
        method: 'DELETE',
        headers: { Origin: origin }
      }),
      locals: adminLocals
    });
    assert.equal(removed.status, 200);
    const afterDelete = await removed.json();
    assert.deepEqual(afterDelete.product.instructionImages, []);
    assert.equal(afterDelete.product.supportFiles.length, 1);
    assert.equal((await serveImage({ params: { id: 'product-1', fileId: id } })).status, 404);
    assert.ok((await readdir(path.join(getDataDirectory(), 'support'))).every((name) => !name.endsWith('.png')));
  });
});

test('instruction text round-trips through metadata saving and renders the uploaded screenshots', async () => {
  await withEnvironment(async () => {
    const db = getDatabase();
    addProduct(db, 'product-1', 'Example pack');
    const created = await upload({ file: PNG, filename: 'shot.png', type: 'image/png' });
    const { image } = await created.json();

    const instructions = `## Steps\n\nMove the pack folder:\n\n\`\`\`\nC:\\Toontrack\\EZDrummer\n\`\`\`\n\n![The EZDrummer folder](img:${image.id})`;
    const { PUT: saveProduct } = await import('../src/routes/api/admin/products/[id]/+server.js');
    const form = new FormData();
    form.append('metadata', JSON.stringify({ instructions }));
    const saved = await saveProduct({
      params: { id: 'product-1' },
      request: new Request(`${origin}/api/admin/products/product-1`, { method: 'PUT', headers: { Origin: origin }, body: form }),
      locals: adminLocals
    });
    assert.equal(saved.status, 200);

    const product = listProducts(db).find((item) => item.id === 'product-1');
    assert.equal(product.instructions, instructions);
    const html = renderInstructions(product.instructions, {
      productId: product.id,
      imageIds: product.instructionImages.map((entry) => entry.id)
    });
    assert.match(html, /<h4>Steps<\/h4>/);
    assert.match(html, /<pre class="instruction-code"><code>C:\\Toontrack\\EZDrummer<\/code><\/pre>/);
    assert.match(html, new RegExp(`<img class="instruction-image" src="/api/products/product-1/instructions/${image.id}"`));
    assert.doesNotMatch(html, /instruction-image-missing/);
  });
});

test('a product holds a limited number of screenshots', async () => {
  await withEnvironment(async () => {
    const db = getDatabase();
    addProduct(db, 'product-1', 'Example pack');
    const insert = db.prepare(`INSERT INTO product_support_files
      (id, product_id, sequence, usage, extension, mime_type, stored_path, size_bytes, created_at)
      VALUES (?, 'product-1', ?, 'inline', 'png', 'image/png', ?, 12, '2026-12-20T00:00:00.000Z')`);
    for (let index = 1; index <= MAX_INSTRUCTION_IMAGES_PER_PRODUCT; index += 1) {
      insert.run(`image-${index}`, index, `support/image-${index}.png`);
    }
    const rejected = await upload({ file: PNG, filename: 'one-too-many.png', type: 'image/png' });
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /at most 24/);
  });
});

test('existing databases gain inline screenshots without losing their attachments', async () => {
  await withEnvironment(async (directory) => {
    const filename = path.join(directory, 'soundvault.sqlite');
    const insert = (db, id, sequence, extension) => db.prepare(`INSERT INTO product_support_files
      (id, product_id, sequence, extension, mime_type, stored_path, size_bytes, created_at)
      VALUES (?, 'product-1', ?, ?, 'application/octet-stream', ?, 10, '2026-12-01T00:00:00.000Z')`).run(id, sequence, extension, `support/${id}`);

    // Recreate the table as releases up to v0.27.0 defined it (JPG, no usage column).
    let db = openDatabase(filename);
    addProduct(db, 'product-1', 'Alpha');
    db.exec(`DROP TABLE product_support_files;
      CREATE TABLE product_support_files (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL,
        extension TEXT NOT NULL CHECK (extension IN ('pdf', 'txt', 'jpg')),
        mime_type TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (product_id, sequence)
      );
      DELETE FROM schema_migrations WHERE version IN (13, 18);`);
    insert(db, 'old-pdf', 1, 'pdf');
    insert(db, 'old-jpg', 2, 'jpg');
    assert.throws(() => insert(db, 'early-png', 3, 'png'), /CHECK constraint/);
    db.close();

    // Opening twice proves the upgrade is safe to repeat on every start.
    openDatabase(filename).close();
    db = openDatabase(filename);
    const rows = db.prepare('SELECT id, usage, extension FROM product_support_files ORDER BY sequence').all();
    assert.deepEqual(rows, [
      { id: 'old-pdf', usage: 'attachment', extension: 'pdf' },
      { id: 'old-jpg', usage: 'attachment', extension: 'jpg' }
    ]);
    insert(db, 'new-png', 3, 'png');
    assert.deepEqual(db.pragma('foreign_key_check'), []);
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM schema_migrations WHERE version = 18').get().total, 1);

    // Metadata reassignment carries screenshots along with the attachments.
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO product_support_files (id, product_id, sequence, usage, extension, mime_type, stored_path, size_bytes, created_at)
      VALUES ('shot-1', 'product-1', 4, 'inline', 'png', 'image/png', 'support/shot-1.png', 12, ?)`).run(now);
    db.prepare("UPDATE products SET active = 0 WHERE id = 'product-1'").run();
    addProduct(db, 'product-2', 'Alpha renamed');
    const moved = reassignMetadata(db, 'product-1', 'product-2');
    assert.equal(moved.supportFiles.length, 3);
    assert.deepEqual(moved.instructionImages.map((entry) => entry.id), ['shot-1']);

    // Deleting the product removes its files.
    db.prepare("DELETE FROM products WHERE id = 'product-2'").run();
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM product_support_files').get().total, 0);
    db.close();
  });
});
