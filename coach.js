(function(){
  'use strict';
  const $=x=>document.getElementById(x);
  const root=$('coach-content'),notice=$('coach-status'), tabs=$('coach-tabs');
  const api=window.DevFitCoach;
  const bridge=window.DevFitCoachPlan;
  const clientView=new URLSearchParams(location.search).get('view')==='client';
  let returning=new URLSearchParams(location.search).get('planDraft');
  const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const scopes={workouts:'Workout logs (exercises and sets)',nutrition:'Nutrition summary (calories and macros)',checkins:'Check-ins (weight, steps and sleep)'};
  const labels={logged:'Workout logged',missing:'No workout logged',rest:'Rest day',not_shared:'Not shared',invited:'Invite pending'};
  const number=(v,suffix='')=>v==null?'—':Number(v).toLocaleString('en-MY',{maximumFractionDigits:2})+suffix;
  const sleep=v=>v==null?'—':Math.floor(v/60)+' h '+(v%60)+' min';
  const blankPlan=()=>({schedule:days.map(()=>({name:'',exercises:[]})),nutrition:{kcal:null,protein:null,carbs:null,fat:null,guide:''},steps:null,sleepMinutes:null,workoutNotes:''});
  let home, roster=[], view=returning?'setup':'dashboard', date='', selected=returning, epoch=0, inviteOpen=false, mutating=false;
  let rosterDay=null, workspaceRead=null;
  let setupDraft=null,setupRevision=null,setupClient=null,setupDay=0,setupDirty=false;

  // All client content and messages are text nodes, never markup.
  function el(tag,attrs={},...children){
    const node=document.createElement(tag);
    for(const [k,v] of Object.entries(attrs)){
      if(v==null)continue;
      if(k==='class')node.className=v;
      else if(k.startsWith('on'))node.addEventListener(k.slice(2),v);
      else if(k==='checked'||k==='value')node[k]=v;
      else node.setAttribute(k,v);
    }
    for(const c of children.flat())if(c!=null)node.append(c instanceof Node?c:document.createTextNode(String(c)));
    return node;
  }
  const muted=s=>el('p',{class:'coach-muted'},s);
  const panel=(...xs)=>el('section',{class:'coach-panel'},...xs);
  const h=(s,level=2)=>el('h'+level,{},s);
  const btn=(s,onclick,primary=false,extra={})=>el('button',{type:'button',onclick,class:primary?'coach-primary':'',...extra},s);
  const submit=s=>el('button',{type:'submit',class:'coach-primary'},s);
  const label=(s,input)=>el('label',{class:'coach-label'},s,input);
  const field=(s,attrs={})=>{const input=el('input',attrs);return [label(s,input),input];};
  const textarea=(s,value='',max=1800)=>{const input=el('textarea',{maxlength:max,value});return [label(s,input),input];};
  const actions=(...xs)=>el('div',{class:'coach-actions'},...xs);
  const detail=(name,value)=>el('div',{class:'coach-line'},el('span',{},name),el('strong',{},value));
  const chevron=()=>{
    const ico=document.createElementNS('http://www.w3.org/2000/svg','svg');
    const p=document.createElementNS(ico.namespaceURI,'path');
    ico.setAttribute('viewBox','0 0 24 24');ico.setAttribute('class','coach-chevron');ico.setAttribute('aria-hidden','true');
    p.setAttribute('d','m9 6 6 6-6 6');ico.append(p);return ico;
  };
  const minDay=()=>new Date(Date.parse(home.today)-90*86400000).toISOString().slice(0,10);
  function dateInput(){
    return el('input',{type:'date','aria-label':'Activity date',value:date,min:minDay(),max:home.today,
      onchange:e=>{if(e.target.value&&e.target.checkValidity()){date=e.target.value;draw('',{refresh:view==='dashboard'});}}});
  }
  const fail=e=>{notice.textContent=e.message||'Something went wrong. Please retry.';};
  async function write(control,fn,onError=fail){
    if(mutating)return;
    mutating=true;if(control)control.disabled=true;notice.textContent='Saving…';
    try{await fn();}
    catch(e){onError(e);}
    finally{mutating=false;if(control)control.disabled=false;}
  }
  function leaveDraft(nextClient=selected,nextView=view){
    if(setupDirty&&(view!==nextView||selected!==nextClient)&&!confirm('Discard unsent plan edits?'))return false;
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
    view=next;selected=client;draw('',{refresh:false});
  }
  async function boot(message=''){
    const g=++epoch;
    try{
      const next=await api.request('home');
      if(g!==epoch)return;
      const followedToday=!date||date===home?.today;
      api.rememberNavigation({trainer:next.trainer,client:next.connection||next.invites?.length});
      home=next;if(followedToday)date=home.today;
      await draw(message);
    }catch(e){if(g===epoch){root.replaceChildren(btn('Try again',()=>boot()));fail(e);}}
  }
  function trainerHeader(){
    const on=Boolean(home.trainer&&!clientView);
    tabs.hidden=!on;
    $('coach-trainer-badge').hidden=!on;
    $('coach-client-open').hidden=!(on&&(home.connection||home.invites?.length));
    $('coach-heading').textContent=on?'Coach workspace':'My Trainer';
    $('coach-team').textContent=on?(home.trainer.team||'Set up your team'):(home.connection?'Coached by '+home.connection.team:'');
    for(const b of tabs.querySelectorAll('button'))b.setAttribute('aria-pressed',String(b.dataset.view===view));
    return on;
  }
  async function draw(message='',{refresh=true}={}){
    if(!home)return;
    const g=++epoch;
    workspaceRead?.abort();
    const read=workspaceRead=new AbortController();
    notice.textContent=message;
    if(!trainerHeader()){renderClient();return;}
    let detailRegion;
    try{
      // The already-rendered roster suffices for selection. Fresh client
      // detail still goes through the existing consent check on every switch.
      const fetchRoster=refresh||rosterDay===null||(view==='dashboard'&&rosterDay!==date);
      if(fetchRoster){
        if(!setupDirty)root.replaceChildren(muted('Loading your team…'));
        const rows=await api.request('roster',{day:date},read.signal);
        if(g!==epoch)return;
        roster=rows.clients||[];
        rosterDay=date;
      }
      if(!roster.some(c=>c.id===selected&&c.state==='active'))selected=roster.find(c=>c.state==='active')?.id||null;
      if(view==='dashboard'){
        root.replaceChildren(dashboardPanel());
        return;
      }
      const client=roster.find(c=>c.id===selected);
      const layout=root.firstElementChild;
      detailRegion=fetchRoster||layout?.dataset.workspaceView!==view?null:layout.querySelector('[data-client-detail]');
      if(!detailRegion){
        detailRegion=el('div',{'data-client-detail':'','aria-label':'Selected client'});
        const rail=el('div',{class:'coach-client-rail'},view==='setup'?profileForm():invitationPanel(),clientList());
        root.replaceChildren(el('div',{class:'coach-split','data-workspace-view':view},rail,detailRegion));
      }else{
        for(const button of layout.querySelectorAll('[data-coach-client]'))
          button.setAttribute('aria-current',String(button.dataset.coachClient===selected));
      }
      detailRegion.removeAttribute('aria-busy');
      if(!client){
        detailRegion.style.removeProperty('min-block-size');
        detailRegion.replaceChildren(panel(h(view==='setup'?'Client setup':'Daily updates'),muted('Accepted clients appear here. Invitations are managed in Clients.')));
        return;
      }
      const height=detailRegion.getBoundingClientRect().height;
      if(height)detailRegion.style.minBlockSize=Math.min(innerHeight,height)+'px';
      detailRegion.setAttribute('aria-busy','true');
      detailRegion.replaceChildren(panel(h(view==='setup'?client.name+' – Plan':client.name),
        el('p',{class:'coach-muted',role:'status'},'Loading client details…')));
      const record=await api.request('day',{id:client.id,day:date},read.signal);
      if(g!==epoch)return;
      if(!api.sameAccount()){root.replaceChildren();return;}
      detailRegion.style.removeProperty('min-block-size');
      detailRegion.replaceChildren(view==='setup'?planEditor(client,record):dayPanel(client,record));
      detailRegion.removeAttribute('aria-busy');
    }catch(e){
      if(g!==epoch)return;
      // Do not retain another client's data after an access failure.
      if(e.code==='forbidden'||e.code==='not_found'){
        tabs.hidden=true;inviteOpen=false;$('coach-trainer-badge').hidden=true;$('coach-team').textContent='';setupDraft=null;setupClient=null;setupDirty=false;
        roster=[];rosterDay=null;
      }else if(detailRegion&&api.sameAccount()){
        detailRegion.style.removeProperty('min-block-size');
        detailRegion.removeAttribute('aria-busy');
        detailRegion.replaceChildren(panel(el('p',{role:'alert',class:'coach-muted'},e.message),btn('Retry client details',()=>draw('',{refresh:false}))));
        return;
      }
      root.replaceChildren(btn('Refresh workspace',()=>boot()));fail(e);
    }finally{
      if(workspaceRead===read)workspaceRead=null;
    }
  }
  function dashboardPanel(){
    const live=roster.filter(c=>c.state==='active');
    const counters=[['logged','Trained'],['missing','No workout logged'],['rest','Rest day'],['not_shared','Not shared']];
    const list=el('div',{class:'coach-table'},el('div',{class:'coach-table-head'},el('span',{},'Client'),el('span',{},'Status')));
    for(const c of live)list.append(btn('',()=>switchView('clients',c.id),false,{class:'coach-row'}));
    [...list.querySelectorAll('button')].forEach((row,i)=>{
      const c=live[i];
      row.append(el('strong',{},c.name),el('span',{class:'coach-pill '+c.training},labels[c.training]||'—'),chevron());
    });
    return panel(el('div',{class:'coach-toolbar'},h('Team activity'),el('div',{class:'coach-actions',style:'margin:0'},dateInput(),btn('Refresh',()=>boot()))),
      el('div',{class:'coach-counts'},counters.map(([k,s])=>el('div',{},el('strong',{},live.filter(c=>c.training===k).length),s))),
      live.length?list:el('div',{class:'coach-empty-next'},
        muted(home.trainer.team?'Invite a client. After they accept, you can send their plan and review shared logs here.'
          :'Set up your trainer profile before inviting a client.'),
        btn(home.trainer.team?'Manage invitations':'Set up trainer profile',()=>switchView(home.trainer.team?'clients':'setup'),true)),
      muted('Activity is based on synced logs in Malaysia time. No workout logged does not mean a session was missed.'));
  }
  function invitationPanel(){
    const out=panel();
    const toolbar=el('div',{class:'coach-toolbar'},h('Client invitations'));
    const controls=el('div');
    const canInvite=Boolean(home.trainer.team);
    const open=btn('Invite client',()=>{
      if(mutating)return;
      inviteOpen=true;paint();controls.querySelector('input')?.focus();
    },true,{'aria-expanded':'false','aria-controls':'coach-invitation-controls'});
    controls.id='coach-invitation-controls';
    function paint(){
      open.hidden=!canInvite||inviteOpen;
      open.setAttribute('aria-expanded',String(canInvite&&inviteOpen));
      controls.replaceChildren(...(canInvite
        ?(inviteOpen?[invitationForm(()=>{inviteOpen=false;paint();open.focus();})]:[])
        :[muted('Save your trainer profile before inviting clients.'),actions(btn('Set up trainer profile',()=>switchView('setup')))]));
    }
    toolbar.append(open);
    out.append(toolbar,muted('Client slot limit: '+home.trainer.seats+'. Active clients and pending invitations both use slots.'),controls);
    const pending=roster.filter(r=>r.state==='invited');
    if(pending.length)out.append(h('Pending invitations',3),...pending.map(c=>el('div',{class:'coach-line'},el('span',{},c.email),btn('Cancel invite',async e=>{
      if(confirm('Cancel this invitation?'))await write(e.currentTarget,async()=>{await api.request('disconnect',{id:c.id});await draw('Invitation cancelled.');});
    }))));
    paint();
    return out;
  }
  function invitationForm(onClose){
    const [entry,input]=field('Client’s DevFit email',{type:'email',required:'',maxlength:254,autocomplete:'email'});
    const send=submit('Send invitation');
    const feedback=el('p',{class:'coach-feedback',role:'alert',id:'coach-invite-feedback',hidden:''});
    input.setAttribute('aria-describedby',feedback.id);
    input.addEventListener('input',()=>{feedback.hidden=true;input.removeAttribute('aria-invalid');});
    return el('div',{class:'coach-invitation-form'},muted('The invite appears in My Trainer for that exact account. No logs are shared on acceptance.'),
      el('form',{class:'coach-form-stack',onsubmit:async e=>{
        e.preventDefault();feedback.hidden=true;input.removeAttribute('aria-invalid');
        await write(send,async()=>{
          const result=await api.request('invite',{email:input.value});
          inviteOpen=false;
          await draw(result.already?'This client already has an invitation or an active connection.':'Invitation ready. Ask your client to open My Trainer in the DevFit bottom navigation.');
        },error=>{
          notice.textContent='';feedback.textContent=error.message;feedback.hidden=false;
          if(error.code==='invite_email'||error.code==='self_invite'){input.setAttribute('aria-invalid','true');input.focus();}
        });
      }},entry,feedback,actions(send,btn('Close',()=>{if(!mutating)onClose();}))));
  }
  function clientList(){
    const list=el('div',{class:'coach-roster'});
    for(const c of roster.filter(c=>c.state==='active'))list.append(btn(c.name,()=>switchView(view,c.id),false,{'data-coach-client':c.id,'aria-current':String(c.id===selected)}));
    return el('aside',{class:'coach-aside'},h('Clients',3),list);
  }
  function formatSet(set){
    if(set.reps!=null)return number(set.reps)+' × '+(set.weight==null?'bodyweight':number(set.weight,' kg'));
    return [set.min!=null?number(set.min,' min'):'',set.km!=null?number(set.km,' km'):''].filter(Boolean).join(' · ');
  }
  function dayPanel(client,record){
    const {shared,workouts,nutrition,checkin,freshness}=record;
    const zones=[
      el('section',{class:'coach-fieldset'},h('Workout',3),shared.workouts?(workouts?.length?workouts.map(x=>detail(x.name,x.sets.map(formatSet).join(' · '))):muted('No workout logged.')):muted('Not shared for this date.')),
      el('section',{class:'coach-fieldset'},h('Nutrition',3),shared.nutrition?(nutrition?[detail('Calories',number(nutrition.kcal,' kcal')),detail('Protein',number(nutrition.protein,' g')),detail('Carbs',number(nutrition.carbs,' g')),detail('Fat',number(nutrition.fat,' g'))]:muted('No food logged.')):muted('Not shared for this date.')),
      el('section',{class:'coach-fieldset'},h('Check-in',3),shared.checkins?[detail('Weight',number(checkin?.weight,' kg')),detail('Steps',number(checkin?.steps)),detail('Sleep',number(checkin?.sleep,' h'))]:muted('Not shared for this date.'))
    ];
    const [review,input]=textarea('Review','',2000);input.required=true;input.placeholder='What went well? What should change next?';
    const send=submit('Send review');
    let reviewRequest=null, previousNote='';
    const form=el('form',{class:'coach-review',onsubmit:async e=>{
      e.preventDefault();if(!input.value.trim())return;
      if(input.value!==previousNote){reviewRequest=crypto.randomUUID();previousNote=input.value;}
      await write(send,async()=>{await api.request('review',{id:client.id,day:record.day,note:input.value,requestId:reviewRequest});await draw('Review sent to '+client.name+'.');});
    }},review,send);
    const last=Object.values(freshness||{}).filter(Boolean).sort().at(-1);
    return panel(el('div',{class:'coach-toolbar'},h(client.name),dateInput()),el('div',{class:'coach-information'},zones),
      last?muted('Latest shared log upload: '+new Date(last).toLocaleString('en-MY',{timeZone:'Asia/Kuala_Lumpur'})):null,
      form,reviewList(record.reviews,'Reviews for this day'),actions(btn('Disconnect client',async e=>{
        if(confirm('Disconnect this client? Your access to their logs ends immediately.'))await write(e.currentTarget,async()=>{
          await api.request('disconnect',{id:client.id});selected=null;await draw('Client disconnected.');
        });
      })));
  }
  function reviewList(reviews=[],title='Coach reviews'){
    if(!reviews?.length)return null;
    return el('section',{class:'coach-fieldset',style:'margin-top:12px'},h(title,3),reviews.map(r=>el('div',{class:'coach-note'},
      el('strong',{},r.day),el('p',{class:'coach-notes'},r.note))));
  }
  function profileForm(){
    const t=home.trainer;
    const [team,name]=field('Team name',{maxlength:60,minlength:2,required:'',value:t.team,placeholder:'—'});
    const feedback=el('p',{class:'coach-feedback',role:'alert',id:'coach-profile-feedback',hidden:''});
    name.setAttribute('aria-describedby',feedback.id);
    const profileInputs={profile_team:name};
    for(const input of Object.values(profileInputs))input.addEventListener('input',()=>{feedback.hidden=true;input.removeAttribute('aria-invalid');});
    const send=submit('Save trainer profile');
    return panel(el('details',{open:t.team?null:''},el('summary',{},'Trainer profile · '+(t.team||'not set')),muted('Clients see your team name, not your personal contact details.'),
      el('form',{class:'coach-form-stack',onsubmit:async e=>{e.preventDefault();
        if(setupDirty&&!confirm('Save your profile and discard unsent client plan edits?'))return;
        feedback.hidden=true;
        for(const input of Object.values(profileInputs))input.removeAttribute('aria-invalid');
        await write(send,async()=>{
          await api.request('profile',{team:name.value});
          setupDirty=false;setupDraft=null;await boot('Trainer profile saved.');
        },error=>{
          notice.textContent='';feedback.textContent=error.message;feedback.hidden=false;
          const input=profileInputs[error.code];
          if(input){input.setAttribute('aria-invalid','true');input.focus();}
        });
      }},team,feedback,actions(send))));
  }
  function numberField(title,obj,key,min,max,step=1){
    const [wrapper,input]=field(title,{type:'number',min,max,step,value:obj[key]??''});
    input.addEventListener('input',()=>{obj[key]=input.value===''?null:Number(input.value);setupDirty=true;});return wrapper;
  }
  function notesField(title,obj,key){
    const [wrapper,input]=textarea(title,obj[key]);input.addEventListener('input',()=>{obj[key]=input.value;setupDirty=true;});return wrapper;
  }
  function planEditor(client,record){
    if(returning){
      const saved=returning===client.id?bridge.read(returning):null;
      if(saved?.revision===record.revision){
        setupDraft=saved.plan;setupDay=saved.day;setupRevision=saved.revision;setupClient=client.id;setupDirty=true;
        notice.textContent='Draft saved in this tab. Review and send it when ready.';
      }else if(saved){
        bridge.clear(client.id);
        notice.textContent='The assigned plan changed while you were editing. The latest version has been loaded; review it before sending.';
      }else{
        notice.textContent='The draft is no longer available in this tab. You’re viewing the current plan.';
      }
      returning=null;
      if(!setupDirty)history.replaceState(null,'',location.pathname);
    }
    if(!setupDraft||setupClient!==client.id||(!setupDirty&&setupRevision!==record.revision)){
      setupDraft=record.revision?structuredClone(record.plan):blankPlan();
      setupRevision=record.revision;setupClient=client.id;setupDay=0;
    }
    const draft=setupDraft;
    const open=kind=>{
      if(mutating)return;
      const dirty=setupDirty;setupDirty=false;
      try{bridge.continueTo(kind,client.id,client.name,draft,setupRevision,setupDay);}
      catch(e){setupDirty=dirty;fail(e);}
    };
    const workout=el('div',{class:'coach-fieldset coach-program-training'},h('Training',3),
      muted(draft.schedule.filter(d=>d.exercises.length).length+' scheduled days · Weekly workout plan'),
      actions(btn('Edit workout plan',()=>open('training'),true),btn('Workout library',()=>open('training-library'))));
    const nutrition=el('div',{class:'coach-fieldset coach-program-nutrition'},h('Nutrition',3),
      muted((draft.nutrition.meals||[]).filter(m=>m.items.length).length+' meals · Daily template'),
      actions(btn('Edit meal plan',()=>open('nutrition'),true)),notesField('Diet guidance',draft.nutrition,'guide'));
    const [sleepField,sleepInput]=field('Sleep (hours)',{type:'number',min:.25,max:24,step:'any',
      value:draft.sleepMinutes==null?'':Number((draft.sleepMinutes/60).toFixed(2)),placeholder:'e.g. 7.5'});
    sleepInput.addEventListener('input',()=>{draft.sleepMinutes=sleepInput.value===''?null:Math.round(Number(sleepInput.value)*60);setupDirty=true;});
    const check=el('div',{class:'coach-fieldset coach-program-targets'},h('Daily targets',3),el('div',{class:'coach-grid'},
      numberField('Steps',draft,'steps',1,100000),sleepField));
    const send=submit('Send plan');
    return panel(h(client.name+' – Plan'),
      muted('Set the weekly schedule, diet and daily targets. This publishes a coaching plan without overwriting personal logs or settings.'),
      el('form',{onsubmit:async e=>{e.preventDefault();await write(send,async()=>{
        const invalid=draft.schedule.findIndex(d=>d.exercises.some(x=>!x.name.trim()||(x.kind!=='cardio'&&(!x.sets||!x.reps))));
        if(invalid>=0){setupDay=invalid;throw Error('Open the workout plan and complete the exercise names and strength sets/reps for '+days[invalid]+'.');}
        const plan={...draft,nutrition:{...draft.nutrition,meals:draft.nutrition.meals?.filter(m=>m.items.length)}};
        if(new TextEncoder().encode(JSON.stringify(plan)).length>20000)throw Error('This plan is too large. Shorten guidance or remove food items before sending.');
        await api.request('publish',{id:client.id,revision:setupRevision,plan});
        bridge.clear(client.id);
        history.replaceState(null,'',location.pathname);
        setupDirty=false;setupDraft=null;await draw('Plan sent to '+client.name+'.');
      });}},el('div',{class:'coach-plan-grid'},workout,nutrition,check),actions(send,
        btn('Reload saved plan',()=>{if(!setupDirty||confirm('Discard unsent plan edits?')){bridge.clear(client.id);history.replaceState(null,'',location.pathname);setupDraft=null;setupDirty=false;draw();}}))));
  }
  function planReadOnly(plan){
    if(!plan?.schedule?.length)return null;
    const out=panel(h('Your assigned plan'),muted('Follow this plan and record your progress as usual in DevFit.'));
    for(const [i,d] of plan.schedule.entries())out.append(el('details',{class:'coach-note'},el('summary',{},days[i]+(d.exercises.length?' · '+(d.name||'Workout'):' · Rest day')),
      d.exercises.map(x=>detail(x.name,x.kind==='cardio'?[number(x.minutes,' min'),number(x.km,' km')].filter(v=>v!=='—').join(' · ')||'Cardio':x.sets+' × '+x.reps+(x.load==null?'':' @ '+number(x.load,' kg'))))));
    if(plan.workoutNotes)out.append(el('p',{class:'coach-notes'},plan.workoutNotes));
    out.append(el('hr',{class:'coach-divider'}),h('Daily targets',3),detail('Calories',number(plan.nutrition.kcal,' kcal')),
      detail('Protein',number(plan.nutrition.protein,' g')),detail('Carbs',number(plan.nutrition.carbs,' g')),detail('Fat',number(plan.nutrition.fat,' g')),
      detail('Steps',number(plan.steps)),detail('Sleep',sleep(plan.sleepMinutes)));
    if(plan.nutrition.guide)out.append(h('Diet guidance',3),el('p',{class:'coach-notes'},plan.nutrition.guide));
    out.append(actions(el('a',{href:'workouts.html?assigned=1'},'Open Training'),el('a',{href:'nutrition.html#coach-meals'},'Open Nutrition')));
    return out;
  }
  function renderClient(){
    const main=el('div',{class:'coach-client'}), c=home.connection;
    if(home.trainer)main.append(panel(el('a',{href:'coach.html'},'Open Coach workspace')));
    if(!c){
      const list=panel(h('Team invitations'),muted('Your trainer must invite your exact DevFit sign-in email.'));
      for(const inv of home.invites||[])list.append(el('div',{class:'coach-note'},h(inv.team,3),muted('Joining shares no logs until you choose what to sync.'),actions(
        btn('Accept invitation',e=>write(e.currentTarget,async()=>{await api.request('accept',{id:inv.id});await boot('Team joined. Choose what to share.');}),true),
        btn('Decline',e=>write(e.currentTarget,async()=>{await api.request('disconnect',{id:inv.id});await boot('Invitation declined.');})))));
      if(!home.invites?.length)list.append(muted('No invitations yet.'),btn('Refresh invitations',()=>boot()));
      main.append(list);
    }else{
      const boxes={};
      const sync=submit('Sync with trainer');
      const form=el('form',{onsubmit:async e=>{
        e.preventDefault();const share=Object.fromEntries(Object.entries(boxes).map(([k,v])=>[k,v.checked]));
        if(!Object.values(share).some(Boolean)){notice.textContent='Select at least one category or choose Pause sharing.';return;}
        await write(sync,async()=>{
          await api.request('sharing',{id:c.id,...share});
          const result=await window.DevFitDB?.forceSyncAll().catch(()=>null);
          await boot(result?.ok?'Shared categories are synced. Future saved logs in these categories will be visible to your trainer.':'Sharing preferences saved. Latest logs may still be on this device; retry when connected.');
        });
      }});
      for(const [key,title] of Object.entries(scopes)){
        boxes[key]=el('input',{type:'checkbox',checked:Boolean(c.scopes?.[key])});
        form.append(el('label',{class:'coach-check'},boxes[key],title));
      }
      form.append(actions(sync,btn('Pause sharing',e=>write(e.currentTarget,async()=>{
        await api.request('sharing',{id:c.id,workouts:false,nutrition:false,checkins:false});await boot('Sharing paused. Your trainer cannot view your logs.');
      }))));
      main.append(panel(h(c.team),
        el('hr',{class:'coach-divider'}),h('Sharing controls',3),
        muted(c.sharedFrom?'Sharing selected categories from '+c.sharedFrom+'. Changing categories starts a new sharing period from today.':'Sharing is off. Choose what your trainer can see, then sync. Logs dated before the sharing start date stay private.'),
        form,actions(btn('Disconnect trainer',async e=>{
          if(confirm('Disconnect from '+c.team+'? Sharing stops and your personal logs stay intact.'))await write(e.currentTarget,async()=>{
            await api.request('disconnect',{id:c.id});await boot('Disconnected. Your personal logs are unchanged.');
          });
        }))),...[planReadOnly(c.plan),reviewList(c.reviews)].filter(Boolean));
    }
    root.replaceChildren(main);
  }
  tabs.addEventListener('click',e=>{const next=e.target.closest('button')?.dataset.view;if(next&&next!==view)switchView(next);});
  document.addEventListener('devfit:before-update',e=>{if(setupDirty||mutating)e.preventDefault();});
  addEventListener('beforeunload',e=>{if(setupDirty){e.preventDefault();e.returnValue='';}});
  addEventListener('pagehide',()=>{epoch++;workspaceRead?.abort();roster=[];rosterDay=null;root.replaceChildren();});
  addEventListener('pageshow',e=>{if(e.persisted)boot();});
  window.DevFitAuth.gate(()=>boot());
})();
