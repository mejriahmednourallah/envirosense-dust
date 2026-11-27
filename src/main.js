import { loadScene } from './scene.js';
import { makeActuators, STATE_COLOR } from './actuators.js';
import { createDustFX } from './dustfx.js';
import { Engine, DT } from './sim/engine.js';
import { parseInbound, send } from './bridge.js';
import { hhmm } from './sim/clock.js';

const canvas = document.querySelector('#view');
const dash = document.querySelector('#dash');
const el = (id) => document.getElementById(id);

const PRESETS = ['overview', 'magasin', 'atelier', 'bureau', 'window', 'outdoor', 'dashboard'];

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
el('dock-toggle').addEventListener('click', () => {
  const closed = document.body.classList.toggle('dock-closed');
  el('dock-toggle').setAttribute('aria-expanded', String(!closed));
});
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
  send(dash.contentWindow, engine.view(selected), location.origin);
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

  syncActuators(real);
  app.tick?.(real);
  app.renderer.render(app.scene, app.camera);

  publishAcc += real;
  if (publishAcc >= 1) { publishAcc = 0; publish(); }

  hudAcc += real;
  if (hudAcc >= 0.25) {
    hudAcc = 0;
    el('clock').textContent = hhmm(engine.t);
    el('speed').textContent = `${engine.speed}×`;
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
  get selected() { return selected; },
  select,
  send: (c) => { engine.apply(c); syncActuators(0, true); publish(); },
  ready: true,
};
