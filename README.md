# Recipe Planner

A mobile-first web app for planning the week's meals:

- **Recipes**: search, add, edit, delete. Six vegetarian starter recipes are included (no meat, fish or egg).
- **Meal plan**: pick what you're cooking next week, set servings and day for each.
- **Shopping list**: ingredients are added up across the plan, grouped by supermarket aisle, tick-off as you shop, and one tap to copy for WhatsApp.
- **Cooking mode**: one step at a time with big text, scaled quantities, a countdown timer per step (several can run at once), alarm and vibration when a timer ends, screen kept awake.
- **No login.** Everyone who opens the address sees the same recipes and plan. Installable on a phone home screen.

Zero dependencies: just Node 18+ (or Docker). Data is two JSON files in a folder.

## Run it

### Docker (recommended for the home server)

```bash
git clone <this repo> recipe-planner && cd recipe-planner
docker compose up -d --build
```

Open `http://<server-ip>:8080` on your phone (same Wi-Fi). To use another port, edit the left number in `docker-compose.yml`.

Data is stored in `./data` (created on first start and seeded with the starter recipes). **Back this folder up.** You can also use Settings (⚙) → Export backup in the app.

### Without Docker

```bash
node server.js            # http://localhost:8080
PORT=3000 DATA_DIR=/srv/recipes node server.js
```

| Variable   | Default      | Meaning                         |
|------------|--------------|---------------------------------|
| `PORT`     | `8080`       | Port to listen on               |
| `HOST`     | `0.0.0.0`    | Interface to bind               |
| `DATA_DIR` | `./data`     | Where `recipes.json` / `plan.json` live |

## Updating

```bash
git pull && docker compose up -d --build
```

Your data in `./data` is untouched.

## Runbook

| Task | How |
|------|-----|
| Check it is healthy | `curl http://localhost:8080/healthz` returns `{"ok":true}` |
| View logs | `docker compose logs -f` |
| Back up | Copy `./data/` or use Settings → Export backup |
| Restore | Put `recipes.json` back in `./data/` and restart, or Settings → Import backup (merges by recipe id) |
| Bring back deleted starter recipes | Settings → Restore starter recipes |
| Reset everything | `docker compose down`, delete `./data`, `docker compose up -d` |
| Run the tests | `npm test` (needs Node 18+, no install step) |

## Good to know

- **Security:** there is deliberately no login. Keep it on your home network. If you expose it to the internet, put it behind a reverse proxy that adds authentication (for example Caddy basic auth, Authelia or a Cloudflare Tunnel with Access). Anyone who can reach it can edit or delete recipes.
- **HTTPS is optional but nicer.** Over plain `http://` on your LAN everything works, except: the screen-awake feature (Wake Lock), offline caching (service worker) and one-tap clipboard need HTTPS. Without them, the app falls back gracefully (copying shows a box to select and copy manually). A reverse proxy with a local certificate (Caddy, Tailscale HTTPS) turns them all on.
- **Add to Home Screen** (iPhone: Share → Add to Home Screen; Android: menu → Install app) to launch it full-screen like an app.
- **Shopping list maths:** quantities are summed per ingredient name and unit family (g/kg, ml/l, tsp/tbsp). The same ingredient written in two different unit families (e.g. "tomatoes 700 g" and "tomatoes 4") appears as two lines. Whole items such as onions are rounded up. Water is never listed.
- **Writing recipes:** in a step, use *Insert ingredient* to add a `{i3}` token. It shows the scaled quantity ("400 g paneer") in the method and in cooking mode, and follows the servings you choose.

## Layout

```
server.js            HTTP server + JSON API + static files (no dependencies)
public/              the web app (index.html, app.js, lib.js, styles.css, PWA files)
public/lib.js        scaling, unit maths, shopping-list aggregation (shared with tests)
seed/recipes.json    the starter recipes
test/                node:test suites (npm test)
Dockerfile, docker-compose.yml
```

### API (for scripting)

`GET/POST /api/recipes`, `GET/PUT/DELETE /api/recipes/:id`, `GET/PUT /api/plan`, `GET /api/export`, `POST /api/import`, `POST /api/restore-starters`, `GET /healthz`.
