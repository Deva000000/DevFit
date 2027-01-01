/* DevFit food data: one place that decides whether a food's numbers can be
   trusted, how it is labelled, and how the built-in foods are searched.
   No network and no DOM, so search stays instant and works offline. */
(function (root) {
  'use strict';

  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));

  // Values are per 100 g. 'bad' cannot be true, 'check' does not add up.
  function quality(cal, p, c, f, missing) {
    if (Math.min(cal, p, c, f) < 0 || cal > 902 || p + c + f > 102) return 'bad';
    const calc = 4 * p + 4 * c + 9 * f, slack = Math.max(25, 0.2 * Math.max(cal, calc));
    if (calc > cal + slack && calc - cal > 0.9 * c) return 'check';     // fibre/polyols can explain a carb-sized gap
    if (!missing && cal > calc + slack && calc > 0) return 'check';
    return 'ok';
  }

  // Open Food Facts product -> DevFit food, or null when it has no usable energy
  // value. The un-suffixed "energy-kcal" is per serving on many products, so only
  // the _100g fields are ever read.
  function fromOpenFoodFacts(product) {
    const n = (product && product.nutriments) || {};
    const kj = num(n['energy-kj_100g']) ?? num(n.energy_100g);
    const cal = num(n['energy-kcal_100g']) ?? (kj === null ? null : kj / 4.184);
    if (cal === null) return null;
    const raw = { p: num(n.proteins_100g), c: num(n.carbohydrates_100g), f: num(n.fat_100g) };
    const miss = Object.keys(raw).filter((k) => raw[k] === null);
    const p = raw.p || 0, c = raw.c || 0, f = raw.f || 0;
    const q = quality(cal, p, c, f, miss.length > 0);
    if (q === 'bad' || (cal === 0 && miss.length)) return null;
    const sq = num(product.serving_quantity);
    const brands = Array.isArray(product.brands) ? product.brands[0] : String(product.brands || '').split(',')[0];
    return {
      name: String(product.product_name || '').trim() || 'Unknown', brand: String(brands || '').trim(),
      cal100: cal, p100: p, c100: c, f100: f,
      sq: sq > 0 && sq <= 2000 ? sq : 100, serving_size: sq > 0 && sq <= 2000 ? String(product.serving_size || '') : '',
      source: 'OFF', code: cleanCode(product.code), trust: q === 'check' ? 'doubt' : 'label', miss
    };
  }

  const cleanCode = (code) => String(code || '').replace(/\D/g, '').replace(/^0+/, '');

  const TRUST = {
    verified: { label: 'Verified', note: 'Verified. From an official food database.' },
    label: { label: 'Pack label', note: 'From the pack label, added by the public. Compare it with your pack.' },
    doubt: { label: 'Check label', note: 'These numbers do not add up. Use the numbers on your pack.' },
    mine: { label: 'My label', note: 'Numbers you entered from the pack.' },
    estimate: { label: 'Estimate', note: 'Estimate. Recipes and portions differ from stall to stall.' }
  };
  function trustOf(food) {
    if (food.trust && TRUST[food.trust]) return food.trust;
    if (food.source === 'USDA') return 'verified';
    if (food.source === 'OFF') return 'label';
    if (food.source === 'RECENT') return '';
    return 'estimate';
  }
  const MACRO = { p: 'protein', c: 'carbs', f: 'fat' };
  function trustNote(food) {
    const t = trustOf(food), miss = (food.miss || []).map((k) => MACRO[k]).filter(Boolean);
    return (t ? TRUST[t].note : '') + (miss.length ? ' Not listed on this product: ' + miss.join(', ') + ' (counted as 0).' : '');
  }

  // One spelling per word, so "koay teow", "kway teow" and "kuetiau" all match.
  const SAME = [
    ['kueyteow', 'kuey teow', 'kway teow', 'koay teow', 'koey teow', 'kuih teow', 'kue teow', 'kwetiau', 'kuetiau', 'kuetiaw', 'keow teow'],
    ['beehoon', 'bee hoon', 'mee hoon', 'mi hun', 'mihun', 'meehoon', 'bihun', 'vermicelli'],
    ['ayambrand', 'ayam brand'], ['tosai', 'thosai', 'dosai', 'dosa', 'tose'], ['capati', 'chapati', 'chapatti', 'chapathi'],
    ['briyani', 'biryani', 'beriani', 'briani', 'biriyani'], ['cendol', 'chendol'], ['kebab', 'kebap', 'kabab'],
    ['ais', 'peng', 'iced', 'ice'], ['popiah', 'popia'], ['karipap', 'curry puff', 'epok epok'],
    ['putumayam', 'putu mayam', 'putu mayang', 'idiyappam', 'string hopper', 'string hoppers'], ['tauhu', 'taufu', 'tau hu', 'tahu', 'tofu'],
    ['wantan', 'wonton', 'wanton', 'wan tan'], ['satay', 'sate'], ['ayam', 'chicken'], ['ikan', 'fish'], ['telur', 'telor', 'egg', 'eggs'],
    ['susu', 'milk'], ['kambing', 'mutton', 'lamb', 'goat'], ['udang', 'prawn', 'prawns', 'shrimp'], ['sotong', 'squid'],
    ['kari', 'curry'], ['mee', 'mi'], ['kosong', 'plain'], ['bubur', 'porridge', 'congee'], ['sup', 'soup'],
    ['kopi', 'coffee'], ['pisang', 'banana'], ['roti', 'bread'], ['biskut', 'biscuit', 'biscuits', 'cookies', 'cookie'], ['coklat', 'chocolate'],
    ['mcd', 'mcdonalds', 'mcdonald', 'mekdi'], ['nescafe', 'nescafé'], ['nestle', 'nestlé']
  ];
  const ONE = new Map(), PHRASES = [];
  SAME.forEach((group) => group.forEach((w) => { if (w.includes(' ')) PHRASES.push([w, group[0]]); else ONE.set(w, group[0]); }));
  PHRASES.sort((a, b) => b[0].length - a[0].length);
  function words(text) {
    let s = ' ' + String(text || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
      .replace(/['’`]/g, '').replace(/[^\p{L}\p{N}%.]+/gu, ' ') + ' ';
    for (const [phrase, to] of PHRASES) if (s.includes(' ' + phrase + ' ')) s = s.split(' ' + phrase + ' ').join(' ' + to + ' ');
    return s.split(' ').filter(Boolean).map((w) => ONE.get(w) || w);
  }

  // Index: built once, then every search is a scan of short prepared strings.
  let index = [], indexedLocal = -1, indexedPacked = null, byCode = new Map(), vocab = null;
  function build() {
    const local = root.DEVFIT_LOCAL_FOODS || [], packed = root.DEVFIT_MY_FOODS || [];
    if (local.length === indexedLocal && packed === indexedPacked) return;
    index = []; byCode = new Map(); vocab = null; indexedLocal = local.length; indexedPacked = packed;
    for (const f of local) {
      const food = {
        name: f.name, brand: f.brand || '', cal100: f.cal, p100: f.p, c100: f.c, f100: f.f,
        sq: f.serving || 100, serving_size: (f.serving || 100) + 'g', source: 'LOCAL',
        servings: Array.isArray(f.servings) ? f.servings : null, trust: f.v ? 'verified' : 'estimate'
      };
      index.push({ hay: ' ' + words(f.name + ' ' + (f.tags || '') + ' ' + (f.brand || '')).join(' '), food });
      [f.barcode].concat(f.barcodes || []).filter(Boolean).forEach((c) => byCode.set(cleanCode(c), food));
    }
    for (const r of packed) {
      const food = {
        name: r[1], brand: r[2], cal100: r[3], p100: r[4], c100: r[5], f100: r[6], sq: r[7] || 100,
        serving_size: r[7] ? r[7] + 'g' : '', source: 'PACK', code: r[0], trust: 'label', servings: null
      };
      index.push({ hay: ' ' + words(r[1] + ' ' + (/^ayam$/i.test(r[2]) ? 'Ayam Brand' : r[2])).join(' '), food });
      byCode.set(r[0], food);
    }
  }
  // A search word must match the start of a word; three letters or more may also
  // match inside one ("berry" in "blueberry").
  const hit = (hay, w) => hay.includes(' ' + w) || (w.length > 3 && hay.includes(w));

  function near(a, b) {                       // at most one typo (or one swapped pair)
    if (a === b) return true;
    const la = a.length, lb = b.length;
    if (Math.abs(la - lb) > 1) return false;
    let i = 0; while (i < la && i < lb && a[i] === b[i]) i++;
    if (la === lb) return a.slice(i + 1) === b.slice(i + 1) || (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
    return la > lb ? a.slice(i + 1) === b.slice(i) : a.slice(i) === b.slice(i + 1);
  }
  function search(query, limit) {
    build();
    const want = words(query);
    if (!want.length) return [];
    let found = index.filter((e) => want.every((w) => hit(e.hay, w)));
    if (!found.length) {                      // nothing: allow one typo per word
      if (!vocab) { vocab = new Set(); index.forEach((e) => e.hay.split(' ').forEach((w) => { if (w.length > 3) vocab.add(w); })); }
      const options = want.map((w) => {
        if (w.length < 4 || index.some((e) => hit(e.hay, w))) return [w];
        return [...vocab].filter((v) => near(w, v)).slice(0, 12);
      });
      if (options.every((o) => o.length)) found = index.filter((e) => options.every((o) => o.some((w) => hit(e.hay, w))));
    }
    const main = want.join(' '), shown = new Map();
    return found.map((e, i) => {
      const name = words(e.food.name).join(' ');
      let s = e.food.source === 'LOCAL' ? 75 : 0;
      if (name === main) s += 120; else if (name.startsWith(main)) s += 70; else if (name.includes(main)) s += 40;
      want.forEach((w) => { if ((' ' + name).includes(' ' + w)) s += 14; });
      if (e.food.trust === 'verified') s += 12;
      return { food: e.food, s: s - Math.min(name.length, 60) / 10 - i / 10000 };
    }).sort((a, b) => b.s - a.s).filter((x) => {          // same product in another pack size
      const key = (x.food.name + '|' + x.food.brand).toLowerCase(), cals = shown.get(key) || [];
      if (cals.some((v) => Math.abs(v - x.food.cal100) <= Math.max(5, 0.05 * v))) return false;
      shown.set(key, cals.concat(x.food.cal100)); return true;
    }).slice(0, limit || 60).map((x) => ({ ...x.food }));
  }
  function barcode(code) {
    build();
    const food = byCode.get(cleanCode(code));
    return food ? { ...food } : null;
  }

  // The packaged list is large, so it loads after the page is up. A search or
  // scan made before then waits for it once.
  let loading = null;
  const WAIT = 2500;   // a weak connection must never leave a search or scan blank
  let limit = null;    // one wait per visit, shared by every search
  function ready() {
    limit = limit || new Promise((done) => setTimeout(() => done(false), WAIT));
    return Promise.race([full(), limit]);
  }
  function full() {
    if (root.DEVFIT_MY_FOODS) return Promise.resolve(true);
    if (!loading) loading = new Promise((done) => {
      const s = root.document.createElement('script');
      s.src = 'foods-my.js'; s.async = true;
      s.onload = () => { done(true); };
      s.onerror = () => { loading = null; done(false); };
      root.document.head.appendChild(s);
    });
    return loading;
  }
  function warm() { return full().then((ok) => { const go = () => build(); (root.requestIdleCallback || ((fn) => setTimeout(fn, 200)))(go); return ok; }); }

  // ── Reading a typed or dictated meal: "2 roti canai, 1 teh tarik" ──
  const NUMBERS = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, half: 0.5,
    satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, lapan: 8, sembilan: 9, sepuluh: 10, setengah: 0.5, '½': 0.5 };
  const UNITS = {
    piece: 'piece|pieces|pc|pcs|keping|biji|ketul', plate: 'plate|plates|pinggan', glass: 'glass|glasses|gelas',
    cup: 'cup|cups|cawan', bowl: 'bowl|bowls|mangkuk', stick: 'stick|sticks|cucuk', slice: 'slice|slices',
    pack: 'pack|packs|packet|packets|bungkus|sachet|sachets|paket', can: 'can|cans|tin', bottle: 'bottle|bottles|botol',
    spoon: 'tbsp|tablespoon|tablespoons|sudu', scoop: 'scoop|scoops', serving: 'serving|servings|hidangan|portion|portions'
  };
  const UNIT_OF = {};
  Object.keys(UNITS).forEach((u) => UNITS[u].split('|').forEach((w) => { UNIT_OF[w] = u; }));
  const GRAMS = /^(\d+(?:\.\d+)?)(g|gm|gram|grams|ml)$/;
  const count = (w) => {
    if (NUMBERS[w] !== undefined) return NUMBERS[w];
    const m = /^(\d+(?:\.\d+)?)x?$/.exec(w) || /^x(\d+)$/.exec(w);
    const n = m ? Number(m[1]) : 0;
    return n > 0 && n <= 30 ? n : null;                       // "100 plus" and "chicken 65" are names
  };
  const isAmount = (words, i) => {
    const w = words[i], next = words[i + 1];
    if (GRAMS.test(w)) return true;
    if (/^se(pinggan|gelas|cawan|mangkuk|keping|biji|bungkus)$/.test(w)) return true;
    if (next === undefined || /^(in|layer|up)$/.test(next) || words[i - 1] === 'in') return false;
    if (/^\d/.test(w) && /^(g|gm|gram|grams|ml)$/.test(next)) return true;
    return count(w) !== null;
  };
  function readPart(words) {
    const part = { qty: 1, grams: 0, unit: '', counted: false };
    let w = words.filter(Boolean);
    while (w.length && /^(and|dan|&|with)$/.test(w[w.length - 1])) w.pop();
    while (w.length && /^(and|dan|&)$/.test(w[0])) w.shift();
    const takeGrams = (i) => {
      const joined = GRAMS.exec(w[i] || '');
      if (joined) { part.grams = Number(joined[1]); w.splice(i, 1); return true; }
      if (/^\d+(\.\d+)?$/.test(w[i] || '') && /^(g|gm|gram|grams|ml)$/.test(w[i + 1] || '')) { part.grams = Number(w[i]); w.splice(i, 2); return true; }
      return false;
    };
    if (!takeGrams(0) && !takeGrams(w.length - 1) && !takeGrams(w.length - 2) && w.length > 1) {
      const se = /^se(pinggan|gelas|cawan|mangkuk|keping|biji|bungkus)$/.exec(w[0]);
      if (se) { part.unit = UNIT_OF[se[1]]; part.counted = true; w.shift(); }
      else if (count(w[0]) !== null && isAmount(w, 0)) { part.qty = count(w[0]); part.counted = true; w.shift(); }
      else if (/^(x\d+|\d+x?)$/.test(w[w.length - 1]) && count(w[w.length - 1]) !== null && w[w.length - 2] !== 'in') { part.qty = count(w.pop()); part.counted = true; }
    }
    if (part.counted && w[0] === 'a' && w.length > 1) w.shift();    // "half a plate"
    if (w.length > 1 && UNIT_OF[w[0]]) { part.unit = UNIT_OF[w.shift()]; if (w[0] === 'of') w.shift(); }
    part.term = w.join(' ');
    return part;
  }
  function parseMeal(text) {
    const out = [];
    String(text || '').toLowerCase().split(/[,;\n+](?![^(]*\))/).forEach((chunk) => {
      const words = chunk.trim().split(/\s+/).filter(Boolean);
      let from = 0;
      for (let i = 1; i < words.length; i++) {
        const named = words.slice(from, i).some((w) => !/^(and|dan|&|x)$/.test(w) && count(w) === null && !GRAMS.test(w) && !UNIT_OF[w]);
        if (named && isAmount(words, i)) { out.push(words.slice(from, i)); from = i; }
      }
      if (words.length) out.push(words.slice(from));
    });
    // "nasi lemak and teh tarik" is two foods; "nasi lemak and egg" may be one.
    return out.flatMap((words) => {
      const joined = words.join(' ');
      if (!/ (and|dan|&) /.test(joined) || search(readPart(words).term, 1).length) return [words];
      return joined.split(/ (?:and|dan|&) /).map((s) => s.split(' '));
    }).map(readPart).filter((p) => p.term);
  }
  const isMeal = (parts) => parts.length > 1 || (parts.length === 1 && (parts[0].counted || parts[0].grams > 0));

  // What one plain word usually means when someone logs a meal.
  const USUAL = {
    'nasi lemak': 'Nasi Lemak (sambal, ikan bilis, egg, peanut)', 'teh tarik': 'Teh Tarik (pulled tea, with milk & sugar)',
    teh: 'Teh (hot, with condensed milk)', kopi: 'Kopi (with condensed milk)', milo: 'Milo (hot, with powder + condensed milk)',
    'milo ais': 'Milo Ais (iced Milo)', 'teh ais': 'Teh Ais (iced milk tea)', 'teh o': 'Teh O (black tea with sugar)',
    'teh o ais': 'Teh O Ais (iced black tea + sugar)', 'kopi o': 'Kopi O (black coffee + sugar)', telur: 'Egg (whole, boiled / half-boiled)', egg: 'Egg (whole, boiled / half-boiled)',
    'nasi putih': 'Steamed White Rice (nasi putih, 1 bowl)', rice: 'Steamed White Rice (nasi putih, 1 bowl)',
    'white rice': 'Steamed White Rice (nasi putih, 1 bowl)', coke: 'Coca-Cola / Coke (regular)', 'roti canai': 'Roti Canai (plain)', 'roti telur': 'Roti Canai Telur (egg)',
    satay: 'Satay Ayam (per skewer)', 'ayam goreng': 'Ayam Goreng (Malay fried chicken)', 'mee goreng': 'Mee Goreng (fried yellow noodles)',
    'nasi ayam': 'Nasi Ayam (standard plate)', tosai: 'Thosai / Tosai (plain)', capati: 'Chapati', banana: 'Banana (pisang)', water: 'Water (plain)'
  };
  function usual(term) {
    const key = words(term).join(' ');
    const name = Object.keys(USUAL).find((k) => words(k).join(' ') === key);
    if (!name) return null;
    build();
    const found = index.find((e) => e.food.name === USUAL[name]);
    return found ? { ...found.food } : null;
  }

  // Grams for "2 plates" of this food, using its own serving sizes.
  function portionGrams(food, part) {
    if (part.grams > 0) return Math.min(5000, Math.round(part.grams));
    const list = Array.isArray(food.servings) && food.servings.length ? food.servings : [{ n: '1 serving', g: food.sq || 100 }];
    const named = part.unit && list.find((s) => new RegExp('\\b(' + UNITS[part.unit] + ')\\b', 'i').test(s.n));
    const pick = named || list.find((s) => s.g === food.sq) || list.find((s) => /^1 /.test(s.n)) || list[0];
    let one = pick.g;
    if (/^[\d.]+\s*(g|ml)\b/i.test(pick.n)) one = food.sq || pick.g;
    else {
      const lead = /^(\d+)\/(\d+)|^½|^(\d+(?:\.\d+)?)/.exec(pick.n);
      const n = !lead ? 1 : lead[1] ? lead[1] / lead[2] : lead[3] ? Number(lead[3]) : 0.5;
      one = pick.g / n;
    }
    return Math.max(1, Math.min(5000, Math.round(one * part.qty)));
  }

  // The built-in food a saved name means today, following names that were merged.
  function current(name, brand) {
    const all = root.DEVFIT_LOCAL_FOODS || [], n = (all.retired && all.retired[name]) || name;
    return all.find((f) => f.name === n && (n !== name || (f.brand || '') === (brand || ''))) || null;
  }

  root.DevFitFoodData = {
    current, parseMeal, isMeal, usual, portionGrams, quality, fromOpenFoodFacts, trustOf, trustNote, TRUST, words, search, barcode, cleanCode, ready, warm };
})(window);
