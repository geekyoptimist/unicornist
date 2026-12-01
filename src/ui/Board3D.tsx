import { Canvas, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FxEvent, G } from '../game/types';
import { PLAYER_COLORS, SECTOR_TOP } from './theme';
import { TOP, labelTexture } from './board3d/common';
import { Tile } from './board3d/tiles';
import { DropIn, FeaturePiece, FundingPiece, TheHack, UnicornPiece } from './board3d/pieces';
import { EdgeMarker, VertexMarker } from './board3d/markers';
import { Floater, FloaterSprite } from './board3d/floaters';
import { Ocean } from './board3d/environment';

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
      if (e.type !== 'revenue') continue;
      (e.data?.hits || []).forEach((h: any, i: number) => {
        const hex = board.hexes[h.hex];
        for (let k = 0; k < h.n; k++) add.push({ key: `${e.seq}-${i}-${k}`, x: hex.x + (k - (h.n - 1) / 2) * 0.25, z: hex.y, res: h.res, n: 1, delay: i * 0.08 + k * 0.1 });
      });
    }
    if (add.length) setFloaters((f) => [...f, ...add]);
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

  const hexPick = pick?.kind === 'hex' ? pick : null;
  const vPick = pick?.kind === 'vertex' ? pick : null;
  const ePick = pick?.kind === 'edge' ? pick : null;

  return (
    <Canvas shadows dpr={[1, 2]} camera={{ fov: 38, near: 0.1, far: 100, position: [0, 10, 7] }} gl={{ antialias: true }}>
      <color attach="background" args={['#E4DAFF']} />
      <fog attach="fog" args={['#E4DAFF', 32, 60]} />
      <CameraRig />
      <ambientLight intensity={0.75} />
      <hemisphereLight args={['#FFF4E8', '#9C88FF', 0.55]} />
      <directionalLight
        castShadow
        position={[5, 10, 4]}
        intensity={1.5}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-bias={-0.0005}
      />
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
      {board.ports.map((p) => {
        const label = p.kind === 'any' ? '3:1' : '2:1';
        const sub = p.kind === 'any' ? 'any' : p.kind === 'ip' ? 'IP' : p.kind[0].toUpperCase() + p.kind.slice(1);
        const bg = p.kind === 'any' ? '#FFFFFF' : SECTOR_TOP[p.kind];
        const va = board.vertices[p.vertices[0]];
        const vb = board.vertices[p.vertices[1]];
        return (
          <group key={p.id}>
            <sprite position={[p.x, 0.55, p.y]} scale={[0.9, 0.45, 1]}>
              <spriteMaterial map={labelTexture(label, sub, bg)} />
            </sprite>
            {[va, vb].map((v, i) => {
              const dx = p.x - v.x;
              const dz = p.y - v.y;
              const len = Math.hypot(dx, dz);
              return (
                <mesh key={i} position={[(p.x + v.x) / 2, 0.04, (p.y + v.y) / 2]} rotation={[0, -Math.atan2(dz, dx), 0]} receiveShadow>
                  <boxGeometry args={[len, 0.05, 0.08]} />
                  <meshStandardMaterial color="#B08A5A" />
                </mesh>
              );
            })}
          </group>
        );
      })}
      {Object.entries(G.features).map(([eid, owner]) => {
        const g = edgeGeom[Number(eid)];
        const col = PLAYER_COLORS[G.players[owner].color].hex;
        return (
          <DropIn key={`f${eid}`} position={[g.x, TOP, g.z]}>
            <FeaturePiece color={col} len={g.len * 0.78} angle={g.angle} />
          </DropIn>
        );
      })}
      {Object.entries(G.buildings).map(([vid, b]) => {
        const v = board.vertices[Number(vid)];
        const col = PLAYER_COLORS[G.players[b.owner].color].hex;
        return (
          <DropIn key={`b${vid}${b.kind}`} position={[v.x, TOP, v.y]}>
            {b.kind === 'unicorn' ? <UnicornPiece color={col} /> : <FundingPiece color={col} />}
          </DropIn>
        );
      })}
      <TheHack hex={board.hexes[G.hack]} />
      {vPick?.ids.map((id) => {
        const v = board.vertices[id];
        return <VertexMarker key={`vm${id}`} x={v.x} z={v.y} kind={vPick.style} onPick={() => vPick.onPick(id)} />;
      })}
      {ePick?.ids.map((id) => {
        const g = edgeGeom[id];
        return <EdgeMarker key={`em${id}`} {...g} onPick={() => ePick.onPick(id)} />;
      })}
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
