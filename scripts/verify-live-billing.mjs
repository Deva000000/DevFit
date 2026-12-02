// Build-time, read-only production gate. Never print provider objects or secrets.
import { pathToFileURL } from 'node:url';
import Stripe from 'stripe';
import { sbSelect } from '../api/_lib.js';
import { paymentOffers } from '../api/_payments.js';

export async function verifyLiveBilling({env=process.env,client,select=sbSelect,catalog=paymentOffers}={}) {
  if(env.VERCEL_ENV!=='production')return {skipped:true};
  if(env.STRIPE_MODE!=='live'||!/^([sr]k)_live_/.test(env.STRIPE_SECRET_KEY||'')
    ||!/^whsec_/.test(env.STRIPE_WEBHOOK_SECRET||'')
    ||env.DEVFIT_CHECKOUT_ORIGIN!=='https://devfitportal.vercel.app')throw Error('billing_configuration');
  if(!env.SUPABASE_SERVICE_KEY||!env.DEVFIT_JWT_SECRET
    ||(env.SUPABASE_URL&&env.SUPABASE_URL!=='https://zngberygrzpkhiqrrzwj.supabase.co'))throw Error('database_configuration');
  client??=new Stripe(env.STRIPE_SECRET_KEY,{maxNetworkRetries:1,timeout:12000,httpClient:Stripe.createFetchHttpClient()});
  const account=await client.accounts.retrieve();
  if(account.id!=='acct_1UXsUbBfCrpgeOl4'||account.charges_enabled!==true||account.payouts_enabled!==true)throw Error('stripe_account_not_ready');
  // Check the same read permission used during payment reconciliation; no writes.
  const sessions=await client.checkout.sessions.list({limit:1});
  if(!Array.isArray(sessions.data)||sessions.data.some(s=>s.livemode!==true))throw Error('stripe_mode');
  for(const [table,field] of [['devfit_checkout_orders','id'],['devfit_checkout_eligibility','email'],['devfit_student_requests','id']]){
    if(!Array.isArray(await select(table,'select='+field+'&limit=0')))throw Error('billing_schema_unavailable');
  }
  const offers=await catalog();
  if(!offers?.offers?.length||offers.offers.some(o=>!Number.isInteger(o.amountCents)||o.amountCents<=0))throw Error('billing_catalog_unavailable');
  return {ok:true};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await import('./check-release.mjs');
  try{
    const result=await verifyLiveBilling();
    console.log(result.skipped?'Production billing gate skipped for non-production build.':'Production billing gate passed: DevFit live account, Stripe reads, database tables and package catalog.');
    const {buildStaticAssets}=await import('./build-static.mjs');
    console.log('Published '+buildStaticAssets().length+' approved static assets; backend source and migrations excluded.');
  }catch(_){
    // Provider errors can contain private request details; never dump them.
    console.error('Production billing gate failed. Check private Stripe credentials, account readiness and billing schema. No payment was made.');
    process.exitCode=1;
  }
}
