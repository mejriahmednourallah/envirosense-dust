import test from 'node:test';
import assert from 'node:assert/strict';
import { quality, buildSensors } from '../src/sim/sensors.js';

const q = (o) => quality({ T: 25, rh: 50, fanClean: false, stuck: false, ...o }).status;

test('table VIII thresholds (report v2)', () => {
  assert.equal(q({}), 'TRUSTED');
  assert.equal(q({ rh: 88 }), 'CAUTION');
  assert.equal(q({ rh: 91 }), 'UNTRUSTED', 'RH > 90 % suspends classification in v2');
  assert.equal(q({ T: 45 }), 'UNTRUSTED');
  assert.equal(q({ T: 5 }), 'UNTRUSTED');
  assert.equal(q({ fanClean: true }), 'UNTRUSTED', 'the cleaning mask makes samples unusable');
  assert.equal(q({ startupMask: true }), 'UNTRUSTED', 'the 60 s start-up mask too');
  assert.equal(q({ statusReg: 4 }), 'UNTRUSTED', 'SPS30 status register errors');
  assert.equal(q({ stuck: true }), 'UNTRUSTED');
});

test('quality flags name the reason', () => {
  const { flags } = quality({ T: 25, rh: 95, fanClean: false, stuck: false });
  assert.ok(flags.includes('rh-extreme'), flags.join(','));
  const masked = quality({ T: 25, rh: 50, fanClean: true, stuck: false });
  assert.ok(masked.flags.includes('fan-clean'));
});

test('builds ten deterministic sensors with room sources', () => {
  const make = (seed) => buildSensors({ seed, zones: { ATELIER: { T: 21, pm25: 7 }, MAGASIN: { T: 19, pm25: 5 } }, weather: { Tout: 14, pm25: 12 } });
  const a = make(3);
  const b = make(3);
  const c = make(4);
  assert.equal(Object.keys(a).length, 10);
  assert.deepEqual(a.Unit_P1.bias, b.Unit_P1.bias);
  assert.notDeepEqual(a.Unit_P1.bias, c.Unit_P1.bias);
  assert.ok(Number.isFinite(a.Node_IN.sample().pm25));
});
