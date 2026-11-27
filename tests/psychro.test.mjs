import test from 'node:test';
import assert from 'node:assert/strict';
import { esat, wFromRH, rhFromW, dewPoint, airDensity } from '../src/sim/psychro.js';

test('magnus saturation pressure', () => {
  assert.ok(Math.abs(esat(20) - 2333.44) < 1, String(esat(20)));
  assert.ok(Math.abs(esat(0) - 610.94) < 1);
});
test('w and rh round-trip', () => {
  const w = wFromRH(20, 50);
  assert.ok(Math.abs(w - 0.007246) < 2e-5, String(w));
  assert.ok(Math.abs(rhFromW(20, w) - 50) < 0.01);
});
test('dew point of 20 C / 50 % RH', () => {
  assert.ok(Math.abs(dewPoint(20, 50) - 9.3) < 0.3, String(dewPoint(20, 50)));
});
test('air density', () => {
  assert.ok(Math.abs(airDensity(20) - 1.204) < 0.01);
});
