import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Hex } from '../../game/types';
import { INK } from '../theme';
import { spawnEffect } from './effects';
import { MOTION, REDUCED_MOTION, clamp01, dampedWave, easeInQuad, easeOutBack } from './motion';

// Player pieces. Every piece is built once at module level as merged geometry:
// one coloured mesh (seat colour x baked vertex shade), one ink hull, one shared "lit windows" mesh.
// That keeps a piece at 2-4 draw calls and lets all pieces of a colour share one material.

// ---------- geometry helpers ----------

type V3 = [number, number, number];

/** A non-indexed copy of g, transformed, with a baked grey "shade" in its colour attribute. */
function part(g: THREE.BufferGeometry, pos: V3, shade = 1, rot?: V3, scale?: V3): THREE.BufferGeometry {
  let p = g.index ? g.toNonIndexed() : g.clone();
  p.deleteAttribute('uv');
  if (scale) p.scale(scale[0], scale[1], scale[2]);
  if (rot) p.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
  p.translate(pos[0], pos[1], pos[2]);
  const n = p.getAttribute('position').count;
  const c = new Float32Array(n * 3).fill(shade);
  p.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return p;
}

/** An ink hull part: the same shape grown by an absolute thickness t around its own centre. */
function hull(g: THREE.BufferGeometry, pos: V3, t: number, rot?: V3): THREE.BufferGeometry {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const sx = b.max.x - b.min.x;
  const sy = b.max.y - b.min.y;
  const sz = b.max.z - b.min.z;
  const c = new THREE.Vector3();
  b.getCenter(c);
  const p = (g.index ? g.toNonIndexed() : g.clone()).translate(-c.x, -c.y, -c.z);
  p.deleteAttribute('uv');
  p.deleteAttribute('normal');
  p.scale((sx + 2 * t) / sx, (sy + 2 * t) / sy, (sz + 2 * t) / sz);
  p.translate(c.x, c.y, c.z);
  if (rot) p.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
  p.translate(pos[0], pos[1], pos[2]);
  return p;
}

const merge = (gs: THREE.BufferGeometry[]) => {
  const m = mergeGeometries(gs, false)!;
  m.computeBoundingSphere();
  return m;
};

const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);

/** Triangular prism for a pitched roof; gable faces +z (towards the camera), ridge runs front to back. */
function roofPrism(w: number, h: number, d: number) {
  const s = new THREE.Shape();
  s.moveTo(-w / 2, 0);
  s.lineTo(w / 2, 0);
  s.lineTo(0, h);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false });
  g.translate(0, 0, -d / 2);
  return g;
}

// ---------- Funding: garage-startup house ----------

const HOUSE_T = 0.026;
/** Funding is drawn 1.3x its modelled size: chunky enough to read at phone size. */
export const FUNDING_SCALE = 1.3;
export const FUNDING = (() => {
  const body = box(0.34, 0.22, 0.3);
  const roof = roofPrism(0.44, 0.21, 0.36);
  const chim = box(0.06, 0.13, 0.06);
  const garage = box(0.17, 0.14, 0.012);
  const colour = merge([
    part(body, [0, 0.11, 0]),
    part(roof, [0, 0.215, 0], 0.74),
    part(chim, [0.1, 0.35, -0.07], 0.55),
    part(garage, [-0.06, 0.07, 0.152], 0.32),
    // garage door slats
    part(box(0.15, 0.012, 0.004), [-0.06, 0.1, 0.159], 0.55),
    part(box(0.15, 0.012, 0.004), [-0.06, 0.065, 0.159], 0.55),
    part(box(0.15, 0.012, 0.004), [-0.06, 0.03, 0.159], 0.55),
  ]);
  const ink = merge([hull(body, [0, 0.11, 0], HOUSE_T), hull(roof, [0, 0.215, 0], HOUSE_T), hull(chim, [0.1, 0.35, -0.07], HOUSE_T * 0.8)]);
  const lit = merge([
    part(box(0.09, 0.085, 0.01), [0.095, 0.12, 0.153]), // front window
    part(box(0.01, 0.07, 0.09), [0.172, 0.12, 0.0]), // side window
    part(new THREE.CircleGeometry(0.04, 10), [0, 0.285, 0.182]), // gable porthole
  ]);
  return { colour, ink, lit };
})();

// ---------- Unicorn: HQ tower with a golden horn ----------

const UNI_T = 0.03;
// Footprint 0.6 x 0.54 (Funding is 0.44 x 0.39 after scaling); body 0.72 tall + a 0.5 horn = ~1.2,
// about 2x Funding's height, with the horn ~40% of it.
export const UNICORN = (() => {
  const podium = box(0.6, 0.16, 0.54);
  const tower = box(0.32, 0.5, 0.32);
  const wing = box(0.22, 0.26, 0.28);
  const crown = box(0.38, 0.06, 0.38);
  const T: V3 = [-0.08, 0.16 + 0.25, -0.05];
  const W: V3 = [0.17, 0.16 + 0.13, 0.07];
  const C: V3 = [-0.08, 0.69, -0.05];
  const colour = merge([
    part(podium, [0, 0.08, 0], 0.82),
    part(tower, T),
    part(wing, W, 0.92),
    part(crown, C, 0.7),
    // door on the podium front
    part(box(0.13, 0.11, 0.01), [0.0, 0.055, 0.272], 0.3),
  ]);
  const ink = merge([hull(podium, [0, 0.08, 0], UNI_T), hull(tower, T, UNI_T), hull(wing, W, UNI_T), hull(crown, C, UNI_T * 0.8)]);
  const lit: THREE.BufferGeometry[] = [];
  for (let r = 0; r < 4; r++) {
    lit.push(part(box(0.22, 0.04, 0.01), [T[0], 0.24 + r * 0.1, T[2] + 0.162])); // tower front strips
    lit.push(part(box(0.01, 0.04, 0.22), [T[0] + 0.162, 0.24 + r * 0.1, T[2]])); // tower side strips
  }
  lit.push(part(box(0.14, 0.05, 0.01), [W[0], W[1] + 0.03, W[2] + 0.142]));
  return { colour, ink, lit: merge(lit) };
})();

export const HORN_Y = 0.72;
export const HORN_X = -0.08;
export const HORN_Z = -0.05;
export const hornGeom = (() => {
  // a straight low-poly horn with a spiral feel from flat shading; base at y=0
  const g = new THREE.ConeGeometry(0.1, 0.5, 6, 1);
  g.translate(0, 0.25, 0);
  return g;
})();
/** Horn leans toward the camera so its length reads from the board's high viewing angle. */
export const HORN_TILT = 0.42;
const hornInk = hull(hornGeom, [0, 0, 0], 0.022);

// ---------- Feature: a thick rounded bar ----------

export const ROAD_LEN = 0.74;
export const ROAD_R = 0.078;
export const ROAD = (() => {
  const cap = new THREE.CapsuleGeometry(ROAD_R, ROAD_LEN - 2 * ROAD_R, 3, 8);
  const colour = merge([part(cap, [0, 0, 0], 1, [0, 0, Math.PI / 2], [1, 1, 0.92])]);
  const inkCap = new THREE.CapsuleGeometry(ROAD_R + 0.03, ROAD_LEN - 2 * ROAD_R + 0.02, 3, 8);
  inkCap.deleteAttribute('uv');
  inkCap.rotateZ(Math.PI / 2);
  // a light stripe on top so a road reads as "built" even at phone size
  const stripe = part(box(ROAD_LEN - 0.24, 0.012, 0.035), [0, ROAD_R * 0.98, 0], 1);
  return { colour, ink: inkCap, stripe };
})();

// ---------- materials ----------

const inkMat = new THREE.MeshBasicMaterial({ color: INK, side: THREE.BackSide });
const litMat = new THREE.MeshStandardMaterial({ color: '#FFE38A', emissive: '#FFC94D', emissiveIntensity: 0.9, roughness: 0.6, vertexColors: false });
const stripeMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.55 });
const hornMat = new THREE.MeshStandardMaterial({ color: '#FFD23F', emissive: '#FFB01C', emissiveIntensity: 0.75, metalness: 0.2, roughness: 0.35, flatShading: true });
const seatMats = new Map<string, THREE.MeshStandardMaterial>();
export function seatMaterial(color: string) {
  let m = seatMats.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, vertexColors: true, flatShading: true, roughness: 0.5 });
    seatMats.set(color, m);
  }
  return m;
}

// ---------- placement animation ----------

export type Arrival = 'none' | 'drop' | 'upgrade';

const DROP_FALL = 0.17 * MOTION;
const DROP_SETTLE = 0.2 * MOTION;
const DROP_H = REDUCED_MOTION ? 0.35 : 1.1;
const UPGRADE_T = 0.45 * MOTION;

/**
 * Wraps a piece. 'drop': falls in stretched, squashes on impact with a dust puff, springs back (~370ms).
 * 'upgrade': pops up from the old Funding with an overshoot and a sparkle burst (~450ms).
 * 'none': already on the board (mount / resume), shows at rest with no work per frame.
 * Only the arrival passed on first render counts, so later renders never replay it.
 */
export function DropIn({ children, position, arrival = 'drop', burstColor }: { children: React.ReactNode; position: [number, number, number]; arrival?: Arrival; burstColor?: string }) {
  const ref = useRef<THREE.Group>(null);
  const mode = useRef(arrival);
  const t = useRef(0);
  const puffed = useRef(false);
  useFrame((_, rawDt) => {
    const g = ref.current;
    if (!g || mode.current === 'none') return;
    t.current += Math.min(rawDt, 1 / 20);
    const [x, y, z] = position;
    if (mode.current === 'drop') {
      const tt = t.current;
      if (tt < DROP_FALL) {
        const k = easeInQuad(tt / DROP_FALL);
        g.position.set(x, y + DROP_H * (1 - k), z);
        g.scale.set(0.9, 1.2, 0.9);
      } else {
        if (!puffed.current) {
          puffed.current = true;
          spawnEffect('dust', x, y, z);
        }
        const k = clamp01((tt - DROP_FALL) / DROP_SETTLE);
        const w = dampedWave(k, 2);
        g.position.set(x, y, z);
        g.scale.set(1 + 0.2 * w, 1 - 0.3 * w, 1 + 0.2 * w);
        if (k >= 1) {
          g.scale.set(1, 1, 1);
          mode.current = 'none';
        }
      }
    } else {
      if (!puffed.current) {
        puffed.current = true;
        spawnEffect('sparkle', x, y, z, burstColor);
      }
      const k = clamp01(t.current / UPGRADE_T);
      const s = 0.45 + 0.55 * easeOutBack(k, 2.4);
      g.position.set(x, y, z);
      g.scale.set(s, 0.45 + 0.55 * easeOutBack(clamp01(k * 1.15), 2.8), s);
      if (k >= 1) {
        g.scale.set(1, 1, 1);
        mode.current = 'none';
      }
    }
  });
  const start: [number, number, number] = arrival === 'drop' ? [position[0], position[1] + DROP_H, position[2]] : position;
  const s0 = arrival === 'upgrade' ? 0.45 : 1;
  return (
    <group ref={ref} position={start} scale={s0}>
      {children}
    </group>
  );
}

// ---------- pieces ----------

export function FundingPiece({ color }: { color: string }) {
  return (
    <group scale={FUNDING_SCALE}>
      <mesh geometry={FUNDING.colour} material={seatMaterial(color)} castShadow />
      <mesh geometry={FUNDING.ink} material={inkMat} />
      <mesh geometry={FUNDING.lit} material={litMat} />
    </group>
  );
}

export function UnicornPiece({ color }: { color: string }) {
  const horn = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (horn.current && !REDUCED_MOTION) horn.current.rotation.y = clock.elapsedTime * 0.9;
  });
  return (
    <group>
      <mesh geometry={UNICORN.colour} material={seatMaterial(color)} castShadow />
      <mesh geometry={UNICORN.ink} material={inkMat} />
      <mesh geometry={UNICORN.lit} material={litMat} />
      <group position={[HORN_X, HORN_Y, HORN_Z]} rotation={[HORN_TILT, 0, 0]}>
        <group ref={horn}>
          <mesh geometry={hornGeom} material={hornMat} castShadow />
          <mesh geometry={hornInk} material={inkMat} />
        </group>
      </group>
    </group>
  );
}

export function FeaturePiece({ color, len, angle }: { color: string; len: number; angle: number }) {
  const sx = len / ROAD_LEN;
  return (
    <group rotation={[0, angle, 0]} position={[0, ROAD_R * 0.92, 0]} scale={[sx, 1, 1]}>
      <mesh geometry={ROAD.colour} material={seatMaterial(color)} castShadow />
      <mesh geometry={ROAD.ink} material={inkMat} />
      <mesh geometry={ROAD.stripe} material={stripeMat} />
    </group>
  );
}

// ---------- The Hack: hooded figure with a white glitch mask, red rim and RGB-split twitches ----------

const HACK_DARK = new THREE.MeshStandardMaterial({ color: '#241A4A', roughness: 0.55, flatShading: true });
const HACK_HOOD = new THREE.MeshStandardMaterial({ color: '#30245E', roughness: 0.5, flatShading: true });
const HACK_RIM = new THREE.MeshBasicMaterial({ color: '#FF2E63', side: THREE.BackSide, toneMapped: false });
const HACK_PIX = new THREE.MeshBasicMaterial({ color: '#FF2E63', toneMapped: false });
const SPLIT_R = new THREE.MeshBasicMaterial({ color: '#FF2E63', transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false });
const SPLIT_C = new THREE.MeshBasicMaterial({ color: '#00E5FF', transparent: true, opacity: 0.7, depthWrite: false, toneMapped: false });
const FLOOR_MAT = new THREE.MeshBasicMaterial({ color: '#FF2E63', transparent: true, opacity: 0.85, depthWrite: false, toneMapped: false });

/** A white "glitch mask": a skull-ish face with slanted red eyes and a broken scanline. Billboarded so it always reads. */
let maskTex: THREE.Texture | null = null;
function maskTexture() {
  if (maskTex) return maskTex;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FF2E63';
  g.beginPath();
  g.roundRect(14, 10, 100, 112, [44, 44, 30, 30]);
  g.fill();
  g.fillStyle = '#FFFFFF';
  g.beginPath();
  g.roundRect(22, 18, 84, 96, [38, 38, 24, 24]);
  g.fill();
  g.fillStyle = '#FF2E63';
  // eyes
  g.beginPath();
  g.moveTo(32, 50);
  g.lineTo(58, 60);
  g.lineTo(54, 74);
  g.lineTo(32, 66);
  g.fill();
  g.beginPath();
  g.moveTo(96, 50);
  g.lineTo(70, 60);
  g.lineTo(74, 74);
  g.lineTo(96, 66);
  g.fill();
  // teeth / scanline
  g.fillStyle = '#1D1640';
  for (let i = 0; i < 4; i++) g.fillRect(40 + i * 13, 90, 8, 12);
  g.fillStyle = '#00E5FF';
  g.fillRect(22, 80, 50, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  maskTex = t;
  return t;
}
let maskMat: THREE.SpriteMaterial | null = null;
const getMaskMat = () => (maskMat ??= new THREE.SpriteMaterial({ map: maskTexture(), toneMapped: false }));

const cloakGeom = new THREE.ConeGeometry(0.29, 0.62, 7, 1);
const hoodGeom = new THREE.SphereGeometry(0.185, 9, 7);
const cloakRim = hull(cloakGeom, [0, 0, 0], 0.035);
const hoodRim = hull(hoodGeom, [0, 0, 0], 0.035);
const pixGeom = new THREE.BoxGeometry(0.07, 0.07, 0.07);
const floorRing = new THREE.RingGeometry(0.62, 0.7, 6, 1).rotateZ(Math.PI / 6).rotateX(-Math.PI / 2);

const HOP_T = 0.5 * (REDUCED_MOTION ? 0.4 : 1);
const HACK_Y = 0.02;
const BEHIND = -0.5;

/** Where the Hack stands on a tile: behind the number token so the blocked number stays readable. */
export const hackSpot = (hex: Hex, out: THREE.Vector3) => out.set(hex.x, 0.28 + HACK_Y, hex.y + (hex.demand == null ? 0 : BEHIND));

export function TheHack({ hex }: { hex: Hex }) {
  const root = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const split = useRef<THREE.Group>(null);
  const pix = useRef<THREE.Group>(null);
  const ring = useRef<THREE.Mesh>(null);
  const from = useRef(new THREE.Vector3());
  const to = useRef(new THREE.Vector3());
  const cur = useRef<THREE.Vector3 | null>(null);
  const hopT = useRef(-1);
  const impact = useRef(0);
  const ringIn = useRef(1);

  if (!cur.current) cur.current = hackSpot(hex, new THREE.Vector3());

  useEffect(() => {
    const target = hackSpot(hex, to.current);
    if (cur.current!.distanceToSquared(target) < 1e-4) return;
    from.current.copy(cur.current!);
    hopT.current = 0;
    ringIn.current = 0;
  }, [hex.x, hex.y, hex.demand]); // eslint-disable-line react-hooks/exhaustive-deps

  useFrame(({ clock }, rawDt) => {
    const r = root.current;
    const b = body.current;
    if (!r || !b) return;
    const dt = Math.min(rawDt, 1 / 20);
    const time = clock.elapsedTime;
    const c = cur.current!;
    let sy = 1;
    let sxz = 1;
    let lift = 0;
    if (hopT.current >= 0) {
      hopT.current += dt;
      const k = clamp01(hopT.current / HOP_T);
      c.lerpVectors(from.current, to.current, k);
      const d = Math.hypot(to.current.x - from.current.x, to.current.z - from.current.z);
      lift = 4 * (0.6 + d * 0.2) * k * (1 - k);
      b.rotation.y = k * Math.PI * 2;
      sy = 1 + 0.25 * Math.sin(k * Math.PI);
      sxz = 1 - 0.12 * Math.sin(k * Math.PI);
      if (k >= 1) {
        hopT.current = -1;
        impact.current = 1;
        b.rotation.y = 0;
        spawnEffect('glitch', c.x, 0.28, c.z);
      }
    }
    if (impact.current > 0) {
      impact.current = Math.max(0, impact.current - dt / (0.32 * MOTION));
      const w = dampedWave(1 - impact.current, 2);
      sy *= 1 - 0.3 * w;
      sxz *= 1 + 0.2 * w;
    }
    // idle: slow hover, rare glitch twitches (constant right after landing)
    const hover = REDUCED_MOTION ? 0 : 0.03 + Math.sin(time * 2.2) * 0.03;
    const glitch = !REDUCED_MOTION && hopT.current < 0 && (impact.current > 0.4 || Math.random() < 0.03);
    r.position.set(c.x + (glitch ? (Math.random() - 0.5) * 0.06 : 0), c.y + lift + hover, c.z);
    b.scale.set(sxz, sy, sxz);
    if (split.current) {
      split.current.visible = glitch;
      if (glitch) split.current.scale.set(sxz, sy, sxz);
    }
    if (pix.current) pix.current.rotation.y = -time * 1.4;
    // floor ring: sits on the blocked tile, grows in after a landing, breathes softly
    if (ring.current) {
      if (hopT.current < 0 && ringIn.current < 1) ringIn.current = Math.min(1, ringIn.current + dt / (0.3 * MOTION));
      const show = hopT.current < 0;
      ring.current.visible = show;
      ring.current.position.set(hex.x, 0.3, hex.y);
      ring.current.scale.setScalar(0.6 + 0.4 * ringIn.current);
      FLOOR_MAT.opacity = (REDUCED_MOTION ? 0.8 : 0.65 + 0.25 * Math.sin(time * 3)) * ringIn.current;
    }
  });

  return (
    <>
      <mesh ref={ring} geometry={floorRing} material={FLOOR_MAT} renderOrder={2} />
      <group ref={root} position={cur.current.toArray()}>
        <group ref={body}>
          <mesh geometry={cloakGeom} material={HACK_DARK} position={[0, 0.31, 0]} castShadow />
          <mesh geometry={cloakRim} material={HACK_RIM} position={[0, 0.31, 0]} />
          <mesh geometry={hoodGeom} material={HACK_HOOD} position={[0, 0.64, -0.01]} castShadow />
          <mesh geometry={hoodRim} material={HACK_RIM} position={[0, 0.64, -0.01]} />
          <sprite material={getMaskMat()} position={[0, 0.64, 0.17]} scale={[0.27, 0.27, 1]} />
        </group>
        {/* RGB split ghosts, only on glitch frames */}
        <group ref={split} visible={false}>
          <mesh geometry={cloakGeom} material={SPLIT_R} position={[-0.07, 0.31, 0]} />
          <mesh geometry={hoodGeom} material={SPLIT_C} position={[0.07, 0.66, -0.01]} />
        </group>
        <group ref={pix} position={[0, 0.36, 0]}>
          <mesh geometry={pixGeom} material={HACK_PIX} position={[0.42, 0.14, 0]} />
          <mesh geometry={pixGeom} material={HACK_PIX} position={[-0.32, 0.34, 0.22]} scale={0.7} />
          <mesh geometry={pixGeom} material={HACK_PIX} position={[-0.12, -0.05, -0.4]} scale={0.85} />
        </group>
      </group>
    </>
  );
}
