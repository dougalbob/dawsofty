import { json } from '@sveltejs/kit';
import { requireAdmin, requireSameOrigin } from '#lib/server/admin-auth.js';
import { getDatabase } from '#lib/server/database.js';
import { getEurToGbpRate, setEurToGbpRate, SettingsValidationError } from '#lib/server/settings.js';

export function GET({ locals }) {
  const denied = requireAdmin(locals);
  if (denied) return denied;
  return json({ eurToGbpRate: getEurToGbpRate(getDatabase()) });
}

export async function PUT({ request, locals }) {
  const originDenied = requireSameOrigin(request);
  if (originDenied) return originDenied;
  const denied = requireAdmin(locals);
  if (denied) return denied;

  let input;
  try {
    input = await request.json();
  } catch {
    return json({ error: 'Settings must be valid JSON.' }, { status: 400 });
  }

  try {
    const eurToGbpRate = setEurToGbpRate(getDatabase(), input?.eurToGbpRate);
    return json({ eurToGbpRate });
  } catch (error) {
    if (error instanceof SettingsValidationError) return json({ error: error.message }, { status: 400 });
    return json({ error: 'Could not save settings.' }, { status: 500 });
  }
}
