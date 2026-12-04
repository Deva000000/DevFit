import test from 'node:test';
import assert from 'node:assert/strict';
import {domainHandler,sessionClaims} from './session-fixture.mjs';

process.env.SUPABASE_SERVICE_KEY='synthetic-inbox-service';
process.env.DEVFIT_JWT_SECRET='synthetic-inbox-jwt';
const {signToken}=await import('../api/_lib.js');
const handler=domainHandler((await import('../api/data.js')).default);
const {personalRecords,paymentNotices,reminder}=await import('../api/_notification-inbox.js');
const owner='inbox-owner@example.invalid';
const id='7354e505-9477-4359-9442-2e3748a007ef';
const started='2026-03-01T10:00:00Z';
const paid={id,livemode:true,offer_label:'DevFit Pro',amount_cents:1990,currency:'myr',status:'paid',paid_at:started,created_at:started,email:owner,checkout_url:'private',stripe_payment_intent:'private'};
const session=(date,weight,reps=8,name='Bench press')=>({date,logs:[{name,sets:[{weight,reps}]}]});
const request=(fields,signed=true)=>({method:'POST',headers:{host:'devfit.test',origin:'https://devfit.test',...(signed?{authorization:'Bearer '+signToken(sessionClaims({email:owner}))}:{})},
  body:{op:'notificationInbox',...fields}});
const res=()=>({headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(v){this.body=v;}});

test('personal records build from dated retained logs and ignore baseline, ties, incomplete, and future sets',()=>{
  const original=session('2026-10-01',50);
  const updated=session('2026-10-02',60);
  const data={sessions:[updated,session('2026-10-03',60),session('2026-10-04',70,0),session('2027-01-01',75),session('2026-10-03',0,10),session('2026-10-04',0,12)],
    cycleArchive:[{sessions:[original,updated]}]};
  const rows=personalRecords(data,'2026-12-04');
  assert.deepEqual(rows.map(({when,detail})=>[when,detail]),[['2026-10-02','Bench press · 60 kg — nice work!'],['2026-10-04','Bench press · 12 reps — nice work!']]);
  assert.equal(new Set(rows.map(row=>row.id)).size,2);
  assert.deepEqual(rows[1].scorecard,{exercise:'Bench press',metric:12,unit:'reps',sets:[{number:1,weight:0,reps:12}]});
});
test('PR scorecards keep real set numbers, reps and loads from the record workout only',()=>{
  const day='2026-12-03';
  const baseline=session('2026-12-02',45);
  const otherWorkout=session(day,47.5,12);
  const record={date:day,logs:[{name:'Bench press',sets:[{weight:50,reps:2},{weight:50,reps:5},
    {weight:50,reps:''},{weight:40,reps:7}]}]};
  const [row]=personalRecords({sessions:[baseline,otherWorkout,record],cycleArchive:[{sessions:[record]}]},'2026-12-04');
  assert.equal(row.action,undefined);
  assert.deepEqual(row.scorecard,{exercise:'Bench press',metric:50,unit:'kg',sets:[
    {number:1,weight:50,reps:2},{number:2,weight:50,reps:5},{number:4,weight:40,reps:7}
  ]});
});
test('only live paid orders offer invoice download; payment summaries contain no identifiers besides the account-scoped order ID',()=>{
  const items=paymentNotices([paid,{...paid,livemode:false},{...paid,status:'refunded'},{...paid,status:'pending',paid_at:null}],
    [{id,uploaded_at:started,status:'verified',reference:'hidden',proof:'not in notification'}]);
  assert.equal(items.filter(v=>v.action==='invoice').length,1);
  assert.equal(items.length,4);
  assert.match(items[0].detail,/RM19.90/);
  assert.equal(JSON.stringify(items).includes('private'),false);
  assert.equal(JSON.stringify(items).includes(owner),false);
});
test('access reminders use real dates, change state at the due date, and reject invalid calendar days',()=>{
  assert.equal(reminder('2026-12-12','2026-12-04'),null);
  assert.equal(reminder('2026-12-11','2026-12-04').title,'Pro access ending soon');
  assert.equal(reminder('2026-12-04','2026-12-04').title,'Pro access ends today');
  assert.equal(reminder('2026-12-03','2026-12-04').title,'Pro access ended');
  assert.equal(reminder('2026-11-31','2026-12-04'),null);
});
test('inbox checks the signed account, limits history, and returns useful results if one source is unavailable',async()=>{
  const saved=fetch;const calls=[];
  globalThis.fetch=async(url,opt)=>{
    const u=new URL(url);const kind=u.pathname.split('/').at(-1);calls.push(kind);
    if(kind==='consume_devfit_rate_limit')return Response.json({allowed:true});
    if(kind==='devfit_coach_workspace'){
      assert.equal(JSON.parse(opt.body).p_actor,owner);
      return Response.json({status:'ok',invites:[{id,team:'Test coach',expiresAt:'2099-01-03T00:00:00Z'}],connection:{plan:{sensitive:true}}});
    }
    assert.equal(u.searchParams.get('email'),'eq.'+owner);
    if(kind==='devfit_checkout_orders'){
      assert.equal(u.searchParams.get('livemode'),'eq.true');
      assert.equal(u.searchParams.get('limit'),'26');
      return Response.json(Array.from({length:26},()=>paid));
    }
    if(kind==='devfit_data'){
      assert.equal(u.searchParams.get('data_type'),'eq.workouts');return Response.json([{data:{sessions:[session('2026-01-01',35),session('2026-01-02',40)]}}]);
    }
    assert.equal(kind,'devfit_payments');return new Response(null,{status:503});
  };
  try{
    const denied=res();await handler(request({mode:'full'},false),denied);assert.equal(denied.code,401);
    const invalid=res();await handler(request({mode:'older',offset:3}),invalid);assert.equal(invalid.code,400);
    const r=res();await handler(request({mode:'full',email:'another@example.invalid'},true),r);
    assert.equal(r.code,200);
    assert.equal(r.body.nextOffset,25);
    assert.deepEqual(r.body.missing,['Payments']);
    assert.equal(r.body.items.some(item=>item.kind==='coach'),true);
    assert.equal(r.body.items.some(item=>item.kind==='record'),true);
    assert.equal(JSON.stringify(r.body).includes('sensitive'),false);
    assert.match(r.headers['Cache-Control'],/no-store/);
    assert.equal(calls.filter(x=>x==='devfit_checkout_orders').length,1);
  }finally{globalThis.fetch=saved;}
});
