import { json } from '@sveltejs/kit';
import { getDatabase } from '#lib/server/database.js';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { configuredUserEmails } from '#lib/server/personal-status.js';

export function GET({ locals }) {
  const denied = requireAdmin(locals); if (denied) return denied;
  const accounts = getDatabase().prepare('SELECT email, enabled, created_at AS createdAt FROM personal_accounts ORDER BY email COLLATE NOCASE').all().map((row) => ({ ...row, enabled: Boolean(row.enabled) }));
  return json({ allowedEmails: configuredUserEmails(), accounts });
}

export async function PUT({ request, locals }) {
  const denied = requireAdmin(locals); if (denied) return denied;
  const originDenied = requireSameOrigin(request); if (originDenied) return originDenied;
  let body; try { body = await request.json(); } catch { return json({ error: 'Invalid JSON.' }, { status: 400 }); }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!configuredUserEmails().includes(email)) return json({ error: 'Choose an email already allowed to access the site.' }, { status: 400 });
  const db = getDatabase(); const now = new Date().toISOString();
  db.prepare(`INSERT INTO personal_accounts (email, enabled, created_at, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(email) DO UPDATE SET enabled = excluded.enabled, updated_at = excluded.updated_at`).run(email, body.enabled ? 1 : 0, now, now);
  return json({ email, enabled: Boolean(body.enabled) });
}
