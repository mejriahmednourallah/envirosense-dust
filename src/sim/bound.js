// Model-bounded source test (prototype report v2, §VIII-B and Appendix core code).
// The room parameters are unknown, so instead of one model we integrate the 16 corners of
// the prior and take the highest predicted indoor concentration: the most any outdoor-origin
// dust could explain. Anything above that bound (plus a margin) is an indoor source.

export const PRIOR = {
  P: [0.5, 1.2],      // penetration
  K: [0.05, 0.6],     // indoor removal, 1/h
  LC: [0.1, 0.8],     // closed air exchange, 1/h
  LO: [1.0, 6.0],     // open air exchange, 1/h
};

export const CORNERS = [];
for (const P of PRIOR.P) for (const K of PRIOR.K) for (const LC of PRIOR.LC) for (const LO of PRIOR.LO) {
  CORNERS.push({ P, K, LC, LO });
}

/** Margins from Eq. (1): the two-sensor uncertainty that remains after calibration. */
export const R2 = Math.SQRT2;
export function marginSource(cUp, uOff = 2.0, uG = 0.07) {
  return 2.0 * R2 * (uOff + uG * Math.max(0, cUp));
}
export function marginOutdoor(cOut, uOff = 2.0, uG = 0.07) {
  return 1.5 * R2 * (uOff + uG * Math.max(0, cOut));
}
/** Rate-test margin: slope noise plus the fastest plausible outdoor-driven rise. */
export function marginRate(cOut, win, uOff = 2.0, uG = 0.07, sigmaSlope = 0.8) {
  const lamHi = win ? PRIOR.LO[1] : PRIOR.LC[1];
  return 3 * sigmaSlope + (5 / 60) * lamHi * (uOff + uG * Math.max(0, cOut));
}

/**
 * Upper bound of the outdoor-origin indoor concentration over all prior corners.
 * Starts from the measured indoor level, so it keeps the memory of earlier outdoor events.
 * @param {number[]} co outdoor 1-min medians (µg/m³, NaN allowed)
 * @param {boolean[]} win opening state per step
 * @param {number[]} ci indoor 1-min medians (µg/m³, NaN allowed)
 * @param {number} dtMin step in minutes
 */
export function ensembleBound(co, win, ci, dtMin = 1) {
  const n = ci.length;
  const out = new Array(n).fill(null);
  let start = 0;
  while (start < n && !Number.isFinite(ci[start])) start += 1;
  if (start >= n) return out;

  const c = CORNERS.map(() => ci[start]);
  let lastCo = Number.isFinite(co[start]) ? co[start] : 12;
  const hours = dtMin / 60;

  for (let i = start; i < n; i++) {
    if (Number.isFinite(co[i])) lastCo = co[i];
    let max = 0;
    for (let m = 0; m < CORNERS.length; m++) {
      const { P, K, LC, LO } = CORNERS[m];
      const lam = win[i] ? LO : LC;
      c[m] = Math.max(0, c[m] + (lam * P * lastCo - (lam + K) * c[m]) * hours);
      if (c[m] > max) max = c[m];
    }
    out[i] = max;
  }
  return out;
}

/** Fastest plausible rise of the *measured* indoor level from outdoor air, µg/m³ per 5 min. */
export function maxRise5(co, win, ci) {
  let best = 0;
  for (const { P, K, LC, LO } of CORNERS) {
    const lam = win ? LO : LC;
    const rate = lam * P * Math.max(0, co) - (lam + K) * Math.max(0, ci); // µg/m³/h
    if (rate > best) best = rate;
  }
  return best * (5 / 60);
}
