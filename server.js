'use strict';
/*
 * Recipe Planner server. Zero dependencies (Node 18+).
 * - Serves the static web app from ./public
 * - JSON API for recipes and the weekly plan, stored as files in DATA_DIR
 * No login by design: run it on a trusted network (see README).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');

const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC_DIR = path.join(__dirname, 'public');
const SEED_FILE = path.join(__dirname, 'seed', 'recipes.json');
const RECIPES_FILE = path.join(DATA_DIR, 'recipes.json');
const PLAN_FILE = path.join(DATA_DIR, 'plan.json');
const MAX_BODY = 1024 * 1024; // 1 MB

const UNITS = ['', 'g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'pinch', 'handful'];
const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/* ---------------- errors & validation ---------------- */
class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function str(v, max, field, required) {
  if (v === undefined || v === null) v = '';
  if (typeof v !== 'string') throw new HttpError(400, field + ' must be text');
  v = v.trim();
  if (required && !v) throw new HttpError(400, field + ' is required');
  if (v.length > max) throw new HttpError(400, field + ' is too long (max ' + max + ')');
  return v;
}

function num(v, min, max, field) {
  const n = Number(v);
  if (!isFinite(n) || n < min || n > max) throw new HttpError(400, field + ' must be a number between ' + min + ' and ' + max);
  return n;
}

function cleanRecipe(input, id) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Recipe must be an object');
  const title = str(input.title, 120, 'Title', true);
  const description = str(input.description, 500, 'Description');
  const servings = Math.round(num(input.servings === undefined ? 4 : input.servings, 1, 50, 'Servings'));
  const notes = str(input.notes, 2000, 'Notes');

  const tagsIn = input.tags === undefined ? [] : input.tags;
  if (!Array.isArray(tagsIn) || tagsIn.length > 12) throw new HttpError(400, 'Tags must be a list of up to 12');
  const tags = Array.from(new Set(tagsIn.map((t) => str(t, 30, 'Tag').toLowerCase()).filter(Boolean)));

  const ingIn = input.ingredients === undefined ? [] : input.ingredients;
  if (!Array.isArray(ingIn) || ingIn.length > 100) throw new HttpError(400, 'Ingredients must be a list of up to 100');
  const used = new Set();
  const ingredients = ingIn.map((i, idx) => {
    if (!i || typeof i !== 'object') throw new HttpError(400, 'Ingredient ' + (idx + 1) + ' is invalid');
    let iid = typeof i.id === 'string' && /^i\d{1,4}$/.test(i.id) && !used.has(i.id) ? i.id : null;
    if (!iid) { let n = 1; while (used.has('i' + n)) n++; iid = 'i' + n; }
    used.add(iid);
    const unit = i.unit === undefined || i.unit === null ? '' : String(i.unit);
    if (!UNITS.includes(unit)) throw new HttpError(400, 'Unknown unit "' + unit + '"');
    return {
      id: iid,
      name: str(i.name, 80, 'Ingredient name', true),
      amount: num(i.amount === undefined || i.amount === '' ? 0 : i.amount, 0, 100000, 'Ingredient amount'),
      unit,
      prep: str(i.prep, 100, 'Ingredient note'),
    };
  });

  const stepsIn = input.steps === undefined ? [] : input.steps;
  if (!Array.isArray(stepsIn) || stepsIn.length > 60) throw new HttpError(400, 'Steps must be a list of up to 60');
  const steps = stepsIn.map((s, idx) => {
    if (!s || typeof s !== 'object') throw new HttpError(400, 'Step ' + (idx + 1) + ' is invalid');
    return {
      title: str(s.title, 80, 'Step title'),
      text: str(s.text, 1500, 'Step text', true),
      timerSeconds: Math.round(num(s.timerSeconds === undefined || s.timerSeconds === '' ? 0 : s.timerSeconds, 0, 86400, 'Step timer')),
    };
  });

  return { id, title, description, servings, tags, ingredients, steps, notes };
}

function cleanPlan(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new HttpError(400, 'Plan must be an object');
  const itemsIn = input.items === undefined ? [] : input.items;
  if (!Array.isArray(itemsIn) || itemsIn.length > 100) throw new HttpError(400, 'Plan items must be a list of up to 100');
  const items = itemsIn.map((it) => {
    if (!it || typeof it !== 'object') throw new HttpError(400, 'Plan item is invalid');
    const day = it.day === undefined || it.day === null ? '' : String(it.day);
    if (!DAYS.includes(day)) throw new HttpError(400, 'Unknown day "' + day + '"');
    return {
      id: str(it.id || crypto.randomUUID(), 60, 'Plan item id', true),
      recipeId: str(it.recipeId, 80, 'Recipe id', true),
      servings: Math.round(num(it.servings === undefined ? 4 : it.servings, 1, 100, 'Servings')),
      day,
    };
  });
  const checkedIn = input.checked === undefined ? {} : input.checked;
  if (!checkedIn || typeof checkedIn !== 'object' || Array.isArray(checkedIn)) throw new HttpError(400, 'checked must be an object');
  const keys = Object.keys(checkedIn);
  if (keys.length > 1000) throw new HttpError(400, 'Too many checked items');
  const checked = {};
  for (const k of keys) {
    if (k.length <= 200 && checkedIn[k] === true) checked[k] = true;
  }
  return { items, checked };
}

/* ---------------- storage ---------------- */
let recipes = [];
let plan = { items: [], checked: {} };
let writeChain = Promise.resolve();

function atomicWrite(file, data) {
  // Serialise writes so concurrent requests can't interleave.
  writeChain = writeChain.then(async () => {
    const tmp = file + '.' + process.pid + '.tmp';
    await fs.promises.writeFile(tmp, JSON.stringify(data, null, 2));
    await fs.promises.rename(tmp, file);
  });
  return writeChain;
}

function readSeed() {
  return JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')).map((r) => cleanRecipe(r, r.id));
}

function loadData() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  if (fs.existsSync(RECIPES_FILE)) {
    recipes = JSON.parse(fs.readFileSync(RECIPES_FILE, 'utf8'));
  } else {
    recipes = readSeed();
    fs.writeFileSync(RECIPES_FILE, JSON.stringify(recipes, null, 2));
  }
  if (fs.existsSync(PLAN_FILE)) {
    plan = cleanPlan(JSON.parse(fs.readFileSync(PLAN_FILE, 'utf8')));
  } else {
    plan = { items: [], checked: {} };
    fs.writeFileSync(PLAN_FILE, JSON.stringify(plan, null, 2));
  }
}

/* ---------------- http helpers ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; connect-src 'self'; " +
    "manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

function send(res, status, body, headers) {
  const h = Object.assign({}, SECURITY_HEADERS, headers || {});
  res.writeHead(status, h);
  res.end(body);
}

function sendJson(res, status, obj, extra) {
  send(res, status, JSON.stringify(obj), Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extra || {}));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Request too large')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => {
      if (!chunks.length) return resolve(undefined);
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

/* ---------------- API ---------------- */
async function handleApi(req, res, pathname) {
  const method = req.method;
  const parts = pathname.split('/').filter(Boolean); // ['api', ...]
  const [, resource, rid] = parts;

  if (resource === 'recipes' && !rid) {
    if (method === 'GET') return sendJson(res, 200, recipes);
    if (method === 'POST') {
      const body = await readBody(req);
      const recipe = cleanRecipe(body, crypto.randomUUID());
      recipes.push(recipe);
      await atomicWrite(RECIPES_FILE, recipes);
      return sendJson(res, 201, recipe);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (resource === 'recipes' && rid) {
    const idx = recipes.findIndex((r) => r.id === rid);
    if (method === 'GET') {
      if (idx < 0) throw new HttpError(404, 'Recipe not found');
      return sendJson(res, 200, recipes[idx]);
    }
    if (method === 'PUT') {
      if (idx < 0) throw new HttpError(404, 'Recipe not found');
      const body = await readBody(req);
      recipes[idx] = cleanRecipe(body, rid);
      await atomicWrite(RECIPES_FILE, recipes);
      return sendJson(res, 200, recipes[idx]);
    }
    if (method === 'DELETE') {
      if (idx < 0) throw new HttpError(404, 'Recipe not found');
      recipes.splice(idx, 1);
      // Drop deleted recipe from the plan too.
      plan = { items: plan.items.filter((i) => i.recipeId !== rid), checked: plan.checked };
      await atomicWrite(RECIPES_FILE, recipes);
      await atomicWrite(PLAN_FILE, plan);
      return sendJson(res, 200, { ok: true });
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (resource === 'plan' && !rid) {
    if (method === 'GET') return sendJson(res, 200, plan);
    if (method === 'PUT') {
      plan = cleanPlan(await readBody(req));
      await atomicWrite(PLAN_FILE, plan);
      return sendJson(res, 200, plan);
    }
    throw new HttpError(405, 'Method not allowed');
  }

  if (resource === 'export' && method === 'GET') {
    return sendJson(res, 200, { version: 1, exportedAt: new Date().toISOString(), recipes, plan }, {
      'Content-Disposition': 'attachment; filename="recipe-planner-backup.json"',
    });
  }

  if (resource === 'import' && method === 'POST') {
    const body = await readBody(req);
    if (!body || !Array.isArray(body.recipes)) throw new HttpError(400, 'Backup must contain a recipes list');
    if (body.recipes.length > 500) throw new HttpError(400, 'Too many recipes');
    const mode = body.mode === 'replace' ? 'replace' : 'merge';
    const cleaned = body.recipes.map((r) => cleanRecipe(r, typeof r.id === 'string' && r.id ? r.id.slice(0, 80) : crypto.randomUUID()));
    if (mode === 'replace') recipes = cleaned;
    else for (const r of cleaned) {
      const i = recipes.findIndex((x) => x.id === r.id);
      if (i >= 0) recipes[i] = r; else recipes.push(r);
    }
    await atomicWrite(RECIPES_FILE, recipes);
    return sendJson(res, 200, { ok: true, count: recipes.length });
  }

  if (resource === 'restore-starters' && method === 'POST') {
    let added = 0;
    for (const r of readSeed()) {
      if (!recipes.some((x) => x.id === r.id)) { recipes.push(r); added++; }
    }
    await atomicWrite(RECIPES_FILE, recipes);
    return sendJson(res, 200, { ok: true, added });
  }

  throw new HttpError(404, 'Not found');
}

/* ---------------- static files ---------------- */
function serveStatic(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (e) { throw new HttpError(400, 'Bad path'); }
  if (rel.includes('\0')) throw new HttpError(400, 'Bad path');
  if (rel === '/' || rel === '') rel = '/index.html';
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (file !== PUBLIC_DIR && !file.startsWith(PUBLIC_DIR + path.sep)) throw new HttpError(403, 'Forbidden');
  let stat;
  try { stat = fs.statSync(file); } catch (e) { throw new HttpError(404, 'Not found'); }
  if (!stat.isFile()) throw new HttpError(404, 'Not found');
  const ext = path.extname(file).toLowerCase();
  const type = MIME[ext] || 'application/octet-stream';
  // No long caching: the app is small and we want updates to show immediately.
  const headers = { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache' };
  if (req.method === 'HEAD') return send(res, 200, undefined, headers);
  res.writeHead(200, Object.assign({}, SECURITY_HEADERS, headers));
  fs.createReadStream(file).pipe(res);
}

/* ---------------- server ---------------- */
async function handler(req, res) {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    if (pathname === '/healthz') return sendJson(res, 200, { ok: true });
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    return serveStatic(req, res, pathname);
  } catch (err) {
    if (err instanceof HttpError) return sendJson(res, err.status, { error: err.message });
    console.error('Unhandled error:', err);
    return sendJson(res, 500, { error: 'Server error' });
  }
}

function createServer() {
  loadData();
  return http.createServer(handler);
}

if (require.main === module) {
  const server = createServer();
  server.listen(PORT, HOST, () => {
    console.log('Recipe Planner running on http://' + HOST + ':' + PORT + '  (data: ' + DATA_DIR + ')');
  });
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
}

module.exports = { createServer, cleanRecipe, cleanPlan };
