import { dev } from '$app/environment';
import { startBackupScheduler } from '#lib/server/backup.js';
import { startScannerScheduler } from '#lib/server/scheduler.js';
import { getAccessIdentity } from '#lib/server/access.js';

startScannerScheduler();
startBackupScheduler();

export async function handle({ event, resolve }) {
  if (!dev && event.url.pathname === '/healthz' && event.request.method === 'GET') {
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
