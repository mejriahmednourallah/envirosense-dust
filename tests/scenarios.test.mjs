import test from 'node:test';
import assert from 'node:assert/strict';
import { SCENARIOS } from '../src/sim/scenarios.js';
test('six scenarios have start and commands',()=>{for(const id of ['S1','S2','S3','S4','S5','S6']){assert.ok(SCENARIOS[id],id);assert.equal(SCENARIOS[id].startHour,9);assert.ok(Array.isArray(SCENARIOS[id].commands));}});
test('S3 opens window and injects outdoor event',()=>{const c=SCENARIOS.S3.commands.map(x=>x.cmd.type+(x.cmd.open?':open':''));assert.ok(c.includes('weather'));assert.ok(c.includes('window:open'));});
