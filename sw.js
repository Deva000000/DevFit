/* DevFit Service Worker — v1.0.8
   - Shell assets: one content-verified release, served from its own cache.
   - Installation fails closed if ANY required asset is missing or mismatched.
   - Switching a release is deliberate and requires other DevFit tabs to close.
   - Non-shell pages: network-first. Non-shell images: cache-first.
   - CDN assets (Chart.js, jsPDF, fonts): stale-while-revalidate.
   - /api/*: network-only (never cached).
*/

const VERSION = 'devfit-v1.0.8';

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
  './notifications.js',
  './coach.js',
  './theme.js'
];

// Generated after source edits. An incomplete/mixed deploy cannot install.
// RELEASE_HASHES_START
const SHELL_HASHES = {
  "./login.html": "63d1442853fa0d5a8bca1e1c4aaf24fbf32bcaa3b135cd91ed0d91d8e721bd78",
  "./install.html": "78fd3e6db4de3a0cabcf53b7ee54cf187f34bf7872358bc5e2e200a22d139cc8",
  "./index.html": "733dfeaf43a15a264048de62db35f7cd85653907192652a434f325736f14efe6",
  "./nutrition.html": "e084d5312ac6930b0bcec9962cd3a7b9146e2fcc9863deebd973669d02dd3637",
  "./workouts.html": "80e617de2e66422b62ecfce29adce0204c137df726b69e8156a4f8faeb83c15a",
  "./settings.html": "b26e00ca1a7b2ae8e3523400b1c6267ee4701f52576473e4648c4f14503f79b5",
  "./coach.html": "93e277562d8679d24050c4ece53cece3fd091ed97f41735511242bb9c33ab5ba",
  "./landing.html": "d994cb759499f6853bfd165786ccaf509f5aa05742febf038ea87d5413011a9f",
  "./pricing.html": "2d23c0a1935171ce4a1f820f7ef7dc97baefcc09d137c3aa67d42ed16f297817",
  "./privacy.html": "a640cd518ea7d3fcf45cbf16131a26eaf5275c073b77ee218562f95589465f21",
  "./terms.html": "68feea125bd14d048b28f53bc0a1e3a8cc836488a0025b8321612f8439135f2f",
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
  "./devfit-db.js": "90576ee6fe5831499ba3a62516992968ab0ccf2ac3d8178f0d5413c6c45fbca7",
  "./devfit-auth.js": "e6b4a4a181168c989aa68cdee91d24fe689074e1d4a2d0456756f657290e1281",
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
  "./foods-dishes.js": "160cbb8cc437fc6a71fde399386acf595a9091a7139aadb3869f19a0032e282b",
  "./foods-my.js": "60f62a5988f65229a2385c07dd1baceb7afc9834de577b52e527f9ded455c6e2",
  "./food-data.js": "c84d0e23ee399773e395924a617b7610eab41247d0e1956af677be52daaab7af",
  "./scoring.js": "ad1c9ed7b72cd4c8d21b41e65bfd3edee451dcfd3ac1a94fc0cb9073f8583548",
  "./progress-model.js": "5ea50691b1dbf62cafab657074928b8d086893f919175c2a0d28ec9ca4487eb1",
  "./daily-view.js": "d8796f5dcfcb20c4214a7a83bdf932401a31dc5a6e2dee0a704a89bbd006f4f2",
  "./weekly-review.js": "c8b1909a04f08f5988218cda1ba439e5d436dbd31cc26baf3d6386352aabbb4e",
  "./report-engine.js": "bf996dac117eba05986907dab6de918e77a8b6e8d541db196a374223ff1f96b5",
  "./devfit-pdf.js": "893107adfa0730eb3c186c8b5e157bd748d562ef38e7b8553f67ab0d8c938df9",
  "./pdf-loader.js": "6d7b1164d8a62b72edcc35676a7aa9926befbb72b76d33fa3c69ddc76f7b7518",
  "./theme.css": "145022f77a3b65a951da548157bc60b1a9f54650294d1f4cfd766e1231d72179",
  "./apple.css": "21d9ccc409e7e4dd1a7e8f5b3602865e33d9175f4151fe24fcbd5909b9d0f42d",
  "./app-ui.js": "693a508e088d05f266c47abebf571778574d9090c296e6f78d47cb1fc20fff8f",
  "./app-motion.css": "587513a854dd8dd88381b25c9e3fc00ef773a3cc74b30929a89a89f824240a30",
  "./app-motion.js": "60bfc67652ef0a7d7f631bc0011511ae8fa01be0a621daace8a210d0d7c0dc8d",
  "./devfit-profile.js": "dc2e94b9914b7f9ba33ae264d549a3a0a20e6c782bad23e03840fe01cff32480",
  "./app-charts.js": "17ca8ee65b6aeeebc8a06c025257c6edfe69d182b7b0e8ced47efe65ec6b2bf3",
  "./coach.css": "a1dbcd500cb56833f5f45974c65f8c98fd791a7671994f60a41594c103eda56f",
  "./coach-api.js": "32483c499269162c5c597d7f99a3c149d86429a6906c1ddaa6709cb8b9556a1e",
  "./coach-plan-bridge.js": "96021cccaaa6984154ba4b3c334acb30ad025e6d439e656c9d0a9c9ec4432879",
  "./notifications.js": "66cbe90d1337d6c5f1bdd299cfa177ff89041908cee7eecf5d784012f29b0e05",
  "./coach.js": "08106b1fd0a388001182b113c60e45575ea51ba86f4efb5fc2750338a7752917",
  "./theme.js": "1801fb636e281accbbc1d9b8ee52cbca557100b63e35f6a611d5ebff12786183"
};
const RELEASE_ID = "845bea099aa11a43ec6ca461accebfab09da9dd4247bcf48204b57d8311cf29f";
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

  // Owner Admin always requires the live API. Never serve an offline shell or
  // an old owner UI from the app's installed release cache.
  if (url.origin === self.location.origin &&
      (url.pathname === '/admin.html' || url.pathname === '/owner-admin')) return;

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
