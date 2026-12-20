export const EUR_TO_GBP_RATE_KEY = 'eur_to_gbp_rate';

export class SettingsValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'SettingsValidationError';
    this.status = 400;
  }
}

export function getSetting(db, key) {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key);
  return row ? row.value : null;
}

export function setSetting(db, key, value) {
  db.prepare(`
    INSERT INTO settings (key, value, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
  `).run(key, value, new Date().toISOString());
}

export function normalizeEurToGbpRate(value) {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'number' && typeof value !== 'string') {
    throw new SettingsValidationError('EUR to GBP rate must be a positive number.');
  }
  const normalized = typeof value === 'string' ? value.trim() : value;
  if (normalized === '') return null;
  const rate = typeof normalized === 'number' ? normalized : Number(normalized);
  if (!Number.isFinite(rate) || rate <= 0 || rate > 1000) {
    throw new SettingsValidationError('EUR to GBP rate must be a positive number.');
  }
  return Math.round(rate * 10000) / 10000;
}

export function getEurToGbpRate(db) {
  const stored = getSetting(db, EUR_TO_GBP_RATE_KEY);
  if (stored === null) return null;
  const rate = Number(stored);
  return Number.isFinite(rate) && rate > 0 ? rate : null;
}

export function setEurToGbpRate(db, value) {
  const rate = normalizeEurToGbpRate(value);
  if (rate === null) {
    db.prepare('DELETE FROM settings WHERE key = ?').run(EUR_TO_GBP_RATE_KEY);
    return null;
  }
  setSetting(db, EUR_TO_GBP_RATE_KEY, String(rate));
  return rate;
}
