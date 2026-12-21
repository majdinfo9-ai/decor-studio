// "Realistic view": turns a snapshot of the 3D view into a photo-style interior render.
// Engine: Google Gemini image model when GEMINI_API_KEY is set, otherwise FLUX.2 on Workers AI (free allowance).
import { Hono } from 'hono';
import { z } from 'zod';
import { sceneSchema } from '../../../shared/schema';
import { effectiveSelection } from '../../../shared/selection';
import type { Catalog, Scene, Selections, Slot } from '../../../shared/types';
import { ROOM_ELEMENT_ID } from '../../../shared/types';
import type { AppEnv, Env } from '../env';
import { requireStaff } from '../lib/auth';
import { uuid } from '../lib/crypto';
import { loadCatalog, loadSelections, parseScene, type ProjectRow } from '../lib/data';
import { HttpError, parseJson } from '../lib/http';
import { projectByCode } from './public';

export const renderRoutes = new Hono<AppEnv>();

const DEFAULT_FLUX_MODEL = '@cf/black-forest-labs/flux-2-dev';
const DEFAULT_GEMINI_MODEL = 'gemini-2.5-flash-image';
const MAX_B64 = 2_500_000;

const imagesSchema = z.object({
  /** ~1024 px JPEG (Gemini) */
  large: z.string().max(MAX_B64),
  /** ~500 px JPEG (FLUX.2 requires inputs under 512×512) */
  small: z.string().max(MAX_B64),
  width: z.number().int().min(16).max(4096),
  height: z.number().int().min(16).max(4096),
  note: z.string().max(300).optional(),
});

export function renderEngine(env: Env): 'gemini' | 'flux' | null {
  if (env.GEMINI_API_KEY) return 'gemini';
  if (env.AI) return 'flux';
  return null;
}

/** Plain-language list of what everything is made of, for the image prompt. */
export function describeMaterials(scene: Scene, catalog: Catalog, selections: Selections): string[] {
  const label = (elementId: string, slot: Slot) => {
    const sel = effectiveSelection(scene, catalog, selections, elementId, slot);
    if (!sel) return null;
    const m = catalog.materials.find((x) => x.id === sel.materialId);
    const v = catalog.variants.find((x) => x.id === sel.variantId);
    if (!m || !v) return null;
    return `${m.name_en}, ${v.name_en} (${v.color_hex})`;
  };
  const lines: string[] = [];
  for (const key of ['floor', 'walls', 'ceiling'] as const) {
    const slot = scene.room.surfaces[key];
    const l = slot && label(ROOM_ELEMENT_ID, slot);
    if (l) lines.push(`${key}: ${l}`);
  }
  for (const el of scene.elements) {
    const parts = el.slots.map((s) => {
      const l = label(el.id, s);
      return l ? `${s.name_en.toLowerCase()} ${l}` : null;
    });
    const filled = parts.filter(Boolean);
    if (filled.length) lines.push(`${el.name_en}: ${filled.join('; ')}`);
  }
  return lines;
}

export function buildRenderPrompt(scene: Scene, catalog: Catalog, selections: Selections, note?: string): string {
  const room = scene.room.name_en || 'room';
  return [
    `Turn this 3D design preview of a ${room} into a photorealistic, high-end interior design photograph.`,
    'Keep EXACTLY the same camera angle, framing, room shape, wall, door and window positions, and the same furniture: same positions, sizes, proportions and number of doors and drawers. Do not add, remove or move furniture.',
    'Use these finishes (keep their colours):',
    ...describeMaterials(scene, catalog, selections).map((l) => `- ${l}`),
    'Make materials look real: visible wood grain, natural stone veining, fine paint texture, subtle reflections on stone and metal.',
    'Lighting: soft warm daylight from the windows, recessed ceiling downlights, gentle warm LED strips under wall cabinets and on shelves, realistic soft shadows.',
    'You may add a few tasteful, minimal decor items on surfaces (books, a vase, a plant) but no people, no text, no watermarks.',
    'Style: professional architectural visualisation, sharp focus, natural colours, 4k detail.',
    note ? `Extra request from the user: ${note}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function streamToB64(stream: ReadableStream<Uint8Array>): Promise<string> {
  const buf = new Uint8Array(await new Response(stream).arrayBuffer());
  let s = '';
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return btoa(s);
}

/** FLUX output size: keep the snapshot's aspect ratio, about 1 megapixel, multiples of 16. */
function outputSize(w: number, h: number) {
  const k = Math.sqrt((1024 * 1024) / (w * h));
  const r = (n: number) => Math.max(256, Math.min(1536, Math.round((n * k) / 16) * 16));
  return { width: r(w), height: r(h) };
}

async function renderFlux(env: Env, prompt: string, img: z.infer<typeof imagesSchema>): Promise<{ data: string; mime: string }> {
  const form = new FormData();
  form.append('prompt', prompt);
  form.append('input_image_0', new Blob([b64ToBytes(img.small)], { type: 'image/jpeg' }), 'view.jpg');
  const size = outputSize(img.width, img.height);
  form.append('width', String(size.width));
  form.append('height', String(size.height));
  form.append('steps', '25');
  const body = new Response(form);
  let res: unknown;
  try {
    res = await (env.AI as unknown as { run: (m: string, i: unknown) => Promise<unknown> }).run(env.FLUX_MODEL || DEFAULT_FLUX_MODEL, {
      multipart: { body: body.body, contentType: body.headers.get('content-type') },
    });
  } catch (e) {
    const msg = (e as Error).message ?? '';
    if (/daily free allocation|neurons/i.test(msg)) throw new HttpError(429, 'ai_daily_limit', msg);
    throw new HttpError(502, 'ai_unavailable', msg);
  }
  if (res instanceof ReadableStream) return { data: await streamToB64(res), mime: 'image/png' };
  const image = (res as { image?: string })?.image;
  if (!image) throw new HttpError(502, 'ai_unavailable', 'no image returned');
  return { data: image, mime: image.startsWith('/9j/') ? 'image/jpeg' : 'image/png' };
}

async function renderGemini(env: Env, prompt: string, img: z.infer<typeof imagesSchema>): Promise<{ data: string; mime: string }> {
  const model = env.GEMINI_IMAGE_MODEL || DEFAULT_GEMINI_MODEL;
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY! },
    body: JSON.stringify({
      contents: [{ role: 'user', parts: [{ inlineData: { mimeType: 'image/jpeg', data: img.large } }, { text: prompt }] }],
      generationConfig: { responseModalities: ['IMAGE'] },
    }),
  });
  if (r.status === 429) throw new HttpError(429, 'ai_busy');
  if (r.status === 401 || r.status === 403) throw new HttpError(503, 'ai_not_configured');
  if (!r.ok) throw new HttpError(502, 'ai_unavailable', (await r.text()).slice(0, 300));
  const j = (await r.json()) as { candidates?: { content?: { parts?: { inlineData?: { mimeType?: string; data?: string } }[] } }[] };
  const part = j.candidates?.[0]?.content?.parts?.find((p) => p.inlineData?.data);
  if (!part?.inlineData?.data) throw new HttpError(502, 'ai_unavailable', 'no image returned');
  return { data: part.inlineData.data, mime: part.inlineData.mimeType || 'image/png' };
}

async function checkRenderQuota(env: Env, projectId: string) {
  const limit = Number(env.AI_RENDER_HOURLY_LIMIT ?? '6');
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM ai_logs WHERE project_id = ? AND role = 'render' AND created_at > datetime('now', '-1 hour')",
  )
    .bind(projectId)
    .first<{ n: number }>();
  if ((row?.n ?? 0) >= limit) throw new HttpError(429, 'ai_rate_limited');
}

async function render(env: Env, projectId: string, scene: Scene, selections: Selections, img: z.infer<typeof imagesSchema>) {
  const engine = renderEngine(env);
  if (!engine) throw new HttpError(503, 'ai_not_configured');
  await checkRenderQuota(env, projectId);
  const catalog = await loadCatalog(env.DB);
  const prompt = buildRenderPrompt(scene, catalog, selections, img.note);
  const out = engine === 'gemini' ? await renderGemini(env, prompt, img) : await renderFlux(env, prompt, img);
  await env.DB.prepare('INSERT INTO ai_logs (id, project_id, role, prompt, tool_calls_json) VALUES (?, ?, ?, ?, ?)')
    .bind(uuid(), projectId, 'render', prompt.slice(0, 4000), JSON.stringify({ engine }))
    .run();
  return { image: `data:${out.mime};base64,${out.data}`, engine };
}

renderRoutes.get('/status', (c) => c.json({ engine: renderEngine(c.env) }));

renderRoutes.post('/designer', requireStaff, async (c) => {
  const b = await parseJson(c, imagesSchema.extend({ projectId: z.string(), scene: sceneSchema }));
  const project = await c.env.DB.prepare('SELECT id FROM projects WHERE id = ?').bind(b.projectId).first<Pick<ProjectRow, 'id'>>();
  if (!project) throw new HttpError(404, 'not_found');
  const selections = await loadSelections(c.env.DB, project.id);
  return c.json(await render(c.env, project.id, b.scene, selections, b));
});

// Works for approved designs too: rendering changes nothing.
renderRoutes.post('/customer/:code', async (c) => {
  const row = await projectByCode(c, c.req.param('code'));
  const b = await parseJson(
    c,
    imagesSchema.extend({ selections: z.record(z.string(), z.object({ materialId: z.string(), variantId: z.string() })).optional() }),
  );
  const saved = await loadSelections(c.env.DB, row.id);
  return c.json(await render(c.env, row.id, parseScene(row), { ...saved, ...(b.selections ?? {}) }, b));
});
