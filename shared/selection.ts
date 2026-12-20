// Customer selection validation: the customer (and the customer AI) can only pick
// materials/colors the designer allowed for a slot. Used on the server for every write.
import type { Catalog, Scene, SelectionRef, Selections, Slot } from './types';
import { ROOM_ELEMENT_ID, selectionKey } from './types';

export type SelectionCheck = { ok: true } | { ok: false; reason: string };

export function findSlot(scene: Scene, elementId: string, slotId: string): Slot | null {
  if (elementId === ROOM_ELEMENT_ID) {
    const s = scene.room.surfaces[slotId as 'floor' | 'walls' | 'ceiling'];
    return s ?? null;
  }
  const el = scene.elements.find((e) => e.id === elementId);
  return el?.slots.find((s) => s.id === slotId) ?? null;
}

/** Variants a customer may choose for a material in a slot (active only). */
export function allowedVariantsFor(slot: Slot, materialId: string, catalog: Catalog) {
  if (!slot.allowedMaterialIds.includes(materialId)) return [];
  return catalog.variants
    .filter((v) => v.material_id === materialId && v.active)
    .filter((v) => slot.allowedVariantIds === null || slot.allowedVariantIds.includes(v.id))
    .sort((a, b) => a.sort_order - b.sort_order);
}

/** Materials a customer may choose in a slot (active, with at least one allowed active variant). */
export function allowedMaterialsFor(slot: Slot, catalog: Catalog) {
  return catalog.materials
    .filter((m) => m.active && slot.allowedMaterialIds.includes(m.id))
    .filter((m) => allowedVariantsFor(slot, m.id, catalog).length > 0)
    .sort((a, b) => a.sort_order - b.sort_order);
}

export function validateSelection(
  scene: Scene,
  catalog: Catalog,
  elementId: string,
  slotId: string,
  sel: SelectionRef,
): SelectionCheck {
  const slot = findSlot(scene, elementId, slotId);
  if (!slot) return { ok: false, reason: 'unknown_slot' };
  if (!slot.customerEditable) return { ok: false, reason: 'slot_not_editable' };
  if (!slot.allowedMaterialIds.includes(sel.materialId)) return { ok: false, reason: 'material_not_allowed' };
  const material = catalog.materials.find((m) => m.id === sel.materialId);
  if (!material || !material.active) return { ok: false, reason: 'material_unavailable' };
  const variant = catalog.variants.find((v) => v.id === sel.variantId);
  if (!variant || !variant.active) return { ok: false, reason: 'variant_unavailable' };
  if (variant.material_id !== material.id) return { ok: false, reason: 'variant_not_of_material' };
  if (slot.allowedVariantIds !== null && !slot.allowedVariantIds.includes(variant.id))
    return { ok: false, reason: 'variant_not_allowed' };
  return { ok: true };
}

/** The selection that applies to a slot: a valid customer choice, otherwise the designer default. */
export function effectiveSelection(
  scene: Scene,
  catalog: Catalog,
  selections: Selections,
  elementId: string,
  slot: Slot,
): SelectionRef | null {
  const chosen = selections[selectionKey(elementId, slot.id)];
  if (chosen && validateSelection(scene, catalog, elementId, slot.id, chosen).ok) return chosen;
  return slot.default;
}

/** Drop selections that are no longer valid (e.g. designer changed allowed options). */
export function pruneSelections(scene: Scene, catalog: Catalog, selections: Selections): Selections {
  const out: Selections = {};
  for (const [key, sel] of Object.entries(selections)) {
    const [elementId, slotId] = key.split('::');
    if (!elementId || !slotId) continue;
    if (validateSelection(scene, catalog, elementId, slotId, sel).ok) out[key] = sel;
  }
  return out;
}
