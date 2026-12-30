/* DevFit — shared scoring engine (single source of truth)
   Loaded by index.html (the app) AND the server-side PDF reports, so the score
   shown in-app is ALWAYS identical to the score printed on the report.
   Do NOT re-inline these functions in any page.

   What the weekly score is: "how much of this week met a published guideline?"
   Five signals, all worked out from what was logged, all counted equally.
   There is no recognised worldwide fitness score, so nothing here is a hidden
   weight or an opinion converted into points.

   Guidelines:
   • Weight loss 0.5–1.0 % of bodyweight a week (Helms 2014, JISSN) — in line
     with the CDC's gradual 1–2 lb a week.
   • Lean gain 0.25–0.5 % a week (Iraki 2019, Sports).
   • Maintain: within 3 % (Stevens 2006, Int J Obes).
   • Sleep: 7 hours or more for adults (AASM / Sleep Research Society 2015).
   • Steps: the person's own goal, else 7,000 a day (Ding 2025, Lancet Public Health).
   • Training: muscle-strengthening on 2+ days, or 150 active minutes (WHO 2020).
   • Food: the person's own targets. The ±10 % calorie allowance is DevFit's.

   Functions read the page-global `appData` / `freshCheckin` at call time.
*/
'use strict';

const SCORE_GUIDE=Object.freeze({
  loss:Object.freeze([0.5,1]), gain:Object.freeze([0.25,0.5]), maintainPct:3,
  sleepHours:7, steps:7000, strengthDays:2, activeMinutes:150, calorieTolerance:0.1, minDays:3, minSignals:3
});

// Null-safe by contract: an index past the end is "no data", never a crash.
function avg(arr){
  if(!Array.isArray(arr)) return null;
  const n = arr.filter(v=>v!=='').map(Number).filter(n=>!isNaN(n)&&n>0);
  return n.length ? n.reduce((a,b)=>a+b,0)/n.length : null;
}
function loggedValues(arr){
  if(!Array.isArray(arr)) return [];
  return arr.filter(v=>v!==''&&v!==null&&v!==undefined).map(Number).filter(n=>Number.isFinite(n)&&n>0);
}
function median(arr){
  const n=loggedValues(arr).sort((a,b)=>a-b);
  if(!n.length) return null;
  const m=Math.floor(n.length/2);
  return n.length%2?n[m]:(n[m-1]+n[m])/2;
}
function slopeOf(points){
  if(points.length<2) return null;
  const n=points.length, mx=points.reduce((a,p)=>a+p[0],0)/n, my=points.reduce((a,p)=>a+p[1],0)/n;
  const sxx=points.reduce((a,p)=>a+(p[0]-mx)**2,0);
  return sxx?points.reduce((a,p)=>a+(p[0]-mx)*(p[1]-my),0)/sxx:null;
}

function scoreStore(key){
  try{ return JSON.parse(localStorage.getItem(key)||'null')||{}; }catch(_){ return {}; }
}
function scoreYmd(d){ return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0'); }
function scoreWeekDates(w){
  const raw=String(appData.programStart||'').slice(0,10);
  let start=/^\d{4}-\d{2}-\d{2}$/.test(raw)?new Date(raw+'T00:00:00'):null;
  if(!start&&typeof programStartDate==='function') start=programStartDate();
  if(!start||isNaN(start)) return null;
  start=new Date(start); start.setDate(start.getDate()+(start.getDay()===0?-6:1-start.getDay()));
  return Array.from({length:7},(_,i)=>{ const d=new Date(start); d.setDate(start.getDate()+w*7+i); return scoreYmd(d); });
}

// A new food target must never re-judge days that were eaten under the old one.
function nutritionTargetsOn(nutrition,day,today){
  const history=Array.isArray(nutrition.targetHistory)?nutrition.targetHistory:[];
  if(day>=today||!history.length) return nutrition.targets||{};
  let match=history[0];
  for(const row of history) if(row&&row.from<=day) match=row;
  return match||{};
}

function weightSignal(w){
  const gt=appData.goalType||'loss', target=parseFloat(appData.goal)||null;
  const current=loggedValues((appData.bw||[])[w]), mid=median(current), min=SCORE_GUIDE.minDays;
  if(!current.length) return {val:null,status:'Not logged'};
  if(current.length<min) return {val:null,status:'Need '+min+' weigh-ins ('+current.length+'/'+min+' logged)'};
  if(gt==='maintain'){
    const base=target||parseFloat(appData.startWeight)||null;
    if(!base) return {val:null,status:'Set the weight you want to keep'};
    const off=Math.abs(mid-base)/base*100, limit=SCORE_GUIDE.maintainPct;
    return {val:off<limit?100:Math.round(limit/off*100),status:off.toFixed(1)+'% from your target. Within '+limit+'% counts as steady'};
  }
  if(target&&(gt==='loss'?mid<=target:mid>=target)) return {val:100,status:'Target reached'};
  if(w===0) return {val:null,status:'Baseline set: '+mid.toFixed(1)+' kg median ('+current.length+' logs) - Week 2 will show progress'};
  // One week of change is mostly water. Read the pace across up to four weeks.
  const points=[];
  for(let i=Math.max(0,w-3);i<=w;i++){ const row=loggedValues((appData.bw||[])[i]); if(row.length>=min) points.push([i,median(row)]); }
  if(points.length<2) return {val:null,status:'Waiting for a previous week with '+min+' weigh-ins'};
  const pace=slopeOf(points)/points[0][1]*100, toward=gt==='loss'?-pace:pace;
  const [low,high]=SCORE_GUIDE[gt==='gain'?'gain':'loss'];
  const val=toward<=0?0:toward<low?Math.round(toward/low*100):toward>high?Math.round(high/toward*100):100;
  const word=toward<=0.05?'Not moving towards your goal':toward<low?'Slower than the guide':toward>high?'Faster than the guide':'On pace';
  return {val,status:word+': '+(pace>0?'+':pace<0?'-':'')+Math.abs(pace).toFixed(1)+'% a week. Guide: '+low+'-'+high+'%'};
}

function foodSignal(dates,today){
  const nutrition=scoreStore('devfitNutritionV2'), rows=[];
  let hasTarget=false;
  for(const day of dates||[]){
    // Today's diary is still being filled in.
    if(day>=today) continue;
    const log=(nutrition.days||{})[day], target=nutritionTargetsOn(nutrition,day,today);
    const cal=Number(target.cal)||0, protein=Number(target.p)||0;
    if(cal||protein) hasTarget=true;
    if(!log) continue;
    const items=Array.isArray(log.meals)?log.meals.flatMap(m=>Array.isArray(m&&m.items)?m.items:[]):[log];
    const sum=k=>items.reduce((a,item)=>a+(Number(item&&item[k])||0),0);
    if(!(sum('cal')>0)||!(cal||protein)) continue;
    rows.push({cal:cal?Math.abs(sum('cal')-cal)<=cal*SCORE_GUIDE.calorieTolerance:null,
      protein:protein?sum('p')>=protein*(1-SCORE_GUIDE.calorieTolerance):null});
  }
  if(!hasTarget&&!Object.values(nutrition.targets||{}).some(v=>Number(v)>0)) return {val:null,status:'Set food targets to score this'};
  if(!rows.length) return {val:null,status:'Not logged'};
  if(rows.length<SCORE_GUIDE.minDays) return {val:null,status:'Need '+SCORE_GUIDE.minDays+' full days ('+rows.length+'/'+SCORE_GUIDE.minDays+' logged)'};
  const share=k=>{ const known=rows.filter(r=>r[k]!==null); return known.length?{hit:known.filter(r=>r[k]).length,of:known.length}:null; };
  const cal=share('cal'), protein=share('protein'), parts=[cal,protein].filter(Boolean);
  return {val:Math.round(parts.reduce((a,p)=>a+p.hit/p.of,0)/parts.length*100),
    status:[cal&&'Calories on target '+cal.hit+' of '+cal.of+' days',protein&&'protein '+protein.hit+' of '+protein.of].filter(Boolean).join(', ')};
}

function trainingSignal(dates,today){
  const training=scoreStore('devfitTrainingV1');
  const sessions=(training.sessions||[]).concat((training.cycleArchive||[]).flatMap(a=>(a&&a.sessions)||[]));
  if(!dates||!sessions.length) return {val:null,status:'Not logged'};
  const strength=new Set(); let minutes=0;
  for(const session of sessions){
    if(!session||!dates.includes(session.date)||session.date>today) continue;
    for(const log of session.logs||[]) for(const set of log.sets||[]){
      if(Number(set.reps)>0||Number(set.weight)>0) strength.add(session.date);
      minutes+=Number(set.min)>0?Number(set.min):0;
    }
  }
  const need=SCORE_GUIDE.strengthDays, val=Math.round(Math.min(1,Math.max(strength.size/need,minutes/SCORE_GUIDE.activeMinutes))*100);
  const status=strength.size+' strength '+(strength.size===1?'day':'days')+(minutes?', '+Math.round(minutes)+' active minutes':'')+'. Guide: '+need+' days a week';
  if(dates[0]>today) return {val:null,status:'Not started'};
  // A week that is still running is unfinished, not failed.
  if(val<100&&dates[6]>=today) return {val:null,status:'So far '+status.charAt(0).toLowerCase()+status.slice(1)};
  return {val,status};
}

function dayShareSignal(values,meets,text){
  const min=SCORE_GUIDE.minDays, days=loggedValues(values), hit=days.filter(meets).length;
  if(!days.length) return {val:null,status:'Not logged'};
  if(days.length<min) return {val:null,status:'Need '+min+' days ('+days.length+'/'+min+' logged)'};
  return {val:Math.round(hit/days.length*100),status:hit+' of '+days.length+' logged '+text};
}

// Returns {overall, scores, totalWeight, signalCount, coverage, confidence}.
function calcTrueScore(w){
  const ci=(appData.weeklyCheckin||[])[w]||(typeof freshCheckin==='function'?freshCheckin():{});
  const dates=scoreWeekDates(w), today=scoreYmd(new Date());
  // stepGoal is stamped on earlier weeks when the goal changes mid-program.
  const stepGoal=Number(ci.stepGoal)||Number(appData.targetSteps)||SCORE_GUIDE.steps;
  const each=100/5;
  const scores={
    bw:{label:'Weight pace',...weightSignal(w)},
    diet:{label:'Food',...foodSignal(dates,today)},
    training:{label:'Training',...trainingSignal(dates,today)},
    sleep:{label:'Sleep',...dayShareSignal((appData.sleep||[])[w],h=>h>=SCORE_GUIDE.sleepHours,'nights had '+SCORE_GUIDE.sleepHours+' hours or more')},
    steps:{label:'Steps',...dayShareSignal((appData.steps||[])[w],n=>n>=stepGoal,'days reached '+stepGoal.toLocaleString('en-US')+' steps')}
  };
  Object.values(scores).forEach(s=>{ s.weight=each; });
  const known=Object.values(scores).filter(s=>s.val!==null);
  const signalCount=known.length, coverage=signalCount*each;
  // Two signals are never presented as a complete week.
  const overall=signalCount>=SCORE_GUIDE.minSignals?Math.round(known.reduce((a,s)=>a+s.val,0)/signalCount):null;
  const confidence=signalCount===5?'High':signalCount>=SCORE_GUIDE.minSignals?'Moderate':'Low';
  return {overall,scores,totalWeight:coverage,signalCount,coverage,confidence};
}
