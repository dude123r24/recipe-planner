# Recipe Planner

A mobile-first web app for planning the week's meals, with logins and recipe sharing.

- **Recipes**: search, add, edit, delete. Six vegetarian starter recipes are included (no meat, fish or egg).
- **Meal plan** and **shopping list**: ingredients are added up across the plan, grouped by aisle, with tick-off and copy-for-WhatsApp.
- **Cooking mode**: one step at a time, scaled quantities, a countdown timer per step, alarm and vibration, screen kept awake.
- **Login**: every account has its own private recipes and plan. The first account is the admin and owns the starter recipes.
- **Sharing**: share a recipe as **view only** or **can edit**, by email (in-app), by WhatsApp link, or by email link.

Needs Node 18+ (or Docker) and PostgreSQL. The only package is `pg`. Set `DATABASE_URL` to use PostgreSQL. Without `DATABASE_URL`, the app keeps all data in `data/db.json`. Photos and the encryption key stay in `data/`.

## 1. Run it

### Docker

    cp .env.example .env        # edit PUBLIC_URL if needed
    docker compose up -d --build
    docker compose logs recipe-planner | grep "SETUP"     # prints the one-time setup code
    # (or: cat data/setup-code.txt)

If the logs say the data folder is not writable (Linux): `sudo chown -R 1000:1000 data` and restart.

### pm2 / plain Node (no Docker)

Create the database one time:

    psql -d postgres -c "create role recipe_planner login" -c "create database recipe_planner owner recipe_planner"

Then start the app. `ecosystem.config.js` sets `DATABASE_URL` to the local Unix socket.

    cd recipe-planner
    npm ci
    pm2 start ecosystem.config.js && pm2 save      # or: DATABASE_URL=... node server.js
    cat data/setup-code.txt                         # the one-time setup code

The app listens on `127.0.0.1:8080` only. Cloudflare Tunnel (below) is what exposes it.

On the first start with an empty database, the app imports `data/db.json` if it exists. Then it renames the file to `db.json.migrated-<date>`. Keep that file as a backup.

## 2. Create your account (do this immediately)

Open `https://recipe.as-ir.fun` (or `http://localhost:8080`), tap **Create the first account**, enter the setup code, your name, email and a password of 10+ characters. Until you do, anyone who finds the URL and guesses the code could claim the site, so do it straight after deploying. The setup code is deleted once the account exists.

## 3. Put it on recipe.as-ir.fun (Cloudflare Tunnel)

`as-ir.fun` must be a site in your Cloudflare account (its nameservers pointed at Cloudflare).

**If your tunnel is managed in the dashboard (most common):**

1. Cloudflare dashboard > **Networking > Tunnels** (older UI: Zero Trust > Networks > Tunnels). Open your existing tunnel, or **Create a tunnel** and pick the connector for your OS or Docker.
2. Tunnel > **Routes** tab > **Add route** > **Published application**.
3. Subdomain `recipe`, Domain `as-ir.fun`, Path empty.
4. Service type **HTTP**, URL `localhost:8080` (if cloudflared runs in the same Docker network as this app use `recipe-planner:8080`).
5. Save. Cloudflare creates the DNS record for you.

**If your tunnel uses a config file (`~/.cloudflared/config.yml`):** add a rule above the final catch-all and restart cloudflared:

    ingress:
      - hostname: recipe.as-ir.fun
        service: http://localhost:8080
      - service: http_status:404      # keep this last

then `cloudflared tunnel route dns <TUNNEL-NAME> recipe.as-ir.fun`.

**Cloudflare Access is not needed**: the app has its own login. Do not put an Access policy on this hostname, or invited people could not open their share links.

Recommended extras (dashboard > your domain):
- SSL/TLS mode **Full**, and **Always Use HTTPS** on.
- Security > WAF > Rate limiting: limit `/api/login` to about 10 requests per minute per IP.

## 4. Sharing

Open a recipe > **Share**.

- **By email**: type their email and choose *View only* or *Can edit*. If they already have an account the recipe appears in their list immediately. If not, you get an invite link to send.
- **Link**: *Create link* then tap **WhatsApp**, **Email**, **Copy link**, or **More…**. A link is single-use and expires in 14 days. You can revoke unused links.
- Viewers can read, plan, cook and save their own copy. Editors can also change the recipe. Only the owner can delete or share it.
- To invite someone with no recipe attached: Settings > *Invite someone to the app*. New accounts can only be created from an invite link.

## 5. Runbook

| Task | How |
|---|---|
| Forgot password | Admin: Settings > People > *Reset password* and send the link. Locked out admin: `node scripts/admin.js reset you@example.com` (Docker: `docker compose exec recipe-planner node scripts/admin.js reset you@example.com`) |
| List accounts | `node scripts/admin.js users` (set the same `DATABASE_URL` as the server) |
| Back up | `pg_dump -h /tmp -U recipe_planner recipe_planner > backup.sql`, and copy the `data/` folder (photos and `secret.key`). Settings > Export exports only your own recipes. |
| Update | `git pull && docker compose up -d --build` (pm2: `git pull && pm2 restart recipe-planner`) |
| Logs | `docker compose logs -f recipe-planner` / `pm2 logs recipe-planner` |
| Run tests | `npm test` (JSON file). `npm run test:pg` runs the server tests on the `recipe_planner_test` database. |

## 6. Security notes

- Passwords are hashed with scrypt; sessions are random tokens in an HttpOnly cookie (Secure over https) and only a hash is stored. 30-day sessions; changing your password logs out other devices.
- Failed logins are rate limited per IP and per account. Sign-up is invite-only after the first account.
- State-changing requests need a custom header and a same-site Origin (CSRF protection). Strict Content-Security-Policy.
- `TRUST_PROXY=1` is set because the app sits behind Cloudflare. Do not expose port 8080 directly to the internet with that setting on (the compose file binds it to localhost only).
- This repository is public. Never commit `.env` or `data/` (both are git-ignored).

## Layout

    server.js          API, auth, sharing, static files
    store.js           storage: PostgreSQL (DATABASE_URL) or data/db.json
    importer.js        recipe import from a link, AI providers, photo search
    public/            the web app (index.html, app.js, lib.js, styles.css, sw.js)
    seed/recipes.json  starter recipes
    scripts/admin.js   recovery CLI (list users, reset link, setup code)
    test/              npm test
