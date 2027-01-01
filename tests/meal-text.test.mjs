import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const window = {};
const context = vm.createContext({ window, console: { log() {} }, setTimeout });
for (const file of ['food-data.js', 'foods-local.js', 'foods-bulk.js', 'foods-dishes.js', 'foods-my.js'])
  vm.runInContext(readFileSync(new URL('../' + file, import.meta.url), 'utf8'), context, { filename: file });
const D = window.DevFitFoodData;
const meal = (text) => D.parseMeal(text).map((part) => {
  const food = D.usual(part.term) || D.search(part.term, 1)[0];
  return food ? [food.name, D.portionGrams(food, part)] : [null, part.term];
});
const same = (actual, expected) => assert.equal(JSON.stringify(actual), JSON.stringify(expected));

test('a typed, dictated or Malay meal gives the same foods and portions', () => {
  const expected = [['Roti Canai (plain)', 190], ['Teh Tarik (pulled tea, with milk & sugar)', 250]];
  for (const text of ['2 roti canai, 1 teh tarik', 'two roti canai and one teh tarik', 'dua roti canai satu teh tarik', 'roti canai x2 + teh tarik'])
    same(meal(text), expected);
});

test('grams, half plates and counted sticks are measured correctly', () => {
  assert.equal(meal('200g chicken breast, 1 cup rice')[0][1], 200);
  assert.equal(meal('half plate mee goreng')[0][1], 163);
  assert.equal(meal('10 satay')[0][1], 150);
  assert.equal(meal('2 rambutan')[0][1], 20);
});

test('names that contain numbers or brackets are not read as amounts', () => {
  for (const text of ['milo 3 in 1', '100 plus', 'chicken 65', 'nasi lemak']) assert.equal(D.isMeal(D.parseMeal(text)), false, text);
  assert.equal(D.parseMeal('cham (coffee + tea)').length, 1);
});

test('an unknown food is reported, never guessed', () => {
  same(meal('zzqxv, 1 teh')[0], [null, 'zzqxv']);
});

test('everyday words mean the everyday food', () => {
  for (const [word, name] of [['telur', /^Egg \(whole/], ['nasi putih', /White Rice/], ['teh ais', /^Teh Ais/], ['coke', /Coke \(regular\)/], ['milo', /^Milo \(hot/]])
    assert.match(D.usual(word).name, name, word);
});
