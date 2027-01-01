import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const read=f=>fs.readFileSync(new URL('../'+f,import.meta.url),'utf8');
const card=read('share-card.js'),training=read('workouts.html');

test('share cards are drawn large and shared as a picture only',()=>{
  assert.match(card,/const OUT=2160/);
  assert.match(card,/navigator\.share\(\{files:\[f\]\}\)/);
  assert.doesNotMatch(card,/createLinearGradient|createRadialGradient/);
  for(const page of ['index.html','nutrition.html','workouts.html'])assert.match(read(page),/src="share-card\.js"/,page);
});

test('a lift is a record only when it beats an earlier day',()=>{
  const from=training.indexOf('const liftKey='),to=training.indexOf('function sessionCard()');
  const make=sessions=>new Function('data',training.slice(from,to)+';return liftRecord;')({sessions,cycleArchive:[]});
  const log=(date,name,...sets)=>({date,logs:[{name,sets:sets.map(([weight,reps])=>({weight:String(weight),reps:String(reps)}))}]});
  const now=[{weight:100,reps:5}],day='2027-01-10';
  assert.equal(make([])('Bench Press',day,now),'');
  assert.equal(make([log(day,'Bench Press',[90,5])])('Bench Press',day,now),'');
  assert.equal(make([log('2027-01-03','bench  press',[95,5])])('Bench Press',day,now),'100 kg');
  assert.equal(make([log('2027-01-03','Bench Press',[100,8])])('Bench Press',day,now),'');
  assert.equal(make([log('2027-01-20','Bench Press',[60,5])])('Bench Press',day,now),'');
  assert.equal(make([log('2027-01-03','Pull-ups',[0,8])])('Pull-ups',day,[{weight:0,reps:10}]),'10 reps');
});
