/* ============================================================
   Qwixx 3D — Service Worker PWA (compatible / et sous-chemins)
   ============================================================ */

const CACHE_PREFIX = 'qwixx3d-';
const CACHE_VERSION = 'qwixx3d-v1';

// Tous les chemins locaux sont relatifs au répertoire du service worker
const LOCAL_SHELL_ASSETS = [
  './',
  './index.html',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-192.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
  './icons/favicon-32.png',
  './icons/favicon-48.png'
];

// Bibliothèques CDN exactes du <head> (chargées en CORS, dont modules ES)
const CORS_CDN_ASSETS = [
  'https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js',
  'https://cdn.jsdelivr.net/npm/cannon-es@0.20.0/dist/cannon-es.js',
  'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/qrcode-generator/1.4.4/qrcode.min.js',
  'https://cdnjs.cloudflare.com/ajax/libs/lz-string/1.5.0/lz-string.min.js',
  'https://cdn.jsdelivr.net/npm/jsqr@1.4.0/dist/jsQR.min.js'
];

// Ressources CDN sans en-tête CORS (Tailwind Play CDN, feuille Google Fonts)
const OPAQUE_CDN_ASSETS = [
  'https://cdn.tailwindcss.com',
  'https://fonts.googleapis.com/css2?family=Fredoka:wght@500;600;700&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap'
];

async function precacheCdnAssets(cache) {
  const corsTasks = CORS_CDN_ASSETS.map(async (url) => {
    try {
      const req = new Request(url, { mode: 'cors' });
      const res = await fetch(req);
      if (res && res.ok) {
        await cache.put(url, res);
      }
    } catch (_) {
      // Ignorer silencieusement si indisponible ; mise en cache à la volée ensuite
    }
  });

  const opaqueTasks = OPAQUE_CDN_ASSETS.map(async (url) => {
    try {
      const req = new Request(url, { mode: 'no-cors' });
      const res = await fetch(req);
      if (res && (res.ok || res.type === 'opaque')) {
        await cache.put(url, res);
      }
    } catch (_) {
      // Ignorer silencieusement si indisponible
    }
  });

  await Promise.allSettled([...corsTasks, ...opaqueTasks]);
}

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_VERSION);
    await cache.addAll(LOCAL_SHELL_ASSETS);
    await precacheCdnAssets(cache);
    // Ne pas appeler skipWaiting() en silence : attente de l'action utilisateur
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(
      keys
        .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE_VERSION)
        .map((key) => caches.delete(key))
    );
    await self.clients.claim();
  })());
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

function shouldBypassRequest(request) {
  if (request.method !== 'GET') return true;
  let url;
  try {
    url = new URL(request.url);
  } catch (_) {
    return true;
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return true;
  // Ne jamais intercepter les appels PeerJS / signaling du mode Multi Wi-Fi
  if (url.hostname === '0.peerjs.com' || url.hostname.endsWith('.peerjs.com')) return true;
  if (/\/peerjs(\/|$)/.test(url.pathname)) return true;
  return false;
}

function isNavigationOrDocumentRequest(request) {
  if (request.mode === 'navigate' || request.destination === 'document') return true;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return false;
  const basePath = new URL('./', self.location.href).pathname;
  return url.pathname === basePath || url.pathname === `${basePath}index.html`;
}

async function handleNavigationRequest(request) {
  const cache = await caches.open(CACHE_VERSION);
  const indexUrl = new URL('./index.html', self.location.href).href;
  const rootUrl = new URL('./', self.location.href).href;

  try {
    const networkResponse = await fetch(request);
    if (networkResponse && networkResponse.ok) {
      await cache.put(indexUrl, networkResponse.clone());
      await cache.put(rootUrl, networkResponse.clone());
      return networkResponse;
    }
    if (networkResponse && networkResponse.status < 500) {
      return networkResponse;
    }
  } catch (_) {
    // Hors ligne : repli sur le cache
  }

  const cached =
    (await cache.match(request, { ignoreSearch: true })) ||
    (await cache.match(indexUrl, { ignoreSearch: true })) ||
    (await cache.match(rootUrl, { ignoreSearch: true }));

  if (cached) return cached;

  return new Response('Qwixx 3D est hors ligne et la page n’est pas encore en cache.', {
    status: 503,
    statusText: 'Service Unavailable',
    headers: { 'Content-Type': 'text/plain; charset=utf-8' }
  });
}

async function handleAssetRequest(request) {
  const cache = await caches.open(CACHE_VERSION);
  const cached = await cache.match(request);
  if (cached) return cached;

  const networkResponse = await fetch(request);
  if (networkResponse && (networkResponse.ok || networkResponse.type === 'opaque')) {
    await cache.put(request, networkResponse.clone());
  }
  return networkResponse;
}

self.addEventListener('fetch', (event) => {
  if (shouldBypassRequest(event.request)) return;

  if (isNavigationOrDocumentRequest(event.request)) {
    event.respondWith(handleNavigationRequest(event.request));
    return;
  }

  event.respondWith(handleAssetRequest(event.request));
});
