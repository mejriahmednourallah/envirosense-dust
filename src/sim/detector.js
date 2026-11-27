// Dust-ingress detector, prototype report v2 (§VIII, Algorithm 1 + Appendix core code).
// Eight published states; a model-bounded source test; uncertainty-aware margins; RH gating.
import { ensembleBound, marginSource, marginOutdoor, marginRate, maxRise5 } from './bound.js';

export const HOLD = {
  NORMAL: 180,
  OUTDOOR_HIGH: 60,
  INGRESS_RISK: 30,
  INGRESS_OPEN: 60,
  INGRESS_LEAK: 180,
  INDOOR_SOURCE: 120,
  RECOVERY: 120,
  DATA_FAULT: 60,
};

export const TH = {
  outElev: 15,        // outdoor above its own baseline, µg/m³
  outAboveIn: 10,     // outdoor above indoor, µg/m³
  inElev: 4,          // indoor above its own baseline, µg/m³
  trend: 0.5,         // rise over 5 min, µg/m³
  openMemory: 900,    // s
  baselineTau: 3600,  // s
  faultMissing: 12,   // consecutive 1-min samples without valid data
  faultExit: 3,       // minutes of valid data before leaving DATA_FAULT
  histKeep: 6 * 3600,
};

export function minuteMedian(samples) {
  const xs = samples.filter((v) => Number.isFinite(v)).sort((a, b) => a - b);
  if (!xs.length) return null;
  const m = xs.length >> 1;
  return xs.length % 2 ? xs[m] : (xs[m - 1] + xs[m]) / 2;
}

export class Detector {
  constructor(id, { uOff = 2.0, uG = 0.07 } = {}) {
    this.id = id;
    this.uOff = uOff;
    this.uG = uG;
    this.state = 'NORMAL';
    this.since = 0;
    this.cand = null;
    this.candSince = null;
    this.hist = [];            // {t, ci, co, win}
    this.baseIn = null;
    this.baseOut = null;
    this.lastOpen = -Infinity;
    this.missing = 0;
    this.validStreak = 0;
    this.events = [];
    this.evidence = [false, false, false, false, true];
    this.cUp = null;
    this.margins = { mSource: null, mOutdoor: null, mRate: null, dMax5: null };
  }

  /** Consumes 1-min medians of PM2.5; returns the published state. */
  update({ t, cin, cout, open = false, trusted = true, fastFault = false }) {
    if (open) this.lastOpen = t;
    this.hist.push({ t, ci: cin, co: cout, win: !!open });
    while (this.hist.length && this.hist[0].t < t - TH.histKeep) this.hist.shift();

    this.missing = trusted ? 0 : this.missing + 1;
    this.validStreak = trusted ? this.validStreak + 1 : 0;

    if (this.baseIn === null && Number.isFinite(cin)) {
      this.baseIn = cin;
      this.baseOut = Number.isFinite(cout) ? cout : 12;
    }

    // Model bound over the whole run: it starts from the measured indoor level, so it keeps
    // the memory of earlier outdoor events (the v1 30-minute maximum did not).
    const co = this.hist.map((h) => h.co);
    const ci = this.hist.map((h) => h.ci);
    const win = this.hist.map((h) => h.win);
    const bound = ensembleBound(co, win, ci, 1);
    const last = this.hist.length - 1;
    const cup = bound[last];
    this.cUp = cup;

    const i5 = Math.max(0, last - 5);
    const tr = Number.isFinite(ci[last]) && Number.isFinite(ci[i5]) ? ci[last] - ci[i5] : 0;
    const coNow = Number.isFinite(cout) ? cout : (this.baseOut ?? 12);
    const ciNow = Number.isFinite(cin) ? cin : (this.baseIn ?? 0);

    const opened = open || t - this.lastOpen < TH.openMemory;
    const hi = coNow - this.baseOut > TH.outElev && coNow > ciNow + TH.outAboveIn;
    const rise = ciNow - this.baseIn > TH.inElev && tr > TH.trend;
    const elev = ciNow - this.baseIn > TH.inElev;

    const mSource = marginSource(cup ?? ciNow, this.uOff, this.uG);
    const mOutdoor = marginOutdoor(coNow, this.uOff, this.uG);
    const mRate = marginRate(coNow, open, this.uOff, this.uG);
    const dMax5 = maxRise5(coNow, open, ciNow, 1);
    this.margins = { mSource, mOutdoor, mRate, dMax5 };

    const srcLevel = Number.isFinite(cup) && ciNow - cup > mSource && tr > -0.5;
    const srcRate = tr - dMax5 > mRate;
    const src = srcLevel || srcRate;

    this.evidence = [
      coNow - this.baseOut > TH.outElev,               // outdoor above its baseline
      !!open,                                          // opening open now
      rise,                                            // indoor rising against its baseline
      !Number.isFinite(cup) || ciNow <= cup + mSource,  // indoor within the model bound
      trusted,                                         // data trusted
    ];

    let raw;
    if (this.missing >= TH.faultMissing || fastFault) raw = 'DATA_FAULT';
    else if (this.state === 'DATA_FAULT' && this.validStreak < TH.faultExit) raw = 'DATA_FAULT';
    else if (src) raw = 'INDOOR_SOURCE';
    else if (hi && rise && opened) raw = 'INGRESS_OPEN';
    else if (hi && rise) raw = 'INGRESS_LEAK';
    else if (hi && open && coNow > ciNow + mOutdoor) raw = 'INGRESS_RISK';
    else if (hi) raw = 'OUTDOOR_HIGH';
    else if (elev) raw = 'RECOVERY';
    else raw = 'NORMAL';

    this._debounce(raw, t);

    if (this.state === 'NORMAL') {
      const a = 1 - Math.exp(-60 / TH.baselineTau);
      if (Number.isFinite(cin)) this.baseIn += a * (cin - this.baseIn);
      if (Number.isFinite(cout)) this.baseOut += a * (cout - this.baseOut);
    }
    return this.state;
  }

  _debounce(raw, t) {
    if (raw === this.state) {
      this.cand = null;
      this.candSince = null;
      return;
    }
    if (this.cand !== raw) {
      this.cand = raw;
      this.candSince = t;
    }
    const hold = HOLD[raw] ?? 60;
    if (t - this.candSince >= hold) {
      this.state = raw;
      this.since = t;
      this.cand = null;
      this.candSince = null;
      const h = this.hist[this.hist.length - 1] ?? {};
      this.events.push({
        t,
        state: raw,
        cin: h.ci ?? null,
        cout: h.co ?? null,
        cUp: this.cUp,
        evidence: [...this.evidence],
      });
    }
  }
}
