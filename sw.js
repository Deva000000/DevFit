/* DevFit Service Worker — v1.3.0
   - Shell assets: one content-verified release, served from its own cache.
   - Installation fails closed if ANY required asset is missing or mismatched.
   - Switching a release is deliberate and requires other DevFit tabs to close.
   - Non-shell pages: network-first. Non-shell images: cache-first.
   - CDN assets (Chart.js, jsPDF, fonts): stale-while-revalidate.
   - /api/*: network-only (never cached).
*/

const VERSION = 'devfit-v1.3.0';

const SHELL_FILES = [
  // ── Core HTML pages — precached so the whole app works offline ──────
  './login.html',
  './install.html',
  './index.html',
  './nutrition.html',
  './workouts.html',
  './settings.html',
  './coach.html',
  './landing.html',
  './pricing.html',
  './privacy.html',
  './terms.html',
  // ── Manifest + icons ────────────────────────────────────────────────
  './manifest.json',
  './icon-touch.png',
  './icon-192.png',
  './icon-512.png',
  './icon-1024.png',
  './logo-header.png',
  './devfit-logo-card.png',
  './logo-mark.png',
  './login-figure.png',
  './login-wordmark.png',
  './app-icon-180.png',
  './app-icon-192.png',
  './app-icon-512.png',
  './app-icon-maskable-192.png',
  './app-icon-maskable-512.png',
  './launch.css',
  './launch.js',
  './logo-white.png',
  './favicon.svg',
  './favicon.ico',
  // ── App JS / CSS ─────────────────────────────────────────────────────
  './devfit-db.js',
  './devfit-auth.js',
  './billing-ui.js',
  './qr-billing-ui.js',
  './input-limits.js',
  './starter-plans.js',
  './receipt-amount.js',
  './login-install.js',
  './food-search-client.js',
  './devfit-errorlog.js',
  './pwa-update.js',
  './foods-local.js',
  './foods-bulk.js',
  './foods-dishes.js',
  './foods-my.js',
  './food-data.js',
  './scoring.js',
  './progress-model.js',
  './daily-view.js',
  './weekly-review.js',
  './report-engine.js',
  './devfit-pdf.js',
  './share-card.js',
  './pdf-loader.js',
  './theme.css',
  './apple.css',
  './app-ui.js',
  './app-motion.css',
  './app-motion.js',
  './devfit-profile.js',
  './app-charts.js',
  './coach.css',
  './coach-api.js',
  './coach-plan-bridge.js',
  './coach-week.js',
  './notifications.js',
  './coach.js',
  './theme.js'
];

// Generated after source edits. An incomplete/mixed deploy cannot install.
// RELEASE_HASHES_START
const SHELL_HASHES = {
  "./login.html": "8f9b09d83f80c539f57b56ffbeab913a691f4c76f2b777b52d1b2b078bfee48e",
  "./install.html": "6f38361492aff5f67d4f40b8941550468d37bd3a5faf030bcb8aa1ef61fcc149",
  "./index.html": "fdaffa70c7e618f0335d6c7b7365240d099131501275b6253c6a8b73850d44c0",
  "./nutrition.html": "95deb222eab9e7f441ae1ee824e7f0a16252f6b3d649be2ce25005cdb33a109d",
  "./workouts.html": "9a76e7ec14c8f9940aaac135651fa487378dab2fccb501b36e5db03f0360db2d",
  "./settings.html": "72a178f850443444513a4b6f37dd7b7ea1e2331ca968f178ce30f98fb9fc7295",
  "./coach.html": "108d866e8c05784341fc0efd845fb010ecacf8b5ccc51027f8421907e44577eb",
  "./landing.html": "6455fff867f6c6c57d8063f0f6e648a2b63a23c52f2fd400288d3c1151a6e6f5",
  "./pricing.html": "b146fbb48247d11dc4407933b4a665765e431fe92f646700c3fbb456940daf93",
  "./privacy.html": "dd6291e7db3f4f850cd714c951d1398ad340a1264e460f0f2cb077e5d19bd9f3",
  "./terms.html": "8f9bab22d9b898eccfc3b96c8f2e06d63b0d77ecda8a0a59e1bbb33396038b1d",
  "./manifest.json": "3cbb2338cb0c3dbb255a291fdcad5a943927126a99f7df7bae8a1e621bbf2256",
  "./icon-touch.png": "119f499d0ff0ddaa02925e63a85aff7847581e6607abcc616b759c1e95a5e074",
  "./icon-192.png": "f3dee142ca2cf9c573f1a6952f0139bc9d67610289c0e520c495f4928e5d9035",
  "./icon-512.png": "3a93dd49ddb9b2a6049ff8b41828c51adca7f2d6995bf22e56c477f4e8dfb152",
  "./icon-1024.png": "bd381f03210d7dfeb8cb0fa88edc16aa4205900b93acb3fcf2df4cc225deb69a",
  "./logo-header.png": "4d5d5419e6491988dd18926d1984745fa6aee5b12375ce59fcbf05f6071e3c81",
  "./devfit-logo-card.png": "0fc75e42eb8cbc31a19813416fb5a80e963636e249631cb6a78db88d853f959b",
  "./logo-mark.png": "7b38fba3621d338816c668d18ab87fe6836508088e15f2afa4b4bd30d2fa88b1",
  "./login-figure.png": "0aa99c4246cac3528d0ab72bc33b89977d2640c7de5251cf05fa5ace174c95e7",
  "./login-wordmark.png": "3428ca408cfb6989d16534a37fa744306bd6207627f3d26d2a9113add6574ee9",
  "./app-icon-180.png": "0294427c847ec3b22de407aaf0ac40ec68d6874fe0f9634138bd00c5be68739a",
  "./app-icon-192.png": "f0f2300388dce65215a0705634ffdc3042cfd18aadb36c00a51b61b2b2227b49",
  "./app-icon-512.png": "116c68300adf4b7f41d83629c6ff0f4ca89a2a93002deb79697df0f7772c4d6a",
  "./app-icon-maskable-192.png": "f8b5618758f53f534d26f40628c0d389c3b570edb1d2b77cdb5741f475dc5a33",
  "./app-icon-maskable-512.png": "d63f681a920f2dff11f667fdd05cf5036cc320a9c295a0b5a4a9a0ab51c2976d",
  "./launch.css": "adcbe47d0aac38df3fcae676c8f0f26317e5232cc0fc2ea736e4adceb8d0e0d6",
  "./launch.js": "77fc080f393e5a057fe2616d0f902782a193471a5f241893fd70cd09eeb50385",
  "./logo-white.png": "f00ce5f5601efb53416e3595d9f7a982ab8d0b3eca07a2a10e130aee5088c4a8",
  "./favicon.svg": "552bfaa573d5f7c647e5e1e907580536545812fb8890a9545e4d754d28c3bdb6",
  "./favicon.ico": "154a576eba0f221a96e4ca06d6c758883a11211027b28f6f01569e7a6beb9133",
  "./devfit-db.js": "f7f6f333affdf5ff40606b73b44bd243bbb6b611531c169728543a36c5fd2d18",
  "./devfit-auth.js": "f713a539a9652775ec343be9aa56518d032fae71f8843ef95c9eaae8d51028c7",
  "./billing-ui.js": "7fc7861b24b03cbfafe6569a873739e4cf9aeec4d638839b0e940e9438f86e75",
  "./qr-billing-ui.js": "c20680e00ff7c15bd10075abbfc18736ba2557078c2efd6d09f5170adbafc639",
  "./input-limits.js": "5f443b0e0a6ff11a93dceb30ebc5652026b3c1d133a1be030a8855d50cd970b9",
  "./starter-plans.js": "7bf2efb68e3d9e5dbf020f0f86d158bbb63469827626d040b029f660df5ba799",
  "./receipt-amount.js": "46facc92dc8e931a8b51c17f6f72a2483f455dbc438a442f5f703fe6a04e40ec",
  "./login-install.js": "099f864b75170305867e30baddc94809eed7f0d508e86282e2b8482fb127148b",
  "./food-search-client.js": "2b4277db5cfbbe5ae557f5bbcb38aa7deeb62f9929cf94ef380b00d1cfb770f8",
  "./devfit-errorlog.js": "821fbe57a663f8ab2f3b2eb587203da6604cd6b938a4379dffa0c2e491e50f24",
  "./pwa-update.js": "02722c0c19efebc568098b0171d8683ae128ced22dcebece848099c960c75b7a",
  "./foods-local.js": "9ddc513f1293795c09e3b934cb457c19786f0525c553ae208929ec4282f5e202",
  "./foods-bulk.js": "55b2d24d2d085e4985dc004acc34f7929ddbf07f96b88f68e68cdf65b5b5909c",
  "./foods-dishes.js": "9a0fd2dc969adf21ffc657137ad7bc284fbcd81db1ffab8a813f46846ce44f0d",
  "./foods-my.js": "60f62a5988f65229a2385c07dd1baceb7afc9834de577b52e527f9ded455c6e2",
  "./food-data.js": "6c5e4cd18780a94f4d4f8d8c0375439083afbc23a64ef25920557d306c1a5e85",
  "./scoring.js": "ad1c9ed7b72cd4c8d21b41e65bfd3edee451dcfd3ac1a94fc0cb9073f8583548",
  "./progress-model.js": "5ea50691b1dbf62cafab657074928b8d086893f919175c2a0d28ec9ca4487eb1",
  "./daily-view.js": "d8796f5dcfcb20c4214a7a83bdf932401a31dc5a6e2dee0a704a89bbd006f4f2",
  "./weekly-review.js": "c8b1909a04f08f5988218cda1ba439e5d436dbd31cc26baf3d6386352aabbb4e",
  "./report-engine.js": "bf996dac117eba05986907dab6de918e77a8b6e8d541db196a374223ff1f96b5",
  "./devfit-pdf.js": "78ec05ca5cbd718fbc9c90b008244dfbe855bdd576264f51e3504079c616553e",
  "./share-card.js": "aedc076ea7ded52a5c9807b4a5be2364fb1da06a640ec9a06d875b734753082c",
  "./pdf-loader.js": "6d7b1164d8a62b72edcc35676a7aa9926befbb72b76d33fa3c69ddc76f7b7518",
  "./theme.css": "bc4a7ba165232bd235860b9ec4356a0459a569ab4d029e642dac7f640efcd3cf",
  "./apple.css": "f52baac41db1311018c1bf5de59b910c75a69f4406022777cbea4746474c3d6a",
  "./app-ui.js": "693a508e088d05f266c47abebf571778574d9090c296e6f78d47cb1fc20fff8f",
  "./app-motion.css": "587513a854dd8dd88381b25c9e3fc00ef773a3cc74b30929a89a89f824240a30",
  "./app-motion.js": "60bfc67652ef0a7d7f631bc0011511ae8fa01be0a621daace8a210d0d7c0dc8d",
  "./devfit-profile.js": "dc2e94b9914b7f9ba33ae264d549a3a0a20e6c782bad23e03840fe01cff32480",
  "./app-charts.js": "17ca8ee65b6aeeebc8a06c025257c6edfe69d182b7b0e8ced47efe65ec6b2bf3",
  "./coach.css": "2a9726c83e1ddb21ac48294f6fe680b7964d4d469a12d0bf40246aea8a4eca73",
  "./coach-api.js": "bfa8a79903bf1b5fc8500a6e77e7523d53d71f73eac87f0626110c1be90745ba",
  "./coach-plan-bridge.js": "ea7bb24eed09e13b584470a33082dce851de2aa5790c618426deae8763b4efe8",
  "./coach-week.js": "e51a4256e38d851ca50d03957b66f968884e07e0387cf2f5595bba4862583b42",
  "./notifications.js": "42af5fa9749b3e4c54d1a32aa3450c4e4a946688046283b1c5b24639d41efbf1",
  "./coach.js": "7aa7573d940627d9c2d9d2c4c37c8a0441b5e9daf6bf5b920acdabde8a2a36c0",
  "./theme.js": "1801fb636e281accbbc1d9b8ee52cbca557100b63e35f6a611d5ebff12786183"
};
const RELEASE_ID = "eb02de80ec7fa61eac89f08907e39bb89f830f2d43429727e9434675f09e12f3";
// RELEASE_HASHES_END

// Keep this list aligned with CSP connect-src: intercepted CDN requests are
// fetched by the worker, so script-src alone is not enough to let them through.
const CDN_HOSTS = ['cdnjs.cloudflare.com','fonts.googleapis.com','fonts.gstatic.com','cdn.jsdelivr.net','unpkg.com'];
// Content identity, not merely a human version label, owns each cache. A future
// forgotten version bump cannot write new assets into the currently active cache.
const APP_SHELL = 'devfit-shell-' + VERSION + '-' + RELEASE_ID;
const RUNTIME = 'devfit-runtime-' + VERSION + '-' + RELEASE_ID;

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(APP_SHELL)
      .then((cache) => Promise.all(SHELL_FILES.map(async f => {
        const r = await fetch(f, { cache: 'no-store' });
        if (!r || !r.ok || r.redirected) throw new Error('Release asset unavailable: ' + f);
        const bytes = /\.(html|js|css|json|svg)$/.test(f)
          ? new TextEncoder().encode((await r.clone().text()).replace(/\r\n/g,'\n'))
          : await r.clone().arrayBuffer();
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2,'0')).join('');
        if (!SHELL_HASHES[f] || hash !== SHELL_HASHES[f]) throw new Error('Release asset mismatch: ' + f);
        await cache.put(f, r);
      })))
      // On an update, remain waiting until the client deliberately chooses the
      // update banner. First installs activate normally because no worker exists.
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== APP_SHELL && k !== RUNTIME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Serverless API routes (e.g. /api/usda) — always network, never cache
  if (url.origin === self.location.origin && url.pathname.startsWith('/api/')) return;

  // CDN — stale-while-revalidate
  if (CDN_HOSTS.includes(url.hostname)) {
    event.respondWith(staleWhileRevalidate(req));
    return;
  }

  if (url.origin === self.location.origin) {
    const path = url.pathname;
    // Known shell files always come from the verified release cache. Only
    // unknown documents/code use network-first; they are not core app modules.
    const isDoc = req.mode === 'navigate' || req.destination === 'document' ||
                  path.endsWith('.html') || path.endsWith('/');
    const isBigFoodDb = /foods-(local|bulk|dishes|my)\.js$/.test(path);
    const isAppCode = /\.(js|css)$/.test(path) && !isBigFoodDb;

    const canonical = path === '/' ? './index.html' : '.' + path;
    if (SHELL_FILES.includes(canonical)) { event.respondWith(releaseAsset(req, canonical)); return; }
    if (isDoc || isAppCode) { event.respondWith(networkFirst(req)); return; }
    // Everything else (food DBs, icons, images, manifest) — cache-first.
    event.respondWith(cacheFirst(req));
  }
});

async function releaseAsset(req, canonical) {
  const cache = await caches.open(APP_SHELL);
  const cached = await cache.match(canonical);
  // Never substitute an asset from another release, even when online.
  if (cached) return cached;
  return new Response(req.mode === 'navigate' ? OFFLINE_PAGE : 'DevFit release is incomplete. Reopen while online.', {
    status: 503, headers: { 'Content-Type': req.mode === 'navigate' ? 'text/html; charset=utf-8' : 'text/plain' }
  });
}

async function networkFirst(req) {
  const cache = await caches.open(APP_SHELL);
  try {
    const fresh = await fetch(req, { cache: 'no-store' });
    // Pages marked no-store are private: never keep a copy, never serve an old one.
    if (fresh && /no-store/.test(fresh.headers.get('Cache-Control') || '')) { await cache.delete(req); return fresh; }
    if (fresh && fresh.ok) { cache.put(req, fresh.clone()); return fresh; }
    // Non-OK (e.g. a bad deploy briefly 404s) → prefer last-known-good cache.
    const cached = await cache.match(req) || await cache.match(req, { ignoreSearch: true });
    return cached || fresh;
  } catch (e) {
    const cached = await cache.match(req) || await cache.match(req, { ignoreSearch: true });
    if (cached) return cached;
    if (req.mode === 'navigate') {
      // Only ever stand in for the app ROOT. Serving index.html in place of a
      // *named* page silently drops the user on a different screen — that is
      // exactly why "Unlock Pro" read as doing nothing / bouncing to the home
      // page: pricing.html wasn't precached, so every offline tap on the CTA
      // rendered the Progress page under a pricing.html URL. A named page we
      // genuinely don't have must say so, not impersonate another page.
      const p = new URL(req.url).pathname;
      if (p === '/' || /\/(index\.html)?$/.test(p)) {
        const shell = await cache.match('./index.html');
        if (shell) return shell;
      }
      return new Response(OFFLINE_PAGE, {
        status: 503,
        headers: { 'Content-Type': 'text/html; charset=utf-8' }
      });
    }
    return new Response('Offline', { status: 503 });
  }
}

const OFFLINE_PAGE = `<!DOCTYPE html><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>DevFit — Offline</title>
<style>body{font-family:'DM Sans',system-ui,sans-serif;background:#0d0d10;color:#e8e8ea;
display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0;padding:24px;text-align:center}
.b{font-size:22px;font-weight:800;letter-spacing:.02em}.b i{color:#cc0000;font-style:italic}
p{color:#9a9aa2;font-size:14px;line-height:1.6;margin:12px 0 22px;max-width:320px}
a{display:inline-block;background:#cc0000;color:#fff;text-decoration:none;font-weight:700;
font-size:14px;padding:12px 26px;border-radius:22px}</style>
<div><div class="b">DEV<i>FIT</i></div>
<p>You're offline, so this page can't load right now. Your logged data is safe on this device.</p>
<a href="./index.html">Back to DevFit</a></div>`;

async function cacheFirst(req) {
  const cache = await caches.open(APP_SHELL);
  // Match the exact URL first, then ignore ?v= so versioned assets still resolve
  // offline against the precached base file.
  const cached = await cache.match(req) || await cache.match(req, { ignoreSearch: true });
  if (cached) return cached;
  try {
    const fresh = await fetch(req);
    if (fresh.ok) cache.put(req, fresh.clone());
    return fresh;
  } catch (e) {
    return new Response('Offline', { status: 503 });
  }
}

async function staleWhileRevalidate(req) {
  const cache = await caches.open(RUNTIME);
  const cached = await cache.match(req);
  const fetchPromise = fetch(req).then((fresh) => {
    if (fresh && fresh.ok) cache.put(req, fresh.clone());
    return fresh;
  }).catch(() => cached);
  return cached || fetchPromise;
}

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') event.waitUntil((async () => {
    const tabs = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // Switching one open tab must not replace dependencies under another tab
    // that is still editing the old release.
    if (tabs.length > 1) {
      if (event.source) event.source.postMessage({ type: 'DEVFIT_UPDATE_BLOCKED' });
      return;
    }
    await self.skipWaiting();
  })());
});
