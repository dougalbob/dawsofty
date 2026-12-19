import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { deleteDeveloper, MetadataValidationError, updateDeveloper } from '#lib/server/product-metadata.js';

export async function PUT({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  try {
    const input = await request.json();
    const developer = updateDeveloper(getDatabase(), params.id, input);
    if (!developer) return json({ error: 'Developer not found.' }, { status: 404 });
    return json({ developer });
  } catch (error) {
    if (error instanceof MetadataValidationError) return json({ error: error.message }, { status: 400 });
    if (error?.code === 'DEVELOPER_CONFLICT') return json({ error: error.message }, { status: 409 });
    return json({ error: 'Could not update developer.' }, { status: 400 });
  }
}

export function DELETE({ params, request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;
  if (!deleteDeveloper(getDatabase(), params.id)) return json({ error: 'Developer not found.' }, { status: 404 });
  return json({ success: true });
}
