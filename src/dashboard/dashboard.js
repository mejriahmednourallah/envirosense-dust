// EnviroSense-Dust dashboard: renders 1 Hz frames from the 3D app over postMessage
// and posts actuator commands back. Runs standalone (mock mode) when not iframed.
import { cmd, send } from '../bridge.js';
import { drawChart, STATE_COLOR } from './chart.js';

const UNITS = ['Unit_P1', 'Unit_P2', 'Unit_P3', 'Unit_P4', 'Unit_W1', 'Unit_W2', 'Unit_W3', 'Unit_W4', 'Node_OUT'];
const MACHINES = ['P1', 'P2', 'P3', 'P4'];
const SPEEDS = [1, 10, 60];
const FLAGS = {
  'rh-high': 'RH above 80 %',
  'rh-rising': 'RH changing fast',
  'fan-clean': 'fan-cleaning window',
  fanClean: 'fan-cleaning window',
  dropout: 'no frames for 40 s',
  stuck: 'stuck values for 60 s',
  'out-of-range': 'value outside rated range',
  'out-of-order': 'samples out of order',
  checksum: 'checksum error',
  boot: 'first 30 s after boot',
};
const word = (f) => FLAGS[f] ?? String(f);
// sensor faults send null (dropout) — format defensively so one bad frame can't kill the loop
const num = (v, d = 1) => (v == null || Number.isNaN(v)) ? '—' : v.toFixed(d);
const $ = (id) => document.getElementById(id);
const p2 = (n) => String(Math.floor(n)).padStart(2, '0');
const wrap = (t) => ((t % 86400) + 86400) % 86400;
const hhmm = (t) => { const s = wrap(t); return `${p2(s / 3600)}:${p2((s % 3600) / 60)}`; };
const hms = (t) => { const s = wrap(t); return `${p2(s / 3600)}:${p2((s % 3600) / 60)}:${p2(s % 60)}`; };

const mock = window.parent === window;

// Which quantity the chart plots. `key` null means the PM pair (and its detector bound).
const METRICS = {
  pm: { key: null, max: null, grid: null, digits: 0 },
  temp: { key: ['tOut', 'tIn'], max: 35, grid: [5, 10, 15, 20, 25, 30, 35], digits: 0 },
  rh: { key: ['rhOut', 'rhIn'], max: 100, grid: [20, 40, 60, 80, 100], digits: 0 },
};
let metric = 'pm';
let lastFrame = null;
let autoOn = false;
window.__sent = [];
let playing = false;

function post(type, payload = {}) {
  const msg = cmd(type, payload);
  window.__sent.push(msg);
  if (mock) console.log('[mock]', type, payload);
  else send(window.parent, msg);
}

// ---- controls -------------------------------------------------------------
$('collapse').onclick = () => {
  const c = document.body.classList.toggle('collapsed');
  $('collapse').textContent = c ? '▸' : '▾';
  $('collapse').setAttribute('aria-expanded', String(!c));
};

const sel = $('unit-sel');
let unitKey = '';
/** The unit list comes from the frame, not from a constant: adding a node needs no edit here. */
function syncUnits(units, selectedId) {
  const ids = ['Node_OUT', ...(units ?? []).map((u) => u.id)];
  const key = ids.join('|');
  if (key === unitKey) return;
  unitKey = key;
  sel.replaceChildren(...ids.map((id) => {
    const o = document.createElement('option');
    o.value = id;
    const u = (units ?? []).find((x) => x.id === id);
    o.textContent = id === 'Node_OUT' ? 'OUT' : `${id.replace('Unit_', '')}${u ? ` · ${u.zoneId.slice(0, 3)}` : ''}`;
    return o;
  }));
  if (selectedId) sel.value = selectedId;
}
sel.onchange = (e) => post('focus', { id: e.target.value });

for (const [id, type, payload] of [
  ['win-open', 'window', { open: true }],
  ['win-close', 'window', { open: false }],
  ['p1-open', 'door', { id: 'P1', open: true }],
  ['p1-close', 'door', { id: 'P1', open: false }],
  ['p2-open', 'door', { id: 'P2', open: true }],
  ['p2-close', 'door', { id: 'P2', open: false }],
]) $(id).onclick = () => post(type, payload);

$('fan').oninput = (e) => { $('fan-val').textContent = `${e.target.value} %`; post('fan', { pct: +e.target.value }); };

for (const b of document.querySelectorAll('#metric-tabs button')) {
  b.onclick = () => {
    metric = b.dataset.metric;
    for (const o of document.querySelectorAll('#metric-tabs button')) o.classList.toggle('on', o === b);
    lastFrame && render(lastFrame);
  };
}
for (const id of MACHINES) $('m-' + id).onchange = (e) => post('machine', { id, on: e.target.checked });

$('auto-toggle').onclick = () => {
  autoOn = !autoOn;
  $('auto-toggle').textContent = `auto: ${autoOn ? 'on' : 'off'}`;
  $('auto-toggle').classList.toggle('on', autoOn);
  post('auto', { on: autoOn });
};

$('wind').oninput = (e) => { $('wind-val').textContent = `${e.target.value} m/s`; post('weather', { wind: +e.target.value }); };
$('rain').onchange = (e) => post('weather', { rain: e.target.checked ? 2 : 0 });
$('dust').onclick = () => post('weather', { pmEvent: 80, hours: 0.75 });

$('scenario').onchange = (e) => post('scenario', { id: e.target.value });
$('play').onclick = () => post('play', { on: !playing });
for (const x of SPEEDS) $('spd-' + x).onclick = () => post('speed', { x });
let modelOn = false;
$('model-toggle').onclick = () => { modelOn = !modelOn; post('model', { on: modelOn }); };

// ---- render ---------------------------------------------------------------
function render(f) {
  lastFrame = f;
  if (!!f.auto !== autoOn) {
    autoOn = !!f.auto;
    $('auto-toggle').textContent = `auto: ${autoOn ? 'on' : 'off'}`;
    $('auto-toggle').classList.toggle('on', autoOn);
  }
  playing = !!f.playing;
  $('clock').textContent = hhmm(f.t);
  syncUnits(f.units, f.selected);
  if (f.selected && [...sel.options].some((o) => o.value === f.selected)) sel.value = f.selected;

  const d = f.unit.detector;
  const st = $('state-chip');
  st.textContent = d.state;
  st.style.background = STATE_COLOR[d.state] ?? '#7a8290';
  const q = $('quality-chip');
  q.textContent = f.unit.quality;
  q.style.background = f.unit.quality === 'TRUSTED' ? '#2f9e6b' : f.unit.quality === 'CAUTION' ? '#e0a63a' : '#d9483c';

  const set = (id, v) => { $(id).textContent = v; };
  set('t-out-pm', num(f.weather.pm25Out, 0));
  set('t-in-pm', num(f.unit.pm25, 0));
  set('t-delta', num(f.unit.pm25 != null && f.weather.pm25Out != null ? f.unit.pm25 - f.weather.pm25Out : null, 0));
  set('t-t', `${num(f.unit.T)} / ${num(f.weather.Tout)}`);
  set('t-rh', `${num(f.unit.rh, 0)} / ${num(f.weather.rhOut, 0)}`);
  set('t-win', f.unit.open ? 'OPEN' : 'CLOSED');
  // severity on the value itself: a supervisor scanning the tiles should not need the badge
  const sev = (v) => (v == null ? '#dfe4ec' : v >= 55 ? '#e8604f' : v >= 25 ? '#e0b45a' : '#dfe4ec');
  $('t-out-pm').style.color = sev(f.weather.pm25Out);
  $('t-in-pm').style.color = sev(f.unit.pm25);
  // an opening is a state, not a health verdict: red when open, neutral when closed
  $('t-win').style.color = f.unit.open ? '#d9483c' : '#aab3c0';

  // Band: shade since the most recent window-open event while it is still open.
  const lastOpen = [...f.events].reverse().find((e) => e.state === 'OPEN');
  const band = f.unit.open && lastOpen ? [lastOpen.t, f.t] : null;
  const cv = $('chart');
  // Size the backing store to the CSS box (and the device pixel ratio) so the chart
  // is sharp and never wider than the dock.
  const cssW = Math.max(200, Math.floor(cv.clientWidth || 380));
  const cssH = Math.round(cssW * 0.52);
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (cv.width !== Math.round(cssW * dpr) || cv.height !== Math.round(cssH * dpr)) {
    cv.width = Math.round(cssW * dpr);
    cv.height = Math.round(cssH * dpr);
  }
  const ctx = cv.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // The same chart draws PM2.5, temperature or humidity; temperature is a first-class reading
  // here, not a side note in the tiles.
  const m = METRICS[metric];
  const plot = m.key
    ? { t: f.series.t, out: f.series[m.key[0]] ?? [], in: f.series[m.key[1]] ?? [] }
    : f.series;
  drawChart(ctx, {
    w: cssW, h: cssH,
    series: plot,
    bound: m.key ? [] : (f.series.bound ?? []),
    band,
    now: f.t,
    strip: f.events.filter((e) => e.state !== 'OPEN').map((e) => ({ t: e.t, state: e.state })),
    max: m.max,
    gridLines: m.grid,
    digits: m.digits,
    unit: m.key === 'temp' ? '°C' : m.key === 'rh' ? '% RH' : 'µg/m³',
    // baselines are concentrations; they mean nothing on the temperature or humidity scale
    baseIn: m.key ? null : f.unit.detector.baseIn,
    baseOut: m.key ? null : f.unit.detector.baseOut,
  });

  const tl = $('timeline');
  tl.replaceChildren(...f.events.map((e) => {
    const li = document.createElement('li');
    if (e.note) {
      li.style.color = '#7db8ff';
      li.textContent = `${hms(e.t)} · ${e.unitId === 'AUTO' ? 'auto' : 'operator'} · ${e.note}`;
    } else {
      li.style.color = STATE_COLOR[e.state] ?? '#aab3c0';
      li.textContent = `${hms(e.t)} · ${String(e.state).replace(/_/g, ' ')}${e.unitId ? ' · ' + e.unitId : ''}`;
    }
    return li;
  }));
  tl.scrollTop = tl.scrollHeight;

  set('trust-q', `Quality: ${f.unit.quality}`);
  set('trust-flags', f.unit.flags.length ? f.unit.flags.map(word).join(' · ') : 'no flags');
  set('trust-det',
    `detector ${String(d.state).replace(/_/g, ' ')} since ${hms(d.since)} · baseline in ${num(d.baseIn)} · out ${num(d.baseOut)} µg/m³`);

  const a = f.actuators;
  $('win-open').classList.toggle('on', !!a.window);
  $('win-close').classList.toggle('on', !a.window);
  for (const id of ['P1', 'P2']) {
    $(id.toLowerCase() + '-open').classList.toggle('on', !!a.doors[id]);
    $(id.toLowerCase() + '-close').classList.toggle('on', !a.doors[id]);
  }
  const fan = $('fan'), wind = $('wind');
  if (document.activeElement !== fan) { fan.value = a.fan; $('fan-val').textContent = `${a.fan} %`; }
  if (document.activeElement !== wind && f.weather?.wind != null) {
    wind.value = f.weather.wind;
    $('wind-val').textContent = `${f.weather.wind.toFixed(1)} m/s`;
  }
  for (const id of MACHINES) $('m-' + id).checked = !!a.machines[id];
  $('play').textContent = playing ? '⏸ pause' : '▶ play';
  for (const x of SPEEDS) $('spd-' + x).classList.toggle('on', f.speed === x);
  if ([...$('scenario').options].some((o) => o.value === f.scenario)) $('scenario').value = f.scenario;
  renderAlert(f);
  renderEvidence(f);
  renderChips(f);
}

// ---- evidence checklist and link chips (report v2 Fig. 5) ------------------
const EV_LABELS = [
  'outdoor PM above its baseline',
  'an opening is open',
  'indoor rising against its baseline',
  'indoor within the model bound',
  'data quality trusted',
];

function renderEvidence(f) {
  const ev = f.unit.detector.evidence ?? [false, false, false, false, true];
  const n = ev.filter(Boolean).length;
  $('ev-count').textContent = `${n} of ${ev.length}`;
  $('ev-list').replaceChildren(...ev.map((on, i) => {
    const li = document.createElement('li');
    li.className = on ? 'on' : 'off';
    li.textContent = `${on ? '✓' : '○'} ${EV_LABELS[i]}`;
    return li;
  }));
  // the numbers behind the ordinal checklist, so it can be verified rather than trusted
  const d = f.unit.detector;
  const pm = (v) => (v == null ? '—' : Math.round(v));
  $('ev-margins').textContent =
    `out ${pm(f.weather.pm25Out)} vs base ${pm(d.baseOut)} · in ${pm(f.unit.pm25)} vs bound ${pm(d.cUp)}`;
}

function renderChips(f) {
  const link = $('link-chip');
  const connected = !!f.link?.connected;
  link.textContent = connected ? 'live · gateway' : 'live · local';
  link.className = `tag ${connected ? 'ok' : 'warn'}`;

  const gw = $('gw-chip');
  const n = f.link?.gatewayEvents ?? 0;
  const age = f.link?.lastEventAt ? Math.round((Date.now() - f.link.lastEventAt) / 1000) : null;
  gw.textContent = n ? `gateway · ${n} events${age != null ? ` · ${age}s` : ''}` : 'gateway —';

  const fc = $('fc-chip');
  const b = $('model-toggle');
  b.textContent = `environment: ${f.modelMode ? 'model' : 'physics'}`;
  b.classList.toggle('on', !!f.modelMode);
  if (f.forecast && f.forecast.pm25_lead != null) {
    const lo = f.forecast.lo != null ? Math.round(f.forecast.lo) : null;
    const hi = f.forecast.hi != null ? Math.round(f.forecast.hi) : null;
    const lead = f.forecast.lead_h ?? 1;
    fc.textContent = `${lead}-h forecast ${Math.round(f.forecast.pm25_lead)}${lo != null ? ` (${lo}–${hi})` : ''} µg/m³`
      + (f.forecast.rmse != null ? ` · RMSE ${Math.round(f.forecast.rmse)}` : '');
  } else {
    fc.textContent = 'forecast —';
  }
}

// ---- operator console ------------------------------------------------------
// The point of this panel is that a person is in the loop: an alert explains itself,
// offers the actions that would fix it, and then shows whether the plant obeyed.
const ALERT_TEXT = {
  OUTDOOR_HIGH: 'Outdoor dust is high; the room is still protected.',
  INGRESS_RISK: 'Outdoor dust is high while W1 is open — ingress is likely.',
  INGRESS_OPEN: 'Indoor dust is rising with W1 open: dust is coming in from outside.',
  INGRESS_LEAK: 'Indoor dust is rising with every opening closed: infiltration through the envelope.',
  INDOOR_SOURCE: 'Indoor dust is above the recent outdoor maximum: source inside the room.',
  RECOVERY: 'The source has stopped and the room is decaying back to normal.',
  DATA_FAULT: 'The sensor is not producing trustworthy data; decisions are unsafe until it recovers.',
};
const NEEDS_ACTION = new Set(['INGRESS_RISK', 'INGRESS_OPEN', 'INGRESS_LEAK', 'INDOOR_SOURCE', 'DATA_FAULT']);

let pending = null;   // { label, expect, at }
let ackedSince = -1;  // detector.since that the operator acknowledged
let lastAlertKey = '';
let resolved = null;  // { at, title, body, text } — what the operator just did

function actionsFor(f) {
  const closeW = { label: 'Close W1', run: () => post('window', { open: false }), expect: (fr) => fr.actuators.window === false };
  const purge = { label: 'Start extractor', run: () => post('fan', { pct: 100 }), expect: (fr) => fr.actuators.fan >= 95 };
  const stopAll = {
    label: 'Stop machines',
    run: () => MACHINES.forEach((id) => post('machine', { id, on: false })),
    expect: (fr) => MACHINES.every((id) => !fr.actuators.machines[id]),
  };
  switch (f.unit.detector.state) {
    case 'INGRESS_RISK': return [closeW, purge];
    case 'INGRESS_OPEN': return [purge, closeW];
    case 'INGRESS_LEAK': return [purge];
    case 'INDOOR_SOURCE': return [stopAll, purge];
    case 'DATA_FAULT': return [{ label: 'Acknowledge', run: () => {}, expect: () => true }];
    default: return [];
  }
}

// Comfort has its own call-to-action set: the same actuators, chosen by what the room needs.
function comfortActions(c) {
  const openW = { label: 'Open W1', run: () => post('window', { open: true }), expect: (fr) => fr.actuators.window === true };
  const closeW = { label: 'Close W1', run: () => post('window', { open: false }), expect: (fr) => fr.actuators.window === false };
  const fan100 = { label: 'Start extractor', run: () => post('fan', { pct: 100 }), expect: (fr) => fr.actuators.fan >= 95 };
  const fan60 = { label: 'Extractor 60 %', run: () => post('fan', { pct: 60 }), expect: (fr) => fr.actuators.fan >= 55 };
  const fanOff = { label: 'Stop extractor', run: () => post('fan', { pct: 0 }), expect: (fr) => fr.actuators.fan === 0 };
  const auto = {
    label: 'Handle it automatically',
    run: () => { autoOn = true; $('auto-toggle').textContent = 'auto: on'; $('auto-toggle').classList.add('on'); post('auto', { on: true }); },
    expect: (fr) => fr.auto === true,
  };
  switch (c.advice) {
    case 'open': return [openW, fan60, auto];
    case 'ventilate': return [openW, fan100, auto];
    case 'dry': return [closeW, fan100, auto];
    case 'close': return [closeW, fanOff, auto];
    case 'fan': return [fan100, auto];
    default: return [auto];
  }
}

/** Minutes for the room to fall to 40 % of its current excess, from the live air-exchange rate. */
function purgeEta(f) {
  const ach = Math.max(0.3, f.zone.ach ?? 0.3);
  const tauMin = 60 / (ach + 0.3);
  return Math.round(tauMin * Math.log(1 / 0.4));
}

function renderAlert(f) {
  const box = $('alert');
  const state = f.unit.detector.state;
  const key = `${state}:${f.unit.detector.since}:${f.unit.id}`;
  const needs = NEEDS_ACTION.has(state) && f.unit.detector.since !== ackedSince;
  const showResolved = resolved && Date.now() - resolved.at < 9000;
  const comfort = f.zone?.comfort;
  const comfortNeeds = !needs && !showResolved && comfort && !comfort.ok;

  if (!needs && !showResolved) {
    if (!comfortNeeds) {
      box.hidden = true;
      lastAlertKey = key;
      return;
    }
    // No dust alarm, but the room is out of band: temperature and humidity get their own card.
    box.hidden = false;
    const cKey = `comfort:${comfort.flags.join()}:${Math.round(f.t / 60)}`;
    $('a-sev').textContent = comfort.flags.join(' + ').toUpperCase();
    $('a-sev').style.background = comfort.flags.includes('hot') ? '#e0a63a'
      : comfort.flags.includes('humid') ? '#3f8fd0' : '#8a5cd6';
    $('a-title').textContent = `${f.zone.id} · ${comfort.flags.includes('hot') ? 'too warm' : comfort.flags.includes('humid') ? 'too humid' : comfort.flags.includes('cold') ? 'too cold' : 'too dry'}`;
    $('a-body').innerHTML =
      `<span class="a-line"><b>${f.zone.T}</b> °C · <b>${f.zone.rh}</b> % RH indoor — band ${comfort.tBand[0]}–${comfort.tBand[1]} °C, ${comfort.rhBand[0]}–${comfort.rhBand[1]} %</span>`
      + `<span class="a-line">outside ${comfort.tOut} °C · ${comfort.rhOut} % RH · dew point ${comfort.dew} °C · ${f.zone.ach} ACH</span>`
      + `<span class="a-line">${comfort.advice === 'open' ? 'outside air is cooler — venting will cool the room'
        : comfort.advice === 'ventilate' ? 'outside air is drier — venting will dry the room'
          : comfort.advice === 'dry' ? 'outside air is damper — keep openings shut and run the extractor'
            : comfort.advice === 'close' ? 'close the openings and stop the extractor to hold the heat'
              : 'run the extractor to move the air'}</span>`;
    if (cKey !== lastAlertKey) {
      lastAlertKey = cKey;
      $('a-actions').replaceChildren(...comfortActions(comfort).map((a) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = a.label;
        b.onclick = () => { a.run(); pending = { label: a.label, expect: a.expect, at: Date.now() }; paintResult(f); };
        return b;
      }));
    }
    $('a-result').hidden = true;
    return;
  }

  box.hidden = false;
  if (!needs && showResolved) {
    // The action worked and the state cleared: keep the card up long enough to read it.
    $('a-sev').textContent = 'ACTION TAKEN';
    $('a-sev').style.background = '#2f9e6b';
    $('a-title').textContent = resolved.title;
    $('a-body').textContent = resolved.body;
    $('a-actions').replaceChildren();
    const el = $('a-result');
    el.hidden = false;
    el.className = 'ok';
    el.textContent = resolved.text;
    return;
  }
  $('a-sev').textContent = state.replace(/_/g, ' ');
  $('a-sev').style.background = STATE_COLOR[state] ?? '#7a8290';
  $('a-title').textContent = `${f.unit.id} · ${ALERT_TEXT[state] ?? ''}`;

  const pm = (v) => (v == null ? '—' : v.toFixed(1));
  const eta = purgeEta(f);
  $('a-body').innerHTML =
    `<span class="a-line"><b>${pm(f.unit.pm25)}</b> indoor · <b>${pm(f.weather.pm25Out)}</b> outdoor µg/m³</span>`
    + `<span class="a-line">baseline ${pm(f.unit.detector.baseIn)} / ${pm(f.unit.detector.baseOut)} · W1 ${f.actuators.window ? 'open' : 'closed'} · fan ${f.actuators.fan} % · ${(f.zone.ach ?? 0.3).toFixed(2)} ACH</span>`
    + `<span class="a-line">at this rate a purge reaches 40 % in ≈ ${eta} min</span>`;

  if (key !== lastAlertKey) {
    lastAlertKey = key;
    const acts = $('a-actions');
    acts.replaceChildren(...actionsFor(f).map((a) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = a.label;
      b.onclick = () => {
        if (a.label === 'Acknowledge') { ackedSince = f.unit.detector.since; box.hidden = true; return; }
        a.run();
        pending = { label: a.label, expect: a.expect, at: Date.now() };
        paintResult(f);
      };
      return b;
    }));
  }
  paintResult(f);
}

function paintResult(f) {
  const el = $('a-result');
  if (!pending) { el.hidden = true; return; }
  el.hidden = false;
  if (Date.now() - pending.at > 30000) { el.hidden = true; pending = null; return; }
  let ok = false;
  try { ok = pending.expect(f); } catch { ok = false; }
  if (ok) {
    const extra = pending.label === 'Close W1'
      ? `W1 closed · ventilation ${(f.zone.ach ?? 0.3).toFixed(2)} ACH · ingress path shut`
      : pending.label === 'Start extractor'
        ? `extractor at ${f.actuators.fan}% · ventilation ${(f.zone.ach ?? 0.3).toFixed(2)} ACH · purge ≈ ${purgeEta(f)} min`
        : `${pending.label} applied`;
    el.textContent = `✓ confirmed — ${extra}`;
    el.className = 'ok';
    resolved = { at: Date.now(), title: `${f.unit.id} · ${pending.label}`, body: ALERT_TEXT[f.unit.detector.state] ?? '', text: el.textContent };
    pending = null;
  } else if (Date.now() - pending.at > 5000) {
    el.textContent = `… ${pending.label} sent, plant has not changed yet`;
    el.className = 'wait';
  } else {
    el.textContent = `→ ${pending.label} sent…`;
    el.className = 'wait';
  }
}

window.addEventListener('message', (e) => {
  if (e.origin !== location.origin) return;
  const f = e.data;
  if (f && f.type === 'frame') render(f);
});

if (mock) runMock();
else {
  // The parent may still be parsing the 28 MB asset when we boot: keep announcing
  // until a frame comes back (cheap, and it removes the load-order race).
  let gotFrame = false;
  window.addEventListener('message', (e) => {
    if (e.origin === location.origin && e.data?.type === 'frame') gotFrame = true;
  });
  const hi = setInterval(() => {
    if (gotFrame) return clearInterval(hi);
    send(window.parent, cmd('hello'));
  }, 1500);
}

// ---- standalone mock: a 2-minute series so the page demos and screenshots alone
function runMock() {
  const N = 120, t0 = 9 * 3600 + 15 * 60;
  const series = { t: [], out: [], in: [] };
  for (let i = 0; i < N; i++) {
    const out = 14 + 78 * Math.exp(-((i - 70) ** 2) / 420);                 // outdoor dust episode
    const ind = 8 + (i > 50 ? Math.min(46, (i - 50) * 1.2) : 0) * Math.exp(-Math.max(0, i - 95) / 28);
    series.t.push(t0 + i);
    series.out.push(+out.toFixed(1));
    series.in.push(+ind.toFixed(1));
  }
  const frame = {
    v: 1, type: 'frame', t: t0 + N - 1, hour: (t0 + N - 1) / 3600,
    scenario: 'S3', speed: 10, playing: true, selected: 'Unit_P1',
    weather: { Tout: 17.4, rhOut: 62, wOut: 0.0076, wind: 2.1, rain: 0, pm25Out: 88, pm10Out: 141, sunEl: 21.3 },
    zoneId: 'ATELIER',
    zone: { id: 'ATELIER', T: 21.8, rh: 51, pm25: 44, pm10: 97, condensing: false, ach: 2.3 },
    unit: {
      id: 'Unit_P1', pm25: 44, pm10: 97, T: 27.4, rh: 51, open: true, quality: 'CAUTION',
      flags: ['rh-high', 'fan-clean'],
      detector: { state: 'INGRESS_OPEN', since: t0 + 80, baseIn: 7.1, baseOut: 12.6 },
    },
    units: UNITS.map((id) => ({ id, zoneId: id === 'Node_OUT' ? 'EXT' : id.includes('_W') ? 'MAGASIN' : 'ATELIER', pm25: 44, T: 21.8, rh: 51, quality: 'TRUSTED', state: 'NORMAL' })),
    actuators: { window: true, doors: { P1: false, P2: false }, fan: 35, machines: { P1: false, P2: true, P3: false, P4: false } },
    events: [
      { t: t0 + 10, unitId: 'Unit_P1', state: 'OUTDOOR_HIGH', cin: 8.2, cout: 60.1 },
      { t: t0 + 50, unitId: 'W1', state: 'OPEN', cin: 9.0, cout: 88.4 },
      { t: t0 + 80, unitId: 'Unit_P1', state: 'INGRESS_OPEN', cin: 31.5, cout: 88.4 },
    ],
    series,
  };
  render(frame);
  let cur = N - 1;
  setInterval(() => {
    if (cur < N - 1) { cur++; frame.t = t0 + cur; frame.unit.pm25 = series.in[cur]; render(frame); }
  }, 1000);
}
