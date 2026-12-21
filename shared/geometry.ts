// Pure geometry helpers shared by pricing (server + client) and the 3D view.
import type { ElementParams, ElementType, Room, SceneElement, Slot } from './types';

export type Vec2 = [number, number];

export function polygonSignedArea(pts: Vec2[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x1, z1] = pts[i]!;
    const [x2, z2] = pts[(i + 1) % pts.length]!;
    a += x1 * z2 - x2 * z1;
  }
  return a / 2;
}

export function polygonArea(pts: Vec2[]): number {
  return Math.abs(polygonSignedArea(pts));
}

export function polygonPerimeter(pts: Vec2[]): number {
  let p = 0;
  for (let i = 0; i < pts.length; i++) p += wallLength(pts, i);
  return p;
}

export function wallLength(pts: Vec2[], i: number): number {
  const [x1, z1] = pts[i]!;
  const [x2, z2] = pts[(i + 1) % pts.length]!;
  return Math.hypot(x2 - x1, z2 - z1);
}

export interface WallInfo {
  index: number;
  start: Vec2;
  end: Vec2;
  length: number;
  /** unit direction start -> end */
  dir: Vec2;
  /** unit normal pointing into the room */
  inward: Vec2;
}

export function getWalls(pts: Vec2[]): WallInfo[] {
  const ccw = polygonSignedArea(pts) > 0; // in x/z with this formula
  return pts.map((start, i) => {
    const end = pts[(i + 1) % pts.length]!;
    const length = Math.hypot(end[0] - start[0], end[1] - start[1]) || 1e-9;
    const dir: Vec2 = [(end[0] - start[0]) / length, (end[1] - start[1]) / length];
    // Left normal of dir is (-dz, dx). For a positive signed area polygon the interior is on the left.
    const left: Vec2 = [-dir[1], dir[0]];
    const inward: Vec2 = ccw ? left : [-left[0], -left[1]];
    return { index: i, start, end, length, dir, inward };
  });
}

export function rectangleFloor(length: number, width: number): Vec2[] {
  // Clockwise when viewed from above (+y looking down, x right, z toward viewer).
  return [
    [0, 0],
    [length, 0],
    [length, width],
    [0, width],
  ];
}

export const PLINTH = 0.1;
export const COUNTER_T = 0.04;

export function doorCount(width: number, explicit?: number): number {
  if (explicit && explicit > 0) return Math.round(explicit);
  return width > 0.65 ? 2 : 1;
}

/** Area in m² of one slot of an element. Uses slot.areaM2 when the designer set an override. */
export function elementSlotArea(el: Pick<SceneElement, 'type' | 'params'>, slot: Pick<Slot, 'id' | 'areaM2'>): number {
  if (typeof slot.areaM2 === 'number' && slot.areaM2 > 0) return slot.areaM2;
  return round4(computedSlotArea(el.type, el.params, slot.id));
}

export function computedSlotArea(type: ElementType, p: ElementParams, slotId: string): number {
  const w = p.width;
  const h = p.height;
  const d = p.depth;
  switch (type) {
    case 'cabinet_base': {
      const hc = h - PLINTH - COUNTER_T;
      const n = doorCount(w, p.doors);
      if (slotId === 'front') return w * hc;
      if (slotId === 'body') return 2 * d * hc + w * hc + w * d + w * PLINTH;
      if (slotId === 'top') return w * (d + 0.02);
      if (slotId === 'handles') return n * 0.012;
      return 0;
    }
    case 'cabinet_wall': {
      const n = doorCount(w, p.doors);
      if (slotId === 'front') return w * h;
      if (slotId === 'body') return 2 * d * h + w * h + 2 * w * d;
      if (slotId === 'handles') return n * 0.012;
      return 0;
    }
    case 'tall_unit': {
      const n = doorCount(w, p.doors);
      const hc = h - PLINTH;
      if (slotId === 'front') return w * hc;
      if (slotId === 'body') return 2 * d * hc + w * hc + 2 * w * d + w * PLINTH;
      if (slotId === 'handles') return n * 0.02;
      return 0;
    }
    case 'wall_panel':
      if (slotId === 'panel') return w * h * ((p.slats ?? 0) > 0 ? 1.25 : 1);
      return 0;
    case 'shelf':
      if (slotId === 'shelf') return Math.max(1, Math.round(p.count ?? 1)) * w * d;
      return 0;
    case 'door':
      if (slotId === 'leaf') return w * h;
      if (slotId === 'frame') return (2 * h + w) * 0.14;
      if (slotId === 'handle') return 0.02;
      return 0;
    case 'table':
      if (slotId === 'top') return w * d;
      if (slotId === 'legs') return 4 * 4 * 0.06 * Math.max(0, h - 0.04);
      return 0;
    case 'custom_glb':
      return 0;
  }
}

export function roomSurfaceArea(room: Room, key: 'floor' | 'walls' | 'ceiling'): number {
  if (key === 'floor' || key === 'ceiling') return round4(polygonArea(room.floor));
  const gross = polygonPerimeter(room.floor) * room.wallHeight;
  const holes = room.openings.reduce((s, o) => s + o.width * o.height, 0);
  return round4(Math.max(0, gross - holes));
}

export function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}
