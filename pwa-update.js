/* DevFit safe PWA updater.
 * Checks for new releases on open/foreground, but never reloads a client while
 * they are entering a workout, meal or progress record without their action.
 * A waiting update is offered inside the document, below the app header.
 */
(function(){
  if(!('serviceWorker' in navigator)) return;

  var waitingWorker=null;
  var userRequested=false;
  var refreshing=false;

  function banner(){
    var section=document.getElementById('pwa-update-notice');
    if(section) return section;
    var skin=document.createElement('style');
    skin.textContent=[
      '#pwa-update-notice{box-sizing:border-box;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px 14px;margin:0 0 12px;padding:8px 12px;border:1px solid var(--app-line,#474747);border-radius:12px;background:var(--app-surface,#262626);color:var(--app-ink,#f4f4f4);font:600 .875rem/1.4 system-ui,sans-serif}',
      '#pwa-update-notice [role="status"]{flex:1 1 10rem;min-inline-size:0;overflow-wrap:anywhere}',
      '#pwa-update-notice button{box-sizing:border-box;max-inline-size:100%;min-block-size:44px;padding:8px 13px;border:1px solid transparent;border-radius:8px;background:var(--app-action,#c00);color:#fff;font:700 .875rem/1.3 system-ui,sans-serif;cursor:pointer}',
      '#pwa-update-notice button:focus-visible{outline:2px solid var(--app-accent,#ff8389);outline-offset:2px}',
      '#pwa-update-notice button:disabled{opacity:.7;cursor:wait}'
    ].join('\n');
    document.head.appendChild(skin);
    section=document.createElement('section');
    section.id='pwa-update-notice';
    section.setAttribute('aria-label','DevFit update');
    var message=document.createElement('span');
    message.setAttribute('role','status');
    message.setAttribute('aria-atomic','true');
    var button=document.createElement('button');
    button.type='button';
    button.textContent='Update DevFit';
    button.addEventListener('click',applyUpdate);
    section.append(message,button);
    var header=document.querySelector('.df-app .header');
    if(header) (header.closest('.df-masthead')||header).after(section);
    else (document.querySelector('main')||document.body).prepend(section);
    return section;
  }

  function setStatus(text,updating){
    var section=banner();
    section.querySelector('[role="status"]').textContent=text;
    section.querySelector('button').disabled=Boolean(updating);
  }

  function offerUpdate(sw,reveal){
    if(!sw||!navigator.serviceWorker.controller) return;
    waitingWorker=sw;
    // Background checks must not reset an update in progress or move focus.
    if(!userRequested) setStatus('An update is ready. DevFit will restart when you update.');
    if(reveal) banner().querySelector('button').focus();
  }

  async function applyUpdate(){
    if(!waitingWorker||userRequested) return;
    if(!document.dispatchEvent(new Event('devfit:before-update',{cancelable:true}))){
      setStatus('Finish your current changes before restarting DevFit.');
      return;
    }
    userRequested=true;
    setStatus('Updating DevFit…',true);
    try { if(document.activeElement && document.activeElement.blur) document.activeElement.blur(); } catch (_) {}
    // Inputs are already saved locally; give the durable queue a bounded chance
    // to sync. Offline data stays on-device across the restart.
    try {
      if(window.DevFitDB && DevFitDB.pushAllLocal) await Promise.race([
        DevFitDB.pushAllLocal(), new Promise(resolve=>setTimeout(resolve,3000))
      ]);
    } catch (_) {}
    try {
      waitingWorker.postMessage({type:'SKIP_WAITING'});
    } catch (_) {
      userRequested=false;
      setStatus('Could not restart. Try again or reopen DevFit while online.');
    }
  }

  navigator.serviceWorker.addEventListener('message',function(event){
    if(!userRequested || !event.data || event.data.type!=='DEVFIT_UPDATE_BLOCKED') return;
    userRequested=false;
    setStatus('Close other DevFit tabs, then tap Update DevFit again.');
  });

  window.DevFitApplyUpdate=applyUpdate;
  window.pwaApplyUpdate=applyUpdate; // compatibility with the existing home banner
  window.DevFitShowUpdate=function(reg,reveal){ if(reg&&reg.waiting) offerUpdate(reg.waiting,reveal); };

  navigator.serviceWorker.addEventListener('controllerchange',function(){
    // An older worker may activate itself, but this page is never force-reloaded.
    // Only a deliberate banner tap authorizes the restart.
    if(!userRequested||refreshing) return;
    refreshing=true;
    window.location.reload();
  });

  function init(){
    navigator.serviceWorker.register('/sw.js').then(function(reg){
      reg.update().catch(function(){});
      if(reg.waiting) offerUpdate(reg.waiting);
      reg.addEventListener('updatefound',function(){
        var sw=reg.installing;
        if(!sw) return;
        sw.addEventListener('statechange',function(){
          if(sw.state==='installed') offerUpdate(sw);
        });
      });
      document.addEventListener('visibilitychange',function(){
        if(!document.hidden) reg.update().catch(function(){});
      });
    }).catch(function(){});
  }

  if(document.readyState==='loading') window.addEventListener('load',init);
  else init();
})();
