# Nearby — saved place alerts

**A PWA that pings you when you get close to a place you saved in Google Maps.**

Live: **https://edmundapest.github.io/pwa-nearby/**

Import your list, set an alert ring (500 m by default), and Nearby watches your position and fires a notification when you enter it. A built-in location simulator lets you test the whole thing from the sofa — change latitude/longitude, nudge in any direction, teleport to a place, or script a walk.

Built with the same conventions as [`pwa-demo`](https://github.com/Edmundapest/pwa-atlas): vanilla ES modules, no build step, relative URLs, an offline-first service worker and no runtime dependencies.

---

## What is in the box

- **Google Maps import** — Google Takeout `Saved Places.json`, Google My Maps KML and CSV (KMZ must be unzipped first) (including the `WKT` format), pasted Google Maps place links, `geo:` URIs and plain `lat, lng` pairs, plus manual add.
- **Automatic geofence alerts** — `watchPosition` while tracking is on, Haversine distance, dwell time, per-place cooldown, hysteresis re-arm and an accuracy gate. Alerts are delivered through the service worker with a per-place tag.
- **Configurable ring** — global radius from 25 m to 50 km, plus a per-place override, metric or imperial units.
- **Calm by default** — one alert per visit, a 30-minute cooldown, a re-arm threshold at 130% of the ring, and optional quiet hours.
- **Location simulator** — edit latitude, longitude and accuracy, nudge N/NE/E/… at 10 m–5 km, tap the radar to teleport, jump to a place, or animate a walk/drive toward it.
- **Local-first storage** — IndexedDB (localStorage fallback), export/import JSON backups, no accounts and no tracking.
- **Offline shell** — versioned precache, network-first navigation, stale-while-revalidate assets, update notice.
- **Honest background story** — the UI and docs say what browsers can and cannot do (see below) instead of pretending.

## Run locally

```bash
npm install        # only needed for icons and the optional smoke test
npm run serve      # http://localhost:4174
npm test           # pure unit tests for geo, geofence and import parsing
npm run icons      # regenerate PNG icons from the SVG marks
npm run smoke      # Playwright smoke test (requires Chrome + the local server)
```

Geolocation and service workers require **HTTPS or localhost**.

## Getting your Google Maps list in

A static web app cannot read a Google Maps account: list pages are cross-origin, require a signed-in session, and render client-side. Nearby supports the export paths that do work:

1. **Google Takeout (recommended)**
   - takeout.google.com → deselect all → tick **Maps (your places)** → export → unzip.
   - Import `Maps (your places)/Saved Places.json`.
2. **Google My Maps**
   - mymaps.google.com → add your saved places to a map → menu → **Export to KML** (or layer menu → **Export to CSV**).
   - Import the `.kml` or `.csv`. KMZ is a zip: unzip it first.
3. **Paste links**
   - Google Maps → a place → Share → Copy link. Links containing `!3d…!4d…` or `/@lat,lng` carry coordinates.
   - One per line; names are read from the URL.
4. **Advanced / beta**
   - If you run a CORS proxy, the import sheet accepts a URL template containing `{url}` (for example `https://r.jina.ai/{url}`) and will parse whatever JSON/KML/HTML comes back. This is opt-in and off by default.

Imports are de-duplicated by coordinates. Re-importing an updated export only adds new places; it does not overwrite per-place settings.

## How the alert engine works

For every enabled place:

```
distance = haversine(position, place)
ring     = place.radius ?? settings.radius        // default 500 m
```

- **Enter** → an alert is queued once the fix has been inside the ring for `dwellSec` (default 8 s) and the fix accuracy is better than `accuracyGate` (default 120 m).
- **Cooldown** → the same place cannot alert again for `cooldownMin` (default 30 min).
- **Re-arm** → after alerting, the place stays disarmed until you move beyond `max(ring × 1.3, ring + 40 m)`. This stops GPS jitter from spamming you.
- **Repeat while inside** (optional) → reminds you after each cooldown while you stay inside.
- **Quiet hours** → optional window (default 22:00–07:00) that suppresses delivery without consuming the alert; if you are still inside when quiet hours end, it fires then.
- **Accuracy gate** → fixes worse than the gate cannot open or close a fence.

State is persisted to IndexedDB so the radar, the feed and the service worker agree across reloads.

## Background reality

Web apps cannot poll GPS in the background. Nearby is explicit about it:

| Situation | What happens |
| --- | --- |
| App open, live tracking on | Continuous `watchPosition`, alerts fire in the foreground and via the service worker. |
| App backgrounded / locked | Browsers throttle or stop geolocation. No new fixes, no alerts until you return. |
| Installed PWA on Chromium | **Periodic Background Sync** (best effort) re-checks your **last known real-GPS fix** at browser-chosen intervals (15 min minimum). Nearby tries to register it when notifications are granted; there is also a manual button in Settings. It never uses a simulated position. |
| iOS | No Periodic Background Sync. Alerts require the app to be open; notifications require adding to the Home Screen. |
| Server push | Not included — that needs a backend with a push subscription and a location feed. |

The app ships a wake lock while tracking so the screen (and the radar) stays alive during a walk.

## Simulator

- **Simulate** switch, or `Start simulation` from the radar empty state.
- Type an exact latitude/longitude/accuracy, or paste a Maps link or coordinate pair.
- Nudge pad: 8 directions × step size (10 m to 5 km), with a centre button that jumps onto the nearest place.
- **Teleport**, **Walk (1.4 m/s)** or **Drive (12 m/s)** to any saved place.
- Tap the radar to teleport anywhere inside three rings.
- Use **Random scatter** to move ±300 m and watch the ring re-arm.
- The simulator runs the exact same geofence code as live GPS.

Everything is persisted: reloading restores the simulated position and its fence state.

## Privacy

- Places, settings, positions and alerts stay in this browser's IndexedDB/localStorage.
- No analytics, no third-party scripts, no network requests except the app shell and the optional proxy import you explicitly trigger.
- Map links open Google Maps or Apple Maps in a new tab only when you tap them.

## Project layout

```
index.html                app shell, CSP, manifest links
manifest.webmanifest      installability, icons, shortcuts
sw.js                     offline shell + notification/periodic-sync handlers
css/main.css              dark instrument-panel design, light mode
js/app.js                 state, router, geofence evaluation, sheets
js/geo.js                 geodesy, coordinate parsing, formatting
js/geofence.js            pure fence state machine (dwell, cooldown, re-arm)
js/importer.js            Takeout JSON / KML / CSV / link parsers
js/store.js               IndexedDB with localStorage fallback
js/tracker.js             GPS watch, simulation, nudges, scripted walks
js/notify.js              permission, service-worker notifications, badge
js/support.js             runtime capability detection
js/samples.js             sample places for a cold start
js/views/*.js             radar, places, simulator, settings and sheets
scripts/serve.mjs         local preview server
scripts/generate-icons.mjs
test/*.test.mjs           node --test unit suites
```

## Deploy

The app is entirely static and uses relative URLs, so it works at a domain root or under a subpath.

### GitHub Pages

```bash
gh repo create <user>/pwa-nearby --public --source=. --remote=origin --push
gh api --method POST repos/<user>/pwa-nearby/pages \
  -f 'source[branch]=main' -f 'source[path]=/'
```

`.nojekyll` keeps the tree untouched. Bump `VERSION` in `sw.js` with any shell change so clients pick up the new cache.

## Tests

`npm test` runs 35 test cases with Node's built-in runner: great-circle maths, coordinate parsing for Google/Apple links, all import formats, de-duplication, malformed input, dwell, cooldown, hysteresis, quiet hours, accuracy gating and fence pruning.

`npm run smoke` (needs `playwright-core` and Chrome) loads the app, exercises sample places, alerts, import, add, delete, deep links and the offline shell.
