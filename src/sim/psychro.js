// Magnus saturation pressure; SI inside (Pa, K, kg/kg).
export const P_ATM = 101325;
export const esat = (T) => 610.94 * Math.exp(17.625 * T / (T + 243.04));
export const wFromRH = (T, rh, P = P_ATM) => {
  const e = Math.min(rh, 100) / 100 * esat(T);
  return 0.622 * e / (P - e);
};
export const rhFromW = (T, w, P = P_ATM) => {
  const e = w * P / (0.622 + w);
  return Math.max(0, Math.min(100, 100 * e / esat(T)));
};
export const wSat = (T, P = P_ATM) => wFromRH(T, 100, P);
export function dewPoint(T, rh) {
  const g = Math.log(Math.max(rh, 1) / 100) + 17.625 * T / (243.04 + T);
  return 243.04 * g / (17.625 - g);
}
export const airDensity = (T, P = P_ATM) => P / (287.05 * (T + 273.15));
