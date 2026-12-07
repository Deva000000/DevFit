import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const source=fs.readFileSync(new URL('../app-charts.js',import.meta.url),'utf8');
const flushed=()=>new Promise(resolve=>setImmediate(resolve));

function setup(){
  const scripts=[], window={};
  let now=0;
  vm.runInNewContext(source,{
    window, Date:{now:()=>now}, setTimeout:()=>1, clearTimeout:()=>{},
    document:{createElement:()=>({remove(){}}),head:{append:script=>scripts.push(script)}}
  });
  return {scripts,window,load:window.DevFitCharts.whenReady,advance:ms=>{now+=ms;}};
}

test('lazy chart loader shares one attempt, then redraws each visible subscriber once',async()=>{
  const {scripts,window,load}=setup();
  assert.equal(scripts.length,0);
  const draws=[];
  const a=()=>draws.push('a'),b=()=>draws.push('b');
  assert.equal(load(a),true);assert.equal(load(a),true);assert.equal(load(b),true);
  assert.equal(scripts.length,1);
  assert.equal(scripts[0].crossOrigin,'anonymous');
  assert.match(scripts[0].integrity,/^sha384-/);
  scripts[0].onerror();
  await flushed();
  assert.equal(scripts.length,2);
  assert.match(scripts[1].src,/jsdelivr/);
  window.Chart=function Chart(){};
  scripts[1].onload();
  await flushed();
  assert.deepEqual(draws,['a','b']);
  assert.equal(load(a),false);
});

test('two CDN failures release the loading state and cannot spin a retry loop',async()=>{
  const {scripts,load,advance}=setup();
  let notified=0;
  const done=()=>{notified++;assert.equal(load(done),false);};
  load(done);
  scripts[0].onerror();await flushed();
  scripts[1].onerror();await flushed();
  assert.equal(notified,1);
  assert.equal(scripts.length,2);
  advance(15001);
  assert.equal(load(done),true);
  assert.equal(scripts.length,3);
});
