/* Saved places: search, import, add, toggle and inspect. */

import { icon, esc, emptyState } from '../lib.js';
import { formatLatLng } from '../geo.js';
import { addPlaceSheet } from './add-sheet.js';

export function placesView(app) {
  const { state } = app;
  let root = null;

  const matches = (entry) => {
    const query = (state.search || '').trim().toLowerCase();
    if (!query) return true;
    const { place } = entry;
    return `${place.name} ${place.address || ''} ${place.note || ''}`.toLowerCase().includes(query);
  };

  const sorted = (includeDisabled = true) => {
    const entries = app.proximity(includeDisabled).filter(matches);
    if (!state.lastFix) {
      return entries.slice().sort((a, b) => a.place.name.localeCompare(b.place.name));
    }
    return entries;
  };

  const row = (entry) => {
    const { place, distance, inside, radius } = entry;
    const paused = place.enabled === false;
    const meta = place.address || formatLatLng(place);
    return `
      <li class="place ${paused ? 'is-paused' : ''} ${inside ? 'is-inside' : ''}">
        <button class="place__open" type="button" data-action="open-place" data-id="${esc(place.id)}">
          <span class="place__mark" aria-hidden="true">${icon(inside ? 'target' : 'pin', 17)}</span>
          <span class="place__body">
            <span class="place__name">${esc(place.name)}</span>
            <span class="place__meta">${esc(meta)}</span>
            <span class="place__chips">
              <span class="chip chip--tiny">${distance == null ? 'no fix' : app.formatDistance(distance)}</span>
              ${inside ? '<span class="chip chip--tiny chip--ok">Inside ring</span>' : ''}
              ${place.radius ? `<span class="chip chip--tiny chip--info">${app.formatRadius(radius)} ring</span>` : ''}
              ${paused ? '<span class="chip chip--tiny chip--muted">paused</span>' : ''}
              ${place.source === 'sample' ? '<span class="chip chip--tiny chip--muted">sample</span>' : ''}
            </span>
          </span>
        </button>
        <label class="switch switch--mini" title="${paused ? 'Enable alerts for this place' : 'Pause alerts for this place'}">
          <input type="checkbox" data-toggle-place="${esc(place.id)}" ${paused ? '' : 'checked'} aria-label="Alerts for ${esc(place.name)}">
          <span class="switch__track" aria-hidden="true"><span class="switch__thumb"></span></span>
        </label>
        <button class="icon-btn place__chevron" type="button" data-action="open-place" data-id="${esc(place.id)}" aria-label="Open ${esc(place.name)}">
          ${icon('chevron', 17)}
        </button>
      </li>`;
  };

  const list = () => {
    if (!state.places.length) {
      return emptyState({
        iconName: 'pin',
        title: 'No saved places yet',
        body: 'Import your Google Maps list, paste a place link, or start with a handful of San Francisco samples.',
        action: `
          <button class="btn btn--accent btn--sm" type="button" data-action="import">${icon('upload', 15)} Import list</button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="add">${icon('plus', 15)} Add a place</button>
          <button class="btn btn--quiet btn--sm" type="button" data-action="samples">${icon('flask', 15)} Load samples</button>`
      });
    }
    const entries = sorted();
    if (!entries.length) {
      return emptyState({
        iconName: 'search',
        title: 'No matches',
        body: `Nothing matches “${esc(state.search)}”.`,
        action: `<button class="btn btn--ghost btn--sm" type="button" data-action="clear-search">Clear search</button>`
      });
    }
    return `<ul class="place-list">${entries.map(row).join('')}</ul>`;
  };

  const html = `
    <section class="view view--places">
      <header class="view__head">
        <div class="view__intro">
          <p class="eyebrow">${icon('pin', 14)} Saved places</p>
          <h1>Your lists, <span class="serif">on device.</span></h1>
          <p class="lede">Everything is stored locally. Import a new export whenever you add places in Google Maps.</p>
        </div>
        <div class="view__head-actions">
          <button class="btn btn--accent btn--sm" type="button" data-action="import">${icon('upload', 15)} Import</button>
          <button class="btn btn--ghost btn--sm" type="button" data-action="add">${icon('plus', 15)} Add place</button>
        </div>
      </header>

      <section class="panel">
        <div class="toolbar">
          <label class="search" for="place-search">
            ${icon('search', 16)}
            <input id="place-search" type="search" placeholder="Search saved places" autocomplete="off" value="${esc(state.search || '')}">
          </label>
          <div class="toolbar__stats">
            <span class="chip">${state.places.length} saved</span>
            <span class="chip chip--ok">${state.places.filter((place) => place.enabled !== false).length} alerting</span>
            <span class="chip chip--info">${app.insideCount()} inside</span>
          </div>
          <div class="toolbar__actions">
            <button class="icon-btn" type="button" data-action="export" title="Export places" aria-label="Export places">${icon('download', 17)}</button>
            <button class="icon-btn" type="button" data-action="samples" title="Load sample places" aria-label="Load sample places">${icon('flask', 17)}</button>
          </div>
        </div>
        <div id="place-list">${list()}</div>
      </section>

      <section class="panel panel--tips">
        <div class="panel__head">
          <div class="panel__titles">
            <h2>Keeping the list fresh</h2>
            <p>Google Maps does not offer a live API to a static web app</p>
          </div>
        </div>
        <div class="tips">
          <div class="tip">
            <span class="tip__icon">${icon('download', 17)}</span>
            <div><b>Google Takeout</b><p>Export “Maps (your places)” and drop <code>Saved Places.json</code> here.</p></div>
          </div>
          <div class="tip">
            <span class="tip__icon">${icon('globe', 17)}</span>
            <div><b>Google My Maps</b><p>Open your list in My Maps, export KML or CSV, then import the file.</p></div>
          </div>
          <div class="tip">
            <span class="tip__icon">${icon('pin', 17)}</span>
            <div><b>Quick paste</b><p>Paste one Google Maps place link per line — coordinates and names are read from the link.</p></div>
          </div>
        </div>
        <div class="panel__foot">
          <button class="link link--button" type="button" data-action="import">Open the import guide ${icon('chevron', 14)}</button>
        </div>
      </section>
    </section>`;

  return {
    html,
    mount(host) {
      root = host;
      host.addEventListener('click', (event) => {
        const target = event.target.closest('[data-action]');
        if (!target) return;
        const action = target.dataset.action;
        if (action === 'import') app.openImportSheet();
        else if (action === 'add') app.openSheet(addPlaceSheet(app));
        else if (action === 'open-place') app.openPlaceSheet(target.dataset.id);
        else if (action === 'samples') app.loadSamples();
        else if (action === 'export') app.exportData();
        else if (action === 'clear-search') {
          state.search = '';
          const input = host.querySelector('#place-search');
          if (input) input.value = '';
          update();
        }
      });

      host.addEventListener('input', (event) => {
        if (event.target.id !== 'place-search') return;
        state.search = event.target.value;
        update();
      });

      host.addEventListener('change', (event) => {
        const input = event.target.closest('[data-toggle-place]');
        if (!input) return;
        app.updatePlace(input.dataset.togglePlace, { enabled: input.checked });
      });
    },
    update() {
      if (!root) return;
      const host = root.querySelector('#place-list');
      if (host) host.innerHTML = list();
      const stats = root.querySelector('.toolbar__stats');
      if (stats) {
        stats.innerHTML = `
          <span class="chip">${state.places.length} saved</span>
          <span class="chip chip--ok">${state.places.filter((place) => place.enabled !== false).length} alerting</span>
          <span class="chip chip--info">${app.insideCount()} inside</span>`;
      }
    }
  };
}
