# Recipe Planner

A mobile-first web app for planning the week's meals, with logins and recipe sharing.

- **Recipes**: search, add, edit, delete. Six vegetarian starter recipes are included (no meat, fish or egg).
- **Meal plan** and **shopping list**: ingredients are added up across the plan, grouped by aisle, with tick-off and copy-for-WhatsApp.
- **Cooking mode**: one step at a time, scaled quantities, a countdown timer per step, alarm and vibration, screen kept awake.
- **Login**: every account has its own private recipes and plan. The first account is the admin and owns the starter recipes.
- **Sharing**: share a recipe as **view only** or **can edit**, by email (in-app), by WhatsApp link, or by email link.

Zero dependencies: Node 18+ (or Docker). All data is one file, `data/db.json`.

## 1. Run it

### Docker

    cp .env.example .env        # edit PUBLIC_URL if needed
    docker compose up -d --build
    docker compose logs recipe-planner | grep "SETUP"     # prints the one-time setup code
    # (or: cat data/setup-code.txt)

If the logs say the data folder is not writable (Linux): `sudo chown -R 1000:1000 data` and restart.

### pm2 / plain Node (no Docker)

    cd recipe-planner
    pm2 start ecosystem.config.js && pm2 save      # or: node server.js
    cat data/setup-code.txt                         # the one-time setup code

The app listens on `127.0.0.1:8080` only. Cloudflare Tunnel (below) is what exposes it.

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
| List accounts | `node scripts/admin.js users` |
| Back up | Copy `data/db.json` (or use Settings > Export, which exports your own recipes) |
| Update | `git pull && docker compose up -d --build` (pm2: `git pull && pm2 restart recipe-planner`) |
| Logs | `docker compose logs -f recipe-planner` / `pm2 logs recipe-planner` |
| Run tests | `npm test` |

## 6. Security notes

- Passwords are hashed with scrypt; sessions are random tokens in an HttpOnly cookie (Secure over https) and only a hash is stored. 30-day sessions; changing your password logs out other devices.
- Failed logins are rate limited per IP and per account. Sign-up is invite-only after the first account.
- State-changing requests need a custom header and a same-site Origin (CSRF protection). Strict Content-Security-Policy.
- `TRUST_PROXY=1` is set because the app sits behind Cloudflare. Do not expose port 8080 directly to the internet with that setting on (the compose file binds it to localhost only).
- This repository is public. Never commit `.env` or `data/` (both are git-ignored).

## Layout

    server.js          API, auth, sharing, static files (no dependencies)
    public/            the web app (index.html, app.js, lib.js, styles.css, sw.js)
    seed/recipes.json  starter recipes
    scripts/admin.js   recovery CLI (list users, reset link, setup code)
    test/              npm test
