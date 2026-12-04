(function(){
  'use strict';
  const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
  const auth=()=>String(window.DevFitAuth?.getUser()?.email||'').trim().toLowerCase();
  const owner=auth(),ttl=6*3600000;
  const key='devfit_native_coach_draft_v1';
  const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
  const params=new URLSearchParams(location.search);
  const requested=params.has('coachDraft'),id=params.get('coachDraft');
  const clone=v=>JSON.parse(JSON.stringify(v));
  const num=v=>v===''||v==null?null:Number(v);
  const macros={cal:'kcal',p:'protein',c:'carbs',f:'fat'};
  const safeOwner=()=>Boolean(owner&&auth()===owner&&window.DevFitAuth?.getToken());
  function read(link){
    if(!safeOwner()||!uuid.test(link||''))return null;
    try{
      const saved=JSON.parse(sessionStorage.getItem(key)||'null');
      return saved?.owner===owner&&saved.id===link&&Date.now()-saved.at>=0&&Date.now()-saved.at<ttl&&
        saved.plan?.schedule?.length===7&&saved.plan.nutrition? saved:null;
    }catch(_){return null;}
  }
  function store(draft){
    if(!safeOwner()||!uuid.test(draft?.id||''))throw Error('Sign in again before saving the coach draft.');
    sessionStorage.setItem(key,JSON.stringify({...draft,owner,at:Date.now()}));
  }
  function clear(link){
    if(read(link))sessionStorage.removeItem(key);
  }
  const active=requested?read(id):null;
  if(requested)document.documentElement.dataset.coachDraft=active?'open':'unavailable';
  function continueTo(kind,link,name,plan,revision,day=0){
    store({id:link,name,plan,revision,day});
    history.replaceState(null,'','coach.html?planDraft='+encodeURIComponent(link));
    location.assign((kind==='nutrition'?'nutrition.html':'workouts.html')+'?coachDraft='+encodeURIComponent(link)+(kind==='training-library'?'#training-library':''));
  }
  function workout(day,tag){
    if(!day?.name&&!day?.exercises?.length)return null;
    return {id:tag,name:day.name||'Coach workout',exercises:(day.exercises||[]).map((e,i)=>({
      id:tag+'-'+i,name:e.name,type:e.kind==='cardio'?'cardio':'strength',
      tSets:e.sets??'',tReps:e.reps??'',tMin:e.minutes??'',tKm:e.km??'',tLoad:e.load??''
    }))};
  }
  function draftTraining(){
    if(!active)return {plan:{workouts:[]},sessions:[]};
    const w=workout(active.plan.schedule[active.day],'coach-draft-'+active.day);
    return {plan:{workouts:w?[w]:[],notes:active.plan.workoutNotes||''},sessions:[]};
  }
  function saveTraining(data){
    if(!active)throw Error('This draft isn’t available.');
    const w=data.plan.workouts[0];
    active.plan.schedule[active.day]={name:(w?.name||'').trim(),exercises:(w?.exercises||[]).map(e=>
      e.type==='cardio'
        ?{kind:'cardio',name:e.name.trim(),minutes:num(e.tMin),km:num(e.tKm)}
        :{name:e.name.trim(),sets:num(e.tSets),reps:num(e.tReps),load:num(e.tLoad)})};
    active.plan.workoutNotes=data.plan.notes||'';
    store(active);
  }
  function mapLibraryPlan(plan,assignments){
    const workouts=plan?.workouts;
    if(!Array.isArray(workouts)||!workouts.length||workouts.length>7||assignments.length!==workouts.length)
      throw Error('A coach schedule can use 1–7 saved workouts.');
    if(new Set(assignments).size!==assignments.length||assignments.some(i=>!Number.isInteger(i)||i<0||i>6))
      throw Error('Choose a different weekday for each workout.');
    const schedule=days.map(()=>({name:'',exercises:[]}));
    workouts.forEach((w,i)=>{
      if(!Array.isArray(w?.exercises)||w.exercises.length>12)throw Error('Each coach workout can contain up to 12 exercises.');
      const text=(value,max)=>String(value??'').trim().slice(0,max);
      const value=(v,min,max,whole=false)=>{
        const n=Number(v);
        return v!==''&&v!=null&&Number.isFinite(n)&&n>=min&&n<=max&&(!whole||Number.isInteger(n))?Math.round(n*100)/100:null;
      };
      schedule[assignments[i]]={name:text(w.name,60),exercises:w.exercises.map(e=>{
        const name=text(e?.name,80);
        return e?.type==='cardio'
          ?{kind:'cardio',name,minutes:value(e.tMin,0,1440),km:value(e.tKm,0,1000)}
          :{name,sets:value(e?.tSets,1,30,true),reps:value(e?.tReps,1,1000,true),load:value(e?.tLoad,0,1500)};
      })};
    });
    return {schedule,workoutNotes:String(plan.notes??'').slice(0,1800)};
  }
  function importLibraryPlan(plan,assignments){
    if(!active)throw Error('This draft isn’t available.');
    const old=active.plan,day=active.day;
    active.plan={...old,...mapLibraryPlan(plan,assignments)};active.day=assignments[0];
    try{store(active);}catch(e){active.plan=old;active.day=day;throw e;}
  }
  function snapshotTraining(){
    if(!active||!safeOwner())throw Error('This draft isn’t available.');
    return {name:'',client:'',notes:active.plan.workoutNotes||'',workouts:active.plan.schedule
      .map((day,i)=>workout(day,'coach-template-'+i)).filter(Boolean)};
  }
  function clearTraining(){
    if(!active)throw Error('This draft isn’t available.');
    const old=active.plan;
    active.plan={...old,schedule:days.map(()=>({name:'',exercises:[]})),workoutNotes:''};
    try{store(active);}catch(e){active.plan=old;throw e;}
  }
  function draftNutrition(date){
    const plan=active?.plan.nutrition;
    const targets=Object.fromEntries(Object.entries(macros).map(([k,v])=>[k,plan?.[v]??'']));
    return {targets,days:plan?.meals?.length?{[date]:{meals:editableMeals(plan.meals)}}:{}};
  }
  function editableMeals(meals){
    return meals.map((m,i)=>({id:'planned-'+i,name:m.name,items:m.items.map((it,j)=>({...clone(it),id:'planned-'+i+'-'+j}))}));
  }
  function saveNutrition(data,date){
    if(!active)throw Error('This draft isn’t available.');
    const meals=data.days[date]?.meals||[];
    active.plan.nutrition.meals=meals.map(m=>({name:m.name.slice(0,60),items:m.items.map(it=>({
      name:it.name.slice(0,150),brand:(it.brand||'').slice(0,100),grams:num(it.grams),base:it.base?Object.fromEntries(Object.keys(macros).map(k=>[k,Number(it.base[k])||0])):null,
      cal:Number(it.cal)||0,p:Number(it.p)||0,c:Number(it.c)||0,f:Number(it.f)||0
    }))}));
    for(const [k,v] of Object.entries(macros))active.plan.nutrition[v]=num(data.targets[k]);
    store(active);
  }
  function mount(kind,onSwitchDay){
    if(!requested)return null;
    const el=document.createElement('section');el.className='card coach-native-banner';el.id='coach-native-banner';
    const title=document.createElement('h2');
    title.textContent=active?(kind==='training'?'Workout draft':'Meal plan draft')+' · '+active.name:'Coach draft unavailable';
    const caption=document.createElement('p');
    caption.textContent=active?'You’re editing an unsent client plan. Your own logs and plan are separate.':'Open Coach Setup and select a client to start a draft.';
    const status=document.createElement('p');status.setAttribute('role','status');status.id='coach-native-status';
    const back=document.createElement('a');back.className='coach-native-back';
    back.textContent='Back to Coach Setup';
    back.href=active?'coach.html?planDraft='+encodeURIComponent(active.id):'coach.html';
    el.append(title,caption);
    if(active&&kind==='training'){
      const label=document.createElement('label');label.textContent='Workout day ';
      const select=document.createElement('select');select.id='coach-native-day';
      days.forEach((name,i)=>{const option=document.createElement('option');option.value=i;option.textContent=name;select.append(option);});
      select.value=active.day;
      select.onchange=()=>{
        const before=active.day;
        if(saveError){select.value=before;return;}
        active.day=Number(select.value);
        try{store(active);onSwitchDay();}catch(e){active.day=before;select.value=before;status.textContent='Could not switch days. Keep this tab open and retry.';}
      };
      label.append(select);el.append(label);
    }
    el.append(back,status);document.querySelector('.page .header')?.after(el);
    back.addEventListener('click',e=>{if(saveError)e.preventDefault();});
    setSaveError(saveError);
    return status;
  }
  let saveError=false;
  function setSaveError(on){
    saveError=on;
    const status=document.getElementById('coach-native-status');
    if(status)status.textContent=on?'Draft could not be saved. This tab still has your edits. Free up device storage and make another edit to retry.':'';
  }
  if(active)addEventListener('beforeunload',e=>{if(saveError){e.preventDefault();e.returnValue='';}});
  function forDay(connection,date){
    if(!uuid.test(connection?.id||'')||!/^\d{4}-\d{2}-\d{2}$/.test(date))return null;
    const day=(new Date(date+'T12:00:00Z').getUTCDay()+6)%7;
    const slot=connection.plan?.schedule?.[day];
    return slot?.exercises?.length?workout(slot,'assigned-'+connection.id+'-'+day+'-r'+(Number(connection.revision)||0)):null;
  }
  function nutritionChoices(connection){
    if(!uuid.test(connection?.id||''))return [];
    return editableMeals(connection.plan?.nutrition?.meals||[]).filter(m=>m.items.length).map(m=>{
      const id='coach-'+connection.id+'-r'+(Number(connection.revision)||0)+'-'+m.id;
      return {...m,id,items:m.items.map((it,j)=>({...it,id:id+'-'+j,source:'coach'}))};
    });
  }
  window.DevFitCoachPlan=Object.freeze({requested,active,read,store,clear,continueTo,draftTraining,saveTraining,draftNutrition,saveNutrition,mount,forDay,nutritionChoices,safeOwner,setSaveError,mapLibraryPlan,importLibraryPlan,snapshotTraining,clearTraining,days});
})();
