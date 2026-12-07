/* DevFit chrome: visual state only. Navigation and role decisions still use
   regular links and coach-api.js. No scroll listeners or animation loop. */
(() => {
  'use strict';
  const shell = document.body;
  const dock = shell?.querySelector('.devfit-bottomnav');
  if (!dock) return;
  const key = 'devfit_dock_motion';
  const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
  const anchors = () => Array.from(dock.children).filter(child => child.matches('a[href]'));
  const lens = document.createElement('span');
  lens.className = 'dock-lens';
  lens.setAttribute('aria-hidden', 'true');
  dock.prepend(lens);

  let carry, motion, pendingLink, pendingTimer, picked = -1;
  try {
    carry = JSON.parse(sessionStorage.getItem(key) || 'null');
    sessionStorage.removeItem(key);
  } catch (_) {}
  const currentRoute = location.pathname + location.search;
  if (carry?.to !== currentRoute || !Number.isInteger(carry.from) || carry.from < 0 || carry.from > 4 ||
      Date.now() - carry.at > 2500 || Date.now() < carry.at) carry = null;

  function paint() {
    const links = anchors();
    const index = links.findIndex(link => link.classList.contains('active'));
    if (index !== picked) motion?.cancel();
    picked = index;
    for (const [i, link] of links.entries()) {
      if (i === index) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    }
    if (index < 0) {
      dock.classList.remove('has-lens');
      return;
    }
    dock.style.setProperty('--dock-at', index);
    dock.classList.add('has-lens');
    if (carry) {
      const from = carry.from;
      carry = null;
      if (from !== index && from < links.length && !reduceMotion.matches && lens.animate) {
        const styles = getComputedStyle(dock);
        const duration = parseFloat(styles.getPropertyValue('--app-motion-select')) || 220;
        const easing = styles.getPropertyValue('--app-ease').trim() || 'ease-out';
        motion = lens.animate([
          { transform: 'translateX(' + from * 100 + '%)' },
          { transform: 'translateX(' + index * 100 + '%)' }
        ], { duration, easing });
      }
    }
  }
  paint();
  // Coach access can add or remove a tab asynchronously without a page reload.
  const roles = new MutationObserver(records => {
    if (records.some(record => record.type === 'childList' || record.target.matches('a'))) paint();
  });
  roles.observe(dock, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });

  dock.addEventListener('pointerdown', () => motion?.cancel(), { passive: true });
  function clearPending() {
    clearTimeout(pendingTimer);
    pendingLink?.removeAttribute('data-dock-pending');
    pendingLink = null;
  }
  dock.addEventListener('click', event => {
    const link = event.target.closest('a[href]');
    if (!link || !dock.contains(link) || picked < 0 || !event.isTrusted || event.defaultPrevented ||
        event.button !== 0 || event.metaKey || event.ctrlKey || event.altKey || event.shiftKey ||
        link.target) return;
    const url = new URL(link.href);
    const to = url.pathname + url.search;
    if (url.origin !== location.origin || to === currentRoute) return;
    clearPending();
    pendingLink = link;
    link.setAttribute('data-dock-pending', '');
    pendingTimer = setTimeout(clearPending, 1800);
    if (reduceMotion.matches) return;
    try { sessionStorage.setItem(key, JSON.stringify({ to, from: picked, at: Date.now() })); } catch (_) {}
  });
  addEventListener('pageshow', clearPending);
  reduceMotion.addEventListener?.('change', () => { if (reduceMotion.matches) motion?.cancel(); });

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
  document.addEventListener('focusin', alignKeyboard);
  document.addEventListener('focusout', alignKeyboard);
  window.addEventListener('pageshow', alignKeyboard);
})();
