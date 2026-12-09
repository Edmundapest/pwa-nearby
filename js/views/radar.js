/* Proximity radar: canvas plot, nearby list, alert feed. */

import { icon, esc, stat } from '../lib.js';
import { formatAge, toLocal, compassPoint } from '../geo.js';
import { SAMPLE_CENTER } from '../samples.js';

const TRUNCATE = (value, max = 18) =>
  value.length > max ? `${value.slice(0, max - 1)}…` : value;

function palette() {
  const styles = getComputedStyle(document.documentElement);
  const read = (name, fallback) => styles.getPropertyValue(name).trim() || fallback;
  return {
    bg: read('--bg', '#07080a'),
    surface: read('--surface', '#0c0e12'),
    line: read('--line', 'rgba(255,255,255,.08)'),
    lineStrong: read('--line-strong', 'rgba(255,255,255,.16)'),
    text: read('--text', '#f4f5f2'),
    muted: read('--muted', '#8b919b'),
    accent: read('--accent', '#d8ff4f'),
    accentSoft: read('--accent-soft', 'rgba(216,255,79,.11)'),
    info: read('--info', '#67f5de'),
    bad: read('--bad', '#ff7a8a'),
    warn: read('--warn', '#ffc24b')
  };
}

export function radarView(app) {
  const { state } = app;
  let canvas = null;
  let root = null;
  let raf = null;
  let resizeObserver = null;
  let themeObserver = null;
  let colors = null;

  const needsFix = () => !state.lastFix;

  const centerPoint = () => {
    if (state.lastFix) return state.lastFix;
    const first = state.places[0];
    if (first) return { lat: first.lat, lng: first.lng };
    return SAMPLE_CENTER;
  };

  const modeChip = () => {
    const mode = state.trackingMode;
    const label = mode === 'live' ? 'Live GPS' : mode === 'sim' ? 'Simulated location' : mode === 'walking' ? 'Walking' : 'Tracking off';
    return `<span class="chip chip--${mode}">${
      mode === 'live' || mode === 'sim' || mode === 'walking' ? '<span class="chip__dot"></span>' : ''
    }${esc(label)}</span>`;
  };

  const notificationChip = () => {
    const permission = app.state.permission;
    if (permission === 'granted') return `<span class="chip chip--ok">${icon('bell', 13)} Alerts on</span>`;
    if (permission === 'denied') return `<span class="chip chip--bad">${icon('bellOff', 13)} Alerts blocked</span>`;
    if (permission === 'unsupported') return `<span class="chip chip--warn">${icon('bellOff', 13)} No notifications</span>`;
    return `<button class="chip chip--action" type="button" data-action="request-notifications">${icon('bell', 13)} Enable alerts</button>`;
  };

  const actionButtons = () => {
    const mode = state.trackingMode;
    if (mode === 'live' || mode === 'walking' && state.lastFix?.source === 'gps') {
      return `
        <button class="btn btn--ghost btn--sm" type="button" data-action="stop-tracking">${icon('pause', 15)} Stop tracking</button>
        <button class="btn btn--ghost btn--sm" type="button" data-action="open-simulate">${icon('flask', 15)} Simulate</button>`;
    }
    if (state.lastFix?.source === 'sim') {
      return `
        <button class="btn btn--ghost btn--sm" type="button" data-action="open-simulate">${icon('flask', 15)} Open simulator</button>
        <button class="btn btn--accent btn--sm" type="button" data-action="use-real">${icon('locate', 15)} Use real GPS</button>`;
    }
    return `
      <button class="btn btn--accent btn--sm" type="button" data-action="start-live">${icon('locate', 15)} Start live tracking</button>
      <button class="btn btn--ghost btn--sm" type="button" data-action="open-simulate">${icon('flask', 15)} Simulate location</button>`;
  };

  const nearRow = (entry) => {
    const { place, distance, direction, inside, radius } = entry;
    const distanceLabel = distance == null ? '—' : app.formatDistance(distance);
    const directionLabel = direction == null ? '' : compassPoint(direction);
    return `
      <li class="near ${inside ? 'near--inside' : ''}">
        <button class="near__btn" type="button" data-action="open-place" data-id="${esc(place.id)}">
          <span class="near__mark" aria-hidden="true">${icon(inside ? 'target' : 'pin', 16)}</span>
          <span class="near__body">
            <span class="near__name">${esc(place.name)}</span>
            <span class="near__meta">${inside ? 'Inside' : 'Outside'} ${app.formatRadius(radius)} ring${place.address ? ` · ${esc(place.address)}` : ''}</span>
          </span>
          <span class="near__right">
            <b class="near__distance">${esc(distanceLabel)}</b>
            <span class="near__bearing" aria-label="${esc(directionLabel)}">
              ${direction == null ? '' : `<span style="transform:rotate(${Math.round(direction)}deg)">${icon('arrowUp', 13)}</span>`}
            </span>
          </span>
        </button>
      </li>`;
  };

  const nearList = () => {
    const entries = app.proximity(false);
    if (!state.places.length) {
      return `
        <div class="empty empty--tight">
          <span class="empty__icon">${icon('pin', 22)}</span>
          <h3 class="empty__title">No saved places yet</h3>
          <p class="empty__body">Import a Google Maps list, paste a place link, or load sample places.</p>
          <div class="empty__actions">
            <button class="btn btn--accent btn--sm" type="button" data-action="import">${icon('upload', 15)} Import places</button>
            <button class="btn btn--ghost btn--sm" type="button" data-action="samples">${icon('flask', 15)} Load samples</button>
          </div>
        </div>`;
    }
    if (!state.lastFix) {
      return `
        <div class="empty empty--tight">
          <span class="empty__icon">${icon('locate', 22)}</span>
          <h3 class="empty__title">Waiting for a location</h3>
          <p class="empty__body">Start live tracking, or simulate a position to try the alert ring indoors.</p>
          <div class="empty__actions">
            <button class="btn btn--accent btn--sm" type="button" data-action="start-live">${icon('locate', 15)} Start tracking</button>
            <button class="btn btn--ghost btn--sm" type="button" data-action="open-simulate">${icon('flask', 15)} Simulate</button>
          </div>
        </div>`;
    }
    if (!entries.length) {
      return `
        <div class="empty empty--tight">
          <span class="empty__icon">${icon('bellOff', 22)}</span>
          <h3 class="empty__title">All places are paused</h3>
          <p class="empty__body">Re-enable a place to include it in the alert ring.</p>
          <div class="empty__actions">
            <a class="btn btn--ghost btn--sm" href="#/places" data-link>${icon('list', 15)} Manage places</a>
          </div>
        </div>`;
    }
    return `<ul class="near-list">${entries.map(nearRow).join('')}</ul>`;
  };

  const eventFeed = () => {
    const events = state.events.filter((event) => event.type === 'alert').slice(0, 6);
    if (!events.length) {
      return `
        <div class="feed__empty">
          ${icon('bell', 18)}
          <p>No alerts yet. Move inside a saved place’s ring to trigger one.</p>
        </div>`;
    }
    return `<ul class="feed">
      ${events
        .map(
          (event) => `
        <li class="feed__item">
          <span class="feed__dot feed__dot--${event.kind === 'reminder' ? 'reminder' : 'enter'}"></span>
          <span class="feed__body">
            <b>${esc(event.name || 'Saved place')}</b>
            <span>${event.kind === 'reminder' ? 'Still nearby' : 'Entered ring'} · ${app.formatDistance(event.distance)} · ${app.formatRadius(event.radius)} ring</span>
          </span>
          <time>${formatAge(event.at, state.now)}</time>
        </li>`
        )
        .join('')}
    </ul>`;
  };

  const readouts = () => {
    const fix = state.lastFix;
    const nearest = app.nearest(app.proximity(false));
    return `
      ${stat('Latitude', fix ? fix.lat.toFixed(5) : '—', 'stat--mono')}
      ${stat('Longitude', fix ? fix.lng.toFixed(5) : '—', 'stat--mono')}
      ${stat('Accuracy', fix ? `±${Math.round(fix.accuracy)} m` : '—')}
      ${stat('Nearest', nearest && nearest.distance != null ? app.formatDistance(nearest.distance) : '—')}
      ${stat('Fix age', fix ? formatAge(fix.at, state.now) : '—')}
      ${stat('Source', fix ? (fix.source === 'sim' ? 'Simulated' : 'GPS') : '—')}
    `;
  };

  const overlay = () => {
    if (!needsFix()) return '';
    return `
      <div class="radar__overlay">
        <span class="radar__overlay-icon">${icon('locate', 24)}</span>
        <p><b>No position yet</b><span>Start tracking or open the simulator.</span></p>
      </div>`;
  };

  const html = `
    <section class="view view--radar">
      <header class="view__head">
        <div class="view__intro">
          <p class="eyebrow">${icon('radar', 14)} Proximity radar</p>
          <h1>Know when you’re <span class="serif">close.</span></h1>
          <p class="lede">Nearby watches your position and alerts you when you come within the ring around any place you saved in Google Maps.</p>
        </div>
        <div class="view__head-actions">
          ${notificationChip()}
          ${modeChip()}
        </div>
      </header>

      <div class="radar-grid">
        <section class="panel panel--radar">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Live radar</h2>
              <p>${state.settings.radius} m default ring · ${state.places.length} saved</p>
            </div>
            <span class="panel__badge" title="Places currently inside their ring">
              ${icon('target', 14)} <b data-inside-count>${app.insideCount()}</b> inside
            </span>
          </div>

          <div class="radar" id="radar-stage">
            <canvas id="radar-canvas" role="img" aria-label="Radar showing saved places relative to your position"></canvas>
            <div class="radar__north" aria-hidden="true">N</div>
            <div class="radar__scale" aria-hidden="true"><span></span>${app.formatRadius(state.settings.radius)}</div>
            ${overlay()}
          </div>

          <div class="readouts" id="radar-readouts">${readouts()}</div>

          <div class="radar__actions" id="radar-actions">
            ${actionButtons()}
            <button class="btn btn--quiet btn--sm" type="button" data-action="test-alert">${icon('bell', 15)} Test alert</button>
          </div>
          <p class="hint">
            ${state.settings.simEnabled
              ? 'Simulation is on — tap the radar to teleport, or use the simulator tab for precise control.'
              : state.trackingMode === 'live'
                ? 'Live tracking is on. Keep Nearby open while you move — mobile browsers pause GPS when the app is backgrounded.'
                : 'Live GPS needs HTTPS and location permission. Tap the radar while simulating to teleport.'}
          </p>
        </section>

        <section class="panel panel--nearby">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Nearby</h2>
              <p>Sorted by distance</p>
            </div>
            <button class="icon-btn" type="button" data-action="import" aria-label="Import places" title="Import places">${icon('upload', 18)}</button>
          </div>
          <div id="near-list">${nearList()}</div>
          <div class="panel__foot">
            <a class="link" href="#/places" data-link>Manage saved places ${icon('chevron', 14)}</a>
          </div>
        </section>
      </div>

      <div class="grid grid--two">
        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>Alert feed</h2>
              <p>This session and earlier</p>
            </div>
            <button class="icon-btn" type="button" data-action="clear-events" aria-label="Clear alert feed" title="Clear alert feed">${icon('trash', 17)}</button>
          </div>
          <div id="event-feed">${eventFeed()}</div>
        </section>

        <section class="panel">
          <div class="panel__head">
            <div class="panel__titles">
              <h2>How it works</h2>
              <p>Three steps</p>
            </div>
          </div>
          <ol class="steps">
            <li class="steps__item">
              <span class="steps__n">1</span>
              <div><b>Bring your saved places</b><p>Export your Google Maps list (Takeout or My Maps) and import it here. Links and coordinates work too.</p></div>
            </li>
            <li class="steps__item">
              <span class="steps__n">2</span>
              <div><b>Set the alert ring</b><p>Default is ${app.formatRadius(state.settings.radius)}. Change it per place or globally in settings.</p></div>
            </li>
            <li class="steps__item">
              <span class="steps__n">3</span>
              <div><b>Keep Nearby open while you move</b><p>Web apps cannot poll GPS in the background. Turn on live tracking, keep the screen awake, and use simulated mode to test.</p></div>
            </li>
          </ol>
          <div class="panel__foot">
            <a class="link" href="#/settings" data-link>Alert settings ${icon('chevron', 14)}</a>
          </div>
        </section>
      </div>
    </section>`;

  function draw(now = performance.now()) {
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const width = Math.round(rect.width);
    const height = Math.round(rect.height);
    if (!width || !height) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }
    const g = canvas.getContext('2d');
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);

    colors = colors || palette();
    const cx = width / 2;
    const cy = height / 2;
    const ring = state.settings.radius;
    const maxMeters = ring * 3;
    const pad = 24;
    const mpp = (Math.min(width, height) / 2 - pad) / maxMeters;
    const fix = centerPoint();

    // Soft radial wash.
    const wash = g.createRadialGradient(cx, cy, 0, cx, cy, Math.min(width, height) / 2);
    wash.addColorStop(0, colors.surface);
    wash.addColorStop(1, colors.bg);
    g.fillStyle = wash;
    g.fillRect(0, 0, width, height);

    // Rings.
    g.lineWidth = 1;
    for (let i = 1; i <= 3; i += 1) {
      const r = ring * i * mpp;
      g.beginPath();
      g.arc(cx, cy, r, 0, Math.PI * 2);
      g.strokeStyle = i === 1 ? colors.accent : colors.line;
      g.globalAlpha = i === 1 ? 0.9 : 0.55;
      g.setLineDash(i === 1 ? [] : [3, 6]);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;

      g.fillStyle = colors.muted;
      g.font = '500 9px ui-monospace, SFMono-Regular, Menlo, monospace';
      g.textAlign = 'left';
      g.fillText(app.formatRadius(ring * i), cx + 6, cy - r - 6);
    }

    // Threshold fill.
    g.beginPath();
    g.arc(cx, cy, ring * mpp, 0, Math.PI * 2);
    g.fillStyle = colors.accentSoft;
    g.fill();

    // Crosshair.
    g.strokeStyle = colors.line;
    g.globalAlpha = 0.7;
    g.beginPath();
    g.moveTo(cx - 10, cy);
    g.lineTo(cx + 10, cy);
    g.moveTo(cx, cy - 10);
    g.lineTo(cx, cy + 10);
    g.stroke();
    g.globalAlpha = 1;

    // Accuracy halo.
    if (state.lastFix) {
      const accuracyRadius = Math.max(5, state.lastFix.accuracy * mpp);
      g.beginPath();
      g.arc(cx, cy, accuracyRadius, 0, Math.PI * 2);
      g.fillStyle = colors.info;
      g.globalAlpha = 0.1;
      g.fill();
      g.globalAlpha = 0.4;
      g.strokeStyle = colors.info;
      g.setLineDash([2, 4]);
      g.stroke();
      g.setLineDash([]);
      g.globalAlpha = 1;
    }

    // Places.
    const entries = app.proximity(false);
    const insideIds = new Set(entries.filter((entry) => entry.inside).map((entry) => entry.place.id));
    for (const entry of entries) {
      const local = toLocal(fix, entry.place);
      const distance = Math.hypot(local.east, local.north);
      let x = cx + local.east * mpp;
      let y = cy - local.north * mpp;
      const edge = Math.min(width, height) / 2 - 10;
      const offset = Math.hypot(x - cx, y - cy);
      const clamped = offset > edge;
      if (clamped && offset > 0) {
        x = cx + ((x - cx) / offset) * edge;
        y = cy + ((y - cy) / offset) * edge;
      }

      const inside = insideIds.has(entry.place.id);
      g.beginPath();
      g.arc(x, y, inside ? 6.5 : 5, 0, Math.PI * 2);
      g.fillStyle = inside ? colors.accent : colors.info;
      g.globalAlpha = clamped ? 0.55 : 1;
      g.fill();
      g.globalAlpha = 1;
      g.lineWidth = 2;
      g.strokeStyle = colors.bg;
      g.stroke();

      if (clamped) {
        // A small tick pointing outward marks off-radar places.
        const angle = Math.atan2(y - cy, x - cx);
        g.beginPath();
        g.moveTo(x + Math.cos(angle) * 10, y + Math.sin(angle) * 10);
        g.lineTo(x + Math.cos(angle) * 14, y + Math.sin(angle) * 14);
        g.strokeStyle = colors.info;
        g.globalAlpha = 0.5;
        g.stroke();
        g.globalAlpha = 1;
      }

      if (inside || distance <= maxMeters * 0.85) {
        g.font = '600 10px -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif';
        g.textAlign = 'center';
        g.fillStyle = inside ? colors.text : colors.muted;
        g.fillText(TRUNCATE(entry.place.name, clamped ? 12 : 18), x, y - 12);
      }
    }

    // You.
    if (state.lastFix) {
      const pulse = (now % 2400) / 2400;
      g.beginPath();
      g.arc(cx, cy, 6 + pulse * 16, 0, Math.PI * 2);
      g.strokeStyle = colors.accent;
      g.globalAlpha = Math.max(0, 0.55 * (1 - pulse));
      g.lineWidth = 2;
      g.stroke();
      g.globalAlpha = 1;

      g.beginPath();
      g.arc(cx, cy, 5.5, 0, Math.PI * 2);
      g.fillStyle = colors.accent;
      g.fill();
      g.strokeStyle = colors.bg;
      g.lineWidth = 2;
      g.stroke();
    }
  }

  let lastPaintTime = 0;
  function paint(now) {
    // ~12 fps is plenty for the pulse and keeps the phone cool.
    if (document.visibilityState === 'visible' && now - lastPaintTime > 80) {
      lastPaintTime = now;
      draw(now);
    }
    raf = requestAnimationFrame(paint);
  }

  function update() {
    if (!root) return;
    const insideCount = root.querySelector('[data-inside-count]');
    if (insideCount) insideCount.textContent = String(app.insideCount());

    const readoutHost = root.querySelector('#radar-readouts');
    if (readoutHost) readoutHost.innerHTML = readouts();

    const near = root.querySelector('#near-list');
    if (near) near.innerHTML = nearList();

    const actions = root.querySelector('#radar-actions');
    if (actions) actions.innerHTML = `${actionButtons()}<button class="btn btn--quiet btn--sm" type="button" data-action="test-alert">${icon('bell', 15)} Test alert</button>`;

    const feed = root.querySelector('#event-feed');
    if (feed) feed.innerHTML = eventFeed();

    const stage = root.querySelector('#radar-stage');
    if (stage) {
      let overlayNode = stage.querySelector('.radar__overlay');
      if (needsFix() && !overlayNode) stage.insertAdjacentHTML('beforeend', overlay());
      if (!needsFix() && overlayNode) overlayNode.remove();
    }

    const chips = root.querySelector('.view__head-actions');
    if (chips) chips.innerHTML = `${notificationChip()}${modeChip()}`;

    draw();
  }

  return {
    html,
    mount(host) {
      root = host;
      canvas = host.querySelector('#radar-canvas');
      if (canvas) {
        resizeObserver = new ResizeObserver(() => draw());
        resizeObserver.observe(canvas);
        themeObserver = new MutationObserver(() => {
          colors = null;
          draw();
        });
        themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
        raf = requestAnimationFrame(paint);
      }

      const onClick = (event) => {
        const target = event.target.closest('[data-action]');
        if (!target) return;
        const action = target.dataset.action;
        if (action === 'start-live') app.startLive();
        else if (action === 'stop-tracking') app.stopTracking();
        else if (action === 'use-real') app.useRealLocation();
        else if (action === 'open-simulate') {
          if (location.hash === '#/simulate') app.refresh();
          else location.hash = '#/simulate';
        } else if (action === 'open-place') app.openPlaceSheet(target.dataset.id);
        else if (action === 'import') app.openImportSheet();
        else if (action === 'samples') app.loadSamples();
        else if (action === 'test-alert') app.testAlert();
        else if (action === 'request-notifications') app.requestNotifications();
        else if (action === 'clear-events') {
          import('../store.js').then(async ({ clearEvents, loadEvents }) => {
            await clearEvents();
            app.state.events = await loadEvents();
            update();
          });
        }
      };
      host.addEventListener('click', onClick);

      const stage = host.querySelector('#radar-stage');
      const onPointer = (event) => {
        if (!state.settings.simEnabled) {
          if (!state.lastFix) return;
          app.toast('Enable simulation in the Simulator tab to tap the radar.', 'warn', 3800);
          return;
        }
        if (!canvas) return;
        const rect = canvas.getBoundingClientRect();
        const x = event.clientX - rect.left;
        const y = event.clientY - rect.top;
        const center = centerPoint();
        const ring = state.settings.radius;
        const maxMeters = ring * 3;
        const mpp = (Math.min(rect.width, rect.height) / 2 - 24) / maxMeters;
        const east = (x - rect.width / 2) / mpp;
        const north = (rect.height / 2 - y) / mpp;
        const lat = center.lat + north / 110574;
        const lng = center.lng + east / (111320 * Math.cos((center.lat * Math.PI) / 180));
        app.setSim(lat, lng);
        app.toast(`Simulated position set · ${lat.toFixed(5)}, ${lng.toFixed(5)}`, 'ok', 2600);
      };
      stage?.addEventListener('click', onPointer);

      return () => {
        host.removeEventListener('click', onClick);
        stage?.removeEventListener('click', onPointer);
        if (raf) cancelAnimationFrame(raf);
        raf = null;
        resizeObserver?.disconnect();
        themeObserver?.disconnect();
      };
    },
    update
  };
}
