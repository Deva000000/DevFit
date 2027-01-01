/* One definition of a coaching week, used by the trainer and the client.
   Input is seven plain days ending today, plus the trainer's targets. */
(function(root){
  'use strict';
  const num=v=>v===''||v==null||!Number.isFinite(Number(v))?null:Number(v);
  const KCAL_BAND=.1, PROTEIN_SHARE=.9;
  const weekday=day=>(new Date(day+'T12:00:00Z').getUTCDay()+6)%7;
  const whole=n=>Math.round(n).toLocaleString('en-MY');

  function targets(plan){
    return {training:Array.isArray(plan?.training)?plan.training:(plan?.schedule||[]).map(d=>Boolean(d?.exercises?.length)),
      kcal:num(plan?.kcal??plan?.nutrition?.kcal),protein:num(plan?.protein??plan?.nutrition?.protein),
      steps:num(plan?.steps),sleepMinutes:num(plan?.sleepMinutes)};
  }
  // Diet counts when calories are within 10% of target and protein reaches 90%.
  function dietMet(day,t){
    const kcal=num(day.kcal),protein=num(day.protein);
    if(kcal===null||(t.kcal===null&&t.protein===null))return null;
    return (t.kcal===null||Math.abs(kcal-t.kcal)<=t.kcal*KCAL_BAND+.5)&&(t.protein===null||(protein??0)>=t.protein*PROTEIN_SHARE-.5);
  }
  // Cell states: met, part (logged, off target), logged (no target), due (today, still open), open, rest, private.
  function score(plan,days,scopes){
    const t=targets(plan),shared=key=>!scopes||scopes[key]!==false;
    const week=Array.isArray(days)?days.slice(-7):[];
    const goalOf=(value,goal,still)=>goal!==null&&still&&!(value>=goal)?'due':value===null?'open':goal===null?'logged':value>=goal?'met':'part';
    const row=(key,label,scope,goal,cell)=>{
      const cells=week.map((d,i)=>shared(scope)?cell(d,i===week.length-1):'private');
      const hit=cells.filter(c=>c==='met').length,logged=cells.filter(c=>['met','part','logged'].includes(c)).length;
      return {key,label,cells,done:goal?hit:logged,goal,logged,shared:shared(scope)};
    };
    const planned=t.training.filter(Boolean).length;
    return [
      row('workouts','Workouts','workouts',planned,(d,last)=>d.trained?'met':!t.training.length?'open':t.training[weekday(d.day)]?(last?'due':'open'):'rest'),
      row('diet','Diet','nutrition',t.kcal===null&&t.protein===null?0:7,(d,last)=>{
        const met=dietMet(d,t),goal=t.kcal!==null||t.protein!==null;
        if(last&&goal&&!met&&!(t.kcal!==null&&num(d.kcal)>t.kcal))return 'due';
        return num(d.kcal)===null?'open':met===null?'logged':met?'met':'part';
      }),
      row('steps','Steps','checkins',t.steps===null?0:7,(d,last)=>goalOf(num(d.steps),t.steps,last)),
      row('sleep','Sleep','checkins',t.sleepMinutes===null?0:7,(d,last)=>goalOf(num(d.sleep)===null?null:num(d.sleep)*60,t.sleepMinutes,last&&num(d.sleep)===null))
    ];
  }
  const summary=r=>!r.shared?'Not shared':r.goal?Math.min(r.done,r.goal)+' of '+r.goal:r.logged+' logged';
  const daysBetween=(from,to)=>Math.round((Date.parse(to)-Date.parse(from))/864e5);

  // Why a trainer should open this client, most useful first.
  function attention(client,today){
    const s=client.scopes||{};
    if(!client.revision)return {level:'setup',action:'plan',reasons:['No plan sent yet']};
    if(!client.sharedFrom||!(s.workouts||s.nutrition||s.checkins))return {level:'setup',action:'open',reasons:['Not sharing logs yet']};
    const t=targets(client.plan),reasons=[];
    const from=[client.planDay,client.sharedFrom].filter(Boolean).sort().at(-1);
    const week=(client.days||[]).slice(-7),due=week.filter(d=>d.day>=from);
    const hasLog=d=>Boolean(d.trained)||['kcal','weight','steps','sleep'].some(k=>num(d[k])!==null);
    const last=week.filter(hasLog).at(-1);
    const quiet=last?daysBetween(last.day,today):Math.min(7,daysBetween(from,today));
    if(quiet>=3)reasons.push(last?'No logs for '+quiet+' days':'No logs in the last '+(quiet>=7?'7':quiet)+' days');
    if(s.workouts){
      const planned=due.filter(d=>d.day<today&&t.training[weekday(d.day)]).length;
      const done=due.filter(d=>d.trained).length,missed=planned-done;
      if(missed>=2)reasons.push('Missed '+missed+' of '+planned+' workouts');
    }
    if(s.nutrition&&t.kcal){
      const food=due.filter(d=>d.day<today&&num(d.kcal)!==null);
      const over=food.filter(d=>num(d.kcal)>t.kcal*(1+KCAL_BAND)).length,under=food.filter(d=>num(d.kcal)<t.kcal*(1-KCAL_BAND)).length;
      if(food.length>=3&&over*2>food.length)reasons.push('Over calories on '+over+' of '+food.length+' days');
      else if(food.length>=3&&under*2>food.length)reasons.push('Under calories on '+under+' of '+food.length+' days');
    }
    if(s.checkins&&t.sleepMinutes){
      const nights=due.map(d=>num(d.sleep)).filter(v=>v!==null);
      const mean=nights.reduce((a,b)=>a+b,0)/nights.length;
      if(nights.length>=3&&mean*60<=t.sleepMinutes-60)reasons.push('Sleeping '+mean.toFixed(1)+' h on average');
    }
    if(s.checkins&&t.steps){
      const walks=due.filter(d=>d.day<today).map(d=>num(d.steps)).filter(v=>v!==null);
      const mean=walks.reduce((a,b)=>a+b,0)/walks.length;
      if(walks.length>=3&&mean<t.steps*.7)reasons.push(whole(mean)+' steps a day on average');
    }
    if(reasons.length)return {level:'attention',action:'open',reasons};
    const wait=client.lastReview?daysBetween(client.lastReview,today):null;
    return {level:'ok',action:'open',reasons:[wait===null?'No feedback sent yet':wait>=7?'Last feedback '+wait+' days ago':'On plan']};
  }
  function weightChange(days){
    const list=(days||[]).map(d=>num(d.weight)).filter(v=>v!==null);
    return list.length<2?null:Math.round((list.at(-1)-list[0])*10)/10;
  }
  // Check-ins sit in week rows counted from the Monday of the program start.
  function checkin(progress,day){
    const out={weight:null,steps:null,sleep:null};
    for(const p of [{...progress,start:progress.programStart},...(Array.isArray(progress.programs)?progress.programs:[])]){
      const start=String(p?.start||'').slice(0,10);
      if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||day<start)continue;
      const at=daysBetween(start,day)+weekday(start),cell=key=>num(p[key]?.[Math.floor(at/7)]?.[at%7]);
      out.weight??=cell('bw');out.steps??=cell('steps');out.sleep??=cell('sleep');
    }
    return out;
  }
  // The client's own week, read from this device. Same shape as the trainer gets.
  function localWeek(docs,today){
    const out=[];
    const nutrition=docs.nutrition||{},training=docs.training||{},progress=docs.progress||{};
    const sessions=[...(training.sessions||[]),...(training.cycleArchive||[]).flatMap(a=>a?.sessions||[])];
    const worked=s=>(s?.logs||[]).some(l=>(l?.sets||[]).some(x=>num(x?.reps)>0||num(x?.min)>0||num(x?.km)>0));
    for(let i=6;i>=0;i--){
      const day=new Date(Date.parse(today)-i*864e5).toISOString().slice(0,10);
      const items=(nutrition.days?.[day]?.meals||[]).flatMap(m=>m?.items||[]);
      const sum=key=>Math.round(items.reduce((a,it)=>a+(num(it?.[key])||0),0));
      out.push({day,trained:sessions.some(s=>s?.date===day&&worked(s)),kcal:items.length?sum('cal'):null,protein:items.length?sum('p'):null,
        carbs:items.length?sum('c'):null,fat:items.length?sum('f'):null,...checkin(progress,day)});
    }
    return out;
  }
  // Spread a library routine across the week with rest in between.
  const SPREAD={1:[0],2:[0,3],3:[0,2,4],4:[0,1,3,4],5:[0,1,2,3,4],6:[0,1,2,3,4,5],7:[0,1,2,3,4,5,6]};
  root.DevFitCoachWeek=Object.freeze({targets,score,summary,attention,weightChange,localWeek,dietMet,weekday,spread:n=>SPREAD[n]?.slice()||null});
})(typeof window==='undefined'?globalThis:window);
