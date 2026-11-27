export function stepDust(s, dt, ctx) {
  const { V, inflows, Qout, k, G } = ctx;
  let inMass = 0;
  for (const a of inflows) inMass += a.Q * a.P * a.C; // µg/s (Q m3/s, C µg/m3)
  const dC = inMass / V - (Qout / V + k / 3600) * s.pm25 + G / V;
  return { pm25: Math.max(0, s.pm25 + dC * dt) };
}
