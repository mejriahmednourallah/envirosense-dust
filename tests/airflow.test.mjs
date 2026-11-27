import test from 'node:test';
import assert from 'node:assert/strict';
import { stackFlow, windFlow, openingFlow, extractorFlow } from '../src/sim/airflow.js';
test('window stack flow matches the hand calculation', () => {
  const q = stackFlow(0.99, 1.18, 5);
  assert.ok(Math.abs(q - 0.1251) < 0.001, String(q));       // 450 m3/h
  assert.ok(Math.abs(q * 3600 - 450) < 4);
});
test('stack flow uses |dT| and hits zero when isothermal', () => {
  assert.equal(stackFlow(0.99, 1.18, 0), 0);
  assert.ok(stackFlow(0.99, 1.18, -5) > 0);
});
test('single-sided wind flow', () => {
  assert.ok(Math.abs(windFlow(0.99, 2) - 0.198) < 1e-3);
});
test('combined opening flow is the hypotenuse', () => {
  const a = 0.1251, b = 0.198;
  assert.ok(Math.abs(openingFlow(0.99, 1.18, 5, 2) - Math.hypot(a, b)) < 1e-3);
});
test('extractor 0-100 % of 1200 m3/h', () => {
  assert.equal(extractorFlow(0), 0);
  assert.ok(Math.abs(extractorFlow(100) - 1200 / 3600) < 1e-9);
  assert.equal(extractorFlow(150), 1200 / 3600);
});
