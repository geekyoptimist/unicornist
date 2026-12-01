import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import type { Resource } from '../../game/types';
import { TOP, iconTexture } from './common';

export interface Floater {
  key: string;
  x: number;
  z: number;
  res: Resource;
  n: number;
  delay: number;
}

export function FloaterSprite({ f, onDone }: { f: Floater; onDone: () => void }) {
  const ref = useRef<THREE.Sprite>(null);
  const t = useRef(-f.delay);
  useFrame((_, dt) => {
    t.current += dt;
    if (!ref.current) return;
    const k = Math.max(0, t.current);
    ref.current.position.set(f.x, TOP + 0.5 + k * 1.1, f.z);
    const m = ref.current.material as THREE.SpriteMaterial;
    m.opacity = t.current < 0 ? 0 : k < 0.15 ? k / 0.15 : Math.max(0, 1 - (k - 0.8) / 0.6);
    const s = 0.42 * Math.min(1, k * 4 + 0.3);
    ref.current.scale.set(s, s, s);
    if (k > 1.5) onDone();
  });
  return (
    <sprite ref={ref} position={[f.x, TOP + 0.5, f.z]}>
      <spriteMaterial map={iconTexture(f.res)} transparent opacity={0} depthWrite={false} />
    </sprite>
  );
}
