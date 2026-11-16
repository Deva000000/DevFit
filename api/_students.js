import crypto from 'node:crypto';
import {sbSelect,sbRpc,sbPatch,sbStorageUpload,sbStorageDelete,sbStorageSignedUrl,rateLimit,sha256Hex,recordSecurityEvent} from './_lib.js';
const BUCKET='devfit-student-cards';
const uuid=id=>/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(String(id||''));
const fields='id,status,created_at,reviewed_at';
export async function handleStudentOperation(req,res,email,body){
  if(body.op==='studentStatus'){
    const [requests,eligible]=await Promise.all([
      sbSelect('devfit_student_requests','email=eq.'+encodeURIComponent(email)+'&select='+fields+'&order=created_at.desc&limit=10'),
      sbSelect('devfit_checkout_eligibility','email=eq.'+encodeURIComponent(email)+'&select=student_approved&limit=1')]);
    if(!requests||!eligible){res.status(503).json({error:'student_unavailable'});return;}
    res.status(200).json({approved:eligible[0]?.student_approved===true,requests});return;
  }
  const limit=await rateLimit('student_upload:'+sha256Hex(email),4,86400,{failClosed:true});
  if(!limit.ok){res.status(limit.unavailable?503:429).json({error:'student_upload_limit'});return;}
  const name=String(body.name||'').trim().replace(/[\x00-\x1f\x7f]/g,' ').slice(0,80),rawPhone=String(body.phone||'').trim();
  const phone=(rawPhone.startsWith('+')?'+':'')+rawPhone.replace(/\D/g,'');
  if(body.consent!==true||!uuid(body.requestId)||name.length<2||!/^\+?[0-9\s()-]{7,24}$/.test(rawPhone)||!/^\+?\d{7,15}$/.test(phone)){
    res.status(400).json({error:'invalid_student_details'});return;
  }
  const existing=await sbSelect('devfit_student_requests','email=eq.'+encodeURIComponent(email)+'&request_id=eq.'+body.requestId+'&select='+fields+'&limit=1');
  if(!existing){res.status(503).json({error:'student_unavailable'});return;}
  if(existing[0]){res.status(200).json({ok:true,duplicate:true,request:existing[0]});return;}
  const match=typeof body.image==='string'&&body.image.length<=600100&&body.image.match(/^data:image\/jpeg;base64,([A-Za-z0-9+/]+={0,2})$/);
  const bytes=match?Buffer.from(match[1],'base64'):Buffer.alloc(0);
  if(bytes.length<4||bytes.length>450000||bytes[0]!==255||bytes[1]!==216||bytes[2]!==255){res.status(400).json({error:'invalid_student_image'});return;}
  const id=crypto.randomUUID(),path=sha256Hex(email).slice(0,24)+'/'+id+'.jpg';
  if(!await sbStorageUpload(BUCKET,path,bytes,'image/jpeg')){res.status(503).json({error:'student_storage_unavailable'});return;}
  const result=await sbRpc('submit_devfit_student',{p_id:id,p_email:email,p_request:body.requestId,p_name:name,p_whatsapp:phone,p_path:path,p_bytes:bytes.length});
  // A timeout can occur AFTER commit. Do not delete evidence on an ambiguous
  // result. A retry uses the same request id and retrieves the persisted request.
  if(!result){res.status(503).json({error:'student_confirmation_pending'});return;}
  if(result.id!==id)await sbStorageDelete(BUCKET,path);
  if(result.status!=='ok'){res.status(409).json({error:result.status==='already_approved'?'student_already_approved':'student_unavailable'});return;}
  res.status(result.duplicate?200:201).json({ok:true,duplicate:!!result.duplicate,request:{id:result.id,status:'pending'},notificationQueued:true});
}
export async function handleStudentAdmin(res,action,body){
  if(action==='studentRequests'){
    const rows=await sbSelect('devfit_student_requests','select=id,email,name,whatsapp,status,created_at,reviewed_at,card_deleted&order=created_at.desc&limit=250');
    res.status(rows?200:503).json(rows?{requests:rows}:{error:'student_unavailable'});return;
  }
  if(!uuid(body.id)){res.status(400).json({error:'invalid_student_request'});return;}
  const rows=await sbSelect('devfit_student_requests','id=eq.'+body.id+'&limit=1'),row=rows?.[0];
  if(!rows){res.status(503).json({error:'student_unavailable'});return;}
  if(!row){res.status(404).json({error:'student_not_found'});return;}
  if(action==='studentProof'){
    if(row.status!=='pending'||row.card_deleted){res.status(409).json({error:'student_card_removed'});return;}
    const url=await sbStorageSignedUrl(BUCKET,row.storage_path,120);
    res.status(url?200:503).json(url?{url,expiresIn:120}:{error:'student_unavailable'});return;
  }
  if(typeof body.approved!=='boolean'){res.status(400).json({error:'invalid_student_review'});return;}
  const result=await sbRpc('review_devfit_student',{p_id:body.id,p_approved:body.approved});
  if(result?.status!=='ok'){res.status(result?409:503).json({error:'student_review_unavailable'});return;}
  // The signed URL expires quickly; remove the underlying card on review too.
  const removed=row.card_deleted||await sbStorageDelete(BUCKET,row.storage_path);
  const tracked=removed&&await sbPatch('devfit_student_requests','id=eq.'+row.id,{card_deleted:true});
  await recordSecurityEvent({email:row.email,type:'student_review',severity:'info',route:'/api/admin',reason:body.approved?'Owner approved student eligibility; no payment or Pro activation':'Owner rejected student eligibility'});
  res.status(200).json({ok:true,cardRemoved:!!tracked});
}
