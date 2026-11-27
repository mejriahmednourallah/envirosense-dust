// Headless acceptance for the v2 detector against the ten report scenarios (Table XI).
// Run: npm run check
import { Engine } from '../src/sim/engine.js';
import { SCENARIOS, SCENARIO_IDS } from '../src/sim/scenarios.js';

const T0 = 9 * 3600;
const min = (t) => (t - T0) / 60;

// Report §IX-B: OUTDOOR HIGH and RECOVERY are informational; a class is published by label.
const CLASS = {
  INGRESS_RISK: 'Opening',
  INGRESS_OPEN: 'Opening',
  INGRESS_LEAK: 'Leak',
  INDOOR_SOURCE: 'Source',
  DATA_FAULT: 'Fault',
};

const run = (e, minutes) => {
  for (let i = 0; i < (minutes * 60) / 5; i++) { e.tick(5); e.stepPhysics(5); }
};

const classesOf = (e) => {
  const held = new Map();
  for (const ev of e.eventLog) {
    const c = CLASS[ev.state];
    if (c && (!held.has(c) || held.get(c) > ev.t)) held.set(c, ev.t);
  }
  return held;
};

const expected = {
  S1: [],
  S2: ['Leak'],
  S3: ['Opening'],
  S4: ['Source'],
  S5: ['Fault'],
  S6: [],
  S7: ['Source'],
  S8: ['Opening'],
  S9: ['Fault'],
  S10: [],
};
const forbidden = {
  S3: ['Source', 'Fault'],
  S4: ['Fault'],
  S5: ['Source'],
  S9: ['Source'],
};

let failures = 0;
const check = (label, fn) => {
  try { fn(); console.log(`ok   ${label}`); }
  catch (err) { failures += 1; console.log(`FAIL ${label}\n     ${err.message}`); }
};

for (const id of SCENARIO_IDS) {
  check(`${id} — ${SCENARIOS[id].label} (truth: ${SCENARIOS[id].truth})`, () => {
    const e = new Engine({ seed: 11 });
    e.loadScenario(id);
    run(e, 300);
    const got = [...classesOf(e).keys()];
    const want = expected[id];
    if (want.length === 0) {
      if (got.length) throw new Error(`expected no class, published ${got.join(', ')}`);
      return;
    }
    for (const c of want) {
      if (!got.includes(c)) throw new Error(`missing ${c}; published ${got.join(', ') || 'nothing'}`);
    }
    for (const c of forbidden[id] ?? []) {
      if (got.includes(c)) throw new Error(`wrong class ${c}; published ${got.join(', ')}`);
    }
  });
}

check('S3 ingress confirmed within 5 min of the opening', () => {
  const e = new Engine({ seed: 12 });
  e.loadScenario('S3');
  run(e, 300);
  const ev = e.eventLog.find((x) => x.state === 'INGRESS_OPEN' || x.state === 'INGRESS_RISK');
  if (!ev) throw new Error('no ingress label');
  const lag = min(ev.t) - 30;
  if (lag > 5) throw new Error(`${ev.state} only at ${lag.toFixed(1)} min after the opening`);
});

check('S9 humidity artefact flagged as DATA_FAULT within 2.5 min', () => {
  const e = new Engine({ seed: 13 });
  e.loadScenario('S9');
  run(e, 300);
  const ev = e.eventLog.find((x) => x.state === 'DATA_FAULT');
  if (!ev) throw new Error('no DATA_FAULT for RH > 90 %');
  const lag = min(ev.t) - 30;
  if (lag > 2.5) throw new Error(`fault only at ${lag.toFixed(1)} min after the RH step`);
});

check('every published event carries five evidence flags', () => {
  const e = new Engine({ seed: 14 });
  e.loadScenario('S3');
  run(e, 300);
  const bad = e.eventLog.filter((x) => CLASS[x.state] && (!Array.isArray(x.evidence) || x.evidence.length !== 5));
  if (bad.length) throw new Error(`${bad.length} events without a 5-item evidence list`);
});

check('the model bound is recorded for the chart', () => {
  const e = new Engine({ seed: 15 });
  e.loadScenario('S3');
  run(e, 120);
  const s = e.view('Unit_P1').series;
  if (!Array.isArray(s.bound) || s.bound.length === 0) throw new Error('no bound series');
  if (!s.bound.some((v) => v != null && v > 0)) throw new Error('bound series is empty');
});

if (failures) {
  console.error(`\ncheck: ${failures} assertion(s) failed`);
  process.exit(1);
}
console.log('\ncheck: all scenario assertions passed');
