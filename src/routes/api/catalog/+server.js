import { json } from '@sveltejs/kit';
import { getScanStatus, listProducts } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';

export function GET() {
  const db = getDatabase();
  return json({ products: listProducts(db), scanStatus: getScanStatus(db) });
}
