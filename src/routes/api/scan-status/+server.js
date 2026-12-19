import { json } from '@sveltejs/kit';
import { getScanStatus } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';

export function GET({ locals }) {
  const status = getScanStatus(getDatabase());
  return json({ ...status, canScan: locals.access?.role === 'admin' });
}
