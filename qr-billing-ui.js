(function(){'use strict';
const qrOwner=DevFitAuth.getUser().email;
const $=id=>document.getElementById(id);
let pendingPaymentImage='',ready=false,loading=false,submitting=false,fileGeneration=0;
function paymentAmount(cents){return 'RM'+(Number(cents)/100).toFixed(2);}
function paymentToken(){try{return DevFitAuth.getToken()||'';}catch(e){return '';}}
function paymentDate(value){try{return new Date(value).toLocaleString('en-MY',{dateStyle:'medium',timeStyle:'short'});}catch(e){return '—';}}
function paymentEscape(value){return String(value==null?'':value).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function paintPaymentHistory(rows){
  var box=document.getElementById('qr-payment-history-list'); if(!box)return;
  if(!rows||!rows.length){box.innerHTML='<div class="card-sub">No receipts submitted yet.</div>';return;}
  box.innerHTML=rows.map(function(p){
    var status=String(p.status||'pending');
    var label=status==='verified'?'Verified':status==='rejected'?'Needs attention':'Under review';
    var offer=p.offer_code==='app_pro'?{label:'DevFit Pro'}:null;
    return '<div class="qr-payment-history-item"><div class="ref">'+paymentEscape((offer&&offer.label)||'DevFit payment')+'</div>'+
      '<div class="status '+paymentEscape(status)+'">'+label+'</div><div class="when">'+paymentEscape(paymentDate(p.uploaded_at))+' · '+Math.max(1,Math.round((p.byte_size||0)/1024))+' KB</div></div>';
  }).join('');
}
async function paymentRequest(op,payload){
  if(DevFitAuth.getUser().email!==qrOwner)throw Error('Account changed. Reopen Billing.');
  var token=paymentToken(); if(!token)throw new Error('Sign in again to continue.');
  var body=Object.assign({op:op,deviceId:localStorage.getItem('devfit_device_id')||'unknown'},payload||{});
  var res=await fetch('/api/data',{method:'POST',cache:'no-store',headers:{'Authorization':'Bearer '+token,'Content-Type':'application/json'},body:JSON.stringify(body)});
  var data=await res.json().catch(function(){return {};});
  if(DevFitAuth.getUser().email!==qrOwner)throw Error('Account changed. Reopen Billing.');
  if(!res.ok){
    var messages={invalid_image:'Choose a valid JPG, PNG or WebP screenshot.',image_too_large:'The compressed receipt is still too large.',invalid_offer:'Choose a valid payment option.',invalid_payment_details:'Enter your name and WhatsApp number.',email_mismatch:'Use the Gmail connected to this DevFit account.',receipt_already_used_for_another_offer:'This screenshot is already attached to another package. Upload the receipt for this payment.',upload_limit_reached:'Upload limit reached. Contact DevFit if you need help.',payment_settings_unavailable:'Current payment prices are unavailable. Please do not pay yet; retry shortly.',receipt_storage_unavailable:'Receipt storage is temporarily unavailable.',payment_save_failed:'The receipt could not be saved. Please retry.'};
    throw new Error(messages[data.error]||'Payment service is temporarily unavailable.');
  }
  return data;
}

async function loadPaymentHistory(){
  try{
    const data=await paymentRequest('paymentHistory');
    const offer=data.offers?.find(x=>x.code==='app_pro');
    if(!offer||!data.reference)throw Error('The current price or payment reference is unavailable. Do not transfer yet.');
    const response=await fetch('/api/config',{cache:'no-store'});
    if(!response.ok)throw Error('The payment QR could not load. Please retry before transferring.');
    const cfg=await response.json();
    if(DevFitAuth.getUser().email!==qrOwner)throw Error('Account changed. Reopen Billing.');
    const canTransfer=Boolean(cfg.qr);
    $('qr-payment-offer-summary').textContent=canTransfer?'Pay '+paymentAmount(offer.amountCents)+' for one calendar month.':'New DuitNow transfers are unavailable. Use secure checkout above, or upload your receipt if you already transferred.';
    $('qr-payment-transfer').hidden=!canTransfer;
    $('qr-payment-reference').textContent=canTransfer?data.reference:'';
    if(canTransfer)$('qr-payment-qr').src=cfg.qr;
    else $('qr-payment-qr').removeAttribute('src');
    $('qr-payment-controls').hidden=false;
    paintPaymentHistory(data.payments||[]);
    ready=true;
  }catch(e){
    ready=false;
    $('qr-payment-controls').hidden=true;
    $('qr-payment-offer-summary').textContent=e.message;
    $('qr-payment-history-list').textContent='Close and reopen DuitNow QR to retry.';
  }
}
function canvasBlob(canvas,quality){return new Promise(function(resolve){canvas.toBlob(resolve,'image/jpeg',quality);});}
function readAsDataUrl(blob){return new Promise(function(resolve,reject){var r=new FileReader();r.onload=function(){resolve(r.result);};r.onerror=reject;r.readAsDataURL(blob);});}
function loadReceiptImage(file){return new Promise(function(resolve,reject){
  var url=URL.createObjectURL(file),img=new Image();
  img.onload=function(){URL.revokeObjectURL(url);resolve(img);};
  img.onerror=function(){URL.revokeObjectURL(url);reject(new Error('That file is not a readable image.'));};img.src=url;
});}
async function compressPaymentProof(file){
  if(!file||!/^image\/(jpeg|png|webp)$/i.test(file.type)||file.size>15*1024*1024)throw new Error('Choose a JPG, PNG or WebP image under 15 MB.');
  var img=await loadReceiptImage(file),limits=[1200,1050,900,760],qualities=[.78,.68,.58,.5],blob=null;
  for(var i=0;i<limits.length;i++){
    var scale=Math.min(1,limits[i]/Math.max(img.naturalWidth,img.naturalHeight));
    var c=document.createElement('canvas');c.width=Math.max(1,Math.round(img.naturalWidth*scale));c.height=Math.max(1,Math.round(img.naturalHeight*scale));
    var ctx=c.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,c.width,c.height);ctx.drawImage(img,0,0,c.width,c.height);
    blob=await canvasBlob(c,qualities[i]);if(blob&&blob.size<=450000)break;
  }
  if(!blob||blob.size>450000)throw new Error('This screenshot could not be compressed enough. Crop it to the payment details and try again.');
  return {data:await readAsDataUrl(blob),bytes:blob.size};
}
async function choosePaymentProof(event){
  const file=event.target.files?.[0];event.target.value='';if(!file||submitting)return;
  const generation=++fileGeneration,status=$('qr-payment-proof-file-status'),submit=$('submit-qr-payment-proof');
  pendingPaymentImage='';submit.disabled=true;status.textContent='Preparing your receipt…';
  try{
    const packed=await compressPaymentProof(file);
    if(generation!==fileGeneration)return;
    pendingPaymentImage=packed.data;submit.disabled=false;
    status.textContent='Ready to submit · '+Math.max(1,Math.round(packed.bytes/1024))+' KB';
  }catch(e){if(generation===fileGeneration)status.textContent=e.message;}
}
async function submitPaymentProof(){
  if(!ready||!pendingPaymentImage||submitting)return;
  const btn=$('submit-qr-payment-proof'),status=$('qr-payment-proof-file-status');
  submitting=true;btn.disabled=true;$('choose-qr-payment-proof').disabled=true;btn.textContent='Submitting…';
  try{
    const data=await paymentRequest('submitPayment',{image:pendingPaymentImage,offerCode:'app_pro'});
    pendingPaymentImage='';
    status.textContent=data.duplicate?'This receipt was already submitted.':'Receipt received. DevFit will verify the transfer before activating Pro.';
    await loadPaymentHistory();
  }catch(e){status.textContent=e.message;}
  finally{submitting=false;btn.textContent='Submit receipt';btn.disabled=!pendingPaymentImage;$('choose-qr-payment-proof').disabled=false;}
}
$('choose-qr-payment-proof').onclick=()=>$('qr-payment-proof-file').click();
$('qr-payment-proof-file').onchange=choosePaymentProof;
$('submit-qr-payment-proof').onclick=submitPaymentProof;
$('copy-qr-payment-reference').onclick=async()=>{
  const value=$('qr-payment-reference').textContent;
  try{await navigator.clipboard.writeText(value);toast('Payment reference copied ✓');}catch(e){prompt('Copy your payment reference:',value);}
};
$('qr-method-panel').addEventListener('toggle',async function(){
  if(!this.open||ready||loading)return;
  loading=true;
  try{await loadPaymentHistory();}finally{loading=false;}
});
})();
