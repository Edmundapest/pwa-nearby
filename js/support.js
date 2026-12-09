/* Runtime capability detection, surfaced in Settings so the app never pretends
   a platform feature exists. */

export function detectSupport() {
  const hasNotification = typeof Notification !== 'undefined';
  return {
    geolocation: typeof navigator !== 'undefined' && 'geolocation' in navigator,
    secure: typeof window !== 'undefined' && window.isSecureContext === true,
    serviceWorker: typeof navigator !== 'undefined' && 'serviceWorker' in navigator,
    notifications: hasNotification,
    notificationPermission: hasNotification ? Notification.permission : 'unsupported',
    wakeLock: typeof navigator !== 'undefined' && 'wakeLock' in navigator,
    badge: typeof navigator !== 'undefined' && typeof navigator.setAppBadge === 'function',
    share: typeof navigator !== 'undefined' && typeof navigator.share === 'function',
    permissionsApi: typeof navigator !== 'undefined' && 'permissions' in navigator,
    standalone:
      typeof window !== 'undefined' &&
      (navigator.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches === true)
  };
}

export async function periodicSyncState() {
  if (!('serviceWorker' in navigator)) return { supported: false, registered: false, permission: 'unsupported' };
  try {
    const registration = await navigator.serviceWorker.ready;
    if (!registration.periodicSync) return { supported: false, registered: false, permission: 'unsupported' };
    let permission = 'unknown';
    try {
      const status = await navigator.permissions.query({ name: 'periodic-background-sync' });
      permission = status.state;
    } catch (_) {}
    const tags = await registration.periodicSync.getTags();
    return { supported: true, registered: tags.includes('nearby-geofence'), permission, tags };
  } catch (error) {
    return { supported: false, registered: false, permission: 'unknown', error: error.message };
  }
}

export async function registerPeriodicSync() {
  try {
    const registration = await navigator.serviceWorker.ready;
    if (!registration.periodicSync) {
      return { ok: false, reason: 'Periodic Background Sync is not available in this browser.' };
    }
    await registration.periodicSync.register('nearby-geofence', { minInterval: 15 * 60 * 1000 });
    return { ok: true };
  } catch (error) {
    return { ok: false, reason: error.message };
  }
}

export async function unregisterPeriodicSync() {
  try {
    const registration = await navigator.serviceWorker.ready;
    if (!registration.periodicSync) return;
    await registration.periodicSync.unregister('nearby-geofence');
  } catch (_) {}
}
