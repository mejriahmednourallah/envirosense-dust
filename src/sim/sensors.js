import { ENTITIES, UNIT_IDS } from './zones.js';
import { Rng } from './prng.js';

// Aerosol hygroscopic growth: no bias below 60 % RH, +25 % at 80 %, +64 % at 90 %, ~+90 % at 95 %.
// (The earlier (1-RH/100)^-0.28 form already inflated readings 21 % at 50 % RH, which no SPS30 does.)
export const hygro = (rh) => {
  if (rh <= 60) return 1;
  return 1 + 0.9 * Math.pow(Math.min(1, (rh - 60) / 35), 2.3);
};

export function sps30(C, bias, rh, rng, { fanClean = false, packetLoss = 0.003 } = {}) {
  if (rng.next() < packetLoss) return { pm25: null, pm10: null, lost: true, fanClean };
  const pm25 = Math.max(0, C * (1 + (bias.gain ?? 0)) * hygro(rh) + (bias.offset ?? 0) + rng.gauss() * (0.6 + 0.02 * C));
  return { pm25, pm10: pm25 * 1.6, lost: false, fanClean };
}

export function sht31(T, rh, { heatK = 0, rng } = {}) {
  return { T: T + heatK + (rng?.gauss() ?? 0) * 0.3, rh: Math.max(0, Math.min(100, rh + (rng?.gauss() ?? 0) * 2)) };
}

export class Reed {
  constructor({ debounceMs = 50 } = {}) { this.debounceMs = debounceMs; this.state = false; this.candidate = false; this.since = null; }
  update(open, tMs) {
    open = !!open;
    if (open === this.state) { this.candidate = open; return this.state; }
    if (this.since === null) { this.candidate = open; this.since = tMs; }
    else if (open !== this.candidate) { this.candidate = open; }
    if (tMs - this.since >= this.debounceMs) { this.state = open; this.since = null; }
    return this.state;
  }
}

export class Faults {
  constructor({ target } = {}) { this.target = target; this.state = 'ok'; this.samples = []; this.missingSince = null; this.validSince = null; }
  step({ t, value }) {
    if (value == null) {
      this.validSince = null; this.samples = [];
      if (this.missingSince === null) this.missingSince = t;
      if (t - this.missingSince >= 60) this.state = 'dropout';
    } else {
      this.missingSince = null;
      if (this.validSince === null) this.validSince = t;
      this.samples.push({ t, value }); this.samples = this.samples.filter(x => t - x.t <= 60);
      if (this.state === 'dropout') { if (t - this.validSince >= 180) { this.state = 'ok'; this.samples = [{t, value}]; } }
      else if (this.samples.length >= 2 && t - this.samples[0].t >= 60) {
        const xs = this.samples.map(x => x.value), mean = xs.reduce((a,b)=>a+b,0)/xs.length;
        const variance = xs.reduce((a,x)=>a+(x-mean)**2,0)/xs.length;
        this.state = variance < 0.05 ? 'stuck' : 'ok';
      }
    }
    return this.state;
  }
}

// Report v2, Table VIII: RH > 90 % at either sensor suspends classification, 80-90 % is CAUTION,
// and a status-register error or a start-up/cleaning mask also makes the sample UNTRUSTED.
export function quality({ T, rh, fanClean = false, stuck = false, missing = false, outOfOrder = false, checksumError = false, fastRhChange = false, first30s = false, statusReg = 0, startupMask = false }) {
  const flags = [];
  if (rh > 90) flags.push('rh-extreme'); else if (rh > 80) flags.push('rh-high');
  if (T < 10 || T > 40) flags.push('temperature-out-of-range');
  if (fanClean) flags.push('fan-clean');
  if (stuck || missing) flags.push(stuck ? 'stuck' : 'missing');
  if (outOfOrder) flags.push('out-of-order');
  if (checksumError) flags.push('checksum-error');
  if (fastRhChange) flags.push('rh-changing-fast');
  if (first30s) flags.push('startup');
  if (startupMask) flags.push('startup-mask');
  if (statusReg) flags.push('status-register');
  const untrusted = rh > 90 || T < 10 || T > 40 || stuck || missing || outOfOrder || checksumError
    || fanClean || startupMask || statusReg !== 0;
  const status = untrusted ? 'UNTRUSTED'
    : (rh > 80 || fastRhChange || first30s) ? 'CAUTION' : 'TRUSTED';
  return { status, flags };
}

export function buildSensors(engineLike) {
  const rng = engineLike.rng ?? new Rng(engineLike.seed ?? 1);
  const ids = [...UNIT_IDS, 'Node_OUT', 'Node_IN'];
  return Object.fromEntries(ids.map(id => {
    const ent = ENTITIES[id], zone = ent.zone === 'EXT' ? null : engineLike.zones?.[ent.zone];
    const bias = { gain: rng.gauss() * 0.05, offset: rng.gauss() };
    return [id, { id, bias, faults: new Faults({ target: id }), sample() {
      const T = zone?.T ?? engineLike.weather?.Tout ?? 20;
      const rh = zone?.rh ?? 50;
      const p = sps30(zone?.pm25 ?? engineLike.weather?.pm25 ?? 12, bias, rh, rng);
      const sht = sht31(T, rh, { heatK: id === 'Node_OUT' ? 0.1 : 0.35, rng });
      return { ...p, ...sht, quality: quality({ T: sht.T, rh: sht.rh, fanClean: p.fanClean, stuck: this.faults.state === 'stuck', missing: p.lost }) };
    } }];
  }));
}
