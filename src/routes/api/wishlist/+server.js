import { json } from '@sveltejs/kit';
import { requireUser } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { createWish, listWishes } from '#lib/server/wishlist.js';
import { wishMutation } from '#lib/server/wishlist-http.js';

export function GET({ locals }) {
  const denied = requireUser(locals);
  if (denied) return denied;
  return json({ wishes: listWishes(getDatabase(), locals.access) });
}

export function POST(event) {
  return wishMutation(event, (db, viewer, body) => json({ wish: createWish(db, viewer, body) }, { status: 201 }));
}
