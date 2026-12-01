// Drives bot seats in the browser: one boardgame.io client per bot, acting at a human-readable pace.
import { Client } from 'boardgame.io/client';
import type { Game } from 'boardgame.io';
import { BotMemory, botStep, newMemory } from './bot';
import type { G } from '../game/types';

export interface BotSeat {
  playerID: string;
  credentials?: string;
}

export interface RunnerOptions {
  game: Game<any>;
  multiplayer: any;
  matchID?: string;
  numPlayers: number;
  seats: BotSeat[];
  speed?: () => number; // multiplier, 1 = normal
  watchClock?: boolean; // online: time out idle humans when the shared turn clock runs out
}

// Solo: bots hold still while the welcome card is open, so you see the Seed Round from the first pick.
let paused = false;
export function setBotsPaused(p: boolean) {
  paused = p;
}

export function startBots(opts: RunnerOptions) {
  const stops: (() => void)[] = [];
  opts.seats.forEach((seat, seatIndex) => {
    const client = Client({
      game: opts.game,
      multiplayer: opts.multiplayer,
      matchID: opts.matchID,
      playerID: seat.playerID,
      credentials: seat.credentials,
      numPlayers: opts.numPlayers,
      debug: false,
    });
    client.start();
    const mem: BotMemory = newMemory();
    let timer: ReturnType<typeof setTimeout> | null = null;
    let lastStateID = -1;
    let failures = 0;
    let stopped = false;
    let inflight: { id: number; at: number } | null = null;

    const schedule = (ms: number) => {
      if (timer || stopped) return;
      const sp = opts.speed ? opts.speed() : 1;
      timer = setTimeout(act, ms / Math.max(0.25, sp));
    };

    const act = () => {
      timer = null;
      if (stopped) return;
      if (paused) {
        schedule(500);
        return;
      }
      const st = client.getState();
      if (!st || !st.G || st.ctx.gameover) return;
      const g = st.G as G;
      if (g.stage === 'lobby') return;
      // Don't act on a state our last move hasn't reached yet
      if (inflight && st._stateID === inflight.id && Date.now() - inflight.at < 2500) {
        schedule(400);
        return;
      }
      inflight = null;
      const pid = seat.playerID;
      let a = null;
      try {
        a = botStep(g, st.ctx, pid, mem);
      } catch (e) {
        console.warn('bot error', e);
      }
      if (!a) {
        // Waiting on trade responses: check back soon
        if (st.ctx.currentPlayer === pid && g.stage === 'main') schedule(1400);
        return;
      }
      const before = st._stateID;
      inflight = { id: before, at: Date.now() };
      (client.moves as any)[a.move]?.(...a.args);
      setTimeout(() => {
        const now = client.getState();
        if (!now || stopped) return;
        if (now._stateID === before) {
          failures++;
          if (failures > 2 && now.ctx.currentPlayer === pid && (now.G as G).stage === 'main') {
            (client.moves as any).endTurn();
            failures = 0;
          }
          schedule(900);
        } else failures = 0;
      }, 700);
    };

    const unsub = client.subscribe((st) => {
      if (!st || !st.G) return;
      if (st._stateID === lastStateID) return;
      lastStateID = st._stateID;
      const g = st.G as G;
      if (st.ctx.gameover || g.stage === 'lobby') return;
      const pid = seat.playerID;
      const mine = st.ctx.currentPlayer === pid;
      const needsDiscard = g.stage === 'discard' && g.discardPending[pid];
      const offerForMe = !mine && g.stage === 'main' && g.offers.some((o) => o.from !== pid && o.to === 'all' && !o.responses[pid]);
      if (needsDiscard) schedule(900 + Math.random() * 600);
      else if (offerForMe) schedule(900 + Math.random() * 900);
      else if (mine) {
        const base = g.stage === 'setupFunding' || g.stage === 'setupFeature' ? 900 : g.stage === 'preroll' ? 1000 : 1100;
        schedule(base + Math.random() * 500);
      }
    });

    // Safety net in case an update was missed
    const iv = setInterval(() => {
      const st = client.getState();
      if (!st || !st.G || st.ctx.gameover) return;
      const g = st.G as G;
      const pid = seat.playerID;
      if (st.ctx.currentPlayer === pid || (g.stage === 'discard' && g.discardPending[pid])) schedule(200);
    }, 3000);

    // One bot per room watches the shared turn clock, so an idle or absent human can't freeze the table
    let clockAsked = 0;
    const clock =
      opts.watchClock && seatIndex === 0
        ? setInterval(() => {
            const st = client.getState();
            const g = st?.G as G | undefined;
            if (!st || !g || st.ctx.gameover || !g.deadline || Date.now() < g.deadline + 2500 || Date.now() - clockAsked < 3000) return;
            clockAsked = Date.now();
            (client.moves as any).timeout?.();
          }, 1000)
        : null;

    stops.push(() => {
      stopped = true;
      if (timer) clearTimeout(timer);
      clearInterval(iv);
      if (clock) clearInterval(clock);
      unsub();
      client.stop();
    });
  });
  return () => stops.forEach((s) => s());
}
