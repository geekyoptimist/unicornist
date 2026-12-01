import * as THREE from 'three';
import { pips } from '../../game/board';
import type { SectorType } from '../../game/types';
import { INK, SECTOR_COLOR, SECTOR_DARK, SECTOR_LIGHT } from '../theme';
import { iconDataUrl } from '../icons';

export const TILE_H = 0.28;
export const TOP = TILE_H;

// ---------- textures ----------

export const texCache = new Map<string, THREE.Texture>();

/** Canvas text drawn before the web font arrives falls back to system-ui; redraw once it is ready. */
function afterFonts(redraw: () => void) {
  const fonts = typeof document !== 'undefined' ? document.fonts : undefined;
  if (!fonts || fonts.check('800 40px "Bricolage Grotesque"')) return;
  fonts.load('800 40px "Bricolage Grotesque"').then(redraw, () => {});
}
export function tokenTexture(n: number): THREE.Texture {
  const key = `tok${n}`;
  if (texCache.has(key)) return texCache.get(key)!;
  const S = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  const hot = n === 6 || n === 8;
  const t = new THREE.CanvasTexture(c);
  const draw = () => {
    // cream face with a soft inner ring
    const grad = g.createRadialGradient(S / 2, S / 2 - 40, 40, S / 2, S / 2, S / 2);
    grad.addColorStop(0, '#FFFDF6');
    grad.addColorStop(1, '#F6EBD3');
    g.fillStyle = grad;
    g.fillRect(0, 0, S, S);
    g.lineWidth = 10;
    g.strokeStyle = hot ? 'rgba(215,38,61,0.35)' : 'rgba(29,22,64,0.18)';
    g.beginPath();
    g.arc(S / 2, S / 2, S / 2 - 34, 0, Math.PI * 2);
    g.stroke();
    const col = hot ? '#D7263D' : INK;
    g.fillStyle = col;
    g.font = `800 ${n >= 10 ? 236 : 280}px "Bricolage Grotesque", system-ui, sans-serif`;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(String(n), S / 2, S / 2 - 40);
    // Pips: big enough to count on a phone (the disc is ~30 px there)
    const p = pips(n);
    const gap = 48;
    const w = (p - 1) * gap;
    for (let i = 0; i < p; i++) {
      g.beginPath();
      g.arc(S / 2 - w / 2 + i * gap, S / 2 + 140, 20, 0, Math.PI * 2);
      g.fill();
    }
    t.needsUpdate = true;
  };
  draw();
  afterFonts(draw);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  texCache.set(key, t);
  return t;
}

/** Harbor sign: ratio on the left, resource icon (or "any") on the right. */
export function portTexture(kind: SectorType | 'any', ratio: number): THREE.Texture {
  const key = `port${kind}${ratio}`;
  if (texCache.has(key)) return texCache.get(key)!;
  const W = 320;
  const H = 160;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  const any = kind === 'any';
  const draw = (img?: HTMLImageElement) => {
    g.clearRect(0, 0, W, H);
    g.fillStyle = '#FFFDF6';
    g.strokeStyle = INK;
    g.lineWidth = 9;
    g.beginPath();
    g.roundRect(6, 6, W - 12, H - 12, 34);
    g.fill();
    g.stroke();
    g.fillStyle = INK;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 82px "Bricolage Grotesque", system-ui, sans-serif';
    g.fillText(`${ratio}:1`, 112, H / 2 + 4);
    // right badge
    const cx = 236;
    const cy = H / 2;
    g.beginPath();
    g.arc(cx, cy, 56, 0, Math.PI * 2);
    g.fillStyle = any ? '#E4DAFF' : SECTOR_LIGHT[kind as SectorType];
    g.fill();
    g.lineWidth = 6;
    g.strokeStyle = any ? INK : SECTOR_DARK[kind as SectorType];
    g.stroke();
    if (any) {
      // "any": a ring of all five resource colours around the word
      const cols = Object.values(SECTOR_COLOR).slice(0, 5);
      for (let i = 0; i < 5; i++) {
        g.beginPath();
        g.arc(cx, cy, 50, -Math.PI / 2 + (i * 2 * Math.PI) / 5, -Math.PI / 2 + ((i + 1) * 2 * Math.PI) / 5);
        g.lineWidth = 12;
        g.strokeStyle = cols[i];
        g.stroke();
      }
      g.beginPath();
      g.arc(cx, cy, 44, 0, Math.PI * 2);
      g.fillStyle = '#FFFDF6';
      g.fill();
      g.fillStyle = INK;
      g.font = '800 46px "Bricolage Grotesque", system-ui, sans-serif';
      g.fillText('any', cx, cy - 2);
    } else if (img) g.drawImage(img, cx - 42, cy - 42, 84, 84);
    t.needsUpdate = true;
  };
  let icon: HTMLImageElement | undefined;
  draw();
  afterFonts(() => draw(icon));
  if (!any) {
    const img = new Image();
    img.onload = () => {
      icon = img;
      draw(img);
    };
    img.src = iconDataUrl(kind as SectorType);
  }
  texCache.set(key, t);
  return t;
}

/** "FOR LEASE" board for the Empty tile. */
export function leaseTexture(): THREE.Texture {
  const key = 'lease';
  if (texCache.has(key)) return texCache.get(key)!;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  const t = new THREE.CanvasTexture(c);
  const draw = () => {
    g.fillStyle = '#FFFDF6';
    g.fillRect(0, 0, 256, 128);
    g.strokeStyle = '#D7263D';
    g.lineWidth = 12;
    g.strokeRect(6, 6, 244, 116);
    g.fillStyle = '#D7263D';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '800 44px "Bricolage Grotesque", system-ui, sans-serif';
    g.fillText('FOR', 128, 42);
    g.fillText('LEASE', 128, 88);
    t.needsUpdate = true;
  };
  draw();
  afterFonts(draw);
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
