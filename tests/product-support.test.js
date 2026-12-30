import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { x as extractTar } from 'tar';
import { isIsoDate, londonToday, oneMonthBefore, versionCheckProblem, formatUkDate, parseUkDateToIso, formatVersionDate } from '../src/lib/version-check.js';
import { openDatabase, closeDatabaseForTests, getDatabase } from '../src/lib/server/database.js';
import { createBackup } from '../src/lib/server/backup.js';
import { reassignMetadata } from '../src/lib/server/unmatched.js';
import { sanitizeBaseName, supportDownloadName, validateSupportFile, SupportFileValidationError, MAX_SUPPORT_FILE_BYTES } from '../src/lib/server/support-files.js';
import { PUT as saveProduct } from '../src/routes/api/admin/products/[id]/+server.js';
import { POST as uploadSupport } from '../src/routes/api/admin/products/[id]/support/+server.js';
import { DELETE as deleteSupport } from '../src/routes/api/admin/products/[id]/support/[fileId]/+server.js';
import { GET as downloadSupport } from '../src/routes/api/products/[id]/support/[fileId]/+server.js';

const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
const userLocals = { access: { configured: true, authenticated: true, role: 'user' } };
const origin = 'https://catalog.example.invalid';

function addProduct(db, id, name, extra = {}) {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO products (id, relative_path, name, active, created_at, updated_at, tested_install, version_checked_on)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(id, `Category/${name}`, name, extra.active ?? 1, now, now, extra.tested ?? 0, extra.versionCheckedOn ?? '');
}

async function withEnvironment(fn) {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-support-test-'));
  const previous = { data: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH, backup: process.env.SOUNDVAULT_BACKUP_DIR };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  process.env.SOUNDVAULT_BACKUP_DIR = path.join(directory, 'backups');
  try {
    await fn(directory);
  } finally {
    closeDatabaseForTests();
    for (const [key, value] of [['SOUNDVAULT_DATA_DIR', previous.data], ['SOUNDVAULT_DB_PATH', previous.db], ['SOUNDVAULT_BACKUP_DIR', previous.backup]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
}

// ---- Version date rule (#24) -------------------------------------------------

test('UK today and one-month bounds use calendar dates', () => {
  assert.match(londonToday(new Date('2026-12-20T12:00:00Z')), /^2026-12-20$/);
  // Summer time: 23:30 UTC on 31 July is already 1 August in London (BST, UTC+1).
  assert.equal(londonToday(new Date('2026-07-31T23:30:00Z')), '2026-08-01');
  assert.equal(oneMonthBefore('2026-03-31'), '2026-02-28');
  assert.equal(oneMonthBefore('2028-03-31'), '2028-02-29');
  assert.equal(oneMonthBefore('2026-01-15'), '2025-12-15');
  assert.equal(formatUkDate('2026-11-15'), '15/11/2026');
});

test('version dates parse from ISO or UK formats and display as dd/mm/yyyy', () => {
  assert.equal(parseUkDateToIso('2026-01-05'), '2026-01-05');
  assert.equal(parseUkDateToIso('05/01/2026'), '2026-01-05');
  assert.equal(parseUkDateToIso('05.01.2026'), '2026-01-05');
  assert.equal(parseUkDateToIso('29/02/2024'), '2024-02-29');
  assert.equal(parseUkDateToIso('29/02/2026'), '');
  assert.equal(parseUkDateToIso('31/02/2026'), '');
  assert.equal(parseUkDateToIso('2.4.1'), '');
  assert.equal(parseUkDateToIso('2026'), '');
  assert.equal(parseUkDateToIso(''), '');
  assert.equal(formatVersionDate('2026-01-05'), '05/01/2026');
  assert.equal(formatVersionDate('05/01/2026'), '05/01/2026');
  assert.equal(formatVersionDate('legacy text'), 'legacy text');
  assert.equal(formatVersionDate(''), '');
});

test('version date is accepted today, within the last month, and rejected outside that window', () => {
  const today = '2026-12-20';
  assert.equal(versionCheckProblem('2026-12-20', '', today), '');
  assert.equal(versionCheckProblem('2026-11-20', '', today), '');
  assert.match(versionCheckProblem('2026-12-21', '', today), /future/);
  assert.match(versionCheckProblem('2026-11-19', '', today), /last month/);
  assert.match(versionCheckProblem('2026-02-30', '', today), /valid date/);
  assert.equal(versionCheckProblem('', '', today), '');
});

test('an existing version date can be kept or cleared even when it is older than a month', () => {
  const today = '2026-12-20';
  assert.equal(versionCheckProblem('2026-11-15', '2026-11-15', today), '');
  assert.equal(versionCheckProblem('', '2026-11-15', today), '');
  assert.match(versionCheckProblem('2026-10-01', '2026-11-15', today), /last month/);
  assert.equal(isIsoDate('2026-12-20'), true);
});

test('saving a product enforces the version date rule only when the date changes', async () => {
  await withEnvironment(async () => {
    const db = getDatabase();
    addProduct(db, 'product-1', 'Alpha', { versionCheckedOn: '2026-11-15' });
    const put = (metadata) => saveProduct({
      params: { id: 'product-1' },
      request: new Request(`${origin}/api/admin/products/product-1`, {
        method: 'PUT',
        headers: { Origin: origin },
        body: (() => { const form = new FormData(); form.append('metadata', JSON.stringify(metadata)); return form; })()
      }),
      locals: adminLocals
    });

    // Unchanged old date is kept, and the flag is saved.
    const kept = await put({ versionCheckedOn: '2026-11-15', testedInstall: true });
    assert.equal(kept.status, 200);
    const product = (await kept.json()).product;
    assert.equal(product.testedInstall, true);
    assert.equal(product.versionCheckedOn, '2026-11-15');

    // Changing to a date older than a month is rejected.
    const rejected = await put({ versionCheckedOn: '2026-01-01', testedInstall: true });
    assert.equal(rejected.status, 400);
    assert.match((await rejected.json()).error, /last month/);

    // A new date within the month is accepted.
    const today = londonToday();
    const accepted = await put({ versionCheckedOn: today, testedInstall: false });
    assert.equal(accepted.status, 200);
    assert.equal((await accepted.json()).product.versionCheckedOn, today);
  });
});

// ---- Support files (#25) -----------------------------------------------------

test('support files are checked by signature and size', () => {
  assert.deepEqual(validateSupportFile(Buffer.from('%PDF-1.7 hello'), 'Guide.PDF'), { extension: 'pdf', mimeType: 'application/pdf' });
  assert.equal(validateSupportFile(Buffer.from('Plain notes – café'), 'notes.txt').extension, 'txt');
  const jpegBytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
  assert.deepEqual(validateSupportFile(jpegBytes, 'screen.jpg'), { extension: 'jpg', mimeType: 'image/jpeg' });
  assert.deepEqual(validateSupportFile(jpegBytes, 'Screen.JPEG'), { extension: 'jpg', mimeType: 'image/jpeg' });
  assert.throws(() => validateSupportFile(Buffer.from([0x89, 0x50, 0x4e, 0x47]), 'screen.jpg'), /valid JPG/);
  assert.throws(() => validateSupportFile(Buffer.from('not a picture'), 'screen.jpg'), /valid JPG/);
  assert.throws(() => validateSupportFile(jpegBytes, 'screen.png'), /Only PDF, TXT or JPG/);
  assert.throws(() => validateSupportFile(Buffer.from('MZ....'), 'setup.exe'), SupportFileValidationError);
  assert.throws(() => validateSupportFile(Buffer.from('<html>'), 'page.pdf'), /valid PDF/);
  assert.throws(() => validateSupportFile(Buffer.from([0x41, 0x00, 0x42]), 'notes.txt'), /plain text/);
  assert.throws(() => validateSupportFile(Buffer.from([0xff, 0xfe, 0xfd]), 'notes.txt'), /UTF-8/);
  assert.throws(() => validateSupportFile(Buffer.alloc(0), 'empty.txt'), /empty/);
  assert.throws(() => validateSupportFile(Buffer.alloc(MAX_SUPPORT_FILE_BYTES + 1, 0x61), 'big.txt'), (error) => error.status === 413);
});

test('support download names mirror the product name and are numbered', () => {
  assert.equal(supportDownloadName('Example product name', 1, 'pdf'), 'Example product name install instructions-01.pdf');
  assert.equal(supportDownloadName('Example product name', 12, 'txt'), 'Example product name install instructions-12.txt');
  assert.equal(sanitizeBaseName('Bad/Name: <x>?'), 'Bad Name x');
  assert.equal(sanitizeBaseName('   '), 'Product');
});

test('admins attach, replace, and remove support files while every user can download them', async () => {
  await withEnvironment(async () => {
    const db = getDatabase();
    addProduct(db, 'product-1', 'Example product name');
    const attach = (file, locals = adminLocals, originHeader = origin) => {
      const form = new FormData();
      form.append('file', file);
      return uploadSupport({
        params: { id: 'product-1' },
        request: new Request(`${origin}/api/admin/products/product-1/support`, { method: 'POST', headers: originHeader ? { Origin: originHeader } : {}, body: form }),
        locals
      });
    };
    const pdf = new Blob([Buffer.from('%PDF-1.4 installation steps')], { type: 'application/pdf' });

    assert.equal((await attach(pdf, userLocals)).status, 403);
    assert.equal((await attach(pdf, adminLocals, 'https://evil.example.invalid')).status, 403);

    const first = await attach(new File([Buffer.from('%PDF-1.4 one')], 'manual.pdf', { type: 'application/pdf' }));
    assert.equal(first.status, 201);
    const second = await attach(new File([Buffer.from('Step one\nStep two')], 'steps.txt', { type: 'text/plain' }));
    assert.equal(second.status, 201);
    const files = (await second.json()).product.supportFiles;
    assert.deepEqual(files.map((file) => file.name), [
      'Example product name install instructions-01.pdf',
      'Example product name install instructions-02.txt'
    ]);

    const bad = await attach(new File([Buffer.from('MZ')], 'setup.exe'));
    assert.equal(bad.status, 400);

    // Standard users can download; the download carries the product-based name and nosniff.
    const downloadUrl = files[0].url.split('/');
    const fileId = decodeURIComponent(downloadUrl.at(-1));
    const download = await downloadSupport({ params: { id: 'product-1', fileId } });
    assert.equal(download.status, 200);
    assert.equal(download.headers.get('content-type'), 'application/pdf');
    assert.equal(download.headers.get('x-content-type-options'), 'nosniff');
    assert.match(download.headers.get('content-disposition'), /filename\*=UTF-8''Example%20product%20name%20install%20instructions-01\.pdf/);
    assert.equal(Buffer.from(await download.arrayBuffer()).toString(), '%PDF-1.4 one');

    // Removing a file deletes the row and the stored bytes.
    const removed = await deleteSupport({
      params: { id: 'product-1', fileId },
      request: new Request(`${origin}/api/admin/products/product-1/support/${fileId}`, { method: 'DELETE', headers: { Origin: origin } }),
      locals: adminLocals
    });
    assert.equal(removed.status, 200);
    assert.equal((await removed.json()).product.supportFiles.length, 1);
    assert.equal((await downloadSupport({ params: { id: 'product-1', fileId } })).status, 404);
  });
});

test('admins attach JPG install files that download as images', async () => {
  await withEnvironment(async () => {
    const db = getDatabase();
    addProduct(db, 'product-1', 'Alpha');
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
    const form = new FormData();
    form.append('file', new File([bytes], 'step one.jpeg', { type: 'image/jpeg' }));
    const response = await uploadSupport({
      params: { id: 'product-1' },
      request: new Request(`${origin}/api/admin/products/product-1/support`, { method: 'POST', headers: { Origin: origin }, body: form }),
      locals: adminLocals
    });
    assert.equal(response.status, 201);
    const [file] = (await response.json()).product.supportFiles;
    assert.equal(file.name, 'Alpha install instructions-01.jpg');

    const download = await downloadSupport({ params: { id: 'product-1', fileId: file.id } });
    assert.equal(download.status, 200);
    assert.equal(download.headers.get('content-type'), 'image/jpeg');
    assert.match(download.headers.get('content-disposition'), /^attachment;/);
    assert.deepEqual(Buffer.from(await download.arrayBuffer()), bytes);
  });
});

test('existing databases are upgraded to accept JPG install files without losing attachments', async () => {
  await withEnvironment(async (directory) => {
    const filename = path.join(directory, 'soundvault.sqlite');
    const insert = (db, id, sequence, extension) => db.prepare(`INSERT INTO product_support_files
      (id, product_id, sequence, extension, mime_type, stored_path, size_bytes, created_at)
      VALUES (?, 'product-1', ?, ?, 'application/octet-stream', ?, 10, '2026-12-01T00:00:00.000Z')`).run(id, sequence, extension, `support/${id}`);

    // Recreate the table as releases up to v0.18.0 defined it.
    let db = openDatabase(filename);
    addProduct(db, 'product-1', 'Alpha');
    db.exec(`DROP TABLE product_support_files;
      CREATE TABLE product_support_files (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
        sequence INTEGER NOT NULL,
        extension TEXT NOT NULL CHECK (extension IN ('pdf', 'txt')),
        mime_type TEXT NOT NULL,
        stored_path TEXT NOT NULL,
        size_bytes INTEGER NOT NULL,
        created_at TEXT NOT NULL,
        UNIQUE (product_id, sequence)
      );
      DELETE FROM schema_migrations WHERE version = 13;`);
    insert(db, 'old-pdf', 1, 'pdf');
    insert(db, 'old-txt', 2, 'txt');
    assert.throws(() => insert(db, 'early-jpg', 3, 'jpg'), /CHECK constraint/);
    const columns = 'id, product_id, sequence, extension, mime_type, stored_path, size_bytes, created_at';
    const before = db.prepare(`SELECT ${columns} FROM product_support_files ORDER BY sequence`).all();
    db.close();

    // Opening twice proves the upgrade is safe to repeat on every start.
    openDatabase(filename).close();
    db = openDatabase(filename);
    assert.deepEqual(db.prepare(`SELECT ${columns} FROM product_support_files ORDER BY sequence`).all(), before);
    // Rebuilt rows keep their bytes and become downloadable attachments.
    assert.deepEqual(
      db.prepare('SELECT usage FROM product_support_files ORDER BY sequence').all().map((row) => row.usage),
      ['attachment', 'attachment']
    );
    insert(db, 'new-jpg', 3, 'jpg');
    assert.throws(() => insert(db, 'duplicate', 3, 'jpg'), /UNIQUE constraint/);
    assert.throws(() => insert(db, 'program', 4, 'exe'), /CHECK constraint/);
    assert.equal(db.pragma('foreign_keys', { simple: true }), 1);
    assert.deepEqual(db.pragma('foreign_key_check'), []);
    db.prepare("DELETE FROM products WHERE id = 'product-1'").run();
    assert.equal(db.prepare('SELECT COUNT(*) AS total FROM product_support_files').get().total, 0);
    db.close();
  });
});

test('backups include the support files and reassignment carries them with the product metadata', async () => {
  await withEnvironment(async (directory) => {
    const db = getDatabase();
    addProduct(db, 'product-1', 'Alpha');
    await mkdir(path.join(directory, 'support'), { recursive: true });
    await writeFile(path.join(directory, 'support', 'alpha.pdf'), '%PDF-1.4 backup test');

    const result = await createBackup({ db, dataDirectory: directory, backupDirectory: path.join(directory, 'backups') });
    const extractTo = path.join(directory, 'extracted');
    await mkdir(extractTo);
    await extractTar({ file: path.join(directory, 'backups', result.name), cwd: extractTo });
    assert.ok((await readdir(path.join(extractTo, 'support'))).includes('alpha.pdf'));
    const manifest = JSON.parse(await readFile(path.join(extractTo, 'manifest.json'), 'utf8'));
    assert.equal(manifest.supportFileCount, 1);
    const copy = new Database(path.join(extractTo, 'soundvault.sqlite'), { readonly: true });
    assert.equal(copy.pragma('integrity_check', { simple: true }), 'ok');
    copy.close();
  });

  await withEnvironment(() => {
    const db = getDatabase();
    addProduct(db, 'unmatched-1', 'Old name', { active: 0, tested: 1, versionCheckedOn: '2026-12-01' });
    addProduct(db, 'active-1', 'New name');
    const now = new Date().toISOString();
    db.prepare(`INSERT INTO product_support_files (id, product_id, sequence, extension, mime_type, stored_path, size_bytes, created_at)
      VALUES ('file-1', 'unmatched-1', 1, 'pdf', 'application/pdf', 'support/x.pdf', 10, ?)`).run(now);

    const moved = reassignMetadata(db, 'unmatched-1', 'active-1');
    assert.equal(moved.testedInstall, true);
    assert.equal(moved.versionCheckedOn, '2026-12-01');
    assert.equal(moved.supportFiles[0].name, 'New name install instructions-01.pdf');
  });
});
