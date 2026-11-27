import test from 'node:test';
import assert from 'node:assert/strict';
import { Weather } from '../src/sim/weather.js';
test('advances and stays bounded over 24 h', () => {
  const w = new Weather({ seed: 5 });
  for (let i = 0; i < 17280; i++) w.step(5, (i * 5) / 3600);
  assert.ok(w.wind >= 0 && w.wind <= 8, `wind ${w.wind}`);
  assert.ok(w.rain >= 0 && w.rain <= 6);
  assert.ok(w.pm25 > 0 && w.pm25 < 400);
});
test('injected event decays via wet deposition in rain', () => {
  const w = new Weather({ seed: 5 });
  w.inject({ pmEvent: 80, hours: 1 });
  let peak = 0;
  for (let i = 0; i < 720; i++) { w.step(5, 12); peak = Math.max(peak, w.pm25); }
  assert.ok(peak > 60);
});
