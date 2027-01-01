import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const window = {};
const context = vm.createContext({ window, console: { log() {} }, setTimeout });
for (const file of ['food-data.js', 'foods-local.js', 'foods-bulk.js', 'foods-dishes.js', 'foods-my.js'])
  vm.runInContext(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), context, { filename: file });
const D = window.DevFitFoodData, FOODS = window.DEVFIT_LOCAL_FOODS, PACKED = window.DEVFIT_MY_FOODS;
const names = (q) => D.search(q).map((f) => f.name);
const off = (nutriments, extra = {}) => D.fromOpenFoodFacts({ code: '1', product_name: 'X', nutriments, ...extra });

test('per-serving calories are never shown as per 100 g', () => {
  assert.equal(off({ 'energy-kcal': 120, proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 20 }), null);
  assert.equal(Math.round(off({ energy_100g: 1841, proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 20 }).cal100), 440);
});

test('missing macros are reported, not shown as a real zero', () => {
  const food = off({ 'energy-kcal_100g': 250, proteins_100g: 8 });
  assert.deepEqual([...food.miss], ['c', 'f']);
  assert.match(D.trustNote(food), /Not listed on this product: carbs, fat/);
  assert.equal(off({ 'energy-kcal_100g': 0, proteins_100g: 0, carbohydrates_100g: 0, fat_100g: 0 }).miss.length, 0);
});

test('impossible products are hidden and doubtful ones are marked', () => {
  assert.equal(off({ 'energy-kcal_100g': 2100, proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 20 }), null);
  assert.equal(off({ 'energy-kcal_100g': 400, proteins_100g: 50, carbohydrates_100g: 60, fat_100g: 20 }), null);
  assert.equal(D.trustOf(off({ 'energy-kcal_100g': 100, proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 20 })), 'doubt');
  assert.equal(D.trustOf(off({ 'energy-kcal_100g': 440, proteins_100g: 5, carbohydrates_100g: 60, fat_100g: 20 })), 'label');
});

test('no built-in food has impossible numbers, and drinks stay believable', () => {
  assert.equal(FOODS.filter((f) => D.quality(f.cal, f.p, f.c, f.f) === 'bad').map((f) => f.name).join(), '');
  assert.equal(PACKED.filter((r) => D.quality(r[3], r[4], r[5], r[6]) === 'bad').map((r) => r[1]).join(), '');
  const tooBig = FOODS.filter((f) => /\b(teh|kopi|milo|bandung|sirap|milk tea|horlicks)\b/i.test(f.name) && f.cal * f.serving / 100 > 500);
  assert.equal(tooBig.map((f) => f.name).join(), '');
  assert.equal(new Set(FOODS.map((f) => f.name.toLowerCase())).size, FOODS.length);
});

test('official Malaysian values match the Ministry of Health portions', () => {
  const plate = D.search('nasi lemak').find((f) => f.trust === 'verified');
  assert.equal(Math.round(plate.cal100 * plate.sq / 100), 389);
  const roti = D.search('roti canai')[0];
  assert.equal(roti.trust, 'verified');
  assert.equal(Math.round(roti.cal100 * roti.sq / 100), 301);
});

test('Malaysian spellings, typos and local dishes are found', () => {
  for (const [q, expect] of [['koay teow', /kuey teow/i], ['kuetiau goreng', /kuey teow/i], ['thosai', /tosai/i], ['nasi briyani', /briyani|biryani/i],
    ['chapathi', /chapati/i], ['nasi lemk', /nasi lemak/i], ['roti jhon', /roti john/i], ['ramly', /ramly/i], ['budu', /budu/i], ['hinava', /hinava/i],
    ['manok pansoh', /pansoh/i], ['kaya toast', /kaya toast/i], ['capati', /chapati/i], ['shawarma', /shawarma/i], ['zus', /ZUS/]])
    assert.ok(names(q).slice(0, 5).some((n) => expect.test(n)), q + ' -> ' + names(q).slice(0, 5).join(' | '));
  assert.equal(names('zzqxv').length, 0);
});

test('Malaysian packs scan offline, with or without leading zeros', () => {
  assert.ok(PACKED.length > 5000);
  assert.ok(PACKED.every((r) => /^[1-9]\d{6,}$/.test(r[0]) && r[1] && r.slice(3, 8).every(Number.isFinite)));
  const row = PACKED[0];
  assert.equal(D.barcode(row[0]).name, row[1]);
  assert.equal(D.barcode('0' + row[0]).name, row[1]);
  assert.equal(D.barcode('12345678'), null);
});

test('searching every built-in food stays instant', () => {
  D.search('warm up');
  const start = performance.now();
  for (const q of ['nasi', 'milo', 'ayam goreng', 'maggi kari', 'susu', 'roti', 'teh tarik', 'biskut', 'n', 'kopi']) D.search(q);
  assert.ok((performance.now() - start) / 10 < 60, 'average search took ' + (performance.now() - start) / 10 + ' ms');
});

test('each merged food keeps one entry, and its old name still leads to it', () => {
  const foods = FOODS;
  assert.ok(Object.keys(foods.retired).length > 40);
  for (const [old, name] of Object.entries(foods.retired)) {
    assert.equal(foods.filter((f) => f.name === name).length, 1, name);
    assert.ok(!foods.some((f) => f.name === old), old);
    assert.equal(D.current(old, '').name, name);
  }
  assert.equal(D.current('Milo Ais (iced Milo)', '').cal, 72);
  assert.equal(D.current('My own soup', ''), null);
});

test('common meals offer a plate or bowl, not only grams', () => {
  for (const [name, unit] of [['Char Kuey Teow', '1 plate'], ['Curry Laksa', '1 bowl'], ['Pan Mee (dry)', '1 plate'], ['Kopi Ais (iced white coffee)', '1 glass'], ['Prego Tomato Pasta Sauce (1/2 cup)', '1/2 cup']]) {
    const f = FOODS.find((x) => x.name === name);
    assert.equal(f.servings[0].n, unit, name); assert.equal(f.servings[0].g, f.serving);
  }
});
