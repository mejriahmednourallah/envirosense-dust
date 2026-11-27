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
  unit = 'µg/m³',         // axis unit, drawn at the top of the scale
  baseIn = null,          // indoor baseline, drawn as a dotted rule
  baseOut = null,         // outdoor baseline, likewise
}) {
  const padL = 34, padR = 8, padT = 22, padB = 40;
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

  // axis unit, so the scale is never a bare set of numbers
  ctx.font = '600 9.5px monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = '#7d8b9e';
  ctx.fillText(unit, 2, 4);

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
  // baselines first: they are the references the classification actually uses
  for (const [v, colour] of [[baseOut, '#e0a63a'], [baseIn, '#5aa9e6']]) {
    if (v == null || !Number.isFinite(v) || v <= 0) continue;
    ctx.strokeStyle = colour;
    ctx.globalAlpha = 0.62;
    ctx.lineWidth = 1.2;
    ctx.setLineDash([1, 3]);
    ctx.beginPath();
    ctx.moveTo(padL, y(v));
    ctx.lineTo(w - padR, y(v));
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.globalAlpha = 1;
  }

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
    // indoor is the one people act on: brighter, thicker, and dashed so it never relies on hue alone
    ctx.strokeStyle = key === 'in' ? '#5aa9e6' : color;
    ctx.lineWidth = key === 'in' ? 2 : 1.6;
    ctx.setLineDash(key === 'in' ? [6, 3] : []);
    if (key === 'in') {
      // a light fill anchors the indoor trace to the floor of the plot
      ctx.beginPath();
      for (let i = 0; i < n; i++) {
        const px = x(t[i]), py = y(series?.in?.[i] ?? 0);
        i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
      }
      ctx.lineTo(x(t[n - 1]), padT + plotH);
      ctx.lineTo(x(t[0]), padT + plotH);
      ctx.closePath();
      ctx.fillStyle = 'rgba(90, 169, 230, 0.14)';
      ctx.fill();
    }
    ctx.beginPath();
    for (let i = 0; i < n; i++) {
      const px = x(t[i]), py = y(series?.[key]?.[i] ?? 0);
      i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
    }
    ctx.stroke();
    ctx.setLineDash([]);
  }

  ctx.textAlign = 'left';
  ctx.textBaseline = 'top';
  ctx.font = '10px monospace';
  ctx.fillStyle = '#e0a63a';
  ctx.fillText('— outdoor', padL + 34, 2);
  ctx.fillStyle = '#3f8fd0';
  ctx.fillText('— indoor', padL + 104, 2);
  ctx.fillStyle = '#7d8b9e';
  ctx.fillText('··· baselines', padL + 168, 2);
  ctx.fillText('▬ detector state', padL + 262, 2);

  // the plot floor is the zero line, so label it rather than leaving the scale hanging
  ctx.textAlign = 'right';
  ctx.textBaseline = 'middle';
  ctx.fillText('0', padL - 4, padT + plotH);

  // time axis: four ticks, sim clock
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  ctx.font = '9.5px monospace';
  ctx.fillStyle = '#7d8b9e';
  const hhmm = (s) => {
    const m = Math.floor((((s % 86400) + 86400) % 86400) / 60);
    return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
  };
  for (let i = 0; i <= 3; i++) {
    const tt = t0 + ((t1 - t0) * i) / 3;
    // keep the end labels inside the plot instead of clipping them at the edge
    ctx.textAlign = i === 0 ? 'left' : i === 3 ? 'right' : 'center';
    ctx.fillText(hhmm(tt), x(tt), padT + plotH + 20);
  }
  ctx.textAlign = 'left';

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
