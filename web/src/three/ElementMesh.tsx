import { useGLTF } from '@react-three/drei';
import type { ThreeEvent } from '@react-three/fiber';
import { Suspense, useEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { MaterialVariant, SceneElement, Slot } from '../../../shared/types';
import { fileUrl } from '../lib/api';
import { buildElementGeometry } from './geometry';
import { fallbackMaterial, materialForVariant } from './textures';

interface Props {
  element: SceneElement;
  resolve: (slot: Slot) => MaterialVariant | null;
  selected?: boolean;
  onPointerDown?: (e: ThreeEvent<PointerEvent>) => void;
  onClick?: (e: ThreeEvent<MouseEvent>) => void;
  onMeshInfo?: (info: { name: string; area: number }[]) => void;
}

const selectMat = new THREE.LineBasicMaterial({ color: '#f59e0b' });

export function ElementMesh({ element, resolve, selected, onPointerDown, onClick, onMeshInfo }: Props) {
  const paramsKey = JSON.stringify(element.params);
  const geos = useMemo(
    () => buildElementGeometry(element.type, element.params),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [element.type, paramsKey],
  );
  useEffect(() => () => Object.values(geos).forEach((g) => g.dispose()), [geos]);

  const { width: w, height: h, depth: d } = element.params;
  const outline = useMemo(() => {
    const g = new THREE.EdgesGeometry(new THREE.BoxGeometry(w + 0.02, h + 0.02, d + 0.02));
    g.translate(0, h / 2, 0);
    return g;
  }, [w, h, d]);

  return (
    <group
      position={element.position}
      rotation={[0, (element.rotationY * Math.PI) / 180, 0]}
      onPointerDown={onPointerDown}
      onClick={onClick}
      userData={{ elementId: element.id }}
    >
      {element.type === 'custom_glb' && element.glbKey ? (
        <Suspense fallback={<mesh position={[0, h / 2, 0]} material={fallbackMaterial}><boxGeometry args={[w, h, d]} /></mesh>}>
          <GlbModel element={element} resolve={resolve} onMeshInfo={onMeshInfo} />
        </Suspense>
      ) : (
        element.slots.map((slot) => {
          const g = geos[slot.id];
          if (!g) return null;
          return <mesh key={slot.id} geometry={g} material={materialForVariant(resolve(slot))} castShadow receiveShadow />;
        })
      )}
      {selected && <lineSegments geometry={outline} material={selectMat} />}
    </group>
  );
}

function GlbModel({ element, resolve, onMeshInfo }: Pick<Props, 'element' | 'resolve' | 'onMeshInfo'>) {
  const gltf = useGLTF(fileUrl(element.glbKey!));
  const scene = useMemo(() => gltf.scene.clone(true), [gltf.scene]);
  const paramsKey = JSON.stringify(element.params);
  useEffect(() => {
    if (!onMeshInfo) return;
    const areas = meshAreas(scene);
    onMeshInfo(Object.entries(areas).map(([name, area]) => ({ name, area: Math.round(area * 1000) / 1000 })));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, paramsKey]);

  const slotMap = element.meshSlots ?? {};
  const firstSlot = element.slots[0];
  useEffect(() => {
    let i = 0;
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const name = m.name || `mesh_${i}`;
      i++;
      const slotId = slotMap[name];
      const slot = element.slots.find((s) => s.id === slotId) ?? firstSlot;
      if (slot && (slotId || !Object.keys(slotMap).length)) m.material = materialForVariant(resolve(slot));
      m.castShadow = true;
      m.receiveShadow = true;
    });
  });

  // Fit the model's footprint into params.width/depth/height (models are expected in meters).
  const box = useMemo(() => new THREE.Box3().setFromObject(scene), [scene]);
  const size = box.getSize(new THREE.Vector3());
  const sx = size.x > 0 ? element.params.width / size.x : 1;
  const sy = size.y > 0 ? element.params.height / size.y : 1;
  const sz = size.z > 0 ? element.params.depth / size.z : 1;
  const center = box.getCenter(new THREE.Vector3());
  return (
    <group scale={[sx, sy, sz]}>
      <primitive object={scene} position={[-center.x, -box.min.y, -center.z]} />
    </group>
  );
}

/** Surface area of named meshes (m², world scale), used to price custom GLB slots. */
export function meshAreas(root: THREE.Object3D): Record<string, number> {
  const out: Record<string, number> = {};
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const c = new THREE.Vector3();
  root.updateWorldMatrix(true, true);
  let i = 0;
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (!m.isMesh) return;
    const name = m.name || `mesh_${i}`;
    i++;
    const g = m.geometry as THREE.BufferGeometry;
    const pos = g.attributes.position as THREE.BufferAttribute;
    const idx = g.index;
    let area = 0;
    const tri = (i0: number, i1: number, i2: number) => {
      a.fromBufferAttribute(pos, i0).applyMatrix4(m.matrixWorld);
      b.fromBufferAttribute(pos, i1).applyMatrix4(m.matrixWorld);
      c.fromBufferAttribute(pos, i2).applyMatrix4(m.matrixWorld);
      area += b.sub(a).cross(c.sub(a)).length() / 2;
    };
    if (idx) for (let k = 0; k < idx.count; k += 3) tri(idx.getX(k), idx.getX(k + 1), idx.getX(k + 2));
    else for (let k = 0; k < pos.count; k += 3) tri(k, k + 1, k + 2);
    out[name] = (out[name] ?? 0) + area;
  });
  return out;
}
