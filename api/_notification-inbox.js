import {sbSelect,sbRpc,sha256Hex} from './_lib.js';
import {isOwner,PANEL_PATH} from './_owner.js';

const PAGE_SIZE=25;
const DAY=86400000;
const UUID=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const PAID_STATES={paid:'Payment confirmed',pending:'Payment pending',refunded:'Payment refunded',disputed:'Payment under review',expired:'Checkout expired'};
const QR_STATES={pending:'Receipt submitted',verified:'Receipt verified',rejected:'Receipt not approved'};
const day=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;
const date=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const arr=value=>Array.isArray(value)?value:[];
const trim=(value,n)=>typeof value==='string'?value.trim().slice(0,n):'';

export function personalRecords(data,today){
  // Use retained sessions, including archives, not the current plan or progress charts.
  const perDay=new Map();
  const sessions=[...arr(data?.sessions),...arr(data?.cycleArchive).flatMap(a=>arr(a?.sessions))].slice(0,6000);
  for(const session of sessions){
    if(!day(session?.date)||session.date>today)continue;
    if(!perDay.has(session.date))perDay.set(session.date,new Map());
    const entries=perDay.get(session.date);
    for(const log of arr(session.logs).slice(0,100)){
      const name=trim(log?.name,90);
      if(!name)continue;
      const key=name.toLowerCase().replace(/\s+/g,' ');
      const sets=arr(log.sets).slice(0,100).flatMap((s,i)=>{
        const weight=Number(s?.weight??0),reps=Number(s?.reps);
        if(!Number.isFinite(weight)||weight<0||weight>1500||!Number.isInteger(reps)||reps<1||reps>1000)return [];
        return [{number:i+1,weight,reps}];
      });
      for(const {weight,reps} of sets){
        const mode=weight>0?'load':'reps',metric=weight>0?weight:reps,id=key+'\0'+mode;
        const best=entries.get(id);
        // A scorecard belongs to one exercise log, even if the same lift was logged twice today.
        if(!best||metric>best.metric||(metric===best.metric&&sets.length>best.sets.length))entries.set(id,{name,mode,metric,sets});
      }
    }
  }
  const best=new Map(),records=[];
  for(const d of [...perDay.keys()].sort())for(const [key,r] of perDay.get(d)){
    const previous=best.get(key);
    if(previous===undefined||r.metric>previous){
      best.set(key,r.metric);
      if(previous!==undefined)records.push({id:'pr:'+sha256Hex(key+'\0'+d+'\0'+r.metric).slice(0,24),kind:'record',when:d,
        title:'New personal record',detail:r.name+' · '+r.metric+(r.mode==='load'?' kg':' reps')+' — nice work!',
        scorecard:{exercise:r.name,metric:r.metric,unit:r.mode==='load'?'kg':'reps',sets:r.sets}});
    }
  }
  return records.slice(-180);
}

export function paymentNotices(orders,receipts){
  const out=[];
  for(const p of orders){
    if(p?.livemode!==true||!UUID.test(p.id)||!Object.hasOwn(PAID_STATES,p.status))continue;
    const when=p.status==='paid'?p.paid_at:p.status==='refunded'||p.status==='disputed'?(p.reviewed_at||p.paid_at||p.created_at):p.created_at;
    if(!date(when))continue;
    const title=PAID_STATES[p.status],amount=p.currency==='myr'&&Number.isSafeInteger(p.amount_cents)&&p.amount_cents>0?' · RM'+(p.amount_cents/100).toFixed(2):'';
    out.push({id:'pay:'+p.id+':'+p.status,kind:'payment',when,title,detail:(trim(p.offer_label,90)||'DevFit Pro')+amount,
      ...(p.status==='paid'?{action:'invoice',orderId:p.id}:{action:'billing'})});
  }
  for(const p of receipts){
    if(!p||!UUID.test(p.id)||!Object.hasOwn(QR_STATES,p.status))continue;
    const when=p.reviewed_at||p.uploaded_at;
    if(date(when))out.push({id:'receipt:'+p.id+':'+p.status,kind:'payment',when,title:QR_STATES[p.status],detail:'DuitNow QR receipt',action:'billing'});
  }
  return out;
}

// The owner's own bell: new people and money. Each sign-in stays in the panel.
const OWNER_NEWS={joined:'New member',receipt:'New receipt to check',paid:'New online payment',refund:'Refund or dispute',support:'New support message'};
export function ownerNotices(rows){
  return arr(rows).filter(r=>Object.hasOwn(OWNER_NEWS,r?.kind)&&Date.parse(r.at)>Date.now()-7*DAY)
    .map(r=>({id:'owner:'+r.id,kind:'owner',when:new Date(r.at).toISOString(),title:OWNER_NEWS[r.kind],detail:r.email+(r.detail?' · '+r.detail:''),action:'link',href:PANEL_PATH}));
}

export function reminder(expiry,today){
  if(!day(expiry)||!day(today))return null;
  const days=(Date.parse(expiry)-Date.parse(today))/DAY;
  if(days>7)return null;
  const stage=days<0?'ended':days===0?'today':'soon';
  const end=new Intl.DateTimeFormat('en-MY',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}).format(new Date(expiry));
  return {id:'access:'+expiry+':'+stage,kind:'program',when:stage==='ended'?expiry:stage==='today'?today:new Date(Date.parse(expiry)-7*DAY).toISOString().slice(0,10),
    title:stage==='ended'?'Pro access ended':stage==='today'?'Pro access ends today':'Pro access ending soon',detail:'Access end date: '+end,action:'billing'};
}

export async function handleNotificationInbox(res,email,access,body){
  const mode=body.mode;
  const offset=body.offset??0;
  if(!['peek','full','older'].includes(mode)||!Number.isInteger(offset)||offset<0||offset>10000||offset%PAGE_SIZE!==0||(mode!=='older'&&offset!==0)){
    res.status(400).json({error:'invalid_inbox_page'});return;
  }
  const today=new Date().toISOString().slice(0,10); // Match subscription date boundaries.
  const trainingToday=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Kuala_Lumpur',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const account='email=eq.'+encodeURIComponent(email);
  const page='&offset='+offset+'&limit='+(mode==='peek'?5:PAGE_SIZE+1);
  const [orders,receipts,coach,workout]=await Promise.all([
    sbSelect('devfit_checkout_orders',account+'&livemode=eq.true&select=id,offer_label,amount_cents,currency,status,livemode,created_at,paid_at,reviewed_at&order=created_at.desc,id.desc'+page,4200),
    sbSelect('devfit_payments',account+'&select=id,status,uploaded_at,reviewed_at&order=uploaded_at.desc,id.desc'+page,4200),
    mode!=='older'?sbRpc('devfit_coach_workspace',{p_actor:email,p_op:'home',p_args:{}},4200):null,
    mode==='full'?sbSelect('devfit_data',account+'&data_type=eq.workouts&select=data&limit=1',4200):null
  ]);
  const missing=[];
  if(!Array.isArray(orders)||!Array.isArray(receipts))missing.push('Payments');
  if(mode!=='older'&&coach?.status!=='ok')missing.push('Coach invitations');
  if(mode==='full'&&!Array.isArray(workout))missing.push('Personal records');
  if(mode==='older'&&missing.length){res.status(503).json({error:'inbox_retry'});return;}
  const items=paymentNotices(arr(orders).slice(0,PAGE_SIZE),arr(receipts).slice(0,PAGE_SIZE));
  if(mode!=='older'){
    for(const inv of arr(coach?.invites)){
      if(!UUID.test(inv?.id)||!date(inv.expiresAt))continue;
      const time=Date.parse(inv.expiresAt);
      if(time<=Date.now())continue;
      items.push({id:'invite:'+inv.id,kind:'coach',when:new Date(time-7*DAY).toISOString(),title:'New coach invitation',
        detail:(trim(inv.team,60)||'Your coach')+' invited you to join.',action:'coach'});
    }
    for(const note of arr(coach?.connection?.reviews).slice(0,5)){
      const time=Date.parse(note?.created_at);
      if(!(time>Date.now()-14*DAY))continue;
      items.push({id:'review:'+time,kind:'coach',when:new Date(time).toISOString(),title:'New feedback from your coach',
        detail:'Open Coaching to read it.',action:'coach'});
    }
    if(isOwner(email))items.push(...ownerNotices(await sbRpc('devfit_admin_activity',{p_kinds:Object.keys(OWNER_NEWS),p_before:null,p_limit:20},4200)));
    const program=reminder(access?.subscriber?.expiry,today);
    if(program)items.push(program);
  }
  if(mode==='full')items.push(...personalRecords(workout?.[0]?.data,trainingToday));
  const more=mode!=='peek'&&offset<10000&&(arr(orders).length>PAGE_SIZE||arr(receipts).length>PAGE_SIZE);
  res.status(200).json({items,missing,nextOffset:more?offset+PAGE_SIZE:null});
}
