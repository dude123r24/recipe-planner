/* Shared pure logic (runs in the browser and in Node tests). No DOM access here. */
(function (root, factory) {
  const lib = factory();
  if (typeof module === 'object' && module.exports) module.exports = lib;
  else root.RP = lib;
})(typeof self !== 'undefined' ? self : globalThis, function () {
  'use strict';

  const UNITS = ['', 'g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'pinch', 'handful'];
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const AISLES = [
    'Fresh produce',
    'Dairy & chilled',
    'Tins, jars & sauces',
    'Rice, grains & dry goods',
    'Herbs & spices',
    'Frozen',
    'Other',
  ];

  /* ---------- numbers ---------- */
  const FRACTIONS = [
    [0, ''], [0.125, '⅛'], [0.25, '¼'], [1 / 3, '⅓'], [0.375, '⅜'], [0.5, '½'],
    [0.625, '⅝'], [2 / 3, '⅔'], [0.75, '¾'], [0.875, '⅞'], [1, ''],
  ];

  function fmtNum(n) {
    if (!isFinite(n) || n <= 0) return '0';
    if (n >= 20) return String(Math.round(n));
    const whole = Math.floor(n + 1e-9);
    const frac = n - whole;
    let best = null;
    for (const f of FRACTIONS) {
      const d = Math.abs(frac - f[0]);
      if (best === null || d < best.d) best = { d, v: f[0], s: f[1] };
    }
    if (best.d < 0.04) {
      const w = best.v === 1 ? whole + 1 : whole;
      const s = best.v === 1 ? '' : best.s;
      if (w === 0 && s) return s;
      return w + s;
    }
    return String(Math.round(n * 10) / 10);
  }

  function trimDecimals(n, places) {
    return String(parseFloat(n.toFixed(places)));
  }

  function plural(unit, amount) {
    if (unit === 'handful') return amount > 1.0001 ? 'handfuls' : 'handful';
    if (unit === 'pinch') return amount > 1.0001 ? 'pinches' : 'pinch';
    return unit;
  }

  /* Format an amount in the unit it was written in (for recipe display). */
  function fmtAmount(amount, unit) {
    amount = Number(amount) || 0;
    if (unit === 'g') {
      if (amount >= 1000) return trimDecimals(amount / 1000, 2) + ' kg';
      return Math.round(amount) + ' g';
    }
    if (unit === 'kg') return trimDecimals(amount, 2) + ' kg';
    if (unit === 'ml') {
      if (amount >= 1000) return trimDecimals(amount / 1000, 2) + ' l';
      return Math.round(amount) + ' ml';
    }
    if (unit === 'l') return trimDecimals(amount, 2) + ' l';
    if (unit === 'tsp') return fmtSpoons(amount);
    if (unit === 'tbsp') return fmtSpoons(amount * 3);
    if (unit === 'cup') return fmtNum(amount) + ' cup' + (amount > 1.0001 ? 's' : '');
    if (unit === 'pinch' || unit === 'handful') return fmtNum(amount) + ' ' + plural(unit, amount);
    return fmtNum(amount);
  }

  /* tsp total -> "1 tbsp 1 tsp" style text */
  function fmtSpoons(tsp) {
    if (tsp < 3 - 0.04) return fmtNum(tsp) + ' tsp';
    let tbsp = Math.floor(tsp / 3 + 1e-9);
    let rem = tsp - tbsp * 3;
    if (rem < 0.04) rem = 0;
    if (3 - rem < 0.04) { tbsp += 1; rem = 0; }
    if (rem === 0) return fmtNum(tbsp) + ' tbsp';
    if (Math.abs(rem - 1.5) < 0.04) return fmtNum(tbsp + 0.5) + ' tbsp'; // 1½ tbsp reads better than 1 tbsp 1½ tsp
    if (tbsp >= 4) return fmtNum(tbsp + rem / 3) + ' tbsp';
    return fmtNum(tbsp) + ' tbsp ' + fmtNum(rem) + ' tsp';
  }

  /* ---------- scaling & timing ---------- */
  function factorFor(recipe, servings) {
    const base = Number(recipe.servings) || 1;
    const s = Number(servings) || base;
    return s / base;
  }

  function totalSeconds(recipe) {
    return (recipe.steps || []).reduce((a, s) => a + (Number(s.timerSeconds) || 0), 0);
  }

  function fmtDuration(sec) {
    sec = Math.max(0, Math.round(sec));
    if (sec < 60) return sec + ' sec';
    const h = Math.floor(sec / 3600);
    const m = Math.round((sec % 3600) / 60);
    if (h === 0) return m + ' min';
    return m === 0 ? h + ' h' : h + ' h ' + m + ' min';
  }

  function fmtClock(sec) {
    sec = Math.max(0, Math.ceil(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    const mm = String(m).padStart(2, '0');
    const ss = String(s).padStart(2, '0');
    return h > 0 ? h + ':' + mm + ':' + ss : mm + ':' + ss;
  }

  /* ---------- step text with {i1} ingredient tokens ---------- */
  const TOKEN = /\{(i\d+)\}/g;

  function ingredientLabel(ing, factor) {
    const qty = fmtAmount((Number(ing.amount) || 0) * factor, ing.unit);
    return (qty && qty !== '0' ? qty + ' ' : '') + ing.name;
  }

  /* Returns [{type:'text',text}|{type:'ing',text}] */
  function stepParts(text, ingredients, factor) {
    const byId = {};
    (ingredients || []).forEach((i) => { byId[i.id] = i; });
    const parts = [];
    let last = 0;
    String(text || '').replace(TOKEN, (m, id, idx) => {
      if (idx > last) parts.push({ type: 'text', text: text.slice(last, idx) });
      if (byId[id]) parts.push({ type: 'ing', text: ingredientLabel(byId[id], factor) });
      last = idx + m.length;
      return m;
    });
    if (last < String(text || '').length) parts.push({ type: 'text', text: text.slice(last) });
    return parts;
  }

  function stepPlainText(text, ingredients, factor) {
    return stepParts(text, ingredients, factor).map((p) => p.text).join('').replace(/ {2,}/g, ' ');
  }

  /* ---------- shopping list ---------- */
  const AISLE_RULES = [
    ['Frozen', /\bfrozen\b|edamame/],
    ['Tins, jars & sauces', /coconut milk|curry paste|\bpaste\b|soy sauce|\bsauce\b|ketchup|artichoke|tinned|canned|\bjar(red)?\b|passata|chickpea|black beans|sweetcorn|tahini|capers|tamarind|maple syrup|molasses|\bbeans? \(tin/],
    ['Herbs & spices', /powder|\bseeds?\b|paprika|garam|turmeric|cumin|saffron|kasuri|cardamom|cinnamon|\bbay\b|\bsalt\b|peppercorn|black pepper|chilli flakes|chili flakes|\bdried\b|oregano|thyme|nutmeg|\bspice|za'atar|sumac/],
    ['Dairy & chilled', /paneer|tofu|yogh?urt|cream|butter|cheese|\bmilk\b|\begg|halloumi|mozzarella|burrata|feta/],
    ['Fresh produce', /tomato|onion|garlic|ginger|pepper|chill?i|chillies|jalape|carrot|courgette|zucchini|beans|spinach|mushroom|potato|basil|coriander|parsley|mint|\blimes?\b|lemon|mangetout|peas|aubergine|lime leaves|leaves|lettuce|rocket|arugula|cabbage|beetroot|orange|mango|peach|apple|pomegranate|cucumber|radish|avocado|broccoli|cauliflower|spring onion|pak choi/],
    ['Rice, grains & dry goods', /rice|sugar|stock|\boil\b|cashew|walnut|peanut|almond|nuts?\b|flour|cornflour|panko|breadcrumbs|sourdough|bread|lentil|pasta|spaghetti|noodle|wine|vinegar|oats|quinoa|couscous|honey/],
  ];

  function aisleFor(name) {
    const n = String(name || '').toLowerCase();
    for (const [aisle, re] of AISLE_RULES) if (re.test(n)) return aisle;
    return 'Other';
  }

  function toBase(amount, unit) {
    amount = Number(amount) || 0;
    switch (unit) {
      case 'g': return { family: 'g', value: amount };
      case 'kg': return { family: 'g', value: amount * 1000 };
      case 'ml': return { family: 'ml', value: amount };
      case 'l': return { family: 'ml', value: amount * 1000 };
      case 'tsp': return { family: 'tsp', value: amount };
      case 'tbsp': return { family: 'tsp', value: amount * 3 };
      case 'cup': return { family: 'ml', value: amount * 240 };
      case 'pinch': return { family: 'pinch', value: amount };
      case 'handful': return { family: 'handful', value: amount };
      default: return { family: 'count', value: amount };
    }
  }

  /* Display text for an aggregated quantity (rounds counts up: you can't buy half an onion). */
  function fmtBase(family, value) {
    switch (family) {
      case 'g': return value >= 1000 ? trimDecimals(value / 1000, 2) + ' kg' : Math.round(value) + ' g';
      case 'ml': return value >= 1000 ? trimDecimals(value / 1000, 2) + ' l' : Math.round(value) + ' ml';
      case 'tsp': return fmtSpoons(value);
      case 'pinch': return Math.ceil(value - 1e-9) + ' ' + plural('pinch', Math.ceil(value - 1e-9));
      case 'handful': return Math.ceil(value - 1e-9) + ' ' + plural('handful', Math.ceil(value - 1e-9));
      default: return String(Math.max(1, Math.ceil(value - 1e-9)));
    }
  }

  const SKIP_IN_SHOPPING = new Set(['water', 'tap water', 'cold water', 'hot water', 'boiling water']);

  /**
   * plan items: [{recipeId, servings}], recipes: [{id,title,servings,ingredients}]
   * returns [{key,name,family,value,qty,aisle,recipes:[titles]}] sorted by aisle then name
   */
  function buildShoppingList(planItems, recipes) {
    const byId = {};
    (recipes || []).forEach((r) => { byId[r.id] = r; });
    const map = new Map();
    for (const item of planItems || []) {
      const r = byId[item.recipeId];
      if (!r) continue;
      const factor = factorFor(r, item.servings);
      for (const ing of r.ingredients || []) {
        const name = String(ing.name || '').trim().toLowerCase();
        if (!name || SKIP_IN_SHOPPING.has(name)) continue;
        const base = toBase((Number(ing.amount) || 0) * factor, ing.unit);
        const key = name + '|' + base.family;
        let e = map.get(key);
        if (!e) {
          e = { key, name, family: base.family, value: 0, aisle: aisleFor(name), recipes: [] };
          map.set(key, e);
        }
        e.value += base.value;
        if (e.recipes.indexOf(r.title) === -1) e.recipes.push(r.title);
      }
    }
    const list = Array.from(map.values());
    list.forEach((e) => { e.qty = fmtBase(e.family, e.value); });
    list.sort((a, b) => {
      const d = AISLES.indexOf(a.aisle) - AISLES.indexOf(b.aisle);
      return d !== 0 ? d : a.name.localeCompare(b.name);
    });
    return list;
  }

  function groupByAisle(list) {
    const groups = [];
    for (const aisle of AISLES) {
      const items = list.filter((i) => i.aisle === aisle);
      if (items.length) groups.push({ aisle, items });
    }
    return groups;
  }

  /* ---------- WhatsApp-friendly text ---------- */
  function shoppingToText(list, checked, opts) {
    opts = opts || {};
    const lines = ['*Shopping list* 🛒'];
    if (opts.recipeTitles && opts.recipeTitles.length) lines.push('_For: ' + opts.recipeTitles.join(', ') + '_');
    for (const g of groupByAisle(list)) {
      const items = g.items.filter((i) => !(checked && checked[i.key] && opts.skipChecked));
      if (!items.length) continue;
      lines.push('', '*' + g.aisle + '*');
      for (const i of items) lines.push('- ' + i.qty + ' ' + i.name);
    }
    return lines.join('\n');
  }

  function recipeToText(recipe, servings) {
    const factor = factorFor(recipe, servings);
    const s = Number(servings) || recipe.servings;
    const lines = ['*' + recipe.title.toUpperCase() + '* 🍽️ (serves ' + s + ')'];
    if (recipe.description) lines.push('_' + recipe.description + '_');
    lines.push('', '*Ingredients*');
    for (const ing of recipe.ingredients || []) {
      lines.push('- ' + ingredientLabel(ing, factor) + (ing.prep ? ' (' + ing.prep + ')' : ''));
    }
    lines.push('', '*Method*');
    (recipe.steps || []).forEach((st, i) => {
      const t = stepPlainText(st.text, recipe.ingredients, factor);
      const timer = st.timerSeconds ? ' (⏱ ' + fmtDuration(st.timerSeconds) + ')' : '';
      lines.push((i + 1) + '. ' + (st.title ? '*' + st.title + '*: ' : '') + t + timer);
    });
    if (recipe.notes) lines.push('', '_Tip: ' + recipe.notes + '_');
    return lines.join('\n');
  }

  /* ---------- importing: turn free-text recipe lines into structured data ---------- */
  const UNI_FRAC = { '½': 1 / 2, '⅓': 1 / 3, '⅔': 2 / 3, '¼': 1 / 4, '¾': 3 / 4, '⅕': 1 / 5, '⅖': 2 / 5, '⅗': 3 / 5, '⅘': 4 / 5, '⅙': 1 / 6, '⅚': 5 / 6, '⅛': 1 / 8, '⅜': 3 / 8, '⅝': 5 / 8, '⅞': 7 / 8 };
  const FRAC_CHARS = Object.keys(UNI_FRAC).join('');
  // [pattern, unit in this app, factor to convert into that unit]
  const UNIT_ALIASES = [
    [/^(g|gr|grams?|gms?)$/i, 'g', 1], [/^(kg|kgs|kilos?|kilograms?)$/i, 'kg', 1],
    [/^(ml|mls|millilitres?|milliliters?)$/i, 'ml', 1], [/^(l|ltrs?|litres?|liters?)$/i, 'l', 1],
    [/^(tsps?|teaspoons?)$/i, 'tsp', 1], [/^(tbsps?|tbs|tbls?|tablespoons?)$/i, 'tbsp', 1],
    [/^cups?$/i, 'cup', 1], [/^(pinch|pinches)$/i, 'pinch', 1], [/^(dash|dashes)$/i, 'pinch', 1],
    [/^handfuls?$/i, 'handful', 1], [/^dessertspoons?$/i, 'tsp', 2],
    [/^(oz|ounces?)$/i, 'g', 28.35], [/^(lbs?|pounds?)$/i, 'g', 453.6],
    [/^pints?$/i, 'ml', 473], [/^quarts?$/i, 'ml', 946],
  ];

  function readNumber(s) {
    let m;
    const num = (x) => parseFloat(String(x).replace(',', '.'));
    if ((m = s.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)/))) return { value: +m[1] + m[2] / m[3], rest: s.slice(m[0].length) };
    if ((m = s.match(/^(\d+)\s*\/\s*(\d+)/))) return { value: m[1] / m[2], rest: s.slice(m[0].length) };
    if ((m = s.match(new RegExp('^(\\d+(?:[.,]\\d+)?)\\s*([' + FRAC_CHARS + '])')))) return { value: num(m[1]) + UNI_FRAC[m[2]], rest: s.slice(m[0].length) };
    if ((m = s.match(new RegExp('^([' + FRAC_CHARS + '])')))) return { value: UNI_FRAC[m[1]], rest: s.slice(m[0].length) };
    if ((m = s.match(/^(\d+(?:[.,]\d+)?)/))) return { value: num(m[1]), rest: s.slice(m[0].length) };
    return null;
  }

  /** "1½ cups (200g) plain flour, sifted" -> { amount: 1.5, unit: 'cup', name: 'plain flour', prep: '(200g), sifted' } */
  function parseIngredientLine(line) {
    let s = String(line || '').replace(/\s+/g, ' ').trim().replace(/^[-•*▢□☐]\s*/, '');
    const original = s;
    const preps = [];
    let amount = 0;
    let unit = '';
    const n = readNumber(s);
    if (n) {
      amount = n.value;
      s = n.rest;
      // a range like "2-3" or "2 to 3": keep the first number
      const r = s.match(/^\s*(?:-|–|to)\s*/i);
      if (r && readNumber(s.slice(r[0].length))) s = readNumber(s.slice(r[0].length)).rest;
      s = s.replace(/^\s*x\s+/i, ' ');
      const paren = s.match(/^\s*(\([^)]*\))/);
      if (paren) { preps.push(paren[1]); s = s.slice(paren[0].length); }
      const w = s.match(/^\s*([a-zA-Z]+\.?(?:\s?oz)?)\b\.?/);
      if (w) {
        const word = w[1].replace(/\.$/, '');
        const fl = /^fl\.?\s?oz$/i.test(word);
        const hit = fl ? ['', 'ml', 29.57] : UNIT_ALIASES.find(([re]) => re.test(word));
        if (hit) { unit = hit[1]; amount *= hit[2]; s = s.slice(w[0].length); }
      }
      s = s.replace(/^\s*of\s+/i, ' ');
    }
    s = s.trim();
    // parentheticals and anything after the first comma become the note
    s = s.replace(/\s*\(([^)]*)\)/g, (m0) => { preps.push(m0.trim()); return ''; }).trim();
    const comma = s.indexOf(',');
    if (comma > 0) { preps.push(s.slice(comma + 1).trim()); s = s.slice(0, comma).trim(); }
    let name = s || original;
    if ((unit === 'g' || unit === 'ml') && amount >= 10) amount = Math.round(amount);
    else amount = Math.round(amount * 100) / 100;
    if (!(amount >= 0) || amount > 100000) amount = 0;
    return {
      name: name.slice(0, 80),
      amount,
      unit,
      prep: preps.filter(Boolean).join(', ').slice(0, 100),
    };
  }

  /** First cooking time mentioned in a step, in seconds ("simmer for 10-15 minutes" -> 900). */
  function detectTimerSeconds(text) {
    const re = new RegExp('(\\d+(?:[.,]\\d+)?|[' + FRAC_CHARS + '])(?:\\s*(?:-|–|to)\\s*(\\d+(?:[.,]\\d+)?))?\\s*(hours?|hrs?|minutes?|mins?|seconds?|secs?)\\b', 'gi');
    const unitSec = (u) => (/^h/i.test(u) ? 3600 : /^m/i.test(u) ? 60 : 1);
    const val = (a, b) => (b ? parseFloat(b.replace(',', '.')) : UNI_FRAC[a] !== undefined ? UNI_FRAC[a] : parseFloat(a.replace(',', '.')));
    const s = String(text || '');
    const first = re.exec(s);
    if (!first) return 0;
    let total = val(first[1], first[2]) * unitSec(first[3]);
    // "1 hour 30 minutes" / "1 hr and 15 mins"
    if (/^h/i.test(first[3])) {
      const next = re.exec(s);
      if (next && next.index - (first.index + first[0].length) <= 6 && /^m/i.test(next[3])) total += val(next[1], next[2]) * 60;
    }
    total = Math.round(total);
    return total > 0 && total <= 86400 ? total : 0;
  }

  /** recipeYield in any shape ("4", "Serves 4-6", ["4", "4 servings"], 4) -> a whole number of servings */
  function parseServings(y) {
    const list = Array.isArray(y) ? y : [y];
    for (const v of list) {
      const m = String(v === undefined || v === null ? '' : v).match(/\d+/);
      if (m) return Math.min(50, Math.max(1, parseInt(m[0], 10)));
    }
    return 4;
  }

  /* ---------- allergens (the 14 that UK and EU food law names) ----------
   * Worked out from ingredient names, so it is a guide only. "maybe" means the item often contains it
   * (for example stock cubes and celery), so the label needs checking. */
  const ALLERGENS = [
    { id: 'gluten', label: 'Gluten (wheat, barley, rye, oats)' },
    { id: 'crustaceans', label: 'Crustaceans' },
    { id: 'eggs', label: 'Eggs' },
    { id: 'fish', label: 'Fish' },
    { id: 'peanuts', label: 'Peanuts' },
    { id: 'soya', label: 'Soya' },
    { id: 'milk', label: 'Milk' },
    { id: 'nuts', label: 'Tree nuts' },
    { id: 'celery', label: 'Celery' },
    { id: 'mustard', label: 'Mustard' },
    { id: 'sesame', label: 'Sesame' },
    { id: 'sulphites', label: 'Sulphites' },
    { id: 'lupin', label: 'Lupin' },
    { id: 'molluscs', label: 'Molluscs' },
  ];
  // [allergen, pattern, unless-pattern, maybe]
  const ALLERGEN_RULES = [
    ['gluten', /\b(wheat|flour|pasta|spaghetti|linguine|tagliatelle|fusilli|penne|rigatoni|macaroni|lasagne|orzo|noodles?|breads?|baguettes?|breadcrumbs?|buns?|panko|naan|roti|chapati|pitta|pita|tortillas? wraps?|flour tortillas?|couscous|bulgur|barley|rye|spelt|semolina|seitan|beer|soy sauce|hoisin|oats?|porridge|croutons?|pastry|biscuits?|cake)\b/, /\b(corn ?flour|rice flour|gram flour|chickpea flour|buckwheat|gluten[- ]free|tamari|corn tortillas?|tortilla chips)\b|^(flat |thin )?(rice noodles?|rice vermicelli|glass noodles)$/, false],
    ['gluten', /\b(stir-fry sauce|curry paste|stock cube)\b/, null, true],
    ['crustaceans', /\b(prawns?|shrimps?|crabs?|lobsters?|crayfish|langoustines?|scampi)\b/, null, false],
    ['eggs', /\b(eggs?|egg yolks?|mayonnaise|mayo|meringue|aioli|brioche)\b/, /\begg[- ]free\b|\bvegan mayo/, false],
    ['eggs', /\b(fresh pasta|egg noodles?)\b/, /\begg[- ]free\b/, false],
    ['fish', /\b(fish|anchov(y|ies)|salmon|tuna|cod|haddock|sardines?|mackerel|trout|sea bass|worcestershire|fish sauce|bonito|dashi)\b/, /\bvegan\b|\bvegetarian\b/, false],
    ['peanuts', /\b(peanuts?|groundnuts?|peanut butter|satay)\b/, null, false],
    ['soya', /\b(soy|soya|tofu|edamame|miso|tempeh|hoisin|tamari)\b/, null, false],
    ['soya', /\b(stir-fry sauce|egg-free mayonnaise|vegan mayo|maggi)\b/, null, true],
    ['milk', /\b(milk|butter|cream|cheese|paneer|ghee|yogh?urt|mascarpone|feta|ricotta|mozzarella|parmesan|pecorino|halloumi|cr[eè]me fra[iî]che|buttermilk|whey|custard|kefir|labneh|burrata|gruyere|cheddar)\b/, /\b(coconut (milk|cream)|oat milk|almond milk|soy(a)? milk|plant (milk|yogh?urt)|peanut butter|butter beans?|nut butter|cocoa butter|cream of tartar|vegan (cheese|butter))\b/, false],
    ['nuts', /\b(almonds?|cashews?|walnuts?|pecans?|pistachios?|hazelnuts?|brazil nuts?|macadamias?|pine nuts?|praline|marzipan|frangipane)\b/, /\bnutmeg\b/, false],
    ['celery', /\b(celery|celeriac)\b/, null, false],
    ['celery', /\b(stock|bouillon|stock cubes?)\b/, null, true],
    ['mustard', /\b(mustard)\b/, null, false],
    ['mustard', /\b(curry powder|ras el hanout|pickled mustard greens)\b/, null, true],
    ['sesame', /\b(sesame|tahini|gomasio|hummus)\b/, null, false],
    ['sulphites', /\b(wine|sherry|shaoxing|vermouth|port|dried apricots?|sulphites?|wine vinegar|balsamic)\b/, null, false],
    ['sulphites', /\b(dried fruit|raisins|sultanas|preserved lemons?|pickled)\b/, null, true],
    ['lupin', /\b(lupin)\b/, null, false],
    ['molluscs', /\b(mussels?|oysters?|squid|calamari|clams?|scallops?|octopus|cockles?|oyster sauce)\b/, /\bmushrooms?\b|\bvegetarian\b|\bvegan\b/, false],
  ];

  function allergenRoot(term) {
    const t = String(term || '').trim().toLowerCase();
    if (t.length >= 5 && t.endsWith('es')) return t.slice(0, -2);
    if (t.length >= 4 && t.endsWith('s')) return t.slice(0, -1);
    return t;
  }

  /** Allergens in a recipe: [{ id, label, maybe, custom?, items: [ingredient names] }] in the standard order, plus any user-defined custom allergens. */
  function allergensFor(recipe, customAllergens) {
    const found = {};
    (recipe.ingredients || []).forEach((ing) => {
      const name = String(ing.name || '').toLowerCase();
      const text = name + ' ' + String(ing.prep || '').toLowerCase();
      ALLERGEN_RULES.forEach(([id, re, unless, maybe]) => {
        if (!re.test(name)) return;
        if (unless && (unless.test(name) || unless.test(text))) return;
        const f = found[id] || (found[id] = { maybe: true, items: [] });
        if (!maybe) f.maybe = false;
        if (!f.items.includes(ing.name)) f.items.push(ing.name);
      });
    });
    const out = ALLERGENS.filter((a) => found[a.id]).map((a) => ({ id: a.id, label: a.label, maybe: found[a.id].maybe, items: found[a.id].items }));
    const custom = Array.isArray(customAllergens) ? customAllergens : [];
    custom.forEach((raw) => {
      const term = String(raw || '').trim().toLowerCase();
      if (!term) return;
      const root = allergenRoot(term);
      const re = new RegExp('(^|[^a-z])' + root.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i');
      const items = [];
      (recipe.ingredients || []).forEach((ing) => {
        const hay = String(ing.name || '') + ' ' + String(ing.prep || '');
        if (re.test(hay) && !items.includes(ing.name)) items.push(ing.name);
      });
      if (items.length) {
        const label = term.charAt(0).toUpperCase() + term.slice(1);
        out.push({ id: 'custom:' + term, label, maybe: false, custom: true, items });
      }
    });
    return out;
  }

  /* ---------- Jain diet: no root vegetables, onion, garlic, mushrooms, honey or alcohol ----------
   * Each rule: [pattern on the ingredient name, replacement name, prep note, amount factor, new unit or null]. */
  const JAIN_SWAPS = [
    [/\bspring onions?\b/, 'coriander stems', 'chopped (Jain swap for spring onion)', 1, null],
    [/\b(banana shallots?|shallots?|red onions?|white onions?|onions?|leeks?)\b/, 'cabbage', 'finely chopped (Jain swap for onion), plus a pinch of hing', 80, 'g'],
    [/\bginger garlic paste\b/, 'dry ginger powder (sonth)', 'plus a pinch of hing (Jain swap for ginger garlic paste)', 1, 'tsp'],
    [/\bgarlic\b/, 'hing (asafoetida)', 'a pinch, fried in the oil (Jain swap for garlic)', 1, 'pinch'],
    [/\b(fresh ginger|ginger)\b/, 'dry ginger powder (sonth)', '(Jain swap for fresh ginger)', 0.5, 'tsp'],
    [/\b(sweet potato(es)?)\b/, 'pumpkin', 'same size pieces (Jain swap for sweet potato)', 1, null],
    [/\b(potato(es)?)\b/, 'raw banana (plantain)', 'peeled, same size pieces (Jain swap for potato)', 1, null],
    [/\bcarrots?\b/, 'red pepper', 'same size pieces (Jain swap for carrot)', 1, null],
    [/\b(beetroots?|radish(es)?|daikon|turnips?|parsnips?|celeriac|yams?)\b/, 'cucumber', 'same size pieces (Jain swap for root vegetable)', 1, null],
    [/\bfresh turmeric\b/, 'ground turmeric', '(Jain swap for fresh turmeric)', 1, null],
    [/\b(mushrooms?|shiitake)\b/, 'courgette', 'diced (Jain swap for mushrooms)', 1, null],
    [/\bhoney\b/, 'jaggery or sugar', '(Jain swap for honey)', 1, null],
    [/\b(wine|sherry|shaoxing|vermouth|beer)\b/, 'vegetable stock with a squeeze of lemon', '(Jain swap for alcohol)', 1, null],
  ];
  const NOT_JAIN = /\b(chicken|beef|lamb|pork|bacon|ham|mince|turkey|duck|fish|anchov|prawns?|shrimps?|crab|squid|mussels?|eggs?)\b/;

  /**
   * The Jain version of a recipe. Returns { recipe, swaps: [{ from, to }], ok } where ok is false
   * when the recipe has meat, fish or egg (no simple swap makes it Jain).
   */
  function jainVersion(recipe) {
    const swaps = [];
    let ok = true;
    const ingredients = (recipe.ingredients || []).map((ing) => {
      const name = String(ing.name || '').toLowerCase();
      if (NOT_JAIN.test(name) && !/\begg[- ]free\b/.test(name)) ok = false;
      if (/\b(stock|bouillon)\b/.test(name) && !/\bwine\b/.test(name)) return ing; // the note on stock is shown below
      const rule = JAIN_SWAPS.find(([re]) => re.test(name));
      if (!rule) return ing;
      const [, to, note, factor, unit] = rule;
      swaps.push({ from: ing.name, to });
      let amount = ing.amount;
      let u = ing.unit;
      if (unit === 'pinch') { u = 'pinch'; amount = 1; }
      else if (unit === 'tsp') { u = 'tsp'; amount = ing.unit === 'tbsp' ? (ing.amount || 1) * 0.5 : ing.unit === 'tsp' ? Math.max(0.25, (ing.amount || 1) * 0.25) : 0.5; }
      else if (unit === 'g' && !ing.unit) { u = 'g'; amount = Math.round((ing.amount || 1) * factor); }
      return Object.assign({}, ing, { name: to, amount, unit: u, prep: note, jainFrom: ing.name });
    });
    return { recipe: Object.assign({}, recipe, { ingredients }), swaps, ok };
  }

  const DIETS = [
    { id: 'vegetarian', label: 'Vegetarian', rule: 'Vegetarian: no meat, fish, or gelatine.' },
    { id: 'vegan', label: 'Vegan', rule: 'Vegan: no meat, fish, dairy, eggs, honey, or gelatine.' },
    { id: 'egg-free', label: 'Egg-free', rule: 'Egg-free: no eggs or egg-derived ingredients.' },
    { id: 'dairy-free', label: 'Dairy-free', rule: 'Dairy-free: no milk, butter, cream, yoghurt, cheese, or paneer.' },
    { id: 'gluten-free', label: 'Gluten-free', rule: 'Gluten-free: no wheat, barley, rye, or standard gluten flour.' },
    { id: 'pescatarian', label: 'Pescatarian', rule: 'Pescatarian: no meat or poultry (fish and seafood are fine).' },
    { id: 'halal', label: 'Halal', rule: 'Halal: halal-certified meat only, no pork or alcohol.' },
    { id: 'kosher', label: 'Kosher', rule: 'Kosher: kosher-compliant ingredients only.' },
  ];

  const SUPERMARKETS = [
    { id: 'ocado', name: 'Ocado', url: 'https://www.ocado.com' },
    { id: 'tesco', name: 'Tesco', url: 'https://www.tesco.com/groceries' },
    { id: 'sainsburys', name: "Sainsbury's", url: 'https://www.sainsburys.co.uk/shop/gb/groceries' },
    { id: 'waitrose', name: 'Waitrose', url: 'https://www.waitrose.com/ecom/shop/browse/groceries' },
    { id: 'asda', name: 'ASDA', url: 'https://groceries.asda.com' },
  ];

  function shoppingToAgentPrompt(list, checked, opts) {
    opts = opts || {};
    const store = SUPERMARKETS.find((s) => s.id === opts.storeId) || SUPERMARKETS[0];
    const diets = Array.isArray(opts.diets) ? opts.diets.filter(Boolean) : [];
    const allergens = Array.isArray(opts.allergens) ? opts.allergens.filter(Boolean) : [];
    const customAllergens = Array.isArray(opts.customAllergens) ? opts.customAllergens.filter(Boolean) : [];
    const lines = [
      'Add the following grocery items to my online shopping basket at ' + store.name + ' (' + store.url + ').',
      '',
      'Rules:',
    ];
    for (const d of diets) {
      const opt = DIETS.find((x) => x.id === d);
      lines.push('- ' + (opt ? opt.rule : 'Dietary preference: ' + d + '.'));
    }
    if (opts.jain) {
      lines.push('- Jain diet: no onion, garlic, potato, carrot, other root vegetables, mushrooms, honey, alcohol, meat, fish, or egg.');
    }
    const avoid = allergens.map((id) => {
      const a = ALLERGENS.find((x) => x.id === id);
      return a ? a.label : id;
    }).concat(customAllergens);
    if (avoid.length) {
      lines.push('- ALLERGENS (strictly avoid in ingredients and product labels): ' + avoid.join(', ') + '.');
    }
    lines.push(
      '- Choose standard own-brand or good-value pack sizes that cover the listed quantity.',
      '- Skip any item already in my basket.',
      '- Do NOT place the order or pay. Stop at the basket review screen so I can check substitutions and checkout.'
    );
    for (const g of groupByAisle(list || [])) {
      const items = g.items.filter((i) => !(checked && checked[i.key] && opts.skipChecked !== false));
      if (!items.length) continue;
      lines.push('', g.aisle + ':');
      for (const i of items) lines.push('- ' + i.qty + ' ' + i.name);
    }
    const openExtras = (opts.extras || []).filter((x) => !x.done);
    if (openExtras.length) {
      lines.push('', 'Extra items:');
      for (const x of openExtras) lines.push('- ' + x.name);
    }
    return lines.join('\n');
  }

  return {
    UNITS, DAYS, AISLES, SUPERMARKETS, DIETS,
    fmtNum, fmtAmount, fmtSpoons, fmtDuration, fmtClock, fmtBase,
    factorFor, totalSeconds, stepParts, stepPlainText, ingredientLabel,
    aisleFor, toBase, buildShoppingList, groupByAisle,
    shoppingToText, shoppingToAgentPrompt, recipeToText,
    parseIngredientLine, detectTimerSeconds, parseServings,
    ALLERGENS, allergensFor, jainVersion,
  };
});
