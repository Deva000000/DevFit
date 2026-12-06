// One install flow. The browser owns the prompt and account data is untouched.
(function(){
  'use strict';

  var promptEvent=null, prompting=false, installed=false;
  var ua=navigator.userAgent||'';
  var ios=/iPad|iPhone|iPod/i.test(ua)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
  var android=/Android/i.test(ua);
  var embedded=/Instagram|FBAN|FBAV|WhatsApp|TikTok|Bytedance|\bLine\/|; wv\)|\bGSA\//i.test(ua);
  var chromeIOS=ios&&/CriOS/i.test(ua);
  var chromeAndroid=android&&/Chrome\//i.test(ua)&&!/SamsungBrowser|OPR\/|EdgA\//i.test(ua);
  function standalone(){return navigator.standalone===true||window.matchMedia('(display-mode: standalone)').matches;}
  function $ (id){return document.getElementById(id);}
  function status(message){var line=$('install-status');if(line)line.textContent=message;}
  function paint(){
    var guide=$('install-guide');
    if(standalone()){
      if(guide){location.replace('/index.html');return;}
      document.querySelectorAll('[data-install-link]').forEach(function(link){link.hidden=true;link.style.display='none';});
      return;
    }
    if($('install-now'))$('install-now').hidden=!(promptEvent&&!prompting&&!installed&&!embedded&&!ios);
    if(!guide)return;
    var kind=embedded?'embedded':ios?(chromeIOS?'ios-chrome':'ios-safari'):android?(chromeAndroid?'android-chrome':'android-other'):'desktop';
    guide.querySelectorAll('[data-install-steps]').forEach(function(el){el.hidden=installed||el.dataset.installSteps!==kind;});
    if($('install-copy'))$('install-copy').hidden=installed||!(embedded||ios||android);
    if($('install-browser-name'))$('install-browser-name').textContent=ios?'Safari':android?'Chrome':'your browser';
    if(installed)status('DevFit was added. Open its icon from your Home Screen or app launcher.');
  }
  async function askBrowser(event){
    var next=promptEvent;
    if(!next||prompting||installed||embedded||ios||standalone())return;
    event.preventDefault();
    promptEvent=null;prompting=true;paint();
    try{
      await next.prompt();
      var choice=await next.userChoice;
      if(!installed){
        status(choice&&choice.outcome==='accepted'
          ? 'Install accepted. Open the DevFit icon once it appears.'
          : 'Install cancelled. You can try again from your browser menu.');
      }
    }catch(_){if(!installed)status('Use the browser menu below to install DevFit.');}
    finally{prompting=false;paint();}
  }

  // Attach before the DOM is ready so the first native event cannot be missed.
  window.addEventListener('beforeinstallprompt',function(event){
    if(embedded||ios||standalone()||installed)return;
    event.preventDefault();
    promptEvent=event;
    paint();
  });
  window.addEventListener('appinstalled',function(){
    promptEvent=null;installed=true;paint();
  });
  document.addEventListener('click',function(event){
    var target=event.target.closest('[data-install-link],#install-now');
    if(target)askBrowser(event);
  });

  function init(){
    paint();
    var copy=$('install-copy');
    if(copy)copy.addEventListener('click',async function(){
      var url=new URL('/install.html',location.origin).href;
      try{
        await navigator.clipboard.writeText(url);
        status('Link copied. Paste it into '+(ios?'Safari':android?'Chrome':'your browser')+'.');
      }catch(_){
        var fallback=$('install-copy-fallback');
        fallback.hidden=false;
        var field=fallback.querySelector('input');field.value=url;field.focus();field.select();
        status('Copy this link and open it in your browser.');
      }
    });
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init);
  else init();
})();
