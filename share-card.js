/* DevFit share cards: one plain card for workouts, cardio, food, the week and records.
 *
 *   DevFitShare.open({ name, title, rows: [{ l, v, pr }], hero, note, free })
 *
 * The person comes first: their name, what they did, the numbers. DevFit signs at the bottom.
 * Plain white, plain black, or see-through. No effects.
 *
 * Why it stays sharp on top of a photo: every file is 2160 px wide, and the see-through one
 * is cut to its content, so nobody has to zoom in on a mostly empty picture.
 */
(function(){
'use strict';
const OUT=2160,W=1080,PAD=84;
const LOOKS=[['light','White'],['dark','Black'],['clear','Transparent']];
const INK={
  light:{bg:'#fff',ink:'#000',muted:'#6b6b6b',line:'rgba(0,0,0,.12)',red:'#cc0000'},
  dark:{bg:'#000',ink:'#fff',muted:'#a8a8a8',line:'rgba(255,255,255,.2)',red:'#ff3a3a'},
  clear:{bg:'',ink:'#fff',muted:'#fff',line:'rgba(255,255,255,.45)',red:'#ff3a3a',pr:'#fff'}
};
const FONTS={
  dmsans:{face:'"DM Sans",system-ui,sans-serif',w:[500,600,700],scale:1},
  literature:{face:'"Lora",Georgia,serif',w:[400,500,700],scale:.98},
  elegant:{face:'"Playfair Display",Georgia,serif',w:[600,600,700],style:'italic ',scale:1},
  strong:{face:'"Anton",Impact,sans-serif',w:[400,400,400],scale:.86},
  deco:{face:'"Righteous",system-ui,sans-serif',w:[400,400,400],scale:.92}
};
const LOGO='italic 800 ',LOGO_FACE='"Inter",system-ui,sans-serif';
const pref=key=>{try{return localStorage.getItem(key)||'';}catch(_){return '';}};
const font=()=>FONTS[pref('devfit_shareFont')]||FONTS.dmsans;
const handle=()=>{const n=pref('devfit_displayName').trim().replace(/^@+/,'').slice(0,22);return n?'@'+n:'';};

function surface(w,h){const c=document.createElement('canvas');c.width=Math.round(w);c.height=Math.round(h);return c;}
/** Lay the card out in a 1080-wide space and return its height. `tall` pins the logo to the bottom edge. */
function lay(ctx,d,c,x,y,w,tall){
  const f=font(),top=y;ctx.textBaseline='alphabetic';
  const set=(k,px)=>{ctx.font=(f.style||'')+f.w[k]+' '+Math.round(px*f.scale)+'px '+f.face;};
  const wide=s=>ctx.measureText(s).width;
  const cut=(s,max)=>{if(wide(s)<=max)return s;const a=Array.from(s);while(a.length>1&&wide(a.join('').trim()+'…')>max)a.pop();return a.join('').trim()+'…';};
  const text=(s,tx,ty,color,right)=>{ctx.textAlign=right?'right':'left';ctx.fillStyle=color;ctx.fillText(s,tx,ty);};

  const who=handle();
  if(who){set(2,54);y+=42;text(cut(who,w),x,y,c.ink);y+=40;}
  // The name of the workout: one big line, or two when it is long.
  let px=132;set(2,px);while(px>88&&wide(d.title)>w)set(2,px-=2);
  let lines=[d.title];
  if(wide(d.title)>w){
    px=82;set(2,px);const words=d.title.split(' ');let first='';
    while(words.length&&wide((first+' '+words[0]).trim())<=w)first=(first+' '+words.shift()).trim();
    lines=first?[first,cut(words.join(' '),w)]:[cut(d.title,w)];
  }
  for(const line of lines){y+=px*.86;text(line,x,y,c.ink);y+=px*.2;}
  if(d.hero){let hp=270;set(2,hp);while(hp>110&&wide(d.hero)>w)set(2,hp-=4);y+=40+hp*.76;text(d.hero,x-hp*.03,y,c.ink);y+=hp*.1;}
  if(d.note){set(1,46);y+=54;text(cut(d.note,w),x,y,c.pr||c.red);y+=14;}

  const all=d.rows||[],most=9,shown=all.length>most?all.slice(0,most-1):all,count=shown.length+(all.length>most?1:0);
  if(count){
    const size=count<=3?72:count<=6?56:46,rowH=count<=3?152:count<=4?126:count<=6?108:86;
    const list=rowH*count;y+=36;
    if(tall)y=Math.max(y,top+tall-118-list);
    for(let i=0;i<count;i++){
      ctx.fillStyle=c.line;ctx.fillRect(x,y,w,2);const base=y+rowH/2+size*.36,row=shown[i];
      if(row){
        set(2,size);let vx=x+w;text(row.v,vx,base,c.ink,true);vx-=wide(row.v);
        if(row.pr){set(2,size*.6);text('PR',vx-20,base,c.pr||c.red,true);vx-=20+wide('PR');}
        set(0,size);text(cut(row.l,vx-x-36),x,base,c.ink);
      }else{set(0,size*.8);text('+ '+(all.length-shown.length)+' more',x,base,c.muted);}
      y+=rowH;
    }
  }
  const end=tall?Math.max(top+tall,y+96):y+88;
  ctx.font=LOGO+'50px '+LOGO_FACE;text('DEV',x,end,c.ink);text('FIT',x+wide('DEV'),end,c.red);
  return end+8-top;
}
/** Draw one card at the given pixel width. */
function draw(d,look,width){
  const c=INK[look],scratch=surface(8,8).getContext('2d');
  if(look==='clear'){
    const m=36,w=W-m*2,h=lay(scratch,d,c,0,0,w,0),k=width/W,words=surface(w*k,(h+12)*k),g=words.getContext('2d');
    g.scale(k,k);lay(g,d,c,0,0,w,0);
    // One soft shadow keeps white words readable on a bright photo.
    const out=surface(width,(h+m*2)*k),o=out.getContext('2d');o.shadowColor='rgba(0,0,0,.42)';o.shadowBlur=16*k;o.shadowOffsetY=2*k;o.drawImage(words,Math.round(m*k),Math.round(m*k));return out;
  }
  const w=W-PAD*2,need=lay(scratch,d,c,0,0,w,1)+PAD*2,h=Math.max(1080,Math.min(1620,need)),k=width/W,out=surface(width,h*k),g=out.getContext('2d');
  g.fillStyle=c.bg;g.fillRect(0,0,out.width,out.height);g.scale(k,k);lay(g,d,c,PAD,PAD,w,h-PAD*2-8);return out;
}
async function fonts(){
  const f=font(),list=[LOGO+'60px "Inter"',...f.w.map(w=>(f.style||'')+w+' 60px '+f.face.split(',')[0])];
  const wait=Promise.all(list.map(x=>document.fonts.load(x).catch(()=>{}))).then(()=>document.fonts.ready);
  await Promise.race([wait,new Promise(r=>setTimeout(r,2500))]);
}

// ---------- the sheet ----------
const CSS='#df-share{position:fixed;inset:0;width:100%;max-width:480px;height:fit-content;max-height:100dvh;margin:auto auto 0;box-sizing:border-box;overflow:auto;overscroll-behavior:contain;border:0;border-radius:22px 22px 0 0;padding:14px 18px calc(16px + env(safe-area-inset-bottom));background:var(--app-surface,#19191d);color:var(--app-ink,#f1f1f4);font-family:inherit}'
+'#df-share::backdrop{background:#000a}@media(min-width:700px){#df-share{margin:auto;border-radius:22px}}'
+'#df-share *{box-sizing:border-box}#df-share [hidden]{display:none!important}#df-share .s-head{display:flex;align-items:center;justify-content:space-between;min-height:44px}#df-share h2{margin:0;font-size:20px;font-weight:600;letter-spacing:0;text-transform:none;color:inherit}'
+'#df-share button{font-family:inherit;letter-spacing:0;text-transform:none;cursor:pointer;border:0;color:var(--app-ink,#f1f1f4)}#df-share .s-x{width:44px;height:44px;margin-right:-10px;border-radius:50%;background:none;font-size:26px;line-height:1;color:var(--app-muted,#a6a6ae)}'
+'#df-share .s-stage{display:flex;align-items:center;justify-content:center;height:min(48dvh,460px);margin:6px 0 14px;border-radius:16px;background:var(--app-field,#232328);overflow:hidden}#df-share .s-stage[data-look=clear]{background:#6d7278}'
+'#df-share .s-stage :is(img,canvas){display:block;max-width:calc(100% - 24px);max-height:calc(100% - 24px);-webkit-touch-callout:default}'
+'#df-share .s-looks{display:flex;padding:3px;border-radius:12px;background:var(--app-field,#232328)}#df-share .s-look{flex:1 1 auto;white-space:nowrap;min-height:44px;padding:0 4px;border-radius:9px;background:none;font-size:15px;font-weight:500;color:var(--app-muted,#a6a6ae)}#df-share .s-look[aria-pressed=true]{background:color-mix(in srgb,var(--app-ink,#f1f1f4) 15%,transparent);color:var(--app-ink,#f1f1f4);font-weight:600}'
+'#df-share .s-look[data-locked]::after{content:"";display:inline-block;width:13px;height:13px;margin-left:5px;vertical-align:-1px;background:currentColor;-webkit-mask:var(--s-lock) center/contain no-repeat;mask:var(--s-lock) center/contain no-repeat}#df-share{--s-lock:url("data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' viewBox=\'0 0 24 24\' fill=\'none\' stroke=\'%23000\' stroke-width=\'2.4\'%3E%3Crect x=\'5\' y=\'11\' width=\'14\' height=\'9\' rx=\'2\'/%3E%3Cpath d=\'M8 11V8a4 4 0 0 1 8 0v3\'/%3E%3C/svg%3E")}'
+'#df-share .s-note{margin:12px 0 0;font-size:14px;line-height:1.45;color:var(--app-muted,#a6a6ae);text-align:center}@media(max-height:620px){#df-share .s-stage{height:40dvh}}#df-share .s-note:empty{display:none}'
+'#df-share .s-acts{position:sticky;bottom:calc(-16px - env(safe-area-inset-bottom));margin:6px -18px calc(-16px - env(safe-area-inset-bottom));padding:8px 18px calc(16px + env(safe-area-inset-bottom));background:var(--app-surface,#19191d);display:grid;grid-template-columns:1fr 1fr;gap:8px}#df-share .s-acts button{min-height:50px;border-radius:12px;font-size:16px;font-weight:600;background:var(--app-field,#232328)}#df-share .s-acts .s-main{background:var(--app-action,#c4303f);color:#fff}#df-share .s-acts .s-wide{grid-column:1/-1}#df-share :focus-visible{outline:3px solid var(--app-accent,#ff8a82);outline-offset:2px}';

let last='',verified=false;
async function open(d){
  document.getElementById('df-share')?.remove();
  let refused=false;
  const pro=()=>{try{return !refused&&window.DevFitAuth?.isPro?.()===true;}catch(_){return false;}};
  const free=d.free||['light'],locked=id=>!free.includes(id)&&!pro();
  let look=last&&!locked(last)?last:'light',run=0,file=null,url='';
  const el=(tag,cls,text)=>{const e=document.createElement(tag);if(cls)e.className=cls;if(text!=null)e.textContent=text;if(tag==='button')e.type='button';return e;};
  const dlg=el('dialog');dlg.id='df-share';dlg.setAttribute('aria-labelledby','df-share-title');
  const style=el('style');style.textContent=CSS;
  const head=el('div','s-head'),h2=el('h2','','Share');h2.id='df-share-title';const x=el('button','s-x','×');x.setAttribute('aria-label','Close');head.append(h2,x);
  const stage=el('div','s-stage'),img=el('img');img.alt='Your card: '+[d.title,d.hero,...(d.rows||[]).map(r=>r.l+' '+r.v)].filter(Boolean).join(', ');img.hidden=true;
  let live=el('canvas');stage.append(live,img);
  const looks=el('div','s-looks');looks.setAttribute('role','group');looks.setAttribute('aria-label','Style');
  for(const [id,name] of LOOKS){const b=el('button','s-look',name);b.dataset.look=id;if(locked(id)){b.dataset.locked='';b.setAttribute('aria-label',name+', Pro');}b.onclick=()=>choose(id);looks.append(b);}
  const note=el('p','s-note');note.setAttribute('role','status');
  const acts=el('div','s-acts'),copy=el('button','s-main s-wide','Copy for Instagram'),share=el('button','','Share'),save=el('button','','Save'),unlock=el('button','s-main s-wide','Get Pro to use this style');acts.append(copy,unlock,share,save);
  dlg.append(style,head,stage,looks,note,acts);document.body.append(dlg);

  const canCopy=typeof ClipboardItem==='function'&&!!navigator.clipboard?.write;
  const fileName=()=>(d.name||'DevFit')+(look==='clear'?'_transparent':'')+'.png';
  const say=t=>{note.textContent=t;};
  function paint(){
    const id=++run,isLocked=locked(look);file=null;stage.dataset.look=look;
    looks.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',b.dataset.look===look));
    copy.hidden=look!=='clear'||!canCopy||isLocked;unlock.hidden=!isLocked;share.hidden=save.hidden=isLocked;share.className=copy.hidden&&!isLocked?'s-main':'';
    say(isLocked?'Preview only. This style is part of Pro.':look!=='clear'?'':canCopy?'Copy, open your story, tap the text tool and paste it on your photo.':'Save it, then add it to your story as a photo.');
    const c=draw(d,look,720);c.setAttribute('aria-hidden','true');live.replaceWith(c);live=c;img.hidden=true;
    if(isLocked)return;
    // The preview becomes the real file, so holding a finger on it saves the sharp one too.
    file=new Promise((done,fail)=>setTimeout(()=>{
      if(id!==run)return fail(new Error('replaced'));
      try{draw(d,look,OUT).toBlob(b=>b?done(b):fail(new Error('image')),'image/png');}catch(e){fail(e);}
    },30));
    file.then(b=>{if(id!==run||!dlg.isConnected)return;if(url)URL.revokeObjectURL(url);url=URL.createObjectURL(b);img.onload=()=>{if(id===run){img.hidden=false;live.hidden=true;}};img.src=url;},()=>{});
  }
  const ask=async id=>free.includes(id)||!!(await window.DevFitAuth?.requirePro?.());
  // The server confirms Pro in the background, so a changed page cannot keep these styles.
  const confirmPro=id=>{if(free.includes(id)||locked(id)||verified)return;verified=true;ask(id).then(ok=>{if(!ok){verified=false;refused=true;last='';if(dlg.isConnected)paint();}},()=>{verified=false;});};
  function choose(id){look=id;if(!locked(id))last=id;paint();confirmPro(id);}
  const failed=()=>say('Couldn’t make the picture. Please try again.');
  x.onclick=()=>dlg.close();
  dlg.addEventListener('click',e=>{if(e.target===dlg){const r=dlg.getBoundingClientRect();if(e.clientY<r.top||e.clientX<r.left||e.clientX>r.right||e.clientY>r.bottom)dlg.close();}});
  dlg.addEventListener('close',()=>{run++;if(url)URL.revokeObjectURL(url);dlg.remove();});
  // Page swipes must not fire while the sheet is open.
  for(const t of ['touchstart','touchmove','touchend'])dlg.addEventListener(t,e=>e.stopPropagation(),{passive:true});
  unlock.onclick=()=>ask(look).then(ok=>{if(ok){refused=false;paint();}});
  const download=b=>{if(typeof window.devfitDownloadBlob==='function')window.devfitDownloadBlob(b,fileName());else{const u=URL.createObjectURL(b),a=el('a');a.href=u;a.download=fileName();document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(u),60000);}};
  copy.onclick=()=>{
    if(!file)return;
    // Safari needs the picture as a promise, asked for inside the tap.
    navigator.clipboard.write([new ClipboardItem({'image/png':file})]).then(()=>say('Copied. In your story, tap the text tool and paste.'),()=>say('Copy didn’t work here. Use Share or Save instead.'));
  };
  share.onclick=async()=>{
    let b;try{b=await file;}catch(_){return failed();}
    const f=new File([b],fileName(),{type:b.type});
    // Only the picture: extra text or a link hides Instagram in some share menus.
    if(navigator.canShare?.({files:[f]}))try{await navigator.share({files:[f]});return;}catch(e){if(e?.name==='AbortError')return;}
    download(b);
  };
  save.onclick=async()=>{let b;try{b=await file;}catch(_){return failed();}download(b);};
  dlg.showModal();x.blur();
  await fonts();if(!dlg.isConnected)return;
  paint();confirmPro(look);
}
window.DevFitShare=Object.freeze({open,draw,fonts});
})();
