import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { createDeveloper, MetadataValidationError } from '#lib/server/product-metadata.js';

export function GET({ locals }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;

  const developers = getDatabase().prepare(`
    SELECT developers.id, developers.name, developers.website,
      COUNT(products.id) AS productCount
    FROM developers
    LEFT JOIN products ON products.developer_id = developers.id AND products.active = 1
    GROUP BY developers.id
    ORDER BY developers.name COLLATE NOCASE
  `).all();
  return json({ developers });
}

export async function POST({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  let input;
  try {
    input = await request.json();
    return json({ developer: createDeveloper(getDatabase(), input) }, { status: 201 });
  } catch (error) {
    if (error instanceof MetadataValidationError) return json({ error: error.message }, { status: 400 });
    if (error?.code === 'DEVELOPER_CONFLICT') return json({ error: error.message }, { status: 409 });
    return json({ error: 'Could not create developer.' }, { status: 400 });
  }
}
