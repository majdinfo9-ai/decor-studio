import { describe, expect, it } from 'vitest';
import { computedSlotArea, polygonArea, rectangleFloor, roomSurfaceArea, getWalls } from './geometry';
import { computePrice, round2 } from './pricing';
import { SEED_CATALOG, buildDemoScene } from './seed-data';
import type { Catalog, Scene } from './types';
import { makeElement } from './elements';

const catalog: Catalog = SEED_CATALOG;

function sceneWith(elements: Scene['elements']): Scene {
  const s = buildDemoScene();
  return { ...s, room: { ...s.room, surfaces: {} }, elements };
}

describe('geometry', () => {
  it('computes polygon area for rectangles and L-shapes', () => {
    expect(polygonArea(rectangleFloor(4, 3.5))).toBeCloseTo(14);
    const L: [number, number][] = [
      [0, 0],
      [4, 0],
      [4, 2],
      [2, 2],
      [2, 4],
      [0, 4],
    ];
    expect(polygonArea(L)).toBeCloseTo(12);
  });

  it('wall area subtracts openings', () => {
    const room = buildDemoScene().room;
    const perim = 2 * (4 + 3.5);
    const expected = perim * 2.8 - 1.0 * 1.1 - 0.9 * 2.1;
    expect(roomSurfaceArea(room, 'walls')).toBeCloseTo(expected, 3);
    expect(roomSurfaceArea(room, 'floor')).toBeCloseTo(14);
  });

  it('inward normals point into the room regardless of winding', () => {
    const cw = rectangleFloor(4, 3);
    const ccw = [...cw].reverse();
    for (const pts of [cw, ccw]) {
      for (const w of getWalls(pts)) {
        const mid: [number, number] = [(w.start[0] + w.end[0]) / 2, (w.start[1] + w.end[1]) / 2];
        const probe: [number, number] = [mid[0] + w.inward[0] * 0.1, mid[1] + w.inward[1] * 0.1];
        expect(probe[0]).toBeGreaterThan(0);
        expect(probe[0]).toBeLessThan(4);
        expect(probe[1]).toBeGreaterThan(0);
        expect(probe[1]).toBeLessThan(3);
      }
    }
  });

  it('cabinet front area = width × visible front height', () => {
    expect(computedSlotArea('cabinet_base', { width: 0.6, height: 0.9, depth: 0.6 }, 'front')).toBeCloseTo(0.6 * 0.76);
    expect(computedSlotArea('wall_panel', { width: 1.2, height: 2.4, depth: 0.02 }, 'panel')).toBeCloseTo(2.88);
  });
});

describe('computePrice', () => {
  it('slot price = area × (base + modifier)', () => {
    const panel = makeElement('wall_panel', 'p1', { params: { width: 1, height: 2 } });
    panel.slots[0] = {
      ...panel.slots[0]!,
      allowedMaterialIds: ['mat_oak'],
      default: { materialId: 'mat_oak', variantId: 'var_oak_smoked' },
    };
    const res = computePrice(sceneWith([panel]), catalog, {}, 0.15);
    expect(res.lines).toHaveLength(1);
    expect(res.lines[0]!.areaM2).toBeCloseTo(2);
    expect(res.lines[0]!.pricePerM2).toBe(460);
    expect(res.subtotal).toBe(920);
    expect(res.vat).toBe(138);
    expect(res.total).toBe(1058);
  });

  it('uses a valid customer selection over the default', () => {
    const panel = makeElement('wall_panel', 'p1', { params: { width: 1, height: 1 } });
    panel.slots[0] = {
      ...panel.slots[0]!,
      allowedMaterialIds: ['mat_oak', 'mat_walnut'],
      default: { materialId: 'mat_oak', variantId: 'var_oak_natural' },
    };
    const res = computePrice(
      sceneWith([panel]),
      catalog,
      { 'p1::panel': { materialId: 'mat_walnut', variantId: 'var_walnut_dark' } },
      0.15,
    );
    expect(res.lines[0]!.pricePerM2).toBe(600);
    expect(res.subtotal).toBe(600);
  });

  it('ignores an invalid (not allowed) customer selection and falls back to default', () => {
    const panel = makeElement('wall_panel', 'p1', { params: { width: 1, height: 1 } });
    panel.slots[0] = {
      ...panel.slots[0]!,
      allowedMaterialIds: ['mat_oak'],
      default: { materialId: 'mat_oak', variantId: 'var_oak_natural' },
    };
    const res = computePrice(
      sceneWith([panel]),
      catalog,
      { 'p1::panel': { materialId: 'mat_marble', variantId: 'var_marble_nero' } },
      0.15,
    );
    expect(res.lines[0]!.materialId).toBe('mat_oak');
    expect(res.subtotal).toBe(420);
  });

  it('leaves out a slot with no material assigned (does not block approval)', () => {
    const panel = makeElement('wall_panel', 'p1');
    const res = computePrice(sceneWith([panel]), catalog, {}, 0.15);
    expect(res.lines).toHaveLength(0);
    expect(res.total).toBe(0);
  });

  it('flags a slot whose default material was deactivated', () => {
    const panel = makeElement('wall_panel', 'p1');
    panel.slots[0]!.allowedMaterialIds = ['mat_oak'];
    panel.slots[0]!.default = { materialId: 'mat_oak', variantId: catalog.variants.find((v) => v.material_id === 'mat_oak')!.id };
    const cat: Catalog = { ...catalog, materials: catalog.materials.map((m) => (m.id === 'mat_oak' ? { ...m, active: false } : m)) };
    const res = computePrice(sceneWith([panel]), cat, {}, 0.15);
    expect(res.lines[0]!.unavailable).toBe(true);
  });

  it('respects area overrides and VAT rate', () => {
    const glb = makeElement('custom_glb', 'g1');
    glb.slots[0] = {
      ...glb.slots[0]!,
      areaM2: 3.5,
      allowedMaterialIds: ['mat_mdf'],
      default: { materialId: 'mat_mdf', variantId: 'var_mdf_navy' },
    };
    const res = computePrice(sceneWith([glb]), catalog, {}, 0);
    expect(res.subtotal).toBe(round2(3.5 * 300));
    expect(res.vat).toBe(0);
  });

  it('prices the whole demo project consistently', () => {
    const scene = buildDemoScene();
    const res = computePrice(scene, catalog, {}, 0.15);
    const sum = round2(res.lines.reduce((s, l) => s + l.price, 0));
    expect(res.subtotal).toBe(sum);
    expect(res.total).toBe(round2(res.subtotal * 1.15));
    expect(res.lines.every((l) => !l.unavailable)).toBe(true);
    expect(res.subtotal).toBeGreaterThan(5000);
  });
});
