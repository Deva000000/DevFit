import test from 'node:test';
import assert from 'node:assert/strict';
import {verifyLiveBilling} from '../scripts/verify-live-billing.mjs';
const env={VERCEL_ENV:'production',STRIPE_MODE:'live',STRIPE_SECRET_KEY:'rk_live_synthetic',STRIPE_WEBHOOK_SECRET:'whsec_synthetic',
  DEVFIT_CHECKOUT_ORIGIN:'https://devfitportal.vercel.app',SUPABASE_SERVICE_KEY:'synthetic',DEVFIT_JWT_SECRET:'synthetic'};
function fixture(){
  const calls=[];
  return {env:{...env},calls,client:{accounts:{retrieve:async()=>({id:'acct_1UXsUbBfCrpgeOl4',charges_enabled:true,payouts_enabled:true})},checkout:{sessions:{list:async()=>({data:[{livemode:true}]})}}},
    select:async(t,q)=>{calls.push([t,q]);return [];},catalog:async()=>({offers:[{amountCents:1990}]})};
}
test('production release verifies the actual Stripe account, live reads, empty table reads and catalog without writes',async()=>{
  const f=fixture();assert.deepEqual(await verifyLiveBilling(f),{ok:true});
  assert.equal(f.calls.length,3);assert.ok(f.calls.every(([,q])=>q.endsWith('&limit=0')));
});
test('preview release gate never contacts production dependencies',async()=>{
  const f=fixture();f.env.VERCEL_ENV='preview';f.client.accounts.retrieve=async()=>{throw Error('must not call');};
  assert.deepEqual(await verifyLiveBilling(f),{skipped:true});assert.equal(f.calls.length,0);
});
test('release rejects wrong key mode, staging DB, wrong account, disabled payouts, failed table read and invalid prices',async()=>{
  for(const patch of [{STRIPE_SECRET_KEY:'rk_test_synthetic'},{STRIPE_MODE:'test'},{STRIPE_WEBHOOK_SECRET:''},{SUPABASE_URL:'https://staging.supabase.co'},{DEVFIT_CHECKOUT_ORIGIN:'https://other.example'}]){
    const f=fixture();Object.assign(f.env,patch);await assert.rejects(verifyLiveBilling(f));
  }
  for(const account of [{id:'acct_wrong',charges_enabled:true,payouts_enabled:true},{id:'acct_1UXsUbBfCrpgeOl4',charges_enabled:true,payouts_enabled:false}]){
    const f=fixture();f.client.accounts.retrieve=async()=>account;await assert.rejects(verifyLiveBilling(f));
  }
  const db=fixture();db.select=async()=>null;await assert.rejects(verifyLiveBilling(db));
  const price=fixture();price.catalog=async()=>({offers:[{amountCents:0}]});await assert.rejects(verifyLiveBilling(price));
  const mode=fixture();mode.client.checkout.sessions.list=async()=>({data:[{livemode:false}]});await assert.rejects(verifyLiveBilling(mode));
});
