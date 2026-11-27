import test from 'node:test';
import assert from 'node:assert/strict';
import { outdoorTemperature } from '../src/sim/weather.js';
test('diurnal shape: max at 15 h, min at 03 h', () => {
  const w = { Tmean: 16.5, Tamp: 4, rain: 0, wind: 0, Tbias: 0 };
  assert.ok(Math.abs(outdoorTemperature(15, w) - 20.5) < 0.01);
  assert.ok(Math.abs(outdoorTemperature(3, w) - 12.5) < 0.01);
});
test('rain and wind cool the air', () => {
  const w = { Tmean: 16.5, Tamp: 4, rain: 2, wind: 4, Tbias: 0 };
  assert.ok(outdoorTemperature(15, w) < 20.5 - 2);
});
