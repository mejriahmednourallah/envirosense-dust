// Headless acceptance for the report's headline claims (plan §T36).
// Run: npm run check
import { Engine } from '../src/sim/engine.js';

const DETECT_STATES = new Set([
  'OUTDOOR_HIGH', 'INGRESS_RISK', 'INGRESS_OPEN', 'INGRESS_LEAK', 'INDOOR_SOURCE', 'RECOVERY', 'DATA_FAULT',
]);

// event timestamps are absolute sim seconds; scenarios start at 09:00
const T0 = 9 * 3600;
const min = (t) => (t - T0) / 60;

const run = (e, minutes) => {
  for (let i = 0; i < (minutes * 60) / 5; i++) { e.tick(5); e.stepPhysics(5); }
};
const alarms = (e) => e.eventLog.filter((ev) => DETECT_STATES.has(ev.state));
const first = (e, state) => alarms(e).find((ev) => ev.state === state);

let failures = 0;
const check = (label, fn) => {
  try {
    fn();
    console.log(`ok   ${label}`);
  } catch (err) {
    failures += 1;
    console.log(`FAIL ${label}\n     ${err.message}`);
  }
};

check('S1 normal: zero false alarms in 2 h', () => {
  const e = new Engine({ seed: 11 });
  e.loadScenario('S1');
  run(e, 120);
  const a = alarms(e);
  if (a.length) throw new Error(`${a.length} alarms, first ${a[0].state} at ${min(a[0].t).toFixed(1)} min`);
});

check('S2 outdoor event, window closed: outdoor alarm, no ingress', () => {
  const e = new Engine({ seed: 11 });
  e.loadScenario('S2');
  run(e, 120);
  const a = alarms(e);
  if (!a.length) throw new Error('no state change at all during a 80 ug/m3 outdoor episode');
  if (a.some((ev) => ev.state === 'INGRESS_OPEN')) throw new Error('reported ingress through a closed window');
});

check('S3 event + window opened: ingress risk/open within 5 min of the opening', () => {
  const e = new Engine({ seed: 11 });
  e.loadScenario('S3');
  run(e, 120);
  const ev = first(e, 'INGRESS_OPEN') ?? first(e, 'INGRESS_RISK');
  if (!ev) throw new Error('no ingress label in S3');
  const lag = min(ev.t) - 28;
  if (lag > 5) throw new Error(`${ev.state} only at ${lag.toFixed(1)} min after the opening`);
});

check('S4 indoor source: INDOOR_SOURCE published for the machine run', () => {
  const e = new Engine({ seed: 11 });
  e.loadScenario('S4');
  run(e, 120);
  const ev = first(e, 'INDOOR_SOURCE');
  if (!ev) throw new Error(`states seen: ${[...new Set(alarms(e).map((x) => x.state))].join(', ') || 'none'}`);
});

check('S5 sensor dropout: DATA_FAULT within 2 min of the fault', () => {
  const e = new Engine({ seed: 11 });
  e.loadScenario('S5');
  run(e, 60);
  const ev = first(e, 'DATA_FAULT');
  if (!ev) throw new Error('no DATA_FAULT');
  const lag = min(ev.t) - 20;
  if (lag > 2) throw new Error(`fault only at ${lag.toFixed(1)} min`);
});

check('S6 window open, clean outside: no indoor-source claim', () => {
  const e = new Engine({ seed: 11 });
  e.loadScenario('S6');
  run(e, 120);
  const bad = alarms(e).filter((ev) => ev.state === 'INDOOR_SOURCE' || ev.state === 'INGRESS_LEAK');
  if (bad.length) throw new Error(`wrong labels: ${bad.map((x) => x.state).join(', ')}`);
});

if (failures) {
  console.error(`\ncheck: ${failures} assertion(s) failed`);
  process.exit(1);
}
console.log('\ncheck: all 6 scenario assertions passed');
