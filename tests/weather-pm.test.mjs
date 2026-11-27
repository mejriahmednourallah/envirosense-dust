import test from 'node:test';
import assert from 'node:assert/strict';
import { outdoorPM } from '../src/sim/weather.js';
const base = { pmBg: 12, pmEvent: 0 };
test('night inversion is dirtier than afternoon', () => {
  assert.ok(outdoorPM(3, { ...base, wind: 1 }) > outdoorPM(15, { ...base, wind: 1 }));
  assert.ok(outdoorPM(3, { ...base, wind: 1 }) > 15);
});
test('wind resuspension only above 2 m/s', () => {
  assert.equal(outdoorPM(12, { ...base, wind: 2 }), outdoorPM(12, { ...base, wind: 1 }));
  assert.ok(outdoorPM(12, { ...base, wind: 5 }) > outdoorPM(12, { ...base, wind: 1 }) + 5);
});
test('an injected event is visible and bounded', () => {
  assert.ok(outdoorPM(12, { ...base, wind: 2, pmEvent: 80 }) > 70);
});
