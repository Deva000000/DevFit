/**
 * DevFit Cloud Sync — via the token-authenticated /api/data proxy.
 * Keeps progress, nutrition and workout data synced across all devices.
 * localStorage stays as the offline cache — sync is additive, never destructive.
 *
 * SECURITY: the browser no longer talks to Supabase directly. All reads/writes go
 * through /api/data, which derives the email from the SIGNED session token, so a
 * user can only ever touch their own row. The Supabase table denies the public
 * anon key entirely; only the server (service-role key) can reach it.
 *
 * SYNC MODEL — pull, merge, then push. Never blind-overwrite.
 *
 * The old model was last-writer-wins on the whole document, gated on a timestamp.
 * Two things made that lose real training data:
 *
 *   1. A page could save() during its first render — before the sync had pulled.
 *      That stamped the local clock to "now", so the pull was skipped as
 *      unnecessary and the device pushed its STALE copy over the good cloud one.
 *      A session logged on a phone died the next time a tablet was opened. On iOS
 *      the installed PWA and Safari have separate localStorage, so one person with
 *      one device hit this too.
 *   2. Even when the timestamps were right, whichever side won replaced the whole
 *      document. A day logged on the losing side was simply gone.
 *
 * So now: the FIRST cloud write of a page is always preceded by a pull, and the
 * two copies are merged rather than swapped. Sessions, logged sets and food days
 * are unioned — a record that exists on either side survives. Deletions still
 * propagate, but only through explicit tombstones, so "it vanished" can never be
 * the accidental outcome of two devices disagreeing.
 */
(function (global) {
  'use strict';

  // Account persistence is enabled. The server rejects stale whole-document
  // writes, the client merges before retrying, and accepted states are archived
  // in append-only history. localStorage remains the fast offline copy.
  const CLOUD_SYNC_ENABLED = true;

  const DATA_API = '/api/data';
  const SAVE_DEBOUNCE_MS = 850;
  const DIRTY_KEY = 'devfit_sync_dirty';

  // dataType → the localStorage key holding that document.
  const LOCAL_KEY = {
    progress: 'progressLog2',
    nutrition: 'devfitNutritionV2',
    workouts: 'devfitTrainingV1'
  };

  // Missing/expired sessions stay local; a later authenticated load reconciles.
  const PAGE_OWNER = global.DevFitAuth?.getDataOwner?.() || '';
  function ownsPage() { return Boolean(PAGE_OWNER) && getEmail() === PAGE_OWNER; }
  function getToken() {
    if (!CLOUD_SYNC_ENABLED || !ownsPage()) return '';
    return global.DevFitAuth?.getSyncToken?.() || '';
  }
  function getEmail() {
    try { return String(JSON.parse(localStorage.getItem('devfit_user') || '{}').email||'').trim().toLowerCase()||null; }
    catch (e) { return null; }
  }
  function readLocal(dataType) {
    const k = LOCAL_KEY[dataType];
    if (!k) return null;
    try { const raw = localStorage.getItem(k); return raw ? JSON.parse(raw) : null; }
    catch (e) { return null; }
  }
  function writeLocal(dataType, obj) {
    const k = LOCAL_KEY[dataType];
    if (!k) return;
    try { localStorage.setItem(k, JSON.stringify(obj)); } catch (e) {}
  }

  // Core transport. Resolves to the parsed JSON, or { skip:true } when there is no
  // session/token or the backend isn't configured — callers treat skip as "stay
  // local, try again later" and never surface an error or lose data.
  async function apiCall(op, extra, retried) {
    const token = getToken();
    if (!token) return { skip: true, reason: 'no_token' };
    const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timeout = controller ? setTimeout(function () { controller.abort(); }, 20000) : null;
    let res;
    try { res = await fetch(DATA_API, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token },
      cache: 'no-store',
      ...(controller ? { signal: controller.signal } : {}),
      body: JSON.stringify(Object.assign({
        op: op,
        deviceId: localStorage.getItem('devfit_device_id') || 'unknown'
      }, extra || {}))
    });
    if (!ownsPage()) return { skip: true, reason: 'account_changed' };
    if (res.status === 401 && !retried && global.DevFitAuth && global.DevFitAuth.reverify) {
      const refreshed = await global.DevFitAuth.reverify();
      if (refreshed === 'ok' || refreshed === 'reload') return apiCall(op, extra, true);
    }
    if (res.status === 501 || res.status === 401) return { skip: true, status: res.status };
    if (res.status === 409) {
      const conflict = await res.json().catch(function () { return {}; });
      conflict.conflict = true;
      return conflict;
    }
    if (res.status === 429) {
      const limited = await res.json().catch(function () { return {}; });
      const err = new Error('data api rate limited');
      err.retryAfter = Math.max(1, Number(limited.retryAfter || res.headers.get('Retry-After')) || 1);
      throw err;
    }
    if (!res.ok) {
      const err = new Error('data api ' + res.status);
      err.status = res.status;
      throw err;
    }
    const data = await res.json();
    return ownsPage() ? data : { skip: true, reason: 'account_changed' };
    } finally { if (timeout) clearTimeout(timeout); }
  }

  // ══ MERGE ═══════════════════════════════════════════════════════════════
  // Two copies of the same document, neither authoritative. `winner` decides
  // scalar conflicts (a value present and different on both sides); everything
  // that accumulates — sessions, sets, food days — is unioned so that a record
  // logged on either device survives the reconcile.

  function normKey(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  }
  function isBlank(v) { return v === '' || v === null || typeof v === 'undefined'; }
  function num(v) { return Number(v) || 0; }

  // Shallow "winner wins, loser fills the gaps it left blank".
  function fillGaps(winner, loser) {
    const out = Object.assign({}, loser, winner);
    Object.keys(loser || {}).forEach(function (k) {
      if (isBlank(out[k]) && !isBlank(loser[k])) out[k] = loser[k];
    });
    return out;
  }

  // ── workouts ────────────────────────────────────────────────────────────
  // A session is identified by the day it happened plus which workout it was —
  // its random `id` is not stable across devices that logged independently.
  function sessionKey(s) {
    return String((s && s.date) || '') + '|' + String((s && s.workoutId) || '');
  }
  // A log row is identified by exercise NAME where we have one (ids churn every
  // time a plan is rebuilt), falling back to the id for rows written before
  // names were stamped.
  function logKey(l) {
    return normKey(l && l.name) || ('#' + String((l && l.exId) || ''));
  }
  function setHasData(s) {
    if (!s) return false;
    return Object.keys(s).some(function (k) { return num(s[k]) > 0; });
  }
  function logFilledCount(l) {
    if (!l || !Array.isArray(l.sets)) return 0;
    return l.sets.filter(setHasData).length;
  }

  // Merge one exercise's two versions: union the sets by position, and inside a
  // set take the winner's number but never let a blank erase a real one.
  function mergeLog(win, los) {
    const out = fillGaps(win, los);
    out.name = win.name || los.name || '';
    // Structural changes (add/remove set) cannot be merged by old positions:
    // doing so resurrects a removed set or assigns its numbers to another set.
    if (num(win.setStructureAt) !== num(los.setStructureAt)) {
      const structure = num(win.setStructureAt) > num(los.setStructureAt) ? win : los;
      out.sets = clone(structure.sets || []);
      out.setStructureAt = structure.setStructureAt;
      return out;
    }
    const a = Array.isArray(win.sets) ? win.sets : [];
    const b = Array.isArray(los.sets) ? los.sets : [];
    const n = Math.max(a.length, b.length);
    const sets = [];
    for (let i = 0; i < n; i++) {
      const sa = a[i], sb = b[i];
      if (!sa) { sets.push(sb); continue; }
      if (!sb) { sets.push(sa); continue; }
      const m = {};
      const keys = {};
      Object.keys(sa).forEach(function (k) { keys[k] = 1; });
      Object.keys(sb).forEach(function (k) { keys[k] = 1; });
      Object.keys(keys).forEach(function (k) {
        m[k] = isBlank(sa[k]) ? sb[k] : sa[k];
      });
      sets.push(m);
    }
    out.sets = sets;
    return out;
  }

  function mergeSession(win, los) {
    const out = fillGaps(win, los);
    const by = new Map();
    const add = function (log, isWinner) {
      if (!log) return;
      const k = logKey(log);
      const prev = by.get(k);
      if (!prev) { by.set(k, { log: log, win: isWinner }); return; }
      // Both sides have this exercise — merge them, winner leading.
      const w = prev.win ? prev.log : log;
      const l = prev.win ? log : prev.log;
      by.set(k, { log: mergeLog(w, l), win: true });
    };
    (win.logs || []).forEach(function (l) { add(l, true); });
    (los.logs || []).forEach(function (l) { add(l, false); });
    out.logs = Array.from(by.values()).map(function (v) { return v.log; });
    out.mts = Math.max(num(win.mts), num(los.mts));
    return out;
  }

  // Tombstones: `{k:'<date>|<workoutId>', ts}`. A delete only wins over a session
  // that has not been touched since the delete happened, so re-logging that day
  // afterwards is safe.
  function mergeTombstones(a, b, limit) {
    const by = new Map();
    (a || []).concat(b || []).forEach(function (t) {
      if (!t || !t.k) return;
      const prev = by.get(t.k);
      if (!prev || num(t.ts) > num(prev.ts)) by.set(t.k, { k: t.k, ts: num(t.ts) });
    });
    const cutoff = Date.now() - 180 * 86400000;   // half a year is plenty
    return Array.from(by.values())
      .filter(function (t) { return t.ts > cutoff; })
      .sort(function (x, y) { return y.ts - x.ts; })
      .slice(0, limit || 400);
  }

  function mergeSessionArrays(winArr, losArr, tombs) {
    const by = new Map();
    const add = function (s, isWinner) {
      if (!s || !s.date) return;
      const k = sessionKey(s);
      const prev = by.get(k);
      if (!prev) { by.set(k, { s: s, win: isWinner }); return; }
      const w = prev.win ? prev.s : s;
      const l = prev.win ? s : prev.s;
      by.set(k, { s: mergeSession(w, l), win: true });
    };
    (winArr || []).forEach(function (s) { add(s, true); });
    (losArr || []).forEach(function (s) { add(s, false); });

    const dead = new Map();
    (tombs || []).forEach(function (t) { dead.set(t.k, num(t.ts)); });

    return Array.from(by.entries())
      .filter(function (e) {
        const ts = dead.get(e[0]);
        if (!ts) return true;
        return num(e[1].s.mts) > ts;     // re-logged after the delete → keep
      })
      .map(function (e) { return e[1].s; })
      .sort(function (x, y) { return String(x.date).localeCompare(String(y.date)); });
  }

  function mergeArchives(a, b) {
    const by = new Map();
    (a || []).concat(b || []).forEach(function (x) {
      if (!x) return;
      const k = x.id || (String(x.from) + '|' + String(x.to) + '|' + String(x.count));
      if (!by.has(k)) by.set(k, x);
    });
    return Array.from(by.values())
      .sort(function (x, y) { return num(y.savedAt) - num(x.savedAt); });
  }

  function mergeWorkouts(win, los) {
    const out = fillGaps(win, los);
    out._deleted = mergeTombstones(win._deleted, los._deleted);
    out.sessions = mergeSessionArrays(win.sessions, los.sessions, out._deleted);
    out.cycleArchive = mergeArchives(win.cycleArchive, los.cycleArchive);
    // The plan itself is edited, not accumulated — the winner's is the current one.
    out.plan = win.plan && (win.plan.workouts || win.plan.name) ? win.plan : (los.plan || win.plan);
    if (!Array.isArray(out.planLibrary)) out.planLibrary = los.planLibrary || [];
    return out;
  }

  // ── nutrition ───────────────────────────────────────────────────────────
  // `days` is a calendar-keyed map, so a plain key union is exactly right. For a
  // day both sides logged, merge stable meal/item identities and explicit
  // deletion markers. "More foods wins" resurrected intentional deletions.
  function mergeNutrition(win, los) {
    const out = fillGaps(win, los);
    const tombs = mergeTombstones(win._deleted, los._deleted, 2000);
    const deleted = new Map(tombs.map(t=>[t.k,num(t.ts)]));
    const days = clone(los.days || {});
    Object.keys(win.days || {}).forEach(function (k) {
      let w = win.days[k], l = days[k];
      const cleared = deleted.get('day|'+k) || 0;
      if (cleared && num(w && w.mts) <= cleared) w = null;
      if (cleared && num(l && l.mts) <= cleared) l = null;
      if (!w || !l || !Array.isArray(w.meals) || !Array.isArray(l.meals)) {
        days[k] = clone(w || l || {meals:[],mts:cleared}); return;
      }
      // First render creates blank default meals with fresh IDs. They are not
      // user-created meals to union into an already populated account diary.
      if(!num(w.mts)&&!w.meals.some(m=>(m.items||[]).length)){days[k]=clone(l);return;}
      if(!num(l.mts)&&!l.meals.some(m=>(m.items||[]).length)){days[k]=clone(w);return;}
      if(w.meals.concat(l.meals).some(m=>!m.id||(m.items||[]).some(it=>!it.id))){days[k]=clone(w);return;}
      const meals = new Map();
      (w.meals || []).concat(l.meals || []).forEach(function (meal) {
        if (!meal || deleted.has(k+'|meal:'+meal.id)) return;
        const prev = meals.get(meal.id);
        if (!prev) { meals.set(meal.id,clone(meal)); return; }
        const items = new Map((prev.items || []).map(it=>[it.id,it]));
        (meal.items || []).forEach(it=>{if(!items.has(it.id)) items.set(it.id,clone(it));});
        prev.items = Array.from(items.values());
      });
      meals.forEach(meal=>{meal.items=(meal.items||[]).filter(it=>!deleted.has(k+'|meal:'+meal.id+'|item:'+it.id));});
      days[k] = Object.assign({},l,w,{meals:Array.from(meals.values()),mts:Math.max(num(w.mts),num(l.mts))});
    });
    // Deletions may arrive without the deleting device carrying that whole day.
    Object.keys(days).forEach(k=>{
      const day=days[k],cleared=deleted.get('day|'+k)||0;
      if(cleared&&num(day&&day.mts)<=cleared){days[k]={meals:[],mts:cleared};return;}
      if(day&&Array.isArray(day.meals)) day.meals=day.meals.filter(m=>!deleted.has(k+'|meal:'+m.id)).map(m=>
        Object.assign({},m,{items:(m.items||[]).filter(it=>!deleted.has(k+'|meal:'+m.id+'|item:'+it.id))}));
    });
    out.days = days;
    out._deleted = tombs;
    // Products saved from a barcode: keep both devices'; the newer edit wins.
    const products = Object.assign({}, los.myProducts);
    Object.keys(win.myProducts || {}).forEach(function (code) {
      const a = win.myProducts[code], b = products[code];
      if (!b || num(a && a.ts) >= num(b.ts)) products[code] = a;
    });
    if (Object.keys(products).length) out.myProducts = products;
    return out;
  }

  // ── progress ────────────────────────────────────────────────────────────
  function weekDate(start, index) {
    const d = new Date(String(start || '') + 'T00:00:00Z');
    if (isNaN(d)) return '';
    d.setUTCDate(d.getUTCDate() + index * 7);
    return d.toISOString().slice(0, 10);
  }

  function mergeCells(incoming, existing) {
    const a = Array.isArray(incoming) ? incoming : [];
    const b = Array.isArray(existing) ? existing : [];
    const out = [];
    for (let i = 0; i < Math.max(a.length, b.length, 7); i++) {
      out[i] = isBlank(a[i]) ? (typeof b[i] === 'undefined' ? '' : b[i]) : a[i];
    }
    return out;
  }

  // Normalize each visible/archive week to its Monday before merging. This lets
  // two devices edit different weeks or different days without confusing index 0
  // from programs with different start dates.
  function mergeProgress(win, los, authoritative) {
    // v2 programs carry immutable ids. Two programs may cover the same Monday,
    // so calendar date alone is no longer an identity and must never re-anchor a
    // new Week 1 onto an older program. The model also migrates both legacy docs
    // before merging, preserving every old week as a recoverable program.
    if (global.DevFitProgress && typeof global.DevFitProgress.mergeDocuments === 'function') {
      return global.DevFitProgress.mergeDocuments(win, los, authoritative);
    }
    // Fail closed if the model script was unavailable: preserving the preferred
    // complete document is safer than combining distinct programs by date. A
    // later healthy load will perform the full program-aware merge.
    if ((win && win.progressSchema === 2) || (los && los.progressSchema === 2) ||
        (win && los && win.programStart && los.programStart && win.programStart !== los.programStart)) {
      return fillGaps(win, los);
    }
    const out = fillGaps(win, los);
    const weeks = new Map();
    const collectTimeline = function (source) {
      if (!source || !source.programStart) return;
      const count = Math.max(
        (source.bw || []).length,
        (source.steps || []).length,
        (source.sleep || []).length,
        (source.weeklyCheckin || []).length
      );
      for (let i = 0; i < count; i++) {
        const date = weekDate(source.programStart, i);
        if (!date) continue;
        const old = weeks.get(date) || {};
        weeks.set(date, {
          bw: mergeCells(source.bw && source.bw[i], old.bw),
          steps: mergeCells(source.steps && source.steps[i], old.steps),
          sleep: mergeCells(source.sleep && source.sleep[i], old.sleep),
          checkin: fillGaps(source.weeklyCheckin && source.weeklyCheckin[i] || {}, old.checkin || {})
        });
      }
    };
    const collectDoc = function (doc) {
      if (!doc) return;
      collectTimeline(doc._proHistory);
      collectTimeline(doc);
    };
    collectDoc(los);
    collectDoc(win);

    const dates = Array.from(weeks.keys()).sort();
    if (!dates.length) return out;
    const first = new Date(dates[0] + 'T00:00:00Z');
    const last = new Date(dates[dates.length - 1] + 'T00:00:00Z');
    const span = Math.round((last - first) / (7 * 86400000)) + 1;
    if (span < 1 || span > 520) return out;

    out.programStart = dates[0];
    out.bw = []; out.steps = []; out.sleep = []; out.weeklyCheckin = [];
    for (let i = 0; i < span; i++) {
      const wk = weeks.get(weekDate(dates[0], i)) || {};
      out.bw.push(wk.bw || Array(7).fill(''));
      out.steps.push(wk.steps || Array(7).fill(''));
      out.sleep.push(wk.sleep || Array(7).fill(''));
      out.weeklyCheckin.push(wk.checkin || {});
    }
    delete out._proHistory;
    delete out.freeWeekOf;
    return out;
  }

  // The profile photo can change on any device, so the newest choice wins.
  function photoStamp(value) {
    try { return Number(JSON.parse(value).t) || 0; } catch (_) { return 0; }
  }

  function mergeDoc(dataType, winner, loser, authoritative) {
    const w = winner || {}, l = loser || {};
    if (!winner) return l;
    if (!loser) return w;
    try {
      if (dataType === 'workouts') return mergeWorkouts(w, l);
      if (dataType === 'nutrition') return mergeNutrition(w, l);
      if (dataType === 'progress') return mergeProgress(w, l, authoritative || cloudSnapshot.progress);
      if (dataType === 'prefs' && photoStamp(l.devfit_photo) > photoStamp(w.devfit_photo)) {
        return Object.assign({}, w, { devfit_photo: l.devfit_photo });
      }
    } catch (e) {
      console.warn('[DevFit Cloud] merge failed (' + dataType + '), keeping winner:', e);
    }
    return w;
  }

  // Healthy background sync is silent. Only actionable failures need a floating
  // warning; navigation and every keystroke must not announce successful saves.
  // Track failures separately so a successful prefs read cannot hide a failed
  // workout upload that is still waiting in the durable queue.
  const syncWarnings = {};
  function setIndicator(state, scope) {
    try {
      if (state === 'err' && global.navigator && global.navigator.onLine === false) state = 'offline';
      scope = scope || 'account';
      if (state === 'offline' || state === 'err') syncWarnings[scope] = state;
      else if (state === 'ok') delete syncWarnings[scope];
      const warnings = Object.keys(syncWarnings);
      let el = document.getElementById('devfit-save-state');
      if (!warnings.length) {
        if (el) { el.textContent = ''; el.style.opacity = '0'; el.style.transform = 'translateY(4px)'; }
        return;
      }
      if (!el) {
        el = document.createElement('div');
        el.id = 'devfit-save-state';
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.style.cssText = 'position:fixed;right:12px;bottom:92px;z-index:2147482000;padding:7px 10px;border:1px solid rgba(255,255,255,.13);border-radius:999px;background:rgba(17,17,20,.94);color:#d8d8dd;box-shadow:0 5px 18px rgba(0,0,0,.3);font:600 11px/1.2 system-ui,sans-serif;opacity:0;transform:translateY(4px);transition:opacity .18s,transform .18s;pointer-events:none';
        (document.body || document.documentElement).appendChild(el);
      }
      const message = warnings.some(function (key) { return syncWarnings[key] === 'offline'; })
        ? 'Offline · account sync waiting' : 'Account sync delayed · retrying';
      if (el.textContent !== message) el.textContent = message;
      el.style.color = '#f0c36a';
      el.style.opacity = '1';
      el.style.transform = 'translateY(0)';
    } catch (_) {}
  }

  function readDirty() {
    try { const v = JSON.parse(localStorage.getItem(DIRTY_KEY) || '{}'); return v && typeof v === 'object' ? v : {}; }
    catch (_) { return {}; }
  }
  function writeDirty(value) {
    try { localStorage.setItem(DIRTY_KEY, JSON.stringify(value || {})); } catch (_) {}
  }
  function markDirty(dataType) {
    const dirty = readDirty();
    dirty[dataType] = { at: Date.now(), attempts: Number((dirty[dataType] && dirty[dataType].attempts) || 0) };
    writeDirty(dirty);
  }
  function clearDirty(dataType) {
    const dirty = readDirty();
    delete dirty[dataType];
    writeDirty(dirty);
  }

  // ── Reconcile state ───────────────────────────────────────────────────────
  // pulled[type]   — the initial pull+merge for this type has completed.
  // pulling[type]  — a pull is in flight; its promise, so callers can await it.
  // notify[type]   — the page's callback for "here is the reconciled document".
  const pulled = {};
  const pulling = {};
  const syncOutcome = {};
  const notify = {};
  const cloudVersion = {};
  const cloudSnapshot = {};
  const patchSupported = {};
  const ACK_KEY = 'devfit_sync_ack_v2';
  const pendingSave = {};
  const saveWorker = {};
  const debounceTimer = {};
  const retryTimer = {};
  const retryNotBefore = {};
  const saveWaiters = {};

  function clone(value) { return JSON.parse(JSON.stringify(value)); }
  // Only an exact, acknowledged snapshot can supply a conditional-read version.
  // A dirty/offline document is never treated as the server's copy. Store a hash,
  // not a second copy of the customer's history, to stay within device quotas.
  async function fingerprint(data) {
    if (!global.crypto || !global.crypto.subtle || typeof TextEncoder === 'undefined') return '';
    const bytes = new TextEncoder().encode(JSON.stringify(data));
    const digest = await global.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest)).map(function (n) { return n.toString(16).padStart(2, '0'); }).join('');
  }
  function rememberCloud(dataType, data, version, protocol) {
    const snapshot = clone(data);
    cloudSnapshot[dataType] = snapshot;
    cloudVersion[dataType] = version || '';
    patchSupported[dataType] = protocol === 2;
    const owner = getEmail();
    if (!owner || !LOCAL_KEY[dataType] || !version || protocol !== 2) return;
    fingerprint(snapshot).then(function (hash) {
      if (!hash || getEmail() !== owner || cloudSnapshot[dataType] !== snapshot) return;
      let ack = {}; try { ack = JSON.parse(localStorage.getItem(ACK_KEY) || '{}'); } catch (_) {}
      if (ack.email !== owner) ack = { email: owner, types: {} };
      if (!ack.types || typeof ack.types !== 'object') ack.types = {};
      ack.types[dataType] = { version: version, hash: hash };
      try { localStorage.setItem(ACK_KEY, JSON.stringify(ack)); } catch (_) {}
    }).catch(function () {});
  }
  async function seedAcknowledged(dataType) {
    if (cloudSnapshot[dataType] || readDirty()[dataType]) return;
    try {
      const ack = JSON.parse(localStorage.getItem(ACK_KEY) || '{}');
      const entry = ack.email === getEmail() && ack.types && ack.types[dataType];
      const local = readLocal(dataType);
      if (entry && local && entry.hash && entry.version && await fingerprint(local) === entry.hash) {
        rememberCloud(dataType, local, entry.version, 2);
      }
    } catch (_) {}
  }
  // Bounded field patches. Arrays use position only against an exact document
  // version; the DB rejects replay/conflicts before applying any operation.
  function changesBetween(before, after) {
    const changes = []; let supported = true;
    function walk(a, b, path) {
      if (!supported || a === b) return;
      if (path.length > 12 || path.some(function (s) {
        return s.length > 180 || s === '__proto__' || s === 'constructor' || s === 'prototype';
      })) { supported = false; return; }
      if (a && b && typeof a === 'object' && typeof b === 'object' && Array.isArray(a) === Array.isArray(b)) {
        if (Array.isArray(a)) {
          for (let i = 0; i < b.length; i++) walk(a[i], b[i], path.concat(String(i)));
          for (let i = a.length - 1; i >= b.length; i--) changes.push({ op: 'remove', path: path.concat(String(i)) });
        } else {
          Object.keys(a).forEach(function (k) {
            if (!Object.prototype.hasOwnProperty.call(b, k)) changes.push({ op: 'remove', path: path.concat(k) });
          });
          Object.keys(b).forEach(function (k) { walk(a[k], b[k], path.concat(k)); });
        }
      } else changes.push({ op: 'set', path: path, value: b });
      if (changes.length > 128) supported = false;
    }
    walk(before, after, []);
    if (changes.some(function (c) { return !c.path.length || c.path.length > 12 || c.path.some(function (s) {
      return s.length > 180 || ['__proto__', 'constructor', 'prototype'].indexOf(s) >= 0;
    }); })) supported = false;
    return supported ? changes : null;
  }

  // Effective local timestamp = most recent of last cloud sync and last local edit.
  function localTsFor(dataType) {
    const synced = parseInt(localStorage.getItem('devfit_cloud_ts_' + dataType) || '0', 10);
    const edited = parseInt(localStorage.getItem('devfit_local_ts_' + dataType) || '0', 10);
    return Math.max(synced || 0, edited || 0);
  }

  // Raw upload. Everything that decides WHETHER to upload lives in cloudSave.
  async function push(dataType, data) {
    setIndicator('syncing', dataType);
    try {
      let candidate = clone(data);
      for (let attempt = 0; attempt < 3; attempt++) {
        // Freeze what is actually sent. UI edits may mutate the original object
        // while this request is in flight; that newer edit needs its own ACK.
        candidate = clone(candidate);
        const changes = cloudSnapshot[dataType] ? changesBetween(cloudSnapshot[dataType], candidate) : null;
        if (changes && changes.length === 0) { setIndicator('ok', dataType); return true; }
        const encoded = changes && JSON.stringify(changes);
        const incremental = patchSupported[dataType] && cloudVersion[dataType] && encoded
          && encoded.length < 32768 && encoded.length < JSON.stringify(candidate).length * 0.6;
        const r = await apiCall(incremental ? 'patch' : 'set', {
          dataType: dataType,
          ...(incremental ? { changes: changes } : { data: candidate }),
          baseUpdatedAt: cloudVersion[dataType] || '',
          deviceId: localStorage.getItem('devfit_device_id') || 'unknown'
        });
        if (r && r.skip) { setIndicator('offline', dataType); return false; }
        if (r && r.conflict && r.row) {
          rememberCloud(dataType, r.row.data, r.row.updated_at, patchSupported[dataType] ? 2 : 1);
          const serverTs = new Date(r.row.updated_at).getTime();
          const serverWins = serverTs > localTsFor(dataType) + 3000;
          candidate = serverWins
            ? mergeDoc(dataType, r.row.data, candidate)
            : mergeDoc(dataType, candidate, r.row.data);
          cloudVersion[dataType] = r.row.updated_at || '';
          if (LOCAL_KEY[dataType]) writeLocal(dataType, candidate);
          if (typeof notify[dataType] === 'function') {
            try { notify[dataType](candidate); } catch (e) {}
          }
          continue;
        }
        if (r && r.conflict) {
          delete cloudSnapshot[dataType]; cloudVersion[dataType] = ''; continue;
        }
        if (!r || r.ok !== true) throw new Error('save was not acknowledged');
        rememberCloud(dataType, candidate, r.updated_at || cloudVersion[dataType], r.syncProtocol);
        if (LOCAL_KEY[dataType]) writeLocal(dataType, pendingSave[dataType]
          ? mergeDoc(dataType, pendingSave[dataType], candidate) : candidate);
        localStorage.setItem('devfit_cloud_ts_' + dataType, String(Date.now()));
        setIndicator('ok', dataType);
        return true;
      }
      throw new Error('save conflict did not converge');
    } catch (e) {
      if (e.retryAfter) retryNotBefore[dataType] = Date.now() + Number(e.retryAfter) * 1000;
      console.warn('[DevFit Cloud] save failed (' + dataType + '):', e.message || e);
      setIndicator('err', dataType);
      return false;
    }
  }

  /**
   * Pull the cloud copy, merge it with whatever is in localStorage right now,
   * write the result back locally, hand it to the page, and push it up.
   * Runs at most once concurrently per data type.
   */
  function reconcile(dataType) {
    if (pulling[dataType]) return pulling[dataType];
    const p = (async function () {
      syncOutcome[dataType] = false;
      const localTs = localTsFor(dataType);
      let merged = readLocal(dataType);
      try {
        await seedAcknowledged(dataType);
        const r = await apiCall('get', { dataType: dataType,
          ...(cloudSnapshot[dataType] && cloudVersion[dataType] ? { knownVersions: { [dataType]: cloudVersion[dataType] } } : {}) });
        if (r && r.skip) { setIndicator('offline', dataType); return merged; }
        const rows = (r && r.rows) || [];
        const row = rows.filter(function (x) { return x.data_type === dataType; })[0];

        if (row && row.notModified) {
          if (!cloudSnapshot[dataType]) throw new Error('conditional read missing verified cache');
          row.data = clone(cloudSnapshot[dataType]);
        }

        if (row && row.data) {
          rememberCloud(dataType, row.data, row.updated_at, r.syncProtocol);
          const cloudTs = new Date(row.updated_at).getTime();
          // The timestamp no longer decides who SURVIVES — only who wins a
          // straight conflict on the same field. Everything additive is unioned
          // either way, which is what stops a stale device erasing a good day.
          const cloudWins = cloudTs > localTs + 3000;
          merged = cloudWins
            ? mergeDoc(dataType, row.data, merged)
            : mergeDoc(dataType, merged, row.data);
          writeLocal(dataType, merged);
          localStorage.setItem('devfit_cloud_ts_' + dataType, String(cloudTs));
          if (typeof notify[dataType] === 'function') {
            try { notify[dataType](merged); } catch (e) {}
          }
        } else { cloudVersion[dataType] = ''; delete cloudSnapshot[dataType]; }
        syncOutcome[dataType] = true;
        if (!readDirty()[dataType]) setIndicator('ok', dataType);
      } catch (e) {
        console.warn('[DevFit Cloud] sync failed (' + dataType + '):', e.message || e);
        setIndicator('err', dataType);
      }
      return merged;
    })();

    pulling[dataType] = p;
    p.then(function () { pulled[dataType] = true; pulling[dataType] = null; },
           function () { pulled[dataType] = true; pulling[dataType] = null; });
    return p;
  }

  // ── Core save ─────────────────────────────────────────────────────────────
  /**
   * Save data to the cloud. Fire-and-forget — never blocks UI.
   *
   * The first save on a page waits for the pull, then uploads the MERGED
   * document rather than the caller's copy. That one rule is what stops a device
   * that has been closed for a week from deleting everything logged since.
   *
   * @param {'progress'|'nutrition'|'workouts'} dataType
   * @param {object} data
   */
  function resolveWaiters(dataType, value) {
    const list = saveWaiters[dataType] || [];
    saveWaiters[dataType] = [];
    list.forEach(function (done) { try { done(value); } catch (_) {} });
  }

  function scheduleRetry(dataType, retryAfterSeconds) {
    if (retryTimer[dataType]) return;
    const dirty = readDirty();
    const entry = dirty[dataType] || { at: Date.now(), attempts: 0 };
    entry.attempts = Math.min(10, Number(entry.attempts || 0) + 1);
    dirty[dataType] = entry;
    writeDirty(dirty);
    const backoff = Math.max(
      Number(retryAfterSeconds || 0) * 1000,
      Number(retryNotBefore[dataType] || 0) - Date.now(),
      Math.min(60000, 2000 * Math.pow(2, Math.min(entry.attempts - 1, 5)))
    );
    const delay = backoff + Math.floor(Math.random() * Math.min(1000, backoff * 0.2));
    retryTimer[dataType] = setTimeout(function () {
      retryTimer[dataType] = null;
      const latest = readLocal(dataType);
      if (latest || dataType === 'prefs') {
        pendingSave[dataType] = pendingSave[dataType]
          ? mergeDoc(dataType, pendingSave[dataType], latest)
          : latest;
        flushSave(dataType);
      }
    }, delay);
  }

  async function flushSave(dataType) {
    if (saveWorker[dataType]) return saveWorker[dataType];
    if (Number(retryNotBefore[dataType] || 0) > Date.now()) {
      scheduleRetry(dataType);
      resolveWaiters(dataType, false);
      return false;
    }
    if (debounceTimer[dataType]) { clearTimeout(debounceTimer[dataType]); debounceTimer[dataType] = null; }
    saveWorker[dataType] = (async function () {
      if (!getToken()) { setIndicator('offline', dataType); return false; }
      if (!pulled[dataType] && LOCAL_KEY[dataType]) await reconcile(dataType);
      if (LOCAL_KEY[dataType] && syncOutcome[dataType] !== true) {
        pulled[dataType] = false;
        scheduleRetry(dataType);
        return false;
      }
      let allSaved = true;
      while (pendingSave[dataType]) {
        let latest = pendingSave[dataType];
        pendingSave[dataType] = null;
        if (LOCAL_KEY[dataType]) latest = mergeDoc(dataType, latest, readLocal(dataType));
        const ok = await push(dataType, latest);
        if (!ok) {
          allSaved = false;
          pendingSave[dataType] = pendingSave[dataType]
            ? mergeDoc(dataType, pendingSave[dataType], latest) : latest;
          break;
        }
      }
      if (allSaved) {
        clearDirty(dataType);
        if (retryTimer[dataType]) { clearTimeout(retryTimer[dataType]); retryTimer[dataType] = null; }
        retryNotBefore[dataType] = 0;
      }
      else scheduleRetry(dataType);
      return allSaved;
    })();
    let result = false;
    try { result = await saveWorker[dataType]; }
    finally {
      saveWorker[dataType] = null;
      resolveWaiters(dataType, result);
      // An edit can arrive in the few milliseconds after the worker's final
      // loop check. Never leave that value stranded until another user input.
      if (getToken() && pendingSave[dataType] && !debounceTimer[dataType] && !retryTimer[dataType]) {
        debounceTimer[dataType] = setTimeout(function () {
          debounceTimer[dataType] = null;
          flushSave(dataType);
        }, SAVE_DEBOUNCE_MS);
      }
    }
    return result;
  }

  function cloudSave(dataType, data) {
    if (!ownsPage()) return Promise.resolve(false);
    // Guest logs are saved on the device by the page itself; nothing to queue.
    if (PAGE_OWNER === 'guest') return Promise.resolve(true);
    // Page initializers and preference backups call save even when unchanged.
    // An acknowledged no-op must not start a debounce, mark a fresh local edit,
    // or bias later conflict resolution toward a document nobody edited.
    if (cloudSnapshot[dataType] && !pendingSave[dataType] && !saveWorker[dataType]
        && !readDirty()[dataType] && JSON.stringify(data) === JSON.stringify(cloudSnapshot[dataType])) {
      return Promise.resolve(true);
    }
    // Record the local-modified time synchronously, BEFORE any async work — the
    // source of truth for "local has unsynced edits newer than the cloud copy",
    // so an edit is never clobbered even if the user navigates away mid-upload.
    try { localStorage.setItem('devfit_local_ts_' + dataType, String(Date.now())); } catch (_) {}
    markDirty(dataType);
    setIndicator('device', dataType);
    pendingSave[dataType] = data;
    if (debounceTimer[dataType]) clearTimeout(debounceTimer[dataType]);
    const promise = new Promise(function (resolve) {
      if (!saveWaiters[dataType]) saveWaiters[dataType] = [];
      saveWaiters[dataType].push(resolve);
    });
    debounceTimer[dataType] = setTimeout(function () {
      debounceTimer[dataType] = null;
      flushSave(dataType);
    }, SAVE_DEBOUNCE_MS);
    return promise;
  }

  // ── Startup sync (single data type) ───────────────────────────────────────
  /**
   * On page load: reconcile local and cloud for one data type. onNewData is
   * called with the merged document whenever the cloud had something to add.
   */
  async function cloudSync(dataType, localKey, onNewData) {
    if (localKey && !LOCAL_KEY[dataType]) LOCAL_KEY[dataType] = localKey;
    if (typeof onNewData === 'function') notify[dataType] = onNewData;
    if (!getToken()) return;
    setIndicator('syncing', dataType);
    const merged = await reconcile(dataType);
    // Local had edits the cloud has not seen (offline logging, or a first run) —
    // send the reconciled copy up so the other devices converge on it.
    if (merged && !acknowledgedNoChange(dataType, merged)) await cloudSave(dataType, merged);
  }

  function acknowledgedNoChange(dataType, data) {
    if (!cloudSnapshot[dataType] || readDirty()[dataType]) return false;
    // JSONB reorders object keys. Compare fields, not serialized key order, on
    // startup/export; keep this deep comparison off the keystroke hot path.
    const changes = changesBetween(cloudSnapshot[dataType], data);
    return changes && changes.length === 0;
  }

  // Read the account once and restore every durable document without writing
  // anything back. This is intentionally separate from forceSyncAll(): first-run
  // detection must be able to tell the difference between "the account is empty"
  // and "the account could not be checked". Treating a timeout as an empty
  // account is what made returning users see the setup wizard over saved data.
  async function restoreAccount() {
    if (!CLOUD_SYNC_ENABLED) return { ok: false, reason: 'Account storage is unavailable' };
    if (PAGE_OWNER === 'guest' && ownsPage()) return { ok: true, hasData: false, restored: 0 };
    if (!getToken()) return { ok: false, reason: 'Not signed in' };
    setIndicator('syncing');
    try {
      const r = await apiCall('get');
      if (!r || r.skip) {
        setIndicator('offline');
        return { ok: false, reason: 'Could not verify saved account data' };
      }
      const rows = r.rows || [];
      let restored = 0;
      Object.keys(LOCAL_KEY).forEach(function (dataType) {
        const row = rows.filter(function (x) { return x.data_type === dataType; })[0];
        if (!row || !row.data) return;
        const before = JSON.stringify(readLocal(dataType) || null);
        const cloudTs = new Date(row.updated_at).getTime();
        const localTs = localTsFor(dataType);
        const local = readLocal(dataType);
        rememberCloud(dataType, row.data, row.updated_at, r.syncProtocol);
        const cloudWins = cloudTs > localTs + 3000;
        const merged = cloudWins
          ? mergeDoc(dataType, row.data, local)
          : mergeDoc(dataType, local, row.data);
        writeLocal(dataType, merged);
        localStorage.setItem('devfit_cloud_ts_' + dataType, String(cloudTs));
        pulled[dataType] = true;
        syncOutcome[dataType] = true;
        if (JSON.stringify(merged) !== before) restored++;
        if (typeof notify[dataType] === 'function') {
          try { notify[dataType](merged); } catch (e) {}
        }
      });
      setIndicator('ok');
      return { ok: true, hasData: rows.some(function (row) {
        return Object.prototype.hasOwnProperty.call(LOCAL_KEY, row.data_type) && !!row.data;
      }), restored: restored };
    } catch (e) {
      console.warn('[DevFit Cloud] account restore failed:', e.message || e);
      setIndicator('err');
      return { ok: false, reason: 'Could not reach saved account data' };
    }
  }

  // ── Restore-on-load sync (all types, timestamp-safe) ─────────────────────
  /**
   * Reconcile every data type with the cloud. Non-destructive by construction:
   * both copies are merged, so this can only ever ADD records back.
   * Returns { ok, updated, reason? }.
   */
  async function forceSyncAll() {
    if (!CLOUD_SYNC_ENABLED) return { ok: false, reason: 'Cloud sync is off — your data is saved on this device', off: true };
    if (!getToken()) return { ok: false, reason: 'Not signed in' };
    setIndicator('syncing');
    try {
      const types = Object.keys(LOCAL_KEY);
      let updated = 0;
      for (const t of types) {
        const before = JSON.stringify(readLocal(t) || null);
        pulled[t] = false;                       // force a fresh look
        const merged = await reconcile(t);
        if (syncOutcome[t] !== true) return { ok: false, updated: updated, reason: 'Saved on device; account sync unavailable' };
        if (merged) {
          if (JSON.stringify(merged) !== before) updated++;
          if (!acknowledgedNoChange(t, merged) && !(await cloudSave(t, merged))) return { ok: false, updated: updated, reason: 'Latest edits are saved on device; account upload is pending' };
        }
      }
      setIndicator('ok');
      return { ok: true, updated: updated };
    } catch (e) {
      setIndicator('err');
      return { ok: false, reason: e.message || String(e) };
    }
  }

  // ── Push all local data to cloud (first-time setup / backup) ─────────────
  async function pushAllLocal() {
    for (const t of Object.keys(LOCAL_KEY)) {
      const local = readLocal(t);
      if (local) { try { await cloudSave(t, local); } catch (_) {} }
    }
  }

  // ── Preferences backup (iOS ITP / device-change durability) ───────────────
  // The big three data types already re-download from the cloud after Safari's
  // 7-day storage eviction. These small per-user keys (display name, goals, view
  // prefs) were device-only, so an eviction or a new device silently reset them.
  // We mirror them to the cloud under a 'prefs' row and restore any that are
  // missing locally — non-destructive, so a fresher local value always wins.
  const PREF_KEYS = [
    'devfit_displayName', 'devfit_greetingName', 'devfit_cardioGoalKm', 'devfit_cardioSessGoal',
    'devfit_trendRange', 'devfit_progSection', 'devfit_theme', 'devfit_shareFont', 'devfit_photo'
  ];

  async function backupPrefs() {
    if (!getToken()) return;
    const obj = {}; let any = false;
    PREF_KEYS.forEach(function (k) {
      let v = null; try { v = localStorage.getItem(k); } catch (e) {}
      if (v != null) { obj[k] = v; any = true; }
    });
    if (!any) return;
    try { await cloudSave('prefs', obj); } catch (e) {}
  }

  async function restorePrefs() {
    if (!getToken()) return;
    try {
      const r = await apiCall('get', { dataType: 'prefs' });
      if (!r || r.skip) return;
      const row = ((r && r.rows) || []).filter(function (x) { return x.data_type === 'prefs'; })[0];
      if (!row || !row.data) return;
      rememberCloud('prefs', row.data, row.updated_at, r.syncProtocol);
      let restoredGreeting=false, restoredPhoto=false;
      Object.keys(row.data).forEach(function (k) {
        if (PREF_KEYS.indexOf(k) < 0) return;
        try {
          const local = localStorage.getItem(k);
          if (local == null || (k === 'devfit_photo' && photoStamp(row.data[k]) > photoStamp(local))) {
            localStorage.setItem(k, row.data[k]);
            if(k==='devfit_greetingName')restoredGreeting=true;
            if(k==='devfit_photo')restoredPhoto=true;
          }
        } catch (e) {}
      });
      if(restoredGreeting)window.dispatchEvent(new Event('devfit:greeting-restored'));
      if(restoredPhoto)window.dispatchEvent(new Event('devfit:photo-restored'));
    } catch (e) {}
  }

  // On load: restore any missing prefs, then push the current set up. Also back up
  // whenever the app is hidden (tab switch / app backgrounded) so the latest values
  // are captured without touching every pref call site.
  function initPrefsSync() {
    if (!getToken()) return;
    restorePrefs().then(backupPrefs);
    try {
      document.addEventListener('visibilitychange', function () {
        if (document.hidden) backupPrefs();
      });
    } catch (e) {}
  }
  // Delay so the primary data sync goes first.
  setTimeout(initPrefsSync, 2500);

  // Durable retry queue: the document itself is already the latest local source
  // of truth, so only dirty metadata is persisted. Reopen/online events rebuild
  // pending uploads from those canonical documents instead of duplicating large
  // histories in localStorage.
  function resumeDirtySaves() {
    if (!getToken()) return;
    const dirty = readDirty();
    Object.keys(dirty).forEach(function (dataType) {
      if (dataType === 'prefs') { backupPrefs(); return; }
      const latest = readLocal(dataType);
      if (!latest) { clearDirty(dataType); return; }
      pendingSave[dataType] = pendingSave[dataType]
        ? mergeDoc(dataType, pendingSave[dataType], latest) : latest;
      if (!saveWorker[dataType] && !debounceTimer[dataType]) flushSave(dataType);
    });
  }
  try {
    global.addEventListener('online', resumeDirtySaves);
    global.addEventListener('storage', function (event) {
      Object.keys(LOCAL_KEY).forEach(function (type) {
        const key=LOCAL_KEY[type], owner=getEmail();
        if(event.key!==key && event.key!==key+'::'+owner) return;
        const latest=readLocal(type);
        if(latest && typeof notify[type]==='function') {
          try{notify[type](latest);}catch(e){}
        }
      });
    });
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) resumeDirtySaves();
      else Object.keys(pendingSave).forEach(function (t) { if (pendingSave[t]) flushSave(t); });
    });
  } catch (_) {}
  setTimeout(resumeDirtySaves, 3200);

  // ── Public API (unchanged surface) ────────────────────────────────────────
  global.DevFitDB = {
    cloudSave: cloudSave,
    cloudSync: cloudSync,
    restoreAccount: restoreAccount,
    forceSyncAll: forceSyncAll,
    pushAllLocal: pushAllLocal,
    setIndicator: setIndicator,
    backupPrefs: backupPrefs,
    restorePrefs: restorePrefs,
    enabled: CLOUD_SYNC_ENABLED,
    // Exposed so the training page can reuse the exact identity rules the merge
    // uses when it repairs id-orphaned rows locally.
    _merge: mergeDoc
  };

})(window);
