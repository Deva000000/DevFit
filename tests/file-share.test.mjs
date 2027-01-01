import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code = fs.readFileSync(new URL('../devfit-pdf.js', import.meta.url), 'utf8');
const IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', ANDROID = 'Mozilla/5.0 (Linux; Android 15)', PC = 'Mozilla/5.0 (Windows NT 10.0)';

function run({ ua, active = true, share, type = 'application/pdf', canShare = true }) {
  const log = { shared: [], links: 0, sheets: [] };
  const navigator = { userAgent: ua, platform: '', maxTouchPoints: 5, userActivation: { isActive: active },
    canShare: () => canShare, share: async (x) => { log.shared.push(x); if (share) throw share; } };
  const c = { navigator, File, Blob, setTimeout: () => 0, URL: { createObjectURL: () => 'blob:x', revokeObjectURL() {} },
    document: { createElement: () => ({ style: {}, click() { log.links++; }, remove() {} }), body: { appendChild() {} } } };
  vm.createContext(c); vm.runInContext(code, c);
  c.devfitReadySheet = (file, blob, device) => log.sheets.push(device);
  c.devfitDownloadBlob(new Blob(['x'], { type }), 'DevFit_Plan.pdf');
  return new Promise((done) => setImmediate(() => done(log)));
}

test('iPhone shares the file alone: no link, title or text, and never a blob address', async () => {
  const log = await run({ ua: IOS });
  assert.equal(log.links, 0); assert.equal(log.shared.length, 1);
  assert.deepEqual(Object.keys(log.shared[0]), ['files']);
  assert.equal(log.shared[0].files[0].name, 'DevFit_Plan.pdf');
});
test('when the tap is too old or the phone refuses, a ready sheet asks for a fresh tap', async () => {
  assert.deepEqual((await run({ ua: IOS, active: false })).sheets, ['ios']);
  const refused = await run({ ua: IOS, share: Object.assign(new Error(), { name: 'NotAllowedError' }) });
  assert.deepEqual(refused.sheets, ['ios']); assert.equal(refused.links, 0);
});
test('closing the share sheet does nothing else', async () => {
  const log = await run({ ua: IOS, share: Object.assign(new Error(), { name: 'AbortError' }) });
  assert.equal(log.links + log.sheets.length, 0);
});
test('Android offers share or save for a PDF; computers and unsupported phones download', async () => {
  assert.deepEqual((await run({ ua: ANDROID })).sheets, ['android']);
  assert.equal((await run({ ua: ANDROID, type: 'image/png' })).links, 1);
  assert.equal((await run({ ua: PC })).links, 1);
  assert.equal((await run({ ua: IOS, canShare: false })).links, 1);
});
test('no page saves a finished file through its own blob link', () => {
  for (const f of ['index.html', 'nutrition.html', 'workouts.html', 'settings.html'])
    assert.doesNotMatch(fs.readFileSync(new URL('../' + f, import.meta.url), 'utf8').replace(/^\s*\/\/.*$/gm, ''), /a\.href\s*=\s*url|doc\.save\(|pdf\.save\(/, f);
});
