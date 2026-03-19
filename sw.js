// ══════════════════════════════════════════
// SDHI Travel Assistance — Service Worker
// ══════════════════════════════════════════

const CACHE_NAME = 'sdhi-travel-v1';
const STATIC_CACHE = 'sdhi-static-v1';

// Core app shell files to cache on install
const APP_SHELL = [
  './sdhi_full_app.html',
  './manifest.json'
];

// External resources to cache (CDN assets)
const CDN_ASSETS = [
  'https://fonts.googleapis.com/css2?family=Syne:wght@400;600;700;800&family=Nunito:wght@300;400;500;600;700&display=swap',
  'https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js'
];

// ── Install: cache app shell ──────────────
self.addEventListener('install', event => {
  event.waitUntil(
    (async () => {
      const staticCache = await caches.open(STATIC_CACHE);
      // Cache local app shell files
      await staticCache.addAll(APP_SHELL);

      // Try to cache CDN assets (best-effort, don't fail install if unavailable)
      const cdnCache = await caches.open(CACHE_NAME);
      await Promise.allSettled(
        CDN_ASSETS.map(url =>
          fetch(url, { mode: 'cors' })
            .then(res => { if (res.ok) cdnCache.put(url, res); })
            .catch(() => { /* CDN unavailable — skip */ })
        )
      );

      // Activate immediately without waiting for old SW to die
      await self.skipWaiting();
    })()
  );
});

// ── Activate: clean up old caches ────────
self.addEventListener('activate', event => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter(key => key !== CACHE_NAME && key !== STATIC_CACHE)
          .map(key => caches.delete(key))
      );
      // Take control of all open clients immediately
      await self.clients.claim();
    })()
  );
});

// ── Fetch: serve from cache, fall back to network ──
self.addEventListener('fetch', event => {
  const { request } = event;
  const url = new URL(request.url);

  // Only handle GET requests
  if (request.method !== 'GET') return;

  // Skip non-http(s) requests (e.g. chrome-extension://)
  if (!url.protocol.startsWith('http')) return;

  event.respondWith(
    (async () => {
      // 1. Check all caches first
      const cached = await caches.match(request);
      if (cached) return cached;

      // 2. Try network
      try {
        const networkRes = await fetch(request);

        // Cache successful responses for same-origin and CDN assets
        if (networkRes.ok) {
          const isSameOrigin = url.origin === self.location.origin;
          const isCDN =
            url.hostname.includes('googleapis.com') ||
            url.hostname.includes('cloudflare.com') ||
            url.hostname.includes('gstatic.com');

          if (isSameOrigin || isCDN) {
            const cache = await caches.open(CACHE_NAME);
            cache.put(request, networkRes.clone());
          }
        }

        return networkRes;
      } catch {
        // 3. Offline fallback: return the main app shell
        const fallback = await caches.match('./sdhi_full_app.html');
        if (fallback) return fallback;

        // Last resort — basic offline response
        return new Response(
          `<!DOCTYPE html><html><head><meta charset="UTF-8">
          <meta name="viewport" content="width=device-width,initial-scale=1">
          <title>SDHI — Offline</title>
          <style>
            body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;
              justify-content:center;min-height:100vh;margin:0;background:#0c1f3f;color:#fff;text-align:center;padding:24px;}
            h1{font-size:22px;margin-bottom:8px;}p{font-size:14px;opacity:.7;margin-bottom:24px;}
            button{background:#1a5fd8;color:#fff;border:none;padding:12px 28px;border-radius:12px;
              font-size:15px;font-weight:700;cursor:pointer;}
          </style></head>
          <body>
            <h1>✈️ You're Offline</h1>
            <p>SDHI Travel Assistance needs a connection to load.<br>Please check your network and try again.</p>
            <button onclick="location.reload()">Retry</button>
          </body></html>`,
          { status: 503, headers: { 'Content-Type': 'text/html' } }
        );
      }
    })()
  );
});

// ── Background Sync (optional — for deferred request submissions) ──
self.addEventListener('sync', event => {
  if (event.tag === 'sync-requests') {
    event.waitUntil(syncPendingRequests());
  }
});

async function syncPendingRequests() {
  // Placeholder: extend this if you add IndexedDB-backed offline queuing
  console.log('[SW] Background sync triggered — sync-requests');
}

// ── Push Notifications (optional) ────────
self.addEventListener('push', event => {
  const data = event.data?.json() ?? {};
  const title = data.title || 'SDHI Travel Assistance';
  const options = {
    body: data.body || 'You have a new notification.',
    icon: './icons/icon-192x192.png',
    badge: './icons/icon-72x72.png',
    tag: data.tag || 'sdhi-notification',
    data: { url: data.url || './sdhi_full_app.html' }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(
    clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clientList => {
      for (const client of clientList) {
        if (client.url.includes('sdhi_full_app') && 'focus' in client) {
          return client.focus();
        }
      }
      if (clients.openWindow) return clients.openWindow(event.notification.data.url);
    })
  );
});
