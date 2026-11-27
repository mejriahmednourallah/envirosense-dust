import test from 'node:test';
import assert from 'node:assert/strict';
import { ZONES, ENTITIES, entityOf, zoneOf, UNIT_IDS } from '../src/sim/zones.js';

test('volumes and UA come from the floor geometry', () => {
  assert.equal(ZONES.ATELIER.V, 364);
  assert.equal(ZONES.MAGASIN.V, 291.2);
  assert.equal(ZONES.BUREAU.V, 218.4);
  assert.ok(Math.abs(ZONES.ATELIER.UA - 142.8) < 0.01);
});

test('every unit maps to a room', () => {
  for (const id of ['Unit_P1', 'Unit_P2', 'Unit_P3', 'Unit_P4']) assert.equal(zoneOf(id), 'ATELIER');
  for (const id of ['Unit_W1', 'Unit_W2', 'Unit_W3', 'Unit_W4']) assert.equal(zoneOf(id), 'MAGASIN');
  assert.equal(zoneOf('Node_OUT'), 'EXT');
  assert.equal(zoneOf('Laptop'), 'BUREAU');
  assert.equal(UNIT_IDS.length, 8);
});

test('entityOf resolves prefixes and rejects furniture', () => {
  assert.equal(entityOf('Unit_P1_SPS30'), 'Unit_P1');
  assert.equal(entityOf('W1_ReedContact'), 'W1');
  assert.equal(entityOf('Node_OUT_shield_l2'), 'Node_OUT');
  assert.equal(entityOf('Slab'), null);
  assert.equal(entityOf('Dash_panel'), null);
  assert.equal(entityOf(null), null);
});

test('entity table covers the eight units plus the two nodes', () => {
  assert.equal(Object.keys(ENTITIES).length, 12);
});
