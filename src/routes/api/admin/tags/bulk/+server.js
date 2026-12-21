import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { MetadataValidationError } from '#lib/server/product-metadata.js';
import { bulkApplyProductTags } from '#lib/server/tags.js';

export async function POST({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  try {
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      return json({ error: 'Bulk tag changes must be a JSON object.' }, { status: 400 });
    }
    const result = bulkApplyProductTags(getDatabase(), body.productIds, {
      add: body.add ?? [],
      remove: body.remove ?? []
    });
    return json(result);
  } catch (error) {
    if (error instanceof MetadataValidationError) return json({ error: error.message }, { status: 400 });
    return json({ error: 'Could not apply the tag changes.' }, { status: 400 });
  }
}
