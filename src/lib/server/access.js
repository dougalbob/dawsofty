import { createRemoteJWKSet, jwtVerify } from 'jose';

let cachedIssuer = '';
let cachedJwks;

function parseAllowlist(value) {
  return new Set((value || '').split(',').map((item) => item.trim().toLowerCase()).filter(Boolean));
}

function accessConfig() {
  const configuredIssuer = (process.env.CLOUDFLARE_ACCESS_ISSUER || '').trim();
  const audience = (process.env.CLOUDFLARE_ACCESS_AUD || '').trim();
  if (!configuredIssuer || !audience) return null;

  try {
    const url = new URL(configuredIssuer);
    if (url.protocol !== 'https:' || url.pathname !== '/' || url.search || url.hash || url.username || url.password) return null;
    return { issuer: url.origin, audience };
  } catch {
    return null;
  }
}

function getJwks(issuer) {
  if (cachedIssuer !== issuer) {
    cachedIssuer = issuer;
    cachedJwks = createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  }
  return cachedJwks;
}

export async function getAccessIdentity(request, { jwks: jwksOverride } = {}) {
  const config = accessConfig();
  if (!config) return { configured: false, authenticated: false, role: null, email: null };

  const token = request.headers.get('Cf-Access-Jwt-Assertion');
  if (!token) return { configured: true, authenticated: false, role: null, email: null };

  try {
    const { payload } = await jwtVerify(token, jwksOverride || getJwks(config.issuer), {
      issuer: config.issuer,
      audience: config.audience
    });
    const email = typeof payload.email === 'string' ? payload.email.trim().toLowerCase() : '';
    if (!email) return { configured: true, authenticated: false, role: null, email: null };

    const admins = parseAllowlist(process.env.SOUNDVAULT_ADMIN_EMAILS);
    const users = parseAllowlist(process.env.SOUNDVAULT_USER_EMAILS);
    const role = admins.has(email) ? 'admin' : users.has(email) ? 'user' : null;
    return { configured: true, authenticated: true, role, email };
  } catch {
    // Do not disclose JWT verification details to callers.
    return { configured: true, authenticated: false, role: null, email: null };
  }
}
