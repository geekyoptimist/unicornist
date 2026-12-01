import { pips } from './board';
import {
  BOARD_CONTROL_MIN,
  COSTS,
  G,
  Hand,
  PMF_MIN,
  PortKind,
  RESOURCES,
  Resource,
  handSize,
} from './types';

export const canAfford = (hand: Hand, cost: Hand) => RESOURCES.every((r) => hand[r] >= cost[r]);

export const pay = (hand: Hand, cost: Hand, bank?: Hand) => {
  for (const r of RESOURCES) {
    hand[r] -= cost[r];
    if (bank) bank[r] += cost[r];
  }
};

export const missing = (hand: Hand, cost: Hand) => {
  let n = 0;
  for (const r of RESOURCES) n += Math.max(0, cost[r] - hand[r]);
  return n;
};

/** Valuation in points. Patents count only when `withHidden` (owner's own view / end of game). */
export function valuation(G: G, pid: string, withHidden = true): number {
  let v = 0;
  for (const b of Object.values(G.buildings)) {
    if (b.owner === pid) v += b.kind === 'unicorn' ? 2 : 1;
  }
  if (G.pmf.holder === pid) v += 2;
  if (G.boardControl.holder === pid) v += 2;
  if (withHidden) {
    const p = G.players[pid];
    // In a player view rivals' rd lists are replaced with placeholders, so this is only exact for self.
    v += p.rd.filter((c) => c.type === 'patent').length;
  }
  return v;
}

export function publicValuation(G: G, pid: string) {
  return valuation(G, pid, false);
}

// ---------- Placement legality ----------

export function vertexFree(G: G, vid: number) {
  if (G.buildings[vid]) return false;
  // Non-compete: no building on any neighbouring intersection.
  return G.board.vertices[vid].adj.every((a) => !G.buildings[a]);
}

export function vertexTouchesOwnFeature(G: G, pid: string, vid: number) {
  return G.board.vertices[vid].edges.some((e) => G.features[e] === pid);
}

export function legalSetupFundings(G: G): number[] {
  return G.board.vertices.filter((v) => vertexFree(G, v.id)).map((v) => v.id);
}

export function legalFundings(G: G, pid: string): number[] {
  return G.board.vertices
    .filter((v) => vertexFree(G, v.id) && vertexTouchesOwnFeature(G, pid, v.id))
    .map((v) => v.id);
}

export function legalUnicorns(G: G, pid: string): number[] {
  return Object.entries(G.buildings)
    .filter(([, b]) => b.owner === pid && b.kind === 'funding')
    .map(([v]) => Number(v));
}

/** An edge is buildable if empty and it connects to own building, or own feature through a vertex not blocked by a rival. */
export function featureEdgeLegal(G: G, pid: string, eid: number, setupVertex: number | null = null) {
  if (G.features[eid] != null) return false;
  const e = G.board.edges[eid];
  if (setupVertex != null) return e.v[0] === setupVertex || e.v[1] === setupVertex;
  for (const v of e.v) {
    const b = G.buildings[v];
    if (b && b.owner === pid) return true;
    if (b && b.owner !== pid) continue; // rival building blocks this end
    if (G.board.vertices[v].edges.some((o) => o !== eid && G.features[o] === pid)) return true;
  }
  return false;
}

export function legalFeatures(G: G, pid: string, setupVertex: number | null = null): number[] {
  return G.board.edges.filter((e) => featureEdgeLegal(G, pid, e.id, setupVertex)).map((e) => e.id);
}

// ---------- PMF (longest chain of Features) ----------

export function longestChain(G: G, pid: string): number {
  const mine = Object.entries(G.features)
    .filter(([, o]) => o === pid)
    .map(([e]) => Number(e));
  if (mine.length === 0) return 0;
  const edges = G.board.edges;
  const blocked = (v: number) => {
    const b = G.buildings[v];
    return !!b && b.owner !== pid;
  };
  const mineSet = new Set(mine);
  let best = 0;
  const used = new Set<number>();
  const dfs = (v: number, len: number) => {
    best = Math.max(best, len);
    if (blocked(v)) return;
    for (const e of G.board.vertices[v].edges) {
      if (!mineSet.has(e) || used.has(e)) continue;
      used.add(e);
      const [a, b] = edges[e].v;
      dfs(a === v ? b : a, len + 1);
      used.delete(e);
    }
  };
  for (const e of mine) {
    const [a, b] = edges[e].v;
    used.add(e);
    dfs(a, 1);
    dfs(b, 1);
    used.delete(e);
  }
  return best;
}

/** Re-evaluates the PMF bonus. Returns the new holder if it changed. */
export function updatePMF(G: G): { changed: boolean; holder: string | null } {
  const lens: Record<string, number> = {};
  for (const pid of G.order) lens[pid] = longestChain(G, pid);
  const prev = G.pmf.holder;
  let holder = prev;
  if (holder != null) {
    const hl = lens[holder];
    const others = G.order.filter((p) => p !== holder);
    const maxOther = Math.max(0, ...others.map((p) => lens[p]));
    if (hl < PMF_MIN || hl < maxOther) {
      // Holder lost it. Unique leader >= 5 takes it, else back to the middle.
      const top = G.order.filter((p) => lens[p] === Math.max(...G.order.map((q) => lens[q])));
      const topLen = lens[top[0]];
      holder = top.length === 1 && topLen >= PMF_MIN ? top[0] : null;
    }
  }
  if (holder == null) {
    const maxLen = Math.max(...G.order.map((p) => lens[p]));
    const top = G.order.filter((p) => lens[p] === maxLen);
    if (maxLen >= PMF_MIN && top.length === 1) holder = top[0];
  } else {
    for (const p of G.order) {
      if (p !== holder && lens[p] > lens[holder] && lens[p] >= PMF_MIN) holder = p;
    }
  }
  G.pmf.holder = holder;
  G.pmf.length = holder ? lens[holder] : 0;
  return { changed: holder !== prev, holder };
}

export function updateBoardControl(G: G): { changed: boolean; holder: string | null } {
  const prev = G.boardControl.holder;
  let holder = prev;
  for (const pid of G.order) {
    const n = G.players[pid].hackersPlayed;
    if (n < BOARD_CONTROL_MIN) continue;
    if (holder == null || (pid !== holder && n > G.players[holder].hackersPlayed)) holder = pid;
  }
  G.boardControl.holder = holder;
  G.boardControl.count = holder ? G.players[holder].hackersPlayed : 0;
  return { changed: holder !== prev, holder };
}

// ---------- Trading ----------

export function portsOf(G: G, pid: string): PortKind[] {
  const out: PortKind[] = [];
  for (const p of G.board.ports) {
    if (p.vertices.some((v) => G.buildings[v]?.owner === pid)) out.push(p.kind);
  }
  return out;
}

export function bankRate(G: G, pid: string, r: Resource): number {
  if (G.demoDay && G.order.includes(pid)) return 2;
  const ports = portsOf(G, pid);
  if (ports.includes(r)) return 2;
  if (ports.includes('any')) return 3;
  return 4;
}

// ---------- Pivot ----------

/** Sectors with a Demand token that touch one of the player's buildings. */
export function pivotHexes(G: G, pid: string): number[] {
  return G.board.hexes.filter((h) => h.demand != null && h.vertices.some((v) => G.buildings[v]?.owner === pid)).map((h) => h.id);
}

/** Can the player swap the Demand tokens of Sectors a and b? The 6-and-8 rule still applies after the swap. */
export function pivotLegal(G: G, pid: string, a: number, b: number): boolean {
  const ha = G.board.hexes[a];
  const hb = G.board.hexes[b];
  if (!ha || !hb || a === b || ha.demand == null || hb.demand == null) return false;
  const mine = pivotHexes(G, pid);
  if (!mine.includes(a) || !mine.includes(b)) return false;
  const nd = G.board.hexes.map((h) => (h.id === a ? hb.demand : h.id === b ? ha.demand : h.demand));
  const hot = (n: number | null) => n === 6 || n === 8;
  // Only the two swapped tiles can create a new 6/8 pair, so only they are checked.
  for (const id of [a, b]) {
    if (!hot(nd[id])) continue;
    for (const v of G.board.hexes[id].vertices) {
      for (const h2 of G.board.vertices[v].hexes) {
        if (h2 !== id && hot(nd[h2])) return false;
      }
    }
  }
  return true;
}

/** Is there at least one legal Pivot for this player? */
export function canPivot(G: G, pid: string): boolean {
  const ids = pivotHexes(G, pid);
  return ids.some((a, i) => ids.slice(i + 1).some((b) => pivotLegal(G, pid, a, b)));
}

// ---------- The Hack ----------

export function hackTargets(G: G, pid: string): number[] {
  const out: number[] = [];
  for (const h of G.board.hexes) {
    if (h.id === G.hack) continue;
    if (G.options.friendlyHack) {
      const owners = new Set(h.vertices.map((v) => G.buildings[v]?.owner).filter((o): o is string => !!o));
      // Too small to hack: skip Sectors where every building belongs to players at 2 Valuation or less.
      if (owners.size > 0 && [...owners].every((o) => publicValuation(G, o) <= 2)) continue;
    }
    out.push(h.id);
  }
  return out.length ? out : G.board.hexes.filter((h) => h.id !== G.hack).map((h) => h.id);
}

export function playersOnHex(G: G, hexId: number): string[] {
  const s = new Set<string>();
  for (const v of G.board.hexes[hexId].vertices) {
    const b = G.buildings[v];
    if (b) s.add(b.owner);
  }
  return [...s];
}

export function stealCandidates(G: G, pid: string, hexId: number): string[] {
  // "Too small to hack" also protects small founders who share a Sector with a bigger one.
  return playersOnHex(G, hexId).filter(
    (p) => p !== pid && handSize(G.players[p].hand) > 0 && !(G.options.friendlyHack && publicValuation(G, p) <= 2),
  );
}

// ---------- Production preview (used by bots and hints) ----------

export function productionOf(G: G, pid: string): Record<Resource, number> {
  const out: Record<Resource, number> = { cash: 0, code: 0, talent: 0, users: 0, ip: 0 };
  for (const [v, b] of Object.entries(G.buildings)) {
    if (b.owner !== pid) continue;
    for (const h of G.board.vertices[Number(v)].hexes) {
      const hex = G.board.hexes[h];
      if (hex.sector === 'saturated' || h === G.hack) continue;
      out[hex.sector] += pips(hex.demand) * (b.kind === 'unicorn' ? 2 : 1);
    }
  }
  return out;
}

export const COST_LIST = COSTS;
