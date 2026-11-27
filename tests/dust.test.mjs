import test from 'node:test';
import assert from 'node:assert/strict';
import { stepDust } from '../src/sim/dust.js';
import { ZONES } from '../src/sim/zones.js';
const Z = ZONES.ATELIER;

test('closed-room steady state equals lambda*P*Cout/(lambda+k)', () => {
  let s = { pm25: 0 };
  const Q = 0.3 * Z.V / 3600;
  for (let i = 0; i < 20000; i++)
    s = stepDust(s, 5, { V: Z.V, inflows: [{ Q, C: 12, P: 0.8 }], Qout: Q, k: 0.3, G: 0 });
  assert.ok(Math.abs(s.pm25 - 4.8) < 0.1, String(s.pm25));
});
test('extractor at 1200 m3/h clears 3x faster than closed', () => {
  const decay = (Q) => {
    let s = { pm25: 60 };
    for (let i = 0; i < 3600; i++) s = stepDust(s, 5, { V: Z.V, inflows: [], Qout: Q, k: 0.3, G: 0 });
    return s.pm25;
  };
  const closed = decay(0.3 * Z.V / 3600), purge = decay(1200 / 3600);
  assert.ok(purge < closed * 0.2, `${closed} vs ${purge}`);
});
test('a source with no ventilation accumulates without bound but slowly', () => {
  let s = { pm25: 0 };
  for (let i = 0; i < 720; i++) s = stepDust(s, 5, { V: Z.V, inflows: [], Qout: 0.3 * Z.V / 3600, k: 0.3, G: 60 * Z.V / 3600 });
  assert.ok(s.pm25 > 15, String(s.pm25));
});
