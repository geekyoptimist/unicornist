import { ThreeEvent, useFrame } from '@react-three/fiber';
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { INK } from '../theme';
import { TOP } from './common';
import { REDUCED_MOTION } from './motion';
import { FUNDING, FUNDING_SCALE, HORN_TILT, HORN_X, HORN_Y, HORN_Z, ROAD, ROAD_LEN, ROAD_R, UNICORN, hornGeom } from './pieces';

// Build targets. Calm by default (a soft breathing ring in the builder's colour, all in sync),
// obvious on hover (a ghost of the piece you'd build), and with big invisible hit areas for fingers.

// ---------- shared geometry ----------

const discGeom = new THREE.CircleGeometry(0.12, 28).rotateX(-Math.PI / 2);
const ringGeom = new THREE.RingGeometry(0.12, 0.185, 32).rotateX(-Math.PI / 2);
const inkRingGeom = new THREE.RingGeometry(0.185, 0.215, 32).rotateX(-Math.PI / 2);
const haloGeom = new THREE.RingGeometry(0.88, 1, 32).rotateX(-Math.PI / 2);
const baseRingGeom = new THREE.RingGeometry(0.34, 0.41, 36).rotateX(-Math.PI / 2);
const baseInkGeom = new THREE.RingGeometry(0.41, 0.435, 36).rotateX(-Math.PI / 2);
const vHitGeom = new THREE.CylinderGeometry(0.46, 0.46, 0.7, 10); // neighbours are 1 apart: as big as it can be without overlap
const eHitGeom = new THREE.BoxGeometry(0.64, 0.45, 0.46);
const roadOutline = new THREE.CapsuleGeometry(ROAD_R + 0.03, ROAD_LEN - 2 * ROAD_R + 0.03, 3, 8).rotateZ(Math.PI / 2);

// ---------- shared materials (one set per builder colour, pulsed once per frame) ----------

const hitMat = new THREE.MeshBasicMaterial({ visible: false });
const whiteMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.7, depthWrite: false });
const inkMat = new THREE.MeshBasicMaterial({ color: INK, transparent: true, opacity: 0.4, depthWrite: false });
const hoverMat = new THREE.MeshBasicMaterial({ color: '#FFF27A', depthWrite: false, transparent: true, opacity: 1 });
const hoverOutlineMat = new THREE.MeshBasicMaterial({ color: '#FFF27A', side: THREE.BackSide, depthWrite: false });

interface MarkerMats {
  ring: THREE.MeshBasicMaterial;
  halo: THREE.MeshBasicMaterial;
  ghost: THREE.MeshStandardMaterial;
  ghostHover: THREE.MeshStandardMaterial;
  /** Phones: an outline in the builder's colour around a solid white bar (much easier to spot than the ghost). */
  outline: THREE.MeshBasicMaterial;
}
const bigFillMat = new THREE.MeshBasicMaterial({ color: '#FFFFFF', transparent: true, opacity: 0.95, depthWrite: false });
const sets = new Map<string, MarkerMats>();
function matsFor(color: string): MarkerMats {
  let s = sets.get(color);
  if (!s) {
    s = {
      ring: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.92, depthWrite: false }),
      halo: new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.4, depthWrite: false }),
      ghost: new THREE.MeshStandardMaterial({ color, vertexColors: true, flatShading: true, transparent: true, opacity: 0.45, depthWrite: false }),
      ghostHover: new THREE.MeshStandardMaterial({ color, vertexColors: true, flatShading: true, transparent: true, opacity: 0.6, depthWrite: false, emissive: color, emissiveIntensity: 0.25 }),
      outline: new THREE.MeshBasicMaterial({ color, side: THREE.BackSide, depthWrite: false }),
    };
    sets.set(color, s);
  }
  return s;
}

const PERIOD = 1.6; // seconds per breath: calm, not blinking
let lastPulse = -1;
/** 0..1 phase of the shared breath; also updates every shared marker material once per frame. */
let phase = 0;
function pulse(time: number) {
  if (time === lastPulse) return;
  lastPulse = time;
  phase = REDUCED_MOTION ? 0.5 : (time % PERIOD) / PERIOD;
  const breath = 0.5 - 0.5 * Math.cos(phase * Math.PI * 2);
  for (const s of sets.values()) {
    s.halo.opacity = REDUCED_MOTION ? 0.25 : 0.55 * (1 - phase);
    s.ghost.opacity = 0.48 + 0.24 * breath;
  }
  bigFillMat.opacity = REDUCED_MOTION ? 0.95 : 0.72 + 0.28 * breath;
}
const haloScale = () => (REDUCED_MOTION ? 0.3 : 0.2 + 0.2 * (1 - (1 - phase) * (1 - phase)));

function useHover() {
  const [hover, setHover] = useState(false);
  useEffect(
    () => () => {
      document.body.style.cursor = '';
    },
    [],
  );
  const handlers = {
    onPointerOver: (e: ThreeEvent<PointerEvent>) => {
      e.stopPropagation();
      setHover(true);
      document.body.style.cursor = 'pointer';
    },
    onPointerOut: () => {
      setHover(false);
      document.body.style.cursor = '';
    },
  };
  return [hover, handlers] as const;
}

/**
 * A marker click and the canvas tap listener both see the same pointerup.
 * The canvas listener explains illegal taps ("Can't build there"). If it also
 * runs for a marker click, a legal placement shows that toast. `markPick`
 * lets the canvas listener skip the explanation when a marker already took the tap.
 */
let pickedAt = 0;
export function markPick() {
  pickedAt = performance.now();
}
/** True when a build marker took a tap in this gesture. The marker handler can run before the canvas listener samples the clock, so this is a short window, not a strict "after". */
export function pickedRecently(withinMs = 150) {
  return pickedAt > 0 && performance.now() - pickedAt < withinMs;
}

const pickHandler = (onPick?: () => void) =>
  onPick
    ? (e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        markPick();
        onPick();
      }
    : undefined;

/**
 * `onPick` is optional: on phones the board resolves taps to the nearest target itself (see Board3D `snap`),
 * and `big` scales the visible marker up so it reads on a ~340 px wide board.
 */
export function VertexMarker({ x, z, onPick, kind, color = '#FFFFFF', big }: { x: number; z: number; onPick?: () => void; kind?: 'funding' | 'unicorn'; color?: string; big?: boolean }) {
  const m = matsFor(color);
  const [hover, handlers] = useHover();
  const halo = useRef<THREE.Mesh>(null);
  const bob = useRef<THREE.Group>(null);
  const breathe = useRef<THREE.Group>(null);
  const upgrade = kind === 'unicorn';
  useFrame(({ clock }) => {
    pulse(clock.elapsedTime);
    if (halo.current) halo.current.scale.setScalar(upgrade ? haloScale() * 1.6 + 0.05 : haloScale());
    if (breathe.current) breathe.current.scale.setScalar((big && !upgrade ? 1.5 : 1) * (hover ? 1.15 : 1 + 0.06 * Math.sin(phase * Math.PI * 2)));
    if (bob.current) bob.current.position.y = 0.75 + (REDUCED_MOTION ? 0 : Math.sin(clock.elapsedTime * 2.4) * 0.05);
  });

  if (upgrade) {
    // An existing Funding: ring its base, float a gold horn above it, preview the HQ on hover.
    return (
      <group position={[x, TOP, z]} {...handlers} onClick={pickHandler(onPick)}>
        <group position={[0, 0.03, 0]} ref={breathe}>
          <mesh geometry={baseRingGeom} material={hover ? hoverMat : m.ring} renderOrder={4} />
          <mesh geometry={baseInkGeom} material={inkMat} renderOrder={4} />
        </group>
        <mesh ref={halo} geometry={haloGeom} material={m.halo} position={[0, 0.025, 0]} renderOrder={3} />
        {hover ? (
          <group scale={1.04}>
            <mesh geometry={UNICORN.colour} material={m.ghostHover} renderOrder={5} />
            <mesh geometry={hornGeom} material={hoverMat} position={[HORN_X, HORN_Y, HORN_Z]} rotation={[HORN_TILT, 0, 0]} renderOrder={5} />
          </group>
        ) : (
          <group ref={bob} position={[HORN_X, 0.75, HORN_Z]} scale={0.8}>
            <mesh geometry={hornGeom} material={hoverMat} renderOrder={5} />
          </group>
        )}
        <mesh geometry={vHitGeom} material={hitMat} position={[0, 0.4, 0]} scale={[0.95, 1.4, 0.95]} />
      </group>
    );
  }

  return (
    <group position={[x, TOP, z]} {...handlers} onClick={pickHandler(onPick)}>
      {/* sits just above road height so it never hides under a Feature */}
      <group position={[0, 0.19, 0]} ref={breathe}>
        <mesh geometry={discGeom} material={hover ? m.ring : whiteMat} renderOrder={4} />
        <mesh geometry={ringGeom} material={hover ? hoverMat : m.ring} renderOrder={4} />
        <mesh geometry={inkRingGeom} material={inkMat} renderOrder={4} />
      </group>
      <mesh ref={halo} geometry={haloGeom} material={m.halo} position={[0, 0.185, 0]} renderOrder={3} />
      {hover && <mesh geometry={FUNDING.colour} material={m.ghostHover} scale={FUNDING_SCALE} renderOrder={5} />}
      <mesh geometry={vHitGeom} material={hitMat} position={[0, 0.25, 0]} />
    </group>
  );
}

export function EdgeMarker({ x, z, angle, len, onPick, color = '#FFFFFF', big }: { x: number; z: number; angle: number; len: number; onPick?: () => void; color?: string; big?: boolean }) {
  const m = matsFor(color);
  const [hover, handlers] = useHover();
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    pulse(clock.elapsedTime);
    const g = ref.current;
    if (!g) return;
    g.position.y = ROAD_R * 0.92 + (hover ? 0.07 : 0.02);
    const s = hover ? 1.06 : 1;
    const k = big ? 1.5 : 1; // thicker on phones
    g.scale.set(((len * 0.78) / ROAD_LEN) * s, s * k, s * k);
  });
  return (
    <group position={[x, TOP, z]} rotation={[0, angle, 0]} {...handlers} onClick={pickHandler(onPick)}>
      <group ref={ref} position={[0, ROAD_R, 0]}>
        <mesh geometry={ROAD.colour} material={hover ? m.ghostHover : bigFillMat} renderOrder={5} />
        <mesh geometry={roadOutline} material={hover ? hoverOutlineMat : m.outline} renderOrder={4} />
      </group>
      <mesh geometry={eHitGeom} material={hitMat} position={[0, 0.2, 0]} scale={[len, 1, 1]} />
    </group>
  );
}
