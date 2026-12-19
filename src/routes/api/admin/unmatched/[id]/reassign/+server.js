import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { ReassignmentError, reassignMetadata } from '#lib/server/unmatched.js';

export async function POST({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: 'Request body must be valid JSON.' }, { status: 400 });
  }
  if (typeof input?.activeProductId !== 'string') {
    return json({ error: 'An active product ID is required.' }, { status: 400 });
  }

  try {
    const product = reassignMetadata(getDatabase(), params.id, input.activeProductId);
    return json({ product });
  } catch (error) {
    if (error instanceof ReassignmentError) return json({ error: error.message }, { status: error.status });
    return json({ error: 'Could not reassign product metadata.' }, { status: 500 });
  }
}
