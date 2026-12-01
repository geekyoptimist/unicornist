import { ThreeEvent, useFrame } from '@react-three/fiber';
import { useRef, useState } from 'react';
import * as THREE from 'three';
import { INK } from '../theme';
import { TOP } from './common';

export function VertexMarker({ x, z, onPick, kind }: { x: number; z: number; onPick: () => void; kind?: 'funding' | 'unicorn' }) {
  const ref = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar((hover ? 1.3 : 1) * (1 + Math.sin(clock.elapsedTime * 5) * 0.12));
  });
  return (
    <group
      ref={ref}
      position={[x, TOP + (kind === 'unicorn' ? 0.75 : 0.16), z]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHover(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHover(false);
        document.body.style.cursor = '';
      }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onPick();
      }}
    >
      {/* Big, high-contrast target: white core with a thick ink ring */}
      <mesh>
        <sphereGeometry args={[0.11, 16, 12]} />
        <meshBasicMaterial color={hover ? '#FFF27A' : '#FFFFFF'} />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[0.12, 0.18, 32]} />
        <meshBasicMaterial color={INK} side={THREE.DoubleSide} />
      </mesh>
      {/* Larger invisible hit area for fingers */}
      <mesh visible={false}>
        <sphereGeometry args={[0.3, 8, 6]} />
      </mesh>
    </group>
  );
}

export function EdgeMarker({ x, z, angle, len, onPick }: { x: number; z: number; angle: number; len: number; onPick: () => void }) {
  const [hover, setHover] = useState(false);
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.y = ref.current.scale.z = hover ? 1.3 : 1 + Math.sin(clock.elapsedTime * 5) * 0.15;
  });
  return (
    <group
      ref={ref}
      position={[x, TOP + 0.08, z]}
      rotation={[0, angle, 0]}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHover(true);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        setHover(false);
        document.body.style.cursor = '';
      }}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        onPick();
      }}
    >
      <mesh>
        <boxGeometry args={[len * 0.66, 0.12, 0.17]} />
        <meshBasicMaterial color={hover ? '#FFF27A' : '#FFFFFF'} />
      </mesh>
      <mesh>
        <boxGeometry args={[len * 0.66 + 0.06, 0.15, 0.25]} />
        <meshBasicMaterial color={INK} side={THREE.BackSide} />
      </mesh>
    </group>
  );
}
