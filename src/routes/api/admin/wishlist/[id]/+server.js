import { json } from '@sveltejs/kit';
import { requireAdmin } from '#lib/server/admin-auth.js';
import { setWishStatus } from '#lib/server/wishlist.js';
import { wishMutation } from '#lib/server/wishlist-http.js';

export function PUT(event) {
  return wishMutation(event,
    (db, viewer, body) => json({ wish: setWishStatus(db, viewer, event.params.id, body) }),
    { guard: requireAdmin });
}
