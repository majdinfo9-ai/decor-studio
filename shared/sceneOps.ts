// Pure scene operations. The editor UI, the undo stack and the AI assistant all go
// through these so every change (including AI actions) behaves the same way.
import { z } from 'zod';
import { makeElement } from './elements';
import { rectangleFloor } from './geometry';
import { elementTypeSchema } from './schema';
import type { Catalog, ElementParams, Scene, SceneElement, Slot } from './types';
import { ROOM_ELEMENT_ID } from './types';

const n = z.number().finite();
const vec3 = z.tuple([n, n, n]);

export const actionSchemas = {
  set_room_rectangle: z.object({ length: n.min(1).max(30), width: n.min(1).max(30), height: n.min(2).max(6) }),
  set_room_polygon: z.object({ points: z.array(z.tuple([n, n])).min(3).max(60), height: n.min(2).max(6).optional() }),
  add_opening: z.object({
    id: z.string().optional(),
    wallIndex: z.number().int().min(0),
    type: z.enum(['door', 'window']),
    offset: n.min(0),
    width: n.min(0.2).max(10),
    height: n.min(0.2).max(5),
    sillHeight: n.min(0).max(4),
  }),
  remove_opening: z.object({ openingId: z.string() }),
  add_element: z.object({
    id: z.string().optional(),
    type: elementTypeSchema,
    params: z.record(z.string(), n).optional(),
    position: vec3.optional(),
    rotationY: n.optional(),
    name_en: z.string().max(100).optional(),
    name_ar: z.string().max(100).optional(),
    glbKey: z.string().optional(),
  }),
  update_element: z.object({
    elementId: z.string(),
    changes: z.object({
      position: vec3.optional(),
      rotationY: n.optional(),
      params: z.record(z.string(), n).optional(),
      name_en: z.string().max(100).optional(),
      name_ar: z.string().max(100).optional(),
    }),
  }),
  remove_element: z.object({ elementId: z.string() }),
  set_slot_material: z.object({
    elementId: z.string(),
    slotId: z.string(),
    materialId: z.string(),
    variantId: z.string(),
  }),
  set_allowed_options: z.object({
    elementId: z.string(),
    slotId: z.string(),
    allowedMaterialIds: z.array(z.string()),
    allowedVariantIds: z.array(z.string()).nullable().optional(),
    customerEditable: z.boolean().optional(),
  }),
} as const;

export type ActionName = keyof typeof actionSchemas;
export type SceneAction = {
  [K in ActionName]: { type: K; input: z.infer<(typeof actionSchemas)[K]> };
}[ActionName];

export function parseAction(type: string, input: unknown): SceneAction | { error: string } {
  if (!(type in actionSchemas)) return { error: `unknown action ${type}` };
  const schema = actionSchemas[type as ActionName];
  const r = schema.safeParse(input);
  if (!r.success) return { error: r.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
  return { type, input: r.data } as SceneAction;
}

export function newId(prefix: string): string {
  const rnd = crypto.getRandomValues(new Uint8Array(6));
  return `${prefix}_${Array.from(rnd, (b) => b.toString(36).padStart(2, '0')).join('').slice(0, 9)}`;
}

/** Fill generated ids so the server and the client apply exactly the same change. */
export function withIds(action: SceneAction): SceneAction {
  if (action.type === 'add_element' && !action.input.id) return { ...action, input: { ...action.input, id: newId('el') } };
  if (action.type === 'add_opening' && !action.input.id) return { ...action, input: { ...action.input, id: newId('op') } };
  return action;
}

function mapSlot(scene: Scene, elementId: string, slotId: string, fn: (s: Slot) => Slot): Scene {
  if (elementId === ROOM_ELEMENT_ID) {
    const key = slotId as 'floor' | 'walls' | 'ceiling';
    if (!['floor', 'walls', 'ceiling'].includes(key)) throw new Error(`unknown room surface ${slotId}`);
    const existing = scene.room.surfaces[key] ?? {
      id: key,
      name_en: key[0]!.toUpperCase() + key.slice(1),
      name_ar: key === 'floor' ? 'الأرضية' : key === 'walls' ? 'الجدران' : 'السقف',
      allowedMaterialIds: [],
      allowedVariantIds: null,
      default: null,
      customerEditable: true,
    };
    return { ...scene, room: { ...scene.room, surfaces: { ...scene.room.surfaces, [key]: fn(existing) } } };
  }
  let found = false;
  const elements = scene.elements.map((el) => {
    if (el.id !== elementId) return el;
    return {
      ...el,
      slots: el.slots.map((s) => {
        if (s.id !== slotId) return s;
        found = true;
        return fn(s);
      }),
    };
  });
  if (!found) throw new Error(`unknown slot ${elementId}/${slotId}`);
  return { ...scene, elements };
}

function mergeParams(p: ElementParams, changes?: Record<string, number>): ElementParams {
  if (!changes) return p;
  const out = { ...p };
  for (const [k, v] of Object.entries(changes)) if (Number.isFinite(v)) out[k] = v;
  return out;
}

/** Apply an action. Throws an Error with a readable message if the action is invalid for this scene. */
export function applyAction(scene: Scene, action: SceneAction, catalog?: Catalog): Scene {
  switch (action.type) {
    case 'set_room_rectangle': {
      const { length, width, height } = action.input;
      return {
        ...scene,
        room: { ...scene.room, floor: rectangleFloor(length, width), wallHeight: height, openings: [] },
      };
    }
    case 'set_room_polygon': {
      const { points, height } = action.input;
      return {
        ...scene,
        room: {
          ...scene.room,
          floor: points.map(([x, z]) => [round3(x), round3(z)] as [number, number]),
          wallHeight: height ?? scene.room.wallHeight,
          openings: scene.room.openings.filter((o) => o.wallIndex < points.length),
        },
      };
    }
    case 'add_opening': {
      const i = action.input;
      if (i.wallIndex >= scene.room.floor.length) throw new Error(`wallIndex ${i.wallIndex} out of range`);
      return {
        ...scene,
        room: {
          ...scene.room,
          openings: [
            ...scene.room.openings,
            {
              id: i.id ?? newId('op'),
              type: i.type,
              wallIndex: i.wallIndex,
              offset: i.offset,
              width: i.width,
              height: i.height,
              sillHeight: i.type === 'door' ? 0 : i.sillHeight,
            },
          ],
        },
      };
    }
    case 'remove_opening':
      return {
        ...scene,
        room: { ...scene.room, openings: scene.room.openings.filter((o) => o.id !== action.input.openingId) },
      };
    case 'add_element': {
      const i = action.input;
      const el = makeElement(i.type, i.id ?? newId('el'), {
        position: i.position,
        rotationY: i.rotationY,
        name_en: i.name_en,
        name_ar: i.name_ar,
        params: i.params,
        glbKey: i.glbKey,
      });
      return { ...scene, elements: [...scene.elements, el] };
    }
    case 'update_element': {
      const { elementId, changes } = action.input;
      if (!scene.elements.some((e) => e.id === elementId)) throw new Error(`unknown element ${elementId}`);
      return {
        ...scene,
        elements: scene.elements.map((el): SceneElement =>
          el.id !== elementId
            ? el
            : {
                ...el,
                position: changes.position ?? el.position,
                rotationY: changes.rotationY ?? el.rotationY,
                name_en: changes.name_en ?? el.name_en,
                name_ar: changes.name_ar ?? el.name_ar,
                params: mergeParams(el.params, changes.params),
              },
        ),
      };
    }
    case 'remove_element':
      if (!scene.elements.some((e) => e.id === action.input.elementId))
        throw new Error(`unknown element ${action.input.elementId}`);
      return { ...scene, elements: scene.elements.filter((e) => e.id !== action.input.elementId) };
    case 'set_slot_material': {
      const { elementId, slotId, materialId, variantId } = action.input;
      if (catalog) {
        const v = catalog.variants.find((x) => x.id === variantId);
        if (!catalog.materials.some((m) => m.id === materialId)) throw new Error(`unknown material ${materialId}`);
        if (!v || v.material_id !== materialId) throw new Error(`variant ${variantId} is not a color of ${materialId}`);
      }
      return mapSlot(scene, elementId, slotId, (s) => ({
        ...s,
        default: { materialId, variantId },
        allowedMaterialIds: s.allowedMaterialIds.includes(materialId) ? s.allowedMaterialIds : [...s.allowedMaterialIds, materialId],
        allowedVariantIds:
          s.allowedVariantIds === null || s.allowedVariantIds.includes(variantId)
            ? s.allowedVariantIds
            : [...s.allowedVariantIds, variantId],
      }));
    }
    case 'set_allowed_options': {
      const { elementId, slotId, allowedMaterialIds, allowedVariantIds, customerEditable } = action.input;
      if (catalog) {
        for (const m of allowedMaterialIds)
          if (!catalog.materials.some((x) => x.id === m)) throw new Error(`unknown material ${m}`);
      }
      return mapSlot(scene, elementId, slotId, (s) => {
        const variants = allowedVariantIds === undefined ? s.allowedVariantIds : allowedVariantIds;
        const narrowed =
          variants && catalog
            ? variants.filter((vid) => {
                const v = catalog.variants.find((x) => x.id === vid);
                return !!v && allowedMaterialIds.includes(v.material_id);
              })
            : variants;
        let def = s.default;
        if (def && !allowedMaterialIds.includes(def.materialId)) def = null;
        if (def && narrowed && !narrowed.includes(def.variantId)) def = null;
        if (!def && catalog) {
          const firstMat = allowedMaterialIds[0];
          const firstVar = catalog.variants
            .filter((v) => v.material_id === firstMat && v.active && (!narrowed || narrowed.includes(v.id)))
            .sort((a, b) => a.sort_order - b.sort_order)[0];
          if (firstMat && firstVar) def = { materialId: firstMat, variantId: firstVar.id };
        }
        return {
          ...s,
          allowedMaterialIds,
          allowedVariantIds: narrowed && narrowed.length > 0 ? narrowed : null,
          default: def,
          customerEditable: customerEditable ?? s.customerEditable,
        };
      });
    }
  }
}

function round3(x: number): number {
  return Math.round(x * 1000) / 1000;
}

/** Short human labels for AI action chips. */
export function describeActions(
  scene: Scene,
  actions: SceneAction[],
  catalog: Catalog,
  lang: 'en' | 'ar',
): string[] {
  const ar = lang === 'ar';
  const matName = (id: string) => {
    const m = catalog.materials.find((x) => x.id === id);
    return m ? (ar ? m.name_ar : m.name_en) : id;
  };
  const varName = (id: string) => {
    const v = catalog.variants.find((x) => x.id === id);
    return v ? (ar ? v.name_ar : v.name_en) : id;
  };
  const counts = new Map<string, number>();
  const order: string[] = [];
  const bump = (label: string) => {
    if (!counts.has(label)) order.push(label);
    counts.set(label, (counts.get(label) ?? 0) + 1);
  };
  for (const a of actions) {
    switch (a.type) {
      case 'set_room_rectangle':
        bump(ar ? `غرفة ${a.input.length}×${a.input.width} م` : `Room ${a.input.length}×${a.input.width} m`);
        break;
      case 'set_room_polygon':
        bump(ar ? `شكل الغرفة (${a.input.points.length} جدران)` : `Room shape (${a.input.points.length} walls)`);
        break;
      case 'add_opening':
        bump(ar ? (a.input.type === 'door' ? 'إضافة باب' : 'إضافة نافذة') : a.input.type === 'door' ? 'Added door' : 'Added window');
        break;
      case 'remove_opening':
        bump(ar ? 'حذف فتحة' : 'Removed opening');
        break;
      case 'add_element':
        bump(ar ? `إضافة ${a.input.name_ar ?? a.input.type}` : `Added ${a.input.name_en ?? a.input.type}`);
        break;
      case 'update_element':
        bump(ar ? 'تعديل عنصر' : 'Updated element');
        break;
      case 'remove_element':
        bump(ar ? 'حذف عنصر' : 'Removed element');
        break;
      case 'set_slot_material': {
        const slot = slotLabel(scene, a.input.elementId, a.input.slotId, lang);
        bump(ar ? `${slot} ← ${matName(a.input.materialId)} / ${varName(a.input.variantId)}` : `${slot} → ${matName(a.input.materialId)} / ${varName(a.input.variantId)}`);
        break;
      }
      case 'set_allowed_options':
        bump(
          ar
            ? `خيارات العميل: ${a.input.allowedMaterialIds.map(matName).join('، ')}`
            : `Customer options: ${a.input.allowedMaterialIds.map(matName).join(', ')}`,
        );
        break;
    }
  }
  return order.map((l) => ((counts.get(l) ?? 1) > 1 ? `${counts.get(l)}× ${l}` : l));
}

function slotLabel(scene: Scene, elementId: string, slotId: string, lang: 'en' | 'ar'): string {
  if (elementId === ROOM_ELEMENT_ID) {
    const s = scene.room.surfaces[slotId as 'floor'];
    return s ? (lang === 'ar' ? s.name_ar : s.name_en) : slotId;
  }
  const el = scene.elements.find((e) => e.id === elementId);
  const s = el?.slots.find((x) => x.id === slotId);
  if (!s) return slotId;
  return lang === 'ar' ? s.name_ar : s.name_en;
}
