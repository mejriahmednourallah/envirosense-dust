import test from 'node:test';
import assert from 'node:assert/strict';
import { CORNERS, PRIOR, ensembleBound, marginSource, marginOutdoor, marginRate, maxRise5 } from '../src/sim/bound.js';

test('the prior has 16 corner models', () => {
  assert.equal(CORNERS.length, 16);
  for (const key of ['P', 'K', 'LC', 'LO']) assert.equal(PRIOR[key].length, 2);
});

test('bound converges to the worst-corner steady state in a closed room', () => {
  const n = 300;
  const co = Array(n).fill(100);
  const win = Array(n).fill(false);
  const ci = Array(n).fill(0);
  const b = ensembleBound(co, win, ci, 1);
  // P_max=1.2, lam_max=0.8, k_min=0.05 -> 1.2*0.8/(0.8+0.05)*100 = 112.9
  assert.ok(Math.abs(b[n - 1] - 112.9) < 2.5, String(b[n - 1]));
});

test('an open window raises the bound (bigger air exchange carries more dust in)', () => {
  const n = 300;
  const closed = ensembleBound(Array(n).fill(100), Array(n).fill(false), Array(n).fill(0), 1).at(-1);
  const open = ensembleBound(Array(n).fill(100), Array(n).fill(true), Array(n).fill(0), 1).at(-1);
  assert.ok(open > closed * 1.03, `${closed} -> ${open}`);
});

test('the bound starts from the measured indoor level (memory of past events)', () => {
  const n = 120;
  const b = ensembleBound(Array(n).fill(20), Array(n).fill(false), Array(n).fill(60), 1);
  // seeded at 60, one minute of decay toward the outdoor equilibrium is allowed
  assert.ok(b[0] > 55, String(b[0]));
  assert.ok(b[0] > 20 * 1.5, 'bound must not collapse to the outdoor level on the first step');
});

test('bound tolerates missing outdoor samples and NaN indoor', () => {
  const co = [12, null, 12, NaN, 12];
  const win = [false, false, false, false, false];
  const ci = [NaN, NaN, 5, 5, 5];
  const b = ensembleBound(co, win, ci, 1);
  assert.equal(b[0], null);
  assert.ok(Number.isFinite(b[4]));
});

test('margins grow with concentration and the safety factor differs per test', () => {
  assert.ok(marginSource(50) > marginSource(10));
  assert.ok(marginSource(50) > marginOutdoor(50));
  assert.ok(marginRate(50, true) > marginRate(50, false));
  assert.ok(Math.abs(marginSource(0) - 2.0 * Math.SQRT2 * 2.0) < 1e-9);
});

test('fastest plausible rise for co=100, ci=10, closed', () => {
  // 0.8*1.2*100 - (0.8+0.05)*10 = 87.5 µg/m³/h -> 7.29 µg/m³ per 5 min
  assert.ok(Math.abs(maxRise5(100, false, 10) - 7.29) < 0.05, String(maxRise5(100, false, 10)));
});
