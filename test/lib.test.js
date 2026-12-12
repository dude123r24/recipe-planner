'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const R = require('../public/lib.js');

const seed = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'seed', 'recipes.json'), 'utf8'));
const byId = (id) => seed.find((r) => r.id === id);

test('fmtNum renders friendly fractions', () => {
  assert.equal(R.fmtNum(0.5), '½');
  assert.equal(R.fmtNum(1.5), '1½');
  assert.equal(R.fmtNum(0.25), '¼');
  assert.equal(R.fmtNum(2), '2');
  assert.equal(R.fmtNum(2.9999), '3');
  assert.equal(R.fmtNum(1 / 3), '⅓');
  assert.equal(R.fmtNum(25), '25');
});

test('fmtAmount converts units sensibly', () => {
  assert.equal(R.fmtAmount(400, 'g'), '400 g');
  assert.equal(R.fmtAmount(1500, 'g'), '1.5 kg');
  assert.equal(R.fmtAmount(1000, 'ml'), '1 l');
  assert.equal(R.fmtAmount(1.5, 'tsp'), '1½ tsp');
  assert.equal(R.fmtAmount(3, 'tbsp'), '3 tbsp');
  assert.equal(R.fmtAmount(0.5, 'tbsp'), '1½ tsp');
  assert.equal(R.fmtAmount(2, 'handful'), '2 handfuls');
  assert.equal(R.fmtAmount(1, 'pinch'), '1 pinch');
  assert.equal(R.fmtAmount(4, ''), '4');
});

test('fmtSpoons mixes tbsp and tsp', () => {
  assert.equal(R.fmtSpoons(4), '1 tbsp 1 tsp');
  assert.equal(R.fmtSpoons(3), '1 tbsp');
  assert.equal(R.fmtSpoons(2.9999), '1 tbsp');
  assert.equal(R.fmtSpoons(6), '2 tbsp');
});

test('timing helpers', () => {
  assert.equal(R.fmtDuration(45), '45 sec');
  assert.equal(R.fmtDuration(1200), '20 min');
  assert.equal(R.fmtDuration(3900), '1 h 5 min');
  assert.equal(R.fmtClock(65), '01:05');
  assert.equal(R.fmtClock(3725), '1:02:05');
  assert.equal(R.fmtClock(0), '00:00');
  assert.equal(R.fmtClock(0.2), '00:01'); // rounds up so we never show 00:00 while still running
});

test('step tokens are replaced with scaled quantities', () => {
  const r = byId('paneer-makhani');
  const txt = R.stepPlainText(r.steps[0].text, r.ingredients, 2);
  assert.match(txt, /800 g paneer/);
  assert.match(txt, /6 tbsp greek yoghurt/);
  assert.match(txt, /2 tsp kashmiri chilli powder/);
  const parts = R.stepParts('Add {i1} and {i99} now', r.ingredients, 1);
  assert.deepEqual(parts.map((p) => p.type), ['text', 'ing', 'text', 'text']); // unknown token is dropped
  assert.equal(R.stepPlainText('Add {i1} and {i99} now', r.ingredients, 1), 'Add 400 g paneer and now');
});

test('shopping list merges the same ingredient across recipes and units', () => {
  const list = R.buildShoppingList(
    [{ recipeId: 'paneer-makhani', servings: 4 }, { recipeId: 'kadai-paneer', servings: 4 }],
    seed
  );
  const get = (n) => list.find((i) => i.name === n);
  assert.equal(get('paneer').qty, '800 g');
  assert.equal(get('tomatoes').qty, '1.2 kg');
  assert.equal(get('butter').qty, '40 g'); // 25 + 15 from two lines in one recipe
  assert.equal(get('oil').qty, '3 tbsp'); // 1 + 2 tbsp
  assert.equal(get('garlic cloves').qty, '8');
  assert.equal(get('fresh ginger').qty, '2 tbsp');
  assert.equal(get('salt').qty, '2¾ tsp'); // 1.5 + 1.25 tsp
  assert.ok(!get('water'), 'water is not on the shopping list');
  assert.deepEqual(get('paneer').recipes.sort(), [byId('kadai-paneer').title, byId('paneer-makhani').title].sort());
});

test('shopping list scales by planned servings and rounds counts up', () => {
  const list = R.buildShoppingList([{ recipeId: 'mexican-red-rice', servings: 2 }], seed);
  const rice = list.find((i) => i.name === 'long-grain rice');
  assert.equal(rice.qty, '150 g');
  const onion = list.find((i) => i.name === 'onions');
  assert.equal(onion.qty, '1'); // 0.25 onion rounds up to 1
});

test('shopping list: same recipe planned twice doubles the quantities', () => {
  const list = R.buildShoppingList(
    [{ recipeId: 'paella-de-verduras', servings: 4 }, { recipeId: 'paella-de-verduras', servings: 4 }],
    seed
  );
  assert.equal(list.find((i) => i.name === 'bomba rice').qty, '600 g');
  assert.equal(list.find((i) => i.name === 'vegetable stock').qty, '2 l');
});

test('every ingredient in every seed recipe lands in a real aisle', () => {
  const list = R.buildShoppingList(seed.map((r) => ({ recipeId: r.id, servings: r.servings })), seed);
  const other = list.filter((i) => i.aisle === 'Other').map((i) => i.name);
  assert.deepEqual(other, []);
  assert.equal(R.aisleFor('paneer'), 'Dairy & chilled');
  assert.equal(R.aisleFor('coconut milk'), 'Tins, jars & sauces');
  assert.equal(R.aisleFor('garlic cloves'), 'Fresh produce');
  assert.equal(R.aisleFor('cumin seeds'), 'Herbs & spices');
  assert.equal(R.aisleFor('frozen peas'), 'Frozen');
});

test('all seed recipes are vegetarian: no meat, fish or egg ingredients', () => {
  const banned = /\b(chicken|beef|pork|lamb|bacon|ham|chorizo|sausage|fish|prawn|shrimp|anchov|salmon|tuna|squid|egg|eggs|mince|turkey|duck)\b/i;
  for (const r of seed) {
    for (const i of r.ingredients) assert.ok(!banned.test(i.name), r.title + ': ' + i.name);
  }
});

test('every {token} in a step refers to an ingredient of that recipe', () => {
  for (const r of seed) {
    const ids = new Set(r.ingredients.map((i) => i.id));
    for (const s of r.steps) {
      for (const m of s.text.matchAll(/\{(i\d+)\}/g)) assert.ok(ids.has(m[1]), r.title + ' step "' + s.title + '" uses unknown ' + m[1]);
    }
  }
});

test('WhatsApp text for a recipe and a shopping list', () => {
  const r = byId('mexican-red-rice');
  const t = R.recipeToText(r, 4);
  assert.match(t, /^\*MEXICAN RED RICE \(ARROZ ROJO\)\* /);
  assert.match(t, /- 300 g long-grain rice \(white\)/);
  assert.match(t, /\n1\. \*Rinse the rice\*: Rinse 300 g long-grain rice/);
  const list = R.buildShoppingList([{ recipeId: r.id, servings: 4 }], seed);
  const s = R.shoppingToText(list, {}, { recipeTitles: [r.title] });
  assert.match(s, /^\*Shopping list\* 🛒/);
  assert.match(s, /\*Rice, grains & dry goods\*/);
});

test('parseIngredientLine reads amount, unit, name and note', () => {
  const p = R.parseIngredientLine;
  assert.deepEqual(p('1½ cups plain flour, sifted'), { name: 'plain flour', amount: 1.5, unit: 'cup', prep: 'sifted' });
  assert.deepEqual(p('2 tbsp olive oil'), { name: 'olive oil', amount: 2, unit: 'tbsp', prep: '' });
  assert.deepEqual(p('400g chopped tomatoes'), { name: 'chopped tomatoes', amount: 400, unit: 'g', prep: '' });
  assert.deepEqual(p('1/2 tsp ground cumin'), { name: 'ground cumin', amount: 0.5, unit: 'tsp', prep: '' });
  assert.deepEqual(p('Salt and pepper, to taste'), { name: 'Salt and pepper', amount: 0, unit: '', prep: 'to taste' });
  assert.deepEqual(p('3 cloves garlic (minced)'), { name: 'cloves garlic', amount: 3, unit: '', prep: '(minced)' });
  assert.equal(p('1 lb chicken thighs').amount, 454);
  assert.equal(p('1 lb chicken thighs').unit, 'g');
  assert.equal(p('2-3 green chillies').amount, 2);
});

test('detectTimerSeconds finds the first cooking time', () => {
  assert.equal(R.detectTimerSeconds('Simmer for 10-15 minutes.'), 900);
  assert.equal(R.detectTimerSeconds('Bake 1 hour 30 minutes'), 5400);
  assert.equal(R.detectTimerSeconds('Stir well.'), 0);
});

test('parseServings handles schema.org recipeYield shapes', () => {
  assert.equal(R.parseServings('Serves 4-6'), 4);
  assert.equal(R.parseServings(['8', '8 servings']), 8);
  assert.equal(R.parseServings(null), 4);
});

test('importer reads schema.org JSON-LD recipes', () => {
  const I = require('../importer.js');
  const html = '<html><head><meta property="og:image" content="/og.jpg"><script type="application/ld+json">' + JSON.stringify({
    '@context': 'https://schema.org',
    '@graph': [{ '@type': 'WebPage' }, {
      '@type': ['Recipe'], name: 'Chana &amp; Rice', recipeYield: ['4', '4 servings'], image: [{ url: 'http://cdn.example.com/dish.jpg' }],
      recipeIngredient: ['1 cup rice', '2 tbsp ghee'],
      recipeInstructions: [{ '@type': 'HowToSection', name: 'Rice', itemListElement: [{ '@type': 'HowToStep', text: 'Rinse the rice.' }, { '@type': 'HowToStep', text: 'Cook for 12 minutes.' }] }],
    }],
  }) + '</script></head></html>';
  const raw = I.extractStructured(html, 'https://site.example.com/r/1');
  const r = I.normalize(raw, 'https://site.example.com/r/1');
  assert.equal(r.title, 'Chana & Rice');
  assert.equal(r.servings, 4);
  assert.equal(r.image, 'https://cdn.example.com/dish.jpg');
  assert.deepEqual(r.ingredients.map((i) => [i.amount, i.unit, i.name]), [[1, 'cup', 'rice'], [2, 'tbsp', 'ghee']]);
  assert.equal(r.steps.length, 2);
  assert.equal(r.steps[0].title, 'Rice');
  assert.equal(r.steps[1].timerSeconds, 720);
  assert.equal(I.extractStructured('<html>no data</html>', 'https://x.example'), null);
});

test('importer blocks private and special addresses', () => {
  const I = require('../importer.js');
  for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) assert.equal(I.isPublicIp(ip), false, ip);
  for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700::1111']) assert.equal(I.isPublicIp(ip), true, ip);
});

test('allergensFor finds the common allergens and avoids look-alikes', () => {
  const ids = (names) => R.allergensFor({ ingredients: names.map((name) => ({ name })) }).map((a) => a.id + (a.maybe ? '?' : ''));
  assert.deepEqual(ids(['paneer', 'cashew nuts', 'dried spaghetti']), ['gluten', 'milk', 'nuts']);
  assert.deepEqual(ids(['coconut milk', 'peanut butter', 'butter beans', 'nutmeg', 'cornflour', 'oyster mushrooms', 'rice noodles']), ['peanuts']);
  assert.deepEqual(ids(['eggs', 'egg-free mayonnaise']), ['eggs', 'soya?']);
  assert.deepEqual(ids(['vegetable stock']), ['celery?']);
  assert.deepEqual(ids(['light soy sauce', 'sesame oil', 'dry white wine']), ['gluten', 'soya', 'sesame', 'sulphites']);
  assert.deepEqual(ids(['fish sauce', 'prawns', 'mussels']), ['crustaceans', 'fish', 'molluscs']);
});

test('jainVersion swaps onion, garlic, roots and mushrooms, and refuses meat or egg', () => {
  const r = { ingredients: [
    { id: 'i1', name: 'onions', amount: 2, unit: '' }, { id: 'i2', name: 'garlic cloves', amount: 3, unit: '' },
    { id: 'i3', name: 'fresh ginger', amount: 1, unit: 'tbsp' }, { id: 'i4', name: 'potato', amount: 1, unit: '' },
    { id: 'i5', name: 'spring onions', amount: 4, unit: '' }, { id: 'i6', name: 'paneer', amount: 200, unit: 'g' },
    { id: 'i7', name: 'chestnut mushrooms', amount: 200, unit: 'g' }, { id: 'i8', name: 'vegetable stock', amount: 500, unit: 'ml' }] };
  const j = R.jainVersion(r);
  assert.equal(j.ok, true);
  const by = Object.fromEntries(j.recipe.ingredients.map((i) => [i.id, i]));
  assert.equal(by.i1.name, 'cabbage'); assert.equal(by.i1.amount, 160); assert.equal(by.i1.unit, 'g');
  assert.equal(by.i2.unit, 'pinch');
  assert.equal(by.i3.amount, 0.5); assert.equal(by.i3.unit, 'tsp');
  assert.match(by.i4.name, /raw banana/);
  assert.equal(by.i5.name, 'coriander stems');
  assert.equal(by.i6.name, 'paneer');
  assert.equal(by.i7.name, 'courgette'); assert.equal(by.i7.amount, 200);
  assert.equal(by.i8.name, 'vegetable stock');
  assert.equal(j.swaps.length, 6);
  assert.equal(r.ingredients[0].name, 'onions'); // original untouched
  assert.equal(R.jainVersion({ ingredients: [{ name: 'eggs', amount: 2, unit: '' }] }).ok, false);
});

test('importer detects YouTube/Shorts IDs, social URLs, and picks largest landscape image', () => {
  const I = require('../importer.js');
  assert.equal(I.parseYouTubeId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
  assert.equal(I.parseYouTubeId('https://youtube.com/shorts/abcDEF12345?feature=share'), 'abcDEF12345');
  assert.equal(I.parseYouTubeId('https://youtu.be/abcDEF12345'), 'abcDEF12345');
  assert.equal(I.parseYouTubeId('https://example.com/recipe'), null);
  assert.equal(I.isSocialVideoUrl('https://www.instagram.com/reel/Cx123/'), true);
  assert.equal(I.isSocialVideoUrl('https://vm.tiktok.com/ZM8abc/'), true);
  assert.equal(I.isSocialVideoUrl('https://bbcgoodfood.com/recipes/test'), false);
  const picked = I.absoluteImage([
    { url: 'https://cdn.example.com/thumb.jpg', width: 300, height: 300 },
    { url: 'https://cdn.example.com/hero.jpg', width: 1600, height: 900 },
    { url: 'https://cdn.example.com/tall.jpg', width: 800, height: 1200 },
  ], 'https://example.com');
  assert.equal(picked, 'https://cdn.example.com/hero.jpg');
});

test('shoppingToAgentPrompt respects user dietary and allergen preferences without app-level defaults', () => {
  const list = [
    { key: 'paneer|g', name: 'paneer', qty: '400 g', aisle: 'Dairy & chilled' },
    { key: 'salt|tsp', name: 'salt', qty: '1 tsp', aisle: 'Herbs & spices' },
  ];
  const plain = R.shoppingToAgentPrompt(list, { 'salt|tsp': true }, {
    storeId: 'tesco',
    extras: [{ id: 'e1', name: 'Sourdough bread', done: false }, { id: 'e2', name: 'Milk', done: true }],
  });
  assert.match(plain, /Tesco/);
  assert.match(plain, /tesco\.com\/groceries/);
  assert.equal(/vegetarian/i.test(plain), false);
  assert.equal(/ALLERGENS/.test(plain), false);
  assert.match(plain, /400 g paneer/);
  assert.equal(plain.includes('salt'), false);
  assert.match(plain, /Sourdough bread/);
  assert.equal(plain.includes('Milk'), false);

  const custom = R.shoppingToAgentPrompt(list, {}, {
    storeId: 'ocado',
    diets: ['vegetarian', 'gluten-free'],
    jain: true,
    allergens: ['peanuts'],
    customAllergens: ['chickpeas', 'kiwi'],
  });
  assert.match(custom, /Vegetarian: no meat, fish, or gelatine/);
  assert.match(custom, /Gluten-free/);
  assert.match(custom, /Jain diet/);
  assert.match(custom, /ALLERGENS.*Peanuts, chickpeas, kiwi/);
});

test('allergensFor matches user-defined custom allergen foods and buildDishPrompt honours prefs', () => {
  const r = { ingredients: [{ name: 'chickpeas', prep: 'drained' }, { name: 'fresh coriander', prep: 'chopped' }] };
  const found = R.allergensFor(r, ['chickpea', 'kiwi', 'coriander']);
  assert.deepEqual(found.map((a) => a.id), ['custom:chickpea', 'custom:coriander']);
  const I = require('../importer.js');
  const bare = I.buildDishPrompt('Lasagne', 4, { diets: [], allergens: [], customAllergens: [], jain: false });
  assert.equal(/dietary preferences/i.test(bare), false);
  assert.equal(/allergen/i.test(bare), false);
  const withPrefs = I.buildDishPrompt('Lasagne', 4, { diets: ['vegan'], allergens: ['nuts'], customAllergens: ['chickpeas'], jain: false });
  assert.match(withPrefs, /Follow these dietary preferences: vegan/);
  assert.match(withPrefs, /Strictly exclude these allergen foods.*nuts, chickpeas/);
  const imgPrompt = I.buildImagePrompt('Chana Masala', 'Spiced chickpea curry');
  assert.match(imgPrompt, /Chana Masala/);
  assert.match(imgPrompt, /no watermark/);
});
