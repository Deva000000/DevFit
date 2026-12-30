/* DevFit — weekly review and calorie advice.
   Pure functions: they read saved logs and return plain facts and words.
   Nothing here changes a target. The person always decides. */
(function(root){
  'use strict';
  const D=root.DevFitDaily;
  const ADVICE=Object.freeze({
    bw:'Log every meal this week and stay close to your calorie target.',
    diet:'Plan one meal ahead each day so you land near your food targets.',
    training:'Pick two days for strength training now and put them in your week.',
    sleep:'Go to bed 30 minutes earlier on work nights.',
    steps:'Add a 10-minute walk after one meal each day.'
  });
  const START=Object.freeze({bw:'Weigh in on 3 mornings.',diet:'Log your meals on 3 full days.',training:'Log your workouts.',sleep:'Log your sleep on 3 nights.',steps:'Log your steps on 3 days.'});

  // result and before are calcTrueScore() rows for the finished week and the one before it.
  function build(result,before,weights){
    const rows=Object.entries(result.scores).map(([key,s])=>({key,...s}));
    const scored=rows.filter(s=>s.val!==null);
    if(!scored.length)return null;
    const wins=scored.filter(s=>s.val>=80).sort((a,b)=>b.val-a.val).slice(0,2);
    const low=scored.filter(s=>s.val<80).sort((a,b)=>a.val-b.val)[0];
    const missing=rows.find(s=>s.val===null);
    const focus=low?{label:low.label,status:low.status,action:ADVICE[low.key]}
      :missing?{label:missing.label,status:missing.status,action:START[missing.key]}
      :{label:'Keep going',status:'Every signal was on target.',action:'Repeat last week. Nothing needs to change.'};
    const change=weights[0]!==null&&weights[1]!==null?Math.round((weights[0]-weights[1])*10)/10:null;
    return {wins:wins.map(s=>({label:s.label,status:s.status})),focus,score:result.overall,
      scoreChange:result.overall!==null&&before&&before.overall!==null?result.overall-before.overall:null,
      weight:weights[0],weightChange:change};
  }

  function dayCalories(log){
    if(!log)return 0;
    const items=Array.isArray(log.meals)?log.meals.flatMap(m=>Array.isArray(m?.items)?m.items:[]):[log];
    return items.reduce((a,item)=>a+(Number(item?.cal)||0),0);
  }
  const plusDays=(day,n)=>new Date(Date.parse(day+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
  const WAIT_DAYS=14,LOGGED_DAYS=8,WEIGH_INS=6,TOLERANCE=.1;

  // Suggests a small calorie change only when the logs can support one: two
  // weeks on the same target, enough weigh-ins, and food eaten close to it.
  function calorieAdvice(progress,nutrition,start,day){
    const target=D.entry(nutrition?.targets?.cal,{min:1}),calc=nutrition?.calc||{},age=Number(calc.age)||null;
    if(target===null||(age!==null&&age<18))return null;
    if(nutrition.adviceSnooze&&nutrition.adviceSnooze>day)return null;
    const history=Array.isArray(nutrition.targetHistory)?nutrition.targetHistory:[];
    const changed=history.length?history.at(-1).from:start,since=changed>start?changed:start;
    if(plusDays(since,WAIT_DAYS)>day)return null;
    let kind=progress?.goalType==='gain'?'gain':'loss',read;
    if(progress?.goalType==='maintain'){
      const now=D.goalDirection(progress,start,day,since);
      if(now.state!=='drifting')return null;
      kind=now.trend>now.target?'loss':'gain';
    }
    read=D.goalDirection({...progress,goalType:kind},start,day,since);
    if(read.weighIns<WEIGH_INS||read.span<WAIT_DAYS-2)return null;
    const pace=(kind==='loss'?-1:1)*read.ratePct,low=kind==='loss'?.5:.25,high=kind==='loss'?1:.5;
    const behind=['flat','away'].includes(read.state)||(read.state==='slow'&&pace<low/2);
    const ahead=read.state==='fast'&&progress.goalType!=='maintain';
    if(!behind&&!ahead)return null;
    const words=D.explainDirection(read,day),eaten=[];
    for(let i=1;i<=WAIT_DAYS;i++){
      const at=plusDays(day,-i),cal=at>=since?dayCalories(nutrition.days?.[at]):0;
      if(cal>0)eaten.push(cal);
    }
    const height=Number(calc.ht)/100,bmi=height>1?read.trend/(height*height):null;
    if(kind==='loss'&&behind&&bmi!==null&&bmi<18.5)return null;
    if(eaten.length<LOGGED_DAYS)return {state:'log',title:words.title,
      detail:'Your food is logged on '+eaten.length+' of the last 14 days. Log at least '+LOGGED_DAYS+' so DevFit can tell if your calorie target needs to change.'};
    const average=Math.round(eaten.reduce((a,b)=>a+b,0)/eaten.length);
    if(Math.abs(average-target)>target*TOLERANCE)return {state:'match',title:words.title,
      detail:'You ate about '+average.toLocaleString('en-US')+' kcal a day. Your target is '+target.toLocaleString('en-US')+'. Get closer to the target first, before changing it.'};
    const gap=behind?read.trend*low/100-(kind==='loss'?-1:1)*read.rateKg:(kind==='loss'?-1:1)*read.rateKg-read.trend*high/100;
    const step=Math.round(Math.max(100,Math.min(200,gap*7700/7))/50)*50;
    const less=(kind==='loss')===behind;
    // DevFit's own cautious floor. NHLBI plans start at 1,000 (women) and 1,200 (men).
    const floor=calc.sex==='f'?1200:1500,to=Math.round((target+(less?-step:step))/10)*10;
    if(less&&to<floor)return {state:'floor',title:words.title,
      detail:'Your target is already close to the lowest DevFit suggests ('+floor.toLocaleString('en-US')+' kcal). Add daily steps instead of eating less, or ask a doctor or dietitian.'};
    const carbs=D.entry(nutrition.targets.c);
    // Protein and fat stay the same; carbs carry the difference.
    const next={...nutrition.targets,cal:to,...(carbs===null?{}:{c:Math.max(0,Math.round(carbs+(to-target)/4))})};
    return {state:'change',title:words.title,from:target,to,next,
      detail:'You ate close to your target for 2 weeks, so the target itself needs a small change.'};
  }
  root.DevFitReview=Object.freeze({build,calorieAdvice,plusDays});
})(typeof window==='undefined'?globalThis:window);
