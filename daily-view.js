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
  // Records which food targets applied from which day, so a changed target
  // never re-judges days that were eaten under the old one.
  function noteTargets(nutrition,next,day){
    if(!nutrition||!Number.isFinite(ordinal(day)))return nutrition;
    const pick=t=>({cal:t?.cal??'',p:t?.p??'',c:t?.c??'',f:t?.f??''});
    const same=(a,b)=>['cal','p','c','f'].every(k=>String(a[k]??'')===String(b[k]??''));
    const history=Array.isArray(nutrition.targetHistory)?nutrition.targetHistory:[];
    const old=pick(nutrition.targets),now=pick(next);
    if(same(old,now))return nutrition;
    if(!history.length&&Object.values(old).some(v=>v!==''))history.push({from:'2000-01-01',...old});
    if(history.at(-1)?.from===day)Object.assign(history.at(-1),now);else history.push({from:day,...now});
    nutrition.targetHistory=history;
    nutrition.targets=now;
    return nutrition;
  }
  // Where the current pace leads. Uses only weigh-ins from this program and
  // says so when there is not enough to judge.
  const PACE=Object.freeze({loss:[.5,1],gain:[.25,.5]});
  function goalDirection(progress,start,day){
    const type=progress?.goalType==='gain'?'gain':progress?.goalType==='maintain'?'maintain':'loss';
    const target=entry(progress?.goal,limits.bw),first=ordinal(start),end=ordinal(day);
    const points=[];
    (Array.isArray(progress?.bw)?progress.bw:[]).forEach((row,w)=>(Array.isArray(row)?row:[]).forEach((v,d)=>{
      const kg=entry(v,limits.bw),at=first+w*7+d;
      if(kg!==null&&at<=end&&at>end-28)points.push([at,kg]);
    }));
    const recent=points.filter(p=>p[0]>end-7).map(p=>p[1]).sort((a,b)=>a-b),mid=recent.length>>1;
    const latest=points.length?points.at(-1)[1]:entry(progress?.startWeight,limits.bw);
    const trend=recent.length?(recent.length%2?recent[mid]:(recent[mid-1]+recent[mid])/2):latest;
    const out={type,target,trend,state:'setup',ratePct:null,rateKg:null,weeks:null,guideWeeks:null,weighIns:points.length};
    if(trend===null||target===null)return out;
    if(type==='maintain'){
      out.offPct=Math.abs(trend-target)/target*100;
      out.state=points.length<3?'collecting':out.offPct<3?'steady':'drifting';
      return out;
    }
    const gap=type==='loss'?trend-target:target-trend;
    if(gap<=0){out.state=points.length?'reached':'collecting';return out;}
    const [low,high]=PACE[type];
    out.guideWeeks=[Math.ceil(gap/(trend*high/100)),Math.ceil(gap/(trend*low/100))];
    const n=points.length,span=n?points.at(-1)[0]-points[0][0]:0;
    // Ten days and five weigh-ins: less than that is mostly water weight.
    if(n<5||span<10){out.state='collecting';out.need=Math.max(1,5-n);out.needDays=Math.max(0,10-span);return out;}
    const mx=points.reduce((a,p)=>a+p[0],0)/n,my=points.reduce((a,p)=>a+p[1],0)/n;
    const sxx=points.reduce((a,p)=>a+(p[0]-mx)**2,0);
    const slope=points.reduce((a,p)=>a+(p[0]-mx)*(p[1]-my),0)/sxx;
    const error=Math.sqrt(points.reduce((a,p)=>a+(p[1]-my-slope*(p[0]-mx))**2,0)/(n-2)/sxx);
    out.rateKg=slope*7;out.ratePct=slope*7/trend*100;
    const toward=(type==='loss'?-1:1)*slope,margin=2*error;
    const pace=(type==='loss'?-1:1)*out.ratePct;
    out.state=Math.abs(toward)<=margin||Math.abs(pace)<.1?'flat':toward<0?'away':pace<low?'slow':pace>high?'fast':'onpace';
    if(['slow','onpace','fast'].includes(out.state)){
      const range=[gap/(toward+margin)/7,gap/(toward-margin)/7].map(Math.ceil);
      if(range[1]<=52)out.weeks=range;
    }
    return out;
  }
  const span=([a,b])=>a===b?a+(a===1?' week':' weeks'):a+'–'+b+' weeks';
  // Plain words for each state. `full` is the Pro reading of the person's own pace.
  function explainDirection(d,day,full=true){
    const kg=v=>formatMetric('bw',Math.round(v*10)/10)+' kg',goal=d.target===null?'':kg(d.target);
    const verb=d.type==='gain'?'Gaining':'Losing',[low,high]=PACE[d.type]||[];
    const date=w=>new Date((ordinal(day)+w*7)*86400000).toLocaleDateString('en-MY',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'});
    const guide=d.guideWeeks?'At a healthy pace, '+goal+' usually takes about '+span(d.guideWeeks)+'.':'';
    const say=(title,detail,next,tone='wait')=>({title,detail,next,tone});
    if(d.state==='setup')return say('Set a target to see your direction','Add your weight and target. DevFit will show how long it usually takes.','Set your goal');
    if(d.state==='reached')return say('You reached '+goal,'Your 7-day weight is '+kg(d.trend)+'.','Start a new cycle to keep it or aim for a new goal.','good');
    if(d.type==='maintain'){
      if(d.state==='collecting')return say('Learning your normal weight','Log at least 3 weigh-ins this month.','Weigh in on a few mornings this week.');
      return d.state==='steady'?say('Holding steady','You are within 3% of '+goal+'. That counts as maintaining.','Keep your food and training as they are.','good')
        :say('Drifting from '+goal,'You are '+d.offPct.toFixed(1)+'% away. Under 3% counts as maintaining.','Check your calories against your target this week.','watch');
    }
    if(!full)return say('Your path to '+goal,guide,'Weigh in on 3 or more mornings a week.');
    if(d.state==='collecting')return say('Finding your pace',guide,
      'Needs '+(d.weighIns<5?d.need+' more weigh-in'+(d.need===1?'':'s'):'')+(d.weighIns<5&&d.needDays?' over ':'')+(d.needDays?d.needDays+' more day'+(d.needDays===1?'':'s'):'')+' to read your real pace.');
    const rate=Math.abs(d.rateKg).toFixed(1)+' kg a week';
    const when=d.weeks?'At this pace you reach '+goal+' between '+date(d.weeks[0])+' and '+date(d.weeks[1])+'.':'It is too early to give a date for '+goal+'.';
    const band='Guide: '+low+'–'+high+'% of your weight a week. You: '+Math.abs(d.ratePct).toFixed(1)+'%.';
    if(d.state==='onpace')return say(verb+' '+rate+', on pace',when,band+' Keep going.','good');
    if(d.state==='slow')return say(verb+' '+rate+', a little slow',when,band+(d.type==='loss'?' If this holds for 2 more weeks, try 100–200 kcal less a day.':' If this holds for 2 more weeks, try 100–200 kcal more a day.'),'watch');
    if(d.state==='fast')return say(verb+' '+rate+', faster than the guide',when,band+(d.type==='loss'?' Eating a little more helps protect muscle.':' Eating a little less helps limit fat gain.'),'watch');
    if(d.state==='away')return say('Moving away from '+goal,'Your weight is '+(d.rateKg>0?'up ':'down ')+rate+'.',d.type==='loss'?'Check your food log against your calorie target.':'Check that you are eating up to your calorie target.','watch');
    return say('Holding around '+kg(d.trend),'No clear change in the last 4 weeks.',d.type==='loss'?'If your food log matches your target, try 100–200 kcal less a day.':'If your food log matches your target, try 100–200 kcal more a day.','watch');
  }
  root.DevFitDaily=Object.freeze({localDay,entry,limits,formatMetric,overview,latestSessionDate,weightGoal,noteTargets,goalDirection,explainDirection});
})(typeof window==='undefined'?globalThis:window);
