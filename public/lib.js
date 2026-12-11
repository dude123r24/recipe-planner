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
    ['Frozen', /\bfrozen\b/],
    ['Tins, jars & sauces', /coconut milk|curry paste|\bpaste\b|soy sauce|\bsauce\b|ketchup|artichoke|tinned|canned|\bjar(red)?\b|passata|chickpea|\bbeans? \(tin/],
    ['Herbs & spices', /powder|\bseeds?\b|paprika|garam|turmeric|cumin|saffron|kasuri|cardamom|cinnamon|\bbay\b|\bsalt\b|peppercorn|black pepper|chilli flakes|chili flakes|\bdried\b|oregano|thyme|nutmeg|\bspice/],
    ['Dairy & chilled', /paneer|tofu|yogh?urt|cream|butter|cheese|\bmilk\b|\begg|halloumi/],
    ['Fresh produce', /tomato|onion|garlic|ginger|pepper|chill?i|chillies|jalape|carrot|courgette|zucchini|beans|spinach|mushroom|potato|basil|coriander|parsley|mint|\blimes?\b|lemon|mangetout|peas|aubergine|lime leaves|leaves|lettuce|cucumber|radish|avocado|broccoli|cauliflower|spring onion|pak choi/],
    ['Rice, grains & dry goods', /rice|sugar|stock|\boil\b|cashew|nuts?\b|flour|cornflour|panko|breadcrumbs|lentil|pasta|spaghetti|noodle|wine|vinegar|oats|quinoa|couscous|honey/],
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
    const lines = [
      'Add the following grocery items to my online shopping basket at ' + store.name + ' (' + store.url + ').',
      '',
      'Rules:',
      '- Strictly vegetarian: no meat, fish, gelatine, or egg ingredients.',
      '- Choose standard own-brand or good-value pack sizes that cover the listed quantity.',
      '- Skip any item already in my basket.',
      '- Do NOT place the order or pay. Stop at the basket review screen so I can check substitutions and checkout.',
    ];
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
    UNITS, DAYS, AISLES, SUPERMARKETS,
    fmtNum, fmtAmount, fmtSpoons, fmtDuration, fmtClock, fmtBase,
    factorFor, totalSeconds, stepParts, stepPlainText, ingredientLabel,
    aisleFor, toBase, buildShoppingList, groupByAisle,
    shoppingToText, shoppingToAgentPrompt, recipeToText,
    parseIngredientLine, detectTimerSeconds, parseServings,
  };
});
