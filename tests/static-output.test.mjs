import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {buildStaticAssets} from '../scripts/build-static.mjs';
test('static build publishes shell/brand assets, never backend source, migrations, tests or secret files',t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'devfit-public-qa-'));
  t.after(()=>{if(path.basename(dir).startsWith('devfit-public-qa-')&&path.dirname(dir)===os.tmpdir())fs.rmSync(dir,{recursive:true,force:true});});
  const names=buildStaticAssets(undefined,dir);
  for(const required of ['admin.html','index.html','settings.html','billing-ui.js','sw.js'])assert.ok(names.includes(required));
  for(const forbidden of ['api','supabase','scripts','tests','.env','package.json','vercel.json','duitnow-qr.jpg','devfit-coaching-poster.png'])assert.equal(fs.existsSync(path.join(dir,forbidden)),false,forbidden);
  fs.writeFileSync(path.join(dir,'unexpected-secret.json'),'synthetic');
  assert.throws(()=>buildStaticAssets(undefined,dir),/Unexpected file/);
});
