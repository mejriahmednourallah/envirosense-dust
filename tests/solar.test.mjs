import test from 'node:test';
import assert from 'node:assert/strict';
import { solarDirection, solarElevation } from '../src/sim/weather.js';
test('Bizerte 8 Nov noon elevation ≈ 35.4 deg', () => {
  assert.ok(Math.abs(solarElevation(312, 12) - 35.42) < 1.0, String(solarElevation(312, 12)));
});
test('night has negative elevation', () => {
  assert.ok(solarElevation(312, 2) < 0);
  assert.ok(solarElevation(312, 22) < 0);
});
test('direction is a unit vector pointing up at noon', () => {
  const d = solarDirection(312, 12);
  assert.ok(Math.abs(Math.hypot(d.x, d.y, d.z) - 1) < 1e-9);
  assert.ok(d.y > 0.5);
});
