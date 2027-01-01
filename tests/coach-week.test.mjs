import assert from 'node:assert/strict';
import test from 'node:test';
import '../coach-week.js';

const W=globalThis.DevFitCoachWeek;
const day=n=>new Date(Date.UTC(2026,11,22+n)).toISOString().slice(0,10); // Tue 22 to Mon 28 Dec 2026
const today=day(6);
const plan={training:[true,true,false,true,true,false,false],kcal:2000,protein:100,steps:8000,sleepMinutes:420};
const scopes={workouts:true,nutrition:true,checkins:true};
const good=()=>Array.from({length:7},(_,i)=>({day:day(i),trained:[0,2,3].includes(i),kcal:2000,protein:110,steps:9000,sleep:7.5,weight:80-i*.1}));
const client=(over={})=>({id:'c',revision:2,planDay:'2026-12-01',sharedFrom:'2026-12-01',scopes,lastReview:day(5),plan,days:good(),...over});

test('a week is scored against the coach targets and today stays open until it is done',()=>{
  const [workouts,diet,steps,sleep]=W.score(plan,good(),scopes);
  assert.deepEqual(workouts.cells,['met','rest','met','met','rest','rest','due']);
  assert.deepEqual([workouts,diet,steps,sleep].map(W.summary),['3 of 4','7 of 7','7 of 7','7 of 7']);
  const days=good();
  days[1].kcal=2250;days[2].protein=80;days[3].steps=7999;days[4].sleep=null;
  Object.assign(days[6],{kcal:600,protein:20,steps:900});
  const next=W.score(plan,days,scopes);
  assert.deepEqual(next[1].cells,['met','part','part','met','met','met','due']);
  assert.deepEqual(next[2].cells.slice(3),['part','met','met','due']);
  assert.equal(next[3].cells[4],'open');
  days[6].kcal=2600;
  assert.equal(W.score(plan,days,scopes)[1].cells[6],'part','over the target today is already known');
});

test('calorie and protein limits are inclusive, and a plan without targets only counts logged days',()=>{
  const t=W.targets(plan),met=(kcal,protein)=>W.dietMet({kcal,protein},t);
  assert.deepEqual([met(1800,90),met(2200,90),met(1799,90),met(2201,90),met(2000,89),met(null,90)],[true,true,false,false,false,null]);
  const free=W.score({schedule:[]},good(),scopes);
  assert.deepEqual(free.map(W.summary),['3 logged','7 logged','7 logged','7 logged']);
  assert.equal(W.summary(W.score(plan,good(),{...scopes,nutrition:false})[1]),'Not shared');
  // An extra session never reads as “5 of 4”.
  assert.equal(W.summary(W.score(plan,good().map(d=>({...d,trained:true})),scopes)[0]),'4 of 4');
});

test('the trainer is told who needs attention and why, and is not misled by new or private clients',()=>{
  const says=over=>W.attention(client(over),today);
  assert.deepEqual(says(),{level:'ok',action:'open',reasons:['On plan']});
  assert.equal(says({lastReview:'2026-12-10'}).reasons[0],'Last feedback 18 days ago');
  assert.deepEqual(says({revision:0}),{level:'setup',action:'plan',reasons:['No plan sent yet']});
  assert.equal(says({sharedFrom:null}).reasons[0],'Not sharing logs yet');
  const none=good().map(d=>({day:d.day,trained:false}));
  assert.deepEqual(says({days:none}).reasons,['No logs in the last 7 days','Missed 3 of 3 workouts']);
  const quiet=good().map((d,i)=>i<3?d:{day:d.day,trained:false});
  assert.equal(says({days:quiet}).reasons[0],'No logs for 4 days');
  // A plan sent yesterday cannot have been missed last week.
  assert.equal(says({days:none,planDay:day(5),sharedFrom:day(5)}).level,'ok');
  assert.match(says({days:good().map(d=>({...d,kcal:2600}))}).reasons[0],/^Over calories on 6 of 6 days$/);
  assert.match(says({days:good().map(d=>({...d,kcal:1200}))}).reasons[0],/^Under calories/);
  assert.match(says({days:good().map(d=>({...d,sleep:5}))}).reasons[0],/^Sleeping 5\.0 h/);
  assert.match(says({days:good().map(d=>({...d,steps:3000}))}).reasons[0],/^3,000 steps a day/);
  // Categories that are not shared are never held against the client.
  assert.equal(says({scopes:{workouts:false,nutrition:false,checkins:true},days:good().map(d=>({...d,trained:null,kcal:null}))}).level,'ok');
});

test('the client’s own screen reads the same week from this device, across programs',()=>{
  const rows=v=>[Array(7).fill(v)];
  const docs={training:{sessions:[{date:day(0),logs:[{sets:[{reps:'8'}]}]},{date:day(1),logs:[{sets:[{reps:''}]}]}],cycleArchive:[{sessions:[{date:day(2),logs:[{sets:[{min:20}]}]}]}]},
    nutrition:{days:{[day(0)]:{meals:[{items:[{cal:500.4,p:20},{cal:'300',p:'10'}]}]},[day(1)]:{meals:[{items:[]}]}}},
    progress:{programStart:day(6),steps:rows('5000'),bw:rows(''),sleep:rows(''),programs:[{start:'2026-12-21',steps:rows('7000'),sleep:rows('7'),bw:rows('80')}]}};
  const week=W.localWeek(docs,today);
  assert.deepEqual(week.map(d=>d.day),Array.from({length:7},(_,i)=>day(i)));
  assert.deepEqual(week.map(d=>d.trained),[true,false,true,false,false,false,false]);
  assert.deepEqual([week[0].kcal,week[0].protein,week[1].kcal],[800,30,null]);
  assert.deepEqual([week[0].steps,week[5].steps,week[6].steps],[7000,7000,5000]);
  assert.equal(W.weightChange(good()),-.6);
  assert.deepEqual([1,2,3,4,7].map(n=>W.spread(n).length),[1,2,3,4,7]);
  assert.equal(W.spread(8),null);
});
