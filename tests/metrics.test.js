import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { closeDatabaseForTests, openDatabase } from '../src/lib/server/database.js';
import { getLibraryMetrics, recordLibrarySnapshot } from '../src/lib/server/metrics.js';
import { scanLibrary } from '../src/lib/server/scanner.js';
import { GET as getMetrics } from '../src/routes/api/metrics/+server.js';

const MB = 1024 ** 2;
const GB = 1024 ** 3;
const NOW = new Date('2026-12-20T12:00:00Z');

async function seededDb() {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-metrics-test-'));
  const db = openDatabase(path.join(directory, 'soundvault.sqlite'));

  const insertScan = db.prepare(`
    INSERT INTO scan_runs (id, started_at, completed_at, status, products_found)
    VALUES (?, ?, ?, 'succeeded', ?)
  `);
  for (const [id, at, found] of [
    ['s0', '2025-12-31T10:00:00.000Z', 4],
    ['s1', '2026-01-20T10:00:00.000Z', 6],
    ['s2', '2026-02-02T10:00:00.000Z', 7],
    ['s3', '2026-06-15T10:00:00.000Z', 9],
    ['s4', '2026-11-30T10:00:00.000Z', 5],
    ['s5', '2026-12-05T10:00:00.000Z', 3]
  ]) insertScan.run(id, at, at, found);

  const insertProduct = db.prepare(`
    INSERT INTO products (id, relative_path, name, category_path_json, files_json, archive_size_bytes,
      active, last_seen_scan_id, developer_name, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  // Drums: 8 GiB archive plus a 1 GiB loose file -> 9 GiB on disk.
  insertProduct.run('drums', 'Drums/BigPack', 'BigPack', '["Drums","EZX"]',
    JSON.stringify([{ name: 'pack.rar', sizeBytes: 8 * GB }, { name: 'notes.txt', sizeBytes: 1 * GB }]),
    8 * GB, 1, 's5', 'Toontrack', '2026-01-10T10:00:00.000Z', '2026-12-05T10:00:00.000Z');
  // Native Instruments: one extracted 20 GiB library file, no archive.
  insertProduct.run('ni', 'Native Instruments/BigLib', 'BigLib', '["Native Instruments","Kontakt"]',
    JSON.stringify([{ name: 'lib.nki', sizeBytes: 20 * GB }]),
    0, 1, 's5', '', '2026-12-02T10:00:00.000Z', '2026-12-05T10:00:00.000Z');
  insertProduct.run('audio', 'Audio Utilities/Tool', 'Tool', '["Audio Utilities"]',
    JSON.stringify([{ name: 'tool.zip', sizeBytes: 100 * MB }]),
    100 * MB, 1, 's5', 'Utility Co', '2026-11-15T10:00:00.000Z', '2026-12-05T10:00:00.000Z');
  // Removed: discovered missing at the first scan after its last_seen scan.
  insertProduct.run('removed-feb', 'Mix Plugins/Gone', 'Gone Feb', '["Mix Plugins"]',
    JSON.stringify([{ name: 'gone.rar', sizeBytes: 2 * GB }]),
    2 * GB, 0, 's1', 'Gone Co', '2026-01-05T10:00:00.000Z', '2026-01-20T10:00:00.000Z');
  insertProduct.run('removed-dec', 'DAWs/Gone', 'Gone Dec', '["DAWs"]',
    JSON.stringify([{ name: 'gone.zip', sizeBytes: 500 * MB }]),
    500 * MB, 0, 's4', 'Gone Co', '2026-03-01T10:00:00.000Z', '2026-11-30T10:00:00.000Z');

  return { db, directory };
}

test('metrics totals and category sizes count catalogued files, not just archives', async () => {
  const { db, directory } = await seededDb();
  try {
    const metrics = getLibraryMetrics(db, NOW);
    assert.equal(metrics.totals.products, 3);
    assert.equal(metrics.totals.inactiveProducts, 2);
    assert.equal(metrics.totals.files, 4);
    assert.equal(metrics.totals.filesBytes, 29 * GB + 100 * MB);
    assert.equal(metrics.totals.archiveBytes, 8 * GB + 100 * MB);
    assert.equal(metrics.totals.categories, 3);
    assert.equal(metrics.totals.developers, 2);
    assert.equal(metrics.totals.lastScanAt, '2026-12-05T10:00:00.000Z');
    assert.equal(metrics.totals.lastScanProducts, 3);

    assert.deepEqual(metrics.categories.map((entry) => entry.name),
      ['Native Instruments', 'Drums', 'Audio Utilities']);
    const drums = metrics.categories[1];
    assert.equal(drums.files, 2);
    assert.equal(drums.filesBytes, 9 * GB);
    assert.equal(drums.archiveBytes, 8 * GB);
    assert.equal(drums.products, 1);
    const shareTotal = metrics.categories.reduce((total, entry) => total + entry.share, 0);
    assert.ok(Math.abs(shareTotal - 1) < 1e-9);

    assert.equal(metrics.developers[0].name, 'No developer');
    assert.equal(metrics.developers[1].name, 'Toontrack');
    assert.deepEqual(metrics.largestProducts.map((product) => product.id), ['ni', 'drums', 'audio']);
  } finally {
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('growth reconstructs added and removed per month and carries product counts forward', async () => {
  const { db, directory } = await seededDb();
  try {
    const { months, thisMonth } = getLibraryMetrics(db, NOW).growth;
    assert.equal(months.length, 12);
    assert.equal(months[0].month, '2026-01');
    assert.equal(months[11].month, '2026-12');

    const byMonth = Object.fromEntries(months.map((entry) => [entry.month, entry]));
    assert.equal(byMonth['2026-01'].added, 2);
    assert.equal(byMonth['2026-01'].addedFilesBytes, 11 * GB);
    assert.equal(byMonth['2026-01'].activeProducts, 6);
    assert.equal(byMonth['2026-02'].removed, 1);
    assert.equal(byMonth['2026-02'].removedFilesBytes, 2 * GB);
    assert.equal(byMonth['2026-02'].activeProducts, 7);
    assert.equal(byMonth['2026-05'].activeProducts, 7);
    assert.equal(byMonth['2026-06'].activeProducts, 9);
    assert.equal(byMonth['2026-10'].activeProducts, 9);
    assert.equal(byMonth['2026-11'].activeProducts, 5);

    assert.equal(thisMonth.month, '2026-12');
    assert.deepEqual(
      { added: thisMonth.added, removed: thisMonth.removed, net: thisMonth.net, activeProducts: thisMonth.activeProducts },
      { added: 1, removed: 1, net: 0, activeProducts: 3 }
    );
    assert.equal(thisMonth.addedFilesBytes, 20 * GB);
  } finally {
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('a baseline snapshot is seeded once and scan snapshots append in order', async () => {
  const { db, directory } = await seededDb();
  try {
    const first = getLibraryMetrics(db, NOW);
    assert.equal(first.snapshots.length, 1);
    assert.equal(first.snapshots[0].takenAt, NOW.toISOString());
    assert.equal(first.snapshots[0].productsFound, 3);
    assert.equal(first.snapshots[0].filesBytes, 29 * GB + 100 * MB);
    assert.equal(first.snapshots[0].categories.Drums.filesBytes, 9 * GB);
    assert.equal(first.snapshots[0].categories['Native Instruments'].filesBytes, 20 * GB);

    assert.equal(getLibraryMetrics(db, NOW).snapshots.length, 1);

    recordLibrarySnapshot(db, {
      scanRunId: 's5',
      takenAt: '2026-12-21T10:00:00.000Z',
      productsFound: 3,
      archiveBytes: 8 * GB,
      filesBytes: 31 * GB,
      categories: {}
    });
    const snapshots = getLibraryMetrics(db, NOW).snapshots;
    assert.equal(snapshots.length, 2);
    assert.equal(snapshots[1].filesBytes, 31 * GB);
    assert.deepEqual(snapshots[1].categories, {});
  } finally {
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('successful scans record a library snapshot with total and per-category sizes', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-metrics-scan-test-'));
  const root = path.join(directory, 'library');
  const db = openDatabase(path.join(directory, 'soundvault.sqlite'));
  try {
    await mkdir(path.join(root, 'Drums', 'BigPack'), { recursive: true });
    await writeFile(path.join(root, 'Drums', 'BigPack', 'pack.rar'), '1234');
    await scanLibrary({ db, libraryRoot: root });

    await mkdir(path.join(root, 'Native Instruments', 'BigLib'), { recursive: true });
    await writeFile(path.join(root, 'Native Instruments', 'BigLib', 'lib.nki'), '123456');
    await scanLibrary({ db, libraryRoot: root });

    const snapshots = db.prepare(`
      SELECT taken_at, products_found, archive_bytes, files_bytes, categories_json
      FROM library_snapshots ORDER BY taken_at ASC, rowid ASC
    `).all();
    assert.equal(snapshots.length, 2);
    assert.equal(snapshots[0].products_found, 1);
    assert.equal(snapshots[0].files_bytes, 4);
    assert.equal(snapshots[0].archive_bytes, 4);
    assert.equal(snapshots[1].products_found, 2);
    assert.equal(snapshots[1].files_bytes, 10);
    assert.equal(snapshots[1].archive_bytes, 4);
    assert.deepEqual(Object.keys(JSON.parse(snapshots[1].categories_json)).sort(),
      ['Drums', 'Native Instruments']);
  } finally {
    db.close();
    await rm(directory, { recursive: true, force: true });
  }
});

test('metrics endpoint serves standard users and denies unauthenticated or unconfigured access', async () => {
  const directory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-metrics-route-test-'));
  const previous = { data: process.env.SOUNDVAULT_DATA_DIR, db: process.env.SOUNDVAULT_DB_PATH };
  process.env.SOUNDVAULT_DATA_DIR = directory;
  process.env.SOUNDVAULT_DB_PATH = path.join(directory, 'soundvault.sqlite');
  try {
    const user = getMetrics({ locals: { access: { configured: true, authenticated: true, role: 'user', email: 'user@example.invalid' } } });
    assert.equal(user.status, 200);
    const { metrics } = await user.json();
    assert.equal(metrics.totals.products, 0);

    const denied = getMetrics({ locals: { access: { configured: true, authenticated: false, role: null, email: null } } });
    assert.equal(denied.status, 401);

    const unconfigured = getMetrics({ locals: { access: { configured: false, authenticated: false } } });
    assert.equal(unconfigured.status, 503);
  } finally {
    closeDatabaseForTests();
    for (const [key, value] of [['SOUNDVAULT_DATA_DIR', previous.data], ['SOUNDVAULT_DB_PATH', previous.db]]) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await rm(directory, { recursive: true, force: true });
  }
});
