import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
process.env.DEVFIT_JWT_SECRET='synthetic-browser-session-tests-only';
process.env.SUPABASE_SERVICE_KEY='synthetic-browser-session-tests-only';
const lib=await import('../api/_lib.js');
const cookies=await import('../api/_browser-session.js');
const {default:session}=await import('../api/session.js');
const {default:callback}=await import('../api/google-login.js');
const authSource=fs.readFileSync(new URL('../devfit-auth.js',import.meta.url),'utf8');
const device='synthetic-installation-1234';
const payload={email:'one@example.invalid',sid:'a'.repeat(64),did:lib.sha256Hex(device)};
function response(){return{headers:{},setHeader(k,v){this.headers[k]=v;},status(n){this.code=n;return this;},json(v){this.body=v;},send(v){this.body=v;}};}
function cookieHeader(p=payload){const r=response();const context=cookies.setBrowserSession(r,p,device);return r.headers['Set-Cookie'].split(';')[0]+'; __Host-devfit_active='+context;}
function client(fetch,initial=true,seed=[],nativeLike=false){
  const storage=new Map(initial?[
    ['devfit_user',JSON.stringify({email:payload.email,approved:true,tier:'pro'})],
    ['devfit_token','old-token'],['devfit_ns_migrated','1'],['devfit_device_id',device]
  ]:[]);
  seed.forEach(([k,v])=>storage.set(k,v));
  const events={};const c={localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
    fetch,crypto:{randomUUID:()=>device},self:{crypto:{}},setTimeout:()=>0,clearTimeout(){},
    atob,location:{href:'',replace(v){this.href=v;},reload(){}},document:{cookie:'',documentElement:{style:{removeProperty(k){delete this[k];}}},createElement:()=>({style:{}})},
    addEventListener:(k,f)=>events[k]=f,alert(){},console};c.window=c;
  if(nativeLike){
    // Model Storage named-property writes: assignment to an instance stores a
    // string, not a replacement for the method on Storage.prototype.
    const values=new WeakMap();
    class Storage {
      constructor(entries){
        const instance=new Proxy(this,{set(target,k,v,receiver){
          if(typeof k==='string'){entries.set(k,String(v));return true;}
          return Reflect.set(target,k,v,receiver);
        }});
        values.set(instance,entries);return instance;
      }
      getItem(k){return values.get(this).get(k)??null;}
      setItem(k,v){values.get(this).set(k,String(v));}
      removeItem(k){values.get(this).delete(k);}
    }
    c.Storage=Storage;
    c.localStorage=new Storage(storage);
    c.sessionStorage=new Storage(new Map());
  }
  vm.createContext(c);vm.runInContext(authSource,c);return{c,storage,events};
}
const ok=data=>({ok:true,status:200,json:async()=>data});
test('bootstrap cookie is HttpOnly, purpose-separated and requires matching active account context',()=>{
  const r=response(),context=cookies.setBrowserSession(r,payload,device);
  assert.match(r.headers['Set-Cookie'],/; Secure; HttpOnly; SameSite=Lax/);
  const raw=r.headers['Set-Cookie'].split(';')[0];
  assert.equal(lib.verifyToken(raw.split('=')[1]).email,undefined,'Cookie is not an API bearer');
  assert.equal(cookies.readBrowserSession({headers:{cookie:raw}}),null);
  assert.equal(cookies.readBrowserSession({headers:{cookie:raw+'; __Host-devfit_active='+ 'b'.repeat(64)}}),null);
  assert.equal(cookies.readBrowserSession({headers:{cookie:raw+'; __Host-devfit_active='+context}}).email,payload.email);
  assert.equal(cookies.readBrowserSession({headers:{cookie:raw+'x; __Host-devfit_active='+context}}),null);
});
test('restore checks origin, current session, bans and current tier; body email/device is ignored',async()=>{
  const original=fetch;let calls=0;
  globalThis.fetch=async(u,o)=>{
    calls++;assert.match(String(u),/authorize_devfit_session$/);
    const b=JSON.parse(o.body);assert.equal(b.p_email,payload.email);assert.equal(b.p_device_id,device);
    return ok({status:'ok',subscriber:{email:payload.email,approved:true,tier:'free'}});
  };
  try{
    for(const origin of [undefined,'https://evil.invalid']){
      const r=response();await session({method:'POST',headers:{host:'devfit.test',origin,cookie:cookieHeader()},body:{op:'restore'}},r);
      assert.equal(r.code,403);assert.equal(calls,0);
    }
    const r=response();await session({method:'POST',headers:{host:'devfit.test',origin:'https://devfit.test',cookie:cookieHeader()},
      body:{op:'restore',email:'victim@example.invalid',deviceId:'forged-installation'}},r);
    assert.equal(calls,1);assert.equal(r.body.email,payload.email);assert.equal(r.body.tier,'free');assert.equal(r.body.deviceId,device);
    assert.equal(lib.verifyToken(r.body.token).email,payload.email);
    globalThis.fetch=async()=>ok({status:'revoked'});
    const denied=response();await session({method:'POST',headers:{host:'devfit.test',origin:'https://devfit.test',cookie:cookieHeader()},body:{op:'restore'}},denied);
    assert.equal(denied.code,401);assert.equal(denied.body.token,undefined);
  }finally{globalThis.fetch=original;}
});
test('late response cookie from A cannot restore A after B was accepted',()=>{
  const a=response(),b=response();cookies.setBrowserSession(a,payload,device);
  const bPayload={...payload,email:'two@example.invalid',sid:'b'.repeat(64)};
  const bContext=cookies.setBrowserSession(b,bPayload,device);
  const late=a.headers['Set-Cookie'].split(';')[0]+'; __Host-devfit_active='+bContext;
  assert.equal(cookies.readBrowserSession({headers:{cookie:late}}),null);
});
test('iOS callback preserves every actionable login failure rather than flattening to denied',async()=>{
  for(const error of ['device_limit','device_storage_unavailable','rate_limited','account_blocked','invalid_identity','account_store_unavailable']){
    const r=response();await callback({method:'POST',headers:{cookie:'g_csrf_token=qa'},body:{g_csrf_token:'qa',credential:'synthetic'}},r);
    const script=[...r.body.matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
    let destination='';const c={DevFitAuth:{startSession:async()=>({error})},location:{replace:v=>destination=v}};
    vm.runInNewContext(script,c);await new Promise(resolve=>setImmediate(resolve));
    assert.equal(destination,'/login.html?auth='+(error==='account_store_unavailable'?'retry':error));
  }
});
test('late verification and premium replies cannot replace a different signed-in account',async()=>{
  for(const kind of ['verify','pro']){
    let complete;const h=client(()=>new Promise(resolve=>complete=resolve));
    const pending=kind==='verify'?h.c.DevFitAuth.reverify():h.c.DevFitAuth.requirePro();
    h.storage.set('devfit_user',JSON.stringify({email:'two@example.invalid',tier:'free'}));h.storage.set('devfit_token','two-token');
    complete(ok(kind==='verify'?{approved:true,email:payload.email,tier:'pro',token:'stale-one'}:{authorized:true,tier:'pro',token:'stale-one'}));
    await pending;assert.equal(h.c.DevFitAuth.getUser().email,'two@example.invalid');assert.equal(h.c.DevFitAuth.getToken(),'two-token');
  }
});
test('partial storage failure cannot report an approved login or replace previous identity',async()=>{
  const h=client(async()=>ok({approved:true,email:'two@example.invalid',token:'two-token',tier:'free'}));
  const set=h.c.localStorage.setItem;
  h.c.localStorage.setItem=(k,v)=>{if(k==='devfit_token')throw Error('QuotaExceeded');set(k,v);};
  const result=await h.c.DevFitAuth.startSession('google_id','synthetic','');
  assert.equal(result.error,'device_storage_unavailable');assert.equal(h.c.DevFitAuth.getUser().email,payload.email);
  assert.equal(h.c.DevFitAuth.getToken(),'old-token');
});
test('new PWA storage can restore a valid cookie session without a Google picker',async()=>{
  const h=client(async()=>ok({approved:true,email:payload.email,deviceId:device,token:'restored-token',tier:'free',browserContext:'c'.repeat(64)}),false);
  assert.equal(await h.c.DevFitAuth.restoreSession(),true);assert.equal(h.c.DevFitAuth.getUser().email,payload.email);
  assert.equal(h.storage.get('devfit_device_id'),device);assert.match(h.c.document.cookie,/__Host-devfit_active=/);
});
test('existing local account cannot be silently changed by an unrelated cookie',async()=>{
  const h=client(async()=>ok({approved:true,email:'two@example.invalid',deviceId:device,token:'two-token'}));
  assert.equal(await h.c.DevFitAuth.restoreSession(),false);assert.equal(h.c.DevFitAuth.getToken(),'old-token');
});
test('blocked cookies do not break a valid localStorage sign-in',async()=>{
  const h=client(async()=>ok({approved:true,email:payload.email,token:'fresh-token',tier:'free',browserContext:'c'.repeat(64)}));
  Object.defineProperty(h.c.document,'cookie',{set(){throw Error('SecurityError');}});
  const result=await h.c.DevFitAuth.startSession('google_id','synthetic','');
  assert.equal(result.approved,true);assert.equal(h.c.DevFitAuth.getToken(),'fresh-token');
});
test('rendered page retains its own local namespace after account switch',()=>{
  const h=client();h.c.localStorage.setItem('progressLog2','{"owner":"one"}');
  h.storage.set('devfit_user',JSON.stringify({email:'two@example.invalid'}));
  h.c.localStorage.setItem('progressLog2','{"owner":"late-one"}');
  assert.equal(h.storage.get('progressLog2::'+payload.email),'{"owner":"late-one"}');
  assert.equal(h.storage.get('progressLog2::two@example.invalid'),undefined);
  h.events.storage({key:'devfit_user',oldValue:JSON.stringify({email:payload.email}),newValue:JSON.stringify({email:'two@example.invalid'})});
  assert.equal(h.c.location.href,'index.html');
});
test('legacy records with no confirmed owner stay quarantined and intact on a second account',()=>{
  const other={...payload,email:'two@example.invalid'};
  const legacy='{"clientName":"Legacy record"}';
  const h=client(async()=>ok({}),false,[
    ['devfit_user',JSON.stringify({email:other.email,approved:true})],['devfit_token',lib.signToken(other)],
    ['progressLog2',legacy],['devfitTrainingV1','{"sessions":[]}'],['devfit_greetingName','Legacy name']
  ]);
  assert.equal(h.c.localStorage.getItem('progressLog2'),null);
  assert.equal(h.c.localStorage.getItem('devfitTrainingV1'),null);
  assert.equal(h.c.localStorage.getItem('devfit_greetingName'),null);
  assert.equal(h.storage.get('progressLog2'),legacy);
  assert.equal(h.storage.get('devfit_data_owner'),undefined);
});
test('known legacy cache restores only to its matching signed-in owner',()=>{
  const seed=[['progressLog2','{"owner":"one"}'],['devfit_data_owner',payload.email]];
  const other={...payload,email:'two@example.invalid'};
  const a=client(async()=>ok({}),false,[...seed,['devfit_user',JSON.stringify({email:other.email})],['devfit_token',lib.signToken(other)]]);
  assert.equal(a.c.localStorage.getItem('progressLog2'),null);
  assert.equal(a.storage.get('devfit_data_owner'),payload.email);
  const b=client(async()=>ok({}),false,[...a.storage,['devfit_user',JSON.stringify({email:payload.email})],['devfit_token',lib.signToken(payload)]]);
  assert.equal(b.c.localStorage.getItem('progressLog2'),'{"owner":"one"}');
});
test('data sync refuses a credential for a different email, including a late account switch',()=>{
  const ownToken=lib.signToken(payload), other={...payload,email:'two@example.invalid'};
  const h=client(async()=>ok({}),true,[['devfit_token',ownToken]]);
  assert.equal(h.c.DevFitAuth.getSyncToken(),ownToken);
  h.storage.set('devfit_token',lib.signToken(other));
  assert.equal(h.c.DevFitAuth.getSyncToken(),'');
  h.storage.set('devfit_user',JSON.stringify({email:other.email}));
  assert.equal(h.c.DevFitAuth.getSyncToken(),'');
  assert.equal(h.c.DevFitAuth.getDataOwner(),payload.email);
});
test('native-like Storage allows account entry and keeps two accounts separate on one device',async()=>{
  const account2={...payload,email:'two@example.invalid'};
  const shared=[['devfit_device_id',device],['devfit_ns_migrated','1']];
  const fields=['devfit_greetingName','devfit_photo','devfitTrainingV1','devfitNutritionV2','progressLog2'];
  const open=(identity,state)=>client(async()=>ok({approved:true,email:identity.email,tier:'free'}),false,[
    ...state,['devfit_user',JSON.stringify({email:identity.email})],['devfit_token',lib.signToken(identity)]
  ],true);
  async function verifyGate(h){
    let ready=false;
    h.c.DevFitAuth.gate(()=>{ready=true;});
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(h.c.location.href,'');
    assert.equal(ready,true);
    for(const method of ['getItem','setItem','removeItem']){
      assert.equal(h.storage.has(method),false,'No method source should be stored as data');
    }
  }
  const first=open(payload,shared);
  await verifyGate(first);
  fields.forEach(key=>first.c.localStorage.setItem(key,'first:'+key));
  first.c.sessionStorage.setItem('devfit_greetingName','tab only');
  assert.equal(first.c.sessionStorage.getItem('devfit_greetingName'),'tab only');
  assert.equal(first.c.sessionStorage.getItem('devfit_greetingName::'+payload.email),null);
  const second=open(account2,first.storage);
  await verifyGate(second);
  assert.equal(second.c.localStorage.getItem('devfit_device_id'),device);
  fields.forEach(key=>assert.equal(second.c.localStorage.getItem(key),null));
  second.c.localStorage.setItem('devfit_greetingName','Second account');
  second.c.localStorage.setItem('progressLog2','second:progress');
  second.c.localStorage.removeItem('progressLog2');
  assert.equal(second.c.localStorage.getItem('progressLog2'),null);
  const back=open(payload,second.storage);
  await verifyGate(back);
  fields.forEach(key=>assert.equal(back.c.localStorage.getItem(key),'first:'+key));
});
test('Back from the browser cache never reveals the previous account after a switch',()=>{
  const h=client(()=>new Promise(()=>{}));
  h.c.DevFitAuth.gate();
  h.events.pagehide({persisted:true});
  assert.equal(h.c.document.documentElement.style.visibility,'hidden');
  h.storage.set('devfit_user',JSON.stringify({email:'two@example.invalid'}));
  h.events.pageshow({persisted:true});
  assert.equal(h.c.document.documentElement.style.visibility,'hidden');
  assert.equal(h.c.location.href,'index.html');
});
test('a verification reply for the wrong account cannot update the displayed identity',async()=>{
  const h=client(async()=>ok({approved:true,email:'two@example.invalid',name:'Wrong name',tier:'free',token:'two-token'}));
  assert.equal(await h.c.DevFitAuth.reverify(),'kick');
  assert.equal(h.c.DevFitAuth.getUser().email,payload.email);
  assert.equal(h.c.DevFitAuth.getToken(),'old-token');
});
