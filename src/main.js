import { loadScene } from './scene.js';
import { makeActuators, STATE_COLOR } from './actuators.js';
import { createDustFX } from './dustfx.js';
import { createLink } from './mqtt.js';
import { Engine, DT } from './sim/engine.js';
import { UNIT_IDS } from './sim/zones.js';
import { parseInbound, send } from './bridge.js';
import { hhmm } from './sim/clock.js';

const canvas = document.querySelector('#view');
const dash = document.querySelector('#dash');
const el = (id) => document.getElementById(id);

const PRESETS = ['overview', 'magasin', 'atelier', 'bureau', 'window', 'outdoor', 'dashboard', 'supervisor'];

const app = await loadScene(canvas);
const engine = new Engine({ seed: 11, startHour: 9, scenario: 'S3' });
engine.loadScenario('S3');

let actuators = null;
let dustFX = null;   // declared before the try: assigning inside it would hit the TDZ
try {
  actuators = makeActuators({ scene: app.scene, root: app.root, sun: app.sun, hemi: app.hemi });
  dustFX = createDustFX(app.scene);
} catch (err) {
  console.warn('actuators unavailable', err);
  (window.__errs ??= []).push(`actuators: ${err && err.message ? err.message : err}`);
}

let selected = 'Unit_P1';
let dashReady = false;
let publishAcc = 0;
let modelMode = false;

// ---- MQTT: telemetry out, gateway events and forecast in -------------------
const NODES = ['Node_OUT', ...UNIT_IDS];
let nodeIdx = 0;
let mqttAcc = 0;
let forecast = null;
let gateway = { lastEvent: null, lastEventAt: 0, events: 0 };

const link = createLink({
  onStatus: () => {},
  onEvent: (msg) => {
    gateway.events += 1;
    gateway.lastEvent = msg;
    gateway.lastEventAt = Date.now();
    // The gateway publishes one event per unit per cycle; the timeline only wants changes.
    if (gateway.lastClass?.get(msg.node) === msg.class) return;
    gateway.lastClass ??= new Map();
    gateway.lastClass.set(msg.node, msg.class);
    const map = { Opening: 'INGRESS_OPEN', Leak: 'INGRESS_LEAK', Source: 'INDOOR_SOURCE', Fault: 'DATA_FAULT', Mixed: 'INDOOR_SOURCE' };
    engine.eventLog.push({
      t: engine.t,
      unitId: msg.node ?? 'gateway',
      state: map[msg.class] ?? 'RECOVERY',
      cin: msg.ci ?? null,
      cout: msg.co ?? null,
      cUp: msg.c_up ?? null,
      evidence: msg.evidence ?? null,
      source: 'gateway',
    });
  },
  onForecast: (msg) => {
    forecast = { ...msg, at: Date.now() };
  },
});

function publishNextNode() {
  if (!link.connected) return;
  // The outdoor reference is the node the gateway's forecast needs, so it goes every cycle;
  // the indoor units rotate behind it.
  const id = nodeIdx % 2 === 0 ? 'Node_OUT' : NODES[1 + (nodeIdx % (NODES.length - 1))];
  nodeIdx += 1;
  const s = engine.units[id]?.sample;
  if (!s) return;
  const hh = Math.floor(engine.hour);
  const mm = Math.floor((engine.hour - hh) * 60);
  const ts = `2026-11-27T${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}:00Z`;
  try {
    link.publishTelemetry(id, {
      pm1: s.pm25 == null ? null : +(s.pm25 * 0.8).toFixed(1),
      pm25: s.pm25 == null ? null : +s.pm25.toFixed(1),
      pm4: s.pm25 == null ? null : +(s.pm25 * 1.2).toFixed(1),
      pm10: s.pm10 == null ? null : +s.pm10.toFixed(1),
      t: s.T == null ? null : +s.T.toFixed(1),
      rh: s.rh == null ? null : +s.rh.toFixed(1),
      open: s.open ? 1 : 0,
      st: s.st ?? 0,
      q: s.quality ?? 'TRUSTED',
      ts,
    });
  } catch (err) {
    (window.__errs ??= []).push(`mqtt: ${err.message}`);
  }
}

function toast(text, kind = 'info') {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = text;
  t.className = `show ${kind}`;
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => { t.className = ''; }, 3200);
}

// ---- HUD -------------------------------------------------------------------
const nav = el('presets');
for (const p of PRESETS) {
  const b = document.createElement('button');
  b.type = 'button';
  b.textContent = p;
  b.dataset.preset = p;
  b.addEventListener('click', () => app.go?.(p));
  nav.appendChild(b);
}
if (el('legend')) {
  el('legend').innerHTML = Object.entries(STATE_COLOR)
    .map(([k, v]) => `<span class="lg"><i style="background:${v}"></i>${k.replace(/_/g, ' ')}</span>`)
    .join('');
}
const setSupervisor = (on) => {
  document.body.classList.toggle('supervisor', on);
  el('dock-toggle').setAttribute('aria-expanded', String(!on));
};
el('dock-toggle').addEventListener('click', () => setSupervisor(!document.body.classList.contains('supervisor')));
el('sup-exit').addEventListener('click', () => setSupervisor(false));
el('sup-hide').addEventListener('click', () => { el('sup-bar').style.display = 'none'; });
el('dock-hide').addEventListener('click', () => {
  const closed = document.body.classList.toggle('dock-closed');
  el('dock-hide').textContent = closed ? '◧ show panel' : '◨ hide panel';
});
// Esc always gets you out of the zoomed view — no way to get stuck in the dashboard
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && document.body.classList.contains('supervisor')) setSupervisor(false);
});

// Panel width: drag the left edge, double-click resets, and the choice is remembered.
{
  const grip = el('dock-grip');
  const setW = (w) => document.body.style.setProperty('--dock-w', `${Math.round(w)}px`);
  const saved = Number(localStorage.getItem('dockW'));
  if (saved >= 420 && saved <= 1200) setW(saved);
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    grip.setPointerCapture(e.pointerId);
    document.body.classList.add('resizing');
    const move = (ev) => setW(Math.min(innerWidth * 0.92, Math.max(420, innerWidth - ev.clientX)));
    const up = () => {
      document.body.classList.remove('resizing');
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', up);
      localStorage.setItem('dockW', String(Math.round(el('dock').getBoundingClientRect().width)));
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', up);
  });
  grip.addEventListener('dblclick', () => { setW(560); localStorage.setItem('dockW', '560'); });
}
el('play-toggle').addEventListener('click', () => {
  engine.apply({ type: 'play', on: !engine.playing });
  el('play-toggle').textContent = engine.playing ? 'Pause' : 'Play';
});

// ---- picking ---------------------------------------------------------------
canvas.addEventListener('pointermove', (e) => {
  const id = app.pick?.(e.clientX, e.clientY);
  canvas.style.cursor = id ? 'pointer' : 'default';
});
canvas.addEventListener('pointerdown', (e) => {
  const id = app.pick?.(e.clientX, e.clientY);
  if (id) select(id);
});
el('legend')?.addEventListener('click', () => {});

function select(id) {
  selected = id;
  app.go?.(id);
  publish();
}

// ---- bridge ----------------------------------------------------------------
addEventListener('message', (e) => {
  if (e.origin !== location.origin) return;
  const c = parseInbound(e.data);
  if (!c) return;
  if (c.type === 'hello') { dashReady = true; publish(); return; }
  if (c.type === 'focus') { select(c.id); return; }
  if (c.type === 'camera') { app.go?.(c.preset); return; }
  engine.apply(c);
  if (c.type === 'model') {
    modelMode = !!c.on;
    toast(`Environment ${modelMode ? 'driven by the trained model' : 'driven by the physical weather model'}`, 'action');
  }
  const said = {
    window: `W1 ${c.open ? 'opened' : 'closed'}`,
    door: `door ${c.id} ${c.open ? 'opened' : 'closed'}`,
    fan: `extractor ${c.pct}%`,
    machine: `${c.id} ${c.on ? 'started' : 'stopped'}`,
    weather: 'weather override',
    scenario: `scenario ${c.id}`,
    inject: `fault injected`,
  }[c.type];
  if (said) {
    engine.eventLog.push({ t: engine.t, unitId: 'OPERATOR', state: 'ACTION', cin: engine.zones.ATELIER.pm25, cout: engine.weather.pm25, note: said });
    toast(`Operator · ${said}`, 'action');
  }
  syncActuators(0, true);
  publish();
});

function publish() {
  const f = engine.view(selected);
  f.link = { connected: link.connected, ...link.stats, gatewayEvents: gateway.events, lastEventAt: gateway.lastEventAt };
  f.forecast = forecast
    ? {
      pm25_lead: forecast.pm25_lead ?? forecast.pm25_30min ?? null,
      lead_h: forecast.lead_h ?? 1,
      lo: forecast.lo ?? null,
      hi: forecast.hi ?? null,
      rmse: forecast.rmse ?? null,
      model: forecast.model ?? null,
    }
    : null;
  // the desk laptop in the scene mirrors the panel, so a supervisor standing there reads the same
  actuators?.laptop?.set({
    state: f.unit.detector.state,
    pmIn: f.zone.pm25,
    pmOut: f.weather.pm25Out,
    t: f.zone.T,
    rh: f.zone.rh,
    auto: !!f.auto,
  });
  f.modelMode = modelMode;
  send(dash.contentWindow, f, location.origin);
}

// ---- actuator sync ---------------------------------------------------------
const seen = { window: null, doors: {}, fan: null, machines: {}, states: {} };

function syncActuators(dt, force = false) {
  if (!actuators) return;
  const w = engine.openings.W1.open;
  if (force || w !== seen.window) { actuators.win?.set(w); seen.window = w; }
  for (const id of ['P1', 'P2']) {
    const open = engine.openings[id].open;
    if (force || open !== seen.doors[id]) { actuators.doors?.[id]?.set(open); seen.doors[id] = open; }
  }
  if (force || engine.fan.pct !== seen.fan) { actuators.fan?.set(engine.fan.pct); seen.fan = engine.fan.pct; }
  for (const id of ['P1', 'P2', 'P3', 'P4']) {
    const on = engine.machines[id].on;
    if (force || on !== seen.machines[id]) { actuators.machines?.[id]?.set(on); seen.machines[id] = on; }
  }
  for (const [id, det] of Object.entries(engine.detectors)) {
    if (force || det.state !== seen.states[id]) {
      actuators.units?.setState?.(id, det.state);
      seen.states[id] = det.state;
    }
  }
  for (const [id, u] of Object.entries(engine.units)) {
    if (u.sample) actuators.units?.setReading?.(id, { pm25: u.sample.pm25, quality: u.sample.quality });
  }
  actuators.applySky?.({ hour: engine.hour, rain: engine.weather.rain });
  actuators.update?.(dt, engine.t);
  dustFX?.update(dt, {
    ATELIER: engine.zones.ATELIER.pm25,
    MAGASIN: engine.zones.MAGASIN.pm25,
  }, {
    ATELIER: engine.ach?.ATELIER ?? 0.3,
    MAGASIN: engine.ach?.MAGASIN ?? 0.3,
  });
}

// ---- loop ------------------------------------------------------------------
let last = performance.now();
let acc = 0;
let hudAcc = 0;

function frame(now) {
  try {
    step(now);
  } catch (err) {
    (window.__errs ??= []).push(`frame: ${err && err.message ? err.message : err}`);
    throw err;
  }
  requestAnimationFrame(frame);
}

function step(now) {
  // 0.35 s clamp: a throttled/background tab still advances instead of stalling.
  const real = Math.min(0.35, (now - last) / 1000);
  last = now;

  if (engine.playing) {
    acc += real * engine.speed;
    let steps = 0;
    while (acc >= DT && steps < 400) {
      engine.tick(DT);
      engine.stepPhysics(DT);
      acc -= DT;
      steps += 1;
    }
  }

  // model mode: hand the forecast to the weather model, which relaxes toward it inside its own step
  const fcValue = forecast ? (forecast.pm25_lead ?? forecast.pm25_30min) : null;
  engine.weather.externalTarget = modelMode && Number.isFinite(fcValue) ? fcValue : null;

  mqttAcc += real;
  if (mqttAcc >= 0.34) { mqttAcc = 0; publishNextNode(); }

  syncActuators(real);
  app.tick?.(real);
  // nothing on screen to draw while the 3D sheet is hidden; keeps the zoomed dashboard smooth
  if (!document.body.classList.contains('supervisor')) app.renderer.render(app.scene, app.camera);

  publishAcc += real;
  if (publishAcc >= 1) { publishAcc = 0; publish(); }

  hudAcc += real;
  if (hudAcc >= 0.25) {
    hudAcc = 0;
    el('clock').textContent = hhmm(engine.t);
    // say what the multiplier belongs to: the header must never look like a live plant clock
    el('speed').textContent = `simulation · ${engine.speed}×`;
    const state = engine.detectors[selected]?.state ?? engine.view(selected).unit.detector.state;
    const chip = el('state-chip');
    chip.textContent = state.replace(/_/g, ' ');
    chip.style.background = STATE_COLOR[state] ?? '#555';
    const q = engine.units[selected]?.sample?.quality ?? 'TRUSTED';
    el('quality-chip').textContent = q;
  }

}
requestAnimationFrame(frame);

el('loading')?.remove();
window.__app = {
  ...app,
  engine,
  actuators,
  dustFX,
  link,
  get forecast() { return forecast; },
  get modelMode() { return modelMode; },
  get selected() { return selected; },
  select,
  send: (c) => { engine.apply(c); syncActuators(0, true); publish(); },
  ready: true,
};
