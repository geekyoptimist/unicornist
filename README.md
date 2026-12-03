# Unicornist

Build startups. Dodge Hacks. Race to a $1B IPO.

An original online hex trading and building game. Play solo against founder bots, or send friends an invite link. No sign-up.

## Play locally

```bash
npm install
npm run dev          # solo play at http://localhost:5173
npm run build && npm start   # full site + multiplayer server at http://localhost:8000
```

## How it's built

- `src/game`: the rules engine (boardgame.io). Board generator, costs, the Hack, R&D cards, PMF and Board Control.
- `src/bots`: five fictional founder archetypes with a shared heuristic brain. They trade, counter-offer and hack.
- `src/ui`: React UI and the 3D board (React Three Fiber). Sounds are synthesized, no audio files.
- `server/index.ts`: boardgame.io server for rooms with friends; it also serves the built site.
- `sim/simulate.ts`: bots play full games headless. `npm run sim -- 200 4` runs 200 four-player games and prints length, trades and win rates.

Useful URLs: `?demo` watches four bots play (`&speed=4` to fast-forward).

## Deploy

The static client is meant for Cloudflare Pages (free, no cold start). The boardgame.io room server stays on the one Render Free web service. Exact build settings, env vars, CORS and the keep-alive ping are in [DEPLOY.md](DEPLOY.md).

```bash
npm run build && npm start   # single-origin site + rooms, same as the Render service
```

Free Render instances sleep after about 15 idle minutes. Solo, Daily, `?demo` and challenge links do not need the room server.
