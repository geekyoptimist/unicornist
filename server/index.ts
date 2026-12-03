// Game server for rooms with friends. Also serves the built site, so one deploy runs everything.
import { Server, SocketIO } from 'boardgame.io/server';
import path from 'node:path';
import fs from 'node:fs';
import { Unicornist } from '../src/game/game';
import { roomBots } from './bots';
import { ogImage } from './og';
import { applyLinkPreview } from './og-html';
import { originList, envOriginInput } from './origins';

const dist = path.resolve(process.env.DIST_DIR || path.join(process.cwd(), 'dist'));
const PORT = Number(process.env.PORT || 8000);

const origins = originList(envOriginInput());

const server = Server({
  games: [Unicornist],
  // Lobby HTTP and Socket.IO both use this list. No wildcard: room credentials ride on the socket.
  origins,
  transport: new SocketIO({
    // socket.io accepts a partial options object. Its published type marks every field as required.
    socketOpts: {
      cors: { origin: origins, credentials: true },
    } as NonNullable<ConstructorParameters<typeof SocketIO>[0]>['socketOpts'],
  }),
});

// Bots for rooms with friends run here, not in the host's tab
server.app.use(roomBots(server as any, PORT));

// Static site (SPA with hash routing, so no rewrites needed)
const types: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json',
  '.ico': 'image/x-icon',
};
server.app.use(async (ctx, next) => {
  if (ctx.path.startsWith('/games') || ctx.path.startsWith('/socket.io') || ctx.path.startsWith('/default')) return next();
  // Lightweight wake target for an external ping (cron-job.org every 10 minutes).
  // no-store so a proxy cannot answer the ping without reaching this process.
  if (ctx.path === '/healthz' || ctx.path === '/health') {
    ctx.set('Cache-Control', 'no-store');
    ctx.type = 'text/plain; charset=utf-8';
    ctx.body = 'ok';
    return;
  }
  // Score-card preview image for challenge and Daily Board links
  if (ctx.path === '/og/run.png') {
    const q = new URLSearchParams(ctx.querystring);
    let png: Buffer | null = null;
    try {
      png = ogImage(q, ctx.host);
    } catch (e) {
      console.error('og image failed', e);
    }
    if (!png) {
      ctx.redirect('/og.png');
      return;
    }
    ctx.type = 'image/png';
    ctx.set('Cache-Control', 'public, max-age=86400');
    ctx.body = png;
    return;
  }
  let file = path.join(dist, decodeURIComponent(ctx.path));
  if (!file.startsWith(dist)) return next();
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  if (!fs.existsSync(file)) return next();
  ctx.type = types[path.extname(file)] || 'application/octet-stream';
  if (file.endsWith('index.html')) {
    // Crawlers need absolute preview URLs. Challenge and Daily links get the score card.
    const proto = ctx.get('x-forwarded-proto') || ctx.protocol;
    const base = `${proto}://${ctx.host}`;
    const html = applyLinkPreview(fs.readFileSync(file, 'utf8'), base, new URLSearchParams(ctx.querystring));
    ctx.set('Cache-Control', 'no-cache');
    ctx.body = html;
    return;
  }
  if (file.includes(`${path.sep}assets${path.sep}`)) ctx.set('Cache-Control', 'public, max-age=31536000, immutable');
  ctx.body = fs.createReadStream(file);
});

server.run(PORT, () => console.log(`Unicornist server on :${PORT}`));
