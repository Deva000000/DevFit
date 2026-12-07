import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = file => readFileSync(new URL('../' + file, import.meta.url), 'utf8');

test('desktop and mobile share the same brand header, navigation links, and role insertion point', () => {
  const links = ['index.html', 'nutrition.html', 'workouts.html', 'settings.html'];
  for (const filename of [...links, 'coach.html']) {
    const html = source(filename);
    const navs = [...html.matchAll(/<nav class="devfit-bottomnav" aria-label="Main navigation">([\s\S]*?)<\/nav>/g)];
    assert.equal(navs.length, 1, filename);
    assert.match(html.slice(html.indexOf('<div class="df-masthead">'), navs[0].index), /class="header(?: coach-head)?"[\s\S]*?src="logo-header\.png"/);
    assert.deepEqual([...navs[0][1].matchAll(/<a href="([^"]+)"/g)].map(m => m[1]), links);
    if (filename !== 'coach.html') assert.ok(navs[0][1].includes('href="' + filename + '" class="active" aria-current="page"'));
  }
});

test('PWA update banner is mounted below the entire masthead, with legacy header fallback', () => {
  assert.match(source('pwa-update.js'), /\(header\.closest\('\.df-masthead'\)\|\|header\)\.after\(section\)/);
});
