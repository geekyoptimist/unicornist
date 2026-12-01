import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FxEvent, G } from '../game/types';
import { PLAYER_COLORS } from './theme';
import { TOP } from './board3d/common';
import { Tile } from './board3d/tiles';
import { type Arrival, DropIn, FeaturePiece, FundingPiece, TheHack, UnicornPiece } from './board3d/pieces';
import { Effects, spawnEffect } from './board3d/effects';
import { EdgeMarker, VertexMarker } from './board3d/markers';
import { Floater, FloaterSprite } from './board3d/floaters';
import { Ocean } from './board3d/environment';
import { Harbors } from './board3d/ports';

export type Pick =
  | { kind: 'vertex'; ids: number[]; onPick: (id: number) => void; style?: 'funding' | 'unicorn' }
  | { kind: 'edge'; ids: number[]; onPick: (id: number) => void }
  | { kind: 'hex'; ids: number[]; onPick: (id: number) => void; selected?: number[] };

function CameraRig() {
  const { camera, size } = useThree();
  const controls = useThree((s) => s.controls) as any;
  useEffect(() => {
    const aspect = size.width / size.height;
    const portrait = aspect < 0.8;
    const dist = portrait ? 12.8 / Math.max(aspect, 0.42) : aspect < 1.2 ? 15 : 13.6;
    // On phones the dock covers the lower part of the screen, so aim below the centre to lift the board up.
    const tz = portrait ? 2.6 : 0.6;
    camera.position.set(0, dist * 0.88, dist * 0.48 + tz);
    camera.lookAt(0, 0, tz);
    camera.updateProjectionMatrix();
    if (controls?.target) {
      controls.target.set(0, 0, tz);
      controls.update();
    }
  }, [size.width, size.height, camera, controls]);
  return null;
}

/**
 * Who is building, for tinting markers in their seat colour. Pick doesn't carry it, so infer it:
 * setup uses the snake queue; otherwise the owner whose pieces touch the most legal targets wins.
 */
function pickerOf(G: G, p: Pick): string | null {
  if (G.stage === 'setupFunding' || G.stage === 'setupFeature') return G.setupQueue?.[G.setupIndex] ?? null;
  const votes = new Map<string, number>();
  const vote = (pid: string | undefined) => pid != null && votes.set(pid, (votes.get(pid) || 0) + 1);
  const { vertices, edges } = G.board;
  for (const id of p.ids) {
    if (p.kind === 'vertex') {
      const b = G.buildings[id];
      if (b) {
        vote(b.owner);
        continue;
      }
      for (const e of vertices[id]?.edges || []) vote(G.features[e]);
    } else if (p.kind === 'edge') {
      for (const v of edges[id]?.v || []) {
        vote(G.buildings[v]?.owner);
        for (const e of vertices[v].edges) if (e !== id) vote(G.features[e]);
      }
    }
  }
  let best: string | null = null;
  let n = 0;
  for (const [pid, c] of votes) if (c > n) [best, n] = [pid, c];
  return best;
}

export interface Board3DProps {
  G: G;
  pick: Pick | null;
  fx: FxEvent[];
  autoRotate?: boolean;
}

export function Board3D({ G, pick, fx, autoRotate }: Board3DProps) {
  const { board } = G;
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const seenFx = useRef<number>(-1);

  useEffect(() => {
    const last = seenFx.current;
    if (last < 0) {
      seenFx.current = G.fxSeq;
      return;
    }
    const fresh = fx.filter((e) => e.seq > last);
    seenFx.current = G.fxSeq;
    const add: Floater[] = [];
    for (const e of fresh) {
      if (e.type === 'steal') {
        // a glitch where the Hack stands, after its hop has landed
        const hx = board.hexes[G.hack];
        if (hx) window.setTimeout(() => spawnEffect('glitch', hx.x, TOP, hx.y + (hx.demand == null ? 0 : -0.36)), 560);
        continue;
      }
      if (e.type !== 'revenue') continue;
      // One row of chips per producing tile (all earners side by side), tiles staggered one after another.
      const hits: any[] = e.data?.hits || [];
      const perHex = new Map<number, number>();
      for (const h of hits) perHex.set(h.hex, (perHex.get(h.hex) || 0) + h.n);
      const hexOrder = [...perHex.keys()];
      const slot = new Map<number, number>();
      hits.forEach((h: any, i: number) => {
        const hex = board.hexes[h.hex];
        const seat = G.players[h.pid];
        const color = seat ? PLAYER_COLORS[seat.color].hex : undefined;
        const total = perHex.get(h.hex)!;
        const hi = hexOrder.indexOf(h.hex);
        for (let k = 0; k < h.n; k++) {
          const j = slot.get(h.hex) || 0;
          slot.set(h.hex, j + 1);
          add.push({
            key: `${e.seq}-${i}-${k}`,
            x: hex.x + (j - (total - 1) / 2) * 0.34,
            z: hex.y + 0.12,
            res: h.res,
            n: 1,
            delay: hi * 0.12 + j * 0.06,
            color,
            pulse: j === 0 ? { x: hex.x, z: hex.y } : undefined,
          });
        }
      });
    }
    if (add.length) setFloaters((f) => [...f, ...add].slice(-40));
  }, [G.fxSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  const edgeGeom = useMemo(
    () =>
      board.edges.map((e) => {
        const a = board.vertices[e.v[0]];
        const b = board.vertices[e.v[1]];
        return { x: (a.x + b.x) / 2, z: (a.y + b.y) / 2, angle: -Math.atan2(b.y - a.y, b.x - a.x), len: Math.hypot(b.x - a.x, b.y - a.y) };
      }),
    [board],
  );

  // Pieces present when the board first mounts (resume, joining mid-game) or arriving in a bulk sync
  // appear at rest; only pieces placed while watching get the drop / upgrade animation.
  const seenPieces = useRef<Set<string> | null>(null);
  const pieceKeys = [...Object.keys(G.features).map((e) => `f${e}`), ...Object.entries(G.buildings).map(([v, b]) => `b${v}${b.kind}`)];
  const seen = seenPieces.current;
  const freshCount = seen ? pieceKeys.reduce((n, k) => n + (seen.has(k) ? 0 : 1), 0) : 0;
  const arrival = (key: string, kind: 'feature' | 'funding' | 'unicorn'): Arrival => {
    if (!seen || seen.has(key) || freshCount > 4) return 'none';
    return kind === 'unicorn' ? 'upgrade' : 'drop';
  };
  useEffect(() => {
    if (!seenPieces.current) seenPieces.current = new Set();
    for (const k of pieceKeys) seenPieces.current.add(k);
  });

  const hexPick = pick?.kind === 'hex' ? pick : null;
  const vPick = pick?.kind === 'vertex' ? pick : null;
  const ePick = pick?.kind === 'edge' ? pick : null;
  const pickColor = useMemo(() => {
    const pid = vPick || ePick ? pickerOf(G, (vPick || ePick)!) : null;
    const seat = pid != null ? G.players[pid] : undefined;
    return seat ? PLAYER_COLORS[seat.color].hex : '#FFFFFF';
  }, [pick]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Canvas shadows dpr={[1, 2]} camera={{ fov: 38, near: 0.1, far: 100, position: [0, 10, 7] }} gl={{ antialias: true }}>
      <color attach="background" args={['#E4DAFF']} />
      <fog attach="fog" args={['#E4DAFF', 32, 60]} />
      <CameraRig />
      <hemisphereLight args={['#FFF1DE', '#8E7CF0', 0.9]} />
      <ambientLight intensity={0.18} />
      {/* warm key (the only shadow caster) + cool fill from the opposite side */}
      <directionalLight
        castShadow
        position={[6, 11, 5]}
        intensity={2.1}
        color="#FFE6C4"
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-7.5}
        shadow-camera-right={7.5}
        shadow-camera-top={7.5}
        shadow-camera-bottom={-7.5}
        shadow-camera-near={1}
        shadow-camera-far={30}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-radius={4}
      />
      <directionalLight position={[-7, 6, -4]} intensity={0.55} color="#AFC2FF" />
      <Ocean />
      {board.hexes.map((h) => (
        <Tile
          key={h.id}
          hex={h}
          hacked={G.hack === h.id}
          pickable={!!hexPick && hexPick.ids.includes(h.id)}
          selected={!!hexPick?.selected?.includes(h.id)}
          onPick={hexPick ? () => hexPick.onPick(h.id) : undefined}
        />
      ))}
      <Harbors board={board} />
      {Object.entries(G.features).map(([eid, owner]) => {
        const g = edgeGeom[Number(eid)];
        const col = PLAYER_COLORS[G.players[owner].color].hex;
        return (
          <DropIn key={`f${eid}`} position={[g.x, TOP, g.z]} arrival={arrival(`f${eid}`, 'feature')}>
            <FeaturePiece color={col} len={g.len * 0.78} angle={g.angle} />
          </DropIn>
        );
      })}
      {Object.entries(G.buildings).map(([vid, b]) => {
        const v = board.vertices[Number(vid)];
        const col = PLAYER_COLORS[G.players[b.owner].color].hex;
        return (
          <DropIn key={`b${vid}${b.kind}`} position={[v.x, TOP, v.y]} arrival={arrival(`b${vid}${b.kind}`, b.kind)} burstColor={col}>
            {b.kind === 'unicorn' ? <UnicornPiece color={col} /> : <FundingPiece color={col} />}
          </DropIn>
        );
      })}
      <TheHack hex={board.hexes[G.hack]} />
      {vPick?.ids.map((id) => {
        const v = board.vertices[id];
        return <VertexMarker key={`vm${id}`} x={v.x} z={v.y} kind={vPick.style} color={pickColor} onPick={() => vPick.onPick(id)} />;
      })}
      {ePick?.ids.map((id) => {
        const g = edgeGeom[id];
        return <EdgeMarker key={`em${id}`} {...g} color={pickColor} onPick={() => ePick.onPick(id)} />;
      })}
      <Effects />
      {floaters.map((f) => (
        <FloaterSprite key={f.key} f={f} onDone={() => setFloaters((fs) => fs.filter((x) => x.key !== f.key))} />
      ))}
      <OrbitControls
        enablePan={false}
        minPolarAngle={0.25}
        maxPolarAngle={1.05}
        minDistance={7}
        maxDistance={40}
        enableDamping
        dampingFactor={0.12}
        autoRotate={autoRotate}
        autoRotateSpeed={0.6}
        enabled={!autoRotate}
        makeDefault
      />
    </Canvas>
  );
}
