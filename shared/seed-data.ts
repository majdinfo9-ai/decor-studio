// Seed catalog and the DEMO01 scene. Used by scripts/gen-seed.ts and by unit tests.
import { makeElement, makeSlot } from './elements';
import type { Catalog, Material, MaterialVariant, Scene, SceneElement, SelectionRef, Slot } from './types';

type V = [id: string, en: string, ar: string, hex: string, mod: number, texture?: string | null];

function variants(materialId: string, list: V[], o: Partial<MaterialVariant>): MaterialVariant[] {
  return list.map(([id, en, ar, hex, mod, texture], i) => ({
    id,
    material_id: materialId,
    name_en: en,
    name_ar: ar,
    color_hex: hex,
    texture_key: texture === undefined ? (o.texture_key ?? null) : texture,
    normal_map_key: null,
    roughness: o.roughness ?? 0.6,
    metalness: o.metalness ?? 0,
    texture_scale_m: o.texture_scale_m ?? 1,
    price_modifier_per_m2: mod,
    active: true,
    sort_order: i,
  }));
}

const M = (
  id: string,
  category_id: string,
  en: string,
  ar: string,
  desc: string,
  price: number,
  sort: number,
): Material => ({
  id,
  category_id,
  name_en: en,
  name_ar: ar,
  description: desc,
  base_price_per_m2: price,
  active: true,
  sort_order: sort,
});

export const SEED_CATALOG: Catalog = {
  categories: [
    { id: 'cat_wood', name_en: 'Wood', name_ar: 'خشب', sort_order: 0 },
    { id: 'cat_paint', name_en: 'Paint', name_ar: 'دهان', sort_order: 1 },
    { id: 'cat_stone', name_en: 'Stone', name_ar: 'حجر', sort_order: 2 },
    { id: 'cat_metal', name_en: 'Metal', name_ar: 'معدن', sort_order: 3 },
  ],
  materials: [
    M('mat_oak', 'cat_wood', 'Oak veneer', 'قشرة بلوط', 'Real oak veneer on MDF core, matte lacquer.', 420, 0),
    M('mat_walnut', 'cat_wood', 'Walnut veneer', 'قشرة جوز', 'American walnut veneer, satin finish.', 560, 1),
    M('mat_mdf', 'cat_paint', 'MDF painted', 'MDF مدهون', 'Moisture-resistant MDF, sprayed matte paint.', 280, 0),
    M('mat_wallpaint', 'cat_paint', 'Wall paint', 'دهان جدران', 'Washable emulsion, two coats.', 35, 1),
    M('mat_marble', 'cat_stone', 'Marble', 'رخام', 'Natural marble slab, 20 mm, honed.', 950, 0),
    M('mat_quartz', 'cat_stone', 'Quartz', 'كوارتز', 'Engineered quartz, 20 mm.', 780, 1),
    M('mat_porcelain', 'cat_stone', 'Porcelain tile', 'بورسلان', 'Large-format porcelain tile 60×120, installed.', 180, 2),
    M('mat_metal', 'cat_metal', 'Brushed metal', 'معدن مصقول', 'Brushed metal hardware and trims.', 900, 0),
  ],
  variants: [
    ...variants(
      'mat_oak',
      [
        ['var_oak_natural', 'Natural', 'طبيعي', '#C9A06E', 0],
        ['var_oak_smoked', 'Smoked', 'مدخّن', '#7A5A3C', 40],
        ['var_oak_whitewash', 'White-washed', 'مبيّض', '#E3D7C2', 30],
        ['var_oak_honey', 'Honey', 'عسلي', '#B9813F', 20],
      ],
      { texture_key: 'proc:wood', roughness: 0.55, texture_scale_m: 0.6 },
    ),
    ...variants(
      'mat_walnut',
      [
        ['var_walnut_natural', 'Natural', 'طبيعي', '#7A5136', 0],
        ['var_walnut_dark', 'Dark', 'داكن', '#46301F', 40],
        ['var_walnut_light', 'Light', 'فاتح', '#9A7352', 0],
      ],
      { texture_key: 'proc:wood', roughness: 0.5, texture_scale_m: 0.6 },
    ),
    ...variants(
      'mat_mdf',
      [
        ['var_mdf_white', 'Pure white', 'أبيض ناصع', '#F3F2EE', 0],
        ['var_mdf_sage', 'Sage green', 'أخضر مريمي', '#9AA88E', 15],
        ['var_mdf_navy', 'Navy', 'كحلي', '#2D3A4F', 20],
        ['var_mdf_sand', 'Sand beige', 'بيج رملي', '#D8C7A8', 15],
      ],
      { texture_key: null, roughness: 0.45, texture_scale_m: 1 },
    ),
    ...variants(
      'mat_wallpaint',
      [
        ['var_wp_warmwhite', 'Warm white', 'أبيض دافئ', '#F2EDE3', 0],
        ['var_wp_greige', 'Greige', 'رمادي بيج', '#CFC6B8', 0],
        ['var_wp_terracotta', 'Terracotta', 'تيراكوتا', '#C47B5A', 5],
        ['var_wp_softgrey', 'Soft grey', 'رمادي ناعم', '#BDBFBF', 0],
      ],
      { texture_key: null, roughness: 0.9, texture_scale_m: 1 },
    ),
    ...variants(
      'mat_marble',
      [
        ['var_marble_carrara', 'Carrara white', 'كرارا أبيض', '#ECECEA', 0],
        ['var_marble_nero', 'Nero Marquina', 'نيرو ماركينا', '#26262A', 150],
        ['var_marble_calacatta', 'Calacatta gold', 'كالاكاتا ذهبي', '#F1EADC', 250],
      ],
      { texture_key: 'proc:marble', roughness: 0.25, texture_scale_m: 1.2 },
    ),
    ...variants(
      'mat_quartz',
      [
        ['var_quartz_polar', 'Polar white', 'أبيض قطبي', '#F4F4F1', 0],
        ['var_quartz_concrete', 'Concrete grey', 'رمادي خرساني', '#9C9C9A', 0],
        ['var_quartz_galaxy', 'Black galaxy', 'أسود جالاكسي', '#232325', 60],
      ],
      { texture_key: 'proc:speckle', roughness: 0.3, texture_scale_m: 0.5 },
    ),
    ...variants(
      'mat_porcelain',
      [
        ['var_porc_travertine', 'Light travertine', 'ترافرتين فاتح', '#D9CDB8', 0, 'proc:tile'],
        ['var_porc_graphite', 'Graphite', 'غرافيت', '#56575A', 10, 'proc:tile'],
        ['var_porc_woodlook', 'Warm wood-look', 'مظهر خشبي دافئ', '#A57E57', 25, 'proc:wood'],
      ],
      { roughness: 0.5, texture_scale_m: 1.2 },
    ),
    ...variants(
      'mat_metal',
      [
        ['var_metal_steel', 'Stainless steel', 'ستانلس ستيل', '#C3C5C8', 0],
        ['var_metal_brass', 'Brushed brass', 'نحاس مصقول', '#B5975A', 150],
        ['var_metal_black', 'Matte black', 'أسود مطفي', '#2A2A2A', 50],
        ['var_metal_gunmetal', 'Gunmetal', 'رصاصي', '#5A5F66', 50],
      ],
      { texture_key: 'proc:brushed', roughness: 0.35, metalness: 0.9, texture_scale_m: 0.3 },
    ),
  ],
};

function configure(
  slot: Slot,
  allowed: string[],
  def: SelectionRef,
  allowedVariantIds: string[] | null = null,
  editable = true,
): Slot {
  return { ...slot, allowedMaterialIds: allowed, allowedVariantIds, default: def, customerEditable: editable };
}

function withSlots(el: SceneElement, cfg: Record<string, (s: Slot) => Slot>): SceneElement {
  return { ...el, slots: el.slots.map((s) => (cfg[s.id] ? cfg[s.id]!(s) : s)) };
}

const BODY = (s: Slot) =>
  configure(s, ['mat_mdf', 'mat_oak'], { materialId: 'mat_mdf', variantId: 'var_mdf_white' });
const FRONT = (s: Slot) =>
  configure(s, ['mat_oak', 'mat_walnut', 'mat_mdf'], { materialId: 'mat_oak', variantId: 'var_oak_natural' });
const TOP = (s: Slot) =>
  configure(s, ['mat_quartz', 'mat_marble'], { materialId: 'mat_quartz', variantId: 'var_quartz_polar' });
const HANDLES = (s: Slot) =>
  configure(s, ['mat_metal'], { materialId: 'mat_metal', variantId: 'var_metal_black' });

export function buildDemoScene(): Scene {
  const base = (id: string, x: number, w: number, name: string, nameAr: string) =>
    withSlots(
      makeElement('cabinet_base', id, { position: [x, 0, 0.3], params: { width: w }, name_en: name, name_ar: nameAr }),
      { body: BODY, front: FRONT, top: TOP, handles: HANDLES },
    );
  const wall = (id: string, x: number, w: number, name: string, nameAr: string) =>
    withSlots(
      makeElement('cabinet_wall', id, { position: [x, 1.45, 0.175], params: { width: w }, name_en: name, name_ar: nameAr }),
      { body: BODY, front: FRONT, handles: HANDLES },
    );

  const elements: SceneElement[] = [
    withSlots(
      makeElement('tall_unit', 'el_tall', { position: [0.3, 0, 0.3], name_en: 'Tall pantry', name_ar: 'خزانة مؤن طويلة' }),
      { body: BODY, front: FRONT, handles: HANDLES },
    ),
    base('el_base1', 1.05, 0.9, 'Base cabinet (drawers)', 'خزانة سفلية (أدراج)'),
    base('el_base2', 2.1, 1.2, 'Sink cabinet', 'خزانة المغسلة'),
    base('el_base3', 3.15, 0.9, 'Base cabinet (corner)', 'خزانة سفلية (زاوية)'),
    wall('el_wall1', 1.05, 0.9, 'Wall cabinet left', 'خزانة علوية يسار'),
    wall('el_wall2', 3.15, 0.9, 'Wall cabinet right', 'خزانة علوية يمين'),
    withSlots(
      makeElement('wall_panel', 'el_panel', {
        position: [0.01, 0, 2.2],
        rotationY: 90,
        params: { width: 1.6, height: 2.4, slats: 32 },
        name_en: 'Fluted wall panel',
        name_ar: 'لوح جداري مضلّع',
      }),
      {
        panel: (s) =>
          configure(s, ['mat_oak', 'mat_walnut'], { materialId: 'mat_walnut', variantId: 'var_walnut_natural' }, [
            'var_oak_natural',
            'var_oak_smoked',
            'var_walnut_natural',
            'var_walnut_dark',
          ]),
      },
    ),
    withSlots(
      makeElement('table', 'el_table', {
        position: [2.3, 0, 2.3],
        params: { width: 1.4, depth: 0.8 },
        name_en: 'Dining table',
        name_ar: 'طاولة طعام',
      }),
      {
        top: (s) => configure(s, ['mat_oak', 'mat_walnut'], { materialId: 'mat_oak', variantId: 'var_oak_natural' }),
        legs: (s) =>
          configure(s, ['mat_metal'], { materialId: 'mat_metal', variantId: 'var_metal_black' }, [
            'var_metal_black',
            'var_metal_brass',
          ]),
      },
    ),
  ];

  return {
    version: 1,
    room: {
      id: 'room_1',
      name_en: 'Kitchen',
      name_ar: 'المطبخ',
      floor: [
        [0, 0],
        [4, 0],
        [4, 3.5],
        [0, 3.5],
      ],
      wallHeight: 2.8,
      openings: [
        { id: 'op_window', type: 'window', wallIndex: 0, offset: 1.6, width: 1.0, height: 1.1, sillHeight: 1.05 },
        { id: 'op_door', type: 'door', wallIndex: 2, offset: 0.4, width: 0.9, height: 2.1, sillHeight: 0 },
      ],
      surfaces: {
        floor: configure(makeSlot('floor'), ['mat_porcelain', 'mat_oak'], {
          materialId: 'mat_porcelain',
          variantId: 'var_porc_travertine',
        }),
        walls: configure(makeSlot('walls'), ['mat_wallpaint'], {
          materialId: 'mat_wallpaint',
          variantId: 'var_wp_warmwhite',
        }),
      },
    },
    elements,
  };
}

export function emptyScene(): Scene {
  return {
    version: 1,
    room: {
      id: 'room_1',
      name_en: 'Room',
      name_ar: 'الغرفة',
      floor: [
        [0, 0],
        [4, 0],
        [4, 3.5],
        [0, 3.5],
      ],
      wallHeight: 2.8,
      openings: [],
      surfaces: {},
    },
    elements: [],
  };
}
