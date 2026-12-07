# Deploy Unicornist

Two hosts, no paid plan. The static client goes on Cloudflare Pages so the first load does not wait for a sleeping server. The boardgame.io room server stays on the existing Render Free web service at `https://unicornist.onrender.com`. Do not create a second Render web service.

This file does not create either account. The steps below are the ones to click through.

## Which branch Render deploys

`render.yaml` does not pin a branch. Render deploys the branch selected on the service (Render dashboard, service `unicornist`, Settings, Branch).

The GitHub default branch is `claude/project-thread-rqkibd`. On 3 Dec 2026 the live site was serving that branch: a local production build of commit `320f70b` produced the same asset names the live page loaded (`assets/index-B5xwOGuc.js` and `assets/index-C9_ip--K.css`). After this change ships, confirm the service branch is still `claude/project-thread-rqkibd` (or `main`, if you later rename the default) before you expect the Pages client to talk to a server that has the new CORS list.

## Cloudflare Pages

Create one project from the GitHub repo. Production branch: `claude/project-thread-rqkibd`.

| Setting | Value |
|---|---|
| Framework preset | None (or Vite, if the form fills these in itself) |
| Build command | `npm ci --include=dev && npm run build:client` |
| Build output directory | `dist` |
| Root directory | `/` (repo root) |

Environment variables (Production, and Preview if you use preview URLs):

| Name | Value |
|---|---|
| `NODE_VERSION` | `22` |
| `VITE_SERVER_URL` | `https://unicornist.onrender.com` |
| `VITE_SITE_URL` | `https://<project>.pages.dev` |
| `VITE_ANALYTICS` | Leave unset until the analytics account exists. See below. |

Do not set `VITE_OFFLINE`. Do not add a trailing slash to `VITE_SERVER_URL`. `VITE_SITE_URL` may have a trailing slash. Set `VITE_SITE_URL` to the real `*.pages.dev` host before the first public link, then redeploy. That value is baked into share links, challenge links, and the `og:url` / `og:image` tags. Until it is set, a Pages build falls back to `https://unicornist.onrender.com` for those tags.

The room server URL is `VITE_SERVER_URL` when set. If a static host forgets it, the client still calls `https://unicornist.onrender.com`. On Render itself, and on localhost, an unset `VITE_SERVER_URL` keeps using the page's own origin, so the single-origin Render deploy keeps working.

Solo, Daily, `?demo` and `?c=` challenge links run in the browser. They do not need Render to be awake. Rooms, rematch and spectate do.

## Render

Leave the existing free web service. Build command stays `npm ci --include=dev && npm run build`. Start command stays `npm start`. Health check path stays `/healthz`.

Add one environment variable:

```
ALLOWED_ORIGINS=https://<project>.pages.dev,https://*.<project>.pages.dev
```

No spaces. The second entry covers Pages preview deploys (`https://<branch>.<project>.pages.dev`). Localhost and `https://unicornist.onrender.com` are always allowed by the server, including `http://127.0.0.1` with a port. A request from any other origin gets no CORS header.

`RENDER_EXTERNAL_URL` is set by Render. If it ever differs from `https://unicornist.onrender.com`, that host is allowed too.

Redeploy the Render service after saving `ALLOWED_ORIGINS`, or the Pages client cannot open a room.

Room state is in memory. Say so in the lobby: rooms are temporary, and a sleep, a restart or a deploy clears them. There is no database.

## Keep-alive

Render Free sleeps after about 15 minutes with no inbound HTTP. A ping of `/robots.txt` can be answered without waking the app. Ping the app instead.

1. Create a free cron job at [cron-job.org](https://cron-job.org).
2. URL: `https://unicornist.onrender.com/healthz`
3. Schedule: every 10 minutes.
4. Method: GET. Expect a `200` body of `ok`. The response sends `Cache-Control: no-store`.
5. Turn the job on when the first public Pages link goes out, not weeks earlier.

`/health` is the same check. `/games` also wakes the process. Use `/healthz`.

Hours: Render Free is 750 instance hours per workspace per calendar month ([docs](https://render.com/docs/free)). A service only uses hours while it is running. December and January have 744 hours, so one always-on free service fits and a second one does not. If the hours run out, Render suspends every free web service in the workspace until next month.

Render's free-tier docs say free instances are not for production and that a paid plan is the supported way to avoid spin-down. They do not forbid or endorse a keep-alive ping. Treat the ping as a hobby-tier tactic that can stop working if the policy changes. If the server is asleep, creating a room shows "Waking the room server, about a minute" and retries for about 75 seconds. Solo, Daily, `?demo` and challenges still run.

## Analytics

Off unless `VITE_ANALYTICS` is set on the Pages build. No cookie is set. Events do not include the player's name, startup name, or room id. A `source` property is added when the landing URL has `utm_source`.

| Value | What you get |
|---|---|
| unset | Nothing is loaded. |
| `umami:<website-id>` | Page views and custom events. Script defaults to `https://cloud.umami.is/script.js`. |
| `plausible:<domain>` | Page views and custom events. Script defaults to `https://plausible.io/js/script.manual.js`. |
| `cloudflare:<beacon-token>` | Page views only. Custom events are not sent. |

`VITE_ANALYTICS_SRC` overrides the script URL for a self-hosted Umami or Plausible.

Umami is the free option that can show the custom events. In Umami, open the website, then Events (or the event filter on the dashboard). Each name is one row. Properties are `mode`, `result`, `rival`, `rivals`, `day`, `kind`, and `source`.

Plausible only shows a custom event after you add a custom-event goal with that exact name (Site settings, Goals). Create one goal per event:

| Event | When it fires | Properties |
|---|---|---|
| `game_started` | A solo, Daily, challenge, demo, or room game starts | `mode`, `rivals` (bot names) |
| `game_finished` | The results modal opens | `result` (`win` or `loss`), `rival` (a bot name, or `a friend`), `mode` |
| `daily_played` | Today's Daily Board starts | `day` |
| `share_card_opened` | The results modal opens (the share card is on it) | `mode`, `result` |
| `share_text_copied` | Copy result on a Daily finish | `mode` |
| `share_x_clicked` | Post on X | `result`, `mode` |
| `share_linkedin_clicked` | Share on LinkedIn | `result`, `mode` |
| `challenge_opened` | A `?c=` link is opened | `kind` (`daily` or `free`) |

Cloudflare Web Analytics (the beacon token from the zone, or from the Pages project, Web Analytics) is the page-view count only. It will not list those events. Use it only if you do not need the funnel.

The home screen shows one line when analytics is on: "Cookieless analytics counts games, not people. No account and no cookies."

## Link preview image

`public/og.png` is a 1200x630 capture of the current game (`?demo`) with the tagline "Catan for startups. Race founder bots to a $1B IPO." To rebuild it after a visual change, capture `/?demo` and run:

```bash
node scripts/og-card.mjs path/to/screenshot.png public/og.png
```

`og:url` and `og:image` are absolute. Change `VITE_SITE_URL` and redeploy Pages to point them at the Pages host. The Render server still rewrites those tags to the request host, and still serves `/og/run.png` for `?daily` and `?c=` links that hit Render directly.
