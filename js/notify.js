/* Notification and badging helpers. All notifications go through the service
   worker so they appear while the app is in the background (when supported). */

import { formatDistance, formatRadius } from './geo.js';

export const notificationsSupported = () => typeof Notification !== 'undefined';

export const permissionState = () => (notificationsSupported() ? Notification.permission : 'unsupported');

export async function requestPermission() {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission === 'granted' || Notification.permission === 'denied') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch (_) {
    return 'denied';
  }
}

const swRegistration = () =>
  Promise.race([
    navigator.serviceWorker?.ready,
    new Promise((resolve) => setTimeout(() => resolve(null), 4000))
  ]).catch(() => null);

const ICON = './assets/icons/icon-192.png';

export function alertCopy({ place, distance, radius, units = 'metric', kind = 'enter' }) {
  const title = kind === 'reminder' ? `Still near ${place.name}` : `You're near ${place.name}`;
  const body = `${formatDistance(distance, units)} away · ${formatRadius(radius, units)} alert ring`;
  return { title, body };
}

/**
 * Show a place alert. Returns 'shown' | 'denied' | 'unsupported' | 'error'.
 */
export async function showPlaceAlert({ place, distance, radius, units = 'metric', kind = 'enter' }) {
  if (!notificationsSupported() || Notification.permission !== 'granted') return 'denied';
  const { title, body } = alertCopy({ place, distance, radius, units, kind });
  const options = {
    body,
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
  };
  try {
    const registration = await swRegistration();
    if (registration) {
      await registration.showNotification(title, options);
      return 'shown';
    }
    new Notification(title, options);
    return 'shown';
  } catch (error) {
    console.warn('[nearby] notification failed:', error.message);
    return 'error';
  }
}

export async function showTestNotification(settings) {
  if (!notificationsSupported()) return 'unsupported';
  if (Notification.permission !== 'granted') return 'denied';
  try {
    const registration = await swRegistration();
    const options = {
      body: `Alerts fire when you are within ${formatRadius(settings.radius, settings.units)} of a saved place.`,
      icon: ICON,
      badge: ICON,
      tag: 'nearby-test',
      renotify: true,
      data: { url: './#/settings', test: true }
    };
    if (registration) await registration.showNotification('Nearby test alert', options);
    else new Notification('Nearby test alert', options);
    return 'shown';
  } catch (_) {
    return 'error';
  }
}

export async function setBadge(count) {
  try {
    if (typeof navigator.setAppBadge !== 'function') return;
    if (count > 0) await navigator.setAppBadge(count);
    else if (typeof navigator.clearAppBadge === 'function') await navigator.clearAppBadge();
  } catch (_) {}
}

export async function clearBadge() {
  try {
    if (typeof navigator.clearAppBadge === 'function') await navigator.clearAppBadge();
  } catch (_) {}
}
