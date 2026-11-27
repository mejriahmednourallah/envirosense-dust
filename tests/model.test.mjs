import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { evaluate } from '../src/model.js';

const root = new URL('..', import.meta.url);
const model = JSON.parse(readFileSync(new URL('py/train/model.json', root), 'utf8'));
const fixture = JSON.parse(readFileSync(new URL('tests/fixtures/model-parity.json', root), 'utf8'));

test('the exported model has the expected schema', () => {
  assert.ok(['trees-v1', 'linear-v1'].includes(model.format), model.format);
  assert.ok(Array.isArray(model.features) && model.features.length >= 9);
  assert.ok(model.features.includes('pm25_now'), 'the current value must be a feature');
  if (model.format === 'trees-v1') assert.ok(model.trees.length > 0);
});

test('JS evaluation matches the Python export on every fixture row (1e-6)', () => {
  assert.equal(fixture.model, model.format);
  assert.ok(fixture.rows.length === 20, `fixture rows ${fixture.rows.length}`);
  let worst = 0;
  for (const row of fixture.rows) {
    const feats = Object.fromEntries(model.features.map((k, i) => [k, row.x[i]]));
    const y = evaluate(model, feats);
    worst = Math.max(worst, Math.abs(y - row.y));
  }
  assert.ok(worst < 1e-6, `worst deviation ${worst}`);
});

test('a missing feature is rejected instead of silently scored', () => {
  const feats = Object.fromEntries(model.features.map((k, i) => [k, fixture.rows[0].x[i]]));
  delete feats.TEMP;
  assert.throws(() => evaluate(model, feats), /TEMP/);
});
