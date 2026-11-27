import { ZONES, ZONE_IDS, ENTITIES, UNIT_IDS, lightW } from './zones.js';
import { Rng } from './prng.js';
import { hourOfDay, hhmmss } from './clock.js';
import { Weather } from './weather.js';
import { buildNetwork } from './airflow.js';
import { stepThermal, solarGainW } from './thermal.js';
import { stepDust } from './dust.js';
import { rhFromW, dewPoint } from './psychro.js';
import { sps30, sht31, quality } from './sensors.js';
import { Detector, minuteMedian } from './detector.js';
import { SCENARIOS } from './scenarios.js';

export const DT = 5;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

const MACHINE_ZONE = { P1: 'ATELIER', P2: 'ATELIER', P3: 'ATELIER', P4: 'ATELIER' };
const OCCUPANTS = { MAGASIN: [8, 18, 0], ATELIER: [7, 17, 1], BUREAU: [8, 18, 1] }; // [from, to, count]

export class Engine {
  constructor({ seed = 1, startHour = 9, scenario = 'live' } = {}) {
    this.seed = seed;
    this.startHour = startHour;
    this.t = startHour * 3600;
    this.t0 = this.t;
    this.playing = true;
    this.speed = 10;
    this.scenario = scenario;
    this.queue = [];
    this.applied = [];
    this.eventLog = [];
    this.boundByZone = {};
    this.accMinute = 0;
    this.sensRng = new Rng(seed + 31);
    this.weather = new Weather({ seed });
    this.zones = {};
    this.series = {};
    for (const id of ZONE_IDS) {
      this.zones[id] = { id, T: 19.5, w: 0.008, pm25: 4.8, pm10: 7.7 };
      this.series[id] = { t: [], out: [], in: [] };
    }
    this.openings = { W1: { open: false, since: null }, P1: { open: false, since: null }, P2: { open: false, since: null } };
    this.machines = { P1: { on: false }, P2: { on: false }, P3: { on: false }, P4: { on: false } };
    this.fan = { pct: 0 };
    this.fanCleanUntil = 0;
    this.units = {};
    this.detectors = {};
    this.auto = false;   // automatic control: comfort and ingress handled without an operator
    for (const id of UNIT_IDS) {
      this.units[id] = {
        id, zone: ENTITIES[id].zone,
        bias: { gain: this.sensRng.gauss() * 0.05, offset: this.sensRng.gauss() * 1 },
        heatK: 0.35, sample: null, minute: [], fault: null,
      };
      this.detectors[id] = new Detector(id);
    }
    this.units.Node_OUT = { id: 'Node_OUT', zone: 'EXT', bias: { gain: 0, offset: 0 }, heatK: 0.1, sample: null, minute: [], fault: null };
    this.units.Node_IN = { id: 'Node_IN', zone: 'ATELIER', bias: { gain: 0, offset: 0 }, heatK: 0.35, sample: null, minute: [], fault: null };
    this.ach = { MAGASIN: 0.3, ATELIER: 0.3, BUREAU: 0.3 };
  }

  get hour() { return hourOfDay(this.t); }

  plan({ at, cmd }) {
    this.queue.push({ at, cmd });
    this.queue.sort((a, b) => a.at - b.at);
  }

  loadScenario(id) {
    const s = SCENARIOS[id] ?? SCENARIOS.S1;
    this.scenario = id;
    this.t = this.startHour * 3600;
    this.t0 = this.t;
    this.playing = true;
    this.applied = [];
    this.eventLog = [];
    this.boundByZone = {};
    this.accMinute = 0;
    this.queue = s.commands.map((c) => ({ at: this.t + c.at, cmd: c.cmd }));
    this.queue.sort((a, b) => a.at - b.at);
    this.weather = new Weather({ seed: this.seed });
    this.sensRng = new Rng(this.seed + 31);
    this.openings = { W1: { open: false, since: null }, P1: { open: false, since: null }, P2: { open: false, since: null } };
    this.fan = { pct: 0 };
    this.fanCleanUntil = 0;
    this.auto = false;
    for (const m of Object.values(this.machines)) m.on = false;
    for (const z of ZONE_IDS) {
      this.zones[z] = { id: z, T: 19.5, w: 0.008, pm25: 4.8, pm10: 7.7 };
      this.series[z] = { t: [], out: [], in: [] };
    }
    for (const [uid, u] of Object.entries(this.units)) {
      u.sample = null; u.minute = []; u.fault = null; u.drift = 0;
      if (UNIT_IDS.includes(uid)) this.detectors[uid] = new Detector(uid);
    }
  }

  tick(dt = DT) {
    this.t += dt;
    while (this.queue.length && this.queue[0].at <= this.t) {
      const { cmd } = this.queue.shift();
      this.apply(cmd);
      this.applied.push(cmd);
    }
  }

  apply(c) {
    switch (c.type) {
      case 'window':
        this.openings.W1 = { open: !!c.open, since: this.t };
        this.refreshFlows();
        this.eventLog.push({ t: this.t, unitId: 'W1', state: c.open ? 'OPEN' : 'CLOSE', cin: this.zones.ATELIER.pm25, cout: this.weather.pm25 });
        break;
      case 'door':
        this.openings[c.id] = { open: !!c.open, since: this.t };
        this.refreshFlows();
        this.eventLog.push({ t: this.t, unitId: c.id, state: c.open ? 'OPEN' : 'CLOSE', cin: this.zones.ATELIER.pm25, cout: this.weather.pm25 });
        break;
      case 'fan':
        this.fan.pct = clamp(Number(c.pct) || 0, 0, 100);
        this.refreshFlows();
        break;
      case 'machine':
        if (this.machines[c.id]) this.machines[c.id].on = !!c.on;
        break;
      case 'weather':
        this.weather.inject(c);
        break;
      case 'play':
        this.playing = !!c.on;
        break;
      case 'speed':
        this.speed = clamp(Number(c.x) || 1, 1, 120);
        break;
      case 'inject':
        this.inject(c);
        break;
      case 'auto':
        // the plant looks after itself: same commands, but chosen by the comfort/ingress rules
        this.auto = !!c.on;
        this.eventLog.push({ t: this.t, unitId: 'AUTO', state: 'ACTION', note: `auto control ${this.auto ? 'on' : 'off'}` });
        break;
      case 'scenario':
        this.loadScenario(c.id);
        break;
      default:
        break;
    }
  }

  inject({ fault, target, minutes = 20 }) {
    if (fault === 'fanClean') {
      this.fanCleanUntil = this.t + 60;
      return;
    }
    const u = this.units[target];
    if (!u) return;
    u.fault = { kind: fault, until: this.t + minutes * 60 };
    if (fault === 'drift') u.drift = 0;
  }

  internalGainW(zoneId) {
    let w = 0;
    for (const [id, m] of Object.entries(this.machines)) if (m.on && MACHINE_ZONE[id] === zoneId) w += 800;
    const [from, to, n] = OCCUPANTS[zoneId];
    if (this.hour >= from && this.hour < to) w += 100 * n;
    return w;
  }

  wGen(zoneId) {
    const [from, to, n] = OCCUPANTS[zoneId];
    if (this.hour < from || this.hour >= to) return 0;
    return (50 / 3600 / 1000) * n; // 50 g/h per person -> kg/s
  }

  machineDust(zoneId, zone) {
    let active = 0;
    for (const [id, m] of Object.entries(this.machines)) if (m.on && MACHINE_ZONE[id] === zoneId) active++;
    // Report §IX-A: an indoor source adds about 150 µg/m³/h (S4, S7).
    return (active * 150 * zone.V) / 3600; // µg/s
  }

  inflowsFor(net, id) {
    const direct = net.inflows?.[id];
    if (direct && direct.length && direct[0].from) return direct;
    return (net.links ?? []).filter((l) => l.to === id);
  }

  /** Recompute the ventilation network only. An actuator must show its effect even when paused. */
  refreshFlows() {
    const geom = {};
    for (const id of ZONE_IDS) geom[id] = { ...ZONES[id], T: this.zones[id].T, w: this.zones[id].w };
    const net = buildNetwork({ zones: geom, openings: this.openings, fan: this.fan, weather: this.weather });
    this.ach = net.ach ?? this.ach;
    return net;
  }

  stepPhysics(dt = DT) {
    const hour = this.hour;
    this.weather.step(dt, hour);
    // buildNetwork needs geometry (V) *and* live temperature: merge the table with the state.
    const net = this.refreshFlows();

    for (const id of ZONE_IDS) {
      const z = ZONES[id];
      const links = this.inflowsFor(net, id);
      const inflows = links.map((a) => ({ Q: a.Q, T: a.T, w: this.weather.wOut }));
      const next = stepThermal(this.zones[id], dt, {
        zone: z,
        Tout: this.weather.Tout,
        wOut: this.weather.wOut,
        inflows,
        Qint: this.internalGainW(id) + lightW(z, hour),
        solar: solarGainW(z, this.weather.sunEl),
        wGen: this.wGen(id),
      });
      const dustIn = links.map((a) => ({
        Q: a.Q,
        P: a.P ?? 0.8,
        C: a.from === 'EXT' ? this.weather.pm25 : (this.zones[a.from]?.pm25 ?? this.weather.pm25),
      }));
      const d = stepDust(this.zones[id], dt, {
        V: z.V, inflows: dustIn, Qout: net.totQ?.[id] ?? 0.3 * z.V / 3600, k: 0.3, G: this.machineDust(id, z),
      });
      this.zones[id].T = next.T;
      this.zones[id].w = next.w;
      this.zones[id].pm25 = d.pm25;
      this.zones[id].pm10 = d.pm25 * (this.machineDust(id, z) > 0 ? 2.2 : 1.6);
    }

    this.sampleSensors(dt);
    this.detect(dt);
    this.pushSeries(dt);
  }

  openPathFor(unit) {
    if (unit.zone === 'ATELIER') return this.openings.W1.open;
    if (unit.zone === 'MAGASIN') return this.openings.P1.open && this.openings.W1.open;
    return false;
  }

  faultActive(id) {
    const f = this.units[id]?.fault;
    if (!f) return null;
    if (this.t >= f.until) { this.units[id].fault = null; return null; }
    return f.kind;
  }

  sampleSensors(dt) {
    const fanClean = this.t < this.fanCleanUntil;
    const startupMask = this.t - this.t0 < 60;   // report v2: 60 s start-up mask after power-on
    const takeOut = this.units.Node_OUT;
    {
      const rh = rhFromW(this.weather.Tout, this.weather.wOut);
      const s = sps30(this.weather.pm25, takeOut.bias, rh, this.sensRng, { fanClean });
      const t = sht31(this.weather.Tout, rh, { heatK: 0.1, rng: this.sensRng });
      const q = quality({ T: t.T, rh: t.rh, fanClean: s.fanClean, startupMask });
      takeOut.sample = { ...s, T: t.T, rh: t.rh, quality: q.status, flags: q.flags, open: false, st: 0, startupMask };
      takeOut.minute.push(s.pm25 ?? this.weather.pm25);
      if (takeOut.minute.length > 12) takeOut.minute.shift();
    }

    for (const id of ['Node_IN', ...UNIT_IDS]) {
      const u = this.units[id];
      const zone = this.zones[u.zone];
      const rhTrue = rhFromW(zone.T, zone.w);
      const fault = this.faultActive(id);
      // 'drift' creeps the offset over hours without touching the quality class (scenario S10)
      if (fault === 'drift') u.drift = (u.drift ?? 0) + 0.0015 * (dt / 60);
      const s = sps30(zone.pm25, u.bias, rhTrue, this.sensRng, { fanClean });
      const t = sht31(zone.T, rhTrue, { heatK: u.heatK, rng: this.sensRng });
      const q = quality({ T: t.T, rh: t.rh, fanClean: s.fanClean, stuck: fault === 'stuck' });
      const stuckValue = u.sample && u.sample.pm25 != null ? u.sample.pm25 : zone.pm25;
      const driftOffset = u.drift ?? 0;
      const pm25 = fault === 'dropout' ? null : fault === 'stuck' ? stuckValue : (s.pm25 == null ? null : s.pm25 + driftOffset);
      u.sample = {
        pm25,
        pm10: pm25 == null ? null : pm25 * 1.6,
        T: t.T,
        rh: fault === 'dropout' ? null : t.rh,
        quality: fault && fault !== 'drift' ? 'UNTRUSTED' : q.status,
        flags: fault && fault !== 'drift' ? [...q.flags, `fault:${fault}`] : (driftOffset > 0.5 ? [...q.flags, 'offset-creep'] : q.flags),
        open: this.openPathFor(u),
        st: fault === 'dropout' ? 4 : fault === 'stuck' ? 8 : 0,
        startupMask,
      };
      u.minute.push(pm25 ?? stuckValue);
      if (u.minute.length > 12) u.minute.shift();
    }
  }

  detect(dt) {
    this.accMinute += dt;
    if (this.accMinute < 60) return;
    this.accMinute = 0;
    const cout = minuteMedian(this.units.Node_OUT.minute);
    // RH > 90 % at the outdoor reference suspends classification everywhere (report v2, Table VIII)
    const outRH = this.units.Node_OUT.sample?.rh ?? 0;
    const outRHHigh = outRH > 90;
    const before = new Map(UNIT_IDS.map((id) => [id, this.detectors[id].events?.length ?? 0]));
    for (const id of UNIT_IDS) {
      const u = this.units[id];
      const cin = minuteMedian(u.minute);
      const q = u.sample?.quality;
      // an offset creep degrades accuracy but the samples are still usable
      const faultKind = this.units[id].fault?.kind;
      const trusted = q !== 'UNTRUSTED' && (!faultKind || faultKind === 'drift');
      const fastFault = q === 'UNTRUSTED' || outRHHigh || (u.sample?.st ?? 0) !== 0;
      this.detectors[id].update({ t: this.t, cin, cout, open: !!u.sample?.open, trusted, fastFault });
      const evs = this.detectors[id].events ?? [];
      this.boundByZone[u.zone] = this.detectors[id].cUp;
      for (let i = before.get(id); i < evs.length; i++) {
        const e = evs[i];
        this.eventLog.push({
          t: e.t ?? this.t,
          unitId: id,
          state: e.state,
          cin: e.cin ?? cin,
          cout: e.cout ?? cout,
          cUp: e.cUp ?? null,
          evidence: e.evidence ?? null,
        });
      }
    }
    this.autoControl();
  }

  // One rule per minute, same vocabulary as the operator: close what lets dust in, open what
  // cools, run the extractor to dry or purge. Every decision is logged with its reason.
  autoControl() {
    if (!this.auto) return;
    const c = this.zoneView('ATELIER').comfort;
    // Any dust-from-outside state is the same problem: shut what lets it in, then dilute.
    // Splitting on the exact label let a window stay open while its units read LEAK.
    const dusty = ['Unit_W1', 'Unit_W2', 'Unit_W3', 'Unit_W4']
      .some((id) => ['INGRESS_OPEN', 'INGRESS_RISK', 'INGRESS_LEAK'].includes(this.detectors[id].state));
    const source = ['Unit_P1', 'Unit_P2', 'Unit_P3', 'Unit_P4']
      .some((id) => this.detectors[id].state === 'INDOOR_SOURCE');
    const acts = [];
    if (dusty) {
      if (this.openings.W1.open) acts.push({ type: 'window', open: false, why: 'close W1 — dust coming in' });
      if (this.fan.pct < 100) acts.push({ type: 'fan', pct: 100, why: 'extractor 100 % — purging ingress' });
    } else if (source) {
      for (const id of ['P1', 'P2', 'P3', 'P4']) {
        if (this.machines[id].on) acts.push({ type: 'machine', id, on: false, why: `machine ${id} off — indoor source` });
      }
      if (this.fan.pct < 100) acts.push({ type: 'fan', pct: 100, why: 'extractor 100 % — clearing the source' });
    } else if (c.flags.includes('hot')) {
      if (c.advice === 'open' && !this.openings.W1.open) acts.push({ type: 'window', open: true, why: `open W1 — ${c.tOut} °C outside, cooling` });
      if (this.fan.pct < 60) acts.push({ type: 'fan', pct: 60, why: 'extractor 60 % — heat removal' });
    } else if (c.flags.includes('humid')) {
      if (c.advice === 'ventilate' && !this.openings.W1.open) acts.push({ type: 'window', open: true, why: 'open W1 — drier outside' });
      if (this.fan.pct < 100) acts.push({ type: 'fan', pct: 100, why: 'extractor 100 % — drying the room' });
    } else if (c.flags.includes('cold')) {
      if (this.openings.W1.open) acts.push({ type: 'window', open: false, why: 'close W1 — losing heat' });
      if (this.fan.pct > 0) acts.push({ type: 'fan', pct: 0, why: 'extractor off — losing heat' });
    }
    for (const a of acts) {
      this.apply(a);
      // the panel prefixes the actor, so the note carries only the reason
      this.eventLog.push({ t: this.t, unitId: 'AUTO', state: 'ACTION', cin: this.zones.ATELIER.pm25, cout: this.weather.pm25, note: a.why });
    }
  }

  pushSeries(dt) {
    this.accMinuteSeries = (this.accMinuteSeries ?? 0) + dt;
    if (this.accMinuteSeries < 60) return;
    this.accMinuteSeries = 0;
    for (const z of ZONE_IDS) {
      const s = this.series[z];
      s.t.push(this.t);
      s.out.push(Number(this.weather.pm25.toFixed(2)));
      s.in.push(Number(this.zones[z].pm25.toFixed(2)));
      s.tOut = s.tOut ?? []; s.tIn = s.tIn ?? []; s.rhOut = s.rhOut ?? []; s.rhIn = s.rhIn ?? [];
      s.tOut.push(Number(this.weather.Tout.toFixed(2)));
      s.tIn.push(Number(this.zones[z].T.toFixed(2)));
      s.rhOut.push(Number(rhFromW(this.weather.Tout, this.weather.wOut).toFixed(1)));
      s.rhIn.push(Number(rhFromW(this.zones[z].T, this.zones[z].w).toFixed(1)));
      s.bound = s.bound ?? [];
      s.bound.push(this.boundByZone?.[z] == null ? null : Number(this.boundByZone[z].toFixed(1)));
      if (s.t.length > 300) {
        for (const k of ['t', 'out', 'in', 'bound', 'tOut', 'tIn', 'rhOut', 'rhIn']) s[k].shift();
      }
    }
  }

  zoneView(id) {
    const z = this.zones[id];
    const rhIn = rhFromW(z.T, z.w);
    const rhOut = rhFromW(this.weather.Tout, this.weather.wOut);
    // Comfort is a model of its own: temperature and humidity have thresholds, flags and a
    // recommended action — they are not decoration next to the dust reading.
    const hot = z.T > 26, cold = z.T < 17, humid = rhIn > 65, dry = rhIn < 30;
    const flags = [hot && 'hot', cold && 'cold', humid && 'humid', dry && 'dry'].filter(Boolean);
    let advice = 'none';
    if (hot) advice = this.weather.Tout < z.T - 1 ? 'open' : 'fan';
    else if (humid) advice = rhOut < rhIn - 5 ? 'ventilate' : 'dry';
    else if (cold) advice = 'close';
    else if (dry) advice = 'fan';
    return {
      id,
      T: +z.T.toFixed(1),
      rh: Math.round(rhIn),
      pm25: +z.pm25.toFixed(1),
      pm10: +z.pm10.toFixed(1),
      condensing: rhIn > 99,
      ach: +(this.ach?.[id] ?? 0.3).toFixed(2),
      comfort: {
        flags, ok: flags.length === 0, advice,
        dew: +dewPoint(z.T, rhIn).toFixed(1),
        tOut: +this.weather.Tout.toFixed(1),
        rhOut: Math.round(rhOut),
        tBand: [17, 26], rhBand: [30, 65],
      },
    };
  }

  view(selected = 'Unit_P1') {
    const u = this.units[selected] ?? this.units.Unit_P1;
    const isOut = u.zone === 'EXT';
    const zoneId = isOut ? 'ATELIER' : u.zone;
    const det = this.detectors[u.id];
    const units = UNIT_IDS.map((id) => {
      const s = this.units[id].sample ?? {};
      return {
        id,
        zoneId: this.units[id].zone,
        pm25: s.pm25 == null ? null : +s.pm25.toFixed(1),
        T: s.T == null ? null : +s.T.toFixed(1),
        rh: s.rh == null ? null : Math.round(s.rh),
        quality: s.quality ?? 'TRUSTED',
        state: this.detectors[id].state,
      };
    });

    return {
      v: 1,
      type: 'frame',
      t: this.t,
      hour: +this.hour.toFixed(3),
      scenario: this.scenario,
      speed: this.speed,
      playing: this.playing,
      auto: this.auto,
      selected,
      weather: {
        Tout: +this.weather.Tout.toFixed(1),
        rhOut: Math.round(rhFromW(this.weather.Tout, this.weather.wOut)),
        wOut: this.weather.wOut,
        wind: +this.weather.wind.toFixed(1),
        rain: +this.weather.rain.toFixed(1),
        pm25Out: +this.weather.pm25.toFixed(1),
        pm10Out: +(this.weather.pm25 * 1.6).toFixed(1),
        sunEl: +(this.weather.sunEl ?? 0).toFixed(1),
      },
      zoneId,
      zone: this.zoneView(zoneId),
      unit: {
        id: u.id,
        pm25: u.sample?.pm25 == null ? null : +u.sample.pm25.toFixed(1),
        pm10: u.sample?.pm10 == null ? null : +u.sample.pm10.toFixed(1),
        T: u.sample?.T == null ? null : +u.sample.T.toFixed(1),
        rh: u.sample?.rh == null ? null : Math.round(u.sample.rh),
        open: !!u.sample?.open,
        quality: u.sample?.quality ?? 'TRUSTED',
        flags: u.sample?.flags ?? [],
        detector: det ? {
          state: det.state,
          since: det.since ?? this.t,
          baseIn: det.baseIn == null ? null : +det.baseIn.toFixed(1),
          baseOut: det.baseOut == null ? null : +det.baseOut.toFixed(1),
          cUp: det.cUp == null ? null : +det.cUp.toFixed(1),
          evidence: det.evidence ?? [false, false, false, false, true],
          margins: det.margins ?? null,
        } : { state: 'NORMAL', since: this.t, baseIn: null, baseOut: null, cUp: null, evidence: [false, false, false, false, true], margins: null },
      },
      units,
      actuators: {
        window: this.openings.W1.open,
        doors: { P1: this.openings.P1.open, P2: this.openings.P2.open },
        fan: this.fan.pct,
        machines: { P1: this.machines.P1.on, P2: this.machines.P2.on, P3: this.machines.P3.on, P4: this.machines.P4.on },
      },
      events: this.eventLog.slice(-40),
      series: {
        t: this.series[zoneId].t,
        out: this.series[zoneId].out,
        in: this.series[zoneId].in,
        bound: this.series[zoneId].bound ?? [],
        tOut: this.series[zoneId].tOut ?? [],
        tIn: this.series[zoneId].tIn ?? [],
        rhOut: this.series[zoneId].rhOut ?? [],
        rhIn: this.series[zoneId].rhIn ?? [],
      },
    };
  }

  clock() { return hhmmss(this.t); }
}
