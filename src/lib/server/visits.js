import { getDatabase } from './database.js';

// Library loads closer together than this belong to one visit, so a refresh or
// a click into another page does not hide what was added before that visit.
export const VISIT_GAP_MS = 30 * 60 * 1000;

/**
 * Record a library load for a signed-in account and return the timestamp of
 * the visit before the current one (null on the first visit, or without an email).
 *
 * The previous visit stays fixed for the whole current visit, so refreshing the
 * page keeps the same "since your last visit" list.
 */
export function recordVisit(email, db = getDatabase(), now = new Date()) {
  if (!email) return null;
  const nowIso = now.toISOString();
  const row = db.prepare('SELECT previous_visit_at, last_visit_at FROM user_visits WHERE email = ?').get(email);

  if (!row) {
    db.prepare(`
      INSERT INTO user_visits (email, previous_visit_at, last_visit_at) VALUES (?, NULL, ?)
      ON CONFLICT(email) DO NOTHING
    `).run(email, nowIso);
    return null;
  }

  if (now.getTime() - Date.parse(row.last_visit_at) > VISIT_GAP_MS) {
    // A new visit: the last load of the previous one becomes the reference point.
    db.prepare('UPDATE user_visits SET previous_visit_at = ?, last_visit_at = ? WHERE email = ?')
      .run(row.last_visit_at, nowIso, email);
    return row.last_visit_at;
  }

  db.prepare('UPDATE user_visits SET last_visit_at = ? WHERE email = ?').run(nowIso, email);
  return row.previous_visit_at || null;
}
