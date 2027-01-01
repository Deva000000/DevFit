// The owner panel belongs to one verified Google account. Everybody else gets the
// same "page not found" answer as any unknown address, so nothing confirms that
// the panel exists. The account password alone, or the URL alone, opens nothing.
import fs from 'node:fs';
import { authorizeSession, sha256Hex, recordSecurityEvent, rateLimit } from './_lib.js';
import { readBrowserSession } from './_browser-session.js';

export const PANEL_PATH = '/owner-admin';
// SHA-256 of the owner's Gmail, so the address is not spelled out in source code.
const OWNER_HASH = '9efee8478d03d8adbb26a8b056879b0518ac1e04caeb2a3a3607aa35b9fcf32c';

export function isOwner(email) {
  const value = String(email || '').trim().toLowerCase();
  return Boolean(value) && sha256Hex(value) === (process.env.DEVFIT_OWNER_EMAIL_SHA256 || OWNER_HASH);
}
// Only the owner's own account learns where the panel is.
export function ownerLinks(email) {
  return isOwner(email) ? { links: [{ label: 'Admin panel', href: PANEL_PATH }] } : {};
}

// { status:'ok', session } only for a live, device-bound sign-in of the owner.
export async function ownerSession(req) {
  const session = readBrowserSession(req);
  if (!session) return { status: 'hidden' };
  if (!isOwner(session.email)) {
    const first = await rateLimit('owner_probe:' + sha256Hex(session.email), 1, 3600, { failClosed: true, timeoutMs: 2000 });
    if (first.ok) await recordSecurityEvent({ email: session.email, deviceHash: session.did, type: 'owner_page_probe', severity: 'warning',
      route: '/api/admin', reason: 'A customer account tried to open the owner panel', blocked: true });
    return { status: 'hidden' };
  }
  const access = await authorizeSession(req, session, session.deviceId, '/api/admin');
  if (access.status === 'unavailable') return { status: 'unavailable' };
  if (access.status === 'rate_limited') return { status: 'rate_limited', retryAfter: access.retryAfter };
  return access.status === 'ok' ? { status: 'ok', session } : { status: 'hidden' };
}

const page = (name) => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
export function sendPage(res, name, status) {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Robots-Tag', 'noindex, nofollow');
  if (name === 'admin.html') {
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self' 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com; style-src 'unsafe-inline'; img-src 'self' data: blob: https://*.supabase.co; font-src 'self' data:; connect-src 'self' data: blob: https://*.supabase.co https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com; worker-src blob:; form-action 'none'; base-uri 'none'; frame-ancestors 'none'");
  }
  res.status(status).send(page(name));
}
export const notFound = (res) => sendPage(res, '404.html', 404);
