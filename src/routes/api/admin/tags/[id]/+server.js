import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { MetadataValidationError } from '#lib/server/product-metadata.js';
import { deleteTag, updateTag } from '#lib/server/tags.js';

export async function PUT({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  try {
    const tag = updateTag(getDatabase(), params.id, await request.json());
    if (!tag) return json({ error: 'Tag not found.' }, { status: 404 });
    return json({ tag });
  } catch (error) {
    if (error instanceof MetadataValidationError) return json({ error: error.message }, { status: 400 });
    if (error?.code === 'TAG_CONFLICT') return json({ error: error.message }, { status: 409 });
    return json({ error: 'Could not update tag.' }, { status: 400 });
  }
}

export function DELETE({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;
  if (!deleteTag(getDatabase(), params.id)) return json({ error: 'Tag not found.' }, { status: 404 });
  return json({ success: true });
}
