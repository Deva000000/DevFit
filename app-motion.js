/* Page direction and press feedback. Loaded in <head> (not deferred) so the
   pagereveal listener exists before a page first paints. The look of each
   transition lives in app-motion.css. */
(function (global) {
  'use strict';
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const RANK = { '': 0, index: 0, nutrition: 2, workouts: 3, coach: 4, settings: 5 };
  const FROM = 'devfit_nav_from', GROW = 'devfit_nav_grow';
  const store = {
    set: (key, value) => { try { sessionStorage.setItem(key, value); } catch (_) {} },
    take: key => {
      try { const value = sessionStorage.getItem(key); sessionStorage.removeItem(key); return value; }
      catch (_) { return null; }
    }
  };

  // Position in the dock, so "forward" always means towards the right.
  function rank(href) {
    const url = new URL(href, location.href);
    const page = url.pathname.split('/').pop().replace(/\.html$/, '');
    if (page === '' || page === 'index') {
      if (url.hash === '#log' || url.hash === '#progress') return 1;
      return url.hash === '#program-goals' ? 6 : 0;
    }
    return RANK[page] ?? 0;
  }
  const direction = (from, to) => rank(to) > rank(from) ? 'forward' : rank(to) < rank(from) ? 'back' : '';
  const clear = () => { delete root.dataset.nav; };

  function prepareGrow(value) {
    let box;
    try { box = JSON.parse(value); } catch (_) { return false; }
    if (!box || Date.now() - box.at > 4000) return false;
    const set = (name, size) => root.style.setProperty(name, Math.max(0, Math.round(size)) + 'px');
    set('--grow-top', box.top);
    set('--grow-left', box.left);
    set('--grow-right', innerWidth - box.left - box.width);
    set('--grow-bottom', innerHeight - box.top - box.height);
    return true;
  }

  addEventListener('pagereveal', event => {
    const from = global.navigation?.activation?.from?.url || store.take(FROM);
    const grow = store.take(GROW);
    if (!event.viewTransition) return;
    const nav = grow && prepareGrow(grow) ? 'grow' : from ? direction(from, location.href) : '';
    if (nav) root.dataset.nav = nav;
    event.viewTransition.finished.finally(clear);
  });
  addEventListener('pagehide', () => store.set(FROM, location.href));

  // Screens that change without loading a new document (Home and Daily Log).
  function swap(from, to, update) {
    if (!document.startViewTransition || reduce.matches) return update();
    const nav = direction(from, to);
    if (nav) root.dataset.nav = nav; else clear();
    const transition = document.startViewTransition(update);
    transition.ready.catch(() => {});
    transition.finished.finally(clear);
  }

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

  document.addEventListener('click', event => {
    const link = event.target.closest?.('a[data-grow]');
    if (!link || event.defaultPrevented || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    const box = link.getBoundingClientRect();
    store.set(GROW, JSON.stringify({ top: box.top, left: box.left, width: box.width, height: box.height, at: Date.now() }));
  });

  global.DevFitMotion = { swap, direction };
})(window);
