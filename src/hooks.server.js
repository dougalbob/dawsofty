import { dev } from '$app/environment';
import { startBackupScheduler } from '#lib/server/backup.js';
import { startScannerScheduler } from '#lib/server/scheduler.js';
import { getAccessIdentity } from '#lib/server/access.js';

startScannerScheduler();
startBackupScheduler();

// Public PWA assets: installation and icons must be fetchable without a Cloudflare
// Access identity (the Cloudflare bypass covers these paths too). They hold no user data.
const PUBLIC_PWA_PATHS = new Set(['/manifest.webmanifest', '/sw.js', '/icon-192.png', '/icon-512.png', '/apple-touch-icon.png']);

export async function handle({ event, resolve }) {
  if (!dev && event.url.pathname === '/healthz' && event.request.method === 'GET') {
    return resolve(event);
  }
  if (!dev && PUBLIC_PWA_PATHS.has(event.url.pathname) && (event.request.method === 'GET' || event.request.method === 'HEAD')) {
    return resolve(event);
  }

  const identity = await getAccessIdentity(event.request);
  event.locals.access = identity;

  if (!dev) {
    if (!identity.configured) {
      return new Response('Cloudflare Access is not configured.', { status: 503 });
    }
    if (!identity.authenticated) {
      return new Response('A valid Cloudflare Access identity is required.', { status: 401 });
    }
    if (!identity.role) {
      return new Response('This account is not on the application allowlist.', { status: 403 });
    }
  }

  return resolve(event);
}
