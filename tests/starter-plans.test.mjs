import test from 'node:test';
import assert from 'node:assert/strict';
import '../starter-plans.js';
import '../input-limits.js';

test('each optional starter has the chosen workout frequency and no activity history',()=>{
  let id=0;
  for(const days of [2,3,4]){
    const data=DevFitStarter.addWorkoutPlan(null,days,()=>String(++id));
    assert.equal(data.plan.workouts.length,days);
    assert.deepEqual(data.sessions,[]);
    assert.ok(data.plan.workouts.every(w=>w.exercises.every(e=>DevFitLimits.repsText(e)==='8–12')));
  }
  assert.equal(DevFitStarter.addWorkoutPlan(null,0,()=>String(++id)),null);
});
test('a starter cannot replace a routine or anything from an existing training session',()=>{
  const current={plan:{name:'My routine',workouts:[{id:'mine'}]},sessions:[{id:'logged'}]};
  const before=JSON.stringify(current);
  assert.equal(DevFitStarter.addWorkoutPlan(current,2,()=> 'unused'),null);
  assert.equal(JSON.stringify(current),before);
  assert.equal(DevFitStarter.addWorkoutPlan({plan:{workouts:[]},sessions:[{id:'logged'}]},3,()=> 'unused'),null);
});
test('a calorie budget is fully allocated to four example meals without producing food logs',()=>{
  const meals=DevFitStarter.mealOutline(2203);
  assert.equal(meals.length,4);
  assert.equal(meals.reduce((n,m)=>n+m.kcal,0),2203);
  assert.ok(meals.every(m=>!Object.hasOwn(m,'items')));
  for(const bad of ['',NaN,Infinity,-10,99999])assert.deepEqual(DevFitStarter.mealOutline(bad),[]);
});
test('rep targets stay backward compatible and descending or incomplete ranges are not accepted',()=>{
  assert.deepEqual(DevFitLimits.parseReps('8-12'),{min:8,max:12});
  assert.deepEqual(DevFitLimits.parseReps('8 – 12'),{min:8,max:12});
  assert.deepEqual(DevFitLimits.parseReps('10'),{min:10,max:''});
  assert.equal(DevFitLimits.repsText({tReps:10}),'10');
  assert.equal(DevFitLimits.repsText({tReps:8,tRepsMax:12}),'8–12');
  for(const bad of ['12-8','8-','8-8','0-8','8-1001','8-12.5'])assert.equal(DevFitLimits.parseReps(bad),null);
});
