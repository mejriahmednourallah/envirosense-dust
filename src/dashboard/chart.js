// Hand-rolled canvas line chart, dependency-free so node --test can drive it with a stub ctx.
// Never reads properties off ctx — writes and calls only — so a Proxy-recording stub works.

export const STATE_COLOR = {
  NORMAL: '#2f9e6b',
  OUTDOOR_HIGH: '#e0a63a',
  INGRESS_RISK: '#ef8a3c',
  INGRESS_OPEN: '#d9483c',
  INGRESS_LEAK: '#b03a8a',
  INDOOR_SOURCE: '#8a5cd6',
  RECOVERY: '#3f8fd0',
  DATA_FAULT: '#7a8290',
  OPEN: '#d9483c',
};

const GRID = [20, 40, 60, 80, 100];
const PM_MAX = 120;
const SERIES = [['out', '#e0a63a'], ['in', '#3f8fd0']];

export function drawChart(ctx, {
  w, h,
  series = { t: [], out: [], in: [] },
  bound = [],            // model upper bound of the v2 detector, dashed
  band = null,            // [tOpen, tClose] in series-time seconds, shaded where window was open
  strip = [],             // [{t, state}] published detector states over time
  now = null,             // vertical 'now' cursor, same time base as series.t
  max = null,             // fixed scale ceiling; null keeps the PM auto-scale
  gridLines = null,       // explicit gridlines for another unit (°C, %)
  digits = 0,             // label decimals
}) {
  const padL = 28, padR = 6, padT = 14, padB = 26;
  const plotW = w - padL - padR, plotH = h - padT - padB;
  const t = series?.t ?? [], n = t.length;
  const t0 = n > 1 ? t[0] : 0, t1 = n > 1 ? t[n - 1] : t0 + 120;
  const x = (tt) => padL + (Math.min(t1, Math.max(t0, tt)) - t0) / (t1 - t0) * plotW;
  // Scale above the reference grid when an episode goes past 100 µg/m³ instead of clipping it.
  const values = [...(series?.out ?? []), ...(series?.in ?? [])].filter(Number.isFinite);
  const dataMax = values.length ? Math.max(...values) : 0;
  const pmMax = max ?? (dataMax > 100 ? Math.ceil(dataMax / 20) * 20 : PM_MAX);
  const grid = gridLines ?? (pmMax > PM_MAX ? [...GRID, ...Array.from({ length: (pmMax - PM_MAX) / 20 }, (_, i) => PM_MAX + 20 * (i + 1))] : GRID);
  const y = (c) => padT + plotH * (1 - Math.min(pmMax, Math.max(0, c)) / pmMax);

  ctx.clearRect(0, 0, w, h);

  ctx.font = '10px monospace';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#232a36';
  ctx.fillStyle = '#8b95a5';
  for (const g of grid) {
    const gy = y(g);
    ctx.beginPath();
    ctx.moveTo(padL, gy);
    ctx.lineTo(w - padR, gy);
    ctx.stroke();
    ctx.fillText(g.toFixed(digits), padL - 4, gy);
  }

  if (band) {
    const bx = x(band[0]), bw = x(band[1]) - bx;
    if (bw > 0) {
      ctx.fillStyle = 'rgba(217, 72, 60, 0.16)';
      ctx.fillRect(bx, padT, bw, plotH);
    }
  }

  // model bound first, so the measured lines sit on top of it
  if (Array.isArray(bound) && bound.length && n > 1) {
    ctx.strokeStyle = '#7a8290';
    ctx.lineWidth = 1;
    ctx.setLineDash([4, 3]);
    ctx.beginPath();
    let started = false;
    for (let i = 0; i < Math.min(bound.length, n); i++) {
      const v = bound[i];
      if (v == null || !Number.isFinite(v)) { started = false; continue; }
      const px = x(t[i]);
      const py = y(v);
      if (started) ctx.lineTo(px, py); else { ctx.moveTo(px, py); started = true; }
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  for (const [key, color] of SERIES) {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const px = x(t[i]), py = y(series?.[key]?.[i] ?? 0);
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.stroke();
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '10px monospace';
  ctx.fillStyle = '#e0a63a';
  ctx.fillText('— outdoor', padL + 34, 2);
  ctx.fillStyle = '#3f8fd0';
  ctx.fillText('— indoor', padL + 104, 2);

  if (now != null && n > 1) {
    ctx.strokeStyle = '#e6e9ef';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x(now), padT);
    ctx.lineTo(x(now), padT + plotH);
    ctx.stroke();
  }

  // state strip along the bottom edge of the plot
  const sy = padT + plotH + 8, sh = 9;
  ctx.fillStyle = '#1a2030';
  ctx.fillRect(padL, sy, plotW, sh);
  for (let i = 0; i < strip.length; i++) {
    const s = strip[i];
    const e = i < strip.length - 1 ? strip[i + 1].t : (now ?? t1);
    const sx = x(Math.max(t0, s.t)), sw = x(Math.min(t1, e)) - sx;
    if (sw > 0) {
      ctx.fillStyle = STATE_COLOR[s.state] ?? '#7a8290';
      ctx.fillRect(sx, sy, sw, sh);
    }
  }
}
