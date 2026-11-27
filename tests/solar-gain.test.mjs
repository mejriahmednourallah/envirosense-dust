import test from 'node:test';
import assert from 'node:assert/strict';
import { solarGainW } from '../src/sim/thermal.js';
test('roof gain is zero at night and positive at noon', () => {
  assert.equal(solarGainW({ Aext: 24, UA: 142.8 }, -10), 0);
  assert.ok(solarGainW({ Aext: 24, UA: 142.8 }, 35) > 100);
});
