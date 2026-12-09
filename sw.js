/* Nearby service worker — offline shell, notification delivery and a
   best-effort periodic geofence check that reuses the last known fix.
   A classic worker on purpose: it must run on every Safari that supports SW. */

const VERSION = '2025.12.09.5';
const SHELL_CACHE = `nearby-shell-${VERSION}`;
const RUNTIME_CACHE = `nearby-runtime-${VERSION}`;

const CORE = [
  './',
  './index.html',
  './manifest.webmanifest',
  './css/main.css',
  './js/theme.js',
  './js/app.js',
  './js/lib.js',
  './js/geo.js',
  './js/geofence.js',
  './js/importer.js',
  './js/store.js',
  './js/notify.js',
  './js/tracker.js',
  './js/samples.js',
  './js/support.js',
  './js/views/radar.js',
  './js/views/places.js',
  './js/views/simulate.js',
  './js/views/settings.js',
  './js/views/place-sheet.js',
  './js/views/import-sheet.js',
  './js/views/add-sheet.js',
  './js/views/install-sheet.js',
  './assets/icons/icon.svg',
  './assets/icons/icon-192.png',
  './assets/icons/icon-512.png',
  './assets/icons/apple-touch-icon-180.png',
  './assets/icons/favicon-32.png'
];

const ICON = './assets/icons/icon-192.png';
const DEFAULT_SETTINGS = {
  radius: 500,
  units: 'metric',
  cooldownMin: 30,
  rearmFactor: 1.3,
  quietEnabled: false,
  quietFrom: '22:00',
  quietTo: '07:00'
};

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(SHELL_CACHE);
      await cache.addAll(CORE.map((url) => new Request(url, { cache: 'reload' })));
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key !== SHELL_CACHE && key !== RUNTIME_CACHE)
          .map((key) => caches.delete(key))
      );
      if (self.registration.navigationPreload) {
        try {
          await self.registration.navigationPreload.enable();
        } catch (_) {}
      }
      await self.clients.claim();
    })()
  );
});

/* --------------------------------------------------------------------------
   Fetch strategy
   -------------------------------------------------------------------------- */

async function networkFirstNavigation(request) {
  const cache = await caches.open(SHELL_CACHE);
  try {
    const response = await fetch(request);
    if (response && response.ok) cache.put('./index.html', response.clone());
    return response;
  } catch (_) {
    const cached = (await cache.match('./index.html')) || (await caches.match('./index.html'));
    if (cached) return cached;
    return new Response(
      '<!doctype html><meta name="viewport" content="width=device-width"><title>Offline</title><body style="background:#07080A;color:#F4F5F2;font:16px system-ui;display:grid;place-items:center;height:100vh;margin:0;text-align:center"><div><h1 style="font-size:22px">Nearby is offline</h1><p style="color:#8B919B">Reconnect once to cache the app shell.</p></div>',
      { headers: { 'Content-Type': 'text/html; charset=utf-8' } }
    );
  }
}

async function staleWhileRevalidate(request) {
  const cache = await caches.open(RUNTIME_CACHE);
  // Precache lives in SHELL_CACHE, so check both before falling back to network.
  const cached = (await cache.match(request)) || (await caches.match(request));
  const network = fetch(request)
    .then((response) => {
      if (response && response.ok && response.status === 200) cache.put(request, response.clone());
      return response;
    })
    .catch(async () => cached || (await caches.match(request)));
  return cached || network;
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (request.headers.has('range')) return;

  if (request.mode === 'navigate') {
    event.respondWith(networkFirstNavigation(request));
    return;
  }
  event.respondWith(staleWhileRevalidate(request));
});

/* --------------------------------------------------------------------------
   IndexedDB access (no imports in a classic worker)
   -------------------------------------------------------------------------- */

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('nearby', 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('places')) db.createObjectStore('places', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('meta')) db.createObjectStore('meta', { keyPath: 'key' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function readAll(db, storeName) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, 'readonly');
    const request = tx.objectStore(storeName).getAll();
    request.onsuccess = () => resolve(request.result || []);
    request.onerror = () => reject(request.error);
  });
}

function readMeta(db, key) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readonly');
    const request = tx.objectStore('meta').get(key);
    request.onsuccess = () => resolve(request.result ? request.result.value : null);
    request.onerror = () => reject(request.error);
  });
}

function writeMeta(db, key, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction('meta', 'readwrite');
    tx.objectStore('meta').put({ key, value });
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

/* --------------------------------------------------------------------------
   Geofence math (mirrors js/geo.js and js/geofence.js)
   -------------------------------------------------------------------------- */

const toRad = (deg) => (deg * Math.PI) / 180;

function distanceMeters(a, b) {
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const dLat = lat2 - lat1;
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371008.8 * Math.asin(Math.min(1, Math.sqrt(h)));
}

function formatDistance(meters, units) {
  if (units === 'imperial') {
    const feet = meters * 3.28084;
    if (feet < 1000) return `${Math.round(feet)} ft`;
    return `${(meters / 1609.344).toFixed(1)} mi`;
  }
  return meters < 1000 ? `${Math.round(meters)} m` : `${(meters / 1000).toFixed(1)} km`;
}

function inQuietHours(settings, date = new Date()) {
  if (!settings.quietEnabled) return false;
  const parse = (value) => {
    const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
    return match ? Number(match[1]) * 60 + Number(match[2]) : null;
  };
  const from = parse(settings.quietFrom);
  const to = parse(settings.quietTo);
  if (from == null || to == null || from === to) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/* --------------------------------------------------------------------------
   Periodic background check
   -------------------------------------------------------------------------- */

async function showPlaceNotification(place, distance, radius, units, kind = 'enter') {
  const title = `${kind === 'reminder' ? 'Still near' : "You're near"} ${place.name}`;
  const ring = units === 'imperial' ? `${(radius / 1609.344).toFixed(2)} mi` : radius < 1000 ? `${Math.round(radius)} m` : `${(radius / 1000).toFixed(1)} km`;
  await self.registration.showNotification(title, {
    body: `${formatDistance(distance, units)} away · ${ring} alert ring`,
    icon: ICON,
    badge: ICON,
    tag: `nearby-${place.id}`,
    renotify: true,
    data: {
      url: `./#/place/${encodeURIComponent(place.id)}`,
      placeId: place.id,
      placeName: place.name,
      distance: Math.round(distance),
      kind,
      at: Date.now()
    }
  });
}

async function periodicGeofenceCheck() {
  if (typeof Notification === 'undefined' || Notification.permission !== 'granted') return;
  let db;
  try {
    db = await openDB();
  } catch (_) {
    return;
  }

  try {
    const settings = { ...DEFAULT_SETTINGS, ...((await readMeta(db, 'settings')) || {}) };
    const places = (await readAll(db, 'places')).filter((place) => place && place.enabled !== false);
    if (!places.length) return;

    const fix = await readMeta(db, 'lastFix');
    if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) return;
    if (fix.source === 'sim') return; // never alert from a simulated position in the background
    if (!fix.at || Date.now() - fix.at > 45 * 60 * 1000) return; // stale fix
    if (inQuietHours(settings)) return;

    const fences = (await readMeta(db, 'fences')) || {};
    const now = Date.now();
    const cooldown = Math.max(0, Number(settings.cooldownMin) || 0) * 60000;
    const fired = [];
    let changed = false;

    for (const place of places) {
      const radius = Number(place.radius) >= 25 ? Number(place.radius) : Number(settings.radius) || 500;
      const distance = distanceMeters(fix, place);
      const previous = fences[place.id] || {};
      const fence = {
        inside: false,
        armed: true,
        enteredAt: null,
        lastNotifiedAt: null,
        ...previous
      };
      const rearm = Math.max(radius * (Number(settings.rearmFactor) || 1.3), radius + 40);

      if (distance <= radius) {
        if (!previous.inside) fence.enteredAt = now;
        fence.inside = true;
        const cooled = !fence.lastNotifiedAt || now - fence.lastNotifiedAt >= cooldown;
        if (fence.armed !== false && cooled) {
          await showPlaceNotification(place, distance, radius, settings.units || 'metric');
          fence.lastNotifiedAt = now;
          fence.armed = false;
          fired.push({ place, distance, radius });
        }
      } else {
        fence.inside = false;
        fence.enteredAt = null;
        if (distance > rearm) fence.armed = true;
      }

      fence.distance = distance;
      fence.updatedAt = now;
      fences[place.id] = fence;
      changed = true;
    }

    if (changed) await writeMeta(db, 'fences', fences);

    if (fired.length) {
      const events = (await readMeta(db, 'events')) || [];
      fired.forEach(({ place, distance, radius }) => {
        events.unshift({
          id: `${now}-${Math.random().toString(16).slice(2, 8)}`,
          type: 'alert',
          kind: 'background',
          placeId: place.id,
          name: place.name,
          distance: Math.round(distance),
          radius: Math.round(radius),
          source: 'background',
          at: now
        });
      });
      await writeMeta(db, 'events', events.slice(0, 40));
      const clients = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      clients.forEach((client) => client.postMessage({ type: 'PERIODIC_CHECK' }));
    }
  } finally {
    db.close?.();
  }
}

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'nearby-geofence') event.waitUntil(periodicGeofenceCheck());
});

self.addEventListener('sync', (event) => {
  // Background Sync is unavailable on iOS; keeping the handler makes the shell portable.
  if (event.tag === 'nearby-geofence') event.waitUntil(periodicGeofenceCheck());
});

/* --------------------------------------------------------------------------
   Messages, push and notification clicks
   -------------------------------------------------------------------------- */

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SKIP_WAITING') {
    self.skipWaiting();
    return;
  }
  if (data.type === 'PING') {
    event.source?.postMessage({ type: 'PONG', version: VERSION });
    return;
  }
  if (data.type === 'CHECK_NOW') {
    event.waitUntil(periodicGeofenceCheck());
    return;
  }
  if (data.type === 'SHOW_NOTIFICATION') {
    event.waitUntil(
      self.registration.showNotification(data.title || 'Nearby', {
        body: data.body || 'A place is nearby.',
        icon: ICON,
        badge: ICON,
        tag: data.tag || 'nearby-message',
        data: { url: data.url || './' },
        ...(data.options || {})
      })
    );
  }
});

self.addEventListener('push', (event) => {
  let payload = {};
  try {
    payload = event.data ? event.data.json() : {};
  } catch (_) {
    payload = { body: event.data ? event.data.text() : '' };
  }
  const options = {
    body: payload.body || 'You are near a saved place.',
    icon: payload.icon || ICON,
    badge: payload.badge || ICON,
    tag: payload.tag || 'nearby-push',
    data: {
      url: payload.url || './',
      placeId: payload.placeId || null
    },
    ...(payload.options || {})
  };
  event.waitUntil(self.registration.showNotification(payload.title || 'Nearby alert', options));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = new URL(data.url || './', self.registration.scope).href;
  event.waitUntil(
    (async () => {
      const clientList = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
      for (const client of clientList) {
        if (client.url.startsWith(self.registration.scope) && 'focus' in client) {
          await client.focus();
          client.postMessage({ type: 'NOTIFICATION_CLICKED', ...data });
          return;
        }
      }
      if (self.clients.openWindow) await self.clients.openWindow(target);
    })()
  );
});

self.addEventListener('notificationclose', () => {});
