import { json } from '@sveltejs/kit';
import { setWishInterest } from '#lib/server/wishlist.js';
import { wishMutation } from '#lib/server/wishlist-http.js';

const change = (event, interested) => wishMutation(event,
  (db, viewer) => json({ wish: setWishInterest(db, viewer, event.params.id, interested) }),
  { hasBody: false });

export const PUT = (event) => change(event, true);
export const DELETE = (event) => change(event, false);
