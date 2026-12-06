import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read = (name) => readFileSync(new URL('../' + name, import.meta.url), 'utf8');
const css = read('theme.css');
const shell = css.slice(css.indexOf('/* App shell, matching geometry'));
const base = shell.match(/\.df-app\s*\{([^}]+)\}/)[1];
const light = shell.match(/html\[data-theme="light"\] \.df-app\s*\{([^}]+)\}/)[1];
const token = (name, mode = base) => mode.match(new RegExp('--app-' + name + ':\\s*(#[\\da-f]{6,8})', 'i'))[1];
const channels = (hex) => hex.slice(1, 7).match(/../g).map((pair) => parseInt(pair, 16));
const luminance = (hex) => channels(hex).map((channel) => channel / 255)
  .map((srgb) => srgb <= 0.04045 ? srgb / 12.92 : ((srgb + 0.055) / 1.055) ** 2.4)
  .reduce((sum, channel, i) => sum + channel * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => {
  const [lo, hi] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (hi + 0.05) / (lo + 0.05);
};

test('the shared dark surfaces are neutral and core text and field borders retain contrast', () => {
  for (const name of ['canvas', 'surface', 'raised', 'field', 'line', 'dock', 'ink', 'muted']) {
    const rgb = channels(token(name));
    assert.ok(Math.max(...rgb)-Math.min(...rgb)<=9, name + ' is not near-neutral');
  }
  assert.equal(token('canvas'), '#0d0d0f');
  assert.equal(token('surface'), '#18181b');
  assert.equal(token('action'), '#c90000');
  for (const foreground of ['muted', 'ink', 'accent']) {
    for (const background of ['canvas', 'surface', 'raised', 'field']) {
      assert.ok(contrast(token(foreground), token(background)) >= 4.5, foreground + ' on ' + background);
    }
  }
  assert.ok(contrast('#ffffff', token('action')) >= 4.5, 'primary action text');
  assert.ok(contrast(token('field-line'), token('field')) >= 3, 'field boundary');
});

test('light text, actions, and input boundaries meet the same contrast budget', () => {
  for (const foreground of ['muted', 'ink', 'accent']) {
    for (const background of ['canvas', 'surface', 'raised', 'field']) {
      assert.ok(contrast(token(foreground,light),token(background,light))>=4.5,foreground+' on '+background);
    }
  }
  assert.ok(contrast('#ffffff',token('action',light))>=4.5);
  assert.ok(contrast(token('field-line',light),token('field',light))>=3);
});

test('glass nav remains legible over the most contrasting content', () => {
  const flatten = (material, backdrop) => {
    const alpha = parseInt(material.slice(7),16)/255;
    return '#'+channels(material).map((c,i)=>Math.round(c*alpha+channels(backdrop)[i]*(1-alpha)).toString(16).padStart(2,'0')).join('');
  };
  for(const [ramp,background] of [[base,'#ffffff'],[light,'#000000']]){
    const composited = flatten(token('dock',ramp),background);
    assert.ok(contrast(token('dock-ink',ramp),composited)>=4.5);
    assert.ok(contrast(token('dock-accent',ramp),flatten(token('lens',ramp),composited))>=4.5);
  }
});

test('the installed app and browser chrome start with the same dark canvas as all five tabs', () => {
  const manifest = JSON.parse(read('manifest.json'));
  assert.equal(manifest.theme_color, token('canvas'));
  assert.equal(manifest.background_color, token('canvas'));
  const themeMeta = /<meta name="theme-color" content="([^"]+)"/;
  for (const page of ['index.html', 'nutrition.html', 'workouts.html', 'coach.html', 'settings.html']) {
    assert.equal(read(page).match(themeMeta)[1], token('canvas'), page);
  }
  let applied;
  const document = {
    documentElement: { setAttribute() {}, removeAttribute() {} },
    querySelector: () => ({ setAttribute: (_key, color) => { applied = color; } })
  };
  vm.runInNewContext(read('theme.js'), { document, localStorage: { getItem: () => 'dark' }, window: { addEventListener() {} } });
  assert.equal(applied, token('canvas'));
});
