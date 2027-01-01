// DevFit — shared serverless helpers (Layer 1 auth).
//
// Dependency-free on purpose: no package.json / build step, same as api/usda.js.
// Files whose name starts with "_" are NOT treated as routes by Vercel, so this
// is import-only. Exposes: signed-token (JWT/HS256) sign+verify, Supabase
// service-role REST helpers, identity verification, and a simple rate limiter.
//
// Required Vercel env vars (Project → Settings → Environment Variables):
//   DEVFIT_JWT_SECRET      — long random string; signs session tokens
//   SUPABASE_SERVICE_KEY   — Supabase service-role key (server-only, bypasses RLS)
//   DEVFIT_ADMIN_PASSWORD  — trainer password for admin.html
//   SUPABASE_URL           — optional; defaults to the known project URL

import crypto from 'crypto';

export const SB_URL = process.env.SUPABASE_URL || 'https://zngberygrzpkhiqrrzwj.supabase.co';
const SB_SERVICE = process.env.SUPABASE_SERVICE_KEY || '';
const JWT_SECRET = process.env.DEVFIT_JWT_SECRET || '';
const GOOGLE_CLIENT_ID = process.env.GOOGLE_CLIENT_ID || '94871311791-ql8k9lo0q9e1uq3ri98ghnfr1m187chh.apps.googleusercontent.com';

export function haveServerConfig() {
  return Boolean(SB_SERVICE && JWT_SECRET);
}

// Shown to the owner only, as yes/no. Never log or return a secret's value.
export function haveStrongSecrets() {
  return JWT_SECRET.length >= 32;
}

export function bearerToken(req) {
  const raw = String((req && req.headers && req.headers.authorization) || '');
  const match = raw.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : '';
}

export function setApiSecurityHeaders(res) {
  const requestId = crypto.randomUUID();
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Pragma', 'no-cache');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Security-Policy', "default-src 'none'; frame-ancestors 'none'");
  res.setHeader('X-Request-ID', requestId);
  return requestId;
}

export function sameOriginIfPresent(req) {
  try {
    const headers = (req && req.headers) || {};
    const source = String(headers.origin || headers.referer || '');
    if (!source) return true;
    const host = String(headers.host || '').toLowerCase();
    return Boolean(host && new URL(source).host.toLowerCase() === host);
  } catch (_) { return false; }
}

// ── Base64url ────────────────────────────────────────────────────────────────
function b64url(buf) {
  return Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function b64urlJson(obj) { return b64url(JSON.stringify(obj)); }
function fromB64url(s) { return Buffer.from(s.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString(); }

// ── Signed session token (JWT, HS256) ────────────────────────────────────────
export function signToken(payload, ttlSeconds = 30 * 24 * 60 * 60) {
  const now = Math.floor(Date.now() / 1000);
  // Finite bearer lifetime. Session IDs are separately checked/revoked in the
  // database; refreshing the JWT never resurrects a revoked session.
  const body = { ...payload, iat: now };
  if (Number.isFinite(ttlSeconds) && ttlSeconds > 0) body.exp = now + ttlSeconds;
  const head = b64urlJson({ alg: 'HS256', typ: 'JWT' });
  const p = head + '.' + b64urlJson(body);
  const sig = b64url(crypto.createHmac('sha256', JWT_SECRET).update(p).digest());
  return p + '.' + sig;
}

// Returns the payload if valid+unexpired, else null. Signature-checked with a
// timing-safe compare so a forged token can never be accepted.
export function verifyToken(token, { allowLegacy = false } = {}) {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 3 || !JWT_SECRET) return null;
    const [h, p, s] = parts;
    const header = JSON.parse(fromB64url(h));
    if (header.alg !== 'HS256' || header.typ !== 'JWT') return null;
    const expected = b64url(crypto.createHmac('sha256', JWT_SECRET).update(h + '.' + p).digest());
    const a = Buffer.from(s), b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const payload = JSON.parse(fromB64url(p));
    const now = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(payload.iat) || payload.iat > now + 60) return null;
    if (payload.exp !== undefined && (!Number.isFinite(payload.exp) || payload.exp <= now)) return null;
    if (!Number.isFinite(payload.exp) && !(allowLegacy && !payload.sid)) return null;
    return payload;
  } catch (e) { return null; }
}

// ── Supabase service REST (PostgREST) ────────────────────────────────────────
const sbHeaders = () => ({
  apikey: SB_SERVICE,
  Authorization: 'Bearer ' + SB_SERVICE,
  'Content-Type': 'application/json'
});

function storagePath(bucket, path) {
  const b = encodeURIComponent(String(bucket || ''));
  const p = String(path || '').split('/').filter(Boolean).map(encodeURIComponent).join('/');
  return b + '/' + p;
}

// Private Supabase Storage helpers. The service key is used only inside Vercel;
// browsers never receive it or a permanent receipt URL.
export async function sbStorageUpload(bucket, path, bytes, mimeType) {
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/${storagePath(bucket, path)}`, {
      method: 'POST',
      headers: {
        apikey: SB_SERVICE, Authorization: 'Bearer ' + SB_SERVICE,
        'Content-Type': mimeType, 'x-upsert': 'false'
      },
      body: bytes,
      signal: AbortSignal.timeout(10000)
    });
    return r.ok;
  } catch (_) { return false; }
}

export async function sbStorageSignedUrl(bucket, path, expiresIn = 120) {
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/sign/${storagePath(bucket, path)}`, {
      method: 'POST', headers: sbHeaders(),
      body: JSON.stringify({ expiresIn: Math.max(30, Math.min(300, Number(expiresIn) || 120)) }),
      signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) return null;
    const data = await r.json();
    const signed = String(data.signedURL || data.signedUrl || '');
    return signed ? (signed.startsWith('http') ? signed : SB_URL + '/storage/v1' + signed) : null;
  } catch (_) { return null; }
}

export async function sbStorageDelete(bucket, paths) {
  const list = (Array.isArray(paths) ? paths : [paths]).filter(Boolean).map(String);
  if (!list.length) return true;
  try {
    const r = await fetch(`${SB_URL}/storage/v1/object/${encodeURIComponent(String(bucket || ''))}`, {
      method: 'DELETE', headers: sbHeaders(), body: JSON.stringify({ prefixes: list }),
      signal: AbortSignal.timeout(10000)
    });
    return r.ok;
  } catch (_) { return false; }
}

export async function sbSelect(table, query, timeoutMs = 8000) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${table}?${query}`, {
      headers: sbHeaders(), signal: AbortSignal.timeout(timeoutMs)
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (_) { return null; }
}

// Plain insert (no conflict key). Returns the inserted rows, or null on any error
// — callers treat null as "not persisted" and never fail because of it.
export async function sbInsert(table, row, timeoutMs = 8000) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${table}`, {
      method: 'POST',
      headers: { ...sbHeaders(), Prefer: 'return=minimal' },
      body: JSON.stringify(row), signal: AbortSignal.timeout(timeoutMs)
    });
    return r.ok ? true : null;
  } catch (e) { return null; }
}

export async function sbInsertReturning(table, row) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${table}`, {
      method: 'POST',
      headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(row), signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

export async function sbPatch(table, query, changes) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/${table}?${query}`, {
      method: 'PATCH',
      headers: { ...sbHeaders(), Prefer: 'return=representation' },
      body: JSON.stringify(changes), signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

export async function sbUpsert(table, row, onConflict) {
  const r = await fetch(`${SB_URL}/rest/v1/${table}?on_conflict=${onConflict}`, {
    method: 'POST',
    headers: { ...sbHeaders(), Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify(row), signal: AbortSignal.timeout(8000)
  });
  if (!r.ok) return null;
  return r.json();
}

export async function sbRpc(name, args, timeoutMs = 8000) {
  try {
    const r = await fetch(`${SB_URL}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: sbHeaders(),
      ...(timeoutMs ? { signal: AbortSignal.timeout(timeoutMs) } : {}),
      body: JSON.stringify(args || {})
    });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) { return null; }
}

// Insert a row once without turning a duplicate into a database error. Useful
// for best-effort recovery snapshots, where the content hash is the identity.
export async function sbInsertIgnore(table, row, onConflict) {
  try {
    const suffix = onConflict ? '?on_conflict=' + encodeURIComponent(onConflict) : '';
    const r = await fetch(`${SB_URL}/rest/v1/${table}${suffix}`, {
      method: 'POST',
      headers: { ...sbHeaders(), Prefer: 'resolution=ignore-duplicates,return=minimal' },
      body: JSON.stringify(row), signal: AbortSignal.timeout(8000)
    });
    return r.ok ? true : null;
  } catch (e) { return null; }
}

// Admin credentials are exchanged once for a short-lived, HttpOnly cookie.
// Keeping the password out of page-level JavaScript prevents an unrelated UI
// bug or browser extension from reading and replaying the owner password.
// The cookie is tied to the owner's current sign-in: signing out of DevFit, or
// resetting devices, also ends the panel session.
const ADMIN_SECONDS = 12 * 60 * 60;
export function signAdminSession(sid) {
  return signToken({ kind: 'devfit_admin', owner: sha256Hex('admin|' + sid) }, ADMIN_SECONDS);
}

export function verifyAdminSession(token, sid) {
  const payload = verifyToken(token);
  const now = Math.floor(Date.now() / 1000);
  if (!payload || !sid || payload.kind !== 'devfit_admin' || payload.owner !== sha256Hex('admin|' + sid)) return null;
  if (!Number.isFinite(payload.exp) || payload.exp <= now) return null;
  if (payload.exp - payload.iat > ADMIN_SECONDS) return null;
  return payload;
}

export function cookieValue(req, name) {
  const raw = String((req && req.headers && req.headers.cookie) || '');
  const prefix = String(name || '') + '=';
  for (const part of raw.split(';')) {
    const item = part.trim();
    if (item.startsWith(prefix)) {
      try { return decodeURIComponent(item.slice(prefix.length)); } catch (_) { return ''; }
    }
  }
  return '';
}

// Durable production event reporting. Always write to Vercel logs and, when the
// server database is available, retain the event in devfit_errors. This helper
// never throws back into a user request.
const eventCooldowns = new Map();
export async function recordServerEvent(type, message, details = {}) {
  const rec = {
    type: String(type || 'server').slice(0, 20),
    message: String(message || '').slice(0, 500),
    stack: String(details.stack || '').slice(0, 1500),
    src: String(details.src || '').slice(0, 200),
    page: String(details.page || '').slice(0, 120),
    ua: String(details.ua || '').slice(0, 200),
    status: Number.isFinite(details.status) ? details.status : null,
    at: new Date().toISOString()
  };
  try { console.error('[DevFit monitor]', JSON.stringify(rec)); } catch (_) {}
  // Database outages must not turn every failed request into two additional
  // writes against the same unhealthy database. Logs still capture every event;
  // identical durable events are sampled per warm instance for ten seconds.
  const eventKey = JSON.stringify([rec.type, rec.message, rec.page, rec.status]);
  const now = Date.now();
  if ((eventCooldowns.get(eventKey) || 0) > now) return;
  if (eventCooldowns.size >= 100) {
    for (const [key, until] of eventCooldowns) if (until <= now) eventCooldowns.delete(key);
    if (eventCooldowns.size >= 100) eventCooldowns.delete(eventCooldowns.keys().next().value);
  }
  eventCooldowns.set(eventKey, now + 10000);
  try {
    if (haveServerConfig()) {
      // This RPC inserts and bounds retained monitoring rows atomically. Fall
      // back during a staggered deploy so monitoring cannot break a user call.
      const stored = await sbRpc('record_devfit_error', {
        p_type: rec.type, p_message: rec.message, p_stack: rec.stack,
        p_src: rec.src, p_page: rec.page, p_ua: rec.ua, p_status: rec.status
      }, 1500);
      if (stored === null) await sbInsert('devfit_errors', rec, 1500);
    }
  } catch (_) {}
}

// ── Identity verification (proves the caller owns the email) ─────────────────
// Google Identity Services ID credential -> verified identity. Unlike the old
// access-token/userinfo flow, this verifies the signed JWT itself: signature,
// issuer, audience and lifetime. Google's public signing keys rotate, so cache
// them only for the duration advertised by Google's Cache-Control header.
let googleJwks = null;
let googleJwksUntil = 0;
let googleJwksPending = null;
let googleUnknownRefreshAt = 0;

async function refreshGoogleJwks() {
  if (googleJwksPending) return googleJwksPending;
  googleJwksPending = (async function () {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/certs', {
      cache: 'no-store', signal: AbortSignal.timeout(8000)
    });
    if (!r.ok) throw new Error('google_keys_unavailable');
    const body = await r.json();
    googleJwks = Array.isArray(body.keys) ? body.keys : [];
    const cc = r.headers && r.headers.get ? (r.headers.get('cache-control') || '') : '';
    const maxAge = Number((cc.match(/max-age=(\d+)/i) || [])[1] || 3600);
    googleJwksUntil = Date.now() + Math.max(60, Math.min(maxAge, 86400)) * 1000;
  })();
  try { await googleJwksPending; } finally { googleJwksPending = null; }
}

async function getGoogleJwk(kid) {
  const hadFreshCache = Boolean(googleJwks && Date.now() < googleJwksUntil);
  if (!hadFreshCache) await refreshGoogleJwks();
  const found = googleJwks.find((key) => key && key.kid === kid) || null;
  if (!found && googleJwksPending) {
    await googleJwksPending;
    return googleJwks.find((key) => key && key.kid === kid) || null;
  }
  // A new signing key can appear before our cached max-age elapses. Refresh once
  // on an unknown kid so key rotation never locks legitimate users out.
  if (!found && hadFreshCache && Date.now() - googleUnknownRefreshAt > 30000) {
    googleUnknownRefreshAt = Date.now();
    await refreshGoogleJwks();
    return googleJwks.find((key) => key && key.kid === kid) || null;
  }
  return found;
}

export async function identityFromGoogleIdToken(idToken) {
  try {
    const parts = String(idToken || '').split('.');
    if (parts.length !== 3) return null;
    const header = JSON.parse(fromB64url(parts[0]));
    const claims = JSON.parse(fromB64url(parts[1]));
    if (header.alg !== 'RS256' || !header.kid) return null;
    const jwk = await getGoogleJwk(header.kid);
    if (!jwk) return null;
    const key = crypto.createPublicKey({ key: jwk, format: 'jwk' });
    const signature = Buffer.from(parts[2].replace(/-/g, '+').replace(/_/g, '/'), 'base64');
    const valid = crypto.verify('RSA-SHA256', Buffer.from(parts[0] + '.' + parts[1]), key, signature);
    if (!valid) return null;

    const now = Math.floor(Date.now() / 1000);
    const issuerOk = claims.iss === 'https://accounts.google.com' || claims.iss === 'accounts.google.com';
    const audienceOk = Array.isArray(claims.aud)
      ? claims.aud.includes(GOOGLE_CLIENT_ID)
      : claims.aud === GOOGLE_CLIENT_ID;
    if (!issuerOk || !audienceOk || Number(claims.exp || 0) < now - 30) return null;
    if (Number(claims.iat || 0) > now + 120) return null;
    if (!claims.sub || !claims.email || claims.email_verified !== true) return null;
    return {
      email: String(claims.email).trim().toLowerCase(),
      name: String(claims.name || claims.given_name || '').trim(),
      subject: String(claims.sub)
    };
  } catch (e) { return null; }
}

// ── Subscriber lookup + tier computation ─────────────────────────────────────
export async function getSubscriber(email, timeoutMs = 8000) {
  const rows = await sbSelect('devfit_subscribers', 'email=eq.' + encodeURIComponent(email) + '&select=email,name,tier,approved,expiry,start_date,plan,updated_at', timeoutMs);
  // undefined = backend unavailable; null = lookup succeeded with no account.
  // Callers must not confuse a temporary outage with a revoked account.
  if (rows === null) return undefined;
  return (Array.isArray(rows) && rows[0]) ? rows[0] : null;
}

// Authoritative tier: Free unless approved AND today is within [start_date, expiry].
// The plan is a calendar window the trainer sets. Access begins on start_date and
// runs through the WHOLE expiry day (ends exactly at the start of the next day —
// not early, not late). Dates are UTC-day compared so it's identical everywhere.
export function computeTier(sub) {
  if (!sub || !sub.approved) return 'free';
  const t = String(sub.tier || 'free').toLowerCase();
  if (t !== 'pro') return 'free';
  // Access starts on the Malaysian day it was bought (UTC would keep a person who
  // paid after midnight on Free until 8 am) and the last day runs to 8 am after it.
  const today=new Date().toISOString().slice(0,10),started=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
  if(sub.start_date&&String(sub.start_date).slice(0,10)>started)return 'free';
  if(sub.expiry&&String(sub.expiry).slice(0,10)<today)return 'free';
  return 'pro';
}

// ── Login / device tracking ──────────────────────────────────────────────────
// One row per (email, device) so the trainer can see who logged in and on how
// many devices. isLogin=true (a real sign-in) bumps login_count; isLogin=false
// (a background page-load re-verify) only refreshes last_seen so the count stays
// meaningful. Non-fatal: a tracking failure never blocks auth.
export async function recordLogin(email, deviceId, userAgent, isLogin = true) {
  try {
    if (!email) return;
    const dev = String(deviceId || 'unknown').slice(0, 80);
    const ua = String(userAgent || '').slice(0, 300);
    const now = new Date().toISOString();
    const rows = await sbSelect('devfit_logins',
      'email=eq.' + encodeURIComponent(email) + '&device_id=eq.' + encodeURIComponent(dev) + '&select=*');
    const existing = (Array.isArray(rows) && rows[0]) ? rows[0] : null;
    const row = {
      email, device_id: dev, user_agent: ua, last_seen: now,
      first_seen: existing ? existing.first_seen : now,
      login_count: existing ? ((existing.login_count || 1) + (isLogin ? 1 : 0)) : 1
    };
    await sbUpsert('devfit_logins', row, 'email,device_id');
  } catch (e) { /* tracking is best-effort */ }
}

// ── Account / device security ───────────────────────────────────────────────
// Raw IP addresses are never retained. Device IDs remain in the private login
// table for owner support, while blocks/events use one-way SHA-256 keys.
export function sha256Hex(value) {
  return crypto.createHash('sha256').update(String(value || '')).digest('hex');
}

export function tokenDeviceMatches(payload, deviceId) {
  // Only /api/verify may upgrade legacy unbound sessions, subject to the DB's
  // rollout deadline and an already-registered installation.
  if (!payload || !payload.did) return false;
  const actual = Buffer.from(sha256Hex(String(deviceId || '')));
  const expected = Buffer.from(String(payload.did || ''));
  return actual.length === expected.length && crypto.timingSafeEqual(actual, expected);
}

export async function openSession(email, deviceId, legacyIat = null, details = false) {
  // Deterministic only for a verified legacy upgrade: concurrent tabs upgrading
  // the same old token receive the SAME session instead of revoking each other.
  const sid = legacyIat === null ? crypto.randomBytes(32).toString('hex')
    : crypto.createHmac('sha256', JWT_SECRET).update('upgrade|' + email + '|' + deviceId + '|' + legacyIat).digest('hex');
  const result = await sbRpc('open_devfit_session', {
    p_email: email, p_device_id: deviceId, p_session_hash: sha256Hex(sid), p_legacy_iat: legacyIat
  }, 5000);
  if (details) return result?.status === 'ok' ? {status:'ok',sid} : {status:result?.status||'unavailable'};
  return result && result.status === 'ok' ? sid : null;
}

// One DB round trip for session revocation, ownership, blocks, current plan and
// per-account request limits. No low shared-IP quota for legitimate signed users.
export async function authorizeSession(req, payload, deviceId, route) {
  if (!payload?.email || !/^[a-f0-9]{64}$/.test(payload.sid || '')) return { status: 'session_upgrade_required' };
  if (!tokenDeviceMatches(payload, deviceId)) return { status: 'invalid_device' };
  return await sbRpc('authorize_devfit_session', {
    p_email: String(payload.email).trim().toLowerCase(), p_device_id: String(deviceId || ''),
    p_session_hash: sha256Hex(payload.sid), p_ip_hash: sha256Hex(clientIp(req)),
    p_user_agent: String(req.headers?.['user-agent'] || '').slice(0, 300), p_route: route
  }, 5000) || { status: 'unavailable' };
}

export function denySession(res, access) {
  if (access.status === 'ok') return false;
  const retry = Math.max(1, Number(access.retryAfter) || 1);
  if (access.status === 'rate_limited') res.setHeader('Retry-After', String(retry));
  const code = access.status === 'unavailable' ? 503 : access.status === 'rate_limited' ? 429
    : ['revoked','invalid_device','session_upgrade_required'].includes(access.status) ? 401 : 403;
  res.status(code).json({ error: access.status, ...(code === 429 ? { retryAfter: retry } : {}) });
  return true;
}

export async function recordSecurityEvent(event = {}) {
  try {
    const email = String(event.email || '').trim().toLowerCase();
    const row = {
      email: email && email.length <= 254 ? email : null,
      device_hash: /^[0-9a-f]{64}$/.test(String(event.deviceHash || '')) ? event.deviceHash : null,
      ip_hash: /^[0-9a-f]{64}$/.test(String(event.ipHash || '')) ? event.ipHash : null,
      event_type: String(event.type || 'security_event').slice(0, 50),
      severity: ['info', 'warning', 'high'].includes(event.severity) ? event.severity : 'warning',
      route: String(event.route || '').slice(0, 120),
      reason: String(event.reason || '').slice(0, 500),
      blocked: event.blocked === true,
      at: new Date().toISOString()
    };
    await sbInsert('devfit_security_events', row);
  } catch (_) {}
}

export async function checkSecurityAccess(req, email, deviceId, options = {}) {
  const result = await sbRpc('check_devfit_security_access', {
    p_email: String(email || '').trim().toLowerCase(),
    p_device_id: String(deviceId || '').slice(0, 80),
    p_ip_hash: sha256Hex(clientIp(req)),
    p_user_agent: String((req.headers && req.headers['user-agent']) || '').slice(0, 300),
    p_route: String(options.route || '').slice(0, 120),
    p_register: options.register === true,
    p_is_login: options.isLogin === true,
    p_require_known: options.requireKnown === true
  }, options.timeoutMs || 5000);
  if (!result || typeof result.status !== 'string') return { status: 'unavailable' };
  return result;
}

export async function recordDeviceMismatch(req, email, deviceId, route) {
  const deviceHash = sha256Hex(deviceId);
  const ipHash = sha256Hex(clientIp(req));
  const dedupe = await rateLimit(
    'security_device_mismatch:' + sha256Hex(String(email || '') + '|' + deviceHash + '|' + ipHash),
    1, 15 * 60, { failClosed: true, timeoutMs: 3000 }
  );
  if (!dedupe.ok) return;
  await recordSecurityEvent({
    email,
    deviceHash,
    ipHash,
    type: 'device_token_mismatch',
    severity: 'high',
    route,
    reason: 'A device-bound session token was presented by a different installation',
    blocked: true
  });
}

// ── Rate limiter (Supabase-backed; reliable across serverless instances) ─────
// The database RPC increments atomically, so simultaneous serverless invocations
// cannot all observe the same old hit count.
export async function rateLimit(id, limit, windowSeconds, options = {}) {
  try {
    const result = await sbRpc('consume_devfit_rate_limit', {
      p_id: String(id || '').slice(0, 180),
      p_limit: Math.max(1, Math.floor(Number(limit) || 1)),
      p_window_seconds: Math.max(1, Math.floor(Number(windowSeconds) || 1))
    }, options.timeoutMs || 8000);
    const row = Array.isArray(result) ? result[0] : result;
    if (!row || typeof row.allowed !== 'boolean') return { ok: !options.failClosed, unavailable: true };
    return {
      ok: row.allowed,
      retryAfter: Math.max(0, Number(row.retry_after) || 0),
      currentHits: Math.max(0, Number(row.current_hits) || 0)
    };
  } catch (e) { return { ok: !options.failClosed, unavailable: true }; }
}

export async function guardInvalidAuth(req, route) {
  const ipHash = sha256Hex(clientIp(req));
  const limit = await rateLimit('invalid_auth:' + ipHash, 12, 15 * 60, { failClosed: true, timeoutMs: 3000 });
  // The request is already denied for invalid authentication. If the shared
  // abuse counter is briefly unavailable, do not turn one bad token into a
  // service outage response; just skip escalation for that attempt.
  if (limit.unavailable) return { blocked: false, unavailable: true, retryAfter: 0 };
  // Emit once when the threshold is first crossed. Later blocked attempts stay
  // cheap and cannot amplify into an unbounded security-event write attack.
  if (!limit.ok && (!limit.currentHits || limit.currentHits === 13)) {
    await recordSecurityEvent({
      ipHash, type: 'invalid_auth_rate', severity: 'high', route,
      reason: 'Repeated invalid or forged authentication tokens', blocked: true
    });
  }
  return { blocked: !limit.ok, retryAfter: Math.max(1, limit.retryAfter || 1) };
}

// Food search can invoke paid/quota-limited third-party services. Browser
// headers such as Referer are forgeable, so every proxy request must instead
// carry a DevFit server-signed session token. Limits are shared across the
// three food providers. Allow enough calls for normal search use; upstream
// caching and client request coalescing reduce repeated provider traffic.
export async function foodSearchIdentity(req) {
  if (!haveServerConfig()) return { ok: false, status: 503, error: 'service_unavailable' };
  const raw = String((req.headers && req.headers.authorization) || '');
  const match = raw.match(/^Bearer\s+(.+)$/i);
  const payload = verifyToken(match && match[1]);
  const email = payload && String(payload.email || '').trim().toLowerCase();
  if (!email || email.length > 254) {
    const invalid = await guardInvalidAuth(req, '/api/food-search');
    return invalid.blocked
      ? { ok: false, status: invalid.unavailable ? 503 : 429, error: invalid.unavailable ? 'food_search_unavailable' : 'rate_limited', retryAfter: invalid.retryAfter }
      : { ok: false, status: 401, error: 'sign_in_required' };
  }
  const deviceId = String((req.headers && req.headers['x-devfit-device']) || '');
  const access = await authorizeSession(req, payload, deviceId, '/api/food-search');
  if (access.status !== 'ok' && access.status !== 'rate_limited') return {
    ok: false, status: access.status === 'unavailable' ? 503 :
      ['account_unavailable','account_blocked','device_blocked','ip_blocked'].includes(access.status) ? 403 : 401,
    error: access.status === 'unavailable' ? 'food_search_unavailable' : access.status
  };
  if (access.status==='rate_limited') return {
    ok: false, status: 429, error: 'search_rate_limited',
    retryAfter: Math.max(access.retryAfter || 1,1)
  };
  return { ok: true, email };
}

// Same-origin CSRF barrier for browser-only owner actions. Headers can be forged
// by a script: this is never authentication or standalone bot protection. Food
// routes use signed account/device checks and durable quotas above.
export function sameSiteOnly(req) {
  try {
    const host = String((req.headers && req.headers['host']) || '').toLowerCase();
    const ref = String((req.headers && (req.headers['referer'] || req.headers['origin'])) || '').toLowerCase();
    if (!ref || !host) return false;
    const refHost = new URL(ref).host.toLowerCase();
    return refHost === host;
  } catch (e) { return false; }
}

export function clientIp(req) {
  const headers = (req && req.headers) || {};
  const xff = headers['x-vercel-forwarded-for'] || headers['x-forwarded-for'];
  if (xff) return String(xff).split(',')[0].trim();
  return req && req.socket && req.socket.remoteAddress || 'unknown';
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (!req || typeof req.on !== 'function') return {};
  return await new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; if (data.length > 1e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(data || '{}')); } catch (e) { resolve({}); } });
    req.on('error', () => resolve({}));
  });
}
