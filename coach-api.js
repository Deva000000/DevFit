(function(){
  'use strict';
  const errors={
    forbidden:'This workspace is only available to approved trainers and their connected clients.',
    not_found:'This invitation or connection is no longer available.',
    invalid:'Check the date and values you entered, then try again.',
    conflict:'This item changed. Refresh before publishing again.',
    seat_limit:'Your team is at its seat limit. Cancel an unused invite or contact DevFit.',
    team_required:'Save your team name in Setup before inviting clients.',
    already_connected:'Disconnect from your current trainer before joining another team.',
    coach_busy:'Too many requests. Wait a minute and try again.',
    coach_unavailable:'Coaching is temporarily unavailable. Please try again.'
  };
  const account=()=>String(window.DevFitAuth?.getUser()?.email||'').toLowerCase();
  const owner=account();
  async function request(action,data={}){
    const token=window.DevFitAuth?.getToken();
    if(!owner||owner!==account()||!token)throw Error('Sign in again to open Coaching.');
    const controller=new AbortController();
    const timer=setTimeout(()=>controller.abort(),20000);
    try{
      const response=await fetch('/api/data',{method:'POST',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},
        body:JSON.stringify({...data,action,op:'coach',deviceId:localStorage.getItem('devfit_device_id')})});
      const payload=await response.json();
      if(owner!==account())throw Error('Account changed. Reopen Coaching.');
      if(!response.ok){const e=Error(errors[payload.error]||'Could not load Coaching. Check your connection and retry.');e.code=payload.error;throw e;}
      return payload;
    }finally{clearTimeout(timer);}
  }
  window.DevFitCoach=Object.freeze({request,sameAccount:()=>Boolean(owner&&owner===account())});
})();
