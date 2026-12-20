// D1 row mapping helpers.
import type { Catalog, Material, MaterialCategory, MaterialVariant, Scene, Selections, Settings } from '../../../shared/types';
import { selectionKey } from '../../../shared/types';

type MaterialRow = Omit<Material, 'active'> & { active: number };
type VariantRow = Omit<MaterialVariant, 'active'> & { active: number };

export async function loadCatalog(db: D1Database): Promise<Catalog> {
  const [cats, mats, vars] = await db.batch([
    db.prepare('SELECT id, name_en, name_ar, sort_order FROM material_categories ORDER BY sort_order, name_en'),
    db.prepare(
      'SELECT id, category_id, name_en, name_ar, description, base_price_per_m2, active, sort_order FROM materials ORDER BY sort_order, name_en',
    ),
    db.prepare(
      `SELECT id, material_id, name_en, name_ar, color_hex, texture_key, normal_map_key, roughness, metalness,
              texture_scale_m, price_modifier_per_m2, active, sort_order FROM material_variants ORDER BY sort_order, name_en`,
    ),
  ]);
  return {
    categories: (cats!.results as MaterialCategory[]) ?? [],
    materials: ((mats!.results as MaterialRow[]) ?? []).map((m) => ({ ...m, active: !!m.active })),
    variants: ((vars!.results as VariantRow[]) ?? []).map((v) => ({ ...v, active: !!v.active })),
  };
}

export async function loadSettings(db: D1Database): Promise<Settings> {
  const rows = await db.prepare('SELECT key, value FROM settings').all<{ key: string; value: string }>();
  const map = new Map(rows.results.map((r) => [r.key, r.value]));
  const vat = Number(map.get('vat_rate') ?? '0.15');
  return {
    vat_rate: Number.isFinite(vat) ? vat : 0.15,
    company_name: map.get('company_name') ?? 'Decor Studio',
    logo_key: map.get('logo_key') || null,
  };
}

export interface ProjectRow {
  id: string;
  code: string;
  customer_name: string;
  customer_phone: string;
  designer_id: string | null;
  status: 'draft' | 'shared' | 'approved';
  scene_json: string;
  scene_version: number;
  revision: number;
  created_at: string;
  updated_at: string;
}

export function parseScene(row: ProjectRow): Scene {
  // Future scene versions get migrated here (scene_version is stored per project).
  return JSON.parse(row.scene_json) as Scene;
}

export async function loadSelections(db: D1Database, projectId: string): Promise<Selections> {
  const rows = await db
    .prepare('SELECT element_id, slot_id, material_id, variant_id FROM project_selections WHERE project_id = ?')
    .bind(projectId)
    .all<{ element_id: string; slot_id: string; material_id: string; variant_id: string }>();
  const out: Selections = {};
  for (const r of rows.results) out[selectionKey(r.element_id, r.slot_id)] = { materialId: r.material_id, variantId: r.variant_id };
  return out;
}

export async function latestActiveApproval(db: D1Database, projectId: string) {
  return db
    .prepare(
      'SELECT id, snapshot_json, total_price, customer_name_typed, approved_at FROM approvals WHERE project_id = ? AND reopened_at IS NULL ORDER BY approved_at DESC LIMIT 1',
    )
    .bind(projectId)
    .first<{ id: string; snapshot_json: string; total_price: number; customer_name_typed: string; approved_at: string }>();
}
