/* Location acquisition: live GPS watch, simulated coordinates, nudging and
   scripted walking. Emits plain fixes to the app; keeps no app state. */

import { bearing, destination, haversine, isCoord, moveLocal } from './geo.js';

const GEO_OPTIONS = { enableHighAccuracy: true, maximumAge: 2000, timeout: 20000 };

const geoErrorMessage = (error) => {
  const code = error?.code;
  if (code === 1) return 'Location permission denied. Allow it in your browser or system settings.';
  if (code === 2) return 'Location unavailable right now. Try again or use simulated mode.';
  if (code === 3) return 'Location request timed out. Try again or use simulated mode.';
  return error?.message || 'Could not read your location.';
};

export function createTracker({ onFix, onError, onTick, onStatus } = {}) {
  let watchId = null;
  let wakeLock = null;
  let tickTimer = null;
  let walkTimer = null;
  let walking = null;
  let fix = null;
  let mode = 'idle';
  let lastError = null;

  const emitFix = () => {
    if (fix) onFix?.({ ...fix });
  };

  const emitStatus = () => onStatus?.({ mode, fix, error: lastError });

  const setMode = (next) => {
    mode = next;
    emitStatus();
  };

  const startTick = () => {
    if (tickTimer != null) return;
    tickTimer = setInterval(() => onTick?.(Date.now()), 1000);
  };

  const stopTick = () => {
    if (tickTimer == null) return;
    clearInterval(tickTimer);
    tickTimer = null;
  };

  async function acquireWakeLock() {
    if (!navigator.wakeLock || wakeLock) return false;
    try {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => {
        wakeLock = null;
      });
      return true;
    } catch (_) {
      return false;
    }
  }

  async function releaseWakeLock() {
    try {
      await wakeLock?.release();
    } catch (_) {}
    wakeLock = null;
  }

  const handlePosition = (position) => {
    const { latitude, longitude, accuracy, speed, heading } = position.coords;
    if (!isCoord(latitude, longitude)) return;
    lastError = null;
    fix = {
      lat: latitude,
      lng: longitude,
      accuracy: Number.isFinite(accuracy) ? accuracy : 50,
      speed: Number.isFinite(speed) ? speed : null,
      heading: Number.isFinite(heading) ? heading : null,
      at: Date.now(),
      source: 'gps'
    };
    emitFix();
  };

  const handleGeoError = (error) => {
    lastError = geoErrorMessage(error);
    onError?.(lastError, error);
    emitStatus();
  };

  const clearWatch = () => {
    if (watchId != null) {
      navigator.geolocation?.clearWatch(watchId);
      watchId = null;
    }
  };

  function startLive({ wakeLock: useWakeLock = true } = {}) {
    if (!('geolocation' in navigator)) {
      onError?.('Geolocation is not available in this browser.');
      return false;
    }
    stopWalk();
    clearWatch();
    lastError = null;
    startTick();
    setMode('live');
    if (useWakeLock) acquireWakeLock();
    watchId = navigator.geolocation.watchPosition(handlePosition, handleGeoError, GEO_OPTIONS);
    // A single high-accuracy read gives the UI something immediately.
    navigator.geolocation.getCurrentPosition(handlePosition, handleGeoError, { ...GEO_OPTIONS, timeout: 12000 });
    return true;
  }

  function stopLive() {
    clearWatch();
    stopTick();
    stopWalk();
    releaseWakeLock();
    setMode('idle');
  }

  function setSim(lat, lng, { accuracy = 8, keepMode = false } = {}) {
    if (!isCoord(Number(lat), Number(lng))) return false;
    stopLive();
    stopWalk();
    fix = {
      lat: Number(lat),
      lng: Number(lng),
      accuracy: Number(accuracy) || 8,
      speed: 0,
      heading: null,
      at: Date.now(),
      source: 'sim'
    };
    lastError = null;
    startTick();
    setMode(keepMode ? 'walking' : 'sim');
    emitFix();
    return true;
  }

  function nudge(eastMeters, northMeters) {
    if (!fix) return false;
    const next = moveLocal(fix, eastMeters, northMeters);
    fix = { ...fix, ...next, at: Date.now(), speed: null };
    emitFix();
    return true;
  }

  function nudgeBearing(degrees, meters) {
    if (!fix) return false;
    const next = destination(fix, degrees, meters);
    fix = { ...fix, ...next, at: Date.now() };
    emitFix();
    return true;
  }

  function stopWalk() {
    if (walkTimer != null) clearInterval(walkTimer);
    walkTimer = null;
    walking = null;
    if (mode === 'walking') setMode(fix?.source === 'sim' ? 'sim' : 'live');
  }

  /**
   * Animate the fix toward a target. speed is meters per second.
   * Resolves when the walk ends (arrival, cancel or stopWalk).
   */
  function walkTo(target, { speed = 1.4, onArrive } = {}) {
    if (!fix) {
      onError?.('Set a location before starting a walk.');
      return false;
    }
    if (!isCoord(Number(target.lat), Number(target.lng))) return false;
    stopWalk();
    const destinationPoint = { lat: Number(target.lat), lng: Number(target.lng) };
    walking = { target: destinationPoint, speed };
    setMode('walking');
    let previous = Date.now();
    walkTimer = setInterval(() => {
      const now = Date.now();
      const dt = Math.min(2, Math.max(0.05, (now - previous) / 1000));
      previous = now;
      if (!fix) return stopWalk();
      const remaining = haversine(fix, destinationPoint);
      const step = Math.min(remaining, speed * dt);
      if (remaining <= 2) {
        stopWalk();
        onArrive?.();
        return;
      }
      const next = destination(fix, bearing(fix, destinationPoint), step);
      fix = { ...fix, ...next, speed, at: now, source: 'sim' };
      emitFix();
    }, 150);
    return true;
  }

  function clearFix() {
    fix = null;
    lastError = null;
    emitStatus();
  }

  function restore(savedFix) {
    if (!savedFix || !isCoord(Number(savedFix.lat), Number(savedFix.lng))) return false;
    fix = {
      lat: Number(savedFix.lat),
      lng: Number(savedFix.lng),
      accuracy: Number(savedFix.accuracy) || 20,
      at: Number(savedFix.at) || Date.now(),
      speed: savedFix.speed ?? null,
      heading: savedFix.heading ?? null,
      source: savedFix.source || 'gps'
    };
    return true;
  }

  function dispose() {
    stopLive();
    clearWatch();
    releaseWakeLock();
  }

  return {
    startLive,
    stopLive,
    setSim,
    nudge,
    nudgeBearing,
    walkTo,
    stopWalk,
    clearFix,
    restore,
    dispose,
    acquireWakeLock,
    releaseWakeLock,
    getFix: () => (fix ? { ...fix } : null),
    isWalking: () => walking != null,
    getMode: () => mode,
    getError: () => lastError
  };
}

export { geoErrorMessage };
