'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-test-'));
process.env.DATA_DIR = dataDir;
process.env.SETUP_CODE = 'TEST-SETUP-CODE';
process.env.REGISTER_LIMIT = '100';
process.env.AUTO_PHOTO = '0';
// TEST_DATABASE_URL runs this suite against PostgreSQL. Its tables are dropped first.
const PG_URL = process.env.TEST_DATABASE_URL || '';
if (PG_URL) {
  process.env.DATABASE_URL = PG_URL;
  require('child_process').execFileSync(process.execPath, ['-e', `
    const { Client } = require('pg');
    const c = new Client({ connectionString: process.argv[1] });
    c.connect().then(() => c.query('DROP TABLE IF EXISTS meta, users, recipes, plans, sessions, invites, resets')).then(() => c.end());
  `, PG_URL], { cwd: path.join(__dirname, '..'), stdio: 'inherit' });
} else {
  delete process.env.DATABASE_URL;
}
const { createServer, ready, closeStore } = require('../server.js');

/** Everything the server has stored, as text. */
async function stored() {
  if (!PG_URL) return fs.readFileSync(path.join(dataDir, 'db.json'), 'utf8');
  const { Client } = require('pg');
  const c = new Client({ connectionString: PG_URL });
  await c.connect();
  try {
    const parts = [];
    for (const t of ['meta', 'users', 'recipes', 'plans', 'sessions', 'invites', 'resets']) parts.push(JSON.stringify((await c.query('SELECT * FROM ' + t)).rows));
    return parts.join('\n');
  } finally { await c.end(); }
}

let server;
let base;

test.before(async () => {
  await ready;
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(async () => {
  await new Promise((r) => server.close(r));
  await closeStore();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

/* A tiny browser: keeps its own cookie. */
function client() {
  let cookie = '';
  return {
    async call(method, url, body, opts) {
      opts = opts || {};
      const headers = {};
      if (!opts.noCsrf && method !== 'GET') headers['X-Requested-With'] = 'recipe-planner';
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      if (cookie) headers.Cookie = cookie;
      Object.assign(headers, opts.headers || {});
      const res = await fetch(base + url, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined });
      const set = res.headers.get('set-cookie');
      if (set) { const kv = set.split(';')[0]; cookie = kv.endsWith('=') ? '' : kv; }
      const text = await res.text();
      let json = null;
      try { json = JSON.parse(text); } catch (e) { /* not json */ }
      return { status: res.status, json, text, headers: res.headers };
    },
    get cookie() { return cookie; },
  };
}

const sample = () => ({
  title: 'Test Dal', description: 'desc', servings: 2, tags: ['Vegetarian', 'vegetarian', ' dal '],
  ingredients: [{ name: 'red lentils', amount: 200, unit: 'g' }, { name: 'turmeric', amount: '0.5', unit: 'tsp', prep: 'ground' }],
  steps: [{ title: 'Cook', text: 'Simmer {i1}', timerSeconds: 900 }], notes: 'n',
});

const PW = 'correct horse battery';
const owner = client();
const anon = client();
let ownerRecipeId;

test('before any account exists the API is locked and setup is required', async () => {
  const s = await anon.call('GET', '/api/session');
  assert.equal(s.json.user, null);
  assert.equal(s.json.setupRequired, true);
  assert.equal((await anon.call('GET', '/api/recipes')).status, 401);
  assert.equal((await anon.call('GET', '/api/plan')).status, 401);
  assert.equal((await anon.call('GET', '/api/export')).status, 401);
});

test('the first account needs the setup code, a valid email and a long password', async () => {
  const c = client();
  const base = { name: 'Amit', email: 'amit@example.com', password: PW };
  assert.equal((await c.call('POST', '/api/register', base)).status, 403);
  assert.equal((await c.call('POST', '/api/register', Object.assign({}, base, { setupCode: 'WRONG' }))).status, 403);
  assert.equal((await c.call('POST', '/api/register', Object.assign({}, base, { setupCode: 'TEST-SETUP-CODE', password: 'short' }))).status, 400);
  assert.equal((await c.call('POST', '/api/register', Object.assign({}, base, { setupCode: 'TEST-SETUP-CODE', email: 'nope' }))).status, 400);
  assert.equal(fs.existsSync(path.join(dataDir, 'setup-code.txt')), true);
});

test('register the first account: admin, owns all starters, setup code is deleted', async () => {
  const r = await owner.call('POST', '/api/register', { name: 'Amit', email: 'Amit@Example.com', password: PW, setupCode: 'test setup code' });
  assert.equal(r.status, 201);
  assert.equal(r.json.user.role, 'admin');
  assert.equal(r.json.user.email, 'amit@example.com');
  assert.match(r.headers.get('set-cookie'), /HttpOnly/);
  assert.match(r.headers.get('set-cookie'), /SameSite=Lax/);
  assert.equal(fs.existsSync(path.join(dataDir, 'setup-code.txt')), false);
  const list = await owner.call('GET', '/api/recipes');
  assert.equal(list.json.length, 11);
  assert.ok(list.json.every((x) => x.access === 'owner'));
  ownerRecipeId = list.json[0].id;
  // the passwords never leave the server
  assert.equal(JSON.stringify(r.json).includes('passHash'), false);
  const all = await stored();
  assert.equal(all.includes(PW), false);
  assert.ok(all.includes('passHash'), 'the store holds the account');
});

test('no more first-account sign-ups, and sign-up without an invite is refused', async () => {
  const c = client();
  const r = await c.call('POST', '/api/register', { name: 'Eve', email: 'eve@example.com', password: PW, setupCode: 'TEST-SETUP-CODE' });
  assert.equal(r.status, 403);
  assert.equal((await c.call('GET', '/api/recipes')).status, 401);
});

test('CSRF: state-changing calls need the custom header and a same-site origin', async () => {
  assert.equal((await owner.call('POST', '/api/recipes', sample(), { noCsrf: true })).status, 403);
  assert.equal((await owner.call('POST', '/api/recipes', sample(), { headers: { Origin: 'https://evil.example' } })).status, 403);
  const ok = await owner.call('POST', '/api/recipes', sample(), { headers: { Origin: base } });
  assert.equal(ok.status, 201);
  assert.equal(ok.json.access, 'owner');
  assert.deepEqual(ok.json.tags, ['vegetarian', 'dal']);
  await owner.call('DELETE', '/api/recipes/' + ok.json.id);
});

test('login: wrong password, unknown user, then success; logout ends the session', async () => {
  const c = client();
  assert.equal((await c.call('POST', '/api/login', { email: 'amit@example.com', password: 'wrong-password' })).status, 401);
  assert.equal((await c.call('POST', '/api/login', { email: 'nobody@example.com', password: PW })).status, 401);
  const ok = await c.call('POST', '/api/login', { email: 'AMIT@example.com', password: PW });
  assert.equal(ok.status, 200);
  assert.equal((await c.call('GET', '/api/recipes')).status, 200);
  assert.equal((await c.call('POST', '/api/logout', {})).status, 200);
  assert.equal((await c.call('GET', '/api/recipes')).status, 401);
});

test('a stolen-then-forged cookie does not work', async () => {
  const c = client();
  const r = await c.call('GET', '/api/recipes', undefined, { headers: { Cookie: 'rp_session=' + 'A'.repeat(43) } });
  assert.equal(r.status, 401);
});

test('invite flow: only a valid single-use link lets someone create an account', async () => {
  const inv = await owner.call('POST', '/api/invites', {});
  assert.equal(inv.status, 201);
  const token = inv.json.token;
  const info = await anon.call('GET', '/api/invites/' + token);
  assert.equal(info.json.inviter, 'Amit');
  assert.equal(info.json.recipeTitle, null);
  assert.equal((await anon.call('GET', '/api/invites/bogus-token-bogus-token-xx')).status, 404);

  const bob = client();
  const reg = await bob.call('POST', '/api/register', { name: 'Bob', email: 'bob@example.com', password: PW, invite: token });
  assert.equal(reg.status, 201);
  assert.equal(reg.json.user.role, 'user');
  // Bob starts with nothing: Amit's recipes are private
  assert.deepEqual((await bob.call('GET', '/api/recipes')).json, []);
  // the link cannot be reused
  const again = await client().call('POST', '/api/register', { name: 'Mallory', email: 'm@example.com', password: PW, invite: token });
  assert.equal(again.status, 403);
  // duplicate email
  const inv2 = await owner.call('POST', '/api/invites', {});
  const dup = await client().call('POST', '/api/register', { name: 'X', email: 'bob@example.com', password: PW, invite: inv2.json.token });
  assert.equal(dup.status, 409);
});

test('recipes are private: another user cannot read, edit, delete or share them', async () => {
  const bob = client();
  await bob.call('POST', '/api/login', { email: 'bob@example.com', password: PW });
  const id = ownerRecipeId;
  assert.equal((await bob.call('GET', '/api/recipes/' + id)).status, 404);
  assert.equal((await bob.call('PUT', '/api/recipes/' + id, sample())).status, 404);
  assert.equal((await bob.call('DELETE', '/api/recipes/' + id)).status, 404);
  assert.equal((await bob.call('GET', '/api/recipes/' + id + '/shares')).status, 404);
  assert.equal((await bob.call('POST', '/api/recipes/' + id + '/copy', {})).status, 404);
  // and cannot slip a foreign recipe into his plan
  const plan = await bob.call('PUT', '/api/plan', { items: [{ recipeId: id, servings: 4, day: '' }], checked: {} });
  assert.equal(plan.json.items.length, 0);
});

test('sharing by email: view-only vs can-edit, enforced on the server', async () => {
  const bob = client();
  await bob.call('POST', '/api/login', { email: 'bob@example.com', password: PW });
  const id = ownerRecipeId;

  const bad = await owner.call('POST', '/api/recipes/' + id + '/shares', { email: 'bob@example.com', permission: 'admin' });
  assert.equal(bad.status, 400);
  const sh = await owner.call('POST', '/api/recipes/' + id + '/shares', { email: 'bob@example.com', permission: 'view' });
  assert.equal(sh.json.status, 'shared');

  const got = await bob.call('GET', '/api/recipes/' + id);
  assert.equal(got.status, 200);
  assert.equal(got.json.access, 'view');
  assert.equal(got.json.ownerName, 'Amit');
  assert.equal((await bob.call('PUT', '/api/recipes/' + id, sample())).status, 403);
  assert.equal((await bob.call('DELETE', '/api/recipes/' + id)).status, 403);
  assert.equal((await bob.call('POST', '/api/recipes/' + id + '/shares', { email: 'x@example.com', permission: 'view' })).status, 403);

  // viewer can plan it
  const plan = await bob.call('PUT', '/api/plan', { items: [{ recipeId: id, servings: 3, day: 'Mon' }], checked: {} });
  assert.equal(plan.json.items.length, 1);

  // upgrade to edit
  await owner.call('PUT', '/api/recipes/' + id + '/shares/' + (await bobId(owner, id)), { permission: 'edit' });
  const edited = await bob.call('PUT', '/api/recipes/' + id, Object.assign(sample(), { title: 'Edited by Bob' }));
  assert.equal(edited.status, 200);
  assert.equal(edited.json.access, 'edit');
  assert.equal((await owner.call('GET', '/api/recipes/' + id)).json.title, 'Edited by Bob');
  // editors still cannot delete or share
  assert.equal((await bob.call('DELETE', '/api/recipes/' + id)).status, 403);
  assert.equal((await bob.call('GET', '/api/recipes/' + id + '/shares')).status, 403);
});

async function bobId(ownerClient, recipeId) {
  const s = await ownerClient.call('GET', '/api/recipes/' + recipeId + '/shares');
  return s.json.shares.find((x) => x.email === 'bob@example.com').userId;
}

test('a viewer can save a private copy, then revoking access removes the original and the plan entry', async () => {
  const bob = client();
  await bob.call('POST', '/api/login', { email: 'bob@example.com', password: PW });
  const id = ownerRecipeId;
  const copy = await bob.call('POST', '/api/recipes/' + id + '/copy', {});
  assert.equal(copy.status, 201);
  assert.equal(copy.json.access, 'owner');
  assert.notEqual(copy.json.id, id);

  await owner.call('DELETE', '/api/recipes/' + id + '/shares/' + (await bobId(owner, id)));
  assert.equal((await bob.call('GET', '/api/recipes/' + id)).status, 404);
  assert.equal((await bob.call('GET', '/api/plan')).json.items.length, 0);
  assert.equal((await bob.call('GET', '/api/recipes/' + copy.json.id)).status, 200); // his copy stays
  assert.equal((await owner.call('GET', '/api/recipes/' + copy.json.id)).status, 404); // and is private to him
});

test('recipe share link: new person joins through the link and gets the chosen permission', async () => {
  const id = ownerRecipeId;
  const inv = await owner.call('POST', '/api/recipes/' + id + '/invites', { permission: 'view' });
  assert.equal(inv.status, 201);
  const info = await anon.call('GET', '/api/invites/' + inv.json.token);
  assert.equal(info.json.recipeTitle.length > 0, true);
  assert.equal(info.json.permission, 'view');

  const cara = client();
  const reg = await cara.call('POST', '/api/register', { name: 'Cara', email: 'cara@example.com', password: PW, invite: inv.json.token });
  assert.equal(reg.status, 201);
  assert.equal(reg.json.recipeId, id);
  const list = await cara.call('GET', '/api/recipes');
  assert.equal(list.json.length, 1);
  assert.equal(list.json[0].access, 'view');

  // an existing user accepts a link
  const inv2 = await owner.call('POST', '/api/recipes/' + id + '/invites', { permission: 'edit' });
  const bob = client();
  await bob.call('POST', '/api/login', { email: 'bob@example.com', password: PW });
  assert.equal((await bob.call('POST', '/api/invites/' + inv2.json.token + '/accept', {})).status, 200);
  assert.equal((await bob.call('GET', '/api/recipes/' + id)).json.access, 'edit');
  assert.equal((await bob.call('POST', '/api/invites/' + inv2.json.token + '/accept', {})).status, 404); // used up

  // view-only share to an unknown address returns a public link that needs no account
  const pub = await owner.call('POST', '/api/recipes/' + id + '/shares', { email: 'new@example.com', permission: 'view' });
  assert.equal(pub.json.status, 'public');
  const seen = await anon.call('GET', '/api/public/' + pub.json.token);
  assert.equal(seen.status, 200);
  assert.ok(seen.json.title);
  assert.equal(seen.json.email, undefined);
  assert.equal(seen.json.id, undefined);
  assert.equal((await anon.call('GET', '/api/public/not-a-real-token-not-a-real-token')).status, 404);
  assert.equal((await cara.call('POST', '/api/recipes/' + id + '/public-link', {})).status, 403); // only the owner
  assert.equal((await owner.call('DELETE', '/api/recipes/' + id + '/public-link')).status, 200);
  assert.equal((await anon.call('GET', '/api/public/' + pub.json.token)).status, 404);

  // edit access to an unknown address still needs an account, so it returns an invite link
  const unk = await owner.call('POST', '/api/recipes/' + id + '/shares', { email: 'new2@example.com', permission: 'edit' });
  assert.equal(unk.json.status, 'invited');
  assert.ok(unk.json.token.length > 20);
  // revoke it
  const shares = await owner.call('GET', '/api/recipes/' + id + '/shares');
  assert.ok(shares.json.invites.length >= 1);
  await owner.call('DELETE', '/api/invites/' + unk.json.invite.id);
  assert.equal((await anon.call('GET', '/api/invites/' + unk.json.token)).status, 404);

  // the recipient can remove themselves
  const cid = shares.json.shares.find((x) => x.email === 'cara@example.com').userId;
  assert.equal((await cara.call('DELETE', '/api/recipes/' + id + '/shares/' + cid)).status, 200);
  assert.equal((await cara.call('GET', '/api/recipes')).json.length, 0);
  // but cannot remove someone else
  assert.equal((await cara.call('DELETE', '/api/recipes/' + id + '/shares/' + cid)).status, 404);
});

test('recipe CRUD, validation and plan cascade for the owner', async () => {
  const bad = await owner.call('POST', '/api/recipes', { title: '' });
  assert.equal(bad.status, 400);
  const created = await owner.call('POST', '/api/recipes', sample());
  assert.equal(created.status, 201);
  const id = created.json.id;
  await owner.call('PUT', '/api/plan', { items: [{ recipeId: id, servings: 2, day: 'Tue' }], checked: { 'x|g': true } });
  assert.equal((await owner.call('GET', '/api/plan')).json.items.length, 1);
  assert.equal((await owner.call('DELETE', '/api/recipes/' + id)).status, 200);
  assert.equal((await owner.call('GET', '/api/plan')).json.items.length, 0);
});

test('password change: needs the current password and logs out other devices', async () => {
  const a = client();
  const b = client();
  await a.call('POST', '/api/login', { email: 'cara@example.com', password: PW });
  await b.call('POST', '/api/login', { email: 'cara@example.com', password: PW });
  assert.equal((await a.call('POST', '/api/account/password', { current: 'nope-nope-nope', password: 'brand new password' })).status, 403);
  assert.equal((await a.call('POST', '/api/account/password', { current: PW, password: 'brand new password' })).status, 200);
  assert.equal((await a.call('GET', '/api/recipes')).status, 200);
  assert.equal((await b.call('GET', '/api/recipes')).status, 401);
  assert.equal((await client().call('POST', '/api/login', { email: 'cara@example.com', password: PW })).status, 401);
  assert.equal((await client().call('POST', '/api/login', { email: 'cara@example.com', password: 'brand new password' })).status, 200);
});

test('admin: only admins see users; reset link sets a new password and ends old sessions', async () => {
  const bob = client();
  await bob.call('POST', '/api/login', { email: 'bob@example.com', password: PW });
  assert.equal((await bob.call('GET', '/api/admin/users')).status, 403);
  const users = await owner.call('GET', '/api/admin/users');
  assert.equal(users.json.length, 3);
  const bobUser = users.json.find((u) => u.email === 'bob@example.com');
  const reset = await owner.call('POST', '/api/admin/users/' + bobUser.id + '/reset', {});
  assert.equal(reset.status, 201);
  assert.equal((await anon.call('GET', '/api/reset/' + reset.json.token)).json.name, 'Bob');
  assert.equal((await anon.call('POST', '/api/reset/' + reset.json.token, { password: 'short' })).status, 400);
  assert.equal((await anon.call('POST', '/api/reset/' + reset.json.token, { password: 'a new bob password' })).status, 200);
  assert.equal((await bob.call('GET', '/api/recipes')).status, 401);
  assert.equal((await anon.call('GET', '/api/reset/' + reset.json.token)).status, 404); // single use
  assert.equal((await client().call('POST', '/api/login', { email: 'bob@example.com', password: 'a new bob password' })).status, 200);
});

test('export only includes your own recipes; import merges into your account', async () => {
  const cara = client();
  await cara.call('POST', '/api/login', { email: 'cara@example.com', password: 'brand new password' });
  await cara.call('POST', '/api/recipes', sample());
  const exp = await cara.call('GET', '/api/export');
  assert.equal(exp.json.recipes.length, 1);
  const imp = await cara.call('POST', '/api/import', { recipes: exp.json.recipes.concat([Object.assign(sample(), { title: 'Second' })]) });
  assert.equal(imp.status, 200);
  assert.equal(imp.json.count, 2);
  const rs = await cara.call('POST', '/api/restore-starters', {});
  assert.equal(rs.json.added, 11);
  assert.equal((await cara.call('POST', '/api/restore-starters', {})).json.added, 0);
});

test('static files and security headers; traversal and unknown API paths are rejected', async () => {
  const index = await anon.call('GET', '/');
  assert.equal(index.status, 200);
  assert.match(index.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(index.headers.get('x-frame-options'), 'DENY');
  assert.equal((await anon.call('GET', '/lib.js')).status, 200);
  assert.equal((await anon.call('GET', '/db.json')).status, 404);
  assert.notEqual((await anon.call('GET', '/..%2f..%2fserver.js')).status, 200);
  assert.equal((await anon.call('GET', '/api/nope')).status, 404);
  assert.equal((await anon.call('GET', '/healthz')).json.ok, true);
  assert.equal((await anon.call('GET', '/api/session')).headers.get('cache-control'), 'no-store');
});

test('oversized request body is rejected', async () => {
  let status = 0;
  try { status = (await owner.call('POST', '/api/recipes', { title: 'x', description: 'y'.repeat(1100000) })).status; } catch (e) { status = -1; } // server may cut the connection
  assert.ok(status === 413 || status === -1);
});

test('login lockout after repeated failures', async () => {
  const c = client();
  let last;
  for (let i = 0; i < 12; i++) last = await c.call('POST', '/api/login', { email: 'lockme@example.com', password: 'bad-password-' + i });
  assert.equal(last.status, 429);
});

test('public link: visitor can sign up through it and save a copy; revoked link stops working', async () => {
  const mk = await owner.call('POST', '/api/recipes', sample());
  const link = await owner.call('POST', '/api/recipes/' + mk.json.id + '/public-link', {});
  const tok = link.json.token;

  const v = client();
  assert.equal((await v.call('POST', '/api/public/' + tok + '/copy', {})).status, 401); // must log in to save
  assert.equal((await v.call('POST', '/api/register', { name: 'Vee', email: 'vee@example.com', password: PW })).status, 403); // no link, no invite
  assert.equal((await v.call('POST', '/api/register', { name: 'Vee', email: 'vee@example.com', password: PW, publicToken: tok })).status, 201);

  const seen = await v.call('GET', '/api/public/' + tok);
  assert.equal(seen.json.mine, false);
  const saved = await v.call('POST', '/api/public/' + tok + '/copy', {});
  assert.equal(saved.status, 201);
  assert.equal(saved.json.access, 'owner');
  assert.notEqual(saved.json.id, mk.json.id);
  assert.equal(saved.json.publicToken, null); // the copy is private
  assert.equal((await v.call('GET', '/api/recipes')).json.some((r) => r.id === saved.json.id), true);
  assert.equal((await owner.call('GET', '/api/public/' + tok)).json.mine, true);

  await owner.call('DELETE', '/api/recipes/' + mk.json.id + '/public-link');
  assert.equal((await v.call('POST', '/api/public/' + tok + '/copy', {})).status, 404);
  const late = client();
  assert.equal((await late.call('POST', '/api/register', { name: 'Late', email: 'late@example.com', password: PW, publicToken: tok })).status, 403);
});

test('AI settings: key is stored encrypted and never returned; bad input is refused', async () => {
  const none = await owner.call('GET', '/api/account/ai');
  assert.equal(none.json.hasKey, false);
  assert.ok(none.json.providers.some((p) => p.id === 'gemini'));
  assert.equal((await owner.call('PUT', '/api/account/ai', { provider: 'gemini' })).status, 400); // no key
  assert.equal((await owner.call('PUT', '/api/account/ai', { provider: 'nope', apiKey: 'k' })).status, 400);
  assert.equal((await owner.call('PUT', '/api/account/ai', { provider: 'custom', apiKey: 'k', model: 'm', baseUrl: 'https://127.0.0.1/v1' })).status, 400);
  const saved = await owner.call('PUT', '/api/account/ai', { provider: 'gemini', apiKey: 'SECRET-KEY-123', model: '' });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.hasKey, true);
  assert.ok(saved.json.model);
  assert.equal(JSON.stringify(saved.json).includes('SECRET-KEY-123'), false);
  const db = await stored();
  assert.ok(db.includes('keyEnc'), 'the store holds the encrypted key');
  assert.equal(db.includes('SECRET-KEY-123'), false);
  // keeping the saved key while changing the model
  assert.equal((await owner.call('PUT', '/api/account/ai', { provider: 'gemini', model: 'other-model' })).json.model, 'other-model');
  // switching provider needs a new key
  assert.equal((await owner.call('PUT', '/api/account/ai', { provider: 'openai' })).status, 400);
  assert.equal((await owner.call('PUT', '/api/account/ai', { provider: '' })).json.hasKey, false);
});

test('import: needs login, refuses private addresses, dish name needs an AI provider', async () => {
  assert.equal((await anon.call('POST', '/api/import/url', { url: 'https://example.com' })).status, 401);
  for (const url of ['http://127.0.0.1:8080/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data', 'http://[::1]/', 'file:///etc/passwd', 'http://10.0.0.1/', 'https://example.com:8443/']) {
    const r = await owner.call('POST', '/api/import/url', { url });
    assert.equal(r.status, 400, url);
  }
  const d = await owner.call('POST', '/api/import/dish', { name: 'Butter chicken' });
  assert.equal(d.status, 422);
  assert.match(d.json.error, /Settings/);
});

test('recipes keep an https photo and source link; other schemes are refused', async () => {
  const ok = await owner.call('POST', '/api/recipes', Object.assign(sample(), { image: 'http://img.example.com/a.jpg', source: 'https://example.com/r' }));
  assert.equal(ok.status, 201);
  assert.equal(ok.json.image, 'https://img.example.com/a.jpg');
  assert.equal(ok.json.source, 'https://example.com/r');
  assert.equal((await owner.call('POST', '/api/recipes', Object.assign(sample(), { image: 'javascript:alert(1)' }))).status, 400);
});

test('plan saves and validates ad-hoc extra shopping items', async () => {
  const saved = await owner.call('PUT', '/api/plan', { items: [], checked: {}, extras: [{ id: 'e1', name: 'Sourdough bread', done: false }] });
  assert.equal(saved.status, 200);
  assert.equal(saved.json.extras.length, 1);
  assert.equal(saved.json.extras[0].name, 'Sourdough bread');
  assert.equal(saved.json.extras[0].done, false);
  const got = await owner.call('GET', '/api/plan');
  assert.equal(got.json.extras[0].name, 'Sourdough bread');
  assert.equal((await owner.call('PUT', '/api/plan', { items: [], checked: {}, extras: [{ id: 'e2', name: '' }] })).status, 400);
});

test('local photo upload and paste-text import endpoints validate input', async () => {
  const tinyPng = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a8b8AAAAASUVORK5CYII=';
  const up = await owner.call('POST', '/api/photos', { dataUrl: tinyPng });
  assert.equal(up.status, 201);
  assert.match(up.json.url, /^\/photos\/[a-f0-9-]{36}\.png$/);
  const rec = await owner.call('POST', '/api/recipes', Object.assign(sample(), { image: up.json.url }));
  assert.equal(rec.status, 201);
  assert.equal(rec.json.image, up.json.url);
  assert.equal((await owner.call('POST', '/api/photos', { dataUrl: 'data:text/plain;base64,aGk=' })).status, 400);
  const txt = await owner.call('POST', '/api/import/text', { text: '100g pasta, 2 cloves garlic, boil pasta and toss in olive oil' });
  assert.equal(txt.status, 422);
  assert.match(txt.json.error, /Settings/);
});

test('sample recipes: admin offers recipes, another user adds copies once', async () => {
  const mk = await owner.call('POST', '/api/recipes', Object.assign(sample(), { title: 'Sample Soup' }));
  const other = client();
  // only admins can choose samples
  const inv = await owner.call('POST', '/api/invites', {});
  assert.equal((await other.call('POST', '/api/register', { name: 'Sam', email: 'sam@example.com', password: PW, invite: inv.json.token })).status, 201);
  assert.equal((await other.call('PUT', '/api/admin/samples', { ids: [] })).status, 403);
  assert.equal((await owner.call('PUT', '/api/admin/samples', { ids: [mk.json.id] })).json.count, 1);
  const first = await other.call('POST', '/api/samples/copy', {});
  assert.ok(first.json.added >= 1);
  const mine = (await other.call('GET', '/api/recipes')).json;
  const copy = mine.find((r) => r.title === 'Sample Soup');
  assert.equal(copy.access, 'owner');
  assert.notEqual(copy.id, mk.json.id);
  assert.equal((await other.call('POST', '/api/samples/copy', {})).json.added, 0);
});

test('allergen, custom allergen, and dietary preferences are saved per user', async () => {
  const r = await owner.call('PUT', '/api/account/prefs', {
    allergens: ['milk', 'nuts', 'nonsense'],
    customAllergens: ['Chickpeas', ' kiwi ', 'chickpeas'],
    diets: ['vegetarian', 'unknown-diet'],
    hideAllergens: true,
  });
  assert.equal(r.status, 200);
  assert.deepEqual(r.json.user.prefs, {
    allergens: ['milk', 'nuts'],
    customAllergens: ['chickpeas', 'kiwi'],
    diets: ['vegetarian'],
    hideAllergens: true,
    jain: false,
  });
  assert.equal((await owner.call('PUT', '/api/account/prefs', { jain: true })).json.user.prefs.jain, true);
  assert.deepEqual((await owner.call('GET', '/api/session')).json.user.prefs.allergens, ['milk', 'nuts']); // unchanged
  assert.deepEqual((await owner.call('GET', '/api/session')).json.user.prefs.customAllergens, ['chickpeas', 'kiwi']);
  assert.deepEqual((await owner.call('GET', '/api/session')).json.user.prefs.diets, ['vegetarian']);
  await owner.call('PUT', '/api/account/prefs', { allergens: [], customAllergens: [], diets: [], hideAllergens: false, jain: false });
});

test('photo upload: only small real images, served back, usable on a recipe', async () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 1)]).toString('base64');
  assert.equal((await anon.call('POST', '/api/photos', { data: jpeg })).status, 401);
  assert.equal((await owner.call('POST', '/api/photos', { data: Buffer.from('<svg onload=alert(1)>' + 'x'.repeat(200)).toString('base64') })).status, 400);
  const up = await owner.call('POST', '/api/photos', { data: 'data:image/jpeg;base64,' + jpeg });
  assert.equal(up.status, 201);
  assert.match(up.json.url, /^\/photos\/[0-9a-f-]{36}\.jpg$/);
  const got = await fetch(base + up.json.url);
  assert.equal(got.status, 200);
  assert.equal(got.headers.get('content-type'), 'image/jpeg');
  assert.equal((await fetch(base + '/photos/../db.json')).status, 404);
  const rec = await owner.call('POST', '/api/recipes', Object.assign(sample(), { image: up.json.url, imageCredit: 'Me' }));
  assert.equal(rec.json.image, up.json.url);
  assert.equal((await owner.call('POST', '/api/recipes', Object.assign(sample(), { image: '/photos/../../etc/passwd' }))).status, 400);
});

test('photo generate endpoint requires login and a dish title', async () => {
  assert.equal((await anon.call('POST', '/api/photos/generate', { title: 'Chana Masala' })).status, 401);
  assert.equal((await owner.call('POST', '/api/photos/generate', { title: '' })).status, 400);
});
