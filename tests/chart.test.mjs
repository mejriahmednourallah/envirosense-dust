import test from 'node:test';
import assert from 'node:assert/strict';
import { drawChart, STATE_COLOR } from '../src/dashboard/chart.js';

// A Proxy ctx that records every method call; property sets (fillStyle…) are ignored.
function stubCtx() {
  const calls = [];
  const ctx = new Proxy({}, { get: (_, k) => (...a) => calls.push([k, a]) });
  return { calls, ctx };
}

const N = 120;
const series = {
  t: Array.from({ length: N }, (_, i) => i),
  out: Array.from({ length: N }, (_, i) => 20 + i * 0.3),
  in: Array.from({ length: N }, (_, i) => 10 + i * 0.2),
};
const opts = { w: 400, h: 230, series, now: N - 1 };

test('draws one segment per point for both series', () => {
  const { calls, ctx } = stubCtx();
  drawChart(ctx, opts);
  const segments = calls.filter((c) => c[0] === 'lineTo').length;
  assert.ok(segments > 50, `segments ${segments}`);
});

test('gridlines labelled 20/40/60/80/100 µg/m³', () => {
  const { calls, ctx } = stubCtx();
  drawChart(ctx, opts);
  const labels = calls.filter((c) => c[0] === 'fillText').map((c) => c[1][0]);
  for (const g of [20, 40, 60, 80, 100]) assert.ok(labels.includes(String(g)), String(g));
});

test('open band and state strip are filled rectangles', () => {
  const { calls, ctx } = stubCtx();
  drawChart(ctx, {
    ...opts,
    band: [30, 90],
    strip: [{ t: 20, state: 'OUTDOOR_HIGH' }, { t: 60, state: 'INGRESS_OPEN' }],
  });
  const rects = calls.filter((c) => c[0] === 'fillRect').length;
  assert.ok(rects >= 3, `fillRect calls ${rects}`);
});

test('series with fewer than 2 points does not throw', () => {
  const { ctx } = stubCtx();
  drawChart(ctx, { w: 400, h: 230, series: { t: [], out: [], in: [] } });
  drawChart(ctx, { w: 400, h: 230, series: { t: [5], out: [12], in: [8] } });
  drawChart(ctx, { w: 400, h: 230, series: null });
});

test('state colours match the report palette', () => {
  assert.equal(STATE_COLOR.NORMAL, '#2f9e6b');
  assert.equal(STATE_COLOR.OUTDOOR_HIGH, '#e0a63a');
  assert.equal(STATE_COLOR.INGRESS_RISK, '#ef8a3c');
  assert.equal(STATE_COLOR.INGRESS_OPEN, '#d9483c');
  assert.equal(STATE_COLOR.INGRESS_LEAK, '#b03a8a');
  assert.equal(STATE_COLOR.INDOOR_SOURCE, '#8a5cd6');
  assert.equal(STATE_COLOR.RECOVERY, '#3f8fd0');
  assert.equal(STATE_COLOR.DATA_FAULT, '#7a8290');
  assert.equal(STATE_COLOR.OPEN, '#d9483c');
  assert.equal(Object.keys(STATE_COLOR).length, 9);
});
