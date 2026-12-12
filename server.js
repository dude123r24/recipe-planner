'use strict';
/*
 * Recipe Planner server. Node 18+; the only dependency is `pg`.
 *  - Serves the static web app from ./public
 *  - JSON API with accounts, sessions, per-user recipes, sharing (view / edit) and invite links
 *  - Data lives in PostgreSQL when DATABASE_URL is set (see store.js), else in DATA_DIR/db.json.
 *    A db.json found next to an empty database is imported once, then renamed.
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { promisify } = require('util');
const { URL } = require('url');
const importer = require('./importer.js');
const { openStore } = require('./store.js');
const R = require('./public/lib.js');

const scrypt = promisify(crypto.scrypt);

/* ---------------- configuration ---------------- */
const PORT = parseInt(process.env.PORT || '8080', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, 'data'));
const PUBLIC_DIR = path.join(__dirname, 'public');
const SEED_FILE = path.join(__dirname, 'seed', 'recipes.json');
const DB_FILE = path.join(DATA_DIR, 'db.json');
const DATABASE_URL = process.env.DATABASE_URL || '';
const SETUP_FILE = path.join(DATA_DIR, 'setup-code.txt');
// Set TRUST_PROXY=1 only when the app sits behind a proxy you control (Cloudflare Tunnel, Caddy...).
const TRUST_PROXY = process.env.TRUST_PROXY === '1';
const PUBLIC_URL = (process.env.PUBLIC_URL || '').replace(/\/+$/, '');
const COOKIE = 'rp_session';
const MAX_BODY = 1024 * 1024;
const DAY = 24 * 3600 * 1000;
const SESSION_MS = 30 * DAY;
const INVITE_MS = 14 * DAY;
const RESET_MS = DAY;

const UNITS = ['', 'g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'pinch', 'handful'];
const DAYS = ['', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const PERMS = ['view', 'edit'];

/* ---------------- errors & validation ---------------- */
class Reply { constructor(status, body, headers) { this.status = status; this.body = body; this.headers = headers; } }
const reply = (status, body, headers) => new Reply(status, body, headers);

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

function cleanEmail(v) {
  const e = str(v, 120, 'Email', true).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) throw new HttpError(400, 'Please enter a valid email address');
  return e;
}

function cleanPassword(v) {
  if (typeof v !== 'string') throw new HttpError(400, 'Password is required');
  if (v.length < 10) throw new HttpError(400, 'Password must be at least 10 characters');
  if (v.length > 200) throw new HttpError(400, 'Password is too long (max 200)');
  return v;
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

  const image = cleanImage(input.image);
  return {
    id, title, description, servings, tags, ingredients, steps, notes, image,
    imageCredit: image ? str(input.imageCredit, 300, 'Photo credit') : '',
    imageCreditUrl: image ? cleanUrl(input.imageCreditUrl, 'Photo credit link') : '',
    source: cleanUrl(input.source, 'Source link'),
  };
}

/* A photo is either one uploaded to this server (/photos/<id>.jpg) or an https link. */
// /photos/<id> is the current form; /api/photos/<id> came from an earlier upload route.
const LOCAL_PHOTO = /^\/(api\/)?photos\/[0-9a-f-]{36}\.(jpg|jpeg|png|webp)$/;
function cleanImage(v) {
  if (typeof v === 'string' && LOCAL_PHOTO.test(v)) return v;
  return cleanUrl(v, 'Image link');
}

/* An optional https link (dish photo, page the recipe came from). Plain http is upgraded, since the app runs on https. */
function cleanUrl(v, label, allowLocalPhoto) {
  if (v === undefined || v === null || v === '') return '';
  if (typeof v !== 'string' || v.length > 1000) throw new HttpError(400, label + ' is too long');
  const trimmed = v.trim();
  if (allowLocalPhoto && /^\/api\/photos\/[a-f0-9-]{36}\.(jpg|jpeg|png|webp)$/.test(trimmed)) return trimmed;
  let u;
  try { u = new URL(trimmed); } catch (e) { throw new HttpError(400, label + ' must be a full web address'); }
  if (u.protocol === 'http:') u.protocol = 'https:';
  if (u.protocol !== 'https:') throw new HttpError(400, label + ' must start with https://');
  return u.toString();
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
  for (const k of keys) if (k.length <= 200 && checkedIn[k] === true) checked[k] = true;
  const extrasIn = input.extras === undefined ? [] : input.extras;
  if (!Array.isArray(extrasIn) || extrasIn.length > 100) throw new HttpError(400, 'Extra items must be a list of up to 100');
  const extras = extrasIn.map((ex) => {
    if (!ex || typeof ex !== 'object') throw new HttpError(400, 'Extra item is invalid');
    return {
      id: str(ex.id || crypto.randomUUID(), 60, 'Extra item id', true),
      name: str(ex.name, 80, 'Extra item name', true),
      done: !!ex.done,
    };
  });
  return { items, checked, extras };
}

/* ---------------- crypto helpers ---------------- */
const sha256 = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const newId = () => crypto.randomUUID();

const SCRYPT = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

async function hashPassword(pw) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(pw, salt, 64, SCRYPT);
  return ['scrypt', SCRYPT.N, SCRYPT.r, SCRYPT.p, salt.toString('base64'), key.toString('base64')].join('$');
}

async function verifyPassword(pw, stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return false;
  const [, N, r, p, saltB64, keyB64] = parts;
  const expected = Buffer.from(keyB64, 'base64');
  const key = await scrypt(pw, Buffer.from(saltB64, 'base64'), expected.length, { N: +N, r: +r, p: +p, maxmem: 64 * 1024 * 1024 });
  return key.length === expected.length && crypto.timingSafeEqual(key, expected);
}

function safeEqual(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}

let DUMMY_HASH = null; // used so unknown emails take as long to reject as wrong passwords

/* ---------------- rate limiting (in memory) ---------------- */
function makeLimiter(max, windowMs) {
  const hits = new Map();
  const prune = (key) => {
    const now = Date.now();
    const arr = (hits.get(key) || []).filter((t) => t > now - windowMs);
    if (arr.length) hits.set(key, arr); else hits.delete(key);
    return arr;
  };
  return {
    blocked: (key) => prune(key).length >= max,
    add: (key) => { const arr = prune(key); arr.push(Date.now()); hits.set(key, arr); },
    reset: (key) => hits.delete(key),
    sweep: () => { for (const k of Array.from(hits.keys())) prune(k); },
  };
}

const loginFails = makeLimiter(10, 15 * 60 * 1000);
const registerHits = makeLimiter(Number(process.env.REGISTER_LIMIT) || 10, 60 * 60 * 1000);
const tokenLookups = makeLimiter(60, 10 * 60 * 1000);
const importHits = makeLimiter(40, 60 * 60 * 1000);
const photoHits = makeLimiter(120, 60 * 60 * 1000);

/* ---------------- database ---------------- */
let db = null;
let store = null;
let pending = 0;
let dirty = false;
let chain = Promise.resolve();
let setupCode = null;

function readSeed() {
  return JSON.parse(fs.readFileSync(SEED_FILE, 'utf8')).map((r) => cleanRecipe(r, r.id));
}

function emptyDb() {
  return {
    version: 2,
    users: [],
    // Starter recipes begin life unowned. The first account created claims them.
    recipes: readSeed().map((r) => Object.assign(r, { ownerId: null, seedId: r.id, shares: [], updatedAt: new Date().toISOString() })),
    plans: {},
    sessions: [],
    invites: [],
    resets: [],
  };
}

function normaliseDb(d) {
  d.users = d.users || [];
  d.recipes = d.recipes || [];
  d.recipes.forEach((r) => { r.shares = r.shares || []; });
  d.plans = d.plans || {};
  d.sessions = d.sessions || [];
  d.invites = d.invites || [];
  d.resets = d.resets || [];
  return d;
}

async function loadDb() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  try {
    const probe = path.join(DATA_DIR, '.write-test');
    fs.writeFileSync(probe, 'ok');
    fs.unlinkSync(probe);
  } catch (e) {
    throw new Error('Cannot write to DATA_DIR (' + DATA_DIR + '): ' + e.message +
      '. If this is a Docker bind mount on Linux, run: sudo chown -R 1000:1000 ./data');
  }
  if (store) await store.close();
  store = openStore({ dataDir: DATA_DIR, databaseUrl: DATABASE_URL });
  let loaded = await store.load();
  if (!loaded && store.kind === 'postgres' && fs.existsSync(DB_FILE)) {
    // First start on PostgreSQL: bring the old file across, and keep it as a backup.
    loaded = JSON.parse(fs.readFileSync(DB_FILE, 'utf8'));
    normaliseDb(loaded);
    await store.save(loaded);
    const kept = DB_FILE + '.migrated-' + new Date().toISOString().slice(0, 10);
    fs.renameSync(DB_FILE, kept);
    console.log('Imported ' + loaded.users.length + ' accounts and ' + loaded.recipes.length + ' recipes from db.json into PostgreSQL. The old file is now ' + kept);
  }
  if (loaded) {
    db = normaliseDb(loaded);
  } else {
    db = emptyDb();
    await store.save(db);
  }
  if (sweepExpired()) await store.save(db);
  // The admin CLI (or another server process) changed the data: reload it.
  await store.watch(() => { dirty = true; });
}

function persist() {
  pending++;
  chain = chain
    .then(() => store.save(db))
    .catch((e) => console.error('Failed to save data:', e))
    .then(() => { pending--; });
  return chain;
}

async function reloadIfChanged() {
  if (!dirty || pending > 0) return;
  dirty = false;
  try {
    const fresh = await store.load();
    if (fresh) db = normaliseDb(fresh);
  } catch (e) { console.error('Reload failed, serving from memory:', e.message); }
}

function sweepExpired() {
  const now = Date.now();
  const before = db.sessions.length + db.invites.length + db.resets.length;
  db.sessions = db.sessions.filter((s) => s.expiresAt > now);
  db.invites = db.invites.filter((i) => i.expiresAt > now);
  db.resets = db.resets.filter((r) => r.expiresAt > now);
  return before !== db.sessions.length + db.invites.length + db.resets.length;
}

function prepareSetupCode() {
  if (db.users.length > 0) {
    setupCode = null;
    try { fs.unlinkSync(SETUP_FILE); } catch (e) { /* none */ }
    return;
  }
  let code = (process.env.SETUP_CODE || '').trim();
  if (code && code.replace(/[^A-Za-z0-9]/g, '').length < 8) {
    console.warn('SETUP_CODE is shorter than 8 letters/digits; generating a random one instead.');
    code = '';
  }
  if (!code) {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const bytes = crypto.randomBytes(12);
    const chars = Array.from(bytes, (b) => alphabet[b % alphabet.length]).join('');
    code = chars.slice(0, 4) + '-' + chars.slice(4, 8) + '-' + chars.slice(8, 12);
  }
  setupCode = code;
  fs.writeFileSync(SETUP_FILE, code + '\n', { mode: 0o600 });
  console.log('FIRST-TIME SETUP: open the site, choose "Create the first account" and enter setup code: ' + code);
}

const normCode = (s) => String(s || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();

/* ---------------- request helpers ---------------- */
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8',
};

const BASE_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':
    "default-src 'self'; img-src 'self' data: https:; style-src 'self'; script-src 'self'; connect-src 'self'; " +
    "manifest-src 'self'; worker-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'",
};

function isHttps(req) {
  if (req.socket && req.socket.encrypted) return true;
  if (!TRUST_PROXY) return false;
  if (String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim() === 'https') return true;
  return /"scheme"\s*:\s*"https"/.test(String(req.headers['cf-visitor'] || ''));
}

function clientIp(req) {
  if (TRUST_PROXY) {
    const cf = req.headers['cf-connecting-ip'];
    if (cf) return String(cf).trim();
    const xf = req.headers['x-forwarded-for'];
    if (xf) return String(xf).split(',')[0].trim();
  }
  return (req.socket && req.socket.remoteAddress) || 'unknown';
}

function headersFor(req, extra) {
  const h = Object.assign({}, BASE_HEADERS, extra || {});
  if (isHttps(req)) h['Strict-Transport-Security'] = 'max-age=31536000';
  return h;
}

function send(req, res, status, body, extra) {
  res.writeHead(status, headersFor(req, extra));
  res.end(body);
}

function sendJson(req, res, status, obj, extra) {
  send(req, res, status, JSON.stringify(obj), Object.assign({ 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }, extra || {}));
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
      if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return reject(new HttpError(415, 'Send JSON'));
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch (e) { reject(new HttpError(400, 'Invalid JSON')); }
    });
    req.on('error', reject);
  });
}

function getCookie(req, name) {
  const h = req.headers.cookie;
  if (!h) return null;
  for (const part of h.split(';')) {
    const i = part.indexOf('=');
    if (i > 0 && part.slice(0, i).trim() === name) return part.slice(i + 1).trim();
  }
  return null;
}

function cookieHeader(req, token, maxAgeSec) {
  const parts = [COOKIE + '=' + token, 'Path=/', 'HttpOnly', 'SameSite=Lax', 'Max-Age=' + maxAgeSec];
  if (isHttps(req)) parts.push('Secure');
  return parts.join('; ');
}

// Cross-site request forgery: every state-changing call needs our custom header (browsers only
// let same-origin scripts add it) and, when the browser sends an Origin, it must be this site.
function csrfCheck(req) {
  if (req.headers['x-requested-with'] !== 'recipe-planner') throw new HttpError(403, 'Missing request header');
  const origin = req.headers.origin;
  if (origin !== undefined) {
    let host;
    try { host = new URL(origin).host; } catch (e) { throw new HttpError(403, 'Bad origin'); }
    const allowed = new Set([req.headers.host]);
    if (TRUST_PROXY && req.headers['x-forwarded-host']) allowed.add(String(req.headers['x-forwarded-host']).split(',')[0].trim());
    if (PUBLIC_URL) { try { allowed.add(new URL(PUBLIC_URL).host); } catch (e) { /* ignore */ } }
    if (!allowed.has(host)) throw new HttpError(403, 'Cross-site request blocked');
  }
}

/* ---------------- domain helpers ---------------- */
const userById = (id) => db.users.find((u) => u.id === id);
const userByEmail = (e) => db.users.find((u) => u.email === e);
const prefsOf = (u) => ({
  allergens: (u.prefs && Array.isArray(u.prefs.allergens)) ? u.prefs.allergens : [],
  customAllergens: (u.prefs && Array.isArray(u.prefs.customAllergens)) ? u.prefs.customAllergens : [],
  diets: (u.prefs && Array.isArray(u.prefs.diets)) ? u.prefs.diets : [],
  hideAllergens: !!(u.prefs && u.prefs.hideAllergens),
  jain: !!(u.prefs && u.prefs.jain),
});
const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role, prefs: prefsOf(u) });

function accessOf(user, recipe) {
  if (recipe.ownerId === user.id) return 'owner';
  const s = recipe.shares.find((x) => x.userId === user.id);
  if (!s) return null;
  return s.permission === 'edit' ? 'edit' : 'view';
}

function getRecipe(user, id, need) {
  const recipe = db.recipes.find((r) => r.id === id);
  const access = recipe ? accessOf(user, recipe) : null;
  if (!recipe || !access) throw new HttpError(404, 'Recipe not found');
  if (need === 'edit' && access === 'view') throw new HttpError(403, 'You only have view access to this recipe');
  if (need === 'owner' && access !== 'owner') throw new HttpError(403, 'Only the owner can do this');
  return { recipe, access };
}

function outRecipe(recipe, user) {
  const owner = userById(recipe.ownerId);
  const o = {
    id: recipe.id, title: recipe.title, description: recipe.description, servings: recipe.servings,
    tags: recipe.tags, ingredients: recipe.ingredients, steps: recipe.steps, notes: recipe.notes,
    image: recipe.image || '', imageCredit: recipe.imageCredit || '', imageCreditUrl: recipe.imageCreditUrl || '', source: recipe.source || '',
    access: accessOf(user, recipe), ownerName: owner ? owner.name : 'Unknown',
  };
  if (o.access === 'owner') { o.sharedCount = recipe.shares.length; o.publicToken = recipe.publicToken || null; o.sample = !!recipe.sample; }
  return o;
}

function planFor(user) {
  const stored = db.plans[user.id] || { items: [], checked: {}, extras: [] };
  const items = stored.items.filter((i) => {
    const r = db.recipes.find((x) => x.id === i.recipeId);
    return r && accessOf(user, r);
  });
  return { items, checked: stored.checked || {}, extras: Array.isArray(stored.extras) ? stored.extras : [] };
}

function createSession(userId) {
  const token = newToken();
  const now = Date.now();
  db.sessions.push({ id: sha256(token), userId, createdAt: now, lastSeen: now, expiresAt: now + SESSION_MS });
  return token;
}

function currentUser(req) {
  const token = getCookie(req, COOKIE);
  if (!token) return null;
  const sid = sha256(token);
  const s = db.sessions.find((x) => x.id === sid);
  if (!s || s.expiresAt < Date.now()) return null;
  const user = userById(s.userId);
  if (!user) return null;
  req.session = s;
  if (Date.now() - s.lastSeen > DAY) { // sliding expiry, saved at most once a day
    s.lastSeen = Date.now();
    s.expiresAt = Date.now() + SESSION_MS;
    persist();
  }
  return user;
}

function publicRecipe(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  return db.recipes.find((r) => r.publicToken && safeEqual(r.publicToken, token)) || null;
}

function findInvite(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const h = sha256(token);
  const inv = db.invites.find((i) => i.tokenHash === h);
  if (!inv || inv.usedBy || inv.expiresAt < Date.now()) return null;
  return inv;
}

function addShare(recipe, userId, permission) {
  const existing = recipe.shares.find((s) => s.userId === userId);
  if (existing) {
    if (permission === 'edit') existing.permission = 'edit';
  } else {
    if (recipe.shares.length >= 50) throw new HttpError(400, 'This recipe is already shared with 50 people');
    recipe.shares.push({ userId, permission });
  }
}

function makeInvite(user, recipeId, permission, email) {
  const active = db.invites.filter((i) => i.createdBy === user.id && !i.usedBy && i.expiresAt > Date.now()).length;
  if (active >= 50) throw new HttpError(400, 'You have too many unused invite links. Revoke some first.');
  const token = newToken();
  const inv = {
    id: newId(), tokenHash: sha256(token), createdBy: user.id, recipeId: recipeId || null,
    permission, email: email || null, createdAt: Date.now(), expiresAt: Date.now() + INVITE_MS, usedBy: null,
  };
  db.invites.push(inv);
  return { token, invite: inv };
}

const invitePublic = (i) => ({ id: i.id, permission: i.permission, email: i.email, createdAt: i.createdAt, expiresAt: i.expiresAt });

function cleanPerm(v) {
  if (!PERMS.includes(v)) throw new HttpError(400, 'Permission must be "view" or "edit"');
  return v;
}

function removeUserTraces(userId) {
  db.sessions = db.sessions.filter((s) => s.userId !== userId);
  db.recipes.forEach((r) => { r.shares = r.shares.filter((s) => s.userId !== userId); });
  db.invites = db.invites.filter((i) => i.createdBy !== userId && i.usedBy !== userId);
  db.resets = db.resets.filter((r) => r.userId !== userId);
  delete db.plans[userId];
}

/* ---------------- routes ---------------- */
const routes = [];
function route(method, pattern, auth, fn) {
  const keys = [];
  const re = new RegExp('^' + pattern.replace(/:([a-zA-Z]+)/g, (m, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
  routes.push({ method, re, keys, auth, fn });
}

/* --- session --- */
route('GET', '/api/session', false, ({ user }) => ({
  user: user ? publicUser(user) : null,
  setupRequired: db.users.length === 0,
}));

route('POST', '/api/register', false, async ({ req, body }) => {
  const ip = clientIp(req);
  if (registerHits.blocked('ip:' + ip)) throw new HttpError(429, 'Too many sign-up attempts. Try again later.');
  registerHits.add('ip:' + ip);
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Missing details');
  const name = str(body.name, 60, 'Name', true);
  const email = cleanEmail(body.email);
  const password = cleanPassword(body.password);

  const first = db.users.length === 0;
  let invite = null;
  if (first) {
    if (!setupCode || !safeEqual(normCode(body.setupCode), normCode(setupCode))) throw new HttpError(403, 'That setup code is not right');
  } else {
    invite = findInvite(body.invite);
    // A public recipe link also lets a visitor sign up, so they can save that recipe to their own account.
    if (!invite && !publicRecipe(body.publicToken)) throw new HttpError(403, 'You need a valid invite link to create an account. Ask the person who invited you for a new one.');
  }
  if (userByEmail(email)) throw new HttpError(409, 'An account with that email already exists. Please log in instead.');

  const user = { id: newId(), email, name, role: first ? 'admin' : 'user', passHash: await hashPassword(password), createdAt: Date.now() };
  db.users.push(user);
  if (first) {
    db.recipes.forEach((r) => { if (!r.ownerId) r.ownerId = user.id; });
    setupCode = null;
    try { fs.unlinkSync(SETUP_FILE); } catch (e) { /* ignore */ }
  } else {
    if (invite) {
      const recipe = invite.recipeId && db.recipes.find((r) => r.id === invite.recipeId);
      if (recipe && recipe.ownerId !== user.id) addShare(recipe, user.id, invite.permission);
      invite.usedBy = user.id;
    }
  }
  const token = createSession(user.id);
  await persist();
  return reply(201, { user: publicUser(user), recipeId: invite && invite.recipeId }, { 'Set-Cookie': cookieHeader(req, token, SESSION_MS / 1000) });
});

route('POST', '/api/login', false, async ({ req, body }) => {
  if (!body || typeof body.email !== 'string' || typeof body.password !== 'string') throw new HttpError(400, 'Enter your email and password');
  const email = body.email.trim().toLowerCase().slice(0, 120);
  const ipKey = 'ip:' + clientIp(req);
  const acctKey = 'acct:' + email;
  if (loginFails.blocked(ipKey) || loginFails.blocked(acctKey)) throw new HttpError(429, 'Too many failed attempts. Please wait 15 minutes and try again.');
  const user = userByEmail(email);
  const ok = body.password.length <= 200 && await verifyPassword(body.password, user ? user.passHash : DUMMY_HASH) && !!user;
  if (!ok) {
    loginFails.add(ipKey);
    loginFails.add(acctKey);
    throw new HttpError(401, 'Incorrect email or password');
  }
  loginFails.reset(acctKey);
  const token = createSession(user.id);
  await persist();
  return reply(200, { user: publicUser(user) }, { 'Set-Cookie': cookieHeader(req, token, SESSION_MS / 1000) });
});

route('POST', '/api/logout', true, async ({ req }) => {
  db.sessions = db.sessions.filter((s) => s !== req.session);
  await persist();
  return reply(200, { ok: true }, { 'Set-Cookie': cookieHeader(req, '', 0) });
});

route('PUT', '/api/account', true, async ({ user, body }) => {
  user.name = str(body && body.name, 60, 'Name', true);
  await persist();
  return { user: publicUser(user) };
});

route('POST', '/api/account/password', true, async ({ req, user, body }) => {
  if (!body || typeof body.current !== 'string') throw new HttpError(400, 'Enter your current password');
  const key = 'pw:' + user.id;
  if (loginFails.blocked(key)) throw new HttpError(429, 'Too many attempts. Please wait 15 minutes.');
  if (!(await verifyPassword(body.current, user.passHash))) { loginFails.add(key); throw new HttpError(403, 'Current password is incorrect'); }
  user.passHash = await hashPassword(cleanPassword(body.password));
  db.sessions = db.sessions.filter((s) => s.userId !== user.id || s === req.session); // log out other devices
  await persist();
  return { ok: true };
});

/* --- recipes --- */
route('GET', '/api/recipes', true, ({ user }) =>
  db.recipes.filter((r) => accessOf(user, r)).map((r) => outRecipe(r, user)));

route('POST', '/api/recipes', true, async ({ user, body }) => {
  if (db.recipes.filter((r) => r.ownerId === user.id).length >= 1000) throw new HttpError(400, 'Recipe limit reached');
  const recipe = Object.assign(cleanRecipe(body, newId()), { ownerId: user.id, seedId: null, shares: [], updatedAt: new Date().toISOString() });
  if (!recipe.image) {
    const auto = await autoPhotoFor(recipe.title, recipe.description, aiConfigOf(user));
    if (auto) Object.assign(recipe, auto);
  }
  db.recipes.push(recipe);
  await persist();
  return reply(201, outRecipe(recipe, user));
});

route('GET', '/api/recipes/:id', true, ({ user, params }) => outRecipe(getRecipe(user, params.id).recipe, user));

route('PUT', '/api/recipes/:id', true, async ({ user, params, body }) => {
  const { recipe } = getRecipe(user, params.id, 'edit');
  Object.assign(recipe, cleanRecipe(body, recipe.id), { updatedAt: new Date().toISOString() });
  await persist();
  return outRecipe(recipe, user);
});

route('DELETE', '/api/recipes/:id', true, async ({ user, params }) => {
  const { recipe } = getRecipe(user, params.id, 'owner');
  db.recipes = db.recipes.filter((r) => r !== recipe);
  db.invites = db.invites.filter((i) => i.recipeId !== recipe.id);
  await persist();
  return { ok: true };
});

route('POST', '/api/recipes/:id/copy', true, async ({ user, params }) => {
  const { recipe } = getRecipe(user, params.id);
  const copy = Object.assign(cleanRecipe(recipe, newId()), { ownerId: user.id, seedId: null, shares: [], updatedAt: new Date().toISOString() });
  db.recipes.push(copy);
  await persist();
  return reply(201, outRecipe(copy, user));
});

/* --- sharing --- */
route('GET', '/api/recipes/:id/shares', true, ({ user, params }) => {
  const { recipe } = getRecipe(user, params.id, 'owner');
  return {
    shares: recipe.shares.map((s) => { const u = userById(s.userId); return u ? { userId: u.id, name: u.name, email: u.email, permission: s.permission } : null; }).filter(Boolean),
    invites: db.invites.filter((i) => i.recipeId === recipe.id && !i.usedBy && i.expiresAt > Date.now()).map(invitePublic),
  };
});

route('POST', '/api/recipes/:id/shares', true, async ({ user, params, body }) => {
  const { recipe } = getRecipe(user, params.id, 'owner');
  const email = cleanEmail(body && body.email);
  const permission = cleanPerm(body && body.permission);
  if (email === user.email) throw new HttpError(400, 'This is already your recipe');
  const target = userByEmail(email);
  if (target) {
    addShare(recipe, target.id, permission);
    await persist();
    return { status: 'shared', user: { name: target.name, email: target.email }, permission: recipe.shares.find((s) => s.userId === target.id).permission };
  }
  if (permission === 'view') { // no account needed: hand back the public link
    if (!recipe.publicToken) recipe.publicToken = newToken();
    await persist();
    return { status: 'public', token: recipe.publicToken };
  }
  const { token, invite } = makeInvite(user, recipe.id, permission, email);
  await persist();
  return { status: 'invited', token, invite: invitePublic(invite) };
});

route('PUT', '/api/recipes/:id/shares/:userId', true, async ({ user, params, body }) => {
  const { recipe } = getRecipe(user, params.id, 'owner');
  const s = recipe.shares.find((x) => x.userId === params.userId);
  if (!s) throw new HttpError(404, 'Not shared with that person');
  s.permission = cleanPerm(body && body.permission);
  await persist();
  return { ok: true };
});

route('DELETE', '/api/recipes/:id/shares/:userId', true, async ({ user, params }) => {
  const { recipe, access } = getRecipe(user, params.id);
  if (access !== 'owner' && params.userId !== user.id) throw new HttpError(403, 'Only the owner can remove other people');
  recipe.shares = recipe.shares.filter((s) => s.userId !== params.userId);
  await persist();
  return { ok: true };
});

route('POST', '/api/recipes/:id/invites', true, async ({ user, params, body }) => {
  const { recipe } = getRecipe(user, params.id, 'owner');
  const permission = cleanPerm(body && body.permission);
  const email = body && body.email ? cleanEmail(body.email) : null;
  const { token, invite } = makeInvite(user, recipe.id, permission, email);
  await persist();
  return reply(201, { token, invite: invitePublic(invite) });
});

route('POST', '/api/invites', true, async ({ user }) => {
  const { token, invite } = makeInvite(user, null, 'view', null);
  await persist();
  return reply(201, { token, invite: invitePublic(invite) });
});

route('DELETE', '/api/invites/:id', true, async ({ user, params }) => {
  const inv = db.invites.find((i) => i.id === params.id && (i.createdBy === user.id || user.role === 'admin'));
  if (!inv) throw new HttpError(404, 'Invite not found');
  db.invites = db.invites.filter((i) => i !== inv);
  await persist();
  return { ok: true };
});

route('GET', '/api/invites/:token', false, ({ req, params }) => {
  const key = 'ip:' + clientIp(req);
  if (tokenLookups.blocked(key)) throw new HttpError(429, 'Too many requests');
  tokenLookups.add(key);
  const inv = findInvite(params.token);
  if (!inv) throw new HttpError(404, 'This invite link is no longer valid. Ask for a new one.');
  const inviter = userById(inv.createdBy);
  const recipe = inv.recipeId && db.recipes.find((r) => r.id === inv.recipeId);
  if (inv.recipeId && !recipe) throw new HttpError(404, 'This recipe is no longer shared.');
  return { inviter: inviter ? inviter.name : 'Someone', recipeTitle: recipe ? recipe.title : null, permission: inv.permission };
});

route('POST', '/api/invites/:token/accept', true, async ({ user, params }) => {
  const inv = findInvite(params.token);
  if (!inv) throw new HttpError(404, 'This invite link is no longer valid. Ask for a new one.');
  if (!inv.recipeId) throw new HttpError(400, 'This link is for creating a new account, not for sharing a recipe.');
  const recipe = db.recipes.find((r) => r.id === inv.recipeId);
  if (!recipe) throw new HttpError(404, 'This recipe is no longer shared.');
  if (recipe.ownerId === user.id) return { recipeId: recipe.id, access: 'owner' };
  addShare(recipe, user.id, inv.permission);
  inv.usedBy = user.id;
  await persist();
  return { recipeId: recipe.id, access: accessOf(user, recipe) };
});

/* --- public (no-login) view link --- */
route('POST', '/api/recipes/:id/public-link', true, async ({ user, params }) => {
  const { recipe } = getRecipe(user, params.id, 'owner');
  if (!recipe.publicToken) recipe.publicToken = newToken();
  await persist();
  return { token: recipe.publicToken };
});

route('DELETE', '/api/recipes/:id/public-link', true, async ({ user, params }) => {
  const { recipe } = getRecipe(user, params.id, 'owner');
  delete recipe.publicToken;
  await persist();
  return { ok: true };
});

route('GET', '/api/public/:token', false, ({ req, user, params }) => {
  const key = 'ip:' + clientIp(req);
  if (tokenLookups.blocked(key)) throw new HttpError(429, 'Too many requests');
  tokenLookups.add(key);
  const recipe = publicRecipe(params.token);
  if (!recipe) throw new HttpError(404, 'This link is no longer valid. Ask for a new one.');
  const owner = userById(recipe.ownerId);
  return {
    title: recipe.title, description: recipe.description, servings: recipe.servings, tags: recipe.tags,
    ingredients: recipe.ingredients, steps: recipe.steps, notes: recipe.notes, image: recipe.image || '', imageCredit: recipe.imageCredit || '', imageCreditUrl: recipe.imageCreditUrl || '', source: recipe.source || '',
    ownerName: owner ? owner.name : 'Someone',
    mine: !!(user && recipe.ownerId === user.id),
  };
});

route('POST', '/api/public/:token/copy', true, async ({ user, params }) => {
  const recipe = publicRecipe(params.token);
  if (!recipe) throw new HttpError(404, 'This link is no longer valid. Ask for a new one.');
  if (recipe.ownerId === user.id) return reply(200, outRecipe(recipe, user));
  if (db.recipes.filter((r) => r.ownerId === user.id).length >= 1000) throw new HttpError(400, 'Recipe limit reached');
  const copy = Object.assign(cleanRecipe(recipe, newId()), { ownerId: user.id, seedId: null, shares: [], updatedAt: new Date().toISOString() });
  db.recipes.push(copy);
  await persist();
  return reply(201, outRecipe(copy, user));
});

/* --- AI provider (per user) and recipe import --- */
// API keys are stored encrypted (AES-256-GCM) with a key kept in data/secret.key, never sent back to the browser.
let secretKey = null;
function getSecret() {
  if (secretKey) return secretKey;
  const f = path.join(DATA_DIR, 'secret.key');
  try { secretKey = Buffer.from(fs.readFileSync(f, 'utf8').trim(), 'base64'); } catch (e) { /* create below */ }
  if (!secretKey || secretKey.length !== 32) {
    secretKey = crypto.randomBytes(32);
    fs.writeFileSync(f, secretKey.toString('base64') + '\n', { mode: 0o600 });
  }
  return secretKey;
}
function encryptSecret(text) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', getSecret(), iv);
  const ct = Buffer.concat([c.update(String(text), 'utf8'), c.final()]);
  return ['v1', iv.toString('base64'), c.getAuthTag().toString('base64'), ct.toString('base64')].join(':');
}
function decryptSecret(blob) {
  const [v, iv, tag, ct] = String(blob || '').split(':');
  if (v !== 'v1') return null;
  try {
    const d = crypto.createDecipheriv('aes-256-gcm', getSecret(), Buffer.from(iv, 'base64'));
    d.setAuthTag(Buffer.from(tag, 'base64'));
    return Buffer.concat([d.update(Buffer.from(ct, 'base64')), d.final()]).toString('utf8');
  } catch (e) { return null; }
}
function aiConfigOf(user) {
  if (!user.ai || !user.ai.provider || !user.ai.keyEnc) return null;
  const apiKey = decryptSecret(user.ai.keyEnc);
  return apiKey ? { provider: user.ai.provider, model: user.ai.model, baseUrl: user.ai.baseUrl, apiKey } : null;
}
const aiPublic = (user) => ({
  provider: (user.ai && user.ai.provider) || '',
  model: (user.ai && user.ai.model) || '',
  baseUrl: (user.ai && user.ai.baseUrl) || '',
  hasKey: !!(user.ai && user.ai.keyEnc),
  providers: Object.entries(importer.PROVIDERS).map(([id, p]) => ({ id, label: p.label, model: p.model, keyHint: p.keyHint })),
});
async function runImport(fn) {
  try { return await fn(); } catch (e) {
    if (e instanceof importer.ImportError) return reply(e.status, { error: e.message, code: e.code });
    throw e;
  }
}
function importLimit(user) {
  if (importHits.blocked('u:' + user.id)) throw new HttpError(429, 'Too many imports. Try again in an hour.');
  importHits.add('u:' + user.id);
}

route('GET', '/api/account/ai', true, ({ user }) => aiPublic(user));

route('PUT', '/api/account/ai', true, async ({ user, body }) => {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Missing details');
  const provider = String(body.provider || '');
  if (!provider) { delete user.ai; await persist(); return aiPublic(user); }
  if (!importer.PROVIDERS[provider]) throw new HttpError(400, 'Unknown AI provider');
  const model = str(body.model, 100, 'Model') || importer.PROVIDERS[provider].model;
  if (!/^[\w.\-:/@]{1,100}$/.test(model)) throw new HttpError(400, 'The model name has characters that are not allowed');
  let baseUrl = '';
  if (provider === 'custom') {
    baseUrl = cleanUrl(str(body.baseUrl, 200, 'Base URL', true), 'Base URL');
    try { importer.checkUrl(baseUrl); } catch (e) { throw new HttpError(400, e.message); }
  }
  const keyIn = typeof body.apiKey === 'string' ? body.apiKey.trim() : '';
  if (keyIn && (keyIn.length > 400 || /[\s\u0000-\u001f]/.test(keyIn))) throw new HttpError(400, 'That API key does not look right');
  const sameProvider = user.ai && user.ai.provider === provider;
  if (!keyIn && !(sameProvider && user.ai.keyEnc)) throw new HttpError(400, 'Enter your API key');
  user.ai = { provider, model, baseUrl, keyEnc: keyIn ? encryptSecret(keyIn) : user.ai.keyEnc };
  await persist();
  return aiPublic(user);
});

route('POST', '/api/account/ai/test', true, async ({ user }) => runImport(async () => {
  const cfg = aiConfigOf(user);
  if (!cfg) throw new HttpError(400, 'Save an AI provider and key first');
  importLimit(user);
  const text = await importer.callAi(cfg, 'Reply with this JSON object only: {"ok": true}');
  if (!/ok/i.test(text)) throw new HttpError(502, 'The AI answered, but not as expected');
  return { ok: true };
}));

route('POST', '/api/import/url', true, async ({ user, body }) => runImport(async () => {
  const url = str(body && body.url, 1000, 'Link', true);
  importLimit(user);
  const aiCfg = aiConfigOf(user);
  const out = await importer.importRecipe(url, aiCfg, body && body.mode === 'ai' ? 'ai' : 'auto');
  if (out && out.recipe && !out.recipe.image) {
    const auto = await autoPhotoFor(out.recipe.title, out.recipe.description, aiCfg);
    if (auto) Object.assign(out.recipe, auto);
  }
  return out;
}));

route('POST', '/api/import/dish', true, async ({ user, body }) => runImport(async () => {
  const name = str(body && body.name, 120, 'Dish name', true);
  importLimit(user);
  const aiCfg = aiConfigOf(user);
  const out = await importer.generateRecipe(aiCfg, name, body && body.servings, prefsOf(user));
  if (out && out.recipe && !out.recipe.image) {
    const auto = await autoPhotoFor(out.recipe.title, out.recipe.description, aiCfg);
    if (auto) Object.assign(out.recipe, auto);
  }
  return out;
}));

route('POST', '/api/import/text', true, async ({ user, body }) => runImport(async () => {
  const text = str(body && body.text, 40000, 'Recipe text', true);
  const source = cleanUrl(body && body.source, 'Source link');
  importLimit(user);
  const aiCfg = aiConfigOf(user);
  const out = await importer.importFromText(text, aiCfg, source);
  if (out && out.recipe && !out.recipe.image) {
    const auto = await autoPhotoFor(out.recipe.title, out.recipe.description, aiCfg);
    if (auto) Object.assign(out.recipe, auto);
  }
  return out;
}));

/* --- personal preferences (allergens and diet) --- */
route('PUT', '/api/account/prefs', true, async ({ user, body }) => {
  if (!body || typeof body !== 'object') throw new HttpError(400, 'Missing details');
  const known = new Set(R.ALLERGENS.map((a) => a.id));
  const knownDiets = new Set(R.DIETS.map((d) => d.id));
  const old = prefsOf(user);
  const allergens = Array.isArray(body.allergens) ? Array.from(new Set(body.allergens.map(String).filter((a) => known.has(a)))) : old.allergens;
  const customAllergens = Array.isArray(body.customAllergens)
    ? Array.from(new Set(body.customAllergens.map((x) => String(x || '').trim().toLowerCase().slice(0, 40)).filter(Boolean))).slice(0, 30)
    : old.customAllergens;
  const diets = Array.isArray(body.diets) ? Array.from(new Set(body.diets.map(String).filter((d) => knownDiets.has(d)))) : old.diets;
  user.prefs = {
    allergens,
    customAllergens,
    diets,
    hideAllergens: body.hideAllergens === undefined ? old.hideAllergens : !!body.hideAllergens,
    jain: body.jain === undefined ? old.jain : !!body.jain,
  };
  await persist();
  return { user: publicUser(user) };
});

/* --- photos: upload your own, auto-generate with AI, or search Openverse/Wikimedia --- */
const PHOTO_DIR = path.join(DATA_DIR, 'photos');
const PHOTO_TYPES = [['jpg', [0xff, 0xd8, 0xff]], ['png', [0x89, 0x50, 0x4e, 0x47]], ['webp', [0x52, 0x49, 0x46, 0x46]]];

function savePhotoBuffer(buf, maxBytes) {
  if (!buf || buf.length < 16 || buf.length > maxBytes) return null;
  const type = PHOTO_TYPES.find(([, magic]) => magic.every((b, i) => buf[i] === b));
  if (!type) return null;
  fs.mkdirSync(PHOTO_DIR, { recursive: true });
  const name = crypto.randomUUID() + '.' + type[0];
  fs.writeFileSync(path.join(PHOTO_DIR, name), buf);
  return '/photos/' + name;
}

async function autoPhotoFor(title, description, aiCfg, force) {
  if (!force && process.env.AUTO_PHOTO === '0') return null;
  if (!title || String(title).trim().length < 2) return null;
  try {
    if (aiCfg && (aiCfg.provider === 'gemini' || aiCfg.provider === 'openai')) {
      const gen = await importer.generateDishImage(aiCfg, title, description);
      if (gen && gen.buffer) {
        const url = savePhotoBuffer(gen.buffer, 5 * 1024 * 1024);
        if (url) return { image: url, imageCredit: '', imageCreditUrl: '', via: 'ai' };
      }
    }
  } catch (e) { /* fall through to stock search */ }
  try {
    const stock = await importer.findBestStockPhoto(title);
    if (stock && stock.url) return { image: stock.url, imageCredit: stock.credit || '', imageCreditUrl: stock.creditUrl || '', via: 'stock' };
  } catch (e) { /* ignore */ }
  return null;
}

route('POST', '/api/photos', true, async ({ user, body }) => {
  if (photoHits.blocked('u:' + user.id)) throw new HttpError(429, 'Too many uploads. Try again later.');
  photoHits.add('u:' + user.id);
  const sent = body && (typeof body.data === 'string' ? body.data : typeof body.dataUrl === 'string' ? body.dataUrl : '');
  const data = sent ? sent.replace(/^data:image\/[a-z]+;base64,/, '') : '';
  if (!data || !/^[A-Za-z0-9+/=]+$/.test(data)) throw new HttpError(400, 'Send the photo as base64 data');
  const buf = Buffer.from(data, 'base64');
  if (buf.length < 16 || buf.length > 900 * 1024) throw new HttpError(400, 'The photo must be under 900 KB');
  const url = savePhotoBuffer(buf, 900 * 1024);
  if (!url) throw new HttpError(400, 'Only JPEG, PNG or WebP photos are accepted');
  return reply(201, { url });
});

route('POST', '/api/photos/generate', true, async ({ user, body }) => runImport(async () => {
  const title = str(body && body.title, 120, 'Dish title', true);
  const description = str(body && body.description, 500, 'Description');
  if (photoHits.blocked('u:' + user.id)) throw new HttpError(429, 'Too many photo requests. Try again later.');
  photoHits.add('u:' + user.id);
  const res = await autoPhotoFor(title, description, aiConfigOf(user), true);
  if (!res) throw new HttpError(422, 'Could not find or generate a photo for that dish right now.');
  return { url: res.image, credit: res.imageCredit, creditUrl: res.imageCreditUrl, via: res.via };
}));

route('GET', '/api/photos/search', true, async ({ req, user }) => runImport(async () => {
  const q = String(new URL(req.url, 'http://x').searchParams.get('q') || '').trim().slice(0, 100);
  if (q.length < 2) throw new HttpError(400, 'Enter what to search for');
  if (photoHits.blocked('u:' + user.id)) throw new HttpError(429, 'Too many searches. Try again later.');
  photoHits.add('u:' + user.id);
  return { results: await importer.searchPhotos(q) };
}));

/* Photos uploaded through the earlier /api/photos route. */
route('GET', '/api/photos/:name', false, ({ req, res, params }) => {
  if (!/^[a-f0-9-]{36}\.(jpg|jpeg|png|webp)$/.test(params.name)) throw new HttpError(404, 'Not found');
  const file = path.join(PHOTO_DIR, params.name);
  let stat;
  try { stat = fs.statSync(file); } catch (e) { throw new HttpError(404, 'Not found'); }
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  res.writeHead(200, headersFor(req, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'public, max-age=31536000, immutable' }));
  fs.createReadStream(file).pipe(res);
  return reply(200, null);
});

/* --- plan --- */
route('GET', '/api/plan', true, ({ user }) => planFor(user));

route('PUT', '/api/plan', true, async ({ user, body }) => {
  const plan = cleanPlan(body);
  plan.items = plan.items.filter((i) => {
    const r = db.recipes.find((x) => x.id === i.recipeId);
    return r && accessOf(user, r);
  });
  db.plans[user.id] = plan;
  await persist();
  return plan;
});

/* --- backup / starters --- */
route('GET', '/api/export', true, ({ user }) => reply(200,
  { version: 2, exportedAt: new Date().toISOString(), recipes: db.recipes.filter((r) => r.ownerId === user.id).map((r) => outRecipe(r, user)), plan: planFor(user) },
  { 'Content-Disposition': 'attachment; filename="recipe-planner-backup.json"' }));

route('POST', '/api/import', true, async ({ user, body }) => {
  if (!body || !Array.isArray(body.recipes)) throw new HttpError(400, 'Backup must contain a recipes list');
  if (body.recipes.length > 500) throw new HttpError(400, 'Too many recipes');
  const cleaned = body.recipes.map((r) => cleanRecipe(r, r && typeof r.id === 'string' ? r.id.slice(0, 80) : newId()));
  for (const r of cleaned) {
    const mine = db.recipes.find((x) => x.id === r.id && x.ownerId === user.id);
    if (mine) { Object.assign(mine, r, { updatedAt: new Date().toISOString() }); continue; }
    const taken = db.recipes.some((x) => x.id === r.id);
    db.recipes.push(Object.assign(r, { id: taken ? newId() : r.id, ownerId: user.id, seedId: null, shares: [], updatedAt: new Date().toISOString() }));
  }
  await persist();
  return { ok: true, count: db.recipes.filter((r) => r.ownerId === user.id).length };
});

/* --- sample recipes: the built-in starters plus any recipe an admin marks as a sample --- */
function sampleSources() {
  return db.recipes.filter((r) => r.sample && userById(r.ownerId) && userById(r.ownerId).role === 'admin');
}

async function addSamples(user) {
  let added = 0;
  for (const s of readSeed()) {
    if (db.recipes.some((r) => r.ownerId === user.id && r.seedId === s.id)) continue;
    db.recipes.push(Object.assign(s, { id: newId(), ownerId: user.id, seedId: s.id, shares: [], updatedAt: new Date().toISOString() }));
    added++;
  }
  for (const src of sampleSources()) {
    if (src.ownerId === user.id) continue;
    if (db.recipes.some((r) => r.ownerId === user.id && r.sampleOf === src.id)) continue;
    const copy = Object.assign(cleanRecipe(src, newId()), { ownerId: user.id, seedId: null, sampleOf: src.id, shares: [], updatedAt: new Date().toISOString() });
    db.recipes.push(copy);
    added++;
  }
  await persist();
  return { ok: true, added };
}

route('GET', '/api/samples', true, () => ({ count: readSeed().length + sampleSources().length }));
route('POST', '/api/samples/copy', true, ({ user }) => addSamples(user));
route('POST', '/api/restore-starters', true, ({ user }) => addSamples(user)); // older clients

/* Admins choose which of their own recipes everyone can add as samples. */
route('PUT', '/api/admin/samples', 'admin', async ({ user, body }) => {
  const ids = body && Array.isArray(body.ids) ? body.ids.map(String) : null;
  if (!ids) throw new HttpError(400, 'Missing list of recipes');
  const wanted = new Set(ids);
  let count = 0;
  db.recipes.forEach((r) => {
    if (r.ownerId !== user.id) return;
    r.sample = wanted.has(r.id);
    if (r.sample) count++;
  });
  await persist();
  return { ok: true, count };
});

/* --- admin & password reset --- */
route('GET', '/api/admin/users', 'admin', () =>
  db.users.map((u) => Object.assign(publicUser(u), { createdAt: u.createdAt, recipeCount: db.recipes.filter((r) => r.ownerId === u.id).length })));

route('POST', '/api/admin/users/:id/reset', 'admin', async ({ user, params }) => {
  const target = userById(params.id);
  if (!target) throw new HttpError(404, 'User not found');
  db.resets = db.resets.filter((r) => r.userId !== target.id);
  const token = newToken();
  db.resets.push({ id: newId(), tokenHash: sha256(token), userId: target.id, createdBy: user.id, expiresAt: Date.now() + RESET_MS });
  await persist();
  return reply(201, { token, name: target.name, expiresAt: Date.now() + RESET_MS });
});

route('DELETE', '/api/admin/users/:id', 'admin', async ({ user, params }) => {
  const target = userById(params.id);
  if (!target) throw new HttpError(404, 'User not found');
  if (target.id === user.id) throw new HttpError(400, 'You cannot remove your own account');
  db.recipes.forEach((r) => { if (r.ownerId === target.id) r.ownerId = user.id; }); // recipes are kept, handed to you
  removeUserTraces(target.id);
  db.users = db.users.filter((u) => u !== target);
  await persist();
  return { ok: true };
});

function findReset(token) {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const h = sha256(token);
  const r = db.resets.find((x) => x.tokenHash === h && x.expiresAt > Date.now());
  return r || null;
}

route('GET', '/api/reset/:token', false, ({ req, params }) => {
  const key = 'ip:' + clientIp(req);
  if (tokenLookups.blocked(key)) throw new HttpError(429, 'Too many requests');
  tokenLookups.add(key);
  const r = findReset(params.token);
  const u = r && userById(r.userId);
  if (!u) throw new HttpError(404, 'This reset link has expired. Ask for a new one.');
  return { name: u.name };
});

route('POST', '/api/reset/:token', false, async ({ req, params, body }) => {
  const key = 'ip:' + clientIp(req);
  if (tokenLookups.blocked(key)) throw new HttpError(429, 'Too many requests');
  tokenLookups.add(key);
  const r = findReset(params.token);
  const u = r && userById(r.userId);
  if (!u) throw new HttpError(404, 'This reset link has expired. Ask for a new one.');
  u.passHash = await hashPassword(cleanPassword(body && body.password));
  db.sessions = db.sessions.filter((s) => s.userId !== u.id);
  db.resets = db.resets.filter((x) => x !== r);
  loginFails.reset('acct:' + u.email);
  await persist();
  return { ok: true };
});

/* ---------------- API dispatcher ---------------- */
async function handleApi(req, res, pathname) {
  await reloadIfChanged();
  const method = req.method;
  if (!['GET', 'POST', 'PUT', 'DELETE'].includes(method)) throw new HttpError(405, 'Method not allowed');
  if (method !== 'GET') csrfCheck(req);

  let matched = null;
  let params = {};
  let pathMatched = false;
  for (const r of routes) {
    const m = r.re.exec(pathname);
    if (!m) continue;
    pathMatched = true;
    if (r.method !== method) continue;
    matched = r;
    r.keys.forEach((k, i) => {
      try { params[k] = decodeURIComponent(m[i + 1]); } catch (e) { throw new HttpError(400, 'Bad path'); }
    });
    break;
  }
  if (!matched) throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'Method not allowed' : 'Not found');

  const user = currentUser(req);
  if (matched.auth && !user) throw new HttpError(401, 'Please log in');
  if (matched.auth === 'admin' && user.role !== 'admin') throw new HttpError(403, 'Admins only');

  const body = method === 'POST' || method === 'PUT' ? await readBody(req) : undefined;
  const result = await matched.fn({ req, res, user, params, body });
  if (res.headersSent) return;
  if (result instanceof Reply) return sendJson(req, res, result.status, result.body, result.headers);
  return sendJson(req, res, 200, result);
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
  const type = MIME[path.extname(file).toLowerCase()] || 'application/octet-stream';
  const headers = headersFor(req, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'no-cache' });
  res.writeHead(200, headers);
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

/* Uploaded photos. Names are random, so a link works only for people who were given it. */
function servePhoto(req, res, pathname) {
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new HttpError(405, 'Method not allowed');
  if (!LOCAL_PHOTO.test(pathname)) throw new HttpError(404, 'Not found');
  const file = path.join(PHOTO_DIR, path.basename(pathname));
  let stat;
  try { stat = fs.statSync(file); } catch (e) { throw new HttpError(404, 'Not found'); }
  const ext = path.extname(file).slice(1);
  const type = ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
  res.writeHead(200, headersFor(req, { 'Content-Type': type, 'Content-Length': stat.size, 'Cache-Control': 'public, max-age=31536000, immutable' }));
  if (req.method === 'HEAD') return res.end();
  fs.createReadStream(file).pipe(res);
}

/* ---------------- server ---------------- */
async function handler(req, res) {
  try {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (pathname === '/healthz') return sendJson(req, res, 200, { ok: true });
    if (pathname.startsWith('/api/')) return await handleApi(req, res, pathname);
    if (pathname.startsWith('/photos/')) return servePhoto(req, res, pathname);
    return serveStatic(req, res, pathname);
  } catch (err) {
    if (err instanceof HttpError) return sendJson(req, res, err.status, { error: err.message });
    console.error('Unhandled error:', err);
    return sendJson(req, res, 500, { error: 'Server error' });
  }
}

function createServer() {
  if (!db) throw new Error('Await `ready` before createServer()');
  prepareSetupCode();
  const timer = setInterval(() => {
    loginFails.sweep(); registerHits.sweep(); tokenLookups.sweep(); importHits.sweep(); photoHits.sweep();
    if (sweepExpired()) persist();
  }, 10 * 60 * 1000);
  timer.unref();
  const server = http.createServer(handler);
  server.requestTimeout = 30000;
  server.headersTimeout = 15000;
  return server;
}

// Computed once, before serving: a hash to compare against when the email is unknown.
// Loads the data too, so await it before createServer().
const ready = Promise.all([
  hashPassword(crypto.randomBytes(12).toString('hex')).then((h) => { DUMMY_HASH = h; }),
  loadDb(),
]);
const closeStore = () => (store ? store.close() : Promise.resolve());

if (require.main === module) {
  ready.then(() => {
    const server = createServer();
    server.listen(PORT, HOST, () => {
      console.log('Recipe Planner running on http://' + HOST + ':' + PORT + '  (data: ' + (DATABASE_URL ? 'PostgreSQL' : DATA_DIR) + ')' + (TRUST_PROXY ? '  [behind proxy]' : ''));
    });
    const stop = () => server.close(() => chain.then(closeStore).finally(() => process.exit(0)));
    process.on('SIGTERM', stop);
    process.on('SIGINT', stop);
  }).catch((e) => { console.error(e.message || e); process.exit(1); });
}

module.exports = { createServer, ready, closeStore, cleanRecipe, cleanPlan };
