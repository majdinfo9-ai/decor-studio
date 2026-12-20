// Pricing: slot price = area × (material.base_price_per_m2 + variant.price_modifier_per_m2).
// Shared by the client (live price) and the Worker (authoritative price on approval).
import { elementSlotArea, roomSurfaceArea } from './geometry';
import { effectiveSelection } from './selection';
import type { Catalog, PriceBreakdown, PriceLine, Scene, Selections, Slot } from './types';
import { ROOM_ELEMENT_ID } from './types';

export function round2(n: number): number {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

function line(
  scene: Scene,
  catalog: Catalog,
  selections: Selections,
  elementId: string,
  element_en: string,
  element_ar: string,
  slot: Slot,
  areaM2: number,
): PriceLine | null {
  const sel = effectiveSelection(scene, catalog, selections, elementId, slot);
  // A slot with no material at all (no designer default, no customer pick) is simply not priced.
  if (!sel) return null;
  const material = sel ? catalog.materials.find((m) => m.id === sel.materialId) : undefined;
  const variant = sel ? catalog.variants.find((v) => v.id === sel.variantId) : undefined;
  const valid = !!material && !!variant && variant.material_id === material.id;
  const pricePerM2 = valid ? material.base_price_per_m2 + variant.price_modifier_per_m2 : 0;
  return {
    elementId,
    slotId: slot.id,
    element_en,
    element_ar,
    slot_en: slot.name_en,
    slot_ar: slot.name_ar,
    areaM2,
    materialId: sel.materialId,
    variantId: sel.variantId,
    material_en: material?.name_en ?? '—',
    material_ar: material?.name_ar ?? '—',
    variant_en: variant?.name_en ?? '—',
    variant_ar: variant?.name_ar ?? '—',
    pricePerM2: round2(pricePerM2),
    price: round2(areaM2 * pricePerM2),
    unavailable: !valid || !material.active || !variant.active,
  };
}

export function computePrice(scene: Scene, catalog: Catalog, selections: Selections, vatRate: number): PriceBreakdown {
  const lines: PriceLine[] = [];
  const room = scene.room;
  for (const key of ['floor', 'walls', 'ceiling'] as const) {
    const slot = room.surfaces[key];
    if (!slot) continue;
    const area = slot.areaM2 && slot.areaM2 > 0 ? slot.areaM2 : roomSurfaceArea(room, key);
    const l = line(scene, catalog, selections, ROOM_ELEMENT_ID, room.name_en || 'Room', room.name_ar || 'الغرفة', slot, area);
    if (l) lines.push(l);
  }
  for (const el of scene.elements) {
    for (const slot of el.slots) {
      const l = line(scene, catalog, selections, el.id, el.name_en, el.name_ar, slot, elementSlotArea(el, slot));
      if (l) lines.push(l);
    }
  }
  const subtotal = round2(lines.reduce((s, l) => s + l.price, 0));
  const vat = round2(subtotal * vatRate);
  return { lines, subtotal, vatRate, vat, total: round2(subtotal + vat) };
}

export function formatSAR(amount: number, lang: 'en' | 'ar'): string {
  return new Intl.NumberFormat(lang === 'ar' ? 'ar-SA' : 'en-SA', {
    style: 'currency',
    currency: 'SAR',
    maximumFractionDigits: 2,
    minimumFractionDigits: Number.isInteger(amount) ? 0 : 2,
  }).format(amount);
}
