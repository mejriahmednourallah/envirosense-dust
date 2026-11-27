// Scenarios S1-S10 of the prototype report v2 (Table XI): 300 min, fixed seeds,
// each with the ground-truth class used by scripts/check.mjs.
const m = (min) => min * 60;

export const SCENARIOS = {
  S1: {
    label: 'Normal, window closed',
    truth: 'None',
    startHour: 9,
    commands: [],
  },
  S2: {
    label: 'Outdoor event, window closed',
    truth: 'Leak or None',
    startHour: 9,
    commands: [
      { at: m(20), cmd: { type: 'weather', pmEvent: 80, hours: 1.25 } },
    ],
  },
  S3: {
    label: 'Outdoor event, one opening',
    truth: 'Opening',
    startHour: 9,
    commands: [
      { at: m(20), cmd: { type: 'weather', pmEvent: 80, hours: 1.25 } },
      { at: m(30), cmd: { type: 'window', open: true } },
      { at: m(48), cmd: { type: 'window', open: false } },
    ],
  },
  S4: {
    label: 'Indoor source (machine P2, 15 min)',
    truth: 'Source',
    startHour: 9,
    commands: [
      { at: m(20), cmd: { type: 'machine', id: 'P2', on: true } },
      { at: m(35), cmd: { type: 'machine', id: 'P2', on: false } },
    ],
  },
  S5: {
    label: 'Indoor sensor dropout, 20 min',
    truth: 'Fault',
    startHour: 9,
    commands: [
      { at: m(20), cmd: { type: 'inject', fault: 'dropout', target: 'Unit_P1', minutes: 20 } },
    ],
  },
  S6: {
    label: 'Window open, clean outside',
    truth: 'None',
    startHour: 9,
    commands: [
      { at: m(10), cmd: { type: 'window', open: true } },
    ],
  },
  S7: {
    label: 'Source starting while outdoor-origin dust lingers',
    truth: 'Mixed',
    startHour: 9,
    commands: [
      { at: m(20), cmd: { type: 'weather', pmEvent: 90, hours: 1.5 } },
      { at: m(70), cmd: { type: 'machine', id: 'P2', on: true } },
      { at: m(85), cmd: { type: 'machine', id: 'P2', on: false } },
    ],
  },
  S8: {
    label: 'Three openings during a long outdoor event',
    truth: 'Opening',
    startHour: 9,
    commands: [
      { at: m(20), cmd: { type: 'weather', pmEvent: 100, hours: 3 } },
      { at: m(40), cmd: { type: 'window', open: true } },
      { at: m(40), cmd: { type: 'door', id: 'P1', open: true } },
      { at: m(40), cmd: { type: 'door', id: 'P2', open: true } },
      { at: m(130), cmd: { type: 'window', open: false } },
      { at: m(130), cmd: { type: 'door', id: 'P1', open: false } },
      { at: m(130), cmd: { type: 'door', id: 'P2', open: false } },
    ],
  },
  S9: {
    label: 'Outdoor humidity artefact (RH > 90 %), window open',
    truth: 'Fault',
    startHour: 9,
    commands: [
      { at: m(25), cmd: { type: 'window', open: true } },
      { at: m(30), cmd: { type: 'weather', pmEvent: 40, hours: 2, rhOut: 94 } },
      { at: m(90), cmd: { type: 'weather', rhOut: 60 } },
    ],
  },
  S10: {
    label: 'Thermal gain swing and offset creep, no event',
    truth: 'None',
    startHour: 9,
    commands: [
      // heat only: machines are deliberately not used here, they would also emit dust
      { at: m(30), cmd: { type: 'weather', Tbias: 6 } },
      { at: m(60), cmd: { type: 'weather', Tbias: 0 } },
      { at: m(90), cmd: { type: 'weather', Tbias: 6 } },
      { at: m(120), cmd: { type: 'weather', Tbias: 0 } },
      { at: m(60), cmd: { type: 'inject', fault: 'drift', target: 'Unit_W1', minutes: 180 } },
    ],
  },
};

export const SCENARIO_IDS = Object.keys(SCENARIOS);
