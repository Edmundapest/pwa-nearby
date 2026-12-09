/* Simulator: precise coordinates, nudges, teleports and scripted walks. */

import { icon, esc } from '../lib.js';
import { formatLatLng, formatAge } from '../geo.js';

export function simulateView(app) {
  const { state } = app;
  let root = null;

  const step = () => Number(root?.querySelector('#sim-step')?.value || 100);

  const placeRows = () => {
    const entries = app.proximity(true);
    if (!entries.length) {
      return `<div class="empty empty--tight">
        <span class="empty__icon">${icon('pin', 20)}</span>
        <p class="empty__body">No places saved yet. Import a list or load samples to script a route.</p>
      </div>`;
    }
    return `<ul class="sim-list">
      ${entries
        .map(
          ({ place, distance }) => `
        <li class="sim-list__item">
          <span class="sim-list__mark">${icon(place.enabled === false ? 'pinOff' : 'pin', 15)}</span>
          <span class="sim-list__body">
            <b>${esc(place.name)}</b>
            <span>${distance == null ? formatLatLng(place) : app.formatDistance(distance)}</span>
          </span>
          <span class="sim-list__actions">
            <button class="btn btn--quiet btn--xs" type="button" data-action="teleport-place" data-id="${esc(place.id)}">Teleport</button>
            <button class="btn btn--quiet btn--xs" type="button" data-action="walk-place" data-id="${esc(place.id)}">Walk</button>
          </span>
        </li>`
        )
        .join('')}
    </ul>`;
  };

  const readouts = () => {
    const fix = state.lastFix;
    const walking = app.tracker.isWalking();
    return `
      <div class="sim-readouts">
        <div class="sim-readout"><span>Latitude</span><b data-sim-lat>${fix ? fix.lat.toFixed(6) : '—'}</b></div>
        <div class="sim-readout"><span>Longitude</span><b data-sim-lng>${fix ? fix.lng.toFixed(6) : '—'}</b></div>
        <div class="sim-readout"><span>Accuracy</span><b data-sim-acc>${fix ? `±${Math.round(fix.accuracy)} m` : '—'}</b></div>
        <div class="sim-readout"><span>Updated</span><b data-sim-age>${fix ? formatAge(fix.at, state.now) : '—'}</b></div>
      </div>
      <div class="sim-status" data-sim-status>
        ${
          walking
            ? `<span class="chip chip--action">${icon('walk', 13)} Walking…</span>
               <button class="btn btn--ghost btn--xs" type="button" data-action="stop-walk">${icon('pause', 13)} Stop walk</button>`
            : state.settings.simEnabled
              ? `<span class="chip chip--ok"><span class="chip__dot"></span>Simulation active</span>`
              : `<span class="chip chip--warn">Simulation off — real GPS preferred</span>`
        }
      </div>`;
  };

  const html = `
    <section class="view view--simulate">
      <header class="view__head">
        <div class="view__intro">
          <p class="eyebrow">${icon('flask', 14)} Location simulator</p>
          <h1>Test the ring <span class="serif">without leaving.</span></h1>
          <p class="lede">Move a virtual position around the map. The same geofence engine runs, so notifications, dwell timing and re-arming behave exactly as they would outdoors.</p>
        </div>
        <div class="view__head-actions">
          ${state.settings.simEnabled ? '<span class="chip chip--ok"><span class="chip__dot"></span>Simulated</span>' : '<span class="chip chip--muted">GPS mode</span>'}
        </div>
      </header>

      <div class="grid grid--two grid--sim">
        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Virtual position</h2>
              <p>Manual latitude, longitude and accuracy</p>
            </div>
            <label class="switch" for="sim-enabled">
              <input type="checkbox" id="sim-enabled" ${state.settings.simEnabled ? 'checked' : ''}>
              <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
              <span class="switch__label">Simulate</span>
            </label>
          </div>

          <div id="sim-readouts">${readouts()}</div>

          <form class="form" id="sim-form" novalidate>
            <div class="form__grid form__grid--three">
              <label class="field" for="sim-lat">
                <span class="field__label">Latitude</span>
                <input id="sim-lat" type="number" min="-90" max="90" step="0.000001" inputmode="decimal" value="${state.lastFix ? state.lastFix.lat.toFixed(6) : ''}" placeholder="37.774900">
              </label>
              <label class="field" for="sim-lng">
                <span class="field__label">Longitude</span>
                <input id="sim-lng" type="number" min="-180" max="180" step="0.000001" inputmode="decimal" value="${state.lastFix ? state.lastFix.lng.toFixed(6) : ''}" placeholder="-122.419400">
              </label>
              <label class="field" for="sim-accuracy">
                <span class="field__label">Accuracy (m)</span>
                <input id="sim-accuracy" type="number" min="1" max="5000" step="1" inputmode="numeric" value="${Math.round(state.lastFix?.accuracy || state.settings.simAccuracy || 8)}">
              </label>
            </div>
            <div class="form__actions form__actions--start">
              <button class="btn btn--accent btn--sm" type="submit">${icon('target', 15)} Apply position</button>
              <button class="btn btn--ghost btn--sm" type="button" data-action="use-real">${icon('locate', 15)} Use real GPS</button>
              <button class="btn btn--quiet btn--sm" type="button" data-action="default-position">${icon('compass', 15)} Default (SF)</button>
            </div>
          </form>

          <label class="field" for="sim-paste">
            <span class="field__label">Paste a Maps link or coordinates</span>
            <div class="input-row">
              <input id="sim-paste" type="text" autocomplete="off" placeholder="https://maps.app.goo.gl/… or 37.77658, -122.41448">
              <button class="btn btn--ghost btn--sm" type="button" data-action="apply-paste">Set</button>
            </div>
          </label>

          <div class="sim-nudge">
            <div class="sim-nudge__head">
              <h3>Nudge</h3>
              <label class="sr-only" for="sim-step">Nudge distance</label>
              <select id="sim-step" class="select">
                <option value="10">10 m</option>
                <option value="25">25 m</option>
                <option value="50">50 m</option>
                <option value="100" selected>100 m</option>
                <option value="250">250 m</option>
                <option value="500">500 m</option>
                <option value="1000">1 km</option>
                <option value="5000">5 km</option>
              </select>
            </div>
            <div class="nudge-pad" role="group" aria-label="Nudge simulated position">
              <button class="nudge-pad__btn" type="button" data-bearing="315" aria-label="Move north-west">NW</button>
              <button class="nudge-pad__btn" type="button" data-bearing="0" aria-label="Move north">N</button>
              <button class="nudge-pad__btn" type="button" data-bearing="45" aria-label="Move north-east">NE</button>
              <button class="nudge-pad__btn" type="button" data-bearing="270" aria-label="Move west">W</button>
              <button class="nudge-pad__btn nudge-pad__btn--center" type="button" data-action="step-to-nearest" aria-label="Jump onto the nearest place">
                ${icon('locate', 18)}
              </button>
              <button class="nudge-pad__btn" type="button" data-bearing="90" aria-label="Move east">E</button>
              <button class="nudge-pad__btn" type="button" data-bearing="225" aria-label="Move south-west">SW</button>
              <button class="nudge-pad__btn" type="button" data-bearing="180" aria-label="Move south">S</button>
              <button class="nudge-pad__btn" type="button" data-bearing="135" aria-label="Move south-east">SE</button>
            </div>
          </div>
        </section>

        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Scripted route</h2>
              <p>Teleport or walk to a saved place</p>
            </div>
          </div>
          <div id="sim-places">${placeRows()}</div>
          <div class="panel__foot">
            <button class="btn btn--ghost btn--sm" type="button" data-action="scatter">${icon('refresh', 15)} Random scatter (±300 m)</button>
          </div>
        </section>
      </div>

      <section class="panel">
        <div class="panel__head">
          <div class="panel__titles">
            <h2>How to verify an alert</h2>
            <p>The full loop, in about 30 seconds</p>
          </div>
        </div>
        <ol class="steps steps--tight">
          <li class="steps__item"><span class="steps__n">1</span><div><b>Allow notifications</b><p>Tap “Enable alerts” once. On iOS this only works from the installed Home Screen app.</p></div></li>
          <li class="steps__item"><span class="steps__n">2</span><div><b>Teleport outside the ring</b><p>Pick a place, teleport, then nudge away until the place shows “Outside”.</p></div></li>
          <li class="steps__item"><span class="steps__n">3</span><div><b>Walk in</b><p>Use “Walk” or nudge toward the place. After the dwell time (${state.settings.dwellSec}s) the alert fires.</p></div></li>
          <li class="steps__item"><span class="steps__n">4</span><div><b>Leave to re-arm</b><p>The ring re-arms once you pass ${Math.round(state.settings.rearmFactor * 100)}% of the radius, preventing repeat spam.</p></div></li>
        </ol>
        <div class="panel__foot">
          <a class="link" href="#/settings" data-link>Change radius, dwell and quiet hours ${icon('chevron', 14)}</a>
        </div>
      </section>
    </section>`;

  const patch = () => {
    if (!root) return;
    const fix = state.lastFix;
    const readoutHost = root.querySelector('#sim-readouts');
    if (readoutHost) readoutHost.innerHTML = readouts();

    const latInput = root.querySelector('#sim-lat');
    const lngInput = root.querySelector('#sim-lng');
    const accInput = root.querySelector('#sim-accuracy');
    if (fix && document.activeElement !== latInput && latInput) latInput.value = fix.lat.toFixed(6);
    if (fix && document.activeElement !== lngInput && lngInput) lngInput.value = fix.lng.toFixed(6);
    if (fix && document.activeElement !== accInput && accInput) accInput.value = Math.round(fix.accuracy);

    const placeHost = root.querySelector('#sim-places');
    if (placeHost) placeHost.innerHTML = placeRows();
  };

  return {
    html,
    mount(host) {
      root = host;

      host.addEventListener('click', async (event) => {
        const target = event.target.closest('[data-action], [data-bearing]');
        if (!target) return;

        if (target.dataset.bearing != null) {
          if (!state.settings.simEnabled && state.lastFix) {
            app.setSim(state.lastFix.lat, state.lastFix.lng, { accuracy: 8 });
          }
          if (!state.lastFix) {
            app.setSim(app.SAMPLE_CENTER.lat, app.SAMPLE_CENTER.lng);
          }
          app.nudgeBearing(Number(target.dataset.bearing), step());
          return;
        }

        const action = target.dataset.action;
        if (action === 'use-real') app.useRealLocation();
        else if (action === 'default-position') app.setSim(app.SAMPLE_CENTER.lat, app.SAMPLE_CENTER.lng);
        else if (action === 'step-to-nearest') {
          const nearest = app.nearest(app.proximity(true));
          if (!nearest) app.toast('No places to jump to.', 'warn');
          else app.setSim(nearest.place.lat, nearest.place.lng);
        } else if (action === 'apply-paste') {
          const value = root.querySelector('#sim-paste').value;
          const parsed = app.parsePlaceInput(value);
          if (!parsed) app.toast('No coordinates found in that text.', 'bad');
          else app.setSim(parsed.lat, parsed.lng);
        } else if (action === 'teleport-place') {
          const place = state.places.find((item) => item.id === target.dataset.id);
          if (place) app.setSim(place.lat, place.lng);
        } else if (action === 'walk-place') {
          const place = state.places.find((item) => item.id === target.dataset.id);
          if (place) app.walkToTarget(place, 1.4);
        } else if (action === 'stop-walk') {
          app.tracker.stopWalk();
          app.refresh();
        } else if (action === 'scatter') {
          const center = state.lastFix || app.SAMPLE_CENTER;
          const angle = Math.random() * Math.PI * 2;
          const distance = 40 + Math.random() * 260;
          app.setSim(
            center.lat + (Math.cos(angle) * distance) / 110574,
            center.lng + (Math.sin(angle) * distance) / (111320 * Math.cos((center.lat * Math.PI) / 180))
          );
        }
      });

      host.addEventListener('change', (event) => {
        if (event.target.id !== 'sim-enabled') return;
        if (event.target.checked) {
          const center = state.lastFix || app.SAMPLE_CENTER;
          app.setSim(center.lat, center.lng, { accuracy: 8 });
        } else {
          app.disableSim();
        }
      });

      host.querySelector('#sim-form').addEventListener('submit', (event) => {
        event.preventDefault();
        const lat = Number(host.querySelector('#sim-lat').value);
        const lng = Number(host.querySelector('#sim-lng').value);
        const accuracy = Number(host.querySelector('#sim-accuracy').value) || 8;
        app.setSim(lat, lng, { accuracy });
      });
    },
    update: patch
  };
}
