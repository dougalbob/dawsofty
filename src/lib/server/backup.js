import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { cp, mkdir, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { c as createTarArchive } from 'tar';
import { getDataDirectory, getDatabase } from './database.js';
import { getSetting, setSetting } from './settings.js';

export const BACKUP_INTERVAL_OPTIONS = {
  0: 'Off',
  6: 'Every 6 hours',
  12: 'Every 12 hours',
  24: 'Daily',
  168: 'Weekly'
};

const INTERVAL_KEY = 'backup_interval_hours';
const LAST_RUN_KEY = 'backup_last_run_at';
const BACKUP_NAME_PATTERN = /^soundvault-backup-\d{8}T\d{6}Z\.tar\.gz$/;
const SCHEDULER_CHECK_MS = 15 * 60 * 1000;
const schedulerKey = Symbol.for('soundvault.backup.scheduler.started');

let backupRunning = false;

export class BackupError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.name = 'BackupError';
    this.status = status;
  }
}

// The backup folder is writable, and it is excluded from library scans. Default: inside app data.
export function getBackupDirectory() {
  const configured = (process.env.SOUNDVAULT_BACKUP_DIR || '').trim();
  return path.resolve(configured || path.join(getDataDirectory(), 'backups'));
}

export function isBackupRunning() {
  return backupRunning;
}

export function getBackupIntervalHours(db) {
  const stored = getSetting(db, INTERVAL_KEY);
  const hours = stored === null ? 0 : Number(stored);
  return Object.hasOwn(BACKUP_INTERVAL_OPTIONS, String(hours)) ? hours : 0;
}

export function setBackupIntervalHours(db, value) {
  const hours = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  if (!Object.hasOwn(BACKUP_INTERVAL_OPTIONS, String(hours))) {
    throw new BackupError('Choose a valid backup frequency.');
  }
  setSetting(db, INTERVAL_KEY, String(hours));
  return hours;
}

export function getLastBackupAt(db) {
  return getSetting(db, LAST_RUN_KEY);
}

export function isBackupName(name) {
  return typeof name === 'string' && BACKUP_NAME_PATTERN.test(name);
}

export function resolveBackupPath(backupDirectory, name) {
  if (!isBackupName(name)) return null;
  const fullPath = path.resolve(backupDirectory, name);
  if (path.dirname(fullPath) !== path.resolve(backupDirectory)) return null;
  return fullPath;
}

export async function listBackups(backupDirectory = getBackupDirectory()) {
  let entries;
  try {
    entries = await readdir(backupDirectory);
  } catch (error) {
    if (error?.code === 'ENOENT') return [];
    throw error;
  }
  const backups = [];
  for (const name of entries.filter(isBackupName)) {
    const fileStats = await stat(path.join(backupDirectory, name));
    backups.push({ name, sizeBytes: fileStats.size, createdAt: fileStats.mtime.toISOString() });
  }
  return backups.sort((a, b) => b.name.localeCompare(a.name));
}

function timestampForName(date) {
  return date.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
}

async function verifySnapshot(snapshotPath) {
  const copy = new Database(snapshotPath, { readonly: true, fileMustExist: true });
  try {
    const integrity = copy.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') throw new Error('Snapshot failed integrity check.');
    const { count } = copy.prepare('SELECT COUNT(*) AS count FROM products').get();
    return count;
  } finally {
    copy.close();
  }
}

// Creates a consistent database snapshot plus product images and writes them as one .tar.gz.
// The library itself is not copied; it is the source of truth.
export async function createBackup({ db = getDatabase(), dataDirectory = getDataDirectory(), backupDirectory = getBackupDirectory() } = {}) {
  if (backupRunning) throw new BackupError('A backup is already running.', 409);
  backupRunning = true;
  await mkdir(backupDirectory, { recursive: true });
  const staging = path.join(backupDirectory, `.staging-${randomUUID()}`);
  const createdAt = new Date();
  const name = `soundvault-backup-${timestampForName(createdAt)}.tar.gz`;
  const partialPath = path.join(backupDirectory, `${name}.partial`);

  try {
    await mkdir(staging);
    const snapshotPath = path.join(staging, 'soundvault.sqlite');
    // better-sqlite3's online backup API is safe while the app is serving requests (WAL mode).
    await db.backup(snapshotPath);
    const productCount = await verifySnapshot(snapshotPath);

    // Product images, install-instruction files, and ticket screenshots live in app data alongside the database.
    const included = [];
    const counts = {};
    for (const folder of ['images', 'support', 'tickets']) {
      const source = path.join(dataDirectory, folder);
      try {
        await stat(source);
        await cp(source, path.join(staging, folder), { recursive: true });
        counts[folder] = (await readdir(path.join(staging, folder))).length;
        included.push(folder);
      } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
      }
    }

    await writeFile(path.join(staging, 'manifest.json'), JSON.stringify({
      createdAt: createdAt.toISOString(),
      productCount,
      imageCount: counts.images ?? 0,
      supportFileCount: counts.support ?? 0,
      ticketAttachmentCount: counts.tickets ?? 0,
      contents: ['soundvault.sqlite', ...included.map((folder) => `${folder}/`)]
    }, null, 2));

    const entries = ['soundvault.sqlite', 'manifest.json', ...included];
    await createTarArchive({ gzip: true, file: partialPath, cwd: staging, portable: true }, entries);
    await rename(partialPath, path.join(backupDirectory, name));

    const sizeBytes = (await stat(path.join(backupDirectory, name))).size;
    setSetting(db, LAST_RUN_KEY, createdAt.toISOString());
    return { name, sizeBytes, createdAt: createdAt.toISOString() };
  } catch (error) {
    await unlink(partialPath).catch(() => {});
    console.error('Backup failed.', error?.message || error);
    throw new BackupError('Backup failed; check the backup folder and disk space.', 500);
  } finally {
    await rm(staging, { recursive: true, force: true }).catch(() => {});
    backupRunning = false;
  }
}

// Runs due backups in the background. Checked every 15 minutes; a backup runs once the configured interval has passed.
export function startBackupScheduler() {
  if (globalThis[schedulerKey]) return;
  globalThis[schedulerKey] = true;

  const runIfDue = async () => {
    if (backupRunning) return;
    const db = getDatabase();
    const hours = getBackupIntervalHours(db);
    if (!hours) return;
    const last = getLastBackupAt(db);
    const elapsed = last ? Date.now() - Date.parse(last) : Infinity;
    if (elapsed < hours * 60 * 60 * 1000) return;
    try {
      await createBackup({ db });
    } catch {
      // createBackup already logs a generic message; the next check retries.
    }
  };

  const timer = setInterval(() => void runIfDue(), SCHEDULER_CHECK_MS);
  timer.unref?.();
}
