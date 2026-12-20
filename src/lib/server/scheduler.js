import { getDatabase } from './database.js';
import { scanLibrary } from './scanner.js';
import { getBackupDirectory } from './backup.js';

const DAY_MS = 24 * 60 * 60 * 1000;
const startedKey = Symbol.for('soundvault.scanner.scheduler.started');

export function startScannerScheduler() {
  const libraryRoot = (process.env.SOUNDVAULT_LIBRARY_PATH || '').trim();
  if (!libraryRoot || globalThis[startedKey]) return;
  globalThis[startedKey] = true;

  const db = getDatabase();
  // A process restart can leave a run marked as in progress; its transaction never committed.
  db.prepare(`
    UPDATE scan_runs
    SET status = 'failed', completed_at = ?, error_message = 'Scan interrupted by application restart.'
    WHERE status = 'running'
  `).run(new Date().toISOString());

  const runIfDue = async () => {
    const lastSuccess = db.prepare(`
      SELECT completed_at FROM scan_runs
      WHERE status = 'succeeded'
      ORDER BY completed_at DESC, rowid DESC
      LIMIT 1
    `).get();
    const elapsed = lastSuccess ? Date.now() - Date.parse(lastSuccess.completed_at) : DAY_MS;
    if (elapsed < DAY_MS) return;

    try {
      await scanLibrary({
        db,
        libraryRoot,
        boundaryRule: process.env.SOUNDVAULT_PRODUCT_BOUNDARY || 'leaf',
        excludePaths: [getBackupDirectory()]
      });
    } catch {
      // The scan run records a generic failure message without exposing the mounted path.
    }
  };

  const lastSuccess = db.prepare(`
    SELECT completed_at FROM scan_runs
    WHERE status = 'succeeded'
    ORDER BY completed_at DESC, rowid DESC
    LIMIT 1
  `).get();
  const delay = lastSuccess
    ? Math.max(0, DAY_MS - (Date.now() - Date.parse(lastSuccess.completed_at)))
    : 0;

  const timeout = setTimeout(() => {
    void runIfDue();
    const interval = setInterval(() => void runIfDue(), DAY_MS);
    interval.unref?.();
  }, delay);
  timeout.unref?.();
}
