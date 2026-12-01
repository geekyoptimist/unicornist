// TEMPORARY test harness for pieces/animations (delete before commit).
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { generateBoard } from '../../game/board';
import type { FxEvent, G } from '../../game/types';
import { Board3D, Pick } from '../Board3D';

let s = 12345;
const rand = () => ((s = (s * 1664525 + 1013904223) >>> 0), s / 4294967296);
const board = generateBoard(rand);
const desert = board.hexes.find((h) => h.sector === 'saturated')!.id;
const players: any = {};
for (let i = 0; i < 4; i++) players[String(i)] = { color: i, name: 'P' + i };

function pickVerts(n: number, skip = 0) {
  const out: number[] = [];
  for (const v of board.vertices) {
    if (v.hexes.length < 2) continue;
    if (out.some((o) => board.vertices[o].adj.includes(v.id) || o === v.id)) continue;
    out.push(v.id);
  }
  return out.slice(skip, skip + n);
}
const verts = pickVerts(20);

function App() {
  const params = new URLSearchParams(location.search);
  const empty = params.has('empty');
  const [g, setG] = useState<G>(() => {
    const buildings: any = {};
    const features: any = {};
    if (!empty)
      verts.slice(0, 8).forEach((v, i) => {
        buildings[v] = { owner: String(i % 4), kind: i >= 4 ? 'unicorn' : 'funding' };
        const e = board.vertices[v].edges[0];
        features[e] = String(i % 4);
        features[board.vertices[v].edges[1]] = String(i % 4);
      });
    return { board, hack: desert, buildings, features, players, fx: [], fxSeq: 0, stage: 'main', setupQueue: [], setupIndex: 0 } as unknown as G;
  });
  const [pickKind, setPickKind] = useState(params.get('pick'));
  (window as any).__t = {
    add(owner = '0') {
      setG((G) => {
        const v = verts.find((x) => !G.buildings[x])!;
        return { ...G, buildings: { ...G.buildings, [v]: { owner, kind: 'funding' } } };
      });
    },
    road(owner = '1') {
      setG((G) => {
        const e = board.edges.find((x) => !G.features[x.id] && x.v.some((v) => G.buildings[v]?.owner === owner))!;
        return { ...G, features: { ...G.features, [e.id]: owner } };
      });
    },
    upgrade() {
      setG((G) => {
        const v = Object.keys(G.buildings).find((k) => G.buildings[+k].kind === 'funding')!;
        return { ...G, buildings: { ...G.buildings, [v]: { ...G.buildings[+v], kind: 'unicorn' } } };
      });
    },
    hack(id?: number) {
      setG((G) => ({ ...G, hack: id ?? (G.hack + 5) % 19 }));
    },
    revenue() {
      setG((G) => {
        const hits: any[] = [];
        for (const [v, b] of Object.entries(G.buildings).slice(0, 5)) for (const h of board.vertices[+v].hexes.slice(0, 1)) if (board.hexes[h].sector !== 'saturated') hits.push({ hex: h, pid: b.owner, res: board.hexes[h].sector, n: b.kind === 'unicorn' ? 2 : 1 });
        const fx: FxEvent = { seq: G.fxSeq + 1, type: 'revenue', data: { hits } };
        return { ...G, fx: [...G.fx, fx], fxSeq: G.fxSeq + 1 };
      });
    },
    pick: setPickKind,
  };
  let pick: Pick | null = null;
  const own = Object.entries(g.buildings).filter(([, b]) => b.owner === '0');
  if (pickKind === 'vertex') pick = { kind: 'vertex', ids: verts.slice(8, 20), onPick: () => {} };
  if (pickKind === 'unicorn') pick = { kind: 'vertex', style: 'unicorn', ids: own.filter(([, b]) => b.kind === 'funding').map(([v]) => +v), onPick: () => {} };
  if (pickKind === 'edge') pick = { kind: 'edge', ids: [...new Set(own.flatMap(([v]) => board.vertices[+v].edges))].filter((e) => !g.features[e]), onPick: () => {} };
  return <Board3D G={g} pick={pick} fx={g.fx} />;
}
createRoot(document.getElementById('root')!).render(<App />);
