/* Keep one live dock. Never carry a second selection layer across documents. */
(() => {
  'use strict';
  const shell=document.body;
  if(!shell?.querySelector('.devfit-bottomnav'))return;

  // A soft keyboard can cover the visual viewport without resizing the layout
  // viewport. Hide chrome only during that overlap, not during zoom or rotation.
  const viewport = window.visualViewport;
  if (!viewport || !navigator.maxTouchPoints) return;
  const editable = 'textarea:not([readonly]), input:not([readonly]):is([type=text],[type=number],[type=email],[type=search],[type=password],[type=tel],[type=url],:not([type])), [contenteditable=true]';
  let scheduled = false;
  function alignKeyboard() {
    if (scheduled) return;
    scheduled = true;
    requestAnimationFrame(() => {
      scheduled = false;
      const inputFocused = document.activeElement?.matches(editable);
      const covered = Math.max(document.documentElement.clientHeight, window.innerHeight) - viewport.height - viewport.offsetTop;
      const keyboard = inputFocused && Math.abs(viewport.scale - 1) < .08 && covered > 100;
      shell.toggleAttribute('data-keyboard-open', keyboard);
      if (keyboard) shell.style.setProperty('--app-keyboard-overlap', covered + 'px');
      else shell.style.removeProperty('--app-keyboard-overlap');
    });
  }
  viewport.addEventListener('resize', alignKeyboard, { passive: true });
  viewport.addEventListener('scroll', alignKeyboard, { passive: true });
  document.addEventListener('focusin', alignKeyboard);
  document.addEventListener('focusout', alignKeyboard);
  window.addEventListener('pageshow', alignKeyboard);
})();
