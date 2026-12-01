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
      transformed.y += edge * (0.035 * sin(position.x * 1.4 + uTime * 1.1) + 0.028 * sin(position.z * 1.8 - uTime * 0.9) + 0.016 * sin((position.x + position.z) * 3.3 + uTime * 1.9));`,
    );
  };
  m.customProgramCacheKey = () => 'unicornist-water';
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

// ---------- drifting clouds ----------

const cloudGeo = (() => {
  const rand = seeded(21);
  const b = new Builder(rand);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + rand() * 0.6;
    const r = 9 + rand() * 2.5;
    const cx = Math.cos(a) * r;
    const cz = Math.sin(a) * r;
    const cy = 1.6 + rand() * 1.4;
    const puffs = 3 + Math.floor(rand() * 3);
    for (let k = 0; k < puffs; k++) {
      const s = 0.45 + rand() * 0.35;
      b.add(P.ico1, [cx + (k - puffs / 2) * 0.5, cy + rand() * 0.2, cz + (rand() - 0.5) * 0.4], [s, s * 0.7, s], '#FFFFFF', { jitter: 0.03 });
    }
  }
  return b.build();
})();
const cloudMat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, emissive: '#F3EEFF', emissiveIntensity: 0.35 });

const floorGeo = new THREE.CircleGeometry(40, 48).rotateX(-Math.PI / 2);
const floorMat = new THREE.MeshStandardMaterial({ color: '#D3C5FF', roughness: 1 });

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
  const clouds = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    const t = clock.elapsedTime;
    uTime.value = t;
    if (foam.current) {
      const k = Math.sin(t * 0.9);
      foam.current.position.y = k * 0.018;
      foam.current.scale.setScalar(1 + k * 0.008);
    }
    if (clouds.current) clouds.current.rotation.y = t * 0.01;
  });
  return (
    <group>
      {PROBE && <DrawCallProbe />}
      <mesh geometry={floorGeo} material={floorMat} position={[0, -0.7, 0]} receiveShadow />
      <mesh geometry={trayGeo} material={terrainMaterial} receiveShadow />
      <mesh geometry={waterGeo} material={waterMat} position={[0, WATER_Y, 0]} receiveShadow />
      <mesh ref={foam} geometry={foamGeo} material={foamMat} />
      <mesh geometry={coastGeo} material={terrainMaterial} receiveShadow castShadow />
      <mesh ref={clouds} geometry={cloudGeo} material={cloudMat} />
    </group>
  );
}
