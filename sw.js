/* DevFit Service Worker — v4.104.1
   - Shell assets: one content-verified release, served from its own cache.
   - Installation fails closed if ANY required asset is missing or mismatched.
   - Switching a release is deliberate and requires other DevFit tabs to close.
   - Non-shell pages: network-first. Non-shell images: cache-first.
   - CDN assets (Chart.js, jsPDF, fonts): stale-while-revalidate.
   - /api/*: network-only (never cached).
*/

const VERSION = 'devfit-v4.104.1';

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
  './scoring.js',
  './progress-model.js',
  './daily-view.js',
  './report-engine.js',
  './devfit-pdf.js',
  './pdf-loader.js',
  './theme.css',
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
  "./login.html": "a9ba97541c2c54b1d29b2c0f6937373cd8a8ecdff2d5b412b282334026820846",
  "./install.html": "99a875a7cb7acca9cd90b37efb90bc086b55bfc5546df325dc3662addbc6c9fb",
  "./index.html": "fa86001b0d70d6d893d88ffccd944fbfd0b70098d44c624e0e5ea74b80d9df91",
  "./nutrition.html": "fcad042425aa531ac7f41512d8f3679ad57956694cf670c017f317cf6497177f",
  "./workouts.html": "0bdf7277535829bdbb54921b22881a9f9ca8ecd17e6e7f8922c833de74bbdfa3",
  "./settings.html": "1d91c6a5425e1dd9fe21a42259990eae3e80da357da903e0b639445369ada9a3",
  "./coach.html": "6347302dd5dac66b7827004b3f7d885713c7c1c4e24a2c211b35483fd1c7919a",
  "./landing.html": "6c3b82006efb63f548148f1a6de84dadf0d21ab9465da3b9c43dbd8f5e41dc81",
  "./pricing.html": "490dff659ed4ee1c4be811a59a320b28281663f7aa910a1850e618309754cae0",
  "./privacy.html": "4cd64619c0c2e43216bf9b320279a63502bf66aced7a3f230259d99e3889a415",
  "./terms.html": "6637b722eaadbcc6fad33c2a9859eb2fac268806ab7a818f147d51d5eedbbce2",
  "./manifest.json": "c46185764e6a6848236e44dcda9c550f90f2a557075d591e28a83af3379d657d",
  "./icon-touch.png": "119f499d0ff0ddaa02925e63a85aff7847581e6607abcc616b759c1e95a5e074",
  "./icon-192.png": "f3dee142ca2cf9c573f1a6952f0139bc9d67610289c0e520c495f4928e5d9035",
  "./icon-512.png": "3a93dd49ddb9b2a6049ff8b41828c51adca7f2d6995bf22e56c477f4e8dfb152",
  "./icon-1024.png": "bd381f03210d7dfeb8cb0fa88edc16aa4205900b93acb3fcf2df4cc225deb69a",
  "./logo-header.png": "4d5d5419e6491988dd18926d1984745fa6aee5b12375ce59fcbf05f6071e3c81",
  "./devfit-logo-card.png": "0fc75e42eb8cbc31a19813416fb5a80e963636e249631cb6a78db88d853f959b",
  "./logo-white.png": "f00ce5f5601efb53416e3595d9f7a982ab8d0b3eca07a2a10e130aee5088c4a8",
  "./favicon.svg": "f43214851b39639310e47edfde2cf27649248571cdc35d01f2d05c4b7ec26f17",
  "./favicon.ico": "9db4466a0ca79e01e2a45d89768958307290e913268d037df37a6337da2b9ee5",
  "./devfit-db.js": "788ed377838c1858c88168de8f8110c10c451ced3e35949960020224a342fdcc",
  "./devfit-auth.js": "961d598bad8c7b756630e1e995db87dff7d11adabe78827d6acfa51d7e0adc2e",
  "./billing-ui.js": "082d94eb926aa5a96814b7966e05708f019bad41d02a2929731967d0690a8a70",
  "./qr-billing-ui.js": "c20680e00ff7c15bd10075abbfc18736ba2557078c2efd6d09f5170adbafc639",
  "./input-limits.js": "5f443b0e0a6ff11a93dceb30ebc5652026b3c1d133a1be030a8855d50cd970b9",
  "./starter-plans.js": "7bf2efb68e3d9e5dbf020f0f86d158bbb63469827626d040b029f660df5ba799",
  "./receipt-amount.js": "46facc92dc8e931a8b51c17f6f72a2483f455dbc438a442f5f703fe6a04e40ec",
  "./login-install.js": "099f864b75170305867e30baddc94809eed7f0d508e86282e2b8482fb127148b",
  "./food-search-client.js": "2b4277db5cfbbe5ae557f5bbcb38aa7deeb62f9929cf94ef380b00d1cfb770f8",
  "./devfit-errorlog.js": "821fbe57a663f8ab2f3b2eb587203da6604cd6b938a4379dffa0c2e491e50f24",
  "./pwa-update.js": "02722c0c19efebc568098b0171d8683ae128ced22dcebece848099c960c75b7a",
  "./foods-local.js": "5cbc83761e593f291afc0f420fd3d14b7a507c9effe31fa8f49b98c86e55df54",
  "./foods-bulk.js": "938c82feb73b34349b58b21cdc01e00501aad4a26b68b84222299ac5683c241f",
  "./scoring.js": "358935ba7ce8d349dea4678e1c500e83c4b34b1f0b9979bd63eabf6382eda89c",
  "./progress-model.js": "5ea50691b1dbf62cafab657074928b8d086893f919175c2a0d28ec9ca4487eb1",
  "./daily-view.js": "d5034fc04d2d1cc3ed3fbd64b927c64f7155ac0089899a68ea1a428728c347c0",
  "./report-engine.js": "bf996dac117eba05986907dab6de918e77a8b6e8d541db196a374223ff1f96b5",
  "./devfit-pdf.js": "893107adfa0730eb3c186c8b5e157bd748d562ef38e7b8553f67ab0d8c938df9",
  "./pdf-loader.js": "6d7b1164d8a62b72edcc35676a7aa9926befbb72b76d33fa3c69ddc76f7b7518",
  "./theme.css": "62ed2aa224a4d24255b8791428a3fdcdbb7740571192086540d60ada7e7cd1ec",
  "./app-ui.js": "693a508e088d05f266c47abebf571778574d9090c296e6f78d47cb1fc20fff8f",
  "./app-motion.css": "035dfb65db812047bb2b5e0383ed8b7a53b730eb56d8b79e6b26999e5a352c92",
  "./app-motion.js": "812914c5f712117f26e5c09087fa6f9e6f319afe16d23a696a974086ce386a1d",
  "./devfit-profile.js": "dc2e94b9914b7f9ba33ae264d549a3a0a20e6c782bad23e03840fe01cff32480",
  "./app-charts.js": "17ca8ee65b6aeeebc8a06c025257c6edfe69d182b7b0e8ced47efe65ec6b2bf3",
  "./coach.css": "a1dbcd500cb56833f5f45974c65f8c98fd791a7671994f60a41594c103eda56f",
  "./coach-api.js": "e7a086141db5c072eee840089f8adf78c109b6e261a1ca3394dadd35a47b2f9c",
  "./coach-plan-bridge.js": "96021cccaaa6984154ba4b3c334acb30ad025e6d439e656c9d0a9c9ec4432879",
  "./notifications.js": "66cbe90d1337d6c5f1bdd299cfa177ff89041908cee7eecf5d784012f29b0e05",
  "./coach.js": "08106b1fd0a388001182b113c60e45575ea51ba86f4efb5fc2750338a7752917",
  "./theme.js": "1801fb636e281accbbc1d9b8ee52cbca557100b63e35f6a611d5ebff12786183"
};
const RELEASE_ID = "0b33981a1d4cbfbf2ce253e6fa33591f05fd2750ebf315b35322b55c25d221d4";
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
    const isBigFoodDb = /foods-(local|bulk)\.js$/.test(path);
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
