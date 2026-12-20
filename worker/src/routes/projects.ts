// Staff project endpoints (admin + designer).
import { Hono } from 'hono';
import { z } from 'zod';
import { generateProjectCode } from '../../../shared/code';
import { emptyScene } from '../../../shared/seed-data';
import { sceneSchema } from '../../../shared/schema';
import type { Scene } from '../../../shared/types';
import type { AppEnv } from '../env';
import { requireAdmin, requireStaff } from '../lib/auth';
import { uuid } from '../lib/crypto';
import { loadSelections, parseScene, type ProjectRow } from '../lib/data';
import { deleteFiles, putFile } from '../lib/storage';
import { HttpError, parseJson } from '../lib/http';

export const projectRoutes = new Hono<AppEnv>();
projectRoutes.use('*', requireStaff);

async function getProject(db: D1Database, id: string): Promise<ProjectRow> {
  const row = await db.prepare('SELECT * FROM projects WHERE id = ?').bind(id).first<ProjectRow>();
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

projectRoutes.get('/', async (c) => {
  const q = (c.req.query('q') ?? '').trim();
  const status = c.req.query('status');
  const sort = c.req.query('sort') === 'oldest' ? 'ASC' : 'DESC';
  const where: string[] = [];
  const binds: (string | number)[] = [];
  if (q) {
    where.push('(p.code LIKE ? OR p.customer_name LIKE ? OR p.customer_phone LIKE ?)');
    const like = `%${q}%`;
    binds.push(like.toUpperCase(), like, like);
  }
  if (status && ['draft', 'shared', 'approved'].includes(status)) {
    where.push('p.status = ?');
    binds.push(status);
  }
  const sql = `SELECT p.id, p.code, p.customer_name, p.customer_phone, p.status, p.created_at, p.updated_at, u.name AS designer_name,
      (SELECT COUNT(*) FROM approvals a WHERE a.project_id = p.id) AS approval_count
    FROM projects p LEFT JOIN users u ON u.id = p.designer_id
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY p.created_at ${sort} LIMIT 500`;
  const rows = await c.env.DB.prepare(sql).bind(...binds).all();
  return c.json({ projects: rows.results });
});

projectRoutes.post('/', async (c) => {
  const b = await parseJson(
    c,
    z.object({ customer_name: z.string().trim().max(200).default(''), customer_phone: z.string().trim().max(50).default('') }),
  );
  const id = uuid();
  let code = '';
  for (let i = 0; i < 10; i++) {
    code = generateProjectCode((n) => crypto.getRandomValues(new Uint8Array(n)));
    const exists = await c.env.DB.prepare('SELECT 1 FROM projects WHERE code = ?').bind(code).first();
    if (!exists) break;
  }
  const scene: Scene = emptyScene();
  await c.env.DB.prepare(
    'INSERT INTO projects (id, code, customer_name, customer_phone, designer_id, status, scene_json, scene_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  )
    .bind(id, code, b.customer_name, b.customer_phone, c.get('user').id, 'draft', JSON.stringify(scene), scene.version)
    .run();
  return c.json({ id, code });
});

projectRoutes.get('/:id', async (c) => {
  const row = await getProject(c.env.DB, c.req.param('id'));
  const [photos, approvals, selections] = await Promise.all([
    c.env.DB.prepare('SELECT id, r2_key, caption, created_at FROM project_photos WHERE project_id = ? ORDER BY created_at').bind(row.id).all(),
    c.env.DB.prepare(
      'SELECT id, total_price, customer_name_typed, approved_at, reopened_at FROM approvals WHERE project_id = ? ORDER BY approved_at DESC',
    )
      .bind(row.id)
      .all(),
    loadSelections(c.env.DB, row.id),
  ]);
  return c.json({
    project: {
      id: row.id,
      code: row.code,
      customer_name: row.customer_name,
      customer_phone: row.customer_phone,
      status: row.status,
      revision: row.revision,
      created_at: row.created_at,
      updated_at: row.updated_at,
      scene: parseScene(row),
    },
    photos: photos.results,
    approvals: approvals.results,
    selections,
  });
});

projectRoutes.put('/:id/scene', async (c) => {
  const b = await parseJson(c, z.object({ scene: sceneSchema, revision: z.number().int().optional() }));
  const row = await getProject(c.env.DB, c.req.param('id'));
  if (row.status === 'approved') throw new HttpError(409, 'project_approved');
  const res = await c.env.DB.prepare(
    "UPDATE projects SET scene_json = ?, scene_version = ?, revision = revision + 1, updated_at = datetime('now') WHERE id = ? AND status != 'approved' RETURNING revision",
  )
    .bind(JSON.stringify(b.scene), b.scene.version, row.id)
    .first<{ revision: number }>();
  return c.json({ ok: true, revision: res?.revision ?? row.revision + 1 });
});

projectRoutes.patch('/:id', async (c) => {
  const b = await parseJson(
    c,
    z.object({ customer_name: z.string().trim().max(200).optional(), customer_phone: z.string().trim().max(50).optional() }),
  );
  const row = await getProject(c.env.DB, c.req.param('id'));
  await c.env.DB.prepare("UPDATE projects SET customer_name = ?, customer_phone = ?, updated_at = datetime('now') WHERE id = ?")
    .bind(b.customer_name ?? row.customer_name, b.customer_phone ?? row.customer_phone, row.id)
    .run();
  return c.json({ ok: true });
});

projectRoutes.post('/:id/share', async (c) => {
  const row = await getProject(c.env.DB, c.req.param('id'));
  if (row.status === 'draft')
    await c.env.DB.prepare("UPDATE projects SET status = 'shared', updated_at = datetime('now') WHERE id = ?").bind(row.id).run();
  return c.json({ ok: true, code: row.code, status: row.status === 'draft' ? 'shared' : row.status });
});

projectRoutes.post('/:id/reopen', requireAdmin, async (c) => {
  const row = await getProject(c.env.DB, c.req.param('id'));
  if (row.status !== 'approved') throw new HttpError(400, 'not_approved');
  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE approvals SET reopened_at = datetime('now'), reopened_by = ? WHERE project_id = ? AND reopened_at IS NULL",
    ).bind(c.get('user').id, row.id),
    c.env.DB.prepare("UPDATE projects SET status = 'shared', updated_at = datetime('now') WHERE id = ?").bind(row.id),
  ]);
  return c.json({ ok: true });
});

projectRoutes.get('/:id/approvals/:approvalId', async (c) => {
  const a = await c.env.DB.prepare('SELECT * FROM approvals WHERE id = ? AND project_id = ?')
    .bind(c.req.param('approvalId'), c.req.param('id'))
    .first<{ snapshot_json: string }>();
  if (!a) throw new HttpError(404, 'not_found');
  return c.json({ approval: { ...a, snapshot: JSON.parse(a.snapshot_json), snapshot_json: undefined } });
});

projectRoutes.delete('/:id', requireAdmin, async (c) => {
  const row = await getProject(c.env.DB, c.req.param('id'));
  const photos = await c.env.DB.prepare('SELECT r2_key FROM project_photos WHERE project_id = ?').bind(row.id).all<{ r2_key: string }>();
  if (photos.results.length) await deleteFiles(c.env, photos.results.map((p) => p.r2_key));
  await c.env.DB.batch([
    c.env.DB.prepare('DELETE FROM project_selections WHERE project_id = ?').bind(row.id),
    c.env.DB.prepare('DELETE FROM project_photos WHERE project_id = ?').bind(row.id),
    c.env.DB.prepare('DELETE FROM approvals WHERE project_id = ?').bind(row.id),
    c.env.DB.prepare('DELETE FROM projects WHERE id = ?').bind(row.id),
  ]);
  return c.json({ ok: true });
});

// ---- photos
projectRoutes.post('/:id/photos', async (c) => {
  const row = await getProject(c.env.DB, c.req.param('id'));
  const form = await c.req.formData();
  const file = form.get('file');
  const caption = String(form.get('caption') ?? '').slice(0, 200);
  if (!(file instanceof File)) throw new HttpError(400, 'file_required');
  if (!file.type.startsWith('image/')) throw new HttpError(400, 'image_required');
  if (file.size > 8 * 1024 * 1024) throw new HttpError(413, 'file_too_large');
  const ext = file.type === 'image/webp' ? 'webp' : file.type === 'image/png' ? 'png' : 'jpg';
  const key = `photos/${row.id}/${uuid()}.${ext}`;
  await putFile(c.env, key, await file.arrayBuffer(), file.type);
  const id = uuid();
  await c.env.DB.prepare('INSERT INTO project_photos (id, project_id, r2_key, caption) VALUES (?, ?, ?, ?)').bind(id, row.id, key, caption).run();
  return c.json({ id, r2_key: key, caption });
});

projectRoutes.delete('/:id/photos/:photoId', async (c) => {
  const p = await c.env.DB.prepare('SELECT r2_key FROM project_photos WHERE id = ? AND project_id = ?')
    .bind(c.req.param('photoId'), c.req.param('id'))
    .first<{ r2_key: string }>();
  if (!p) throw new HttpError(404, 'not_found');
  await deleteFiles(c.env, [p.r2_key]);
  await c.env.DB.prepare('DELETE FROM project_photos WHERE id = ?').bind(c.req.param('photoId')).run();
  return c.json({ ok: true });
});
