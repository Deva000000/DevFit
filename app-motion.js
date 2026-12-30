/* Page slide/dim, swipe between tabs and press feedback. Loaded in <head> (not
   deferred) so the entry direction is set before a page first paints. The look of
   each movement lives in app-motion.css. The dock itself never moves. */
(function (global) {
  'use strict';
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const RANK = { '': 0, index: 0, nutrition: 2, workouts: 3, coach: 4, settings: 5 };
  const FROM = 'devfit_nav_from', GROW = 'devfit_nav_grow';
  const LEAVE_MS = 170, ENTER_MS = 320;
  const CONTENT = '.df-app > .page > :not(.df-masthead),.df-app > .coach-shell > :not(.df-masthead),' +
    '.df-app .df-masthead > :not(.devfit-bottomnav)';
  const store = {
    set: (key, value) => { try { sessionStorage.setItem(key, value); } catch (_) {} },
    take: key => {
      try { const value = sessionStorage.getItem(key); sessionStorage.removeItem(key); return value; }
      catch (_) { return null; }
    }
  };
  const pageName = url => url.pathname.split('/').pop().replace(/\.html$/, '');
  const content = () => [...document.querySelectorAll(CONTENT)];

  // Position in the dock, so "forward" always means towards the right.
  function rank(href) {
    const url = new URL(href, location.href);
    const page = pageName(url);
    if (page === '' || page === 'index') {
      if (url.hash === '#log' || url.hash === '#progress') return 1;
      return url.hash === '#program-goals' ? 6 : 0;
    }
    return RANK[page] ?? 0;
  }
  const direction = (from, to) => rank(to) > rank(from) ? 'forward' : rank(to) < rank(from) ? 'back' : '';

  let timer, leaving = false;
  function reset() {
    clearTimeout(timer);
    leaving = false;
    delete root.dataset.enter;
    delete root.dataset.leave;
    content().forEach(element => { element.style.translate = element.style.opacity = ''; });
    document.querySelector('.df-grow-sheet')?.remove();
    document.querySelectorAll('[data-dock-pending]').forEach(element => element.removeAttribute('data-dock-pending'));
  }
  function enter(kind) {
    reset();
    if (!kind || reduce.matches) return;
    root.dataset.enter = kind;
    timer = setTimeout(() => { delete root.dataset.enter; }, ENTER_MS + 60);
  }
  function leave(kind, done) {
    clearTimeout(timer);
    leaving = true;
    delete root.dataset.enter;
    root.dataset.leave = kind;
    timer = setTimeout(done, LEAVE_MS);
  }
  function arrival() {
    const from = store.take(FROM), grow = store.take(GROW);
    if (grow && Date.now() - grow < 4000) return 'grow';
    return from ? direction(from, location.href) : '';
  }

  const landing = arrival();
  if (landing && !reduce.matches) {
    root.dataset.enter = landing;
    addEventListener('DOMContentLoaded', () => {
      timer = setTimeout(() => { delete root.dataset.enter; }, ENTER_MS + 200);
    });
  }
  addEventListener('pagehide', () => store.set(FROM, location.href));
  // Back/forward cache returns the page exactly as it was left: dimmed.
  addEventListener('pageshow', event => { if (event.persisted) enter(arrival()); });

  // Screens that change without loading a new document (Home and Daily Log).
  function swap(from, to, update) {
    const kind = direction(from, to);
    if (!kind || reduce.matches) { reset(); return update(); }
    leave(kind, () => { reset(); update(); enter(kind); });
  }

  // The tapped card opens out to fill the screen before its page arrives.
  function grow(link) {
    const box = link.getBoundingClientRect();
    const sheet = document.createElement('div');
    sheet.className = 'df-grow-sheet';
    sheet.setAttribute('aria-hidden', 'true');
    document.body.append(sheet);
    sheet.animate([
      { top: box.top + 'px', left: box.left + 'px', width: box.width + 'px', height: box.height + 'px', borderRadius: '14px', opacity: .7 },
      { top: '0px', left: '0px', width: innerWidth + 'px', height: innerHeight + 'px', borderRadius: '0px', opacity: 1 }
    ], { duration: LEAVE_MS + 50, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' });
    store.set(GROW, Date.now());
  }

  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[href]');
    if (!link || event.defaultPrevented || event.button !== 0 || reduce.matches ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
        (link.target && link.target !== '_self') || link.hasAttribute('download')) return;
    const url = new URL(link.href);
    if (url.origin !== location.origin || url.pathname === location.pathname ||
        !(pageName(url) in RANK)) return;
    const kind = link.hasAttribute('data-grow') ? 'under' : direction(location.href, url.href);
    if (!kind) return;
    event.preventDefault();
    if (leaving) return;
    if (kind === 'under') grow(link);
    if (link.closest('.devfit-bottomnav')) link.setAttribute('data-dock-pending', '');
    leave(kind, () => {
      // Recover if the navigation never happens.
      timer = setTimeout(reset, 5000);
      location.assign(url.href);
    });
  });

  // Swipe between dock tabs: the page follows the finger and dims as it goes.
  const NO_SWIPE = 'input,textarea,select,canvas,dialog,[role="dialog"],[role="slider"],' +
    '.member-card,.reorder-handle,.devfit-bottomnav,[data-no-swipe]';
  function swipeable(target) {
    if (!target.closest?.('.df-app > .page,.df-app > .coach-shell') || target.closest(NO_SWIPE)) return false;
    for (let element = target; element && element !== document.body; element = element.parentElement) {
      const style = getComputedStyle(element);
      if (style.position === 'fixed') return false;
      if (/auto|scroll/.test(style.overflowX) && element.scrollWidth > element.clientWidth + 4) return false;
    }
    return true;
  }
  function neighbour(step) {
    const tabs = [...document.querySelectorAll('.devfit-bottomnav > a:not([hidden])')];
    const at = tabs.findIndex(tab => tab.classList.contains('active'));
    return at < 0 ? null : tabs[at + step] || null;
  }
  let swipe = null;
  function springBack() {
    content().forEach(element => {
      if (!element.style.translate) return;
      const from = { translate: element.style.translate, opacity: element.style.opacity };
      element.style.translate = element.style.opacity = '';
      if (!reduce.matches) element.animate([from, { translate: '0px', opacity: 1 }], { duration: 220, easing: 'ease-out' });
    });
  }
  addEventListener('touchstart', event => {
    const touch = event.touches[0];
    if (swipe?.locked) springBack();
    swipe = null;
    // Screen edges belong to the system back gesture.
    if (event.touches.length !== 1 || leaving || document.querySelector('[data-keyboard-open]') ||
        touch.clientX < 24 || touch.clientX > innerWidth - 24) return;
    swipe = { x: touch.clientX, y: touch.clientY, at: event.timeStamp, target: event.target, dx: 0, locked: false };
  }, { passive: true });
  addEventListener('touchmove', event => {
    if (!swipe) return;
    const dx = event.touches[0].clientX - swipe.x, dy = event.touches[0].clientY - swipe.y;
    if (!swipe.locked) {
      if (Math.hypot(dx, dy) < 12) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.5 || !swipeable(swipe.target)) { swipe = null; return; }
      swipe.locked = true;
      release();
    }
    if (event.cancelable) event.preventDefault();
    swipe.dx = dx;
    if (reduce.matches) return;
    const open = neighbour(dx < 0 ? 1 : -1);
    const fade = open ? Math.min(Math.abs(dx) / innerWidth, 1) : 0;
    content().forEach(element => {
      element.style.translate = (open ? dx * .7 : dx * .12) + 'px';
      element.style.opacity = 1 - fade * .85;
    });
  }, { passive: false });
  addEventListener('touchend', event => {
    const ended = swipe;
    swipe = null;
    if (!ended?.locked) return;
    const distance = Math.abs(ended.dx);
    const fast = distance > 40 && distance / Math.max(1, event.timeStamp - ended.at) > .45;
    const link = (distance > innerWidth * .28 || fast) && neighbour(ended.dx < 0 ? 1 : -1);
    if (link) link.click(); else springBack();
  }, { passive: true });
  addEventListener('touchcancel', () => { if (swipe?.locked) springBack(); swipe = null; }, { passive: true });

  const PRESSABLE = 'button,summary,[role="button"],.devfit-bottomnav>a,.history-destinations a,' +
    '.df-flow-action,.home-primary,.setting-btn';
  let pressed, held;
  function release() {
    if (!pressed) return;
    const element = pressed;
    held.cancel();
    pressed = held = null;
    element.animate([{ scale: '.95' }, { scale: '1.025', offset: .6 }, { scale: '1' }],
      { duration: 280, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  document.addEventListener('pointerdown', event => {
    const element = event.target.closest?.(PRESSABLE);
    if (!element?.animate || reduce.matches || event.button !== 0 || element.disabled ||
        element.matches('.reorder-handle,[aria-disabled="true"],[data-no-press]')) return;
    release();
    pressed = element;
    held = element.animate({ scale: '.95' }, { duration: 90, easing: 'ease-out', fill: 'forwards' });
  }, { passive: true });
  ['pointerup', 'pointercancel', 'dragstart'].forEach(type => addEventListener(type, release, { passive: true }));

  global.DevFitMotion = { swap, direction };
})(window);
