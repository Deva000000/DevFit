// Who can reach the owner panel. Everyone except the signed-in owner must get the
// same "page not found" as any unknown address.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {domainHandler,ownerCookie,ownerHandler,ownerEmail,deviceId,sessionClaims} from './session-fixture.mjs';
process.env.DEVFIT_JWT_SECRET='synthetic-owner-panel';process.env.SUPABASE_SERVICE_KEY='synthetic';process.env.DEVFIT_ADMIN_PASSWORD='synthetic long password';
const {default:admin,nextMonth}=await import('../api/admin.js');
const {signToken,signAdminSession}=await import('../api/_lib.js');
const {setBrowserSession}=await import('../api/_browser-session.js');
const {ownerLinks,isOwner}=await import('../api/_owner.js');
const capture=()=>({headers:{},code:0,setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(v){this.body=v;},send(v){this.body=v;}});
const post=(body={},headers={})=>({method:'POST',headers:{host:'devfit.test',origin:'https://devfit.test',...headers},body});
const cookieFor=(email,claims={})=>{const {sid,did}=sessionClaims(claims);let c;const ctx=setBrowserSession({setHeader:(_,v)=>c=v},{email,sid,did},deviceId);return c.split(';')[0]+'; __Host-devfit_active='+ctx;};
async function withFetch(fn,run){const old=globalThis.fetch;globalThis.fetch=fn;try{return await run();}finally{globalThis.fetch=old;}}
const json=v=>new Response(JSON.stringify(v));
const allowed=async u=>json(String(u).includes('rate_limit')?{allowed:true}:[]);

test('visitors, customers, stolen cookies and forged tokens all see the same page-not-found',async()=>{
  const customer=cookieFor('customer@example.invalid'),{sid}=sessionClaims();
  const stolen='devfit_admin_session='+signAdminSession(sid);
  const forged=(()=>{const [h,,s]=signToken({}).split('.');return h+'.'+Buffer.from(JSON.stringify({...sessionClaims(),email:ownerEmail,iss:'devfit',aud:'devfit-app'})).toString('base64url')+'.'+s;})();
  const none='eyJhbGciOiJub25lIn0.'+Buffer.from(JSON.stringify({...sessionClaims(),email:ownerEmail})).toString('base64url')+'.';
  await withFetch(allowed,async()=>{
    for(const cookie of [undefined,customer,stolen,customer+'; '+stolen,'__Host-devfit_session='+forged+'; __Host-devfit_active=x','__Host-devfit_session='+none+'; __Host-devfit_active=x']){
      for(const req of [{method:'GET',headers:{host:'devfit.test',cookie}},post({action:'login',password:process.env.DEVFIT_ADMIN_PASSWORD},{cookie}),post({action:'overview'},{cookie}),post({action:'activate',email:'customer@example.invalid'},{cookie})]){
        const r=capture();await domainHandler(admin)(req,r);
        assert.equal(r.code,404);assert.match(r.body,/Page not found/);assert.doesNotMatch(r.body,/admin/i);assert.equal(r.headers['Cache-Control'],'no-store');
      }
    }
    for(const method of ['PUT','DELETE','OPTIONS']){const r=capture();await admin({method,headers:{}},r);assert.equal(r.code,404);}
  });
});
test('a bearer token of the owner is not enough: the panel needs the HttpOnly cookie of this browser',async()=>{
  await withFetch(allowed,async()=>{const r=capture();await domainHandler(admin)(post({action:'overview'},{authorization:'Bearer '+signToken(sessionClaims({email:ownerEmail}))}),r);assert.equal(r.code,404);});
});
test('a revoked owner sign-in closes the panel, even with an unlocked cookie',async()=>{
  const cookie=await ownerCookie();
  await withFetch(async()=>json({status:'revoked'}),async()=>{const r=capture();await admin({method:'GET',headers:{cookie}},r);assert.equal(r.code,404);});
});
test('the owner sees the page, then still needs the admin password, then only from this site',async()=>{
  await withFetch(allowed,async()=>{
    const page=capture();await ownerHandler(admin,{unlocked:false})({method:'GET',headers:{}},page);
    assert.equal(page.code,200);assert.match(page.body,/DevFit Admin/);assert.match(page.headers['Content-Security-Policy'],/frame-ancestors 'none'/);
    const locked=capture();await ownerHandler(admin,{unlocked:false})(post({action:'members'}),locked);assert.equal(locked.code,401);assert.equal(locked.body.error,'admin_session_required');
    for(const origin of ['https://evil.test','http://localhost','https://devfit.test.evil.test','null']){const r=capture();await ownerHandler(admin)(post({action:'members'},{origin}),r);assert.equal(r.code,403);}
    const wrong=capture();await ownerHandler(admin,{unlocked:false})(post({action:'login',password:'guess'}),wrong);assert.equal(wrong.code,401);assert.equal(wrong.headers['Set-Cookie'],undefined);
    const right=capture();await ownerHandler(admin,{unlocked:false})(post({action:'login',password:process.env.DEVFIT_ADMIN_PASSWORD}),right);
    assert.equal(right.code,200);assert.match(right.headers['Set-Cookie'],/HttpOnly; Secure; SameSite=Strict/);
  });
});
test('after the limit even the correct admin password is refused, and a database outage never opens the panel',async()=>{
  for(const [limit,code] of [[()=>json({allowed:false,retry_after:600}),429],[()=>new Response('{}',{status:503}),503]]){
    await withFetch(async u=>String(u).includes('rate_limit')?limit():json([]),async()=>{const r=capture();await ownerHandler(admin,{unlocked:false})(post({action:'login',password:process.env.DEVFIT_ADMIN_PASSWORD}),r);assert.equal(r.code,code);assert.equal(r.headers['Set-Cookie'],undefined);});
  }
});
test('the owner cannot lock or delete their own account by mistake',async()=>{
  const own=crypto.createHash('sha256').update(ownerEmail).digest('hex');let writes=0;
  await withFetch(async(u,o={})=>{if(o.method&&o.method!=='GET')writes++;return json([]);},async()=>{
    for(const body of [{action:'revoke',email:ownerEmail},{action:'deactivate',email:ownerEmail.toUpperCase()},{action:'deleteAccount',email:ownerEmail,confirmEmail:ownerEmail,confirmation:'DELETE DEVFIT ACCOUNT'},{action:'securityBlock',scope:'account',email:ownerEmail,reason:'test'},{action:'securityBlock',scope:'account',keyHash:own,reason:'test'},{action:'securityBlock',scope:'device',keyHash:sessionClaims().did,reason:'test'}]){
      const r=capture();await ownerHandler(admin)(post(body),r);assert.equal(r.code,409,body.action);assert.equal(r.body.error,'owner_protected');
    }
  });
  assert.equal(writes,0);
});
test('only the owner account is told where the panel is',()=>{
  assert.deepEqual(ownerLinks('customer@example.invalid'),{});assert.deepEqual(ownerLinks(''),{});
  assert.equal(ownerLinks(ownerEmail.toUpperCase()).links[0].href,'/owner-admin');assert.equal(isOwner(' '+ownerEmail+' '),true);assert.equal(isOwner(ownerEmail+'.evil.test'),false);
});
test('approving a receipt gives one calendar month once, and puts the receipt back if access cannot be saved',async()=>{
  for(const [day,end] of [['2027-01-02','2027-02-02'],['2027-01-31','2027-02-28'],['2028-01-31','2028-02-29'],['2027-12-15','2028-01-15']])assert.equal(nextMonth(day),end);
  const id='c3c5014a-de80-48c4-8809-333f3accd6ae';
  for(const [sub,saves,code] of [[{email:'a@b.co',approved:true,tier:'free'},true,200],[{email:'a@b.co',approved:true,tier:'free'},false,503],[{email:'a@b.co',approved:false},true,409]]){
    let status='pending';
    await withFetch(async(u,o={})=>{const url=String(u),b=o.body?JSON.parse(o.body):{};
      if(url.includes('devfit_payments')&&o.method==='PATCH'){if(url.includes('status=eq.pending')&&status!=='pending')return json([]);status=b.status;return json([{id,email:'a@b.co'}]);}
      if(url.includes('devfit_subscribers')&&o.method==='PATCH')return saves?json([{...sub,...b}]):new Response('{}',{status:500});
      if(url.includes('devfit_subscribers'))return json([sub]);return json([]);
    },async()=>{
      const r=capture();await ownerHandler(admin)(post({action:'approvePayment',id}),r);assert.equal(r.code,code);assert.equal(status,code===200?'verified':'pending');
      if(code===200){const again=capture();await ownerHandler(admin)(post({action:'approvePayment',id}),again);assert.equal(again.code,409);}
    });
  }
});
