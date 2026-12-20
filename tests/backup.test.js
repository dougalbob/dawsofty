import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import Database from 'better-sqlite3';
import { x as extractTar } from 'tar';
import { openDatabase } from '../src/lib/server/database.js';
import {
  BackupError, createBackup, getBackupIntervalHours, isBackupName, listBackups, resolveBackupPath, setBackupIntervalHours
} from '../src/lib/server/backup.js';
import { discoverProducts } from '../src/lib/server/scanner.js';
import { GET as listRoute, POST as startBackupRoute } from '../src/routes/api/admin/backups/+server.js';
import { PUT as scheduleRoute } from '../src/routes/api/admin/backups/schedule/+server.js';
import { GET as downloadRoute } from '../src/routes/api/admin/backups/[name]/+server.js';

const adminLocals = { access: { configured: true, authenticated: true, role: 'admin' } };
const userLocals = { access: { configured: true, authenticated: true, role: 'user' } };
const origin = 'https://catalog.example.invalid';

async function tempDir() {
  return mkdtemp(path.join(os.tmpdir(), 'soundvault-backup-test-'));
}

function addProduct(db, id, name) {
  const now = new Date().toISOString();
  db.prepare(`INSERT INTO products (id, relative_path, name, active, created_at, updated_at)
    VALUES (?, ?, ?, 1, ?, ?)`).run(id, `Category/${name}`, name, now, now);
}

test('backup archive contains a verified database snapshot, images, and a manifest', async () => {
  const directory = await tempDir();
  const dataDirectory = path.join(directory, 'data');
  const backupDirectory = path.join(directory, 'backups');
  const db = openDatabase(path.join(dataDirectory, 'soundvault.sqlite'));
  try {
    addProduct(db, 'product-1', 'Alpha');
    await mkdir(path.join(dataDirectory, 'images'), { recursive: true });
    await writeFile(path.join(dataDirectory, 'images', 'cover.jpg'), Buffer.from([0xff, 0xd8, 0xff, 0x00]));

    const result = await createBackup({ db, dataDirectory, backupDirectory });
    assert.ok(isBackupName(result.name));
    assert.ok(result.sizeBytes > 0);

    const extractTo = path.join(directory, 'extracted');
    await mkdir(extractTo);
    await extractTar({ file: path.join(backupDirectory, result.name), cwd: extractTo });

    const copy = new Database(path.join(extractTo, 'soundvault.sqlite'), { readonly: true });
    assert.equal(copy.prepare('SELECT COUNT(*) AS n FROM products').get().n, 1);
    assert.equal(copy.pragma('integrity_check', { simple: true }), 'ok');
    copy.close();
    assert.ok((await readdir(path.join(extractTo, 'images'))).includes('cover.jpg'));
    const manifest = JSON.parse(await readFile(path.join(extractTo, 'manifest.json'), 'utf8'));
    assert.equal(manifest.productCount, 1);
    assert.equal(manifest.imageCount, 1);

    // No partial or staging files are left behind; only the finished archive is listed.
    const entries = await readdir(backupDirectory);
    assert.deepEqual(entries.filter((entry) => !isBackupName(entry)), []);
    const listed = await listBackups(backupDirectory);
    assert.equal(listed[0].name, result.name);
  } finally {
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('the backup folder inside the library is never catalogued as a product', async () => {
  const directory = await tempDir();
  try {
    const library = path.join(directory, 'library');
    const backups = path.join(library, 'backups');
    await mkdir(path.join(library, 'Guitar', 'Amp'), { recursive: true });
    await mkdir(backups, { recursive: true });
    await writeFile(path.join(library, 'Guitar', 'Amp', 'plugin.zip'), 'x');
    await writeFile(path.join(backups, 'soundvault-backup-20260101T000000Z.tar.gz'), 'x');

    const without = await discoverProducts(library);
    assert.ok(without.some((product) => product.relativePath.startsWith('backups')));

    const withExclusion = await discoverProducts(library, 'leaf', { excludePaths: [backups] });
    assert.equal(withExclusion.some((product) => product.relativePath.startsWith('backups')), false);
    assert.equal(withExclusion.length, 1);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test('backup names and download paths are restricted to generated archives', () => {
  assert.equal(isBackupName('soundvault-backup-20261220T120000Z.tar.gz'), true);
  assert.equal(isBackupName('../soundvault-backup-20261220T120000Z.tar.gz'), false);
  assert.equal(isBackupName('soundvault.sqlite'), false);
  assert.equal(resolveBackupPath('/srv/backups', '../etc/passwd'), null);
  assert.equal(resolveBackupPath('/srv/backups', 'soundvault-backup-20261220T120000Z.tar.gz'), path.resolve('/srv/backups', 'soundvault-backup-20261220T120000Z.tar.gz'));
});

test('backup frequency is validated and stored', () => {
  const db = openDatabase(':memory:');
  try {
    assert.equal(getBackupIntervalHours(db), 0);
    assert.equal(setBackupIntervalHours(db, '24'), 24);
    assert.equal(getBackupIntervalHours(db), 24);
    assert.throws(() => setBackupIntervalHours(db, 5), BackupError);
    assert.throws(() => setBackupIntervalHours(db, null), BackupError);
    assert.equal(getBackupIntervalHours(db), 24);
  } finally {
    db.close();
  }
});

test('backup endpoints are admin-only, same-origin for writes, and serve generated archives', async () => {
  const directory = await tempDir();
  const previous = { data: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH, backup: process.env.SOUNDVAULT_BACKUP_DIR };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  process.env.SOUNDVAULT_BACKUP_DIR = path.join(directory, 'backups');
  const { closeDatabaseForTests, getDatabase } = await import('../src/lib/server/database.js');
  try {
    assert.equal((await listRoute({ locals: userLocals })).status, 403);
    assert.equal((await scheduleRoute({
      request: new Request(`${origin}/api/admin/backups/schedule`, { method: 'PUT', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{"intervalHours":24}' }),
      locals: userLocals
    })).status, 403);
    assert.equal((await startBackupRoute({
      request: new Request(`${origin}/api/admin/backups`, { method: 'POST', headers: { Origin: 'https://evil.example.invalid' } }),
      locals: adminLocals
    })).status, 403);

    const scheduled = await scheduleRoute({
      request: new Request(`${origin}/api/admin/backups/schedule`, { method: 'PUT', headers: { Origin: origin, 'Content-Type': 'application/json' }, body: '{"intervalHours":168}' }),
      locals: adminLocals
    });
    assert.equal(scheduled.status, 200);
    assert.equal((await (await listRoute({ locals: adminLocals })).json()).intervalHours, 168);

    const { name } = await createBackup({ db: getDatabase(), dataDirectory: directory, backupDirectory: process.env.SOUNDVAULT_BACKUP_DIR });
    const download = await downloadRoute({ params: { name }, locals: adminLocals });
    assert.equal(download.status, 200);
    assert.match(download.headers.get('content-disposition'), /attachment; filename="soundvault-backup-/);
    assert.equal((await download.arrayBuffer()).byteLength > 0, true);

    assert.equal((await downloadRoute({ params: { name: '../secret' }, locals: adminLocals })).status, 404);
    assert.equal((await downloadRoute({ params: { name: 'soundvault-backup-20000101T000000Z.tar.gz' }, locals: adminLocals })).status, 404);
    assert.equal((await downloadRoute({ params: { name }, locals: userLocals })).status, 403);
  } finally {
    closeDatabaseForTests();
    for (const [key, value] of [['SOUNDVAULT_DATA_DIR', previous.data], ['SOUNDVAULT_DB_PATH', previous.db], ['SOUNDVAULT_BACKUP_DIR', previous.backup]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
});
