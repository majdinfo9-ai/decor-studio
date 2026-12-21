// Shared domain types used by the web app and the Worker.

export type Role = 'admin' | 'designer';
export type ProjectStatus = 'draft' | 'shared' | 'approved';

export interface MaterialCategory {
  id: string;
  name_en: string;
  name_ar: string;
  sort_order: number;
}

export interface Material {
  id: string;
  category_id: string;
  name_en: string;
  name_ar: string;
  description: string;
  base_price_per_m2: number;
  active: boolean;
  sort_order: number;
}

export interface MaterialVariant {
  id: string;
  material_id: string;
  name_en: string;
  name_ar: string;
  color_hex: string;
  /** R2 key of an uploaded texture, or "proc:<kind>" for a procedural texture. */
  texture_key: string | null;
  normal_map_key: string | null;
  roughness: number;
  metalness: number;
  /** Real-world size (meters) of one texture tile. */
  texture_scale_m: number;
  price_modifier_per_m2: number;
  active: boolean;
  sort_order: number;
}

export interface Catalog {
  categories: MaterialCategory[];
  materials: Material[];
  variants: MaterialVariant[];
}

export interface Settings {
  vat_rate: number; // e.g. 0.15
  company_name: string;
  logo_key: string | null;
}

export interface SelectionRef {
  materialId: string;
  variantId: string;
}

export interface Slot {
  id: string;
  name_en: string;
  name_ar: string;
  allowedMaterialIds: string[];
  /** null = all variants of allowed materials */
  allowedVariantIds: string[] | null;
  default: SelectionRef | null;
  customerEditable: boolean;
  /** Manual area override in m² (used by custom_glb slots and when set by the designer). */
  areaM2?: number;
}

export type ElementType =
  | 'cabinet_base'
  | 'cabinet_wall'
  | 'tall_unit'
  | 'wall_panel'
  | 'shelf'
  | 'door'
  | 'table'
  | 'custom_glb';

export interface ElementParams {
  width: number;
  height: number;
  depth: number;
  [key: string]: number;
}

export interface SceneElement {
  id: string;
  type: ElementType;
  name_en: string;
  name_ar: string;
  position: [number, number, number];
  rotationY: number; // degrees
  params: ElementParams;
  glbKey?: string;
  /** custom_glb only: mesh name -> slot id */
  meshSlots?: Record<string, string>;
  slots: Slot[];
}

export type OpeningType = 'door' | 'window';

export interface Opening {
  id: string;
  type: OpeningType;
  wallIndex: number;
  offset: number; // meters from the wall's start point
  width: number;
  height: number;
  sillHeight: number;
}

export type SurfaceKey = 'floor' | 'walls' | 'ceiling';

export interface Room {
  id: string;
  name_en: string;
  name_ar: string;
  floor: [number, number][];
  wallHeight: number;
  openings: Opening[];
  surfaces: Partial<Record<SurfaceKey, Slot>>;
}

export interface SceneV1 {
  version: 1;
  room: Room;
  elements: SceneElement[];
}

export type Scene = SceneV1;

/** Customer selection keyed by `${elementId}::${slotId}`. Room surfaces use elementId "room". */
export type Selections = Record<string, SelectionRef>;

export const ROOM_ELEMENT_ID = 'room';

export function selectionKey(elementId: string, slotId: string): string {
  return `${elementId}::${slotId}`;
}

export interface PriceLine {
  elementId: string;
  slotId: string;
  element_en: string;
  element_ar: string;
  slot_en: string;
  slot_ar: string;
  areaM2: number;
  materialId: string | null;
  variantId: string | null;
  material_en: string;
  material_ar: string;
  variant_en: string;
  variant_ar: string;
  pricePerM2: number;
  price: number;
  /** true if the material/variant is missing or inactive */
  unavailable: boolean;
}

export interface PriceBreakdown {
  lines: PriceLine[];
  subtotal: number;
  vatRate: number;
  vat: number;
  total: number;
}

export interface PublicProject {
  code: string;
  customer_name: string;
  status: ProjectStatus;
  scene: Scene;
  selections: Selections;
  approval: { approved_at: string; customer_name_typed: string; total_price: number } | null;
}
