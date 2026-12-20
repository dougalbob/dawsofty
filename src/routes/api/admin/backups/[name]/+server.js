import { json } from '@sveltejs/kit';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { requireAdmin } from '#lib/server/admin-auth.js';
import { getBackupDirectory, resolveBackupPath } from '#lib/server/backup.js';

// Admin-only download of a backup archive. Only names produced by the backup job are served.
export async function GET({ params, locals }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const fullPath = resolveBackupPath(getBackupDirectory(), params.name);
  if (!fullPath) return json({ error: 'Backup not found.' }, { status: 404 });

  let size;
  try {
    size = (await stat(fullPath)).size;
  } catch {
    return json({ error: 'Backup not found.' }, { status: 404 });
  }

  return new Response(Readable.toWeb(createReadStream(fullPath)), {
    headers: {
      'Content-Type': 'application/gzip',
      'Content-Length': String(size),
      'Content-Disposition': `attachment; filename="${params.name}"`,
      'Cache-Control': 'no-store'
    }
  });
}
