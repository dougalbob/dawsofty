import { json } from '@sveltejs/kit';
import { requireUser } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { listNotificationsForUser } from '#lib/server/notifications.js';

export function GET({ locals }) {
  const denied = requireUser(locals);
  if (denied) return denied;
  return json(listNotificationsForUser(getDatabase(), locals.access.email));
}
