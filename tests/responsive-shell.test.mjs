import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('five tabs are always present and Coaching is hidden until role resolution', () => {
  const links = ['index.html', 'index.html#log', 'nutrition.html', 'workouts.html', 'coach.html', 'settings.html'];
  for (const filename of links.filter(link=>!link.includes('#'))) {
    const html = source(filename);
    const navs = [...html.matchAll(/<nav class="devfit-bottomnav" aria-label="Main navigation">([\s\S]*?)<\/nav>/g)];
    assert.equal(navs.length, 1, filename);
    assert.match(html.slice(html.indexOf('<div class="df-masthead">'), navs[0].index), /class="header(?: coach-head)?"[\s\S]*?src="logo-header\.png"/);
    assert.deepEqual([...navs[0][1].matchAll(/<a (?:data-coach-tab )?href="([^"]+)"/g)].map(m => m[1]), links);
    assert.match(navs[0][1],/<a data-coach-tab href="coach.html" hidden>/);
    assert.deepEqual([...navs[0][1].matchAll(/<span>([^<]+)<\/span>/g)].map(m=>m[1]),['Home','Daily Log','Nutrition','Training','Coaching','Profile']);
    const active=filename==='coach.html'?'settings.html':filename;
    assert.ok(navs[0][1].includes('href="' + active + '" class="active" aria-current="page"'));
  }
  assert.match(source('coach-api.js'),/tab\.hidden=!trainer/);
  assert.doesNotMatch(source('app-ui.js'),/dock-lens|devfit_dock_motion|\.animate\(/);
});

test('PWA update banner is mounted below the entire masthead, with legacy header fallback', () => {
  assert.match(source('pwa-update.js'), /\(header\.closest\('\.df-masthead'\)\|\|header\)\.after\(section\)/);
});
