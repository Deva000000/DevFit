(function(){
  'use strict';
  const errors={
    forbidden:'This workspace is only available to approved trainers and their connected clients.',
    not_found:'This invitation or connection is no longer available.',
    invalid:'Check the date and values you entered, then try again.',
    profile_team:'Enter a team name between 2 and 60 characters.',
    profile_email:'Enter a valid coaching contact email or leave it blank.',
    profile_phone:'Enter a Malaysian mobile number like 012-345 6789, use + and the country code for other countries, or leave it blank.',
    invite_email:'Enter your client’s DevFit sign-in email.',
    self_invite:'You can’t invite your own account. Enter your client’s DevFit sign-in email.',
    conflict:'This item changed. Refresh before publishing again.',
    seat_limit:'No client slots available. Cancel an unused invitation in Clients, or ask the DevFit owner to raise the limit in Admin → Trainers.',
    team_required:'Save your trainer profile in Plans before inviting clients.',
    already_connected:'Disconnect from your current trainer before joining another team.',
    coach_busy:'Too many requests. Wait a minute and try again.',
    coach_unavailable:'Coaching is temporarily unavailable. Please try again.'
  };
  const account=()=>String(window.DevFitAuth?.getUser()?.email||'').toLowerCase();
  const owner=account();
  const navKey='devfit_coaching_nav_v1';
  const nav=document.querySelector('.devfit-bottomnav');
  const coachPage=Boolean(document.getElementById('coach-content'));
  const sameAccount=()=>Boolean(owner&&owner===account()&&window.DevFitAuth?.getToken());
  let navRequest=null;
  let rolesNow=null,assignmentRequest=null,assignmentListener=null;
  function refreshAssignment(){
    if(!assignmentListener)return;
    if(!sameAccount()||!rolesNow?.client){assignmentListener(null);return;}
    if(!assignmentRequest)assignmentRequest=request('home').then(value=>{
      assignmentListener(sameAccount()&&rolesNow?.client?value.connection||null:null);
    }).catch(()=>{if(!sameAccount()||!rolesNow?.client)assignmentListener(null);}).finally(()=>{assignmentRequest=null;});
  }
  function watchAssignment(listener){
    assignmentListener=listener;refreshAssignment();
    setInterval(()=>{if(!document.hidden)refreshAssignment();},60_000);
    addEventListener('storage',e=>{if(e.key==='devfit_user'&&!sameAccount())refreshAssignment();});
  }
  async function request(action,data={},signal){
    const token=window.DevFitAuth?.getToken();
    if(!owner||owner!==account()||!token)throw Error('Sign in again to open Coaching.');
    const controller=new AbortController();
    const cancel=()=>controller.abort();
    if(signal?.aborted)cancel();
    else signal?.addEventListener('abort',cancel,{once:true});
    const timer=setTimeout(()=>controller.abort(),20000);
    try{
      const response=await fetch('/api/data',{method:'POST',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({...data,action,op:'coach',deviceId:localStorage.getItem('devfit_device_id')})});
      const payload=await response.json();
      if(owner!==account())throw Error('Account changed. Reopen Coaching.');
      if(!response.ok){const e=Error(errors[payload.error]||'Could not load Coaching. Check your connection and retry.');e.code=payload.error;throw e;}
      return payload;
    }finally{clearTimeout(timer);signal?.removeEventListener('abort',cancel);}
  }
  function paintNavigation(roles){
    const coaching=document.getElementById('profile-coaching');
    if(!coaching)return;
    const allowed=Boolean(roles&&sameAccount());
    const trainer=allowed&&Boolean(roles.trainer), client=allowed&&Boolean(roles.client);
    coaching.querySelector('[data-coach-profile="trainer"]').hidden=!trainer;
    coaching.querySelector('[data-coach-profile="client"]').hidden=!client;
    coaching.hidden=!trainer&&!client;
  }
  function rememberNavigation(roles){
    if(!sameAccount())return;
    const summary={trainer:Boolean(roles.trainer),client:Boolean(roles.client)};
    rolesNow=summary;
    try{sessionStorage.setItem(navKey,JSON.stringify({owner,at:Date.now(),...summary}));}catch(_){}
    paintNavigation(summary);
    refreshAssignment();
  }
  function refreshNavigation(force=false){
    if(!sameAccount()){paintNavigation();return;}
    let saved;
    try{saved=JSON.parse(sessionStorage.getItem(navKey)||'null');}catch(_){}
    if(saved?.owner===owner&&typeof saved.trainer==='boolean'&&typeof saved.client==='boolean'){
      const ttl=saved.trainer||saved.client?45_000:12_000;
      const age=Date.now()-saved.at;
      if(age>=0&&age<ttl){
        rolesNow=saved;paintNavigation(saved);refreshAssignment();if(!force)return;
      }else paintNavigation();
    }
    if(!navRequest)navRequest=request('navigation').then(rememberNavigation).catch(()=>{}).finally(()=>{navRequest=null;});
  }
  window.DevFitCoach=Object.freeze({request,sameAccount,rememberNavigation,watchAssignment});
  if(nav&&coachPage){
    try{const saved=JSON.parse(sessionStorage.getItem(navKey)||'null');if(saved?.owner===owner)paintNavigation(saved);}catch(_){}
  }
  if(nav&&!coachPage){
    refreshNavigation(performance.getEntriesByType('navigation')[0]?.type==='reload');
    addEventListener('pageshow',e=>{if(e.persisted)refreshNavigation();});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)refreshNavigation();});
    addEventListener('storage',e=>{if(e.key==='devfit_user'&&!sameAccount())paintNavigation();});
  }
})();
