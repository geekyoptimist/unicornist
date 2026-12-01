import { useFrame } from '@react-three/fiber';
import { memo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Hex, SectorType } from '../../game/types';
import { INK, SECTOR_COLOR, SECTOR_DARK, SECTOR_TOP } from '../theme';
import { TILE_H, TOP, iconTexture, seeded, tokenTexture } from './common';

const iconAt = (i: number): [number, number] => [Math.cos((i / 6) * Math.PI * 2 + 0.5) * 0.6, Math.sin((i / 6) * Math.PI * 2 + 0.5) * 0.6];
const ICON_SPOT: Record<SectorType, [number, number]> = {
  cash: iconAt(3),
  talent: iconAt(5),
  ip: iconAt(3),
  code: iconAt(4),
  users: iconAt(4),
  saturated: [0, 0],
};

export const Prop = memo(function Prop({ hex }: { hex: Hex }) {
  const r = seeded(hex.id + 11);
  const spots = [0, 1, 2, 3, 4, 5].map((i) => {
    const a = (i / 6) * Math.PI * 2 + 0.5;
    return [Math.cos(a) * 0.56, Math.sin(a) * 0.56] as [number, number];
  });
  const pick = (k: number) => spots.filter((_, i) => i % 2 === k % 2).slice(0, 3);
  const c = SECTOR_COLOR[hex.sector];
  switch (hex.sector) {
    case 'cash':
      // Grain-gold coin stacks
      return (
        <group>
          {pick(0).map(([x, z], i) => {
            const n = 2 + Math.floor(r() * 3);
            return (
              <group key={i} position={[x, TOP, z]}>
                {Array.from({ length: n }).map((_, k) => (
                  <mesh key={k} castShadow position={[(k % 2) * 0.015, 0.03 + k * 0.055, 0]}>
                    <cylinderGeometry args={[0.11, 0.11, 0.05, 14]} />
                    <meshStandardMaterial color={k % 2 ? '#F6C653' : '#E9A91C'} roughness={0.35} metalness={0.25} />
                  </mesh>
                ))}
              </group>
            );
          })}
        </group>
      );
    case 'code':
      // Stacked code bricks
      return (
        <group>
          {pick(1).map(([x, z], i) => (
            <group key={i} position={[x, TOP, z]} rotation={[0, r() * Math.PI, 0]}>
              {[
                [-0.07, 0.04, 0],
                [0.07, 0.04, 0],
                [0, 0.12, 0],
              ].map(([bx, by, bz], k) => (
                <group key={k} position={[bx, by, bz]}>
                  <mesh castShadow>
                    <boxGeometry args={[0.13, 0.08, 0.1]} />
                    <meshStandardMaterial color={k === 2 ? '#B84A33' : '#A8442F'} roughness={0.8} />
                  </mesh>
                  <mesh position={[0, 0, 0.051]}>
                    <planeGeometry args={[0.07, 0.018]} />
                    <meshBasicMaterial color="#FFE1D6" />
                  </mesh>
                </group>
              ))}
            </group>
          ))}
        </group>
      );
    case 'talent':
      return (
        <group>
          {pick(0).map(([x, z], i) => (
            <group key={i} position={[x, TOP, z]}>
              <mesh castShadow position={[0, 0.06, 0]}>
                <cylinderGeometry args={[0.03, 0.03, 0.12, 5]} />
                <meshStandardMaterial color="#7A4B21" />
              </mesh>
              <mesh castShadow position={[0, 0.22, 0]}>
                <coneGeometry args={[0.13, 0.28, 6]} />
                <meshStandardMaterial color="#3E9B4F" flatShading />
              </mesh>
            </group>
          ))}
          <mesh castShadow position={[spots[1][0], TOP + 0.08, spots[1][1]]}>
            <boxGeometry args={[0.22, 0.16, 0.14]} />
            <meshStandardMaterial color="#FFF3D6" />
          </mesh>
        </group>
      );
    case 'users':
      return (
        <group>
          {pick(1).map(([x, z], i) => (
            <Bobber key={i} phase={i * 1.7 + hex.id}>
              <mesh castShadow position={[x, TOP + 0.2, z]}>
                <icosahedronGeometry args={[0.1 + r() * 0.04, 0]} />
                <meshStandardMaterial color="#FFFFFF" flatShading />
              </mesh>
            </Bobber>
          ))}
        </group>
      );
    case 'ip':
      return (
        <group>
          {pick(0).map(([x, z], i) => (
            <group key={i} position={[x, TOP, z]}>
              <mesh castShadow position={[0, 0.09, 0]}>
                <coneGeometry args={[0.13, 0.2, 5]} />
                <meshStandardMaterial color="#6F7F8C" roughness={0.7} flatShading />
              </mesh>
              <mesh castShadow position={[0, 0.22, 0]}>
                <octahedronGeometry args={[0.07, 0]} />
                <meshStandardMaterial color="#DCE3E8" emissive="#FFD84D" emissiveIntensity={0.35} roughness={0.2} flatShading />
              </mesh>
              <mesh position={[0, 0.06, 0]}>
                <coneGeometry args={[0.09, 0.1, 5]} />
                <meshStandardMaterial color="#5D6D7A" roughness={0.8} flatShading />
              </mesh>
            </group>
          ))}
        </group>
      );
    case 'saturated':
      return (
        <group>
          {Array.from({ length: 14 }).map((_, i) => {
            const a = r() * Math.PI * 2;
            const d = 0.25 + r() * 0.45;
            const h = 0.05 + r() * 0.1;
            return (
              <mesh key={i} castShadow position={[Math.cos(a) * d, TOP + h / 2, Math.sin(a) * d]}>
                <boxGeometry args={[0.09, h, 0.09]} />
                <meshStandardMaterial color={['#B8AE9F', '#A39887', '#C9BFB0'][i % 3]} />
              </mesh>
            );
          })}
        </group>
      );
  }
});

export function Bobber({ children, phase }: { children: React.ReactNode; phase: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.position.y = Math.sin(clock.elapsedTime * 1.6 + phase) * 0.04;
  });
  return <group ref={ref}>{children}</group>;
}

export function Tile({ hex, pickable, selected, onPick, hacked }: { hex: Hex; pickable: boolean; selected: boolean; onPick?: () => void; hacked: boolean }) {
  const [hover, setHover] = useState(false);
  const lift = useRef(0);
  const ref = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    const target = pickable ? (hover ? 0.12 : 0.05) : 0;
    lift.current += (target - lift.current) * Math.min(1, dt * 10);
    if (ref.current) ref.current.position.y = lift.current;
  });
  const top = SECTOR_TOP[hex.sector];
  return (
    <group position={[hex.x, 0, hex.y]}>
      <group ref={ref}>
        <mesh
          castShadow
          receiveShadow
          position={[0, TILE_H / 2, 0]}
          onPointerOver={(e) => {
            if (!pickable) return;
            e.stopPropagation();
            setHover(true);
            document.body.style.cursor = 'pointer';
          }}
          onPointerOut={() => {
            setHover(false);
            document.body.style.cursor = '';
          }}
          onClick={(e) => {
            if (!pickable || !onPick) return;
            e.stopPropagation();
            onPick();
          }}
        >
          <cylinderGeometry args={[0.97, 1, TILE_H, 6]} />
          <meshStandardMaterial color={SECTOR_DARK[hex.sector]} roughness={0.85} />
        </mesh>
        <mesh receiveShadow position={[0, TILE_H + 0.001, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
          <circleGeometry args={[0.92, 6]} />
          <meshStandardMaterial color={selected ? '#FFF27A' : top} roughness={0.9} />
        </mesh>
        <Prop hex={hex} />
        <sprite position={[ICON_SPOT[hex.sector][0], TOP + 0.24, ICON_SPOT[hex.sector][1]]} scale={[0.42, 0.42, 1]}>
          <spriteMaterial map={iconTexture(hex.sector)} depthWrite={false} />
        </sprite>
        {hex.demand != null && (
          <group position={[0, TOP, 0]}>
            <mesh position={[0, 0.025, 0]} castShadow>
              <cylinderGeometry args={[0.31, 0.31, 0.05, 32]} />
              <meshStandardMaterial color={INK} />
            </mesh>
            <mesh position={[0, 0.052, 0]} rotation={[-Math.PI / 2, 0, 0]}>
              <circleGeometry args={[0.3, 32]} />
              <meshStandardMaterial map={tokenTexture(hex.demand)} roughness={0.8} />
            </mesh>
          </group>
        )}
        {pickable && (
          <mesh position={[0, TOP + 0.08, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
            <ringGeometry args={[0.8, 0.9, 6]} />
            <meshBasicMaterial color={hover ? '#FFF27A' : '#FFFFFF'} transparent opacity={0.9} />
          </mesh>
        )}
        {hacked && <HackGlitchTint />}
      </group>
    </group>
  );
}

export function HackGlitchTint() {
  const ref = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.opacity = 0.25 + 0.15 * Math.abs(Math.sin(clock.elapsedTime * 7)) * (Math.random() > 0.9 ? 2 : 1);
  });
  return (
    <mesh position={[0, TOP + 0.005, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
      <circleGeometry args={[0.95, 6]} />
      <meshBasicMaterial ref={ref} color="#1D1640" transparent opacity={0.3} />
    </mesh>
  );
}
