// Soundvault service worker. It exists so the browser offers installation.
// It deliberately does not cache anything: catalogue data and downloads are
// per-user and access-controlled, so every request goes to the network.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (event) => {
  event.respondWith(fetch(event.request));
});
