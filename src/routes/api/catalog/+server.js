import { json } from '@sveltejs/kit';
import { getFolderImageMap, getScanStatus, listProducts } from '#lib/server/catalog.js';
import { getDatabase } from '#lib/server/database.js';
import { getPersonalStatuses } from '#lib/server/personal-status.js';
import { getOpenTicketMapForUser } from '#lib/server/tickets.js';

export function GET({ locals }) {
  const db = getDatabase();
  const statuses = getPersonalStatuses(locals.access?.email, db);
  const myOpenTickets = locals.access?.email ? getOpenTicketMapForUser(db, locals.access.email) : {};
  const products = listProducts(db).map((product) => ({
    ...product,
    personalStatus: statuses[product.id] || null,
    myTicket: myOpenTickets[product.id] || null
  }));
  return json({ products, folderImages: getFolderImageMap(db), scanStatus: getScanStatus(db) });
}
