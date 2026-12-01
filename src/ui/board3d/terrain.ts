// Procedural low-poly terrain for the board: one merged, vertex-coloured mesh per tile (ground + props),
// all sharing a single material. Built once per (sector, hex id) and cached at module scope.
import * as THREE from 'three';
import type { SectorType } from '../../game/types';
import { SECTOR_DARK } from '../theme';
import { TOP, seeded } from './common';

// ---------- shared animation clock + materials ----------

/** Shared time uniform; advanced once per frame by <Ocean/>. */
export const uTime = { value: 0 };

/**
 * Vertex-coloured flat-shaded material with a tiny animation hook:
 * aAnim = (phase, hop amplitude, glow strength). Hacked variant desaturates and glitches.
 */
function makeTerrainMaterial(mode: 'normal' | 'hacked' | 'dim') {
  const hacked = mode === 'hacked';
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.84, metalness: 0 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec3 aAnim;\nuniform float uTime;\nvarying float vGlow;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        transformed.y += aAnim.y * abs(sin(uTime * 3.4 + aAnim.x));
        vGlow = aAnim.z * (0.6 + 0.4 * sin(uTime * 3.0 + aAnim.x * 2.0));
        ${
          hacked
            ? 'transformed.x += (step(0.9, fract(sin(floor(uTime * 8.0) * 12.9898 + floor(position.y * 18.0) * 78.233) * 43758.5453)) - 0.5) * 0.06 * step(0.0, sin(uTime*2.3));'
            : ''
        }`,
      );
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying float vGlow;')
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * vGlow;');
    if (mode === 'dim') {
      s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.rgb *= 0.55;\n#include <dithering_fragment>');
    }
    if (hacked) {
      s.fragmentShader = s.fragmentShader.replace(
        '#include <dithering_fragment>',
        `{
          vec3 c = gl_FragColor.rgb;
          float l = dot(c, vec3(0.299, 0.587, 0.114));
          c = mix(vec3(l), c, 0.18) * 0.48 + vec3(0.05, 0.02, 0.12);
          float b1 = step(0.955, fract(gl_FragCoord.y * 0.021 - uTime * 0.6));
          float b2 = step(0.975, fract(gl_FragCoord.y * 0.009 + uTime * 0.23));
          c += vec3(0.42, 0.04, 0.13) * b1 + vec3(0.0, 0.22, 0.28) * b2;
          gl_FragColor.rgb = c;
        }
        #include <dithering_fragment>`,
      );
    }
  };
  m.customProgramCacheKey = () => `unicornist-terrain-${mode}`;
  return m;
}
export const terrainMaterial = makeTerrainMaterial('normal');
export const hackedTerrainMaterial = makeTerrainMaterial('hacked');
/** Tiles that are not a valid target while a hex pick is active. */
export const dimTerrainMaterial = makeTerrainMaterial('dim');

// ---------- geometry builder ----------

const ni = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g);
/** Unit primitives (height 1 centred on origin for cylinders/cones), non-indexed so each face gets its own colour. */
export const P = {
  box: ni(new THREE.BoxGeometry(1, 1, 1)),
  cyl3: ni(new THREE.CylinderGeometry(1, 1, 1, 3)),
  cyl6: ni(new THREE.CylinderGeometry(1, 1, 1, 6)),
  cyl8: ni(new THREE.CylinderGeometry(1, 1, 1, 8)),
  cyl12: ni(new THREE.CylinderGeometry(1, 1, 1, 12)),
  cone5: ni(new THREE.ConeGeometry(1, 1, 5)),
  cone6: ni(new THREE.ConeGeometry(1, 1, 6)),
  cone7: ni(new THREE.ConeGeometry(1, 1, 7)),
  cone8: ni(new THREE.ConeGeometry(1, 1, 8)),
  ico0: ni(new THREE.IcosahedronGeometry(1, 0)),
  ico1: ni(new THREE.IcosahedronGeometry(1, 1)),
  octa: ni(new THREE.OctahedronGeometry(1, 0)),
  dodeca: ni(new THREE.DodecahedronGeometry(1, 0)),
  dome: ni(new THREE.SphereGeometry(1, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2)),
};

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _v = new THREE.Vector3();
const _c = new THREE.Color();
const _c2 = new THREE.Color();

export type Anim = [phase: number, hop: number, glow: number];
const NO_ANIM: Anim = [0, 0, 0];

export class Builder {
  pos: number[] = [];
  col: number[] = [];
  anim: number[] = [];
  constructor(public rand: () => number = Math.random) {}

  private pushTri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, c: THREE.Color, a: Anim) {
    this.pos.push(ax, ay, az, bx, by, bz, cx, cy, cz);
    for (let k = 0; k < 3; k++) {
      this.col.push(c.r, c.g, c.b);
      this.anim.push(a[0], a[1], a[2]);
    }
  }

  tri(a: number[], b: number[], c: number[], color: THREE.ColorRepresentation | THREE.Color, jitter = 0.05, anim: Anim = NO_ANIM) {
    _c.set(color as THREE.ColorRepresentation);
    if (jitter) _c.multiplyScalar(1 + (this.rand() - 0.5) * 2 * jitter);
    this.pushTri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], _c, anim);
  }

  quad(a: number[], b: number[], c: number[], d: number[], color: THREE.ColorRepresentation, jitter = 0.04) {
    _c.set(color);
    if (jitter) _c.multiplyScalar(1 + (this.rand() - 0.5) * 2 * jitter);
    this.pushTri(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], _c, NO_ANIM);
    this.pushTri(a[0], a[1], a[2], c[0], c[1], c[2], d[0], d[1], d[2], _c, NO_ANIM);
  }

  /** Add a unit primitive at a position/rotation/scale. Colour may be a function of the face's normalised height (0 bottom..1 top). */
  add(
    geo: THREE.BufferGeometry,
    pos: [number, number, number],
    scale: [number, number, number] | number,
    color: THREE.ColorRepresentation | ((t: number) => THREE.ColorRepresentation),
    opts: { rot?: [number, number, number]; jitter?: number; anim?: Anim } = {},
  ) {
    const { rot = [0, 0, 0], jitter = 0.06, anim = NO_ANIM } = opts;
    _p.set(pos[0], pos[1], pos[2]);
    if (typeof scale === 'number') _s.setScalar(scale);
    else _s.set(scale[0], scale[1], scale[2]);
    _q.setFromEuler(_e.set(rot[0], rot[1], rot[2]));
    _m.compose(_p, _q, _s);
    const pa = geo.attributes.position;
    const tri: number[] = new Array(9);
    for (let i = 0; i < pa.count; i += 3) {
      let ty = 0;
      for (let k = 0; k < 3; k++) {
        _v.fromBufferAttribute(pa, i + k);
        ty += _v.y;
        _v.applyMatrix4(_m);
        tri[k * 3] = _v.x;
        tri[k * 3 + 1] = _v.y;
        tri[k * 3 + 2] = _v.z;
      }
      const t = THREE.MathUtils.clamp(ty / 3 + 0.5, 0, 1);
      _c2.set(typeof color === 'function' ? color(t) : color);
      if (jitter) _c2.multiplyScalar(1 + (this.rand() - 0.5) * 2 * jitter);
      this.pushTri(tri[0], tri[1], tri[2], tri[3], tri[4], tri[5], tri[6], tri[7], tri[8], _c2, anim);
    }
  }

  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute('aAnim', new THREE.Float32BufferAttribute(this.anim, 3));
    g.computeVertexNormals();
    g.computeBoundingSphere();
    return g;
  }
}

// ---------- hex helpers ----------

export const R_TOP = 0.93;
const R_BASE = 0.985;
const BEVEL = 0.05;
const COS30 = Math.cos(Math.PI / 6);

export const corner = (i: number, r: number): [number, number] => {
  const a = ((60 * i - 30) * Math.PI) / 180;
  return [Math.cos(a) * r, Math.sin(a) * r];
};
/** 1 on the rim of a pointy-top hex of circumradius 1. */
export function hexNorm(x: number, z: number) {
  let d = 0;
  for (let k = 0; k < 3; k++) {
    const a = (k * Math.PI) / 3;
    d = Math.max(d, Math.abs(x * Math.cos(a) + z * Math.sin(a)));
  }
  return d / COS30;
}
const ss = (a: number, b: number, x: number) => {
  const t = THREE.MathUtils.clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const mix = (a: string, b: string, t: number) => '#' + _c.set(a).lerp(_c2.set(b), THREE.MathUtils.clamp(t, 0, 1)).getHexString();

/** Where the resource icon floats; props keep clear of it. */
export const ICON_POS: [number, number] = [0, -0.6];

interface Ground {
  h: (x: number, z: number) => number; // raw relief (before masks)
  max: number;
  low: string;
  high: string;
  bevel: string;
  step?: number; // quantise relief into terraces
}

function groundFor(sector: SectorType, rand: () => number): Ground {
  const p1 = rand() * 6.28;
  const p2 = rand() * 6.28;
  const p3 = rand() * 6.28;
  switch (sector) {
    case 'code':
      return { h: (x, z) => 0.5 + 0.5 * Math.sin(2.6 * x + p1) * Math.cos(2.4 * z + p2), max: 0.2, step: 3, low: '#B0412B', high: '#E68A6E', bevel: '#A9412C' };
    case 'talent':
      return { h: (x, z) => 0.5 + 0.5 * Math.sin(3.1 * x + p1) * Math.sin(2.7 * z + p2), max: 0.1, low: '#286B2F', high: '#3F8F42', bevel: '#24612A' };
    case 'users':
      return { h: (x, z) => 0.5 + 0.35 * Math.sin(2.4 * x + p1) + 0.25 * Math.sin(2.9 * z + p2 + x), max: 0.14, low: '#8FC445', high: '#C8E584', bevel: '#7EAF3A' };
    case 'cash':
      return { h: (x, z) => 0.5 + 0.5 * Math.sin(1.7 * x + 2.3 * z + p1), max: 0.03, low: '#D9A22A', high: '#EDBE48', bevel: '#C4901E' };
    case 'ip':
      return { h: (x, z) => Math.abs(Math.sin(3.3 * x + p1) * Math.cos(3.7 * z + p2)) + 0.3 * Math.sin(7 * x + 5 * z + p3), max: 0.14, low: '#74828C', high: '#A9B6BF', bevel: '#66737D' };
    case 'saturated':
      return { h: (x, z) => 0.5 + 0.5 * Math.sin(3.2 * x + 1.6 * z + p1) * (0.7 + 0.3 * Math.sin(2 * z + p2)), max: 0.12, low: '#DEC690', high: '#F8EDD0', bevel: '#D4BA80' };
  }
}

/** Height of the terrain surface above the tile origin. */
function surface(gr: Ground, sector: SectorType, x: number, z: number) {
  const d = hexNorm(x, z) / R_TOP;
  const rim = ss(1.0, 0.76, d);
  const plateau = sector === 'saturated' ? 1 : ss(0.36, 0.52, Math.hypot(x, z));
  let h = gr.h(x, z);
  if (gr.step) h = Math.floor(h * gr.step + 0.5) / gr.step;
  return TOP + h * gr.max * rim * plateau;
}

function buildGround(b: Builder, sector: SectorType, gr: Ground) {
  const N = 8;
  for (let i = 0; i < 6; i++) {
    const A = corner(i, R_TOP);
    const B = corner(i + 1, R_TOP);
    const P = (a: number, c: number) => {
      const x = (A[0] * a + B[0] * c) / N;
      const z = (A[1] * a + B[1] * c) / N;
      return [x, surface(gr, sector, x, z), z];
    };
    for (let a = 0; a < N; a++) {
      for (let c = 0; a + c < N; c++) {
        const tris = [[P(a, c), P(a, c + 1), P(a + 1, c)]];
        if (a + c + 2 <= N) tris.push([P(a + 1, c), P(a, c + 1), P(a + 1, c + 1)]);
        for (const t of tris) {
          const hy = (t[0][1] + t[1][1] + t[2][1]) / 3 - TOP;
          b.tri(t[0], t[1], t[2], mix(gr.low, gr.high, 0.35 + (hy / gr.max) * 0.9), 0.05);
        }
      }
    }
  }
  // bevel + skirt
  for (let i = 0; i < 6; i++) {
    const a0 = corner(i, R_TOP);
    const a1 = corner(i + 1, R_TOP);
    const b0 = corner(i, R_BASE);
    const b1 = corner(i + 1, R_BASE);
    const yb = TOP - BEVEL;
    b.quad([a0[0], TOP, a0[1]], [a1[0], TOP, a1[1]], [b1[0], yb, b1[1]], [b0[0], yb, b0[1]], gr.bevel, 0.03);
    b.quad([b0[0], yb, b0[1]], [b1[0], yb, b1[1]], [b1[0], -0.06, b1[1]], [b0[0], -0.06, b0[1]], SECTOR_DARK[sector], 0.04);
  }
}

/** Scatter prop spots on the outer ring of the tile, keeping clear of the token, the icon and the tile edge. */
function ringSpots(rand: () => number, n: number, minDist: number, rMin = 0.5, dMax = 0.8) {
  const out: [number, number][] = [];
  for (let tries = 0; tries < 400 && out.length < n; tries++) {
    const a = rand() * Math.PI * 2;
    const r = rMin + rand() * 0.4;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    if (hexNorm(x, z) > dMax) continue;
    if (Math.hypot(x - ICON_POS[0], z - ICON_POS[1]) < 0.24) continue;
    if (out.some(([ox, oz]) => Math.hypot(ox - x, oz - z) < minDist)) continue;
    out.push([x, z]);
  }
  return out;
}
/** Props in front of the token (towards the default camera) are kept shorter. */
const frontScale = (z: number) => (z > 0.25 ? 0.78 : 1);

// ---------- props per sector ----------

function propsCode(b: Builder, gr: Ground, rand: () => number) {
  const y = (x: number, z: number) => surface(gr, 'code', x, z);
  const spots = ringSpots(rand, 5, 0.34, 0.52);
  const brick = ['#B4432C', '#C9573F', '#A33B27', '#D36A50'];
  // the stack nearest the camera faces it and carries a </> glyph; the rearmost spot gets the server rack
  let front = 0;
  let back = 0;
  spots.forEach(([, z], i) => {
    if (z > spots[front][1]) front = i;
    if (z < spots[back][1]) back = i;
  });
  spots.forEach(([x, z], si) => {
    const base = y(x, z);
    if (si === back) {
      b.add(P.box, [x, base + 0.21, z], [0.2, 0.42, 0.17], '#2A2352', { jitter: 0.02 });
      b.add(P.box, [x, base + 0.43, z], [0.22, 0.025, 0.19], '#433A7A', { jitter: 0 });
      for (let k = 0; k < 5; k++) {
        b.add(P.box, [x - 0.035, base + 0.07 + k * 0.07, z + 0.086], [0.1, 0.018, 0.006], '#14102B', { jitter: 0 });
        b.add(P.box, [x + 0.06, base + 0.07 + k * 0.07, z + 0.086], [0.024, 0.024, 0.01], k % 2 ? '#5CFFA0' : '#62E3FF', { jitter: 0, anim: [k * 1.9 + x * 7, 0, 1.8] });
      }
      return;
    }
    if (si === front) {
      codeHeroStack(b, x, base, z, frontScale(z) * 1.45);
      return;
    }
    const s = frontScale(z) * (1.3 + rand() * 0.3);
    const rot = rand() * Math.PI;
    const cs = Math.cos(rot);
    const sn = Math.sin(rot);
    const rows = rand() > 0.4 ? [[-0.075, 0.075], [0]] : [[-0.075, 0.075], [-0.04, 0.04], [0]];
    rows.forEach((row, li) => {
      row.forEach((ox) => {
        const lx = ox * s;
        b.add(P.box, [x + lx * cs, base + (0.035 + li * 0.07) * s, z - lx * sn], [0.14 * s, 0.065 * s, 0.09 * s], brick[(li * 2 + (ox > 0 ? 1 : 0)) & 3], { rot: [0, rot, 0], jitter: 0.04 });
      });
    });
  });
  // a few loose bricks on the terraces
  ringSpots(rand, 3, 0.25, 0.48, 0.78).forEach(([x, z]) => {
    b.add(P.box, [x, y(x, z) + 0.035, z], [0.14, 0.07, 0.09], brick[Math.floor(rand() * 4)], { rot: [0, rand() * 3, 0] });
  });
}

/** A brick stack that faces the camera, with a </> glyph. */
function codeHeroStack(b: Builder, x: number, base: number, z: number, s: number) {
  const brick = ['#B4432C', '#C9573F', '#A33B27'];
  const w = 0.15 * s;
  const h = 0.07 * s;
  const d = 0.1 * s;
  for (let li = 0; li < 3; li++) {
    const n = 3 - li;
    for (let k = 0; k < n; k++) {
      const ox = (k - (n - 1) / 2) * (w + 0.008);
      b.add(P.box, [x + ox, base + h / 2 + li * (h + 0.004), z], [w, h, d], brick[(li + k) % 3], { jitter: 0.03 });
    }
  }
  // </> glyph on the middle bottom brick
  const gy = base + h / 2;
  const gz = z + d / 2 + 0.003;
  const bar = (dx: number, dy: number, ang: number, len: number) => b.add(P.box, [x + dx, gy + dy, gz], [len, 0.011 * s, 0.006], '#FFF1E8', { rot: [0, 0, ang], jitter: 0 });
  const L = 0.03 * s;
  bar(-0.035 * s, 0.008 * s, 0.6, L);
  bar(-0.035 * s, -0.008 * s, -0.6, L);
  bar(0, 0, 1.2, 0.045 * s);
  bar(0.035 * s, 0.008 * s, -0.6, L);
  bar(0.035 * s, -0.008 * s, 0.6, L);
}

function pine(b: Builder, x: number, base: number, z: number, s: number, rand: () => number) {
  const greens = ['#2F8C3C', '#3BA048', '#24763A', '#46A84F'];
  const g = greens[Math.floor(rand() * greens.length)];
  b.add(P.cyl6, [x, base + 0.04 * s, z], [0.025 * s, 0.08 * s, 0.025 * s], '#7A4B21');
  const tiers = rand() > 0.4 ? 3 : 2;
  for (let t = 0; t < tiers; t++) {
    const r = (0.14 - t * 0.035) * s;
    const h = (0.2 - t * 0.03) * s;
    b.add(P.cone7, [x, base + (0.13 + t * 0.1) * s, z], [r, h, r], (k) => mix(g, '#7FD07A', k * 0.35), { rot: [0, rand() * 3, 0], jitter: 0.07 });
  }
}
function roundTree(b: Builder, x: number, base: number, z: number, s: number, rand: () => number) {
  b.add(P.cyl6, [x, base + 0.06 * s, z], [0.025 * s, 0.12 * s, 0.025 * s], '#7A4B21');
  const g = rand() > 0.5 ? '#4CAF50' : '#5DBB4F';
  b.add(P.ico0, [x, base + 0.2 * s, z], [0.12 * s, 0.13 * s, 0.12 * s], (k) => mix(g, '#9BE07F', k * 0.4), { rot: [rand(), rand() * 3, 0], jitter: 0.08 });
}

function propsTalent(b: Builder, gr: Ground, rand: () => number) {
  const y = (x: number, z: number) => surface(gr, 'talent', x, z);
  const spots = ringSpots(rand, 14, 0.18, 0.5, 0.86);
  // coworking pod on the most camera-facing spot (it's short)
  let podI = 0;
  spots.forEach(([, z], i) => {
    if (z > spots[podI][1]) podI = i;
  });
  spots.forEach(([x, z], i) => {
    const base = y(x, z);
    if (i === podI) {
      b.add(P.cyl8, [x, base + 0.015, z], [0.17, 0.03, 0.17], '#E9E2D0', { jitter: 0 });
      b.add(P.cyl8, [x, base + 0.1, z], [0.145, 0.14, 0.145], '#9EDCF5', { jitter: 0.03, anim: [0, 0, 0.3] });
      b.add(P.dome, [x, base + 0.17, z], [0.15, 0.09, 0.15], '#F5F1E6', { jitter: 0.02 });
      b.add(P.box, [x, base + 0.09, z + 0.13], [0.05, 0.1, 0.03], '#2A2352', { jitter: 0 });
      return;
    }
    const s = frontScale(z) * (1.15 + rand() * 0.4);
    if (rand() > 0.3) pine(b, x, base, z, s, rand);
    else roundTree(b, x, base, z, s, rand);
  });
}

function propsUsers(b: Builder, gr: Ground, rand: () => number) {
  const y = (x: number, z: number) => surface(gr, 'users', x, z);
  const pastel = ['#FFB3C7', '#B5D8FF', '#FFE08A', '#C9B6FF', '#9FE3C1', '#FFC59E'];
  const spots = ringSpots(rand, 10, 0.2, 0.5, 0.82);
  spots.forEach(([x, z], i) => {
    const base = y(x, z);
    if (i >= 7) {
      // flowering bush
      b.add(P.ico0, [x, base + 0.05, z], [0.1, 0.08, 0.1], '#6FAE34', { rot: [0, rand() * 3, 0] });
      b.add(P.ico0, [x + 0.04, base + 0.11, z], 0.026, i % 2 ? '#FFFFFF' : '#FF9EC0', { jitter: 0 });
      b.add(P.ico0, [x - 0.04, base + 0.1, z + 0.03], 0.022, '#FFFFFF', { jitter: 0 });
      b.add(P.ico0, [x + 0.01, base + 0.115, z - 0.04], 0.022, '#FFE08A', { jitter: 0 });
      return;
    }
    const s = 1.55 + rand() * 0.3;
    const anim: Anim = [rand() * 6.28, 0.05, 0];
    const col = pastel[i % pastel.length];
    b.add(P.cyl8, [x, base + 0.06 * s, z], [0.045 * s, 0.12 * s, 0.045 * s], col, { anim, jitter: 0.03 });
    b.add(P.cone8, [x, base + 0.035 * s, z], [0.075 * s, 0.07 * s, 0.075 * s], col, { anim, jitter: 0.03 });
    b.add(P.ico1, [x, base + 0.165 * s, z], 0.058 * s, '#FFFFFF', { anim, jitter: 0.02 });
  });
}

function propsCash(b: Builder, gr: Ground, rand: () => number) {
  const y = (x: number, z: number) => surface(gr, 'cash', x, z);
  // furrowed gold rows (triangular ridges), split around the token
  const R = 0.84;
  const rows = ['#F7CB55', '#FFDF7A', '#EDB33A'];
  let k = 0;
  for (let z = -0.68; z <= 0.7; z += 0.135, k++) {
    const w = Math.min(R * COS30, (R - Math.abs(z)) * Math.sqrt(3)) - 0.04;
    if (w < 0.08) continue;
    const segs: [number, number][] = [];
    const hole = Math.abs(z) < 0.46 ? Math.sqrt(0.46 * 0.46 - z * z) : 0;
    if (hole > 0) {
      segs.push([-w, -hole], [hole, w]);
    } else segs.push([-w, w]);
    for (const [x0, x1] of segs) {
      // keep clear of the icon
      const parts: [number, number][] = Math.abs(z - ICON_POS[1]) < 0.2 ? [[x0, Math.min(x1, -0.2)], [Math.max(x0, 0.2), x1]] : [[x0, x1]];
      for (const [a, c] of parts) {
        if (c - a < 0.06) continue;
        const cx = (a + c) / 2;
        b.add(P.cyl3, [cx, y(cx, z) + 0.028, z], [0.05, c - a, 0.05], rows[k % 3], { rot: [Math.PI / 2, 0, Math.PI / 2], jitter: 0.05 });
        // wheat-tufts along the ridge
        for (let t = a + 0.05; t < c - 0.03; t += 0.11) {
          b.add(P.cone5, [t, y(t, z) + 0.085, z], [0.022, 0.08, 0.022], '#FFE38A', { jitter: 0.08, rot: [0, rand() * 3, 0] });
        }
      }
    }
  }
  // grain silo / vault behind the token, and coin stacks in front
  const sx = rand() > 0.5 ? 0.5 : -0.5;
  const sz = -0.32;
  const sb = y(sx, sz);
  b.add(P.cyl12, [sx, sb + 0.2, sz], [0.14, 0.4, 0.14], '#ECE4D2', { jitter: 0.02 });
  b.add(P.cyl12, [sx, sb + 0.13, sz], [0.144, 0.04, 0.144], '#C08A12', { jitter: 0 });
  b.add(P.cyl12, [sx, sb + 0.29, sz], [0.144, 0.04, 0.144], '#C08A12', { jitter: 0 });
  b.add(P.dome, [sx, sb + 0.4, sz], [0.145, 0.12, 0.145], '#F2B830', { jitter: 0.03 });
  b.add(P.box, [sx + 0.12 * Math.sign(-sx), sb + 0.06, sz + 0.05], [0.12, 0.12, 0.12], '#D9A22A', { jitter: 0.03 });
  const coin = (cx: number, cz: number, n: number) => {
    const cb = y(cx, cz);
    for (let i = 0; i < n; i++) b.add(P.cyl12, [cx + (i % 2) * 0.01, cb + 0.02 + i * 0.038, cz], [0.095, 0.036, 0.095], i % 2 ? '#FFD24D' : '#E9A91C', { jitter: 0.02, anim: [0, 0, 0.12] });
  };
  coin(-sx * 1.0, 0.36, 5);
  coin(-sx * 0.76, 0.54, 3);
  coin(sx * 0.85, 0.42, 2);
}

function propsIP(b: Builder, gr: Ground, rand: () => number) {
  const y = (x: number, z: number) => surface(gr, 'ip', x, z);
  const rock = ['#7D8C97', '#6B7A85', '#8E9DA8'];
  // two big peaks behind, one smaller in front
  const peaks: [number, number, number][] = [
    [-0.42 - rand() * 0.08, -0.3 + rand() * 0.1, 1],
    [0.45 + rand() * 0.08, -0.25 + rand() * 0.1, 0.92],
    [(rand() > 0.5 ? 1 : -1) * (0.4 + rand() * 0.1), 0.42, 0.62],
  ];
  peaks.forEach(([x, z, s], i) => {
    const base = y(x, z) - 0.02;
    const h = 0.62 * s;
    const r = 0.29 * s;
    const c = rock[i % 3];
    b.add(P.cone5, [x, base + h / 2, z], [r, h, r], (t) => (t > 0.72 ? '#EEF3F6' : mix(c, '#A9B7C1', t)), { rot: [0, rand() * 3, 0], jitter: 0.06 });
    // side shoulder
    const ox = x + (x > 0 ? 0.12 : -0.12) * s;
    b.add(P.cone5, [ox, base + h * 0.3, z + 0.08 * s], [r * 0.7, h * 0.6, r * 0.7], (t) => mix(c, '#9AA8B2', t), { rot: [0, rand() * 3, 0], jitter: 0.06 });
    // glowing patent crystals at the foot
    for (let k = 0; k < 2; k++) {
      const a = rand() * Math.PI * 2;
      const cx = x + Math.cos(a) * r * 0.85;
      const cz = z + Math.abs(Math.sin(a)) * r * 0.8;
      if (Math.hypot(cx, cz) < 0.42) continue;
      b.add(P.octa, [cx, y(cx, cz) + 0.09, cz], [0.05, 0.12, 0.05], k ? '#7FE7FF' : '#FFE27A', { rot: [0.2, rand() * 3, (rand() - 0.5) * 0.6], jitter: 0, anim: [rand() * 6, 0, 1.1] });
    }
  });
  ringSpots(rand, 4, 0.18, 0.48, 0.8).forEach(([x, z]) => {
    b.add(P.dodeca, [x, y(x, z) + 0.02, z], [0.05, 0.04, 0.05], rock[Math.floor(rand() * 3)], { rot: [rand(), rand(), rand()] });
  });
}

function propsEmpty(b: Builder, gr: Ground, rand: () => number) {
  const y = (x: number, z: number) => surface(gr, 'saturated', x, z);
  // cracked ground
  for (let k = 0; k < 4; k++) {
    let x = (rand() - 0.5) * 0.9;
    let z = (rand() - 0.5) * 0.9;
    let a = rand() * Math.PI * 2;
    for (let s = 0; s < 4; s++) {
      const len = 0.08 + rand() * 0.06;
      const nx = x + Math.cos(a) * len;
      const nz = z + Math.sin(a) * len;
      if (hexNorm(nx, nz) > 0.8) break;
      const mx = (x + nx) / 2;
      const mz = (z + nz) / 2;
      b.add(P.box, [mx, y(mx, mz) + 0.003, mz], [len, 0.006, 0.012], '#B79C66', { rot: [0, -a, 0], jitter: 0 });
      x = nx;
      z = nz;
      a += (rand() - 0.5) * 1.6;
    }
  }
  // sign post (the sign board itself is a textured mesh in tiles.tsx)
  const [px, pz] = LEASE_SIGN;
  const pb = y(px, pz);
  b.add(P.box, [px - 0.19, pb + 0.18, pz], [0.035, 0.36, 0.035], '#8A5A2B');
  b.add(P.box, [px + 0.19, pb + 0.18, pz], [0.035, 0.36, 0.035], '#8A5A2B');
  // tumbleweeds
  ringSpots(rand, 2, 0.4, 0.45, 0.8).forEach(([x, z], i) => {
    b.add(P.ico1, [x, y(x, z) + 0.09, z], 0.09 - i * 0.02, '#B58E57', { rot: [rand(), rand(), 0], jitter: 0.12, anim: [i * 2, 0.02, 0] });
  });
  // pebbles + a dry shrub
  for (let k = 0; k < 6; k++) {
    const [x, z] = [(rand() - 0.5) * 1.2, (rand() - 0.5) * 1.2];
    if (hexNorm(x, z) > 0.8 || Math.hypot(x - px, z - pz) < 0.2) continue;
    b.add(P.dodeca, [x, y(x, z) + 0.012, z], [0.03, 0.022, 0.03], rand() > 0.5 ? '#C9BC9F' : '#B0A386');
  }
}
export const LEASE_SIGN: [number, number] = [-0.4, -0.3];

/** Merged ground + props for a tile, cached per (sector, id). */
const tileCache = new Map<string, THREE.BufferGeometry>();
export function tileGeometry(sector: SectorType, id: number) {
  const key = `${sector}:${id}`;
  const hit = tileCache.get(key);
  if (hit) return hit;
  const rand = seeded(id * 31 + 7);
  const b = new Builder(rand);
  const gr = groundFor(sector, rand);
  buildGround(b, sector, gr);
  switch (sector) {
    case 'code':
      propsCode(b, gr, rand);
      break;
    case 'talent':
      propsTalent(b, gr, rand);
      break;
    case 'users':
      propsUsers(b, gr, rand);
      break;
    case 'cash':
      propsCash(b, gr, rand);
      break;
    case 'ip':
      propsIP(b, gr, rand);
      break;
    case 'saturated':
      propsEmpty(b, gr, rand);
      break;
  }
  const g = b.build();
  // a new game deals sectors anew; drop the oldest layouts so GPU buffers don't pile up across games
  if (tileCache.size >= 40) {
    const [oldKey, old] = tileCache.entries().next().value as [string, THREE.BufferGeometry];
    tileCache.delete(oldKey);
    old.dispose();
  }
  tileCache.set(key, g);
  return g;
}
