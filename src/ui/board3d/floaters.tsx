import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import type { Resource } from '../../game/types';
import { INK } from '../theme';
import { iconDataUrl } from '../icons';
import { TOP } from './common';
import { REDUCED_MOTION, clamp01, easeOutBack, easeOutCubic } from './motion';

export interface Floater {
  key: string;
  x: number;
  z: number;
  res: Resource;
  n: number;
  delay: number;
  /** Seat colour of the player who earns it: the chip's ring. */
  color?: string;
  /** Who earns it: sent with the `uni:income` event when the chip finishes. */
  pid?: string;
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

const RISE_T = 0.65 * (REDUCED_MOTION ? 0.6 : 1);
const RISE = REDUCED_MOTION ? 0.4 : 0.95;
const SIZE = 0.68;

// scratch vectors for the hand-off projection (no per-frame allocation)
const _p = new THREE.Vector3();
const _cam = new THREE.Vector3();

/**
 * A resource chip that pops out of the producing tile and rises (~650ms). When it finishes it fires
 * `window` CustomEvent 'uni:income' {res, n, playerId, x, y, size}: (x, y) is the chip's on-screen centre
 * in CSS px and `size` its on-screen diameter, so the HUD can fly a DOM copy of it into the hand from there.
 * Chips with an earner don't fade: the DOM copy takes over exactly where the sprite stops.
 */
export function FloaterSprite({ f, onDone }: { f: Floater; onDone: () => void }) {
  const ref = useRef<THREE.Sprite>(null);
  const mat = useRef<THREE.SpriteMaterial>(null);
  const t = useRef(-f.delay);
  const done = useRef(false);
  const handoff = f.pid != null;
  useFrame(({ camera, gl }, rawDt) => {
    t.current += Math.min(rawDt, 1 / 20);
    const s = ref.current;
    if (!s || !mat.current || done.current) return;
    const tt = t.current;
    if (tt < 0) {
      s.visible = false;
      return;
    }
    s.visible = true;
    const k = clamp01(tt / RISE_T);
    const pop = easeOutBack(clamp01(tt / 0.14), 2.2);
    const sc = SIZE * pop * (1 - 0.12 * k);
    s.scale.set(sc, sc, sc);
    s.position.set(f.x, TOP + 0.45 + RISE * easeOutCubic(k), f.z);
    mat.current.opacity = handoff || k < 0.75 ? 1 : 1 - (k - 0.75) / 0.25;
    if (k >= 1) {
      done.current = true;
      s.visible = false;
      // Project the chip's centre (and its size) to CSS px for the HUD's flight into the hand.
      const r = gl.domElement.getBoundingClientRect();
      _p.copy(s.position).project(camera);
      const x = r.left + ((_p.x + 1) / 2) * r.width;
      const y = r.top + ((1 - _p.y) / 2) * r.height;
      const dist = _cam.setFromMatrixPosition(camera.matrixWorld).distanceTo(s.position);
      const fov = ((camera as THREE.PerspectiveCamera).fov ?? 38) * (Math.PI / 180);
      const size = (sc / (2 * Math.tan(fov / 2) * dist)) * r.height;
      window.dispatchEvent(new CustomEvent('uni:income', { detail: { res: f.res, n: f.n, playerId: f.pid, x, y, size } }));
      onDone();
    }
  });
  return (
    <sprite ref={ref} position={[f.x, TOP + 0.45, f.z]} visible={false} renderOrder={10}>
      <spriteMaterial ref={mat} map={chipTexture(f.res, f.color || '#FFFFFF')} transparent depthTest={false} depthWrite={false} />
    </sprite>
  );
}
