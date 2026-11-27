import test from 'node:test';
import assert from 'node:assert/strict';
import { sps30 } from '../src/sim/sensors.js';
import { Rng } from '../src/sim/prng.js';
test('unbiased at moderate humidity', () => { const r=new Rng(1); let sum=0,n=20000; for(let i=0;i<n;i++) sum+=sps30(20,{gain:0,offset:0},40,r).pm25; assert.ok(Math.abs(sum/n-20)<0.6,String(sum/n)); });
test('hygroscopic growth inflates at high RH', () => { const r=new Rng(1); const dry=sps30(20,{gain:0,offset:0},40,r).pm25; const wet=sps30(20,{gain:0,offset:0},90,r).pm25; assert.ok(wet>dry*1.5,`${dry} -> ${wet}`); });
test('fan-clean window is flagged, value still returned', () => { const out=sps30(20,{gain:0,offset:0},50,new Rng(1),{fanClean:true}); assert.equal(out.fanClean,true); assert.ok(Number.isFinite(out.pm25)); });
test('SHT31 heat and reed debounce', async()=>{ const {sht31,Reed}=await import('../src/sim/sensors.js'); const a=sht31(20,50,{heatK:.35}), b=sht31(20,50,{heatK:.1}); assert.ok(a.T>b.T); assert.ok(Math.abs(a.rh-50)<4); const r=new Reed({debounceMs:50}); assert.equal(r.update(true,10),false); assert.equal(r.update(false,20),false); assert.equal(r.update(true,100),true); });
test('fault dropout and stuck detection', async()=>{ const {Faults}=await import('../src/sim/sensors.js'); const f=new Faults({target:'Unit_P2'}); for(let t=0;t<65;t+=5)f.step({t,value:null}); assert.equal(f.state,'dropout'); for(let t=65;t<260;t+=5)f.step({t,value:12}); assert.equal(f.state,'ok'); const g=new Faults({target:'Unit_P2'}); for(let t=0;t<120;t+=5)g.step({t,value:12}); assert.equal(g.state,'stuck'); });
