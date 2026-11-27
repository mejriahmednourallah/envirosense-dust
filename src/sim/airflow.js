export const CD = 0.6, G = 9.81, RHO = 1.2, TREF = 290;
export const stackFlow = (area, height, dT) =>
  (1 / 3) * CD * area * Math.sqrt(2 * G * height * Math.abs(dT) / TREF); // m3/s
export const windFlow = (area, wind) => 0.1 * area * Math.max(0, wind);  // single-sided, m3/s
export const openingFlow = (area, height, dT, wind) => Math.hypot(stackFlow(area, height, dT), windFlow(area, wind));
export const doorFlow = (area, height, dT) => stackFlow(area, height, dT);
export const extractorFlow = (pct, maxM3h = 1200) => (Math.max(0, Math.min(100, pct)) / 100) * maxM3h / 3600;

const W1_AREA = 0.99, W1_H = 1.18;
const DOOR_AREA = 4.14, DOOR_H = 2.3;

export function buildNetwork({ zones, openings = {}, fan = { pct: 0 }, weather = {} }) {
  const Tout = weather.Tout ?? 16.5;
  const wOut = weather.wOut ?? 0.008;
  const wind = Math.max(0, weather.wind ?? 0);
  const links = [];
  const inflows = {};
  const totQ = {};

  for (const id of Object.keys(zones)) {
    inflows[id] = [];
    totQ[id] = 0;
    const qShell = 0.3 * zones[id].V / 3600;
    totQ[id] += qShell;
    inflows[id].push({ from: 'EXT', to: id, Q: qShell, P: 0.8, T: Tout, w: wOut });
  }

  if (openings.W1?.open) {
    const Q = openingFlow(W1_AREA, W1_H, zones.ATELIER.T - Tout, wind);
    links.push({ from: 'EXT', to: 'ATELIER', Q, P: 0.8, T: Tout });
    totQ.ATELIER += Q;
    inflows.ATELIER.push({ from: 'EXT', to: 'ATELIER', Q, P: 0.8, T: Tout, w: wOut });
  }

  const door = (id, a, b) => {
    if (!openings[id]?.open) return;
    const dT = zones[a].T - zones[b].T;
    const Q = doorFlow(DOOR_AREA, DOOR_H, dT);
    const [from, to] = dT >= 0 ? [a, b] : [b, a];
    links.push({ from, to, Q, P: 1, T: zones[from].T });
    totQ[from] += Q;
    totQ[to] += Q;
    inflows[to].push({ from, to, Q, P: 1, T: zones[from].T, w: zones[from].w ?? wOut });
  };
  door('P1', 'MAGASIN', 'ATELIER');
  door('P2', 'ATELIER', 'BUREAU');

  const fanQ = extractorFlow(fan.pct ?? 0);
  totQ.ATELIER += fanQ;

  const ach = {};
  for (const id of Object.keys(zones)) ach[id] = totQ[id] / zones[id].V * 3600;

  return { links, inflows, totQ, fanQ, ach };
}
