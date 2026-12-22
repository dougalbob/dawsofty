import { json } from '@sveltejs/kit';
import { removeWish, updateWish } from '#lib/server/wishlist.js';
import { wishMutation } from '#lib/server/wishlist-http.js';

export function PUT(event) {
  return wishMutation(event, (db, viewer, body) => json({ wish: updateWish(db, viewer, event.params.id, body) }));
}

export function DELETE(event) {
  return wishMutation(event, (db, viewer) => {
    removeWish(db, viewer, event.params.id);
    return json({ removed: true });
  }, { hasBody: false });
}
