// Server-side bots for rooms with friends. The host's browser hands the bot seats' credentials to the server once,
// right after Start; from then on bots play from here, so they keep going when the host closes the tab.
// Bots also watch the shared turn clock and time out idle humans, so an empty seat never freezes the table.
import type { Middleware } from 'koa';
import { SocketIO } from 'boardgame.io/multiplayer';
import { Unicornist } from '../src/game/game';
import { startBots } from '../src/bots/runner';

type Seat = { playerID: string; credentials: string };

interface Db {
  fetch: (id: string, opts: { metadata?: boolean; state?: boolean }) => any;
}

const running = new Map<string, () => void>();

function readBody(req: NodeJS.ReadableStream, limit = 8192): Promise<string> {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', (c) => {
      s += c;
      if (s.length > limit) reject(new Error('too big'));
    });
    req.on('end', () => resolve(s));
    req.on('error', reject);
  });
}

export function roomBots(server: { db: Db }, port: number): Middleware {
  const url = `http://127.0.0.1:${port}`;

  // Stop runners for finished or vanished matches
  setInterval(async () => {
    for (const [id, stop] of running) {
      try {
        const { state } = await server.db.fetch(id, { state: true });
        if (!state || state.ctx.gameover) {
          stop();
          running.delete(id);
        }
      } catch {
        /* keep going */
      }
    }
  }, 30000).unref?.();

  return async (ctx, next) => {
    const m = /^\/bots\/([\w-]+)$/.exec(ctx.path);
    if (!m) return next();
    ctx.set('Access-Control-Allow-Origin', '*');
    if (ctx.method === 'GET') {
      ctx.body = { running: running.has(m[1]) };
      return;
    }
    if (ctx.method !== 'POST') return next();
    const matchID = m[1];
    let seats: Seat[];
    try {
      seats = JSON.parse(await readBody(ctx.req)).seats;
      if (!Array.isArray(seats) || !seats.length || seats.length > 4) throw new Error('bad seats');
    } catch {
      ctx.status = 400;
      return;
    }
    const { metadata } = await server.db.fetch(matchID, { metadata: true });
    if (!metadata) {
      ctx.status = 404;
      return;
    }
    // Only real seat credentials are accepted, so nobody can start bots for seats they don't hold
    const ok = seats.every((s) => metadata.players?.[s.playerID]?.credentials && metadata.players[s.playerID].credentials === s.credentials);
    if (!ok) {
      ctx.status = 403;
      return;
    }
    if (!running.has(matchID)) {
      const stop = startBots({
        game: Unicornist,
        multiplayer: SocketIO({ server: url }),
        matchID,
        numPlayers: Object.keys(metadata.players).length,
        seats: seats.map((s) => ({ playerID: String(s.playerID), credentials: s.credentials })),
        watchClock: true,
      });
      running.set(matchID, stop);
    }
    ctx.body = { running: true };
  };
}
