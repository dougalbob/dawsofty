import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { createReleaseGroup, MetadataValidationError } from '#lib/server/product-metadata.js';

export function GET({ locals }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const releaseGroups = getDatabase().prepare(`
    SELECT release_groups.id, release_groups.name,
      COUNT(products.id) AS productCount
    FROM release_groups
    LEFT JOIN products ON products.release_group_id = release_groups.id AND products.active = 1
    GROUP BY release_groups.id
    ORDER BY release_groups.name COLLATE NOCASE
  `).all();
  return json({ releaseGroups });
}

export async function POST({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  try {
    const releaseGroup = createReleaseGroup(getDatabase(), await request.json());
    return json({ releaseGroup }, { status: 201 });
  } catch (error) {
    if (error instanceof MetadataValidationError) return json({ error: error.message }, { status: 400 });
    if (error?.code === 'RELEASE_GROUP_CONFLICT') return json({ error: error.message }, { status: 409 });
    return json({ error: 'Could not create release group.' }, { status: 400 });
  }
}
