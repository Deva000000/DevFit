/* DevFit — client auth (Layer 1)
 * Single source of truth for the login gate + tier, shared by every app page.
 *
 * Security model (be honest about it):
 *  - The server issues a SIGNED token (devfit_token). On each page load we send
 *    it to /api/verify, which checks the signature + re-reads the subscriber row
 *    and returns the authoritative tier. A hand-faked localStorage session has
 *    no valid token, so verify returns approved:false and we bounce to login.
 *  - isPro() is only a presentation hint. Every premium action calls
 *    requirePro(), which re-reads the subscriber row through /api/pro-access and
 *    fails closed unless the server confirms a currently-active Pro account.
 *
 * Rollout safety:
 *  - MODE 'transition' (default): if /api/verify is missing (501) or the network
 *    is down, we KEEP the cached session. Deploy this before setting env vars and
 *    nobody is locked out.
 *  - MODE 'strict': once env vars are live and tested, flip DEVFIT_AUTH_STRICT to
 *    true (below). Then an invalid/absent token online forces re-login.
 */
(function (global) {
  'use strict';

  var VERIFY_API = '/api/verify';
  var SESSION_API = '/api/session';
  var PRO_API = '/api/pro-access';
  var STRICT = true; // backend live + verified — forged/absent tokens are now rejected
  var proRequest = null;
  var verifyRequest = null;
  var loginAttempt = 0;
  // Capture once for both storage and sync, including scripts loaded later.
  var pageDataOwner = currentEmail();
  var storageScoped = false;
  var rawStore = null;
  var protectedPage = false;
  // Capture the real browser fetch before page code or a later console command
  // can replace window.fetch and forge a successful authorization response.
  var requestFetch = typeof global.fetch === 'function' ? global.fetch.bind(global) : null;
  async function authFetch(url, options) {
    if (!requestFetch) throw new Error('fetch_unavailable');
    var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = controller ? setTimeout(function () { controller.abort(); }, 12000) : null;
    try { return await requestFetch(url, Object.assign({}, options, controller ? { signal: controller.signal } : {})); }
    finally { if (timer) clearTimeout(timer); }
  }

  // "Try without account": a device-only Free session. It never holds a token,
  // so every server API keeps rejecting it; its logs live in their own namespace.
  var GUEST = 'guest';

  function getUser() {
    try { return JSON.parse(localStorage.getItem('devfit_user') || '{}'); } catch (e) { return {}; }
  }
  function getToken() { try { return localStorage.getItem('devfit_token') || ''; } catch (e) { return ''; } }
  function tokenClaims(token) {
    // Consistency check only. The API still verifies the signature and session.
    try {
      var parts=String(token||'').split('.');
      return parts.length===3?JSON.parse(global.atob(parts[1].replace(/-/g,'+').replace(/_/g,'/')))||{}:{};
    }catch(_){return {};}
  }
  function tokenOwner(token) { return String(tokenClaims(token).email||'').trim().toLowerCase(); }
  function getSyncToken() {
    if(!storageScoped||!pageDataOwner||currentEmail()!==pageDataOwner)return '';
    var token=getToken();
    return tokenOwner(token)===pageDataOwner?token:'';
  }

  // Stable per-device id so the trainer can see how many devices an email uses
  // (two phones, phone+tablet+laptop). Persists in localStorage; regenerated only
  // if storage is wiped. Data itself is shared across devices via email cloud-sync.
  function deviceId() {
    try {
      var d = localStorage.getItem('devfit_device_id');
      if (!d || d.length < 16 || d.length > 80) {
        d = (self.crypto && crypto.randomUUID) ? crypto.randomUUID()
          : (Date.now().toString(36) + Math.random().toString(16).slice(2));
        localStorage.setItem('devfit_device_id', d);
        if (localStorage.getItem('devfit_device_id') !== d) return 'unknown';
      }
      return d;
    } catch (e) { return 'unknown'; }
  }

  function setSession(u, token) {
    var previousUser, previousToken;
    try {
      previousUser = localStorage.getItem('devfit_user');
      previousToken = localStorage.getItem('devfit_token');
      var serialized = JSON.stringify(u);
      localStorage.setItem('devfit_user', serialized);
      if (token) localStorage.setItem('devfit_token', token);
      if (localStorage.getItem('devfit_user') !== serialized || (token && getToken() !== token)) throw new Error('storage_unavailable');
      localStorage.setItem('devfit_lastVerified', String(Date.now()));
      return true;
    } catch (e) {
      try {
        if (previousUser == null) localStorage.removeItem('devfit_user'); else localStorage.setItem('devfit_user', previousUser);
        if (previousToken == null) localStorage.removeItem('devfit_token'); else localStorage.setItem('devfit_token', previousToken);
      } catch (_) {}
      return false;
    }
  }
  function rememberBrowserContext(value) {
    try {
      if (/^[a-f0-9]{64}$/.test(value || '')) document.cookie = '__Host-devfit_active=' + value + '; Path=/; Max-Age=2592000; Secure; SameSite=Lax';
    } catch (_) { /* Optional install recovery must not break a valid login. */ }
  }
  function clearSession() {
    try {
      localStorage.removeItem('devfit_user');
      localStorage.removeItem('devfit_token');
      localStorage.removeItem('devfit_lastVerified');
    } catch (e) {}
    try {
      document.cookie = '__Host-devfit_active=; Path=/; Max-Age=0; Secure; SameSite=Lax';
      document.cookie = 'devfit_email=; Path=/; Max-Age=0; Secure; SameSite=Lax';
    } catch (_) {}
  }

  // ── Per-account data separation (physical namespacing) ────────────────────
  // Each email's app data is stored under keys suffixed with "::<email>", so two
  // accounts on the SAME device keep completely separate storage and can never
  // mix — no wiping, no timing, no re-download. A tiny shim over localStorage
  // transparently routes these per-user keys to the current email's namespace;
  // every other key (session, theme, device id, onboarding flags) passes through
  // untouched. All app code keeps calling the plain key names — nothing else changes.
  var DATA_KEYS = [
    'progressLog2', 'devfitNutritionV2', 'devfitNutritionV1', 'devfitTrainingV1',
    'devfit_cloud_ts_progress', 'devfit_cloud_ts_nutrition', 'devfit_cloud_ts_workouts',
    'devfit_local_ts_progress', 'devfit_local_ts_nutrition', 'devfit_local_ts_workouts',
    'devfit_cloud_ts_prefs', 'devfit_local_ts_prefs', 'devfit_sync_dirty',
    'devfit_freeWeekKey', 'devfit_displayName', 'devfit_greetingName', 'devfit_photo',
    'devfit_cardioSessGoal', 'devfit_cardioGoalKm', 'devfit_trendRange', 'devfit_progSection',
    'devfit_theme', 'devfit_shareFont', 'devfit_sync_ack_v2',
    'devfit_text_size', 'devfit_start_hidden', 'devfit_coaching_nav_v1', 'devfit_coach_seen'
  ];
  var DATA_KEY_SET = {};
  DATA_KEYS.forEach(function (k) { DATA_KEY_SET[k] = true; });

  (function installNamespaceShim() {
    var LS;
    try { LS = global.localStorage; } catch (e) { return; }
    if (!LS) return;
    // WebKit's Storage named-property setter can treat LS.getItem = fn as a
    // data write, leaving the native method in place. Install on the prototype
    // and scope only the localStorage instance for this page.
    var methodOwner = global.Storage ? global.Storage.prototype : LS;
    var nativeGet = methodOwner.getItem;
    var nativeSet = methodOwner.setItem;
    var nativeRemove = methodOwner.removeItem;
    var origGet = nativeGet.bind(LS);
    var origSet = nativeSet.bind(LS);
    var origRemove = nativeRemove.bind(LS);
    rawStore = { get: origGet, set: origSet, remove: origRemove };

    // A rendered page owns one account. Late callbacks from that page may save
    // its pending edits, but must never write into a newly selected account.
    var pageOwner = pageDataOwner || '__anon__';
    // Per-user keys → "key::email"; everything else untouched. Logged-out access
    // (no email) uses a fixed "__anon__" bucket so it never lands on a real account.
    function ns(key) {
      if (!DATA_KEY_SET[key]) return key;
      return key + '::' + pageOwner;
    }

    // ONE-TIME migration: data written before this shim lived under plain keys.
    // Only move a legacy cache with a recorded owner matching this session.
    // Never guess ownership from the email currently signing in. Keep ambiguous
    // records untouched, out of the account view and out of cloud sync.
    try {
      if (!origGet('devfit_ns_migrated')) {
        var owner = (origGet('devfit_data_owner') || '').trim().toLowerCase();
        if(owner && owner===pageDataOwner && tokenOwner(origGet('devfit_token'))===owner){
          DATA_KEYS.forEach(function(k){
            var base=origGet(k), key=k+'::'+owner;
            if(base!=null&&origGet(key)==null){
              origSet(key,base);
              if(origGet(key)===base)origRemove(k);
            }
          });
          origSet('devfit_ns_migrated','1');
        }
      }
    } catch (e) {}

    // Appearance used to be one setting per device. Hand it to the account that
    // is signed in now, once, so nobody else inherits it.
    try {
      if (pageDataOwner) ['devfit_theme', 'devfit_shareFont'].forEach(function (k) {
        var value = origGet(k), key = k + '::' + pageDataOwner;
        if (value == null) return;
        if (origGet(key) == null) origSet(key, value);
        if (origGet(key) != null) origRemove(k);
      });
    } catch (e) {}

    // Legacy recovery/recents keys had no reliable account owner. Keep the raw
    // copies untouched, but never expose them to whichever person signs in next.
    // New recovery copies and recents are scoped exactly like primary records.
    ['devfitTrainingV1__safety', 'devfitTrainingV1__unreadable',
     'devfitNutritionV2__unreadable', 'progressLog2__unreadable',
     'devfit_recent_foods', 'devfit_logResume'].forEach(function (k) {
      DATA_KEYS.push(k); DATA_KEY_SET[k] = true;
    });

    // Friendly one-time warning when the device's localStorage is full, instead
    // of saves silently failing (most call sites swallow the error in try/catch).
    var quotaWarned = false;
    function notifyQuotaFull() {
      if (quotaWarned) return; quotaWarned = true;
      try {
        var b = document.createElement('div');
        b.textContent = '⚠ Your device storage is almost full — recent changes may not save. Free up storage before continuing, then reopen DevFit.';
        b.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483000;background:#7f1d1d;color:#fff;padding:12px 14px;border-radius:10px;font:600 13px/1.45 system-ui,sans-serif;box-shadow:0 8px 24px rgba(0,0,0,.45);text-align:center';
        (document.body || document.documentElement).appendChild(b);
        setTimeout(function () { if (b.parentNode) b.parentNode.removeChild(b); }, 9000);
      } catch (_) {}
    }
    function isQuotaError(e) {
      return e && (e.name === 'QuotaExceededError' || e.code === 22 || e.code === 1014 ||
                   e.name === 'NS_ERROR_DOM_QUOTA_REACHED');
    }

    // SCOPE / SAFETY:
    //  - Only get/set/removeItem are namespaced. key(i) / length are intentionally
    //    left as native passthrough: no code in the app enumerates localStorage by
    //    index (verified), so index/length would only ever be used for whole-store
    //    tooling, which should see the real underlying keys. If you ever add code
    //    that iterates localStorage.key(i), namespace-suffixed keys will appear —
    //    filter on the "::" suffix there rather than expecting plain names.
    //  - LOAD ORDER: this file MUST load before any script that reads/writes a
    //    per-user DATA_KEY, or that access lands in the un-namespaced bucket. All
    //    pages load devfit-auth.js ahead of app logic and devfit-db.js — keep it so.
    try {
      var scopedGet = function (k) {
        return this === LS ? origGet(ns(k)) : nativeGet.apply(this, arguments);
      };
      var scopedSet = function (k, v) {
        if (this !== LS) return nativeSet.apply(this, arguments);
        try { return origSet(ns(k), v); }
        catch (e) { if (isQuotaError(e)) notifyQuotaFull(); throw e; }
      };
      var scopedRemove = function (k) {
        return this === LS ? origRemove(ns(k)) : nativeRemove.apply(this, arguments);
      };
      Object.defineProperties(methodOwner, {
        getItem: { value: scopedGet },
        setItem: { value: scopedSet },
        removeItem: { value: scopedRemove }
      });
      storageScoped = LS.getItem === scopedGet && LS.setItem === scopedSet && LS.removeItem === scopedRemove;
    } catch (e) { /* Account gate and sync fail closed if isolation is unavailable. */ }
  })();

  function currentEmail() { return (getUser().email || '').trim().toLowerCase(); }
  function isGuest() { return currentEmail() === GUEST; }
  function startGuest() {
    if (currentEmail() && !isGuest()) return false; // never replace a real account
    loginAttempt++;
    return storageScoped && setSession({ email: GUEST, guest: true, approved: true, tier: 'free' }, '');
  }

  // Raw (un-namespaced) access for moving guest logs into a new account.
  function guestKeys() {
    return DATA_KEYS.filter(function (k) { return !/^devfit_(cloud_ts_|sync_)/.test(k); });
  }
  function hasGuestData() {
    if (!rawStore) return false;
    return ['progressLog2', 'devfitNutritionV2', 'devfitTrainingV1'].some(function (k) {
      return rawStore.get(k + '::' + GUEST) != null;
    });
  }
  // Copies only into empty slots of the signed-in account, verifies, then removes
  // the guest copy so it cannot be offered to a second account.
  function adoptGuestData() {
    var owner = currentEmail();
    if (!rawStore || !owner || owner === GUEST || owner !== pageDataOwner) return false;
    try {
      var moved = [];
      guestKeys().forEach(function (k) {
        var value = rawStore.get(k + '::' + GUEST), target = k + '::' + owner;
        if (value == null) return;
        if (rawStore.get(target) == null) {
          rawStore.set(target, value);
          if (rawStore.get(target) !== value) throw new Error('storage_unavailable');
          moved.push(k);
        }
      });
      moved.forEach(function (k) { rawStore.remove(k + '::' + GUEST); });
      return moved.length > 0;
    } catch (e) { return false; }
  }

  // Wipe just the CURRENT account's data (used by reset and account flows). The shim
  // scopes these removes to the current email's namespace, so it never touches
  // any other account.
  function wipeLocalData() {
    try { DATA_KEYS.forEach(function (k) { localStorage.removeItem(k); }); } catch (e) {}
  }

  // Legacy ownership is evidence about the old plain cache, not the current
  // session. Do not relabel it on sign-in.
  function enforceDataOwner() { return pageDataOwner; }

  // Tier as the client sees it — trusts the last verified value, but still
  // auto-reverts to Free the moment the paid period ends (offline-safe).
  function getUserTier() {
    try {
      var u = getUser();
      if (u.guest) return 'free';
      // The server signs the plan into the session token. Editing the saved profile
      // changes nothing, and editing the token ends the session.
      var signed = tokenClaims(getToken());
      var t = (u.tier || 'free').toLowerCase();
      if (signed.tier) {
        if (String(signed.tier).toLowerCase() !== 'pro') t = 'free';
        u = { startDate: signed.startDate, expiry: signed.expiry };
      }
      if (t === 'pro') {
        // Match the server's inclusive UTC calendar window, independently of
        // the phone's timezone and daylight-saving changes.
        // Same days as computeTier() on the server: starts on the Malaysian day.
        var today=new Date().toISOString().slice(0,10),started=new Date(Date.now()+8*3600000).toISOString().slice(0,10);
        if(u.startDate&&String(u.startDate).slice(0,10)>started)t='free';
        if(u.expiry&&String(u.expiry).slice(0,10)<today)t='free';
      }
      return t==='pro'?'pro':'free';
    } catch (e) { return 'free'; }
  }
  function isPro() { return getUserTier() === 'pro'; }

  // Authoritative action-time Pro check. UI styling may use the cached tier for
  // fast first paint, but premium calculations/exports/history must await this
  // function. A backend outage pauses only the premium action; it never logs the
  // user out or touches saved data.
  async function requirePro() {
    var u = getUser();
    var token = getToken();
    if (u.email === GUEST) {
      // Keep the guest session; Pro needs a real account.
      global.location.href = 'pricing.html';
      return false;
    }
    if (!u.email || !token) {
      clearSession();
      global.location.href = 'login.html';
      return false;
    }

    try {
      // Coalesce double taps without caching authorization beyond the request.
      if (!proRequest) {
        proRequest = (async function () {
          if (!requestFetch) throw new Error('fetch_unavailable');
          var response = await authFetch(PRO_API, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
            cache: 'no-store',
            body: JSON.stringify({ deviceId: deviceId() })
          });
          var payload = {};
          try { payload = await response.json(); } catch (_) {}
          return { response: response, payload: payload };
        })();
      }
      var checked = await proRequest;
      var res = checked.response;
      var data = checked.payload;
      if (currentEmail() !== String(u.email).toLowerCase() || (getToken() !== token && getToken() !== data.token)) return false;

      if (res.ok && data && data.authorized === true && data.tier === 'pro') {
        u.tier = 'pro';
        if (data.expiry !== undefined) u.expiry = data.expiry;
        if (data.startDate !== undefined) u.startDate = data.startDate;
        if (data.plan !== undefined) u.plan = data.plan;
        if (data.name) u.name = data.name;
        setSession(u, data.token || token);
        return true;
      }

      if (res.status === 401 || data.error === 'invalid_token' || data.error === 'revoked') {
        clearSession();
        global.location.href = 'login.html';
        return false;
      }
      if (res.status === 403 || data.error === 'pro_required') {
        u.tier = 'free';
        if (data.expiry !== undefined) u.expiry = data.expiry;
        setSession(u, data.token || token);
        global.location.href = 'pricing.html';
        return false;
      }

      try { global.alert('DevFit could not verify Pro access right now. Your saved data is safe. Check your connection and try again.'); } catch (_) {}
      return false;
    } catch (e) {
      try { global.alert('DevFit could not verify Pro access right now. Your saved data is safe. Check your connection and try again.'); } catch (_) {}
      return false;
    } finally {
      proRequest = null;
    }
  }

  // Exchange a verified identity token (Supabase/Google) for a signed session.
  // Returns { approved, ... } or throws on transport error.
  async function startSession(provider, providerToken, name) {
    if (!requestFetch) throw new Error('fetch_unavailable');
    var attempt = ++loginAttempt;
    var res = await authFetch(SESSION_API, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
      body: JSON.stringify({ provider: provider, token: providerToken, deviceId: deviceId() })
    });
    if (res.status === 501) return { notConfigured: true };
    var data = await res.json();
    if (attempt !== loginAttempt) return { error: 'sign_in_superseded' };
    if (data && data.approved) {
      if (!setSession({
        email: data.email, name: data.name || name || '', approved: true,
        plan: data.plan || '', expiry: data.expiry || '', startDate: data.startDate || '',
        tier: (data.tier || 'free').toLowerCase()
      }, data.token)) return { error: 'device_storage_unavailable' };
      rememberBrowserContext(data.browserContext);
    }
    return data;
  }

  // Restores only a server-validated HttpOnly session, never a cached approval
  // flag. Used once on login entry; failed restore leaves the form usable.
  async function restoreSession() {
    var attempt = ++loginAttempt, owner = currentEmail(), token = getToken();
    if (owner === GUEST) return false; // guest chose no account; sign-in stays explicit
    try {
      var res = await authFetch(SESSION_API, { method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op: 'restore' }) });
      var data = await res.json();
      if (!res.ok || !data.approved || attempt !== loginAttempt || currentEmail() !== owner || getToken() !== token) return false;
      // A stale cookie must not silently switch an existing local account.
      if (owner && owner !== String(data.email).toLowerCase()) return false;
      var oldDevice = localStorage.getItem('devfit_device_id');
      try {
        localStorage.setItem('devfit_device_id', data.deviceId);
        if (localStorage.getItem('devfit_device_id') !== data.deviceId || !setSession({
          email: data.email, name: data.name || '', approved: true, tier: data.tier,
          expiry: data.expiry || '', startDate: data.startDate || '', plan: data.plan || ''
        }, data.token)) throw new Error('storage_unavailable');
      } catch (_) {
        if (oldDevice == null) localStorage.removeItem('devfit_device_id'); else localStorage.setItem('devfit_device_id', oldDevice);
        return false;
      }
      rememberBrowserContext(data.browserContext);
      return true;
    } catch (_) { return false; }
  }
  function cancelRestore() { loginAttempt++; }

  // Re-verify the persistent session against the server. Updates the cached tier.
  // Returns 'ok' | 'reload' | 'kick' | 'skip' (skip = offline/not-configured).
  function reverify() {
    if (!verifyRequest) verifyRequest = verifySession().finally(function () { verifyRequest = null; });
    return verifyRequest;
  }
  async function verifySession() {
    var u = getUser();
    var token = getToken();
    if (!u.email) return 'kick';
    if (u.email === GUEST) return 'skip';
    try {
      if (!requestFetch) return 'skip';
      var res = await authFetch(VERIFY_API, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
        body: JSON.stringify({ token: token, email: u.email, deviceId: deviceId() })
      });
      if (res.status === 501) return 'skip'; // not configured yet → trust cache
      // A temporary backend outage must never look like account revocation and
      // log out a valid installed PWA. Keep the cached session and retry later.
      if (res.status === 429 || res.status >= 500) return 'skip';
      var data = await res.json();
      if (currentEmail() !== String(u.email).toLowerCase() || getToken() !== token) return 'skip';
      if (data && data.approved) {
        if (String(data.email||'').trim().toLowerCase() !== String(u.email).trim().toLowerCase()) return 'kick';
        var oldTier = (u.tier || '').toLowerCase();
        var newTier = (data.tier || 'free').toLowerCase();
        u.tier = newTier;
        if (data.expiry !== undefined) u.expiry = data.expiry;
        if (data.startDate) u.startDate = data.startDate;
        if (data.plan) u.plan = data.plan;
        if (data.name) u.name = data.name;
        if (data.links) u.links = data.links; else delete u.links;
        setSession(u, data.token);
        rememberBrowserContext(data.browserContext);
        return (oldTier && oldTier !== newTier) ? 'reload' : 'ok';
      }
      // Server says this session is invalid/revoked.
      return STRICT ? 'kick' : 'skip';
    } catch (e) {
      return 'skip'; // offline → keep cached session (PWA grace)
    }
  }

  async function logout() {
    // Keep cached logs AND the signed-in identity if revocation cannot reach the
    // server. Never falsely claim that an offline bearer token was revoked.
    try {
      var owner = currentEmail(), token = getToken();
      if (owner === GUEST) { clearSession(); return true; } // nothing to revoke
      var res = await authFetch(SESSION_API, {
        method: 'POST', cache: 'no-store',
        headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
        body: JSON.stringify({ op: 'logout', deviceId: deviceId() })
      });
      if (!res.ok && res.status !== 401) throw new Error('logout_unavailable');
      if (currentEmail() !== owner || getToken() !== token) return false;
      clearSession(); return true;
    } catch (_) {
      try { global.alert('Connect to the internet to sign out securely. Your logs are still saved on this device.'); } catch (_) {}
      return false;
    }
  }

  var pdfRequests = new Map();
  function exportPdf(action, selection) {
    if (pdfRequests.has(action)) return pdfRequests.get(action);
    var task = (async function () {
      if (!global.DevFitDB || !global.DevFitDB.forceSyncAll) throw new Error('Account sync is not ready. Reopen DevFit and retry.');
      var synced = await global.DevFitDB.forceSyncAll();
      if (!synced || !synced.ok) throw new Error('Your latest edits are saved on this device. Reconnect and sync before exporting.');
      var controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
      var timer = controller ? setTimeout(function () { controller.abort(); }, 30000) : null;
      try {
        var response = await requestFetch(PRO_API, {
          method: 'POST', cache: 'no-store', ...(controller ? { signal: controller.signal } : {}),
          headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + getToken() },
          body: JSON.stringify({ action: action, selection: selection || {}, deviceId: deviceId() })
        });
        var result = await response.json();
        if (!response.ok) {
          if (result.error === 'pro_required') { global.location.href='pricing.html'; return false; }
          throw new Error(result.message || (response.status === 429 ? 'Please wait a minute and try again.' : 'Report service is temporarily unavailable. Your logs are safe.'));
        }
        if (!result.pdf || !/^[a-zA-Z0-9_-]+\.pdf$/.test(result.filename || '')) throw new Error('Invalid report response. Please retry.');
        var binary = global.atob(result.pdf), bytes = new Uint8Array(binary.length);
        for (var i=0;i<binary.length;i++) bytes[i]=binary.charCodeAt(i);
        global.devfitDownloadBlob(new Blob([bytes],{type:'application/pdf'}),result.filename);
        return true;
      } finally { if (timer) clearTimeout(timer); }
    })().finally(function () { pdfRequests.delete(action); });
    pdfRequests.set(action, task); return task;
  }

  // Page entry point. Redirects to login when there's no session, otherwise
  // reverifies in the background and applies tier changes.
  function gate(onReady) {
    protectedPage=true;
    var u = getUser();
    if (!u.email) { global.location.href = 'login.html'; return; }
    if (!storageScoped || currentEmail()!==pageDataOwner) {
      if(document.documentElement)document.documentElement.style.visibility='hidden';
      global.location.replace(storageScoped?'index.html':'login.html?auth=device_storage_unavailable');
      return;
    }
    var initialTier = getUserTier();
    reverify().then(function (r) {
      if (currentEmail() !== String(u.email).toLowerCase()) { global.location.replace('index.html'); return; }
      if (r === 'kick') { clearSession(); global.location.replace('login.html?switch=1'); return; }
      // Reload whenever the effective tier changed vs what the page rendered with,
      // so gates re-apply from a clean state instead of double-binding listeners.
      if (r === 'reload' || getUserTier() !== initialTier) {
        setTimeout(function () { global.location.reload(); }, 50); return;
      }
      if (typeof onReady === 'function') onReady(getUserTier());
    });
  }

  var authApi = {
    getUser: getUser, getToken: getToken, setSession: setSession, clearSession: clearSession,
    getDataOwner: function(){return pageDataOwner;}, getSyncToken: getSyncToken,
    getUserTier: getUserTier, isPro: isPro, requirePro: requirePro,
    isGuest: isGuest, startGuest: startGuest, hasGuestData: hasGuestData, adoptGuestData: adoptGuestData,
    startSession: startSession, restoreSession: restoreSession, cancelRestore: cancelRestore, reverify: reverify, gate: gate, logout: logout, exportPdf: exportPdf,
    wipeLocalData: wipeLocalData, enforceDataOwner: enforceDataOwner, DATA_KEYS: DATA_KEYS,
    get strict() { return STRICT; }
  };
  if (global.addEventListener) global.addEventListener('storage', function (event) {
    if (event.key !== 'devfit_user') return;
    var previous, next;
    try { previous = JSON.parse(event.oldValue || '{}').email || ''; next = JSON.parse(event.newValue || '{}').email || ''; } catch (_) { return; }
    if (previous !== next) {
      if(protectedPage&&document.documentElement)document.documentElement.style.visibility='hidden';
      global.location.replace(next ? 'index.html' : 'login.html?auth=signed_out');
    }
  });
  if(global.addEventListener){
    // A cached page can miss a storage event while suspended. Don't let the
    // Back button paint the former account before the owner check runs.
    global.addEventListener('pagehide',function(event){
      if(protectedPage&&event.persisted&&document.documentElement)document.documentElement.style.visibility='hidden';
    });
    global.addEventListener('pageshow',function(event){
      if(!protectedPage||!event.persisted)return;
      var active=currentEmail();
      if(!active||active!==pageDataOwner){
        global.location.replace(active?'index.html':'login.html?auth=signed_out');
        return;
      }
      if(document.documentElement)document.documentElement.style.removeProperty('visibility');
    });
  }
  // Stop ordinary console overrides such as `DevFitAuth.requirePro=()=>true` or
  // replacing the whole object. This is defence in depth; the server remains the
  // authority and still rejects every Free, expired, revoked or unsigned call.
  try {
    Object.freeze(authApi);
    Object.defineProperty(global, 'DevFitAuth', {
      value: authApi, writable: false, configurable: false, enumerable: true
    });
  } catch (e) { global.DevFitAuth = authApi; }
})(window);
