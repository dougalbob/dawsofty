import { randomUUID } from 'node:crypto';
import { getDatabase } from './database.js';

// A multipart archive is one logical product download. Treat repeated part clicks
// by the same account within this window as a single download start.
export const DOWNLOAD_DEDUPE_WINDOW_MS = 30 * 60 * 1000;

export function recordProductDownload(productId, email, db = getDatabase(), now = new Date()) {
  if (!productId || !email) return { recorded: false };
  const product = db.prepare('SELECT files_json FROM products WHERE id = ? AND active = 1').get(productId);
  if (!product) return null;
  const files = JSON.parse(product.files_json);
  if (!files.some((file) => /\.(?:rar|zip|r\d{2,}|z\d{2,})$/i.test(file.name || ''))) return null;
  const since = new Date(now.getTime() - DOWNLOAD_DEDUPE_WINDOW_MS).toISOString();
  const recent = db.prepare('SELECT id FROM product_downloads WHERE product_id = ? AND email = ? AND started_at >= ? LIMIT 1').get(productId, email, since);
  if (recent) return { recorded: false };
  db.prepare('INSERT INTO product_downloads (id, product_id, email, started_at) VALUES (?, ?, ?, ?)')
    .run(randomUUID(), productId, email, now.toISOString());
  return { recorded: true };
}

export function getProductDownloadCounts(productId, email, role, db = getDatabase()) {
  if (!email || !role) return { total: 0, mine: 0 };
  const mine = db.prepare('SELECT COUNT(*) AS count FROM product_downloads WHERE product_id = ? AND email = ?').get(productId, email).count;
  if (role === 'admin') {
    const total = db.prepare('SELECT COUNT(*) AS count FROM product_downloads WHERE product_id = ?').get(productId).count;
    return { total, mine };
  }
  return { total: null, mine };
}
