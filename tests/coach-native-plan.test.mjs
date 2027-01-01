import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import {coachPlan} from '../api/_coach.js';

const code=fs.readFileSync(new URL('../coach-plan-bridge.js',import.meta.url),'utf8');
const id='c3c5014a-de80-48c4-8809-333f3accd6ae';
const draftKey='devfit_native_coach_draft_v1';
const sample=()=>({
  schedule:Array.from({length:7},()=>({name:'',exercises:[]})),
  nutrition:{kcal:null,protein:null,carbs:null,fat:null,guide:''},steps:null,sleepMinutes:null,workoutNotes:''
});
const plain=v=>JSON.parse(JSON.stringify(v));
function browser(storage,search='',user='trainer@example.invalid'){
  const owner={email:user};let next='';
  const window={DevFitAuth:{getUser:()=>owner,getToken:()=>owner.email?'signed':''}};
  const dataset={};
  vm.runInNewContext(code,{window,document:{documentElement:{dataset}},URLSearchParams,addEventListener(){},
    sessionStorage:{getItem:k=>storage.get(k),setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
    history:{replaceState(){}},location:{search,assign:url=>{next=url;}}});
  return {bridge:window.DevFitCoachPlan,owner,dataset,url:()=>next};
}
function open(storage,kind,day=0){
  const initial=browser(storage);
  initial.bridge.continueTo(kind,id,'Example client',sample(),7,day);
  return browser(storage,new URL(initial.url(),'https://devfit.invalid').search);
}
const food={name:'Oats',brand:'',grams:75,base:{cal:389,p:17,c:66,f:7},cal:292,p:13,c:49.5,f:5.25};

test('normal editors require an authenticated same-tab draft, bound to the exact signed account and client',()=>{
  const storage=new Map();
  assert.equal(browser(storage,'?coachDraft='+id).dataset.coachDraft,'unavailable');
  const page=open(storage,'training');
  assert.equal(page.dataset.coachDraft,'open');
  assert.equal(browser(storage,'?coachDraft='+id,'other@example.invalid').dataset.coachDraft,'unavailable');
  assert.equal(browser(storage,'?coachDraft=other').dataset.coachDraft,'unavailable');
  page.owner.email='new@example.invalid';
  assert.throws(()=>page.bridge.saveTraining({plan:{workouts:[]}}),/Sign in/);
  const raw=JSON.parse(storage.get(draftKey));raw.at=Date.now()-6*3600000-1;storage.set(draftKey,JSON.stringify(raw));
  assert.equal(browser(storage,'?coachDraft='+id).dataset.coachDraft,'unavailable');
});

test('shared Training editor round-trips strength, cardio and notes without touching other scheduled days',()=>{
  const storage=new Map(),page=open(storage,'training',4);
  const w={plan:{notes:'Warm up first',workouts:[{name:'Upper',exercises:[
    {name:'Bench press',type:'strength',tSets:3,tReps:8,tLoad:50},
    {name:'Cycling',type:'cardio',tMin:25,tKm:7.25}
  ]}]}};
  page.bridge.saveTraining(w);
  const reopened=browser(storage,'?coachDraft='+id).bridge;
  const plan=coachPlan(plain(reopened.read(id).plan));
  assert.equal(plan.schedule[0].exercises.length,0);
  assert.deepEqual(plan.schedule[4].exercises,[{name:'Bench press',sets:3,reps:8,load:50},{kind:'cardio',name:'Cycling',minutes:25,km:7.25}]);
  assert.equal(plan.workoutNotes,'Warm up first');
  assert.equal(reopened.draftTraining().plan.workouts[0].exercises[1].tKm,7.25);
  const conn={id,plan,revision:7};
  assert.equal(reopened.forDay(conn,'2026-12-03'),null);
  assert.equal(reopened.forDay(conn,'2026-12-04').name,'Upper');
  assert.notEqual(reopened.forDay(conn,'2026-12-04').id,reopened.forDay({...conn,revision:8},'2026-12-04').id);
});

test('shared Nutrition editor preserves portions, strips diary identifiers, and gives loggable meals stable IDs per revision',()=>{
  const storage=new Map(),{bridge}=open(storage,'nutrition'),date='2026-12-04';
  bridge.saveNutrition({targets:{cal:1800,p:100,c:'',f:0},days:{
    [date]:{meals:[{id:'owner-id',name:'Breakfast',items:[{...food,id:'private-item',source:'USDA'}]}]},
    '2026-12-03':{meals:[{name:'Private diary',items:[food]}]}
  }},date);
  const plan=coachPlan(plain(bridge.read(id).plan));
  assert.deepEqual(plan.nutrition,{kcal:1800,protein:100,carbs:null,fat:0,guide:'',meals:[{name:'Breakfast',items:[food]}]});
  assert.equal(bridge.draftNutrition(date).days[date].meals[0].items[0].grams,75);
  const conn={id,plan,revision:1},[meal]=bridge.nutritionChoices(conn);
  assert.equal(meal.id,bridge.nutritionChoices(conn)[0].id);
  assert.notEqual(meal.id,bridge.nutritionChoices({...conn,revision:2})[0].id);
  assert.match(meal.items[0].id,/^coach-/);
  assert.equal(meal.items[0].source,'coach');
  assert.equal(bridge.nutritionChoices({id:'not-an-id',plan}).length,0);
});

test('server rejects out-of-bounds coaching plans and accepts legacy plans without any structured meals',()=>{
  assert.equal(coachPlan(sample()).nutrition.meals,undefined);
  const p=sample();
  p.schedule[0].exercises=[{kind:'cardio',name:'Run',minutes:1441,km:5}];
  assert.throws(()=>coachPlan(p),/invalid/);
  p.schedule[0].exercises=[];
  p.nutrition.meals=[{name:'Lunch',items:[{...food,cal:'100'}]}];
  assert.throws(()=>coachPlan(p),/invalid/);
  p.nutrition.meals=[{name:'Lunch',items:Array.from({length:17},()=>food)}];
  assert.throws(()=>coachPlan(p),/invalid/);
  p.nutrition.meals=Array.from({length:8},()=>({name:'Long name '.repeat(6).trim(),items:Array.from({length:16},()=>({...food,name:'X'.repeat(150)}))}));
  assert.throws(()=>coachPlan(p),/invalid/);
});

test('normal workout templates map to distinct weekdays and round-trip without a personal plan name',()=>{
  const storage=new Map(),{bridge}=open(storage,'training');
  const personal={name:'Reusable split',client:'Private label',notes:'Start with warm-up sets',workouts:[
    {name:'Upper',exercises:[{name:'Bench',tSets:3,tReps:8}]},
    {name:'Cardio',exercises:[{name:'Cycling',type:'cardio',tMin:22,tKm:7.25}]}
  ]};
  const untouched=structuredClone(personal);
  assert.throws(()=>bridge.importLibraryPlan(personal,[4,4]),/different weekday/);
  assert.throws(()=>bridge.importLibraryPlan({...personal,workouts:[{exercises:Array(13).fill({name:'X'})}]},[0]),/12 exercises/);
  bridge.importLibraryPlan(personal,[1,4]);
  const draft=coachPlan(plain(bridge.read(id).plan));
  assert.deepEqual(draft.schedule[1].exercises,[{name:'Bench',sets:3,reps:8,load:null}]);
  assert.deepEqual(draft.schedule[4].exercises,[{name:'Cycling',kind:'cardio',minutes:22,km:7.25}]);
  assert.equal(draft.schedule[0].exercises.length,0);
  assert.equal(draft.nutrition.guide,'');
  const reusable=bridge.snapshotTraining();
  assert.equal(reusable.client,'');assert.equal(reusable.workouts.length,2);
  assert.deepEqual(personal,untouched);
  bridge.clearTraining();
  assert.equal(bridge.snapshotTraining().workouts.length,0);
});

test('a client plan becomes a reusable template and a saved diet becomes a valid plan',()=>{
  const {bridge}=browser(new Map()),plan=sample();
  plan.schedule[2]={name:'Pull',exercises:[{name:'Row',sets:3,reps:8,repsMax:12,load:40}]};
  plan.workoutNotes='Warm up';
  const template=plain(bridge.templateOf(plan,'Pull day'));
  assert.deepEqual([template.name,template.client,template.notes,template.workouts.length],['Pull day','','Warm up',1]);
  const back=plain(bridge.mapLibraryPlan(template,[4]));
  assert.deepEqual(back.schedule[4].exercises,plan.schedule[2].exercises);
  // Diary items can carry ids, sources and odd values; only bounded plan fields remain.
  plan.nutrition.meals=plain(bridge.planMeals([{id:'m',name:' Lunch ',items:[{...food,id:'x',source:'USDA',p:'13',c:-4}]}]));
  const sent=coachPlan(plan);
  assert.deepEqual(sent.nutrition.meals,[{name:'Lunch',items:[{...food,c:0}]}]);
  assert.match(plain(bridge.diaryMeals(sent.nutrition.meals))[0].items[0].id,/^planned-/);
});
