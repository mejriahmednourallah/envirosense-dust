// Canonical shape of the 1 Hz frame the 3D app posts to the dashboard iframe.
// src/main.js produces exactly this; the dashboard renders it in mock mode too.
export function sampleFrame(overrides = {}) {
  const base = {
    v: 1,
    type: 'frame',
    t: 9 * 3600 + 35 * 60,
    hour: 9.58,
    scenario: 'S3',
    speed: 10,
    playing: true,
    selected: 'Unit_P1',
    weather: { Tout: 17.4, rhOut: 62, wOut: 0.0076, wind: 2.1, rain: 0, pm25Out: 95, pm10Out: 152, sunEl: 21.3 },
    zoneId: 'ATELIER',
    zone: { id: 'ATELIER', T: 21.8, rh: 46, pm25: 52, pm10: 114, condensing: false, ach: 2.3 },
    unit: {
      id: 'Unit_P1',
      pm25: 52,
      pm10: 114,
      T: 27.4,
      rh: 46,
      open: true,
      quality: 'TRUSTED',
      flags: [],
      detector: { state: 'INGRESS_OPEN', since: 9 * 3600 + 35 * 60, baseIn: 6.2, baseOut: 12.4 },
    },
    units: [],
    actuators: { window: true, doors: { P1: false, P2: false }, fan: 0, machines: { P1: false, P2: false, P3: false, P4: false } },
    events: [
      { t: 9 * 3600 + 19 * 60 + 35, unitId: 'Unit_P1', state: 'OUTDOOR_HIGH', cin: 6.1, cout: 78.2 },
      { t: 9 * 3600 + 35 * 60, unitId: 'W1', state: 'OPEN', cin: 6.4, cout: 95.0 },
      { t: 9 * 3600 + 35 * 60 + 55, unitId: 'Unit_P1', state: 'INGRESS_OPEN', cin: 18.6, cout: 95.0 },
    ],
    series: { t: [], out: [], in: [] },
  };
  return { ...base, ...overrides };
}
