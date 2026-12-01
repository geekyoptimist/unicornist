import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';
import type { Hex } from '../../game/types';
import { INK } from '../theme';
import { Inked } from './common';

export function DropIn({ children, position, delay = 0 }: { children: React.ReactNode; position: [number, number, number]; delay?: number }) {
  const ref = useRef<THREE.Group>(null);
  const t = useRef(-delay);
  useFrame((_, dt) => {
    if (!ref.current) return;
    if (t.current >= 1) return;
    t.current = Math.min(1, t.current + dt * 2.6);
    const k = Math.max(0, t.current);
    // ease out with a small bounce
    const y = k < 1 ? (1 - k) * (1 - k) * 2.2 - Math.sin(k * Math.PI) * 0.05 : 0;
    ref.current.position.set(position[0], position[1] + y, position[2]);
    const s = 0.6 + 0.4 * Math.min(1, k * 1.5);
    ref.current.scale.setScalar(s);
  });
  return (
    <group ref={ref} position={[position[0], position[1] + 2.2, position[2]]}>
      {children}
    </group>
  );
}

export function FundingPiece({ color }: { color: string }) {
  return (
    <group>
      <Inked color={color} position={[0, 0.1, 0]}>
        <boxGeometry args={[0.24, 0.2, 0.24]} />
      </Inked>
      <Inked color={color} position={[0, 0.27, 0]} rotation={[0, Math.PI / 4, 0]} k={1.12}>
        <coneGeometry args={[0.2, 0.16, 4]} />
      </Inked>
      <mesh position={[0, 0.1, 0.121]}>
        <planeGeometry args={[0.07, 0.1]} />
        <meshBasicMaterial color={INK} />
      </mesh>
    </group>
  );
}

export function UnicornPiece({ color }: { color: string }) {
  const horn = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (horn.current) horn.current.rotation.y = clock.elapsedTime * 1.5;
  });
  return (
    <group>
      <Inked color={color} position={[0, 0.12, 0]} k={1.1}>
        <boxGeometry args={[0.32, 0.24, 0.32]} />
      </Inked>
      <Inked color={color} position={[0, 0.36, 0]}>
        <boxGeometry args={[0.2, 0.26, 0.2]} />
      </Inked>
      <mesh ref={horn} castShadow position={[0, 0.6, 0]}>
        <coneGeometry args={[0.07, 0.24, 6]} />
        <meshStandardMaterial color="#FFD84D" emissive="#FF5FA2" emissiveIntensity={0.25} metalness={0.4} roughness={0.2} flatShading />
      </mesh>
    </group>
  );
}

export function FeaturePiece({ color, len, angle }: { color: string; len: number; angle: number }) {
  return (
    <group rotation={[0, angle, 0]} position={[0, 0.05, 0]}>
      <mesh castShadow>
        <boxGeometry args={[len, 0.09, 0.1]} />
        <meshStandardMaterial color={color} roughness={0.45} />
      </mesh>
      <mesh>
        <boxGeometry args={[len + 0.03, 0.12, 0.14]} />
        <meshBasicMaterial color={INK} side={THREE.BackSide} />
      </mesh>
    </group>
  );
}

export function TheHack({ hex }: { hex: Hex }) {
  const ref = useRef<THREE.Group>(null);
  const pos = useRef(new THREE.Vector3(hex.x, 1.3, hex.y));
  useFrame(({ clock }, dt) => {
    if (!ref.current) return;
    const target = new THREE.Vector3(hex.x, 0.85 + Math.sin(clock.elapsedTime * 2) * 0.08, hex.y);
    pos.current.lerp(target, Math.min(1, dt * 4));
    ref.current.position.copy(pos.current);
    ref.current.rotation.y += dt * 1.2;
    const glitch = Math.random() > 0.94;
    ref.current.position.x += glitch ? (Math.random() - 0.5) * 0.08 : 0;
    ref.current.scale.setScalar(glitch ? 1.08 : 1);
  });
  return (
    <group ref={ref}>
      <mesh castShadow>
        <octahedronGeometry args={[0.28, 0]} />
        <meshStandardMaterial color="#14102B" roughness={0.3} metalness={0.5} flatShading />
      </mesh>
      <mesh>
        <octahedronGeometry args={[0.34, 0]} />
        <meshBasicMaterial color="#FF2E63" wireframe />
      </mesh>
      <pointLight color="#FF2E63" intensity={1.2} distance={2} />
    </group>
  );
}
