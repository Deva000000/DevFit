(function(){
  'use strict';
  const $=x=>document.getElementById(x);
  const root=$('coach-content'),notice=$('coach-status'), tabs=$('coach-tabs');
  const api=window.DevFitCoach;
  const bridge=window.DevFitCoachPlan;
  const week=window.DevFitCoachWeek;
  const clientView=new URLSearchParams(location.search).get('view')==='client';
  let returning=new URLSearchParams(location.search).get('planDraft');
  const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const scopes={workouts:['Workouts','Exercises, sets and reps'],nutrition:['Food','Daily calories and macros'],checkins:['Check-ins','Weight, steps and sleep']};
  const trainedToday={logged:'Trained today',missing:'No workout logged today',rest:'Rest day',not_shared:'Not sharing workouts'};
  const number=(v,suffix='')=>v==null?'—':Number(v).toLocaleString('en-MY',{maximumFractionDigits:2})+suffix;
  const plural=(n,word)=>n+' '+word+(n===1?'':'s');
  const firstName=name=>/@/.test(name)?'your client':String(name).trim().split(/\s+/)[0];
  const shortDay=day=>new Date(day+'T12:00:00Z').toLocaleDateString('en-GB',{weekday:'short',day:'numeric',month:'short',timeZone:'UTC'});
  const blankPlan=()=>({schedule:days.map(()=>({name:'',exercises:[]})),nutrition:{kcal:null,protein:null,carbs:null,fat:null,guide:''},steps:8000,sleepMinutes:450,workoutNotes:''});
  // Views: dashboard (Overview), clients (list), client (one person), setup (Plans).
  let home, roster=[], overview=null, view=returning?'setup':'dashboard', date='', selected=returning, epoch=0, inviteOpen=false, mutating=false;
  let workspaceRead=null, libraryRead=false;
  let setupDraft=null,setupRevision=null,setupClient=null,setupDay=0,setupDirty=false;

  // All client content and messages are text nodes, never markup.
  function el(tag,attrs={},...children){
    const node=document.createElement(tag);
    for(const [k,v] of Object.entries(attrs)){
      if(v==null)continue;
      if(k==='class')node.className=v;
      else if(k.startsWith('on'))node.addEventListener(k.slice(2),v);
      else if(k==='checked'||k==='value'||k==='disabled')node[k]=v;
      else node.setAttribute(k,v);
    }
    for(const c of children.flat(Infinity))if(c!=null&&c!==false)node.append(c instanceof Node?c:document.createTextNode(String(c)));
    return node;
  }
  const fill=(node,...xs)=>node.replaceChildren(...xs.flat(Infinity).filter(x=>x!=null&&x!==false));
  const muted=(...s)=>el('p',{class:'coach-muted'},...s);
  const panel=(...xs)=>el('section',{class:'coach-panel'},...xs);
  const h=(s,level=2)=>el('h'+level,{},s);
  const btn=(s,onclick,primary=false,extra={})=>el('button',{type:'button',onclick,class:primary?'coach-primary':'',...extra},s);
  const textBtn=(s,onclick,extra={})=>btn(s,onclick,false,{class:'coach-text',...extra});
  const submit=(s,extra={})=>el('button',{type:'submit',class:'coach-primary',...extra},s);
  const label=(s,input)=>el('label',{class:'coach-label'},s,input);
  const field=(s,attrs={})=>{const input=el('input',attrs);return [label(s,input),input];};
  const textarea=(s,value='',max=1800)=>{const input=el('textarea',{maxlength:max,value});return [label(s,input),input];};
  const actions=(...xs)=>el('div',{class:'coach-actions'},...xs);
  const head=(title,side,level=2)=>el('div',{class:'coach-card-head'},h(title,level),typeof side==='string'?el('span',{class:'coach-side'},side):side);
  const detail=(name,value)=>el('div',{class:'coach-line'},el('span',{},name),el('strong',{},value));
  function icon(path,name){
    const ico=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const p=document.createElementNS(ico.namespaceURI,'path');
    ico.setAttribute('viewBox','0 0 24 24');ico.setAttribute('class',name);ico.setAttribute('aria-hidden','true');
    p.setAttribute('d',path);ico.append(p);return ico;
  }
  const chevron=()=>icon('m9 6 6 6-6 6','coach-chevron');
  const fold=(title,note,...body)=>el('details',{class:'coach-panel coach-fold'},
    el('summary',{},el('span',{},el('strong',{},title),note?el('small',{},note):null),chevron()),...body);
  // A short labelled bar. The words carry the value; the bar is decoration.
  function meter(name,value,goal,text,limit=false){
    const share=goal?Math.max(0,Math.min(100,(value||0)/goal*100)):0;
    return el('div',{class:'coach-meter'+(!goal||share<100?'':limit&&value>goal*1.1?' is-over':' is-met')},el('span',{},name),el('strong',{},text),
      goal?el('i',{'aria-hidden':'true'},el('b',{style:'width:'+share+'%'})):null);
  }
  const minDay=()=>new Date(Date.parse(home.today)-90*86400000).toISOString().slice(0,10);
  // Results stay long enough to read; problems stay until the next action.
  let noteTimer=0;
  function say(text,keep=false){
    clearTimeout(noteTimer);notice.textContent=text;
    if(text&&!keep)noteTimer=setTimeout(()=>{notice.textContent='';},5000);
  }
  notice.addEventListener('click',()=>say(''));
  const fail=e=>say(e.message||'Something went wrong. Please try again.',true);
  async function write(control,fn,onError=fail){
    if(mutating)return;
    mutating=true;if(control)control.disabled=true;say('Saving…',true);
    try{await fn();}
    catch(e){onError(e);}
    finally{mutating=false;if(control)control.disabled=false;}
  }
  function leaveDraft(nextClient=selected,nextView=view){
    if(setupDirty&&(view!==nextView||selected!==nextClient)&&!confirm('Leave without sending this plan? Your changes will be lost.'))return false;
    if(view!==nextView||selected!==nextClient){
      if(setupClient)bridge.clear(setupClient);
      if(new URLSearchParams(location.search).has('planDraft'))history.replaceState(null,'',location.pathname);
      returning=null;setupDirty=false;setupClient=null;setupDraft=null;
    }
    return true;
  }
  function switchView(next,client=selected){
    if(mutating||(next===view&&client===selected)||!leaveDraft(client,next))return;
    if(next!=='clients')inviteOpen=false;
    if(next!=='client')date=home.today;
    view=next;selected=client;draw();scrollTo(0,0);
  }
  async function boot(message=''){
    const g=++epoch;
    try{
      const next=await api.request('home');
      if(g!==epoch)return;
      const followedToday=!date||date===home?.today;
      api.rememberNavigation({trainer:next.trainer,client:next.connection||next.invites?.length,
        news:next.connection?api.newsOf(next.connection):next.invites?.length?'invite':''});
      home=next;if(followedToday)date=home.today;
      await draw(message);
    }catch(e){if(g===epoch){root.replaceChildren(btn('Try again',()=>boot()));fail(e);}}
  }
  function trainerHeader(){
    const on=Boolean(home.trainer&&!clientView);
    tabs.hidden=!on;
    $('coach-client-open').hidden=!(on&&(home.connection||home.invites?.length));
    $('coach-heading').textContent=home.trainer&&clientView?'My trainer':'Coaching';
    $('coach-team').textContent=on?(home.trainer.team||'Set up your team'):(home.connection?'Coached by '+home.connection.team:'');
    const tab=view==='client'?'clients':view;
    for(const b of tabs.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.view===tab));
    return on;
  }
  async function draw(message=''){
    if(!home)return;
    const g=++epoch;
    workspaceRead?.abort();
    const read=workspaceRead=new AbortController();
    say(message);
    if(!trainerHeader()){renderClient();return;}
    try{
      if(!setupDirty&&!root.childElementCount)root.replaceChildren(muted('Loading your clients…'));
      else root.setAttribute('aria-busy','true');
      // The week is optional: without it the roster still shows today's status.
      const [rows,seven]=await Promise.all([api.request('roster',{day:home.today},read.signal),
        view==='setup'?null:api.request('overview',{},read.signal).catch(()=>null)]);
      if(g!==epoch)return;
      roster=rows.clients||[];
      if(view!=='setup')overview=Array.isArray(seven?.clients)?seven:null;
      const live=roster.filter(c=>c.state==='active');
      if(!live.some(c=>c.id===selected)){
        const lost=view==='client'&&selected;
        selected=live[0]?.id||null;
        if(lost){view='clients';trainerHeader();}
      }
      const client=live.find(c=>c.id===selected);
      if(view==='dashboard')root.replaceChildren(...overviewPanels(live));
      else if(view==='clients')root.replaceChildren(...clientPanels(live));
      else if(!client)root.replaceChildren(emptyTeam());
      else{
        const record=await api.request('day',{id:client.id,day:view==='setup'?home.today:date},read.signal);
        if(g!==epoch)return;
        if(!api.sameAccount()){root.replaceChildren();return;}
        root.replaceChildren(...(view==='setup'?planPanels(client,record,live):clientDetail(client,record)));
      }
      root.removeAttribute('aria-busy');
    }catch(e){
      if(g!==epoch)return;
      root.removeAttribute('aria-busy');
      // Do not retain another client's data after an access failure.
      if(e.code==='forbidden'||e.code==='not_found'){
        tabs.hidden=true;inviteOpen=false;$('coach-team').textContent='';setupDraft=null;setupClient=null;setupDirty=false;
      }
      roster=[];overview=null;
      root.replaceChildren(btn('Refresh',()=>boot()));fail(e);
    }finally{
      if(workspaceRead===read)workspaceRead=null;
    }
  }

  // ---------- Trainer: overview ----------
  function emptyTeam(){
    const ready=Boolean(home.trainer.team);
    return panel(h(ready?'Add your first client':'Set up your team'),
      muted(ready?'Invite them by their DevFit email. Once they join, you can send a plan and follow their week here.':'Your clients see your team name when you invite them.'),
      actions(btn(ready?'Invite a client':'Add team name',()=>{inviteOpen=ready;switchView('clients');},true)));
  }
  const weekOf=id=>overview?.clients.find(c=>c.id===id)||null;
  const sharedScopes=c=>c.sharedFrom?c.scopes:{workouts:false,nutrition:false,checkins:false};
  function overviewPanels(live){
    if(!live.length)return [emptyTeam()];
    const rows=live.map(c=>{const w=weekOf(c.id);return {c,w,state:w?week.attention(w,overview.today):null};});
    const count=level=>rows.filter(r=>r.state?.level===level).length;
    const out=[panel(el('div',{class:'coach-stats'},[
      [live.length,live.length===1?'Client':'Clients'],
      ...(overview?[[count('attention'),'Need attention']]:[]),
      [live.filter(c=>c.training==='logged').length,'Trained today']
    ].map(([n,name])=>el('div',{},el('strong',{},n),el('span',{},name)))))];
    if(!overview){
      out.push(el('div',{class:'coach-list'},rows.map(({c})=>clientCard(c,null,null))),
        muted('Weekly progress is not available right now. Today’s workout status is shown instead.'));
      return out;
    }
    for(const [level,title] of [['attention','Needs attention'],['setup','Getting started'],['ok','On track']]){
      const group=rows.filter(r=>r.state.level===level);
      if(group.length)out.push(el('section',{class:'coach-group'},h(title),el('div',{class:'coach-list'},group.map(r=>clientCard(r.c,r.w,r.state)))));
    }
    out.push(muted('Last 7 days, Malaysia time. Only what each client chose to share is counted.'));
    return out;
  }
  const short={workouts:'Workouts',diet:'Diet',steps:'Steps',sleep:'Sleep'};
  function clientCard(c,w,state){
    const scores=w&&w.sharedFrom?week.score(w.plan,w.days,w.scopes):null;
    const card=btn('',()=>state?.action==='plan'?switchView('setup',c.id):switchView('client',c.id),false,{class:'coach-panel coach-client-card'});
    card.append(el('span',{class:'coach-client-name'},el('strong',{},c.name),chevron()),
      el('span',{class:'coach-reason'+(state?.level==='attention'?' is-warn':state?.level==='ok'?' is-ok':'')},state?state.reasons.join(' · '):trainedToday[c.training]||'—'));
    if(scores&&state.level!=='setup')card.append(el('span',{class:'coach-meters'},scores.map(r=>meter(short[r.key],r.done,r.goal,week.summary(r)))));
    return card;
  }

  // ---------- Trainer: clients ----------
  function clientPanels(live){
    const out=[],pending=roster.filter(r=>r.state==='invited');
    if(!home.trainer.team)return [profilePanel(true)];
    out.push(invitationPanel(pending,live.length));
    if(live.length)out.push(el('section',{class:'coach-group'},h('Your clients'),panel(live.map(c=>{
      const row=btn('',()=>switchView('client',c.id),false,{class:'coach-row'});
      row.append(el('span',{},el('strong',{},c.name),el('small',{},c.email)),chevron());return row;
    }))));
    out.push(profilePanel(false));
    return out;
  }
  function invitationPanel(pending,active){
    const used=pending.length+active,controls=el('div',{id:'coach-invitation-controls'});
    const open=btn('Invite',()=>{if(mutating)return;inviteOpen=true;paint();controls.querySelector('input')?.focus();},true,
      {'aria-expanded':'false','aria-controls':controls.id});
    function paint(){
      open.hidden=inviteOpen;open.setAttribute('aria-expanded',String(inviteOpen));
      controls.replaceChildren(...(inviteOpen?[invitationForm(()=>{inviteOpen=false;paint();open.focus();})]:[]));
    }
    paint();
    return panel(head('Invite a client',open),muted(used+' of '+home.trainer.seats+' places used'),controls,
      pending.map(c=>el('div',{class:'coach-line coach-pending'},el('span',{},el('strong',{},c.email),el('small',{},'Waiting for them to join')),
        textBtn('Cancel',async e=>{
          const control=e.currentTarget;
          if(confirm('Cancel the invitation for '+c.email+'?'))await write(control,async()=>{await api.request('disconnect',{id:c.id});await draw('Invitation cancelled.');});
        },{'aria-label':'Cancel invitation for '+c.email}))));
  }
  function invitationForm(onClose){
    const [entry,input]=field('Client’s DevFit email',{type:'email',required:'',maxlength:254,autocomplete:'off',inputmode:'email'});
    const send=submit('Send invitation');
    const feedback=el('p',{class:'coach-feedback',role:'alert',id:'coach-invite-feedback',hidden:''});
    input.setAttribute('aria-describedby',feedback.id);
    input.addEventListener('input',()=>{feedback.hidden=true;input.removeAttribute('aria-invalid');});
    return el('form',{class:'coach-form-stack',onsubmit:async e=>{
      e.preventDefault();feedback.hidden=true;input.removeAttribute('aria-invalid');
      await write(send,async()=>{
        const result=await api.request('invite',{email:input.value});
        inviteOpen=false;
        await draw(result.already?'This client is already invited or connected.':'Invitation sent. They will see it in Coaching in their DevFit app.');
      },error=>{
        say('');feedback.textContent=error.message;feedback.hidden=false;
        if(error.code==='invite_email'||error.code==='self_invite'){input.setAttribute('aria-invalid','true');input.focus();}
      });
    }},entry,feedback,actions(send,btn('Close',()=>{if(!mutating)onClose();})));
  }
  function profilePanel(open){
    const t=home.trainer;
    const [team,name]=field('Team name',{maxlength:60,minlength:2,required:'',value:t.team,autocomplete:'organization'});
    const feedback=el('p',{class:'coach-feedback',role:'alert',id:'coach-profile-feedback',hidden:''});
    name.setAttribute('aria-describedby',feedback.id);
    name.addEventListener('input',()=>{feedback.hidden=true;name.removeAttribute('aria-invalid');});
    const send=submit('Save');
    const form=el('form',{class:'coach-form-stack',onsubmit:async e=>{e.preventDefault();
      feedback.hidden=true;name.removeAttribute('aria-invalid');
      await write(send,async()=>{await api.request('profile',{team:name.value});await boot('Team name saved.');},error=>{
        say('');feedback.textContent=error.message;feedback.hidden=false;
        if(error.code==='profile_team'){name.setAttribute('aria-invalid','true');name.focus();}
      });
    }},muted('Clients see this name. Your personal contact details stay private.'),team,feedback,actions(send));
    return open?panel(h('Set up your team'),form):fold('Team name',t.team,form);
  }

  // ---------- Seven-day grid, shared by both sides ----------
  const CELL={met:['m6 12.5 4 4 8-9','On target'],part:[null,'Logged, off target'],logged:[null,'Logged'],due:[null,'Still open today'],open:[null,'Not logged'],rest:[null,'Rest day'],private:[null,'Not shared']};
  function weekGrid(plan,list,sharing){
    const scores=week.score(plan,list,sharing),used=new Set(scores.filter(r=>r.shared).flatMap(r=>r.cells));
    const line=(name,cells,extra='')=>el('div',{class:'coach-week-row'+extra},name,cells);
    return el('div',{class:'coach-week'},
      line(el('span'),list.map((d,i)=>el('span',{class:'coach-week-day'+(i===list.length-1?' is-today':''),'aria-hidden':'true'},days[week.weekday(d.day)][0])),' coach-week-head'),
      scores.map(r=>line(el('span',{class:'coach-week-name'},el('strong',{},r.label),el('small',{},week.summary(r))),
        r.shared?r.cells.map((state,i)=>el('span',{class:'coach-cell is-'+state,role:'img','aria-label':days[week.weekday(list[i].day)]+': '+CELL[state][1]},
          state==='met'?icon(CELL.met[0],'coach-tick'):null)):null)),
      el('p',{class:'coach-legend'},['met','part','logged','due','rest'].filter(k=>used.has(k)).map(k=>el('span',{},el('span',{class:'coach-cell is-'+k,'aria-hidden':'true'},k==='met'?icon(CELL.met[0],'coach-tick'):null),CELL[k][1]))),
      scores[1].shared&&scores[1].goal?muted('A diet day counts when calories are within 10% of the target and protein reaches 90%.'):null);
  }

  // ---------- Trainer: one client ----------
  function formatSet(set){
    if(set.reps!=null)return number(set.reps)+' × '+(set.weight==null?'bodyweight':number(set.weight,' kg'));
    return [set.min!=null?number(set.min,' min'):'',set.km!=null?number(set.km,' km'):''].filter(Boolean).join(' · ');
  }
  function clientDetail(client,record){
    const w=weekOf(client.id),state=w?week.attention(w,overview.today):null,change=w?week.weightChange(w.days):null;
    const {shared,workouts,nutrition,checkin,freshness}=record;
    const summary=panel(head(client.name,btn('Edit plan',()=>switchView('setup',client.id),true)),
      el('p',{class:'coach-reason'+(state?.level==='attention'?' is-warn':state?.level==='ok'?' is-ok':'')},state?state.reasons.join(' · '):trainedToday[client.training]||''),
      w?.sharedFrom?weekGrid(w.plan,w.days,sharedScopes(w)):null,
      change!==null?muted('Weight '+(change===0?'unchanged':(change>0?'up ':'down ')+number(Math.abs(change),' kg'))+' over 7 days'):null);

    const [review,input]=textarea('Message to '+firstName(client.name),'',2000);input.required=true;input.placeholder='What went well? What should change next?';
    const send=submit('Send feedback');
    let reviewRequest=null, previousNote='';
    const form=el('form',{class:'coach-form-stack',onsubmit:async e=>{
      e.preventDefault();if(!input.value.trim())return;
      if(input.value!==previousNote){reviewRequest=crypto.randomUUID();previousNote=input.value;}
      await write(send,async()=>{await api.request('review',{id:client.id,day:record.day,note:input.value,requestId:reviewRequest});await draw('Feedback sent to '+client.name+'.');});
    }},review,actions(send));

    const picker=el('input',{type:'date','aria-label':'Day',value:date,min:minDay(),max:home.today,
      onchange:e=>{if(e.target.value&&e.target.checkValidity()){date=e.target.value;draw();}}});
    const last=Object.values(freshness||{}).filter(Boolean).sort().at(-1);
    const block=(title,on,body)=>el('section',{class:'coach-block'},h(title,3),on?body:muted('Not shared for this day.'));
    const log=panel(head('Daily log',picker),
      block('Workout',shared.workouts,workouts?.length?workouts.map(x=>detail(x.name,x.sets.map(formatSet).join(' · '))):muted('No workout logged.')),
      block('Food',shared.nutrition,nutrition?[detail('Calories',number(nutrition.kcal,' kcal',true)),detail('Protein',number(nutrition.protein,' g')),detail('Carbs',number(nutrition.carbs,' g')),detail('Fat',number(nutrition.fat,' g'))]:muted('No food logged.')),
      block('Check-in',shared.checkins,[detail('Weight',number(checkin?.weight,' kg')),detail('Steps',number(checkin?.steps)),detail('Sleep',number(checkin?.sleep,' h'))]),
      last?muted('Last update from their phone: '+new Date(last).toLocaleString('en-GB',{timeZone:'Asia/Kuala_Lumpur',day:'numeric',month:'short',hour:'numeric',minute:'2-digit'})):null);

    return [btn('All clients',()=>switchView('clients'),false,{class:'coach-back'}),summary,
      panel(h('Feedback'),muted('Shows in their Coaching tab, for '+shortDay(record.day)+'.'),form,reviewNotes(record.reviews)),log,
      actions(textBtn('Remove client',async e=>{
        const control=e.currentTarget;
        if(confirm('Remove '+client.name+'? You will stop seeing their logs and they will stop seeing your plan.'))await write(control,async()=>{
          await api.request('disconnect',{id:client.id});view='clients';selected=null;await draw('Client removed.');
        });
      },{class:'coach-text is-danger'}))];
  }
  const reviewNotes=(reviews,newer='')=>(reviews||[]).map(r=>el('div',{class:'coach-note'},
    el('span',{class:'coach-note-day'},shortDay(r.day),newer!==null&&r.created_at>newer?el('b',{class:'coach-new'},'New'):null),el('p',{class:'coach-notes'},r.note)));

  // ---------- Trainer: plans ----------
  // Saved programs live in the trainer's own Training and Nutrition documents.
  const LIBRARY={training:['workouts','devfitTrainingV1','planLibrary'],diet:['nutrition','devfitNutritionV2','dietPlans']};
  function libraryDoc(kind){
    const raw=localStorage.getItem(LIBRARY[kind][1]),doc=raw?JSON.parse(raw):{};
    if(!doc||typeof doc!=='object'||Array.isArray(doc))throw Error('Your library could not be read on this device.');
    return doc;
  }
  function library(kind){
    try{const list=libraryDoc(kind)[LIBRARY[kind][2]];return Array.isArray(list)?list:[];}catch(_){return [];}
  }
  const loadedWorkouts=item=>item.plan?.workouts||[];
  const mealTotals=meals=>(meals||[]).flatMap(m=>m?.items||[]).reduce((t,it)=>{for(const k of ['cal','p','c','f'])t[k]+=Number(it?.[k])||0;return t;},{cal:0,p:0,c:0,f:0});
  const grams=t=>'P '+number(Math.round(t.p))+' · C '+number(Math.round(t.c))+' · F '+number(Math.round(t.f));
  function saveTemplate(kind,entry){
    const [type,key,list]=LIBRARY[kind],doc=libraryDoc(kind);
    if(!Array.isArray(doc[list]))doc[list]=[];
    doc[list].unshift({id:crypto.randomUUID(),savedAt:Date.now(),...entry});
    localStorage.setItem(key,JSON.stringify(doc));
    window.DevFitDB?.cloudSave(type,doc);
  }
  function sheet(title,lead){
    const body=el('div',{class:'coach-sheet-body'});
    const box=el('dialog',{class:'coach-sheet','aria-label':title},
      el('div',{class:'coach-card-head'},h(title),btn('Close',()=>box.close(),false,{class:'coach-text'})),lead?muted(lead):null,body);
    box.addEventListener('close',()=>box.remove());
    box.addEventListener('click',e=>{if(e.target===box)box.close();});
    document.body.append(box);box.showModal();
    return {box,body};
  }
  function nameSheet(title,value,save){
    const {box,body}=sheet(title,'Saved to your own library, ready for your next client.');
    const [entry,input]=field('Name',{maxlength:50,required:'',value});
    const feedback=el('p',{class:'coach-feedback',role:'alert'});
    body.append(el('form',{class:'coach-form-stack',onsubmit:e=>{
      e.preventDefault();const name=input.value.trim();if(!name)return;
      try{save(name);box.close();say('“'+name+'” saved to your library.');}
      catch(_){feedback.textContent='Could not save on this device. Free up storage and try again.';}
    }},entry,feedback,submit('Save to library')));
    input.select();
  }
  const pick=(title,note,onclick,disabled)=>{
    const row=btn('',onclick,false,{class:'coach-row',disabled:Boolean(disabled)});
    row.append(el('span',{},el('strong',{},title),el('small',{},note)),chevron());return row;
  };
  function trainingLibrary(apply){
    const {box,body}=sheet('Choose a program');
    const list=()=>{
      const own=library('training'),ready=[2,3,4].map(n=>window.DevFitStarter?.workoutPlan(n,()=>crypto.randomUUID())).filter(Boolean).map(plan=>({name:plan.workouts.length+' days a week',plan}));
      const row=item=>{
        const n=loadedWorkouts(item).length,moves=loadedWorkouts(item).reduce((a,w)=>a+(w?.exercises?.length||0),0);
        const why=!n?'No workouts inside':n>7?'More than 7 workouts':loadedWorkouts(item).some(w=>w?.exercises?.length>12)?'A workout has more than 12 exercises':'';
        return pick(item.name||'Program',why||plural(n,'workout')+' · '+plural(moves,'exercise'),()=>choose(item),why);
      };
      body.replaceChildren(...(own.length?[h('Your programs',3),...own.map(row)]
        :[muted('You have no saved programs yet. In Training, open Edit plan and tap Save current plan. It will appear here for every client.')]),
        h('DevFit ready-made',3),...ready.map(row));
    };
    function choose(item){
      const workouts=loadedWorkouts(item),spread=week.spread(workouts.length);
      const selects=workouts.map((w,i)=>el('select',{'aria-label':'Day for '+(w.name||'workout '+(i+1))},days.map((d,n)=>{
        const option=el('option',{value:n},d);if(n===spread[i])option.setAttribute('selected','');return option;})));
      const feedback=el('p',{class:'coach-feedback',role:'alert'});
      const gaps=workouts.flatMap(w=>w.exercises||[]).filter(e=>e?.type!=='cardio'&&!(Number(e?.tSets)>0&&Number(e?.tReps)>0)).length;
      const use=btn('Use this program',()=>{
        try{apply(bridge.mapLibraryPlan(item.plan,selects.map(s=>Number(s.value))),item.name);box.close();}
        catch(e){feedback.textContent=e.message;}
      },true);
      fill(body,h(item.name||'Program',3),muted('Pick the day for each workout.'),
        workouts.map((w,i)=>el('label',{class:'coach-line coach-day-pick'},el('span',{},el('strong',{},w.name||'Workout '+(i+1)),el('small',{},plural((w.exercises||[]).length,'exercise'))),selects[i])),
        gaps?muted(plural(gaps,'exercise')+' still '+(gaps===1?'needs':'need')+' sets and reps. Add them with Edit before you send.'):null,
        feedback,actions(use,btn('Back',list)));
      use.focus();
    }
    list();
  }
  function dietLibrary(apply){
    const {box,body}=sheet('Choose a diet');
    const own=library('diet');
    body.replaceChildren(...(own.length?own.map(item=>{
      const meals=(item.meals||[]).filter(m=>m?.items?.length),t=mealTotals(meals);
      const why=!meals.length?'No food inside':meals.length>8?'More than 8 meals':meals.some(m=>m.items.length>16)?'A meal has more than 16 foods':'';
      return pick(item.name||'Diet',why||number(Math.round(t.cal))+' kcal · '+plural(meals.length,'meal')+' · '+grams(t),()=>{apply(item,meals,t);box.close();},why);
    }):[muted('You have no saved diets yet. In Nutrition, log one day of meals and tap Save today as plan. It will appear here for every client.')]));
  }
  // Pull the trainer's newest saved programs from their account once per visit.
  function refreshLibrary(){
    if(libraryRead)return;libraryRead=true;
    for(const [type,key] of Object.values(LIBRARY))try{Promise.resolve(window.DevFitDB?.cloudSync(type,key)).catch(()=>{});}catch(_){}
  }
  function numberField(title,get,set,attrs){
    const [wrapper,input]=field(title,{type:'number',inputmode:'decimal',step:1,placeholder:'—',...attrs,value:get()??''});
    input.addEventListener('input',()=>{set(input.value===''?null:Number(input.value));touch();});return wrapper;
  }
  function notesField(title,obj,key,placeholder){
    const [wrapper,input]=textarea(title,obj[key]);input.placeholder=placeholder;
    input.addEventListener('input',()=>{obj[key]=input.value;touch();});return wrapper;
  }
  function touch(){setupDirty=true;const s=$('coach-plan-state');if(s)s.textContent='Not sent yet';}
  function planPanels(client,record,live){
    refreshLibrary();
    if(returning){
      const saved=returning===client.id?bridge.read(returning):null;
      if(saved?.revision===record.revision){
        setupDraft=saved.plan;setupDay=saved.day;setupRevision=saved.revision;setupClient=client.id;setupDirty=true;
      }else if(saved){
        bridge.clear(client.id);
        say('This plan changed while you were editing, so the latest version is shown.',true);
      }else say('Your edits are no longer in this tab. This is the current plan.',true);
      returning=null;
      if(!setupDirty)history.replaceState(null,'',location.pathname);
    }
    if(!setupDraft||setupClient!==client.id||(!setupDirty&&setupRevision!==record.revision)){
      setupDraft=record.revision?structuredClone(record.plan):blankPlan();
      setupRevision=record.revision;setupClient=client.id;setupDay=0;
    }
    const draft=setupDraft,name=firstName(client.name);
    const redraw=message=>{touch();root.replaceChildren(...planPanels(client,record,live));say(message);};
    const open=kind=>{
      if(mutating)return;
      const dirty=setupDirty;setupDirty=false;
      try{bridge.continueTo(kind,client.id,client.name,draft,setupRevision,setupDay);}
      catch(e){setupDirty=dirty;fail(e);}
    };
    const who=el('select',{onchange:e=>{const next=e.target.value;switchView('setup',next);if(selected!==next)e.target.value=selected;}},
      live.map(c=>{const o=el('option',{value:c.id},c.name);if(c.id===client.id)o.setAttribute('selected','');return o;}));
    const trained=draft.schedule.filter(d=>d.exercises.length);
    const training=panel(head('Training',trained.length?plural(trained.length,'day')+' a week':'Nothing yet'),
      trained.length?el('div',{class:'coach-days'},draft.schedule.map((d,i)=>el('div',{class:'coach-line'+(d.exercises.length?'':' is-rest')},
        el('span',{},days[i]),el('strong',{},d.exercises.length?(d.name||'Workout')+' · '+plural(d.exercises.length,'exercise'):'Rest')))):null,
      actions(btn('Load from library',()=>trainingLibrary((mapped,title)=>{
        draft.schedule=mapped.schedule;if(mapped.workoutNotes)draft.workoutNotes=mapped.workoutNotes;setupDay=mapped.schedule.findIndex(d=>d.exercises.length);redraw('“'+title+'” loaded. Check it, then send.');
      }),true),btn(trained.length?'Edit':'Build new',()=>open('training'))),
      trained.length?textBtn('Save to my library',()=>nameSheet('Save program','',title=>saveTemplate('training',{name:title,plan:bridge.templateOf(draft,title)}))):null);
    const meals=(draft.nutrition.meals||[]).filter(m=>m.items.length),total=mealTotals(meals);
    const diet=panel(head('Diet',meals.length?number(Math.round(total.cal))+' kcal':'Nothing yet'),
      meals.length?[el('div',{class:'coach-days'},meals.map(m=>el('div',{class:'coach-line'},el('span',{},m.name),el('strong',{},plural(m.items.length,'food')+' · '+number(Math.round(mealTotals([m]).cal))+' kcal')))),muted(grams(total))]:null,
      actions(btn('Load from library',()=>dietLibrary((item,list,t)=>{
        const n=draft.nutrition,goal=item.targets||{},value=(k,max)=>Math.min(max,Math.round(Number(goal[k])>0?Number(goal[k]):t[k]));
        n.meals=bridge.planMeals(list);n.kcal=value('cal',15000)||null;n.protein=value('p',2000);n.carbs=value('c',3000);n.fat=value('f',1500);
        redraw('“'+item.name+'” loaded. Check it, then send.');
      }),true),btn(meals.length?'Edit':'Build new',()=>open('nutrition'))),
      meals.length?textBtn('Save to my library',()=>nameSheet('Save diet','',title=>saveTemplate('diet',{name:title,meals:bridge.diaryMeals(draft.nutrition.meals),
        targets:{cal:draft.nutrition.kcal??'',p:draft.nutrition.protein??'',c:draft.nutrition.carbs??'',f:draft.nutrition.fat??''}}))):null);
    const n=draft.nutrition,goal=(title,key,min,max)=>numberField(title,()=>n[key],v=>{n[key]=v;},{min,max});
    const targets=panel(h('Daily targets'),el('div',{class:'coach-grid'},
      goal('Calories','kcal',1,15000),goal('Protein (g)','protein',0,2000),goal('Carbs (g)','carbs',0,3000),goal('Fat (g)','fat',0,1500),
      numberField('Steps',()=>draft.steps,v=>{draft.steps=v;},{min:1,max:100000}),
      numberField('Sleep (hours)',()=>draft.sleepMinutes==null?null:Number((draft.sleepMinutes/60).toFixed(2)),v=>{draft.sleepMinutes=v===null?null:Math.round(v*60);},{min:.25,max:24,step:'any'})));
    const notes=panel(h('Notes for '+name),el('div',{class:'coach-form-stack'},
      notesField('Training',draft,'workoutNotes','Warm-up, rest times, how to progress'),notesField('Diet',draft.nutrition,'guide','Water, food swaps, eating out')));
    const send=submit('Send plan to '+name);
    const undo=setupDirty&&record.revision?textBtn('Undo my changes',()=>{
      if(!confirm('Go back to the plan '+name+' has now?'))return;
      bridge.clear(client.id);history.replaceState(null,'',location.pathname);setupDraft=null;setupDirty=false;draw();}):null;
    return [el('form',{class:'coach-plan',onsubmit:async e=>{e.preventDefault();await write(send,async()=>{
      const invalid=draft.schedule.findIndex(d=>d.exercises.some(x=>!x.name.trim()||(x.kind!=='cardio'&&(!x.sets||!x.reps))));
      if(invalid>=0){setupDay=invalid;throw Error('Some '+days[invalid]+' exercises need a name, sets and reps. Tap Edit in Training to finish them.');}
      const plan={...draft,nutrition:{...draft.nutrition,meals}};
      if(new TextEncoder().encode(JSON.stringify(plan)).length>20000)throw Error('This plan is too long to send. Shorten the notes or remove some foods.');
      await api.request('publish',{id:client.id,revision:setupRevision,plan});
      bridge.clear(client.id);
      history.replaceState(null,'',location.pathname);
      setupDirty=false;setupDraft=null;await draw('Plan sent. '+client.name+' can see it in DevFit now.');
    });}},
      panel(el('label',{class:'coach-who'},el('span',{},'Plan for'),who),
        el('p',{class:'coach-reason',id:'coach-plan-state'},setupDirty?'Not sent yet':record.revision?'Sent. '+name+' has this plan.':'No plan sent yet')),
      training,diet,targets,notes,el('div',{class:'coach-send'},send,undo))];
  }

  // ---------- Client ----------
  const exerciseText=x=>x.kind==='cardio'?[number(x.minutes,' min'),number(x.km,' km')].filter(v=>v!=='—').join(' · ')||'Cardio'
    :x.sets+' × '+x.reps+(x.repsMax?'–'+x.repsMax:'')+(x.load==null?'':' · '+number(x.load,' kg'));
  function clientPlan(c){
    const plan=c.plan;
    const today=week.weekday(home.today),n=plan.nutrition||{};
    const trained=plan.schedule.filter(d=>d.exercises.length).length;
    return fold('Your plan',plural(trained,'training day')+(n.kcal?' · '+number(n.kcal,' kcal'):''),
      plan.schedule.map((d,i)=>d.exercises.length?el('details',{class:'coach-day'},el('summary',{},el('span',{},days[i]+(i===today?' · Today':'')),el('strong',{},d.name||'Workout')),d.exercises.map(x=>detail(x.name,exerciseText(x))))
        :el('div',{class:'coach-line is-rest'},el('span',{},days[i]+(i===today?' · Today':'')),el('strong',{},'Rest'))),
      plan.workoutNotes?[h('Training notes',3),el('p',{class:'coach-notes'},plan.workoutNotes)]:null,
      n.guide?[h('Diet notes',3),el('p',{class:'coach-notes'},n.guide)]:null);
  }
  function readLocal(key){try{return JSON.parse(localStorage.getItem(key)||'{}')||{};}catch(_){return {};}}
  function todayPanel(c,list){
    const plan=c.plan,t=week.targets(plan),n=plan.nutrition||{},now=list.at(-1),slot=plan.schedule[week.weekday(home.today)];
    const has=slot.exercises.length>0;
    const bar=(name,value,goal,unit='',limit=false)=>goal?meter(name,value,goal,number(Math.round((value||0)*10)/10)+' / '+number(goal,unit),limit):null;
    return panel(head('Today',shortDay(home.today)),
      el('div',{class:'coach-today'},el('div',{},el('strong',{},has?slot.name||'Workout':'Rest day'),
        el('small',{},now.trained?'Done':has?plural(slot.exercises.length,'exercise')+' from your coach':'No workout planned')),
        has&&!now.trained?el('a',{class:'coach-primary',href:'workouts.html?assigned=1'},'Start workout'):null),
      el('div',{class:'coach-meters is-today'},bar('Calories',now.kcal,n.kcal,' kcal',true),bar('Protein',now.protein,n.protein,' g'),bar('Carbs',now.carbs,n.carbs,' g',true),bar('Fat',now.fat,n.fat,' g',true),
        bar('Steps',now.steps,t.steps),bar('Sleep',now.sleep,t.sleepMinutes===null?null:t.sleepMinutes/60,' h')),
      actions(n.meals?.length?el('a',{href:'nutrition.html#coach-meals'},'See planned meals'):null,el('a',{href:'index.html#log'},'Log steps and sleep')));
  }
  function sharingPanel(c){
    const on=Object.keys(scopes).filter(k=>c.scopes?.[k]),boxes={};
    const save=submit('Save sharing');
    return fold('What your coach sees',on.length?on.map(k=>scopes[k][0]).join(', '):'Nothing shared',
      el('form',{onsubmit:async e=>{
        e.preventDefault();const share=Object.fromEntries(Object.entries(boxes).map(([k,v])=>[k,v.checked]));
        await write(save,()=>shareWith(c.id,share));
      }},Object.entries(scopes).map(([key,[title,note]])=>{
        boxes[key]=el('input',{type:'checkbox',checked:Boolean(c.scopes?.[key])});
        return el('label',{class:'coach-check'},el('span',{},el('strong',{},title),el('small',{},note)),boxes[key]);
      }),muted(c.sharedFrom?'Shared from '+shortDay(c.sharedFrom)+'. A change starts again from today. Older logs stay private.':'Your coach sees only what you turn on, from today onward.'),actions(save)),
      textBtn('Leave '+c.team,async e=>{
        const control=e.currentTarget;
        if(confirm('Leave '+c.team+'? They will stop seeing your logs. Your own logs stay with you.'))await write(control,async()=>{
          await api.request('disconnect',{id:c.id});await boot('You left the team. Your own logs are unchanged.');
        });
      },{class:'coach-text is-danger'}));
  }
  async function shareWith(id,share){
    await api.request('sharing',{id,...share});
    if(!Object.values(share).some(Boolean)){await boot('Sharing is off. Your coach cannot see your logs.');return;}
    const result=await window.DevFitDB?.forceSyncAll().catch(()=>null);
    await boot(result?.ok?'Saved. Your coach can see what you turned on.':'Saved. Your newest logs will reach your coach when you are online.');
  }
  function invitePanel(inv){
    const join=share=>e=>write(e.currentTarget,async()=>{
      await api.request('accept',{id:inv.id});
      if(share)await shareWith(inv.id,{workouts:true,nutrition:true,checkins:true});
      else await boot('You joined '+inv.team+'. Turn on sharing below when you are ready.');
    });
    return panel(h(inv.team+' wants to coach you'),
      muted('Your training and diet plan will appear here, with feedback from your coach.'),
      el('ul',{class:'coach-share-list'},Object.values(scopes).map(([title,note])=>el('li',{},el('strong',{},title),el('small',{},note)))),
      muted('Share these so your coach can follow your progress from today. You can change it any time.'),
      el('div',{class:'coach-stack'},btn('Join and share my progress',join(true),true),btn('Join without sharing',join(false)),
        textBtn('Decline',e=>write(e.currentTarget,async()=>{await api.request('disconnect',{id:inv.id});await boot('Invitation declined.');}))));
  }
  let clientSynced=false;
  function syncClient(){
    if(clientSynced||!window.DevFitDB)return;clientSynced=true;
    for(const [type,key] of [['progress','progressLog2'],['nutrition','devfitNutritionV2'],['workouts','devfitTrainingV1']])
      try{Promise.resolve(DevFitDB.cloudSync(type,key,()=>{if(home?.connection&&!trainerHeader()&&!mutating&&!root.contains(document.activeElement))renderClient();})).catch(()=>{});}catch(_){}
  }
  let seenBefore=null;
  function renderClient(){
    const c=home.connection,out=[];
    if(!c){
      seenBefore=null;
      for(const inv of home.invites||[])out.push(invitePanel(inv));
      if(!out.length)out.push(panel(h('No coach yet'),muted('Ask your trainer to invite the email you use for DevFit. The invitation shows up here.'),actions(btn('Check again',()=>boot()))));
      root.replaceChildren(el('div',{class:'coach-client'},out));return;
    }
    syncClient();
    // Keep "New" visible for this visit, and clear the dot for the next one.
    if(seenBefore===null)seenBefore=(api.seenNews()||'').split('|')[1]||new Date(Date.now()-7*864e5).toISOString();
    api.markSeen(api.newsOf(c));
    const ready=c.plan?.schedule?.length===7,fresh=(c.reviews||[]).some(r=>r.created_at>seenBefore);
    const list=week.localWeek({progress:readLocal('progressLog2'),nutrition:readLocal('devfitNutritionV2'),training:readLocal('devfitTrainingV1')},home.today);
    const feedback=panel(head('Coach feedback',c.reviews?.length?null:''),c.reviews?.length?reviewNotes(c.reviews.slice(0,3),seenBefore):muted('Messages from your coach will show here.'),
      c.reviews?.length>3?el('details',{class:'coach-more'},el('summary',{},'Show older'),reviewNotes(c.reviews.slice(3),seenBefore)):null);
    if(!Object.values(c.scopes||{}).some(Boolean))out.push(panel(h('Your coach can’t see your progress yet'),muted('Turn on sharing so '+c.team+' can follow your week and give better feedback.'),
      actions(btn('Share my progress',e=>write(e.currentTarget,()=>shareWith(c.id,{workouts:true,nutrition:true,checkins:true})),true))));
    if(fresh)out.push(feedback);
    out.push(ready?todayPanel(c,list):panel(h('Your plan is on the way'),muted('You will see it here as soon as your coach sends it. Keep logging as usual.')));
    out.push(panel(head('Last 7 days'),weekGrid(c.plan,list)));
    if(!fresh)out.push(feedback);
    if(ready)out.push(clientPlan(c));
    out.push(sharingPanel(c));
    root.replaceChildren(el('div',{class:'coach-client'},out));
  }
  tabs.addEventListener('click',e=>{const next=e.target.closest('button')?.dataset.view;if(next)switchView(next);});
  document.addEventListener('devfit:before-update',e=>{if(setupDirty||mutating)e.preventDefault();});
  addEventListener('beforeunload',e=>{if(setupDirty){e.preventDefault();e.returnValue='';}});
  addEventListener('pagehide',()=>{epoch++;workspaceRead?.abort();roster=[];overview=null;document.querySelector('.coach-sheet')?.close();root.replaceChildren();});
  addEventListener('pageshow',e=>{if(e.persisted)boot();});
  window.DevFitAuth.gate(()=>boot());
})();
