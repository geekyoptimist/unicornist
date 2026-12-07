import { describe, expect, it } from 'vitest';
import { Client } from 'boardgame.io/client';
import { INVALID_MOVE } from 'boardgame.io/core';
import type { Ctx } from 'boardgame.io';
import { Unicornist, withSetup } from './game';
import { featureEdgeLegal, updateBoardControl, updatePMF, valuation, vertexFree } from './rules';
import { emptyHand, resourceQty, type G, type Hand } from './types';
import { botStep, newMemory, offerWindowOpen, MIN_OFFER_OPEN_MS } from '../bots/bot';
import { getSpeed, setSpeed } from '../ui/prefs';

function table() {
  const seats = [
    { name: 'You', isBot: false, persona: null },
    { name: 'Jeff Bezos', isBot: true, persona: 'bezos' },
    { name: 'Mark Zuckerberg', isBot: true, persona: 'zuckerberg' },
  ];
  const client = Client({ game: withSetup({ seats, options: { target: 10 } }, 'qa-playtest'), numPlayers: 3 });
  client.start();
  const st = client.getState();
  if (!st) throw new Error('no state');
  return { G: structuredClone(st.G) as G, ctx: st.ctx };
}

function call(name: string, G: G, ctx: Ctx, pid: string, args: unknown[] = [], random?: { D6: () => number; Number: () => number }) {
  const spec = (Unicornist.moves as any)[name];
  const fn = typeof spec === 'function' ? spec : spec.move;
  let n = 0;
  const rnd = random || { D6: () => (++n === 1 ? 3 : 4), Number: () => 0.2 };
  return fn({ G, ctx: { ...ctx, currentPlayer: pid }, playerID: pid, random: rnd, events: { endTurn() {} } }, ...args);
}

function fill(h: Hand, n: number): Hand {
  const out = emptyHand();
  const keys = Object.keys(out) as (keyof Hand)[];
  let left = n;
  for (const r of keys) {
    const take = Math.min(4, left);
    out[r] = take;
    left -= take;
    if (!left) break;
  }
  return out;
}

describe('bot speed', () => {
  it('defaults to 2x and remembers the last choice', () => {
    const mem = new Map<string, string>();
    Object.defineProperty(globalThis, 'localStorage', {
      value: {
        getItem: (k: string) => (mem.has(k) ? mem.get(k)! : null),
        setItem: (k: string, v: string) => void mem.set(k, v),
        removeItem: (k: string) => void mem.delete(k),
      },
      configurable: true,
    });
    expect(getSpeed()).toBe(2);
    setSpeed(4);
    expect(getSpeed()).toBe(4);
    setSpeed(1);
    expect(getSpeed()).toBe(1);
  });
});

describe('resource counts', () => {
  it('uses the singular for one User and the plural otherwise', () => {
    expect(resourceQty(1, 'users')).toBe('1 User');
    expect(resourceQty(2, 'users')).toBe('2 Users');
    expect(resourceQty(1, 'code')).toBe('1 Code');
    expect(resourceQty(4, 'talent')).toBe('4 Talent');
  });
});

describe('B2B Deal open window', () => {
  it('stays open for 5 real seconds no matter the bot speed', () => {
    const opened = 10_000;
    expect(MIN_OFFER_OPEN_MS).toBeGreaterThanOrEqual(5000);
    expect(offerWindowOpen(opened, opened + 4999, 0, 4)).toBe(true);
    expect(offerWindowOpen(opened, opened + 5000, 0, 4)).toBe(false);
    expect(offerWindowOpen(opened, opened + 1000, 0, 1)).toBe(true);
    // Pointing at the sheet pauses the clock, still in real time.
    expect(offerWindowOpen(opened, opened + 7000, 2500, 4)).toBe(true);
  });

  it('does not withdraw a human-facing deal before the window ends', () => {
    const { G, ctx } = table();
    G.stage = 'main';
    G.turn = 2;
    const openedAt = Date.now() - 1000;
    G.offers = [{ id: 7, from: '1', to: 'all', give: { ...emptyHand(), code: 1 }, want: { ...emptyHand(), talent: 1 }, responses: {}, openedAt }];
    const mem = newMemory();
    mem.turnKey = `${G.turn}:${ctx.turn}`;
    mem.waitingOffer = 7;
    mem.waitStart = openedAt;
    expect(botStep(G, { ...ctx, currentPlayer: '1' }, '1', mem, () => 0)).toBeNull();

    G.offers[0].openedAt = Date.now() - MIN_OFFER_OPEN_MS - 50;
    const late = botStep(G, { ...ctx, currentPlayer: '1' }, '1', mem, () => 0);
    expect(late).toEqual({ move: 'cancelOffer', args: [7] });
  });
});

describe('rolling a 7', () => {
  it('makes anyone over 7 cards discard half, rounded down, then moves the Hack', () => {
    const { G, ctx } = table();
    G.stage = 'preroll';
    G.turn = 3;
    G.players['0'].hand = fill(emptyHand(), 8);
    G.players['1'].hand = fill(emptyHand(), 3);
    G.players['2'].hand = fill(emptyHand(), 9);
    expect(call('roll', G, ctx, '0')).not.toBe(INVALID_MOVE);
    expect(G.dice).toEqual([3, 4]);
    expect(G.stage).toBe('discard');
    expect(G.discardPending['0']).toBe(4);
    expect(G.discardPending['1']).toBeUndefined();
    expect(G.discardPending['2']).toBe(4);

    const burn = emptyHand();
    burn.cash = 4;
    expect(call('discard', G, ctx, '0', [burn])).not.toBe(INVALID_MOVE);
    expect(G.discardPending['0']).toBeUndefined();
    expect(G.stage).toBe('discard');
    expect(call('discard', G, ctx, '2', [burn])).not.toBe(INVALID_MOVE);
    expect(G.stage).toBe('moveHack');
    expect(G.log.some((l) => l.text.includes('Burn Rate'))).toBe(true);
  });
});

describe('R&D cards', () => {
  it('cannot be played on the turn they were bought, and a Patent is never played', () => {
    const { G, ctx } = table();
    G.stage = 'main';
    G.turn = 4;
    G.rdPlayedThisTurn = false;
    G.players['0'].rd = [{ type: 'hacker', bought: 4 }];
    expect(call('playRD', G, ctx, '0', ['hacker'])).toBe(INVALID_MOVE);
    expect(G.players['0'].rd).toHaveLength(1);

    G.players['0'].rd = [{ type: 'hacker', bought: 3 }];
    expect(call('playRD', G, ctx, '0', ['hacker'])).not.toBe(INVALID_MOVE);
    expect(G.rdPlayedThisTurn).toBe(true);
    expect(G.players['0'].hackersPlayed).toBe(1);

    G.players['0'].rd = [{ type: 'demoday', bought: 2 }];
    expect(call('playRD', G, ctx, '0', ['demoday'])).toBe(INVALID_MOVE);

    G.rdPlayedThisTurn = false;
    G.stage = 'main';
    G.players['0'].rd = [{ type: 'patent', bought: 1 }];
    expect(call('playRD', G, ctx, '0', ['patent'])).toBe(INVALID_MOVE);
    expect(G.players['0'].rd.map((c) => c.type)).toEqual(['patent']);
  });
});

describe('PMF and Board Control', () => {
  it('awards PMF to the unique longest Feature chain of 5 or more', () => {
    const { G } = table();
    const path = featurePath(G, 5);
    for (const e of path) G.features[e] = '0';
    const first = updatePMF(G);
    expect(first.holder).toBe('0');
    expect(G.pmf.length).toBeGreaterThanOrEqual(5);
    expect(valuation(G, '0')).toBe(publicValuationSafe(G, '0'));
    const before = valuation(G, '0', false);
    expect(before).toBeGreaterThanOrEqual(2);

    const longer = featurePath(G, 6, new Set(path));
    for (const e of path) delete G.features[e];
    for (const e of longer) G.features[e] = '1';
    for (const e of path) G.features[e] = '0';
    const next = updatePMF(G);
    expect(next.changed).toBe(true);
    expect(next.holder).toBe('1');
    expect(G.pmf.length).toBeGreaterThanOrEqual(6);
    expect(valuation(G, '1', false) - countBuildings(G, '1')).toBe(2);
  });

  it('awards Board Control at 3 Hackers and only moves it to a strictly larger count', () => {
    const { G } = table();
    G.players['0'].hackersPlayed = 2;
    expect(updateBoardControl(G).holder).toBeNull();
    G.players['0'].hackersPlayed = 3;
    expect(updateBoardControl(G).holder).toBe('0');
    G.players['1'].hackersPlayed = 3;
    expect(updateBoardControl(G).holder).toBe('0');
    G.players['1'].hackersPlayed = 4;
    expect(updateBoardControl(G).holder).toBe('1');
    expect(valuation(G, '1', false) - countBuildings(G, '1')).toBe(2);
  });
});

function countBuildings(G: G, pid: string) {
  let v = 0;
  for (const b of Object.values(G.buildings)) if (b.owner === pid) v += b.kind === 'unicorn' ? 2 : 1;
  return v;
}

function publicValuationSafe(G: G, pid: string) {
  return valuation(G, pid, false);
}

/** A simple path of `n` connected edges, skipping any already used. */
function featurePath(G: G, n: number, skip: Set<number> = new Set()): number[] {
  const edges = G.board.edges;
  const path: number[] = [];
  const used = new Set<number>(skip);
  const dfs = (v: number): boolean => {
    if (path.length >= n) return true;
    for (const e of G.board.vertices[v].edges) {
      if (used.has(e)) continue;
      used.add(e);
      path.push(e);
      const [a, b] = edges[e].v;
      if (dfs(a === v ? b : a)) return true;
      path.pop();
      used.delete(e);
    }
    return false;
  };
  for (const v of G.board.vertices) {
    path.length = 0;
    if (dfs(v.id)) return path.slice();
  }
  throw new Error(`no feature path of ${n}`);
}

describe('B2B Deal answers the player never made', () => {
  function answer(G: G, ctx: Ctx, pid: string, args: unknown[]) {
    const spec = (Unicornist.moves as any).respondOffer;
    return spec.move({ G, ctx, playerID: pid, random: { D6: () => 1, Number: () => 0.2 }, events: { endTurn() {} } }, ...args);
  }

  function offer(G: G) {
    G.stage = 'main';
    G.log = [];
    G.offers = [{ id: 3, from: '1', to: 'all', give: { ...emptyHand(), code: 1 }, want: { ...emptyHand(), talent: 2 }, responses: {}, openedAt: Date.now() }];
  }

  it('logs a pass, not a decline, when the sheet was hidden because the player cannot pay', () => {
    const { G, ctx } = table();
    offer(G);
    expect(answer(G, { ...ctx, currentPlayer: '1' }, '0', [3, false, 'cantpay'])).not.toBe(INVALID_MOVE);
    expect(G.log.map((l) => l.text)).toEqual(['You pass on the B2B Deal. Not enough of the cards they asked for.']);
    expect(G.offers[0].responses['0']).toBe('decline');
  });

  it('logs a pass when a second sheet from the same founder is set aside', () => {
    const { G, ctx } = table();
    offer(G);
    expect(answer(G, { ...ctx, currentPlayer: '1' }, '0', [3, false, 'extra'])).not.toBe(INVALID_MOVE);
    expect(G.log[0].text).toBe('You pass on another B2B Deal from Jeff Bezos this quarter.');
  });

  it('still says decline when the player presses Decline', () => {
    const { G, ctx } = table();
    offer(G);
    expect(answer(G, { ...ctx, currentPlayer: '1' }, '0', [3, false])).not.toBe(INVALID_MOVE);
    expect(G.log[0].text).toBe('You decline the B2B Deal.');
  });
});

describe('playtest log lines', () => {
  it('records the Feature placed in the seed round', () => {
    const { G, ctx } = table();
    const vid = G.board.vertices.find((v) => vertexFree(G, v.id))!.id;
    G.stage = 'setupFunding';
    G.setupIndex = 0;
    G.log = [];
    call('placeFunding', G, ctx, '0', [vid]);
    const eid = G.board.vertices[vid].edges.find((e) => featureEdgeLegal(G, '0', e, vid))!;
    call('placeFeature', G, ctx, '0', [eid]);
    expect(G.log.some((l) => l.text === 'You ship a Feature.')).toBe(true);
  });

  it('says the Hack is why a roll paid nobody, in that same line', () => {
    const { G, ctx } = table();
    const hex = G.board.hexes.find((h) => h.demand && h.sector !== 'saturated')!;
    const vid = hex.vertices[0];
    G.buildings = { [vid]: { owner: '0', kind: 'funding' } };
    G.hack = hex.id;
    G.stage = 'preroll';
    G.log = [];
    const a = Math.max(1, Math.min(6, hex.demand! - 1));
    const b = hex.demand! - a;
    let i = 0;
    const dice = [a, b];
    call('roll', G, ctx, '0', [], { D6: () => dice[i++], Number: () => 0.2 });
    const roll = G.log.find((l) => l.text.includes('roll'));
    expect(roll?.text).toContain('nobody collects');
    expect(roll?.text).toContain(`Hack blocks the ${hex.demand}`);
    expect(G.log.filter((l) => l.text.includes('Hack blocks'))).toHaveLength(1);
  });
});
