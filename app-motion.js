/* Page slide/dim, swipe between tabs and press feedback. Loaded in <head> (not
   deferred) so the entry direction is set before a page first paints. The look of
   each movement lives in app-motion.css. The dock itself never moves. */
(function (global) {
  'use strict';
  const root = document.documentElement;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const RANK = { '': 0, index: 0, nutrition: 2, workouts: 3, coach: 4, settings: 5 };
  const FROM = 'devfit_nav_from', GROW = 'devfit_nav_grow';
  const SETTLED = 'devfit_nav_settled';
  const LEAVE_MS = 120, GROW_MS = 200, ENTER_MS = 260, SETTLE_MS = 230;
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
  // Text size is chosen in Profile and applied before the first paint.
  try {
    const owner = String(JSON.parse(localStorage.getItem('devfit_user') || '{}').email || '').trim().toLowerCase() || '__anon__';
    const size = localStorage.getItem('devfit_text_size::' + owner);
    if (size === 'large' || size === 'xlarge') root.dataset.textSize = size;
  } catch (_) {}
  const direction = (from, to) => rank(to) > rank(from) ? 'forward' : rank(to) < rank(from) ? 'back' : '';

  let timer, leaving = false, settled = false, drag = null;
  function reset() {
    clearTimeout(timer);
    leaving = false;
    drag = null;
    document.querySelectorAll('.df-swipe-page,.df-swipe-dim').forEach(element => element.remove());
    delete root.dataset.swiping;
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
    timer = setTimeout(done, kind === 'under' ? GROW_MS : LEAVE_MS);
  }
  function arrival() {
    const from = store.take(FROM), grow = store.take(GROW), swiped = store.take(SETTLED);
    if (swiped && Date.now() - swiped < 4000) return 'settle';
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
    if (kind) capture();
    if (settled) { settled = false; reset(); update(); return enter('settle'); }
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
    ], { duration: GROW_MS + 30, easing: 'cubic-bezier(.32,.72,0,1)', fill: 'forwards' });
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

  // A still picture of each tab as it was last seen, so a swipe shows the real
  // next page. Kept for this browser session only and never across accounts.
  const SNAP = 'devfit_snap:';
  const account = () => { try { return String(JSON.parse(localStorage.getItem('devfit_user') || '{}').email || ''); } catch (_) { return ''; } };
  function capture() {
    const active = document.querySelector('.devfit-bottomnav > a.active');
    if (!active || !document.body?.classList.contains('df-app')) return;
    try {
      const copy = root.cloneNode(true), fields = 'input,select,textarea,canvas';
      const real = root.querySelectorAll(fields);
      copy.querySelectorAll(fields).forEach((field, i) => {
        const source = real[i];
        if (field.tagName === 'CANVAS') {
          const image = document.createElement('img');
          try { image.src = source.toDataURL(); } catch (_) {}
          image.style.cssText = 'width:' + source.clientWidth + 'px;height:' + source.clientHeight + 'px';
          field.replaceWith(image);
        } else if (field.tagName === 'SELECT') {
          [...field.options].forEach((option, at) => option.toggleAttribute('selected', at === source.selectedIndex));
        } else if (field.tagName === 'TEXTAREA') field.textContent = source.value;
        else if (field.type !== 'file' && field.type !== 'password') field.setAttribute('value', source.value);
      });
      copy.querySelectorAll('script,noscript,iframe,dialog,.devfit-bottomnav,.df-swipe-page,.df-swipe-dim,.df-grow-sheet').forEach(element => element.remove());
      copy.querySelectorAll('.show').forEach(element => element.classList.remove('show'));
      copy.querySelectorAll('[style]').forEach(element => { element.style.translate = element.style.opacity = ''; });
      ['data-enter', 'data-leave', 'data-swiping'].forEach(name => copy.removeAttribute(name));
      const head = copy.querySelector('head'), base = document.createElement('base'), still = document.createElement('style');
      base.href = location.href;
      still.textContent = '*{animation:none!important;transition:none!important}';
      head.prepend(base); head.append(still);
      sessionStorage.setItem(SNAP + active.getAttribute('href'),
        JSON.stringify({ who: account(), theme: root.dataset.theme || '', html: '<!doctype html>' + copy.outerHTML }));
    } catch (_) {}
  }
  function picture(link) {
    try {
      const saved = JSON.parse(sessionStorage.getItem(SNAP + link.getAttribute('href')) || 'null');
      return saved && saved.who === account() && saved.theme === (root.dataset.theme || '') ? saved.html : '';
    } catch (_) { return ''; }
  }
  addEventListener('pagehide', capture);

  // Swipe between dock tabs: the page follows the finger and dims as it goes.
  // Any point of the page works, including buttons, fields and charts. Only
  // things that are dragged sideways themselves keep the gesture.
  const NO_SWIPE = 'input[type="range"],dialog,[role="dialog"],[role="slider"],' +
    '.reorder-handle,.devfit-bottomnav,[data-no-swipe]';
  function swipeable(target) {
    // The margins beside the page belong to body and swipe like the page does.
    if (!(target.matches?.('html,body') || target.closest?.('.df-app > .page,.df-app > .coach-shell')) || target.closest(NO_SWIPE)) return false;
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
  // Share of the screen width that switches tab when the finger lifts.
  const COMMIT = .18;
  let swipe = null;
  // While swiping, the current page slides back and dims as a preview of the
  // next tab follows the finger. The dock stays still and marks the target.
  function beginDrag() {
    const dim = document.createElement('div'), page = document.createElement('div');
    dim.className = 'df-swipe-dim';
    page.className = 'df-swipe-page';
    dim.setAttribute('aria-hidden', 'true');
    page.setAttribute('aria-hidden', 'true');
    document.body.append(dim, page);
    root.dataset.swiping = '';
    drag = { dim, page, items: content(), link: null, step: 0 };
  }
  function fill(page, link) {
    page.textContent = '';
    if (!link) return;
    const html = picture(link);
    page.classList.toggle('has-picture', !!html);
    if (html) {
      const frame = document.createElement('iframe');
      // No scripts: the picture can never run code or change saved data.
      frame.setAttribute('sandbox', 'allow-same-origin');
      frame.tabIndex = -1;
      frame.srcdoc = html;
      page.append(frame);
    } else {
      page.innerHTML = '<strong></strong><i></i><i></i><i></i>';
      page.querySelector('strong').textContent = link.textContent.trim();
    }
  }
  function dragTo(dx) {
    const step = dx < 0 ? 1 : -1;
    if (step !== drag.step) {
      drag.link?.removeAttribute('data-dock-pending');
      drag.step = step;
      drag.link = neighbour(step);
      fill(drag.page, drag.link);
      drag.page.hidden = !drag.link;
    }
    const progress = Math.min(Math.abs(dx) / innerWidth, 1);
    const shift = (drag.link ? dx * .3 : dx * .12) + 'px';
    drag.items.forEach(element => {
      element.style.translate = shift;
      element.style.opacity = drag.link ? 1 - progress * .6 : '';
    });
    drag.dim.style.opacity = drag.link ? progress * .55 : 0;
    drag.page.style.translate = (step * innerWidth + dx) + 'px';
    drag.link?.toggleAttribute('data-dock-pending', progress > COMMIT);
  }
  function glide(target, ms) {
    const options = { duration: ms, easing: 'cubic-bezier(.22,.8,.2,1)', fill: 'forwards' };
    const home = target ? 0 : drag.step * innerWidth;
    drag.page.animate({ translate: home + 'px' }, options);
    drag.dim.animate({ opacity: target ? .55 : 0 }, options);
    drag.items.forEach(element => {
      const to = target ? -drag.step * innerWidth * .3 + 'px' : '0px';
      const from = element.style.translate;
      if (!target) element.style.translate = element.style.opacity = '';
      const motion = element.animate([{ translate: from }, { translate: to }], options);
      if (!target) motion.onfinish = () => motion.cancel();
      else drag.motions = (drag.motions || []).concat(motion);
    });
  }
  function springBack() {
    if (!drag) return;
    const { dim, page, link } = drag;
    link?.removeAttribute('data-dock-pending');
    glide(false, 220);
    drag = null;
    setTimeout(() => { dim.remove(); page.remove(); if (!drag) delete root.dataset.swiping; }, 230);
  }
  function complete(link) {
    if (!drag || reduce.matches) return link.click();
    leaving = true;
    link.setAttribute('data-dock-pending', '');
    glide(true, SETTLE_MS);
    const motions = drag.motions || [], url = new URL(link.href);
    timer = setTimeout(() => {
      if (url.pathname.replace(/\/$/, '/index.html') === location.pathname.replace(/\/$/, '/index.html')) {
        leaving = false;
        settled = true;
        motions.forEach(motion => motion.cancel());
        link.click();
        timer = setTimeout(() => { settled = false; reset(); }, 600);
      } else {
        store.set(SETTLED, Date.now());
        // Recover if the navigation never happens.
        timer = setTimeout(() => { motions.forEach(motion => motion.cancel()); reset(); }, 5000);
        location.assign(url.href);
      }
    }, SETTLE_MS);
  }
  addEventListener('touchstart', event => {
    const touch = event.touches[0];
    if (swipe?.locked) springBack();
    swipe = null;
    // An installed app has no browser back gesture; in a tab, leave it a sliver.
    const edge = matchMedia('(display-mode: standalone)').matches || navigator.standalone ? 0 : 12;
    if (event.touches.length !== 1 || leaving || document.querySelector('[data-keyboard-open]') ||
        touch.clientX < edge || touch.clientX > innerWidth - edge) return;
    swipe = { x: touch.clientX, y: touch.clientY, at: event.timeStamp, target: event.target, dx: 0, locked: false };
  }, { passive: true });
  addEventListener('touchmove', event => {
    if (!swipe) return;
    const dx = event.touches[0].clientX - swipe.x, dy = event.touches[0].clientY - swipe.y;
    if (!swipe.locked) {
      if (Math.hypot(dx, dy) < 8) return;
      if (Math.abs(dx) < Math.abs(dy) * 1.1 || !swipeable(swipe.target)) { swipe = null; return; }
      swipe.locked = true;
      release();
      if (!reduce.matches) beginDrag();
    }
    if (event.cancelable) event.preventDefault();
    swipe.dx = dx;
    if (reduce.matches) return;
    dragTo(dx);
  }, { passive: false });
  addEventListener('touchend', event => {
    const ended = swipe;
    swipe = null;
    if (!ended?.locked) return;
    const distance = Math.abs(ended.dx);
    const fast = distance > 24 && distance / Math.max(1, event.timeStamp - ended.at) > .3;
    const link = (distance > innerWidth * COMMIT || fast) && neighbour(ended.dx < 0 ? 1 : -1);
    if (link) complete(link); else springBack();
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
    element.animate([{ scale: '.97' }, { scale: '1' }],
      { duration: 200, easing: 'cubic-bezier(.2,.8,.3,1)' });
  }
  document.addEventListener('pointerdown', event => {
    const element = event.target.closest?.(PRESSABLE);
    if (!element?.animate || reduce.matches || event.button !== 0 || element.disabled ||
        element.matches('.reorder-handle,[aria-disabled="true"],[data-no-press]')) return;
    release();
    pressed = element;
    held = element.animate({ scale: '.97' }, { duration: 90, easing: 'ease-out', fill: 'forwards' });
  }, { passive: true });
  ['pointerup', 'pointercancel', 'dragstart'].forEach(type => addEventListener(type, release, { passive: true }));

  global.DevFitMotion = { swap, direction };
})(window);
