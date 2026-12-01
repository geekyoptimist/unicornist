// Game server for rooms with friends. Also serves the built site, so one deploy runs everything.
import { Server, Origins } from 'boardgame.io/server';
import path from 'node:path';
import fs from 'node:fs';
import { Unicornist } from '../src/game/game';
import { roomBots } from './bots';
import { ogImage, ogMeta } from './og';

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
    // Social crawlers need an absolute preview image URL
    const proto = ctx.get('x-forwarded-proto') || ctx.protocol;
    const base = `${proto}://${ctx.host}`;
    let html = fs.readFileSync(file, 'utf8');
    const q = new URLSearchParams(ctx.querystring);
    const meta = ogMeta(q);
    if (meta) {
      // A challenge or Daily link: preview shows the score card and a matching title
      const keep = new URLSearchParams();
      if (q.get('c')) keep.set('c', q.get('c')!);
      else keep.set('daily', '');
      const qs = keep.toString().replace(/=$/, '');
      const attr = (s: string) => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
      html = html
        .replace('content="og.png"', `content="${attr(`${base}/og/run.png?${qs}`)}"`)
        .replace(/<meta property="og:title" content="[^"]*"/, `<meta property="og:title" content="${attr(meta.title)}"`)
        .replace(/<meta property="og:description" content="[^"]*"/, `<meta property="og:description" content="${attr(meta.description)}"`)
        .replace('<head>', `<head>\n    <meta property="og:url" content="${attr(`${base}/?${qs}`)}" />`);
    } else {
      html = html.replace('content="og.png"', `content="${base}/og.png"`).replace('<head>', `<head>\n    <meta property="og:url" content="${base}/" />`);
    }
    ctx.set('Cache-Control', 'no-cache');
    ctx.body = html;
    return;
  }
  if (file.includes(`${path.sep}assets${path.sep}`)) ctx.set('Cache-Control', 'public, max-age=31536000, immutable');
  ctx.body = fs.createReadStream(file);
});

server.run(PORT, () => console.log(`Unicornist server on :${PORT}`));
