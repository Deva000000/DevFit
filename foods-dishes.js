/* DevFit: Malaysian dishes. Loads after foods-local.js and foods-bulk.js.
   OFFICIAL: per 100 g from the Malaysian Food Composition Database (MyFCD),
   Ministry of Health Malaysia. These replace older estimates and are the only
   built-in foods shown as "Verified".
   DISHES: recipe-based estimates. Calories are always worked out from the
   macros, so the two can never disagree. */
(function () {
  const F = window.DEVFIT_LOCAL_FOODS;
  if (!Array.isArray(F) || F.dishes) return;
  F.dishes = true;
  const at = (name) => F.findIndex((x) => x.name === name);
  const drop = (name) => { const i = at(name); if (i >= 0) F.splice(i, 1); };
  const portions = (list) => list.map(([n, g]) => ({ n, g }));
  function put(food) { const i = at(food.name); if (i >= 0) F[i] = { ...F[i], ...food }; else F.push(food); }

  // name, kcal, protein, carbs, fat, portions (first is the default), search words, older names it replaces
  const OFFICIAL = [
    ['Nasi Lemak (sambal, ikan bilis, egg, peanut)', 169, 4.2, 25.3, 5.7, [['1 plate', 230], ['1 small packet', 150]], 'nasi lemak bungkus biasa coconut rice breakfast'],
    ['Nasi Ayam (standard plate)', 121, 7, 20, 1.4, [['1 plate', 250]], 'chicken rice hainanese nasi ayam'],
    ['Mee Goreng (fried yellow noodles)', 165, 5.5, 23.9, 5.3, [['1 plate', 325], ['Half plate', 160]], 'mee goreng kosong biasa fried noodles'],
    ['Kuey Teow Goreng (fried flat noodles)', 189, 5.5, 21.3, 9.1, [['1 small plate', 170], ['1 plate', 300]], 'char kuey teow fried'],
    ['Bihun Goreng (fried vermicelli)', 173, 4.3, 23.9, 6.7, [['1 plate', 300], ['1 small plate', 170]], 'bihun goreng mee hoon fried'],
    ['Mee Kari (curry noodles)', 129, 2.9, 9, 9, [['1 bowl', 410]], 'mee kari curry mee laksa'],
    ['Mee Sup (noodle soup)', 68, 3.6, 7.5, 2.6, [['1 bowl', 450]], 'mee sup soup noodles'],
    ['Mee Bandung', 122, 4.5, 12.1, 6.2, [['1 bowl', 400]], 'mee bandung muar noodles'],
    ['Roti Canai (plain)', 317, 7, 47.9, 10.8, [['1 piece', 95], ['2 pieces', 190]], 'roti canai kosong prata paratha mamak breakfast', ['Roti Canai (plain / kosong)']],
    ['Roti Canai Telur (egg)', 264, 9.2, 34.2, 10, [['1 piece', 135]], 'roti telur egg prata mamak'],
    ['Putu Mayam', 189, 2.8, 38, 2.9, [['1 piece', 50], ['2 pieces', 100]], 'putu mayam idiyappam string hoppers'],
    ['Satay Ayam (per skewer)', 243, 18.9, 12.7, 12.9, [['1 stick', 15], ['5 sticks', 75], ['10 sticks', 150]], 'satay ayam chicken sate', ['Satay Chicken (5 sticks, no sauce)']],
    ['Beef Rendang', 253, 18.2, 7.8, 16.5, [['1 serving', 100], ['1 piece', 40]], 'rendang daging lembu beef', ['Beef Rendang (dry)']],
    ['Chicken Liver Rendang (rendang hati ayam)', 274, 28.8, 3.2, 16.2, [['1 serving', 80]], 'rendang hati ayam'],
    ['Ayam Goreng (Malay fried chicken)', 283, 22.4, 3.6, 19.9, [['1 piece', 100], ['1 small piece', 60]], 'ayam goreng fried chicken'],
    ['Mutton Curry (kari kambing)', 185, 15.5, 0.6, 13.4, [['1 serving', 150]], 'kari kambing mutton curry'],
    ['Popiah (fresh)', 184, 6.2, 24.6, 6.8, [['1 roll', 100]], 'popiah basah spring roll', ['Popiah (fresh spring roll)']],
    ['Popiah Goreng (fried)', 268, 3.5, 35.7, 12.3, [['1 small roll', 40], ['1 roll', 80]], 'popiah goreng fried spring roll'],
    ['Pisang Goreng (banana fritter)', 198, 2, 37.5, 4.4, [['1 piece', 60], ['3 pieces', 180]], 'pisang goreng banana fritter goreng pisang', ['Pisang Goreng (fried banana)']],
    ['Yau Car Kue / Cakoi', 417, 8, 46.9, 21.9, [['1 piece', 45]], 'yau char kway youtiao cakoi cakoe chinese cruller'],
    ['Kuih Kasturi', 246, 6.9, 38.2, 7.3, [['1 piece', 50]], 'kuih kasturi green bean fritter kacang hijau'],
    ['Kuih Sagu', 142, 0.3, 32.2, 1.3, [['1 piece', 45]], 'kuih sagu sago'],
    ['Bingka Ubi (cassava cake)', 221, 1.2, 44.5, 4.2, [['1 piece', 60]], 'kuih bingka ubi kayu bengkang'],
    ['Papadom / Papadum', 515, 16.8, 40.6, 31.7, [['1 piece', 8]], 'papadom papadam fried'],
    ['Durian (flesh)', 153, 2.7, 27.9, 3.4, [['1 seed', 40], ['3 seeds', 120], ['100g', 100]], 'durian musang king d24 fruit buah'],
    ['Tempoyak (fermented durian)', 113, 2.7, 19.6, 2.6, [['1 tablespoon', 15]], 'tempoyak durian'],
    ['Cempedak', 117, 2.5, 25.8, 0.4, [['1 seed with flesh', 25], ['100g', 100]], 'cempedak fruit buah'],
    ['Rambutan', 59, 0.7, 13.9, 0.1, [['5 fruits', 50], ['10 fruits', 100]], 'rambutan fruit buah']
  ];
  OFFICIAL.forEach(([name, cal, p, c, f, sv, tags, old]) => {
    (old || []).forEach(drop);
    put({ name, serving: sv[0][1], cal, p, c, f, servings: portions(sv), tags, v: 1 });
  });

  // name, protein, carbs, fat, portions, search words
  const DISHES = [
    // Roti and bread
    ['Roti Planta', 6, 43, 20, [['1 piece', 130]], 'roti planta margarine mamak'],
    ['Roti Sardin', 9.5, 31, 10, [['1 piece', 180]], 'roti sardin sardine mamak'],
    ['Roti Kirai / Roti Jala (plain)', 5, 28, 5, [['3 pieces', 100]], 'roti jala kirai lace pancake'],
    ['Roti John', 10, 23, 12, [['1 roll', 250], ['Half roll', 125]], 'roti john daging ayam telur ramadan'],
    ['Kaya Toast with Butter', 6.5, 48, 15, [['1 set (2 slices)', 80]], 'kaya toast roti bakar kaya butter kopitiam breakfast'],
    ['Naan Cheese', 11, 41, 12, [['1 piece', 150]], 'naan cheese keju mamak'],
    ['Masala Tosai', 4, 27, 5, [['1 piece', 180]], 'tosai masala potato'],
    ['Uttapam', 5, 27, 5, [['1 piece', 130]], 'uttapam oothappam onion indian'],
    ['Upma', 3.5, 20, 5, [['1 bowl', 200]], 'upma uppuma semolina indian breakfast'],
    ['Pongal (ven pongal)', 4, 19, 5.5, [['1 bowl', 200]], 'pongal rice lentil indian breakfast'],
    // Burgers, kebab
    ['Ramly Burger Special (chicken, egg)', 11.5, 17, 14, [['1 burger', 220]], 'ramly burger ayam special telur street'],
    ['Ramly Burger Special (beef, egg)', 11.5, 17, 15.5, [['1 burger', 220]], 'ramly burger daging special telur street'],
    ['Ramly Burger (chicken, no egg)', 10.5, 21, 12.5, [['1 burger', 170]], 'ramly burger ayam biasa street'],
    ['Kebab Wrap (chicken)', 11.5, 20, 9, [['1 wrap', 230]], 'kebab ayam roll doner'],
    ['Kebab Wrap (beef)', 11.5, 20, 11, [['1 wrap', 230]], 'kebab daging roll doner'],
    ['Chicken Shawarma', 12.5, 19, 9.5, [['1 wrap', 240]], 'shawarma ayam arab wrap'],
    // Rice
    ['Nasi Arab / Mandi (chicken)', 9.5, 21, 7, [['1 plate', 450], ['Half plate', 225]], 'nasi arab mandi ayam kabsah'],
    ['Nasi Arab / Mandi (lamb)', 9.5, 21, 9, [['1 plate', 450], ['Half plate', 225]], 'nasi arab mandi kambing kabsah'],
    ['Nasi Kuning with Side Dishes', 6.5, 24, 6.5, [['1 plate', 320]], 'nasi kuning sabah sarawak'],
    ['Nasi Tumpang', 5.5, 25, 5, [['1 packet', 250]], 'nasi tumpang kelantan'],
    ['Nasi Lemuni', 4.5, 26, 5.5, [['1 plate', 230]], 'nasi lemuni'],
    ['Nasi Ambeng', 8.5, 21, 8, [['1 person', 450]], 'nasi ambeng johor jawa'],
    ['Nasi Hujan Panas (rice only)', 3, 29, 4.5, [['1 plate', 200]], 'nasi hujan panas minyak kenduri'],
    ['Nasi Daging Utara', 7.5, 24, 6.5, [['1 plate', 350]], 'nasi daging utara kedah air asam'],
    ['Nasi Paprik Ayam', 7.5, 20, 5, [['1 plate', 420]], 'nasi paprik ayam thai rice'],
    ['Nasi Paprik Daging', 7.5, 20, 5.5, [['1 plate', 420]], 'nasi paprik daging beef thai rice'],
    ['Nasi Ayam Gepuk', 11, 22, 9.5, [['1 plate', 400]], 'ayam gepuk pak gembus sambal rice'],
    ['Nasi Ayam Buttermilk', 9.5, 21, 10, [['1 plate', 420]], 'buttermilk chicken rice nasi ayam'],
    ['Lei Cha (thunder tea rice)', 5, 16, 4.5, [['1 bowl', 450]], 'lei cha thunder tea rice hakka vegetarian'],
    // Noodles
    ['Mee Jawa', 4.5, 17, 4, [['1 plate', 420]], 'mee jawa java noodles'],
    ['Mee Celup', 4, 11, 2.5, [['1 bowl', 450]], 'mee celup kelantan soup noodles'],
    ['Kuey Teow Kungfu (wat tan hor)', 5, 15, 5, [['1 plate', 450]], 'kuey teow kungfu wat tan hor char hor fun egg gravy'],
    ['Kuey Teow Ladna', 5, 14, 4, [['1 plate', 450]], 'ladna lad na kuey teow thai gravy'],
    ['Yee Mee Soup', 4.5, 11, 4, [['1 bowl', 450]], 'yee mee claypot soup'],
    ['Lor Mee / Loh Mee', 4.5, 14, 3.5, [['1 bowl', 480]], 'lor mee loh mee thick gravy'],
    ['Laksa Johor', 6.5, 18, 6, [['1 plate', 400]], 'laksa johor spaghetti'],
    // Lauk
    ['Buttermilk Chicken (lauk only)', 15, 13, 17, [['1 serving', 150]], 'ayam buttermilk creamy'],
    ['Ayam Golek (roasted, with gravy)', 21, 5, 13, [['1/4 chicken', 200]], 'ayam golek ramadan roasted'],
    ['Daging Masak Kicap', 18, 7, 8, [['1 serving', 120]], 'daging masak kicap beef soy sauce'],
    ['Daging Salai Masak Lemak', 14, 4, 13, [['1 serving', 150]], 'daging salai masak lemak cili api negeri sembilan'],
    ['Ikan Kembung Goreng (fried mackerel)', 23, 1, 13, [['1 fish', 90]], 'ikan kembung goreng mackerel'],
    ['Ikan Selar Goreng (fried scad)', 24, 1, 11, [['1 fish', 70]], 'ikan selar goreng scad'],
    ['Ikan Tongkol / Aya (cooked)', 26, 0, 2, [['1 piece', 100]], 'ikan tongkol aya kayu tuna gulai singgang'],
    ['Ikan Singgang', 11, 1.5, 2, [['1 bowl', 250]], 'singgang ikan kelantan terengganu soup'],
    ['Sambal Petai with Prawns', 10, 10, 9, [['1 serving', 100]], 'sambal petai udang stink bean'],
    ['Telur Mata Kerbau (fried egg)', 13, 1, 15, [['1 egg', 50], ['2 eggs', 100]], 'telur mata kerbau fried egg goreng'],
    ['Telur Bungkus', 9, 6, 9, [['1 packet', 200]], 'telur bungkus pattaya egg omelette stuffed'],
    ['Oyster Omelette (oh chien)', 7.5, 12, 12, [['1 plate', 250]], 'oyster omelette oh chien telur tiram'],
    ['Lala Masak Halia / Sambal', 8, 4, 4, [['1 plate', 200]], 'lala clams siput sambal halia kam heong'],
    ['Serunding Daging (beef floss)', 32, 32, 16, [['2 tablespoons', 20]], 'serunding daging beef floss raya'],
    ['Serunding Ayam (chicken floss)', 32, 33, 15, [['2 tablespoons', 20]], 'serunding ayam chicken floss raya'],
    ['Acar (pickled vegetables)', 1.5, 12, 5, [['1 serving', 60]], 'acar rampai jelatah pickled'],
    ['Pajeri Nenas / Terung', 1.5, 17, 6, [['1 serving', 100]], 'pajeri nenas terung pineapple eggplant'],
    ['Dalca', 3.5, 9, 3.5, [['1 bowl', 150]], 'dalca dhal vegetables kenduri'],
    ['Sambar', 2.5, 8, 2, [['1 bowl', 150]], 'sambar dhal indian vegetables'],
    ['Mutton Varuval', 20, 5, 14, [['1 serving', 120]], 'mutton varuval peratal kambing dry curry indian'],
    ['Chicken 65', 20, 10, 14, [['1 serving', 150]], 'chicken 65 indian fried spicy'],
    ['Chicken Tikka', 22, 4, 6, [['1 serving', 150]], 'chicken tikka tandoori indian'],
    ['Siew Yuk (roast pork belly)', 20, 1, 33, [['1 serving', 100]], 'siew yuk sio bak roast pork belly crispy'],
    ['Lor Bak (five-spice pork roll)', 13, 13, 17, [['1 roll', 80]], 'lor bak loh bak ngoh hiang five spice'],
    ['Budu', 11, 13, 0.8, [['1 tablespoon', 15]], 'budu fish sauce fermented anchovy kelantan'],
    // Soup
    ['Sup Ekor (oxtail soup)', 9, 3, 7, [['1 bowl', 350]], 'sup ekor oxtail soup'],
    ['Sup Kambing (mutton soup)', 8, 2.5, 6, [['1 bowl', 350]], 'sup kambing mutton soup'],
    ['Sup Gearbox', 9, 2.5, 9, [['1 bowl', 450]], 'sup gearbox tulang lembu beef bone marrow'],
    // Sabah and Sarawak
    ['Hinava (Sabah raw fish salad)', 16, 4, 2, [['1 serving', 100]], 'hinava sabah kadazan raw fish mackerel lime'],
    ['Ambuyat (sago starch)', 0.2, 21, 0, [['1 serving', 250]], 'ambuyat linut sago sabah brunei'],
    ['Manok Pansoh (bamboo chicken)', 17, 1.5, 7, [['1 serving', 200]], 'manok pansoh ayam pansuh bamboo sarawak iban'],
    ['Tuhau (pickled wild ginger)', 1, 6, 4, [['1 tablespoon', 20]], 'tuhau serunding sabah kadazan ginger'],
    ['Bosou (fermented fish)', 11, 12, 2, [['1 serving', 60]], 'bosou sabah fermented fish tonsom'],
    ['Midin Belacan (stir-fried fern)', 3, 5, 6, [['1 plate', 150]], 'midin belacan paku fern sarawak sayur'],
    // Kuih and snacks
    ['Cucur Bawang / Cucur Udang (plain)', 5, 33, 12, [['1 piece', 40], ['3 pieces', 120]], 'cucur bawang jemput fritter'],
    ['Keledek / Ubi Goreng', 1.8, 36, 9, [['1 piece', 40], ['3 pieces', 120]], 'keledek goreng ubi sweet potato fritter'],
    ['Cempedak Goreng', 2.8, 36, 10, [['1 piece', 35], ['3 pieces', 105]], 'cempedak goreng fritter'],
    ['Kuih Ketayap / Kuih Dadar', 3.5, 34, 9, [['1 piece', 60]], 'kuih ketayap dadar gulung coconut crepe'],
    ['Kuih Cara Berlauk', 6, 26, 7, [['1 piece', 25], ['4 pieces', 100]], 'kuih cara berlauk manis'],
    ['Kuih Kaswi / Kosui', 1.5, 38, 4, [['1 piece', 40]], 'kuih kaswi kosui gula melaka'],
    ['Kuih Lopes', 2.5, 38, 5, [['1 piece', 60]], 'kuih lopes pulut gula melaka'],
    ['Kuih Koci', 3, 39, 7, [['1 piece', 50]], 'kuih koci pulut coconut'],
    ['Lepat Pisang', 1.8, 38, 4, [['1 piece', 70]], 'lepat pisang banana steamed'],
    ['Tepung Pelita', 1.8, 20, 8, [['1 piece', 60]], 'tepung pelita kuih coconut'],
    ['Akok', 6, 39, 9, [['1 piece', 35]], 'akok kelantan kuih egg'],
    ['Kuih Bakar / Kemboja', 5, 32, 9, [['1 piece', 60]], 'kuih bakar kemboja berlauk pandan'],
    ['Kuih Keria', 3, 52, 9, [['1 piece', 45]], 'kuih keria gelang keledek sweet potato doughnut'],
    ['Putu Piring', 3, 44, 5, [['1 piece', 45]], 'putu piring gula melaka'],
    ['Putu Bambu', 3, 42, 6, [['1 piece', 50]], 'putu bambu bamboo coconut'],
    ['Puteri Ayu', 5, 38, 9, [['1 piece', 35]], 'puteri ayu kuih pandan coconut'],
    ['Apam Gula Hangus / Apam', 3.5, 45, 3, [['1 piece', 45]], 'apam gula hangus beras steamed'],
    ['Pulut Inti', 3, 37, 6, [['1 piece', 70]], 'pulut inti kelapa coconut'],
    ['Pulut Mangga (mango sticky rice)', 2.5, 30, 5, [['1 plate', 250]], 'pulut mangga mango sticky rice thai'],
    ['Satar', 13, 8, 5, [['1 stick', 30], ['5 sticks', 150]], 'satar terengganu fish grilled banana leaf'],
    ['Tauhu Sumbat', 8, 8, 9, [['1 piece', 80]], 'tauhu sumbat stuffed tofu peanut sauce'],
    ['Tauhu Bakar', 8.5, 8, 7, [['1 piece', 110]], 'tauhu bakar grilled tofu'],
    ['Tauhu Begedil', 8, 9, 11, [['1 piece', 45], ['4 pieces', 180]], 'tauhu begedil bergedil'],
    ['Rempeyek', 14, 45, 34, [['1 piece', 12]], 'rempeyek peyek peanut cracker raya'],
    ['Mooncake (lotus paste)', 7, 55, 19, [['1/4 piece', 45], ['1 piece', 180]], 'mooncake kuih bulan lotus'],
    ['Gulab Jamun', 5, 48, 12, [['1 piece', 40]], 'gulab jamun indian sweet deepavali'],
    ['Ladoo', 8, 55, 21, [['1 piece', 40]], 'ladoo laddu indian sweet deepavali'],
    ['Jalebi', 3.5, 65, 13, [['1 piece', 35]], 'jalebi jilebi indian sweet deepavali'],
    ['Oden (assorted)', 7, 8, 3, [['1 cup', 200], ['1 piece', 40]], 'oden family mart fishcake'],
    ['Bingsu', 3, 26, 3.5, [['1 bowl', 400], ['Half bowl', 200]], 'bingsu korean shaved ice dessert'],
    ['Leng Chee Kang', 0.8, 11, 0.2, [['1 bowl', 300]], 'leng chee kang lin chi kang longan dessert'],
    // Drinks
    ['Susu Kambing (goat milk)', 3.6, 4.5, 4.1, [['1 glass', 250]], 'susu kambing goat milk'],
    ['Teh Ais (iced milk tea)', 1.4, 12, 1.5, [['1 glass', 300]], 'teh ais iced milk tea mamak'],
    ['Coca-Cola / Coke (regular)', 0, 10.6, 0, [['1 can', 320], ['1 glass', 250]], 'coke coca cola soft drink gas'],
    ['Air Asam Boi', 0.1, 9, 0, [['1 glass', 300]], 'air asam boi limau sour plum'],
    ['Soya Cincau', 1.8, 8.5, 1, [['1 glass', 300]], 'soya cincau michael jackson grass jelly soybean'],
    ['Teh C Peng', 1.2, 8.5, 1.2, [['1 glass', 350]], 'teh c peng ais evaporated milk iced'],
    ['Teh C Peng Special (three layer)', 1.2, 11.5, 1.3, [['1 glass', 400]], 'three layer tea teh c special sarawak gula apong'],
    ['Teh Halia', 1.6, 11, 1.6, [['1 glass', 250]], 'teh halia ginger milk tea mamak'],
    ['Neslo Ais', 1.8, 11, 1.3, [['1 glass', 350]], 'neslo nescafe milo ais iced mamak'],
    ['Iced Latte (ZUS, Oriental Kopi and similar)', 2.6, 4, 2.6, [['1 regular', 400]], 'zus coffee latte iced oriental kopi richiamo gigi'],
    ['Iced Spanish Latte (ZUS and similar)', 2.6, 9, 3, [['1 regular', 400]], 'zus coffee spanish latte iced condensed milk gigi'],
    ['Milk Tea without Pearls (Chagee, Mixue and similar)', 1.3, 6.5, 2, [['1 regular', 470]], 'chagee mixue milk tea jasmine boya'],
    ['Soft Serve Cone (Mixue and similar)', 3.5, 26, 5, [['1 cone', 130]], 'mixue ice cream soft serve cone aiskrim'],
    // Fruit
    ['Mata Kucing / Longan', 1.3, 15, 0.1, [['10 fruits', 40]], 'mata kucing longan fruit buah'],
    ['Pulasan', 0.8, 13, 0.6, [['5 fruits', 60]], 'pulasan fruit buah'],
    ['Jering', 4, 31, 0.2, [['5 pieces', 50]], 'jering jengkol ulam']
  ];
  DISHES.forEach(([name, p, c, f, sv, tags]) => {
    if (at(name) >= 0) return;
    F.push({ name, serving: sv[0][1], cal: Math.round(4 * p + 4 * c + 9 * f), p, c, f, servings: portions(sv), tags });
  });
  // One food, one entry. These repeated another entry with different numbers; the
  // old name still leads to the one that was kept, so saved foods stay correct.
  const KEEP = {
    'Red Snapper / Ikan Merah (steamed)': ['Red Snapper / Ikan Merah (steamed/grilled)'],
    'Vermicelli / Bihun (cooked)': ['Bee Hoon / Rice Stick (cooked)'],
    'Teh Tarik (pulled tea, with milk & sugar)': ['Teh Tarik (with condensed milk)'],
    'Teh Tarik Kurang Manis (less sweet)': ['Teh Tarik (less sweet, kurang manis)'],
    'Kopi (with condensed milk)': ['Kopi (coffee with condensed milk)'],
    'Kopi O (black coffee + sugar)': ['Kopi O (black coffee with sugar)', 'Kopi O (black coffee)'],
    'Milo (powder)': ['Milo (tin powder, per serving)'],
    'Nasi Lemak (full set with egg & sambal)': ['Nasi Lemak (full set)'],
    'Nasi Padang (rice + 3 Malay dishes)': ['Nasi Padang (full plate)', 'Nasi Padang (mixed rice plate)'],
    'Ketupat / Nasi Impit': ['Ketupat (rice dumpling)'],
    'Lemang (glutinous rice in bamboo)': ['Lemang (bamboo glutinous rice)'],
    'Hokkien Mee (KL style)': ['Hokkien Mee (KL dark)', 'Hokkien Mee (KL-style, fried dark)'],
    'Wantan Mee (dry)': ['Wantan Mee / Wonton Noodles (dry)', 'Wonton Mee (dry)'],
    'Wantan Mee (soup)': ['Wonton Mee (soup)'],
    'Mee Rebus (Johor-style)': ['Mee Rebus'],
    'Bihun Sup / Rice Vermicelli Soup': ['Bihun Soup'],
    'Bak Kut Teh (pork ribs tea)': ['Bak Kut Teh (pork rib herbal soup)'],
    'Har Gow / Prawn Dumpling (3 pcs)': ['Har Gow (shrimp dumpling, 3 pcs)'],
    'Siu Mai (pork & shrimp, 3 pcs)': ['Siu Mai / Shumai (3 pcs)'],
    'Char Siu Bao (steamed BBQ pork bun)': ['Char Siu Pao / BBQ Pork Bun (steamed)'],
    'Char Siu Bao (baked, cocktail bun)': ['Char Siu Pao (baked)'],
    'Congee / Bubur (plain)': ['Congee / Bubur Nasi (plain)'],
    'Thosai / Tosai (plain)': ['Tosai / Dosa (plain)'],
    'Idli (steamed rice cake)': ['Idli (steam)'],
    'Chapati': ['Chapati (plain)'],
    'Banana Leaf Rice (full meal)': ['Banana Leaf Rice (full set)'],
    'Mutton Briyani': ['Briyani Lamb / Mutton', 'Nasi Briyani Kambing'],
    'Tandoori Chicken': ['Tandoori Chicken (half)'],
    'Beef Rendang': ['Beef Rendang (Negeri Sembilan)'],
    'Otak-otak (spiced fish cake in leaf)': ['Otak-Otak (grilled fish cake)', 'Otak-Otak Muar (grilled)'],
    'Keropok Lekor (fish cracker, Terengganu)': ['Keropok Lekor (terengganu)'],
    'Karipap Goreng (fried)': ['Curry Puff / Epok-epok'],
    'Epok-Epok / Karipap (curry puff, baked)': ['Karipap / Curry Puff (baked)'],
    'Apam Balik (thick peanut pancake)': ['Apam Balik (peanut)'],
    'Kuih Ondeh-Ondeh': ['Ondeh-ondeh (pandan rice ball)', 'Ondeh Ondeh (glutinous rice ball)', 'Onde-Onde / Buah Melaka'],
    'Kuih Seri Muka (pandan custard)': ['Kuih Seri Muka (glutinous base, pandan top)'],
    'Indomie Mi Goreng (cooked)': ['Indomie Goreng (dry, cooked)'],
    "Yeo's Chrysanthemum Tea": ["Yeo's Chrysanthemum Tea (300ml)"],
    'Dutch Lady Chocolate Milk (200ml)': ['Dutch Lady Chocolate Milk'],
    'Lor Mee / Loh Mee': ['Lor Mee (braised noodle)'],
    'Greek Yogurt (plain)': ['Greek Yogurt (non-fat)'],
    'Cendol (with gula melaka)': ['Cendol', 'Chendol Ais'],
    'Ais Kacang / ABC': ['ABC / Ais Batu Campur']
  };
  F.retired = {};
  Object.keys(KEEP).forEach((name) => {
    const kept = F[at(name)]; if (!kept) return;
    KEEP[name].forEach((old) => {
      const i = at(old); if (i < 0) return;
      kept.tags = [kept.tags, F[i].tags, old.replace(/[()/,]/g, ' ')].join(' ');   // the old words still find it
      F.retired[old] = name; F.splice(i, 1);
    });
  });
  // Chicken rice and tandoori were far from the official plate and from plain skinless chicken.
  const FIX = { 'Nasi Ayam / Chicken Rice (Hainanese)': [8, 20, 5.3], 'Nasi Ayam (roasted)': [8.5, 20, 6.3], 'Tandoori Chicken': [26, 3, 6.5] };
  Object.keys(FIX).forEach((n) => { const f = F[at(n)], [p, c, x] = FIX[n]; if (f) Object.assign(f, { p, c, f: x, cal: Math.round(4 * p + 4 * c + 9 * x) }); });

  // Say "1 plate" or "1 bowl" where an entry only gave grams. The grams do not change.
  const PORTION = [
    [/red bull|100 plus|f&n orange/i, () => '1 can'],
    [/yakult|vitagen/i, () => '1 bottle'],
    [/3 tsp in milk/i, () => '1 glass'],
    [/1\/2 cup/i, () => '1/2 cup'],
    [/pan mee \(dry\)|dry pan mee|chee cheong fun/i, () => '1 plate'],
    [/jjigae/i, () => '1 bowl'],
    [/\((?:[^)]*\b)?(\d+ (?:tbsp|tsp|pcs?|slices?|sachet|bar|pack|scoop|eggs|cup|skewers?))\b/i, (m) => m[1]],
    [/\bper (slice|pc|skewer|square)\b/i, (m) => '1 ' + (m[1] === 'pc' ? 'piece' : m[1])],
    [/mcnuggets (\d+)pc/i, (m) => m[1] + ' pieces'],
    [/\b\d+ ?ml\b/i, () => '1 pack'],
    [/\b(raw|dry|dried|fresh|powder|paste|shredded)\b(?!.*\b(juice|coconut water)\b)/i, () => ''],
    [/\b(soup|sup|soto|laksa|ramen|udon soup|congee|bubur|burbur|th'ng|tong sui|pengat|cendol|chendol|jjigae|bakso|curry noodles|ramyeon|ramyun|mee rebus|mee siam|mee udang|prawn noodle|kway chap|bak kut teh|tom kha|acai|oats?|oatmeal|granola|lor mee|taufu fa|rice bowl|ais batu|abc sirap|katsu don|unagi don|gyudon|bibimbap)\b/i, () => '1 bowl'],
    [/\b(teh|kopi|milo|horlicks|nestlo|bandung|air|limau ais|lemon tea|cham|cincau ais|juice|coffee|latte|frappuccino|milk tea|bubble tea|boba|shake|smoothie|sirap|cordial|soya bean drink|rootbeer|squeeze|passionfruit|brown sugar)\b/i, (m, f) => f.serving >= 190 ? (/tealive|chatime|gong cha|koi|xing fu|tiger sugar|boost|starbucks|pearls|boba|bubble/i.test(f.name + f.brand) ? '1 cup' : '1 glass') : null],
    [/\b(burger|mcmuffin|sandwich|whopper|royale|filet-o-fish|mcdeluxe|zinger|subway|quarter pounder)\b/i, (m, f) => f.serving > 90 ? '1 whole' : null],
    [/\b(nasi|rice|mee|mi|kuey teow|kway teow|bee hoon|bihun|pasta|carbonara|lasagne|pad thai|hor fun|cheong fun|noodle|yaki udon|udon stir fry|spaghetti|penne|briyani|rojak|pasembur|gado|salad|breakfast|lontong|pecel|yong tau foo|tteokbokki|hotcakes|pancake stack|okonomiyaki|mee kolok|laksam)\b/i, (m, f) => f.serving >= 150 ? '1 plate' : null],
    [/\b(roti|tosai|thosai|idli|chapati|paratha|murtabak|kuih|dodol|wajik|apam|lemang|pulut panggang|pisang goreng|cekodok|epok|karipap|begedil|cucur|vadai|drumstick|wing|waffle|corn dog|egg pudding|protein bar|quest|grenade|layered protein|apple pie|hash brown|cone|sundae|coney|crepe|onde|puteri)\b/i, (m, f) => f.serving <= 200 ? '1 piece' : null],
    [/./, (m, f) => f.serving === 100 ? '' : '1 serving']
  ];
  F.forEach((f) => {
    const list = f.servings || [], sv = f.serving;
    if (!sv || !list.every((s) => /^\d+\s*g$/.test(s.n))) return;
    let n = null; for (const [re, name] of PORTION) { const m = re.exec(f.name); if (m && (n = name(m, f)) !== null) break; }
    f.servings = [{ n: n || (sv === 100 ? '100g' : sv + 'g'), g: sv }, ...(sv === 100 && !n ? [] : [{ n: '100g', g: 100 }])];
  });

  // Malay names for foods already listed in English.
  const MALAY = { Mangosteen: 'manggis', Pineapple: 'nenas nanas', 'Dragon Fruit': 'buah naga', Snail: 'siput' };
  Object.keys(MALAY).forEach((k) => F.forEach((x) => { if (x.name.startsWith(k)) x.tags = (x.tags || '') + ' ' + MALAY[k]; }));
})();
