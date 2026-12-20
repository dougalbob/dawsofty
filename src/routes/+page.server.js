import { dev } from '$app/environment';
import { getFolderImageMap, getScanStatus, listProducts } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';

export function load({ locals }) {
  const db = getDatabase();
  const scanStatus = getScanStatus(db);
  return {
    catalog: {
      configured: scanStatus.configured,
      demoMode: dev,
      products: listProducts(db),
      folderImages: getFolderImageMap(db)
    },
    scanStatus,
    canScan: locals.access?.role === 'admin',
    canEdit: dev || locals.access?.role === 'admin',
    role: locals.access?.role || null
  };
}
