// Parametric geometry with real-world (meter) UVs, merged per material slot.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { COUNTER_T, PLINTH, doorCount } from '../../../shared/geometry';
import type { ElementParams, ElementType } from '../../../shared/types';

/** Box centered at (cx, cy, cz) with UVs in meters (so texture repeat = 1 / tile size). */
export function box(w: number, h: number, d: number, cx: number, cy: number, cz: number, grainAlongX = false): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(Math.max(w, 0.001), Math.max(h, 0.001), Math.max(d, 0.001));
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const uv = g.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) + cx;
    const y = pos.getY(i) + cy;
    const z = pos.getZ(i) + cz;
    const nx = Math.abs(nor.getX(i));
    const ny = Math.abs(nor.getY(i));
    if (ny > 0.5) {
      // horizontal faces: grain along x (width) for tops/shelves
      uv.setXY(i, z, x);
    } else if (nx > 0.5) {
      uv.setXY(i, z, y);
    } else {
      uv.setXY(i, grainAlongX ? y : x, grainAlongX ? x : y);
    }
  }
  uv.needsUpdate = true;
  g.translate(cx, cy, cz);
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  if (parts.length === 1) return parts[0]!;
  const m = mergeGeometries(parts, false);
  parts.forEach((p) => p.dispose());
  return m ?? new THREE.BufferGeometry();
}

const GAP = 0.003;
const T = 0.018;

function frontsGrid(w: number, h: number, y0: number, zFront: number, n: number, rows = 1): { fronts: THREE.BufferGeometry[]; cells: { x: number; y: number; w: number; h: number }[] } {
  const fronts: THREE.BufferGeometry[] = [];
  const cells: { x: number; y: number; w: number; h: number }[] = [];
  const rowHeights = rows === 2 ? [h * 0.62, h * 0.38] : [h];
  let y = y0;
  for (const rh of rowHeights) {
    const dw = (w - GAP * (n + 1)) / n;
    for (let i = 0; i < n; i++) {
      const cx = -w / 2 + GAP + dw / 2 + i * (dw + GAP);
      const ch = rh - GAP * 2;
      const cy = y + GAP + ch / 2;
      fronts.push(box(dw, ch, T, cx, cy, zFront - T / 2));
      cells.push({ x: cx, y: cy, w: dw, h: ch });
    }
    y += rh;
  }
  return { fronts, cells };
}

function handleBar(cx: number, cy: number, zFront: number, vertical: boolean, len = 0.16): THREE.BufferGeometry[] {
  const s = 0.012;
  const bar = vertical ? box(s, len, s, cx, cy, zFront + 0.025) : box(len, s, s, cx, cy, zFront + 0.025);
  const off = len / 2 - 0.01;
  const legs = vertical
    ? [box(0.008, 0.008, 0.025, cx, cy - off, zFront + 0.0125), box(0.008, 0.008, 0.025, cx, cy + off, zFront + 0.0125)]
    : [box(0.008, 0.008, 0.025, cx - off, cy, zFront + 0.0125), box(0.008, 0.008, 0.025, cx + off, cy, zFront + 0.0125)];
  return [bar, ...legs];
}

/** Build merged geometries keyed by slot id. Local frame: footprint centered at origin, base at y=0, front at +z. */
export function buildElementGeometry(type: ElementType, p: ElementParams): Record<string, THREE.BufferGeometry> {
  const w = p.width;
  const h = p.height;
  const d = p.depth;
  const zf = d / 2;
  switch (type) {
    case 'cabinet_base': {
      const hc = h - PLINTH - COUNTER_T;
      const n = doorCount(w, p.doors);
      const body = [box(w - 0.04, PLINTH, d - 0.08, 0, PLINTH / 2, -0.04), box(w, hc, d - T, 0, PLINTH + hc / 2, -T / 2)];
      const { fronts, cells } = frontsGrid(w, hc, PLINTH, zf, n);
      const handles = cells.flatMap((c) => handleBar(c.x, c.y + c.h / 2 - 0.05, zf, false, Math.min(0.2, c.w * 0.5)));
      return {
        body: merge(body),
        front: merge(fronts),
        top: box(w, COUNTER_T, d + 0.02, 0, h - COUNTER_T / 2, 0.01, true),
        handles: merge(handles),
      };
    }
    case 'cabinet_wall': {
      const n = doorCount(w, p.doors);
      const { fronts, cells } = frontsGrid(w, h, 0, zf, n);
      const handles = cells.flatMap((c) => handleBar(c.x, c.y - c.h / 2 + 0.05, zf, false, Math.min(0.2, c.w * 0.5)));
      return { body: box(w, h, d - T, 0, h / 2, -T / 2), front: merge(fronts), handles: merge(handles) };
    }
    case 'tall_unit': {
      const n = doorCount(w, p.doors);
      const hc = h - PLINTH;
      const body = [box(w - 0.04, PLINTH, d - 0.08, 0, PLINTH / 2, -0.04), box(w, hc, d - T, 0, PLINTH + hc / 2, -T / 2)];
      const { fronts, cells } = frontsGrid(w, hc, PLINTH, zf, n, hc > 1.6 ? 2 : 1);
      const handles = cells.flatMap((c, i) => {
        const side = n === 1 ? 1 : i % n === 0 ? 1 : -1;
        const x = c.x + side * (c.w / 2 - 0.04);
        return handleBar(x, i < n ? c.y + c.h / 2 - 0.25 : c.y - c.h / 2 + 0.2, zf, true, 0.3);
      });
      return { body: merge(body), front: merge(fronts), handles: merge(handles) };
    }
    case 'wall_panel': {
      const slats = Math.round(p.slats ?? 0);
      if (slats <= 0) return { panel: box(w, h, d, 0, h / 2, 0) };
      const back = 0.008;
      const parts = [box(w, h, back, 0, h / 2, -d / 2 + back / 2)];
      const sw = w / slats;
      const sd = Math.max(0.012, d * 1.2);
      for (let i = 0; i < slats; i++) {
        parts.push(box(sw * 0.72, h, sd, -w / 2 + sw * (i + 0.5), h / 2, -d / 2 + back + sd / 2));
      }
      return { panel: merge(parts) };
    }
    case 'shelf': {
      const count = Math.max(1, Math.round(p.count ?? 1));
      const spacing = p.spacing ?? 0.35;
      const parts: THREE.BufferGeometry[] = [];
      for (let i = 0; i < count; i++) parts.push(box(w, h, d, 0, h / 2 + i * spacing, 0, true));
      return { shelf: merge(parts) };
    }
    case 'door': {
      const cw = 0.07;
      const leaf = box(w - 0.01, h - 0.01, d, 0, (h - 0.01) / 2, 0);
      const frame = merge([
        box(cw, h + cw, d + 0.03, -w / 2 - cw / 2, (h + cw) / 2, 0),
        box(cw, h + cw, d + 0.03, w / 2 + cw / 2, (h + cw) / 2, 0),
        box(w + cw * 2, cw, d + 0.03, 0, h + cw / 2, 0, true),
      ]);
      const hx = w / 2 - 0.08;
      const handle = merge([
        box(0.03, 0.03, 0.06, hx, 1.0, d / 2 + 0.03),
        box(0.13, 0.02, 0.02, hx - 0.055, 1.0, d / 2 + 0.06),
        box(0.03, 0.03, 0.06, hx, 1.0, -d / 2 - 0.03),
        box(0.13, 0.02, 0.02, hx - 0.055, 1.0, -d / 2 - 0.06),
      ]);
      return { leaf, frame, handle };
    }
    case 'table': {
      const tt = 0.04;
      const leg = 0.06;
      const lh = h - tt;
      const ix = w / 2 - 0.08;
      const iz = d / 2 - 0.08;
      return {
        top: box(w, tt, d, 0, h - tt / 2, 0, true),
        legs: merge([
          box(leg, lh, leg, -ix, lh / 2, -iz),
          box(leg, lh, leg, ix, lh / 2, -iz),
          box(leg, lh, leg, -ix, lh / 2, iz),
          box(leg, lh, leg, ix, lh / 2, iz),
        ]),
      };
    }
    case 'custom_glb':
      return {};
  }
}
