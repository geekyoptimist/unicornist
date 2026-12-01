import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import { MOTION, REDUCED_MOTION } from './motion';

// Pooled one-shot effects: dust puffs, upgrade sparkles, hack glitches.
// One InstancedMesh holds every particle and a small fixed pool of ring meshes does the shockwaves,
// so a burst never adds meshes, materials or per-frame allocations.

type Kind = 'dust' | 'sparkle' | 'glitch';
interface Spawn {
  kind: Kind;
  x: number;
  y: number;
  z: number;
  color?: string;
}

const queue: Spawn[] = [];
/** Fire-and-forget: queue an effect at a board position. Safe to call from any useFrame. */
export function spawnEffect(kind: Kind, x: number, y: number, z: number, color?: string) {
  if (queue.length < 32) queue.push({ kind, x, y, z, color });
}

const MAX = 128;
const RINGS = 10;

// particle state, struct-of-arrays
const px = new Float32Array(MAX);
const py = new Float32Array(MAX);
const pz = new Float32Array(MAX);
const vx = new Float32Array(MAX);
const vy = new Float32Array(MAX);
const vz = new Float32Array(MAX);
const life = new Float32Array(MAX); // seconds left; <= 0 is dead
const maxLife = new Float32Array(MAX);
const size = new Float32Array(MAX);
const grav = new Float32Array(MAX);
const spin = new Float32Array(MAX);
let cursor = 0;

const ringT = new Float32Array(RINGS); // elapsed
const ringDur = new Float32Array(RINGS).fill(-1); // -1 = idle
const ringR0 = new Float32Array(RINGS);
const ringR1 = new Float32Array(RINGS);
const ringA = new Float32Array(RINGS);
let ringCursor = 0;

const partGeom = new THREE.OctahedronGeometry(1, 0);
const partMat = new THREE.MeshBasicMaterial({ toneMapped: false });
const ringGeom = new THREE.RingGeometry(0.82, 1, 40, 1);
ringGeom.rotateX(-Math.PI / 2);

const colorBuf = new Float32Array(MAX * 3).fill(1);
const dummy = new THREE.Object3D();
const tmpColor = new THREE.Color();
const PALETTE = {
  dust: ['#FFF8EC', '#F1E6D2', '#E8DCC6'],
  sparkle: ['#FFD84D', '#FFFFFF', '#FF8CC6', '#FFE9A0', '#B79CFF'],
  glitch: ['#FF2E63', '#14102B', '#FF2E63', '#00E5FF'],
};
const RING_COLOR = { dust: '#FFF6E6', sparkle: '#FFD84D', glitch: '#FF2E63' };

function emit(i: number, x: number, y: number, z: number, a: number, speed: number, up: number, l: number, s: number, g: number, col: string, mesh: THREE.InstancedMesh) {
  px[i] = x;
  py[i] = y;
  pz[i] = z;
  vx[i] = Math.cos(a) * speed;
  vz[i] = Math.sin(a) * speed;
  vy[i] = up;
  life[i] = maxLife[i] = l;
  size[i] = s;
  grav[i] = g;
  spin[i] = (Math.random() - 0.5) * 14;
  mesh.setColorAt(i, tmpColor.set(col));
}

export function Effects() {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const rings = useRef<(THREE.Mesh | null)[]>([]);

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    life.fill(0);
    ringDur.fill(-1);
    dummy.scale.setScalar(0);
    dummy.updateMatrix();
    for (let i = 0; i < MAX; i++) {
      m.setMatrixAt(i, dummy.matrix);
      m.setColorAt(i, tmpColor.set('#ffffff'));
    }
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, []);

  const startRing = (x: number, y: number, z: number, r0: number, r1: number, dur: number, alpha: number, color: string) => {
    const i = ringCursor;
    ringCursor = (ringCursor + 1) % RINGS;
    const r = rings.current[i];
    if (!r) return;
    ringT[i] = 0;
    ringDur[i] = dur;
    ringR0[i] = r0;
    ringR1[i] = r1;
    ringA[i] = alpha;
    r.position.set(x, y, z);
    (r.material as THREE.MeshBasicMaterial).color.set(color);
    r.visible = true;
  };

  useFrame((_, rawDt) => {
    const m = mesh.current;
    if (!m) return;
    const dt = Math.min(rawDt, 1 / 20);
    let colorsDirty = false;

    // spawn queued bursts
    while (queue.length) {
      const s = queue.shift()!;
      colorsDirty = true;
      const pal = PALETTE[s.kind];
      if (s.kind === 'dust') {
        const n = REDUCED_MOTION ? 5 : 10;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + Math.random() * 0.5;
          emit(cursor, s.x + Math.cos(a) * 0.14, s.y + 0.03, s.z + Math.sin(a) * 0.14, a, 0.9 + Math.random() * 0.5, 0.35 + Math.random() * 0.35, 0.32 + Math.random() * 0.12, 0.045 + Math.random() * 0.025, -2.5, pal[k % pal.length], m);
          cursor = (cursor + 1) % MAX;
        }
        startRing(s.x, s.y + 0.02, s.z, 0.12, 0.5, 0.3 * MOTION + 0.05, 0.7, RING_COLOR.dust);
      } else if (s.kind === 'sparkle') {
        const n = REDUCED_MOTION ? 8 : 22;
        for (let k = 0; k < n; k++) {
          const a = (k / n) * Math.PI * 2 + Math.random() * 0.4;
          emit(cursor, s.x, s.y + 0.25 + Math.random() * 0.4, s.z, a, 0.7 + Math.random() * 1.1, 1.4 + Math.random() * 1.6, 0.55 + Math.random() * 0.35, 0.04 + Math.random() * 0.04, -4.5, s.color && k % 4 === 0 ? s.color : pal[k % pal.length], m);
          cursor = (cursor + 1) % MAX;
        }
        startRing(s.x, s.y + 0.03, s.z, 0.15, 0.95, 0.45, 0.9, RING_COLOR.sparkle);
        startRing(s.x, s.y + 0.04, s.z, 0.1, 0.6, 0.32, 0.8, '#FFFFFF');
      } else {
        const n = REDUCED_MOTION ? 6 : 14;
        for (let k = 0; k < n; k++) {
          const a = Math.random() * Math.PI * 2;
          emit(cursor, s.x + (Math.random() - 0.5) * 0.3, s.y + Math.random() * 0.5, s.z + (Math.random() - 0.5) * 0.3, a, 0.6 + Math.random() * 1.2, 0.3 + Math.random() * 0.8, 0.22 + Math.random() * 0.18, 0.04 + Math.random() * 0.03, -3, pal[k % pal.length], m);
          cursor = (cursor + 1) % MAX;
        }
        startRing(s.x, s.y + 0.02, s.z, 0.2, 0.8, 0.3, 0.85, RING_COLOR.glitch);
      }
    }

    // particles
    let any = false;
    for (let i = 0; i < MAX; i++) {
      if (life[i] <= 0) continue;
      life[i] -= dt;
      if (life[i] <= 0) {
        dummy.scale.setScalar(0);
        dummy.position.set(0, -10, 0);
        dummy.updateMatrix();
        m.setMatrixAt(i, dummy.matrix);
        any = true;
        continue;
      }
      vy[i] += grav[i] * dt;
      const drag = Math.max(0, 1 - dt * 4.5);
      vx[i] *= drag;
      vz[i] *= drag;
      px[i] += vx[i] * dt;
      py[i] += vy[i] * dt;
      pz[i] += vz[i] * dt;
      if (py[i] < 0.29) {
        py[i] = 0.29;
        vy[i] = 0;
      }
      const k = life[i] / maxLife[i]; // 1 -> 0
      dummy.position.set(px[i], py[i], pz[i]);
      dummy.rotation.set(spin[i] * k, spin[i] * k * 0.7, 0);
      dummy.scale.setScalar(size[i] * Math.min(1, k * 2.2));
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      any = true;
    }
    if (any) m.instanceMatrix.needsUpdate = true;
    if (colorsDirty && m.instanceColor) m.instanceColor.needsUpdate = true;

    // rings
    for (let i = 0; i < RINGS; i++) {
      if (ringDur[i] < 0) continue;
      const r = rings.current[i];
      if (!r) continue;
      ringT[i] += dt;
      const k = ringT[i] / ringDur[i];
      if (k >= 1) {
        ringDur[i] = -1;
        r.visible = false;
        continue;
      }
      const e = 1 - (1 - k) * (1 - k);
      r.scale.setScalar(ringR0[i] + (ringR1[i] - ringR0[i]) * e);
      (r.material as THREE.MeshBasicMaterial).opacity = ringA[i] * (1 - k);
    }
  });

  return (
    <group>
      <instancedMesh ref={mesh} args={[partGeom, partMat, MAX]} frustumCulled={false} renderOrder={3}>
        <instancedBufferAttribute attach="instanceColor" args={[colorBuf, 3]} />
      </instancedMesh>
      {Array.from({ length: RINGS }, (_, i) => (
        <mesh
          key={i}
          ref={(r) => {
            rings.current[i] = r;
          }}
          geometry={ringGeom}
          visible={false}
          renderOrder={2}
        >
          <meshBasicMaterial transparent depthWrite={false} toneMapped={false} />
        </mesh>
      ))}
    </group>
  );
}
