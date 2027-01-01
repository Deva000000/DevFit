// Each page lists the fingerprints of its own inline scripts. The browser then
// refuses every other script, so text that slips into a page can never run.
// node scripts/inline-csp.mjs          check every page
// node scripts/inline-csp.mjs --write  update after changing an inline script
import fs from 'node:fs';
import {createHash} from 'node:crypto';
const HOSTS="https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com https://accounts.google.com https://apis.google.com";
const META=/<meta http-equiv="Content-Security-Policy" content="[^"]*">\r?\n/;
export function withPolicy(html){
  const body=html.replace(META,''),hashes=new Set();
  for(const [,attrs,code] of body.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)){
    if(!/\bsrc=/.test(attrs)&&!/type="application\//.test(attrs))hashes.add("'sha256-"+createHash('sha256').update(code.replace(/\r\n/g,'\n')).digest('base64')+"'");
  }
  const handler=body.match(/<[a-z][^<>]*\son(?:click|change|submit|blur|load|error|input|focus)=["']/i);
  if(handler)throw new Error('Inline event handler would be blocked: '+handler[0].slice(-120));
  const nl=body.includes('\r\n')?'\r\n':'\n';
  const out=body.replace(/(<meta charset="[^"]+"\s*\/?>\r?\n)/i,(_,m)=>m+`<meta http-equiv="Content-Security-Policy" content="script-src 'self' ${[...hashes].join(' ')}${hashes.size?' ':''}${HOSTS}">`+nl);
  if(out===body)throw new Error('No charset tag to place the policy after');
  return out;
}
export const pages=(root=new URL('../',import.meta.url))=>fs.readdirSync(root).filter(n=>n.endsWith('.html')).map(n=>new URL(n,root));
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href){
  const write=process.argv.includes('--write');let stale=0;
  for(const url of pages()){
    const html=fs.readFileSync(url,'utf8'),next=withPolicy(html);
    if(html===next)continue;
    if(write)fs.writeFileSync(url,next);else{stale++;console.error('Policy is out of date: '+url.pathname.split('/').pop());}
  }
  if(stale)process.exit(1);
}
