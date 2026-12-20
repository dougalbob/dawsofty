import { json } from '@sveltejs/kit';
import { getFolderImageMap, getScanStatus, listProducts } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';

export function GET() {
  const db = getDatabase();
  return json({ products: listProducts(db), folderImages: getFolderImageMap(db), scanStatus: getScanStatus(db) });
}
