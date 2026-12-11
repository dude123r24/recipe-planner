#!/usr/bin/env node
'use strict';
// Admin recovery tool. Run on the server:  node scripts/admin.js <command>
//   users                 list accounts
//   reset <email>         print a 24h password-reset link
//   setup-code            print the first-time setup code (only before the first account exists)
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { openStore } = require('../store.js');
const DATA_DIR = path.resolve(process.env.DATA_DIR || path.join(__dirname, '..', 'data'));
const base = (process.env.PUBLIC_URL || 'http://localhost:8080').replace(/\/+$/, '');
const [cmd, arg] = process.argv.slice(2);
// Same place the server keeps its data: PostgreSQL when DATABASE_URL is set, else db.json.
const store = openStore({ dataDir: DATA_DIR, databaseUrl: process.env.DATABASE_URL || '' });

async function load() {
  const db = await store.load();
  if (!db) { console.error('No data yet. Start the server once first.'); process.exit(1); }
  return db;
}
const save = (db) => store.save(db); // the running server reloads on its own

async function main() {
if (cmd === 'users') {
  const db = await load();
  if (!db.users.length) console.log('No accounts yet.');
  db.users.forEach((u) => console.log(u.email + '\t' + u.name + '\t' + u.role));
} else if (cmd === 'reset' && arg) {
  const db = await load();
  const u = db.users.find((x) => x.email === arg.toLowerCase());
  if (!u) { console.error('No such user'); process.exit(1); }
  const token = crypto.randomBytes(32).toString('base64url');
  db.resets = (db.resets || []).filter((r) => r.userId !== u.id);
  db.resets.push({ id: crypto.randomUUID(), tokenHash: crypto.createHash('sha256').update(token).digest('hex'), userId: u.id, createdBy: 'cli', expiresAt: Date.now() + 24 * 3600 * 1000 });
  await save(db);
  console.log('Open this link within 24 hours to set a new password:\n' + base + '/#/reset/' + token);
} else if (cmd === 'setup-code') {
  const f = path.join(DATA_DIR, 'setup-code.txt');
  console.log(fs.existsSync(f) ? fs.readFileSync(f, 'utf8').trim() : 'No setup code (an account already exists, or the server has not started yet).');
} else {
  console.log('Usage: node scripts/admin.js users | reset <email> | setup-code');
  process.exit(cmd ? 1 : 0);
}
}

main().then(() => store.close()).catch((e) => { console.error(e.message || e); process.exit(1); });
