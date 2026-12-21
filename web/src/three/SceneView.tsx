// Shared 3D scene used by the customer viewer and the designer editor.
import { ContactShadows, Environment, Lightformer, OrbitControls } from '@react-three/drei';
import { Canvas, useThree, type ThreeEvent } from '@react-three/fiber';
import { forwardRef, useCallback, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import { getWalls, polygonArea } from '../../../shared/geometry';
import type { MaterialVariant, Scene, SceneElement, Slot } from '../../../shared/types';
import { ElementMesh } from './ElementMesh';
import { RoomMesh } from './RoomMesh';

export type CameraPreset = 'overview' | 'front' | 'top';

export interface SceneViewHandle {
  setPreset: (p: CameraPreset) => void;
  /** JPEG snapshots of the current view (longest side = each size), without see-through walls or highlights. */
  snapshot: (sizes: number[]) => Promise<Blob[]>;
}

type SnapshotFn = (sizes: number[]) => Promise<Blob[]>;

/** Renders one clean frame (faded walls and glow overlays hidden) and copies it at the requested sizes. */
function Snapshotter({ snapRef }: { snapRef: React.MutableRefObject<SnapshotFn> }) {
  const { gl, scene, camera } = useThree();
  snapRef.current = async (sizes) => {
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
      const mats = Array.isArray(m) ? m : m ? [m] : [];
      if (o.visible && mats.some((x) => x.transparent && x.opacity < 0.95 && !(x as THREE.MeshPhysicalMaterial).transmission)) {
        o.visible = false;
        hidden.push(o);
      }
    });
    gl.render(scene, camera);
    const src = gl.domElement;
    const out = await Promise.all(
      sizes.map((size) => {
        const k = size / Math.max(src.width, src.height);
        const c = document.createElement('canvas');
        c.width = Math.round(src.width * k);
        c.height = Math.round(src.height * k);
        c.getContext('2d')!.drawImage(src, 0, 0, c.width, c.height);
        return new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('snapshot failed'))), 'image/jpeg', 0.9));
      }),
    );
    hidden.forEach((o) => (o.visible = true));
    gl.render(scene, camera);
    return out;
  };
  return null;
}

interface Props {
  scene: Scene;
  resolve: (elementId: string, slot: Slot) => MaterialVariant | null;
  selectedId?: string | null;
  onSelect?: (id: string | null) => void;
  /** editor mode: drag elements on the floor with wall snapping */
  editable?: boolean;
  onMoveStart?: (id: string) => void;
  onMove?: (id: string, position: [number, number, number], rotationY: number) => void;
  onMoveEnd?: (id: string) => void;
  onMeshInfo?: (elementId: string, info: { name: string; area: number }[]) => void;
  className?: string;
  shadows?: boolean;
}

function roomBounds(scene: Scene) {
  const xs = scene.room.floor.map((p) => p[0]);
  const zs = scene.room.floor.map((p) => p[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  return { cx: (minX + maxX) / 2, cz: (minZ + maxZ) / 2, sx: maxX - minX, sz: maxZ - minZ, h: scene.room.wallHeight };
}

function CameraRig({ scene, presetRef }: { scene: Scene; presetRef: React.MutableRefObject<(p: CameraPreset) => void> }) {
  const { camera, controls } = useThree() as unknown as { camera: THREE.PerspectiveCamera; controls: OrbitControlsImpl | null };
  const b = useMemo(() => roomBounds(scene), [scene]);
  const anim = useRef<{ from: THREE.Vector3; to: THREE.Vector3; tFrom: THREE.Vector3; tTo: THREE.Vector3; start: number } | null>(null);

  const go = useCallback(
    (p: CameraPreset, instant = false) => {
      const size = Math.max(b.sx, b.sz);
      const aspect = camera.aspect || 1;
      const halfFov = ((camera.fov || 45) * Math.PI) / 360;
      // distance so the room's diagonal fits horizontally and vertically
      const radius = Math.hypot(b.sx, b.sz, b.h) / 2;
      const fitFov = Math.min(halfFov, Math.atan(Math.tan(halfFov) * aspect));
      const dist = (radius / Math.tan(fitFov)) * 0.82;
      const target = new THREE.Vector3(b.cx, p === 'top' ? 0 : b.h * 0.35, b.cz);
      let pos: THREE.Vector3;
      if (p === 'top') pos = new THREE.Vector3(b.cx, dist * 1.05 + b.h, b.cz + 0.001);
      else if (p === 'front') pos = new THREE.Vector3(b.cx, b.h * 0.6, b.cz + dist);
      else pos = target.clone().add(new THREE.Vector3(0.55, 0.72, 0.85).normalize().multiplyScalar(dist));
      void size;
      if (instant || !controls) {
        camera.position.copy(pos);
        camera.lookAt(target);
        if (controls) {
          controls.target.copy(target);
          controls.update();
        }
        return;
      }
      anim.current = { from: camera.position.clone(), to: pos, tFrom: controls.target.clone(), tTo: target, start: performance.now() };
      const step = () => {
        const a = anim.current;
        if (!a) return;
        const t = Math.min(1, (performance.now() - a.start) / 600);
        const k = 1 - Math.pow(1 - t, 3);
        camera.position.lerpVectors(a.from, a.to, k);
        controls.target.lerpVectors(a.tFrom, a.tTo, k);
        controls.update();
        if (t < 1) requestAnimationFrame(step);
        else anim.current = null;
      };
      requestAnimationFrame(step);
    },
    [b, camera, controls],
  );

  presetRef.current = go;
  if (typeof location !== 'undefined' && location.search.includes('debug')) (window as unknown as { __cam: unknown }).__cam = { camera, controls };
  const initialized = useRef(false);
  useEffect(() => {
    if (controls && !initialized.current) {
      initialized.current = true;
      go('overview', true);
    }
  }, [controls, go]);
  return null;
}

function snapToWalls(scene: Scene, el: SceneElement, x: number, z: number): { pos: [number, number]; rot: number | null } {
  const walls = getWalls(scene.room.floor);
  const half = el.params.depth / 2;
  let best: { pos: [number, number]; rot: number; dist: number } | null = null;
  for (const w of walls) {
    const vx = x - w.start[0];
    const vz = z - w.start[1];
    const t = Math.max(0, Math.min(w.length, vx * w.dir[0] + vz * w.dir[1]));
    const px = w.start[0] + w.dir[0] * t;
    const pz = w.start[1] + w.dir[1] * t;
    const dist = Math.hypot(x - px, z - pz);
    if (dist < half + 0.3 && (!best || dist < best.dist)) {
      const rot = Math.round((Math.atan2(w.inward[0], w.inward[1]) * 180) / Math.PI);
      best = { pos: [px + w.inward[0] * (half + 0.002), pz + w.inward[1] * (half + 0.002)], rot, dist };
    }
  }
  if (best) return { pos: best.pos, rot: best.rot };
  return { pos: [Math.round(x / 0.05) * 0.05, Math.round(z / 0.05) * 0.05], rot: null };
}

function DragLayer({
  scene,
  dragging,
  onMove,
  onEnd,
}: {
  scene: Scene;
  dragging: { id: string; offset: [number, number] } | null;
  onMove: Props['onMove'];
  onEnd: () => void;
}) {
  const { controls } = useThree() as unknown as { controls: OrbitControlsImpl | null };
  useEffect(() => {
    if (controls) controls.enabled = !dragging;
  }, [dragging, controls]);
  useEffect(() => {
    if (!dragging) return;
    const up = () => onEnd();
    window.addEventListener('pointerup', up);
    return () => window.removeEventListener('pointerup', up);
  }, [dragging, onEnd]);
  if (!dragging) return null;
  return (
    <mesh
      rotation={[-Math.PI / 2, 0, 0]}
      position={[0, 0.001, 0]}
      onPointerMove={(e) => {
        const el = scene.elements.find((x) => x.id === dragging.id);
        if (!el || !onMove) return;
        const x = e.point.x - dragging.offset[0];
        const z = e.point.z - dragging.offset[1];
        const snapped = snapToWalls(scene, el, x, z);
        onMove(el.id, [snapped.pos[0], el.position[1], snapped.pos[1]], snapped.rot ?? el.rotationY);
      }}
    >
      <planeGeometry args={[200, 200]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}

export const SceneView = forwardRef<SceneViewHandle, Props>(function SceneView(
  { scene, resolve, selectedId, onSelect, editable, onMoveStart, onMove, onMoveEnd, onMeshInfo, className, shadows = true },
  ref,
) {
  const presetRef = useRef<(p: CameraPreset) => void>(() => {});
  const snapRef = useRef<SnapshotFn>(async () => []);
  useImperativeHandle(ref, () => ({ setPreset: (p) => presetRef.current(p), snapshot: (sizes) => snapRef.current(sizes) }), []);
  const [dragging, setDragging] = useState<{ id: string; offset: [number, number] } | null>(null);
  const b = roomBounds(scene);
  const size = Math.max(b.sx, b.sz, 2);
  const downAt = useRef<{ x: number; y: number } | null>(null);

  const resolveRoom = useCallback((slot: Slot | undefined) => (slot ? resolve('room', slot) : null), [resolve]);

  const endDrag = useCallback(() => {
    if (dragging) onMoveEnd?.(dragging.id);
    setDragging(null);
  }, [dragging, onMoveEnd]);

  const isClick = (e: ThreeEvent<MouseEvent>) => {
    const d = downAt.current;
    return !d || Math.hypot(e.nativeEvent.clientX - d.x, e.nativeEvent.clientY - d.y) < 6;
  };

  return (
    <div className={className ?? 'h-full w-full'}>
      <Canvas
        shadows={shadows ? 'percentage' : false}
        dpr={[1, 2]}
        camera={{ fov: 45, near: 0.05, far: 200, position: [b.cx + 6, 6, b.cz + 6] }}
        gl={{ antialias: true, preserveDrawingBuffer: false }}
        onPointerDown={(e) => {
          downAt.current = { x: e.clientX, y: e.clientY };
        }}
        onPointerMissed={(e) => {
          if (e.type === 'click') onSelect?.(null);
        }}
        style={{ touchAction: 'none' }}
      >
        <color attach="background" args={['#ece8e1']} />
        <hemisphereLight args={['#fffaf0', '#b9ad9c', 0.55]} />
        <directionalLight
          position={[b.cx + size * 0.6, b.h * 2.5, b.cz + size * 0.9]}
          intensity={1.6}
          castShadow={shadows}
          shadow-mapSize={[1024, 1024]}
          shadow-camera-left={-size}
          shadow-camera-right={size}
          shadow-camera-top={size}
          shadow-camera-bottom={-size}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
          shadow-radius={6}
        >
          <object3D attach="target" position={[b.cx, 0, b.cz]} />
        </directionalLight>
        <Environment resolution={128} frames={1}>
          <Lightformer intensity={1.4} position={[0, 5, 0]} rotation-x={Math.PI / 2} scale={[10, 10, 1]} color="#fff6e8" />
          <Lightformer intensity={0.7} position={[-6, 2, 0]} rotation-y={Math.PI / 2} scale={[10, 4, 1]} color="#eef3ff" />
          <Lightformer intensity={0.7} position={[6, 2, 0]} rotation-y={-Math.PI / 2} scale={[10, 4, 1]} color="#fff1dc" />
        </Environment>

        <RoomMesh
          room={scene.room}
          resolve={resolveRoom}
          onSurfaceClick={
            onSelect
              ? (s) => {
                  onSelect(`room:${s}`);
                }
              : undefined
          }
          highlightSurface={selectedId?.startsWith('room:') ? selectedId.slice(5) : null}
        />
        {scene.elements.map((el) => (
          <ElementMesh
            key={el.id}
            element={el}
            resolve={(slot) => resolve(el.id, slot)}
            selected={selectedId === el.id}
            onMeshInfo={onMeshInfo ? (info) => onMeshInfo(el.id, info) : undefined}
            onPointerDown={
              editable
                ? (e) => {
                    e.stopPropagation();
                    onSelect?.(el.id);
                    if (e.nativeEvent.button !== 0) return;
                    onMoveStart?.(el.id);
                    setDragging({ id: el.id, offset: [e.point.x - el.position[0], e.point.z - el.position[2]] });
                  }
                : undefined
            }
            onClick={(e) => {
              e.stopPropagation();
              if (!editable && isClick(e)) onSelect?.(el.id);
            }}
          />
        ))}
        {editable && <DragLayer scene={scene} dragging={dragging} onMove={onMove} onEnd={endDrag} />}
        <ContactShadows position={[b.cx, 0.002, b.cz]} scale={size * 1.6} blur={2.4} opacity={0.35} far={2} resolution={512} frames={editable ? Infinity : 40} />
        <OrbitControls
          makeDefault
          enableDamping
          dampingFactor={0.12}
          maxPolarAngle={Math.PI / 2 - 0.02}
          minDistance={0.8}
          maxDistance={Math.max(25, size * 5)}
        />
        <CameraRig scene={scene} presetRef={presetRef} />
        <Snapshotter snapRef={snapRef} />
      </Canvas>
    </div>
  );
});

export function roomAreaLabel(scene: Scene) {
  return polygonArea(scene.room.floor).toFixed(1);
}
