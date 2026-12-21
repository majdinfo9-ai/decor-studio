import { describe, expect, it } from 'vitest';
import { SEED_CATALOG, buildDemoScene } from './seed-data';
import { allowedMaterialsFor, allowedVariantsFor, findSlot, pruneSelections, validateSelection } from './selection';
import type { Catalog } from './types';
import { generateProjectCode, CODE_ALPHABET } from './code';

const scene = buildDemoScene();

describe('validateSelection', () => {
  it('accepts an allowed material and variant', () => {
    expect(
      validateSelection(scene, SEED_CATALOG, 'el_base1', 'front', { materialId: 'mat_walnut', variantId: 'var_walnut_dark' }),
    ).toEqual({ ok: true });
  });

  it('rejects a material the designer did not allow', () => {
    const r = validateSelection(scene, SEED_CATALOG, 'el_base1', 'front', {
      materialId: 'mat_marble',
      variantId: 'var_marble_carrara',
    });
    expect(r).toEqual({ ok: false, reason: 'material_not_allowed' });
  });

  it('rejects a color that belongs to a different material', () => {
    const r = validateSelection(scene, SEED_CATALOG, 'el_base1', 'front', {
      materialId: 'mat_oak',
      variantId: 'var_walnut_dark',
    });
    expect(r).toEqual({ ok: false, reason: 'variant_not_of_material' });
  });

  it('rejects a color outside the narrowed list', () => {
    const r = validateSelection(scene, SEED_CATALOG, 'el_panel', 'panel', {
      materialId: 'mat_oak',
      variantId: 'var_oak_honey',
    });
    expect(r).toEqual({ ok: false, reason: 'variant_not_allowed' });
  });

  it('rejects unknown slots and non-editable slots', () => {
    expect(
      validateSelection(scene, SEED_CATALOG, 'nope', 'front', { materialId: 'mat_oak', variantId: 'var_oak_natural' }).ok,
    ).toBe(false);
    const locked = structuredClone(scene);
    locked.elements[1]!.slots[1]!.customerEditable = false;
    expect(
      validateSelection(locked, SEED_CATALOG, 'el_base1', 'front', { materialId: 'mat_oak', variantId: 'var_oak_natural' }),
    ).toEqual({ ok: false, reason: 'slot_not_editable' });
  });

  it('rejects inactive materials and variants', () => {
    const cat: Catalog = structuredClone(SEED_CATALOG);
    cat.variants.find((v) => v.id === 'var_walnut_dark')!.active = false;
    expect(
      validateSelection(scene, cat, 'el_base1', 'front', { materialId: 'mat_walnut', variantId: 'var_walnut_dark' }),
    ).toEqual({ ok: false, reason: 'variant_unavailable' });
    cat.materials.find((m) => m.id === 'mat_walnut')!.active = false;
    expect(
      validateSelection(scene, cat, 'el_base1', 'front', { materialId: 'mat_walnut', variantId: 'var_walnut_natural' }),
    ).toEqual({ ok: false, reason: 'material_unavailable' });
  });

  it('validates room surfaces', () => {
    expect(
      validateSelection(scene, SEED_CATALOG, 'room', 'walls', { materialId: 'mat_wallpaint', variantId: 'var_wp_greige' }).ok,
    ).toBe(true);
    expect(
      validateSelection(scene, SEED_CATALOG, 'room', 'walls', { materialId: 'mat_oak', variantId: 'var_oak_natural' }).ok,
    ).toBe(false);
  });
});

describe('allowed option helpers', () => {
  it('lists only allowed variants of the chosen material', () => {
    const slot = findSlot(scene, 'el_panel', 'panel')!;
    expect(allowedVariantsFor(slot, 'mat_oak', SEED_CATALOG).map((v) => v.id)).toEqual([
      'var_oak_natural',
      'var_oak_smoked',
    ]);
    expect(allowedVariantsFor(slot, 'mat_marble', SEED_CATALOG)).toEqual([]);
    expect(allowedMaterialsFor(slot, SEED_CATALOG).map((m) => m.id)).toEqual(['mat_oak', 'mat_walnut']);
  });

  it('prunes invalid selections', () => {
    const out = pruneSelections(scene, SEED_CATALOG, {
      'el_base1::front': { materialId: 'mat_walnut', variantId: 'var_walnut_dark' },
      'el_base1::top': { materialId: 'mat_oak', variantId: 'var_oak_natural' },
      garbage: { materialId: 'x', variantId: 'y' },
    });
    expect(Object.keys(out)).toEqual(['el_base1::front']);
  });
});

describe('project codes', () => {
  it('generates 6-char codes without confusing characters', () => {
    for (let i = 0; i < 200; i++) {
      const code = generateProjectCode((n) => crypto.getRandomValues(new Uint8Array(n)));
      expect(code).toMatch(/^[A-Z2-9]{6}$/);
      expect(code).not.toMatch(/[01OI]/);
      for (const c of code) expect(CODE_ALPHABET).toContain(c);
    }
  });
});

import { applyAction, parseAction } from './sceneOps';

describe('scene operations', () => {
  it('set_slot_material sets the default and adds it to the allowed list', () => {
    const s = applyAction(
      scene,
      { type: 'set_slot_material', input: { elementId: 'el_base1', slotId: 'top', materialId: 'mat_marble', variantId: 'var_marble_nero' } },
      SEED_CATALOG,
    );
    const slot = findSlot(s, 'el_base1', 'top')!;
    expect(slot.default).toEqual({ materialId: 'mat_marble', variantId: 'var_marble_nero' });
    expect(slot.allowedMaterialIds).toContain('mat_marble');
  });

  it('refuses a variant of another material', () => {
    expect(() =>
      applyAction(
        scene,
        { type: 'set_slot_material', input: { elementId: 'el_base1', slotId: 'top', materialId: 'mat_marble', variantId: 'var_oak_natural' } },
        SEED_CATALOG,
      ),
    ).toThrow();
  });

  it('set_allowed_options resets an invalid default to the first allowed option', () => {
    const s = applyAction(
      scene,
      { type: 'set_allowed_options', input: { elementId: 'el_base1', slotId: 'front', allowedMaterialIds: ['mat_walnut'] } },
      SEED_CATALOG,
    );
    expect(findSlot(s, 'el_base1', 'front')!.default).toEqual({ materialId: 'mat_walnut', variantId: 'var_walnut_natural' });
  });

  it('parses and rejects malformed actions', () => {
    expect('error' in parseAction('add_element', { type: 'spaceship' })).toBe(true);
    expect('error' in parseAction('nope', {})).toBe(true);
    const ok = parseAction('set_room_rectangle', { length: 4, width: 3, height: 2.8 });
    expect('error' in ok).toBe(false);
  });
});
