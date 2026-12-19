import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { deleteReleaseGroup, MetadataValidationError, updateReleaseGroup } from '#lib/server/product-metadata.js';

export async function PUT({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  try {
    const releaseGroup = updateReleaseGroup(getDatabase(), params.id, await request.json());
    if (!releaseGroup) return json({ error: 'Release group not found.' }, { status: 404 });
    return json({ releaseGroup });
  } catch (error) {
    if (error instanceof MetadataValidationError) return json({ error: error.message }, { status: 400 });
    if (error?.code === 'RELEASE_GROUP_CONFLICT') return json({ error: error.message }, { status: 409 });
    return json({ error: 'Could not update release group.' }, { status: 400 });
  }
}

export function DELETE({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;
  if (!deleteReleaseGroup(getDatabase(), params.id)) return json({ error: 'Release group not found.' }, { status: 404 });
  return json({ success: true });
}
