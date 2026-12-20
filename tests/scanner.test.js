import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile, rename } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { openDatabase } from '../src/lib/server/database.js';
import { discoverProducts, isArchiveFile, scanLibrary } from '../src/lib/server/scanner.js';

async function fixture() {
  const temporaryDirectory = await mkdtemp(path.join(os.tmpdir(), 'soundvault-test-'));
  const root = path.join(temporaryDirectory, 'library');
  await mkdir(root);
  const db = openDatabase(path.join(temporaryDirectory, 'soundvault.sqlite'));
  return {
    root,
    db,
    async close() {
      db.close();
      await rm(temporaryDirectory, { recursive: true, force: true });
    }
  };
}

async function writeSizedFile(filename, bytes) {
  await mkdir(path.dirname(filename), { recursive: true });
  await writeFile(filename, Buffer.alloc(bytes, 1));
}

test('folders with distinct archive sets create separate products and group partNN volumes', async () => {
  const f = await fixture();
  try {
    const folder = path.join(f.root, 'Instruments', 'SynthCo', 'Synth');
    await writeSizedFile(path.join(folder, 'synth.part01.RAR'), 3);
    await writeSizedFile(path.join(folder, 'synth.part02.RAR'), 5);
    await writeSizedFile(path.join(folder, 'extra.ZIP'), 7);
    await writeSizedFile(path.join(folder, 'extra.z01'), 4);
    await writeSizedFile(path.join(folder, 'readme.txt'), 2);
    await writeSizedFile(path.join(f.root, 'loose.ZIP'), 11);

    const products = await discoverProducts(f.root);
    assert.equal(products.length, 3);
    const rarProduct = products.find((product) => product.name.toLowerCase() === 'synth');
    const zipProduct = products.find((product) => product.name.toLowerCase() === 'extra');
    const looseProduct = products.find((product) => product.name === 'loose');
    assert.deepEqual(rarProduct.categoryPath, ['Instruments', 'SynthCo', 'Synth']);
    assert.equal(rarProduct.archiveSizeBytes, 8);
    assert.equal(rarProduct.files.length, 2);
    assert.equal(zipProduct.archiveSizeBytes, 7);
    assert.equal(zipProduct.files.length, 1);
    assert.equal(looseProduct.archiveSizeBytes, 11);
    assert.ok(products.every((product) => !product.files.some((file) => file.name === 'readme.txt')));
  } finally {
    await f.close();
  }
});

test('Neural DSP R2R archives in a Guitar folder become individual products', async () => {
  const f = await fixture();
  try {
    const folder = path.join(f.root, 'Guitar Amp Modellers', 'Neural DSP', 'Guitar');
    const archiveNames = [
      'Neural DSP Archetype Misha Mansoor X v1.0.1-R2R.rar',
      'Neural DSP Archetype Nolly X v1.0.2-R2R.rar',
      'Neural DSP Archetype Petrucci X v1.0.0-R2R.rar',
      'Neural DSP Parallax X v1.0.0-R2R.rar'
    ];
    for (const name of archiveNames) await writeSizedFile(path.join(folder, name), 10);

    const products = await discoverProducts(f.root);
    assert.equal(products.length, archiveNames.length);
    assert.deepEqual(products.map((product) => product.name).sort(), archiveNames.map((name) => name.slice(0, -4)).sort());
    assert.ok(products.every((product) => product.files.length === 1));
  } finally {
    await f.close();
  }
});

test('legacy RAR .rNN volumes are grouped with their matching base archive', async () => {
  const f = await fixture();
  try {
    const folder = path.join(f.root, 'Guitar Amp Modellers', 'Neural DSP', 'Guitar');
    await writeSizedFile(path.join(folder, 'Legacy Pack.rar'), 2);
    await writeSizedFile(path.join(folder, 'Legacy Pack.r00'), 3);
    await writeSizedFile(path.join(folder, 'Legacy Pack.r01'), 4);
    await writeSizedFile(path.join(folder, 'Separate Product.rar'), 8);

    const products = await discoverProducts(f.root);
    assert.equal(products.length, 2);
    const legacy = products.find((product) => product.name === 'Legacy Pack');
    const separate = products.find((product) => product.name === 'Separate Product');
    assert.equal(legacy.archiveSizeBytes, 9);
    assert.deepEqual(legacy.files.map((file) => file.name).sort(), ['Legacy Pack.r00', 'Legacy Pack.r01', 'Legacy Pack.rar']);
    assert.deepEqual(legacy.categoryPath, ['Guitar Amp Modellers', 'Neural DSP', 'Guitar']);
    assert.equal(separate.archiveSizeBytes, 8);
  } finally {
    await f.close();
  }
});

test('nested IR folders keep the actual product folder name and browse path segments', async () => {
  const f = await fixture();
  try {
    const productPath = path.join('IRs', 'Guitar Cab IRs', 'Neutron Studios Quantum Speaker CV30 (Celestion Vintage 30) NAM-ARCADiA');
    await writeSizedFile(path.join(f.root, productPath, 'Impulse Files', 'cabinet.wav'), 8);

    const [product] = await discoverProducts(f.root);
    assert.equal(product.name, 'Neutron Studios Quantum Speaker CV30 (Celestion Vintage 30) NAM-ARCADiA');
    assert.deepEqual(product.categoryPath, ['IRs', 'Guitar Cab IRs']);
    assert.equal(product.files[0].relativePath, 'Impulse Files/cabinet.wav');
  } finally {
    await f.close();
  }
});

test('product boundary rule is configurable', async () => {
  const f = await fixture();
  try {
    await writeSizedFile(path.join(f.root, 'Collection', 'main.zip'), 4);
    await writeSizedFile(path.join(f.root, 'Collection', 'Nested', 'nested.rar'), 6);

    const leafProducts = await discoverProducts(f.root, 'leaf');
    const archiveFolderProducts = await discoverProducts(f.root, 'archive-folder');
    assert.equal(leafProducts.length, 2);
    assert.equal(archiveFolderProducts.length, 2);
    assert.ok(archiveFolderProducts.some((product) => product.name === 'Collection'));
    await assert.rejects(discoverProducts(f.root, 'unsupported'), /Unsupported product boundary/);
  } finally {
    await f.close();
  }
});

test('renames create an unmatched metadata record for manual reassignment', async () => {
  const f = await fixture();
  try {
    const oldProductPath = path.join(f.root, 'Category', 'Old Product');
    await writeSizedFile(path.join(oldProductPath, 'bundle.rar'), 12);
    await scanLibrary({ db: f.db, libraryRoot: f.root });

    const old = f.db.prepare('SELECT id FROM products WHERE active = 1').get();
    f.db.prepare('UPDATE products SET description = ? WHERE id = ?').run('Keep these notes', old.id);
    await rename(oldProductPath, path.join(f.root, 'Category', 'Renamed Product'));
    await scanLibrary({ db: f.db, libraryRoot: f.root });

    const oldRow = f.db.prepare('SELECT active, description FROM products WHERE id = ?').get(old.id);
    const newRow = f.db.prepare('SELECT id, active FROM products WHERE relative_path = ?').get('Category/Renamed Product');
    assert.equal(oldRow.active, 0);
    assert.equal(oldRow.description, 'Keep these notes');
    assert.equal(newRow.active, 1);
    assert.notEqual(newRow.id, old.id);
  } finally {
    await f.close();
  }
});

test('a failed scan preserves the previous active catalogue', async () => {
  const f = await fixture();
  try {
    await writeSizedFile(path.join(f.root, 'Product', 'bundle.rar'), 12);
    await scanLibrary({ db: f.db, libraryRoot: f.root });

    await assert.rejects(
      scanLibrary({ db: f.db, libraryRoot: path.join(f.root, 'missing') }),
      /Library scan failed/
    );
    assert.equal(f.db.prepare('SELECT COUNT(*) AS count FROM products WHERE active = 1').get().count, 1);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS count FROM scan_runs WHERE status = 'failed'").get().count, 1);
  } finally {
    await f.close();
  }
});

test('archive matching is case-insensitive and recognizes legacy RAR volumes', () => {
  assert.equal(isArchiveFile('bundle.RAR'), true);
  assert.equal(isArchiveFile('bundle.zip'), true);
  assert.equal(isArchiveFile('bundle.r00'), true);
  assert.equal(isArchiveFile('bundle.z01'), true);
  assert.equal(isArchiveFile('notes.txt'), false);
});
