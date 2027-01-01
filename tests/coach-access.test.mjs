import assert from 'node:assert/strict';
import test from 'node:test';
import {domainHandler,sessionClaims} from './session-fixture.mjs';

process.env.SUPABASE_SERVICE_KEY='synthetic-coach-service';
process.env.DEVFIT_JWT_SECRET='synthetic-coach-jwt';
process.env.DEVFIT_ADMIN_PASSWORD='synthetic-owner-only';
const {signToken,signAdminSession}=await import('../api/_lib.js');
const data=domainHandler((await import('../api/data.js')).default);
const admin=(await import('../api/admin.js')).default;
const {coachPlan,normalizeCoachPhone}=await import('../api/_coach.js');
const client='coach-client@example.invalid';
const validId='c3c5014a-de80-48c4-8809-333f3accd6ae';
const res=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(v){this.body=v;}});
const request=(body,signed=true)=>({method:'POST',headers:{host:'devfit.test',origin:'https://devfit.test',
  ...(signed?{authorization:'Bearer '+signToken(sessionClaims({email:client}))}:{})},body});
const mock=v=>new Response(JSON.stringify(v));
const plan=()=>({schedule:Array.from({length:7},()=>({name:'',exercises:[]})),nutrition:{kcal:2000,protein:120,carbs:null,fat:null,guide:''},
  steps:7000,sleepMinutes:480,workoutNotes:''});

test('coach uses the signed identity, never a body-supplied actor, and API responses are not cached',async()=>{
  const saved=fetch;
  globalThis.fetch=async(u,o)=>{
    assert.match(String(u),/\/devfit_coach_workspace$/);
    assert.deepEqual(JSON.parse(o.body),{p_actor:client,p_op:'day',p_args:{id:validId,day:'2026-12-03'}});
    return mock({status:'not_found'});
  };
  try{
    const r=res();
    await data(request({op:'coach',action:'day',id:validId,day:'2026-12-03',actor:'trainer@example.invalid',email:'someone-else@example.invalid'}),r);
    assert.equal(r.code,404);assert.match(r.headers['Cache-Control'],/no-store/);
  }finally{globalThis.fetch=saved;}
});
test('unsigned, invalid, and owner-only coaching requests are rejected before the coach RPC',async()=>{
  const saved=fetch;let calls=0;
  globalThis.fetch=async u=>{if(!String(u).includes('consume_devfit_rate_limit'))calls++;return mock({allowed:true});};
  try{
    const cases=[[{action:'home'},false,401],[{action:'setCoachRole',enabled:true},true,400],
      [{action:'day',id:validId,day:'2026-02-30'},true,400],[{action:'sharing',id:validId,workouts:'true'},true,400]];
    for(const [b,s,expected] of cases){const r=res();await data(request({op:'coach',...b},s),r);assert.equal(r.code,expected);}
    const r=res();await admin(request({action:'setCoachRole',email:client,enabled:true,seats:2}),r);assert.equal(r.code,401);
    assert.equal(calls,0);
  }finally{globalThis.fetch=saved;}
});
test('navigation sends only the signed account’s two role flags and a change marker, not plans, names, or invitations',async()=>{
  const saved=fetch;
  globalThis.fetch=async(u,o)=>{
    assert.match(String(u),/\/devfit_coach_workspace$/);
    assert.deepEqual(JSON.parse(o.body),{p_actor:client,p_op:'home',p_args:{}});
    return mock({status:'ok',trainer:{team:'Private team'},connection:{plan:{private:true},revision:4,reviews:[{note:'Private note',created_at:'2026-12-30T01:00:00Z'}]},invites:[{id:validId}]});
  };
  try{
    const r=res();await data(request({op:'coach',action:'navigation',actor:'someone-else@example.invalid'}),r);
    assert.equal(r.code,200);
    assert.deepEqual(r.body,{trainer:true,client:true,news:'4|2026-12-30T01:00:00Z'});
    assert.match(r.headers['Cache-Control'],/no-store/);
  }finally{globalThis.fetch=saved;}
});
test('coach home returns team and plan but not private contact values',async()=>{
  const saved=fetch;
  globalThis.fetch=async()=>mock({status:'ok',trainer:{team:'Example',contactEmail:'trainer@example.invalid',phone:'+12025550101'},
    connection:{team:'Other team',contactEmail:'other@example.invalid',phone:'+12025550102',plan:{schedule:[]}}});
  try{
    const r=res();
    await data(request({op:'coach',action:'home'}),r);
    assert.equal(r.code,200);
    assert.deepEqual(r.body.trainer,{team:'Example'});
    assert.deepEqual(r.body.connection,{team:'Other team',plan:{schedule:[]}});
  }finally{globalThis.fetch=saved;}
});
test('owner cookie is the only path to trainer-role writes',async()=>{
  const saved=fetch;
  let cap=2;
  globalThis.fetch=async(u,o)=>{
    assert.match(String(u),/\/devfit_coach_owner$/);
    const args=JSON.parse(o.body);
    assert.equal(args.p_email,client);
    if(args.p_enabled===null)assert.equal(args.p_seats,null);
    else {
      assert.equal(args.p_enabled,true);
      assert.equal(args.p_seats,10);cap=args.p_seats;
    }
    return mock({status:'ok',enabled:true,seats:cap});
  };
  try{
    for(const [action,seats,status,expected] of [
      ['coachRole',null,200,2],['setCoachRole',51,400],['setCoachRole',10,200,10],['coachRole',null,200,10]
    ]){
      const r=res(),req=request({action,email:client.toUpperCase(),enabled:true,seats},false);
      req.headers.cookie='devfit_admin_session='+signAdminSession();
      await admin(req,r);assert.equal(r.code,status);
      if(status===200){assert.equal(r.body.enabled,true);assert.equal(r.body.seats,expected);}
    }
  }finally{globalThis.fetch=saved;}
});
test('rate limiter gates new sharing but cannot block a request to stop sharing',async()=>{
  const saved=fetch;let writes=0;
  globalThis.fetch=async u=>{
    if(String(u).includes('consume_devfit_rate_limit'))return mock({allowed:false,retry_after:25});
    assert.match(String(u),/\/devfit_coach_workspace$/);writes++;return mock({status:'ok'});
  };
  try{
    for(const [workouts,expected] of [[true,429],[false,200]]){
      const r=res();await data(request({op:'coach',action:'sharing',id:validId,workouts,nutrition:false,checkins:false}),r);
      assert.equal(r.code,expected);
    }
    assert.equal(writes,1);
  }finally{globalThis.fetch=saved;}
});
test('structured plan permits one week and bounded values without admitting unrelated fields',()=>{
  const clean=coachPlan({...plan(),email:client,tier:'pro',rawLog:{private:true}});
  assert.equal(clean.email,undefined);assert.equal(clean.rawLog,undefined);
  assert.equal(clean.nutrition.kcal,2000);assert.equal(clean.schedule.length,7);
  for(const patch of [{steps:-1},{sleepMinutes:1441},{nutrition:{kcal:'2000'}},{schedule:[]}]){
    assert.throws(()=>coachPlan({...plan(),...patch}));
  }
  const p=plan();p.schedule[0].exercises=[{name:'Lateral raise',sets:3,reps:15,load:7.5}];
  assert.equal(coachPlan(p).schedule[0].exercises[0].load,7.5);
  p.schedule[0].exercises[0].reps=null;assert.throws(()=>coachPlan(p));
});
test('coach WhatsApp accepts local Malaysian, international and optional values',()=>{
  for(const [input,expected] of [['0123456789','+60123456789'],['011-2345 6789','+601123456789'],['60123456789','+60123456789'],
    ['+60 (12) 345-6789','+60123456789'],['+44 7700 900123','+447700900123'],['','']]){
    assert.equal(normalizeCoachPhone(input),expected);
  }
  for(const input of ['12', '---', '+600123456789', '012abc56789', '01234567890000', '+1234567890123456', null]){
    assert.throws(()=>normalizeCoachPhone(input));
  }
});
test('profile save passes canonical phone to the database and invalid inputs have field-specific errors',async()=>{
  const saved=fetch;let writes=0;
  globalThis.fetch=async(u,o)=>{
    if(String(u).includes('consume_devfit_rate_limit'))return mock({allowed:true});
    assert.match(String(u),/\/devfit_coach_workspace$/);
    assert.deepEqual(JSON.parse(o.body),{p_actor:client,p_op:'profile',p_args:{team:'Test team',contactEmail:'',phone:'+60123456789'}});
    writes++;return mock({status:'ok'});
  };
  try{
    const profile={op:'coach',action:'profile',team:'Test team',contactEmail:'',phone:'012-345 6789'};
    for(const [patch,code] of [[{phone:'123'},'profile_phone'],[{team:'A'},'profile_team'],[{contactEmail:'bad email'},'profile_email']]){
      const r=res();await data(request({...profile,...patch}),r);assert.equal(r.code,400);assert.equal(r.body.error,code);
    }
    for(const [email,code] of [[client.toUpperCase(),'self_invite'],['bad email','invite_email']]){
      const r=res();await data(request({op:'coach',action:'invite',email}),r);assert.equal(r.code,400);assert.equal(r.body.error,code);
    }
    const r=res();await data(request(profile),r);assert.equal(r.code,200);assert.equal(writes,1);
  }finally{globalThis.fetch=saved;}
});

test('weekly overview uses the signed trainer and stays usable before its migration is installed',async()=>{
  const saved=fetch;let installed=false;
  globalThis.fetch=async(u,o)=>{
    assert.match(String(u),/\/devfit_coach_overview$/);
    assert.deepEqual(JSON.parse(o.body),{p_actor:client});
    return installed?mock({status:'ok',today:'2026-12-30',clients:[{id:validId}]}):new Response('{}',{status:404});
  };
  try{
    let r=res();await data(request({op:'coach',action:'overview',actor:'someone-else@example.invalid'}),r);
    assert.equal(r.code,200);assert.deepEqual(r.body,{clients:null});
    installed=true;r=res();await data(request({op:'coach',action:'overview'}),r);
    assert.deepEqual(r.body,{today:'2026-12-30',clients:[{id:validId}]});
  }finally{globalThis.fetch=saved;}
});

test('rep ranges survive a coach plan, and a backwards range is rejected',()=>{
  const plan=top=>({schedule:Array.from({length:7},(_,i)=>({name:'A',exercises:i?[]:[{name:'Row',sets:3,reps:8,repsMax:top,load:null}]})),
    nutrition:{kcal:null,protein:null,carbs:null,fat:null,guide:''},steps:null,sleepMinutes:null,workoutNotes:''});
  assert.equal(coachPlan(plan(12)).schedule[0].exercises[0].repsMax,12);
  assert.equal('repsMax' in coachPlan(plan(null)).schedule[0].exercises[0],false);
  assert.throws(()=>coachPlan(plan(6)),/invalid/);
});
