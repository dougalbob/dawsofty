import { dev } from '$app/environment';
import { getFolderImageMap, getScanStatus, listProducts } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';
import { getUnreadNotificationCount } from '#lib/server/notifications.js';
import { getPersonalStatuses, provisionedEmails } from '#lib/server/personal-status.js';
import { getProductDownloadCounts } from '#lib/server/product-downloads.js';
import { recordVisit } from '#lib/server/visits.js';
import { attachRatings } from '#lib/server/ratings.js';
import { getAdminTicketCounts, getOpenTicketMapForUser } from '#lib/server/tickets.js';
import { listWishes } from '#lib/server/wishlist.js';

export function load({ locals }) {
  const db = getDatabase();
  const scanStatus = getScanStatus(db);
  const email = locals.access?.email?.toLowerCase() || null;
  const role = locals.access?.role || null;
  const personalStatuses = getPersonalStatuses(locals.access?.email, db);
  const myOpenTickets = email ? getOpenTicketMapForUser(db, email) : {};
  const canPersonalize = Boolean(locals.access?.email && provisionedEmails(db).has(locals.access.email));
  const canRaiseTicket = dev || Boolean(locals.access?.authenticated && email && (role === 'admin' || role === 'user'));
  // Recording the visit here (not on the client) means a refresh keeps the same reference point.
  const previousVisitAt = recordVisit(email, db);
  const unreadNotificationCount = email ? getUnreadNotificationCount(db, email) : 0;
  const openTicketCount = role === 'admin' ? getAdminTicketCounts(db, email).totalOpenCount : 0;
  const products = attachRatings(listProducts(db).map((product) => ({
    ...product,
    personalStatus: personalStatuses[product.id] || null,
    myTicket: myOpenTickets[product.id] || null,
    downloadCounts: getProductDownloadCounts(product.id, email, role, db)
  })), email, db);
  return {
    catalog: {
      configured: scanStatus.configured,
      demoMode: dev,
      products,
      folderImages: getFolderImageMap(db)
    },
    scanStatus,
    canScan: role === 'admin',
    canEdit: dev || role === 'admin',
    role,
    userEmail: email,
    canPersonalize,
    canRaiseTicket,
    previousVisitAt,
    unreadNotificationCount,
    openTicketCount,
    wishes: email && (role === 'admin' || role === 'user') ? listWishes(db, { email, role }) : []
  };
}
