import test from 'node:test';
import assert from 'node:assert/strict';
import { mulberry32, Rng } from '../src/sim/prng.js';

test('same seed, same stream', () => {
  const a = mulberry32(42);
  const b = mulberry32(42);
  const seq = Array.from({ length: 100 }, () => a());
  assert.deepEqual(seq, Array.from({ length: 100 }, () => b()));
  assert.ok(seq.every((v) => v >= 0 && v < 1));
});

test('gaussian is standard', () => {
  const r = new Rng(7);
  const xs = Array.from({ length: 20000 }, () => r.gauss());
  const m = xs.reduce((s, v) => s + v, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - m) ** 2, 0) / xs.length);
  assert.ok(Math.abs(m) < 0.05, `mean ${m}`);
  assert.ok(Math.abs(sd - 1) < 0.05, `sd ${sd}`);
});
