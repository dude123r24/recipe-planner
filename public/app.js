/* Recipe Planner front end. Plain JS, no build step. Builds the UI with DOM calls (no innerHTML). */
(function () {
  'use strict';
  const R = window.RP;

  /* =============================== helpers =============================== */
  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    let deferredValue;
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v === undefined || v === null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'value') deferredValue = v;
        else if (k === 'checked') el.checked = !!v;
        else if (k.length > 2 && k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    (function add(list) {
      for (const c of list) {
        if (c === null || c === undefined || c === false) continue;
        if (Array.isArray(c)) add(c);
        else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
      }
    })(children);
    if (deferredValue !== undefined) el.value = deferredValue;
    return el;
  }

  const $ = (s) => document.querySelector(s);
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36);
  const clone = (o) => JSON.parse(JSON.stringify(o));

  function toast(msg, isError) {
    const t = $('#toast');
    t.textContent = msg;
    t.className = 'toast' + (isError ? ' error' : '');
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, isError ? 4500 : 2200);
  }

  async function api(path, method, body) {
    const opts = { method: method || 'GET', headers: { 'X-Requested-With': 'recipe-planner' }, credentials: 'same-origin' };
    if (body !== undefined) { opts.headers['Content-Type'] = 'application/json'; opts.body = JSON.stringify(body); }
    const res = await fetch('/api' + path, opts);
    let data = null;
    try { data = await res.json(); } catch (e) { /* ignore */ }
    if (res.status === 401 && state.user && !path.startsWith('/login')) { sessionExpired(); }
    if (!res.ok) throw new Error((data && data.error) || 'Request failed (' + res.status + ')');
    return data;
  }

  /* Clipboard that also works on plain-http LAN addresses. */
  async function copyText(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
    } catch (e) { /* fall through */ }
    const ta = h('textarea', { 'aria-hidden': 'true' });
    ta.value = text;
    ta.className = 'offscreen';
    ta.style.position = 'fixed';
    ta.style.top = '-1000px';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    let ok = false;
    try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
    ta.remove();
    return ok;
  }

  async function copyOrShow(text, label) {
    if (await copyText(text)) { toast(label + ' copied. Paste it into WhatsApp.'); return; }
    const ta = h('textarea', { rows: 12, readonly: true }, text);
    const close = openSheet(h('div', null,
      h('h2', null, 'Copy ' + label),
      h('p', { class: 'muted small-text' }, 'Your browser blocked automatic copying. Press and hold in the box, select all, then copy.'),
      ta,
      h('button', { class: 'btn big', onclick: () => close() }, 'Done')));
    ta.focus();
    ta.select();
  }

  function parseAmount(str) {
    let s = String(str == null ? '' : str).trim().replace(',', '.');
    const uni = { '½': 0.5, '¼': 0.25, '¾': 0.75, '⅓': 1 / 3, '⅔': 2 / 3 };
    for (const k of Object.keys(uni)) if (s.includes(k)) { s = s.replace(k, ' ' + uni[k]); }
    let m;
    if ((m = s.match(/^(\d+)\s+(\d+)\/(\d+)$/))) return Number(m[1]) + Number(m[2]) / Number(m[3]);
    if ((m = s.match(/^(\d+)\/(\d+)$/))) return Number(m[1]) / Number(m[2]);
    if ((m = s.match(/^(\d+(?:\.\d+)?)\s+(\d+(?:\.\d+)?)$/))) return Number(m[1]) + Number(m[2]);
    const n = parseFloat(s);
    return isFinite(n) && n >= 0 ? n : 0;
  }

  /* =============================== state =============================== */
  const state = {
    recipes: [],
    plan: { items: [], checked: {} },
    search: '',
    tag: '',
    scope: 'all',
    loaded: false,
    user: null,
    setupRequired: false,
  };

  function resetClientState() {
    state.recipes = []; state.plan = { items: [], checked: {} }; state.search = ''; state.tag = ''; state.scope = 'all';
    state.loaded = false; state.user = null;
    try { localStorage.removeItem('rp-cook'); } catch (e) { /* ignore */ }
    updateBadge();
  }

  function sessionExpired() {
    resetClientState();
    document.body.classList.add('auth');
    toast('Your session has ended. Please log in again.', true);
    go('#/login');
  }

  const recipeById = (id) => state.recipes.find((r) => r.id === id);
  const canEdit = (r) => r.access === 'owner' || r.access === 'edit';

  async function loadAll() {
    const [recipes, plan] = await Promise.all([api('/recipes'), api('/plan')]);
    state.recipes = recipes;
    state.plan = plan;
    state.loaded = true;
    updateBadge();
  }

  let planTimer = null;
  let planSaving = Promise.resolve();
  function savePlan() {
    updateBadge();
    clearTimeout(planTimer);
    planTimer = setTimeout(() => {
      planSaving = planSaving
        .then(() => api('/plan', 'PUT', state.plan))
        .catch((e) => toast('Could not save plan: ' + e.message, true));
    }, 250);
  }

  function updateBadge() {
    const b = $('#plan-badge');
    const n = state.plan.items.length;
    b.textContent = String(n);
    b.hidden = n === 0;
  }

  function addToPlan(recipeId) {
    const r = recipeById(recipeId);
    if (!r) return;
    state.plan.items.push({ id: uid(), recipeId, servings: r.servings, day: '' });
    savePlan();
  }

  /* =============================== sheets =============================== */
  function openSheet(content) {
    const root = $('#sheet-root');
    const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', tabindex: '-1' }, content);
    const backdrop = h('div', { class: 'sheet-backdrop' }, sheet);
    function close() {
      backdrop.remove();
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape') close(); }
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);
    root.appendChild(backdrop);
    sheet.focus();
    return close;
  }

  /* =============================== shared components =============================== */
  function stepper(value, min, max, onChange, label) {
    const out = h('output', { 'aria-live': 'polite' }, String(value));
    const set = (v) => {
      value = Math.min(max, Math.max(min, v));
      out.textContent = String(value);
      onChange(value);
    };
    return h('div', { class: 'stepper', role: 'group', 'aria-label': label || 'Servings' },
      h('button', { type: 'button', 'aria-label': 'Fewer', onclick: () => set(value - 1) }, '−'),
      out,
      h('button', { type: 'button', 'aria-label': 'More', onclick: () => set(value + 1) }, '+'));
  }

  function metaLine(r) {
    const total = R.totalSeconds(r);
    return 'Serves ' + r.servings + (total ? ' · ⏱ ' + R.fmtDuration(total) : '');
  }

  function tagEls(r) {
    return (r.tags || []).map((t) => h('span', { class: 'tag' }, t));
  }

  function stepNodes(text, ingredients, factor) {
    return R.stepParts(text, ingredients, factor).map((p) =>
      p.type === 'ing' ? h('b', { class: 'ing' }, p.text) : document.createTextNode(p.text));
  }

  /* =============================== chrome =============================== */
  function setChrome(opts) {
    $('#title').textContent = opts.title;
    $('#btn-back').hidden = !opts.back;
    document.querySelectorAll('[data-nav]').forEach((a) => {
      const on = a.dataset.nav === opts.nav;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
    document.title = opts.title + ' · Recipe Planner';
  }

  function go(hash) { location.hash = hash; }

  /* =============================== recipes list =============================== */
  function viewRecipes(app) {
    setChrome({ title: 'Recipes', nav: 'recipes' });
    const search = h('input', {
      type: 'search', placeholder: 'Search recipes, tags or ingredients', value: state.search,
      'aria-label': 'Search recipes',
      oninput: (e) => { state.search = e.target.value; renderList(); },
    });
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by tag' });
    const list = h('div');

    function renderChips() {
      chips.textContent = '';
      const tags = Array.from(new Set(state.recipes.flatMap((r) => r.tags || []))).sort();
      if (!tags.length) return;
      const mk = (label, val) => h('button', {
        class: 'chip' + (state.tag === val ? ' on' : ''), type: 'button', 'aria-pressed': String(state.tag === val),
        onclick: () => { state.tag = val; renderChips(); renderList(); },
      }, label);
      chips.appendChild(mk('All', ''));
      tags.forEach((t) => chips.appendChild(mk(t, t)));
    }

    const scopes = h('div', { class: 'chips', role: 'group', 'aria-label': 'Whose recipes' });
    function renderScopes() {
      scopes.textContent = '';
      const hasShared = state.recipes.some((r) => r.access !== 'owner');
      if (!hasShared) { state.scope = 'all'; return; }
      [['all', 'All'], ['mine', 'Mine'], ['shared', 'Shared with me']].forEach(([v, label]) => scopes.appendChild(h('button', {
        class: 'chip' + (state.scope === v ? ' on' : ''), type: 'button', 'aria-pressed': String(state.scope === v),
        onclick: () => { state.scope = v; renderScopes(); renderList(); },
      }, label)));
    }

    function matches(r) {
      if (state.scope === 'mine' && r.access !== 'owner') return false;
      if (state.scope === 'shared' && r.access === 'owner') return false;
      if (state.tag && !(r.tags || []).includes(state.tag)) return false;
      const q = state.search.trim().toLowerCase();
      if (!q) return true;
      const hay = [r.title, r.description, (r.tags || []).join(' '), (r.ingredients || []).map((i) => i.name).join(' ')]
        .join(' ').toLowerCase();
      return q.split(/\s+/).every((w) => hay.includes(w));
    }

    function renderList() {
      list.textContent = '';
      const items = state.recipes.filter(matches).sort((a, b) => a.title.localeCompare(b.title));
      if (!items.length) {
        list.appendChild(h('div', { class: 'empty' },
          h('div', { class: 'big-emoji' }, '🍳'),
          h('p', null, state.recipes.length ? 'No recipes match your search.' : 'No recipes yet. Tap + to add your first one.')));
        return;
      }
      items.forEach((r) => {
        list.appendChild(h('div', { class: 'card recipe-card' },
          h('a', { href: '#/recipe/' + r.id, style: null, class: 'title-link', 'aria-label': 'Open ' + r.title },
            h('h3', null, r.title),
            r.description ? h('p', null, r.description) : null,
            h('div', { class: 'small-text muted' }, metaLine(r)),
            accessBadge(r)),
          h('div', { class: 'row wrap between' },
            h('div', null, tagEls(r)),
            h('div', { class: 'row' },
              h('button', { class: 'btn small', type: 'button', onclick: () => { addToPlan(r.id); toast('Added to plan: ' + r.title); } }, '＋ Plan'),
              h('button', { class: 'btn small primary', type: 'button', onclick: () => go('#/cook/' + r.id + '/' + r.servings + '/new') }, '▶ Cook')))));
      });
    }

    app.append(search, scopes, chips, list,
      h('button', { class: 'fab', type: 'button', 'aria-label': 'Add recipe', onclick: () => go('#/edit/new') }, '+'));
    renderScopes();
    renderChips();
    renderList();
  }

  function accessBadge(r) {
    if (r.access === 'owner') return r.sharedCount ? h('div', { class: 'small-text muted' }, '👥 Shared with ' + r.sharedCount) : null;
    return h('div', { class: 'small-text muted' }, (r.access === 'edit' ? '✏️ You can edit' : '👁 View only') + ' · from ' + r.ownerName);
  }

  /* =============================== recipe detail =============================== */
  function viewRecipe(app, id) {
    const r = recipeById(id);
    if (!r) return notFound(app);
    setChrome({ title: 'Recipe', nav: 'recipes', back: true });
    let servings = r.servings;
    const body = h('div');

    function draw() {
      body.textContent = '';
      const f = R.factorFor(r, servings);
      body.append(
        h('h2', null, 'Ingredients'),
        h('ul', { class: 'ing-list' }, r.ingredients.map((ing) =>
          h('li', null,
            h('span', { class: 'qty' }, R.fmtAmount(ing.amount * f, ing.unit)),
            h('span', null, ing.name, ing.prep ? h('div', { class: 'prep' }, ing.prep) : null)))),
        h('h2', null, 'Method'),
        h('ol', { class: 'step-list' }, r.steps.map((s, i) =>
          h('li', null,
            h('span', { class: 'step-num' }, String(i + 1)),
            h('div', null,
              s.title ? h('b', null, s.title) : null,
              h('div', null, stepNodes(s.text, r.ingredients, f)),
              s.timerSeconds ? h('div', { class: 'step-time' }, '⏱ ' + R.fmtDuration(s.timerSeconds)) : null)))),
        r.notes ? h('div', { class: 'notes' }, h('b', null, 'Chef’s tips: '), r.notes) : null);
    }

    const saved = loadCook();
    const resumable = saved && saved.recipeId === r.id && Date.now() - saved.updatedAt < 4 * 3600 * 1000;

    app.append(
      h('h2', { class: 'detail-title' }, r.title),
      r.description ? h('p', { class: 'muted' }, r.description) : null,
      h('div', null, tagEls(r)),
      h('div', { class: 'row between' },
        h('div', null, h('div', { class: 'small-text muted' }, 'Servings'),
          stepper(servings, 1, 50, (v) => { servings = v; draw(); })),
        h('div', { class: 'small-text muted' }, R.totalSeconds(r) ? '⏱ ' + R.fmtDuration(R.totalSeconds(r)) + ' of timers' : '')),
      h('div', { class: 'stack', style: null },
        h('div', { class: 'row' },
          h('button', { class: 'btn primary big', type: 'button', onclick: () => go('#/cook/' + r.id + '/' + servings + '/new') }, '▶ Start cooking')),
        resumable ? h('button', { class: 'btn big', type: 'button', onclick: () => go('#/cook/' + r.id + '/' + saved.servings + '/resume') },
          'Resume (step ' + (saved.idx + 1) + ' of ' + r.steps.length + ')') : null,
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn small', type: 'button', onclick: () => { addToPlan(r.id); state.plan.items[state.plan.items.length - 1].servings = servings; savePlan(); toast('Added to plan'); } }, '＋ Add to plan'),
          h('button', { class: 'btn small', type: 'button', onclick: () => copyOrShow(R.recipeToText(r, servings), 'recipe') }, 'Copy for WhatsApp'),
          r.access === 'owner' ? h('button', { class: 'btn small', type: 'button', onclick: () => openShare(r) }, '👥 Share') : null,
          canEdit(r) ? h('button', { class: 'btn small', type: 'button', onclick: () => go('#/edit/' + r.id) }, 'Edit') : null,
          r.access !== 'owner' ? h('button', { class: 'btn small', type: 'button', onclick: () => copyRecipe(r) }, 'Save a copy') : null,
          r.access !== 'owner' ? h('button', { class: 'btn small danger', type: 'button', onclick: () => leaveShare(r) }, 'Remove from my list') : null,
          r.access === 'owner' ? h('button', { class: 'btn small danger', type: 'button', onclick: () => deleteRecipe(r) }, 'Delete') : null)),
      accessBadge(r) && r.access !== 'owner' ? h('p', { class: 'muted small-text' }, r.access === 'edit' ? 'Shared by ' + r.ownerName + '. You can edit this recipe.' : 'Shared by ' + r.ownerName + '. View only: you can cook it, plan it, or save your own copy.') : null,
      body);
    draw();
  }

  async function deleteRecipe(r) {
    if (!confirm('Delete "' + r.title + '"? This cannot be undone.')) return;
    try {
      await api('/recipes/' + r.id, 'DELETE');
      state.recipes = state.recipes.filter((x) => x.id !== r.id);
      state.plan.items = state.plan.items.filter((i) => i.recipeId !== r.id);
      updateBadge();
      toast('Recipe deleted');
      go('#/recipes');
    } catch (e) { toast(e.message, true); }
  }

  async function copyRecipe(r) {
    try {
      const c = await api('/recipes/' + r.id + '/copy', 'POST');
      state.recipes.push(c);
      toast('Saved a copy to your recipes');
      go('#/recipe/' + c.id);
    } catch (e) { toast(e.message, true); }
  }

  async function leaveShare(r) {
    if (!confirm('Remove "' + r.title + '" from your list? The owner keeps it.')) return;
    try {
      await api('/recipes/' + r.id + '/shares/' + state.user.id, 'DELETE');
      state.recipes = state.recipes.filter((x) => x.id !== r.id);
      state.plan.items = state.plan.items.filter((i) => i.recipeId !== r.id);
      updateBadge();
      go('#/recipes');
    } catch (e) { toast(e.message, true); }
  }

  function notFound(app) {
    setChrome({ title: 'Not found', nav: 'recipes', back: true });
    app.append(h('div', { class: 'empty' }, h('div', { class: 'big-emoji' }, '🤷'), h('p', null, 'That page or recipe could not be found.'),
      h('a', { class: 'btn', href: '#/recipes' }, 'Back to recipes')));
  }

  /* =============================== add / edit =============================== */
  function viewEdit(app, id) {
    const isNew = id === 'new';
    const existing = isNew ? null : recipeById(id);
    if (!isNew && (!existing || !canEdit(existing))) return notFound(app);
    setChrome({ title: isNew ? 'New recipe' : 'Edit recipe', nav: 'recipes', back: true });

    const draft = existing ? clone(existing) : { title: '', description: '', servings: 4, tags: [], ingredients: [], steps: [], notes: '' };
    let tagsText = (draft.tags || []).join(', ');
    const form = h('div');

    function nextIngId() {
      let n = 1;
      const used = new Set(draft.ingredients.map((i) => i.id));
      while (used.has('i' + n)) n++;
      return 'i' + n;
    }

    function move(arr, i, d) {
      const j = i + d;
      if (j < 0 || j >= arr.length) return;
      [arr[i], arr[j]] = [arr[j], arr[i]];
      draw();
    }

    function draw() {
      form.textContent = '';
      form.append(
        h('label', { class: 'field' }, h('span', null, 'Title'),
          h('input', { type: 'text', value: draft.title, maxlength: '120', placeholder: 'e.g. Chana Masala', oninput: (e) => { draft.title = e.target.value; } })),
        h('label', { class: 'field' }, h('span', null, 'Short description'),
          h('input', { type: 'text', value: draft.description, maxlength: '500', oninput: (e) => { draft.description = e.target.value; } })),
        h('div', { class: 'row' },
          h('label', { class: 'field grow' }, h('span', null, 'Serves'),
            h('input', { type: 'number', min: '1', max: '50', inputmode: 'numeric', value: String(draft.servings), oninput: (e) => { draft.servings = Math.max(1, parseInt(e.target.value, 10) || 1); } })),
          h('label', { class: 'field grow' }, h('span', null, 'Tags (comma separated)'),
            h('input', { type: 'text', value: tagsText, placeholder: 'vegetarian, curry', oninput: (e) => { tagsText = e.target.value; } }))));

      form.append(h('h2', null, 'Ingredients'));
      draft.ingredients.forEach((ing, i) => {
        form.append(h('div', { class: 'edit-row' },
          h('div', { class: 'row' },
            h('input', { class: 'amt', type: 'text', inputmode: 'decimal', value: ing.amount ? String(ing.amount) : '', placeholder: 'Qty', 'aria-label': 'Quantity', oninput: (e) => { ing.amount = parseAmount(e.target.value); } }),
            h('select', { class: 'unit', 'aria-label': 'Unit', value: ing.unit, onchange: (e) => { ing.unit = e.target.value; } },
              R.UNITS.map((u) => h('option', { value: u }, u === '' ? '–' : u))),
            h('input', { type: 'text', class: 'grow', value: ing.name, placeholder: 'Ingredient', 'aria-label': 'Ingredient name', oninput: (e) => { ing.name = e.target.value; } })),
          h('div', { class: 'row' },
            h('input', { type: 'text', class: 'grow', value: ing.prep || '', placeholder: 'Note (e.g. chopped)', 'aria-label': 'Note', oninput: (e) => { ing.prep = e.target.value; } }),
            h('button', { class: 'btn small mini', type: 'button', 'aria-label': 'Move up', onclick: () => move(draft.ingredients, i, -1) }, '▲'),
            h('button', { class: 'btn small mini', type: 'button', 'aria-label': 'Move down', onclick: () => move(draft.ingredients, i, 1) }, '▼'),
            h('button', { class: 'btn small mini danger', type: 'button', 'aria-label': 'Remove ingredient', onclick: () => { draft.ingredients.splice(i, 1); draw(); } }, '✕'))));
      });
      form.append(h('button', { class: 'btn', type: 'button', onclick: () => { draft.ingredients.push({ id: nextIngId(), name: '', amount: 0, unit: '', prep: '' }); draw(); } }, '＋ Add ingredient'));

      form.append(h('h2', null, 'Method'),
        h('p', { class: 'muted small-text' }, 'Use “Insert ingredient” so quantities scale with servings. Set minutes to get a timer in cooking mode.'));
      draft.steps.forEach((st, i) => {
        const ta = h('textarea', { rows: 3, placeholder: 'What to do in this step', 'aria-label': 'Step instructions', oninput: (e) => { st.text = e.target.value; preview.textContent = R.stepPlainText(st.text, draft.ingredients, 1); } });
        ta.value = st.text;
        const preview = h('div', { class: 'small-text muted' }, R.stepPlainText(st.text, draft.ingredients, 1));
        const insert = h('select', { 'aria-label': 'Insert ingredient', onchange: (e) => {
          const token = e.target.value;
          if (!token) return;
          const pos = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
          ta.value = ta.value.slice(0, pos) + '{' + token + '}' + ta.value.slice(ta.selectionEnd == null ? pos : ta.selectionEnd);
          st.text = ta.value;
          preview.textContent = R.stepPlainText(st.text, draft.ingredients, 1);
          e.target.value = '';
        } },
        h('option', { value: '' }, 'Insert ingredient…'),
        draft.ingredients.filter((x) => x.name.trim()).map((x) => h('option', { value: x.id }, x.name)));
        form.append(h('div', { class: 'edit-row' },
          h('div', { class: 'row' },
            h('span', { class: 'step-num' }, String(i + 1)),
            h('input', { type: 'text', class: 'grow', value: st.title || '', placeholder: 'Step title', 'aria-label': 'Step title', oninput: (e) => { st.title = e.target.value; } })),
          ta, preview,
          h('div', { class: 'row' },
            insert,
            h('input', { type: 'number', min: '0', step: '0.5', inputmode: 'decimal', class: 'amt', value: st.timerSeconds ? String(parseFloat((st.timerSeconds / 60).toFixed(2))) : '', placeholder: 'min', 'aria-label': 'Timer minutes', oninput: (e) => { st.timerSeconds = Math.round((parseFloat(e.target.value) || 0) * 60); } })),
          h('div', { class: 'row' },
            h('span', { class: 'muted small-text grow' }, 'Timer in minutes (optional)'),
            h('button', { class: 'btn small mini', type: 'button', 'aria-label': 'Move step up', onclick: () => move(draft.steps, i, -1) }, '▲'),
            h('button', { class: 'btn small mini', type: 'button', 'aria-label': 'Move step down', onclick: () => move(draft.steps, i, 1) }, '▼'),
            h('button', { class: 'btn small mini danger', type: 'button', 'aria-label': 'Remove step', onclick: () => { draft.steps.splice(i, 1); draw(); } }, '✕'))));
      });
      form.append(h('button', { class: 'btn', type: 'button', onclick: () => { draft.steps.push({ title: '', text: '', timerSeconds: 0 }); draw(); } }, '＋ Add step'));

      form.append(
        h('label', { class: 'field' }, h('span', null, 'Notes / tips'),
          h('textarea', { rows: 3, oninput: (e) => { draft.notes = e.target.value; } }, draft.notes || '')),
        h('div', { class: 'stack', style: null },
          h('button', { class: 'btn primary big', type: 'button', onclick: save }, 'Save recipe'),
          h('button', { class: 'btn big', type: 'button', onclick: () => history.back() }, 'Cancel')));
    }

    async function save() {
      const payload = {
        title: draft.title.trim(),
        description: (draft.description || '').trim(),
        servings: draft.servings,
        tags: tagsText.split(',').map((t) => t.trim()).filter(Boolean),
        ingredients: draft.ingredients.filter((i) => i.name.trim()).map((i) => ({ id: i.id, name: i.name.trim(), amount: Number(i.amount) || 0, unit: i.unit || '', prep: (i.prep || '').trim() })),
        steps: draft.steps.filter((s) => s.text.trim()).map((s) => ({ title: (s.title || '').trim(), text: s.text.trim(), timerSeconds: Number(s.timerSeconds) || 0 })),
        notes: (draft.notes || '').trim(),
      };
      if (!payload.title) { toast('Please add a title', true); return; }
      if (!payload.ingredients.length) { toast('Add at least one ingredient', true); return; }
      if (!payload.steps.length) { toast('Add at least one step', true); return; }
      try {
        let saved;
        if (isNew) {
          saved = await api('/recipes', 'POST', payload);
          state.recipes.push(saved);
        } else {
          saved = await api('/recipes/' + id, 'PUT', payload);
          state.recipes = state.recipes.map((r) => (r.id === id ? saved : r));
        }
        toast('Recipe saved');
        go('#/recipe/' + saved.id);
      } catch (e) { toast(e.message, true); }
    }

    app.append(form);
    draw();
  }

  /* =============================== plan =============================== */
  function viewPlan(app) {
    setChrome({ title: 'Meal plan', nav: 'plan' });
    const wrap = h('div');
    app.append(wrap);

    function draw() {
      wrap.textContent = '';
      const items = state.plan.items.slice().sort((a, b) => {
        const da = a.day ? R.DAYS.indexOf(a.day) : 99;
        const db = b.day ? R.DAYS.indexOf(b.day) : 99;
        return da - db;
      });
      const valid = items.filter((i) => recipeById(i.recipeId));

      wrap.append(h('button', { class: 'btn primary big', type: 'button', onclick: openPicker }, '＋ Add recipe to plan'));

      if (!valid.length) {
        wrap.append(h('div', { class: 'empty' }, h('div', { class: 'big-emoji' }, '📅'),
          h('p', null, 'Nothing planned yet. Add the recipes you want to cook next week and I will build your shopping list.')));
        return;
      }

      valid.forEach((it) => {
        const r = recipeById(it.recipeId);
        wrap.append(h('div', { class: 'card plan-item' },
          h('h3', null, h('a', { href: '#/recipe/' + r.id }, r.title)),
          h('div', { class: 'row wrap between' },
            h('div', null, h('div', { class: 'small-text muted' }, 'Servings'),
              stepper(it.servings, 1, 100, (v) => { it.servings = v; savePlan(); })),
            h('label', { class: 'small-text muted' }, 'Day',
              h('div', null, h('select', { 'aria-label': 'Day', value: it.day || '', onchange: (e) => { it.day = e.target.value; savePlan(); draw(); } },
                h('option', { value: '' }, 'Any day'),
                R.DAYS.map((d) => h('option', { value: d }, d)))))),
          h('div', { class: 'row', style: null },
            h('button', { class: 'btn small primary', type: 'button', onclick: () => go('#/cook/' + r.id + '/' + it.servings + '/new') }, '▶ Cook'),
            h('button', { class: 'btn small danger', type: 'button', onclick: () => { state.plan.items = state.plan.items.filter((x) => x.id !== it.id); savePlan(); draw(); } }, 'Remove'))));
      });

      const list = R.buildShoppingList(valid, state.recipes);
      wrap.append(
        h('div', { class: 'card', style: null },
          h('div', { class: 'muted' }, valid.length + (valid.length === 1 ? ' meal' : ' meals') + ' · ' + list.length + ' items to buy'),
          h('div', { class: 'stack' },
            h('button', { class: 'btn primary big', type: 'button', onclick: () => go('#/shop') }, '🛒 View shopping list'),
            h('button', { class: 'btn danger', type: 'button', onclick: () => { if (confirm('Clear the whole plan?')) { state.plan = { items: [], checked: {} }; savePlan(); draw(); } } }, 'Clear plan'))));
    }

    function openPicker() {
      let q = '';
      const listEl = h('div');
      const counts = () => {
        const m = {};
        state.plan.items.forEach((i) => { m[i.recipeId] = (m[i.recipeId] || 0) + 1; });
        return m;
      };
      function drawList() {
        listEl.textContent = '';
        const c = counts();
        state.recipes
          .filter((r) => !q || (r.title + ' ' + (r.tags || []).join(' ')).toLowerCase().includes(q))
          .sort((a, b) => a.title.localeCompare(b.title))
          .forEach((r) => {
            listEl.append(h('div', { class: 'edit-row row between' },
              h('div', { class: 'grow' }, h('b', null, r.title), h('div', { class: 'small-text muted' }, metaLine(r) + (c[r.id] ? ' · in plan ×' + c[r.id] : ''))),
              h('button', { class: 'btn small primary', type: 'button', onclick: () => { addToPlan(r.id); drawList(); draw(); } }, '＋ Add')));
          });
        if (!listEl.childNodes.length) listEl.append(h('p', { class: 'muted' }, 'No recipes found.'));
      }
      const close = openSheet(h('div', null,
        h('h2', null, 'Add to plan'),
        h('input', { type: 'search', placeholder: 'Search recipes', 'aria-label': 'Search recipes', oninput: (e) => { q = e.target.value.trim().toLowerCase(); drawList(); } }),
        listEl,
        h('div', { class: 'stack', style: null }, h('button', { class: 'btn primary big', type: 'button', onclick: () => close() }, 'Done'))));
      drawList();
    }

    draw();
  }

  /* =============================== shopping list =============================== */
  function viewShop(app) {
    setChrome({ title: 'Shopping list', nav: 'shop' });
    const valid = state.plan.items.filter((i) => recipeById(i.recipeId));
    if (!valid.length) {
      app.append(h('div', { class: 'empty' }, h('div', { class: 'big-emoji' }, '🛒'),
        h('p', null, 'Your shopping list is empty. Plan some meals first.'),
        h('a', { class: 'btn primary', href: '#/plan' }, 'Plan meals')));
      return;
    }
    const list = R.buildShoppingList(valid, state.recipes);
    const titles = Array.from(new Set(valid.map((i) => recipeById(i.recipeId).title)));
    const summary = h('div', { class: 'muted' });
    const body = h('div');

    function updateSummary() {
      const done = list.filter((i) => state.plan.checked[i.key]).length;
      summary.textContent = done + ' of ' + list.length + ' items ticked';
    }

    function draw() {
      body.textContent = '';
      R.groupByAisle(list).forEach((g) => {
        body.append(h('div', { class: 'aisle' }, h('h2', null, g.aisle),
          g.items.map((it) => {
            const checked = !!state.plan.checked[it.key];
            const row = h('label', { class: 'shop-item' + (checked ? ' done' : '') },
              h('input', { type: 'checkbox', checked, onchange: (e) => {
                if (e.target.checked) state.plan.checked[it.key] = true; else delete state.plan.checked[it.key];
                row.classList.toggle('done', e.target.checked);
                updateSummary();
                savePlan();
              } }),
              h('div', { class: 'what' },
                h('span', { class: 'qty' }, it.qty + ' '), it.name,
                h('div', { class: 'for' }, it.recipes.join(' · '))));
            return row;
          })));
      });
      updateSummary();
    }

    app.append(
      summary,
      h('div', { class: 'row wrap', style: null },
        h('button', { class: 'btn small primary', type: 'button', onclick: () => copyOrShow(R.shoppingToText(list, state.plan.checked, { recipeTitles: titles, skipChecked: true }), 'shopping list') }, 'Copy for WhatsApp'),
        navigator.share ? h('button', { class: 'btn small', type: 'button', onclick: () => navigator.share({ title: 'Shopping list', text: R.shoppingToText(list, state.plan.checked, { recipeTitles: titles, skipChecked: true }) }).catch(() => {}) }, 'Share') : null,
        h('button', { class: 'btn small', type: 'button', onclick: () => { state.plan.checked = {}; savePlan(); draw(); } }, 'Untick all')),
      body,
      h('p', { class: 'muted small-text' }, 'Quantities are added up across your planned meals. Counted items such as onions are rounded up. Water is left off.'));
    draw();
  }

  /* =============================== sharing =============================== */
  const inviteUrl = (token) => location.origin + '/#/invite/' + token;

  function linkBlock(url, message, subject, email) {
    const wa = 'https://wa.me/' + (email ? '' : '') + '?text=' + encodeURIComponent(message + '\n' + url);
    const mail = 'mailto:' + (email || '') + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(message + '\n\n' + url);
    return h('div', { class: 'link-block' },
      h('input', { type: 'text', readonly: true, value: url, 'aria-label': 'Invite link', onfocus: (e) => e.target.select() }),
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn small primary', href: wa, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp'),
        h('a', { class: 'btn small primary', href: mail }, 'Email'),
        h('button', { class: 'btn small', type: 'button', onclick: async () => { toast((await copyText(url)) ? 'Link copied' : 'Press and hold the link to copy it'); } }, 'Copy link'),
        navigator.share ? h('button', { class: 'btn small', type: 'button', onclick: () => navigator.share({ title: subject, text: message, url }).catch(() => {}) }, 'More…') : null),
      h('p', { class: 'muted small-text' }, 'The link works once and expires in 14 days. Anyone who opens it can join, so send it only to the person you mean.'));
  }

  const permLabel = (p) => (p === 'edit' ? 'Can edit' : 'View only');

  function permSelect(value, onchange, label) {
    return h('select', { 'aria-label': label || 'Permission', value, onchange: (e) => onchange(e.target.value) },
      h('option', { value: 'view' }, 'View only'), h('option', { value: 'edit' }, 'Can edit'));
  }

  async function openShare(r) {
    const body = h('div', { class: 'stack' });
    const close = openSheet(h('div', null, h('h2', null, 'Share “' + r.title + '”'), body));
    let emailVal = '';
    let emailPerm = 'view';
    let linkPerm = 'view';
    let linkOut = null;

    async function draw() {
      let info;
      try { info = await api('/recipes/' + r.id + '/shares'); } catch (e) { toast(e.message, true); close(); return; }
      r.sharedCount = info.shares.length;
      body.textContent = '';

      body.append(h('h3', null, 'People with access'));
      if (!info.shares.length) body.append(h('p', { class: 'muted small-text' }, 'Only you, for now. Recipes are private until you share them.'));
      info.shares.forEach((s) => body.append(h('div', { class: 'edit-row row between wrap' },
        h('div', { class: 'grow' }, h('b', null, s.name), h('div', { class: 'small-text muted' }, s.email)),
        permSelect(s.permission, async (v) => { try { await api('/recipes/' + r.id + '/shares/' + s.userId, 'PUT', { permission: v }); toast('Updated'); } catch (e) { toast(e.message, true); } }),
        h('button', { class: 'btn small danger', type: 'button', onclick: async () => { try { await api('/recipes/' + r.id + '/shares/' + s.userId, 'DELETE'); draw(); } catch (e) { toast(e.message, true); } } }, 'Remove'))));

      const emailIn = h('input', { type: 'email', inputmode: 'email', autocomplete: 'off', placeholder: 'friend@example.com', value: emailVal, 'aria-label': 'Their email', oninput: (e) => { emailVal = e.target.value; } });
      body.append(h('h3', null, 'Share with someone by email'),
        h('p', { class: 'muted small-text' }, 'If they already have an account the recipe appears in their list straight away. If not, you get a link to send them.'),
        emailIn,
        h('div', { class: 'row' }, permSelect(emailPerm, (v) => { emailPerm = v; }),
          h('button', { class: 'btn primary grow', type: 'button', onclick: async () => {
            try {
              const res = await api('/recipes/' + r.id + '/shares', 'POST', { email: emailVal.trim(), permission: emailPerm });
              if (res.status === 'shared') { toast('Shared with ' + res.user.name); emailVal = ''; linkOut = null; draw(); return; }
              linkOut = { url: inviteUrl(res.token), email: emailVal.trim(), perm: emailPerm };
              emailVal = '';
              draw();
            } catch (e) { toast(e.message, true); }
          } }, 'Share')));

      body.append(h('h3', null, 'Or send a link (WhatsApp, email…)'),
        h('div', { class: 'row' }, permSelect(linkPerm, (v) => { linkPerm = v; }),
          h('button', { class: 'btn primary grow', type: 'button', onclick: async () => {
            try {
              const res = await api('/recipes/' + r.id + '/invites', 'POST', { permission: linkPerm });
              linkOut = { url: inviteUrl(res.token), email: '', perm: linkPerm };
              draw();
            } catch (e) { toast(e.message, true); }
          } }, 'Create link')));

      if (linkOut) {
        const msg = state.user.name + ' shared the recipe “' + r.title + '” with you on Recipe Planner (' + permLabel(linkOut.perm).toLowerCase() + ').';
        body.append(h('p', null, h('b', null, 'Link ready (' + permLabel(linkOut.perm).toLowerCase() + ')')),
          linkBlock(linkOut.url, msg, state.user.name + ' shared a recipe with you', linkOut.email));
      }

      if (info.invites.length) {
        body.append(h('h3', null, 'Unused links'));
        info.invites.forEach((iv) => body.append(h('div', { class: 'edit-row row between' },
          h('div', { class: 'grow small-text' }, permLabel(iv.permission) + (iv.email ? ' · for ' + iv.email : '') + ' · expires ' + new Date(iv.expiresAt).toLocaleDateString()),
          h('button', { class: 'btn small danger', type: 'button', onclick: async () => { try { await api('/invites/' + iv.id, 'DELETE'); draw(); } catch (e) { toast(e.message, true); } } }, 'Revoke'))));
      }

      body.append(h('button', { class: 'btn big', type: 'button', onclick: () => { close(); render(); } }, 'Done'));
    }
    draw();
  }

  /* =============================== settings =============================== */
  function openSettings() {
    const file = h('input', { type: 'file', accept: 'application/json,.json', hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        const data = JSON.parse(await f.text());
        const res = await api('/import', 'POST', { recipes: data.recipes });
        await loadAll();
        toast('Imported. You now own ' + res.count + ' recipes.');
        close();
        render();
      } catch (err) { toast('Import failed: ' + err.message, true); }
    } });

    const nameIn = h('input', { type: 'text', value: state.user.name, maxlength: '60', 'aria-label': 'Your name' });
    const pwBox = h('div', { class: 'stack' });
    const inviteBox = h('div', { class: 'stack' });
    const adminBox = h('div', { class: 'stack' });

    function drawPw() {
      pwBox.textContent = '';
      pwBox.append(h('button', { class: 'btn big', type: 'button', onclick: () => {
        pwBox.textContent = '';
        const cur = h('input', { type: 'password', autocomplete: 'current-password', placeholder: 'Current password', 'aria-label': 'Current password' });
        const nw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'New password (10+ characters)', 'aria-label': 'New password' });
        pwBox.append(cur, nw, h('button', { class: 'btn primary big', type: 'button', onclick: async () => {
          try { await api('/account/password', 'POST', { current: cur.value, password: nw.value }); toast('Password changed. Other devices were logged out.'); drawPw(); }
          catch (e) { toast(e.message, true); }
        } }, 'Save new password'));
      } }, 'Change password'));
    }
    drawPw();

    inviteBox.append(h('button', { class: 'btn big', type: 'button', onclick: async () => {
      try {
        const res = await api('/invites', 'POST');
        inviteBox.textContent = '';
        inviteBox.append(h('p', null, h('b', null, 'Invite link for a new person')),
          linkBlock(inviteUrl(res.token), state.user.name + ' invited you to Recipe Planner.', state.user.name + ' invited you to Recipe Planner', ''));
      } catch (e) { toast(e.message, true); }
    } }, '✉ Invite someone to the app'));

    async function drawAdmin() {
      let users;
      try { users = await api('/admin/users'); } catch (e) { return; }
      adminBox.textContent = '';
      adminBox.append(h('h3', null, 'People (' + users.length + ')'));
      users.forEach((u) => adminBox.append(h('div', { class: 'edit-row' },
        h('div', null, h('b', null, u.name), u.role === 'admin' ? ' (admin)' : '', h('div', { class: 'small-text muted' }, u.email + ' · ' + u.recipeCount + ' recipes')),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn small', type: 'button', onclick: async () => {
            try {
              const res = await api('/admin/users/' + u.id + '/reset', 'POST');
              adminBox.append(h('p', null, h('b', null, 'Reset link for ' + res.name + ' (24 hours)')),
                linkBlock(location.origin + '/#/reset/' + res.token, 'Use this link to set a new Recipe Planner password.', 'Reset your Recipe Planner password', u.email));
            } catch (e) { toast(e.message, true); }
          } }, 'Reset password'),
          u.id !== state.user.id ? h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
            if (!confirm('Remove ' + u.name + '? Their recipes are moved to your account.')) return;
            try { await api('/admin/users/' + u.id, 'DELETE'); toast('Removed'); drawAdmin(); } catch (e) { toast(e.message, true); }
          } }, 'Remove') : null))));
    }
    if (state.user.role === 'admin') drawAdmin();

    const close = openSheet(h('div', { class: 'stack' },
      h('h2', null, 'Account'),
      h('div', { class: 'small-text muted' }, 'Signed in as ' + state.user.email),
      h('div', { class: 'row' }, nameIn, h('button', { class: 'btn', type: 'button', onclick: async () => {
        try { const r = await api('/account', 'PUT', { name: nameIn.value }); state.user = r.user; toast('Name saved'); } catch (e) { toast(e.message, true); }
      } }, 'Save')),
      pwBox,
      inviteBox,
      adminBox,
      h('h2', null, 'Backup'),
      h('a', { class: 'btn big', href: '/api/export', download: 'recipe-planner-backup.json' }, '⬇ Export my recipes (JSON)'),
      h('button', { class: 'btn big', type: 'button', onclick: () => file.click() }, '⬆ Import backup (merge)'),
      file,
      h('button', { class: 'btn big', type: 'button', onclick: async () => {
        try {
          const res = await api('/restore-starters', 'POST');
          await loadAll();
          toast(res.added ? 'Restored ' + res.added + ' starter recipe(s)' : 'All starter recipes are already here');
          close();
          render();
        } catch (e) { toast(e.message, true); }
      } }, 'Restore starter recipes'),
      h('p', { class: 'muted small-text' }, 'Tip: on your phone use “Add to Home Screen” to open this like an app. Your recipes are private to your account until you share them.'),
      h('button', { class: 'btn danger big', type: 'button', onclick: logout }, 'Log out'),
      h('button', { class: 'btn primary big', type: 'button', onclick: () => close() }, 'Close')));
  }

  async function logout() {
    try { await api('/logout', 'POST'); } catch (e) { /* ignore */ }
    resetClientState();
    $('#sheet-root').textContent = '';
    document.body.classList.add('auth');
    go('#/login');
    render();
  }

  /* =============================== sign-in screens =============================== */
  function authShell(app, title, subtitle, ...children) {
    document.title = title + ' · Recipe Planner';
    app.append(h('div', { class: 'auth-card' },
      h('div', { class: 'big-emoji' }, '🍲'),
      h('h1', null, title),
      subtitle ? h('p', { class: 'muted' }, subtitle) : null,
      children));
  }

  function field(label, input) { return h('label', { class: 'field' }, h('span', null, label), input); }

  function onEnter(fn) { return (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } }; }

  function afterAuth(user, recipeId) {
    state.user = user;
    state.setupRequired = false;
    state.loaded = false;
    let pending = null;
    try { pending = sessionStorage.getItem('rp-invite'); sessionStorage.removeItem('rp-invite'); } catch (e) { /* ignore */ }
    document.body.classList.remove('auth');
    if (recipeId) go('#/recipe/' + recipeId);
    else if (pending) go('#/invite/' + pending);
    else go('#/recipes');
    render();
  }

  function viewLogin(app) {
    const email = h('input', { type: 'email', autocomplete: 'username', inputmode: 'email', autocapitalize: 'none', onkeydown: onEnter(submit) });
    const pw = h('input', { type: 'password', autocomplete: 'current-password', onkeydown: onEnter(submit) });
    const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
    async function submit() {
      err.hidden = true;
      try { const res = await api('/login', 'POST', { email: email.value, password: pw.value }); afterAuth(res.user); }
      catch (e) { err.textContent = e.message; err.hidden = false; }
    }
    authShell(app, 'Recipe Planner', 'Log in to see your recipes.',
      field('Email', email), field('Password', pw), err,
      h('button', { class: 'btn primary big', type: 'button', onclick: submit }, 'Log in'),
      state.setupRequired ? h('a', { class: 'btn big', href: '#/register' }, 'Create the first account') : null,
      h('p', { class: 'muted small-text' }, 'Forgot your password? Ask whoever runs this site for a reset link.'));
  }

  function viewRegister(app, token) {
    const first = !token;
    const name = h('input', { type: 'text', autocomplete: 'name', maxlength: '60' });
    const email = h('input', { type: 'email', autocomplete: 'username', inputmode: 'email', autocapitalize: 'none' });
    const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'At least 10 characters' });
    const code = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', placeholder: 'XXXX-XXXX-XXXX' });
    const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
    async function submit() {
      err.hidden = true;
      try {
        const res = await api('/register', 'POST', { name: name.value, email: email.value, password: pw.value, setupCode: first ? code.value : undefined, invite: token });
        afterAuth(res.user, res.recipeId);
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    }
    if (first && !state.setupRequired) { go('#/login'); return; }
    authShell(app, first ? 'Create the first account' : 'Create your account',
      first ? 'This account becomes the admin and owns all the starter recipes. You need the setup code from the server (see the README).' : 'You were invited to Recipe Planner.',
      first ? field('Setup code', code) : null,
      field('Your name', name), field('Email', email), field('Password', pw), err,
      h('button', { class: 'btn primary big', type: 'button', onclick: submit }, 'Create account'),
      h('a', { class: 'btn big', href: '#/login' }, 'I already have an account'));
  }

  async function viewInvite(app, token) {
    let info;
    try { info = await api('/invites/' + encodeURIComponent(token)); } catch (e) {
      authShell(app, 'Link not valid', e.message, h('a', { class: 'btn primary big', href: '#/login' }, 'Go to log in'));
      return;
    }
    const what = info.recipeTitle
      ? info.inviter + ' wants to share “' + info.recipeTitle + '” with you (' + permLabel(info.permission).toLowerCase() + ').'
      : info.inviter + ' invited you to join Recipe Planner.';
    if (state.user) {
      if (!info.recipeTitle) { authShell(app, 'You are already signed in', 'This link is for creating a new account.', h('a', { class: 'btn primary big', href: '#/recipes' }, 'Go to my recipes')); return; }
      authShell(app, 'Accept shared recipe', what + ' You are signed in as ' + state.user.name + '.',
        h('button', { class: 'btn primary big', type: 'button', onclick: async () => {
          try { const res = await api('/invites/' + encodeURIComponent(token) + '/accept', 'POST', {}); state.loaded = false; toast('Added to your recipes'); go('#/recipe/' + res.recipeId); }
          catch (e) { toast(e.message, true); }
        } }, 'Add to my recipes'),
        h('a', { class: 'btn big', href: '#/recipes' }, 'Not now'));
      return;
    }
    try { sessionStorage.setItem('rp-invite', token); } catch (e) { /* ignore */ }
    authShell(app, 'You have been invited', what,
      h('a', { class: 'btn primary big', href: '#/join/' + token }, 'Create an account'),
      h('a', { class: 'btn big', href: '#/login' }, 'I already have an account'));
  }

  async function viewReset(app, token) {
    let info;
    try { info = await api('/reset/' + encodeURIComponent(token)); } catch (e) {
      authShell(app, 'Link not valid', e.message, h('a', { class: 'btn primary big', href: '#/login' }, 'Go to log in'));
      return;
    }
    const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'At least 10 characters' });
    const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
    async function submit() {
      err.hidden = true;
      try { await api('/reset/' + encodeURIComponent(token), 'POST', { password: pw.value }); toast('Password changed. Please log in.'); go('#/login'); }
      catch (e) { err.textContent = e.message; err.hidden = false; }
    }
    authShell(app, 'Choose a new password', 'Hi ' + info.name + ', pick a new password.', field('New password', pw), err,
      h('button', { class: 'btn primary big', type: 'button', onclick: submit }, 'Save password'));
  }

  /* =============================== cooking mode =============================== */
  const COOK_KEY = 'rp-cook';
  let cook = null; // active session
  let tickHandle = null;
  let alarmHandle = null;
  let wakeLock = null;
  let audioCtx = null;

  function loadCook() {
    try { return JSON.parse(localStorage.getItem(COOK_KEY)); } catch (e) { return null; }
  }
  function saveCook() {
    if (!cook) return;
    try {
      localStorage.setItem(COOK_KEY, JSON.stringify({
        recipeId: cook.recipe.id, servings: cook.servings, idx: cook.idx, timers: cook.timers,
        ingChecked: cook.ingChecked, updatedAt: Date.now(),
      }));
    } catch (e) { /* storage may be unavailable */ }
  }
  function clearCook() { try { localStorage.removeItem(COOK_KEY); } catch (e) { /* ignore */ } }

  function remaining(t) { return t.endAt ? Math.max(0, (t.endAt - Date.now()) / 1000) : t.left; }

  function getTimer(idx, create) {
    let t = cook.timers[idx];
    if (!t && create) {
      const secs = Number(cook.recipe.steps[idx].timerSeconds) || 0;
      if (secs > 0) { t = cook.timers[idx] = { total: secs, left: secs, endAt: null, done: false }; }
    }
    return t;
  }

  function ensureAudio() {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      if (audioCtx.state === 'suspended') audioCtx.resume();
    } catch (e) { audioCtx = null; }
  }

  function beep() {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    [0, 0.25, 0.5].forEach((off) => {
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = 'sine';
      o.frequency.value = 880;
      g.gain.setValueAtTime(0.0001, now + off);
      g.gain.exponentialRampToValueAtTime(0.5, now + off + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, now + off + 0.2);
      o.connect(g);
      g.connect(audioCtx.destination);
      o.start(now + off);
      o.stop(now + off + 0.22);
    });
  }

  function raiseAlarm(idx) {
    cook.alarms.add(idx);
    if (navigator.vibrate) navigator.vibrate([300, 150, 300, 150, 300]);
    beep();
    if (!alarmHandle) {
      alarmHandle = setInterval(() => {
        if (!cook || !cook.alarms.size) { clearInterval(alarmHandle); alarmHandle = null; return; }
        beep();
        if (navigator.vibrate) navigator.vibrate([300, 150, 300]);
      }, 2500);
    }
    renderCookAlarms();
  }

  function dismissAlarm(idx) {
    cook.alarms.delete(idx);
    if (!cook.alarms.size && alarmHandle) { clearInterval(alarmHandle); alarmHandle = null; }
    renderCookAlarms();
  }

  function tick() {
    if (!cook) return;
    let changed = false;
    for (const [idx, t] of Object.entries(cook.timers)) {
      if (t.endAt && Date.now() >= t.endAt) {
        t.endAt = null; t.left = 0; t.done = true;
        changed = true;
        raiseAlarm(Number(idx));
      }
    }
    if (changed) { saveCook(); renderCook(); } else { updateTimerUI(); }
  }

  async function lockScreen() {
    try {
      if ('wakeLock' in navigator && !wakeLock) {
        wakeLock = await navigator.wakeLock.request('screen');
        wakeLock.addEventListener('release', () => { wakeLock = null; });
      }
    } catch (e) { wakeLock = null; }
  }
  function releaseScreen() { try { if (wakeLock) wakeLock.release(); } catch (e) { /* ignore */ } wakeLock = null; }
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && cook) { lockScreen(); tick(); } });

  function leaveCook() {
    if (!cook) return;
    clearInterval(tickHandle); tickHandle = null;
    clearInterval(alarmHandle); alarmHandle = null;
    releaseScreen();
    cook = null;
    document.body.classList.remove('cooking');
  }

  function viewCook(app, id, servingsParam, mode) {
    const recipe = recipeById(id);
    if (!recipe || !recipe.steps.length) return notFound(app);
    const servings = Math.max(1, parseInt(servingsParam, 10) || recipe.servings);
    const saved = loadCook();
    const resume = mode === 'resume' && saved && saved.recipeId === id;
    cook = {
      recipe, servings,
      idx: resume ? Math.min(saved.idx, recipe.steps.length - 1) : 0,
      timers: resume ? saved.timers || {} : {},
      ingChecked: resume ? saved.ingChecked || {} : {},
      alarms: new Set(),
      ui: {},
    };
    if (!resume) clearCook();
    // From here on a page refresh must resume this session instead of starting over.
    if (mode !== 'resume') history.replaceState(null, '', '#/cook/' + id + '/' + servings + '/resume');
    document.body.classList.add('cooking');
    document.title = recipe.title + ' · Cooking';
    ensureAudioOnFirstTouch();
    lockScreen();
    tickHandle = setInterval(tick, 250);
    renderCook();
    saveCook();
    setTimeout(tick, 0); // resumed timers may already have finished
  }

  function ensureAudioOnFirstTouch() {
    const unlock = () => { ensureAudio(); document.removeEventListener('pointerdown', unlock); };
    document.addEventListener('pointerdown', unlock);
  }

  function renderCook() {
    const app = $('#app');
    if (!cook) return;
    const { recipe, servings } = cook;
    const f = R.factorFor(recipe, servings);
    const step = recipe.steps[cook.idx];
    const last = cook.idx === recipe.steps.length - 1;
    const t = getTimer(cook.idx, true);
    app.textContent = '';

    const ui = cook.ui = {};
    ui.clock = null; ui.box = null;

    const strip = h('div', { class: 'timer-strip', 'aria-label': 'Running timers' });
    Object.entries(cook.timers).forEach(([i, tm]) => {
      if (!(tm.endAt || tm.done)) return;
      const idx = Number(i);
      if (idx === cook.idx) return;
      const chip = h('button', { class: 'timer-chip' + (tm.done ? ' done' : ''), type: 'button', 'data-idx': String(idx), onclick: () => { cook.idx = idx; saveCook(); renderCook(); } },
        'Step ' + (idx + 1) + ' · ', h('span', { class: 'chip-clock' }, tm.done ? 'done ✓' : R.fmtClock(remaining(tm))));
      strip.append(chip);
    });

    const bar = h('div', null);
    const progress = h('div', { class: 'cook-progress', role: 'progressbar', 'aria-valuemin': '1', 'aria-valuemax': String(recipe.steps.length), 'aria-valuenow': String(cook.idx + 1) }, bar);
    bar.style.width = (((cook.idx + 1) / recipe.steps.length) * 100) + '%';

    let timerBox;
    if (t) {
      const clock = h('div', { class: 'timer-clock', 'aria-live': 'off' }, t.done ? '00:00' : R.fmtClock(remaining(t)));
      ui.clock = clock;
      timerBox = h('div', { class: 'timer-box' + (t.done ? ' done' : t.endAt ? ' running' : '') },
        clock,
        h('div', { class: 'small-text muted' }, t.done ? 'Time is up!' : t.endAt ? 'Running' : 'Ready'),
        h('div', { class: 'row' },
          t.done
            ? h('button', { class: 'btn primary', type: 'button', onclick: () => { ensureAudio(); t.done = false; t.left = t.total; saveCook(); renderCook(); } }, '↺ Restart')
            : (t.endAt
              ? h('button', { class: 'btn primary', type: 'button', onclick: () => { t.left = remaining(t); t.endAt = null; saveCook(); renderCook(); } }, '⏸ Pause')
              : h('button', { class: 'btn primary', type: 'button', onclick: () => { ensureAudio(); t.endAt = Date.now() + t.left * 1000; t.done = false; saveCook(); renderCook(); } }, '▶ Start')),
          h('button', { class: 'btn', type: 'button', onclick: () => adjustTimer(t, -60) }, '−1 min'),
          h('button', { class: 'btn', type: 'button', onclick: () => adjustTimer(t, 60) }, '+1 min'),
          h('button', { class: 'btn', type: 'button', onclick: () => { t.endAt = null; t.done = false; t.left = t.total; cook.alarms.delete(cook.idx); saveCook(); renderCook(); } }, 'Reset')));
      ui.box = timerBox;
    } else {
      timerBox = h('div', { class: 'timer-box' },
        h('button', { class: 'btn', type: 'button', onclick: () => { cook.timers[cook.idx] = { total: 300, left: 300, endAt: null, done: false }; saveCook(); renderCook(); } }, '＋ Add a timer'));
    }

    const body = h('div', { class: 'cook-body' },
      h('div', { class: 'cook-step-label' }, 'Step ' + (cook.idx + 1) + ' of ' + recipe.steps.length),
      h('h2', null, step.title || 'Step ' + (cook.idx + 1)),
      h('p', { class: 'cook-text' }, stepNodes(step.text, recipe.ingredients, f)),
      timerBox);

    const view = h('div', { class: 'cook', role: 'main' },
      h('div', { class: 'cook-top' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Exit cooking mode', onclick: exitCook }, '✕'),
        h('div', { class: 'name' }, recipe.title),
        h('button', { class: 'btn small', type: 'button', onclick: openCookIngredients }, '🧂 Ingredients')),
      progress,
      strip.childNodes.length ? strip : null,
      h('div', { class: 'alarm-host' }),
      body,
      h('div', { class: 'cook-nav' },
        h('button', { class: 'btn', type: 'button', disabled: cook.idx === 0, onclick: () => goStep(-1) }, '◀ Back'),
        last
          ? h('button', { class: 'btn primary', type: 'button', onclick: finishCook }, 'Finish 🎉')
          : h('button', { class: 'btn primary', type: 'button', onclick: () => goStep(1) }, 'Next ▶')));
    app.append(view);
    ui.host = view.querySelector('.alarm-host');
    renderCookAlarms();
  }

  function adjustTimer(t, delta) {
    if (t.endAt) t.endAt += delta * 1000;
    else t.left = Math.max(1, t.left + delta);
    t.total = Math.max(1, t.total + delta);
    saveCook();
    updateTimerUI();
  }

  function renderCookAlarms() {
    if (!cook || !cook.ui.host) return;
    const host = cook.ui.host;
    host.textContent = '';
    cook.alarms.forEach((idx) => {
      const st = cook.recipe.steps[idx];
      host.append(h('div', { class: 'alarm', role: 'alert' },
        h('span', null, '⏰ Timer done: ' + (st.title || 'Step ' + (idx + 1))),
        h('button', { class: 'btn small', type: 'button', onclick: () => dismissAlarm(idx) }, 'Dismiss')));
    });
  }

  function updateTimerUI() {
    if (!cook) return;
    const t = cook.timers[cook.idx];
    if (t && cook.ui.clock) cook.ui.clock.textContent = t.done ? '00:00' : R.fmtClock(remaining(t));
    document.querySelectorAll('.timer-chip').forEach((chip) => {
      const tm = cook.timers[chip.dataset.idx];
      const c = chip.querySelector('.chip-clock');
      if (tm && c) c.textContent = tm.done ? 'done ✓' : R.fmtClock(remaining(tm));
    });
  }

  function goStep(d) {
    ensureAudio();
    cook.idx = Math.min(cook.recipe.steps.length - 1, Math.max(0, cook.idx + d));
    saveCook();
    renderCook();
    const b = $('.cook-body');
    if (b) b.scrollTop = 0;
  }

  function exitCook() {
    const running = Object.values(cook.timers).some((t) => t.endAt);
    if (running && !confirm('You have timers running. Leave cooking mode? They will keep counting and you can resume.')) return;
    const id = cook.recipe.id;
    saveCook();
    leaveCook();
    go('#/recipe/' + id);
  }

  function finishCook() {
    const id = cook.recipe.id;
    const title = cook.recipe.title;
    clearCook();
    leaveCook();
    go('#/recipe/' + id);
    toast('🎉 ' + title + ' is ready. Enjoy!');
  }

  function openCookIngredients() {
    const { recipe, servings } = cook;
    const f = R.factorFor(recipe, servings);
    const list = h('div');
    function draw() {
      list.textContent = '';
      recipe.ingredients.forEach((ing) => {
        const done = !!cook.ingChecked[ing.id];
        const row = h('label', { class: 'check-row' + (done ? ' done' : '') },
          h('input', { type: 'checkbox', checked: done, onchange: (e) => {
            cook.ingChecked[ing.id] = e.target.checked;
            row.classList.toggle('done', e.target.checked);
            saveCook();
          } }),
          h('span', null, h('b', null, R.fmtAmount(ing.amount * f, ing.unit)), ' ' + ing.name, ing.prep ? h('div', { class: 'small-text muted' }, ing.prep) : null));
        list.append(row);
      });
    }
    draw();
    const close = openSheet(h('div', null,
      h('h2', null, 'Ingredients (serves ' + servings + ')'),
      h('p', { class: 'muted small-text' }, 'Tick things off as you get them ready.'),
      list,
      h('div', { class: 'stack', style: null }, h('button', { class: 'btn primary big', type: 'button', onclick: () => close() }, 'Back to cooking'))));
  }

  /* =============================== router =============================== */
  let sessionChecked = false;
  let renderSeq = 0;

  async function render() {
    const seq = ++renderSeq;
    const app = $('#app');
    const hash = location.hash.replace(/^#/, '') || '/recipes';
    const seg = hash.split('/').filter(Boolean);
    if (!(seg[0] === 'cook')) leaveCook();
    app.textContent = '';
    window.scrollTo(0, 0);

    if (!sessionChecked) {
      app.append(h('p', { class: 'muted' }, 'Loading…'));
      try {
        const s = await api('/session');
        state.user = s.user; state.setupRequired = s.setupRequired; sessionChecked = true;
      } catch (e) {
        if (seq !== renderSeq) return;
        app.textContent = '';
        app.append(h('div', { class: 'empty' }, h('div', { class: 'big-emoji' }, '📡'),
          h('p', null, 'Could not reach the server: ' + e.message),
          h('button', { class: 'btn primary', type: 'button', onclick: render }, 'Try again')));
        return;
      }
      if (seq !== renderSeq) return;
      app.textContent = '';
    }

    const authRoutes = ['login', 'register', 'join', 'invite', 'reset'];
    const isAuthRoute = authRoutes.includes(seg[0]);
    document.body.classList.toggle('auth', isAuthRoute || !state.user);

    if (isAuthRoute) {
      if (seg[0] === 'invite') return viewInvite(app, seg[1] || '');
      if (seg[0] === 'reset') return viewReset(app, seg[1] || '');
      if (state.user) { go('#/recipes'); return; }
      if (seg[0] === 'join') return viewRegister(app, seg[1] || '');
      if (seg[0] === 'register') return viewRegister(app, '');
      return viewLogin(app);
    }
    if (!state.user) { go('#/login'); return; }

    if (!state.loaded) {
      app.append(h('p', { class: 'muted' }, 'Loading…'));
      try { await loadAll(); } catch (e) {
        if (seq !== renderSeq) return;
        app.textContent = '';
        app.append(h('div', { class: 'empty' }, h('div', { class: 'big-emoji' }, '📡'),
          h('p', null, 'Could not reach the server: ' + e.message),
          h('button', { class: 'btn primary', type: 'button', onclick: render }, 'Try again')));
        return;
      }
      if (seq !== renderSeq) return;
      app.textContent = '';
    }

    switch (seg[0]) {
      case 'recipes': return viewRecipes(app);
      case 'recipe': return viewRecipe(app, seg[1]);
      case 'edit': return viewEdit(app, seg[1]);
      case 'plan': return viewPlan(app);
      case 'shop': return viewShop(app);
      case 'cook': return viewCook(app, seg[1], seg[2], seg[3]);
      default: return viewRecipes(app);
    }
  }

  window.addEventListener('hashchange', render);
  $('#btn-settings').addEventListener('click', openSettings);
  $('#btn-back').addEventListener('click', () => { if (history.length > 1) history.back(); else go('#/recipes'); });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }

  render();
})();
