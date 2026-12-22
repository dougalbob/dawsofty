import { getDatabase } from './database.js';

export function provisionedEmails(db = getDatabase()) {
  return new Set(db.prepare('SELECT email FROM personal_accounts WHERE enabled = 1').all().map((row) => row.email));
}

export function getPersonalStatuses(email, db = getDatabase()) {
  if (!email || !provisionedEmails(db).has(email)) return {};
  return Object.fromEntries(db.prepare('SELECT product_id, status FROM personal_product_status WHERE email = ?').all(email).map((row) => [row.product_id, row.status]));
}

export function configuredAdminEmails() {
  return [...new Set((process.env.SOUNDVAULT_ADMIN_EMAILS || '')
    .split(',').map((email) => email.trim().toLowerCase()).filter(Boolean))].sort();
}

export function configuredUserEmails() {
  return [...new Set([process.env.SOUNDVAULT_ADMIN_EMAILS, process.env.SOUNDVAULT_USER_EMAILS]
    .flatMap((value) => (value || '').split(',')).map((email) => email.trim().toLowerCase()).filter(Boolean))].sort();
}
