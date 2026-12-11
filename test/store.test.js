'use strict';
// PostgreSQL store: round trip, changed-rows-only saves, deletes and notifications.
// Runs only when TEST_DATABASE_URL is set (npm run test:pg).
const test = require('node:test');
const assert = require('node:assert/strict');
const { openStore } = require('../store.js');

const URL = process.env.TEST_DATABASE_URL;
const opts = { skip: !URL && 'set TEST_DATABASE_URL to run' };
// A schema of its own, so this file can run next to the server tests.
const scoped = URL ? URL + (URL.includes('?') ? '&' : '?') + 'options=' + encodeURIComponent('-c search_path=store_test') : '';

test('PostgreSQL store saves, reloads, deletes and notifies', opts, async () => {
  const { Client } = require('pg');
  const admin = new Client({ connectionString: URL });
  await admin.connect();
  await admin.query('DROP SCHEMA IF EXISTS store_test CASCADE; CREATE SCHEMA store_test');
  await admin.end();

  const a = openStore({ databaseUrl: scoped });
  const b = openStore({ databaseUrl: scoped });
  try {
  assert.equal(await a.load(), null); // empty
  const db = {
    version: 2,
    users: [{ id: 'u1', email: 'a@example.com', name: 'A', prefs: { jain: true } }],
    recipes: [{ id: 'r1', title: 'Dal', ownerId: 'u1', shares: [] }, { id: 'r2', title: 'Rice', ownerId: null, shares: [] }],
    plans: { u1: { items: [{ id: 'p1', recipeId: 'r1', servings: 2, day: 'Mon' }] } },
    sessions: [{ id: 's1', userId: 'u1', expiresAt: Date.now() + 1000 }],
    invites: [],
    resets: [],
  };
  await a.save(db);

  let heard = 0;
  await b.watch(() => { heard++; });
  const back = await b.load();
  assert.deepEqual(back.users, db.users);
  assert.deepEqual(back.recipes, db.recipes);
  assert.deepEqual(back.plans, db.plans);

  // change one recipe and delete another; a save with no changes sends nothing
  db.recipes[0].title = 'Tadka dal';
  db.recipes.splice(1, 1);
  await a.save(db);
  await a.save(db);
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(heard, 1);
  const again = await b.load();
  assert.deepEqual(again.recipes.map((r) => r.title), ['Tadka dal']);
  } finally {
    await a.close();
    await b.close();
  }
});
