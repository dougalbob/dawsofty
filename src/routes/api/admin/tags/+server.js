import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { MetadataValidationError } from '#lib/server/product-metadata.js';
import { createTag, listTags } from '#lib/server/tags.js';

export function GET({ locals, url }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const search = url.searchParams.get('search') || '';
  const tags = listTags(getDatabase(), { search });
  return json({ tags });
}

export async function POST({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  try {
    const tag = createTag(getDatabase(), await request.json());
    return json({ tag }, { status: 201 });
  } catch (error) {
    if (error instanceof MetadataValidationError) return json({ error: error.message }, { status: 400 });
    if (error?.code === 'TAG_CONFLICT') return json({ error: error.message }, { status: 409 });
    return json({ error: 'Could not create tag.' }, { status: 400 });
  }
}
