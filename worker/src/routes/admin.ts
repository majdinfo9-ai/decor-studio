// Admin-only: materials, variants, categories, users, settings.
import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { requireAdmin } from '../lib/auth';
import { hashPassword, uuid } from '../lib/crypto';
import { HttpError, parseJson } from '../lib/http';

export const adminRoutes = new Hono<AppEnv>();
adminRoutes.use('*', requireAdmin);

const text = (max = 200) => z.string().trim().max(max);
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);

const categoryInput = z.object({ name_en: text().min(1), name_ar: text().min(1), sort_order: z.number().int().optional() });

adminRoutes.post('/categories', async (c) => {
  const b = await parseJson(c, categoryInput);
  const id = `cat_${uuid().slice(0, 8)}`;
  await c.env.DB.prepare('INSERT INTO material_categories (id, name_en, name_ar, sort_order) VALUES (?, ?, ?, ?)')
    .bind(id, b.name_en, b.name_ar, b.sort_order ?? 99)
    .run();
  return c.json({ id });
});

adminRoutes.put('/categories/:id', async (c) => {
  const b = await parseJson(c, categoryInput);
  await c.env.DB.prepare('UPDATE material_categories SET name_en = ?, name_ar = ?, sort_order = COALESCE(?, sort_order) WHERE id = ?')
    .bind(b.name_en, b.name_ar, b.sort_order ?? null, c.req.param('id'))
    .run();
  return c.json({ ok: true });
});

const materialInput = z.object({
  category_id: z.string().min(1),
  name_en: text().min(1),
  name_ar: text().min(1),
  description: text(2000).default(''),
  base_price_per_m2: z.number().min(0).max(1_000_000),
  active: z.boolean().default(true),
});

adminRoutes.post('/materials', async (c) => {
  const b = await parseJson(c, materialInput);
  const id = `mat_${uuid().slice(0, 8)}`;
  const max = await c.env.DB.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM materials WHERE category_id = ?')
    .bind(b.category_id)
    .first<{ n: number }>();
  await c.env.DB.prepare(
    'INSERT INTO materials (id, category_id, name_en, name_ar, description, base_price_per_m2, active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, b.category_id, b.name_en, b.name_ar, b.description, b.base_price_per_m2, b.active ? 1 : 0, max?.n ?? 0)
    .run();
  return c.json({ id });
});

adminRoutes.put('/materials/:id', async (c) => {
  const b = await parseJson(c, materialInput.partial());
  const id = c.req.param('id');
  const cur = await c.env.DB.prepare('SELECT * FROM materials WHERE id = ?').bind(id).first<Record<string, unknown>>();
  if (!cur) throw new HttpError(404, 'not_found');
  await c.env.DB.prepare(
    'UPDATE materials SET category_id = ?, name_en = ?, name_ar = ?, description = ?, base_price_per_m2 = ?, active = ? WHERE id = ?',
  )
    .bind(
      b.category_id ?? cur.category_id,
      b.name_en ?? cur.name_en,
      b.name_ar ?? cur.name_ar,
      b.description ?? cur.description,
      b.base_price_per_m2 ?? cur.base_price_per_m2,
      b.active === undefined ? cur.active : b.active ? 1 : 0,
      id,
    )
    .run();
  return c.json({ ok: true });
});

/** True if any approval snapshot (current or historical) references the material/variant. */
async function usedInApproval(db: D1Database, field: 'materialId' | 'variantId', id: string): Promise<boolean> {
  const rows = await db.prepare('SELECT snapshot_json FROM approvals').all<{ snapshot_json: string }>();
  for (const r of rows.results) {
    try {
      const snap = JSON.parse(r.snapshot_json) as { price?: { lines?: { materialId: string | null; variantId: string | null }[] } };
      if (snap.price?.lines?.some((l) => l[field] === id)) return true;
    } catch {
      /* ignore broken snapshot */
    }
  }
  return false;
}

adminRoutes.delete('/materials/:id', async (c) => {
  const id = c.req.param('id');
  if (await usedInApproval(c.env.DB, 'materialId', id)) throw new HttpError(409, 'used_in_approved_project');
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM material_variants WHERE material_id = ?').bind(id),
    c.env.DB.prepare('DELETE FROM materials WHERE id = ?').bind(id),
  ]);
  return c.json({ ok: true });
});

const reorderInput = z.object({ ids: z.array(z.string()).max(500) });

adminRoutes.post('/materials/reorder', async (c) => {
  const { ids } = await parseJson(c, reorderInput);
  if (ids.length) await c.env.DB.batch(ids.map((id, i) => c.env.DB.prepare('UPDATE materials SET sort_order = ? WHERE id = ?').bind(i, id)));
  return c.json({ ok: true });
});

const variantInput = z.object({
  name_en: text().min(1),
  name_ar: text().min(1),
  color_hex: hex,
  texture_key: z.string().max(300).nullable().default(null),
  normal_map_key: z.string().max(300).nullable().default(null),
  roughness: z.number().min(0).max(1).default(0.6),
  metalness: z.number().min(0).max(1).default(0),
  texture_scale_m: z.number().min(0.01).max(20).default(1),
  price_modifier_per_m2: z.number().min(-1_000_000).max(1_000_000).default(0),
  active: z.boolean().default(true),
});

adminRoutes.post('/materials/:id/variants', async (c) => {
  const b = await parseJson(c, variantInput);
  const materialId = c.req.param('id');
  const mat = await c.env.DB.prepare('SELECT id FROM materials WHERE id = ?').bind(materialId).first();
  if (!mat) throw new HttpError(404, 'not_found');
  const id = `var_${uuid().slice(0, 8)}`;
  const max = await c.env.DB.prepare('SELECT COALESCE(MAX(sort_order), -1) + 1 AS n FROM material_variants WHERE material_id = ?')
    .bind(materialId)
    .first<{ n: number }>();
  await c.env.DB.prepare(
    `INSERT INTO material_variants (id, material_id, name_en, name_ar, color_hex, texture_key, normal_map_key, roughness, metalness,
      texture_scale_m, price_modifier_per_m2, active, sort_order) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  )
    .bind(
      id,
      materialId,
      b.name_en,
      b.name_ar,
      b.color_hex,
      b.texture_key,
      b.normal_map_key,
      b.roughness,
      b.metalness,
      b.texture_scale_m,
      b.price_modifier_per_m2,
      b.active ? 1 : 0,
      max?.n ?? 0,
    )
    .run();
  return c.json({ id });
});

adminRoutes.put('/variants/:id', async (c) => {
  const b = await parseJson(c, variantInput);
  const r = await c.env.DB.prepare(
    `UPDATE material_variants SET name_en = ?, name_ar = ?, color_hex = ?, texture_key = ?, normal_map_key = ?, roughness = ?,
      metalness = ?, texture_scale_m = ?, price_modifier_per_m2 = ?, active = ? WHERE id = ?`,
  )
    .bind(
      b.name_en,
      b.name_ar,
      b.color_hex,
      b.texture_key,
      b.normal_map_key,
      b.roughness,
      b.metalness,
      b.texture_scale_m,
      b.price_modifier_per_m2,
      b.active ? 1 : 0,
      c.req.param('id'),
    )
    .run();
  if (!r.meta.changes) throw new HttpError(404, 'not_found');
  return c.json({ ok: true });
});

adminRoutes.delete('/variants/:id', async (c) => {
  const id = c.req.param('id');
  if (await usedInApproval(c.env.DB, 'variantId', id)) throw new HttpError(409, 'used_in_approved_project');
  await c.env.DB.prepare('DELETE FROM material_variants WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

adminRoutes.post('/variants/reorder', async (c) => {
  const { ids } = await parseJson(c, reorderInput);
  if (ids.length)
    await c.env.DB.batch(ids.map((id, i) => c.env.DB.prepare('UPDATE material_variants SET sort_order = ? WHERE id = ?').bind(i, id)));
  return c.json({ ok: true });
});

// ---- users
adminRoutes.get('/users', async (c) => {
  const rows = await c.env.DB.prepare('SELECT id, email, role, name, created_at FROM users ORDER BY created_at').all();
  return c.json({ users: rows.results });
});

adminRoutes.post('/users', async (c) => {
  const b = await parseJson(
    c,
    z.object({
      email: z.string().email().max(200),
      name: text().min(1),
      password: z.string().min(8).max(200),
      role: z.enum(['admin', 'designer']).default('designer'),
    }),
  );
  const exists = await c.env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(b.email.toLowerCase()).first();
  if (exists) throw new HttpError(409, 'email_taken');
  const id = uuid();
  await c.env.DB.prepare('INSERT INTO users (id, email, password_hash, role, name) VALUES (?, ?, ?, ?, ?)')
    .bind(id, b.email.toLowerCase(), await hashPassword(b.password), b.role, b.name)
    .run();
  return c.json({ id });
});

adminRoutes.delete('/users/:id', async (c) => {
  const id = c.req.param('id');
  if (id === c.get('user').id) throw new HttpError(400, 'cannot_delete_self');
  await c.env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id).run();
  return c.json({ ok: true });
});

// ---- settings
adminRoutes.put('/settings', async (c) => {
  const b = await parseJson(
    c,
    z.object({
      vat_rate: z.number().min(0).max(1).optional(),
      company_name: text().min(1).optional(),
      logo_key: z.string().max(300).nullable().optional(),
    }),
  );
  const stmts: D1PreparedStatement[] = [];
  const put = (k: string, v: string) =>
    stmts.push(c.env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(k, v));
  if (b.vat_rate !== undefined) put('vat_rate', String(b.vat_rate));
  if (b.company_name !== undefined) put('company_name', b.company_name);
  if (b.logo_key !== undefined) put('logo_key', b.logo_key ?? '');
  if (stmts.length) await c.env.DB.batch(stmts);
  return c.json({ ok: true });
});
