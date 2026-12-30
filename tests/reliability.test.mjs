import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import vm from 'node:vm';
import {domainHandler,sessionClaims} from './session-fixture.mjs';

const ROOT = new URL('../', import.meta.url);
const CLIENT_ID = '94871311791-ql8k9lo0q9e1uq3ri98ghnfr1m187chh.apps.googleusercontent.com';

function b64(value) {
  if(value && value.email && !value.iss) value=sessionClaims(value);
  return Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)).toString('base64url');
}

function adminCookie(secret = 'test-secret') {
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({ kind: 'devfit_admin', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 });
  const signature = crypto.createHmac('sha256', secret).update(header + '.' + payload).digest().toString('base64url');
  return 'devfit_admin_session=' + header + '.' + payload + '.' + signature;
}

test('Google ID tokens require a valid signature, audience and lifetime', async () => {
  const pair = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = pair.publicKey.export({ format: 'jwk' });
  jwk.kid = 'test-key';
  jwk.alg = 'RS256';
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ keys: [jwk] }),
    headers: { get: () => 'public, max-age=3600' }
  });
  const { identityFromGoogleIdToken } = await import(new URL('../api/_lib.js?google-test', import.meta.url));
  const now = Math.floor(Date.now() / 1000);
  const make = (overrides = {}) => {
    const h = b64({ alg: 'RS256', typ: 'JWT', kid: 'test-key' });
    const p = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '123', email: 'Person@Gmail.com', email_verified: true, name: 'Person', iat: now, exp: now + 300, ...overrides });
    return h + '.' + p + '.' + crypto.sign('RSA-SHA256', Buffer.from(h + '.' + p), pair.privateKey).toString('base64url');
  };
  assert.deepEqual(await identityFromGoogleIdToken(make()), { email: 'person@gmail.com', name: 'Person', subject: '123' });
  assert.equal(await identityFromGoogleIdToken(make({ aud: 'wrong-client' })), null);
  assert.equal(await identityFromGoogleIdToken(make({ exp: now - 300 })), null);
  const valid = make().split('.');
  const changedClaims = b64({ iss: 'https://accounts.google.com', aud: CLIENT_ID, sub: '123', email: 'attacker@gmail.com', email_verified: true, iat: now, exp: now + 300 });
  assert.equal(await identityFromGoogleIdToken(valid[0] + '.' + changedClaims + '.' + valid[2]), null);
});

test('DevFit sessions have finite expiry and expired tokens are never accepted', async () => {
  process.env.DEVFIT_JWT_SECRET = 'persistent-session-test-secret';
  const { signToken, verifyToken } = await import(new URL('../api/_lib.js?persistent-session-test', import.meta.url));
  const persistent = signToken({ email: 'person@gmail.com', tier: 'free' });
  const persistentPayload = verifyToken(persistent);
  assert.equal(persistentPayload.email, 'person@gmail.com');
  assert.equal(persistentPayload.exp-persistentPayload.iat, 30*24*60*60);

  // A correctly signed legacy session that crossed its former seven-day expiry
  // remains acceptable once, allowing /api/verify to rotate it transparently.
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const oldPayload = b64({ email: 'person@gmail.com', exp: Math.floor(Date.now() / 1000) - 3600 });
  const signature = crypto.createHmac('sha256', 'persistent-session-test-secret').update(header + '.' + oldPayload).digest().toString('base64url');
  assert.equal(verifyToken(header + '.' + oldPayload + '.' + signature), null);
});

test('workout merge keeps sessions recorded independently on two devices', () => {
  const code = fs.readFileSync(new URL('../devfit-db.js', import.meta.url), 'utf8');
  assert.match(code, /latest = mergeDoc\(dataType, latest, readLocal\(dataType\)\)/,
    'a stale/quota-limited localStorage copy must not replace the newest in-memory edit');
  const progressModel = fs.readFileSync(new URL('../progress-model.js', import.meta.url), 'utf8');
  const storage = new Map();
  const localStorage = { getItem: (k) => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) };
  const context = { localStorage, fetch: async () => ({ status: 501, ok: false }), console, setTimeout: () => 0, clearTimeout: () => {}, document: { readyState: 'complete', getElementById: () => null, querySelector: () => null, addEventListener: () => {} }, Map, Date, JSON, Object, Array, Number, String, Math };
  context.window = context;
  vm.runInNewContext(progressModel, context);
  vm.runInNewContext(code, context);
  const a = { sessions: [{ date: '2026-08-01', workoutId: 'legs', logs: [{ name: 'Hamstring Curl', sets: [{ weight: 30, reps: 12 }] }] }] };
  const b = { sessions: [{ date: '2026-08-08', workoutId: 'legs', logs: [{ name: 'Hamstring Curl', sets: [{ weight: 35, reps: 10 }] }] }] };
  const merged = context.DevFitDB._merge('workouts', a, b);
  assert.equal(merged.sessions.length, 2);
  assert.deepEqual(Array.from(merged.sessions, (s) => s.date), ['2026-08-01', '2026-08-08']);

  const progressA = { programStart: '2026-08-03', bw: [[70, '', '', '', '', '', '']], steps: [[]], sleep: [[]], weeklyCheckin: [{}] };
  const progressB = { programStart: '2026-08-03', bw: [['', 69.8, '', '', '', '', '']], steps: [[]], sleep: [[]], weeklyCheckin: [{}] };
  const progress = context.DevFitDB._merge('progress', progressA, progressB);
  assert.equal(progress.bw[0][0], 70);
  assert.equal(progress.bw[0][1], 69.8);
});

test('account restore distinguishes saved data from an unavailable account check', async () => {
  const code = fs.readFileSync(new URL('../devfit-db.js', import.meta.url), 'utf8');
  const createContext = (fetchImpl) => {
    const storage = new Map([['devfit_token', 'signed-session'],['devfit_user',JSON.stringify({email:'fixture@example.test'})]]);
    const localStorage = { getItem: (k) => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) };
    const context = { localStorage, fetch: fetchImpl, console, setTimeout: () => 0, clearTimeout: () => {}, document: { addEventListener: () => {} }, Map, Date, JSON, Object, Array, Number, String, Math };
    context.DevFitAuth={getDataOwner:()=> 'fixture@example.test',getSyncToken:()=>localStorage.getItem('devfit_token')};
    context.window = context;
    vm.runInNewContext(code, context);
    return { context, storage };
  };

  const saved = createContext(async () => ({
    status: 200,
    ok: true,
    json: async () => ({ rows: [{ data_type: 'progress', updated_at: '2026-08-18T04:00:00.000Z', data: { startWeight: 70, bw: [[70, '', '', '', '', '', '']] } }] })
  }));
  const restored = await saved.context.DevFitDB.restoreAccount();
  assert.equal(restored.ok, true);
  assert.equal(restored.hasData, true);
  assert.equal(JSON.parse(saved.storage.get('progressLog2')).startWeight, 70);

  const unavailable = createContext(async () => ({ status: 503, ok: false, json: async () => ({}) }));
  const failed = await unavailable.context.DevFitDB.restoreAccount();
  assert.equal(failed.ok, false);
  assert.equal(unavailable.storage.has('progressLog2'), false);
});

test('first-run UI never treats a timeout or account error as an empty account', () => {
  const html = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  assert.match(html, /id="restore-overlay"/);
  assert.match(html, /result && result\.ok && !result\.hasData && !done/);
  assert.match(html, /result && result\.ok && !result\.hasData && done/);
  assert.doesNotMatch(html, /setTimeout\([^\n]*showOnboardingOverlay/);
  assert.doesNotMatch(html, /catch\([^\n]*showOnboardingOverlay/);
});

test('a new program cannot be re-anchored onto an older overlapping program', () => {
  const code = fs.readFileSync(new URL('../progress-model.js', import.meta.url), 'utf8');
  const context = { console, Date, JSON, Object, Array, Number, String, Math, Map, crypto: { randomUUID: () => 'new-program-id' } };
  context.window=context;
  vm.runInNewContext(code,context);
  const oldDoc={programStart:'2026-06-29',programDuration:'12',goalType:'gain',bw:Array.from({length:7},()=>Array(7).fill('')),steps:Array.from({length:7},()=>Array(7).fill('')),sleep:Array.from({length:7},()=>Array(7).fill('')),weeklyCheckin:Array.from({length:7},()=>({}))};
  oldDoc.bw[6][0]=70.6;
  const local=context.DevFitProgress.ensureDocument(structuredClone(oldDoc));
  const next=context.DevFitProgress.startProgram(local,{start:'2026-08-13',duration:12,startWeight:'70.7',goal:'75',goalType:'gain'});
  next.bw[0][1]='70.5';
  context.DevFitProgress.captureActive(next);
  const merged=context.DevFitProgress.mergeDocuments(next,oldDoc);
  assert.equal(merged.programStart,'2026-08-10');
  assert.equal(merged.activeProgramId,'new-program-id');
  assert.equal(merged.programs.length,2);
  assert.equal(merged.bw[0][0],'70.7');
  assert.equal(merged.bw[0][1],'70.5');
  assert.equal(merged.programs.some(p=>p.start==='2026-06-29'&&p.bw[6][0]===70.6),true);
});

test('progress UI provisions weeks automatically and uses validated daily number inputs', () => {
  const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/weeks in this plan/);
  assert.match(html,/Start a new cycle/);
  assert.doesNotMatch(html,/function addWeek\(|function removeWeek\(|>\+ Add<|>− Remove</);
  const edit=html.slice(html.indexOf("dailyDialog.addEventListener('input'"),html.indexOf("dailyDialog.addEventListener('close'"));
  assert.match(edit,/!input\.validity\.valid\|\|input\.validity\.badInput\)return/);
  assert.match(edit,/appData\.activeProgramId!==programId\|\|DevFitDaily\.localDay\(weekDayDate\(week,day\)\)!==date/);
  assert.match(edit,/DevFitDaily\.entry\(input\.value,DevFitDaily\.limits\[key\]\)[\s\S]*setDay\(key,week,day,/);
  assert.match(html,/<tbody id="daily-rows">/);
  assert.doesNotMatch(html,/id="(bw|steps|sleep)-grid"/);
});

test('training plan reorders workout days and exercises without rebuilding their records', () => {
  const html=fs.readFileSync(new URL('../workouts.html',import.meta.url),'utf8').replace(/\r\n/g,'\n');
  const helper=html.match(/function orderItemsByIds\(items,ids\)\{[\s\S]*?\n\}(?=\n\nlet activePlanReorder)/);
  assert.ok(helper,'reorder helper should remain independently testable');
  const context={Map,String,Array};
  vm.runInNewContext(helper[0],context);
  const a={id:'day-a',exercises:[{id:'press'}]}, b={id:'day-b',exercises:[{id:'row'}]}, c={id:'day-c',exercises:[{id:'curl'}]};
  const days=context.orderItemsByIds([a,b,c],['day-c','day-a','day-b']);
  assert.deepEqual(Array.from(days,d=>d.id),['day-c','day-a','day-b']);
  assert.equal(days[0],c);
  assert.equal(days[1].exercises[0].id,'press');
  const exercises=context.orderItemsByIds([{id:'squat',sets:[1]},{id:'hinge',sets:[2]}],['hinge','squat']);
  assert.deepEqual(Array.from(exercises,e=>e.id),['hinge','squat']);
  assert.equal(exercises[0].sets[0],2);
  assert.match(html,/data-reorder-kind="workout"/);
  assert.match(html,/data-reorder-kind="exercise"/);
  assert.match(html,/touch-action:none/);
  assert.match(html,/pointercancel/);
  assert.match(html,/plan-drag-floating/);
  assert.match(html,/window\.addEventListener\('pointermove',movePlanReorder,\{passive:false\}\)/);
  assert.match(html,/state\.item\.style\.top=\(e\.clientY-state\.offsetY\)/);
  assert.match(html,/reorder-placeholder/);
  assert.match(html,/ArrowUp/);
  assert.match(html,/Workout order saved/);
  assert.match(html,/Exercise order saved/);
});

test('weekly score uses measured signals, equal shares and published ranges', () => {
  const code=fs.readFileSync(new URL('../scoring.js',import.meta.url),'utf8');
  const store={};
  const week=(...v)=>v.concat(Array(7-v.length).fill(''));
  const context={console,Number,Object,Array,Math,Date,JSON,Set,localStorage:{getItem:k=>store[k]?JSON.stringify(store[k]):null},
    appData:{goal:'65',goalType:'loss',targetSteps:'7000',programStart:'2026-07-06',bw:[[70,70.2,70.3,70.6,70.7,70.8,70.8],week(69.7,69.6)],
      steps:[week(7000),week(7000)],sleep:[week(7),week(7)],weeklyCheckin:[{},{}]},freshCheckin:()=>({})};
  vm.runInNewContext(code,context);
  const score=w=>context.calcTrueScore(w);
  assert.match(score(0).scores.bw.status,/Baseline set: 70\.6 kg median \(7 logs\)/);
  assert.match(score(0).scores.bw.status,/Week 2 will show progress/);
  // One or two entries never become a score.
  assert.equal(score(1).scores.bw.val,null);
  assert.equal(score(1).scores.sleep.val,null);
  assert.equal(score(1).overall,null);
  const a=context.appData;
  a.bw=[week(70,70.1,69.9),week(69.7,69.6,69.5)];
  a.sleep[1]=week(7,8,6,9); a.steps[1]=week(7000,3000,9000);
  assert.equal(score(1).scores.bw.val,100);
  assert.equal(score(1).scores.sleep.val,75);
  assert.equal(score(1).scores.steps.val,67);
  assert.equal(score(1).coverage,60);
  assert.equal(score(1).overall,Math.round((100+75+67)/3));
  // Wrong direction earns nothing; too fast earns less than on pace.
  a.bw[1]=week(70.5,70.6,70.5); assert.equal(score(1).scores.bw.val,0);
  a.bw[1]=week(68,68.1,68); assert.ok(score(1).scores.bw.val<50);
  // Training: WHO asks for strength work on two days.
  store.devfitTrainingV1={sessions:[{date:'2026-07-13',logs:[{sets:[{reps:8,weight:40}]}]}]};
  assert.equal(score(1).scores.training.val,50);
  store.devfitTrainingV1.sessions.push({date:'2026-07-15',logs:[{sets:[{reps:8}]}]});
  assert.equal(score(1).scores.training.val,100);
  // A step goal raised later does not re-judge an earlier week.
  a.targetSteps='12000'; a.weeklyCheckin[1].stepGoal=7000;
  assert.equal(score(1).scores.steps.val,67);
});

test('new food targets never re-judge earlier days', () => {
  const run=file=>fs.readFileSync(new URL('../'+file,import.meta.url),'utf8');
  const nutrition={targets:{cal:2000,p:'',c:'',f:''},days:{}};
  for(const d of ['13','14','15']) nutrition.days['2026-07-'+d]={meals:[{items:[{cal:1500},{cal:500}]}]};
  const context={console,Number,Object,Array,Math,Date,JSON,Set,Intl,String,localStorage:{getItem:k=>k==='devfitNutritionV2'?JSON.stringify(nutrition):null},
    appData:{programStart:'2026-07-13',bw:[],steps:[],sleep:[],weeklyCheckin:[]}};
  vm.runInNewContext(run('scoring.js')+run('daily-view.js'),context);
  assert.equal(context.calcTrueScore(0).scores.diet.val,100);
  context.DevFitDaily.noteTargets(nutrition,{cal:2600,p:'',c:'',f:''},'2026-07-20');
  assert.equal(nutrition.targets.cal,2600);
  assert.equal(context.calcTrueScore(0).scores.diet.val,100);
});

test('goals flow asks before changing the plan and score sources are visible', () => {
  const html=fs.readFileSync(new URL('../index.html',import.meta.url),'utf8');
  assert.match(html,/Apply to current plan/); assert.match(html,/Start a new cycle/);
  assert.match(html,/There is no single worldwide fitness score/);
  // Pro accounts wait on a neutral placeholder, never on the free screen.
  assert.match(html,/progress-intro'\)\.hidden=destination!=='progress'\|\|isPro\(\)/);
});

test('data API rejects a stale whole-document write with the current row', async () => {
  process.env.DEVFIT_JWT_SECRET = 'test-secret';
  process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
  const current = { data_type: 'workouts', data: { sessions: [{ date: '2026-08-08' }] }, updated_at: '2026-08-14T01:00:00.000Z' };
  globalThis.fetch = async (url) => {
    if (String(url).includes('/rpc/save_devfit_data_atomic')) return { ok: true, json: async () => ({ status: 'conflict', row: current }) };
    throw new Error('A stale write must only reach the atomic RPC');
  };
const handler = domainHandler((await import(new URL('../api/data.js?conflict-test', import.meta.url))).default);
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({ email: 'person@gmail.com', exp: Math.floor(Date.now() / 1000) + 300 });
  const signature = crypto.createHmac('sha256', 'test-secret').update(header + '.' + payload).digest().toString('base64url');
  const req = { method: 'POST', body: { token: header + '.' + payload + '.' + signature, op: 'set', dataType: 'workouts', data: { sessions: [] }, baseUpdatedAt: '2026-08-13T01:00:00.000Z' } };
  let status = 0, body;
  const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; } };
  await handler(req, res);
  assert.equal(status, 409);
  assert.equal(body.error, 'conflict');
  assert.deepEqual(body.row, current);
});

test('data API does not grow history for unchanged data and archives one previous state per update', async () => {
  process.env.DEVFIT_JWT_SECRET = 'test-secret';
  process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
  const oldData = { sessions: [{ date: '2026-08-08', logs: [] }] };
  const current = { data_type: 'workouts', data: oldData, updated_at: '2026-08-14T01:00:00.000Z' };
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({ email: 'person@gmail.com' });
  const signature = crypto.createHmac('sha256', 'test-secret').update(header + '.' + payload).digest().toString('base64url');
  const token = header + '.' + payload + '.' + signature;
const handler = domainHandler((await import(new URL('../api/data.js?history-growth-test', import.meta.url))).default);
  const run = async (data) => {
    let status = 0, responseBody;
    const rpcBodies = [];
    globalThis.fetch = async (url, options = {}) => {
      const target = String(url);
      const method = options.method || 'GET';
      if (target.includes('/rpc/save_devfit_data_atomic') && method === 'POST') {
        const request = JSON.parse(options.body); rpcBodies.push(request);
        const unchanged = JSON.stringify(request.p_data) === JSON.stringify(oldData);
        return { ok: true, json: async () => unchanged
          ? ({ status: 'ok', unchanged: true, updated_at: current.updated_at })
          : ({ status: 'ok', updated_at: '2026-08-18T01:00:00.000Z' }) };
      }
      throw new Error('unexpected request ' + method + ' ' + target);
    };
    const req = { method: 'POST', headers: { 'x-forwarded-for': '127.0.0.1' }, body: { token, op: 'set', dataType: 'workouts', data, baseUpdatedAt: current.updated_at } };
    const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { responseBody = value; } };
    await handler(req, res);
    return { status, responseBody, rpcBodies };
  };

  const unchanged = await run(structuredClone(oldData));
  assert.equal(unchanged.status, 200);
  assert.equal(unchanged.responseBody.unchanged, true);
  assert.equal(unchanged.rpcBodies.length, 1);

  const changed = await run({ sessions: [...oldData.sessions, { date: '2026-08-15', logs: [] }] });
  assert.equal(changed.status, 200);
  assert.equal(changed.rpcBodies.length, 1);
  assert.equal(changed.rpcBodies[0].p_base_updated_at, current.updated_at);
});

test('data API rejects oversized account documents before any data mutation', async () => {
  process.env.DEVFIT_JWT_SECRET = 'test-secret';
  process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
  let dataStoreTouched = false;
  globalThis.fetch = async (url) => {
    if (String(url).includes('/rest/v1/devfit_subscribers?')) return { ok: true, json: async () => [{ email: 'person@gmail.com', approved: true }] };
    dataStoreTouched = true;
    throw new Error('oversized data must be rejected before storage calls');
  };
const handler = domainHandler((await import(new URL('../api/data.js?size-limit-test', import.meta.url))).default);
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({ email: 'person@gmail.com' });
  const signature = crypto.createHmac('sha256', 'test-secret').update(header + '.' + payload).digest().toString('base64url');
  const req = { method: 'POST', body: { token: header + '.' + payload + '.' + signature, op: 'set', dataType: 'prefs', data: { oversized: 'x'.repeat(70 * 1024) } } };
  let status = 0, body;
  const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; } };
  await handler(req, res);
  assert.equal(status, 413);
  assert.equal(body.error, 'data_too_large');
  assert.equal(dataStoreTouched, false);
});

test('one thousand rapid inputs collapse into one durable cloud write', async () => {
  const code = fs.readFileSync(new URL('../devfit-db.js', import.meta.url), 'utf8');
  const storage = new Map([
    ['devfit_token', 'signed-test-token'],
    ['devfit_user', JSON.stringify({ email: 'load@example.com' })]
  ]);
  const localStorage = {
    getItem: (k) => storage.has(k) ? storage.get(k) : null,
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k)
  };
  let setCalls = 0;
  const fetch = async (_url, options) => {
    const body = JSON.parse(options.body);
    if (body.op === 'get') return { status: 200, ok: true, json: async () => ({ rows: [] }) };
    setCalls++;
    return { status: 200, ok: true, json: async () => ({ ok: true, updated_at: '2026-09-16T12:00:00.000Z' }) };
  };
  const nodes = new Map();
  const document = {
    hidden: false,
    getElementById: (id) => nodes.get(id) || null,
    createElement: () => ({ id: '', style: {}, setAttribute() {}, parentNode: null }),
    body: { appendChild(el) { nodes.set(el.id, el); el.parentNode = this; } },
    documentElement: { appendChild(el) { nodes.set(el.id, el); } },
    addEventListener() {}
  };
  const context = { console, localStorage, fetch, document, setTimeout, clearTimeout, Date, JSON, Object, Array, Map, Math, Number, String, Promise };
  context.DevFitAuth={getDataOwner:()=> 'load@example.com',getSyncToken:()=>localStorage.getItem('devfit_token')};
  context.window = context;
  context.addEventListener = () => {};
  vm.runInNewContext(code, context);
  let finalPromise;
  for (let i = 0; i < 1000; i++) {
    const value = { sessions: [{ id: 's1', date: '2026-09-16', workoutId: 'w1', logs: [{ exId: 'e1', sets: [{ reps: i }] }] }] };
    localStorage.setItem('devfitTrainingV1', JSON.stringify(value));
    finalPromise = context.DevFitDB.cloudSave('workouts', value);
  }
  assert.equal(await finalPromise, true);
  assert.equal(setCalls, 1);
  assert.deepEqual(JSON.parse(localStorage.getItem('devfit_sync_dirty')), {});
});

test('security contracts stay closed and shared networks use account-first limits', () => {
  const allApi = fs.readdirSync(new URL('../api/', import.meta.url))
    .filter((name) => name.endsWith('.js'))
    .map((name) => fs.readFileSync(new URL('../api/' + name, import.meta.url), 'utf8')).join('\n');
  assert.doesNotMatch(allApi, /Access-Control-Allow-Origin[^\n]*\*/i);
  assert.doesNotMatch(allApi, /SUPABASE_SERVICE_KEY\s*[:=]\s*['"][^'"]+['"]/);
  const session = fs.readFileSync(new URL('../api/session.js', import.meta.url), 'utf8');
  assert.match(session, /session_ip:[\s\S]*3000, 15 \* 60/);
  assert.match(session, /session_account:[\s\S]*20, 15 \* 60/);
  const db = fs.readFileSync(new URL('../devfit-db.js', import.meta.url), 'utf8');
  assert.match(db, /SAVE_DEBOUNCE_MS = 850/);
  assert.match(db, /devfit_sync_dirty/);
  assert.match(db, /Offline · account sync waiting/);
});

test('owner backup API only exposes fixed tables in bounded non-cacheable pages', async () => {
  process.env.DEVFIT_JWT_SECRET = 'test-secret';
  process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
  process.env.DEVFIT_ADMIN_PASSWORD = 'owner-test-password';
  let selectedUrl = '';
  globalThis.fetch = async (url) => {
    selectedUrl = String(url);
    return { ok: true, json: async () => [{ email: 'person@gmail.com', data_type: 'progress', data: { startWeight: 70 } }] };
  };
  const { default: handler } = await import(new URL('../api/admin.js?backup-page-test', import.meta.url));
  const run = async (table) => {
    let status = 0, body;
    const headers = {};
    const req = { method: 'POST', headers: { host: 'devfit.test', origin: 'https://devfit.test', cookie: adminCookie() }, body: { action: 'backupPage', table, offset: 0 } };
    const res = { setHeader(name, value) { headers[name] = value; }, status(value) { status = value; return this; }, json(value) { body = value; } };
    await handler(req, res);
    return { status, body, headers };
  };
  const valid = await run('devfit_data');
  assert.equal(valid.status, 200);
  assert.equal(valid.body.rows.length, 1);
  assert.match(valid.headers['Cache-Control'], /no-store/);
  assert.match(selectedUrl, /\/rest\/v1\/devfit_data\?/);
  assert.match(selectedUrl, /limit=50/);

  selectedUrl = '';
  const invalid = await run('private_secrets');
  assert.equal(invalid.status, 400);
  assert.equal(invalid.body.error, 'bad_backup_table');
  assert.equal(selectedUrl, '');
});

test('admin password becomes an HttpOnly session and untrusted device text is escaped', async () => {
  process.env.DEVFIT_JWT_SECRET = 'admin-session-secret';
  const lib = await import(new URL('../api/_lib.js?admin-session-test', import.meta.url));
  const token = lib.signAdminSession();
  assert.equal(lib.verifyAdminSession(token).kind, 'devfit_admin');
  assert.equal(lib.verifyAdminSession(lib.signToken({ kind: 'devfit_admin' })), null, 'non-expiring customer-style tokens cannot become admin sessions');

  const html = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /var\s+pw\s*=/);
  assert.doesNotMatch(html, /Object\.assign\(\{\s*password:/);
  assert.match(html, /call\('login',\{password:password\}\)/);
  assert.match(html, /safeText\(\(d\.user_agent\|\|''\)\.slice\(0,90\)\)/);
});

test('database hardening uses private atomic RPCs and bounded recovery history', () => {
  const migration = fs.readFileSync(new URL('../supabase/migrations/20260830191740_harden_rate_limits_and_history.sql', import.meta.url), 'utf8');
  assert.match(migration, /create or replace function public\.consume_devfit_rate_limit/);
  assert.match(migration, /on conflict \(id\) do update/);
  assert.match(migration, /create or replace function public\.archive_devfit_data_version/);
  assert.match(migration, /offset 8/);
  assert.match(migration, /revoke all on function public\.archive_devfit_data_version[\s\S]*from anon/);
  assert.match(migration, /grant execute on function public\.record_devfit_error[\s\S]*to service_role/);

  const atomic = fs.readFileSync(new URL('../supabase/migrations/20260916205450_atomic_data_sync_and_rls_hardening.sql', import.meta.url), 'utf8');
  assert.match(atomic, /create or replace function public\.save_devfit_data_atomic/);
  assert.match(atomic, /perform public\.archive_devfit_data_version/);
  assert.match(atomic, /for update/);
  assert.match(atomic, /create policy devfit_deny_browser_access/);
  assert.match(atomic, /create table if not exists public\.devfit_records/);

  const dataApi = fs.readFileSync(new URL('../api/data.js', import.meta.url), 'utf8');
  assert.match(dataApi, /sbRpc\(op === 'patch' \? 'patch_devfit_data_atomic' : 'save_devfit_data_atomic'/);
});

test('release infrastructure enforces security headers and monitors production health', () => {
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  const globalHeaders = vercel.headers.find((entry) => entry.source === '/(.*)').headers;
  assert.ok(globalHeaders.some((header) => header.key === 'Content-Security-Policy'));
  assert.ok(!globalHeaders.some((header) => header.key === 'Content-Security-Policy-Report-Only'));
  const csp = globalHeaders.find((header) => header.key === 'Content-Security-Policy').value;
  assert.doesNotMatch(csp, /'unsafe-eval'/);
  assert.match(csp, /style-src[^;]*accounts\.google\.com/);
  const worker = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');
  for (const host of ['cdnjs.cloudflare.com', 'cdn.jsdelivr.net', 'unpkg.com', 'fonts.googleapis.com', 'fonts.gstatic.com']) {
    const escaped = host.replaceAll('.', '\\.');
    assert.match(worker, new RegExp(escaped));
    assert.match(csp, new RegExp('connect-src[^;]*' + escaped));
  }
  const workflow = fs.readFileSync(new URL('../.github/workflows/devfit-ci.yml', import.meta.url), 'utf8');
  assert.match(workflow, /node --test tests\/\*\.test\.mjs/);
  assert.match(workflow, /\/api\/health/);
  const health = fs.readFileSync(new URL('../api/health.js', import.meta.url), 'utf8');
  assert.match(health, /database: 'unavailable'/);
  assert.match(health, /s-maxage=15/);
});

test('owner backup encryption round-trips and detects tampering', async () => {
  const html = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  const helper = html.match(/var BACKUP_TABLES=[\s\S]*?(?=async function fetchBackupTable)/);
  assert.ok(helper, 'backup crypto helper should remain independently testable');
  const context = { crypto: crypto.webcrypto, TextEncoder, TextDecoder, Uint8Array, JSON, Object, Array, String, btoa, atob };
  vm.runInNewContext(helper[0], context);
  const tables = {};
  Array.from(context.BACKUP_TABLES).forEach((table) => { tables[table] = []; });
  tables.devfit_data.push({ email: 'person@gmail.com', data_type: 'progress', data: { startWeight: 70 } });
  const payload = { format: 'devfit-owner-backup-payload', version: 1, createdAt: '2026-08-18T00:00:00.000Z', tables };
  const encrypted = await context.encryptBackup(payload, 'correct horse battery staple');
  assert.equal(encrypted.format, 'devfit-owner-backup');
  assert.doesNotMatch(JSON.stringify(encrypted), /person@gmail\.com|startWeight/);
  const restored = await context.decryptBackup(encrypted, 'correct horse battery staple');
  assert.equal(restored.tables.devfit_data[0].data.startWeight, 70);
  const tampered = structuredClone(encrypted);
  tampered.cipher.data = tampered.cipher.data.slice(0, -2) + 'AA';
  await assert.rejects(() => context.decryptBackup(tampered, 'correct horse battery staple'));
});

test('permanent account deletion requires exact confirmation and verifies zero rows remain', async () => {
  process.env.DEVFIT_JWT_SECRET = 'test-secret';
  process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
  process.env.DEVFIT_ADMIN_PASSWORD = 'owner-test-password';
  const { default: handler } = await import(new URL('../api/admin.js?account-deletion-test', import.meta.url));
  const run = async (extra) => {
    let status = 0, body;
    const req = { method: 'POST', headers: { host: 'devfit.test', origin: 'https://devfit.test', cookie: adminCookie(), 'x-forwarded-for': '127.0.0.1' }, body: { action: 'deleteAccount', email: 'person@gmail.com', ...extra } };
    const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; } };
    await handler(req, res);
    return { status, body };
  };

  let rpcCalls = 0;
  globalThis.fetch = async () => { throw new Error('mismatched confirmation must not reach storage'); };
  const mismatch = await run({ confirmEmail: 'other@gmail.com', confirmation: 'DELETE DEVFIT ACCOUNT' });
  assert.equal(mismatch.status, 400);
  assert.equal(mismatch.body.error, 'deletion_confirmation_mismatch');

  globalThis.fetch = async (url, options = {}) => {
    const target = String(url), method = options.method || 'GET';
    if (target.includes('/rest/v1/rpc/consume_devfit_rate_limit') && method === 'POST') return { ok: true, json: async () => ({ allowed: true, retry_after: 86400, current_hits: 1 }) };
    if (target.includes('/rest/v1/rpc/delete_devfit_account') && method === 'POST') {
      rpcCalls++;
      return { ok: true, json: async () => ({ email: 'person@gmail.com', subscribers: 1, currentData: 3, recoveryVersions: 5, devices: 2, payments: 1, supportRequests: 1 }) };
    }
    if (/\/rest\/v1\/devfit_(subscribers|data|data_versions|logins|records|payments|support_requests|security_events|security_blocks|student_requests)\?/.test(target) && method === 'GET') return { ok: true, json: async () => [] };
    throw new Error('unexpected request ' + method + ' ' + target);
  };
  const deleted = await run({ confirmEmail: 'person@gmail.com', confirmation: 'DELETE DEVFIT ACCOUNT' });
  assert.equal(deleted.status, 200);
  assert.equal(deleted.body.ok, true);
  assert.equal(rpcCalls, 1);
  assert.deepEqual(deleted.body.remaining, { subscribers: 0, currentData: 0, recoveryVersions: 0, devices: 0, records: 0, payments: 0, supportRequests: 0, securityEvents: 0, securityBlocks: 0,studentRequests:0 });

  const migration = fs.readFileSync(new URL('../supabase/migrations/20260817163640_atomic_account_deletion.sql', import.meta.url), 'utf8');
  assert.match(migration, /security definer/);
  assert.match(migration, /delete from public\.devfit_data_versions where email = v_email/);
  assert.match(migration, /delete from public\.devfit_subscribers where email = v_email/);
  assert.match(migration, /revoke all on function public\.delete_devfit_account\(text\) from public, anon, authenticated/);
  assert.match(migration, /grant execute on function public\.delete_devfit_account\(text\) to service_role/);
  const paymentMigration = fs.readFileSync(new URL('../supabase/migrations/20260922112558_add_private_payment_proofs.sql', import.meta.url), 'utf8');
  assert.match(paymentMigration, /delete from public\.devfit_payments where email = v_email/);
  assert.match(paymentMigration, /delete from public\.devfit_records where email = v_email/);
  const supportMigration = fs.readFileSync(new URL('../supabase/migrations/20260922163443_add_customer_support_requests.sql', import.meta.url), 'utf8');
  assert.match(supportMigration, /alter table public\.devfit_support_requests enable row level security/);
  assert.match(supportMigration, /revoke all on table public\.devfit_support_requests from public, anon, authenticated/);
  assert.match(supportMigration, /delete from public\.devfit_support_requests where email = v_email/);
});

test('persistent session cannot access cloud data after account revocation', async () => {
  process.env.DEVFIT_JWT_SECRET = 'test-secret';
  process.env.SUPABASE_SERVICE_KEY = 'test-service-key';
  globalThis.fetch = async (url) => {
    if (String(url).includes('/rpc/load_devfit_account')) return { ok: true, json: async () => ({ status: 'revoked' }) };
    throw new Error('Revoked sessions must only reach the authorization RPC');
  };
const handler = domainHandler((await import(new URL('../api/data.js?revocation-test', import.meta.url))).default);
  const header = b64({ alg: 'HS256', typ: 'JWT' });
  const payload = b64({ email: 'person@gmail.com' });
  const signature = crypto.createHmac('sha256', 'test-secret').update(header + '.' + payload).digest().toString('base64url');
  const req = { method: 'POST', body: { token: header + '.' + payload + '.' + signature, op: 'get' } };
  let status = 0, body;
  const res = { setHeader() {}, status(value) { status = value; return this; }, json(value) { body = value; } };
  await handler(req, res);
  assert.equal(status, 403);
  assert.equal(body.error, 'revoked');
});

test('temporary verification outage keeps the existing client session', async () => {
  const code = fs.readFileSync(new URL('../devfit-auth.js', import.meta.url), 'utf8');
  const storage = new Map([
    ['devfit_user', JSON.stringify({ email: 'person@gmail.com', approved: true, tier: 'free' })],
    ['devfit_token', 'signed-token']
  ]);
  const localStorage = { getItem: (k) => storage.has(k) ? storage.get(k) : null, setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) };
  const context = {
    localStorage,
    fetch: async () => ({ status: 503, json: async () => ({ error: 'account_store_unavailable' }) }),
    crypto: { randomUUID: () => 'device-test' }, self: { crypto: { randomUUID: () => 'device-test' } },
    console, setTimeout: () => 0,
    document: { body: null, documentElement: { appendChild() {} }, createElement: () => ({ style: {}, parentNode: null }) },
    location: { href: '', reload() {} }, Date, JSON, Object, Array, Number, String, Math
  };
  context.window = context;
  vm.runInNewContext(code, context);
  assert.equal(await context.DevFitAuth.reverify(), 'skip');
  assert.equal(JSON.parse(storage.get('devfit_user')).email, 'person@gmail.com');
  assert.equal(storage.get('devfit_token'), 'signed-token');
});

test('login uses Google ID credentials, with redirect mode only on iOS', () => {
  const html = fs.readFileSync(new URL('../login.html', import.meta.url), 'utf8');
  assert.match(html, /google\.accounts\.id\.initialize/);
  assert.match(html, /finishLogin\('google_id'/);
  assert.match(html, /iPad\|iPhone\|iPod/);
  assert.match(html, /config\.ux_mode='redirect'/);
  assert.match(html, /config\.login_uri=location\.origin\+'\/api\/google-login'/);
  assert.doesNotMatch(html, /initTokenClient|emailRedirectTo|signInWithOtp|verifyOtp|Use an email code|Email me a sign-in link|contact-box|Want Pro/i);
  for (const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
    if (match[1].trim()) new Function(match[1]);
  }
});

test('PWA install control supports Android prompt and honest iPhone fallback', () => {
  const index = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const settings = fs.readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
  const guide = fs.readFileSync(new URL('../install.html', import.meta.url), 'utf8');
  const script = fs.readFileSync(new URL('../login-install.js', import.meta.url), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(new URL('../manifest.json', import.meta.url), 'utf8'));
  const worker = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

  for(const html of [index,settings]){
    assert.match(html,/href="\/install\.html" data-install-link/);
    assert.doesNotMatch(html,/beforeinstallprompt|pwa-install-dismissed/);
  }
  assert.match(script,/beforeinstallprompt/);
  assert.match(guide,/id="install-now" type="button" hidden/);
  assert.match(guide,/data-install-steps="ios-safari"/);
  assert.match(guide,/<strong>Add to Home Screen<\/strong>/);
  assert.equal(manifest.display, 'standalone');
  const version=worker.match(/const VERSION = 'devfit-(v\d+\.\d+(?:\.\d+)?)'/);
  assert.ok(version,'worker has a release version');
  assert.ok(settings.includes(version[1]),'settings and worker release labels agree');
  assert.doesNotMatch(worker, /\.then\(\(\) => self\.skipWaiting\(\)\)/);

  for (const html of [index, settings]) {
    for (const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
      if (match[1].trim()) new Function(match[1]);
    }
  }
});

test('analytics survive a Chart CDN failure and nutrition initializes in order', () => {
  const pages = ['index.html', 'nutrition.html', 'workouts.html']
    .map((name) => fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8'));
  pages.forEach((html) => {
    assert.match(html, /<script src="app-charts\.js"><\/script>/);
    assert.doesNotMatch(html, /chart\.umd(?:\.min)?\.js/);
    assert.match(html, /typeof Chart==='undefined'/);
  });
  const nutrition = pages[1];
  assert.ok(nutrition.indexOf('let trendRange=7') < nutrition.indexOf('function renderTrend()'));
  assert.match(nutrition, /plugins:\[targetLinePlugin\]/);
  const usda = fs.readFileSync(new URL('../api/usda.js', import.meta.url), 'utf8');
  assert.match(usda, /method: 'POST'/);
  assert.match(usda, /dataType: \['Foundation', 'SR Legacy', 'Survey \(FNDDS\)'\]/);
  assert.match(usda, /AbortSignal\.timeout\(6000\)/);
  assert.doesNotMatch(usda, /&dataType=/);
});

test('an unhealthy optional Kalori source enters cooldown without blocking every search', async () => {
  process.env.DEVFIT_JWT_SECRET = 'test-secret';
  process.env.KALORI_ENABLED='true';
  let upstreamCalls = 0;
  globalThis.fetch = async (url) => {
    if (String(url).includes('authorize_devfit_food_search')) return {ok:true,json:async()=>({status:'ok'})};
    if (String(url).includes('devfit_subscribers?')) return { ok: true, json: async () => [{ approved: true }] };
    if (String(url).includes('consume_devfit_rate_limit')) {
      return { ok: true, json: async () => [{ allowed: true, retry_after: 0 }] };
    }
    if (String(url).includes('kalori-api.my')) {
      upstreamCalls++;
      throw new Error('upstream timeout');
    }
    throw new Error('monitoring is best-effort in this isolated test');
  };
const handler = domainHandler((await import(new URL('../api/kalori.js?cooldown-test', import.meta.url))).default);
  const run = async (q) => {
    let status = 0, body, cache = '';
    const header = b64({ alg: 'HS256', typ: 'JWT' });
    const payload = b64({ email: 'person@gmail.com' });
    const signature = crypto.createHmac('sha256', 'test-secret').update(header + '.' + payload).digest().toString('base64url');
    const req = { method: 'GET', query: { q }, headers: { authorization: 'Bearer ' + header + '.' + payload + '.' + signature, 'x-forwarded-for': '203.0.113.6' } };
    const res = {
      setHeader(key, value) { if (String(key).toLowerCase() === 'cache-control') cache = value; },
      status(value) { status = value; return this; },
      json(value) { body = value; }
    };
    await handler(req, res);
    return { status, body, cache };
  };
  const first = await run('nasi lemak');
  const second = await run('chicken rice');
  assert.equal(first.status, 200);
  assert.equal(second.status, 200);
  assert.deepEqual(first.body.data, []);
  assert.equal(second.body.error, 'kalori temporarily unavailable');
  assert.match(second.cache, /private, no-store/);
  assert.equal(upstreamCalls, 1);
  delete process.env.KALORI_ENABLED;
});

test('food-search protection communicates limits without hiding manual entry', () => {
  const nutrition = fs.readFileSync(new URL('../nutrition.html', import.meta.url), 'utf8');
  assert.match(nutrition, /Search is busy\. Try again shortly/);
  assert.match(nutrition, /add food manually/);
  assert.match(nutrition, /DevFitFoodSearch.search\(url\)/);
});

test('all PDF exports share a multi-CDN integrity-checked loader and wait for it', async () => {
  const loader = fs.readFileSync(new URL('../pdf-loader.js', import.meta.url), 'utf8');
  assert.match(loader, /unpkg\.com\/jspdf@4\.2\.1/);
  assert.match(loader, /cdn\.jsdelivr\.net\/npm\/jspdf@4\.2\.1/);
  assert.match(loader, /cdnjs\.cloudflare\.com\/ajax\/libs\/jspdf\/4\.2\.1/);
  assert.match(loader, /sha384-qovJwSBbRDPP5cEjCp8S0UP66/);

  const requested = [];
  const state = {};
  const context = { Promise, setTimeout, clearTimeout, console };
  context.window = context;
  context.document = {
    documentElement: { setAttribute: (name, value) => { state[name] = value; }, appendChild: () => {} },
    createElement: () => ({ remove() {} }),
    head: { appendChild(script) {
      requested.push(script.src);
      queueMicrotask(() => {
        if (requested.length === 1) script.onerror();
        else { context.jspdf = { jsPDF: function jsPDF() {} }; script.onload(); }
      });
    } }
  };
  vm.runInNewContext(loader, context);
  const ctor = await context.DevFitPDF.get();
  assert.equal(typeof ctor, 'function');
  assert.equal(requested.length, 2);
  assert.equal(state['data-devfit-pdf'], 'ready');

  for (const name of ['admin.html', 'nutrition.html', 'workouts.html', 'settings.html']) {
    const html = fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
    if(name==='admin.html') assert.match(html, /<script src="pdf-loader\.js"><\/script>/);
    else assert.doesNotMatch(html, /<script src="pdf-loader\.js"><\/script>/,'customer PDFs must not depend on a browser CDN');
    assert.doesNotMatch(html, /<script[^>]+src="https:\/\/cdnjs\.cloudflare\.com\/ajax\/libs\/jspdf/);
  }
  const nutrition = fs.readFileSync(new URL('../nutrition.html', import.meta.url), 'utf8');
  const workouts = fs.readFileSync(new URL('../workouts.html', import.meta.url), 'utf8');
  const settings = fs.readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
  assert.match(nutrition, /async function generateNutritionPDF\(\)[\s\S]*DevFitAuth\.exportPdf\('nutrition_pdf'/);
  assert.match(workouts, /async function exportPlanPDF\(\)[\s\S]*DevFitAuth\.exportPdf\('workout_pdf'/);
  assert.match(settings, /async function generateReport\(range\)[\s\S]*DevFitAuth\.exportPdf\('progress_pdf'/);
});

test('sensitive APIs are never cached and public routes accept only intended methods', () => {
  const lib = fs.readFileSync(new URL('../api/_lib.js', import.meta.url), 'utf8');
  assert.match(lib, /Cache-Control', 'no-store, no-cache, must-revalidate'/);
  for (const name of ['session.js', 'verify.js', 'pro-access.js', 'data.js']) {
    const source = fs.readFileSync(new URL('../api/' + name, import.meta.url), 'utf8');
    assert.match(source, /setApiSecurityHeaders\(res\)/);
  }
  const config = fs.readFileSync(new URL('../api/config.js', import.meta.url), 'utf8');
  assert.match(config, /s-maxage=60/);
  assert.match(config, /select=price,qr/);
  assert.doesNotMatch(config, /select=[^']*(?:whatsapp|note)/);
  assert.match(config, /req\.method !== 'GET' && req\.method !== 'HEAD'/);
  for (const name of ['usda.js', 'off.js', 'kalori.js']) {
    const source = fs.readFileSync(new URL('../api/' + name, import.meta.url), 'utf8');
    assert.match(source, /req\.method !== 'GET' && req\.method !== 'HEAD'/);
  }
  const admin = fs.readFileSync(new URL('../admin.html', import.meta.url), 'utf8');
  assert.match(admin, /safeText\(invSub\.name\|\|invSub\.email\)/);
  assert.match(admin, /inv-summary'\)\.textContent='Could not build invoice:/);
});

test('iOS Google redirect handler enforces CSRF and never caches credentials', () => {
  const source = fs.readFileSync(new URL('../api/google-login.js', import.meta.url), 'utf8');
  assert.match(source, /req\.method !== 'POST'/);
  assert.match(source, /readCookie\(req, 'g_csrf_token'\)/);
  assert.match(source, /sameSecret\(cookieCsrf, bodyCsrf\)/);
  assert.match(source, /timingSafeEqual/);
  assert.match(source, /Cache-Control', 'no-store, no-cache, must-revalidate'/);
  assert.match(source, /DevFitAuth\.startSession\('google_id'/);
  assert.match(source, /location\.replace\('\/index\.html'\)/);
  assert.doesNotMatch(source, /setHeader\('Location'[^\n]*credential/);
});

test('iOS Google redirect handler rejects forged posts and accepts matching CSRF', async () => {
  const { default: handler } = await import(new URL('../api/google-login.js?redirect-handler-test', import.meta.url));
  const run = async (req) => {
    let status = 0;
    let body = '';
    const headers = {};
    const res = {
      setHeader(name, value) { headers[name] = value; },
      status(value) { status = value; return this; },
      send(value) { body = String(value); }
    };
    await handler(req, res);
    return { status, body, headers };
  };

  const forged = await run({ method: 'POST', headers: { cookie: 'g_csrf_token=real' }, body: { credential: 'id-token', g_csrf_token: 'forged', client_id: CLIENT_ID } });
  assert.equal(forged.status, 400);
  assert.doesNotMatch(forged.body, /id-token/);

  const valid = await run({ method: 'POST', headers: { cookie: 'g_csrf_token=same-token' }, body: { credential: 'id-token', g_csrf_token: 'same-token', client_id: CLIENT_ID } });
  assert.equal(valid.status, 200);
  assert.match(valid.body, /DevFitAuth\.startSession\('google_id',"id-token"/);
  assert.equal(valid.headers['Cache-Control'], 'no-store, no-cache, must-revalidate');
});

test('customer backup file download and upload are fully removed', () => {
  const settings = fs.readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
  const pricing = fs.readFileSync(new URL('../pricing.html', import.meta.url), 'utf8');
  const privacy = fs.readFileSync(new URL('../privacy.html', import.meta.url), 'utf8');
  const terms = fs.readFileSync(new URL('../terms.html', import.meta.url), 'utf8');
  const publicCopy = settings + pricing + privacy + terms;
  assert.doesNotMatch(settings, /export-file-btn|import-file-btn|import-file-input|exportBackupFile|handleImportFile|BACKUP_KEYS/);
  assert.doesNotMatch(publicCopy, /Save \/ Share Backup File|Restore from Backup File|personal backup file|portable backup/i);
  assert.match(settings, /Your records follow your Gmail/);
  assert.match(settings, /recover-btn/);
});

test('pricing is accurate and report periods never use future planned weeks', () => {
  const pricing = fs.readFileSync(new URL('../pricing.html', import.meta.url), 'utf8');
  const settings = fs.readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
  assert.match(pricing, /Trained by DevFit\?/);
  assert.match(pricing, /Five-signal score with data coverage/);
  assert.match(pricing, /Pro unlocks analysis — it never holds your data hostage/);
  assert.doesNotMatch(pricing, /Coached by Deva|six-signal|deload prompts|goal projection/i);
  assert.match(settings, /function reportableEndWeek\(\)/);
  assert.match(settings, /Program to date — Weeks 1–/);
  assert.match(settings, /\[4,8\]\.forEach\(nWk/);
  assert.match(settings, /label:'Recent '\+nWk\+' weeks — Weeks '/);
  assert.match(settings, /future weeks stay hidden/i);
  assert.doesNotMatch(settings, /label:'All weeks \(1–'\+totalWeeks|const s=totalWeeks-nWk/);
});

test('public pages contain legal links and no retired sync or trainer claims', () => {
  const names = ['landing.html','pricing.html','login.html','index.html','settings.html'];
  const publicHtml = names.map((n) => fs.readFileSync(new URL('../'+n, import.meta.url), 'utf8')).join('\n');
  assert.match(publicHtml, /privacy\.html/);
  assert.match(publicHtml, /terms\.html/);
  assert.doesNotMatch(publicHtml, /contact (your )?trainer|trainer \/ client sync|automatic cloud backup|multi-device sync|syncs automatically/i);
  assert.doesNotMatch(publicHtml, /Coached by Deva|six-signal|across six signals/i);
  assert.match(fs.readFileSync(new URL('../landing.html', import.meta.url), 'utf8'), /Trained by DevFit\?/);
  const privacy = fs.readFileSync(new URL('../privacy.html', import.meta.url), 'utf8');
  const terms = fs.readFileSync(new URL('../terms.html', import.meta.url), 'utf8');
  assert.match(privacy, /Retention and deletion/);
  assert.match(terms, /Payments and refunds/);
});

test('login has no obsolete browser Supabase or magic-link handler', () => {
  const html = fs.readFileSync(new URL('../login.html', import.meta.url), 'utf8');
  assert.doesNotMatch(html, /supabase\.min\.js|handleLegacyLink|SB_KEY|SB_URL/);
  assert.doesNotMatch(html, /devfit_theme.*light|src="theme\.js"/);
  assert.match(html, /removeAttribute\('data-theme'\)/);
});

test('mobile editable controls prevent Safari focus zoom without disabling accessibility zoom', () => {
  const theme = fs.readFileSync(new URL('../theme.css', import.meta.url), 'utf8');
  const pages = ['index.html','nutrition.html','workouts.html','settings.html','login.html'];

  assert.match(theme, /@media \(max-width:768px\)[\s\S]*input:not\(\[type="checkbox"\]\)[\s\S]*select,[\s\S]*textarea[\s\S]*font-size:16px !important/);
  for (const name of pages) {
    const html = fs.readFileSync(new URL('../' + name, import.meta.url), 'utf8');
    assert.match(html, /width=device-width, initial-scale=1\.0/);
    assert.doesNotMatch(html, /user-scalable\s*=\s*no|maximum-scale\s*=\s*1/i);
  }
});

test('legal pages return to the same-origin previous screen', () => {
  for (const name of ['privacy.html','terms.html']) {
    const html = fs.readFileSync(new URL('../'+name, import.meta.url), 'utf8');
    assert.match(html, /document\.referrer/);
    assert.match(html, /new URL\(document\.referrer\)\.origin===location\.origin/);
    assert.match(html, /history\.back\(\)/);
  }
});

test('settings install guide is device-focused and exposes real platform actions', () => {
  const html = fs.readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
  assert.equal([...html.matchAll(/href="\/install\.html" data-install-link/g)].length,1);
  assert.match(html, /<div class="title">Install DevFit<\/div>/);
  assert.doesNotMatch(html,/ios-hint-modal|ig-android-install|deferredInstallPrompt/);
  const guide=fs.readFileSync(new URL('../install.html',import.meta.url),'utf8');
  assert.match(guide,/id="install-copy"/);
  assert.match(guide,/id="install-copy-fallback"/);
});

test('verification records only the signed token email', () => {
  const source = fs.readFileSync(new URL('../api/verify.js', import.meta.url), 'utf8');
  const verifiedAt = source.indexOf('const payload = verifyToken(bearerToken(req) || body.token,');
  const recordedAt = source.indexOf('checkSecurityAccess(req, payload.email');
  assert.ok(verifiedAt >= 0 && recordedAt > verifiedAt);
  assert.doesNotMatch(source, /checkSecurityAccess\(req, body\.email/);
});

test('paid reports use the adaptive premium renderer and never plot missing values as zero', () => {
  const settings = fs.readFileSync(new URL('../settings.html', import.meta.url), 'utf8');
  const reportPdf = fs.readFileSync(new URL('../api/_report-pdf.js', import.meta.url), 'utf8');
  const reportEngine = fs.readFileSync(new URL('../api/_report-engine.js', import.meta.url), 'utf8');
  const service = fs.readFileSync(new URL('../api/_premium-pdf.js', import.meta.url), 'utf8');
  const worker = fs.readFileSync(new URL('../sw.js', import.meta.url), 'utf8');

  new Function(reportPdf);
  assert.doesNotMatch(settings, /<script src="report-pdf\.js"><\/script>/);
  assert.match(settings, /DevFitAuth\.exportPdf\('progress_pdf'/);
  assert.doesNotMatch(worker, /'\.\/report-pdf\.js'/);
  assert.match(reportPdf, /if\(A\.weight\.daysLogged>=2\)/);
  assert.match(reportPdf, /if\(A\.training\.sessions>0\)/);
  assert.match(reportPdf, /if\(A\.nutrition\.daysLogged>0\)/);
  assert.match(reportPdf, /if\(A\.score\.weeksScored>=2\)/);
  assert.match(reportPdf, /A\.meta\.single/);
  assert.match(service, /A\.history=DevFitReport\.analyze\(0,selection\.endW/);
  assert.match(service, /single&&A\.history\?A\.history\.rows/);
  assert.match(reportPdf, /function weeklyArchive\(\)/);
  assert.match(reportPdf, /function scoreBreakdown\(row\)/);
  assert.match(reportPdf, /function detailedSessions\(sessions\)/);
  assert.match(reportPdf, /function compactSignals\(row\)/);
  assert.match(reportPdf, /Every exercise, completed set and progress remark/);
  assert.match(reportPdf, /const p=ex\.progress\|\|null/);
  assert.match(reportPdf, /result\+=' '\+\(pct>0\?'\+':''\)\+pct\+'%'/);
  assert.match(reportPdf, /WHAT MOVED FORWARD/);
  assert.match(reportPdf, /WHAT NEEDS ATTENTION/);
  assert.match(reportPdf, /Daily macros measured against saved targets/);
  assert.match(reportPdf, /Exactly where the saved targets were missed/);
  assert.match(reportEngine, /exerciseProgress/);
  assert.match(reportEngine, /progressByOccurrence/);
  assert.match(reportEngine, /progress:progressByOccurrence/);
  assert.match(reportEngine, /progressCounts/);
  assert.match(reportEngine, /A\.nutrition\.adherence/);
  assert.doesNotMatch(settings, /r=>r\.score==null\?0:r\.score/);
  assert.doesNotMatch(settings, /p=>p\.cal==null\?0:p\.cal/);
  assert.doesNotMatch(settings, /r=>r\.stepsAvg==null\?0/);
});

test('all edited HTML inline scripts parse', () => {
  for (const name of ['admin.html','landing.html','pricing.html','login.html','index.html','nutrition.html','workouts.html','settings.html','privacy.html','terms.html']) {
    const html = fs.readFileSync(new URL('../'+name, import.meta.url), 'utf8');
    for (const match of html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/gi)) {
      if (match[1].trim()) new Function(match[1]);
    }
  }
});
