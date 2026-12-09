/* Geofence state machine. Pure and deterministic so it can be unit tested and
   mirrored by the service worker's periodic check. */

import { haversine } from './geo.js';

export const effectiveRadius = (place, settings) => {
  const override = Number(place?.radius);
  return Number.isFinite(override) && override >= 25 ? override : settings.radius;
};

export const rearmDistance = (radius, settings) =>
  Math.max(radius * (Number(settings.rearmFactor) || 1.3), radius + 40);

export function emptyFence() {
  return { inside: false, armed: true, enteredAt: null, lastNotifiedAt: null };
}

/** Local time is inside the quiet window (supports windows that wrap midnight). */
export function isQuietHours(settings, date = new Date()) {
  if (!settings.quietEnabled) return false;
  const parse = (value) => {
    const match = String(value || '').match(/^(\d{1,2}):(\d{2})$/);
    if (!match) return null;
    return Number(match[1]) * 60 + Number(match[2]);
  };
  const from = parse(settings.quietFrom);
  const to = parse(settings.quietTo);
  if (from == null || to == null) return false;
  const now = date.getHours() * 60 + date.getMinutes();
  if (from === to) return false;
  return from < to ? now >= from && now < to : now >= from || now < to;
}

/**
 * Advance every fence by one fix.
 *
 * @returns {{fences: object, alerts: Array, changed: string[]}}
 * alert = { place, distance, radius, kind: 'enter'|'reminder' }
 */
export function evaluateFences({ places, fences = {}, fix, settings, now = Date.now(), suppress = false }) {
  const next = { ...fences };
  const alerts = [];
  const changed = new Set();
  if (!fix || !Number.isFinite(fix.lat) || !Number.isFinite(fix.lng)) {
    return { fences: next, alerts, changed: [] };
  }

  const gate = Number(settings.accuracyGate) || 120;
  const accuracy = Number.isFinite(fix.accuracy) ? fix.accuracy : 0;
  const usable = accuracy <= gate;
  const dwell = Math.max(0, (Number(settings.dwellSec) || 0) * 1000);
  const cooldown = Math.max(0, (Number(settings.cooldownMin) || 0) * 60000);

  for (const place of places) {
    if (!place || place.enabled === false) continue;
    const prev = { ...emptyFence(), ...(fences[place.id] || {}) };
    const radius = effectiveRadius(place, settings);
    const distance = haversine(fix, place);
    const state = { ...prev, distance, updatedAt: now };

    if (!usable) {
      // A bad fix must not open or close a fence.
      next[place.id] = state;
      changed.add(place.id);
      continue;
    }

    if (distance <= radius) {
      if (!prev.inside) {
        state.inside = true;
        state.enteredAt = now;
        changed.add(place.id);
      }
    } else {
      if (prev.inside) {
        state.inside = false;
        state.enteredAt = null;
        changed.add(place.id);
      }
      if (!prev.armed && distance > rearmDistance(radius, settings)) {
        state.armed = true;
        changed.add(place.id);
      }
    }

    if (suppress) {
      next[place.id] = state;
      continue;
    }

    const settled = state.inside && state.enteredAt != null && now - state.enteredAt >= dwell;
    const cooled = !state.lastNotifiedAt || now - state.lastNotifiedAt >= cooldown;

    if (settled && state.armed && cooled) {
      alerts.push({ place, distance, radius, kind: 'enter' });
      state.armed = false;
      state.lastNotifiedAt = now;
      changed.add(place.id);
    } else if (
      settings.repeatInside &&
      state.inside &&
      !state.armed &&
      state.lastNotifiedAt &&
      cooled
    ) {
      alerts.push({ place, distance, radius, kind: 'reminder' });
      state.lastNotifiedAt = now;
      changed.add(place.id);
    }

    next[place.id] = state;
  }

  // Drop fence records for places that no longer exist.
  const alive = new Set(places.map((place) => place.id));
  for (const key of Object.keys(next)) if (!alive.has(key)) delete next[key];

  return { fences: next, alerts, changed: [...changed] };
}

export default evaluateFences;
