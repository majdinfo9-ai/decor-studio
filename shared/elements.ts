// Element library: default params and slots for each parametric element type.
import type { ElementParams, ElementType, SceneElement, Slot } from './types';

export const SLOT_NAMES: Record<string, { en: string; ar: string }> = {
  body: { en: 'Body', ar: 'الهيكل' },
  front: { en: 'Fronts', ar: 'الواجهات' },
  top: { en: 'Countertop', ar: 'سطح العمل' },
  handles: { en: 'Handles', ar: 'المقابض' },
  panel: { en: 'Panel', ar: 'اللوح' },
  shelf: { en: 'Shelf', ar: 'الرف' },
  leaf: { en: 'Door leaf', ar: 'ضلفة الباب' },
  frame: { en: 'Frame', ar: 'الإطار' },
  handle: { en: 'Handle', ar: 'المقبض' },
  legs: { en: 'Legs', ar: 'الأرجل' },
  main: { en: 'Main', ar: 'الأساسي' },
  floor: { en: 'Floor', ar: 'الأرضية' },
  walls: { en: 'Walls', ar: 'الجدران' },
  ceiling: { en: 'Ceiling', ar: 'السقف' },
};

export interface ElementSpec {
  name_en: string;
  name_ar: string;
  params: ElementParams;
  /** default elevation (y) of the element base */
  elevation: number;
  slotIds: string[];
  /** extra numeric params the properties panel exposes, with labels */
  extraParams: { key: string; en: string; ar: string; min: number; max: number; step: number }[];
}

export const ELEMENT_SPECS: Record<ElementType, ElementSpec> = {
  cabinet_base: {
    name_en: 'Base cabinet',
    name_ar: 'خزانة سفلية',
    params: { width: 0.6, height: 0.9, depth: 0.6, doors: 0 },
    elevation: 0,
    slotIds: ['body', 'front', 'top', 'handles'],
    extraParams: [{ key: 'doors', en: 'Doors (0 = auto)', ar: 'عدد الأبواب (0 = تلقائي)', min: 0, max: 6, step: 1 }],
  },
  cabinet_wall: {
    name_en: 'Wall cabinet',
    name_ar: 'خزانة علوية',
    params: { width: 0.6, height: 0.7, depth: 0.35, doors: 0 },
    elevation: 1.45,
    slotIds: ['body', 'front', 'handles'],
    extraParams: [{ key: 'doors', en: 'Doors (0 = auto)', ar: 'عدد الأبواب (0 = تلقائي)', min: 0, max: 6, step: 1 }],
  },
  tall_unit: {
    name_en: 'Tall unit',
    name_ar: 'وحدة طويلة',
    params: { width: 0.6, height: 2.2, depth: 0.6, doors: 0 },
    elevation: 0,
    slotIds: ['body', 'front', 'handles'],
    extraParams: [{ key: 'doors', en: 'Doors (0 = auto)', ar: 'عدد الأبواب (0 = تلقائي)', min: 0, max: 6, step: 1 }],
  },
  wall_panel: {
    name_en: 'Wall panel',
    name_ar: 'لوح جداري',
    params: { width: 1.2, height: 2.4, depth: 0.02, slats: 0 },
    elevation: 0,
    slotIds: ['panel'],
    extraParams: [{ key: 'slats', en: 'Flutes (0 = flat)', ar: 'عدد الشرائح (0 = مسطح)', min: 0, max: 80, step: 1 }],
  },
  shelf: {
    name_en: 'Shelf',
    name_ar: 'رف',
    params: { width: 0.9, height: 0.03, depth: 0.25, count: 1, spacing: 0.35 },
    elevation: 1.2,
    slotIds: ['shelf'],
    extraParams: [
      { key: 'count', en: 'Shelves', ar: 'عدد الرفوف', min: 1, max: 8, step: 1 },
      { key: 'spacing', en: 'Spacing (m)', ar: 'المسافة (م)', min: 0.15, max: 1, step: 0.01 },
    ],
  },
  door: {
    name_en: 'Door',
    name_ar: 'باب',
    params: { width: 0.9, height: 2.1, depth: 0.04 },
    elevation: 0,
    slotIds: ['leaf', 'frame', 'handle'],
    extraParams: [],
  },
  table: {
    name_en: 'Table',
    name_ar: 'طاولة',
    params: { width: 1.6, height: 0.75, depth: 0.9 },
    elevation: 0,
    slotIds: ['top', 'legs'],
    extraParams: [],
  },
  custom_glb: {
    name_en: 'Custom model',
    name_ar: 'نموذج مخصص',
    params: { width: 1, height: 1, depth: 1 },
    elevation: 0,
    slotIds: ['main'],
    extraParams: [],
  },
};

export function makeSlot(slotId: string): Slot {
  const n = SLOT_NAMES[slotId] ?? { en: slotId, ar: slotId };
  return {
    id: slotId,
    name_en: n.en,
    name_ar: n.ar,
    allowedMaterialIds: [],
    allowedVariantIds: null,
    default: null,
    customerEditable: true,
  };
}

export function makeElement(
  type: ElementType,
  id: string,
  opts: Partial<Pick<SceneElement, 'position' | 'rotationY' | 'name_en' | 'name_ar' | 'glbKey'>> & {
    params?: Partial<ElementParams>;
  } = {},
): SceneElement {
  const spec = ELEMENT_SPECS[type];
  const params = { ...spec.params } as ElementParams;
  for (const [k, v] of Object.entries(opts.params ?? {})) if (typeof v === 'number') params[k] = v;
  return {
    id,
    type,
    name_en: opts.name_en ?? spec.name_en,
    name_ar: opts.name_ar ?? spec.name_ar,
    position: opts.position ?? [0, spec.elevation, 0],
    rotationY: opts.rotationY ?? 0,
    params,
    ...(opts.glbKey ? { glbKey: opts.glbKey, meshSlots: {} } : {}),
    slots: spec.slotIds.map(makeSlot),
  };
}
