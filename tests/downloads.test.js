import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { listProducts } from '../src/lib/server/catalog.js';
import { openDatabase } from '../src/lib/server/database.js';
import { attachDownloadUrls, buildArchiveDownloadUrl, resolveLibraryFilePath } from '../src/lib/server/downloads.js';

test('returns no download links when base URL is unset or unsafe', () => {
  const files = [{ name: 'synth.rar', relativePath: 'synth.rar', sizeBytes: 100 }];
  for (const baseUrl of ['', '   ', 'javascript:alert(1)', 'ftp://files.example.ts.net', 'https://user:pass@files.example.ts.net', 'https://files.example.ts.net?foo=bar', 'https://files.example.ts.net#frag']) {
    assert.equal(buildArchiveDownloadUrl('Synths/Synth', files, files[0], { baseUrl, backupPrefix: null }), '');
    assert.deepEqual(attachDownloadUrls('Synths/Synth', files, { baseUrl, backupPrefix: null }), files);
  }
});

test('builds ?dl links for archive files only and normalizes base URLs', () => {
  const files = [
    { name: 'pack.part01.RAR', relativePath: 'pack.part01.RAR', sizeBytes: 10 },
    { name: 'pack.r00', relativePath: 'pack.r00', sizeBytes: 20 },
    { name: 'bonus.zip', relativePath: 'bonus.zip', sizeBytes: 30 },
    { name: 'bonus.z01', relativePath: 'bonus.z01', sizeBytes: 40 },
    { name: 'readme.txt', relativePath: 'readme.txt', sizeBytes: 5 }
  ];

  const enriched = attachDownloadUrls('Drums/Big Pack', files, {
    baseUrl: 'https://files.example.ts.net/archives///',
    backupPrefix: null
  });

  assert.equal(enriched[0].downloadUrl, 'https://files.example.ts.net/archives/Drums/Big%20Pack/pack.part01.RAR?dl');
  assert.equal(enriched[1].downloadUrl, 'https://files.example.ts.net/archives/Drums/Big%20Pack/pack.r00?dl');
  assert.equal(enriched[2].downloadUrl, 'https://files.example.ts.net/archives/Drums/Big%20Pack/bonus.zip?dl');
  assert.equal(enriched[3].downloadUrl, 'https://files.example.ts.net/archives/Drums/Big%20Pack/bonus.z01?dl');
  assert.equal('downloadUrl' in enriched[4], false);
});

test('resolves loose files, @archive-group synthetic paths, and nested IR paths', () => {
  const looseRoot = [{ name: 'solo.rar', relativePath: 'solo.rar', sizeBytes: 1 }];
  assert.equal(resolveLibraryFilePath('solo.rar', looseRoot, looseRoot[0]), 'solo.rar');

  const looseNested = [{ name: 'solo.zip', relativePath: 'solo.zip', sizeBytes: 1 }];
  assert.equal(resolveLibraryFilePath('Synths/solo.zip', looseNested, looseNested[0]), 'Synths/solo.zip');

  const groupedNested = [{ name: 'Acme Synth.part01.rar', relativePath: 'Acme Synth.part01.rar', sizeBytes: 1 }];
  assert.equal(
    resolveLibraryFilePath('Synths/Bundle/@archive-group-rar-acme%20synth', groupedNested, groupedNested[0]),
    'Synths/Bundle/Acme Synth.part01.rar'
  );

  const groupedRoot = [{ name: 'Root Pack.rar', relativePath: 'Root Pack.rar', sizeBytes: 1 }];
  assert.equal(
    resolveLibraryFilePath('@archive-group-rar-root%20pack', groupedRoot, groupedRoot[0]),
    'Root Pack.rar'
  );

  const irFiles = [{ name: 'hall.zip', relativePath: 'stereo/hall.zip', sizeBytes: 1 }];
  assert.equal(resolveLibraryFilePath('IRs/Rooms/Abbey', irFiles, irFiles[0]), 'IRs/Rooms/Abbey/stereo/hall.zip');
});

test('encodes special characters per path segment', () => {
  const files = [{ name: 'Mix #1 + FX & Verbs (100%).rar', relativePath: 'Mix #1 + FX & Verbs (100%).rar', sizeBytes: 1 }];
  assert.equal(
    buildArchiveDownloadUrl('FX/Café Suite', files, files[0], {
      baseUrl: 'https://files.example.ts.net/',
      backupPrefix: null
    }),
    'https://files.example.ts.net/FX/Caf%C3%A9%20Suite/Mix%20%231%20%2B%20FX%20%26%20Verbs%20(100%25).rar?dl'
  );
});

test('blocks traversal, hidden paths, and backup folder prefixes', () => {
  const traversal = [{ name: 'secret.rar', relativePath: '../secret.rar', sizeBytes: 1 }];
  assert.equal(buildArchiveDownloadUrl('Synths/A', traversal, traversal[0], { baseUrl: 'https://files.example.ts.net', backupPrefix: null }), '');

  const backslash = [{ name: 'secret.rar', relativePath: 'sub\\secret.rar', sizeBytes: 1 }];
  assert.equal(buildArchiveDownloadUrl('Synths/A', backslash, backslash[0], { baseUrl: 'https://files.example.ts.net', backupPrefix: null }), '');

  const hidden = [{ name: '.hidden.rar', relativePath: '.hidden.rar', sizeBytes: 1 }];
  assert.equal(buildArchiveDownloadUrl('Synths/A', hidden, hidden[0], { baseUrl: 'https://files.example.ts.net', backupPrefix: null }), '');

  const backup = [{ name: 'soundvault-backup.rar', relativePath: 'soundvault-backup.rar', sizeBytes: 1 }];
  assert.equal(buildArchiveDownloadUrl('backups/sub', backup, backup[0], { baseUrl: 'https://files.example.ts.net', backupPrefix: 'backups' }), '');
});

test('listProducts includes downloadUrl when SOUNDVAULT_DOWNLOAD_BASE_URL is set', async () => {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'soundvault-downloads-'));
  const db = openDatabase(path.join(tempDir, 'soundvault.sqlite'));
  const previousBase = process.env.SOUNDVAULT_DOWNLOAD_BASE_URL;
  const previousLib = process.env.SOUNDVAULT_LIBRARY_PATH;
  const previousBackup = process.env.SOUNDVAULT_BACKUP_DIR;

  try {
    const now = new Date().toISOString();
    db.prepare(`
      INSERT INTO products (
        id, relative_path, name, category_path_json, files_json,
        archive_size_bytes, active, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      'p1',
      'Synths/Alpha',
      'Alpha',
      JSON.stringify(['Synths']),
      JSON.stringify([
        { name: 'Alpha.rar', relativePath: 'Alpha.rar', sizeBytes: 1024 },
        { name: 'notes.txt', relativePath: 'notes.txt', sizeBytes: 12 }
      ]),
      1024,
      now,
      now
    );

    delete process.env.SOUNDVAULT_DOWNLOAD_BASE_URL;
    process.env.SOUNDVAULT_LIBRARY_PATH = path.join(tempDir, 'library');
    process.env.SOUNDVAULT_BACKUP_DIR = path.join(tempDir, 'appdata-backups');
    const withoutLinks = listProducts(db)[0];
    assert.equal('downloadUrl' in withoutLinks.files[0], false);

    process.env.SOUNDVAULT_DOWNLOAD_BASE_URL = 'https://files.example.ts.net/';
    const withLinks = listProducts(db)[0];
    assert.equal(withLinks.files[0].downloadUrl, 'https://files.example.ts.net/Synths/Alpha/Alpha.rar?dl');
    assert.equal('downloadUrl' in withLinks.files[1], false);
  } finally {
    if (previousBase === undefined) delete process.env.SOUNDVAULT_DOWNLOAD_BASE_URL;
    else process.env.SOUNDVAULT_DOWNLOAD_BASE_URL = previousBase;
    if (previousLib === undefined) delete process.env.SOUNDVAULT_LIBRARY_PATH;
    else process.env.SOUNDVAULT_LIBRARY_PATH = previousLib;
    if (previousBackup === undefined) delete process.env.SOUNDVAULT_BACKUP_DIR;
    else process.env.SOUNDVAULT_BACKUP_DIR = previousBackup;
    db.close();
    await rm(tempDir, { recursive: true, force: true });
  }
});
