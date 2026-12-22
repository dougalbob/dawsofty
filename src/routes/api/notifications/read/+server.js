import { json } from '@sveltejs/kit';
import { requireSameOrigin, requireUser } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { getUnreadNotificationCount, markAllNotificationsRead, markNotificationRead } from '#lib/server/notifications.js';

export async function POST({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireUser(locals);
  if (denied) return denied;

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'Invalid JSON.' }, { status: 400 });
  }

  const db = getDatabase();
  const email = locals.access.email;
  if (body?.all === true) {
    markAllNotificationsRead(db, email);
  } else if (typeof body?.id === 'string' && body.id.trim()) {
    markNotificationRead(db, body.id.trim(), email);
  } else {
    return json({ error: 'Provide a notification id or set all to true.' }, { status: 400 });
  }

  return json({ unreadCount: getUnreadNotificationCount(db, email) });
}
