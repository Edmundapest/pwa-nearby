/* Settings: alert geometry, notifications, tracking, data and honest platform
   support reporting. */

import { icon, esc } from '../lib.js';
import { formatRadius } from '../geo.js';
import { detectSupport, periodicSyncState, registerPeriodicSync } from '../support.js';

const CAP = (label, state, note = '') => {
  const tone = state === 'ok' ? 'ok' : state === 'partial' ? 'warn' : 'bad';
  const text = state === 'ok' ? 'Available' : state === 'partial' ? 'Limited' : 'Unavailable';
  return `<div class="cap-row">
    <span class="cap-row__dot cap-row__dot--${tone}"></span>
    <span class="cap-row__label">${esc(label)}</span>
    <span class="cap-row__state">${text}${note ? ` · ${esc(note)}` : ''}</span>
  </div>`;
};

export function settingsView(app) {
  const { state } = app;
  let root = null;
  const support = state.support || detectSupport();

  const notificationTone = () => {
    if (state.permission === 'granted') return `<span class="chip chip--ok">${icon('check', 13)} Allowed</span>`;
    if (state.permission === 'denied') return `<span class="chip chip--bad">${icon('bellOff', 13)} Blocked</span>`;
    if (state.permission === 'unsupported') return `<span class="chip chip--warn">${icon('bellOff', 13)} Not exposed</span>`;
    return `<span class="chip chip--muted">${icon('bell', 13)} Not requested</span>`;
  };

  const html = `
    <section class="view view--settings">
      <header class="view__head">
        <div class="view__intro">
          <p class="eyebrow">${icon('sliders', 14)} Settings</p>
          <h1>Tune the <span class="serif">alert ring.</span></h1>
          <p class="lede">Everything here is stored on this device and applied immediately. Defaults favour a calm 500 m ring with a 30-minute cooldown.</p>
        </div>
        <div class="view__head-actions">${notificationTone()}</div>
      </header>

      <div class="settings-grid">
        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Alert ring</h2>
              <p>How close is close enough</p>
            </div>
            <span class="chip chip--info">${app.formatRadius(state.settings.radius)} default</span>
          </div>

          <div class="setting">
            <div class="setting__head">
              <label class="setting__label" for="set-radius">Default radius</label>
              <output class="setting__value" id="radius-output">${app.formatRadius(state.settings.radius)}</output>
            </div>
            <input class="range" type="range" id="set-radius" min="25" max="5000" step="25" value="${Math.min(5000, state.settings.radius)}" style="--fill:${(((Math.min(5000, state.settings.radius) - 25) / 4975) * 100).toFixed(1)}%">
            <div class="input-row input-row--tight">
              <input id="set-radius-num" type="number" min="25" max="50000" step="25" inputmode="numeric" aria-label="Exact radius in metres" value="${Math.round(state.settings.radius)}">
              <span class="input-row__suffix">metres</span>
            </div>
            <div class="chip-row">
              ${[100, 250, 500, 1000, 2000]
                .map(
                  (value) =>
                    `<button class="chip chip--action ${Math.round(state.settings.radius) === value ? 'is-active' : ''}" type="button" data-radius="${value}">${formatRadius(value)}</button>`
                )
                .join('')}
            </div>
            <p class="hint">Each place can override this with its own ring from its detail sheet.</p>
          </div>

          <div class="setting setting--split">
            <label class="field" for="set-units">
              <span class="field__label">Units</span>
              <select class="select" id="set-units">
                <option value="metric" ${state.settings.units === 'metric' ? 'selected' : ''}>Metric (m / km)</option>
                <option value="imperial" ${state.settings.units === 'imperial' ? 'selected' : ''}>Imperial (ft / mi)</option>
              </select>
            </label>
            <label class="field" for="set-dwell">
              <span class="field__label">Dwell before alert</span>
              <div class="input-row">
                <input id="set-dwell" type="number" min="0" max="120" step="1" inputmode="numeric" value="${state.settings.dwellSec}">
                <span class="input-row__suffix">sec</span>
              </div>
            </label>
            <label class="field" for="set-cooldown">
              <span class="field__label">Cooldown per place</span>
              <div class="input-row">
                <input id="set-cooldown" type="number" min="0" max="1440" step="5" inputmode="numeric" value="${state.settings.cooldownMin}">
                <span class="input-row__suffix">min</span>
              </div>
            </label>
            <label class="field" for="set-accuracy">
              <span class="field__label">Ignore fixes worse than</span>
              <div class="input-row">
                <input id="set-accuracy" type="number" min="10" max="2000" step="10" inputmode="numeric" value="${state.settings.accuracyGate}">
                <span class="input-row__suffix">± m</span>
              </div>
            </label>
          </div>

          <div class="setting">
            <div class="setting__head">
              <label class="setting__label" for="set-rearm">Re-arm threshold</label>
              <output class="setting__value" id="rearm-output">${Math.round(state.settings.rearmFactor * 100)}% of ring</output>
            </div>
            <input class="range" type="range" id="set-rearm" min="1.1" max="2.5" step="0.05" value="${state.settings.rearmFactor}" style="--fill:${((state.settings.rearmFactor - 1.1) / 1.4 * 100).toFixed(1)}%">
            <p class="hint">You must move this far beyond the ring before it can alert again — hysteresis against GPS jitter.</p>
          </div>

          <div class="setting">
            ${switchRow('set-repeat', 'Remind me while still inside', state.settings.repeatInside)}
            <p class="hint">Off by default: one alert per visit. On: repeat after each cooldown while you remain inside.</p>
          </div>
        </section>

        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Notifications</h2>
              <p>Permission, delivery and testing</p>
            </div>
            ${notificationTone()}
          </div>
          <div class="setting">
            <div class="btn-grid">
              <button class="btn btn--accent btn--sm" type="button" data-action="request">${icon('bell', 15)} Enable alerts</button>
              <button class="btn btn--ghost btn--sm" type="button" data-action="test">${icon('bell', 15)} Send test</button>
              <button class="btn btn--quiet btn--sm" type="button" data-action="install-guide">${icon('download', 15)} Install guide</button>
            </div>
            <p class="hint">${esc(
              support.notifications
                ? 'Alerts go through the service worker so they can appear while the app is foregrounded. iOS requires the app to be on the Home Screen.'
                : 'This browser does not expose the Notification API. Add the app to the Home Screen on iOS to unlock it.'
            )}</p>
          </div>

          <div class="setting setting--split">
            ${switchRow('set-quiet', 'Quiet hours', state.settings.quietEnabled)}
            <div class="time-range">
              <label class="field" for="set-quiet-from">
                <span class="field__label">From</span>
                <input id="set-quiet-from" type="time" value="${state.settings.quietFrom}">
              </label>
              <label class="field" for="set-quiet-to">
                <span class="field__label">To</span>
                <input id="set-quiet-to" type="time" value="${state.settings.quietTo}">
              </label>
            </div>
            <p class="hint">Alerts are suppressed during quiet hours. If you are still inside a ring when they end, the alert is delivered then.</p>
          </div>

          <div class="setting">
            <div class="setting__head">
              <h3 class="setting__label">Background checks</h3>
              <span data-periodic><span class="chip chip--muted">Checking…</span></span>
            </div>
            <p class="hint hint--tight">Browsers cannot read GPS while a web app is closed. Periodic Background Sync (Chromium, installed) reuses your last known fix at best-effort intervals; iOS does not support it.</p>
            <div class="btn-grid">
              <button class="btn btn--ghost btn--sm" type="button" data-action="register-periodic">${icon('refresh', 15)} Register background check</button>
              <button class="btn btn--quiet btn--sm" type="button" data-action="unregister-periodic">Remove</button>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Tracking</h2>
              <p>Live GPS versus simulation</p>
            </div>
            <span class="chip chip--${state.settings.simEnabled ? 'ok' : 'muted'}">${state.settings.simEnabled ? 'Simulated' : state.settings.live ? 'Live GPS' : 'Idle'}</span>
          </div>
          <div class="setting">
            <div class="btn-grid">
              <button class="btn btn--accent btn--sm" type="button" data-action="start-live">${icon('locate', 15)} Start live tracking</button>
              <button class="btn btn--ghost btn--sm" type="button" data-action="stop-tracking">${icon('pause', 15)} Stop</button>
              <button class="btn btn--quiet btn--sm" type="button" data-action="open-simulate">${icon('flask', 15)} Simulator</button>
            </div>
            <div class="setting__head setting__head--spaced">
              ${switchRow('set-wakelock', 'Keep the screen awake while tracking', state.settings.wakeLock)}
            </div>
            <p class="hint">Wake Lock keeps the radar visible during a walk. Browsers still pause geolocation when the tab is backgrounded.</p>
          </div>
          ${state.geoError ? `<div class="callout callout--bad">${icon('alert', 16)}<span>${esc(state.geoError)}</span></div>` : ''}
          ${
            state.lastFix && state.lastFix.accuracy > state.settings.accuracyGate
              ? `<div class="callout callout--bad">${icon('alert', 16)}<span>Current fix accuracy is ±${Math.round(
                  state.lastFix.accuracy
                )} m, worse than the ${state.settings.accuracyGate} m gate. Geofence transitions are paused until the fix improves or the gate is raised.</span></div>`
              : ''
          }
        </section>

        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Data</h2>
              <p>Local-first, no accounts</p>
            </div>
            <span class="chip chip--muted">${state.places.length} places</span>
          </div>
          <div class="setting">
            <div class="btn-grid">
              <button class="btn btn--ghost btn--sm" type="button" data-action="export">${icon('download', 15)} Export backup</button>
              <button class="btn btn--ghost btn--sm" type="button" data-action="import">${icon('upload', 15)} Import places</button>
              <button class="btn btn--quiet btn--sm" type="button" data-action="samples">${icon('flask', 15)} Load samples</button>
            </div>
            <p class="hint">Backups include places and settings as JSON. Storage: <b>${esc(app.storageBackend())}</b>.</p>
            <div class="btn-grid">
              <button class="btn btn--danger btn--sm" type="button" data-action="clear-data">${icon('trash', 15)} Clear all data</button>
            </div>
            <p class="hint">Removing places also clears their alert history. This cannot be undone.</p>
          </div>
        </section>

        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Platform support</h2>
              <p>Detected in this context</p>
            </div>
            <span class="chip chip--muted">${support.standalone ? 'Installed' : 'Browser tab'}</span>
          </div>
          <div class="cap-list">
            ${CAP('Geolocation', support.geolocation ? 'ok' : 'bad')}
            ${CAP('Secure context (HTTPS)', support.secure ? 'ok' : 'bad')}
            ${CAP('Service worker', support.serviceWorker ? 'ok' : 'bad')}
            ${CAP('Notifications', support.notifications ? (state.permission === 'granted' ? 'ok' : 'partial') : 'bad', support.notifications ? state.permission : 'API hidden')}
            ${CAP('Periodic background sync', 'partial', 'Chromium only')}
            ${CAP('Wake Lock', support.wakeLock ? 'ok' : 'bad')}
            ${CAP('App badge', support.badge ? 'ok' : 'bad')}
            ${CAP('Web Share', support.share ? 'ok' : 'partial')}
          </div>
          <p class="hint">“Limited” means the API exists but needs an installed app, a secure context or a specific browser.</p>
        </section>

        <section class="panel panel--about">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>About Nearby</h2>
              <p>Version 1.0.0</p>
            </div>
          </div>
          <p class="about-copy">Nearby is a local-first PWA that turns a Google Maps saved list into geofence notifications. It uses the Haversine distance, a per-place hysteresis state machine and the service worker notification API. No analytics, no servers, no account.</p>
          <div class="about-links">
            <button class="link link--button" type="button" data-action="install-guide">${icon('download', 14)} Install instructions</button>
            <button class="link link--button" type="button" data-action="reset-settings">${icon('refresh', 14)} Reset settings to defaults</button>
          </div>
          <p class="hint">Import formats: Google Takeout JSON, Google My Maps KML/CSV, pasted Google Maps links and plain coordinate pairs.</p>
        </section>
      </div>
    </section>`;

  function switchRow(id, label, checked) {
    return `<label class="row-line" for="${id}">
      <span>${esc(label)}</span>
      <span class="switch switch--mini">
        <input id="${id}" type="checkbox" ${checked ? 'checked' : ''}>
        <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
      </span>
    </label>`;
  }

  const updatePeriodic = async () => {
    if (!root) return;
    const host = root.querySelector('[data-periodic]');
    if (!host) return;
    const status = await periodicSyncState();
    if (!status.supported) {
      host.innerHTML = `<span class="chip chip--bad">${icon('offline', 13)} Not supported</span>`;
    } else if (status.registered) {
      host.innerHTML = `<span class="chip chip--ok">${icon('check', 13)} Registered</span>`;
    } else {
      host.innerHTML = `<span class="chip chip--muted">Not registered</span>`;
    }
  };

  const setRadius = (value, render = false) => {
    const radius = Math.max(25, Math.min(50000, Math.round(Number(value) || 500)));
    app.updateSettings({ radius }, { render: false });
    if (root) {
      const output = root.querySelector('#radius-output');
      if (output) output.textContent = app.formatRadius(radius);
      const range = root.querySelector('#set-radius');
      if (range) {
        range.value = String(Math.min(5000, radius));
        range.style.setProperty('--fill', `${(((Math.min(5000, radius) - 25) / 4975) * 100).toFixed(1)}%`);
      }
      const number = root.querySelector('#set-radius-num');
      if (number && document.activeElement !== number) number.value = String(radius);
      root.querySelectorAll('[data-radius]').forEach((chip) => {
        chip.classList.toggle('is-active', Number(chip.dataset.radius) === radius);
      });
    }
    if (render) app.refresh();
  };

  return {
    html,
    mount(host) {
      root = host;

      host.addEventListener('click', async (event) => {
        const target = event.target.closest('[data-action], [data-radius]');
        if (!target) return;
        if (target.dataset.radius) {
          setRadius(target.dataset.radius, true);
          return;
        }
        const action = target.dataset.action;
        if (action === 'request') await app.requestNotifications();
        else if (action === 'test') await app.testAlert();
        else if (action === 'install-guide') app.openInstallSheet();
        else if (action === 'start-live') app.startLive();
        else if (action === 'stop-tracking') app.stopTracking();
        else if (action === 'open-simulate') location.hash = '#/simulate';
        else if (action === 'import') app.openImportSheet();
        else if (action === 'export') app.exportData();
        else if (action === 'samples') app.loadSamples();
        else if (action === 'register-periodic') {
          const result = await registerPeriodicSync();
          app.toast(
            result.ok ? 'Background check registered (best effort).' : result.reason,
            result.ok ? 'ok' : 'warn',
            5200
          );
          updatePeriodic();
        } else if (action === 'unregister-periodic') {
          const { unregisterPeriodicSync } = await import('../support.js');
          await unregisterPeriodicSync();
          app.toast('Background check removed.', 'ok');
          updatePeriodic();
        } else if (action === 'clear-data') {
          if (!target.classList.contains('is-armed')) {
            target.classList.add('is-armed');
            target.innerHTML = `${icon('alert', 15)} Tap again to erase everything`;
            setTimeout(() => {
              if (!target.isConnected) return;
              target.classList.remove('is-armed');
              target.innerHTML = `${icon('trash', 15)} Clear all data`;
            }, 4000);
            return;
          }
          await app.clearData();
          app.toast('All local data cleared.', 'ok');
        } else if (action === 'reset-settings') {
          const { SETTINGS_DEFAULTS } = await import('../store.js');
          app.disableSim();
          app.updateSettings({ ...SETTINGS_DEFAULTS }, { render: true });
          app.toast('Settings reset to defaults.', 'ok');
        }
      });

      host.addEventListener('input', (event) => {
        const id = event.target.id;
        if (id === 'set-radius') setRadius(event.target.value);
        else if (id === 'set-radius-num') setRadius(event.target.value);
        else if (id === 'set-rearm') {
          app.updateSettings({ rearmFactor: Number(event.target.value) }, { render: false });
          event.target.style.setProperty('--fill', `${((Number(event.target.value) - 1.1) / 1.4 * 100).toFixed(1)}%`);
          const output = host.querySelector('#rearm-output');
          if (output) output.textContent = `${Math.round(Number(event.target.value) * 100)}% of ring`;
        }
      });

      host.addEventListener('change', (event) => {
        const id = event.target.id;
        if (id === 'set-units') app.updateSettings({ units: event.target.value });
        else if (id === 'set-dwell') app.updateSettings({ dwellSec: Number(event.target.value) }, { render: false });
        else if (id === 'set-cooldown') app.updateSettings({ cooldownMin: Number(event.target.value) }, { render: false });
        else if (id === 'set-accuracy') app.updateSettings({ accuracyGate: Number(event.target.value) }, { render: false });
        else if (id === 'set-repeat') app.updateSettings({ repeatInside: event.target.checked }, { render: false });
        else if (id === 'set-quiet') app.updateSettings({ quietEnabled: event.target.checked });
        else if (id === 'set-quiet-from') app.updateSettings({ quietFrom: event.target.value }, { render: false });
        else if (id === 'set-quiet-to') app.updateSettings({ quietTo: event.target.value }, { render: false });
        else if (id === 'set-wakelock') {
          app.updateSettings({ wakeLock: event.target.checked }, { render: false });
          if (event.target.checked && state.settings.live) app.tracker.acquireWakeLock();
          else app.tracker.releaseWakeLock();
        }
      });

      updatePeriodic();
    },
    update() {}
  };
}
