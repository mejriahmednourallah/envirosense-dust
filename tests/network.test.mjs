import test from 'node:test';
import assert from 'node:assert/strict';
import { buildNetwork } from '../src/sim/airflow.js';

const zones = { MAGASIN:{T:19,V:291.2}, ATELIER:{T:22,V:364}, BUREAU:{T:21,V:218.4} };
test('closed: only shell infiltration, 0.3 ACH each', () => {
  const n = buildNetwork({ zones, openings:{ W1:{open:false}, P1:{open:false}, P2:{open:false} },
    fan:{pct:0}, weather:{ wind: 1 } });
  for (const z of ['MAGASIN','ATELIER','BUREAU']) {
    assert.ok(Math.abs(n.totQ[z] / zones[z].V * 3600 - 0.3) < 0.01, `${z} ${n.totQ[z]}`);
  }
});
test('window open raises atelier to 1.5-4 ACH and nothing else', () => {
  const n = buildNetwork({ zones, openings:{ W1:{open:true}, P1:{open:false}, P2:{open:false} },
    fan:{pct:0}, weather:{ wind: 2 } });
  const ach = n.totQ.ATELIER / zones.ATELIER.V * 3600;
  assert.ok(ach > 1.5 && ach < 4, String(ach));
  assert.ok(Math.abs(n.totQ.MAGASIN / zones.MAGASIN.V * 3600 - 0.3) < 0.01);
  assert.equal(n.links.length, 1);
});
test('doors couple rooms; extractor adds mechanical flow', () => {
  const n = buildNetwork({ zones, openings:{ W1:{open:false}, P1:{open:true}, P2:{open:true} },
    fan:{pct:100}, weather:{ wind: 1 } });
  assert.equal(n.links.length, 2);
  assert.ok(n.totQ.ATELIER / zones.ATELIER.V * 3600 > 3);
});
