import test from 'node:test';
import assert from 'node:assert/strict';

import { evaluateFences, effectiveRadius, isQuietHours, rearmDistance } from '../js/geofence.js';

const SETTINGS = {
  radius: 500,
  units: 'metric',
  dwellSec: 0,
  cooldownMin: 30,
  accuracyGate: 120,
  rearmFactor: 1.3,
  repeatInside: false,
  quietEnabled: false,
  quietFrom: '22:00',
  quietTo: '07:00'
};

const PLACE = { id: 'p1', name: 'Blue Bottle', lat: 37.7766, lng: -122.4147, enabled: true, radius: null };
const AT = { lat: 37.7766, lng: -122.4147, accuracy: 10 };
const NEAR = { lat: 37.7766, lng: -122.4147 + 0.0015, accuracy: 10 }; // ~132 m east
const FAR = { lat: 37.7766, lng: -122.4147 + 0.03, accuracy: 10 }; // ~2.6 km east

const run = (fix, fences = {}, settings = SETTINGS, now = 1_000_000) =>
  evaluateFences({ places: [PLACE], fences, fix, settings, now });

test('effectiveRadius prefers a valid per-place override', () => {
  assert.equal(effectiveRadius(PLACE, SETTINGS), 500);
  assert.equal(effectiveRadius({ ...PLACE, radius: 150 }, SETTINGS), 150);
  assert.equal(effectiveRadius({ ...PLACE, radius: 5 }, SETTINGS), 500);
});

test('alerts on entering the ring', () => {
  const first = run(NEAR);
  assert.equal(first.alerts.length, 1);
  assert.equal(first.alerts[0].place.id, 'p1');
  assert.equal(first.alerts[0].kind, 'enter');
  assert.equal(first.fences.p1.inside, true);
  assert.equal(first.fences.p1.armed, false);
});

test('does not alert twice while staying inside', () => {
  const first = run(NEAR);
  const second = run(NEAR, first.fences, SETTINGS, 1_000_500);
  assert.equal(second.alerts.length, 0);
  assert.equal(second.fences.p1.inside, true);
});

test('respects dwell time before firing', () => {
  const settings = { ...SETTINGS, dwellSec: 8 };
  const enter = run(NEAR, {}, settings, 1_000_000);
  assert.equal(enter.alerts.length, 0);
  assert.equal(enter.fences.p1.inside, true);
  const later = run(NEAR, enter.fences, settings, 1_000_000 + 8100);
  assert.equal(later.alerts.length, 1);
});

test('hysteresis re-arms only after leaving the expanded ring', () => {
  const settings = { ...SETTINGS, cooldownMin: 0 };
  const first = run(NEAR, {}, settings);
  const justOutside = { lat: 37.7766, lng: -122.4147 + 0.0055, accuracy: 10 }; // ~485 m, still inside radius? ~485m
  const outside = run(justOutside, first.fences, settings, 1_000_100);
  // 485 m is still inside 500 m, so no state change.
  assert.equal(outside.alerts.length, 0);
  assert.equal(outside.fences.p1.inside, true);

  const beyond = { lat: 37.7766, lng: -122.4147 + 0.006, accuracy: 10 }; // ~528 m
  const left = run(beyond, first.fences, settings, 1_000_200);
  assert.equal(left.fences.p1.inside, false);
  assert.equal(left.fences.p1.armed, false, 'must exceed the 650 m re-arm distance first');
  assert.ok(beyond.lng > -122.4147);

  const farther = { lat: 37.7766, lng: -122.4147 + 0.009, accuracy: 10 };
  const rearmed = run(farther, left.fences, settings, 1_000_300);
  assert.equal(rearmed.fences.p1.armed, true);

  const back = run(NEAR, rearmed.fences, settings, 1_000_400);
  assert.equal(back.alerts.length, 1, 're-entry after re-arming alerts again');
});

test('cooldown prevents rapid re-alerts after leaving and returning', () => {
  const first = run(NEAR, {}, SETTINGS, 1_000_000);
  const away = run(FAR, first.fences, SETTINGS, 1_000_100);
  const rearmed = evaluateFences({
    places: [PLACE],
    fences: away.fences,
    fix: FAR,
    settings: SETTINGS,
    now: 1_000_200
  });
  const back = run(NEAR, rearmed.fences, SETTINGS, 1_000_300);
  assert.equal(back.alerts.length, 0, 'still within the 30 minute cooldown');

  const muchLater = run(NEAR, rearmed.fences, SETTINGS, 1_000_000 + 31 * 60 * 1000);
  assert.equal(muchLater.alerts.length, 1);
});

test('poor accuracy freezes fence transitions', () => {
  const blurry = { ...NEAR, accuracy: 500 };
  const result = run(blurry);
  assert.equal(result.alerts.length, 0);
  assert.equal(result.fences.p1.inside, false);
  assert.equal(result.fences.p1.armed, true);
});

test('disabled places are ignored', () => {
  const result = evaluateFences({
    places: [{ ...PLACE, enabled: false }],
    fences: {},
    fix: NEAR,
    settings: SETTINGS,
    now: 1_000_000
  });
  assert.equal(result.alerts.length, 0);
  assert.deepEqual(result.fences, {});
});

test('quiet hours suppress alerts without consuming them', () => {
  const result = evaluateFences({
    places: [PLACE],
    fences: {},
    fix: NEAR,
    settings: SETTINGS,
    now: 1_000_000,
    suppress: true
  });
  assert.equal(result.alerts.length, 0);
  assert.equal(result.fences.p1.lastNotifiedAt, null);
  assert.equal(result.fences.p1.inside, true);
});

test('reminders while inside honour the cooldown', () => {
  const settings = { ...SETTINGS, repeatInside: true, cooldownMin: 10 };
  const first = run(NEAR, {}, settings, 1_000_000);
  assert.equal(first.alerts.length, 1);
  const soon = run(NEAR, first.fences, settings, 1_000_000 + 60_000);
  assert.equal(soon.alerts.length, 0);
  const later = run(NEAR, first.fences, settings, 1_000_000 + 11 * 60_000);
  assert.equal(later.alerts.length, 1);
  assert.equal(later.alerts[0].kind, 'reminder');
});

test('fence records for removed places are pruned', () => {
  const result = evaluateFences({
    places: [],
    fences: { p1: { inside: true } },
    fix: NEAR,
    settings: SETTINGS,
    now: 1_000_000
  });
  assert.deepEqual(result.fences, {});
});

test('quiet hours wrap midnight', () => {
  const settings = { ...SETTINGS, quietEnabled: true, quietFrom: '22:00', quietTo: '07:00' };
  assert.equal(isQuietHours(settings, new Date(2025, 0, 1, 23, 30)), true);
  assert.equal(isQuietHours(settings, new Date(2025, 0, 1, 6, 30)), true);
  assert.equal(isQuietHours(settings, new Date(2025, 0, 1, 12, 0)), false);
  assert.equal(isQuietHours({ ...settings, quietEnabled: false }, new Date(2025, 0, 1, 23, 30)), false);
});

test('rearmDistance has a 40 m floor above the radius', () => {
  assert.equal(rearmDistance(500, SETTINGS), 650);
  assert.equal(rearmDistance(100, { ...SETTINGS, rearmFactor: 1.1 }), 140);
});
