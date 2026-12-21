// Customer endpoints: access by project code only, rate-limited against guessing.
import { Hono, type Context } from 'hono';
import { z } from 'zod';
import { computePrice } from '../../../shared/pricing';
import { projectCodeSchema, selectionRefSchema } from '../../../shared/schema';
import { pruneSelections, validateSelection } from '../../../shared/selection';
import type { PublicProject } from '../../../shared/types';
import type { AppEnv } from '../env';
import { uuid } from '../lib/crypto';
import { latestActiveApproval, loadCatalog, loadSelections, loadSettings, parseScene, type ProjectRow } from '../lib/data';
import { HttpError, parseJson } from '../lib/http';
import { clientIp, currentCount, increment } from '../lib/ratelimit';

export const publicRoutes = new Hono<AppEnv>();

const CODE_FAIL_LIMIT = 12;
const CODE_WINDOW = 15 * 60;

/** Look up a shared/approved project by code. Failed lookups count against the caller's IP. */
export async function projectByCode(c: Context<AppEnv>, raw: string): Promise<ProjectRow> {
  const key = `code:${clientIp(c.req.raw)}`;
  if ((await currentCount(c.env.DB, key, CODE_WINDOW)) >= CODE_FAIL_LIMIT) throw new HttpError(429, 'too_many_attempts');
  const parsed = projectCodeSchema.safeParse(raw);
  const row = parsed.success
    ? await c.env.DB.prepare("SELECT * FROM projects WHERE code = ? AND status IN ('shared','approved')").bind(parsed.data).first<ProjectRow>()
    : null;
  if (!row) {
    await increment(c.env.DB, key, CODE_WINDOW);
    throw new HttpError(404, 'project_not_found');
  }
  return row;
}

publicRoutes.get('/settings', async (c) => {
  return c.json({ settings: await loadSettings(c.env.DB) });
});

publicRoutes.post('/lookup', async (c) => {
  const { code } = await parseJson(c, z.object({ code: z.string().max(20) }));
  const row = await projectByCode(c, code);
  return c.json({ code: row.code });
});

publicRoutes.get('/projects/:code', async (c) => {
  const row = await projectByCode(c, c.req.param('code'));
  const [selections, approval] = await Promise.all([loadSelections(c.env.DB, row.id), latestActiveApproval(c.env.DB, row.id)]);
  const body: PublicProject = {
    code: row.code,
    customer_name: row.customer_name,
    status: row.status,
    scene: parseScene(row),
    selections,
    approval: approval
      ? { approved_at: approval.approved_at, customer_name_typed: approval.customer_name_typed, total_price: approval.total_price }
      : null,
  };
  return c.json({ project: body });
});

const selectionInput = z.object({ elementId: z.string().min(1).max(64), slotId: z.string().min(1).max(64) }).merge(selectionRefSchema);

publicRoutes.put('/projects/:code/selections', async (c) => {
  const row = await projectByCode(c, c.req.param('code'));
  if (row.status === 'approved') throw new HttpError(409, 'project_approved');
  const b = await parseJson(c, selectionInput);
  const catalog = await loadCatalog(c.env.DB);
  const check = validateSelection(parseScene(row), catalog, b.elementId, b.slotId, b);
  if (!check.ok) throw new HttpError(400, check.reason);
  await c.env.DB.prepare(
    `INSERT INTO project_selections (project_id, element_id, slot_id, material_id, variant_id, updated_at) VALUES (?, ?, ?, ?, ?, datetime('now'))
     ON CONFLICT(project_id, element_id, slot_id) DO UPDATE SET material_id = excluded.material_id, variant_id = excluded.variant_id, updated_at = excluded.updated_at`,
  )
    .bind(row.id, b.elementId, b.slotId, b.materialId, b.variantId)
    .run();
  return c.json({ ok: true });
});

publicRoutes.delete('/projects/:code/selections', async (c) => {
  const row = await projectByCode(c, c.req.param('code'));
  if (row.status === 'approved') throw new HttpError(409, 'project_approved');
  const b = await parseJson(c, z.object({ elementId: z.string().max(64).optional(), slotId: z.string().max(64).optional() }));
  if (b.elementId && b.slotId) {
    await c.env.DB.prepare('DELETE FROM project_selections WHERE project_id = ? AND element_id = ? AND slot_id = ?')
      .bind(row.id, b.elementId, b.slotId)
      .run();
  } else {
    await c.env.DB.prepare('DELETE FROM project_selections WHERE project_id = ?').bind(row.id).run();
  }
  return c.json({ ok: true });
});

publicRoutes.post('/projects/:code/approve', async (c) => {
  const row = await projectByCode(c, c.req.param('code'));
  if (row.status === 'approved') throw new HttpError(409, 'project_approved');
  const { customerName } = await parseJson(c, z.object({ customerName: z.string().trim().min(2).max(200) }));
  const [catalog, settings, rawSelections] = await Promise.all([
    loadCatalog(c.env.DB),
    loadSettings(c.env.DB),
    loadSelections(c.env.DB, row.id),
  ]);
  const scene = parseScene(row);
  const selections = pruneSelections(scene, catalog, rawSelections);
  // Never trust a client total: price is recomputed here from the stored scene + selections.
  const price = computePrice(scene, catalog, selections, settings.vat_rate);
  if (price.lines.some((l) => l.unavailable && l.areaM2 > 0)) throw new HttpError(409, 'unavailable_materials');
  const id = uuid();
  const approvedAt = new Date().toISOString();
  const snapshot = { scene, selections, price, settings: { vat_rate: settings.vat_rate, company_name: settings.company_name }, code: row.code };
  await c.env.DB.batch([
    c.env.DB.prepare(
      'INSERT INTO approvals (id, project_id, snapshot_json, total_price, customer_name_typed, approved_at) VALUES (?, ?, ?, ?, ?, ?)',
    ).bind(id, row.id, JSON.stringify(snapshot), price.total, customerName, approvedAt),
    c.env.DB.prepare("UPDATE projects SET status = 'approved', updated_at = datetime('now') WHERE id = ?").bind(row.id),
  ]);
  return c.json({ ok: true, approval: { approved_at: approvedAt, customer_name_typed: customerName, total_price: price.total } });
});

/** Data for the printable summary: the active approval snapshot, or the current state if not approved yet. */
publicRoutes.get('/projects/:code/summary', async (c) => {
  const row = await projectByCode(c, c.req.param('code'));
  const approval = await latestActiveApproval(c.env.DB, row.id);
  const settings = await loadSettings(c.env.DB);
  if (approval) {
    const snap = JSON.parse(approval.snapshot_json) as { price: unknown; scene: unknown; selections: unknown };
    return c.json({
      code: row.code,
      customer_name: row.customer_name,
      approved: true,
      approved_at: approval.approved_at,
      customer_name_typed: approval.customer_name_typed,
      price: snap.price,
      settings,
    });
  }
  const catalog = await loadCatalog(c.env.DB);
  const scene = parseScene(row);
  const selections = pruneSelections(scene, catalog, await loadSelections(c.env.DB, row.id));
  return c.json({
    code: row.code,
    customer_name: row.customer_name,
    approved: false,
    price: computePrice(scene, catalog, selections, settings.vat_rate),
    settings,
  });
});
