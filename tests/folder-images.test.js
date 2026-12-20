import assert from 'node:assert/strict';
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDatabaseForTests, getDatabase, openDatabase } from '../src/lib/server/database.js';
import { listFolderImages } from '../src/lib/server/folder-images.js';
import { PUT } from '../src/routes/api/admin/folders/image/+server.js';
import { GET as getFolderImage } from '../src/routes/api/folders/image/+server.js';

const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
const userLocals = { access: { configured: true, authenticated: true, role: 'user' } };
const origin = 'https://catalog.example.invalid';
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x01]);

async function setup() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-folder-image-test-'));
  const dbPath = path.join(directory, 'soundvault.sqlite');
  const previousDataDirectory = process.env.SOUNDVAULT_DATA_DIR;
  const previousDatabasePath = process.env.SOUNDVAULT_DB_PATH;
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = dbPath;

  const db = openDatabase(dbPath);
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO products (id, relative_path, name, category_path_json, active, created_at, updated_at)
    VALUES ('product-1', 'Category/Sub/Product', 'Product', '["Category","Sub"]', 1, ?, ?)`).run(now, now);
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

function putRequest(folderPath, imageAction, { file, targetOrigin = origin, locals = adminLocals } = {}) {
  const form = new FormData();
  if (folderPath !== undefined) form.append('folderPath', folderPath);
  form.append('imageAction', imageAction);
  if (file) form.append('image', file);
  return PUT({
    request: new Request(`${origin}/api/admin/folders/image`, {
      method: 'PUT',
      headers: { Origin: targetOrigin },
      body: form
    }),
    locals
  });
}

test('folder branded image round trip: upload, serve, list, and remove', async () => {
  const cleanup = await setup();
  try {
    const response = await putRequest('Category/Sub', 'replace', {
      file: new Blob([jpeg], { type: 'image/jpeg' })
    });
    assert.equal(response.status, 200);
    const { folderImage } = await response.json();
    assert.equal(folderImage.path, 'Category/Sub');
    assert.match(folderImage.url, /^\/api\/folders\/image\?path=Category%2FSub&v=/);

    const served = await getFolderImage({ url: new URL(folderImage.url, origin) });
    assert.equal(served.status, 200);
    assert.equal(served.headers.get('content-type'), 'image/jpeg');
    assert.equal(served.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(new Uint8Array(await served.arrayBuffer()), jpeg);

    const images = listFolderImages(getDatabase());
    assert.ok(images['Category/Sub']);
    assert.match(images['Category/Sub'], /^\/api\/folders\/image\?path=Category%2FSub&v=/);

    // Replacing keeps a single row and a single stored file.
    const replaced = await putRequest('Category/Sub', 'replace', {
      file: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0x01])], { type: 'image/jpeg' })
    });
    assert.equal(replaced.status, 200);
    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS count FROM folder_images').get().count, 1);
    const imageFiles = (await readdir(path.join(process.env.SOUNDVAULT_DATA_DIR, 'images'))).filter((name) => name.startsWith('folder-'));
    assert.equal(imageFiles.length, 1);

    const removed = await putRequest('Category/Sub', 'remove');
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).folderImage, null);
    const afterRemoval = await getFolderImage({ url: new URL('/api/folders/image?path=Category%2FSub', origin) });
    assert.equal(afterRemoval.status, 404);
    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS count FROM folder_images').get().count, 0);
    const filesAfterRemoval = (await readdir(path.join(process.env.SOUNDVAULT_DATA_DIR, 'images'))).filter((name) => name.startsWith('folder-'));
    assert.equal(filesAfterRemoval.length, 0);
  } finally {
    await cleanup();
  }
});

test('folder image endpoint enforces admin role and same-origin requests', async () => {
  const cleanup = await setup();
  try {
    const deniedByRole = await putRequest('Category/Sub', 'replace', {
      file: new Blob([jpeg], { type: 'image/jpeg' }),
      locals: userLocals
    });
    assert.equal(deniedByRole.status, 403);

    const deniedByOrigin = await putRequest('Category/Sub', 'replace', {
      file: new Blob([jpeg], { type: 'image/jpeg' }),
      targetOrigin: 'https://attacker.example.invalid'
    });
    assert.equal(deniedByOrigin.status, 403);

    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS count FROM folder_images').get().count, 0);
  } finally {
    await cleanup();
  }
});

test('folder image endpoint validates folder paths and uploads', async () => {
  const cleanup = await setup();
  try {
    const unknownFolder = await putRequest('Category/Missing', 'replace', {
      file: new Blob([jpeg], { type: 'image/jpeg' })
    });
    assert.equal(unknownFolder.status, 404);

    const missingPath = await putRequest(undefined, 'replace', {
      file: new Blob([jpeg], { type: 'image/jpeg' })
    });
    assert.equal(missingPath.status, 400);

    const traversal = await putRequest('../Category/Sub', 'replace', {
      file: new Blob([jpeg], { type: 'image/jpeg' })
    });
    assert.equal(traversal.status, 400);

    const badAction = await putRequest('Category/Sub', 'keep', {
      file: new Blob([jpeg], { type: 'image/jpeg' })
    });
    assert.equal(badAction.status, 400);

    const missingFile = await putRequest('Category/Sub', 'replace');
    assert.equal(missingFile.status, 400);

    const wrongType = await putRequest('Category/Sub', 'replace', {
      file: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/png' })
    });
    assert.equal(wrongType.status, 400);

    const disguised = await putRequest('Category/Sub', 'replace', {
      file: new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47])], { type: 'image/jpeg' })
    });
    assert.equal(disguised.status, 400);

    const oversized = await putRequest('Category/Sub', 'replace', {
      file: new Blob([new Uint8Array(10 * 1024 * 1024 + 1)], { type: 'image/jpeg' })
    });
    assert.equal(oversized.status, 413);

    const missingImagePath = await getFolderImage({ url: new URL('/api/folders/image', origin) });
    assert.equal(missingImagePath.status, 404);
    const traversalRead = await getFolderImage({ url: new URL('/api/folders/image?path=..%2FCategory%2FSub', origin) });
    assert.equal(traversalRead.status, 404);

    assert.equal(getDatabase().prepare('SELECT COUNT(*) AS count FROM folder_images').get().count, 0);
  } finally {
    await cleanup();
  }
});
