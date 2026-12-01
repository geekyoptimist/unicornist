import { useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { Board, Port } from '../../game/types';
import { SECTOR_COLOR } from '../theme';
import { TOP, portTexture } from './common';
import { Builder, P, terrainMaterial } from './terrain';

const WOOD = '#B07A45';
const WOOD_D = '#8A5A2B';
const DECK_Y = 0.09;

/** Lay planks from a to b (deck level ya -> yb), as a little boardwalk. */
function boardwalk(b: Builder, ax: number, az: number, ya: number, bx: number, bz: number, yb: number, width: number, posts: boolean) {
  const dx = bx - ax;
  const dz = bz - az;
  const len = Math.hypot(dx, dz);
  const ang = -Math.atan2(dz, dx);
  const n = Math.max(2, Math.round(len / 0.075));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const y = ya + (yb - ya) * t;
    b.add(P.box, [ax + dx * t, y, az + dz * t], [len / n - 0.012, 0.03, width], i % 3 ? WOOD : '#C08A52', { rot: [0, ang, 0], jitter: 0.08 });
  }
  if (posts) {
    const nx = -dz / len;
    const nz = dx / len;
    for (let i = 0; i <= 2; i++) {
      const t = i / 2;
      const y = ya + (yb - ya) * t;
      for (const s of [-1, 1]) {
        b.add(P.cyl6, [ax + dx * t + nx * s * width * 0.5, (y - 0.25) / 2 + 0.02, az + dz * t + nz * s * width * 0.5], [0.022, y + 0.25, 0.022], WOOD_D, { jitter: 0.05 });
      }
    }
  }
}

function harborGeometry(board: Board) {
  const b = new Builder(() => 0.5);
  let seed = 1;
  const rand = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  b.rand = rand;
  for (const p of board.ports) {
    const va = board.vertices[p.vertices[0]];
    const vb = board.vertices[p.vertices[1]];
    const mx = (va.x + vb.x) / 2;
    const mz = (va.y + vb.y) / 2;
    const len = Math.hypot(p.x, p.y);
    const ux = p.x / len;
    const uz = p.y / len;
    // junction just off the coast, where the two gangways meet
    const jx = mx + ux * 0.38;
    const jz = mz + uz * 0.38;
    // gangways from each owning corner (they start on the tile rim)
    for (const v of [va, vb]) boardwalk(b, v.x + ux * 0.06, v.y + uz * 0.06, TOP - 0.02, jx, jz, DECK_Y, 0.1, false);
    // pier out to the platform
    const ex = p.x + ux * 0.1;
    const ez = p.y + uz * 0.1;
    boardwalk(b, jx, jz, DECK_Y, ex, ez, DECK_Y, 0.2, true);
    // platform
    const ang = -Math.atan2(uz, ux);
    b.add(P.box, [ex, DECK_Y, ez], [0.36, 0.035, 0.42], WOOD, { rot: [0, ang, 0], jitter: 0.05 });
    const nx = -uz;
    const nz = ux;
    for (const [s, t] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      b.add(P.cyl6, [ex + ux * 0.15 * t + nx * 0.18 * s, -0.08, ez + uz * 0.15 * t + nz * 0.18 * s], [0.03, 0.4, 0.03], WOOD_D);
    }
    // cargo in the harbor's colour
    const cargo = p.kind === 'any' ? ['#C8553D', '#2E7D32', '#9CCC4A', '#F2B830', '#8A9BA8'] : [SECTOR_COLOR[p.kind]];
    const cx = ex - nx * 0.11 - ux * 0.06;
    const cz = ez - nz * 0.11 - uz * 0.06;
    b.add(P.box, [cx, DECK_Y + 0.06, cz], 0.09, cargo[0], { rot: [0, ang + 0.3, 0], jitter: 0.03 });
    b.add(P.box, [cx + ux * 0.1, DECK_Y + 0.05, cz + uz * 0.1], 0.07, cargo[1 % cargo.length], { rot: [0, ang - 0.2, 0], jitter: 0.03 });
    b.add(P.cyl8, [cx + nx * 0.02 + ux * 0.03, DECK_Y + 0.135, cz + nz * 0.02 + uz * 0.03], [0.035, 0.07, 0.035], cargo[2 % cargo.length], { jitter: 0.03 });
    // sign post (the sign itself is a sprite)
    b.add(P.cyl6, [ex + nx * 0.12, DECK_Y + 0.22, ez + nz * 0.12], [0.02, 0.44, 0.02], WOOD_D);
    // a little bobbing boat moored beside the pier
    const side = rand() > 0.5 ? 1 : -1;
    const bx = (jx + ex) / 2 + nx * side * 0.3;
    const bz = (jz + ez) / 2 + nz * side * 0.3;
    const anim: [number, number, number] = [p.id * 1.3, 0.012, 0];
    const sail = p.kind === 'any' ? '#FFFFFF' : SECTOR_COLOR[p.kind];
    b.add(P.box, [bx, 0.03, bz], [0.26, 0.06, 0.11], '#F5F1E6', { rot: [0, ang, 0], anim });
    b.add(P.box, [bx, 0.065, bz], [0.2, 0.02, 0.07], '#B07A45', { rot: [0, ang, 0], anim });
    b.add(P.cyl6, [bx, 0.17, bz], [0.008, 0.22, 0.008], WOOD_D, { anim });
    b.add(P.cone5, [bx - ux * 0.04, 0.17, bz - uz * 0.04], [0.06, 0.17, 0.012], sail, { rot: [0, ang, 0], anim, jitter: 0 });
  }
  return b.build();
}

const spriteMats = new Map<string, THREE.SpriteMaterial>();
function signMat(p: Port) {
  const key = `${p.kind}${p.ratio}`;
  let m = spriteMats.get(key);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: portTexture(p.kind, p.ratio), depthWrite: false });
    spriteMats.set(key, m);
  }
  return m;
}

/** Docks for every harbor: boardwalk gangways from the two owning corners, a pier, cargo, a moored boat and a sign. */
export function Harbors({ board }: { board: Board }) {
  const geo = useMemo(() => harborGeometry(board), [board]);
  useEffect(() => () => geo.dispose(), [geo]);
  return (
    <group>
      <mesh geometry={geo} material={terrainMaterial} castShadow receiveShadow />
      {board.ports.map((p) => {
        const len = Math.hypot(p.x, p.y);
        return (
          <sprite key={p.id} material={signMat(p)} position={[p.x + (p.x / len) * 0.12, 0.62, p.y + (p.y / len) * 0.12]} scale={[0.86, 0.43, 1]} renderOrder={3} />
        );
      })}
    </group>
  );
}
