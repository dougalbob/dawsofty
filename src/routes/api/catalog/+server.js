import { json } from '@sveltejs/kit';
import { getFolderImageMap, getScanStatus, listProducts } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';
import { getPersonalStatuses } from '#lib/server/personal-status.js';
import { attachRatings } from '#lib/server/ratings.js';
import { getOpenTicketMapForUser } from '#lib/server/tickets.js';

export function GET({ locals }) {
  const db = getDatabase();
  const statuses = getPersonalStatuses(locals.access?.email, db);
  const myOpenTickets = locals.access?.email ? getOpenTicketMapForUser(db, locals.access.email) : {};
  const products = attachRatings(listProducts(db).map((product) => ({
    ...product,
    personalStatus: statuses[product.id] || null,
    myTicket: myOpenTickets[product.id] || null
  })), locals.access?.email, db);
  return json({ products, folderImages: getFolderImageMap(db), scanStatus: getScanStatus(db) });
}
