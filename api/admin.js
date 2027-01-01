// DevFit — owner panel: GET serves the page, POST { action, ...args } runs it.
// Three locks, in order: the owner's own live Google sign-in (see _owner.js),
// a same-origin browser request, then the admin password, exchanged once for a
// 12-hour HttpOnly cookie. Anyone else receives a plain "page not found".

import crypto from 'crypto';
import {
  haveServerConfig, sbSelect, sbUpsert, sbPatch, sbRpc, getSubscriber,
  rateLimit, clientIp, readJsonBody, sameSiteOnly, haveStrongSecrets,
  signAdminSession, verifyAdminSession, cookieValue, setApiSecurityHeaders,
  sbStorageSignedUrl, sbStorageDelete, sha256Hex, recordSecurityEvent
} from './_lib.js';
import { getSupportRequest, sendSupportNotification } from './_support.js';
import { notifySavedPayment } from './_payments.js';
import { runNotificationWorker } from './_notification-worker.js';
import { isOwner, ownerSession, sendPage, notFound } from './_owner.js';

const ADMIN_PW = process.env.DEVFIT_ADMIN_PASSWORD || '';
export const config={api:{bodyParser:false}};
const BACKUP_TABLES = {
  devfit_subscribers: 'email.asc',
  devfit_data: 'email.asc,data_type.asc',
  devfit_data_versions: 'id.asc',
  devfit_logins: 'email.asc,device_id.asc',
  devfit_payments: 'email.asc,uploaded_at.asc',
  devfit_checkout_orders: 'email.asc,created_at.asc,id.asc',
  devfit_checkout_eligibility: 'email.asc',
  devfit_student_requests: 'email.asc,created_at.asc,id.asc',
  devfit_support_requests: 'email.asc,created_at.asc',
  devfit_security_events: 'id.asc',
  devfit_security_blocks: 'created_at.asc',
  devfit_activity: 'id.asc',
  devfit_config: 'id.asc'
};
const BACKUP_PAGE_ROWS = 50;
const BACKUP_PAGE_BYTES = 2500000;

// Compare digests, so timing reveals neither the length nor matching characters.
function pwOk(given) {
  const digest = (v) => crypto.createHash('sha256').update(String(v || '')).digest();
  return Boolean(ADMIN_PW) && crypto.timingSafeEqual(digest(given), digest(ADMIN_PW));
}
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@,;<>"']{1,120}@[^\s@,;<>"']{1,120}\.[a-z]{2,24}$/;
const malaysiaDay = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
// One calendar month, the same length an online payment gives.
export function nextMonth(day) {
  const [y, m, d] = day.split('-').map(Number);
  const last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return new Date(Date.UTC(y, m, Math.min(d, last))).toISOString().slice(0, 10);
}

function ymd(d) { return d.toISOString().slice(0, 10); }
function addDays(base, n) { const d = new Date(base); d.setDate(d.getDate() + n); return d; }

async function deletionCounts(email) {
  const encoded = encodeURIComponent(email);
  const results = await Promise.all([
    sbSelect('devfit_subscribers', 'email=eq.' + encoded + '&select=email'),
    sbSelect('devfit_data', 'email=eq.' + encoded + '&select=data_type'),
    sbSelect('devfit_data_versions', 'email=eq.' + encoded + '&select=id'),
    sbSelect('devfit_logins', 'email=eq.' + encoded + '&select=device_id'),
    sbSelect('devfit_records', 'email=eq.' + encoded + '&select=record_key'),
    sbSelect('devfit_payments', 'email=eq.' + encoded + '&select=id,storage_path'),
    sbSelect('devfit_support_requests', 'email=eq.' + encoded + '&select=id'),
    sbSelect('devfit_security_events', 'email=eq.' + encoded + '&select=id'),
    sbSelect('devfit_security_blocks', 'email=eq.' + encoded + '&select=id'),
    sbSelect('devfit_student_requests','email=eq.'+encoded+'&select=id,storage_path,card_deleted')
  ]);
  if (results.some((rows) => !Array.isArray(rows))) return null;
  return {
    subscribers: results[0].length,
    currentData: results[1].length,
    recoveryVersions: results[2].length,
    devices: results[3].length,
    records: results[4].length,
    payments: results[5].length,
    supportRequests: results[6].length,
    securityEvents: results[7].length,
    securityBlocks: results[8].length,
    studentRequests:results[9].length,
    studentPaths:results[9].filter(row=>!row.card_deleted).map(row=>row.storage_path).filter(Boolean),
    paymentPaths: results[5].map((row) => row.storage_path).filter(Boolean)
  };
}

export default async function handler(req, res) {
  // Dedicated public webhook URL is rewritten here to share a function slot.
  // Only Stripe's raw-body signature authenticates this isolated branch; no
  // browser-controlled action or cookie can select a privileged admin action.
  // Vercel's lazy req.query getter uses deprecated url.parse(). Match both the
  // public alias and rewritten URL using WHATWG URL, without touching that getter.
  let route;
  try{route=new URL(req.url||'/api/admin','https://devfit.internal');}
  catch(_){res.status(400).json({error:'invalid_url'});return;}
  if (route.pathname==='/api/stripe-webhook'||route.searchParams.get('webhook')==='stripe') {
    const { default: webhook } = await import('./_stripe-webhook.js');
    return webhook(req,res);
  }
  if (req.headers?.['x-devfit-job'] !== undefined && req.method === 'POST' && haveServerConfig()) {
    // Dedicated non-browser capability; it never falls through to owner actions.
    setApiSecurityHeaders(res); await runNotificationWorker(req, res); return;
  }
  if (!haveServerConfig() || !['GET', 'POST'].includes(req.method)) { notFound(res); return; }

  const owner = await ownerSession(req);
  if (owner.status === 'hidden') { notFound(res); return; }
  if (req.method === 'GET') {
    if (owner.status === 'ok') sendPage(res, 'admin.html', 200); else notFound(res);
    return;
  }
  setApiSecurityHeaders(res);
  if (owner.status !== 'ok') {
    res.setHeader('Retry-After', String(Math.max(1, owner.retryAfter || 5)));
    res.status(owner.status === 'unavailable' ? 503 : 429).json({ error: owner.status }); return;
  }
  if (!ADMIN_PW) { res.status(501).json({ error: 'not_configured' }); return; }
  // Second barrier against cross-site requests, in addition to SameSite=Strict.
  if (!sameSiteOnly(req)) { res.status(403).json({ error: 'origin' }); return; }

  const body = await readJsonBody(req);
  const action = String(body.action || '');
  const sid = owner.session.sid, ownerEmail = owner.session.email;

  if (action === 'login') {
    // Count BEFORE checking: a correct guess after the limit must not get in.
    const rl = await rateLimit('admin_login:' + sha256Hex(ownerEmail), 10, 15 * 60, { failClosed: true });
    if (rl.unavailable) { res.status(503).json({ error: 'security_store_unavailable' }); return; }
    if (!rl.ok) {
      res.setHeader('Retry-After', String(Math.max(1, rl.retryAfter || 1)));
      res.status(429).json({ error: 'rate_limited', retryAfter: rl.retryAfter }); return;
    }
    const ok = pwOk(body.password);
    await recordSecurityEvent({ email: ownerEmail, deviceHash: owner.session.did, ipHash: sha256Hex(clientIp(req)),
      type: ok ? 'admin_unlocked' : 'admin_wrong_password', severity: ok ? 'info' : 'high', route: '/api/admin',
      reason: ok ? 'Owner panel opened' : 'Wrong owner-panel password', blocked: !ok });
    if (!ok) { res.status(401).json({ error: 'bad_password' }); return; }
    res.setHeader('Set-Cookie', 'devfit_admin_session=' + encodeURIComponent(signAdminSession(sid)) +
      '; Path=/api/admin; Max-Age=43200; HttpOnly; Secure; SameSite=Strict');
    res.status(200).json({ ok: true });
    return;
  }

  if (action === 'logout') {
    res.setHeader('Set-Cookie', 'devfit_admin_session=; Path=/api/admin; Max-Age=0; HttpOnly; Secure; SameSite=Strict');
    res.status(200).json({ ok: true });
    return;
  }
  if (!verifyAdminSession(cookieValue(req, 'devfit_admin_session'), sid)) { res.status(401).json({ error: 'admin_session_required' }); return; }

  const email = String(body.email || '').trim().toLowerCase();

  // One wrong tap must not lock the owner out of their own panel.
  const target = action === 'securityBlock' ? body.keyHash : '';
  if ((['revoke', 'deactivate', 'deleteAccount', 'securityBlock'].includes(action) && isOwner(email))
      || (target && [owner.session.did, sha256Hex(clientIp(req)), sha256Hex(ownerEmail)].includes(String(target).toLowerCase()))) {
    res.status(409).json({ error: 'owner_protected' }); return;
  }

  try {
    if (action === 'overview') {
      const [overview, activity] = await Promise.all([sbRpc('devfit_admin_overview', {}),
        sbRpc('devfit_admin_activity', { p_kinds: null, p_before: null, p_limit: 30 })]);
      res.status(200).json({ overview, activity, strongSecrets: haveStrongSecrets(),
        strongPassword: ADMIN_PW.length >= 14, emailReady: Boolean(process.env.RESEND_API_KEY) }); return;
    }
    if (action === 'activity') {
      const kinds = Array.isArray(body.kinds) ? body.kinds.filter((k) => ['joined', 'sign_in', 'receipt', 'paid', 'refund', 'support', 'access'].includes(k)) : [];
      const before = Number.isSafeInteger(body.before) && body.before > 0 ? body.before : null;
      const activity = await sbRpc('devfit_admin_activity', { p_kinds: kinds.length ? kinds : null, p_before: before, p_limit: 30 });
      res.status(activity ? 200 : 503).json(activity ? { activity } : { error: 'activity_unavailable' }); return;
    }
    if (action === 'members') {
      const filter = ['all', 'pro', 'free', 'ending', 'expired', 'soon', 'blocked'].includes(body.filter) ? body.filter : 'all';
      const found = await sbRpc('devfit_admin_members', { p_query: String(body.query || '').slice(0, 120), p_filter: filter,
        p_offset: Math.max(0, Math.min(Number.parseInt(body.offset, 10) || 0, 1000000)), p_limit: 50 });
      res.status(found ? 200 : 503).json(found || { error: 'members_unavailable' }); return;
    }
    if (action === 'member') {
      const found = await sbRpc('devfit_admin_member', { p_email: email });
      res.status(found?.member ? 200 : 404).json(found?.member ? { ...found, owner: isOwner(email) } : { error: 'member_unavailable' }); return;
    }
    if (action === 'approvePayment') {
      // Receipt checked by the owner: mark it verified and give one month, together.
      if (!UUID.test(String(body.id || ''))) { res.status(400).json({ error: 'invalid_payment' }); return; }
      const where = 'id=eq.' + body.id;
      const claimed = await sbPatch('devfit_payments', where + '&status=eq.pending', { status: 'verified', reviewed_at: new Date().toISOString(), reviewed_by: 'owner' });
      if (!claimed) { res.status(503).json({ error: 'payment_store_unavailable' }); return; }
      if (!claimed[0]) { res.status(409).json({ error: 'payment_already_reviewed' }); return; }
      const sub = await getSubscriber(claimed[0].email), today = malaysiaDay();
      const active = sub?.tier === 'pro' && String(sub.expiry || '') >= today;
      const saved = sub?.approved ? await sbPatch('devfit_subscribers', 'email=eq.' + encodeURIComponent(claimed[0].email) + '&approved=is.true', {
        tier: 'pro', start_date: active && sub.start_date && sub.start_date < today ? sub.start_date : today,
        expiry: nextMonth(active ? String(sub.expiry).slice(0, 10) : today), plan: 'DevFit Pro · 1 calendar month', updated_at: new Date().toISOString() }) : null;
      if (!saved?.[0]) {
        await sbPatch('devfit_payments', where, { status: 'pending', reviewed_at: null, reviewed_by: null });
        res.status(sub && !sub.approved ? 409 : 503).json({ error: sub && !sub.approved ? 'account_blocked' : 'access_not_saved' }); return;
      }
      res.status(200).json({ ok: true, email: saved[0].email, expiry: saved[0].expiry }); return;
    }
    if(action==='coachRole'||action==='setCoachRole'){
      const {handleCoachOwner}=await import('./_coach.js');
      await handleCoachOwner(res,action,body);return;
    }
    if(['studentRequests','studentProof','reviewStudent'].includes(action)){
      const {handleStudentAdmin}=await import('./_students.js');
      await handleStudentAdmin(res,action,body);return;
    }
    if(action==='studentEligibility'){
      if(!email||body.approved!==false){res.status(400).json({error:'review_student_card_first'});return;}
      const sub=await getSubscriber(email);
      if(!sub?.approved){res.status(404).json({error:'account_unavailable'});return;}
      const saved=await sbUpsert('devfit_checkout_eligibility',{email,student_approved:body.approved,updated_at:new Date().toISOString()},'email');
      res.status(saved?200:503).json({ok:!!saved});return;
    }
    if (action === 'stripeOrders') {
      const rows=await sbSelect('devfit_checkout_orders','select=id,email,offer_label,amount_cents,currency,status,livemode,payer_name,payer_phone,created_at,paid_at,access_start,access_end,reviewed_at&order=created_at.desc&limit=250');
      if(!rows){res.status(503).json({error:'billing_unavailable'});return;}
      res.status(200).json({orders:rows});return;
    }
    if(action==='stripeReconcile'){
      // Owner recovery path for a delayed webhook; never a manual paid toggle.
      // Keep provider exceptions out of the outer logger (SDK errors may contain keys).
      try{
        const {validOrderId,stripeConfig,reconcileCheckout,publicOrder}=await import('./_stripe-payments.js');
        if(!validOrderId(body.id)){res.status(400).json({error:'invalid_order'});return;}
        const cfg=stripeConfig();
        if(!cfg.configured){res.status(503).json({error:'stripe_not_configured'});return;}
        const limited=await rateLimit('admin_stripe_reconcile',20,60,{failClosed:true});
        if(!limited.ok){res.status(limited.unavailable?503:429).json({error:'retry_later'});return;}
        const rows=await sbSelect('devfit_checkout_orders','id=eq.'+body.id+'&limit=1'),order=rows?.[0];
        if(!rows){res.status(503).json({error:'billing_unavailable'});return;}
        if(!order){res.status(404).json({error:'order_unavailable'});return;}
        if(order.livemode!==cfg.live){res.status(409).json({error:'payment_mode_mismatch'});return;}
        if(!['pending','paid'].includes(order.status)){res.status(409).json({error:'payment_review_required'});return;}
        const result=await reconcileCheckout(order);
        if(!['ok','pending'].includes(result.status)){res.status(409).json({error:'payment_not_verified'});return;}
        const current=await sbSelect('devfit_checkout_orders','id=eq.'+body.id+'&limit=1');
        if(!current?.[0]){res.status(503).json({error:'billing_unavailable'});return;}
        await recordSecurityEvent({email:order.email,type:'payment_reconciled',severity:'info',route:'/api/admin',reason:'Owner requested canonical Stripe payment verification; no manual payment override'});
        res.status(200).json({order:publicOrder(current[0])});return;
      }catch(_){res.status(503).json({error:'payment_check_unavailable'});return;}
    }
    if (action === 'stripeInvoice') {
      const {validOrderId}=await import('./_stripe-payments.js');
      if(!validOrderId(body.id)){res.status(400).json({error:'invalid_order'});return;}
      const rows=await sbSelect('devfit_checkout_orders','id=eq.'+body.id+'&limit=1');
      if(!rows?.[0]||rows[0].status!=='paid'){res.status(404).json({error:'invoice_unavailable'});return;}
      const {paymentInvoice}=await import('./_payment-invoice.js');
      res.status(200).json(paymentInvoice(rows[0]));return;
    }
    if(action==='resolveStripeReview'){
      const {validOrderId}=await import('./_stripe-payments.js');
      if(!validOrderId(body.id)){res.status(400).json({error:'invalid_order'});return;}
      const saved=await sbPatch('devfit_checkout_orders','id=eq.'+body.id+'&status=in.(refunded,disputed)',{reviewed_at:new Date().toISOString()});
      if(!saved?.[0]){res.status(409).json({error:'review_unavailable'});return;}
      await recordSecurityEvent({email:saved[0].email,type:'payment_review_resolved',severity:'info',route:'/api/admin',reason:'Owner reviewed refund/dispute; entitlement restoration remains a separate owner action'});
      res.status(200).json({ok:true});return;
    }
    if (action === 'errors') {
      const days=[1,7,30].includes(Number(body.days))?Number(body.days):7;
      const since=new Date(Date.now()-days*86400000).toISOString();
      const rows = await sbSelect('devfit_errors', 'select=id,type,message,page,status,at&at=gte.'+encodeURIComponent(since)+'&order=at.desc&limit=500');
      if(!Array.isArray(rows)){res.status(503).json({error:'monitoring_unavailable'});return;}
      const notifications = await sbRpc('devfit_notification_status', {}, 4000);
      res.status(200).json({ errors: rows,days,notifications,foodSources:{usdaKeyConfigured:!!process.env.USDA_KEY&&process.env.USDA_KEY!=='DEMO_KEY',kaloriEnabled:process.env.KALORI_ENABLED==='true'} });
      return;
    }

    if (action === 'security') {
      const [events, blocks] = await Promise.all([
        sbSelect('devfit_security_events', 'select=id,email,device_hash,ip_hash,event_type,severity,route,reason,blocked,at&order=at.desc&limit=250'),
        sbSelect('devfit_security_blocks', 'select=id,scope,key_hash,email,reason,active,expires_at,created_at,released_at&order=created_at.desc&limit=250')
      ]);
      if (!Array.isArray(events) || !Array.isArray(blocks)) {
        res.status(503).json({ error: 'security_store_unavailable' }); return;
      }
      res.status(200).json({ events, blocks });
      return;
    }

    if (action === 'securityBlock') {
      const scope = String(body.scope || '');
      const reason = String(body.reason || '').trim().slice(0, 500);
      const blockEmail = String(body.email || '').trim().toLowerCase();
      let keyHash = String(body.keyHash || '').trim().toLowerCase();
      if (!['account', 'device', 'ip'].includes(scope) || reason.length < 3) {
        res.status(400).json({ error: 'invalid_security_block' }); return;
      }
      if (scope === 'account') {
        if (!blockEmail || blockEmail.length > 254 || !blockEmail.includes('@')) {
          res.status(400).json({ error: 'invalid_security_block' }); return;
        }
        keyHash = sha256Hex(blockEmail);
      } else if (!/^[0-9a-f]{64}$/.test(keyHash)) {
        res.status(400).json({ error: 'invalid_security_block' }); return;
      }
      const saved = await sbRpc('block_devfit_security_identity', {
        p_scope: scope, p_key_hash: keyHash, p_email: blockEmail, p_reason: reason
      });
      if (!saved) { res.status(503).json({ error: 'security_block_failed' }); return; }
      res.status(200).json({ ok: true, block: saved });
      return;
    }

    if (action === 'securityUnblock') {
      const id = String(body.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) { res.status(400).json({ error: 'invalid_security_block' }); return; }
      const saved = await sbPatch('devfit_security_blocks', 'id=eq.' + encodeURIComponent(id), {
        active: false, released_at: new Date().toISOString()
      });
      if (!Array.isArray(saved) || !saved[0]) { res.status(404).json({ error: 'security_block_not_found' }); return; }
      res.status(200).json({ ok: true, block: saved[0] });
      return;
    }

    if (action === 'unblock') {
      // Lifts the block and lets them sign in again on Free. Pro is a separate decision.
      if (!EMAIL.test(email)) { res.status(400).json({ error: 'missing_email' }); return; }
      const now = new Date().toISOString(), where = 'email=eq.' + encodeURIComponent(email);
      const lifted = await sbPatch('devfit_security_blocks', where + '&scope=eq.account&active=is.true', { active: false, released_at: now });
      const saved = lifted && await sbPatch('devfit_subscribers', where, { approved: true, tier: 'free', updated_at: now });
      res.status(saved?.[0] ? 200 : 503).json(saved?.[0] ? { ok: true } : { error: 'unblock_failed' }); return;
    }

    if (action === 'securityResetDevices') {
      if (!email || !email.includes('@')) { res.status(400).json({ error: 'missing_email' }); return; }
      const removed = await sbRpc('reset_devfit_devices', { p_email: email });
      if (!Number.isFinite(Number(removed))) { res.status(503).json({ error: 'device_reset_failed' }); return; }
      res.status(200).json({ ok: true, removed: Number(removed) });
      return;
    }

    if (action === 'payments') {
      const rows = await sbSelect('devfit_payments',
        'select=id,email,reference,offer_code,payer_name,payer_whatsapp,expected_amount_cents,detected_amount_cents,email_status,status,byte_size,uploaded_at,reviewed_at&order=uploaded_at.desc&limit=250');
      if (!Array.isArray(rows)) { res.status(503).json({ error: 'payment_history_unavailable' }); return; }
      res.status(200).json({ payments: rows });
      return;
    }

    if (action === 'notifyPayment') {
      const id = String(body.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) { res.status(400).json({ error: 'invalid_payment' }); return; }
      const rows = await sbSelect('devfit_payments', 'id=eq.' + encodeURIComponent(id) +
        '&select=id,email,reference,offer_code,payer_name,payer_whatsapp,expected_amount_cents,uploaded_at&limit=1');
      if (!Array.isArray(rows)) { res.status(503).json({ error: 'payment_history_unavailable' }); return; }
      if (!rows[0]) { res.status(404).json({ error: 'payment_not_found' }); return; }
      const delivery = await notifySavedPayment(rows[0]);
      res.status(delivery.ok ? 200 : 503).json({ ok: delivery.ok, error: delivery.ok ? undefined : delivery.error });
      return;
    }

    if (action === 'paymentAmount') {
      const id = String(body.id || '');
      const cents = body.amountCents === null ? null : Number(body.amountCents);
      if (!/^[0-9a-f-]{36}$/i.test(id) || (cents !== null && (!Number.isInteger(cents) || cents < 1 || cents > 1000000))) {
        res.status(400).json({ error: 'invalid_payment_amount' }); return;
      }
      const saved = await sbPatch('devfit_payments', 'id=eq.' + encodeURIComponent(id), {
        detected_amount_cents: cents
      });
      if (!Array.isArray(saved) || !saved[0]) { res.status(404).json({ error: 'payment_not_found' }); return; }
      res.status(200).json({ ok: true });
      return;
    }

    if (action === 'paymentProof') {
      const id = String(body.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) { res.status(400).json({ error: 'invalid_payment' }); return; }
      const rows = await sbSelect('devfit_payments', 'id=eq.' + encodeURIComponent(id) + '&select=storage_path&limit=1');
      const path = Array.isArray(rows) && rows[0] && rows[0].storage_path;
      if (!path) { res.status(404).json({ error: 'payment_not_found' }); return; }
      const url = await sbStorageSignedUrl('devfit-payment-proofs', path, 120);
      if (!url) { res.status(503).json({ error: 'receipt_unavailable' }); return; }
      res.status(200).json({ url, expiresIn: 120 });
      return;
    }

    if (action === 'reviewPayment') {
      const id = String(body.id || '');
      const status = String(body.status || '');
      if (!/^[0-9a-f-]{36}$/i.test(id) || !['pending', 'verified', 'rejected'].includes(status)) {
        res.status(400).json({ error: 'invalid_payment_review' }); return;
      }
      const saved = await sbPatch('devfit_payments', 'id=eq.' + encodeURIComponent(id), {
        status,
        reviewed_at: status === 'pending' ? null : new Date().toISOString(),
        reviewed_by: status === 'pending' ? null : 'owner'
      });
      if (!Array.isArray(saved) || !saved[0]) { res.status(404).json({ error: 'payment_not_found' }); return; }
      res.status(200).json({ ok: true, payment: saved[0] });
      return;
    }

    if (action === 'support') {
      const rows = await sbSelect('devfit_support_requests',
        'select=id,email,whatsapp,category,message,status,email_status,created_at,updated_at,notified_at&order=created_at.desc&limit=250');
      if (!Array.isArray(rows)) { res.status(503).json({ error: 'support_history_unavailable' }); return; }
      res.status(200).json({ requests: rows });
      return;
    }

    if (action === 'reviewSupport') {
      const id = String(body.id || '');
      const status = String(body.status || '');
      if (!/^[0-9a-f-]{36}$/i.test(id) || !['new', 'in_progress', 'resolved'].includes(status)) {
        res.status(400).json({ error: 'invalid_support_review' }); return;
      }
      const saved = await sbPatch('devfit_support_requests', 'id=eq.' + encodeURIComponent(id), {
        status, updated_at: new Date().toISOString()
      });
      if (!Array.isArray(saved) || !saved[0]) { res.status(404).json({ error: 'support_not_found' }); return; }
      res.status(200).json({ ok: true, request: saved[0] });
      return;
    }

    if (action === 'notifySupport') {
      const id = String(body.id || '');
      if (!/^[0-9a-f-]{36}$/i.test(id)) { res.status(400).json({ error: 'invalid_support_request' }); return; }
      const ticket = await getSupportRequest(id);
      if (!ticket) { res.status(404).json({ error: 'support_not_found' }); return; }
      const delivery = await sendSupportNotification(ticket);
      const emailStatus = delivery.ok ? 'sent' : delivery.configured ? 'failed' : 'pending';
      await sbPatch('devfit_support_requests', 'id=eq.' + encodeURIComponent(id), {
        email_status: emailStatus,
        email_message_id: delivery.id || null,
        email_error: delivery.ok ? null : delivery.error,
        notified_at: delivery.ok ? new Date().toISOString() : null,
        updated_at: new Date().toISOString()
      });
      res.status(delivery.ok ? 200 : 503).json({ ok: delivery.ok, error: delivery.ok ? undefined : delivery.error });
      return;
    }

    // Password-gated, whitelisted and paged. The server never accepts an
    // arbitrary table name. The admin page encrypts this metadata export before
    // download; it is not a full DB/Storage backup or an offsite schedule.
    if (action === 'backupPage') {
      const table = String(body.table || '');
      const order = BACKUP_TABLES[table];
      if (!order) { res.status(400).json({ error: 'bad_backup_table' }); return; }
      const offset = Math.max(0, Math.min(parseInt(body.offset || '0', 10) || 0, 10000000));
      const rows = await sbSelect(table,
        'select=*&order=' + encodeURIComponent(order) + '&offset=' + offset + '&limit=' + BACKUP_PAGE_ROWS);
      if (!Array.isArray(rows)) { res.status(503).json({ error: 'backup_store_unavailable' }); return; }
      const page = [];
      let bytes = 2;
      for (const row of rows) {
        const rowBytes = Buffer.byteLength(JSON.stringify(row), 'utf8') + 1;
        if (page.length && bytes + rowBytes > BACKUP_PAGE_BYTES) break;
        page.push(row);
        bytes += rowBytes;
      }
      const consumed = page.length;
      res.status(200).json({
        table,
        rows: page,
        nextOffset: offset + consumed,
        done: consumed === rows.length && rows.length < BACKUP_PAGE_ROWS
      });
      return;
    }

    if (action === 'deletePreview') {
      if (!email || !email.includes('@')) { res.status(400).json({ error: 'missing_email' }); return; }
      const counts = await deletionCounts(email);
      if (!counts) { res.status(503).json({ error: 'account_store_unavailable' }); return; }
      const publicCounts = { ...counts }; delete publicCounts.paymentPaths;delete publicCounts.studentPaths;
      res.status(200).json({ email, counts: publicCounts });
      return;
    }

    if (action === 'deleteAccount') {
      const confirmEmail = String(body.confirmEmail || '').trim().toLowerCase();
      const confirmation = String(body.confirmation || '').trim();
      if (!email || !email.includes('@') || confirmEmail !== email || confirmation !== 'DELETE DEVFIT ACCOUNT') {
        res.status(400).json({ error: 'deletion_confirmation_mismatch' }); return;
      }
      const rl = await rateLimit('admin_delete:' + clientIp(req), 10, 24 * 60 * 60);
      if (!rl.ok) { res.status(429).json({ error: 'rate_limited', retryAfter: rl.retryAfter }); return; }
      const counts = await deletionCounts(email);
      if (!counts) { res.status(503).json({ error: 'account_store_unavailable' }); return; }
      if (counts.paymentPaths.length && !(await sbStorageDelete('devfit-payment-proofs', counts.paymentPaths))) {
        res.status(503).json({ error: 'payment_proof_delete_failed' }); return;
      }
      if(counts.studentPaths.length&&!(await sbStorageDelete('devfit-student-cards',counts.studentPaths))){
        res.status(503).json({error:'student_card_delete_failed'});return;
      }
      const deleted = await sbRpc('delete_devfit_account', { p_email: email });
      if (!deleted || deleted.email !== email) { res.status(500).json({ error: 'delete_failed' }); return; }
      const remaining = await deletionCounts(email);
      if (!remaining || ['subscribers','currentData','recoveryVersions','devices','records','payments','supportRequests','securityEvents','securityBlocks','studentRequests']
        .some((key) => remaining[key] !== 0)) {
        res.status(500).json({ error: 'delete_verification_failed', remaining }); return;
      }
      delete remaining.paymentPaths;
      delete remaining.studentPaths;
      res.status(200).json({ ok: true, deleted, remaining });
      return;
    }

    // ── Payment settings (DuitNow QR / WhatsApp / note) — trainer-editable ──
    if (action === 'getConfig') {
      const rows = await sbSelect('devfit_config', 'id=eq.1&select=*');
      res.status(200).json({ config: (Array.isArray(rows) && rows[0]) || {} });
      return;
    }
    if (action === 'setConfig') {
      const row = { id: 1, updated_at: new Date().toISOString() };
      if (typeof body.whatsapp === 'string') row.whatsapp = body.whatsapp.replace(/[^0-9]/g, '').slice(0, 20);
      if (typeof body.price === 'string') row.price = body.price.replace(/[^0-9.RM ]/gi, '').slice(0, 20);
      if (typeof body.qr === 'string') {
        const qr = body.qr.trim();
        if (qr && !/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(qr) && !/^\/(?!\/)[a-z0-9_./-]+$/i.test(qr)) {
          res.status(400).json({ error: 'invalid_qr_image' }); return;
        }
        row.qr = qr.slice(0, 500000);
      }
      if (typeof body.note === 'string') row.note = body.note.slice(0, 500);
      const saved = await sbUpsert('devfit_config', row, 'id');
      if (!saved) { res.status(500).json({ error: 'save_failed' }); return; }
      res.status(200).json({ ok: true, config: Array.isArray(saved) ? saved[0] : saved });
      return;
    }

    if (action === 'get') {
      if (!email) { res.status(400).json({ error: 'missing_email' }); return; }
      res.status(200).json({ subscriber: await getSubscriber(email) });
      return;
    }

    if (!EMAIL.test(email)) { res.status(400).json({ error: 'missing_email' }); return; }
    const existing = await getSubscriber(email);
    const now = new Date();

    const isDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')) && !isNaN(new Date(s));

    let row;
    if (action === 'activate') {
      // Calendar window the trainer picks. start_date = first day of access,
      // expiry = last day of access (inclusive). Falls back to days if no end.
      let start = String(body.start || '').slice(0, 10);
      let end = String(body.end || '').slice(0, 10);
      if (!isDate(start)) start = ymd(now);
      if (!isDate(end)) {
        const days = Math.max(1, parseInt(body.days || '30', 10) || 30);
        end = ymd(addDays(new Date(start), days - 1)); // inclusive span
      }
      if (new Date(end) < new Date(start)) { res.status(400).json({ error: 'end_before_start' }); return; }
      row = {
        email,
        name: String(body.name || '').trim().slice(0, 80) || (existing && existing.name) || email.split('@')[0],
        tier: 'pro',
        approved: true,
        start_date: start,
        expiry: end,
        plan: String(body.plan || '').slice(0, 80) || (existing && existing.plan) || 'Pro',
        updated_at: now.toISOString()
      };
    } else if (action === 'extend') {
      const days = Math.max(1, parseInt(body.days || '30', 10) || 30);
      const base = (existing && existing.expiry && new Date(existing.expiry) > now) ? new Date(existing.expiry) : now;
      row = {
        email,
        name: (existing && existing.name) || email.split('@')[0],
        tier: 'pro', approved: true,
        expiry: ymd(addDays(base, days)),
        start_date: (existing && existing.start_date) || ymd(now),
        plan: (existing && existing.plan) || 'Pro',
        updated_at: now.toISOString()
      };
    } else if (action === 'deactivate') {
      row = { email, tier: 'free', approved: true, updated_at: now.toISOString() };
    } else if (action === 'revoke') {
      row = { email, approved: false, tier: 'free', updated_at: now.toISOString() };
    } else {
      res.status(400).json({ error: 'unknown_action' });
      return;
    }

    const saved = await sbUpsert('devfit_subscribers', row, 'email');
    if (!saved) { res.status(500).json({ error: 'save_failed' }); return; }
    res.status(200).json({ ok: true, subscriber: Array.isArray(saved) ? saved[0] : saved });
  } catch (e) {
    console.error('[DevFit admin]', String(e && e.message || e));
    res.status(500).json({ error: 'server_error' });
  }
}
