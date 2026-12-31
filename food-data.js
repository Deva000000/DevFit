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
  function ready() {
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
  function warm() { return ready().then((ok) => { const go = () => build(); (root.requestIdleCallback || ((fn) => setTimeout(fn, 200)))(go); return ok; }); }

  root.DevFitFoodData = { quality, fromOpenFoodFacts, trustOf, trustNote, TRUST, words, search, barcode, cleanCode, ready, warm };
})(window);
