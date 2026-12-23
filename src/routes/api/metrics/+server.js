import { json } from '@sveltejs/kit';
import { requireUser } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { getLibraryMetrics } from '#lib/server/metrics.js';

// Read-only library aggregates for every signed-in user (admin and standard).
export function GET({ locals }) {
  const denied = requireUser(locals);
  if (denied) return denied;
  return json({ metrics: getLibraryMetrics(getDatabase()) });
}
