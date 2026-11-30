// Service worker : fonctionnement hors ligne.
// Pensez à incrémenter CACHE à chaque nouvelle version publiée.
const CACHE = 'suivi-cycle-v1.5.0';

const ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './js/cycle.js',
  './js/storage.js',
  './js/backup.js',
  './js/reminders.js',
  './js/themes.js',
  './js/theme-boot.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/maskable-512.png',
  './icons/apple-touch-icon.png',
];

// Pré-cache à l'installation. `cache: 'reload'` contourne le cache HTTP du navigateur
// (GitHub Pages envoie max-age=600) : sinon d'anciens fichiers pourraient être recopiés.
self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE)
      .then((cache) => cache.addAll(ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

const NETWORK_TIMEOUT = 4000;

/** Pages, scripts, styles et manifeste : toujours la version en ligne si possible. */
function isAppFile(url, request) {
  return request.mode === 'navigate' || url.pathname.endsWith('/') || /\.(html|js|css|webmanifest)$/.test(url.pathname);
}

/** Réseau d'abord (revalidé auprès du serveur), cache en secours hors ligne ou si le réseau traîne. */
async function networkFirst(request) {
  const cache = await caches.open(CACHE);
  const network = fetch(new Request(request.url, { cache: 'no-cache', credentials: 'same-origin' }))
    .then((response) => {
      if (response.ok) cache.put(request, response.clone());
      return response;
    });
  const timeout = new Promise((resolve) => { setTimeout(resolve, NETWORK_TIMEOUT); });
  try {
    const response = await Promise.race([network, timeout]);
    if (response) return response;
  } catch { /* hors ligne : on passe au cache */ }
  const cached = await cache.match(request, { ignoreSearch: true })
    || (request.mode === 'navigate' ? await cache.match('./index.html') : null);
  // Réseau lent sans copie en cache : on attend quand même la réponse du réseau.
  return cached || network.catch(() => Response.error());
}

/** Icônes : cache d'abord (elles ne changent qu'avec une nouvelle version, pré-cachée). */
async function cacheFirst(request) {
  const cached = await caches.match(request, { ignoreSearch: true, cacheName: CACHE });
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) (await caches.open(CACHE)).put(request, response.clone());
  return response;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(isAppFile(url, request) ? networkFirst(request) : cacheFirst(request));
});
