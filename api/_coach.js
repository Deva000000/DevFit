import {rateLimit,sbRpc,sha256Hex} from './_lib.js';

const UUID=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const EMAIL=/^[a-z0-9.!#$%&'*+/=?^_{}|~-]+@[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?\.[a-z]{2,}$/i;
const reads=new Set(['home','navigation','roster','day','overview']);
const ops=new Set([...reads,'profile','invite','accept','disconnect','sharing','publish','review']);
const messages={forbidden:403,not_found:404,invalid:400,account_unavailable:404,
  conflict:409,seat_limit:409,team_required:409,already_connected:409};
const inputErrors=new Set(['profile_team','profile_email','profile_phone','invite_email']);
const clean=(v,max,min=0)=>{
  if(typeof v!=='string')throw Error('invalid');
  const s=v.trim();
  if(s.length<min||s.length>max||/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/.test(s))throw Error('invalid');
  return s;
};
const email=(v,optional=false)=>{
  const s=clean(v,254).toLowerCase();
  if(!(optional&&!s)&&!EMAIL.test(s))throw Error('invalid');
  return s;
};
const id=v=>{if(typeof v!=='string'||!UUID.test(v))throw Error('invalid');return v;};
const integer=(v,min,max)=>{if(!Number.isInteger(v)||v<min||v>max)throw Error('invalid');return v;};
const target=(v,min,max)=>v===null?null:integer(v,min,max);
const object=v=>{if(!v||typeof v!=='object'||Array.isArray(v))throw Error('invalid');return v;};
const date=v=>{
  if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))throw Error('invalid');
  if(new Date(v).toISOString().slice(0,10)!==v)throw Error('invalid');
  return v;
};
const bool=v=>{if(typeof v!=='boolean')throw Error('invalid');return v;};
const namedError=(code,validate)=>{
  try{return validate();}catch(_){throw Error(code);}
};

export function normalizeCoachPhone(value){
  const input=clean(value,40);
  if(!input)return '';
  const compact=input.replace(/[\p{Zs}().-]/gu,'');
  // Malaysian mobile numbers can be entered as 01…, 601…, or +601….
  const phone=/^01\d{8,9}$/.test(compact)?'+60'+compact.slice(1):
    /^601\d{8,9}$/.test(compact)?'+'+compact:compact;
  if(!/^\+[1-9]\d{6,14}$/.test(phone)||(/^\+60/.test(phone)&&!/^\+60[1-9]/.test(phone)))throw Error('invalid');
  return phone;
}

export function coachPlan(input){
  const p=object(input),n=object(p.nutrition);
  const decimal=(v,max)=>{if(typeof v!=='number'||!Number.isFinite(v)||v<0||v>max)throw Error('invalid');return Math.round(v*100)/100;};
  const macros=v=>Object.fromEntries(Object.entries({cal:20000,p:2500,c:3500,f:2000}).map(([key,max])=>[key,decimal(v[key],max)]));
  if(!Array.isArray(p.schedule)||p.schedule.length!==7)throw Error('invalid');
  const schedule=p.schedule.map(inputDay=>{
    const d=object(inputDay);
    if(!Array.isArray(d.exercises)||d.exercises.length>12)throw Error('invalid');
    return {name:clean(d.name,60),exercises:d.exercises.map(inputEx=>{
      const ex=object(inputEx);
      const name=clean(ex.name,80,1);
      if(ex.kind==='cardio')return {kind:'cardio',name,minutes:ex.minutes==null?null:decimal(ex.minutes,1440),km:ex.km==null?null:decimal(ex.km,1000)};
      const load=ex.load;
      if(load!==null&&(typeof load!=='number'||!Number.isFinite(load)||load<0||load>1500||Math.round(load*100)/100!==load))throw Error('invalid');
      const sets=integer(ex.sets,1,30),reps=integer(ex.reps,1,1000);
      // An optional upper rep count keeps ranges such as 8–12.
      return {name,sets,reps,...(ex.repsMax==null?{}:{repsMax:integer(ex.repsMax,reps,1000)}),load};
    })};
  });
  const plan={schedule,nutrition:{kcal:target(n.kcal,1,15000),protein:target(n.protein,0,2000),carbs:target(n.carbs,0,3000),fat:target(n.fat,0,1500),
    guide:clean(n.guide,1800)},steps:target(p.steps,1,100000),sleepMinutes:target(p.sleepMinutes,1,1440),workoutNotes:clean(p.workoutNotes,1800)};
  if(n.meals!==undefined){
    if(!Array.isArray(n.meals)||n.meals.length>8)throw Error('invalid');
    plan.nutrition.meals=n.meals.map(m=>{
      m=object(m);
      if(!Array.isArray(m.items)||m.items.length>16)throw Error('invalid');
      return {name:clean(m.name,60,1),items:m.items.map(it=>{
        it=object(it);
        return {name:clean(it.name,150,1),brand:clean(it.brand??'',100),grams:it.grams==null?null:decimal(it.grams,10000),
          base:it.base==null?null:macros(object(it.base)),...macros(it)};
      })};
    });
  }
  if(Buffer.byteLength(JSON.stringify(plan))>20000)throw Error('invalid');
  return plan;
}

function args(op,b){
  switch(op){
    case 'home':case 'navigation':case 'overview': return {};
    case 'roster': return b.day===undefined?{}:{day:date(b.day)};
    case 'day': return b.day===undefined?{id:id(b.id)}:{id:id(b.id),day:date(b.day)};
    case 'profile': {
      const team=namedError('profile_team',()=>{
        const name=clean(b.team,60,2);
        if(/[\r\n\t]/.test(name))throw Error('invalid');
        return name;
      });
      const contactEmail=b.contactEmail===undefined?undefined:namedError('profile_email',()=>email(b.contactEmail,true));
      const phone=b.phone===undefined?undefined:namedError('profile_phone',()=>normalizeCoachPhone(b.phone));
      return {team,contactEmail,phone};
    }
    case 'invite':return {email:namedError('invite_email',()=>email(b.email))};
    case 'accept':case 'disconnect':return {id:id(b.id)};
    case 'sharing':return {id:id(b.id),workouts:bool(b.workouts),nutrition:bool(b.nutrition),checkins:bool(b.checkins)};
    case 'publish':return {id:id(b.id),revision:integer(b.revision,0,2147483646),plan:coachPlan(b.plan)};
    case 'review':return {id:id(b.id),day:date(b.day),requestId:id(b.requestId),note:clean(b.note,2000,1)};
    default:throw Error('invalid');
  }
}

function send(res,result) {
  if(!result?.status){res.status(503).json({error:'coach_unavailable'});return;}
  if(result.status!=='ok'){res.status(messages[result.status]||503).json({error:result.status});return;}
  const {status,...data}=result;
  res.status(200).json(data);
}

export const coachNews=link=>(Number(link.revision)||0)+'|'+(link.reviews?.[0]?.created_at||'');

export async function handleCoach(res,actor,body) {
  const op=body.action;
  let values;
  try{if(!ops.has(op))throw Error('invalid');values=args(op,body);}
  catch(e){res.status(400).json({error:inputErrors.has(e.message)?e.message:'invalid'});return;}
  if(op==='invite'&&values.email===actor){res.status(400).json({error:'self_invite'});return;}
  const stopsSharing=op==='disconnect'||(op==='sharing'&&!values.workouts&&!values.nutrition&&!values.checkins);
  if(!reads.has(op)&&!stopsSharing){
    const limit=await rateLimit('coach:'+op+':'+sha256Hex(actor),op==='invite'?12:45,60,{failClosed:true});
    if(!limit.ok){res.status(limit.unavailable?503:429).json({error:limit.unavailable?'coach_unavailable':'coach_busy'});return;}
  }
  if(op==='profile'&&(values.contactEmail===undefined||values.phone===undefined)){
    const current=await sbRpc('devfit_coach_workspace',{p_actor:actor,p_op:'home',p_args:{}});
    if(current?.status!=='ok'){send(res,current);return;}
    if(!current.trainer){send(res,{status:'forbidden'});return;}
    values.contactEmail??=current.trainer.contactEmail||'';
    values.phone??=current.trainer.phone||'';
  }
  if(op==='overview'){
    // Null means the weekly migration is not installed yet: the roster still works.
    const week=await sbRpc('devfit_coach_overview',{p_actor:actor});
    send(res,week||{status:'ok',clients:null});return;
  }
  const result=await sbRpc('devfit_coach_workspace',{p_actor:actor,p_op:op==='navigation'?'home':op,p_args:values});
  if(op==='navigation'&&result?.status==='ok'){
    // `news` is an opaque marker that changes with a new invite, plan or review.
    const link=result.connection;
    send(res,{status:'ok',trainer:Boolean(result.trainer),client:Boolean(link||result.invites?.length),
      news:link?coachNews(link):result.invites?.length?'invite':''});return;
  }
  // Contact values are private profile settings, not client-facing account data.
  if(op==='home'&&result?.status==='ok'){
    for(const record of [result.trainer,result.connection])if(record){delete record.contactEmail;delete record.phone;}
  }
  send(res,result);
}

export async function handleCoachOwner(res,action,body) {
  let values;
  try{
    values={p_email:email(body.email),p_enabled:action==='coachRole'?null:bool(body.enabled),
      p_seats:action==='coachRole'?null:integer(body.seats,1,50)};
  }catch(_){res.status(400).json({error:'invalid'});return;}
  send(res,await sbRpc('devfit_coach_owner',values));
}
