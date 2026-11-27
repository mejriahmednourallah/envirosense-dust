import test from 'node:test';
import assert from 'node:assert/strict';
import { stepThermal } from '../src/sim/thermal.js';
import { ZONES } from '../src/sim/zones.js';

const Z = ZONES.MAGASIN;
test('drifts to outdoor temperature when nothing else acts', () => {
  let s = { T: 20, w: 0.008 };
  // tau = C/UA = 12 466 s, so 16 000 steps (22 h) is ~6.4 tau -> residual < 0.03 K
  for (let i = 0; i < 16000; i++) s = stepThermal(s, 5, { zone: Z, Tout: 10, wOut: 0.006, inflows: [], Qint: 0, solar: 0, wGen: 0 });
  assert.ok(Math.abs(s.T - 10) < 0.25, String(s.T));
});
test('internal gain raises temperature by Q/UA', () => {
  let s = { T: 10, w: 0.006 };
  for (let i = 0; i < 16000; i++) s = stepThermal(s, 5, { zone: Z, Tout: 10, wOut: 0.006, inflows: [], Qint: 1500, solar: 0, wGen: 0 });
  assert.ok(Math.abs(s.T - (10 + 1500 / Z.UA)) < 0.4, String(s.T));
});
test('cooling at constant w raises RH', () => {
  const w = 0.008;
  let s = { T: 24, w };
  for (let i = 0; i < 4000; i++) s = stepThermal(s, 5, { zone: Z, Tout: 10, wOut: w, inflows: [], Qint: 0, solar: 0, wGen: 0 });
  assert.ok(Math.abs(s.w - w) < 1e-6);
  assert.ok(s.T < 16);
});
test('condensation clamps w at saturation', () => {
  let s = { T: 14, w: 0.02 };
  s = stepThermal(s, 5, { zone: Z, Tout: 14, wOut: 0.02, inflows: [], Qint: 0, solar: 0, wGen: 0 });
  assert.ok(s.w <= 0.0102, String(s.w));
});
