(function(root){
  'use strict';
  const pad=n=>String(n).padStart(2,'0');
  const localDay=(d=new Date())=>d.getFullYear()+'-'+pad(d.getMonth()+1)+'-'+pad(d.getDate());
  function ordinal(day){
    if(typeof day!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(day))return NaN;
    const dt=new Date(day+'T00:00:00Z');
    return !Number.isNaN(dt.valueOf())&&dt.toISOString().slice(0,10)===day?dt.valueOf()/86400000:NaN;
  }
  function weekStart(day){
    const n=ordinal(day);
    return n-((n+3)%7+7)%7;
  }
  function entry(v,{min=0,max=Infinity,integer=false}={}){
    if((typeof v!=='number'&&typeof v!=='string')||String(v).trim()==='')return null;
    const n=Number(v);
    return Number.isFinite(n)&&n>=min&&n<=max&&(!integer||Number.isInteger(n))?n:null;
  }
  const limits=Object.freeze({bw:Object.freeze({min:.1,max:1000}),steps:Object.freeze({min:0,max:100000,integer:true}),sleep:Object.freeze({min:0,max:24})});
  const whole=new Intl.NumberFormat('en-MY',{maximumFractionDigits:0});
  const decimal=new Intl.NumberFormat('en-MY',{maximumFractionDigits:2});
  function formatMetric(key,value){
    if(!Object.hasOwn(limits,key))return '—';
    const n=entry(value,limits[key]);
    return n===null?'—':(key==='steps'?whole:decimal).format(n);
  }
  function overview(progress,nutrition,start,day){
    const n=ordinal(day),s=ordinal(start),offset=n-s;
    const w=Math.floor(offset/7),d=offset%7;
    const cell=k=>offset>=0?entry(progress?.[k]?.[w]?.[d],limits[k]):null;
    const weight=cell('bw');
    let previousWeight=null;
    if(weight!==null){
      for(let i=offset-1;i>=0;i--){
        previousWeight=entry(progress?.bw?.[Math.floor(i/7)]?.[i%7],limits.bw);
        if(previousWeight!==null)break;
      }
    }
    const mealDay=nutrition?.days?.[day];
    let calories=null;
    if(Array.isArray(mealDay?.meals)){
      const all=mealDay.meals.flatMap(m=>Array.isArray(m?.items)?m.items:[]);
      const vals=all.map(item=>entry(item?.cal)).filter(v=>v!==null);
      if(vals.length)calories=Math.round(vals.reduce((a,b)=>a+b,0));
    }else if(mealDay)calories=entry(mealDay.cal);
    return {weight,previousWeight,steps:cell('steps'),sleep:cell('sleep'),calories,calorieTarget:entry(nutrition?.targets?.cal,{min:1})};
  }
  function latestSessionDate(sessions,selectedDay,today,match){
    const start=weekStart(selectedDay),limit=Math.min(start+6,ordinal(today));
    if(!Number.isFinite(start)||!Number.isFinite(limit))return null;
    let latest=null;
    for(const sess of sessions||[]){
      const n=ordinal(sess?.date);
      if(n>=start&&n<=limit&&(!latest||sess.date>latest)&&match(sess))latest=sess.date;
    }
    return latest;
  }
  // Compare only recorded weights dated on or before today. A ring describes
  // distance from the starting point, not the pace or quality of progress.
  function weightGoal(progress,start,day){
    const rows=Array.isArray(progress?.bw)?progress.bw:[];
    const startDay=ordinal(start), end=ordinal(day);
    const baseline=entry(progress?.startWeight,limits.bw);
    const target=entry(progress?.goal,limits.bw);
    let latest=null, date=null, age=null;
    for(let i=Math.min(end-startDay,rows.length*7-1);i>=0;i--){
      latest=entry(rows[Math.floor(i/7)]?.[i%7],limits.bw);
      if(latest!==null){
        date=new Date((startDay+i)*86400000).toISOString().slice(0,10);
        age=end-startDay-i;
        break;
      }
    }
    const directional=baseline!==null&&target!==null&&baseline!==target&&progress?.goalType!=='maintain';
    const percent=latest===null||!directional?null:
      Math.round(Math.max(0,Math.min(1,(latest-baseline)/(target-baseline)))*100);
    const reached=latest!==null&&directional&&(target>baseline?latest>=target:latest<=target);
    return {latest,date,age,baseline,target,percent:percent===100&&!reached?99:percent,reached};
  }
  root.DevFitDaily=Object.freeze({localDay,entry,limits,formatMetric,overview,latestSessionDate,weightGoal});
})(typeof window==='undefined'?globalThis:window);
