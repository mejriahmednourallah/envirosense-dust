import { airDensity, wSat } from './psychro.js';
const CP = 1005;

export function stepThermal(s, dt, ctx) {
  const { zone, Tout, inflows, Qint, solar, wGen } = ctx;
  const rho = airDensity(s.T);
  let ventW = 0, ventT = 0, ventWw = 0;
  for (const a of inflows) {
    const m = a.Q * airDensity(a.T);
    ventW += m; ventT += m * a.T; ventWw += m * (a.w ?? s.w);
  }
  const dT = (zone.UA * (Tout - s.T) + CP * (ventT - ventW * s.T) + Qint + solar) / zone.C;
  const mass = zone.V * rho;
  const dw = (ventWw - ventW * s.w + (wGen ?? 0)) / mass;
  let T = s.T + dT * dt;
  let w = s.w + dw * dt;
  const ws = wSat(T);
  if (w > ws) w = ws;
  return { T, w };
}

export const solarGainW = (zone, elevDeg, alpha = 0.6) => {
  if (elevDeg <= 0) return 0;
  const I = 700 * Math.sin(elevDeg * Math.PI / 180);
  return 0.7 * zone.UA * 0.5 * (alpha * I / 23); // sol-air on the envelope share
};
