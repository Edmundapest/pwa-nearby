/* Persistence: IndexedDB with a localStorage fallback for private browsing. */

const DB_NAME = 'nearby';
const DB_VERSION = 1;
const STORE_PLACES = 'places';
const STORE_META = 'meta';
const LS_PREFIX = 'nearby:';

export const SETTINGS_DEFAULTS = Object.freeze({
  radius: 500,
  units: 'metric',
  dwellSec: 8,
  cooldownMin: 30,
  accuracyGate: 120,
  rearmFactor: 1.3,
  repeatInside: false,
  quietEnabled: false,
  quietFrom: '22:00',
  quietTo: '07:00',
  live: false,
  simEnabled: false,
  simLat: null,
  simLng: null,
  simAccuracy: 8,
  wakeLock: true
});

let dbPromise = null;
let fallback = false;

function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const open = indexedDB.open(DB_NAME, DB_VERSION);
    open.onupgradeneeded = () => {
      const db = open.result;
      if (!db.objectStoreNames.contains(STORE_PLACES)) db.createObjectStore(STORE_PLACES, { keyPath: 'id' });
      if (!db.objectStoreNames.contains(STORE_META)) db.createObjectStore(STORE_META, { keyPath: 'key' });
    };
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error || new Error('IndexedDB failed to open'));
    open.onblocked = () => reject(new Error('IndexedDB upgrade blocked by another tab'));
  }).catch((error) => {
    fallback = true;
    console.warn('[nearby] IndexedDB unavailable, using localStorage:', error.message);
    return null;
  });
  return dbPromise;
}

const lsGet = (key, fallbackValue) => {
  try {
    const raw = localStorage.getItem(LS_PREFIX + key);
    return raw == null ? fallbackValue : JSON.parse(raw);
  } catch (_) {
    return fallbackValue;
  }
};

const lsSet = (key, value) => {
  try {
    localStorage.setItem(LS_PREFIX + key, JSON.stringify(value));
  } catch (_) {}
};

async function withStore(name, mode, run) {
  const db = await openDB();
  if (!db) return null;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(name, mode);
    const store = tx.objectStore(name);
    let result;
    try {
      result = run(store);
    } catch (error) {
      reject(error);
      return;
    }
    tx.oncomplete = () => resolve(result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transaction aborted'));
  });
}

/* --------------------------------------------------------------------------
   Places
   -------------------------------------------------------------------------- */

export async function listPlaces() {
  if (fallback) return lsGet('places', []);
  const db = await openDB();
  if (!db) return lsGet('places', []);
  try {
    const places = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_PLACES, 'readonly');
      const req = tx.objectStore(STORE_PLACES).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
    // localStorage mirror keeps the fallback warm if IDB breaks mid-session.
    lsSet('places', places);
    return places;
  } catch (_) {
    return lsGet('places', []);
  }
}

export async function putPlaces(places) {
  const list = Array.isArray(places) ? places : [places];
  lsSet('places', mergeById(lsGet('places', []), list));
  if (fallback) return;
  const db = await openDB();
  if (!db) return;
  try {
    await withStore(STORE_PLACES, 'readwrite', (store) => list.forEach((place) => store.put(place)));
  } catch (error) {
    console.warn('[nearby] place write failed:', error.message);
  }
}

export async function removePlace(id) {
  lsSet('places', lsGet('places', []).filter((place) => place.id !== id));
  if (fallback) return;
  const db = await openDB();
  if (!db) return;
  try {
    await withStore(STORE_PLACES, 'readwrite', (store) => store.delete(id));
  } catch (error) {
    console.warn('[nearby] place delete failed:', error.message);
  }
}

export async function clearPlaces() {
  lsSet('places', []);
  if (fallback) return;
  const db = await openDB();
  if (!db) return;
  try {
    await withStore(STORE_PLACES, 'readwrite', (store) => store.clear());
  } catch (_) {}
}

function mergeById(existing, updates) {
  const map = new Map(existing.map((item) => [item.id, item]));
  updates.forEach((item) => map.set(item.id, { ...(map.get(item.id) || {}), ...item }));
  return [...map.values()];
}

/* --------------------------------------------------------------------------
   Meta: settings, fence state, last fix, event log
   -------------------------------------------------------------------------- */

export async function getMeta(key, fallbackValue = null) {
  if (fallback) return lsGet(`meta:${key}`, fallbackValue);
  const db = await openDB();
  if (!db) return lsGet(`meta:${key}`, fallbackValue);
  try {
    const record = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const value = record ? record.value : fallbackValue;
    lsSet(`meta:${key}`, value);
    return value;
  } catch (_) {
    return lsGet(`meta:${key}`, fallbackValue);
  }
}

export async function setMeta(key, value) {
  lsSet(`meta:${key}`, value);
  if (fallback) return;
  const db = await openDB();
  if (!db) return;
  try {
    await withStore(STORE_META, 'readwrite', (store) => store.put({ key, value }));
  } catch (error) {
    console.warn('[nearby] meta write failed:', error.message);
  }
}

export const loadSettings = async () => ({ ...SETTINGS_DEFAULTS, ...((await getMeta('settings', {})) || {}) });
export const saveSettings = (settings) => setMeta('settings', settings);

export const loadFences = async () => (await getMeta('fences', {})) || {};
export const saveFences = (fences) => setMeta('fences', fences);

export const loadLastFix = () => getMeta('lastFix', null);
export const saveLastFix = (fix) => setMeta('lastFix', fix);

export const loadEvents = async () => (await getMeta('events', [])) || [];
export const saveEvents = (events) => setMeta('events', events.slice(0, 40));

export async function pushEvent(event) {
  const events = await loadEvents();
  events.unshift({ id: `${Date.now()}-${Math.random().toString(16).slice(2, 8)}`, ...event });
  await saveEvents(events);
  return events;
}

export const clearEvents = () => setMeta('events', []);

/* --------------------------------------------------------------------------
   Reset
   -------------------------------------------------------------------------- */

export async function clearAllData() {
  try {
    localStorage.removeItem(LS_PREFIX + 'places');
    ['settings', 'fences', 'lastFix', 'events'].forEach((key) => localStorage.removeItem(`${LS_PREFIX}meta:${key}`));
  } catch (_) {}
  if (fallback) return;
  const db = await openDB();
  if (!db) return;
  try {
    await withStore(STORE_PLACES, 'readwrite', (store) => store.clear());
    await withStore(STORE_META, 'readwrite', (store) => store.clear());
  } catch (_) {}
}

/** Diagnostics for the About/Settings panel. */
export const storageBackend = () => (fallback ? 'localStorage' : 'IndexedDB');
