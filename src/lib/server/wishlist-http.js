import { json } from '@sveltejs/kit';
import { requireSameOrigin, requireUser } from './admin-auth.js';
import { getDatabase } from './database.js';
import { WishValidationError } from './wishlist.js';

// Shared guard and error handling for the wish list routes that change data.
export async function wishMutation({ request, locals }, action, { guard = requireUser, hasBody = true } = {}) {
  const denied = requireSameOrigin(request) || guard(locals);
  if (denied) return denied;

  let body = {};
  if (hasBody) {
    try {
      body = await request.json();
    } catch {
      return json({ error: 'Invalid JSON.' }, { status: 400 });
    }
  }

  const viewer = { email: locals.access.email, role: locals.access.role };
  try {
    return action(getDatabase(), viewer, body);
  } catch (error) {
    if (error instanceof WishValidationError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Could not save the wish list.' }, { status: 500 });
  }
}
