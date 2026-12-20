import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { getBackupDirectory } from '#lib/server/backup.js';
import { scanLibrary } from '#lib/server/scanner.js';

export function POST({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const libraryRoot = (process.env.SOUNDVAULT_LIBRARY_PATH || '').trim();
  if (!libraryRoot) return json({ error: 'The library directory is not configured.' }, { status: 503 });

  const db = getDatabase();
  const running = db.prepare("SELECT 1 FROM scan_runs WHERE status = 'running' LIMIT 1").get();
  if (running) return json({ error: 'A library scan is already running.' }, { status: 409 });

  const scan = scanLibrary({
    db,
    libraryRoot,
    boundaryRule: (process.env.SOUNDVAULT_PRODUCT_BOUNDARY || 'leaf').trim() || 'leaf',
    excludePaths: [getBackupDirectory()]
  });
  scan.catch(() => {});
  return json({ message: 'Library scan started.' }, { status: 202 });
}
