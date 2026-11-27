import test from 'node:test';
import assert from 'node:assert/strict';
import { Detector, HOLD, minuteMedian } from '../src/sim/detector.js';

const run = (d, fromMin, toMin, fn) => {
  for (let m = fromMin; m < toMin; m++) d.update({ t: m * 60, ...fn(m) });
  return d;
};

test('median of 12 samples ignores one spike', () => {
  assert.equal(minuteMedian([5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 5, 90]), 5);
  assert.equal(minuteMedian([]), null);
});

test('a quiet room stays NORMAL', () => {
  const d = new Detector('Unit_W1');
  run(d, 0, 120, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  assert.equal(d.state, 'NORMAL');
  assert.equal(d.evidence.length, 5);
});

test('outdoor step, window open, indoor rising -> INGRESS_OPEN', () => {
  const d = new Detector('Unit_P1');
  run(d, 0, 60, () => ({ cin: 6, cout: 12, open: false, trusted: true }));
  run(d, 60, 140, (m) => ({ cin: 6 + (m - 60) * 0.9, cout: 95, open: m > 62, trusted: true }));
  const seen = [...new Set(d.events.map((e) => e.state))];
  assert.ok(seen.includes('INGRESS_OPEN'), `seen: ${seen.join(',')}`);
  const open = d.events.find((e) => e.state === 'INGRESS_OPEN');
  assert.ok(open.t / 60 - 62 <= 6, `confirmed ${((open.t / 60) - 62).toFixed(1)} min after the opening`);
});

test('an indoor source is caught by the rate test under lingering outdoor dust', () => {
  const d = new Detector('Unit_P1');
  run(d, 0, 60, (m) => ({ cin: 10, cout: 90 - m * 1.2, open: false, trusted: true }));
  run(d, 60, 180, (m) => ({ cin: 10 + (m - 60) * 1.1, cout: 18, open: false, trusted: true }));
  assert.equal(d.state, 'INDOOR_SOURCE');
  const e = d.events.find((x) => x.state === 'INDOOR_SOURCE');
  assert.ok(e, 'no INDOOR_SOURCE event');
  assert.ok(e.cUp != null, 'event must carry the model bound for the evidence panel');
});

test('a rise within the bound margin is not called a source', () => {
  const d = new Detector('Unit_P1');
  run(d, 0, 240, (m) => ({ cin: 20 + 0.02 * m, cout: 400, open: false, trusted: true }));
  assert.notEqual(d.state, 'INDOOR_SOURCE');
});

test('RH gate: untrusted data for 12 min becomes DATA_FAULT', () => {
  const d = new Detector('Unit_P1');
  run(d, 0, 30, () => ({ cin: 30, cout: 90, open: true, trusted: true }));
  run(d, 30, 60, () => ({ cin: 30, cout: 90, open: true, trusted: false }));
  assert.equal(d.state, 'DATA_FAULT');
});

test('a fast fault is published after its hold time', () => {
  const d = new Detector('Unit_W1');
  run(d, 0, 40, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  run(d, 40, 45, () => ({ cin: 8, cout: 12, open: false, trusted: false, fastFault: true }));
  assert.equal(d.state, 'DATA_FAULT');
  assert.equal(HOLD.DATA_FAULT, 60);
});

test('DATA_FAULT is not left until three valid minutes accumulated', () => {
  const d = new Detector('Unit_W1');
  run(d, 0, 20, () => ({ cin: 8, cout: 12, open: false, trusted: false, fastFault: true }));
  assert.equal(d.state, 'DATA_FAULT');
  run(d, 20, 22, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  assert.equal(d.state, 'DATA_FAULT', 'two valid minutes is not enough');
  run(d, 22, 30, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  assert.notEqual(d.state, 'DATA_FAULT');
});

test('hold time gates the transition', () => {
  const d = new Detector('Unit_P1');
  run(d, 0, 60, () => ({ cin: 8, cout: 12, open: false, trusted: true }));
  d.update({ t: 60 * 60, cin: 8, cout: 60, open: false, trusted: true });
  assert.equal(d.state, 'NORMAL');
  run(d, 61, 64, () => ({ cin: 8, cout: 60, open: false, trusted: true }));
  assert.notEqual(d.state, 'NORMAL');
});
