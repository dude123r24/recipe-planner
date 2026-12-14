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

  function append(el, ...nodes) {
    (function add(list) {
      for (const c of list) {
        if (c === null || c === undefined || c === false) continue;
        if (Array.isArray(c)) add(c);
        else el.appendChild(c instanceof Node ? c : document.createTextNode(String(c)));
      }
    })(nodes);
    return el;
  }

  /* Line icons (lucide, 24 grid, 1.5 stroke). One set, takes the colour of its text. */
  const ICONS = {
    plus: 'M5 12h14M12 5v14', x: 'M18 6 6 18M6 6l12 12', check: 'M20 6 9 17l-5-5', play: 'M6 4l14 8-14 8z',
    pause: 'M8 5v14M16 5v14', 'rotate-ccw': 'M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5', 'chevron-right': 'm9 18 6-6-6-6',
    'arrow-left': 'M19 12H5M12 19l-7-7 7-7', clock: 'M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0z',
    users: 'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM22 21v-2a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8',
    eye: 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7S2 12 2 12zM15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    pencil: 'M17 3a2.8 2.8 0 0 1 4 4L7.5 20.5 2 22l1.5-5.5z', mail: 'M4 4h16a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM22 7l-10 6L2 7',
    download: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3',
    upload: 'M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12',
    bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
    list: 'M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01',
    'chef-hat': 'M17 21a1 1 0 0 0 1-1v-5.4c0-.5.3-.8.7-1a4 4 0 0 0-2.1-7.6 5 5 0 0 0-9.2 0 4 4 0 0 0-2.1 7.6c.4.2.7.6.7 1V20a1 1 0 0 0 1 1zM6 17h12',
    alert: 'M12 8v4M12 16h.01M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0z',
    book: 'M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2zM22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z',
    calendar: 'M8 2v4M16 2v4M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2zM3 10h18',
    cart: 'M9 21a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM20 21a1 1 0 1 1-2 0 1 1 0 0 1 2 0zM2 3h2l2.7 12.4a2 2 0 0 0 2 1.6h9.8a2 2 0 0 0 2-1.6L22 7H5.1',
    sliders: 'M21 4h-7M10 4H3M21 12h-9M8 12H3M21 20h-5M12 20H3M14 2v4M8 10v4M16 18v4',
    copy: 'M9 9h10a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V11a2 2 0 0 1 2-2zM5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1',
    trash: 'M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6',
    more: 'M12 12h.01M19 12h.01M5 12h.01',
    'chevron-up': 'm18 15-6-6-6 6',
    'chevron-down': 'm6 9 6 6 6-6',
  };
  function icon(name, size) {
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('width', size || 18); svg.setAttribute('height', size || 18);
    svg.setAttribute('fill', 'none'); svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '1.5'); svg.setAttribute('stroke-linecap', 'round'); svg.setAttribute('stroke-linejoin', 'round');
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'i');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', ICONS[name]);
    svg.appendChild(path);
    return svg;
  }
  const emptyIcon = (name) => h('div', { class: 'empty-icon' }, icon(name, 28));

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
    const cap = label.charAt(0).toUpperCase() + label.slice(1);
    if (await copyText(text)) { toast(cap + ' copied'); return; }
    const ta = h('textarea', { rows: 12, readonly: true }, text);
    const close = openSheet('Copy ' + label, h('div', { class: 'stack' },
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
    plan: { items: [], checked: {}, extras: [] },
    search: '',
    tags: [],
    scope: 'all',
    loaded: false,
    user: null,
    setupRequired: false,
  };

  function resetClientState() {
    state.recipes = []; state.plan = { items: [], checked: {}, extras: [] }; state.search = ''; state.tags = []; state.scope = 'all';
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
    state.plan = Object.assign({ items: [], checked: {}, extras: [] }, plan);
    if (!Array.isArray(state.plan.extras)) state.plan.extras = [];
    state.loaded = true;
    updateBadge();
  }

  let planTimer = null;
  let planSaving = Promise.resolve();
  function savePlan(immediate) {
    updateBadge();
    clearTimeout(planTimer);
    const run = () => {
      planSaving = planSaving
        .then(() => api('/plan', 'PUT', state.plan))
        .catch((e) => toast('Could not save plan: ' + e.message, true));
    };
    if (immediate) run();
    else planTimer = setTimeout(run, 250);
  }

  function updateBadge() {
    const n = state.plan.items.length;
    ['#plan-badge', '#plan-badge-top'].forEach((sel) => {
      const b = $(sel);
      if (!b) return;
      b.textContent = String(n);
      b.hidden = n === 0;
    });
  }

  function addToPlan(recipeId) {
    const r = recipeById(recipeId);
    if (!r) return;
    state.plan.items.push({ id: uid(), recipeId, servings: r.servings, day: '' });
    savePlan(true);
  }

  function removeFromPlan(recipeId, itemId) {
    if (itemId) {
      state.plan.items = state.plan.items.filter((x) => x.id !== itemId);
    } else {
      let idx = -1;
      for (let i = state.plan.items.length - 1; i >= 0; i--) {
        if (state.plan.items[i].recipeId === recipeId) { idx = i; break; }
      }
      if (idx === -1) return false;
      state.plan.items.splice(idx, 1);
    }
    savePlan(true);
    return true;
  }

  /* =============================== sheets =============================== */
  function openSheet(titleOrContent, maybeContent) {
    const hasTitle = typeof titleOrContent === 'string';
    const title = hasTitle ? titleOrContent : '';
    const content = hasTitle ? maybeContent : titleOrContent;
    const root = $('#sheet-root');
    let closed = false;
    function close() {
      if (closed) return;
      closed = true;
      backdrop.remove();
      if (!root.children.length) document.body.classList.remove('sheet-open');
      document.removeEventListener('keydown', onKey);
    }
    function onKey(e) { if (e.key === 'Escape' && backdrop === root.lastElementChild) close(); }
    const head = title ? h('div', { class: 'sheet-head' },
      h('h2', null, title),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Close', onclick: close }, icon('x', 20))) : null;
    const sheet = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': title || 'Dialog', tabindex: '-1' },
      head, h('div', { class: 'sheet-body' }, content));
    const backdrop = h('div', { class: 'sheet-backdrop' }, sheet);
    backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
    document.addEventListener('keydown', onKey);
    root.appendChild(backdrop);
    document.body.classList.add('sheet-open');
    sheet.focus({ preventScroll: true });
    sheet.scrollTop = 0;
    return close;
  }

  function confirmSheet(title, message, confirmLabel, isDanger) {
    return new Promise((resolve) => {
      let settled = false;
      const done = (ok) => { if (settled) return; settled = true; close(); resolve(ok); };
      const close = openSheet(title, h('div', { class: 'stack' },
        h('p', { class: 'muted' }, message),
        h('div', { class: 'row' },
          h('button', { class: 'btn grow', type: 'button', onclick: () => done(false) }, 'Cancel'),
          h('button', { class: 'btn grow ' + (isDanger ? 'danger' : 'primary'), type: 'button', onclick: () => done(true) }, confirmLabel || 'Confirm'))));
      const root = $('#sheet-root');
      const backdrop = root.lastElementChild;
      if (backdrop) {
        const obs = new MutationObserver(() => {
          if (!backdrop.isConnected) { obs.disconnect(); if (!settled) { settled = true; resolve(false); } }
        });
        obs.observe(root, { childList: true });
      }
    });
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
    return 'Serves ' + r.servings + (total ? ' · ' + R.fmtDuration(total) : '');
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
      type: 'search', placeholder: 'Search recipes', value: state.search,
      'aria-label': 'Search recipes',
      oninput: (e) => { state.search = e.target.value; renderList(); },
    });
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Filter by tags (select one or more)' });
    const list = h('div');

    function renderChips() {
      chips.textContent = '';
      const allTags = Array.from(new Set(state.recipes.flatMap((r) => r.tags || []))).sort();
      if (!allTags.length) return;
      state.tags = state.tags.filter((t) => allTags.includes(t));
      const allOn = state.tags.length === 0;
      chips.appendChild(h('button', {
        class: 'chip' + (allOn ? ' on' : ''), type: 'button', 'aria-pressed': String(allOn),
        onclick: () => { state.tags = []; renderChips(); renderList(); },
      }, 'All'));
      allTags.forEach((t) => {
        const on = state.tags.includes(t);
        chips.appendChild(h('button', {
          class: 'chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on),
          onclick: () => {
            state.tags = on ? state.tags.filter((x) => x !== t) : state.tags.concat(t);
            renderChips();
            renderList();
          },
        }, t));
      });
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
      if (hiding() && myHits(r).length) return false;
      if (state.scope === 'mine' && r.access !== 'owner') return false;
      if (state.scope === 'shared' && r.access === 'owner') return false;
      if (state.tags.length && !state.tags.every((t) => (r.tags || []).includes(t))) return false;
      const q = state.search.trim().toLowerCase();
      if (!q) return true;
      const hay = [r.title, r.description, (r.tags || []).join(' '), (r.ingredients || []).map((i) => i.name).join(' ')]
        .join(' ').toLowerCase();
      return q.split(/\s+/).every((w) => hay.includes(w));
    }

    function planCounts() {
      const m = {};
      state.plan.items.forEach((i) => { m[i.recipeId] = (m[i.recipeId] || 0) + 1; });
      return m;
    }

    function hiding() { return !!(state.user.prefs && state.user.prefs.hideAllergens) && !state.showAllergenRecipes; }
    function renderList() {
      list.textContent = '';
      const items = state.recipes.filter(matches).sort((a, b) => a.title.localeCompare(b.title));
      const hidden = state.user.prefs && state.user.prefs.hideAllergens ? state.recipes.filter((r) => myHits(r).length).length : 0;
      if (hidden) {
        list.appendChild(h('div', { class: 'hidden-note small-text muted' },
          state.showAllergenRecipes ? 'Showing recipes with your allergens. ' : hidden + ' recipe' + (hidden === 1 ? '' : 's') + ' hidden because of your allergens. ',
          h('button', { class: 'linkish', type: 'button', onclick: () => { state.showAllergenRecipes = !state.showAllergenRecipes; renderList(); } },
            state.showAllergenRecipes ? 'Hide them' : 'Show them')));
      }
      if (!items.length) {
        const hasFilters = state.tags.length > 0 || state.search.trim().length > 0;
        list.appendChild(h('div', { class: 'empty' },
          emptyIcon('chef-hat'),
          h('p', null, state.recipes.length
            ? (state.tags.length > 1 ? 'No recipes match all selected tags (' + state.tags.join(' + ') + ').' : 'No recipes match your search.')
            : 'No recipes yet. Tap New to add your first one, or start with some ready-made ones.'),
          hasFilters ? h('button', { class: 'btn', type: 'button', onclick: () => { state.tags = []; state.search = ''; search.value = ''; renderChips(); renderList(); } }, 'Clear filters') : null,
          state.recipes.length ? null : h('button', { class: 'btn primary', type: 'button', onclick: async () => { if (await addSampleRecipes()) render(); } }, 'Add sample recipes')));
        return;
      }
      const counts = planCounts();
      items.forEach((r) => {
        const n = counts[r.id] || 0;
        list.appendChild(h('div', { class: 'card recipe-card' },
          h('a', { href: '#/recipe/' + r.id, class: 'title-link', 'aria-label': 'Open ' + r.title },
            photo(r, 'card-photo'),
            h('h2', null, r.title),
            r.description ? h('p', null, r.description) : null,
            h('div', { class: 'small-text muted' }, metaLine(r)),
            myHits(r).length ? h('div', { class: 'allergen-warn' }, icon('alert', 14), ' Contains ' + myHits(r).map(shortLabel).join(', ').toLowerCase()) : null,
            jainBadge(r),
            accessBadge(r)),
          h('div', { class: 'row wrap between card-actions' },
            h('div', null, tagEls(r)),
            h('div', { class: 'row' },
              h('button', { class: 'btn small', type: 'button', onclick: () => {
                if (n) { removeFromPlan(r.id); toast('Removed from plan: ' + r.title); }
                else { addToPlan(r.id); toast('Added to plan: ' + r.title); }
                renderList();
              } },
                icon(n ? 'check' : 'plus'), n > 1 ? 'In plan ×' + n : n === 1 ? 'In plan' : 'Plan'),
              h('button', { class: 'btn small soft', type: 'button', onclick: () => go('#/cook/' + r.id + '/' + r.servings + '/new') }, icon('play'), 'Cook')))));
      });
    }

    const searchRow = h('div', { class: 'row' },
      search,
      h('button', { class: 'btn primary', type: 'button', onclick: () => go('#/edit/new') }, icon('plus'), 'New'));

    append(app, searchRow, scopes, chips, list);
    renderScopes();
    renderChips();
    renderList();
  }

  /* ---------- Jain diet ---------- */
  const isJain = () => !!(state.user && state.user.prefs && state.user.prefs.jain);
  /** The recipe as this user cooks it: the Jain version when they follow a Jain diet. */
  function forMe(r) {
    if (!isJain() || state.showOriginal === r.id) return r;
    return R.jainVersion(r).recipe;
  }
  function jainNote(r, redraw) {
    if (!isJain()) return null;
    const j = R.jainVersion(r);
    if (!j.ok) return h('div', { class: 'jain-note warn' }, h('b', null, 'Not suitable for a Jain diet. '), 'This recipe has meat, fish or egg.');
    if (!j.swaps.length) return h('div', { class: 'jain-note' }, h('b', null, 'Jain friendly. '), 'No changes needed.');
    const original = state.showOriginal === r.id;
    return h('div', { class: 'jain-note' },
      h('b', null, original ? 'Showing the original recipe. ' : 'Jain version: ' + j.swaps.length + ' swap' + (j.swaps.length === 1 ? '' : 's') + '. '),
      original ? null : h('span', null, j.swaps.map((x) => x.from + ' → ' + x.to).join(', ') + '. '),
      h('button', { class: 'linkish', type: 'button', onclick: () => { state.showOriginal = original ? null : r.id; redraw(); } }, original ? 'Show Jain version' : 'Show original'));
  }

  function jainBadge(r) {
    if (!isJain()) return null;
    const j = R.jainVersion(r);
    if (!j.ok) return h('div', { class: 'small-text muted' }, 'Not suitable for a Jain diet');
    return h('div', { class: 'small-text muted' }, j.swaps.length ? 'Jain version: ' + j.swaps.length + ' swap' + (j.swaps.length === 1 ? '' : 's') : 'Jain friendly');
  }

  /* ---------- allergens ---------- */
  const myAllergens = () => (state.user && state.user.prefs && state.user.prefs.allergens) || [];
  const myCustomAllergens = () => (state.user && state.user.prefs && state.user.prefs.customAllergens) || [];
  /** Which of my allergens (standard or custom) a recipe contains. */
  function myHits(r) {
    const mine = myAllergens();
    const custom = myCustomAllergens();
    if (!mine.length && !custom.length) return [];
    return R.allergensFor(r, custom).filter((a) => a.custom || mine.includes(a.id));
  }
  const shortLabel = (a) => a.label.replace(/ \(.*\)$/, '');

  function allergenPanel(r) {
    const custom = myCustomAllergens();
    const found = R.allergensFor(r, custom);
    const mine = myAllergens();
    return h('section', { class: 'allergens', 'aria-label': 'Allergens' },
      h('h2', null, icon('alert'), ' Allergens'),
      found.length
        ? h('ul', { class: 'allergen-list' }, found.map((a) => {
            const isMine = a.custom || mine.includes(a.id);
            return h('li', { class: 'allergen' + (isMine ? ' mine' : '') + (a.maybe ? ' maybe' : '') },
              h('b', null, shortLabel(a) + (a.maybe ? ' (check label)' : '')),
              isMine ? h('span', { class: 'flag' }, 'Your allergen') : null,
              h('div', { class: 'small-text muted' }, 'From: ' + a.items.join(', ')));
          }))
        : h('p', { class: 'muted' }, 'None of the 14 common allergens or your custom allergens found in the ingredient names.'),
      h('p', { class: 'small-text muted' }, 'Worked out from ingredient names only. Always check the labels of the products you use, especially when you cook for someone with an allergy.'));
  }

  function photo(r, cls) {
    if (!r.image) return null;
    return h('img', { class: cls, src: r.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onerror: (e) => { e.target.remove(); } });
  }
  function photoCredit(r) {
    if (!r.image || !r.imageCredit) return null;
    return h('p', { class: 'photo-credit' }, r.imageCreditUrl
      ? h('a', { href: r.imageCreditUrl, target: '_blank', rel: 'noopener noreferrer nofollow' }, r.imageCredit) : r.imageCredit);
  }
  function sourceLink(r) {
    if (!r.source) return null;
    let host = '';
    try { host = new URL(r.source).hostname.replace(/^www\./, ''); } catch (e) { return null; }
    return h('p', { class: 'small-text muted' }, 'Source: ', h('a', { href: r.source, target: '_blank', rel: 'noopener noreferrer nofollow' }, host));
  }

  async function addSampleRecipes() {
    try {
      const res = await api('/samples/copy', 'POST');
      await loadAll();
      toast(res.added ? 'Added ' + res.added + ' sample recipe' + (res.added === 1 ? '' : 's') : 'You already have all the sample recipes');
      return true;
    } catch (e) { toast(e.message, true); return false; }
  }

  function accessBadge(r) {
    if (r.access === 'owner') return r.sharedCount ? h('div', { class: 'small-text muted' }, icon('users', 14), ' Shared with ' + r.sharedCount) : null;
    return h('div', { class: 'small-text muted' }, (r.access === 'edit' ? 'You can edit' : 'View only') + ' · from ' + r.ownerName);
  }

  /* =============================== recipe detail =============================== */
  function viewRecipe(app, id) {
    const base = recipeById(id);
    if (!base) return notFound(app);
    if (state.showOriginal && state.showOriginal !== id) state.showOriginal = null;
    const r = forMe(base);
    setChrome({ title: 'Recipe', nav: 'recipes', back: true });
    let servings = r.servings;
    const body = h('div');

    function draw() {
      body.textContent = '';
      const f = R.factorFor(r, servings);
      append(body,
        h('h3', { class: 'section-head' }, 'Ingredients'),
        h('ul', { class: 'ing-list' }, r.ingredients.map((ing) =>
          h('li', { class: ing.jainFrom ? 'swapped' : null },
            h('span', { class: 'qty' }, R.fmtAmount(ing.amount * f, ing.unit)),
            h('span', null, ing.name, ing.prep ? h('div', { class: 'prep' }, ing.prep) : null)))),
        h('h3', { class: 'section-head' }, 'Method'),
        h('ol', { class: 'step-list' }, r.steps.map((s, i) =>
          h('li', null,
            h('span', { class: 'step-num' }, String(i + 1).padStart(2, '0')),
            h('div', null,
              s.title ? h('b', null, s.title) : null,
              h('div', null, stepNodes(s.text, r.ingredients, f)),
              s.timerSeconds ? h('div', { class: 'step-time' }, icon('clock', 14), R.fmtDuration(s.timerSeconds)) : null)))),
        r.notes ? h('div', { class: 'notes' }, h('b', null, 'Chef’s tips: '), r.notes) : null,
        allergenPanel(r));
    }

    function openMoreActions() {
      const close = openSheet('More actions', h('div', { class: 'stack' },
        h('button', { class: 'btn big', type: 'button', onclick: () => { close(); copyOrShow(R.recipeToText(r, servings), 'recipe'); } }, icon('copy'), 'Copy as text'),
        r.access !== 'owner' ? h('button', { class: 'btn big', type: 'button', onclick: () => { close(); copyRecipe(base); } }, icon('plus'), 'Save a copy') : null,
        r.access !== 'owner' ? h('button', { class: 'btn big danger', type: 'button', onclick: () => { close(); leaveShare(r); } }, icon('trash'), 'Remove from my list') : null,
        r.access === 'owner' ? h('button', { class: 'btn big danger', type: 'button', onclick: () => { close(); deleteRecipe(r); } }, icon('trash'), 'Delete recipe') : null));
    }

    const saved = loadCook();
    const resumable = saved && saved.recipeId === r.id && Date.now() - saved.updatedAt < 4 * 3600 * 1000;

    append(app,
      photo(r, 'hero-photo'),
      photoCredit(r),
      myHits(r).length ? h('div', { class: 'allergen-warn big' }, icon('alert', 16), ' Contains your allergens: ' + myHits(r).map(shortLabel).join(', ').toLowerCase()) : null,
      h('h2', { class: 'detail-title' }, r.title),
      r.description ? h('p', { class: 'muted' }, r.description) : null,
      sourceLink(r),
      h('div', { class: 'tag-row' }, tagEls(r)),
      jainNote(base, render),
      h('div', { class: 'row between servings-row' },
        h('div', null, h('div', { class: 'small-text muted' }, 'Servings'),
          stepper(servings, 1, 50, (v) => { servings = v; draw(); })),
        h('div', { class: 'small-text muted' }, R.totalSeconds(r) ? R.fmtDuration(R.totalSeconds(r)) + ' of timers' : '')),
      h('div', { class: 'stack actions' },
        h('div', { class: 'row' },
          h('button', { class: 'btn primary big', type: 'button', onclick: () => go('#/cook/' + r.id + '/' + servings + '/new') }, icon('play'), 'Start cooking')),
        resumable ? h('button', { class: 'btn big', type: 'button', onclick: () => go('#/cook/' + r.id + '/' + saved.servings + '/resume') },
          'Resume (step ' + (saved.idx + 1) + ' of ' + r.steps.length + ')') : null,
        h('div', { class: 'row wrap' },
          (() => {
            const inPlan = () => state.plan.items.filter((x) => x.recipeId === r.id).length;
            const pb = h('button', { class: 'btn small', type: 'button' });
            function syncPlanBtn() {
              const c = inPlan();
              pb.textContent = '';
              pb.append(icon(c ? 'check' : 'plus'), c ? 'Remove from plan' + (c > 1 ? ' (×' + c + ')' : '') : 'Add to plan');
            }
            pb.onclick = () => {
              if (inPlan()) { removeFromPlan(r.id); toast('Removed from plan'); }
              else { addToPlan(r.id); state.plan.items[state.plan.items.length - 1].servings = servings; savePlan(true); toast('Added to plan'); }
              syncPlanBtn();
            };
            syncPlanBtn();
            return pb;
          })(),
          r.access === 'owner' ? h('button', { class: 'btn small', type: 'button', onclick: () => openShare(r) }, icon('users'), 'Share') : null,
          canEdit(r) ? h('button', { class: 'btn small', type: 'button', onclick: () => go('#/edit/' + r.id) }, icon('pencil'), 'Edit') : null,
          h('button', { class: 'btn small', type: 'button', 'aria-label': 'More actions', onclick: openMoreActions }, icon('more'), 'More'))),
      accessBadge(r) && r.access !== 'owner' ? h('p', { class: 'muted small-text mt-12' }, r.access === 'edit' ? 'Shared by ' + r.ownerName + '. You can edit this recipe.' : 'Shared by ' + r.ownerName + '. View only: you can cook it, plan it, or save your own copy.') : null,
      body);
    draw();
  }

  async function deleteRecipe(r) {
    if (!(await confirmSheet('Delete recipe', 'Delete “' + r.title + '”? This cannot be undone.', 'Delete', true))) return;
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
    if (!(await confirmSheet('Remove recipe', 'Remove “' + r.title + '” from your list? The owner keeps it.', 'Remove', true))) return;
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
    app.append(h('div', { class: 'empty' }, emptyIcon('alert'), h('p', null, 'That page or recipe could not be found.'),
      h('a', { class: 'btn', href: '#/recipes' }, 'Back to recipes')));
  }

  /* =============================== add / edit =============================== */
  function viewEdit(app, id) {
    const isNew = id === 'new';
    const existing = isNew ? null : recipeById(id);
    if (!isNew && (!existing || !canEdit(existing))) return notFound(app);
    setChrome({ title: isNew ? 'New recipe' : 'Edit recipe', nav: 'recipes', back: true });

    const draft = existing ? clone(existing) : { title: '', description: '', servings: 4, tags: [], ingredients: [], steps: [], notes: '', image: '', source: '' };
    let tagsText = (draft.tags || []).join(', ');
    let dirty = false;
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
      dirty = true;
      draw();
    }

    function draw() {
      form.textContent = '';
      append(form,
        h('label', { class: 'field' }, h('span', null, 'Title'),
          h('input', { type: 'text', value: draft.title, maxlength: '120', placeholder: 'e.g. Chana Masala', oninput: (e) => { draft.title = e.target.value; dirty = true; } })),
        h('label', { class: 'field' }, h('span', null, 'Short description'),
          h('input', { type: 'text', value: draft.description, maxlength: '500', oninput: (e) => { draft.description = e.target.value; dirty = true; } })),
        h('div', { class: 'row' },
          h('label', { class: 'field grow' }, h('span', null, 'Serves'),
            h('input', { type: 'number', min: '1', max: '50', inputmode: 'numeric', value: String(draft.servings), oninput: (e) => { draft.servings = Math.max(1, parseInt(e.target.value, 10) || 1); dirty = true; } })),
          h('label', { class: 'field grow' }, h('span', null, 'Tags (comma separated)'),
            h('input', { type: 'text', value: tagsText, placeholder: 'vegetarian, curry', oninput: (e) => { tagsText = e.target.value; dirty = true; } }))),
        photoEditor(draft, () => { dirty = true; draw(); }));

      append(form, h('h2', null, 'Ingredients'));
      draft.ingredients.forEach((ing, i) => {
        append(form, h('div', { class: 'edit-row' },
          h('div', { class: 'row' },
            h('input', { class: 'amt', type: 'text', inputmode: 'decimal', value: ing.amount ? String(ing.amount) : '', placeholder: 'Qty', 'aria-label': 'Quantity', oninput: (e) => { ing.amount = parseAmount(e.target.value); dirty = true; } }),
            h('select', { class: 'unit', 'aria-label': 'Unit', value: ing.unit, onchange: (e) => { ing.unit = e.target.value; dirty = true; } },
              R.UNITS.map((u) => h('option', { value: u }, u === '' ? '–' : u))),
            h('input', { type: 'text', class: 'grow', value: ing.name, placeholder: 'Ingredient', 'aria-label': 'Ingredient name', oninput: (e) => { ing.name = e.target.value; dirty = true; } })),
          h('div', { class: 'row' },
            h('input', { type: 'text', class: 'grow', value: ing.prep || '', placeholder: 'Note (e.g. chopped)', 'aria-label': 'Note', oninput: (e) => { ing.prep = e.target.value; dirty = true; } }),
            h('button', { class: 'btn small mini', type: 'button', 'aria-label': 'Move up', onclick: () => move(draft.ingredients, i, -1) }, icon('chevron-up', 16)),
            h('button', { class: 'btn small mini', type: 'button', 'aria-label': 'Move down', onclick: () => move(draft.ingredients, i, 1) }, icon('chevron-down', 16)),
            h('button', { class: 'btn small mini danger', type: 'button', 'aria-label': 'Remove ingredient', onclick: () => { draft.ingredients.splice(i, 1); dirty = true; draw(); } }, icon('x', 16)))));
      });
      append(form, h('button', { class: 'btn mt-8', type: 'button', onclick: () => { draft.ingredients.push({ id: nextIngId(), name: '', amount: 0, unit: '', prep: '' }); dirty = true; draw(); } }, icon('plus'), 'Add ingredient'));

      append(form, h('h2', null, 'Method'),
        h('p', { class: 'muted small-text' }, 'Use “Insert ingredient” so quantities scale with servings. Set minutes to get a timer in cooking mode.'));
      draft.steps.forEach((st, i) => {
        const ta = h('textarea', { rows: 3, placeholder: 'What to do in this step', 'aria-label': 'Step instructions', oninput: (e) => { st.text = e.target.value; dirty = true; preview.textContent = R.stepPlainText(st.text, draft.ingredients, 1); } });
        ta.value = st.text;
        const preview = h('div', { class: 'small-text muted' }, R.stepPlainText(st.text, draft.ingredients, 1));
        const insert = h('select', { 'aria-label': 'Insert ingredient', onchange: (e) => {
          const token = e.target.value;
          if (!token) return;
          const pos = ta.selectionStart == null ? ta.value.length : ta.selectionStart;
          ta.value = ta.value.slice(0, pos) + '{' + token + '}' + ta.value.slice(ta.selectionEnd == null ? pos : ta.selectionEnd);
          st.text = ta.value;
          dirty = true;
          preview.textContent = R.stepPlainText(st.text, draft.ingredients, 1);
          e.target.value = '';
          ta.focus();
        } },
        h('option', { value: '' }, 'Insert ingredient…'),
        draft.ingredients.filter((x) => x.name.trim()).map((x) => h('option', { value: x.id }, x.name)));
        append(form, h('div', { class: 'edit-row' },
          h('div', { class: 'row' },
            h('span', { class: 'step-num' }, String(i + 1).padStart(2, '0')),
            h('input', { type: 'text', class: 'grow', value: st.title || '', placeholder: 'Step title', 'aria-label': 'Step title', oninput: (e) => { st.title = e.target.value; dirty = true; } })),
          ta, preview,
          h('div', { class: 'row' },
            insert,
            h('input', { type: 'number', min: '0', step: '0.5', inputmode: 'decimal', class: 'amt', value: st.timerSeconds ? String(parseFloat((st.timerSeconds / 60).toFixed(2))) : '', placeholder: 'min', 'aria-label': 'Timer minutes', oninput: (e) => { st.timerSeconds = Math.round((parseFloat(e.target.value) || 0) * 60); dirty = true; } })),
          h('div', { class: 'row' },
            h('span', { class: 'muted small-text grow' }, 'Timer in minutes (optional)'),
            h('button', { class: 'btn small mini', type: 'button', 'aria-label': 'Move step up', onclick: () => move(draft.steps, i, -1) }, icon('chevron-up', 16)),
            h('button', { class: 'btn small mini', type: 'button', 'aria-label': 'Move step down', onclick: () => move(draft.steps, i, 1) }, icon('chevron-down', 16)),
            h('button', { class: 'btn small mini danger', type: 'button', 'aria-label': 'Remove step', onclick: () => { draft.steps.splice(i, 1); dirty = true; draw(); } }, icon('x', 16)))));
      });
      append(form, h('button', { class: 'btn mt-8', type: 'button', onclick: () => { draft.steps.push({ title: '', text: '', timerSeconds: 0 }); dirty = true; draw(); } }, icon('plus'), 'Add step'));

      append(form,
        h('label', { class: 'field' }, h('span', null, 'Notes / tips'),
          h('textarea', { rows: 3, oninput: (e) => { draft.notes = e.target.value; dirty = true; } }, draft.notes || '')),
        h('div', { class: 'stack mt-16' },
          h('button', { class: 'btn primary big', type: 'button', onclick: save }, 'Save recipe'),
          h('button', { class: 'btn big', type: 'button', onclick: async () => {
            if (dirty && !(await confirmSheet('Discard changes', 'Leave without saving your changes?', 'Discard', true))) return;
            history.back();
          } }, 'Cancel')));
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
        image: (draft.image || '').trim(),
        imageCredit: draft.imageCredit || '',
        imageCreditUrl: draft.imageCreditUrl || '',
        source: draft.source || '',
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
        dirty = false;
        toast('Recipe saved');
        go('#/recipe/' + saved.id);
      } catch (e) { toast(e.message, true); }
    }

    append(app, isNew ? importPanel((rec, via) => {
      Object.assign(draft, rec);
      tagsText = (draft.tags || []).join(', ');
      dirty = true;
      draw();
      toast(via === 'ai' ? 'Recipe ready. Check it, then save.' : 'Recipe imported. Check it, then save.');
    }) : null, form);
    draw();
  }

  /* Photo on the edit page: upload your own, find a free one, or paste a link. */
  function photoEditor(draft, redraw) {
    const file = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async (e) => {
      const f = e.target.files[0];
      if (!f) return;
      try {
        toast('Uploading photo…');
        const data = await shrinkImage(f, 1400, 0.82);
        const res = await api('/photos', 'POST', { data });
        Object.assign(draft, { image: res.url, imageCredit: '', imageCreditUrl: '' });
        redraw();
      } catch (err) { toast(err.message || 'Could not use that photo', true); }
    } });
    const genBtn = h('button', { class: 'btn small', type: 'button', onclick: async () => {
      const title = (draft.title || '').trim();
      if (title.length < 2) { toast('Enter a recipe title first', true); return; }
      genBtn.disabled = true;
      genBtn.textContent = 'Generating…';
      try {
        const res = await api('/photos/generate', 'POST', { title, description: draft.description || '' });
        Object.assign(draft, { image: res.url, imageCredit: res.credit || '', imageCreditUrl: res.creditUrl || '' });
        toast(res.via === 'ai' ? 'AI dish photo created' : 'Dish photo found');
        redraw();
      } catch (err) {
        toast(err.message || 'Could not generate a photo', true);
        genBtn.disabled = false;
        genBtn.textContent = draft.image ? 'Regenerate photo' : 'Auto photo';
      }
    } }, draft.image ? 'Regenerate photo' : 'Auto photo');
    return h('div', { class: 'field' }, h('span', null, 'Photo'),
      draft.image ? h('img', { class: 'edit-photo', src: draft.image, alt: '', referrerpolicy: 'no-referrer', onerror: (e) => { e.target.remove(); } }) : null,
      draft.image && draft.imageCredit ? h('p', { class: 'photo-credit' }, draft.imageCredit) : null,
      !draft.image ? h('p', { class: 'small-text muted' }, 'Leave blank to automatically generate or fetch a dish photo when you save.') : null,
      h('div', { class: 'row wrap' },
        genBtn,
        h('button', { class: 'btn small', type: 'button', onclick: () => file.click() }, icon('upload'), draft.image ? 'Replace with my photo' : 'Upload my photo'),
        h('button', { class: 'btn small', type: 'button', onclick: () => openPhotoSearch(draft.title, (p) => { Object.assign(draft, { image: p.url, imageCredit: p.credit, imageCreditUrl: p.creditUrl }); redraw(); }) }, icon('eye'), 'Find a photo'),
        draft.image ? h('button', { class: 'btn small danger', type: 'button', onclick: () => { Object.assign(draft, { image: '', imageCredit: '', imageCreditUrl: '' }); redraw(); } }, 'Remove') : null),
      file);
  }

  /* Resize a photo in the browser so uploads stay small. Returns base64 JPEG. */
  function shrinkImage(fileObj, maxSide, quality) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(fileObj);
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxSide / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.round(img.naturalWidth * scale);
        c.height = Math.round(img.naturalHeight * scale);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        let q = quality;
        let out = c.toDataURL('image/jpeg', q);
        while (out.length > 1100 * 1024 && q > 0.4) { q -= 0.1; out = c.toDataURL('image/jpeg', q); }
        resolve(out);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not a photo this browser can read')); };
      img.src = url;
    });
  }

  function openPhotoSearch(initial, onPick) {
    const input = h('input', { type: 'search', value: initial || '', placeholder: 'e.g. palak paneer', 'aria-label': 'Search photos' });
    const grid = h('div', { class: 'photo-grid' });
    const status = h('p', { class: 'small-text muted' }, 'Free photos from Wikimedia Commons. The credit is saved with the recipe.');
    async function search(e) {
      if (e) e.preventDefault();
      const q = input.value.trim();
      if (!q) return;
      status.textContent = 'Searching…';
      grid.textContent = '';
      try {
        const res = await api('/photos/search?q=' + encodeURIComponent(q));
        status.textContent = res.results.length ? 'Tap a photo to use it.' : 'No photos found. Try a simpler name.';
        res.results.forEach((p) => grid.append(h('button', { class: 'photo-pick', type: 'button', 'aria-label': 'Use photo: ' + p.title, onclick: () => { close(); onPick(p); } },
          h('img', { src: p.url, alt: p.title, loading: 'lazy', referrerpolicy: 'no-referrer' }))));
      } catch (err) { status.textContent = err.message; }
    }
    const close = openSheet('Find a photo', h('div', { class: 'stack' },
      h('form', { class: 'row', onsubmit: search }, input, h('button', { class: 'btn primary', type: 'submit' }, 'Search')),
      status, grid,
      h('button', { class: 'btn big', type: 'button', onclick: () => close() }, 'Cancel')));
    if (input.value) search();
  }

  /* "Start from" panel on a new recipe: web/YouTube link, pasted caption/text, or dish name. */
  function importPanel(onResult) {
    let mode = 'url';
    let lastUrl = '';
    const wrap = h('div', { class: 'card import-card' });
    function draw() {
      wrap.textContent = '';
      const input = mode === 'url'
        ? h('input', { type: 'url', inputmode: 'url', value: lastUrl, placeholder: 'https://… recipe, YouTube or Shorts link', 'aria-label': 'Recipe web address', autocomplete: 'off' })
        : mode === 'text'
          ? h('textarea', { rows: 4, placeholder: 'Paste an Instagram/TikTok caption, transcript, or copied recipe', 'aria-label': 'Recipe text' })
          : h('input', { type: 'text', placeholder: 'e.g. Chilli paneer, Gobi manchurian', 'aria-label': 'Dish name', maxlength: '120', autocomplete: 'off' });
      const status = h('p', { class: 'small-text muted', 'aria-live': 'polite' },
        mode === 'url' ? 'Imports webpages, YouTube, and YouTube Shorts (Gemini key needed for video)'
          : mode === 'text' ? 'Paste a caption or transcript from Instagram, TikTok, or any message'
            : 'Writes a recipe from a dish name using your AI provider in Settings');
      const btn = h('button', { class: 'btn primary', type: 'submit' },
        mode === 'url' ? 'Import' : mode === 'text' ? 'Extract recipe' : 'Write recipe');
      async function run(e, forceAi) {
        if (e) e.preventDefault();
        const v = input.value.trim();
        if (!v) { input.focus(); return; }
        if (mode === 'url') lastUrl = v;
        btn.disabled = true;
        status.textContent = mode === 'url' ? 'Reading link…' : mode === 'text' ? 'Extracting recipe…' : 'Writing the recipe. This can take up to a minute…';
        status.className = 'small-text muted';
        try {
          const res = mode === 'url'
            ? await api('/import/url', 'POST', { url: v, mode: forceAi ? 'ai' : 'auto' })
            : mode === 'text'
              ? await api('/import/text', 'POST', { text: v, source: lastUrl })
              : await api('/import/dish', 'POST', { name: v, servings: 4 });
          onResult(res.recipe, res.via);
          status.textContent = res.via === 'ai' ? 'Done, using your AI provider. Check the details below' : 'Done. Check the details below';
        } catch (err) {
          status.textContent = err.message;
          status.className = 'small-text error-text';
          if (/Settings/.test(err.message)) status.append(' ', h('button', { class: 'linkish', type: 'button', onclick: openSettings }, 'Open Settings'));
          if (/Paste text/.test(err.message)) status.append(' ', h('button', { class: 'linkish', type: 'button', onclick: () => { mode = 'text'; draw(); } }, 'Switch to Paste text'));
        } finally { btn.disabled = false; }
      }
      const formEl = mode === 'text'
        ? h('form', { class: 'stack', onsubmit: (e) => run(e, false) }, input, btn)
        : h('form', { class: 'row', onsubmit: (e) => run(e, false) }, input, btn);
      wrap.append(
        h('div', { class: 'row between wrap' },
          h('b', null, 'Start from'),
          h('div', { class: 'chips wrap', role: 'group', 'aria-label': 'Start from' },
            [['url', 'Web / YouTube'], ['text', 'Paste text'], ['dish', 'Dish name']].map(([v, label]) => h('button', {
              class: 'chip' + (mode === v ? ' on' : ''), type: 'button', 'aria-pressed': String(mode === v),
              onclick: () => { mode = v; draw(); },
            }, label)))),
        formEl,
        status);
    }
    draw();
    return wrap;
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

      wrap.append(h('button', { class: 'btn big' + (valid.length ? '' : ' primary'), type: 'button', onclick: openPicker }, icon('plus'), 'Add recipe to plan'));

      if (!valid.length) {
        wrap.append(h('div', { class: 'empty' }, emptyIcon('calendar'),
          h('p', null, 'Nothing planned yet. Add the recipes you want to cook next week and I will build your shopping list.')));
        return;
      }

      valid.forEach((it) => {
        const r = recipeById(it.recipeId);
        wrap.append(h('div', { class: 'card plan-item' },
          h('h2', null, h('a', { href: '#/recipe/' + r.id }, r.title)),
          h('div', { class: 'row wrap between' },
            h('div', null, h('div', { class: 'small-text muted' }, 'Servings'),
              stepper(it.servings, 1, 100, (v) => { it.servings = v; savePlan(); })),
            h('label', { class: 'small-text muted' }, 'Day',
              h('div', null, h('select', { 'aria-label': 'Day', value: it.day || '', onchange: (e) => { it.day = e.target.value; savePlan(); draw(); } },
                h('option', { value: '' }, 'Any day'),
                R.DAYS.map((d) => h('option', { value: d }, d)))))),
          h('div', { class: 'row mt-12' },
            h('button', { class: 'btn small soft', type: 'button', onclick: () => go('#/cook/' + r.id + '/' + it.servings + '/new') }, icon('play'), 'Cook'),
            h('button', { class: 'btn small danger', type: 'button', onclick: () => { removeFromPlan(r.id, it.id); toast('Removed from plan'); draw(); } }, 'Remove'))));
      });

      const list = R.buildShoppingList(valid, state.recipes.map((x) => (isJain() ? R.jainVersion(x).recipe : x)));
      wrap.append(
        h('div', { class: 'card mt-12' },
          h('div', { class: 'muted' }, valid.length + (valid.length === 1 ? ' meal' : ' meals') + ' · ' + list.length + ' items to buy'),
          h('div', { class: 'stack mt-12' },
            h('button', { class: 'btn primary big', type: 'button', onclick: () => go('#/shop') }, icon('cart'), 'View shopping list'),
            h('button', { class: 'btn danger', type: 'button', onclick: async () => { if (await confirmSheet('Clear plan', 'Remove all meals from your plan?', 'Clear plan', true)) { state.plan = { items: [], checked: {}, extras: [] }; savePlan(true); draw(); } } }, 'Clear plan'))));
    }

    function openPicker() {
      let q = '';
      const listEl = h('div', { class: 'mt-8' });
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
              h('div', { class: 'row' },
                c[r.id] ? h('button', { class: 'btn small danger', type: 'button', onclick: () => { removeFromPlan(r.id); drawList(); draw(); } }, 'Remove') : null,
                h('button', { class: 'btn small soft', type: 'button', onclick: () => { addToPlan(r.id); drawList(); draw(); } }, icon('plus'), 'Add'))));
          });
        if (!listEl.childNodes.length) listEl.append(h('p', { class: 'muted' }, 'No recipes found.'));
      }
      const close = openSheet('Add to plan', h('div', null,
        h('input', { type: 'search', placeholder: 'Search recipes', 'aria-label': 'Search recipes', oninput: (e) => { q = e.target.value.trim().toLowerCase(); drawList(); } }),
        listEl,
        h('div', { class: 'stack mt-16' }, h('button', { class: 'btn primary big', type: 'button', onclick: () => close() }, 'Done'))));
      drawList();
    }

    draw();
  }

  /* =============================== shopping list =============================== */
  function fmtShopName(name, qtys) {
    if (qtys.length !== 1 || qtys[0] !== '1') return name;
    if (/chillies$/i.test(name)) return name.replace(/chillies$/i, 'chilli');
    if (/leaves$/i.test(name)) return name.replace(/leaves$/i, 'leaf');
    if (/(tomato|potato)es$/i.test(name)) return name.slice(0, -2);
    if (/(carrot|lime|onion|clove|pepper|lemon|courgette|mushroom|aubergine|avocado)s$/i.test(name)) return name.slice(0, -1);
    return name;
  }

  function viewShop(app) {
    setChrome({ title: 'Shopping list', nav: 'shop' });
    if (!Array.isArray(state.plan.extras)) state.plan.extras = [];
    const valid = state.plan.items.filter((i) => recipeById(i.recipeId));
    const list = R.buildShoppingList(valid, state.recipes.map((x) => (isJain() ? R.jainVersion(x).recipe : x)));
    const mergedByAisle = R.groupByAisle(list).map((g) => {
      const byName = new Map();
      g.items.forEach((it) => {
        let m = byName.get(it.name);
        if (!m) { m = { name: it.name, qtys: [], keys: [], recipes: [] }; byName.set(it.name, m); }
        m.qtys.push(it.qty);
        m.keys.push(it.key);
        it.recipes.forEach((t) => { if (!m.recipes.includes(t)) m.recipes.push(t); });
      });
      return { aisle: g.aisle, items: Array.from(byName.values()) };
    });
    const allMerged = mergedByAisle.flatMap((g) => g.items);
    const isRowDone = (m) => m.keys.every((k) => state.plan.checked[k]);
    const titles = Array.from(new Set(valid.map((i) => recipeById(i.recipeId).title)));
    const summary = h('div', { class: 'muted' });
    const actionsRow = h('div', { class: 'row wrap mt-12' });
    const body = h('div');

    const extraIn = h('input', { type: 'text', maxlength: '80', placeholder: 'Add extra item', 'aria-label': 'Add extra item' });
    const addForm = h('form', { class: 'row mt-12', onsubmit: (e) => {
      e.preventDefault();
      const name = extraIn.value.trim();
      if (!name) return;
      state.plan.extras.push({ id: uid(), name, done: false });
      extraIn.value = '';
      savePlan();
      draw();
    } }, extraIn, h('button', { class: 'btn', type: 'submit' }, icon('plus'), 'Add'));

    function shopText() {
      const base = valid.length ? R.shoppingToText(list, state.plan.checked, { recipeTitles: titles, skipChecked: true }) : '*Shopping list* 🛒';
      const openExtras = state.plan.extras.filter((x) => !x.done);
      if (!openExtras.length) return base;
      return base + '\n\n*Extra items*\n' + openExtras.map((x) => '- ' + x.name).join('\n');
    }

    function totalCounts() {
      const total = allMerged.length + state.plan.extras.length;
      const done = allMerged.filter(isRowDone).length + state.plan.extras.filter((x) => x.done).length;
      return { total, done };
    }

    function setTicked(items, on) {
      items.forEach((i) => {
        const keys = i.keys || [i.key];
        keys.forEach((k) => { if (on) state.plan.checked[k] = true; else delete state.plan.checked[k]; });
      });
      savePlan();
      draw();
    }

    function openAgentShop() {
      let storeId = 'ocado';
      try { storeId = localStorage.getItem('rp-store') || 'ocado'; } catch (e) { /* ignore */ }
      if (!R.SUPERMARKETS.some((s) => s.id === storeId)) storeId = 'ocado';
      const box = h('div', { class: 'stack' });
      const close = openSheet('Shop with AI agent', box);
      function drawAgent() {
        box.textContent = '';
        const store = R.SUPERMARKETS.find((s) => s.id === storeId) || R.SUPERMARKETS[0];
        const prefs = (state.user && state.user.prefs) || {};
        const prompt = R.shoppingToAgentPrompt(list, state.plan.checked, {
          storeId,
          extras: state.plan.extras,
          skipChecked: true,
          diets: prefs.diets || [],
          jain: !!prefs.jain,
          allergens: prefs.allergens || [],
          customAllergens: prefs.customAllergens || [],
        });
        const ta = h('textarea', { rows: 8, readonly: true, 'aria-label': 'Agent shopping prompt' }, prompt);
        append(box,
          h('p', { class: 'muted small-text' }, 'Pick your supermarket, copy the prompt, and paste it into Gemini in Chrome, Claude in Chrome, or ChatGPT Agent. Aldi and Lidl do not offer direct UK grocery delivery sites.'),
          h('div', { class: 'chips wrap', role: 'group', 'aria-label': 'Supermarket' },
            R.SUPERMARKETS.map((s) => h('button', {
              class: 'chip' + (storeId === s.id ? ' on' : ''), type: 'button', 'aria-pressed': String(storeId === s.id),
              onclick: () => { storeId = s.id; try { localStorage.setItem('rp-store', storeId); } catch (e) { /* ignore */ } drawAgent(); },
            }, s.name))),
          ta,
          h('button', { class: 'btn primary big', type: 'button', onclick: async () => {
            await copyText(prompt);
            toast('Prompt copied for ' + store.name);
            window.open(store.url, '_blank', 'noopener,noreferrer');
            close();
          } }, icon('cart'), 'Copy prompt & open ' + store.name),
          h('button', { class: 'btn big', type: 'button', onclick: async () => {
            await copyOrShow(prompt, 'shopping prompt');
          } }, icon('copy'), 'Copy prompt only'));
      }
      drawAgent();
    }

    function draw() {
      body.textContent = '';
      actionsRow.textContent = '';
      const { total, done } = totalCounts();

      if (!total) {
        summary.hidden = true;
        actionsRow.hidden = true;
        body.append(h('div', { class: 'empty' }, emptyIcon('cart'),
          h('p', null, 'Your shopping list is empty. Plan some meals or add an extra item above.'),
          h('a', { class: 'btn primary', href: '#/plan' }, 'Plan meals')));
        return;
      }

      summary.hidden = false;
      actionsRow.hidden = false;
      summary.textContent = done + ' of ' + total + ' items ticked';

      const allChecked = total > 0 && done === total;
      append(actionsRow,
        h('button', { class: 'btn small primary', type: 'button', onclick: openAgentShop }, icon('cart'), 'Shop with AI agent'),
        h('button', { class: 'btn small', type: 'button', onclick: () => copyOrShow(shopText(), 'shopping list') }, icon('copy'), 'Copy for WhatsApp'),
        navigator.share ? h('button', { class: 'btn small', type: 'button', onclick: () => navigator.share({ title: 'Shopping list', text: shopText() }).catch(() => {}) }, 'Share') : null,
        h('button', { class: 'btn small', type: 'button', onclick: () => {
          const on = !allChecked;
          list.forEach((i) => { if (on) state.plan.checked[i.key] = true; else delete state.plan.checked[i.key]; });
          state.plan.extras.forEach((x) => { x.done = on; });
          savePlan();
          draw();
        } }, allChecked ? 'Untick all' : 'Tick all'));

      mergedByAisle.forEach((g) => {
        const gDone = g.items.filter(isRowDone).length;
        const groupBox = h('input', { type: 'checkbox', checked: gDone === g.items.length, 'aria-label': 'Tick all in ' + g.aisle,
          onchange: (e) => setTicked(g.items, e.target.checked) });
        groupBox.indeterminate = gDone > 0 && gDone < g.items.length;
        body.append(h('div', { class: 'aisle' },
          h('label', { class: 'aisle-head' }, groupBox, h('h2', null, g.aisle), h('span', { class: 'small-text muted' }, gDone + '/' + g.items.length)),
          g.items.map((it) => {
            const checked = isRowDone(it);
            return h('label', { class: 'shop-item' + (checked ? ' done' : '') },
              h('input', { type: 'checkbox', checked, onchange: (e) => setTicked([it], e.target.checked) }),
              h('div', { class: 'what' },
                h('span', { class: 'qty' }, it.qtys.join(' + ') + ' '), fmtShopName(it.name, it.qtys),
                h('div', { class: 'for' }, it.recipes.join(' · '))));
          })));
      });

      if (state.plan.extras.length) {
        const exDone = state.plan.extras.filter((x) => x.done).length;
        const exBox = h('input', { type: 'checkbox', checked: exDone === state.plan.extras.length, 'aria-label': 'Tick all extra items',
          onchange: (e) => { state.plan.extras.forEach((x) => { x.done = e.target.checked; }); savePlan(); draw(); } });
        exBox.indeterminate = exDone > 0 && exDone < state.plan.extras.length;
        body.append(h('div', { class: 'aisle' },
          h('label', { class: 'aisle-head' }, exBox, h('h2', null, 'Extra items'), h('span', { class: 'small-text muted' }, exDone + '/' + state.plan.extras.length)),
          state.plan.extras.map((ex) => h('div', { class: 'shop-item extra-row' + (ex.done ? ' done' : '') },
            h('label', { class: 'extra-label' },
              h('input', { type: 'checkbox', checked: !!ex.done, onchange: (e) => { ex.done = e.target.checked; savePlan(); draw(); } }),
              h('span', { class: 'what' }, ex.name)),
            h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Remove ' + ex.name, onclick: () => {
              state.plan.extras = state.plan.extras.filter((x) => x.id !== ex.id);
              savePlan();
              draw();
            } }, icon('x', 16))))));
      }
    }

    append(app,
      summary,
      actionsRow,
      addForm,
      body,
      valid.length ? h('p', { class: 'muted small-text mt-16' }, 'Quantities are added up across your planned meals. Counted items such as onions are rounded up. Water is left off.') : null);
    draw();
  }

  /* =============================== public recipe (no login) =============================== */
  async function viewPublic(app, token) {
    clearSave();
    let r;
    try { r = await api('/public/' + encodeURIComponent(token)); } catch (e) {
      authShell(app, 'Link not valid', e.message, state.user ? h('a', { class: 'btn primary big', href: '#/recipes' }, 'Go to my recipes') : h('a', { class: 'btn primary big', href: '#/login' }, 'Go to log in'));
      return;
    }
    document.title = r.title + ' · Recipe Planner';
    let servings = r.servings;
    const body = h('div');
    function draw() {
      body.textContent = '';
      const f = R.factorFor(r, servings);
      append(body,
        h('h2', { class: 'section-head' }, 'Ingredients'),
        h('ul', { class: 'ing-list' }, r.ingredients.map((ing) =>
          h('li', { class: ing.jainFrom ? 'swapped' : null },
            h('span', { class: 'qty' }, R.fmtAmount(ing.amount * f, ing.unit)),
            h('span', null, ing.name, ing.prep ? h('div', { class: 'prep' }, ing.prep) : null)))),
        h('h2', { class: 'section-head' }, 'Method'),
        h('ol', { class: 'step-list' }, r.steps.map((s, i) =>
          h('li', null,
            h('span', { class: 'step-num' }, String(i + 1).padStart(2, '0')),
            h('div', null,
              s.title ? h('b', null, s.title) : null,
              h('div', null, stepNodes(s.text, r.ingredients, f)),
              s.timerSeconds ? h('div', { class: 'step-time' }, icon('clock', 14), R.fmtDuration(s.timerSeconds)) : null)))),
        r.notes ? h('div', { class: 'notes' }, h('b', null, 'Chef’s tips: '), r.notes) : null,
        allergenPanel(r));
    }
    append(app, h('div', { class: 'public-wrap view-enter' },
      h('p', { class: 'muted small-text' }, icon('chef-hat', 16), ' Shared by ' + r.ownerName + ' on Recipe Planner'),
      photo(r, 'hero-photo'),
      photoCredit(r),
      h('h1', { class: 'detail-title' }, r.title),
      r.description ? h('p', { class: 'muted' }, r.description) : null,
      sourceLink(r),
      h('div', { class: 'tag-row' }, tagEls(r)),
      h('div', { class: 'row between servings-row' },
        h('div', null, h('div', { class: 'small-text muted' }, 'Servings'),
          stepper(servings, 1, 50, (v) => { servings = v; draw(); })),
        h('div', { class: 'small-text muted' }, R.totalSeconds(r) ? R.fmtDuration(R.totalSeconds(r)) + ' of timers' : '')),
      r.mine ? null : h('button', { class: 'btn primary big mt-12', type: 'button', onclick: () => {
        if (state.user) { saveShared(token); return; }
        try { sessionStorage.setItem('rp-save', token); } catch (e) { /* ignore */ }
        go('#/register');
      } }, icon('plus'), 'Save to my recipes'),
      h('div', { class: 'row wrap' },
        h('button', { class: 'btn small', type: 'button', onclick: () => copyOrShow(R.recipeToText(r, servings), 'recipe') }, icon('copy'), 'Copy as text'),
        state.user ? h('a', { class: 'btn small', href: '#/recipes' }, 'My recipes') : null),
      body,
      state.user ? null : h('p', { class: 'muted small-text mt-12' }, 'Already have an account? ', h('a', { href: '#/login', onclick: () => { try { sessionStorage.setItem('rp-save', token); } catch (e) { /* ignore */ } } }, 'Log in to save it'))));
    draw();
  }

  /* =============================== sharing =============================== */
  const inviteUrl = (token) => location.origin + '/#/invite/' + token;
  const publicUrl = (token) => location.origin + '/#/view/' + token;

  function linkBlock(url, message, subject, email, note) {
    const wa = 'https://wa.me/' + (email ? '' : '') + '?text=' + encodeURIComponent(message + '\n' + url);
    const mail = 'mailto:' + (email || '') + '?subject=' + encodeURIComponent(subject) + '&body=' + encodeURIComponent(message + '\n\n' + url);
    return h('div', { class: 'link-block' },
      h('input', { type: 'text', readonly: true, value: url, 'aria-label': 'Invite link', onfocus: (e) => e.target.select() }),
      h('div', { class: 'row wrap' },
        h('a', { class: 'btn small primary', href: wa, target: '_blank', rel: 'noopener noreferrer' }, 'WhatsApp'),
        h('a', { class: 'btn small primary', href: mail }, 'Email'),
        h('button', { class: 'btn small', type: 'button', onclick: async () => { toast((await copyText(url)) ? 'Link copied' : 'Press and hold the link to copy it'); } }, 'Copy link'),
        navigator.share ? h('button', { class: 'btn small', type: 'button', onclick: () => navigator.share({ title: subject, text: message, url }).catch(() => {}) }, 'More…') : null),
      h('p', { class: 'muted small-text' }, note || 'The link works once and expires in 14 days. Anyone who opens it can join, so send it only to the person you mean.'));
  }

  const permLabel = (p) => (p === 'edit' ? 'Can edit' : 'View only');

  function permSelect(value, onchange, label) {
    return h('select', { 'aria-label': label || 'Permission', value, onchange: (e) => onchange(e.target.value) },
      h('option', { value: 'view' }, 'View only'), h('option', { value: 'edit' }, 'Can edit'));
  }

  async function openShare(r) {
    const body = h('div', { class: 'stack' });
    const close = openSheet('Share “' + r.title + '”', body);
    let tab = 'public';
    let emailVal = '';
    let emailPerm = 'view';
    let linkPerm = 'view';
    let linkOut = null;

    async function draw() {
      let info;
      try { info = await api('/recipes/' + r.id + '/shares'); } catch (e) { toast(e.message, true); close(); return; }
      r.sharedCount = info.shares.length;
      body.textContent = '';

      const tabs = h('div', { class: 'chips', role: 'group', 'aria-label': 'Share mode' },
        [['public', 'Public link'], ['people', 'Invite person' + (info.shares.length ? ' (' + info.shares.length + ')' : '')]].map(([v, label]) =>
          h('button', {
            class: 'chip' + (tab === v ? ' on' : ''), type: 'button', 'aria-pressed': String(tab === v),
            onclick: () => { tab = v; draw(); },
          }, label)));
      body.append(tabs);

      if (tab === 'public') {
        const pmsg = state.user.name + ' shared the recipe “' + r.title + '” with you: ';
        if (r.publicToken) {
          body.append(
            h('p', { class: 'muted small-text' }, 'Anyone with this link can read and cook the recipe without an account.'),
            linkBlock(publicUrl(r.publicToken), pmsg, state.user.name + ' shared a recipe with you', '',
              'This link does not expire. Stop sharing to turn it off.'),
            h('button', { class: 'btn small danger', type: 'button', onclick: async () => {
              try { await api('/recipes/' + r.id + '/public-link', 'DELETE'); r.publicToken = null; draw(); } catch (e) { toast(e.message, true); }
            } }, 'Stop sharing link'));
        } else {
          body.append(
            h('p', { class: 'muted small-text' }, 'Create a view-only link to send by WhatsApp or email. Recipients do not need an account.'),
            h('button', { class: 'btn primary big', type: 'button', onclick: async () => {
              try { const res = await api('/recipes/' + r.id + '/public-link', 'POST', {}); r.publicToken = res.token; draw(); } catch (e) { toast(e.message, true); }
            } }, 'Create public link'));
        }
      } else {
        body.append(h('h3', null, 'People with access'));
        if (!info.shares.length) body.append(h('p', { class: 'muted small-text' }, 'Only you, for now. Recipes stay private until you share them.'));
        info.shares.forEach((s) => body.append(h('div', { class: 'edit-row row between wrap' },
          h('div', { class: 'grow' }, h('b', null, s.name), h('div', { class: 'small-text muted' }, s.email)),
          permSelect(s.permission, async (v) => { try { await api('/recipes/' + r.id + '/shares/' + s.userId, 'PUT', { permission: v }); toast('Updated'); } catch (e) { toast(e.message, true); } }),
          h('button', { class: 'btn small danger', type: 'button', onclick: async () => { try { await api('/recipes/' + r.id + '/shares/' + s.userId, 'DELETE'); draw(); } catch (e) { toast(e.message, true); } } }, 'Remove'))));

        const emailIn = h('input', { type: 'email', inputmode: 'email', autocomplete: 'off', placeholder: 'friend@example.com', value: emailVal, 'aria-label': 'Their email', oninput: (e) => { emailVal = e.target.value; } });
        body.append(h('h3', null, 'Share by email'),
          h('p', { class: 'muted small-text' }, 'Existing accounts see the recipe immediately. New people receive a link (editing requires an account).'),
          emailIn,
          h('div', { class: 'row' }, permSelect(emailPerm, (v) => { emailPerm = v; }),
            h('button', { class: 'btn primary grow', type: 'button', onclick: async () => {
              try {
                const res = await api('/recipes/' + r.id + '/shares', 'POST', { email: emailVal.trim(), permission: emailPerm });
                if (res.status === 'shared') { toast('Shared with ' + res.user.name); emailVal = ''; linkOut = null; draw(); return; }
                if (res.status === 'public') r.publicToken = res.token;
                linkOut = { url: res.status === 'public' ? publicUrl(res.token) : inviteUrl(res.token), email: emailVal.trim(), perm: emailPerm, open: res.status === 'public' };
                emailVal = '';
                draw();
              } catch (e) { toast(e.message, true); }
            } }, 'Share')));

        body.append(h('h3', null, 'Single-use invite link'),
          h('div', { class: 'row' }, permSelect(linkPerm, (v) => { linkPerm = v; }),
            h('button', { class: 'btn grow', type: 'button', onclick: async () => {
              try {
                const res = await api('/recipes/' + r.id + '/invites', 'POST', { permission: linkPerm });
                linkOut = { url: inviteUrl(res.token), email: '', perm: linkPerm };
                draw();
              } catch (e) { toast(e.message, true); }
            } }, 'Create invite link')));

        if (linkOut) {
          const msg = state.user.name + ' shared the recipe “' + r.title + '” with you on Recipe Planner (' + permLabel(linkOut.perm).toLowerCase() + ').';
          body.append(h('p', null, h('b', null, 'Link ready (' + permLabel(linkOut.perm).toLowerCase() + ')')),
            linkBlock(linkOut.url, msg, state.user.name + ' shared a recipe with you', linkOut.email,
              linkOut.open ? 'Anyone with this link can read the recipe, no account needed. It does not expire.' : undefined));
        }

        if (info.invites.length) {
          body.append(h('h3', null, 'Unused links'));
          info.invites.forEach((iv) => body.append(h('div', { class: 'edit-row row between' },
            h('div', { class: 'grow small-text' }, permLabel(iv.permission) + (iv.email ? ' · for ' + iv.email : '') + ' · expires ' + new Date(iv.expiresAt).toLocaleDateString()),
            h('button', { class: 'btn small danger', type: 'button', onclick: async () => { try { await api('/invites/' + iv.id, 'DELETE'); draw(); } catch (e) { toast(e.message, true); } } }, 'Revoke'))));
        }
      }

      body.append(h('button', { class: 'btn big mt-12', type: 'button', onclick: () => { close(); render(); } }, 'Done'));
    }
    draw();
  }

  /* =============================== settings =============================== */
  function themePicker() {
    const T = window.RPTheme;
    const grid = h('div', { class: 'theme-grid', role: 'group', 'aria-label': 'Theme' });
    function draw() {
      grid.textContent = '';
      T.list.forEach((t) => {
        const prev = h('div', { class: 'prev' }, h('div', { class: 'pc' }, h('div', { class: 'l1' }), h('div', { class: 'l2' }), h('div', { class: 'pill' })));
        prev.style.background = t.c.bg;
        const pc = prev.firstChild; pc.style.background = t.c.surface; pc.style.border = '1px solid ' + t.c.bc;
        pc.children[0].style.background = t.c.text; pc.children[1].style.background = t.c.text; pc.children[2].style.background = t.c.accent;
        grid.append(h('button', {
          class: 'theme-opt', type: 'button', 'aria-pressed': String(T.current() === t.id),
          onclick: () => { T.set(t.id); draw(); },
        }, prev, h('span', { class: 'name' }, t.name, T.current() === t.id ? icon('check', 16) : null)));
      });
    }
    draw();
    return grid;
  }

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
    } }, icon('mail'), 'Invite someone to the app'));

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
            if (!(await confirmSheet('Remove user', 'Remove ' + u.name + '? Their recipes move to your account.', 'Remove', true))) return;
            try { await api('/admin/users/' + u.id, 'DELETE'); toast('Removed'); drawAdmin(); } catch (e) { toast(e.message, true); }
          } }, 'Remove') : null))));
    }
    if (state.user.role === 'admin') drawAdmin();

    // Admins: choose which of their recipes everyone can add as samples.
    const sampleAdminBox = h('div', { class: 'stack' });
    function drawSampleAdmin() {
      sampleAdminBox.textContent = '';
      if (state.user.role !== 'admin') return;
      const mine = state.recipes.filter((r) => r.access === 'owner').sort((a, b) => a.title.localeCompare(b.title));
      if (!mine.length) return;
      const picked = new Set(mine.filter((r) => r.sample).map((r) => r.id));
      const list = h('div', { class: 'sample-list' });
      const count = h('span', { class: 'small-text muted' });
      const sync = () => { count.textContent = picked.size + ' of ' + mine.length + ' offered as samples'; };
      function drawList() {
        list.textContent = '';
        mine.forEach((r) => list.append(h('label', { class: 'shop-item' },
          h('input', { type: 'checkbox', checked: picked.has(r.id), onchange: (e) => { if (e.target.checked) picked.add(r.id); else picked.delete(r.id); sync(); } }),
          h('div', { class: 'what' }, r.title))));
        sync();
      }
      const save = async () => {
        try {
          await api('/admin/samples', 'PUT', { ids: Array.from(picked) });
          state.recipes.forEach((r) => { if (r.access === 'owner') r.sample = picked.has(r.id); });
          toast('Sample recipes saved');
        } catch (e) { toast(e.message, true); }
      };
      sampleAdminBox.append(
        h('h3', null, 'Recipes offered as samples'),
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn small', type: 'button', onclick: () => { mine.forEach((r) => picked.add(r.id)); drawList(); } }, 'Select all'),
          h('button', { class: 'btn small', type: 'button', onclick: () => { picked.clear(); drawList(); } }, 'Select none'),
          count),
        list,
        h('button', { class: 'btn primary', type: 'button', onclick: save }, 'Save samples'));
      drawList();
    }
    drawSampleAdmin();

    const allergenBox = h('div', { class: 'stack' });
    function drawAllergens() {
      allergenBox.textContent = '';
      const prefs = Object.assign({ allergens: [], customAllergens: [], diets: [], hideAllergens: false, jain: false }, state.user.prefs || {});
      const save = async (next) => {
        try { const r = await api('/account/prefs', 'PUT', next); state.user = r.user; drawAllergens(); render(); }
        catch (e) { toast(e.message, true); }
      };
      const customIn = h('input', { type: 'text', placeholder: 'e.g. chickpeas, kiwi, coriander', 'aria-label': 'Add custom allergen food', maxlength: '40' });
      const addCustom = () => {
        const v = customIn.value.trim().toLowerCase();
        if (!v) return;
        customIn.value = '';
        if (prefs.customAllergens.includes(v)) return;
        save({ customAllergens: prefs.customAllergens.concat(v) });
      };
      customIn.addEventListener('keydown', onEnter(addCustom));
      allergenBox.append(
        h('p', { class: 'small-text muted' }, 'Tap the allergens you avoid, or add your own allergen foods below. Recipes that contain them are marked.'),
        h('div', { class: 'chips wrap-chips', role: 'group', 'aria-label': 'My allergens' }, R.ALLERGENS.map((a) => {
          const on = prefs.allergens.includes(a.id);
          return h('button', { class: 'chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on),
            onclick: () => save({ allergens: on ? prefs.allergens.filter((x) => x !== a.id) : prefs.allergens.concat(a.id) }) }, shortLabel(a));
        })),
        h('h3', null, 'Your own allergen foods'),
        h('div', { class: 'row' },
          customIn,
          h('button', { class: 'btn small', type: 'button', onclick: addCustom }, icon('plus'), 'Add')),
        prefs.customAllergens.length ? h('div', { class: 'chips wrap-chips', role: 'group', 'aria-label': 'Custom allergens' },
          prefs.customAllergens.map((term) => h('button', {
            class: 'chip on', type: 'button', 'aria-label': 'Remove allergen ' + term,
            onclick: () => save({ customAllergens: prefs.customAllergens.filter((x) => x !== term) }),
          }, term + ' ×'))) : null,
        h('label', { class: 'toggle-row' },
          h('input', { type: 'checkbox', checked: prefs.hideAllergens, onchange: (e) => save({ hideAllergens: e.target.checked }) }),
          h('span', null, 'Hide recipes that contain my allergens')),
        h('h3', null, 'Dietary preferences'),
        h('p', { class: 'small-text muted' }, 'Optional per-user rules used for AI recipe generation and supermarket shopping prompts. None are enforced by default.'),
        h('div', { class: 'chips wrap-chips', role: 'group', 'aria-label': 'Dietary preferences' }, R.DIETS.map((d) => {
          const on = prefs.diets.includes(d.id);
          return h('button', { class: 'chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': String(on),
            onclick: () => save({ diets: on ? prefs.diets.filter((x) => x !== d.id) : prefs.diets.concat(d.id) }) }, d.label);
        })),
        h('label', { class: 'toggle-row' },
          h('input', { type: 'checkbox', checked: !!prefs.jain, onchange: (e) => save({ jain: e.target.checked }) }),
          h('span', null, 'I follow a Jain diet')),
        h('p', { class: 'set-hint' }, 'Recipes show Jain swaps: no onion, garlic, potato, carrot or other root vegetables, mushrooms, honey or alcohol. Cooking mode and the shopping list use the swapped ingredients.'));
    }
    drawAllergens();

    const aiBox = h('div', { class: 'stack' });
    async function drawAi() {
      let ai;
      try { ai = await api('/account/ai'); } catch (e) { aiBox.textContent = ''; aiBox.append(h('p', { class: 'small-text error-text' }, e.message)); return; }
      aiBox.textContent = '';
      let provider = ai.provider || '';
      const meta = () => ai.providers.find((p) => p.id === provider) || null;
      const sel = h('select', { 'aria-label': 'AI provider' },
        h('option', { value: '' }, 'None (link import only)'),
        ai.providers.map((p) => h('option', { value: p.id }, p.label)));
      sel.value = provider;
      const model = h('input', { type: 'text', value: ai.model, 'aria-label': 'Model', autocomplete: 'off', spellcheck: 'false' });
      const base = h('input', { type: 'url', value: ai.baseUrl, placeholder: 'https://api.example.com/v1', 'aria-label': 'Base URL' });
      const key = h('input', { type: 'password', autocomplete: 'off', 'aria-label': 'API key', placeholder: ai.hasKey ? 'Saved. Type a new key to replace it.' : 'Paste your API key' });
      const hint = h('p', { class: 'small-text muted' });
      const fields = h('div', { class: 'stack' });
      function sync() {
        const m = meta();
        fields.hidden = !m;
        if (!m) return;
        model.placeholder = m.model || 'model name';
        if (!model.value || ai.providers.some((p) => p.model === model.value)) model.value = m.model;
        base.parentNode.hidden = provider !== 'custom';
        hint.textContent = 'Key: ' + m.keyHint + '. It is stored encrypted on this server and never shown again.';
      }
      sel.onchange = () => { provider = sel.value; if (provider !== ai.provider) key.placeholder = 'Paste your API key'; sync(); };
      fields.append(
        h('label', { class: 'field' }, h('span', null, 'Model'), model),
        h('label', { class: 'field' }, h('span', null, 'Base URL'), base),
        h('label', { class: 'field' }, h('span', null, 'API key'), key),
        hint);
      aiBox.append(
        h('p', { class: 'small-text muted' }, 'Used to import pages without recipe data, and to write a recipe from a dish name. Each person uses their own key.'),
        h('label', { class: 'field' }, h('span', null, 'Provider'), sel),
        fields,
        h('div', { class: 'row wrap' },
          h('button', { class: 'btn primary', type: 'button', onclick: async () => {
            try {
              ai = Object.assign(ai, await api('/account/ai', 'PUT', { provider, model: model.value, baseUrl: base.value, apiKey: key.value }));
              toast(provider ? 'AI settings saved' : 'AI turned off');
              drawAi();
            } catch (e) { toast(e.message, true); }
          } }, 'Save'),
          ai.hasKey ? h('button', { class: 'btn', type: 'button', onclick: async (e) => {
            e.target.disabled = true;
            try { await api('/account/ai/test', 'POST'); toast('Connection works'); } catch (err) { toast(err.message, true); }
            e.target.disabled = false;
          } }, 'Test connection') : null));
      sync();
    }
    drawAi();

    const settingsGroup = (title, bodyEl) => {
      const chev = icon('chevron-down', 16);
      chev.setAttribute('class', 'i chev');
      return h('details', { class: 'settings-group' },
        h('summary', null, h('span', null, title), chev),
        h('div', { class: 'settings-group-body stack' }, bodyEl));
    };

    const backupBox = h('div', { class: 'stack' },
      h('a', { class: 'btn big', href: '/api/export', download: 'recipe-planner-backup.json' }, icon('download'), 'Export my recipes (JSON)'),
      h('button', { class: 'btn big', type: 'button', onclick: () => file.click() }, icon('upload'), 'Import backup (merge)'),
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
      h('p', { class: 'muted small-text' }, 'Sample recipes are ready-made dishes to start with. You get your own copy to change as you like.'),
      h('button', { class: 'btn big', type: 'button', onclick: async () => {
        if (await addSampleRecipes()) { close(); render(); }
      } }, icon('book'), 'Add sample recipes to my account'));

    const close = openSheet('Settings', h('div', { class: 'stack' },
      h('h3', null, 'Theme'),
      themePicker(),
      h('h3', null, 'Account'),
      h('div', { class: 'small-text muted' }, 'Signed in as ' + state.user.email),
      h('div', { class: 'row' }, nameIn, h('button', { class: 'btn', type: 'button', onclick: async () => {
        try { const r = await api('/account', 'PUT', { name: nameIn.value }); state.user = r.user; toast('Name saved'); } catch (e) { toast(e.message, true); }
      } }, 'Save')),
      pwBox,
      inviteBox,
      settingsGroup('Diet and allergens', allergenBox),
      settingsGroup('AI assistant', aiBox),
      state.user.role === 'admin' ? settingsGroup('People & admin', h('div', { class: 'stack' }, sampleAdminBox, adminBox)) : null,
      settingsGroup('Recipes, samples & backup', backupBox),
      h('p', { class: 'muted small-text' }, 'Tip: on your phone use “Add to Home Screen” to open this like an app. Your recipes are private to your account until you share them.'),
      h('button', { class: 'btn danger big', type: 'button', onclick: logout }, 'Log out')));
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
    document.title = title === 'Recipe Planner' ? title : title + ' · Recipe Planner';
    app.append(h('div', { class: 'auth-card' },
      emptyIcon('chef-hat'),
      h('h1', null, title),
      subtitle ? h('p', { class: 'muted' }, subtitle) : null,
      children));
  }

  function field(label, input) { return h('label', { class: 'field' }, h('span', null, label), input); }

  function onEnter(fn) { return (e) => { if (e.key === 'Enter') { e.preventDefault(); fn(); } }; }

  const pendingSave = () => { try { return sessionStorage.getItem('rp-save'); } catch (e) { return null; } };
  const clearSave = () => { try { sessionStorage.removeItem('rp-save'); } catch (e) { /* ignore */ } };

  async function saveShared(token) {
    try {
      const r = await api('/public/' + encodeURIComponent(token) + '/copy', 'POST', {});
      state.loaded = false;
      toast('Saved to your recipes');
      go('#/recipe/' + r.id);
      render();
    } catch (e) { toast(e.message, true); go('#/recipes'); render(); }
  }

  function afterAuth(user, recipeId) {
    state.user = user;
    state.setupRequired = false;
    state.loaded = false;
    const save = pendingSave();
    if (save) { clearSave(); document.body.classList.remove('auth'); saveShared(save); return; }
    let pending = null;
    try { pending = sessionStorage.getItem('rp-invite'); sessionStorage.removeItem('rp-invite'); } catch (e) { /* ignore */ }
    document.body.classList.remove('auth');
    if (recipeId) go('#/recipe/' + recipeId);
    else if (pending) go('#/invite/' + pending);
    else go('#/recipes');
    render();
  }

  function viewLogin(app) {
    document.title = 'Recipe Planner';
    const email = h('input', { type: 'email', autocomplete: 'username', inputmode: 'email', autocapitalize: 'none', onkeydown: onEnter(submit) });
    const pw = h('input', { type: 'password', autocomplete: 'current-password', onkeydown: onEnter(submit) });
    const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
    async function submit() {
      err.hidden = true;
      try { const res = await api('/login', 'POST', { email: email.value, password: pw.value }); afterAuth(res.user); }
      catch (e) { err.textContent = e.message; err.hidden = false; }
    }

    const preview = h('div', { class: 'landing-stage', 'aria-hidden': 'true' },
      h('div', { class: 'landing-preview' },
        h('div', { class: 'landing-preview-bar' }, h('div')),
        h('div', { class: 'landing-preview-head' },
          h('div', null,
            h('div', { class: 'landing-preview-step' }, 'Step 01 / 05 · Paneer Makhani'),
            h('div', { class: 'landing-preview-title' }, 'Marinate the paneer')),
          h('span', { class: 'landing-preview-step' }, 'Serves 4')),
        h('p', { class: 'landing-preview-body' },
          'Toss ', h('b', { class: 'ing' }, '400 g paneer'), ' with ',
          h('b', { class: 'ing' }, '3 tbsp greek yoghurt'), ', ',
          h('b', { class: 'ing' }, '1 tsp kashmiri chilli powder'), ' and a pinch of salt. Leave to marinate.'),
        h('div', { class: 'landing-preview-timer' },
          h('div', null,
            h('div', { class: 'landing-timer-clock' }, '20:00'),
            h('div', { class: 'landing-timer-meta' }, 'Step timer · screen stays awake')),
          h('span', { class: 'landing-timer-pill' }, icon('play', 14), 'Start'))),
      h('div', { class: 'landing-ledger' },
        h('div', { class: 'landing-ledger-head' },
          h('span', null, 'Shopping list · grouped by aisle'),
          h('span', { class: 'landing-preview-step' }, '2 meals')),
        h('ul', { class: 'landing-ledger-rows' },
          h('li', null, h('span', { class: 'landing-ledger-qty' }, '700 g'), h('span', null, 'tomatoes'), h('span', { class: 'landing-ledger-aisle' }, 'Fresh produce')),
          h('li', null, h('span', { class: 'landing-ledger-qty' }, '400 g'), h('span', null, 'paneer'), h('span', { class: 'landing-ledger-aisle' }, 'Dairy & chilled')),
          h('li', null, h('span', { class: 'landing-ledger-qty' }, '3 tbsp'), h('span', null, 'fresh coriander'), h('span', { class: 'landing-ledger-aisle' }, 'Fresh produce')))));

    const panel = h('div', { class: 'landing-panel' },
      h('div', null,
        h('div', { class: 'landing-brand' }, icon('chef-hat', 20), h('span', null, 'Recipe Planner')),
        h('h1', { class: 'landing-title' }, 'Plan the week, shop by aisle, cook step by step'),
        h('p', { class: 'landing-sub' }, pendingSave()
          ? 'Sign in to save the shared recipe to your kitchen book'
          : 'A private kitchen book for your recipes, weekly meals and timed cooking steps')),
      h('div', { class: 'card landing-form' },
        field('Email', email), field('Password', pw), err,
        h('button', { class: 'btn primary big mt-8', type: 'button', onclick: submit }, 'Log in'),
        state.setupRequired ? h('a', { class: 'btn big', href: '#/register' }, 'Create the first account') : null,
        pendingSave() ? h('a', { class: 'btn big', href: '#/register' }, 'Create an account') : null),
      h('p', { class: 'muted small-text' }, 'Need a password reset? Ask your site admin for a link'));

    append(app, h('div', { class: 'landing view-enter' }, panel, preview));
  }

  function viewRegister(app, token) {
    const saveTok = token ? null : pendingSave();
    const first = !token && !saveTok;
    const name = h('input', { type: 'text', autocomplete: 'name', maxlength: '60' });
    const email = h('input', { type: 'email', autocomplete: 'username', inputmode: 'email', autocapitalize: 'none' });
    const pw = h('input', { type: 'password', autocomplete: 'new-password', placeholder: 'At least 10 characters' });
    const code = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'characters', placeholder: 'XXXX-XXXX-XXXX' });
    const err = h('p', { class: 'form-error', role: 'alert', hidden: true });
    async function submit() {
      err.hidden = true;
      try {
        const res = await api('/register', 'POST', { name: name.value, email: email.value, password: pw.value, setupCode: first ? code.value : undefined, invite: token, publicToken: saveTok || undefined });
        afterAuth(res.user, res.recipeId);
      } catch (e) { err.textContent = e.message; err.hidden = false; }
    }
    if (first && !state.setupRequired) { go('#/login'); return; }
    authShell(app, first ? 'Create the first account' : 'Create your account',
      first ? 'This account becomes the admin and owns all the starter recipes. You need the setup code from the server (see the README).' : (saveTok ? 'Create an account to save this recipe to your own list.' : 'You were invited to Recipe Planner.'),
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
    const found = recipeById(id);
    if (!found || !found.steps.length) return notFound(app);
    const recipe = forMe(found);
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
        'Step ' + (idx + 1) + ' · ', h('span', { class: 'chip-clock' }, tm.done ? 'Done' : R.fmtClock(remaining(tm))));
      strip.append(chip);
    });

    const bar = h('div', null);
    const progress = h('div', { class: 'cook-progress', role: 'progressbar', 'aria-valuemin': '1', 'aria-valuemax': String(recipe.steps.length), 'aria-valuenow': String(cook.idx + 1) }, bar);
    bar.style.transform = 'scaleX(' + ((cook.idx + 1) / recipe.steps.length) + ')';

    let timerBox;
    if (t) {
      const clock = h('div', { class: 'timer-clock', 'aria-live': 'off' }, t.done ? '00:00' : R.fmtClock(remaining(t)));
      const meterBar = h('div', null);
      const frac = t.total > 0 ? Math.max(0, Math.min(1, 1 - remaining(t) / t.total)) : 0;
      meterBar.style.transform = 'scaleX(' + (t.done ? 1 : frac) + ')';
      ui.clock = clock;
      ui.meter = meterBar;
      timerBox = h('div', { class: 'timer-box' + (t.done ? ' done' : t.endAt ? ' running' : '') },
        clock,
        h('div', { class: 'small-text muted' }, t.done ? 'Time is up' : t.endAt ? 'Running' : 'Ready'),
        h('div', { class: 'timer-meter', 'aria-hidden': 'true' }, meterBar),
        h('div', { class: 'row' },
          t.done
            ? h('button', { class: 'btn primary', type: 'button', onclick: () => { ensureAudio(); t.done = false; t.left = t.total; saveCook(); renderCook(); } }, icon('rotate-ccw'), 'Restart')
            : (t.endAt
              ? h('button', { class: 'btn primary', type: 'button', onclick: () => { t.left = remaining(t); t.endAt = null; saveCook(); renderCook(); } }, icon('pause'), 'Pause')
              : h('button', { class: 'btn primary', type: 'button', onclick: () => { ensureAudio(); t.endAt = Date.now() + t.left * 1000; t.done = false; saveCook(); renderCook(); } }, icon('play'), 'Start')),
          h('button', { class: 'btn', type: 'button', onclick: () => adjustTimer(t, -60) }, '−1 min'),
          h('button', { class: 'btn', type: 'button', onclick: () => adjustTimer(t, 60) }, '+1 min'),
          h('button', { class: 'btn', type: 'button', onclick: () => { t.endAt = null; t.done = false; t.left = t.total; cook.alarms.delete(cook.idx); saveCook(); renderCook(); } }, 'Reset')));
      ui.box = timerBox;
    } else {
      timerBox = h('div', { class: 'timer-box' },
        h('button', { class: 'btn', type: 'button', onclick: () => { cook.timers[cook.idx] = { total: 300, left: 300, endAt: null, done: false }; saveCook(); renderCook(); } }, icon('plus'), 'Add a timer'));
    }

    const body = h('div', { class: 'cook-body' },
      h('div', { class: 'cook-step-label' }, 'Step ' + String(cook.idx + 1).padStart(2, '0') + ' / ' + String(recipe.steps.length).padStart(2, '0')),
      h('h2', null, step.title || 'Step ' + (cook.idx + 1)),
      h('p', { class: 'cook-text' }, stepNodes(step.text, recipe.ingredients, f)),
      timerBox);

    const view = h('div', { class: 'cook', role: 'main' },
      h('div', { class: 'cook-top' },
        h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Exit cooking mode', onclick: exitCook }, icon('x')),
        h('div', { class: 'name' }, recipe.title),
        h('button', { class: 'btn small', type: 'button', onclick: openCookIngredients }, icon('list'), 'Ingredients')),
      progress,
      strip.childNodes.length ? strip : null,
      h('div', { class: 'alarm-host' }),
      body,
      h('div', { class: 'cook-nav' },
        h('button', { class: 'btn', type: 'button', disabled: cook.idx === 0, onclick: () => goStep(-1) }, icon('arrow-left'), 'Back'),
        last
          ? h('button', { class: 'btn primary', type: 'button', onclick: finishCook }, 'Finish', icon('check'))
          : h('button', { class: 'btn primary', type: 'button', onclick: () => goStep(1) }, 'Next', icon('chevron-right'))));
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
        h('span', null, icon('bell'), 'Timer done: ' + (st.title || 'Step ' + (idx + 1))),
        h('button', { class: 'btn small', type: 'button', onclick: () => dismissAlarm(idx) }, 'Dismiss')));
    });
  }

  function updateTimerUI() {
    if (!cook) return;
    const t = cook.timers[cook.idx];
    if (t && cook.ui.clock) cook.ui.clock.textContent = t.done ? '00:00' : R.fmtClock(remaining(t));
    if (t && cook.ui.meter) {
      const frac = t.total > 0 ? Math.max(0, Math.min(1, 1 - remaining(t) / t.total)) : 0;
      cook.ui.meter.style.transform = 'scaleX(' + (t.done ? 1 : frac) + ')';
    }
    document.querySelectorAll('.timer-chip').forEach((chip) => {
      const tm = cook.timers[chip.dataset.idx];
      const c = chip.querySelector('.chip-clock');
      if (tm && c) c.textContent = tm.done ? 'Done' : R.fmtClock(remaining(tm));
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

  async function exitCook() {
    const running = Object.values(cook.timers).some((t) => t.endAt);
    if (running && !(await confirmSheet('Timers running', 'Leave cooking mode? Timers keep counting and you can resume.', 'Leave'))) return;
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
    toast(title + ' is ready');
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
    const close = openSheet('Ingredients (serves ' + servings + ')', h('div', null,
      h('p', { class: 'muted small-text' }, 'Tick items as you prep'),
      list,
      h('div', { class: 'stack mt-16' }, h('button', { class: 'btn primary big', type: 'button', onclick: () => close() }, 'Back to cooking'))));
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
        app.append(h('div', { class: 'empty' }, emptyIcon('alert'),
          h('p', null, 'Could not reach the server: ' + e.message),
          h('button', { class: 'btn primary', type: 'button', onclick: render }, 'Try again')));
        return;
      }
      if (seq !== renderSeq) return;
      app.textContent = '';
    }

    if (seg[0] === 'view') { document.body.classList.add('auth'); return viewPublic(app, seg[1] || ''); }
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
        app.append(h('div', { class: 'empty' }, emptyIcon('alert'),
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
