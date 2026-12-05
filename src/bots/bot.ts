// Heuristic founder bot. Works from a player view (rivals' hands hidden), so it plays fair.
import type { Ctx } from 'boardgame.io';
import { pips } from '../game/board';
import {
  bankRate,
  canAfford,
  featureEdgeLegal,
  hackTargets,
  legalFundings,
  legalUnicorns,
  longestChain,
  portsOf,
  productionOf,
  publicValuation,
  valuation,
  vertexFree,
} from '../game/rules';
import { COSTS, G, Hand, PMF_MIN, RESOURCES, Resource, emptyHand, handSize, statsOf } from '../game/types';
import { PERSONA_BY_ID, Persona } from './founders';

/**
 * How long a bot keeps a B2B Deal open for a human to answer, in real milliseconds.
 * Bot speed must not divide this: a 4x bot checks more often, but the sheet stays up until this
 * much wall-clock time has passed. The UI countdown uses the same value.
 */
export const MIN_OFFER_OPEN_MS = 5000;
export const HUMAN_OFFER_WINDOW_MS = MIN_OFFER_OPEN_MS;

/**
 * True while a human who has not answered should still see the deal.
 * `botSpeed` is ignored on purpose so a faster bot cannot shrink the window.
 */
export function offerWindowOpen(openedAt: number, now: number, heldMs = 0, botSpeed = 1): boolean {
  void botSpeed;
  if (!Number.isFinite(openedAt) || !Number.isFinite(now)) return false;
  return now - openedAt - Math.max(0, heldMs) < MIN_OFFER_OPEN_MS;
}
/** A human pointing at (or countering) a bot's sheet pauses its clock, but never for more than this in total. */
export const OFFER_HOLD_MAX_MS = 15000;

// Holds live in this module, so they only reach bots running in the same page (solo and hosted bots).
const holds = new Map<number, { since: number | null; total: number }>();
/** The UI calls this while the pointer is over a bot's term sheet, or while a counter to it is open. */
export function setOfferHold(offerId: number, on: boolean, now = Date.now()) {
  let h = holds.get(offerId);
  if (!h) {
    if (!on) return;
    h = { since: null, total: 0 };
    holds.set(offerId, h);
    if (holds.size > 50) holds.delete(holds.keys().next().value as number);
  }
  if (on && h.since == null) h.since = now;
  else if (!on && h.since != null) {
    h.total += now - h.since;
    h.since = null;
  }
}
/** How long a sheet's clock has been paused so far (capped at OFFER_HOLD_MAX_MS). */
export function offerHeldMs(offerId: number, now = Date.now()) {
  const h = holds.get(offerId);
  if (!h) return 0;
  return Math.min(OFFER_HOLD_MAX_MS, h.total + (h.since != null ? now - h.since : 0));
}

export interface BotAction {
  move: string;
  args: any[];
}

export interface BotMemory {
  turnKey: string;
  offersSent: number;
  waitingOffer: number | null;
  waitSteps: number;
  waitStart: number;
  bankTrades: number;
  respondedOffers: Record<number, boolean>;
  countered: Record<number, boolean>;
}

export const newMemory = (): BotMemory => ({
  turnKey: '',
  offersSent: 0,
  waitingOffer: null,
  waitSteps: 0,
  waitStart: 0,
  bankTrades: 0,
  respondedOffers: {},
  countered: {},
});

const DEFAULT_PERSONA = PERSONA_BY_ID['musk'];

/** A trade where the bot pays `pay` to get `get` is no worse than the Open Market and at most 1 card uneven. */
function fairDeal(G: G, pid: string, pay: Hand, get: Hand): boolean {
  const payN = handSize(pay);
  const getN = Math.max(1, handSize(get));
  if (payN > handSize(get) + 1) return false;
  return !RESOURCES.some((r) => pay[r] > 0 && pay[r] >= bankRate(G, pid, r) * getN);
}

function persona(G: G, pid: string): Persona {
  return PERSONA_BY_ID[G.players[pid].persona || ''] || DEFAULT_PERSONA;
}

// ---------- evaluation helpers ----------

function vertexScore(G: G, pid: string, vid: number, per: Persona, setup: boolean): number {
  const v = G.board.vertices[vid];
  const prod = productionOf(G, pid);
  let s = 0;
  const seen = new Set<string>();
  for (const h of v.hexes) {
    const hex = G.board.hexes[h];
    if (hex.sector === 'saturated') continue;
    const p = pips(hex.demand);
    const r = hex.sector;
    // Value scarce resources and ones we don't produce yet
    const scarcity = r === 'code' || r === 'ip' ? 1.15 : 1;
    const lack = prod[r] === 0 ? 1.35 : prod[r] < 4 ? 1.1 : 0.85;
    s += p * per.weights[r] * scarcity * lack * (h === G.hack ? 0.3 : 1);
    if (!seen.has(r)) {
      seen.add(r);
      s += setup ? 1.2 : 0.6;
    }
  }
  for (const port of G.board.ports) {
    if (!port.vertices.includes(vid)) continue;
    if (port.kind === 'any') s += 1.5;
    else s += prod[port.kind] >= 5 ? 3 : 1;
  }
  return s;
}

/** Vertices reachable through own network, not blocked by rivals. */
function networkVertices(G: G, pid: string): Set<number> {
  const out = new Set<number>();
  for (const [v, b] of Object.entries(G.buildings)) if (b.owner === pid) out.add(Number(v));
  for (const [e, o] of Object.entries(G.features)) {
    if (o !== pid) continue;
    for (const v of G.board.edges[Number(e)].v) {
      const b = G.buildings[v];
      if (!b || b.owner === pid) out.add(v);
    }
  }
  return out;
}

/** BFS outward over empty edges; returns best target {edgePath, vertex} up to depth 3. */
function bestExpansion(G: G, pid: string, per: Persona): { firstEdge: number; vertex: number; dist: number; score: number } | null {
  const start = networkVertices(G, pid);
  type Node = { v: number; dist: number; first: number | null };
  const seen = new Map<number, Node>();
  const q: Node[] = [];
  for (const v of start) {
    const n = { v, dist: 0, first: null };
    seen.set(v, n);
    q.push(n);
  }
  let best: { firstEdge: number; vertex: number; dist: number; score: number } | null = null;
  while (q.length) {
    const cur = q.shift()!;
    if (cur.dist >= 3) continue;
    const blockedHere = G.buildings[cur.v] && G.buildings[cur.v].owner !== pid;
    if (blockedHere) continue;
    for (const e of G.board.vertices[cur.v].edges) {
      if (G.features[e] != null) continue;
      const ed = G.board.edges[e];
      const nv = ed.v[0] === cur.v ? ed.v[1] : ed.v[0];
      if (seen.has(nv)) continue;
      const first = cur.first ?? e;
      const node = { v: nv, dist: cur.dist + 1, first };
      seen.set(nv, node);
      q.push(node);
      if (vertexFree(G, nv) && node.dist >= 1) {
        const sc = vertexScore(G, pid, nv, per, false) / (1 + 0.55 * (node.dist - 1));
        if (!best || sc > best.score) best = { firstEdge: first, vertex: nv, dist: node.dist, score: sc };
      }
    }
  }
  if (best && !featureEdgeLegal(G, pid, best.firstEdge)) return null;
  return best;
}

/** An edge that extends our longest chain (for PMF racing). */
function chainExtendingEdge(G0: G, pid: string): number | null {
  const G: G = { ...G0, features: { ...G0.features } };
  const base = longestChain(G, pid);
  let bestE: number | null = null;
  let bestLen = base;
  for (const e of G.board.edges) {
    if (!featureEdgeLegal(G, pid, e.id)) continue;
    G.features[e.id] = pid;
    const l = longestChain(G, pid);
    delete G.features[e.id];
    if (l > bestLen) {
      bestLen = l;
      bestE = e.id;
    }
  }
  return bestE;
}

type Goal = 'unicorn' | 'funding' | 'feature' | 'rd';

function chooseGoal(G: G, pid: string, per: Persona): Goal {
  const p = G.players[pid];
  const hasFunding = legalUnicorns(G, pid).length > 0 && p.piecesLeft.unicorn > 0;
  const spots = legalFundings(G, pid).length > 0 && p.piecesLeft.funding > 0;
  const prod = productionOf(G, pid);
  const score: Record<Goal, number> = { unicorn: -1, funding: -1, feature: -1, rd: -1 };
  if (hasFunding) score.unicorn = 1.0 * per.unicornBias + (prod.cash + prod.ip) / 12 + (p.piecesLeft.funding === 0 ? 1 : 0);
  if (spots) score.funding = 1.25 + (prod.users + prod.talent) / 20;
  if (!spots && p.piecesLeft.funding > 0 && p.piecesLeft.feature > 0) score.feature = 1.1 * per.featureBias;
  if (G.deck.length) score.rd = 0.55 * per.rdBias + (prod.ip + prod.users + prod.cash) / 30;
  // Late game: R&D (patents) and unicorns get more attractive
  const val = valuation(G, pid);
  if (val >= 7) {
    score.rd += 0.3;
    score.unicorn += 0.2;
  }
  let best: Goal = 'rd';
  for (const g of Object.keys(score) as Goal[]) if (score[g] > score[best]) best = g;
  if (score[best] < 0) return 'rd';
  return best;
}

/** How much the bot wants one more of each resource right now. */
function needValues(G: G, pid: string, per: Persona, goal: Goal): Record<Resource, number> {
  const hand = G.players[pid].hand;
  const cost = COSTS[goal];
  const prod = productionOf(G, pid);
  const out = {} as Record<Resource, number>;
  for (const r of RESOURCES) {
    const deficit = Math.max(0, cost[r] - hand[r]);
    const surplus = Math.max(0, hand[r] - cost[r]);
    let v = 1 * per.weights[r];
    v += deficit * 2.2;
    v -= Math.min(surplus, 4) * 0.35;
    v += prod[r] === 0 ? 0.4 : prod[r] < 3 ? 0.2 : 0;
    out[r] = Math.max(0.45, v); // a spare card is still worth about a quarter of a needed one (the bank rate)
  }
  return out;
}

function handValue(h: Hand, vals: Record<Resource, number>) {
  return RESOURCES.reduce((s, r) => s + h[r] * vals[r], 0);
}

function rivals(G: G, pid: string) {
  return G.order.filter((p) => p !== pid);
}

function leader(G: G, pid: string): string | null {
  let best: string | null = null;
  let bv = -1;
  for (const r of rivals(G, pid)) {
    const v = publicValuation(G, r) + (G.players[r].rdCount || 0) * 0.3;
    if (v > bv) {
      bv = v;
      best = r;
    }
  }
  return best;
}

const cardsOf = (G: G, p: string) => G.players[p].handCount ?? handSize(G.players[p].hand);

/** How much this founder wants to hit `rival` with the Hack, by their personality (all public info). */
function targetPull(G: G, pid: string, per: Persona, rival: string, lead: string | null): number {
  switch (per.hackTarget) {
    case 'grudge': {
      const n = statsOf(G, pid).stolenBy[rival] || 0;
      return n ? 1 + Math.min(1, 0.35 * n) : rival === lead ? 1.25 : 1;
    }
    case 'richest':
      return 1 + Math.min(0.8, 0.1 * cardsOf(G, rival)) + (rival === lead ? 0.15 : 0);
    case 'weakest':
      return 1.4 - Math.min(0.6, publicValuation(G, rival) / 12);
    default:
      return rival === lead ? 1.4 : 1;
  }
}

function hexDamage(G: G, pid: string, hexId: number, per: Persona): number {
  const hex = G.board.hexes[hexId];
  if (hex.sector === 'saturated') return -5;
  const p = pips(hex.demand);
  let s = 0;
  const lead = leader(G, pid);
  for (const v of hex.vertices) {
    const b = G.buildings[v];
    if (!b) continue;
    const mult = b.kind === 'unicorn' ? 2 : 1;
    if (b.owner === pid) s -= p * mult * 3;
    else s += p * mult * (1 + publicValuation(G, b.owner) / 6) * targetPull(G, pid, per, b.owner, lead);
  }
  const hasVictim = hex.vertices.some((v) => G.buildings[v] && G.buildings[v].owner !== pid && (G.players[G.buildings[v].owner].handCount ?? handSize(G.players[G.buildings[v].owner].hand)) > 0);
  return s + (hasVictim ? 2 : 0);
}

function chooseDiscard(G: G, pid: string, n: number, per: Persona): Hand {
  const goal = chooseGoal(G, pid, per);
  const vals = needValues(G, pid, per, goal);
  const hand = { ...G.players[pid].hand };
  const out = emptyHand();
  for (let i = 0; i < n; i++) {
    // discard the card whose marginal value is lowest
    let worst: Resource | null = null;
    let wv = Infinity;
    for (const r of RESOURCES) {
      if (hand[r] <= 0) continue;
      const cost = COSTS[goal][r];
      const v = vals[r] - (hand[r] > cost ? 0.8 : 0) - hand[r] * 0.05;
      if (v < wv) {
        wv = v;
        worst = r;
      }
    }
    if (!worst) break;
    hand[worst] -= 1;
    out[worst] += 1;
  }
  return out;
}

function myRDPlayable(G: G, pid: string, type: string) {
  return G.players[pid].rd.some((c) => c.type === type && c.bought < G.turn);
}

// ---------- the brain ----------

export function botStep(G: G, ctx: Ctx, pid: string, mem: BotMemory, rand: () => number = Math.random): BotAction | null {
  if (G.winner || ctx.gameover) return null;
  const per = persona(G, pid);
  const me = G.players[pid];
  const isMine = ctx.currentPlayer === pid;

  // Discards happen for everyone
  if (G.stage === 'discard' && G.discardPending[pid]) {
    return { move: 'discard', args: [chooseDiscard(G, pid, G.discardPending[pid], per)] };
  }

  // Respond to offers when it's someone else's turn
  if (!isMine && G.stage === 'main') {
    for (const o of G.offers) {
      if (o.from === pid || o.to !== 'all' || o.responses[pid] || mem.respondedOffers[o.id]) continue;
      mem.respondedOffers[o.id] = true;
      const goal = chooseGoal(G, pid, per);
      const vals = needValues(G, pid, per, goal);
      const canPay = canAfford(me.hand, o.want);
      const gain = handValue(o.give, vals) - handValue(o.want, vals);
      const threat = publicValuation(G, o.from) >= G.options.target - 2;
      // Never pay more than the Open Market would charge, and never more than 1 extra card.
      if (canPay && !threat && fairDeal(G, pid, o.want, o.give) && gain > 0.15 * (1.75 - per.generosity)) return { move: 'respondOffer', args: [o.id, true] };
      // Maybe counter: offer what they want, ask for something we need more
      if (canPay && !threat && !mem.countered[o.id] && rand() < per.tradeEagerness * (0.3 + 0.4 * per.stubbornness)) {
        mem.countered[o.id] = true;
        const want = emptyHand();
        const best = RESOURCES.filter((r) => o.give[r] > 0).sort((a, b) => vals[b] - vals[a])[0];
        if (best) {
          want[best] = 1;
          const give = emptyHand();
          // give the single card they want that we value least
          const offerR = RESOURCES.filter((r) => o.want[r] > 0 && me.hand[r] > 0).sort((a, b) => vals[a] - vals[b])[0];
          if (offerR && vals[best] > vals[offerR]) {
            give[offerR] = 1;
            return { move: 'counterOffer', args: [o.id, give, want] };
          }
        }
      }
      return { move: 'respondOffer', args: [o.id, false] };
    }
    return null;
  }

  if (!isMine) return null;

  const turnKey = `${G.turn}:${ctx.turn}`;
  if (mem.turnKey !== turnKey) {
    Object.assign(mem, newMemory(), { turnKey });
  }

  switch (G.stage) {
    case 'setupFunding': {
      const cands = G.board.vertices.filter((v) => vertexFree(G, v.id));
      let best = cands[0].id;
      let bs = -Infinity;
      for (const v of cands) {
        const s = vertexScore(G, pid, v.id, per, true) + rand() * 0.6;
        if (s > bs) {
          bs = s;
          best = v.id;
        }
      }
      return { move: 'placeFunding', args: [best] };
    }
    case 'setupFeature': {
      const v = G.setupLastVertex!;
      const edges = G.board.vertices[v].edges.filter((e) => G.features[e] == null);
      let best = edges[0];
      let bs = -Infinity;
      for (const e of edges) {
        const ed = G.board.edges[e];
        const far = ed.v[0] === v ? ed.v[1] : ed.v[0];
        // look one step further for good free intersections
        let s = 0;
        for (const n of G.board.vertices[far].adj) if (n !== v && vertexFree(G, n)) s = Math.max(s, vertexScore(G, pid, n, per, true));
        s += rand() * 0.5;
        if (s > bs) {
          bs = s;
          best = e;
        }
      }
      return { move: 'placeFeature', args: [best] };
    }
    case 'preroll': {
      if (!G.rdPlayedThisTurn && myRDPlayable(G, pid, 'hacker')) {
        const onMe = G.board.hexes[G.hack].vertices.some((v) => G.buildings[v]?.owner === pid);
        if (onMe || rand() < per.hackAggression * 0.35) return { move: 'playRD', args: ['hacker'] };
      }
      return { move: 'roll', args: [] };
    }
    case 'moveHack': {
      const targets = hackTargets(G, pid);
      let best = targets[0];
      let bs = -Infinity;
      for (const t of targets) {
        const s = hexDamage(G, pid, t, per) + rand() * 0.5;
        if (s > bs) {
          bs = s;
          best = t;
        }
      }
      return { move: 'moveHack', args: [best] };
    }
    case 'steal': {
      const lead = leader(G, pid);
      const score = (r: string) => (publicValuation(G, r) + 0.2 * Math.min(cardsOf(G, r), 8)) * targetPull(G, pid, per, r, lead);
      const c = G.stealCandidates.slice().sort((a, b) => score(b) - score(a));
      return { move: 'steal', args: [c[0]] };
    }
    case 'main':
      return mainStep(G, pid, per, mem, rand);
  }
  return null;
}

function mainStep(G: G, pid: string, per: Persona, mem: BotMemory, rand: () => number): BotAction | null {
  const me = G.players[pid];
  const hand = me.hand;

  // Finish waiting on a trade first
  trackOffer(G, pid, mem);
  if (mem.waitingOffer != null) {
    const o = G.offers.find((x) => x.id === mem.waitingOffer);
    if (o) {
      const acc = Object.entries(o.responses).filter(([, r]) => r === 'accept').map(([p]) => p);
      const goal = chooseGoal(G, pid, per);
      const vals = needValues(G, pid, per, goal);
      if (!mem.waitStart) mem.waitStart = o.openedAt || Date.now();
      const openedAt = o.openedAt || mem.waitStart;
      // Real time. Bot speed changes how often we look, not how long the sheet stays open.
      const windowOpen = offerWindowOpen(openedAt, Date.now(), offerHeldMs(o.id));
      const humanAccepted = acc.find((p) => !G.players[p].isBot);
      if (humanAccepted) {
        mem.waitingOffer = null;
        return { move: 'acceptOffer', args: [o.id, humanAccepted] };
      }
      // Any human who has not answered yet keeps the sheet up for the minimum window,
      // even on a later deal this quarter, and even if a bot has already accepted.
      const humansWaiting = G.order.some((p) => p !== pid && !G.players[p].isBot && !o.responses[p]);
      if (humansWaiting && windowOpen) return null;
      if (acc.length) {
        acc.sort((a, b) => publicValuation(G, a) - publicValuation(G, b));
        mem.waitingOffer = null;
        return { move: 'acceptOffer', args: [o.id, acc[0]] };
      }
      const counters = G.offers.filter((x) => x.counterTo === o.id && x.to === pid);
      for (const c of counters) {
        // they give c.give, we give c.want
        const gain = handValue(c.give, vals) - handValue(c.want, vals);
        if (fairDeal(G, pid, c.want, c.give) && gain > per.stubbornness * 0.5 && canAfford(hand, c.want) && publicValuation(G, c.from) < G.options.target - 2) {
          mem.waitingOffer = null;
          return { move: 'acceptOffer', args: [c.id] };
        }
      }
      mem.waitSteps += 1;
      const wantN = handSize(o.want);
      const canAnswer = (p: string) => p !== pid && !o.responses[p] && (G.players[p].handCount ?? handSize(G.players[p].hand)) >= wantN;
      const open = G.order.filter(canAnswer);
      const botsPending = open.some((p) => G.players[p].isBot);
      // Bots answer within a few steps. Humans already held the sheet open above.
      if (!humansWaiting && botsPending && mem.waitSteps < 4) return null;
      mem.waitingOffer = null;
      return { move: 'cancelOffer', args: [o.id] };
    }
    mem.waitingOffer = null;
  }

  // Free Features from a Hackathon
  if (G.freeFeatures > 0) {
    const e = (per.featureBias > 1.3 ? chainExtendingEdge(G, pid) : null) ?? bestExpansion(G, pid, per)?.firstEdge ?? chainExtendingEdge(G, pid);
    const any = e ?? G.board.edges.find((x) => featureEdgeLegal(G, pid, x.id))?.id;
    if (any != null) return { move: 'buildFeature', args: [any] };
  }

  // Play an R&D card if it helps
  if (!G.rdPlayedThisTurn) {
    const playable = me.rd.filter((c) => c.bought < G.turn).map((c) => c.type);
    const goal = chooseGoal(G, pid, per);
    if (playable.includes('hackathon') && me.piecesLeft.feature >= 2 && bestExpansion(G, pid, per)) return { move: 'playRD', args: ['hackathon'] };
    if (playable.includes('grant')) {
      const vals = needValues(G, pid, per, goal);
      const picks = RESOURCES.slice().sort((a, b) => vals[b] - vals[a]);
      const cost = COSTS[goal];
      const res: Resource[] = [];
      for (const r of picks) {
        let d = Math.max(0, cost[r] - hand[r]);
        while (d-- > 0 && res.length < 2) res.push(r);
      }
      while (res.length < 2) res.push(picks[res.length % 2]);
      if (res.every((r) => G.bank[r] > 0)) return { move: 'playRD', args: ['grant', { res }] };
    }
    if (playable.includes('takeover') && rand() < 0.5) {
      const vals = needValues(G, pid, per, goal);
      const r = RESOURCES.slice().sort((a, b) => vals[b] - vals[a])[0];
      return { move: 'playRD', args: ['takeover', { res: r }] };
    }
    if (playable.includes('hacker') && rand() < per.hackAggression * 0.5) return { move: 'playRD', args: ['hacker'] };
    if (playable.includes('demoday') && RESOURCES.some((r) => hand[r] >= 2)) return { move: 'playRD', args: ['demoday'] };
  }

  // Build what we can, best first
  const p = me.piecesLeft;
  if (p.unicorn > 0 && canAfford(hand, COSTS.unicorn)) {
    const spots = legalUnicorns(G, pid);
    if (spots.length) {
      const best = spots.sort((a, b) => vertexScore(G, pid, b, per, false) - vertexScore(G, pid, a, per, false))[0];
      return { move: 'buildUnicorn', args: [best] };
    }
  }
  if (p.funding > 0 && canAfford(hand, COSTS.funding)) {
    const spots = legalFundings(G, pid);
    if (spots.length) {
      const best = spots.sort((a, b) => vertexScore(G, pid, b, per, false) - vertexScore(G, pid, a, per, false))[0];
      return { move: 'buildFunding', args: [best] };
    }
  }
  const goal = chooseGoal(G, pid, per);
  if (p.feature > 0 && canAfford(hand, COSTS.feature)) {
    const needSpot = legalFundings(G, pid).length === 0 && p.funding > 0;
    const myLen = longestChain(G, pid);
    const racing = per.featureBias > 1.2 && myLen >= 3 && G.pmf.holder !== pid;
    const close = myLen >= PMF_MIN - 1 && G.pmf.holder !== pid && (G.pmf.holder == null || myLen + 1 > G.pmf.length);
    if (needSpot || racing || close || (goal === 'feature')) {
      const exp = bestExpansion(G, pid, per);
      const e = (racing || close) ? chainExtendingEdge(G, pid) ?? exp?.firstEdge : exp?.firstEdge ?? chainExtendingEdge(G, pid);
      // Don't spend Code/Talent on a Feature if a Funding is 1 card away and we have spots
      if (e != null) return { move: 'buildFeature', args: [e] };
    }
  }
  if (G.deck.length && canAfford(hand, COSTS.rd) && (goal === 'rd' || handSize(hand) >= 6 || rand() < 0.25 * per.rdBias)) {
    // Keep cards for a Unicorn if that's the plan and we're close
    const uniClose = goal === 'unicorn' && hand.cash >= 1 && hand.ip >= 2;
    if (!uniClose) return { move: 'buyRD', args: [] };
  }

  // Trade toward the goal
  const cost = COSTS[goal];
  const deficit = RESOURCES.filter((r) => hand[r] < cost[r]);
  if (deficit.length) {
    const vals = needValues(G, pid, per, goal);
    const spare = RESOURCES.filter((r) => hand[r] > cost[r]).sort((a, b) => hand[b] - cost[b] - (hand[a] - cost[a]));
    // Open Market / Accelerators
    if (mem.bankTrades < 3) {
      for (const r of spare) {
        const rate = bankRate(G, pid, r);
        if (hand[r] - cost[r] >= rate) {
          const need = deficit.sort((a, b) => vals[b] - vals[a])[0];
          if (G.bank[need] > 0) {
            mem.bankTrades += 1;
            return { move: 'bankTrade', args: [r, need] };
          }
        }
      }
    }
    // B2B term sheet
    const missingCount = RESOURCES.reduce((s, r) => s + Math.max(0, cost[r] - hand[r]), 0);
    if (spare.length && missingCount <= 2 && mem.offersSent < 2 && rand() < per.tradeEagerness + 0.15) {
      const need = deficit.sort((a, b) => vals[b] - vals[a])[0];
      const give = emptyHand();
      give[spare[0]] = 1;
      // sweeten second offer
      if (mem.offersSent === 1 && spare.length > 1) give[spare[1]] = 1;
      else if (mem.offersSent === 1 && hand[spare[0]] - cost[spare[0]] >= 2) give[spare[0]] = 2;
      const want = emptyHand();
      want[need] = 1;
      // Hagglers open by asking for two cards (their second-biggest need too) for one
      if (mem.offersSent === 0 && missingCount >= 2 && rand() < per.haggle) {
        const other = deficit.find((r) => r !== need);
        if (other) want[other] += 1;
        else if (cost[need] - hand[need] >= 2) want[need] += 1;
      }
      mem.offersSent += 1;
      mem.waitingOffer = -1; // filled in when we see it
      return { move: 'offerTrade', args: [give, want] };
    }
  }
  return { move: 'endTurn', args: [] };
}

/** After making an offer the runner calls this so the bot knows which offer to watch. */
export function trackOffer(G: G, pid: string, mem: BotMemory) {
  if (mem.waitingOffer === -1) {
    const mine = G.offers.filter((o) => o.from === pid && o.to === 'all');
    mem.waitingOffer = mine.length ? mine[mine.length - 1].id : null;
    mem.waitSteps = 0;
    mem.waitStart = 0;
  }
}

export { portsOf };
