/* Import sheet: paste, drop a file, or fetch a shared list through a proxy. */

import { icon, esc } from '../lib.js';
import { parseImport, fetchListViaProxy, FORMAT_LABELS } from '../importer.js';

const HELP_STEPS = `
  <details class="details">
    <summary>${icon('download', 15)} Export from Google Takeout <span>(most reliable)</span></summary>
    <ol class="details__steps">
      <li>Open <b>takeout.google.com</b> and deselect everything, then tick <b>Maps (your places)</b>.</li>
      <li>Export, download the archive and unzip it.</li>
      <li>Find <code>Maps (your places)/Saved Places.json</code> and drop it below.</li>
    </ol>
  </details>
  <details class="details">
    <summary>${icon('globe', 15)} Export from Google My Maps <span>(KML / CSV)</span></summary>
    <ol class="details__steps">
      <li>Open <b>mymaps.google.com</b> and add your saved list to a map.</li>
      <li>Use the map menu → <b>Export to KML/KMZ</b>, or the layer menu → <b>Export to CSV</b>.</li>
      <li>Drop the <b>.kml</b> or <b>.csv</b> file below. KMZ is a zip — unzip it first.</li>
    </ol>
  </details>
  <details class="details">
    <summary>${icon('pin', 15)} Paste links instead</summary>
    <ol class="details__steps">
      <li>In Google Maps, open a saved place → Share → Copy link.</li>
      <li>Paste one link per line. Place links contain <code>!3d…!4d…</code> or <code>/@lat,lng</code>.</li>
      <li>You can also paste <code>Name, 37.77658, -122.41448</code> or bare coordinate pairs.</li>
    </ol>
  </details>`;

export function importSheet(app, { result = null, label = '' } = {}) {
  let parsed = result;
  let sourceLabel = label;
  let busy = false;

  const previewMarkup = () => {
    if (!parsed) {
      return `
        <div class="preview preview--empty">
          ${icon('list', 20)}
          <p>Nothing read yet. Paste a list, choose a file, or try the sample places.</p>
        </div>`;
    }
    const places = parsed.places || [];
    const warnings = parsed.warnings || [];
    return `
      <div class="preview">
        <div class="preview__head">
          <span class="chip chip--${places.length ? 'ok' : 'warn'}">${icon(places.length ? 'check' : 'alert', 13)} ${places.length} place${places.length === 1 ? '' : 's'} ready</span>
          <span class="chip chip--muted">${esc(FORMAT_LABELS[parsed.format] || parsed.format || 'unknown')}</span>
          ${parsed.settings ? '<span class="chip chip--info">includes alert settings</span>' : ''}
          ${sourceLabel ? `<span class="chip chip--muted">${esc(sourceLabel)}</span>` : ''}
        </div>
        ${warnings.length ? `<ul class="warnings">${warnings.map((warning) => `<li>${icon('alert', 14)}<span>${esc(warning)}</span></li>`).join('')}</ul>` : ''}
        ${
          places.length
            ? `<ul class="preview__list">
                ${places
                  .slice(0, 8)
                  .map(
                    (place) => `<li><span class="preview__name">${esc(place.name)}</span><span class="preview__coords">${place.lat.toFixed(5)}, ${place.lng.toFixed(5)}</span></li>`
                  )
                  .join('')}
              </ul>
              ${places.length > 8 ? `<p class="hint">and ${places.length - 8} more…</p>` : ''}`
            : ''
        }
      </div>`;
  };

  const html = `
    <div class="sheet-import" id="import-root">
      <p class="sheet-intro">Bring your Google Maps saved places in as JSON, KML, CSV or pasted links. Nothing leaves this device.</p>

      <label class="field" for="import-text">
        <span class="field__label">Paste places</span>
        <textarea id="import-text" rows="5" placeholder="https://www.google.com/maps/place/Blue+Bottle/@37.7766,-122.4147,17z&#10;Dolores Park, 37.759636, -122.427003&#10;37.79555, -122.393517"></textarea>
      </label>
      <div class="form__actions form__actions--start">
        <button class="btn btn--ghost btn--sm" type="button" data-action="parse-text">${icon('search', 15)} Read pasted text</button>
        <button class="btn btn--quiet btn--sm" type="button" data-action="samples">${icon('flask', 15)} Use sample places</button>
      </div>

      <div class="dropzone" id="dropzone">
        <input id="import-file" type="file" accept=".json,.geojson,.kml,.csv,.tsv,.txt,application/json,text/csv" hidden>
        <span class="dropzone__icon">${icon('upload', 20)}</span>
        <p><b>Drop a file</b> or <button class="link link--button" type="button" data-action="pick-file">browse</button></p>
        <span class="dropzone__hint">Saved Places.json · My Maps KML · CSV</span>
      </div>

      <details class="details details--proxy">
        <summary>${icon('globe', 15)} Fetch a shared list through a proxy <span>(beta)</span></summary>
        <p class="details__body">Google Maps list links are cross-origin and require a signed-in session, so a static app cannot read them directly. If you run a CORS proxy, give a URL template containing <code>{url}</code>.</p>
        <label class="field" for="proxy-url">
          <span class="field__label">Shared list URL</span>
          <input id="proxy-url" type="url" autocomplete="off" placeholder="https://www.google.com/maps/placelists/list/…">
        </label>
        <label class="field" for="proxy-template">
          <span class="field__label">Proxy URL template</span>
          <input id="proxy-template" type="url" autocomplete="off" placeholder="https://r.jina.ai/{url}">
        </label>
        <div class="form__actions form__actions--start">
          <button class="btn btn--ghost btn--sm" type="button" data-action="fetch">${icon('refresh', 15)} Fetch through proxy</button>
        </div>
      </details>

      <div id="import-preview">${previewMarkup()}</div>

      ${HELP_STEPS}

      <div class="form__error" id="import-error" hidden></div>

      <div class="form__actions form__actions--sticky">
        <button class="btn btn--ghost" type="button" data-action="cancel">Cancel</button>
        <button class="btn btn--accent" type="button" data-action="commit" ${parsed?.places?.length ? '' : 'disabled'}>
          ${icon('plus', 16)} <span data-commit-label>${parsed?.places?.length ? `Add ${parsed.places.length} place${parsed.places.length === 1 ? '' : 's'}` : 'Add places'}</span>
        </button>
      </div>
    </div>`;

  return {
    label: 'Import places',
    html,
    mount(body) {
      const root = body.querySelector('#import-root');
      const error = root.querySelector('#import-error');
      const previewHost = root.querySelector('#import-preview');
      const commitButton = root.querySelector('[data-action="commit"]');
      const commitLabel = root.querySelector('[data-commit-label]');
      const fileInput = root.querySelector('#import-file');

      const showError = (message) => {
        error.hidden = false;
        error.textContent = message;
      };
      const clearError = () => {
        error.hidden = true;
        error.textContent = '';
      };
      const renderPreview = () => {
        previewHost.innerHTML = previewMarkup();
        const count = parsed?.places?.length || 0;
        if (commitButton) {
          commitButton.disabled = !count;
          commitLabel.textContent = count ? `Add ${count} place${count === 1 ? '' : 's'}` : 'Add places';
        }
      };

      const readText = (text, labelText) => {
        clearError();
        parsed = parseImport(text);
        sourceLabel = labelText;
        renderPreview();
      };

      const readFile = async (file) => {
        clearError();
        if (!file) return;
        if (/\.kmz$/i.test(file.name) || /zip/i.test(file.type)) {
          parsed = {
            format: 'kml',
            places: [],
            warnings: ['KMZ is a zip archive. Unzip it and import the .kml file instead.']
          };
          sourceLabel = file.name;
          renderPreview();
          return;
        }
        try {
          const text = await file.text();
          readText(text, file.name);
        } catch (exception) {
          parsed = { format: 'text', places: [], warnings: [] };
          renderPreview();
          showError(`Could not read that file: ${exception.message}`);
        }
      };

      root.addEventListener('click', async (event) => {
        const target = event.target.closest('[data-action]');
        if (!target) return;
        const action = target.dataset.action;
        if (action === 'cancel') app.closeSheet();
        else if (action === 'pick-file') fileInput.click();
        else if (action === 'parse-text') {
          const text = root.querySelector('#import-text').value;
          if (!text.trim()) {
            showError('Paste at least one place link or coordinate pair first.');
            return;
          }
          readText(text, 'Pasted text');
        } else if (action === 'samples') {
          app.closeSheet();
          app.loadSamples();
        } else if (action === 'fetch') {
          if (busy) return;
          const listUrl = root.querySelector('#proxy-url').value.trim();
          const template = root.querySelector('#proxy-template').value.trim();
          if (!listUrl) {
            showError('Add the shared list URL first.');
            return;
          }
          busy = true;
          clearError();
          target.disabled = true;
          target.innerHTML = `${icon('refresh', 15)} Fetching…`;
          try {
            const bodyText = await fetchListViaProxy(listUrl, template);
            readText(bodyText, 'Proxy fetch');
          } catch (exception) {
            showError(`Proxy fetch failed: ${exception.message}`);
          } finally {
            busy = false;
            target.disabled = false;
            target.innerHTML = `${icon('refresh', 15)} Fetch through proxy`;
          }
        } else if (action === 'commit') {
          if (!parsed?.places?.length) return;
          const settings = parsed.settings;
          if (settings) {
            const patch = {};
            ['radius', 'units', 'dwellSec', 'cooldownMin', 'accuracyGate', 'rearmFactor', 'repeatInside', 'quietEnabled', 'quietFrom', 'quietTo', 'wakeLock'].forEach((key) => {
              if (settings[key] !== undefined) patch[key] = settings[key];
            });
            if (patch.radius) patch.radius = Math.max(25, Math.min(50000, Number(patch.radius)));
            app.updateSettings(patch, { render: false });
          }
          const count = await app.addPlaces(parsed.places, { source: 'import' });
          if (count) app.closeSheet();
        }
      });

      fileInput.addEventListener('change', () => {
        const file = fileInput.files?.[0];
        readFile(file);
      });

      const zone = root.querySelector('#dropzone');
      zone.addEventListener('dragover', (event) => {
        event.preventDefault();
        zone.classList.add('is-over');
      });
      zone.addEventListener('dragleave', () => zone.classList.remove('is-over'));
      zone.addEventListener('drop', (event) => {
        event.preventDefault();
        zone.classList.remove('is-over');
        const file = event.dataTransfer?.files?.[0];
        readFile(file);
      });
    }
  };
}
