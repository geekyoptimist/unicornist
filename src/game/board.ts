import type { Board, Edge, Hex, Port, PortKind, SectorType, Vertex } from './types';

const SQRT3 = Math.sqrt(3);

export type Rand = () => number;

export function shuffle<T>(arr: T[], rand: Rand): T[] {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** Pips: how many of the 36 dice outcomes roll this number. */
export const pips = (n: number | null) => (n == null ? 0 : 6 - Math.abs(7 - n));

const AXIAL: [number, number][] = [];
for (let q = -2; q <= 2; q++) {
  for (let r = -2; r <= 2; r++) {
    if (Math.abs(q + r) <= 2) AXIAL.push([q, r]);
  }
}

/** Static geometry shared by every game: 19 hexes, 54 intersections, 72 edges. */
function geometry() {
  const hexes: Hex[] = [];
  const vertices: Vertex[] = [];
  const edges: Edge[] = [];
  const vKey = new Map<string, number>();
  const eKey = new Map<string, number>();

  const getV = (x: number, y: number) => {
    const k = `${Math.round(x * 1000)},${Math.round(y * 1000)}`;
    let id = vKey.get(k);
    if (id == null) {
      id = vertices.length;
      vKey.set(k, id);
      vertices.push({ id, x: Math.round(x * 1000) / 1000, y: Math.round(y * 1000) / 1000, hexes: [], adj: [], edges: [] });
    }
    return id;
  };

  // Sort so ids read in rows, top to bottom.
  const sorted = AXIAL.slice().sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  sorted.forEach(([q, r], id) => {
    const x = SQRT3 * (q + r / 2);
    const y = 1.5 * r;
    const hex: Hex = { id, q, r, x, y, sector: 'saturated', demand: null, vertices: [], edges: [] };
    for (let i = 0; i < 6; i++) {
      const ang = ((60 * i - 30) * Math.PI) / 180;
      const vid = getV(x + Math.cos(ang), y + Math.sin(ang));
      hex.vertices.push(vid);
      vertices[vid].hexes.push(id);
    }
    for (let i = 0; i < 6; i++) {
      const a = hex.vertices[i];
      const b = hex.vertices[(i + 1) % 6];
      const k = a < b ? `${a}-${b}` : `${b}-${a}`;
      let eid = eKey.get(k);
      if (eid == null) {
        eid = edges.length;
        eKey.set(k, eid);
        edges.push({ id: eid, v: a < b ? [a, b] : [b, a], hexes: [] });
        vertices[a].adj.push(b);
        vertices[b].adj.push(a);
        vertices[a].edges.push(eid);
        vertices[b].edges.push(eid);
      }
      edges[eid].hexes.push(id);
      hex.edges.push(eid);
    }
    hexes.push(hex);
  });
  return { hexes, vertices, edges };
}

const SECTOR_BAG: SectorType[] = [
  ...Array(4).fill('cash'),
  ...Array(4).fill('code'),
  ...Array(4).fill('talent'),
  ...Array(3).fill('users'),
  ...Array(3).fill('ip'),
  'saturated',
];

const DEMAND_BAG = [2, 3, 3, 4, 4, 5, 5, 6, 6, 8, 8, 9, 9, 10, 10, 11, 11, 12];

const PORT_BAG: PortKind[] = ['any', 'any', 'any', 'any', 'cash', 'code', 'talent', 'users', 'ip'];

export function hexNeighbours(hexes: Hex[]) {
  const byKey = new Map(hexes.map((h) => [`${h.q},${h.r}`, h.id]));
  const dirs = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
    [1, -1],
    [-1, 1],
  ];
  return hexes.map((h) =>
    dirs.map(([dq, dr]) => byKey.get(`${h.q + dq},${h.r + dr}`)).filter((x): x is number => x != null),
  );
}

/**
 * Generates a fair board: no 6 or 8 next to each other, no matching numbers side by side,
 * few same-sector clumps, and no intersection that is overwhelmingly strong.
 */
export function generateBoard(rand: Rand): Board {
  const { hexes, vertices, edges } = geometry();
  const nbrs = hexNeighbours(hexes);

  let best: { sectors: SectorType[]; demand: (number | null)[]; score: number } | null = null;
  for (let attempt = 0; attempt < 400; attempt++) {
    const sectors = shuffle(SECTOR_BAG, rand);
    // Same-sector neighbours (count of pairs)
    let clumps = 0;
    for (let i = 0; i < 19; i++) for (const j of nbrs[i]) if (j > i && sectors[i] === sectors[j]) clumps++;
    if (clumps > 2) continue;

    const nums = shuffle(DEMAND_BAG, rand);
    const demand: (number | null)[] = [];
    let k = 0;
    for (let i = 0; i < 19; i++) demand.push(sectors[i] === 'saturated' ? null : nums[k++]);

    let bad = false;
    for (let i = 0; i < 19 && !bad; i++) {
      for (const j of nbrs[i]) {
        const a = demand[i];
        const b = demand[j];
        if (a == null || b == null) continue;
        if ((a === 6 || a === 8) && (b === 6 || b === 8)) bad = true;
        if (a === b) bad = true;
      }
    }
    if (bad) continue;

    // Spread: per-resource pip totals should be close to their share, and no hot intersection.
    let maxV = 0;
    for (const v of vertices) {
      const p = v.hexes.reduce((s, h) => s + pips(demand[h]), 0);
      maxV = Math.max(maxV, p);
    }
    if (maxV > 12) continue;
    const per: Record<string, number> = {};
    for (let i = 0; i < 19; i++) per[sectors[i]] = (per[sectors[i]] || 0) + pips(demand[i]);
    const ideal: Record<string, number> = { cash: 4, code: 4, talent: 4, users: 3, ip: 3 };
    let dev = 0;
    for (const r of Object.keys(ideal)) dev += Math.abs(per[r] / ideal[r] - 58 / 18);
    const score = dev + clumps * 0.5 + (maxV > 11 ? 1 : 0);
    if (!best || score < best.score) best = { sectors, demand, score };
    if (score < 1.2) break;
  }
  if (!best) {
    // Extremely unlikely; fall back to the last shuffle without constraints.
    const sectors = shuffle(SECTOR_BAG, rand);
    const nums = shuffle(DEMAND_BAG, rand);
    let k = 0;
    best = { sectors, demand: sectors.map((s) => (s === 'saturated' ? null : nums[k++])), score: 99 };
  }
  hexes.forEach((h, i) => {
    h.sector = best!.sectors[i];
    h.demand = best!.demand[i];
  });

  // Ports: 9 coastal edges spread evenly around the coast.
  const coastal = edges.filter((e) => e.hexes.length === 1);
  const mid = (e: Edge) => {
    const a = vertices[e.v[0]];
    const b = vertices[e.v[1]];
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  coastal.sort((a, b) => {
    const ma = mid(a);
    const mb = mid(b);
    return Math.atan2(ma.y, ma.x) - Math.atan2(mb.y, mb.x);
  });
  const kinds = shuffle(PORT_BAG, rand);
  const offset = Math.floor(rand() * coastal.length);
  const picks = [0, 3, 7, 10, 13, 17, 20, 23, 27].map((i) => coastal[(i + offset) % coastal.length]);
  const ports: Port[] = picks.map((e, i) => {
    const m = mid(e);
    const len = Math.hypot(m.x, m.y);
    return {
      id: i,
      kind: kinds[i],
      ratio: kinds[i] === 'any' ? 3 : 2,
      edge: e.id,
      vertices: e.v,
      x: (m.x / len) * (len + 0.75),
      y: (m.y / len) * (len + 0.75),
    };
  });

  return { hexes, vertices, edges, ports };
}
