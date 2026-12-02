import test from 'node:test';
import assert from 'node:assert/strict';
import {domainHandler,sessionClaims} from './session-fixture.mjs';
process.env.SUPABASE_SERVICE_KEY='student-fixture-only';process.env.DEVFIT_JWT_SECRET='student-fixture-only';process.env.DEVFIT_ADMIN_PASSWORD='student-owner-fixture';
const {handleStudentOperation,handleStudentAdmin}=await import('../api/_students.js');
const {default:raw}=await import('../api/data.js');
const {default:admin}=await import('../api/admin.js');
const {signToken,signAdminSession}=await import('../api/_lib.js');
const id='00000000-0000-4000-8000-000000000001',email='student@example.invalid';
const capture=()=>({setHeader(){},status(n){this.code=n;return this;},json(v){this.body=v;}});
const response=v=>new Response(JSON.stringify(v));
const valid={op:'submitStudent',name:'QA Student',phone:'+60123456789',consent:true,requestId:id,image:'data:image/jpeg;base64,'+Buffer.from('ffd8ffdb0011223344','hex').toString('base64')};
async function student(body){const r=capture();await handleStudentOperation({headers:{}},r,email,body);return r;}
async function owner(action,body){const r=capture();await handleStudentAdmin(r,action,body);return r;}
test('student routes require a current signed account; owner review requires admin session',async()=>{
 const old=fetch;globalThis.fetch=async u=>{assert.match(String(u),/consume_devfit_rate_limit/);return response({allowed:true});};
 try{const r=capture();await domainHandler(raw)({method:'POST',headers:{host:'devfitportal.vercel.app'},body:{op:'submitStudent'}},r);assert.equal(r.code,401);
 const a=capture();await admin({method:'POST',headers:{host:'devfitportal.vercel.app',origin:'https://devfitportal.vercel.app'},body:{action:'reviewStudent',id,approved:true}},a);assert.equal(a.code,401);
 }finally{globalThis.fetch=old;}
});
test('student status is scoped to signed owner and exposes no evidence paths',async()=>{
 const old=fetch;globalThis.fetch=async u=>{const url=new URL(u);assert.equal(url.searchParams.get('email'),'eq.'+email);assert(!url.searchParams.get('select').includes('storage_path'));return response(url.pathname.endsWith('devfit_student_requests')?[{id,status:'pending'}]:[]);};
 try{const r=await student({op:'studentStatus',email:'victim@example.invalid'});assert.equal(r.code,200);assert.equal(r.body.approved,false);assert.equal(r.body.requests[0].status,'pending');}finally{globalThis.fetch=old;}
});
test('stale apps cannot submit a new student card after coaching checkout closes',async()=>{
 const old=fetch;globalThis.fetch=async()=>{throw Error('new submission must not reach storage');};
 try{
  const r=capture();
  await domainHandler(raw)({method:'POST',headers:{host:'devfitportal.vercel.app',authorization:'Bearer '+signToken(sessionClaims({email}))},body:valid},r);
  assert.equal(r.code,410);assert.equal(r.body.error,'student_verification_closed');
 }finally{globalThis.fetch=old;}
});
test('missing consent, invalid contact and non-image uploads cannot reach storage',async()=>{
 const old=fetch;let uploads=0;globalThis.fetch=async u=>{if(String(u).includes('/storage/'))uploads++;return response(String(u).includes('/rpc/')?{allowed:true}:[]);};
 try{for(const change of [{consent:false},{phone:'x'},{requestId:'x'},{image:'data:image/svg+xml;base64,AAAA'},{image:'data:image/jpeg;base64,AAAA'}])assert.equal((await student({...valid,...change})).code,400);assert.equal(uploads,0);}finally{globalThis.fetch=old;}
});
test('student upload commits review and durable notification atomically using signed identity',async()=>{
 const old=fetch;let params;globalThis.fetch=async(u,o={})=>{
 const url=String(u);if(url.includes('consume_devfit_rate_limit'))return response({allowed:true});
 if(url.includes('devfit_student_requests?'))return response([]);
 if(url.includes('/storage/v1/object/'))return response({});
 assert(url.endsWith('/submit_devfit_student'));params=JSON.parse(o.body);return response({status:'ok',id:params.p_id,duplicate:false});};
 try{const r=await student({...valid,email:'victim@example.invalid',approved:true});assert.equal(r.code,201);assert.equal(params.p_email,email);assert.equal(params.p_request,id);assert.equal(r.body.notificationQueued,true);assert(!JSON.stringify(r.body).includes('storage_path'));}finally{globalThis.fetch=old;}
});
test('an ambiguous commit timeout never deletes a possibly saved student card',async()=>{
 const old=fetch;let deletes=0;globalThis.fetch=async(u,o={})=>{if(o.method==='DELETE')deletes++;if(String(u).includes('consume_devfit_rate_limit'))return response({allowed:true});if(String(u).includes('devfit_student_requests?'))return response([]);if(String(u).includes('/storage/'))return response({});return new Response('',{status:503});};
 try{const r=await student(valid);assert.equal(r.code,503);assert.equal(r.body.error,'student_confirmation_pending');assert.equal(deletes,0);}finally{globalThis.fetch=old;}
});
test('a saved request id makes a lost-response retry idempotent without another upload',async()=>{
 const old=fetch;let uploads=0;globalThis.fetch=async u=>{if(String(u).includes('/storage/'))uploads++;return response(String(u).includes('consume_devfit_rate_limit')?{allowed:true}:[{id,status:'pending'}]);};
 try{const r=await student(valid);assert.equal(r.code,200);assert.equal(r.body.duplicate,true);assert.equal(uploads,0);}finally{globalThis.fetch=old;}
});
test('owner review never activates Pro, removes evidence, and retains cleanup failure visibility',async()=>{
 const old=fetch;let writes=[];globalThis.fetch=async(u,o={})=>{const url=String(u);writes.push({url,method:o.method,body:o.body});
 if(url.includes('devfit_student_requests?')&&(!o.method||o.method==='GET'))return response([{id,email,status:'pending',storage_path:'private/card.jpg',card_deleted:false}]);
 if(url.endsWith('review_devfit_student'))return response({status:'ok'});
 if(o.method==='DELETE')return new Response('',{status:503});
 return response([]);};
 try{const r=await owner('reviewStudent',{id,approved:true});assert.equal(r.code,200);assert.equal(r.body.cardRemoved,false);assert(!writes.some(x=>x.url.includes('devfit_subscribers')||x.url.includes('fulfill_devfit_checkout')));}finally{globalThis.fetch=old;}
});
test('reviewed cards cannot be opened and direct owner flag cannot bypass review',async()=>{
 const old=fetch;globalThis.fetch=async()=>response([{id,status:'approved',card_deleted:true}]);
 try{assert.equal((await owner('studentProof',{id})).code,409);
 const res=capture();await admin({method:'POST',headers:{host:'devfitportal.vercel.app',origin:'https://devfitportal.vercel.app',cookie:'devfit_admin_session='+signAdminSession()},body:{action:'studentEligibility',email,approved:true}},res);assert.equal(res.code,400);assert.equal(res.body.error,'review_student_card_first');
 }finally{globalThis.fetch=old;}
});
