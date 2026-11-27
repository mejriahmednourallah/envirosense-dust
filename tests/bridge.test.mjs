import test from 'node:test';
import assert from 'node:assert/strict';
import { cmd, parseInbound, VERSION, ALLOWED } from '../src/bridge.js';

test('constructs versioned commands', () => {
  assert.deepEqual(cmd('window', { open: true }), { v: VERSION, type: 'window', open: true });
});

test('drops junk and unknown types', () => {
  assert.equal(parseInbound(null), null);
  assert.equal(parseInbound({}), null);
  assert.equal(parseInbound({ v: 99, type: 'window' }), null);
  assert.equal(parseInbound({ v: VERSION, type: 'eval' }), null);
  assert.equal(parseInbound({ v: VERSION, type: 'window', open: true }).type, 'window');
});

test('every documented command type is allowed', () => {
  for (const t of ['hello', 'focus', 'window', 'door', 'fan', 'machine', 'weather', 'scenario', 'play', 'speed', 'camera', 'inject', 'model', 'auto']) {
    assert.ok(ALLOWED.has(t), t);
  }
  assert.equal(ALLOWED.size, 14);
});
