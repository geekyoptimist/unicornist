import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import { Builder, P, terrainMaterial, uTime } from './terrain';
import { seeded } from './common';

// The island is always the same 19-hex shape, so the coast is built once at module scope.
const SQRT3 = Math.sqrt(3);
const HEX_CENTERS: [number, number][] = [];
for (let q = -2; q <= 2; q++) for (let r = -2; r <= 2; r++) if (Math.abs(q + r) <= 2) HEX_CENTERS.push([SQRT3 * (q + r / 2), 1.5 * r]);

const WATER_IN = 3.6;
const WATER_OUT = 6.9;
const RIM_OUT = 7.35;
const WATER_Y = -0.02;

// ---------- water: low-poly ring, waves in the vertex shader, facets from flat shading ----------

const waterGeo = (() => {
  const g = new THREE.RingGeometry(WATER_IN, WATER_OUT, 84, 9);
  g.rotateX(-Math.PI / 2);
  const p = g.attributes.position;
  const col = new Float32Array(p.count * 3);
  const shallow = new THREE.Color('#62CBE6');
  const deep = new THREE.Color('#2F86C8');
  const c = new THREE.Color();
  const rand = seeded(99);
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i);
    const z = p.getZ(i);
    const r = Math.hypot(x, z);
    // jitter interior vertices a little so the facets look hand-cut
    if (r > WATER_IN + 0.05 && r < WATER_OUT - 0.05) {
      p.setX(i, x + (rand() - 0.5) * 0.12);
      p.setZ(i, z + (rand() - 0.5) * 0.12);
    }
    c.copy(shallow).lerp(deep, THREE.MathUtils.smoothstep(r, 4.4, 6.3));
    col.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
})();

const waterMat = (() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.28, metalness: 0.05 });
  m.onBeforeCompile = (s) => {
    s.uniforms.uTime = uTime;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime;').replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float rr = length(position.xz);
      float edge = smoothstep(${WATER_OUT.toFixed(2)}, ${(WATER_OUT - 0.35).toFixed(2)}, rr);
      transformed.y += edge * (0.035 * sin(position.x * 1.4 + uTime * 1.1) + 0.028 * sin(position.z * 1.8 - uTime * 0.9) + 0.016 * sin((position.x + position.z) * 3.3 + uTime * 1.9));
      vWXZ = position.xz;`,
    ).replace('#include <common>', '#include <common>\nvarying vec2 vWXZ;');
    // sun glints that wander over the swell, plus a caustic shimmer in the shallows by the beach
    s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uTime;\nvarying vec2 vWXZ;').replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        vec2 p = vWXZ;
        float g = sin(p.x * 6.1 + uTime * 1.3) * sin(p.y * 5.3 - uTime * 1.05) * sin((p.x - p.y) * 3.7 + uTime * 0.7);
        // glints gather in a broad sun path on the light side of the ring, like a real specular highlight
        float path = smoothstep(0.35, 0.95, dot(normalize(p + 0.0001), normalize(vec2(${(6).toFixed(1)}, ${(5).toFixed(1)}))));
        float glint = smoothstep(0.9, 0.995, g) * path;
        float rr = length(p);
        float shallow = 1.0 - smoothstep(${WATER_IN.toFixed(2)}, ${(WATER_IN + 1.1).toFixed(2)}, rr);
        float c1 = abs(sin(p.x * 4.2 + sin(p.y * 3.1 + uTime * 0.8) * 1.4 + uTime * 0.5));
        float c2 = abs(sin(p.y * 4.6 + sin(p.x * 2.7 - uTime * 0.7) * 1.4 - uTime * 0.4));
        float caustic = pow(1.0 - min(c1, c2), 6.0);
        totalEmissiveRadiance += vec3(1.0, 0.95, 0.85) * glint * 0.7 + vec3(0.75, 0.95, 1.0) * caustic * shallow * 0.35;
      }`,
    );
  };
  m.customProgramCacheKey = () => 'unicornist-water-v2';
  return m;
})();

// ---------- coast: union of enlarged sloped hexes (sand), a foam band that the waves wash over, pebbles ----------

function frustumHex(b: Builder, cx: number, cz: number, rTop: number, rBot: number, yTop: number, yBot: number, top: string, side: string) {
  for (let i = 0; i < 6; i++) {
    const a0 = ((60 * i - 30) * Math.PI) / 180;
    const a1 = ((60 * (i + 1) - 30) * Math.PI) / 180;
    const t0 = [cx + Math.cos(a0) * rTop, yTop, cz + Math.sin(a0) * rTop];
    const t1 = [cx + Math.cos(a1) * rTop, yTop, cz + Math.sin(a1) * rTop];
    const b0 = [cx + Math.cos(a0) * rBot, yBot, cz + Math.sin(a0) * rBot];
    const b1 = [cx + Math.cos(a1) * rBot, yBot, cz + Math.sin(a1) * rBot];
    b.tri([cx, yTop, cz], t1, t0, top, 0.03);
    b.quad(t0, t1, b1, b0, side, 0.05);
  }
}

const coastGeo = (() => {
  const rand = seeded(5);
  const b = new Builder(rand);
  for (const [x, z] of HEX_CENTERS) frustumHex(b, x, z, 1.2, 1.42, 0.03, -0.16, '#F1DFA8', '#E8CF8E');
  // pebbles and little rocks along the shore
  const R = 4.35;
  for (let i = 0; i < 46; i++) {
    const a = rand() * Math.PI * 2;
    const r = R + rand() * 0.55;
    const x = Math.cos(a) * r;
    const z = Math.sin(a) * r;
    const s = 0.04 + rand() * 0.06;
    b.add(P.dodeca, [x, 0.0, z], [s, s * 0.7, s], rand() > 0.5 ? '#B9AE9A' : '#D8CBB1', { rot: [rand(), rand(), rand()] });
  }
  // a few rocks out in the water
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2 + rand() * 0.5;
    const r = 5.6 + rand() * 0.8;
    const s = 0.1 + rand() * 0.1;
    b.add(P.dodeca, [Math.cos(a) * r, -0.02, Math.sin(a) * r], [s, s * 0.9, s], '#8F8AA8', { rot: [rand(), rand(), rand()] });
  }
  return b.build();
})();

const foamGeo = (() => {
  const b = new Builder(seeded(8));
  for (const [x, z] of HEX_CENTERS) frustumHex(b, x, z, 1.5, 1.5, WATER_Y + 0.004, WATER_Y + 0.004, '#EFFBFF', '#EFFBFF');
  return b.build();
})();
const foamMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, emissive: '#FFFFFF', emissiveIntensity: 0.15 });

// ---------- diorama tray around the water ----------

const trayGeo = (() => {
  const b = new Builder(seeded(3));
  const N = 72;
  const yTop = 0.08;
  const yBot = -0.7;
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    const p = (r: number, a: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r];
    // inner lip (slopes into the water), flat top, outer bevel, outer wall
    b.quad(p(WATER_OUT - 0.08, a0, -0.1), p(WATER_OUT - 0.08, a1, -0.1), p(WATER_OUT + 0.08, a1, yTop), p(WATER_OUT + 0.08, a0, yTop), '#E9D9A9', 0.03);
    b.quad(p(WATER_OUT + 0.08, a0, yTop), p(WATER_OUT + 0.08, a1, yTop), p(RIM_OUT - 0.1, a1, yTop), p(RIM_OUT - 0.1, a0, yTop), '#B8A6F0', 0.02);
    b.quad(p(RIM_OUT - 0.1, a0, yTop), p(RIM_OUT - 0.1, a1, yTop), p(RIM_OUT, a1, yTop - 0.1), p(RIM_OUT, a0, yTop - 0.1), '#A896E8', 0.02);
    b.quad(p(RIM_OUT, a0, yTop - 0.1), p(RIM_OUT, a1, yTop - 0.1), p(RIM_OUT, a1, yBot), p(RIM_OUT, a0, yBot), '#8E7AD8', 0.02);
  }
  // floor under the water so nothing shows through
  for (let i = 0; i < N; i++) {
    const a0 = (i / N) * Math.PI * 2;
    const a1 = ((i + 1) / N) * Math.PI * 2;
    b.tri([0, -0.2, 0], [Math.cos(a1) * WATER_OUT, -0.2, Math.sin(a1) * WATER_OUT], [Math.cos(a0) * WATER_OUT, -0.2, Math.sin(a0) * WATER_OUT], '#2A6FB0', 0);
  }
  return b.build();
})();

// ---------- the floating island under the tray: banded rock tapering to a point ----------

const UNDER_RINGS: [r: number, y: number, color: string][] = [
  [RIM_OUT, -0.7, '#8E7AD8'],
  [RIM_OUT - 0.3, -1.2, '#7C68C9'],
  [6.1, -1.95, '#6A57B6'],
  [4.7, -2.85, '#5B49A3'],
  [3.2, -3.8, '#4E3E91'],
  [1.7, -4.7, '#43357F'],
  [0.5, -5.5, '#3A2D70'],
];

const underGeo = (() => {
  const rand = seeded(31);
  const b = new Builder(rand);
  const N = 30;
  // per-ring, per-segment radius jitter so the rock looks hewn, not lathed
  const pts = UNDER_RINGS.map(([r, y], k) =>
    Array.from({ length: N }, (_, i) => {
      const a = (i / N) * Math.PI * 2;
      const rr = k === 0 ? r : r * (0.86 + rand() * 0.24);
      const yy = k === 0 ? y : y + (rand() - 0.5) * 0.35;
      return [Math.cos(a) * rr, yy, Math.sin(a) * rr];
    }),
  );
  for (let k = 0; k < pts.length - 1; k++) {
    for (let i = 0; i < N; i++) {
      const j = (i + 1) % N;
      b.quad(pts[k][i], pts[k][j], pts[k + 1][j], pts[k + 1][i], UNDER_RINGS[k + 1][2], 0.07);
    }
  }
  // close the tip
  const tip = [0, -5.9, 0];
  const last = pts[pts.length - 1];
  for (let i = 0; i < N; i++) b.tri(last[i], last[(i + 1) % N], tip, '#33275F', 0.05);
  // boulders bulging out of the rock face (seated on the surface, never floating free)
  for (let i = 0; i < 16; i++) {
    const k = 1 + Math.floor(rand() * 4);
    const t = rand();
    const r = UNDER_RINGS[k][0] * (1 - t) + UNDER_RINGS[k + 1][0] * t;
    const y = UNDER_RINGS[k][1] * (1 - t) + UNDER_RINGS[k + 1][1] * t;
    const a = rand() * Math.PI * 2;
    const s = 0.3 + rand() * 0.35;
    b.add(P.dodeca, [Math.cos(a) * r * 0.92, y, Math.sin(a) * r * 0.92], [s, s * 1.2, s], '#6250AE', { rot: [rand(), rand(), rand()], jitter: 0.08 });
  }
  return b.build();
})();

const crystalGeo = (() => {
  const rand = seeded(47);
  const b = new Builder(rand);
  for (let i = 0; i < 9; i++) {
    const a = rand() * Math.PI * 2;
    const k = 1 + Math.floor(rand() * 3);
    const r = UNDER_RINGS[k][0] * 0.98;
    const y = UNDER_RINGS[k][1] + 0.2;
    const s = 0.12 + rand() * 0.12;
    b.add(P.octa, [Math.cos(a) * r, y, Math.sin(a) * r], [s, s * 2.2, s], rand() > 0.4 ? '#9FF3FF' : '#FFB5E8', { rot: [Math.PI, a, (rand() - 0.5) * 0.6], jitter: 0 });
  }
  return b.build();
})();
const crystalMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.2, emissive: '#B9A6FF', emissiveIntensity: 0.9 });

// ---------- waterfalls spilling off the rim into the clouds ----------

const FALL_ANGLES = [0.35, 1.45, 2.6, 3.7, 4.9, 5.75];

const fallGeo = (() => {
  // Each fall: a strip over the tray lip (u 0..0.12), then an arcing curtain down the rock (u 0.12..1).
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const W = 0.34;
  const ROWS = 22;
  for (const a of FALL_ANGLES) {
    const base = pos.length / 3;
    const dir = [Math.cos(a), Math.sin(a)];
    const side = [-dir[1], dir[0]];
    for (let r = 0; r <= ROWS; r++) {
      const u = r / ROWS;
      let rad: number;
      let y: number;
      if (u < 0.12) {
        const k = u / 0.12;
        rad = WATER_OUT - 0.2 + k * (RIM_OUT - WATER_OUT + 0.25);
        y = 0.095 + Math.sin(k * Math.PI) * 0.015;
      } else {
        const k = (u - 0.12) / 0.88;
        rad = RIM_OUT + 0.05 + Math.sin(Math.min(k * 3, 1) * Math.PI * 0.5) * 0.35 + k * 0.4;
        y = 0.09 - k * k * 6.5 - k * 1.2;
      }
      const w = W * (1 + (u > 0.12 ? (u - 0.12) * 0.9 : 0));
      for (const s of [-1, 1]) {
        pos.push(dir[0] * rad + side[0] * w * s * 0.5, y, dir[1] * rad + side[1] * w * s * 0.5);
        uv.push(s < 0 ? 0 : 1, u);
      }
      if (r < ROWS) {
        const i0 = base + r * 2;
        idx.push(i0, i0 + 2, i0 + 1, i0 + 1, i0 + 2, i0 + 3);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
})();

const fallMat = new THREE.ShaderMaterial({
  uniforms: { uTime, uA: { value: new THREE.Color('#BFF1FF') }, uB: { value: new THREE.Color('#FFFFFF') } },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */ `
    uniform float uTime;
    uniform vec3 uA, uB;
    varying vec2 vUv;
    void main() {
      float edge = smoothstep(0.0, 0.25, vUv.x) * smoothstep(1.0, 0.75, vUv.x);
      float streak = fract(vUv.y * 9.0 - uTime * 1.6 + sin(vUv.x * 17.0) * 0.25);
      float s2 = fract(vUv.y * 4.0 - uTime * 1.1 + sin(vUv.x * 9.0 + 1.3) * 0.4);
      float foam = smoothstep(0.75, 1.0, streak) * 0.6 + smoothstep(0.85, 1.0, s2) * 0.5;
      float fade = smoothstep(1.0, 0.55, vUv.y) * smoothstep(0.0, 0.04, vUv.y);
      vec3 col = mix(uA, uB, foam);
      gl_FragColor = vec4(col, (0.55 + foam * 0.4) * edge * fade);
      #include <colorspace_fragment>
    }
  `,
  transparent: true,
  depthWrite: false,
  side: THREE.DoubleSide,
  fog: false,
});

/** Dev aid: `?dc` in the URL logs draw calls / triangles once the scene has settled. */
function DrawCallProbe() {
  const done = useRef(false);
  useFrame(({ gl, clock }) => {
    if (done.current || clock.elapsedTime < 8) return;
    done.current = true;
    console.error(`[dc] calls=${gl.info.render.calls} tris=${gl.info.render.triangles} geos=${gl.info.memory.geometries} tex=${gl.info.memory.textures} programs=${gl.info.programs?.length}`);
  });
  return null;
}
const PROBE = typeof location !== 'undefined' && /[?&]dc\b/.test(location.search);

export function Ocean() {
  const foam = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    uTime.value = t;
    if (foam.current) {
      const k = Math.sin(t * 0.9);
      foam.current.position.y = k * 0.018;
      foam.current.scale.setScalar(1 + k * 0.008);
    }
  });
  return (
    <group>
      {PROBE && <DrawCallProbe />}
      <mesh geometry={underGeo} material={terrainMaterial} />
      <mesh geometry={crystalGeo} material={crystalMat} />
      <mesh geometry={trayGeo} material={terrainMaterial} receiveShadow />
      <mesh geometry={waterGeo} material={waterMat} position={[0, WATER_Y, 0]} receiveShadow />
      <mesh ref={foam} geometry={foamGeo} material={foamMat} />
      <mesh geometry={coastGeo} material={terrainMaterial} receiveShadow castShadow />
      <mesh geometry={fallGeo} material={fallMat} renderOrder={1} />
    </group>
  );
}
