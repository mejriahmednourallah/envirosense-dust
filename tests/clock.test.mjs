import test from 'node:test';
import assert from 'node:assert/strict';
import { hourOfDay, hhmm, hhmmss } from '../src/sim/clock.js';

test('hour wraps a 24 h loop', () => {
  assert.equal(hhmm(0), '00:00');
  assert.ok(Math.abs(hourOfDay(3600 * 9.5) - 9.5) < 1e-9);
  assert.ok(Math.abs(hourOfDay(3600 * 25) - 1) < 1e-9);
  assert.equal(hhmm(3600 * 25 + 60), '01:01');
  assert.equal(hhmmss(3600 * 9 + 65), '09:01:05');
});
