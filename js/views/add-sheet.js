/* Add-a-place sheet. Accepts a name plus a Maps link or a coordinate pair. */

import { icon, esc } from '../lib.js';
import { formatLatLng } from '../geo.js';

export function addPlaceSheet(app) {
  const html = `
    <div class="sheet-form" id="add-place-root">
      <p class="sheet-intro">Paste a Google Maps place link, a <code>geo:</code> URI, or a <code>lat, lng</code> pair. The name is optional if the link contains one.</p>
      <form class="form" novalidate>
        <label class="field" for="add-name">
          <span class="field__label">Place name</span>
          <input id="add-name" name="name" type="text" autocomplete="off" placeholder="Blue Bottle Coffee">
        </label>
        <label class="field" for="add-coords">
          <span class="field__label">Coordinates or Maps link</span>
          <input id="add-coords" name="coords" type="text" inputmode="text" autocomplete="off" required placeholder="37.77658, -122.41448">
        </label>
        <p class="field__hint">Google Maps → share a place → copy link. Apple Maps links and short links with coordinates work too.</p>
        <div class="form__grid">
          <label class="field" for="add-radius">
            <span class="field__label">Alert ring override</span>
            <input id="add-radius" name="radius" type="number" min="25" max="50000" step="25" inputmode="numeric" placeholder="Global (${Math.round(app.state.settings.radius)} m)">
          </label>
          <label class="field" for="add-note">
            <span class="field__label">Note</span>
            <input id="add-note" name="note" type="text" autocomplete="off" placeholder="Why this place matters">
          </label>
        </div>
        <div class="form__error" id="add-error" hidden></div>
        <div class="form__actions">
          <button class="btn btn--ghost" type="button" data-action="cancel">Cancel</button>
          <button class="btn btn--accent" type="submit">${icon('plus', 16)} Add place</button>
        </div>
      </form>
      <div class="sheet-note">
        ${icon('info', 15)}
        <span>Saved places live only in this browser. Use Export in the Places view to keep a backup.</span>
      </div>
    </div>`;

  return {
    label: 'Add a place',
    html,
    mount(body) {
      const root = body.querySelector('#add-place-root');
      const form = root.querySelector('form');
      const error = root.querySelector('#add-error');
      const coordsInput = root.querySelector('#add-coords');
      const nameInput = root.querySelector('#add-name');

      const showError = (message) => {
        error.hidden = false;
        error.textContent = message;
        coordsInput.setAttribute('aria-invalid', 'true');
      };

      coordsInput.addEventListener('input', () => {
        error.hidden = true;
        coordsInput.removeAttribute('aria-invalid');
        const parsed = app.parsePlaceInput(coordsInput.value);
        if (parsed?.name && !nameInput.value.trim()) nameInput.placeholder = parsed.name;
      });

      root.querySelector('[data-action="cancel"]').addEventListener('click', () => app.closeSheet());

      form.addEventListener('submit', async (event) => {
        event.preventDefault();
        const parsed = app.parsePlaceInput(coordsInput.value);
        if (!parsed) {
          showError('Could not find coordinates. Paste a Maps link or something like “37.77658, -122.41448”.');
          coordsInput.focus();
          return;
        }
        const name = nameInput.value.trim() || parsed.name;
        const radiusValue = Number(root.querySelector('#add-radius').value);
        const added = await app.addPlaces(
          [
            {
              name: name || formatLatLng(parsed),
              lat: parsed.lat,
              lng: parsed.lng,
              note: root.querySelector('#add-note').value.trim(),
              radius: Number.isFinite(radiusValue) && radiusValue >= 25 ? radiusValue : null,
              source: 'manual'
            }
          ],
          { source: 'manual' }
        );
        if (added) app.closeSheet();
      });

      setTimeout(() => coordsInput.focus(), 120);
    }
  };
}
