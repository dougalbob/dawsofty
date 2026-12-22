import { json } from '@sveltejs/kit';

export function requireAdmin(locals) {
  const identity = locals?.access;
  if (!identity?.configured) return json({ error: 'Cloudflare Access is not configured.' }, { status: 503 });
  if (!identity.authenticated) return json({ error: 'A valid Cloudflare Access identity is required.' }, { status: 401 });
  if (identity.role !== 'admin') return json({ error: 'Administrator access is required.' }, { status: 403 });
  return null;
}

export function requireUser(locals) {
  const identity = locals?.access;
  if (!identity?.configured) return json({ error: 'Cloudflare Access is not configured.' }, { status: 503 });
  if (!identity.authenticated) return json({ error: 'A valid Cloudflare Access identity is required.' }, { status: 401 });
  if (!identity.email || (identity.role !== 'admin' && identity.role !== 'user')) {
    return json({ error: 'A valid allowed identity is required.' }, { status: 403 });
  }
  return null;
}

export function requireSameOrigin(request) {
  const origin = request.headers.get('origin');
  try {
    if (origin && new URL(origin).origin === new URL(request.url).origin) return null;
  } catch {
    // Malformed origins are treated as cross-origin.
  }
  return json({ error: 'A same-origin request is required.' }, { status: 403 });
}
