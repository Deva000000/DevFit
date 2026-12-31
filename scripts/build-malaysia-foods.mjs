// Rebuilds foods-my.js: packaged foods sold in Malaysia, from the Open Food
// Facts export. Run it every month or two to pick up new products:
//
//   U=https://openfoodfacts-ds.s3.eu-west-3.amazonaws.com/en.openfoodfacts.org.products.csv.gz
//   curl -s $U | zcat | LC_ALL=C grep -aE $'^code\t|^0*955[0-9]{10}\t|en:malaysia' > /tmp/my.tsv
//   node scripts/build-malaysia-foods.mjs /tmp/my.tsv
//
// Anyone can edit Open Food Facts, so a product is kept only when its numbers
// can be true. Wrong or missing nutrition is dropped, never guessed.
import { createReadStream, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';

const [, , input, output = 'foods-my.js'] = process.argv;
if (!input) { console.error('Usage: node scripts/build-malaysia-foods.mjs <my.tsv> [output]'); process.exit(1); }

const DRY = /biscuit|biskut|cookie|cracker|wafer|chocolate|chocolat|\bcoklat|chip|crisp|keropok|snack|\bnuts?\b|kacang|almond|cashew|peanut|candy|gummy|gummies|sweets|jelly stix|cereal|oat(s|meal)?\b|granola|muesli|flour|tepung|powder|serbuk|3.?in.?1|premix|pasta|spaghetti|vermicelli|bihun|instant noodle|\bbread|\broti|\bbun\b|cake|\bkek\b|sugar|\bgula|honey|\bmadu|butter|margarine|\boil\b|minyak/i;
const WET_OK = /drink|minuman|milk|susu|juice|jus|soup|sup\b|sauce|sos|kuah|beverage|yogurt|yoghurt|water|konjac|zero|tea|teh|cooked|ready|ice cream|aiskrim|pudding|jelly/i;
const round1 = (v) => Math.round(v * 10) / 10;
const stats = {};
const count = (k) => { stats[k] = (stats[k] || 0) + 1; };
let H = null;
const rows = new Map();

for await (const line of createInterface({ input: createReadStream(input), crlfDelay: Infinity })) {
  const r = line.split('\t');
  if (!H) { H = Object.fromEntries(r.map((name, i) => [name, i])); if (H.code !== 0) throw new Error('First line must be the header'); continue; }
  count('read');
  const text = (k) => String(r[H[k]] || '').replace(/[\s\u0000-\u001f]+/g, ' ').trim();
  const num = (k) => { const s = text(k); return s === '' || !Number.isFinite(Number(s)) ? null : Number(s); };
  const code = text('code').replace(/\D/g, '').replace(/^0+/, '');
  const name = text('product_name').replace(/^\d{6,}\s+/, '').replace(/[<>]/g, '').slice(0, 80);
  if (code.length < 7 || name.length < 3) { count('no name'); continue; }
  // 2xxxxxxxxxxxx codes are printed by each shop, so they mean different things.
  if (code.length === 13 && code[0] === '2') { count('shop-only barcode'); continue; }
  const kj = num('energy_100g');
  const kcal = num('energy-kcal_100g') ?? (kj == null ? null : kj / 4.184);
  const p = num('proteins_100g'), c = num('carbohydrates_100g'), f = num('fat_100g');
  if (kcal == null || p == null || c == null || f == null) { count('nutrition missing'); continue; }
  if (text('data_quality_errors_tags')) { count('flagged by Open Food Facts'); continue; }
  if (Math.min(kcal, p, c, f) < 0 || kcal > 902 || p + c + f > 101) { count('impossible'); continue; }
  const alcohol = num('alcohol_100g') || 0, fibre = num('fiber_100g') || 0;
  const calc = 4 * p + 4 * c + 9 * f, slack = Math.max(12, 0.12 * Math.max(kcal, calc));
  if (kcal < calc - 2.2 * Math.min(fibre, c) - slack || kcal > calc + 2 * fibre + 5.6 * alcohol + slack) { count('calories do not match macros'); continue; }
  const brand = text('brands').split(',')[0].replace(/[<>]/g, '').trim().slice(0, 40);
  if (kcal === 0 && !/water|\bair\b|mineral|tea|teh|zero|diet|salt|garam|coffee|kopi|vinegar|cuka|sweetener|stevia/i.test(name)) { count('blank zeros'); continue; }
  // A biscuit or cereal at 80 kcal per 100 g is a per-serving label typed in the
  // wrong box. This is the most common mistake in the public data.
  if (DRY.test(name) && !WET_OK.test(name) && p + c + f < 42) { count('per-serving typed as per 100 g'); continue; }
  // "Teh Tarik" at 440 kcal is the sachet powder, not the drink. Say so.
  const powder = kcal > 300 && /\b(teh|tea|kopi|coffee|latte|cappuccino|mocha|milo|horlicks|nescafe|3 ?in ?1)\b/i.test(name) && !/powder|serbuk|biscuit|biskut|cookie|cake|wafer|chocolate|bar\b|nugget|cereal|candy|cracker|crunch|butter|bread|stick|ball/i.test(name);
  const pack = num('product_quantity');
  let serving = num('serving_quantity');
  if (!(serving >= 3 && serving <= 700) || (pack > 0 && serving > pack * 1.05)) serving = pack >= 3 && pack <= 120 ? pack : 0;
  rows.set(code, [code, powder ? name + ' (powder)' : name, brand, Math.round(kcal), round1(p), round1(c), round1(f), Math.round(serving), num('unique_scans_n') || 0,
    text('countries_tags').split(',').includes('en:malaysia') ? 1 : 0]);
  count('kept');
}

// Sold in Malaysia first, then Malaysian-made products listed only abroad.
const list = [...rows.values()].sort((a, b) => b[9] - a[9] || b[8] - a[8] || a[1].localeCompare(b[1])).map((r) => r.slice(0, 8));
const header = `/* DevFit: packaged foods sold in Malaysia, ${list.length} products.
   Contains information from Open Food Facts (openfoodfacts.org), made available
   under the Open Database License (ODbL) 1.0. This file is available under the
   same licence. Built by scripts/build-malaysia-foods.mjs. Do not edit by hand.
   Row: barcode, name, brand, kcal, protein, carbs, fat (all per 100 g/ml), serving g. */
`;
writeFileSync(output, header + 'window.DEVFIT_MY_FOODS=[\n' + list.map((r) => JSON.stringify(r)).join(',\n').replace(/\u2028|\u2029/g, ' ') + '\n];\n');
console.log(stats);
