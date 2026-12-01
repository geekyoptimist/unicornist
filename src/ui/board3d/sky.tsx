// The sky the island floats in: a sea of clouds far below, soft cloud banks drifting between the island
// and that sea (they parallax when the view moves), and a few warm motes of light rising over the board.
//
// Everything here is procedural: one tileable noise texture and one puff texture are drawn once at load,
// and each layer is a single draw call (a displaced plane, an instanced quad set, a point cloud).
import { useFrame } from '@react-three/fiber';
import { useMemo } from 'react';
import * as THREE from 'three';
import { seeded } from './common';
import type { GfxTier } from './gfx';
import { REDUCED_MOTION } from './motion';
import { uTime } from './terrain';

/** Direction the key light shines *from* (matches the warm directional light in Board3D). */
export const SUN_POS = new THREE.Vector3(6, 11, 5);
const SUN_DIR = SUN_POS.clone().normalize();

export const SEA_Y = -8;
/** Colour the far cloud sea fades into; also the canvas clear colour and fog colour. */
export const HORIZON = '#E7DCFF';

// ---------- textures, drawn once ----------

/** 256x256 tileable value-noise fBm in the red channel. */
const noiseTex = (() => {
  if (typeof document === 'undefined') return null;
  const N = 256;
  const rand = seeded(1337);
  const lattice = (size: number) => {
    const g = new Float32Array(size * size);
    for (let i = 0; i < g.length; i++) g[i] = rand();
    return g;
  };
  const data = new Uint8Array(N * N * 4);
  const acc = new Float32Array(N * N);
  let amp = 1;
  let total = 0;
  for (let o = 0; o < 6; o++) {
    const cells = 4 << o; // 4, 8, ... 128 cells across: integer so the texture tiles
    const g = lattice(cells);
    const step = cells / N;
    for (let y = 0; y < N; y++) {
      const fy = y * step;
      const y0 = Math.floor(fy);
      const ty = fy - y0;
      const sy = ty * ty * (3 - 2 * ty);
      const r0 = (y0 % cells) * cells;
      const r1 = ((y0 + 1) % cells) * cells;
      for (let x = 0; x < N; x++) {
        const fx = x * step;
        const x0 = Math.floor(fx);
        const tx = fx - x0;
        const sx = tx * tx * (3 - 2 * tx);
        const c0 = x0 % cells;
        const c1 = (x0 + 1) % cells;
        const a = g[r0 + c0] + (g[r0 + c1] - g[r0 + c0]) * sx;
        const b = g[r1 + c0] + (g[r1 + c1] - g[r1 + c0]) * sx;
        acc[y * N + x] += (a + (b - a) * sy) * amp;
      }
    }
    total += amp;
    amp *= 0.5;
  }
  for (let i = 0; i < N * N; i++) {
    const v = Math.round((acc[i] / total) * 255);
    data[i * 4] = v;
    data[i * 4 + 1] = v;
    data[i * 4 + 2] = v;
    data[i * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(data, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipMapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
})();

/** A soft cumulus cluster on a 2:1 canvas; alpha only matters. */
const puffTex = (() => {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const ctx = c.getContext('2d');
  if (!ctx) return null;
  const rand = seeded(77);
  const blobs: [number, number, number][] = [[128, 78, 46]];
  for (let i = 0; i < 13; i++) {
    const t = i / 12;
    const x = 40 + t * 176 + (rand() - 0.5) * 16;
    const hump = Math.sin(t * Math.PI);
    blobs.push([x, 86 - hump * 26 + (rand() - 0.5) * 10, 18 + hump * 22 + rand() * 8]);
  }
  for (const [x, y, r] of blobs) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.9)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  return t;
})();

const lin = (hex: string) => new THREE.Color(hex); // THREE.Color stores linear values under colour management

// ---------- cloud sea ----------

const CLOUD_GLSL = /* glsl */ `
  uniform sampler2D tNoise;
  uniform float uTime;
  float cloudD(vec2 xz) {
    float a = texture2D(tNoise, xz * 0.016 + vec2(uTime * 0.0030, uTime * 0.0012)).r;
    float b = texture2D(tNoise, xz * 0.043 + vec2(-uTime * 0.0052, uTime * 0.0036)).r;
    return a * 0.6 + b * 0.4;
  }
`;

function makeSeaMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      tNoise: { value: noiseTex },
      uTime,
      uSun: { value: new THREE.Vector2(SUN_DIR.x, SUN_DIR.z).normalize() },
      uShadowC: { value: new THREE.Vector2(-SUN_DIR.x / SUN_DIR.y, -SUN_DIR.z / SUN_DIR.y).multiplyScalar(-SEA_Y) },
      uGap: { value: lin('#8A7BE3') },
      uShade: { value: lin('#BCAEF3') },
      uLit: { value: lin('#FFF8F3') },
      uRim: { value: lin('#FFD2BE') },
      uHorizon: { value: lin(HORIZON) },
    },
    vertexShader: /* glsl */ `
      ${CLOUD_GLSL}
      varying vec2 vXZ;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        float d = cloudD(wp.xz);
        wp.y += smoothstep(0.34, 0.8, d) * 3.2;
        vXZ = wp.xz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      ${CLOUD_GLSL}
      uniform vec2 uSun;
      uniform vec2 uShadowC;
      uniform vec3 uGap, uShade, uLit, uRim, uHorizon;
      varying vec2 vXZ;
      void main() {
        float d = cloudD(vXZ);
        float fine = texture2D(tNoise, vXZ * 0.12 + vec2(uTime * 0.01, 0.0)).r;
        d += (fine - 0.5) * 0.07;
        float cov = smoothstep(0.33, 0.66, d);
        // lit where density falls away toward the sun (a cheap one-tap light march)
        float toward = cloudD(vXZ + uSun * 1.6);
        float lit = clamp(0.45 + (d - toward) * 8.0, 0.0, 1.0);
        vec3 col = mix(uGap, uShade, cov);
        col = mix(col, uLit, cov * (0.35 + 0.65 * lit));
        col += uRim * pow(lit, 3.0) * cov * 0.22;
        // the island's soft shadow, cast along the sun
        float sh = 1.0 - smoothstep(4.5, 10.0, length(vXZ - uShadowC));
        col *= 1.0 - sh * 0.22;
        // haze into the horizon
        float far = smoothstep(26.0, 80.0, length(vXZ));
        col = mix(col, uHorizon, far);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
    fog: false,
  });
}

export function CloudSea({ tier }: { tier: GfxTier }) {
  const seg = tier === 'high' ? 160 : 64;
  const geo = useMemo(() => new THREE.PlaneGeometry(220, 220, seg, seg).rotateX(-Math.PI / 2), [seg]);
  const mat = useMemo(makeSeaMaterial, []);
  return <mesh geometry={geo} material={mat} position={[0, SEA_Y, 0]} renderOrder={-2} frustumCulled={false} />;
}

// ---------- drifting cloud banks (instanced billboards) ----------

function makeWispMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: {
      tPuff: { value: puffTex },
      uTime,
      uLit: { value: lin('#FFFFFF') },
      uBase: { value: lin('#D9CCFF') },
      uWarm: { value: lin('#FFE1D2') },
    },
    vertexShader: /* glsl */ `
      attribute vec4 aOrbit; // radius, angle, y, angular speed
      attribute vec3 aSize;  // width, height, phase
      uniform float uTime;
      varying vec2 vUv;
      varying float vSide;
      void main() {
        float a = aOrbit.y + uTime * aOrbit.w;
        vec3 c = vec3(cos(a) * aOrbit.x, aOrbit.z + sin(uTime * 0.25 + aSize.z) * 0.18, sin(a) * aOrbit.x);
        vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
        vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
        vec3 wp = c + right * position.x * aSize.x + up * position.y * aSize.y;
        vUv = uv;
        vSide = dot(normalize(c.xz + 0.001), vec2(${SUN_DIR.x.toFixed(3)}, ${SUN_DIR.z.toFixed(3)}));
        gl_Position = projectionMatrix * viewMatrix * vec4(wp, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D tPuff;
      uniform vec3 uLit, uBase, uWarm;
      varying vec2 vUv;
      varying float vSide;
      void main() {
        float a = texture2D(tPuff, vUv).a;
        if (a < 0.01) discard;
        vec3 col = mix(uBase, uLit, smoothstep(0.15, 0.85, vUv.y));
        col = mix(col, uWarm, max(vSide, 0.0) * 0.35 * vUv.y);
        gl_FragColor = vec4(col, a * 0.92);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    fog: false,
  });
}

export function CloudBanks({ tier }: { tier: GfxTier }) {
  const count = tier === 'high' ? 34 : 18;
  const geo = useMemo(() => {
    const base = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = base.index;
    g.setAttribute('position', base.attributes.position);
    g.setAttribute('uv', base.attributes.uv);
    const orbit = new Float32Array(count * 4);
    const size = new Float32Array(count * 3);
    const rand = seeded(404);
    for (let i = 0; i < count; i++) {
      // two layers: close banks just under the rim, and far banks hanging over the cloud sea
      // three layers: a few high banks drifting past the rim (they frame the board, never cross the hexes),
      // banks just under the rim, and far banks hanging over the cloud sea. Depth makes them parallax.
      const layer = i % 5 === 0 ? 0 : i % 3 === 0 ? 1 : 2;
      const r = layer === 0 ? 10 + rand() * 3 : layer === 1 ? 8.6 + rand() * 3.5 : 12 + rand() * 14;
      const y = layer === 0 ? 0.6 + rand() * 1.6 : layer === 1 ? -1.6 - rand() * 1.8 : -3 - rand() * 3.5;
      const w = layer === 0 ? 3.5 + rand() * 2.5 : layer === 1 ? 4 + rand() * 3 : 6 + rand() * 7;
      orbit.set([r, (i / count) * Math.PI * 2 + rand() * 0.4, y, (rand() > 0.5 ? 1 : -1) * (0.004 + rand() * 0.008)], i * 4);
      size.set([w, w * (0.42 + rand() * 0.12), rand() * 6.28], i * 3);
    }
    g.setAttribute('aOrbit', new THREE.InstancedBufferAttribute(orbit, 4));
    g.setAttribute('aSize', new THREE.InstancedBufferAttribute(size, 3));
    g.instanceCount = count;
    return g;
  }, [count]);
  const mat = useMemo(makeWispMaterial, []);
  return <mesh geometry={geo} material={mat} renderOrder={-1} frustumCulled={false} />;
}

// ---------- rising motes of light ----------

function makeMoteMaterial() {
  return new THREE.ShaderMaterial({
    uniforms: { uTime, uPx: { value: 1 }, uColor: { value: lin('#FFC95E') } },
    vertexShader: /* glsl */ `
      attribute vec4 aSeed; // x, z, phase, speed
      uniform float uTime;
      uniform float uPx;
      varying float vA;
      void main() {
        float life = fract(uTime * aSeed.w + aSeed.z);
        vec3 p = vec3(aSeed.x + sin(uTime * 0.7 + aSeed.z * 9.0) * 0.25, 0.25 + life * 3.6, aSeed.y + cos(uTime * 0.6 + aSeed.z * 7.0) * 0.25);
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = uPx * (14.0 + 10.0 * fract(aSeed.z * 13.0)) / -mv.z;
        vA = sin(life * 3.14159) * (0.55 + 0.45 * sin(uTime * 3.0 + aSeed.z * 40.0));
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      varying float vA;
      void main() {
        vec2 q = gl_PointCoord - 0.5;
        float a = smoothstep(0.5, 0.0, length(q));
        gl_FragColor = vec4(uColor * (0.8 + a * 0.9), a * a * vA * 0.6);
        #include <colorspace_fragment>
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    fog: false,
  });
}

export function Motes({ tier }: { tier: GfxTier }) {
  const count = REDUCED_MOTION ? 0 : tier === 'high' ? 44 : 20;
  const geo = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const seed = new Float32Array(count * 4);
    const rand = seeded(9);
    for (let i = 0; i < count; i++) {
      // mostly around the coast and water so they never sit on top of number discs for long
      const a = rand() * Math.PI * 2;
      const r = 3.8 + Math.sqrt(rand()) * 4.5;
      seed.set([Math.cos(a) * r, Math.sin(a) * r, rand(), 0.035 + rand() * 0.05], i * 4);
    }
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(count * 3), 3));
    g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 4));
    return g;
  }, [count]);
  const mat = useMemo(makeMoteMaterial, []);
  useFrame(({ gl, size }) => {
    // point size is in device pixels; scale so motes look the same at any resolution
    mat.uniforms.uPx.value = gl.getPixelRatio() * (size.height / 900) * 2.4;
  });
  if (!count) return null;
  return <points geometry={geo} material={mat} frustumCulled={false} />;
}
