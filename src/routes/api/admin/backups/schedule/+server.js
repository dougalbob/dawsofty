import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { BackupError, setBackupIntervalHours } from '#lib/server/backup.js';
import { getDatabase } from '#lib/server/database.js';

export async function PUT({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: 'Schedule must be valid JSON.' }, { status: 400 });
  }
  try {
    return json({ intervalHours: setBackupIntervalHours(getDatabase(), input?.intervalHours) });
  } catch (error) {
    if (error instanceof BackupError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Could not save the backup schedule.' }, { status: 500 });
  }
}
