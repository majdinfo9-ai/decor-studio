import { Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { Canvas } from '@react-three/fiber';
import { useMemo } from 'react';
import type { MaterialVariant } from '../../../../shared/types';
import { box } from '../../three/geometry';
import { materialForVariant } from '../../three/textures';

/** Live 3D swatch: a sphere and a panel with real-world texture scale. */
export default function VariantPreview({ variant }: { variant: MaterialVariant }) {
  const mat = materialForVariant(variant);
  const panel = useMemo(() => box(0.9, 0.9, 0.03, 0, 0, 0), []);
  return (
    <div className="h-48 w-full overflow-hidden rounded-xl bg-stone-200">
      <Canvas camera={{ position: [0, 0.3, 2.2], fov: 40 }} dpr={[1, 2]}>
        <ambientLight intensity={0.4} />
        <directionalLight position={[2, 3, 2]} intensity={1.5} />
        <Environment resolution={64} frames={1}>
          <Lightformer intensity={1.5} position={[0, 4, 2]} scale={[6, 6, 1]} />
          <Lightformer intensity={0.6} position={[-4, 1, 0]} rotation-y={Math.PI / 2} scale={[6, 3, 1]} />
        </Environment>
        <mesh position={[-0.55, 0, 0]} material={mat}>
          <sphereGeometry args={[0.4, 48, 32]} />
        </mesh>
        <mesh position={[0.5, 0, 0]} rotation={[0, -0.35, 0]} geometry={panel} material={mat} />
        <OrbitControls enableZoom={false} enablePan={false} />
      </Canvas>
    </div>
  );
}
