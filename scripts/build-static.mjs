// Only this allowlist becomes public. Never publish the repository root.
// admin.html is deliberately absent: api/admin.js serves it to the owner only.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
export function buildStaticAssets(root=fileURLToPath(new URL('../',import.meta.url)),destination=path.join(root,'public')){
  const worker=fs.readFileSync(path.join(root,'sw.js'),'utf8'),context={};
  vm.runInNewContext(worker.slice(worker.indexOf('const SHELL_FILES'),worker.indexOf('// Generated after source edits.'))+';globalThis.files=SHELL_FILES;',context,{timeout:1000});
  const names=new Set([...context.files.map(n=>n.replace(/^\.\//,'')),
    '404.html','sw.js','site.webmanifest','devfit-logo.png','favicon-96x96.png',
    'icon-180.png','icon-maskable-512.png.png','web-app-manifest-192x192.png']);
  for(const name of fs.readdirSync(path.join(root,'devfit-brand'))){
    if(/^devfit-[a-z0-9-]+\.(png|svg)$/.test(name))names.add('devfit-brand/'+name);
  }
  for(const name of names){
    if(name==='admin.html'||!/^(?:[a-z0-9-]+\.(?:html|js|css|json|png|jpg|ico|svg|webmanifest)|icon-maskable-512\.png\.png|devfit-brand\/devfit-[a-z0-9-]+\.(?:png|svg))$/.test(name)
      ||name.startsWith('_')||!fs.lstatSync(path.join(root,name)).isFile())throw Error('Unapproved static asset');
  }
  fs.mkdirSync(destination,{recursive:true});
  for(const name of names){const target=path.join(destination,name);fs.mkdirSync(path.dirname(target),{recursive:true});fs.copyFileSync(path.join(root,name),target);}
  // A stale output directory must fail rather than publish unexpected files.
  for(const entry of fs.readdirSync(destination,{recursive:true,withFileTypes:true})){
    if(!entry.isFile())continue;
    const name=path.relative(destination,path.join(entry.parentPath,entry.name)).split(path.sep).join('/');
    if(!names.has(name))throw Error('Unexpected file in static output');
  }
  return [...names];
}
