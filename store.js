'use strict';
/*
 * Storage for the whole app state ({ users, recipes, plans, sessions, invites, resets }).
 *
 * The server keeps the state in memory and calls save() after each change.
 *  - PostgreSQL (DATABASE_URL set): one table per collection. save() writes only the rows
 *    that changed since the last save, in one transaction, then sends NOTIFY so other
 *    processes (the admin CLI, a second server) can reload.
 *  - JSON file (no DATABASE_URL): DATA_DIR/db.json, written atomically. Used by the tests
 *    and as a fallback.
 */
const fs = require('fs');
const path = require('path');

const CHANNEL = 'recipe_planner_changed';
// collection -> [table, key column, extra indexed columns taken from each row]
const TABLES = {
  users: ['users', (u) => u.id, { email: (u) => u.email }],
  recipes: ['recipes', (r) => r.id, { owner_id: (r) => r.ownerId || null }],
  sessions: ['sessions', (s) => s.id, { user_id: (s) => s.userId, expires_at: (s) => s.expiresAt }],
  invites: ['invites', (i) => i.id, { expires_at: (i) => i.expiresAt }],
  resets: ['resets', (r) => r.id, { user_id: (r) => r.userId, expires_at: (r) => r.expiresAt }],
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (key text PRIMARY KEY, value jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS users (id text PRIMARY KEY, email text NOT NULL UNIQUE, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS recipes (id text PRIMARY KEY, owner_id text, data jsonb NOT NULL);
CREATE INDEX IF NOT EXISTS recipes_owner ON recipes (owner_id);
CREATE TABLE IF NOT EXISTS plans (user_id text PRIMARY KEY, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id text PRIMARY KEY, user_id text NOT NULL, expires_at bigint NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS invites (id text PRIMARY KEY, expires_at bigint NOT NULL, data jsonb NOT NULL);
CREATE TABLE IF NOT EXISTS resets (id text PRIMARY KEY, user_id text NOT NULL, expires_at bigint NOT NULL, data jsonb NOT NULL);
`;

/* ---------------- PostgreSQL ---------------- */
function pgStore(url) {
  const { Pool, Client } = require('pg');
  const pool = new Pool({ connectionString: url, max: 4 });
  pool.on('error', (e) => console.error('Database connection error:', e.message));
  // What the database holds, as JSON text per row, so save() can skip unchanged rows.
  let saved = null;
  let listener = null;
  // Tags our own NOTIFY messages, so a store does not reload after its own saves.
  const me = process.pid + ':' + require('crypto').randomBytes(4).toString('hex');

  const snapshot = (db) => {
    const snap = {};
    for (const key of Object.keys(TABLES)) {
      const keyOf = TABLES[key][1];
      snap[key] = new Map((db[key] || []).map((row) => [keyOf(row), JSON.stringify(row)]));
    }
    snap.plans = new Map(Object.entries(db.plans || {}).map(([uid, p]) => [uid, JSON.stringify(p)]));
    return snap;
  };

  async function init() {
    await pool.query(SCHEMA);
  }

  async function load() {
    await init();
    const count = await pool.query('SELECT (SELECT count(*) FROM users) + (SELECT count(*) FROM recipes) AS n, (SELECT count(*) FROM meta) AS m');
    if (Number(count.rows[0].m) === 0 && Number(count.rows[0].n) === 0) { saved = snapshot({}); return null; } // empty: caller seeds
    const db = { version: 2, plans: {} };
    for (const key of Object.keys(TABLES)) {
      const r = await pool.query('SELECT data FROM ' + TABLES[key][0] + ' ORDER BY ctid');
      db[key] = r.rows.map((x) => x.data);
    }
    for (const row of (await pool.query('SELECT user_id, data FROM plans')).rows) db.plans[row.user_id] = row.data;
    saved = snapshot(db);
    return db;
  }

  async function save(db) {
    const next = snapshot(db);
    const client = await pool.connect();
    let changes = 0;
    try {
      await client.query('BEGIN');
      await client.query("INSERT INTO meta (key, value) VALUES ('version', $1) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value", [JSON.stringify(db.version || 2)]);
      for (const key of Object.keys(TABLES)) {
        const [table, keyOf, extra] = TABLES[key];
        const cols = Object.keys(extra);
        const removed = [...saved[key].keys()].filter((id) => !next[key].has(id));
        if (removed.length) { await client.query('DELETE FROM ' + table + ' WHERE id = ANY($1)', [removed]); changes += removed.length; }
        for (const row of db[key] || []) {
          const id = keyOf(row);
          const text = next[key].get(id);
          if (saved[key].get(id) === text) continue;
          const values = [id, ...cols.map((c) => extra[c](row)), text];
          const ph = values.map((_, i) => '$' + (i + 1));
          await client.query(
            'INSERT INTO ' + table + ' (id, ' + cols.join(', ') + (cols.length ? ', ' : '') + 'data) VALUES (' + ph.join(', ') + ') ' +
            'ON CONFLICT (id) DO UPDATE SET ' + cols.concat('data').map((c) => c + ' = EXCLUDED.' + c).join(', '), values);
          changes++;
        }
      }
      const goneUsers = [...saved.plans.keys()].filter((id) => !next.plans.has(id));
      if (goneUsers.length) { await client.query('DELETE FROM plans WHERE user_id = ANY($1)', [goneUsers]); changes++; }
      for (const [uid, text] of next.plans) {
        if (saved.plans.get(uid) === text) continue;
        await client.query('INSERT INTO plans (user_id, data) VALUES ($1, $2) ON CONFLICT (user_id) DO UPDATE SET data = EXCLUDED.data', [uid, text]);
        changes++;
      }
      if (changes) await client.query('SELECT pg_notify($1, $2)', [CHANNEL, me]);
      await client.query('COMMIT');
      saved = next;
    } catch (e) {
      await client.query('ROLLBACK').catch(() => {});
      throw e;
    } finally {
      client.release();
    }
  }

  /** Call fn when another process changes the data. */
  async function watch(fn) {
    listener = new Client({ connectionString: url });
    listener.on('error', (e) => console.error('Database listener error:', e.message));
    listener.on('notification', (msg) => { if (msg.payload !== me) fn(); });
    await listener.connect();
    await listener.query('LISTEN ' + CHANNEL);
  }

  async function close() {
    if (listener) await listener.end().catch(() => {});
    await pool.end();
  }

  return { kind: 'postgres', load, save, watch, close, pool };
}

/* ---------------- JSON file ---------------- */
function fileStore(dataDir) {
  const file = path.join(dataDir, 'db.json');
  let lastMtime = 0;
  let timer = null;
  return {
    kind: 'file',
    file,
    async load() {
      if (!fs.existsSync(file)) return null;
      lastMtime = fs.statSync(file).mtimeMs;
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    },
    async save(db) {
      const tmp = file + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tmp, JSON.stringify(db), { mode: 0o600 });
      await fs.promises.rename(tmp, file);
      lastMtime = (await fs.promises.stat(file)).mtimeMs;
    },
    async watch(fn) {
      timer = setInterval(() => {
        try { const m = fs.statSync(file).mtimeMs; if (m !== lastMtime) { lastMtime = m; fn(); } } catch (e) { /* none yet */ }
      }, 2000);
      timer.unref();
    },
    async close() { if (timer) clearInterval(timer); },
  };
}

function openStore({ dataDir, databaseUrl }) {
  return databaseUrl ? pgStore(databaseUrl) : fileStore(dataDir);
}

module.exports = { openStore, CHANNEL };
