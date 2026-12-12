import { ActivePlayers, INVALID_MOVE } from 'boardgame.io/core';
import type { Ctx, Game } from 'boardgame.io';
import { generateBoard, shuffle } from './board';
import { botStep, newMemory } from '../bots/bot';
import {
  bankRate,
  canAfford,
  featureEdgeLegal,
  hackTargets,
  legalFundings,
  legalFeatures,
  pivotLegal,
  legalUnicorns,
  longestChain,
  pay,
  publicValuation,
  stealCandidates,
  updateBoardControl,
  updatePMF,
  valuation,
  vertexFree,
} from './rules';
import {
  COSTS,
  FxEvent,
  G,
  GameOptions,
  Hand,
  LogEntry,
  PIECES,
  PlayerState,
  RDType,
  RD_LABEL,
  RESOURCES,
  SECTOR_LABEL,
  Offer,
  RESOURCE_LABEL,
  Resource,
  emptyHand,
  handSize,
  resourceQty,
  newStats,
  PlayerStats,
} from './types';

export const GAME_NAME = 'unicornist';

export interface SeatConfig {
  name: string;
  isBot: boolean;
  persona: string | null;
}

export interface SetupData {
  seats?: SeatConfig[]; // when present the game skips the lobby
  options?: Partial<GameOptions>;
}

const DEFAULT_OPTIONS: GameOptions = { balancedDice: false, friendlyHack: false, target: 10 };

const RD_DECK: RDType[] = [
  ...Array(13).fill('hacker'),
  ...Array(5).fill('patent'),
  'grant',
  'grant',
  'hackathon',
  'hackathon',
  'takeover',
  'pivot',
  'demoday',
];

type MoveCtx = {
  G: G;
  ctx: Ctx;
  playerID: string;
  events: any;
  random: any;
};

// ---------- helpers ----------

function log(G: G, pid: string | null, text: string, kind: LogEntry['kind'] = 'info') {
  G.logN += 1;
  G.log.push({ n: G.logN, pid, text, kind });
  // Chat can't push game history out: keep the last 120 game entries and the last 30 chat lines.
  if (G.log.length > 120) {
    const chats = G.log.filter((e) => e.kind === 'chat');
    const game = G.log.filter((e) => e.kind !== 'chat');
    const keep = new Set([...game.slice(-120), ...chats.slice(-30)]);
    G.log = G.log.filter((e) => keep.has(e));
  }
}

function fx(G: G, e: Omit<FxEvent, 'seq'>) {
  G.fxSeq += 1;
  G.fx.push({ ...e, seq: G.fxSeq });
  if (G.fx.length > 40) G.fx.splice(0, G.fx.length - 40);
}

const nameOf = (G: G, pid: string) => G.players[pid]?.name ?? `Player ${Number(pid) + 1}`;
/** Log text only: a seat named "You" (the solo default) reads "You ship", not "You ships". */
const isYou = (G: G, pid: string) => nameOf(G, pid) === 'You';
/** "<name> <verb>", with the verb agreeing with "You". */
const says = (G: G, pid: string, s3: string, base: string) => `${nameOf(G, pid)} ${isYou(G, pid) ? base : s3}`;
const vb = (G: G, pid: string, s3: string, base: string) => (isYou(G, pid) ? base : s3);
const possessive = (G: G, pid: string) => (isYou(G, pid) ? 'your' : `${nameOf(G, pid)}'s`);

function handText(h: Hand) {
  return RESOURCES.filter((r) => h[r] > 0)
    .map((r) => resourceQty(h[r], r))
    .join(', ');
}

/** Move the cards and write the closed-deal line. False when someone can no longer pay. */
function closeDeal(G: G, o: Offer, giver: string, taker: string, actor: string): boolean {
  const gh = G.players[giver]?.hand;
  const th = G.players[taker]?.hand;
  if (!gh || !th || !canAfford(gh, o.give) || !canAfford(th, o.want)) return false;
  for (const r of RESOURCES) {
    gh[r] += o.want[r] - o.give[r];
    th[r] += o.give[r] - o.want[r];
  }
  st(G, giver).trades += 1;
  st(G, taker).trades += 1;
  log(G, actor, `B2B Deal: ${says(G, giver, 'gives', 'give')} ${handText(o.give)} to ${nameOf(G, taker)} for ${handText(o.want)}.`, 'trade');
  fx(G, { type: 'trade', pid: actor, data: { a: giver, b: taker } });
  clearOffers(G);
  return true;
}

/** Stats counters for a player, filling in any an older saved game lacks. Bookkeeping only. */
function st(G: G, pid: string): Required<PlayerStats> {
  const s = (G.stats[pid] = G.stats[pid] || newStats()) as PlayerStats;
  const d = newStats();
  for (const k of Object.keys(d) as (keyof PlayerStats)[]) if (s[k] == null) (s as any)[k] = d[k];
  return s as Required<PlayerStats>;
}

function makePlayer(seat: SeatConfig, color: number): PlayerState {
  return {
    name: seat.name,
    isBot: seat.isBot,
    persona: seat.persona,
    color,
    hand: emptyHand(),
    rd: [],
    rdCount: 0,
    hackersPlayed: 0,
    piecesLeft: { ...PIECES },
  };
}

function beginSetup(G: G, seats: SeatConfig[], random: any) {
  const ids = seats.map((_, i) => String(i));
  ids.forEach((pid, i) => {
    G.players[pid] = makePlayer(seats[i], i);
    G.stats[pid] = newStats();
  });
  G.order = shuffle(ids, () => random.Number());
  G.setupQueue = [...G.order, ...G.order.slice().reverse()];
  G.setupIndex = 0;
  G.stage = 'setupFunding';
  log(G, null, `Seed Round: ${G.order.map((p) => nameOf(G, p)).join(', ')}. Place a Funding and a Feature.`);
}

/** End-of-quarter standings for the share card (who was alone in last place, who led). Bookkeeping only. */
function recordQuarter(G: G) {
  const vals = G.order.map((p) => [p, publicValuation(G, p)] as const);
  const lo = Math.min(...vals.map(([, v]) => v));
  const hi = Math.max(...vals.map(([, v]) => v));
  const last = vals.filter(([, v]) => v === lo);
  const first = vals.filter(([, v]) => v === hi);
  if (last.length === 1 && lo < hi) st(G, last[0][0]).lastAt = G.turn;
  if (first.length === 1 && lo < hi) st(G, first[0][0]).ledQuarters += 1;
}

const isCurrent = (ctx: Ctx, pid: string) => ctx.currentPlayer === pid;

function checkWin(G: G, pid: string) {
  if (G.winner) return;
  if (valuation(G, pid, true) >= G.options.target) {
    G.winner = pid;
    G.stage = 'over';
    log(G, pid, `${says(G, pid, 'IPOs', 'IPO')} at a $${valuation(G, pid) / 10}B valuation!`, 'win');
    fx(G, { type: 'ipo', pid });
  }
}

function afterChainChange(G: G) {
  const prev = G.pmf.holder;
  const res = updatePMF(G);
  if (res.changed) {
    if (res.holder) {
      log(G, res.holder, `${says(G, res.holder, 'hits', 'hit')} PMF with a ${G.pmf.length}-Feature chain (+$200M).`, 'build');
      fx(G, { type: 'bonus', pid: res.holder, data: { bonus: 'pmf', prev } });
    } else log(G, null, 'PMF goes back to the middle.');
  }
}

/** Pays Revenue for a roll and returns the summary for the roll's log line. */
function produce(G: G, roll: number, notes: [string, LogEntry['kind']][]): string {
  const demand: Record<Resource, Record<string, number>> = {
    cash: {},
    code: {},
    talent: {},
    users: {},
    ip: {},
  };
  const hexHits: { hex: number; pid: string; res: Resource; n: number }[] = [];
  for (const hex of G.board.hexes) {
    if (hex.demand !== roll || hex.sector === 'saturated' || hex.id === G.hack) continue;
    for (const v of hex.vertices) {
      const b = G.buildings[v];
      if (!b) continue;
      const n = b.kind === 'unicorn' ? 2 : 1;
      demand[hex.sector][b.owner] = (demand[hex.sector][b.owner] || 0) + n;
      hexHits.push({ hex: hex.id, pid: b.owner, res: hex.sector, n });
    }
  }
  const gains: Record<string, Hand> = {};
  for (const r of RESOURCES) {
    const total = Object.values(demand[r]).reduce((s, n) => s + n, 0);
    if (total === 0) continue;
    const owners = Object.keys(demand[r]);
    if (total > G.bank[r] && owners.length > 1) {
      notes.push([`The Open Market is out of ${RESOURCE_LABEL[r]}, so nobody gets any.`, 'info']);
      continue;
    }
    for (const pid of owners) {
      const n = Math.min(demand[r][pid], G.bank[r]);
      G.bank[r] -= n;
      G.players[pid].hand[r] += n;
      gains[pid] = gains[pid] || emptyHand();
      gains[pid][r] += n;
    }
  }
  for (const [pid, h] of Object.entries(gains)) {
    const s = st(G, pid);
    const n = handSize(h);
    s.income += n;
    s.bestHaul = Math.max(s.bestHaul, n);
  }
  const blocked = G.board.hexes.find((h) => h.id === G.hack && h.demand === roll);
  const blockedLine = blocked ? `The Hack blocks the ${roll} on the ${SECTOR_LABEL[blocked.sector]} tile.` : '';
  // Someone was still paid: keep the block as its own line. Nobody was paid because of the Hack: say so in the roll line.
  if (blocked && Object.keys(gains).length) notes.push([blockedLine, 'hack']);
  fx(G, { type: 'revenue', data: { roll, hits: hexHits.filter((h) => gains[h.pid]), gains } });
  const pids = G.order.filter((p) => gains[p]);
  if (!pids.length && blocked) return `nobody collects. ${blockedLine}`;
  return pids.length ? pids.map((p) => `${nameOf(G, p)} +${handText(gains[p])}`).join(' · ') : 'nobody collects';
}

// ---------- online turn clock ----------
// Rooms with friends share one clock, stamped by the server. When it runs out, anyone's client (or a server bot)
// may call `timeout`, which rolls, discards or places for the idle player and ends their quarter.
const AFK_SECONDS = 20;
function armClock(G: G, pid: string | null) {
  const t = G.options.turnSeconds;
  if (!t) return;
  const missed = pid ? G.players[pid]?.missed || 0 : 0;
  G.deadline = Date.now() + (missed >= 2 ? Math.min(t, AFK_SECONDS) : t) * 1000;
}
/** Make sure at least `secs` are left (a 7 mid-quarter shouldn't leave the discarders 2 seconds). */
function extendClock(G: G, secs: number) {
  if (!G.options.turnSeconds) return;
  G.deadline = Math.max(G.deadline || 0, Date.now() + secs * 1000);
}

function startHackMove(G: G, returnStage: G['stage']) {
  G.hackReturnStage = returnStage;
  G.stage = 'moveHack';
  extendClock(G, 20);
}

function enterDiscardOrHack(G: G) {
  G.discardPending = {};
  for (const pid of G.order) {
    const n = handSize(G.players[pid].hand);
    if (n > 7) G.discardPending[pid] = Math.floor(n / 2);
  }
  if (Object.keys(G.discardPending).length) {
    G.stage = 'discard';
    extendClock(G, 30);
    fx(G, { type: 'burn', data: { ...G.discardPending } });
  } else startHackMove(G, 'main');
}

function doSteal(G: G, pid: string, victim: string, random: any) {
  const vh = G.players[victim].hand;
  const pool: Resource[] = [];
  for (const r of RESOURCES) for (let i = 0; i < vh[r]; i++) pool.push(r);
  if (!pool.length) return;
  const r = pool[Math.floor(random.Number() * pool.length)];
  vh[r] -= 1;
  G.players[pid].hand[r] += 1;
  const vs = st(G, victim);
  vs.hacked += 1;
  vs.stolenBy[pid] = (vs.stolenBy[pid] || 0) + 1;
  st(G, pid).steals += 1;
  log(G, pid, `${says(G, pid, 'breaches', 'breach')} ${nameOf(G, victim)} and ${vb(G, pid, 'steals', 'steal')} a card.`, 'hack');
  fx(G, { type: 'steal', pid, data: { victim, res: r } });
}

function clearOffers(G: G) {
  G.offers = [];
}

function validHand(h: any): h is Hand {
  if (!h || typeof h !== 'object') return false;
  return RESOURCES.every((r) => Number.isInteger(h[r] ?? 0) && (h[r] ?? 0) >= 0);
}

function normHand(h: any): Hand {
  const out = emptyHand();
  for (const r of RESOURCES) out[r] = Math.max(0, Math.floor(Number(h?.[r] ?? 0)));
  return out;
}

function nextInOrder(G: G, pid: string) {
  const i = G.order.indexOf(pid);
  return G.order[(i + 1) % G.order.length];
}

function rollDice(G: G, random: any): [number, number] {
  if (G.options.balancedDice) {
    if (G.diceDeck.length < 6) {
      const deck: number[] = [];
      for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) deck.push(a * 10 + b);
      G.diceDeck = shuffle(deck, () => random.Number());
    }
    const d = G.diceDeck.pop()!;
    return [Math.floor(d / 10), d % 10];
  }
  return [random.D6(), random.D6()];
}

// ---------- the game ----------

export const Unicornist: Game<G, any, SetupData> = {
  name: GAME_NAME,
  minPlayers: 3,
  maxPlayers: 4,
  disableUndo: true,

  setup: ({ ctx, random }, setupData) => {
    const options = { ...DEFAULT_OPTIONS, ...(setupData?.options || {}) };
    const G: G = {
      board: generateBoard(() => random.Number()),
      stage: 'lobby',
      players: {},
      order: [],
      setupQueue: [],
      setupIndex: 0,
      setupLastVertex: null,
      buildings: {},
      features: {},
      hack: 0,
      bank: { cash: 19, code: 19, talent: 19, users: 19, ip: 19 },
      deck: shuffle(RD_DECK, () => random.Number()),
      diceDeck: [],
      dice: null,
      turn: 0,
      rdPlayedThisTurn: false,
      freeFeatures: 0,
      demoDay: false,
      discardPending: {},
      stealCandidates: [],
      hackReturnStage: 'main',
      pmf: { holder: null, length: 0 },
      boardControl: { holder: null, count: 0 },
      offers: [],
      nextOfferId: 1,
      log: [],
      logN: 0,
      fx: [],
      fxSeq: 0,
      winner: null,
      options,
      startedAt: null,
      endedAt: null,
      stats: {},
    };
    G.hack = G.board.hexes.find((h) => h.sector === 'saturated')!.id;
    // Placeholder seats so the lobby can show something.
    for (let i = 0; i < ctx.numPlayers; i++) {
      G.players[String(i)] = makePlayer({ name: `Seat ${i + 1}`, isBot: false, persona: null }, i);
      G.stats[String(i)] = newStats();
    }
    if (setupData?.seats && setupData.seats.length === ctx.numPlayers) {
      beginSetup(G, setupData.seats, random);
    }
    return G;
  },

  turn: {
    activePlayers: ActivePlayers.ALL,
    order: {
      first: ({ G, ctx }) => {
        if (G.stage === 'lobby' || !G.setupQueue.length) return 0;
        return ctx.playOrder.indexOf(G.setupQueue[0]);
      },
      next: ({ G, ctx }) => {
        let pid: string;
        if (G.stage === 'setupFunding' || G.stage === 'setupFeature') pid = G.setupQueue[G.setupIndex];
        else if (G.stage === 'lobby') pid = ctx.currentPlayer;
        else pid = nextInOrder(G, ctx.currentPlayer);
        return ctx.playOrder.indexOf(pid);
      },
    },
  },

  moves: {
    /** Online lobby: the host fills seats (humans keep their names, empty seats become bots) and starts. */
    startGame: {
      move: ({ G, ctx, playerID, events, random }: MoveCtx, seats: SeatConfig[], startedAt?: number) => {
        if (G.stage !== 'lobby' || playerID !== '0') return INVALID_MOVE;
        if (!Array.isArray(seats) || seats.length !== ctx.numPlayers) return INVALID_MOVE;
        beginSetup(
          G,
          seats.map((s) => ({ name: String(s.name).slice(0, 24), isBot: !!s.isBot, persona: s.persona ?? null })),
          random,
        );
        G.startedAt = startedAt ?? null;
        armClock(G, G.setupQueue[0]);
        events.endTurn({ next: G.setupQueue[0] });
      },
      client: false,
    },

    markStart: ({ G }: MoveCtx, t: number) => {
      if (G.startedAt == null) G.startedAt = t;
    },

    placeFunding: ({ G, ctx, playerID }: MoveCtx, vid: number) => {
      if (G.stage !== 'setupFunding' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      if (!G.board.vertices[vid] || !vertexFree(G, vid)) return INVALID_MOVE;
      const p = G.players[playerID];
      G.buildings[vid] = { owner: playerID, kind: 'funding' };
      p.piecesLeft.funding -= 1;
      G.setupLastVertex = vid;
      G.stage = 'setupFeature';
      const second = G.setupIndex >= G.order.length;
      if (second) {
        const got = emptyHand();
        for (const h of G.board.vertices[vid].hexes) {
          const s = G.board.hexes[h].sector;
          if (s === 'saturated') continue;
          got[s] += 1;
          p.hand[s] += 1;
          G.bank[s] -= 1;
        }
        log(G, playerID, `${says(G, playerID, 'closes', 'close')} a second Funding round and ${vb(G, playerID, 'collects', 'collect')} ${handText(got) || 'nothing'}.`, 'build');
        fx(G, { type: 'revenue', data: { roll: 0, hits: G.board.vertices[vid].hexes.filter((h) => G.board.hexes[h].sector !== 'saturated').map((h) => ({ hex: h, pid: playerID, res: G.board.hexes[h].sector, n: 1 })), gains: { [playerID]: got } } });
      } else log(G, playerID, `${says(G, playerID, 'closes', 'close')} a Funding round.`, 'build');
      fx(G, { type: 'build', pid: playerID, data: { kind: 'funding', vertex: vid } });
    },

    placeFeature: ({ G, ctx, playerID, events }: MoveCtx, eid: number) => {
      if (G.stage !== 'setupFeature' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      if (!G.board.edges[eid] || !featureEdgeLegal(G, playerID, eid, G.setupLastVertex)) return INVALID_MOVE;
      G.features[eid] = playerID;
      G.players[playerID].piecesLeft.feature -= 1;
      log(G, playerID, `${says(G, playerID, 'ships', 'ship')} a Feature.`, 'build');
      fx(G, { type: 'build', pid: playerID, data: { kind: 'feature', edge: eid } });
      G.setupIndex += 1;
      G.setupLastVertex = null;
      if (G.setupIndex >= G.setupQueue.length) {
        G.stage = 'preroll';
        G.turn = 1;
        log(G, null, 'The Seed Round is done. First Quarter begins.');
        armClock(G, G.order[0]);
        events.endTurn({ next: G.order[0] });
      } else {
        G.stage = 'setupFunding';
        armClock(G, G.setupQueue[G.setupIndex]);
        events.endTurn({ next: G.setupQueue[G.setupIndex] });
      }
    },

    roll: {
      move: ({ G, ctx, playerID, random }: MoveCtx) => {
        if (G.stage !== 'preroll' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
        checkWin(G, playerID); // a bonus can arrive on a rival's turn; you IPO at the start of your own
        if (G.winner) return;
        const d = rollDice(G, random);
        G.dice = d;
        const total = d[0] + d[1];
        st(G, playerID).rolls[total] += 1;
        fx(G, { type: 'roll', pid: playerID, data: { dice: d, total } });
        if (total === 7) {
          log(G, playerID, `🎲 ${says(G, playerID, 'rolls', 'roll')} 7: Burn Rate and the Hack.`, 'roll');
          enterDiscardOrHack(G);
        } else {
          const notes: [string, LogEntry['kind']][] = [];
          const summary = produce(G, total, notes);
          // One grouped line per roll, then any Hack or bank notes it caused
          log(G, playerID, `🎲 ${says(G, playerID, 'rolls', 'roll')} ${total} → ${summary}`, 'roll');
          notes.forEach(([t, k]) => log(G, null, t, k));
          G.stage = 'main';
        }
      },
      client: false,
    },

    discard: {
      // Sent by players who are not on turn, often at the same moment: apply it even if the state moved on.
      ignoreStaleStateID: true,
      move: ({ G, playerID }: MoveCtx, cards: Hand) => {
        if (G.stage !== 'discard') return INVALID_MOVE;
        const need = G.discardPending[playerID];
        if (!need || !validHand(cards)) return INVALID_MOVE;
        const c = normHand(cards);
        if (handSize(c) !== need || !canAfford(G.players[playerID].hand, c)) return INVALID_MOVE;
        pay(G.players[playerID].hand, c, G.bank);
        st(G, playerID).burned += need;
        delete G.discardPending[playerID];
        log(G, playerID, `Burn Rate: ${says(G, playerID, 'burns', 'burn')} ${need} cards (${handText(c)}).`, 'hack');
        if (!Object.keys(G.discardPending).length) startHackMove(G, 'main');
      },
    },

    moveHack: {
      move: ({ G, ctx, playerID, random }: MoveCtx, hexId: number) => {
        if (G.stage !== 'moveHack' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
        if (!hackTargets(G, playerID).includes(hexId)) return INVALID_MOVE;
        G.hack = hexId;
        fx(G, { type: 'hack', pid: playerID, data: { hex: hexId } });
        const hex = G.board.hexes[hexId];
        log(G, playerID, `${says(G, playerID, 'sends', 'send')} the Hack to ${hex.demand ? `the ${hex.demand} on the ${SECTOR_LABEL[hex.sector]} tile` : 'the Empty tile'}.`, 'hack');
        const cands = stealCandidates(G, playerID, hexId);
        if (cands.length === 0) {
          G.stage = G.hackReturnStage;
        } else if (cands.length === 1) {
          doSteal(G, playerID, cands[0], random);
          G.stage = G.hackReturnStage;
        } else {
          G.stealCandidates = cands;
          G.stage = 'steal';
        }
      },
      client: false,
    },

    steal: {
      move: ({ G, ctx, playerID, random }: MoveCtx, victim: string) => {
        if (G.stage !== 'steal' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
        if (!G.stealCandidates.includes(victim)) return INVALID_MOVE;
        doSteal(G, playerID, victim, random);
        G.stealCandidates = [];
        G.stage = G.hackReturnStage;
      },
      client: false,
    },

    buildFeature: ({ G, ctx, playerID }: MoveCtx, eid: number) => {
      if (!(G.stage === 'main' || (G.stage === 'preroll' && G.freeFeatures > 0)) || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      const p = G.players[playerID];
      if (p.piecesLeft.feature <= 0) return INVALID_MOVE;
      if (!G.board.edges[eid] || !featureEdgeLegal(G, playerID, eid)) return INVALID_MOVE;
      if (G.freeFeatures > 0) G.freeFeatures -= 1;
      else {
        if (!canAfford(p.hand, COSTS.feature)) return INVALID_MOVE;
        pay(p.hand, COSTS.feature, G.bank);
      }
      G.features[eid] = playerID;
      p.piecesLeft.feature -= 1;
      const fs = st(G, playerID);
      fs.built += 1;
      fs.longestChain = Math.max(fs.longestChain, longestChain(G, playerID));
      log(G, playerID, `${says(G, playerID, 'ships', 'ship')} a Feature.`, 'build');
      fx(G, { type: 'build', pid: playerID, data: { kind: 'feature', edge: eid } });
      // A Hackathon's second free Feature is dropped if there's nowhere left to put it (classic rule)
      if (G.freeFeatures > 0 && (p.piecesLeft.feature <= 0 || !legalFeatures(G, playerID).length)) G.freeFeatures = 0;
      afterChainChange(G);
      checkWin(G, playerID);
    },

    buildFunding: ({ G, ctx, playerID }: MoveCtx, vid: number) => {
      if (G.stage !== 'main' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      const p = G.players[playerID];
      if (p.piecesLeft.funding <= 0 || !canAfford(p.hand, COSTS.funding)) return INVALID_MOVE;
      if (!legalFundings(G, playerID).includes(vid)) return INVALID_MOVE;
      pay(p.hand, COSTS.funding, G.bank);
      G.buildings[vid] = { owner: playerID, kind: 'funding' };
      p.piecesLeft.funding -= 1;
      st(G, playerID).built += 1;
      log(G, playerID, `${says(G, playerID, 'closes', 'close')} a Funding round (+$100M).`, 'build');
      fx(G, { type: 'build', pid: playerID, data: { kind: 'funding', vertex: vid } });
      afterChainChange(G); // a new building can cut a rival's chain
      checkWin(G, playerID);
    },

    buildUnicorn: ({ G, ctx, playerID }: MoveCtx, vid: number) => {
      if (G.stage !== 'main' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      const p = G.players[playerID];
      if (p.piecesLeft.unicorn <= 0 || !canAfford(p.hand, COSTS.unicorn)) return INVALID_MOVE;
      if (!legalUnicorns(G, playerID).includes(vid)) return INVALID_MOVE;
      pay(p.hand, COSTS.unicorn, G.bank);
      G.buildings[vid] = { owner: playerID, kind: 'unicorn' };
      p.piecesLeft.unicorn -= 1;
      p.piecesLeft.funding += 1;
      st(G, playerID).built += 1;
      log(G, playerID, `${says(G, playerID, 'upgrades', 'upgrade')} to a Unicorn ($200M total, +$100M).`, 'build');
      fx(G, { type: 'build', pid: playerID, data: { kind: 'unicorn', vertex: vid } });
      checkWin(G, playerID);
    },

    buyRD: {
      // Reads the hidden deck, so it must run on the server only.
      move: ({ G, ctx, playerID }: MoveCtx) => {
      if (G.stage !== 'main' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      const p = G.players[playerID];
      if (!G.deck.length || !canAfford(p.hand, COSTS.rd)) return INVALID_MOVE;
      pay(p.hand, COSTS.rd, G.bank);
      const card = G.deck.pop()!;
      p.rd.push({ type: card, bought: G.turn });
      p.rdCount = p.rd.length;
      st(G, playerID).rdBought += 1;
      log(G, playerID, `${says(G, playerID, 'funds', 'fund')} an R&D project.`, 'rd');
      fx(G, { type: 'rd', pid: playerID, data: { bought: true } });
      checkWin(G, playerID);
      },
      client: false,
    },

    playRD: {
      move: ({ G, ctx, playerID }: MoveCtx, type: RDType, args?: any) => {
        if (!isCurrent(ctx, playerID) || G.rdPlayedThisTurn) return INVALID_MOVE;
        if (G.stage !== 'main' && G.stage !== 'preroll') return INVALID_MOVE;
        const p = G.players[playerID];
        const idx = p.rd.findIndex((c) => c.type === type && c.bought < G.turn);
        if (idx < 0 || type === 'patent') return INVALID_MOVE;

        if (type === 'grant') {
          const picks: Resource[] = Array.isArray(args?.res) ? args.res : [];
          if (picks.length !== 2 || !picks.every((r) => RESOURCES.includes(r))) return INVALID_MOVE;
          const need = emptyHand();
          picks.forEach((r) => (need[r] += 1));
          if (!canAfford(G.bank, need)) return INVALID_MOVE;
          pay(G.bank, need);
          for (const r of RESOURCES) p.hand[r] += need[r];
          log(G, playerID, `${says(G, playerID, 'lands', 'land')} a Grant: ${handText(need)}.`, 'rd');
        } else if (type === 'takeover') {
          const r: Resource = args?.res;
          if (!RESOURCES.includes(r)) return INVALID_MOVE;
          let total = 0;
          const from: string[] = [];
          for (const o of G.order) {
            if (o === playerID) continue;
            const n = G.players[o].hand[r];
            total += n;
            if (n) from.push(`${nameOf(G, o)} ${n}`);
            G.players[o].hand[r] = 0;
          }
          p.hand[r] += total;
          st(G, playerID).takeover = Math.max(st(G, playerID).takeover, total);
          log(G, playerID, `${says(G, playerID, 'launches', 'launch')} a Hostile Takeover and ${vb(G, playerID, 'takes', 'take')} ${resourceQty(total, r)}${from.length ? ` (${from.join(', ')})` : ''}.`, 'rd');
        } else if (type === 'hackathon') {
          const remaining = p.piecesLeft.feature;
          if (remaining < 1 || legalFeatures(G, playerID).length < 1) return INVALID_MOVE;
          G.freeFeatures = Math.min(2, remaining);
          log(G, playerID, `${says(G, playerID, 'runs', 'run')} a Hackathon: ${G.freeFeatures} free Feature${G.freeFeatures === 1 ? '' : 's'}.`, 'rd');
        } else if (type === 'demoday') {
          G.demoDay = true;
          log(G, playerID, `${says(G, playerID, 'nails', 'nail')} Demo Day: Open Market trades are 2 for 1 this quarter.`, 'rd');
        } else if (type === 'pivot') {
          const a = Number(args?.a);
          const b = Number(args?.b);
          const ha = G.board.hexes[a];
          const hb = G.board.hexes[b];
          if (!ha || !hb || a === b || ha.demand == null || hb.demand == null) return INVALID_MOVE;
          if (!pivotLegal(G, playerID, a, b)) return INVALID_MOVE;
          const t = ha.demand;
          ha.demand = hb.demand;
          hb.demand = t;
          log(G, playerID, `${says(G, playerID, 'pivots', 'pivot')}: ${vb(G, playerID, 'swaps', 'swap')} the ${hb.demand} and ${ha.demand}.`, 'rd');
        } else if (type === 'hacker') {
          p.hackersPlayed += 1;
          log(G, playerID, `${says(G, playerID, 'plays', 'play')} a Hacker.`, 'rd');
          const bcPrev = G.boardControl.holder;
          const bc = updateBoardControl(G);
          if (bc.changed && bc.holder) {
            log(G, bc.holder, `${says(G, bc.holder, 'takes', 'take')} Board Control (+$200M).`, 'rd');
            fx(G, { type: 'bonus', pid: bc.holder, data: { bonus: 'board', prev: bcPrev } });
          }
          startHackMove(G, G.stage);
        }
        p.rd.splice(idx, 1);
        p.rdCount = p.rd.length;
        G.rdPlayedThisTurn = true;
        fx(G, { type: 'rd', pid: playerID, data: { played: type } });
        checkWin(G, playerID);
      },
      client: false,
    },

    bankTrade: ({ G, ctx, playerID }: MoveCtx, give: Resource, get: Resource) => {
      if (G.stage !== 'main' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      if (!RESOURCES.includes(give) || !RESOURCES.includes(get) || give === get) return INVALID_MOVE;
      const p = G.players[playerID];
      const rate = bankRate(G, playerID, give);
      if (p.hand[give] < rate || G.bank[get] < 1) return INVALID_MOVE;
      p.hand[give] -= rate;
      G.bank[give] += rate;
      p.hand[get] += 1;
      G.bank[get] -= 1;
      st(G, playerID).bankTrades += 1;
      log(G, playerID, `${says(G, playerID, 'trades', 'trade')} ${resourceQty(rate, give)} on the Open Market for ${resourceQty(1, get)}.`, 'trade');
      fx(G, { type: 'trade', pid: playerID, data: { bank: true } });
    },

    /** The active player sends a term sheet to everyone. */
    offerTrade: ({ G, ctx, playerID }: MoveCtx, give: Hand, want: Hand) => {
      if (G.stage !== 'main' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      const g = normHand(give);
      const w = normHand(want);
      if (handSize(g) < 1 || handSize(w) < 1 || !canAfford(G.players[playerID].hand, g)) return INVALID_MOVE;
      if (RESOURCES.some((r) => g[r] > 0 && w[r] > 0)) return INVALID_MOVE;
      if (G.offers.filter((o) => o.from === playerID).length >= 3) G.offers.shift();
      const id = G.nextOfferId++;
      G.offers.push({ id, from: playerID, to: 'all', give: g, want: w, responses: {}, openedAt: Date.now() });
    },

    respondOffer: {
      // Sent by players who are not on turn, often at the same moment: apply it even if the state moved on.
      ignoreStaleStateID: true,
      move: ({ G, ctx, playerID }: MoveCtx, offerId: number, accept: boolean, auto?: 'cantpay' | 'extra') => {
        const o = G.offers.find((x) => x.id === offerId);
        // A response can land a beat after the deal closed or endTurn cleared it. That is a no-op,
        // not an illegal move: erroring here filled the console with invalid-move noise every game.
        if (!o) return;
        if (o.from === playerID || isCurrent(ctx, playerID)) return INVALID_MOVE;
        if (accept && !canAfford(G.players[playerID].hand, o.want)) {
          log(G, playerID, `B2B Deal failed: ${says(G, playerID, "can't", "can't")} pay ${handText(o.want)}.`, 'trade');
          return INVALID_MOVE;
        }
        o.responses[playerID] = accept ? 'accept' : 'decline';
        if (!accept) {
          // The client turns down sheets it never showed (can't pay, or a second sheet from the same
          // bot this quarter). That is not the player pressing Decline, so the log must not say they did.
          if (auto === 'cantpay') log(G, playerID, `${says(G, playerID, 'passes', 'pass')} on the B2B Deal. Not enough of the cards they asked for.`, 'trade');
          else if (auto === 'extra') log(G, playerID, `${says(G, playerID, 'passes', 'pass')} on another B2B Deal from ${nameOf(G, o.from)} this quarter.`, 'trade');
          else log(G, playerID, `${says(G, playerID, 'declines', 'decline')} the B2B Deal.`, 'trade');
          return;
        }
        log(G, playerID, `${says(G, playerID, 'accepts', 'accept')} the B2B Deal.`, 'trade');
        // A human Accept closes immediately. Leaving it for the bot's next tick dropped the deal
        // when that tick was stale or the sheet had already been withdrawn, with no log and no cards moved.
        if (!G.players[playerID].isBot && o.from === ctx.currentPlayer) {
          if (!closeDeal(G, o, o.from, playerID, playerID)) log(G, playerID, `B2B Deal failed: the cards were no longer there.`, 'trade');
        }
      },
    },

    /** A rival answers with their own terms. */
    counterOffer: {
      // Sent by players who are not on turn, often at the same moment: apply it even if the state moved on.
      ignoreStaleStateID: true,
      move: ({ G, ctx, playerID }: MoveCtx, offerId: number, give: Hand, want: Hand) => {
        if (G.stage !== 'main' || isCurrent(ctx, playerID)) return INVALID_MOVE;
        const base = G.offers.find((x) => x.id === offerId);
        if (!base) return INVALID_MOVE;
        const g = normHand(give);
        const w = normHand(want);
        if (handSize(g) < 1 || handSize(w) < 1 || !canAfford(G.players[playerID].hand, g)) return INVALID_MOVE;
        if (RESOURCES.some((r) => g[r] > 0 && w[r] > 0)) return INVALID_MOVE;
        G.offers = G.offers.filter((x) => !(x.from === playerID && x.counterTo === offerId));
        base.responses[playerID] = 'decline';
        const id = G.nextOfferId++;
        G.offers.push({ id, from: playerID, to: ctx.currentPlayer, give: g, want: w, responses: {}, counterTo: offerId, openedAt: Date.now() });
        log(G, playerID, `${says(G, playerID, 'counters', 'counter')}: ${handText(g)} for ${handText(w)}.`, 'trade');
      },
    },

    /** The active player closes a deal: with an accepter of their own offer, or by accepting a counter. */
    // Runs on the server only: the client can't see the partner's hand, so its check would always fail.
    // ignoreStaleStateID: a human Accept lands in the same moment and must not throw this close away.
    acceptOffer: {
      ignoreStaleStateID: true,
      move: ({ G, ctx, playerID }: MoveCtx, offerId: number, withPid?: string) => {
        if (G.stage !== 'main' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
        const o = G.offers.find((x) => x.id === offerId);
        if (!o) return INVALID_MOVE;
        let giver: string, taker: string; // giver gives o.give to taker, taker gives o.want to giver
        if (o.from === playerID) {
          if (!withPid || o.responses[withPid] !== 'accept') return INVALID_MOVE;
          giver = playerID;
          taker = withPid;
        } else if (o.to === playerID) {
          giver = o.from;
          taker = playerID;
        } else return INVALID_MOVE;
        if (!closeDeal(G, o, giver, taker, playerID)) {
          log(G, playerID, `B2B Deal failed: someone could no longer pay.`, 'trade');
          return INVALID_MOVE;
        }
      },
      client: false,
    },

    /** The sender withdraws a term sheet, or the active player turns down a counter-offer made to them. */
    cancelOffer: {
      // Sent by players who are not on turn, often at the same moment: apply it even if the state moved on.
      ignoreStaleStateID: true,
      move: ({ G, playerID }: MoveCtx, offerId: number) => {
        const o = G.offers.find((x) => x.id === offerId);
        if (!o || (o.from !== playerID && o.to !== playerID)) return INVALID_MOVE;
        G.offers = G.offers.filter((x) => x.id !== offerId && x.counterTo !== offerId);
        if (o.to === playerID) log(G, playerID, `${says(G, playerID, 'declines', 'decline')} ${possessive(G, o.from)} counter.`, 'trade');
        else log(G, playerID, `${says(G, playerID, 'withdraws', 'withdraw')} the B2B Deal.`, 'trade');
      },
    },

    endTurn: ({ G, ctx, playerID, events }: MoveCtx) => {
      if (G.stage !== 'main' || !isCurrent(ctx, playerID)) return INVALID_MOVE;
      G.players[playerID].missed = 0;
      checkWin(G, playerID);
      if (G.winner) return;
      G.stage = 'preroll';
      G.dice = null;
      G.rdPlayedThisTurn = false;
      G.freeFeatures = 0;
      G.demoDay = false;
      clearOffers(G);
      const next = nextInOrder(G, playerID);
      if (G.order.indexOf(next) === 0) {
        recordQuarter(G);
        G.turn += 1;
      }
      armClock(G, next);
      events.endTurn({ next });
    },

    /** Online: the shared turn clock ran out. Any seat may call it; the server checks the clock. */
    timeout: {
      ignoreStaleStateID: true,
      client: false,
      move: (mc: MoveCtx) => {
        const { G, ctx, random } = mc;
        // A poll can land after the clock was already settled, or after the turn moved on and the
        // deadline it read is stale. That is nothing to do, not an illegal move: rejecting it filled
        // the server log with "invalid move: timeout" for the whole of a normal game.
        if (!G.deadline || !G.options.turnSeconds || G.stage === 'lobby' || G.winner || Date.now() < G.deadline) return;
        const call = (pid: string, name: string, ...args: any[]) => {
          const m = (Unicornist.moves as any)[name];
          return (typeof m === 'function' ? m : m.move)({ ...mc, playerID: pid }, ...args);
        };
        if (G.stage === 'discard') {
          // Idle discarders burn at random, as on other online tables
          for (const [pid, need] of Object.entries(G.discardPending)) {
            const pool: Resource[] = [];
            for (const r of RESOURCES) for (let i = 0; i < G.players[pid].hand[r]; i++) pool.push(r);
            const c = emptyHand();
            for (const r of shuffle(pool, () => random.Number()).slice(0, need)) c[r] += 1;
            call(pid, 'discard', c);
          }
          return;
        }
        const cur = ctx.currentPlayer;
        const p = G.players[cur];
        p.missed = (p.missed || 0) + 1;
        log(G, cur, `⏱ ${nameOf(G, cur)} ran out of time.`, 'info');
        for (let i = 0; i < 8 && !G.winner; i++) {
          const stage = G.stage as G['stage'];
          if (stage === 'preroll') call(cur, 'roll');
          else if (stage === 'main') {
            clearOffers(G);
            const missed = p.missed;
            call(cur, 'endTurn');
            p.missed = missed; // endTurn by the player resets it; a timeout doesn't
            return;
          } else if (stage === 'discard' || stage === 'over') return; // the discarders get their own clock
          else {
            const a = botStep(G, ctx, cur, newMemory());
            if (!a) return;
            call(cur, a.move, ...a.args);
            if (stage === 'setupFeature') return; // that ended the placement turn
          }
        }
      },
    },

    chat: {
      // Sent by players who are not on turn, often at the same moment: apply it even if the state moved on.
      ignoreStaleStateID: true,
      move: ({ G, playerID }: MoveCtx, text: string) => {
        const t = String(text || '').trim().slice(0, 140);
        if (!t) return INVALID_MOVE;
        log(G, playerID, `${nameOf(G, playerID)}: ${t}`, 'chat');
      },
    },
  },

  endIf: ({ G }) => (G.winner ? { winner: G.winner } : undefined),

  playerView: ({ G, playerID }) => {
    const players: Record<string, PlayerState> = {};
    for (const [pid, p] of Object.entries(G.players)) {
      const handCount = handSize(p.hand);
      if (pid === playerID || G.winner) players[pid] = { ...p, handCount };
      else players[pid] = { ...p, handCount, hand: emptyHand(), rd: p.rd.map(() => ({ type: 'hidden' as any, bought: 0 })) };
    }
    // Only the thief and the victim learn which card a steal took.
    const fx = G.fx.map((e) =>
      e.type === 'steal' && !G.winner && playerID !== e.pid && playerID !== e.data?.victim ? { ...e, data: { victim: e.data?.victim } } : e,
    );
    return { ...G, players, fx, deck: G.deck.map(() => 'hidden' as any), diceDeck: [] };
  },
};

export { publicValuation };

/** Local games (solo and the simulator) can't pass setupData through the client, so bake it in. */
export function withSetup(data: SetupData, seed?: string): Game<G, any, SetupData> {
  return { ...Unicornist, ...(seed ? { seed } : {}), setup: (c, d) => Unicornist.setup!(c, d ?? data) };
}
