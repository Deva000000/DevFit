import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = (name) => readFileSync(new URL('../' + name, import.meta.url));
const source = read('login-install.js').toString('utf8');
const installHtml = read('install.html').toString('utf8');
const chromeAndroid = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/131.0.0.0 Mobile Safari/537.36';
const safari = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_6 like Mac OS X) AppleWebKit/605.1.15 Version/18.6 Mobile Safari/604.1';
const chromeIOS = safari.replace('Version/18.6','CriOS/131.0.0.0');

function fixture(userAgent, standalone=false, other={}) {
  const events={}, pageEvents={}, nodes={}, steps=[...installHtml.matchAll(/data-install-steps="([^"]+)"/g)]
    .map(m=>({hidden:true,dataset:{installSteps:m[1]}}));
  const redirects=[];
  for(const id of ['install-now','install-guide','install-status','install-browser-name','install-copy']){
    nodes[id]={textContent:'',addEventListener(){}};
  }
  nodes['install-guide'].querySelectorAll=()=>steps;
  const ctx={
    navigator:{userAgent,...other},window:{matchMedia:()=>({matches:standalone}),addEventListener:(name,fn)=>{events[name]=fn;}},
    document:{readyState:'interactive',getElementById:id=>nodes[id]||null,addEventListener:(name,fn)=>{pageEvents[name]=fn;}},
    location:{replace:path=>redirects.push(path)}
  };
  vm.runInNewContext(source,ctx);
  return {events,pageEvents,nodes,redirects,shown:()=>steps.filter(s=>!s.hidden).map(s=>s.dataset.installSteps)};
}

test('one install guide selects separate Android, iOS, and in-app browser directions', () => {
  for(const [ua,kind,other] of [
    [chromeAndroid,'android-chrome'],[chromeAndroid+' SamsungBrowser/23.0','android-other'],
    [chromeAndroid+' Instagram','embedded'],[chromeAndroid+' GSA/16','embedded'],
    [safari,'ios-safari'],[chromeIOS,'ios-chrome'],[safari+' WhatsApp','embedded'],
    ['Mozilla/5.0 Macintosh Safari/605.1.15','ios-safari',{platform:'MacIntel',maxTouchPoints:5}],
    ['Chrome/131 Windows','desktop']
  ]){
    const h=fixture(ua,false,other);
    assert.deepEqual(h.shown(),[kind]);
    assert.equal(h.nodes['install-now'].hidden,true);
  }
  assert.match(installHtml,/address bar|beside the website address/);
  assert.match(installHtml,/Choose|choose <strong>Install<\/strong>/);
  assert.match(installHtml,/<strong>Create shortcut<\/strong> just opens a Chrome tab/);
  assert.deepEqual(fixture(safari,true).redirects,['/index.html']);
});

test('only a browser-provided install event enables the button, and cancellation is recoverable',async()=>{
  const h=fixture(chromeAndroid);
  let grants=0,prompts=0;
  const prompt={preventDefault(){grants++;},prompt(){prompts++;},userChoice:Promise.resolve({outcome:'dismissed'})};
  h.events.beforeinstallprompt(prompt);
  assert.equal(h.nodes['install-now'].hidden,false);
  const event={target:{closest:()=>true},preventDefault(){}};
  h.pageEvents.click(event);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(prompts,1);
  assert.match(h.nodes['install-status'].textContent,/cancelled/);
  assert.equal(h.nodes['install-now'].hidden,true);
  assert.deepEqual(h.shown(),['android-chrome']);
  h.events.appinstalled();
  assert.match(h.nodes['install-status'].textContent,/was added/);
  assert.deepEqual(h.shown(),[]);
  fixture(chromeIOS).events.beforeinstallprompt(prompt);
  fixture(chromeAndroid+' Instagram').events.beforeinstallprompt(prompt);
  assert.equal(grants,1);
});

test('one stable PWA identity and the official artwork on every install entry', () => {
  const manifest=JSON.parse(read('manifest.json'));
  assert.equal(manifest.id,'/DevFit/');
  assert.equal(manifest.start_url,'./index.html');
  assert.equal(manifest.display,'standalone');
  assert.deepEqual(JSON.parse(read('site.webmanifest')),manifest);
  assert.deepEqual(manifest.icons.map(i=>i.src),['app-icon-192.png','app-icon-512.png','app-icon-maskable-192.png','app-icon-maskable-512.png']);
  for(const entry of manifest.icons){
    const bytes=read(entry.src),size=Number(entry.sizes.split('x')[0]);
    assert.equal(bytes.readUInt32BE(16),size);
    assert.equal(bytes.readUInt32BE(20),size);
  }
  const official=read('app-icon-192.png');
  assert.deepEqual(read('favicon.ico').subarray(22),official);
  assert.ok(read('favicon.svg').toString('utf8').includes(official.toString('base64')));
  for(const page of ['install.html','landing.html','login.html','index.html','settings.html','nutrition.html','workouts.html','coach.html']){
    const html=read(page).toString('utf8');
    if(!/^(install|landing)/.test(page)){
      assert.match(html,/<script src="launch\.js">/,page);
      assert.doesNotMatch(html,/id="devfit-splash"/,page);
    }
    assert.match(html,/<link rel="manifest" href="\/?manifest\.json">/,page);
    assert.match(html,/<link rel="icon"[^>]+href="\/?app-icon-192\.png">/,page);
    assert.match(html,/<link rel="apple-touch-icon"[^>]+href="\/?app-icon-180\.png">/,page);
  }
});
