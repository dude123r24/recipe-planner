'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');

// Isolated data dir per test run.
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rp-test-'));
process.env.DATA_DIR = dataDir;
const { createServer } = require('../server.js');

let server;
let base;

test.before(async () => {
  server = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = 'http://127.0.0.1:' + server.address().port;
});
test.after(async () => {
  await new Promise((r) => server.close(r));
  fs.rmSync(dataDir, { recursive: true, force: true });
});

async function call(method, url, body, raw) {
  const res = await fetch(base + url, {
    method,
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? (raw ? body : JSON.stringify(body)) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch (e) { /* not json */ }
  return { status: res.status, json, text, headers: res.headers };
}

const sample = () => ({
  title: 'Test Dal',
  description: 'desc',
  servings: 2,
  tags: ['Vegetarian', 'vegetarian', ' dal '],
  ingredients: [{ name: 'red lentils', amount: 200, unit: 'g' }, { name: 'turmeric', amount: '0.5', unit: 'tsp', prep: 'ground' }],
  steps: [{ title: 'Cook', text: 'Simmer {i1}', timerSeconds: 900 }],
  notes: 'n',
});

test('seeds the six starter recipes on first run', async () => {
  const r = await call('GET', '/api/recipes');
  assert.equal(r.status, 200);
  assert.equal(r.json.length, 6);
  assert.ok(r.json.some((x) => x.id === 'paneer-makhani'));
});

test('create, read, update, delete a recipe', async () => {
  const created = await call('POST', '/api/recipes', sample());
  assert.equal(created.status, 201);
  const id = created.json.id;
  assert.ok(id);
  assert.deepEqual(created.json.tags, ['vegetarian', 'dal']); // lower-cased, de-duplicated, trimmed
  assert.deepEqual(created.json.ingredients.map((i) => i.id), ['i1', 'i2']); // ids assigned
  assert.equal(created.json.ingredients[1].amount, 0.5);

  const got = await call('GET', '/api/recipes/' + id);
  assert.equal(got.json.title, 'Test Dal');

  const upd = sample();
  upd.title = 'Test Dal v2';
  const put = await call('PUT', '/api/recipes/' + id, upd);
  assert.equal(put.status, 200);
  assert.equal(put.json.title, 'Test Dal v2');
  assert.equal(put.json.id, id);

  const del = await call('DELETE', '/api/recipes/' + id);
  assert.equal(del.status, 200);
  assert.equal((await call('GET', '/api/recipes/' + id)).status, 404);
});

test('data persists to disk', async () => {
  const created = await call('POST', '/api/recipes', sample());
  const onDisk = JSON.parse(fs.readFileSync(path.join(dataDir, 'recipes.json'), 'utf8'));
  assert.ok(onDisk.some((r) => r.id === created.json.id));
  await call('DELETE', '/api/recipes/' + created.json.id);
});

test('validation rejects bad recipes', async () => {
  const bad = (mut) => { const s = sample(); mut(s); return call('POST', '/api/recipes', s); };
  assert.equal((await bad((s) => { s.title = '   '; })).status, 400);
  assert.equal((await bad((s) => { s.servings = 0; })).status, 400);
  assert.equal((await bad((s) => { s.ingredients[0].unit = 'gallons'; })).status, 400);
  assert.equal((await bad((s) => { s.ingredients[0].amount = -3; })).status, 400);
  assert.equal((await bad((s) => { s.steps[0].text = ''; })).status, 400);
  assert.equal((await bad((s) => { s.steps[0].timerSeconds = 999999; })).status, 400);
  assert.equal((await bad((s) => { s.title = 'x'.repeat(500); })).status, 400);
  assert.equal((await call('POST', '/api/recipes', '{not json', true)).status, 400);
  assert.equal((await call('POST', '/api/recipes', [1, 2])).status, 400);
});

test('rejects oversized bodies', async () => {
  const big = sample();
  big.notes = 'x'.repeat(1.2 * 1024 * 1024);
  let status;
  try { status = (await call('POST', '/api/recipes', big)).status; } catch (e) { status = 'connection-closed'; }
  assert.ok(status === 413 || status === 'connection-closed', 'got ' + status);
});

test('plan: save, load, validate, and cascade delete', async () => {
  const created = await call('POST', '/api/recipes', sample());
  const id = created.json.id;
  const plan = { items: [{ id: 'p1', recipeId: id, servings: 3, day: 'Tue' }, { id: 'p2', recipeId: 'paneer-makhani', servings: 4, day: '' }], checked: { 'paneer|g': true, 'x|g': false } };
  const put = await call('PUT', '/api/plan', plan);
  assert.equal(put.status, 200);
  assert.deepEqual(put.json.checked, { 'paneer|g': true }); // false entries dropped
  assert.equal((await call('GET', '/api/plan')).json.items.length, 2);

  assert.equal((await call('PUT', '/api/plan', { items: [{ recipeId: 'a', servings: 2, day: 'Funday' }] })).status, 400);
  assert.equal((await call('PUT', '/api/plan', { items: [{ recipeId: 'a', servings: 0 }] })).status, 400);

  await call('DELETE', '/api/recipes/' + id);
  const after = (await call('GET', '/api/plan')).json;
  assert.deepEqual(after.items.map((i) => i.recipeId), ['paneer-makhani']);
  await call('PUT', '/api/plan', { items: [], checked: {} });
});

test('export, import (merge) and restore starters', async () => {
  const exp = await call('GET', '/api/export');
  assert.equal(exp.status, 200);
  assert.match(exp.headers.get('content-disposition'), /attachment/);
  assert.ok(Array.isArray(exp.json.recipes));

  await call('DELETE', '/api/recipes/kadai-paneer');
  assert.equal((await call('GET', '/api/recipes/kadai-paneer')).status, 404);
  const restore = await call('POST', '/api/restore-starters');
  assert.equal(restore.json.added, 1);
  assert.equal((await call('GET', '/api/recipes/kadai-paneer')).status, 200);

  const imp = await call('POST', '/api/import', { recipes: [{ ...sample(), id: 'imported-1' }], mode: 'merge' });
  assert.equal(imp.status, 200);
  assert.equal((await call('GET', '/api/recipes/imported-1')).status, 200);
  assert.equal((await call('POST', '/api/import', { nope: true })).status, 400);
  await call('DELETE', '/api/recipes/imported-1');
});

test('static files, health check and security headers', async () => {
  const home = await call('GET', '/');
  assert.equal(home.status, 200);
  assert.match(home.headers.get('content-type'), /text\/html/);
  assert.match(home.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await call('GET', '/app.js')).status, 200);
  assert.equal((await call('GET', '/manifest.webmanifest')).status, 200);
  assert.equal((await call('GET', '/healthz')).json.ok, true);
  assert.equal((await call('GET', '/nope.txt')).status, 404);
  assert.equal((await call('GET', '/api/nothing')).status, 404);
});

test('path traversal is blocked', async () => {
  // fetch() normalises ../ so send raw requests.
  const raw = (p) => new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: server.address().port, path: p, method: 'GET' }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, body: d }));
    });
    req.on('error', reject);
    req.end();
  });
  for (const p of ['/../server.js', '/..%2fserver.js', '/%2e%2e/%2e%2e/etc/passwd', '/..\\server.js', '/%00']) {
    const r = await raw(p);
    assert.ok([400, 403, 404].includes(r.status), p + ' -> ' + r.status);
    assert.ok(!/createServer/.test(r.body), p + ' leaked source');
  }
});
