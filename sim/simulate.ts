// Headless simulator: bots play full games against each other to check rules, balance and pace.
// Run: npx tsx sim/simulate.ts [games] [players]
import { Client } from 'boardgame.io/client';
import { Unicornist, withSetup } from '../src/game/game';
import { botStep, newMemory, BotMemory } from '../src/bots/bot';
import { PERSONAS } from '../src/bots/founders';
import { valuation } from '../src/game/rules';
import type { G } from '../src/game/types';

const games = Number(process.argv[2] || 200);
const nPlayers = Number(process.argv[3] || 4);

interface Result {
  winner: string | null;
  persona: string | null;
  rounds: number;
  actions: number;
  trades: number;
  steals: number;
  maxIdle: number;
  vals: number[];
  error?: string;
}

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const appear: Record<string, number> = {};

function runGame(i: number): Result {
  // Rotate who sits together: consecutive founders, then strided lineups, so every pairing comes up.
  const N = PERSONAS.length;
  const strides = [1, 3, 5, 7].filter((s) => gcd(s, N) === 1);
  const stride = strides[Math.floor(i / N) % strides.length] || 1;
  const personas = Array.from({ length: nPlayers }, (_, k) => PERSONAS[(i + k * stride) % N]);
  const seats = personas.map((p) => ({ name: p.name, isBot: true, persona: p.id }));
  for (const p of personas) appear[p.id] = (appear[p.id] || 0) + 1;
  const game = withSetup({ seats } as any, `sim-${i}`);
  const client = Client({ game, numPlayers: nPlayers });
  client.start();
  const mems: Record<string, BotMemory> = {};
  for (let k = 0; k < nPlayers; k++) mems[String(k)] = newMemory();
  const rand = seeded(i * 7919 + 1);
  let actions = 0;
  let lastBuildRound: Record<string, number> = {};
  let maxIdle = 0;
  let stuck = 0;
  const builtCount: Record<string, number> = {};

  while (actions < 6000) {
    const st = client.getState()!;
    const g = st.G as G;
    const ctx = st.ctx;
    if (ctx.gameover) break;
    const order = [...Object.keys(g.players).filter((p) => p !== ctx.currentPlayer), ctx.currentPlayer];
    let acted = false;
    for (const pid of order) {
      client.updatePlayerID(pid);
      const view = client.getState()!.G as G;
      const act = botStep(view, ctx, pid, mems[pid], rand);
      if (!act) continue;
      client.updatePlayerID(pid);
      const before = client.getState()!._stateID;
      (client.moves as any)[act.move](...act.args);
      const after = client.getState()!._stateID;
      actions++;
      if (after === before) {
        stuck++;
        if (process.env.DEBUG && act.move === 'discard') console.log('fail', pid, ctx.currentPlayer, JSON.stringify(act.args), JSON.stringify(g.players[pid].hand), g.discardPending, ctx.activePlayers);
        if (stuck > 50) {
          return { winner: null, persona: null, rounds: g.turn, actions, trades: 0, steals: 0, maxIdle, vals: [], error: `stuck on ${act.move} ${JSON.stringify(act.args)} stage=${g.stage} pid=${pid}` };
        }
        // illegal move: let the bot end its turn instead
        if (pid === ctx.currentPlayer && g.stage === 'main') (client.moves as any).endTurn();
      } else stuck = 0;
      acted = true;
      break;
    }
    if (!acted) {
      // Nobody acted (bot waiting on offer). Nudge the current bot again.
      stuck++;
      if (stuck > 60) return { winner: null, persona: null, rounds: g.turn, actions, trades: 0, steals: 0, maxIdle, vals: [], error: `nobody acts, stage=${g.stage}` };
    }
    // idle tracking
    const g2 = client.getState()!.G as G;
    for (const pid of Object.keys(g2.players)) {
      const b = g2.stats[pid]?.built ?? 0;
      if (builtCount[pid] !== b) {
        builtCount[pid] = b;
        lastBuildRound[pid] = g2.turn;
      }
      maxIdle = Math.max(maxIdle, g2.turn - (lastBuildRound[pid] ?? 1));
    }
  }
  const st = client.getState()!;
  const g = st.G as G;
  const trades = Object.values(g.stats).reduce((s, x) => s + x.trades, 0) / 2;
  const steals = Object.values(g.stats).reduce((s, x) => s + x.hacked, 0);
  return {
    winner: g.winner,
    persona: g.winner ? g.players[g.winner].persona : null,
    rounds: g.turn,
    actions,
    trades,
    steals,
    maxIdle,
    vals: Object.keys(g.players).map((p) => valuation(g, p)),
    error: g.winner ? undefined : 'no winner within action cap',
  };
}

const results: Result[] = [];
const t0 = Date.now();
for (let i = 0; i < games; i++) {
  try {
    results.push(runGame(i));
  } catch (e: any) {
    results.push({ winner: null, persona: null, rounds: 0, actions: 0, trades: 0, steals: 0, maxIdle: 0, vals: [], error: String(e?.stack || e) });
  }
}
const ok = results.filter((r) => !r.error);
const errs = results.filter((r) => r.error);
const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const wins: Record<string, number> = {};
for (const r of ok) wins[r.persona!] = (wins[r.persona!] || 0) + 1;
console.log(`games ${games}, players ${nPlayers}, ok ${ok.length}, errors ${errs.length}, ${((Date.now() - t0) / 1000).toFixed(1)}s`);
console.log(`rounds avg ${avg(ok.map((r) => r.rounds)).toFixed(1)}, min ${Math.min(...ok.map((r) => r.rounds))}, max ${Math.max(...ok.map((r) => r.rounds))}`);
console.log(`actions avg ${avg(ok.map((r) => r.actions)).toFixed(0)}, B2B trades/game ${avg(ok.map((r) => r.trades)).toFixed(1)}, steals/game ${avg(ok.map((r) => r.steals)).toFixed(1)}`);
console.log(`max rounds without building (worst player) avg ${avg(ok.map((r) => r.maxIdle)).toFixed(1)}, max ${Math.max(...ok.map((r) => r.maxIdle))}`);
console.log('wins by persona (wins / games played = win rate; fair share is ' + ((100 / nPlayers).toFixed(0)) + '%)');
for (const p of PERSONAS) console.log(`  ${p.id.padEnd(13)} ${p.name.padEnd(17)} ${String(wins[p.id] || 0).padStart(3)} / ${String(appear[p.id] || 0).padStart(3)} = ${(((wins[p.id] || 0) / Math.max(1, appear[p.id] || 0)) * 100).toFixed(0)}%  (${(((wins[p.id] || 0) / Math.max(1, ok.length)) * 100).toFixed(1)}% of all wins)`);
const sorted = ok.map((r) => r.vals.slice().sort((a, b) => b - a));
console.log(`avg final valuations (sorted) ${[0, 1, 2, 3].slice(0, nPlayers).map((k) => avg(sorted.map((v) => v[k])).toFixed(1)).join(' / ')}`);
const errKinds: Record<string, number> = {};
for (const e of errs) errKinds[e.error!.split('\n')[0]] = (errKinds[e.error!.split('\n')[0]] || 0) + 1;
if (errs.length) console.log('errors', errKinds, '\nfirst:', errs[0].error);
