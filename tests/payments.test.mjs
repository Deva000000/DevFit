import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { domainHandler, sessionClaims } from './session-fixture.mjs';

process.env.DEVFIT_JWT_SECRET = 'payment-test-secret';
process.env.SUPABASE_SERVICE_KEY = 'payment-test-service';
const { default: rawHandler } = await import('../api/data.js?payment-tests');
const handler=domainHandler(rawHandler);
const {default:publicConfig}=await import('../api/config.js');

function token(email='payer@gmail.com') {
  const h=Buffer.from(JSON.stringify({alg:'HS256',typ:'JWT'})).toString('base64url');
  const p=Buffer.from(JSON.stringify(sessionClaims({email}))).toString('base64url');
  const s=crypto.createHmac('sha256',process.env.DEVFIT_JWT_SECRET).update(h+'.'+p).digest('base64url');
  return h+'.'+p+'.'+s;
}
function capture(){const out={headers:{}};return {out,setHeader(k,v){out.headers[k]=v;},status(v){out.status=v;return this;},json(v){out.body=v;}};}
async function run(body={},signed=true){
  const res=capture();
  await handler({method:'POST',body,headers:{host:'devfitportal.vercel.app',origin:'https://devfitportal.vercel.app',...(signed?{authorization:'Bearer '+token()}: {})},socket:{remoteAddress:'127.0.0.1'}},res);
  return res.out;
}

test('payment history requires a signed account and never trusts a body email',async()=>{
  const original=globalThis.fetch,calls=[];globalThis.fetch=async(url)=>{calls.push(String(url));throw new Error('unsigned request reached storage');};
  try{const r=await run({op:'paymentHistory'},false);assert.equal(r.status,401);assert.ok(calls.every(x=>x.includes('/rpc/consume_devfit_rate_limit')));}finally{globalThis.fetch=original;}
});

test('public payment config hides personal contact, notes and unapproved QR images',async()=>{
  const original=globalThis.fetch,previous=process.env.DEVFIT_PUBLIC_BUSINESS_QR;
  const approved='data:image/png;base64,c3ludGhldGlj';
  let qr=approved;
  globalThis.fetch=async url=>{
    assert.match(String(url),/select=price,qr$/);
    return Response.json([{price:'RM19.90',qr,whatsapp:'private-test',note:'private-test'}]);
  };
  try{
    delete process.env.DEVFIT_PUBLIC_BUSINESS_QR;
    let r=capture();await publicConfig({method:'GET'},r);
    assert.deepEqual(r.out.body,{price:'RM19.90',qr:''});
    process.env.DEVFIT_PUBLIC_BUSINESS_QR='true';
    r=capture();await publicConfig({method:'GET'},r);
    assert.deepEqual(r.out.body,{price:'RM19.90',qr:approved});
    qr='/old-personal.jpg';
    r=capture();await publicConfig({method:'GET'},r);
    assert.deepEqual(r.out.body,{price:'RM19.90',qr:''});
  }finally{
    globalThis.fetch=original;
    if(previous===undefined)delete process.env.DEVFIT_PUBLIC_BUSINESS_QR;
    else process.env.DEVFIT_PUBLIC_BUSINESS_QR=previous;
  }
});

test('customer payment history exposes metadata but never receipt paths',async(t)=>{
  t.mock.timers.enable({apis:['Date'],now:new Date('2026-09-22T01:00:00Z')});
  const original=globalThis.fetch;
  globalThis.fetch=async(url)=>{
    const u=String(url);
    if(u.includes('/devfit_subscribers?'))return {ok:true,json:async()=>[{approved:true}]};
    if(u.includes('/rest/v1/devfit_config?'))return {ok:true,json:async()=>[{price:null,whatsapp:'60183679177'}]};
    if(u.includes('/devfit_payments?'))return {ok:true,json:async()=>[{id:'1',reference:'DEVFIT_SEP26_PAYER',status:'pending',byte_size:120000,uploaded_at:'2026-09-22T01:00:00Z'}]};
    throw new Error('unexpected '+u);
  };
  try{
    const r=await run({op:'paymentHistory',email:'victim@gmail.com'});
    const token=crypto.createHmac('sha256',process.env.DEVFIT_JWT_SECRET).update('devfit-qr-reference\0payer@gmail.com').digest('hex').slice(0,12).toUpperCase();
    assert.equal(r.status,200);assert.equal(r.body.reference,'DEVFIT_SEP26_'+token+'_APP');
    assert.equal(r.body.email,undefined);assert.equal(r.body.ownerWhatsapp,undefined);
    assert.equal(r.body.payments[0].storage_path,undefined);assert.deepEqual(r.body.offers.map(o=>o.code),['app_pro']);
  }finally{globalThis.fetch=original;}
});

test('valid receipt is rate-limited, stored privately and linked to signed Gmail',async()=>{
  const original=globalThis.fetch,requests=[];
  const previousStripeFlag=process.env.DEVFIT_STRIPE_ENABLED;process.env.DEVFIT_STRIPE_ENABLED='true';
  globalThis.fetch=async(url,options={})=>{
    const u=String(url),method=options.method||'GET';requests.push({u,method,body:options.body});
    if(u.includes('/devfit_subscribers?'))return {ok:true,json:async()=>[{approved:true}]};
    if(u.includes('/rest/v1/devfit_config?'))return {ok:true,json:async()=>[{price:null,whatsapp:'60183679177'}]};
    if(u.includes('/rpc/consume_devfit_rate_limit'))return {ok:true,json:async()=>({allowed:true,retry_after:0})};
    if(u.includes('/devfit_payments?')&&method==='GET')return {ok:true,json:async()=>[]};
    if(u.includes('/storage/v1/object/devfit-payment-proofs/')&&method==='POST')return {ok:true,json:async()=>({})};
    if(u.endsWith('/rest/v1/devfit_payments')&&method==='POST'){
      const row=JSON.parse(options.body);assert.equal(row.email,'payer@gmail.com');assert.equal(row.status,'pending');assert.match(row.storage_path,/^[0-9a-f]{24}\/[0-9a-f-]{36}\.jpg$/);
      return {ok:true,json:async()=>[{...row,uploaded_at:'2026-09-22T01:00:00Z'}]};
    }
    throw new Error('unexpected '+method+' '+u);
  };
  const jpeg=Buffer.from('ffd8ffdb0011223344','hex');
  try{
    const r=await run({op:'submitPayment',email:'victim@gmail.com',image:'data:image/jpeg;base64,'+jpeg.toString('base64')});
    assert.equal(r.status,201);assert.equal(r.body.ok,true);assert.equal(r.body.payment.storage_path,undefined);
    assert.equal(requests.some(x=>x.u.includes('victim')),false);
  }finally{globalThis.fetch=original;if(previousStripeFlag===undefined)delete process.env.DEVFIT_STRIPE_ENABLED;else process.env.DEVFIT_STRIPE_ENABLED=previousStripeFlag;}
});

test('secondary QR rejects new coaching offers even from a stale client',async()=>{
  const original=fetch;let writes=0;
  globalThis.fetch=async(url,options={})=>{
    if(options.method==='POST'&&!String(url).includes('/rpc/consume_devfit_rate_limit'))writes++;
    if(String(url).includes('/devfit_subscribers?'))return new Response(JSON.stringify([{approved:true}]));
    if(String(url).includes('/rpc/consume_devfit_rate_limit'))return new Response(JSON.stringify({allowed:true}));
    throw Error('Unexpected storage call');
  };
  try{for(const offerCode of ['coaching_4w','coaching_8w','coaching_12w','coaching_student_4w']){const result=await run({op:'submitPayment',offerCode,studentApproved:true});assert.equal(result.status,400);assert.equal(result.body.error,'invalid_offer');}assert.equal(writes,0);}
  finally{globalThis.fetch=original;}
});

test('non-image payloads are rejected before private storage',async()=>{
  const original=globalThis.fetch;let storageWrites=0;
  globalThis.fetch=async(url)=>{
    const u=String(url);
    if(u.includes('/devfit_subscribers?'))return {ok:true,json:async()=>[{approved:true}]};
    if(u.includes('/rest/v1/devfit_config?'))return {ok:true,json:async()=>[{price:null,whatsapp:'60183679177'}]};
    if(u.includes('/rpc/consume_devfit_rate_limit'))return {ok:true,json:async()=>({allowed:true,retry_after:0})};
    if(u.includes('/storage/v1/object/'))storageWrites++;
    return {ok:true,json:async()=>({})};
  };
  try{const r=await run({op:'submitPayment',image:'data:image/jpeg;base64,'+Buffer.from('not-an-image').toString('base64')});assert.equal(r.status,400);assert.equal(storageWrites,0);}finally{globalThis.fetch=original;}
});

test('app receipt needs no contact form, uses the server price and never grants Pro',async()=>{
  const original=globalThis.fetch,previousKey=process.env.RESEND_API_KEY,requests=[];
  process.env.RESEND_API_KEY='re_test_private_key';
  globalThis.fetch=async(url,options={})=>{
    const u=String(url),method=options.method||'GET';requests.push({u,method,body:options.body});
    if(u.includes('/devfit_subscribers?'))return {ok:true,json:async()=>[{approved:true,name:'Test Client',pro:false}]};
    if(u.includes('/rest/v1/devfit_config?'))return {ok:true,json:async()=>[{price:'RM19.90',whatsapp:'60183679177'}]};
    if(u.includes('/rpc/consume_devfit_rate_limit'))return {ok:true,json:async()=>({allowed:true,retry_after:0})};
    if(u.includes('/devfit_payments?')&&method==='GET')return {ok:true,json:async()=>[]};
    if(u.includes('/storage/v1/object/devfit-payment-proofs/')&&method==='POST')return {ok:true,json:async()=>({})};
    if(u.endsWith('/rest/v1/devfit_payments')&&method==='POST'){
      const row=JSON.parse(options.body);
      assert.equal(row.offer_code,'app_pro');assert.equal(row.expected_amount_cents,1990);
      assert.equal(row.payer_name,'Test Client');assert.equal(row.payer_whatsapp,null);
      assert.equal(row.pro,undefined);
      return {ok:true,json:async()=>[{...row,uploaded_at:'2026-09-28T01:00:00Z'}]};
    }
    if(u.includes('/rest/v1/devfit_payments?')&&method==='PATCH')return {ok:true,json:async()=>[{id:'saved'}]};
    if(u==='https://api.resend.com/emails')return {ok:true,json:async()=>({id:'email_123'})};
    throw new Error('unexpected '+method+' '+u);
  };
  const jpeg=Buffer.from('ffd8ffdb0011223344','hex');
  try{
    const r=await run({op:'submitPayment',offerCode:'app_pro',amountCents:1,image:'data:image/jpeg;base64,'+jpeg.toString('base64')});
    assert.equal(r.status,201);assert.equal(r.body.payment.expected_amount_cents,1990);
    assert.equal(r.body.emailDelivered,true);
    assert.equal(requests.some(x=>x.u.includes('/devfit_subscribers?')&&x.method!=='GET'),false);
    assert.equal(requests.filter(x=>x.u==='https://api.resend.com/emails').length,1);
  }finally{globalThis.fetch=original;if(previousKey===undefined)delete process.env.RESEND_API_KEY;else process.env.RESEND_API_KEY=previousKey;}
});
