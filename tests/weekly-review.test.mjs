import test from 'node:test';
import assert from 'node:assert/strict';
import '../daily-view.js';
import '../weekly-review.js';
const R=globalThis.DevFitReview,start='2026-11-02',today='2026-11-23';
const grid=f=>Array.from({length:4},(_,w)=>Array.from({length:7},(_,d)=>w*7+d<=21?f(w*7+d):''));
const food=(cal,skip=0)=>Object.fromEntries(Array.from({length:21-skip},(_,i)=>[R.plusDays(start,i+skip),{meals:[{items:[{cal}]}]}]));
const base=(over={})=>({targets:{cal:2000,p:150,c:200,f:60},days:food(2000),...over});
const loss=bw=>({goalType:'loss',goal:74,startWeight:80,bw:grid(bw)});
const stalled=loss(n=>80+(n%2?.2:-.2)),advise=(p,n,day=today)=>R.calorieAdvice(p,n,start,day);

test('a real stall suggests one small calorie change and keeps protein and fat',()=>{
  const a=advise(stalled,base());
  assert.equal(a.state,'change');assert.equal(a.to,1800);
  assert.deepEqual(a.next,{cal:1800,p:150,c:150,f:60});
});
test('no change is suggested without two weeks of evidence on the same target',()=>{
  assert.equal(advise(stalled,base(),'2026-11-12'),null);
  assert.equal(advise(stalled,base({targetHistory:[{from:'2000-01-01'},{from:'2026-11-15'}]})),null);
  assert.equal(advise(loss(n=>n%7===0?80:''),base()),null);
  assert.equal(advise(stalled,base({adviceSnooze:'2026-11-25'})),null);
  assert.equal(advise(loss(n=>80-n*.08),base()),null,'on pace needs nothing');
});
test('food that was not logged or not on target is fixed before the target',()=>{
  assert.equal(advise(stalled,base({days:food(2000,18)})).state,'log');
  assert.equal(advise(stalled,base({days:food(2600)})).state,'match');
});
test('safety limits: calorie floor, minors, low weight, and losing too fast',()=>{
  const low={targets:{cal:1550,p:120,c:120,f:50},days:food(1550)};
  assert.equal(advise(stalled,low).state,'floor');
  assert.equal(advise(stalled,{...low,calc:{sex:'f'}}).to,1350);
  assert.equal(advise(stalled,base({calc:{age:16}})),null);
  assert.equal(advise(stalled,base({calc:{ht:215}})),null);
  assert.ok(advise(loss(n=>80-n*.2),base()).to>2000);
});
test('muscle gain and maintenance move calories the right way',()=>{
  assert.equal(advise({goalType:'gain',goal:85,startWeight:80,bw:grid(n=>80+(n%2?.2:-.2))},base()).to,2200);
  assert.equal(advise({goalType:'maintain',goal:80,bw:grid(n=>80+(n%2?.2:-.2))},base()),null);
  assert.ok(advise({goalType:'maintain',goal:76,bw:grid(n=>80+(n%2?.2:-.2))},base()).to<2000);
});
test('weekly review names wins, one focus and never invents an empty week',()=>{
  const s=(val,label)=>({val,label,status:label+' status'});
  const week={overall:70,scores:{bw:s(100,'Weight pace'),diet:s(40,'Food'),training:s(100,'Training'),sleep:s(60,'Sleep'),steps:s(null,'Steps')}};
  const r=R.build(week,{overall:60},[79.2,79.6]);
  assert.deepEqual(r.wins.map(w=>w.label),['Weight pace','Training']);
  assert.equal(r.focus.label,'Food');assert.equal(r.scoreChange,10);assert.equal(r.weightChange,-.4);
  assert.equal(R.build({overall:null,scores:{bw:s(null,'Weight pace')}},null,[null,null]),null);
});
