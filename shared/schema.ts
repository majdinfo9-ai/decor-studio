// Zod schemas for API input validation (shared so the client can pre-validate too).
import { z } from 'zod';

const num = z.number().finite();
const id = z.string().min(1).max(64);

export const selectionRefSchema = z.object({ materialId: id, variantId: id });

export const slotSchema = z.object({
  id,
  name_en: z.string().max(100),
  name_ar: z.string().max(100),
  allowedMaterialIds: z.array(id).max(200),
  allowedVariantIds: z.array(id).max(1000).nullable(),
  default: selectionRefSchema.nullable(),
  customerEditable: z.boolean(),
  areaM2: num.min(0).max(10000).optional(),
});

export const elementTypeSchema = z.enum([
  'cabinet_base',
  'cabinet_wall',
  'tall_unit',
  'wall_panel',
  'shelf',
  'door',
  'table',
  'custom_glb',
]);

export const elementSchema = z.object({
  id,
  type: elementTypeSchema,
  name_en: z.string().max(100),
  name_ar: z.string().max(100),
  position: z.tuple([num, num, num]),
  rotationY: num,
  params: z
    .object({ width: num.min(0.01).max(20), height: num.min(0.005).max(10), depth: num.min(0.005).max(20) })
    .catchall(num),
  glbKey: z.string().max(200).optional(),
  meshSlots: z.record(z.string().max(200), id).optional(),
  slots: z.array(slotSchema).max(30),
});

export const openingSchema = z.object({
  id,
  type: z.enum(['door', 'window']),
  wallIndex: z.number().int().min(0).max(200),
  offset: num.min(0).max(100),
  width: num.min(0.05).max(20),
  height: num.min(0.05).max(10),
  sillHeight: num.min(0).max(10),
});

export const roomSchema = z.object({
  id,
  name_en: z.string().max(100),
  name_ar: z.string().max(100),
  floor: z.array(z.tuple([num, num])).min(3).max(100),
  wallHeight: num.min(1).max(10),
  openings: z.array(openingSchema).max(100),
  surfaces: z.object({ floor: slotSchema.optional(), walls: slotSchema.optional(), ceiling: slotSchema.optional() }),
});

export const sceneSchema = z.object({
  version: z.literal(1),
  room: roomSchema,
  elements: z.array(elementSchema).max(300),
});

export const projectCodeSchema = z
  .string()
  .trim()
  .transform((s) => s.toUpperCase())
  .pipe(z.string().regex(/^[A-Z0-9]{6}$/));
