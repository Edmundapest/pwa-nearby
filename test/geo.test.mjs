import test from 'node:test';
import assert from 'node:assert/strict';

import {
  haversine, bearing, destination, toLocal, fromLocal, normalizeLng,
  parseCoords, parsePlaceInput, nameFromUrl, formatDistance, isCoord
} from '../js/geo.js';

const SF = { lat: 37.7749, lng: -122.4194 };
const FERRY = { lat: 37.79555, lng: -122.393517 };

test('haversine matches a known great-circle distance', () => {
  // One degree of longitude at the equator is ~111.19 km.
  const d = haversine({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
  assert.ok(Math.abs(d - 111195) < 60, `got ${d}`);
  const sfToFerry = haversine(SF, FERRY);
  assert.ok(sfToFerry > 3000 && sfToFerry < 3600, `got ${sfToFerry}`);
});

test('bearing points in sensible compass directions', () => {
  const north = bearing({ lat: 0, lng: 0 }, { lat: 1, lng: 0 });
  const east = bearing({ lat: 0, lng: 0 }, { lat: 0, lng: 1 });
  assert.ok(Math.abs(north) < 0.5);
  assert.ok(Math.abs(east - 90) < 0.5);
});

test('destination and haversine round-trip', () => {
  const target = destination(SF, 42, 500);
  const distance = haversine(SF, target);
  assert.ok(Math.abs(distance - 500) < 1, `got ${distance}`);
  assert.ok(Math.abs(bearing(SF, target) - 42) < 0.8);
});

test('local projection round-trips within a kilometre', () => {
  const point = { lat: SF.lat + 0.004, lng: SF.lng - 0.003 };
  const local = toLocal(SF, point);
  const back = fromLocal(SF, local);
  assert.ok(Math.abs(back.lat - point.lat) < 1e-6);
  assert.ok(Math.abs(back.lng - point.lng) < 1e-6);
  assert.ok(local.east < 0 && local.north > 0);
});

test('normalizeLng wraps around the antimeridian', () => {
  assert.ok(Math.abs(normalizeLng(190) + 170) < 1e-9);
  assert.ok(Math.abs(normalizeLng(-190) - 170) < 1e-9);
  assert.equal(normalizeLng(-122.4194), -122.4194);
});

test('parseCoords reads Google Maps link shapes', () => {
  const pin = parseCoords('https://www.google.com/maps/place/Blue+Bottle/@37.7766,-122.4147,17z/data=!4m6!3m5!1s0x0:0x0!8m2!3d37.776612!4d-122.41453');
  assert.ok(pin.lat > 37.77 && pin.lat < 37.78);
  assert.ok(pin.lng < -122.41 && pin.lng > -122.42);

  const viewport = parseCoords('https://www.google.com/maps/@37.7766,-122.4147,17z');
  assert.deepEqual(viewport, { lat: 37.7766, lng: -122.4147 });

  const query = parseCoords('https://www.google.com/maps/search/?api=1&query=37.79555,-122.393517');
  assert.equal(query.lat, 37.79555);
  assert.equal(query.lng, -122.393517);

  const hash = parseCoords('https://example.com/#map=17/37.759636/-122.427003');
  assert.equal(hash.lat, 37.759636);

  const geo = parseCoords('geo:48.8584,2.2945?z=17');
  assert.equal(geo.lat, 48.8584);

  assert.deepEqual(parseCoords('not a place'), null);
  assert.deepEqual(parseCoords(''), null);
  assert.deepEqual(parseCoords('999, 999'), null);
});

test('parseCoords tolerates lng,lat ordering', () => {
  const parsed = parseCoords('-122.4194, 37.7749');
  assert.equal(parsed.lat, 37.7749);
  assert.equal(parsed.lng, -122.4194);
});

test('nameFromUrl decodes place names', () => {
  assert.equal(nameFromUrl('https://www.google.com/maps/place/Blue+Bottle+Coffee/@37.7,-122.4,17z'), 'Blue Bottle Coffee');
  assert.equal(nameFromUrl('https://www.google.com/maps/place/Dolores%20Park/@37.7,-122.4'), 'Dolores Park');
  assert.equal(nameFromUrl('https://maps.app.goo.gl/abc123'), '');
});

test('parsePlaceInput handles names before and after coordinates', () => {
  const after = parsePlaceInput('Dolores Park, 37.759636, -122.427003');
  assert.equal(after.name, 'Dolores Park');
  assert.equal(after.lat, 37.759636);

  const before = parsePlaceInput('37.759636, -122.427003 Mission Dolores');
  assert.equal(before.name, 'Mission Dolores');

  const link = parsePlaceInput('https://www.google.com/maps/place/Coit+Tower/@37.802389,-122.405806,17z');
  assert.equal(link.name, 'Coit Tower');
  assert.ok(isCoord(link.lat, link.lng));

  assert.equal(parsePlaceInput('just words'), null);
});

test('formatDistance respects units', () => {
  assert.equal(formatDistance(320), '320 m');
  assert.equal(formatDistance(1500), '1.5 km');
  assert.equal(formatDistance(1450, 'imperial'), '0.9 mi');
  assert.equal(formatDistance(120, 'imperial'), '394 ft');
  assert.equal(formatDistance(NaN), '—');
});
