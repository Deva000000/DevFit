/* Launch screen, shared by every page. Loaded first in <body> so it is there
   before anything else is drawn. Plays once each time the app is opened. */
(function () {
  'use strict';
  const root = document.documentElement;
  try {
    if (sessionStorage.getItem('devfit_splash_shown')) return;
    sessionStorage.setItem('devfit_splash_shown', '1');
  } catch (_) { return; }
  const screen = document.createElement('div');
  screen.id = 'devfit-splash';
  screen.setAttribute('aria-hidden', 'true');
  screen.innerHTML = '<div class="cover"><div class="mark"></div></div>';
  if (/Android/i.test(navigator.userAgent) && matchMedia('(display-mode: standalone)').matches) screen.className = 'carry';
  document.body.prepend(screen);

  let gone = false;
  function lift() {
    if (gone) return;
    gone = true;
    screen.classList.add('lift');
    root.setAttribute('data-launch', '');
    setTimeout(() => { screen.remove(); root.removeAttribute('data-launch'); }, 1050);
  }
  // Wait for the page to be drawn, so nothing loads or jumps while it lifts.
  const ready = () => requestAnimationFrame(() => requestAnimationFrame(lift));
  screen.addEventListener('pointerdown', lift);
  setTimeout(() => {
    if (document.readyState !== 'loading') return ready();
    document.addEventListener('DOMContentLoaded', ready);
    setTimeout(lift, 2000);
  }, 1150);
})();
