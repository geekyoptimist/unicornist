import * as THREE from 'three';
import { pips } from '../../game/board';
import type { SectorType } from '../../game/types';
import { INK } from '../theme';
import { iconDataUrl } from '../icons';

export const TILE_H = 0.28;
export const TOP = TILE_H;

// ---------- textures ----------

export const texCache = new Map<string, THREE.Texture>();
export function tokenTexture(n: number): THREE.Texture {
  const key = `tok${n}`;
  if (texCache.has(key)) return texCache.get(key)!;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FFFBF2';
  g.beginPath();
  g.arc(128, 128, 124, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 10;
  g.strokeStyle = INK;
  g.stroke();
  const hot = n === 6 || n === 8;
  g.fillStyle = hot ? '#D7263D' : INK;
  g.font = `800 ${hot ? 128 : 116}px "Bricolage Grotesque", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 128, 116);
  const p = pips(n);
  const w = (p - 1) * 22;
  for (let i = 0; i < p; i++) {
    g.beginPath();
    g.arc(128 - w / 2 + i * 22, 196, 8, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

export function labelTexture(text: string, sub: string, bg: string, fg = INK): THREE.Texture {
  const key = `lbl${text}|${sub}|${bg}`;
  if (texCache.has(key)) return texCache.get(key)!;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const r = 28;
  g.fillStyle = bg;
  g.strokeStyle = INK;
  g.lineWidth = 8;
  g.beginPath();
  g.roundRect(6, 6, 244, 116, r);
  g.fill();
  g.stroke();
  g.fillStyle = fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '800 54px "Bricolage Grotesque", system-ui, sans-serif';
  g.fillText(text, 128, sub ? 48 : 64);
  if (sub) {
    g.font = '600 30px "Bricolage Grotesque", system-ui, sans-serif';
    g.fillText(sub, 128, 94);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(key, t);
  return t;
}

/** A resource icon in a white ink-ringed disc, drawn from the same SVG the UI uses. */
export function iconTexture(r: SectorType): THREE.Texture {
  const key = `ico${r}`;
  if (texCache.has(key)) return texCache.get(key)!;
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const disc = () => {
    g.clearRect(0, 0, 128, 128);
    g.fillStyle = '#FFFFFF';
    g.strokeStyle = INK;
    g.lineWidth = 7;
    g.beginPath();
    g.arc(64, 64, 58, 0, Math.PI * 2);
    g.fill();
    g.stroke();
  };
  disc();
  const img = new Image();
  img.onload = () => {
    disc();
    g.drawImage(img, 22, 22, 84, 84);
    t.needsUpdate = true;
  };
  img.src = iconDataUrl(r);
  texCache.set(key, t);
  return t;
}

/** A mesh with a thin ink outline (an inverted hull), so pieces read on every tile colour. */
export function Inked({ children, color, position, rotation, k = 1.14, roughness = 0.4 }: { children: React.ReactElement; color: string; position?: [number, number, number]; rotation?: [number, number, number]; k?: number; roughness?: number }) {
  return (
    <group position={position} rotation={rotation}>
      <mesh castShadow>
        {children}
        <meshStandardMaterial color={color} roughness={roughness} />
      </mesh>
      <mesh scale={k}>
        {children}
        <meshBasicMaterial color={INK} side={THREE.BackSide} />
      </mesh>
    </group>
  );
}

export function seeded(n: number) {
  let s = (n * 2654435761) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
