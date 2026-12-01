import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import type { Resource } from '../../game/types';
import { INK } from '../theme';
import { iconDataUrl } from '../icons';
import { TOP } from './common';
import { MOTION, REDUCED_MOTION, clamp01, easeOutBack, easeOutCubic } from './motion';

export interface Floater {
  key: string;
  x: number;
  z: number;
  res: Resource;
  n: number;
  delay: number;
  /** Seat colour of the player who earns it: the chip's ring. */
  color?: string;
  /** Hex centre to flash a pulse on (only set on the first chip of each producing tile). */
  pulse?: { x: number; z: number };
}

// ---------- chip texture: resource icon on a white disc ringed in the earner's colour ----------

const chipCache = new Map<string, THREE.Texture>();
function chipTexture(res: Resource, color: string): THREE.Texture {
  const key = `${res}|${color}`;
  let t = chipCache.get(key);
  if (t) return t;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const disc = () => {
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = INK;
    g.beginPath();
    g.arc(64, 64, 63, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = color;
    g.beginPath();
    g.arc(64, 64, 58, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#FFFFFF';
    g.beginPath();
    g.arc(64, 64, 46, 0, Math.PI * 2);
    g.fill();
  };
  disc();
  const img = new Image();
  img.onload = () => {
    disc();
    g.drawImage(img, 30, 30, 68, 68);
    tex.needsUpdate = true;
  };
  img.src = iconDataUrl(res);
  chipCache.set(key, tex);
  return tex;
}

// ---------- tile pulse ----------

const pulseGeom = new THREE.RingGeometry(0.78, 0.98, 6, 1);
pulseGeom.rotateZ(Math.PI / 6);
pulseGeom.rotateX(-Math.PI / 2);

const RISE_T = 0.8 * (REDUCED_MOTION ? 0.6 : 1);
const PULSE_T = 0.5 * MOTION;
const RISE = REDUCED_MOTION ? 0.45 : 1.05;
const SIZE = 0.5;

/** A resource chip that pops out of the producing tile and rises (~800ms), with a soft tile pulse. */
export function FloaterSprite({ f, onDone }: { f: Floater; onDone: () => void }) {
  const ref = useRef<THREE.Sprite>(null);
  const mat = useRef<THREE.SpriteMaterial>(null);
  const ring = useRef<THREE.Mesh>(null);
  const ringMat = useRef<THREE.MeshBasicMaterial>(null);
  const t = useRef(-f.delay);
  const done = useRef(false);
  useFrame((_, rawDt) => {
    t.current += Math.min(rawDt, 1 / 20);
    const s = ref.current;
    if (!s || !mat.current || done.current) return;
    const tt = t.current;
    if (ring.current && ringMat.current) {
      const k = clamp01(tt / PULSE_T);
      ring.current.visible = tt >= 0 && k < 1;
      ring.current.scale.setScalar(0.82 + 0.2 * easeOutCubic(k));
      ringMat.current.opacity = 0.75 * (1 - k);
    }
    if (tt < 0) {
      s.visible = false;
      return;
    }
    s.visible = true;
    const k = clamp01(tt / RISE_T);
    const pop = easeOutBack(clamp01(tt / 0.16), 2.2);
    const sc = SIZE * pop * (1 - 0.15 * k);
    s.scale.set(sc, sc, sc);
    s.position.set(f.x, TOP + 0.42 + RISE * easeOutCubic(k), f.z);
    mat.current.opacity = k < 0.7 ? 1 : 1 - (k - 0.7) / 0.3;
    if (k >= 1 && tt >= PULSE_T) {
      done.current = true;
      onDone();
    }
  });
  return (
    <>
      <sprite ref={ref} position={[f.x, TOP + 0.42, f.z]} visible={false} renderOrder={10}>
        <spriteMaterial ref={mat} map={chipTexture(f.res, f.color || '#FFFFFF')} transparent depthTest={false} depthWrite={false} />
      </sprite>
      {f.pulse && (
        <mesh ref={ring} geometry={pulseGeom} position={[f.pulse.x, TOP + 0.03, f.pulse.z]} renderOrder={2}>
          <meshBasicMaterial ref={ringMat} color="#FFFBE6" transparent opacity={0} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </>
  );
}
