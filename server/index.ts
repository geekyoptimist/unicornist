// Game server for rooms with friends. Also serves the built site, so one deploy runs everything.
import { Server, Origins } from 'boardgame.io/server';
import path from 'node:path';
import fs from 'node:fs';
import { Unicornist } from '../src/game/game';
import { roomBots } from './bots';

const dist = path.resolve(process.env.DIST_DIR || path.join(process.cwd(), 'dist'));
const PORT = Number(process.env.PORT || 8000);

const server = Server({
  games: [Unicornist],
  origins: [Origins.LOCALHOST_IN_DEVELOPMENT, ...(process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : [true as any])],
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
  if (ctx.path === '/healthz') {
    ctx.body = 'ok';
    return;
  }
  let file = path.join(dist, decodeURIComponent(ctx.path));
  if (!file.startsWith(dist)) return next();
  if (!fs.existsSync(file) || fs.statSync(file).isDirectory()) file = path.join(dist, 'index.html');
  if (!fs.existsSync(file)) return next();
  ctx.type = types[path.extname(file)] || 'application/octet-stream';
  if (file.endsWith('index.html')) {
    // Social crawlers need an absolute preview image URL
    const proto = ctx.get('x-forwarded-proto') || ctx.protocol;
    const base = `${proto}://${ctx.host}`;
    ctx.body = fs.readFileSync(file, 'utf8').replace('content="og.png"', `content="${base}/og.png"`).replace('<head>', `<head>\n    <meta property="og:url" content="${base}/" />`);
    return;
  }
  if (file.includes(`${path.sep}assets${path.sep}`)) ctx.set('Cache-Control', 'public, max-age=31536000, immutable');
  ctx.body = fs.createReadStream(file);
});

server.run(PORT, () => console.log(`Unicornist server on :${PORT}`));
