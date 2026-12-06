import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import '../daily-view.js';
const D=globalThis.DevFitDaily;
test('weekly summaries group steps, distinguish missing data from zero, and never change the stored entry',()=>{
  assert.equal(D.formatMetric('steps','16000'),'16,000');
  assert.equal(D.formatMetric('steps',100000),'100,000');
  assert.equal(D.formatMetric('steps',0),'0');
  assert.equal(D.formatMetric('steps',100001),'—');
  assert.equal(D.formatMetric('steps','9.5'),'—');
  assert.equal(D.formatMetric('bw',''),'—');
  assert.equal(D.formatMetric('bw',0),'—');
  assert.equal(D.formatMetric('sleep',7.25),'7.25');
  assert.equal(D.formatMetric('bw',72.456),'72.46');
  assert.equal(D.entry(72.456,D.limits.bw),72.456);
});
test('Today never substitutes last week, yesterday, or a future entry',()=>{
  const p={bw:[[72,'','','','',73,'']],steps:[['','','',16000]],sleep:[[7,'','','','','',null]]};
  assert.deepEqual(D.overview(p,{targets:{cal:2850},days:{'2026-12-05':{cal:1800}}},'2026-11-30','2026-12-06'),
    {weight:null,previousWeight:null,steps:null,sleep:null,calories:null,calorieTarget:2850});
  assert.equal(D.overview(p,{},'2026-12-07','2026-12-06').weight,null);
});
test('Today uses exact meal entries and treats zero as logged except for bodyweight',()=>{
  const p={bw:[[72,0,73]],steps:[['','',0]],sleep:[['','',7.25]]};
  const nutrition={days:{'2026-12-02':{meals:[{items:[{cal:0},{cal:123.75}]}]},'2026-12-03':{meals:[{items:[]}]}}};
  const m=D.overview(p,nutrition,'2026-11-30','2026-12-02');
  assert.deepEqual(m,{weight:73,previousWeight:72,steps:0,sleep:7.25,calories:124,calorieTarget:null});
  assert.equal(D.overview(p,nutrition,'2026-11-30','2026-12-03').calories,null);
  assert.equal(D.entry(true,D.limits.steps),null);assert.equal(D.entry('1000.5',D.limits.steps),null);
});
test('local tracking day uses device calendar around UTC rollover',()=>{
  const src=new URL('../daily-view.js',import.meta.url).href;
  const out=spawnSync(process.execPath,['--input-type=module','-e',
    `await import(${JSON.stringify(src)});process.stdout.write(DevFitDaily.localDay(new Date('2026-12-05T17:00:00Z')));`],
  {encoding:'utf8',env:{...process.env,TZ:'Asia/Kuala_Lumpur'}});
  assert.equal(out.status,0);assert.equal(out.stdout,'2026-12-06');
});
test('latest workout stays within selected Monday–Sunday and ignores other/empty/future sessions',()=>{
  const s=[
    {date:'2026-11-26',id:'chest',logged:true},{date:'2026-12-02',id:'chest',logged:true},
    {date:'2026-12-04',id:'chest',logged:true},{date:'2026-12-05',id:'leg',logged:true},
    {date:'2026-12-06',id:'chest',logged:false},{date:'2026-12-07',id:'chest',logged:true}
  ];
  const match=x=>x.id==='chest'&&x.logged;
  assert.equal(D.latestSessionDate(s,'2026-12-06','2026-12-06',match),'2026-12-04');
  assert.equal(D.latestSessionDate(s,'2026-12-06','2026-12-03',match),'2026-12-02');
  assert.equal(D.latestSessionDate(s,'2026-12-07','2026-12-06',match),null);
  assert.equal(D.latestSessionDate(s,'2026-02-30','2026-12-06',match),null);
});
