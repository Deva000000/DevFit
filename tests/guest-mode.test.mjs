import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source=fs.readFileSync(new URL('../devfit-auth.js',import.meta.url),'utf8');
// One "page load": the storage shim binds to whoever is signed in at that moment.
function page(store){
  const calls=[];
  const c={localStorage:{getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,String(v)),removeItem:k=>store.delete(k)},
    fetch:async(u)=>{calls.push(u);throw Error('offline');},atob,setTimeout:()=>0,clearTimeout(){},addEventListener(){},
    location:{href:'',replace(v){this.href=v;}},document:{cookie:'',documentElement:{style:{removeProperty(){}}}},alert(){},console};
  c.window=c;vm.createContext(c);vm.runInContext(source,c);
  return {c,auth:c.DevFitAuth,calls};
}
const signIn=(auth,email)=>auth.setSession({email,approved:true,tier:'free'},'t');

test('guest session is Free, tokenless, offline and keeps its logs apart',async()=>{
  const store=new Map();assert.equal(page(store).auth.startGuest(),true);
  const {c,auth,calls}=page(store);
  assert.equal(auth.isGuest(),true);assert.equal(auth.getUserTier(),'free');
  assert.equal(auth.getToken(),'');assert.equal(auth.getSyncToken(),'');
  assert.equal(await auth.reverify(),'skip');
  assert.equal(await auth.requirePro(),false);assert.equal(c.location.href,'pricing.html');
  assert.equal(auth.isGuest(),true,'asking for Pro keeps the guest session');
  c.localStorage.setItem('progressLog2','guest-log');
  assert.equal(store.get('progressLog2::guest'),'guest-log');
  assert.equal(await auth.logout(),true);assert.equal(calls.length,0);
});

test('guest entry never replaces a signed-in account',()=>{
  const store=new Map();signIn(page(store).auth,'one@example.invalid');
  const {auth}=page(store);assert.equal(auth.startGuest(),false);
  assert.equal(auth.getUser().email,'one@example.invalid');
});

test('guest logs move once, into empty slots of one account only',()=>{
  const store=new Map([['progressLog2::guest','mine'],['devfitTrainingV1::guest','guest-plan'],
    ['devfitTrainingV1::one@example.invalid','account-plan']]);
  signIn(page(store).auth,'one@example.invalid');
  const {auth}=page(store);
  assert.equal(auth.hasGuestData(),true);assert.equal(auth.adoptGuestData(),true);
  assert.equal(store.get('progressLog2::one@example.invalid'),'mine');
  assert.equal(store.get('devfitTrainingV1::one@example.invalid'),'account-plan');
  assert.equal(store.get('devfitTrainingV1::guest'),'guest-plan','conflicting guest copy is kept');
  assert.equal(store.has('progressLog2::guest'),false);
});

test('a guest page cannot adopt',()=>{
  const store=new Map([['progressLog2::guest','mine']]);page(store).auth.startGuest();
  assert.equal(page(store).auth.adoptGuestData(),false);
});

test('no account can read another account\'s records, appearance or sync state',()=>{
  const store=new Map([['devfit_theme','light'],['devfit_shareFont','oswald']]);
  signIn(page(store).auth,'a@example.invalid');
  const a=page(store);
  assert.equal(a.c.localStorage.getItem('devfit_theme'),'light','old device setting goes to the current account');
  const keys=[...a.auth.DATA_KEYS];
  for(const key of keys)a.c.localStorage.setItem(key,'A-private');
  signIn(a.auth,'b@example.invalid');
  const b=page(store);
  for(const key of keys)assert.equal(b.c.localStorage.getItem(key),null,key);
  signIn(b.auth,'a@example.invalid');
  for(const key of keys)assert.equal(page(store).c.localStorage.getItem(key),'A-private',key);
});
