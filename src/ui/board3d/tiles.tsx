import { useFrame } from '@react-three/fiber';
import { memo, useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Hex } from '../../game/types';
import { INK } from '../theme';
import { TOP, iconTexture, leaseTexture, tokenTexture } from './common';
import { ICON_POS, LEASE_SIGN, dimTerrainMaterial, hackedTerrainMaterial, terrainMaterial, tileGeometry, uTime } from './terrain';
import { markPick } from './markers';

// ---------- shared token geometry/materials (module singletons) ----------

const TOKEN_R = 0.36;
const TOKEN_H = 0.075;
/** Beveled disc rim; the textured face sits on top. */
const tokenRimGeo = new THREE.LatheGeometry(
  [
    new THREE.Vector2(0.0, 0),
    new THREE.Vector2(TOKEN_R - 0.02, 0),
    new THREE.Vector2(TOKEN_R + 0.008, 0.02),
    new THREE.Vector2(TOKEN_R + 0.008, TOKEN_H - 0.025),
    new THREE.Vector2(TOKEN_R - 0.012, TOKEN_H),
    new THREE.Vector2(0.0, TOKEN_H),
  ],
  40,
);
const tokenRimMat = new THREE.MeshStandardMaterial({ color: INK, roughness: 0.55 });
const tokenFaceGeo = new THREE.CircleGeometry(TOKEN_R - 0.012, 48).rotateX(-Math.PI / 2);
const tokenFaceMats = new Map<number, THREE.Material>();
function tokenFaceMat(n: number) {
  let m = tokenFaceMats.get(n);
  if (!m) {
    const t = tokenTexture(n);
    m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.7, emissive: '#FFFFFF', emissiveMap: t, emissiveIntensity: 0.28 });
    tokenFaceMats.set(n, m);
  }
  return m;
}

const iconMats = new Map<string, THREE.SpriteMaterial>();
function iconMat(sector: Hex['sector']) {
  let m = iconMats.get(sector);
  if (!m) {
    m = new THREE.SpriteMaterial({ map: iconTexture(sector), depthWrite: false });
    iconMats.set(sector, m);
  }
  return m;
}

const leaseGeo = new THREE.BoxGeometry(0.5, 0.25, 0.03);
const leaseMats = (() => {
  const side = new THREE.MeshStandardMaterial({ color: '#8A5A2B', roughness: 0.8 });
  let face: THREE.Material | null = null;
  return () => {
    if (!face) face = new THREE.MeshStandardMaterial({ map: leaseTexture(), roughness: 0.7 });
    return [side, side, side, side, face, side];
  };
})();

// ---------- state overlays ----------

const hexRingGeo = (inner: number, outer: number) => new THREE.RingGeometry(inner, outer, 6, 1, Math.PI / 6).rotateX(-Math.PI / 2);
const pickRingGeo = hexRingGeo(0.84, 0.97);
const pickFillGeo = new THREE.CircleGeometry(0.93, 6, Math.PI / 6).rotateX(-Math.PI / 2);
const hackRingGeo = hexRingGeo(0.88, 0.97);
const hitGeo = new THREE.CylinderGeometry(1, 1, TOP + 0.4, 6).translate(0, (TOP + 0.4) / 2, 0);
const hitMat = new THREE.MeshBasicMaterial({ visible: false });

/** Vertical fade used by the pick beacon's walls. */
const beaconAlpha = (() => {
  const c = document.createElement('canvas');
  c.width = 4;
  c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 0, 64);
  grad.addColorStop(0, '#000');
  grad.addColorStop(0.7, '#555');
  grad.addColorStop(1, '#FFF');
  g.fillStyle = grad;
  g.fillRect(0, 0, 4, 64);
  return new THREE.CanvasTexture(c);
})();
const beaconGeo = new THREE.CylinderGeometry(0.96, 0.96, 0.42, 6, 1, true).translate(0, 0.21, 0);

function PickOverlay({ hover, selected }: { hover: boolean; selected: boolean }) {
  const ring = useRef<THREE.MeshBasicMaterial>(null);
  const wall = useRef<THREE.MeshBasicMaterial>(null);
  const fill = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const k = 0.5 + 0.5 * Math.sin((uTime.value * Math.PI * 2) / 1.2);
    if (ring.current) ring.current.opacity = hover || selected ? 1 : 0.45 + 0.55 * k;
    if (wall.current) wall.current.opacity = hover || selected ? 0.75 : 0.3 + 0.35 * k;
    if (fill.current) fill.current.opacity = hover ? 0.28 : selected ? 0.22 : 0;
  });
  // valid Hack targets pulse red; hover/selected turn warm yellow
  const col = selected ? '#FFE94D' : hover ? '#FF8FA8' : '#FF2E63';
  return (
    <group position={[0, TOP, 0]}>
      <mesh geometry={pickRingGeo} position={[0, 0.03, 0]} renderOrder={2}>
        <meshBasicMaterial ref={ring} color={col} transparent depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh geometry={beaconGeo} position={[0, -0.04, 0]} renderOrder={2}>
        <meshBasicMaterial ref={wall} color={col} alphaMap={beaconAlpha} transparent depthWrite={false} side={THREE.DoubleSide} toneMapped={false} />
      </mesh>
      <mesh geometry={pickFillGeo} position={[0, 0.02, 0]} renderOrder={1}>
        <meshBasicMaterial ref={fill} color={col} transparent depthWrite={false} toneMapped={false} />
      </mesh>
    </group>
  );
}

const _dir = new THREE.Vector3();
const rolledRingGeo = hexRingGeo(0.86, 0.97);
const haloGeo = new THREE.RingGeometry(TOKEN_R + 0.015, TOKEN_R + 0.085, 40).rotateX(-Math.PI / 2);

/** Gold rim on a tile that matches the roll: bright flash for ~600ms, then a calm breathing highlight. */
function RolledRing() {
  const ref = useRef<THREE.MeshBasicMaterial>(null);
  const t = useRef(0);
  useFrame((_, dt) => {
    t.current += dt;
    if (!ref.current) return;
    const flash = Math.max(0, 1 - t.current / 0.6);
    ref.current.opacity = 0.55 + 0.1 * Math.sin(uTime.value * 2.5) + 0.45 * flash;
  });
  return (
    <mesh geometry={rolledRingGeo} position={[0, TOP + 0.03, 0]} renderOrder={2}>
      <meshBasicMaterial ref={ref} color="#FFD23F" transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}
function RollHalo() {
  const ref = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    if (ref.current) ref.current.opacity = 0.75 + 0.2 * Math.sin(uTime.value * 2.5);
  });
  return (
    <mesh geometry={haloGeo} position={[0, 0.045, 0]} renderOrder={2}>
      <meshBasicMaterial ref={ref} color="#FFD23F" transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

function HackOverlay() {
  const ref = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(() => {
    const t = uTime.value;
    // flicker: mostly steady, occasional stutter
    if (ref.current) ref.current.opacity = 0.65 + 0.3 * Math.sin(t * 9) * (Math.sin(t * 23.7) > 0.6 ? 1.5 : 0.4);
  });
  return (
    <mesh geometry={hackRingGeo} position={[0, TOP + 0.012, 0]}>
      <meshBasicMaterial ref={ref} color="#FF2E63" transparent depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

// ---------- tile ----------

export const Tile = memo(function Tile({
  hex,
  pickable,
  selected,
  onPick,
  hacked,
  rolled = false,
  dimmed = false,
}: {
  hex: Hex;
  pickable: boolean;
  selected: boolean;
  onPick?: () => void;
  hacked: boolean;
  /** This tile's number matches the current quarter's roll: pulse once, then stay highlighted. */
  rolled?: boolean;
  /** A hex pick is active and this tile is not a valid target. */
  dimmed?: boolean;
}) {
  const [hover, setHover] = useState(false);
  const lift = useRef(0);
  const ref = useRef<THREE.Group>(null);
  const token = useRef<THREE.Group>(null);
  const rollT = useRef(-1);
  useEffect(() => {
    rollT.current = rolled ? 0 : -1;
  }, [rolled]);
  useFrame(({ camera }, dt) => {
    // number disc: stays flat but turns with the camera so the number always reads upright
    let pop = 0;
    if (rollT.current >= 0 && rollT.current < 0.6) {
      rollT.current += dt;
      pop = Math.sin(Math.PI * Math.min(1, rollT.current / 0.25));
    }
    if (token.current) {
      camera.getWorldDirection(_dir);
      token.current.rotation.y = Math.atan2(-_dir.x, -_dir.z);
      token.current.scale.setScalar(1 + 0.25 * pop);
    }
    const target = pickable ? (hover ? 0.16 : 0.07) : rolled ? 0.05 + 0.06 * pop : 0;
    if (Math.abs(target - lift.current) < 1e-4) return;
    lift.current += (target - lift.current) * Math.min(1, dt * 12);
    if (ref.current) ref.current.position.y = lift.current;
  });
  const geo = tileGeometry(hex.sector, hex.id);
  const interactive = pickable && !!onPick;
  return (
    <group position={[hex.x, 0, hex.y]}>
      <group ref={ref}>
        <mesh geometry={geo} material={hacked ? hackedTerrainMaterial : dimmed ? dimTerrainMaterial : terrainMaterial} castShadow receiveShadow />
        {interactive && (
          <mesh
            geometry={hitGeo}
            material={hitMat}
            onPointerOver={(e) => {
              e.stopPropagation();
              setHover(true);
              document.body.style.cursor = 'pointer';
            }}
            onPointerOut={() => {
              setHover(false);
              document.body.style.cursor = '';
            }}
            onClick={(e) => {
              e.stopPropagation();
              markPick();
              onPick!();
            }}
          />
        )}
        {hex.sector === 'saturated' && (
          <mesh geometry={leaseGeo} material={leaseMats()} position={[LEASE_SIGN[0], TOP + 0.3, LEASE_SIGN[1] + 0.025]} rotation={[-0.15, 0.35, 0.03]} castShadow />
        )}
        {hex.sector !== 'saturated' && <sprite material={iconMat(hex.sector)} position={[ICON_POS[0], TOP + 0.24, ICON_POS[1]]} scale={[0.34, 0.34, 1]} />}
        {hex.demand != null && (
          <group ref={token} position={[0, TOP + 0.012, 0]}>
            {rolled && <RollHalo />}
            <mesh geometry={tokenRimGeo} material={tokenRimMat} castShadow />
            <mesh geometry={tokenFaceGeo} material={tokenFaceMat(hex.demand)} position={[0, TOKEN_H + 0.001, 0]} />
          </group>
        )}
        {(pickable || selected) && <PickOverlay hover={hover && pickable} selected={selected} />}
        {hacked && <HackOverlay />}
        {rolled && !pickable && <RolledRing />}
      </group>
    </group>
  );
});
