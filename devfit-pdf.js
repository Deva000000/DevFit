/* DevFit — PDF save helper (shared)
   ------------------------------------------------------------------
   Why this exists: jsPDF's own doc.save() hands off to a bundled FileSaver
   whose Safari / iOS branch does `popup.location.href = blobURL`. There is no
   filename in that path, so the browser names the download after the blob's
   UUID and the client ends up with "3f9c1b2e-7a44-....pdf" instead of the
   report they asked for. Every export in the app routes through here instead,
   so the name we choose is the name that lands on the device.

   Load order does not matter — nothing here runs until it is called.
*/
'use strict';

// Turn any label into something safe for a filename, without collapsing it to
// nothing: "Week 1 to Week 5" -> "Week_1_to_Week_5".
function devfitSafeName(s){
  return String(s||'').replace(/[^a-z0-9]+/gi,'_').replace(/^_+|_+$/g,'');
}

// iPhone and iPad have no real "download" for a web app: tapping a download link
// opens a preview of a blob: address, and sharing from that preview sends the
// address along with the file. Nobody else can open it. So files are handed to the
// system share sheet instead, as a file and nothing else (no title, text or link).
function devfitDevice(){
  const ua=navigator.userAgent||'';
  if(/iPad|iPhone|iPod/.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)) return 'ios';
  return /Android/i.test(ua)?'android':'desktop';
}
function devfitShareable(blob, filename){
  try{
    const file=new File([blob],filename,{type:blob.type||'application/pdf'});
    return typeof navigator.share==='function'&&navigator.canShare&&navigator.canShare({files:[file]})?file:null;
  }catch(e){ return null; }
}

// Save a jsPDF document under an exact filename (including .pdf).
function devfitSavePdf(pdf, filename){
  if(!filename) filename='DevFit.pdf';
  let blob;
  try{ blob=pdf.output('blob'); }
  catch(e){ try{ pdf.save(filename); }catch(_){} return; }
  devfitDownloadBlob(blob, filename);
}

// Hand any finished file to the person, the right way for their device.
function devfitDownloadBlob(blob, filename){
  const device=devfitDevice(), file=device==='desktop'?null:devfitShareable(blob,filename);
  if(!file||(device==='android'&&blob.type!=='application/pdf')) return devfitSaveLink(blob,filename);
  // Reports are made on the server, so the original tap may be too old for the
  // phone to open its share sheet. The small "ready" sheet gives it a fresh tap.
  const live=device==='ios'&&(!navigator.userActivation||navigator.userActivation.isActive);
  if(!live) return devfitReadySheet(file,blob,device);
  navigator.share({files:[file]}).catch(e=>{ if(!e||e.name!=='AbortError') devfitReadySheet(file,blob,device); });
}

function devfitSaveLink(blob, filename){
  const url=URL.createObjectURL(blob), a=document.createElement('a');
  a.href=url; a.download=filename; a.rel='noopener'; a.style.display='none';
  document.body.appendChild(a); a.click();
  // Revoke late: some browsers finish writing the file after the click returns.
  setTimeout(()=>{ a.remove(); URL.revokeObjectURL(url); },60000);
}

function devfitReadySheet(file, blob, device){
  const old=document.getElementById('devfit-file'); if(old) old.remove();
  const d=document.createElement('dialog'), add=(tag,cls,text)=>{const e=document.createElement(tag);e.className=cls;e.textContent=text;d.appendChild(e);return e;};
  d.id='devfit-file'; d.setAttribute('aria-labelledby','devfit-file-title');
  const style=document.createElement('style');
  style.textContent='#devfit-file{position:fixed;inset:auto 0 0;width:100%;max-width:480px;margin:0 auto;box-sizing:border-box;border:0;border-radius:20px 20px 0 0;padding:22px 20px calc(20px + env(safe-area-inset-bottom));background:var(--app-surface,#1c1c21);color:var(--app-ink,#f5f5f7);font-family:inherit;text-align:center}'
    +'#devfit-file::backdrop{background:#0009}#devfit-file .ff-title{font-size:18px;font-weight:600;margin:0 0 4px}#devfit-file .ff-name{font-size:14px;color:var(--app-muted,#a1a1aa);margin:0 0 18px;overflow-wrap:anywhere}'
    +'#devfit-file button{display:block;width:100%;min-height:50px;margin-top:10px;border:0;border-radius:12px;font:600 16px inherit;font-family:inherit;cursor:pointer;background:var(--app-field,#2a2a30);color:var(--app-ink,#f5f5f7)}#devfit-file .ff-main{background:#c8102e;color:#fff}';
  d.appendChild(style);
  add('p','ff-title','Your file is ready').id='devfit-file-title';
  const note=add('p','ff-name',file.name);
  const close=()=>{ d.close(); d.remove(); };
  add('button','ff-main',device==='ios'?'Share or save':'Share').onclick=()=>navigator.share({files:[file]}).then(close,e=>{ if(!e||e.name!=='AbortError') note.textContent='Sharing did not open. Please try again.'; });
  if(device!=='ios') add('button','ff-save','Save to phone').onclick=()=>{ devfitSaveLink(blob,file.name); close(); };
  add('button','ff-close','Cancel').onclick=close;
  d.addEventListener('click',e=>{ if(e.target===d){ const r=d.getBoundingClientRect(); if(e.clientY<r.top) close(); } });
  d.querySelectorAll('button').forEach(b=>{ b.type='button'; });
  document.body.appendChild(d); d.showModal();
}
