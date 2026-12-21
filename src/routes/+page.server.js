import { dev } from '$app/environment';
import { getFolderImageMap, getScanStatus, listProducts } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';
import { getPersonalStatuses, provisionedEmails } from '#lib/server/personal-status.js';
import { getProductDownloadCounts } from '#lib/server/product-downloads.js';

export function load({ locals }) {
  const db = getDatabase();
  const scanStatus = getScanStatus(db);
  const personalStatuses = getPersonalStatuses(locals.access?.email, db);
  const canPersonalize = Boolean(locals.access?.email && provisionedEmails(db).has(locals.access.email));
  const products = listProducts(db).map((product) => ({
    ...product,
    personalStatus: personalStatuses[product.id] || null,
    downloadCounts: getProductDownloadCounts(product.id, locals.access?.email?.toLowerCase(), locals.access?.role, db)
  }));
  return {
    catalog: {
      configured: scanStatus.configured,
      demoMode: dev,
      products,
      folderImages: getFolderImageMap(db)
    },
    scanStatus,
    canScan: locals.access?.role === 'admin',
    canEdit: dev || locals.access?.role === 'admin',
    role: locals.access?.role || null,
    canPersonalize
  };
}
