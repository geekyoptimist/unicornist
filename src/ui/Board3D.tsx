import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls, PerformanceMonitor } from '@react-three/drei';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { FxEvent, G } from '../game/types';
import { PLAYER_COLORS } from './theme';
import { TOP } from './board3d/common';
import { Tile } from './board3d/tiles';
import { Plane, Raycaster, Vector2, Vector3 } from 'three';
import { type Arrival, hackSpot, DropIn, FeaturePiece, FundingPiece, TheHack, UnicornPiece } from './board3d/pieces';
import { Effects, spawnEffect } from './board3d/effects';
import { EdgeMarker, VertexMarker, pickedRecently } from './board3d/markers';
import { Floater, FloaterSprite } from './board3d/floaters';
import { Ocean } from './board3d/environment';
import { Harbors } from './board3d/ports';
import { CloudBanks, CloudSea, HORIZON, Motes } from './board3d/sky';
import { PostFX } from './board3d/postfx';
import { type GfxTier, getGfx, gfxPinned, onGfx, setGfx } from './board3d/gfx';
import { REDUCED_MOTION } from './board3d/motion';

export type Pick =
  | { kind: 'vertex'; ids: number[]; onPick: (id: number) => void; style?: 'funding' | 'unicorn' }
  | { kind: 'edge'; ids: number[]; onPick: (id: number) => void }
  | { kind: 'hex'; ids: number[]; onPick: (id: number) => void; selected?: number[] };

export interface BoardInset {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const VIEW_DIR = new Vector3(0, 0.88, 0.48).normalize();
const SHOWCASE_DIR = new Vector3(0, 0.56, 0.83).normalize();
const BASE_FOV = 38;
/** Touch-first devices (phones, tablets): cap the pixel ratio a little lower, the gain on a small screen is invisible. */
const COARSE = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
const INTRO_S = 2.1;
const _intro = new Vector3();
const _up = new Vector3(0, 1, 0);

/**
 * Frames the board inside the part of the screen the HUD leaves free (`inset`, in CSS px).
 * The camera keeps one fixed angle; its distance is solved so the whole island (with harbours) fits the
 * safe rectangle, and a view offset moves the board's centre to that rectangle's centre.
 * `recenterKey` changes ease the view back to this framing; `onHexClick` reports plain clicks (not drags)
 * on any tile, so the HUD can explain why a tile isn't a legal target.
 */
/** Build targets for tap-to-nearest resolution on phones: world positions (x, y, z triplets) and their ids. */
interface SnapTargets {
  ids: number[];
  pts: Float32Array;
  onPick: (id: number) => void;
}
/** A tap within this many CSS px of a build target picks it (nearest wins), well over the 44 px touch guideline. */
const SNAP_PX = 34;
const _snap = new Vector3();

function CameraRig({ G, inset, recenterKey, onHexClick, snap, intro, showcase }: { G: G; inset?: BoardInset; recenterKey?: number; onHexClick?: (hexId: number) => void; snap?: SnapTargets | null; intro?: boolean; showcase?: boolean }) {
  const { camera, size, gl } = useThree();
  const controls = useThree((s) => s.controls) as any;
  const fitPos = useRef(new Vector3(0, 12, 6.5));
  const anim = useRef<{ from: Vector3; t: number } | null>(null);
  /** Opening swoop: starts once the first framing is known, any touch skips to the end. */
  const introState = useRef<'pending' | 'running' | 'done'>(intro && !REDUCED_MOTION ? 'pending' : 'done');
  const introT = useRef(0);
  const { board } = G;
  // Island radius: furthest vertex plus room for the harbour piers and labels.
  const radius = useMemo(() => {
    let r = 0;
    for (const v of board.vertices) r = Math.max(r, Math.hypot(v.x, v.y) + 1.0);
    // harbour piers and their ratio tags stick out past the coast
    for (const p of board.ports || []) r = Math.max(r, Math.hypot(p.x, p.y) + 1.15);
    return r;
  }, [board]);
  const ins = inset || { top: 0, right: 0, bottom: 0, left: 0 };
  const key = `${size.width}x${size.height}:${ins.top},${ins.right},${ins.bottom},${ins.left}:${radius.toFixed(2)}`;

  useEffect(() => {
    const cam = camera as any;
    const W = size.width;
    const H = size.height;
    if (!W || !H) return;
    const safeW = Math.max(120, W - ins.left - ins.right);
    const safeH = Math.max(120, H - ins.top - ins.bottom);
    cam.clearViewOffset?.();
    // Sample the island's rim (plus a little height for pieces) and measure its on-screen box at distance d.
    const pts: Vector3[] = [];
    for (let i = 0; i < 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      pts.push(new Vector3(Math.cos(a) * radius, 0, Math.sin(a) * radius), new Vector3(Math.cos(a) * (radius - 0.9), 0.6, Math.sin(a) * (radius - 0.9)));
    }
    const tmp = new Vector3();
    const measure = (d: number) => {
      camera.position.copy(showcase ? SHOWCASE_DIR : VIEW_DIR).multiplyScalar(d);
      camera.lookAt(0, 0, 0);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
      for (const p of pts) {
        tmp.copy(p).project(camera);
        const x = ((tmp.x + 1) / 2) * W;
        const y = ((1 - tmp.y) / 2) * H;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x);
        y0 = Math.min(y0, y); y1 = Math.max(y1, y);
      }
      return { w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
    };
    let lo = 4, hi = 80;
    for (let i = 0; i < 28; i++) {
      const mid = (lo + hi) / 2;
      const m = measure(mid);
      if (m.w <= safeW * 0.97 && m.h <= safeH * 0.97) hi = mid;
      else lo = mid;
    }
    // The menu backdrop pulls back and drops lower so the whole floating island, its waterfalls and the
    // cloud sea are in shot.
    const d = showcase ? hi * (W >= 900 ? 2.9 : 2.2) : hi;
    const m = measure(d);
    // Shift the projection so the island's box is centred in the safe rectangle.
    // (on a wide home screen the showcase sits right of centre, clear of the menu panel)
    const sx = (showcase && W >= 900 ? W * 0.66 : ins.left + safeW / 2) - m.cx;
    const sy = ins.top + safeH / 2 - m.cy;
    if (Math.abs(sx) > 0.5 || Math.abs(sy) > 0.5) cam.setViewOffset?.(W, H, -sx, -sy, W, H);
    camera.updateProjectionMatrix();
    fitPos.current.copy(camera.position);
    anim.current = null;
    if (introState.current === 'pending') {
      introState.current = 'running';
      introT.current = 0;
    }
    if (controls) {
      controls.target?.set(0, 0, 0);
      controls.minDistance = d / 1.4;
      controls.maxDistance = d / 0.85;
      controls.update?.();
    }
  }, [key, camera, controls]); // eslint-disable-line react-hooks/exhaustive-deps

  // Recenter: ease back to the fitted view in 400 ms.
  const firstKey = useRef(recenterKey);
  useEffect(() => {
    if (recenterKey === firstKey.current) return;
    anim.current = { from: camera.position.clone(), t: 0 };
  }, [recenterKey, camera]);
  useFrame((_, dt) => {
    if (introState.current === 'running') {
      // Swoop down out of the sky: orbit in from the side, falling from high above with a wide lens that
      // narrows as we arrive (a gentle dolly zoom), easing into exactly the fitted framing.
      introT.current = Math.min(1, introT.current + Math.min(dt, 0.05) / INTRO_S);
      const k = introT.current;
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      const r = 1 - e;
      const cam = camera as any;
      _intro.copy(fitPos.current).applyAxisAngle(_up, -1.05 * r).multiplyScalar(1 + 1.5 * r);
      _intro.y += 9 * r * r;
      camera.position.copy(_intro);
      camera.lookAt(0, -2.2 * r, 0);
      cam.fov = BASE_FOV + 20 * r;
      cam.updateProjectionMatrix();
      if (k >= 1) {
        introState.current = 'done';
        cam.fov = BASE_FOV;
        cam.updateProjectionMatrix();
        camera.position.copy(fitPos.current);
        camera.lookAt(0, 0, 0);
        controls?.update?.();
      }
      return;
    }
    const a = anim.current;
    if (!a) return;
    a.t = Math.min(1, a.t + dt / 0.4);
    const k = 1 - Math.pow(1 - a.t, 3);
    camera.position.lerpVectors(a.from, fitPos.current, k);
    camera.lookAt(0, 0, 0);
    if (controls?.target) {
      controls.target.lerp(new Vector3(0, 0, 0), k);
      controls.update?.();
    }
    if (a.t >= 1) anim.current = null;
  });

  // Plain clicks on the board (moved under 6 px) -> the tile under the pointer.
  const cb = useRef(onHexClick);
  cb.current = onHexClick;
  const snapRef = useRef(snap);
  snapRef.current = snap;
  // Dev-only hook for scripted playtests (stripped from production builds)
  if ((import.meta as any).env?.DEV) (window as any).__uniCam = { camera, el: gl.domElement };
  useEffect(() => {
    const el = gl.domElement;
    let down: { x: number; y: number } | null = null;
    let pointers = 0;
    let multi = false;
    const spacing = (() => {
      const hs = board.hexes;
      let s = Infinity;
      for (let i = 1; i < hs.length; i++) s = Math.min(s, Math.hypot(hs[i].x - hs[0].x, hs[i].y - hs[0].y));
      return Number.isFinite(s) ? s : 1.7;
    })();
    const onDown = (e: PointerEvent) => {
      if (introState.current === 'running') introT.current = 1;
      pointers++;
      if (pointers > 1) multi = true; // a pinch is never a tap
      down = e.button === 0 && !multi ? { x: e.clientX, y: e.clientY } : null;
    };
    const onUp = (e: PointerEvent) => {
      pointers = Math.max(0, pointers - 1);
      const wasMulti = multi;
      if (pointers === 0) multi = false;
      if (!down || wasMulti) return (down = null), undefined;
      const moved = Math.hypot(e.clientX - down.x, e.clientY - down.y);
      down = null;
      if (moved > 6) return;
      const r = el.getBoundingClientRect();
      // Phones: snap the tap to the nearest build target on screen
      const sn = snapRef.current;
      if (sn && sn.ids.length) {
        let best = -1;
        let bd = SNAP_PX;
        for (let i = 0; i < sn.ids.length; i++) {
          _snap.set(sn.pts[i * 3], sn.pts[i * 3 + 1], sn.pts[i * 3 + 2]).project(camera);
          const d = Math.hypot(r.left + ((_snap.x + 1) / 2) * r.width - e.clientX, r.top + ((1 - _snap.y) / 2) * r.height - e.clientY);
          if (d < bd) [best, bd] = [i, d];
        }
        if (best >= 0) {
          sn.onPick(sn.ids[best]);
          return;
        }
        // A tap that missed every legal spot still falls through, so the board can say why.
      }
      if (!cb.current) return;
      const ndc = new Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      const ray = new Raycaster();
      ray.setFromCamera(ndc, camera);
      const hit = new Vector3();
      if (!ray.ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -TOP), hit)) return;
      let best = -1;
      let bd = Infinity;
      for (const h of board.hexes) {
        const dd = Math.hypot(h.x - hit.x, h.y - hit.z);
        if (dd < bd) [best, bd] = [h.id, dd];
      }
      if (!(best >= 0 && bd < spacing * 0.55)) return;
      const hexId = best;
      // Marker clicks land in this same pointerup (or the click just before it).
      // Wait a frame so a legal placement can mark itself before we explain a miss.
      requestAnimationFrame(() => {
        if (pickedRecently()) return;
        cb.current?.(hexId);
      });
    };
    const onCancel = () => {
      pointers = Math.max(0, pointers - 1);
      if (pointers === 0) multi = false;
      down = null;
    };
    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
    };
  }, [gl, camera, board]);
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
  /** Screen space the HUD covers (CSS px); the board is framed in what is left. */
  inset?: BoardInset;
  /** Change it to ease the camera back to the default framing. */
  recenterKey?: number;
  /** A plain click on a tile (legal target or not). */
  onHexClick?: (hexId: number) => void;
  /** Let the player orbit the board (off by default: the board stays put). */
  rotate?: boolean;
  /** Phones: taps snap to the nearest vertex/edge target and markers are drawn bigger. */
  snap?: boolean;
  /** Open with a short camera swoop down onto the island (skipped with reduced motion or a tap). On by default for games, off for the spinning menu backdrop. */
  intro?: boolean;
}

/** The graphics tier, following changes (e.g. the frame-rate monitor dropping to 'low'). */
function useGfx(): GfxTier {
  const [t, setT] = useState(getGfx);
  useEffect(() => onGfx(setT), []);
  return t;
}

export function Board3D({ G, pick, fx, autoRotate, inset, recenterKey, onHexClick, rotate = false, snap = false, intro = !autoRotate }: Board3DProps) {
  const { board } = G;
  const tier = useGfx();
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
        if (hx) {
          const at = hackSpot(hx, new Vector3());
          window.setTimeout(() => spawnEffect('glitch', at.x, TOP, at.z), 560);
        }
        continue;
      }
      if (e.type !== 'revenue') continue;
      // One row of chips per producing tile (all earners side by side), tiles staggered one after another.
      // (The rolled-number tile glow belongs to tiles.tsx.)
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
            x: hex.x + (j - (total - 1) / 2) * 0.48,
            z: hex.y + 0.12,
            res: h.res,
            n: 1,
            delay: hi * 0.1 + j * 0.08,
            color,
            pid: h.pid,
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

  const snapTargets = useMemo<SnapTargets | null>(() => {
    if (!snap || !(vPick || ePick)) return null;
    const p = (vPick || ePick)!;
    const pts = new Float32Array(p.ids.length * 3);
    p.ids.forEach((id, i) => {
      if (vPick) {
        const v = board.vertices[id];
        pts.set([v.x, TOP + 0.2, v.y], i * 3);
      } else {
        const g = edgeGeom[id];
        pts.set([g.x, TOP + 0.08, g.z], i * 3);
      }
    });
    return { ids: p.ids, pts, onPick: p.onPick };
  }, [snap, pick, board, edgeGeom]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Canvas
      shadows
      dpr={tier === 'high' ? [1, COARSE ? 1.75 : 2] : [1, 1.5]}
      camera={{ fov: BASE_FOV, near: 0.1, far: 220, position: [0, 10, 7] }}
      gl={{ antialias: tier !== 'high', powerPreference: 'high-performance', stencil: false }}
    >
      <color attach="background" args={[HORIZON]} />
      <fog attach="fog" args={[HORIZON, 40, 90]} />
      {!gfxPinned() && tier === 'high' && (
        // A device that can't hold the frame rate drops to the light tier for the rest of the session.
        <PerformanceMonitor flipflops={1} onDecline={() => setGfx('low', { auto: true })} />
      )}
      <CameraRig G={G} inset={inset} recenterKey={recenterKey} onHexClick={onHexClick} snap={snapTargets} intro={intro} showcase={autoRotate} />
      <CloudSea tier={tier} />
      <CloudBanks tier={tier} />
      <Motes tier={tier} />
      <hemisphereLight args={['#FFF1DE', '#8E7CF0', 0.9]} />
      <ambientLight intensity={0.18} />
      {/* warm key (the only shadow caster) + cool fill from the opposite side */}
      <directionalLight
        castShadow
        position={[6, 11, 5]}
        intensity={2.1}
        color="#FFE6C4"
        shadow-mapSize-width={tier === 'high' ? 2048 : 1024}
        shadow-mapSize-height={tier === 'high' ? 2048 : 1024}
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
          rolled={!!G.dice && h.demand === G.dice[0] + G.dice[1] && G.hack !== h.id}
          dimmed={!!hexPick && !hexPick.ids.includes(h.id)}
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
        return <VertexMarker key={`vm${id}`} x={v.x} z={v.y} kind={vPick.style} color={pickColor} big={snap} onPick={snap ? undefined : () => vPick.onPick(id)} />;
      })}
      {ePick?.ids.map((id) => {
        const g = edgeGeom[id];
        return <EdgeMarker key={`em${id}`} {...g} color={pickColor} big={snap} onPick={snap ? undefined : () => ePick.onPick(id)} />;
      })}
      <Effects />
      {floaters.map((f) => (
        <FloaterSprite key={f.key} f={f} onDone={() => setFloaters((fs) => fs.filter((x) => x.key !== f.key))} />
      ))}
      <OrbitControls
        enablePan={false}
        enableRotate={rotate && !autoRotate}
        enableZoom={!autoRotate}
        minPolarAngle={0.25}
        maxPolarAngle={1.05}
        enableDamping
        dampingFactor={0.12}
        autoRotate={autoRotate && !REDUCED_MOTION}
        autoRotateSpeed={0.6}
        makeDefault
      />
      {tier === 'high' && <PostFX />}
    </Canvas>
  );
}
