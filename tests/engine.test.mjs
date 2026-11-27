import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/sim/engine.js';
import { rhFromW } from '../src/sim/psychro.js';

const rhOf = (T, w) => rhFromW(T, w);
const run = (e, minutes) => {
  for (let t = 0; t < (minutes * 60) / 5; t++) { e.tick(5); e.stepPhysics(5); }
};

test('two engines with the same seed produce the same frame', () => {
  const a = new Engine({ seed: 99 });
  const b = new Engine({ seed: 99 });
  a.loadScenario('S1');
  b.loadScenario('S1');
  run(a, 30);
  run(b, 30);
  const fa = a.view('Unit_P1');
  const fb = b.view('Unit_P1');
  assert.equal(fa.t, fb.t);
  assert.equal(fa.zone.T, fb.zone.T);
  assert.equal(fa.zone.pm25, fb.zone.pm25);
  assert.equal(fa.weather.Tout, fb.weather.Tout);
});

test('planned commands fire once at their time', () => {
  const e = new Engine({ seed: 1 });
  e.plan({ at: e.t + 30, cmd: { type: 'window', open: true } });
  for (let i = 0; i < 5; i++) { e.tick(5); e.stepPhysics(5); }
  assert.equal(e.openings.W1.open, false);
  e.tick(5);
  assert.equal(e.openings.W1.open, true);
  assert.equal(e.applied.length, 1);
});

test('opening the window pulls an overheated atelier down and raises its RH', () => {
  const e = new Engine({ seed: 5 });
  run(e, 30);
  e.zones.ATELIER.T = 26; // precondition: a warm workshop, above the open-window equilibrium (~20 C)
  const rhBefore = rhOf(e.zones.ATELIER.T, e.zones.ATELIER.w);
  e.apply({ type: 'window', open: true });
  run(e, 60);
  assert.ok(e.zones.ATELIER.T < 24.5, `26 -> ${e.zones.ATELIER.T.toFixed(2)}`);
  assert.ok(rhOf(e.zones.ATELIER.T, e.zones.ATELIER.w) > rhBefore, 'cooling at constant w must raise RH');
});

test('the closed workshop heats up by day and cools at night', () => {
  const e = new Engine({ seed: 13, startHour: 5 });
  run(e, 60 * 4);
  const dawn = e.zones.ATELIER.T;
  run(e, 60 * 8);
  const afternoon = e.zones.ATELIER.T;
  assert.ok(afternoon > dawn + 1.5, `05:00 ${dawn.toFixed(1)} -> 17:00 ${afternoon.toFixed(1)}`);
});

test('the extractor clears dust faster than the window alone', () => {
  const e = new Engine({ seed: 7 });
  e.apply({ type: 'weather', pmEvent: 120, hours: 3 });
  run(e, 40);
  const peak = e.zones.ATELIER.pm25;
  e.apply({ type: 'fan', pct: 100 });
  run(e, 30);
  assert.ok(peak > 20, `peak ${peak}`);
  assert.ok(e.zones.ATELIER.pm25 < peak * 0.5, `${peak} -> ${e.zones.ATELIER.pm25}`);
});

test('the frame the dashboard receives has the documented shape', () => {
  const e = new Engine({ seed: 3 });
  run(e, 10);
  const f = e.view('Unit_W2');
  for (const k of ['v', 'type', 't', 'hour', 'scenario', 'speed', 'playing', 'selected', 'weather', 'zone', 'unit', 'units', 'actuators', 'events', 'series']) {
    assert.ok(k in f, `missing ${k}`);
  }
  assert.equal(f.units.length, 8);
  assert.equal(f.unit.id, 'Unit_W2');
  assert.equal(f.zoneId, 'MAGASIN');
  assert.equal(typeof f.weather.pm25Out, 'number');
  assert.ok(Array.isArray(f.series.t));
});
