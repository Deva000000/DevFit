(function(){
  'use strict';
  const header=document.querySelector('.header,.coach-head');
  const auth=window.DevFitAuth;
  const account=()=>String(auth?.getUser()?.email||'').trim().toLowerCase();
  const owner=account();
  if(!header||!owner||!auth.getToken())return;
  const TTL=90_000,readKey='devfit_inbox_read_v1::'+owner,peekKey='devfit_inbox_peek_v1';
  const items=new Map(),seen=new Set(read(localStorage,readKey,[],Array.isArray).filter(x=>typeof x==='string').slice(-600));
  const actions={coach:['Open Coaching','coach.html?view=client'],billing:['View billing','settings.html#billing-history']};
  const labels={payment:'Payment',coach:'Coaching',record:'Training',program:'Access'};
  const numeric=new Intl.NumberFormat('en-MY',{maximumFractionDigits:2});
  const reps=n=>numeric.format(n)+(n===1?' rep':' reps');
  const recordScore=({unit,metric})=>unit==='kg'?numeric.format(metric)+' kg':reps(metric);
  let nextOffset=null,loadedAt=0,loading=false,checking=false,lastMissing=[];
  let revision=0;
  const same=()=>Boolean(owner===account()&&auth.getToken());
  function read(storage,key,fallback,valid=()=>true){
    try{const value=JSON.parse(storage.getItem(key));return valid(value)?value:fallback;}catch(_){return fallback;}
  }
  function el(type,className='',text=''){
    const node=document.createElement(type);if(className)node.className=className;if(text)node.textContent=text;return node;
  }
  function button(text,css=''){
    const b=el('button',css,text);b.type='button';return b;
  }
  async function request(op,options){
    if(!same())throw Error('Sign in again to view your notifications.');
    const controller=new AbortController();
    const timeout=setTimeout(()=>controller.abort(),10000);
    try{
      const response=await fetch('/api/data',{method:'POST',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+auth.getToken()},
        body:JSON.stringify({op,deviceId:localStorage.getItem('devfit_device_id'),...options})});
      const reply=await response.json();
      if(!same())throw Error('Sign in again to view your notifications.');
      if(!response.ok)throw Error(response.status===401||response.status===403?'Sign in again to view your notifications.':'Could not load this update. Please try again.');
      return reply;
    }finally{clearTimeout(timeout);}
  }
  const bell=button('','df-inbox-bell');
  bell.setAttribute('aria-label','Notifications');bell.setAttribute('aria-haspopup','dialog');
  bell.setAttribute('aria-expanded','false');bell.setAttribute('aria-controls','df-notification-inbox');
  const ns='http://www.w3.org/2000/svg',icon=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
  icon.setAttribute('viewBox','0 0 24 24');icon.setAttribute('aria-hidden','true');
  path.setAttribute('d','M18 8a6 6 0 1 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9m-8 12a2 2 0 0 0 4 0');icon.append(path);
  const dot=el('span','df-inbox-dot');dot.hidden=true;dot.setAttribute('aria-hidden','true');bell.append(icon,dot);
  const dialog=el('dialog','df-inbox');
  dialog.id='df-notification-inbox';dialog.setAttribute('aria-labelledby','df-inbox-title');
  if(typeof dialog.showModal!=='function')return;
  const title=el('h2','','Notifications');title.id='df-inbox-title';
  const close=button('×','df-inbox-close');close.setAttribute('aria-label','Close notifications');
  close.autofocus=true;close.onclick=()=>dialog.close();
  const top=el('div','df-inbox-top');top.append(title,close);
  const tools=el('div','df-inbox-tools');
  const mark=button('Mark all read'),refresh=button('Refresh');
  tools.append(mark,refresh);
  const status=el('p','df-inbox-status');status.setAttribute('role','status');
  const list=el('ul','df-inbox-list');
  const more=button('Load older payments','df-inbox-more');more.hidden=true;
  dialog.append(top,tools,status,list,more);
  header.append(bell);header.classList.add('df-inbox-ready');document.body.append(dialog);

  function unread(unseen,store=true){
    if(!same())unseen=false;
    dot.hidden=!unseen;
    bell.setAttribute('aria-label',unseen?'Notifications, unread updates':'Notifications');
    if(store)try{sessionStorage.setItem(peekKey,JSON.stringify({owner,unseen,at:Date.now()}));}catch(_){}
  }
  function markRead(ids,repaint=true){
    for(const id of ids){seen.delete(id);seen.add(id);}
    try{localStorage.setItem(readKey,JSON.stringify([...seen].slice(-600)));}catch(_){}
    if(repaint)render();
    else unread([...items.keys()].some(id=>!seen.has(id)));
  }
  function snapshot(){
    return read(sessionStorage,peekKey,null,x=>x?.owner===owner&&Date.now()>=x.at&&Date.now()-x.at<TTL);
  }
  async function peek(){
    if(!same()||checking||document.hidden||dialog.open)return;
    const cached=snapshot();if(cached){unread(cached.unseen,false);return;}
    const g=revision;
    checking=true;
    try{
      const feed=await request('notificationInbox',{mode:'peek'});
      if(same()&&g===revision&&!dialog.open)unread(feed.items.some(item=>!seen.has(item.id))||[...items.keys()].some(id=>!seen.has(id)));
    }catch(_){}finally{checking=false;}
  }
  function when(value){
    const hasTime=value.includes('T'),d=new Date(value);
    return Number.isNaN(d.getTime())?'':new Intl.DateTimeFormat('en-MY',{dateStyle:'medium',...(hasTime?{timeStyle:'short'}:{}),timeZone:hasTime?'Asia/Kuala_Lumpur':'UTC'}).format(d);
  }
  async function invoice(item,c){
    c.disabled=true;status.textContent='Preparing your invoice…';
    try{
      const data=await request('paymentInvoice',{orderId:item.orderId});
      if(typeof data.pdf!=='string'||data.pdf.length>2_000_000||!/^[-a-z0-9_]+\.pdf$/i.test(data.filename||''))throw Error('This invoice could not be downloaded.');
      const blob=new Blob([Uint8Array.from(atob(data.pdf),x=>x.charCodeAt(0))],{type:'application/pdf'});
      if(typeof window.devfitDownloadBlob==='function')window.devfitDownloadBlob(blob,data.filename);
      else{
        const url=URL.createObjectURL(blob),a=el('a');
        a.href=url;a.download=data.filename;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);
      }
      markRead([item.id]);status.textContent='Invoice downloaded.';
    }catch(e){status.textContent=e.message;}finally{c.disabled=false;}
  }
  // The studio is loaded only when someone shares from the bell. It shows this record and nothing else.
  let studio=null;
  const shareStudio=()=>window.DevFitShare?Promise.resolve():studio||=new Promise((done,fail)=>{
    const s=el('script');s.src='share-card.js';s.onload=done;s.onerror=()=>{studio=null;s.remove();fail(Error('offline'));};document.head.append(s);
  });
  async function shareRecord(item,control,feedback){
    if(!same()||control.disabled)return;
    control.disabled=true;feedback.textContent='';
    try{
      await shareStudio();if(!same()||!dialog.open)return;
      const {exercise,metric,unit,sets}=item.scorecard,name=String(exercise).replace(/\s+/g,' ').trim().slice(0,90);
      const best=unit==='kg'&&Array.isArray(sets)?sets.find(s=>s.weight===metric):null;
      const slug=name.normalize('NFKD').replace(/[^a-z0-9]+/gi,'-').replace(/^-+|-+$/g,'').slice(0,48)||'record';
      window.DevFitShare.open({name:'DevFit_PR_'+slug+(/^\d{4}-\d{2}-\d{2}$/.test(item.when)?'_'+item.when:''),free:['light','clear'],
        title:name,hero:recordScore(item.scorecard),note:'New personal record',rows:best?[{l:'Reps',v:numeric.format(best.reps)}]:[]});
    }catch(_){feedback.textContent='Couldn’t open the card. Check your connection and try again.';}
    finally{control.disabled=false;}
  }
  function recordCard(item){
    const {exercise,metric,unit,sets}=item.scorecard;
    const card=el('div','df-pr-card');
    const lead=el('div','df-pr-lead');
    const message=el('div');
    message.append(el('h3','df-pr-exercise',exercise),el('p','df-pr-achievement','Achieved a new personal record'));
    const score=el('strong','df-pr-score',recordScore(item.scorecard));
    lead.append(message,score);card.append(lead);
    const rows=Array.isArray(sets)?sets:[];
    const setList=rows=>{
      const list=el('ul','df-pr-sets');list.setAttribute('aria-label','Logged sets');
      for(const s of rows){
        const row=el('li','df-pr-set');
        row.append(el('span','df-pr-set-label','Set '+s.number),el('span','df-pr-reps',reps(s.reps)));
        const different=unit==='kg'?s.weight!==metric:s.weight>0;
        if(different)row.append(el('span','df-pr-set-weight',s.weight>0?numeric.format(s.weight)+' kg':'Bodyweight'));
        list.append(row);
      }
      return list;
    };
    if(rows.length)card.append(setList(rows.slice(0,4)));
    if(rows.length>4){
      const more=el('details','df-pr-more');
      more.append(el('summary','','Show '+(rows.length-4)+' more '+(rows.length===5?'set':'sets')),setList(rows.slice(4)));
      card.append(more);
    }
    const controls=el('div','df-pr-controls'),share=button('Share card','df-pr-share'),feedback=el('p','df-pr-feedback');
    feedback.setAttribute('role','status');share.onclick=()=>shareRecord(item,share,feedback);
    controls.append(share,feedback);card.append(controls);
    return card;
  }
  function render(){
    const ordered=[...items.values()].sort((a,b)=>Date.parse(b.when)-Date.parse(a.when)||a.id.localeCompare(b.id));
    list.replaceChildren(...ordered.map(item=>{
      const row=el('li','df-inbox-item'+(seen.has(item.id)?'':' is-unread'));
      const meta=el('div','df-inbox-meta');
      const stamp=el('time','',when(item.when));stamp.dateTime=item.when;
      meta.append(el('span','',labels[item.kind]||'Update'),stamp);
      row.append(meta);
      if(item.kind==='record'&&item.scorecard){
        row.classList.add('df-inbox-pr');
        row.append(recordCard(item));return row;
      }
      row.append(el('strong','',item.title),el('p','',item.detail));
      if(item.action==='invoice'){
        const link=button('Download invoice','df-inbox-action');link.onclick=()=>invoice(item,link);row.append(link);
      }else if(item.action==='link'&&/^\/[a-z-]+$/.test(item.href||'')){
        const link=el('a','df-inbox-action','Open');link.href=item.href;row.append(link);
      }else if(Object.hasOwn(actions,item.action)){
        const [label,href]=actions[item.action],link=el('a','df-inbox-action',label);
        link.href=href;link.onclick=()=>{markRead([item.id],false);dialog.close();};row.append(link);
      }
      return row;
    }));
    mark.disabled=!ordered.some(item=>!seen.has(item.id));
    unread(!mark.disabled);
    more.hidden=nextOffset===null;
  }
  async function load(older=false){
    if(loading||!same()||(older&&nextOffset===null))return;
    loading=true;revision++;refresh.disabled=true;more.disabled=true;
    status.textContent=older?'Loading older payments…':'Loading notifications…';
    try{
      const feed=await request('notificationInbox',older?{mode:'older',offset:nextOffset}:{mode:'full'});
      if(!older){
        items.clear();
        loadedAt=Date.now();
      }
      for(const item of feed.items)if(typeof item.id==='string'&&typeof item.when==='string')items.set(item.id,item);
      nextOffset=feed.nextOffset;
      lastMissing=older?lastMissing:feed.missing;
      render();
      status.textContent=lastMissing.length?'Some updates couldn’t load: '+lastMissing.join(', ')+'. Tap Refresh to retry.':items.size?'':'You’re all caught up. New activity will appear here.';
    }catch(e){status.textContent='Could not load notifications. Tap Refresh to retry.';}
    finally{loading=false;refresh.disabled=false;more.disabled=false;}
  }
  mark.onclick=()=>markRead(items.keys());refresh.onclick=()=>load();more.onclick=()=>load(true);
  bell.onclick=()=>{
    if(!same()||dialog.open)return;
    dialog.showModal();bell.setAttribute('aria-expanded','true');
    if(!loadedAt||Date.now()-loadedAt>30000)load();
  };
  dialog.addEventListener('close',()=>{bell.setAttribute('aria-expanded','false');if(same())bell.focus();});
  dialog.addEventListener('click',e=>{
    if(e.target!==dialog)return;
    const r=dialog.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)dialog.close();
  });
  window.addEventListener('storage',e=>{
    if(e.key==='devfit_user'&&!same()){
      items.clear();list.replaceChildren();dialog.close();bell.hidden=true;unread(false,false);return;
    }
    if(e.key===readKey&&same()){
      seen.clear();for(const id of read(localStorage,readKey,[],Array.isArray).slice(-600))if(typeof id==='string')seen.add(id);
      if(loadedAt)render();
    }
  });
  window.addEventListener('pagehide',()=>{if(dialog.open)dialog.close();});
  window.addEventListener('pageshow',e=>{if(e.persisted)peek();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)peek();});
  setInterval(peek,TTL+Math.round(Math.random()*20000));
  peek();
})();
