// Service worker : fonctionnement hors ligne et notifications de rappel.
// Pensez à incrémenter CACHE à chaque nouvelle version publiée.
const CACHE = 'suivi-cycle-v1.2.2';
const REMINDER_CACHE = 'suivi-cycle-reminders';
const REMINDER_KEY = './reminders.json';

const ASSETS = [
  './',
  './index.html',
  './css/styles.css',
  './js/app.js',
  './js/cycle.js',
  './js/storage.js',
  './js/backup.js',
  './js/reminders.js',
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
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE && k !== REMINDER_CACHE).map((k) => caches.delete(k))))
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

// ---------- Rappels ----------

function localISO(now) {
  const p = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
}

function daysBetween(a, b) {
  const t = (iso) => { const [y, m, d] = iso.split('-').map(Number); return Date.UTC(y, m - 1, d); };
  return Math.round((t(b) - t(a)) / 86400000);
}

/**
 * Rappels à afficher maintenant d'après le planning écrit par l'application.
 * Fonction pure (testée dans tests/sw.test.js).
 */
function dueReminders(schedule, now) {
  if (!schedule) return [];
  const today = localISO(now);
  const minutes = now.getHours() * 60 + now.getMinutes();
  const shown = schedule.shown || {};
  const discreet = !!schedule.discreet;
  const out = [];

  const p = schedule.period;
  if (p && today >= p.notifyOn && today <= p.date && shown.period !== p.date
      && (today > p.notifyOn || minutes >= p.at)) {
    const n = daysBetween(today, p.date);
    out.push({
      kind: 'period',
      key: p.date,
      title: discreet ? 'Mon Cycle' : 'Règles prévues',
      body: discreet ? 'Un rappel vous attend dans Mon Cycle.'
        : n <= 0 ? 'Vos règles sont prévues aujourd\'hui.'
          : n === 1 ? 'Vos règles sont prévues demain.' : `Vos règles sont prévues dans ${n} jours.`,
    });
  }

  const l = schedule.log;
  if (l && minutes >= l.at && shown.log !== today && schedule.lastLogged !== today
      && (l.mode === 'daily' || (l.dates || []).includes(today))) {
    out.push({
      kind: 'log',
      key: today,
      title: discreet ? 'Mon Cycle' : 'Noter ma journée',
      body: discreet ? 'Petit rappel quotidien.' : 'Pensez à noter votre flux et vos symptômes du jour.',
    });
  }
  return out;
}

async function checkReminders() {
  const cache = await caches.open(REMINDER_CACHE);
  const res = await cache.match(REMINDER_KEY);
  if (!res) return;
  const schedule = await res.json();
  const due = dueReminders(schedule, new Date());
  if (!due.length) return;
  schedule.shown = schedule.shown || {};
  for (const r of due) {
    await self.registration.showNotification(r.title, {
      body: r.body,
      tag: `mon-cycle-${r.kind}`,
      icon: 'icons/icon-192.png',
      badge: 'icons/icon-192.png',
      data: { url: r.kind === 'log' ? './?saisie=1' : './' },
    });
    schedule.shown[r.kind] = r.key;
  }
  await cache.put(REMINDER_KEY, new Response(JSON.stringify(schedule), { headers: { 'Content-Type': 'application/json' } }));
}

// Réveil périodique par le navigateur (Chrome/Edge, application installée).
self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'rappels') event.waitUntil(checkReminders());
});

// Déclenchement manuel depuis l'application (bouton « tester »).
self.addEventListener('message', (event) => {
  if (event.data === 'check-reminders') event.waitUntil(checkReminders());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || './', self.registration.scope).href;
  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          client.navigate(url);
          return client.focus();
        }
      }
      return self.clients.openWindow(url);
    }),
  );
});
