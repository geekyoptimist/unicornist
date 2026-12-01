import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import * as THREE from 'three';

export function Ocean() {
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
