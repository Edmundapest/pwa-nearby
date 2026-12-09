/* Place detail sheet: distance, test actions, radius override and removal. */

import { icon, esc } from '../lib.js';
import { compassPoint, formatAge, formatClock } from '../geo.js';

export function placeSheet(app, place, entry) {
  const rootId = `place-sheet-${place.id}`;
  const fence = app.state.fences[place.id] || null;
  const distance = entry?.distance ?? null;
  const direction = entry?.direction ?? null;
  const radius = entry?.radius ?? app.radiusFor(place);
  const globalRadius = app.state.settings.radius;
  const units = app.state.settings.units;
  const inside = !!fence?.inside;

  const barWidth = distance == null ? 0 : Math.min(100, (distance / (radius * 2)) * 100);
  const distanceLabel = distance == null ? 'No fix' : app.formatDistance(distance);
  const stateChip = inside
    ? `<span class="chip chip--ok" data-live-state>${icon('target', 13)} Inside ${app.formatRadius(radius)} ring</span>`
    : `<span class="chip chip--muted" data-live-state>${icon('pin', 13)} Outside ${app.formatRadius(radius)} ring</span>`;

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${place.lat},${place.lng}`;
  const appleUrl = `https://maps.apple.com/?ll=${place.lat},${place.lng}&q=${encodeURIComponent(place.name)}`;

  const html = `
    <div class="sheet-place" id="${rootId}" data-place-id="${esc(place.id)}">
      <header class="sheet-place__hero">
        <span class="sheet-place__mark ${inside ? 'is-inside' : ''}" aria-hidden="true">${icon(inside ? 'target' : 'pin', 22)}</span>
        <div class="sheet-place__titles">
          <h2>${esc(place.name)}</h2>
          <p>${esc(place.address || `${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}`)}</p>
          <div class="chips">${stateChip}</div>
        </div>
      </header>

      <div class="bigmeter">
        <div class="bigmeter__top">
          <span class="bigmeter__value" data-live-distance>${esc(distanceLabel)}</span>
          <span class="bigmeter__label">from your position · ring <b>${app.formatRadius(radius)}</b>${place.radius ? ' (custom)' : ''}</span>
        </div>
        <div class="bigmeter__track" aria-hidden="true">
          <span class="bigmeter__fill ${inside ? 'is-inside' : ''}" data-live-bar style="width:${barWidth.toFixed(1)}%"></span>
          <span class="bigmeter__ring" style="left:50%"></span>
        </div>
        ${direction == null ? '' : `<p class="bigmeter__dir">${icon('compass', 13)} ${compassPoint(direction)} · ${Math.round(direction)}° from you</p>`}
      </div>

      <div class="btn-grid">
        <button class="btn btn--ghost btn--sm" type="button" data-action="teleport">${icon('locate', 15)} Teleport here</button>
        <button class="btn btn--ghost btn--sm" type="button" data-action="walk">${icon('walk', 15)} Walk here</button>
        <button class="btn btn--ghost btn--sm" type="button" data-action="drive">${icon('car', 15)} Drive here</button>
      </div>

      <div class="btn-grid">
        <a class="btn btn--quiet btn--sm" href="${mapsUrl}" target="_blank" rel="noopener noreferrer">${icon('external', 15)} Google Maps</a>
        <a class="btn btn--quiet btn--sm" href="${appleUrl}" target="_blank" rel="noopener noreferrer">${icon('external', 15)} Apple Maps</a>
        <button class="btn btn--quiet btn--sm" type="button" data-action="copy">${icon('copy', 15)} Copy coords</button>
      </div>

      <div class="kv-grid">
        <div class="kv"><span>Latitude</span><b>${place.lat.toFixed(6)}</b></div>
        <div class="kv"><span>Longitude</span><b>${place.lng.toFixed(6)}</b></div>
        <div class="kv"><span>Default ring</span><b>${app.formatRadius(globalRadius)}</b></div>
        <div class="kv"><span>Last alert</span><b>${fence?.lastNotifiedAt ? `${formatAge(fence.lastNotifiedAt, Date.now())} · ${formatClock(fence.lastNotifiedAt)}` : 'never'}</b></div>
        <div class="kv"><span>Added</span><b>${place.createdAt ? new Date(place.createdAt).toLocaleDateString() : '—'}</b></div>
        <div class="kv"><span>Source</span><b>${esc(place.source || 'manual')}</b></div>
      </div>

      ${place.note ? `<div class="sheet-quote">${icon('info', 15)}<p>${esc(place.note)}</p></div>` : ''}

      <section class="sheet-section">
        <h3>Alert behaviour</h3>
        <label class="row-line" for="place-enabled">
          <span>Alert when I am nearby</span>
          <span class="switch switch--mini">
            <input id="place-enabled" type="checkbox" data-place-enabled ${place.enabled === false ? '' : 'checked'}>
            <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
          </span>
        </label>
        <label class="field" for="place-radius">
          <span class="field__label">Custom alert ring</span>
          <div class="input-row">
            <input id="place-radius" type="number" min="25" max="50000" step="25" inputmode="numeric" value="${place.radius || ''}" placeholder="Global (${Math.round(globalRadius)} m)">
            <span class="input-row__suffix">metres</span>
            <button class="btn btn--ghost btn--sm" type="button" data-action="save-radius">Save</button>
          </div>
        </label>
        ${place.radius ? `<button class="link link--button" type="button" data-action="reset-radius">Reset to global ring (${app.formatRadius(globalRadius)})</button>` : ''}
      </section>

      <section class="sheet-section">
        <h3>Notifications</h3>
        <p class="hint">Alerts are delivered through the service worker. On iOS, Nearby must be added to the Home Screen and notifications allowed.</p>
        <div class="btn-grid">
          <button class="btn btn--ghost btn--sm" type="button" data-action="notify">${icon('bell', 15)} Allow notifications</button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="test">${icon('bell', 15)} Send test alert</button>
        </div>
      </section>

      <div class="sheet-danger">
        <button class="btn btn--danger btn--sm" type="button" data-action="delete">${icon('trash', 15)} Remove this place</button>
      </div>
    </div>`;

  return {
    label: 'Saved place',
    html,
    mount(body) {
      const root = body.querySelector(`#${rootId}`);
      if (!root) return;
      let deleteArmed = false;
      let disarmTimer = null;
      const deleteButton = root.querySelector('[data-action="delete"]');
      const originalDelete = deleteButton.innerHTML;

      const fresh = () => app.state.places.find((item) => item.id === place.id) || place;
      const reopen = () => app.openPlaceSheet(place.id);

      const disarm = () => {
        deleteArmed = false;
        clearTimeout(disarmTimer);
        deleteButton.innerHTML = originalDelete;
        deleteButton.classList.remove('is-armed');
      };

      root.addEventListener('click', async (event) => {
        const target = event.target.closest('[data-action]');
        if (!target) return;
        const action = target.dataset.action;
        if (action === 'teleport') {
          app.setSim(place.lat, place.lng, { accuracy: 8 });
          app.closeSheet();
          app.toast(`Simulated at ${place.name}`, 'ok');
        } else if (action === 'walk' || action === 'drive') {
          const speed = action === 'walk' ? 1.4 : 12;
          app.closeSheet();
          location.hash = '#/radar';
          app.walkToTarget(fresh(), speed);
        } else if (action === 'copy') {
          const ok = await app.copyText(`${place.lat}, ${place.lng}`);
          app.toast(ok ? 'Coordinates copied.' : 'Clipboard is unavailable.', ok ? 'ok' : 'warn');
        } else if (action === 'save-radius') {
          const value = Number(root.querySelector('#place-radius').value);
          if (!Number.isFinite(value) || value < 25) {
            app.toast('Use a ring of at least 25 m, or clear the field for the global ring.', 'warn');
            return;
          }
          await app.updatePlace(place.id, { radius: value });
          reopen();
          app.toast(`Alert ring set to ${app.formatRadius(value)}`, 'ok');
        } else if (action === 'reset-radius') {
          await app.updatePlace(place.id, { radius: null });
          reopen();
        } else if (action === 'notify') {
          await app.requestNotifications();
        } else if (action === 'test') {
          await app.testAlert();
        } else if (action === 'delete') {
          if (!deleteArmed) {
            deleteArmed = true;
            deleteButton.classList.add('is-armed');
            deleteButton.innerHTML = `${icon('alert', 15)} Tap again to remove`;
            disarmTimer = setTimeout(disarm, 4000);
            return;
          }
          clearTimeout(disarmTimer);
          await app.removePlaceById(place.id);
          app.closeSheet();
        }
      });

      root.querySelector('[data-place-enabled]').addEventListener('change', async (event) => {
        await app.updatePlace(place.id, { enabled: event.target.checked });
        reopen();
      });
    },
    update(body) {
      const root = body.querySelector(`#${rootId}`);
      if (!root) return;
      const latest = app.proximity(true).find((item) => item.place.id === place.id);
      if (!latest) return;
      const distanceNode = root.querySelector('[data-live-distance]');
      if (distanceNode) distanceNode.textContent = latest.distance == null ? 'No fix' : app.formatDistance(latest.distance);
      const bar = root.querySelector('[data-live-bar]');
      if (bar) {
        bar.style.width = `${latest.distance == null ? 0 : Math.min(100, (latest.distance / (latest.radius * 2)) * 100).toFixed(1)}%`;
        bar.classList.toggle('is-inside', latest.inside);
      }
      const stateNode = root.querySelector('[data-live-state]');
      if (stateNode) {
        stateNode.className = latest.inside ? 'chip chip--ok' : 'chip chip--muted';
        stateNode.innerHTML = latest.inside
          ? `${icon('target', 13)} Inside ${app.formatRadius(latest.radius)} ring`
          : `${icon('pin', 13)} Outside ${app.formatRadius(latest.radius)} ring`;
      }
    }
  };
}
