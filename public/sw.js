// Minimal service worker: gör appen installerbar. Ingen cachning, så data alltid är färsk.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', () => {});
