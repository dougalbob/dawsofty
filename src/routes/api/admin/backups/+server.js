import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import {
  BACKUP_INTERVAL_OPTIONS,
  BackupError,
  createBackup,
  getBackupDirectory,
  getBackupIntervalHours,
  getLastBackupAt,
  isBackupRunning,
  listBackups
} from '#lib/server/backup.js';
import { getDatabase } from '#lib/server/database.js';

export async function GET({ locals }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;
  const db = getDatabase();
  return json({
    backups: await listBackups(getBackupDirectory()),
    running: isBackupRunning(),
    intervalHours: getBackupIntervalHours(db),
    intervalOptions: BACKUP_INTERVAL_OPTIONS,
    lastRunAt: getLastBackupAt(db)
  });
}

export function POST({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;
  if (isBackupRunning()) return json({ error: 'A backup is already running.' }, { status: 409 });

  // Backups can take a while for large image sets, so they run in the background and the list is refreshed.
  createBackup({ db: getDatabase() }).catch((error) => {
    if (!(error instanceof BackupError)) console.error('Backup failed.');
  });
  return json({ message: 'Backup started.' }, { status: 202 });
}
