import { Canvas, ThreeEvent, useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { pips } from '../game/board';
import type { FxEvent, G, Hex, Resource, SectorType } from '../game/types';
import { PLAYER_COLORS, SECTOR_COLOR, SECTOR_DARK, SECTOR_TOP, INK } from './theme';
import { iconDataUrl } from './icons';

export type Pick =
  | { kind: 'vertex'; ids: number[]; onPick: (id: number) => void; style?: 'funding' | 'unicorn' }
  | { kind: 'edge'; ids: number[]; onPick: (id: number) => void }
  | { kind: 'hex'; ids: number[]; onPick: (id: number) => void; selected?: number[] };

const TILE_H = 0.28;
const TOP = TILE_H;

// ---------- textures ----------

const texCache = new Map<string, THREE.Texture>();
function tokenTexture(n: number): THREE.Texture {
  const key = `tok${n}`;
  if (texCache.has(key)) return texCache.get(key)!;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#FFFBF2';
  g.beginPath();
  g.arc(128, 128, 124, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 10;
  g.strokeStyle = INK;
  g.stroke();
  const hot = n === 6 || n === 8;
  g.fillStyle = hot ? '#D7263D' : INK;
  g.font = `800 ${hot ? 128 : 116}px "Bricolage Grotesque", system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(String(n), 128, 116);
  const p = pips(n);
  const w = (p - 1) * 22;
  for (let i = 0; i < p; i++) {
    g.beginPath();
    g.arc(128 - w / 2 + i * 22, 196, 8, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  texCache.set(key, t);
  return t;
}

function labelTexture(text: string, sub: string, bg: string, fg = INK): THREE.Texture {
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
function iconTexture(r: SectorType): THREE.Texture {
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
function Inked({ children, color, position, rotation, k = 1.14, roughness = 0.4 }: { children: React.ReactElement; color: string; position?: [number, number, number]; rotation?: [number, number, number]; k?: number; roughness?: number }) {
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

// ---------- tiles and props ----------

function seeded(n: number) {
  let s = (n * 2654435761) >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Where each tile shows its resource icon: a prop-free spot on the outer ring
const iconAt = (i: number): [number, number] => [Math.cos((i / 6) * Math.PI * 2 + 0.5) * 0.6, Math.sin((i / 6) * Math.PI * 2 + 0.5) * 0.6];
const ICON_SPOT: Record<SectorType, [number, number]> = {
  cash: iconAt(3),
  talent: iconAt(5),
  ip: iconAt(3),
  code: iconAt(4),
  users: iconAt(4),
  saturated: [0, 0],
};

const Prop = memo(function Prop({ hex }: { hex: Hex }) {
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

function Bobber({ children, phase }: { children: React.ReactNode; phase: number }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.position.y = Math.sin(clock.elapsedTime * 1.6 + phase) * 0.04;
  });
  return <group ref={ref}>{children}</group>;
}

function Tile({ hex, pickable, selected, onPick, hacked }: { hex: Hex; pickable: boolean; selected: boolean; onPick?: () => void; hacked: boolean }) {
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

function HackGlitchTint() {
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

// ---------- pieces ----------

function DropIn({ children, position, delay = 0 }: { children: React.ReactNode; position: [number, number, number]; delay?: number }) {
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

function FundingPiece({ color }: { color: string }) {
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

function UnicornPiece({ color }: { color: string }) {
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

function FeaturePiece({ color, len, angle }: { color: string; len: number; angle: number }) {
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

function TheHack({ hex }: { hex: Hex }) {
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

// ---------- pick markers ----------

function VertexMarker({ x, z, onPick, kind }: { x: number; z: number; onPick: () => void; kind?: 'funding' | 'unicorn' }) {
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

function EdgeMarker({ x, z, angle, len, onPick }: { x: number; z: number; angle: number; len: number; onPick: () => void }) {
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

// ---------- floating revenue ----------

interface Floater {
  key: string;
  x: number;
  z: number;
  res: Resource;
  n: number;
  delay: number;
}

function FloaterSprite({ f, onDone }: { f: Floater; onDone: () => void }) {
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

// ---------- scene ----------

function CameraRig() {
  const { camera, size } = useThree();
  const controls = useThree((s) => s.controls) as any;
  useEffect(() => {
    const aspect = size.width / size.height;
    const portrait = aspect < 0.8;
    const dist = portrait ? 12.8 / Math.max(aspect, 0.42) : aspect < 1.2 ? 15 : 13.6;
    // On phones the dock covers the lower part of the screen, so aim below the centre to lift the board up.
    const tz = portrait ? 2.6 : 0.6;
    camera.position.set(0, dist * 0.88, dist * 0.48 + tz);
    camera.lookAt(0, 0, tz);
    camera.updateProjectionMatrix();
    if (controls?.target) {
      controls.target.set(0, 0, tz);
      controls.update();
    }
  }, [size.width, size.height, camera, controls]);
  return null;
}

function Ocean() {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.position.y = -0.06 + Math.sin(clock.elapsedTime * 0.8) * 0.015;
  });
  return (
    <group>
      <mesh ref={ref} receiveShadow rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[30, 64]} />
        <meshStandardMaterial color="#CBB9FF" roughness={1} />
      </mesh>
      {/* Water ring with a sandy coast; the Accelerators sit out on the water */}
      <mesh receiveShadow position={[0, -0.03, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
        <circleGeometry args={[6.1, 6]} />
        <meshStandardMaterial color="#3A8FC9" roughness={0.6} />
      </mesh>
      <mesh receiveShadow position={[0, -0.02, 0]} rotation={[-Math.PI / 2, 0, Math.PI / 6]}>
        <circleGeometry args={[4.75, 6]} />
        <meshStandardMaterial color="#F1DFA8" roughness={1} />
      </mesh>
    </group>
  );
}

export interface Board3DProps {
  G: G;
  pick: Pick | null;
  fx: FxEvent[];
  autoRotate?: boolean;
}

export function Board3D({ G, pick, fx, autoRotate }: Board3DProps) {
  const { board } = G;
  const [floaters, setFloaters] = useState<Floater[]>([]);
  const seenFx = useRef<number>(-1);

  useEffect(() => {
    const last = seenFx.current;
    if (last < 0) {
      seenFx.current = G.fxSeq;
      return;
    }
    const fresh = fx.filter((e) => e.seq > last);
    seenFx.current = G.fxSeq;
    const add: Floater[] = [];
    for (const e of fresh) {
      if (e.type !== 'revenue') continue;
      (e.data?.hits || []).forEach((h: any, i: number) => {
        const hex = board.hexes[h.hex];
        for (let k = 0; k < h.n; k++) add.push({ key: `${e.seq}-${i}-${k}`, x: hex.x + (k - (h.n - 1) / 2) * 0.25, z: hex.y, res: h.res, n: 1, delay: i * 0.08 + k * 0.1 });
      });
    }
    if (add.length) setFloaters((f) => [...f, ...add]);
  }, [G.fxSeq]); // eslint-disable-line react-hooks/exhaustive-deps

  const edgeGeom = useMemo(
    () =>
      board.edges.map((e) => {
        const a = board.vertices[e.v[0]];
        const b = board.vertices[e.v[1]];
        return { x: (a.x + b.x) / 2, z: (a.y + b.y) / 2, angle: -Math.atan2(b.y - a.y, b.x - a.x), len: Math.hypot(b.x - a.x, b.y - a.y) };
      }),
    [board],
  );

  const hexPick = pick?.kind === 'hex' ? pick : null;
  const vPick = pick?.kind === 'vertex' ? pick : null;
  const ePick = pick?.kind === 'edge' ? pick : null;

  return (
    <Canvas shadows dpr={[1, 2]} camera={{ fov: 38, near: 0.1, far: 100, position: [0, 10, 7] }} gl={{ antialias: true }}>
      <color attach="background" args={['#E4DAFF']} />
      <fog attach="fog" args={['#E4DAFF', 32, 60]} />
      <CameraRig />
      <ambientLight intensity={0.75} />
      <hemisphereLight args={['#FFF4E8', '#9C88FF', 0.55]} />
      <directionalLight
        castShadow
        position={[5, 10, 4]}
        intensity={1.5}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-7}
        shadow-camera-right={7}
        shadow-camera-top={7}
        shadow-camera-bottom={-7}
        shadow-bias={-0.0005}
      />
      <Ocean />
      {board.hexes.map((h) => (
        <Tile
          key={h.id}
          hex={h}
          hacked={G.hack === h.id}
          pickable={!!hexPick && hexPick.ids.includes(h.id)}
          selected={!!hexPick?.selected?.includes(h.id)}
          onPick={hexPick ? () => hexPick.onPick(h.id) : undefined}
        />
      ))}
      {board.ports.map((p) => {
        const label = p.kind === 'any' ? '3:1' : '2:1';
        const sub = p.kind === 'any' ? 'any' : p.kind === 'ip' ? 'IP' : p.kind[0].toUpperCase() + p.kind.slice(1);
        const bg = p.kind === 'any' ? '#FFFFFF' : SECTOR_TOP[p.kind];
        const va = board.vertices[p.vertices[0]];
        const vb = board.vertices[p.vertices[1]];
        return (
          <group key={p.id}>
            <sprite position={[p.x, 0.55, p.y]} scale={[0.9, 0.45, 1]}>
              <spriteMaterial map={labelTexture(label, sub, bg)} />
            </sprite>
            {[va, vb].map((v, i) => {
              const dx = p.x - v.x;
              const dz = p.y - v.y;
              const len = Math.hypot(dx, dz);
              return (
                <mesh key={i} position={[(p.x + v.x) / 2, 0.04, (p.y + v.y) / 2]} rotation={[0, -Math.atan2(dz, dx), 0]} receiveShadow>
                  <boxGeometry args={[len, 0.05, 0.08]} />
                  <meshStandardMaterial color="#B08A5A" />
                </mesh>
              );
            })}
          </group>
        );
      })}
      {Object.entries(G.features).map(([eid, owner]) => {
        const g = edgeGeom[Number(eid)];
        const col = PLAYER_COLORS[G.players[owner].color].hex;
        return (
          <DropIn key={`f${eid}`} position={[g.x, TOP, g.z]}>
            <FeaturePiece color={col} len={g.len * 0.78} angle={g.angle} />
          </DropIn>
        );
      })}
      {Object.entries(G.buildings).map(([vid, b]) => {
        const v = board.vertices[Number(vid)];
        const col = PLAYER_COLORS[G.players[b.owner].color].hex;
        return (
          <DropIn key={`b${vid}${b.kind}`} position={[v.x, TOP, v.y]}>
            {b.kind === 'unicorn' ? <UnicornPiece color={col} /> : <FundingPiece color={col} />}
          </DropIn>
        );
      })}
      <TheHack hex={board.hexes[G.hack]} />
      {vPick?.ids.map((id) => {
        const v = board.vertices[id];
        return <VertexMarker key={`vm${id}`} x={v.x} z={v.y} kind={vPick.style} onPick={() => vPick.onPick(id)} />;
      })}
      {ePick?.ids.map((id) => {
        const g = edgeGeom[id];
        return <EdgeMarker key={`em${id}`} {...g} onPick={() => ePick.onPick(id)} />;
      })}
      {floaters.map((f) => (
        <FloaterSprite key={f.key} f={f} onDone={() => setFloaters((fs) => fs.filter((x) => x.key !== f.key))} />
      ))}
      <OrbitControls
        enablePan={false}
        minPolarAngle={0.25}
        maxPolarAngle={1.05}
        minDistance={7}
        maxDistance={40}
        enableDamping
        dampingFactor={0.12}
        autoRotate={autoRotate}
        autoRotateSpeed={0.6}
        enabled={!autoRotate}
        makeDefault
      />
    </Canvas>
  );
}
