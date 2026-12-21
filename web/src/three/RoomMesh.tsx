import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { getWalls, polygonSignedArea, type Vec2 } from '../../../shared/geometry';
import type { MaterialVariant, Opening, Room, Slot } from '../../../shared/types';
import { box } from './geometry';
import { frameMaterial, glassMaterial, materialForVariant } from './textures';

const WALL_T = 0.12;

interface Props {
  room: Room;
  resolve: (slot: Slot | undefined) => MaterialVariant | null;
  showCeiling?: boolean;
  fadeWalls?: boolean;
  onSurfaceClick?: (surface: 'floor' | 'walls') => void;
  highlightSurface?: string | null;
}

function isConvex(pts: Vec2[], i: number, ccw: boolean) {
  const n = pts.length;
  const a = pts[(i - 1 + n) % n]!;
  const b = pts[i]!;
  const c = pts[(i + 1) % n]!;
  const cross = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
  return ccw ? cross > 0 : cross < 0;
}

/** Wall pieces around openings, in wall-local coordinates (x along wall, y up, z toward the room). */
function wallPieces(length: number, height: number, openings: Opening[], extStart: number, extEnd: number, zc: number) {
  const parts: THREE.BufferGeometry[] = [];
  const ops = [...openings].sort((a, b) => a.offset - b.offset);
  let cursor = -extStart;
  for (const o of ops) {
    const a = Math.max(0, Math.min(length, o.offset));
    const b = Math.max(a, Math.min(length, o.offset + o.width));
    if (a > cursor) parts.push(box(a - cursor, height, WALL_T, (cursor + a) / 2, height / 2, zc));
    const sill = o.type === 'door' ? 0 : o.sillHeight;
    const top = Math.min(height, sill + o.height);
    if (sill > 0) parts.push(box(b - a, sill, WALL_T, (a + b) / 2, sill / 2, zc));
    if (top < height) parts.push(box(b - a, height - top, WALL_T, (a + b) / 2, (top + height) / 2, zc));
    cursor = Math.max(cursor, b);
  }
  if (length + extEnd > cursor) parts.push(box(length + extEnd - cursor, height, WALL_T, (cursor + length + extEnd) / 2, height / 2, zc));
  return parts;
}

export function RoomMesh({ room, resolve, showCeiling = false, fadeWalls = true, onSurfaceClick, highlightSurface }: Props) {
  const floorPts = room.floor;
  const walls = useMemo(() => getWalls(floorPts), [floorPts]);
  const ccw = polygonSignedArea(floorPts) > 0;

  const floorGeo = useMemo(() => {
    const shape = new THREE.Shape(floorPts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(-Math.PI / 2);
    // ShapeGeometry UVs are already the x/y coordinates in meters
    return g;
  }, [floorPts]);

  const ceilingGeo = useMemo(() => {
    const shape = new THREE.Shape(floorPts.map(([x, z]) => new THREE.Vector2(x, z)));
    const g = new THREE.ShapeGeometry(shape);
    g.rotateX(Math.PI / 2);
    g.translate(0, room.wallHeight, 0);
    return g;
  }, [floorPts, room.wallHeight]);

  const wallVariant = resolve(room.surfaces.walls);
  const baseWallMat = useMemo(
    () => (wallVariant ? materialForVariant(wallVariant) : new THREE.MeshStandardMaterial({ color: '#f1eee8', roughness: 0.92 })),
    [wallVariant],
  );

  const wallData = useMemo(
    () =>
      walls.map((w) => {
        const left: Vec2 = [-w.dir[1], w.dir[0]];
        const s = left[0] * w.inward[0] + left[1] * w.inward[1] > 0 ? 1 : -1; // +1: local z points into the room
        const zc = -s * (WALL_T / 2);
        const ops = room.openings.filter((o) => o.wallIndex === w.index);
        const extStart = isConvex(floorPts, w.index, ccw) ? WALL_T : 0;
        const extEnd = isConvex(floorPts, (w.index + 1) % floorPts.length, ccw) ? WALL_T : 0;
        const geo = wallPieces(w.length, room.wallHeight, ops, extStart, extEnd, zc);
        const angle = Math.atan2(-w.dir[1], w.dir[0]);
        const material = baseWallMat.clone();
        material.transparent = true;
        const extras = ops.map((o) => {
          const sill = o.type === 'door' ? 0 : o.sillHeight;
          const cx = o.offset + o.width / 2;
          const ft = 0.05;
          const frames = [
            box(ft, o.height, WALL_T + 0.02, o.offset + ft / 2, sill + o.height / 2, zc),
            box(ft, o.height, WALL_T + 0.02, o.offset + o.width - ft / 2, sill + o.height / 2, zc),
            box(o.width, ft, WALL_T + 0.02, cx, sill + o.height - ft / 2, zc),
          ];
          if (o.type === 'window') frames.push(box(o.width, ft, WALL_T + 0.06, cx, sill + ft / 2, zc + s * 0.02));
          return {
            id: o.id,
            frames,
            glass: o.type === 'window' ? box(o.width - ft * 2, o.height - ft * 2, 0.01, cx, sill + o.height / 2, zc) : null,
          };
        });
        return { wall: w, geo, angle, material, extras };
      }),
    [walls, room.openings, room.wallHeight, baseWallMat, floorPts, ccw],
  );

  const groupRefs = useRef<(THREE.Group | null)[]>([]);
  const extraRefs = useRef<(THREE.Group | null)[]>([]);
  const tmp = useMemo(() => new THREE.Vector3(), []);

  useFrame(({ camera }) => {
    wallData.forEach((wd, i) => {
      const g = groupRefs.current[i];
      if (!g) return;
      const mid: Vec2 = [(wd.wall.start[0] + wd.wall.end[0]) / 2, (wd.wall.start[1] + wd.wall.end[1]) / 2];
      tmp.copy(camera.position);
      const outside = (tmp.x - mid[0]) * wd.wall.inward[0] + (tmp.z - mid[1]) * wd.wall.inward[1] < -0.05;
      const above = tmp.y > room.wallHeight * 2.2 && Math.abs(camera.getWorldDirection(tmp).y) > 0.85;
      const target = fadeWalls && outside && !above ? 0.08 : 1;
      const m = wd.material;
      m.opacity += (target - m.opacity) * 0.25;
      m.depthWrite = m.opacity > 0.95;
      g.visible = m.opacity > 0.02;
      const ex = extraRefs.current[i];
      if (ex) ex.visible = m.opacity > 0.6;
    });
  });

  const floorVariant = resolve(room.surfaces.floor);
  const floorMat = useMemo(
    () => (floorVariant ? materialForVariant(floorVariant) : new THREE.MeshStandardMaterial({ color: '#d8d2c7', roughness: 0.85 })),
    [floorVariant],
  );
  const ceilVariant = resolve(room.surfaces.ceiling);
  const ceilMat = useMemo(
    () => (ceilVariant ? materialForVariant(ceilVariant) : new THREE.MeshStandardMaterial({ color: '#fbfaf8', roughness: 0.95 })),
    [ceilVariant],
  );

  return (
    <group>
      <mesh
        geometry={floorGeo}
        material={floorMat}
        receiveShadow
        onClick={
          onSurfaceClick
            ? (e) => {
                e.stopPropagation();
                onSurfaceClick('floor');
              }
            : undefined
        }
      />
      {highlightSurface === 'floor' && <SurfaceGlow geometry={floorGeo} />}
      {showCeiling && <mesh geometry={ceilingGeo} material={ceilMat} />}
      {wallData.map((wd, i) => (
        <group
          key={wd.wall.index}
          ref={(el) => {
            groupRefs.current[i] = el;
          }}
          position={[wd.wall.start[0], 0, wd.wall.start[1]]}
          rotation={[0, wd.angle, 0]}
        >
          {wd.geo.map((g, j) => (
            <mesh
              key={j}
              geometry={g}
              material={wd.material}
              receiveShadow
              castShadow
              onClick={
                onSurfaceClick
                  ? (e) => {
                      if (wd.material.opacity < 0.5) return; // let clicks pass through faded walls
                      e.stopPropagation();
                      onSurfaceClick('walls');
                    }
                  : undefined
              }
            />
          ))}
          {highlightSurface === 'walls' && wd.geo.map((g, j) => <SurfaceGlow key={`h${j}`} geometry={g} />)}
          <group
            ref={(el) => {
              extraRefs.current[i] = el;
            }}
          >
          {wd.extras.map((x) => (
            <group key={x.id}>
              {x.frames.map((f, k) => (
                <mesh key={k} geometry={f} material={frameMaterial} castShadow />
              ))}
              {x.glass && <mesh geometry={x.glass} material={glassMaterial} />}
            </group>
          ))}
          </group>
        </group>
      ))}
    </group>
  );
}

const glowMat = new THREE.MeshBasicMaterial({ color: '#f59e0b', transparent: true, opacity: 0.18, depthWrite: false });
function SurfaceGlow({ geometry }: { geometry: THREE.BufferGeometry }) {
  return <mesh geometry={geometry} material={glowMat} renderOrder={2} />;
}
