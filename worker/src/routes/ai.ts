// AI assistant: Claude controls the app through tools. The Worker runs the tool loop,
// validates and applies every action to a scene copy (so later calls see new ids), and
// returns the validated actions for the client to apply through the same scene ops.
import Anthropic from '@anthropic-ai/sdk';
import { DEFAULT_WORKERS_AI_MODEL, runWorkersAi, type ChatMsg } from '../lib/workersAi';
import { Hono } from 'hono';
import { z } from 'zod';
import { getWalls, polygonArea } from '../../../shared/geometry';
import { elementSlotArea, roomSurfaceArea } from '../../../shared/geometry';
import { sceneSchema } from '../../../shared/schema';
import { applyAction, describeActions, parseAction, withIds, type SceneAction } from '../../../shared/sceneOps';
import { allowedMaterialsFor, allowedVariantsFor, effectiveSelection, findSlot, validateSelection } from '../../../shared/selection';
import type { Catalog, Scene, Selections, Slot } from '../../../shared/types';
import { ROOM_ELEMENT_ID, selectionKey } from '../../../shared/types';
import type { AppEnv, Env } from '../env';
import { requireStaff } from '../lib/auth';
import { uuid } from '../lib/crypto';
import { loadCatalog, loadSelections, parseScene, type ProjectRow } from '../lib/data';
import { HttpError, parseJson } from '../lib/http';
import { projectByCode } from './public';

type Tool = Anthropic.Beta.Messages.BetaTool;
type MessageParam = Anthropic.Beta.Messages.BetaMessageParam;
type ContentBlockParam = Anthropic.Beta.Messages.BetaContentBlockParam;

export const aiRoutes = new Hono<AppEnv>();

const MAX_TURNS = 6;

const chatMessage = z.object({ role: z.enum(['user', 'assistant']), content: z.string().max(4000) });
const imageInput = z.object({ media_type: z.enum(['image/jpeg', 'image/png', 'image/webp']), data: z.string().max(3_000_000) });

const elementTypes = ['cabinet_base', 'cabinet_wall', 'tall_unit', 'wall_panel', 'shelf', 'door', 'table'];
const vec3 = { type: 'array', items: { type: 'number' }, minItems: 3, maxItems: 3 } as const;

const DESIGNER_TOOLS: Tool[] = [
  {
    name: 'set_room_rectangle',
    description: 'Replace the room with a rectangle. Removes existing doors/windows.',
    input_schema: {
      type: 'object',
      properties: { length: { type: 'number', description: 'meters along x' }, width: { type: 'number', description: 'meters along z' }, height: { type: 'number' } },
      required: ['length', 'width', 'height'],
    },
  },
  {
    name: 'set_room_polygon',
    description: 'Replace the floor outline with a polygon of [x, z] points in meters (clockwise seen from above). Wall i runs from point i to point i+1.',
    input_schema: {
      type: 'object',
      properties: {
        points: { type: 'array', items: { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2 } },
        height: { type: 'number' },
      },
      required: ['points'],
    },
  },
  {
    name: 'add_opening',
    description: 'Add a door or window to a wall. offset = meters from the wall start point to the near edge of the opening.',
    input_schema: {
      type: 'object',
      properties: {
        wallIndex: { type: 'integer' },
        type: { type: 'string', enum: ['door', 'window'] },
        offset: { type: 'number' },
        width: { type: 'number' },
        height: { type: 'number' },
        sillHeight: { type: 'number', description: '0 for doors' },
      },
      required: ['wallIndex', 'type', 'offset', 'width', 'height', 'sillHeight'],
    },
  },
  {
    name: 'remove_opening',
    description: 'Remove a door or window by id.',
    input_schema: { type: 'object', properties: { openingId: { type: 'string' } }, required: ['openingId'] },
  },
  {
    name: 'add_element',
    description:
      'Add a parametric element. position = [x, y, z] of the footprint center at the element base (y = elevation; wall cabinets usually 1.45). Returns the new element id.',
    input_schema: {
      type: 'object',
      properties: {
        type: { type: 'string', enum: elementTypes },
        params: {
          type: 'object',
          description: 'width/height/depth in meters, plus doors (cabinets), slats (wall_panel), count/spacing (shelf)',
          additionalProperties: { type: 'number' },
        },
        position: vec3,
        rotationY: { type: 'number', description: 'degrees; use the wall\'s facing angle to put the element against that wall' },
        name_en: { type: 'string' },
        name_ar: { type: 'string' },
      },
      required: ['type', 'position'],
    },
  },
  {
    name: 'update_element',
    description: 'Move, rotate, resize or rename an element. Only given fields change; params are merged.',
    input_schema: {
      type: 'object',
      properties: {
        elementId: { type: 'string' },
        changes: {
          type: 'object',
          properties: {
            position: vec3,
            rotationY: { type: 'number' },
            params: { type: 'object', additionalProperties: { type: 'number' } },
            name_en: { type: 'string' },
            name_ar: { type: 'string' },
          },
        },
      },
      required: ['elementId', 'changes'],
    },
  },
  {
    name: 'remove_element',
    description: 'Delete an element.',
    input_schema: { type: 'object', properties: { elementId: { type: 'string' } }, required: ['elementId'] },
  },
  {
    name: 'set_slot_material',
    description:
      'Set the designer default material + color of a slot (also adds it to the allowed options). Use elementId "room" with slotId floor/walls/ceiling for room surfaces. variantId must belong to materialId.',
    input_schema: {
      type: 'object',
      properties: { elementId: { type: 'string' }, slotId: { type: 'string' }, materialId: { type: 'string' }, variantId: { type: 'string' } },
      required: ['elementId', 'slotId', 'materialId', 'variantId'],
    },
  },
  {
    name: 'set_allowed_options',
    description:
      'Set which materials (and optionally which colors) the customer may choose for a slot. allowedVariantIds null = all colors of the allowed materials.',
    input_schema: {
      type: 'object',
      properties: {
        elementId: { type: 'string' },
        slotId: { type: 'string' },
        allowedMaterialIds: { type: 'array', items: { type: 'string' } },
        allowedVariantIds: { type: ['array', 'null'], items: { type: 'string' } },
        customerEditable: { type: 'boolean' },
      },
      required: ['elementId', 'slotId', 'allowedMaterialIds'],
    },
  },
  {
    name: 'list_materials',
    description: 'Search the material catalog (materials and their colors with prices in SAR/m²).',
    input_schema: {
      type: 'object',
      properties: { filter: { type: 'string', description: 'free text matched against names/categories, empty for all' } },
    },
  },
];

const CUSTOMER_TOOLS: Tool[] = [
  {
    name: 'set_customer_selection',
    description: 'Change the material and color of a slot for the customer. Only options listed as allowed for that slot are accepted.',
    input_schema: {
      type: 'object',
      properties: { elementId: { type: 'string' }, slotId: { type: 'string' }, materialId: { type: 'string' }, variantId: { type: 'string' } },
      required: ['elementId', 'slotId', 'materialId', 'variantId'],
    },
  },
  {
    name: 'set_selection_everywhere',
    description:
      'Change one kind of part (slotId, e.g. "front", "top", "handles", "body") to the same material and color on EVERY element that has it and allows that option. Use this whenever the customer talks about a kind of part in general ("the fronts", "the countertops", "all handles"). Returns which elements changed and which do not allow it.',
    input_schema: {
      type: 'object',
      properties: { slotId: { type: 'string' }, materialId: { type: 'string' }, variantId: { type: 'string' } },
      required: ['slotId', 'materialId', 'variantId'],
    },
  },
  {
    name: 'explain_options',
    description: 'Get the allowed materials and colors (with prices) for every editable slot of an element. Use elementId "room" for floor/walls.',
    input_schema: { type: 'object', properties: { elementId: { type: 'string' } }, required: ['elementId'] },
  },
];

function catalogSummary(catalog: Catalog, filter = '') {
  const f = filter.trim().toLowerCase();
  return catalog.materials
    .filter((m) => m.active)
    .map((m) => {
      const cat = catalog.categories.find((c) => c.id === m.category_id);
      return {
        id: m.id,
        name_en: m.name_en,
        name_ar: m.name_ar,
        category: cat?.name_en,
        price_per_m2: m.base_price_per_m2,
        colors: catalog.variants
          .filter((v) => v.material_id === m.id && v.active)
          .map((v) => ({ id: v.id, name_en: v.name_en, name_ar: v.name_ar, hex: v.color_hex, extra_per_m2: v.price_modifier_per_m2 })),
      };
    })
    .filter((m) => !f || JSON.stringify(m).toLowerCase().includes(f));
}

function slotSummary(slot: Slot) {
  return {
    id: slot.id,
    name: slot.name_en,
    default: slot.default ? `${slot.default.materialId}/${slot.default.variantId}` : null,
    allowedMaterialIds: slot.allowedMaterialIds,
    allowedVariantIds: slot.allowedVariantIds,
    customerEditable: slot.customerEditable,
  };
}

function designerSceneSummary(scene: Scene) {
  const walls = getWalls(scene.room.floor).map((w) => ({
    index: w.index,
    start: w.start,
    end: w.end,
    length: +w.length.toFixed(3),
    inwardNormal: w.inward.map((x) => +x.toFixed(3)),
    facingRotationY: Math.round((Math.atan2(w.inward[0], w.inward[1]) * 180) / Math.PI),
  }));
  return {
    room: {
      floor: scene.room.floor,
      floorArea: +polygonArea(scene.room.floor).toFixed(2),
      wallHeight: scene.room.wallHeight,
      walls,
      openings: scene.room.openings,
      surfaces: Object.fromEntries(Object.entries(scene.room.surfaces).map(([k, s]) => [k, s ? slotSummary(s) : null])),
    },
    elements: scene.elements.map((e) => ({
      id: e.id,
      type: e.type,
      name: e.name_en,
      position: e.position,
      rotationY: e.rotationY,
      params: e.params,
      slots: e.slots.map(slotSummary),
    })),
  };
}

const DESIGNER_SYSTEM = `You are the design assistant inside a 3D room design tool used by interior decor and joinery designers.
You change the scene ONLY by calling the provided tools. Make all the tool calls needed, then reply with one or two short sentences summarizing what you did.
Always reply in the same language the designer wrote in (Arabic or English).

Coordinate system: meters. The floor is the x/z plane, y is up. Wall i runs from floor[i] to floor[i+1].
Element position = [x, y, z] is the center of the element's footprint at its base; y is the elevation (0 for floor units, ~1.45 for wall cabinets, so the top is at ~2.15).
An element's front faces local +z; rotationY (degrees) rotates it. To put an element against wall i, use that wall's facingRotationY and place the center at (point on wall) + inwardNormal × (depth / 2).
Typical sizes: base cabinet 0.6 deep × 0.9 high; wall cabinet 0.35 deep × 0.7 high; tall unit 0.6 deep × 2.2 high; doors/windows are openings in walls (add_opening), while the "door" element is a joinery door product.
Use only material and color ids from the catalog. A color (variant) must belong to its material. When asked to "let the customer choose", use set_allowed_options; when asked to "make X walnut", use set_slot_material.
Slot ids by element type: cabinet_base: body, front, top, handles; cabinet_wall and tall_unit: body, front, handles; wall_panel: panel; shelf: shelf; door: leaf, frame, handle; table: top, legs. Room surfaces: elementId "room", slotId floor/walls/ceiling.
If something is ambiguous, make a sensible choice and say what you assumed. Do not invent element ids: use the ids from the scene or returned by add_element.`;

const PHOTO_ADDENDUM = `
The designer attached photos of the real room. Suggest the room shape and where the doors and windows are, using set_room_rectangle or set_room_polygon and add_opening.
Measured dimensions given by the designer are the source of truth; use the photos only to infer the shape and opening positions. Say clearly that this is a draft suggestion to verify on site.`;

const CUSTOMER_SYSTEM = `You are a friendly assistant helping a customer choose materials and colors for their custom furniture and room design.
You can only change selections with set_customer_selection or set_selection_everywhere, and only to options listed as allowed for that slot. Never suggest or set anything outside the allowed options; if the customer asks for something not offered, say so politely and suggest the closest allowed options, but do not apply a substitute until the customer agrees.
When the customer refers to a kind of part in general (for example "the fronts", "the countertop", "all handles"), use set_selection_everywhere. Use set_customer_selection only when they point at one specific item.
Use explain_options when you need details. Prices are in SAR per m² and exclude VAT.
Reply briefly and warmly in the customer's language (Arabic or English). Refer to parts, materials and colors by their names, never by ids. Act with tools directly instead of describing what you are going to do.`;

function customerSceneSummary(scene: Scene, catalog: Catalog, selections: Selections) {
  const describe = (elementId: string, name: string, slots: Slot[]) => ({
    elementId,
    name,
    slots: slots
      .filter((s) => s.customerEditable)
      .map((s) => {
        const cur = effectiveSelection(scene, catalog, selections, elementId, s);
        return {
          slotId: s.id,
          name: s.name_en,
          current: cur ? `${cur.materialId}/${cur.variantId}` : null,
          allowed: allowedMaterialsFor(s, catalog).map((m) => ({
            materialId: m.id,
            name: `${m.name_en} / ${m.name_ar}`,
            colors: allowedVariantsFor(s, m.id, catalog).map((v) => ({
              variantId: v.id,
              name: `${v.name_en} / ${v.name_ar}`,
              hex: v.color_hex,
              price_per_m2: m.base_price_per_m2 + v.price_modifier_per_m2,
            })),
          })),
        };
      })
      .filter((s) => s.allowed.length > 0),
  });
  const surfaces = Object.values(scene.room.surfaces).filter((s): s is Slot => !!s);
  return [
    describe(ROOM_ELEMENT_ID, 'Room surfaces', surfaces),
    ...scene.elements.map((e) => describe(e.id, `${e.name_en} / ${e.name_ar}`, e.slots)),
  ].filter((e) => e.slots.length > 0);
}

async function checkAiQuota(env: Env, projectId: string, role: 'designer' | 'customer') {
  const limit = Number(role === 'designer' ? (env.AI_HOURLY_LIMIT_DESIGNER ?? '60') : (env.AI_HOURLY_LIMIT_CUSTOMER ?? '20'));
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM ai_logs WHERE project_id = ? AND role = ? AND created_at > datetime('now', '-1 hour')",
  )
    .bind(projectId, role)
    .first<{ n: number }>();
  if ((row?.n ?? 0) >= limit) throw new HttpError(429, 'ai_rate_limited');
}

/** Claude when a key is set; otherwise the free Workers AI binding; otherwise none. */
function provider(env: Env): 'claude' | 'workers-ai' | null {
  if (env.ANTHROPIC_API_KEY) return 'claude';
  if (env.AI) return 'workers-ai';
  return null;
}

function requireAi(env: Env) {
  if (!provider(env)) throw new HttpError(503, 'ai_not_configured');
}

function client(env: Env): Anthropic {
  if (!env.ANTHROPIC_API_KEY) throw new HttpError(503, 'ai_not_configured');
  return new Anthropic({ apiKey: env.ANTHROPIC_API_KEY, maxRetries: 1 });
}

function toChatMsgs(messages: MessageParam[]): ChatMsg[] {
  return messages.map((m) => ({
    role: m.role,
    content:
      typeof m.content === 'string' || !m.content
        ? (m.content ?? '')
        : m.content
            .map((b) => (b.type === 'text' ? b.text : ''))
            .filter(Boolean)
            .join('\n'),
  }));
}

interface LoopResult {
  text: string;
  calls: { name: string; input: unknown; result: string; ok: boolean }[];
}

/** Runs the Claude tool loop. `execute` handles each tool call and returns the tool_result text. */
async function runLoop(
  env: Env,
  system: string,
  tools: Tool[],
  messages: MessageParam[],
  execute: (name: string, input: unknown) => { ok: boolean; result: string },
): Promise<LoopResult> {
  if (provider(env) === 'workers-ai') {
    return runWorkersAi(env.AI!, env.WORKERS_AI_MODEL || DEFAULT_WORKERS_AI_MODEL, system, tools, toChatMsgs(messages), execute, MAX_TURNS);
  }
  const anthropic = client(env);
  const calls: LoopResult['calls'] = [];
  let text = '';
  for (let turn = 0; turn < MAX_TURNS; turn++) {
    let res: Anthropic.Beta.Messages.BetaMessage;
    try {
      res = await anthropic.beta.messages.create({
        model: env.AI_MODEL || 'claude-sonnet-5-5',
        max_tokens: 8000,
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        output_config: { effort: 'medium' },
        system,
        tools,
        messages,
      });
    } catch (err) {
      if (err instanceof Anthropic.AuthenticationError) throw new HttpError(503, 'ai_not_configured');
      if (err instanceof Anthropic.RateLimitError) throw new HttpError(429, 'ai_busy');
      if (err instanceof Anthropic.APIError) throw new HttpError(502, 'ai_unavailable', err.message);
      throw new HttpError(502, 'ai_unavailable');
    }
    if (res.stop_reason === 'refusal') {
      text = text || 'Sorry, I can’t help with that request.';
      break;
    }
    const toolUses = res.content.filter((b): b is Anthropic.Beta.Messages.BetaToolUseBlock => b.type === 'tool_use');
    const turnText = res.content
      .filter((b): b is Anthropic.Beta.Messages.BetaTextBlock => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
    if (turnText) text = turnText;
    if (res.stop_reason !== 'tool_use' || toolUses.length === 0) break;
    messages.push({ role: 'assistant', content: res.content as ContentBlockParam[] });
    const results: ContentBlockParam[] = toolUses.map((tu) => {
      const r = execute(tu.name, tu.input);
      calls.push({ name: tu.name, input: tu.input, result: r.result, ok: r.ok });
      return { type: 'tool_result', tool_use_id: tu.id, content: r.result, is_error: !r.ok };
    });
    messages.push({ role: 'user', content: results });
  }
  return { text, calls };
}

async function logAi(env: Env, projectId: string, role: string, prompt: string, calls: unknown) {
  await env.DB.prepare('INSERT INTO ai_logs (id, project_id, role, prompt, tool_calls_json) VALUES (?, ?, ?, ?, ?)')
    .bind(uuid(), projectId, role, prompt.slice(0, 4000), JSON.stringify(calls).slice(0, 100_000))
    .run();
}

function toApiMessages(history: z.infer<typeof chatMessage>[], contextText: string, images: z.infer<typeof imageInput>[] = []): MessageParam[] {
  const msgs: MessageParam[] = history.slice(0, -1).map((m) => ({ role: m.role, content: m.content }));
  // Collapse to alternating roles (API requires the first message to be from the user).
  while (msgs.length && msgs[0]!.role !== 'user') msgs.shift();
  const last = history[history.length - 1];
  const content: ContentBlockParam[] = [
    ...images.map((img): ContentBlockParam => ({ type: 'image', source: { type: 'base64', media_type: img.media_type, data: img.data } })),
    { type: 'text', text: `${contextText}\n\n${last?.content ?? ''}` },
  ];
  if (msgs.length && msgs[msgs.length - 1]!.role === 'user') msgs.push({ role: 'assistant', content: '…' });
  msgs.push({ role: 'user', content });
  return msgs;
}

aiRoutes.get('/status', (c) => {
  const p = provider(c.env);
  // Photo assist needs a vision model: only the Claude path sends images.
  return c.json({ configured: !!p, provider: p, photos: p === 'claude' });
});

aiRoutes.post('/designer', requireStaff, async (c) => {
  const b = await parseJson(
    c,
    z.object({
      projectId: z.string(),
      messages: z.array(chatMessage).min(1).max(30),
      scene: sceneSchema,
      images: z.array(imageInput).max(4).optional(),
      lang: z.enum(['en', 'ar']).default('en'),
    }),
  );
  if (b.messages[b.messages.length - 1]!.role !== 'user') throw new HttpError(400, 'last_message_must_be_user');
  const project = await c.env.DB.prepare('SELECT * FROM projects WHERE id = ?').bind(b.projectId).first<ProjectRow>();
  if (!project) throw new HttpError(404, 'not_found');
  if (project.status === 'approved') throw new HttpError(409, 'project_approved');
  requireAi(c.env);
  if (b.images?.length && provider(c.env) !== 'claude') throw new HttpError(400, 'ai_photos_unsupported');
  await checkAiQuota(c.env, project.id, 'designer');
  const catalog = await loadCatalog(c.env.DB);

  let scene: Scene = b.scene;
  const actions: SceneAction[] = [];
  const context = `Current scene (JSON):\n${JSON.stringify(designerSceneSummary(scene))}\n\nMaterial catalog (JSON):\n${JSON.stringify(catalogSummary(catalog))}\n\nWrite your reply in ${b.lang === 'ar' ? 'Arabic (العربية)' : 'English'}.\n\nDesigner request:`;
  const system = DESIGNER_SYSTEM + (b.images?.length ? PHOTO_ADDENDUM : '');
  const { text, calls } = await runLoop(c.env, system, DESIGNER_TOOLS, toApiMessages(b.messages, context, b.images), (name, input) => {
    if (name === 'list_materials') {
      const f = (input as { filter?: unknown })?.filter;
      return { ok: true, result: JSON.stringify(catalogSummary(catalog, typeof f === 'string' ? f : '')) };
    }
    const parsed = parseAction(name, input);
    if ('error' in parsed) return { ok: false, result: `Invalid input: ${parsed.error}` };
    const action = withIds(parsed);
    try {
      scene = applyAction(scene, action, catalog);
    } catch (e) {
      return { ok: false, result: `Error: ${(e as Error).message}` };
    }
    actions.push(action);
    if (action.type === 'add_element') return { ok: true, result: `ok, element id = ${action.input.id}` };
    if (action.type === 'add_opening') return { ok: true, result: `ok, opening id = ${action.input.id}` };
    return { ok: true, result: 'ok' };
  });
  await logAi(c.env, project.id, 'designer', b.messages[b.messages.length - 1]!.content + (b.images?.length ? ` [+${b.images.length} photos]` : ''), calls);
  return c.json({ text, actions, chips: describeActions(b.scene, actions, catalog, b.lang) });
});

aiRoutes.post('/customer/:code', async (c) => {
  const row = await projectByCode(c, c.req.param('code'));
  if (row.status === 'approved') throw new HttpError(409, 'project_approved');
  const b = await parseJson(
    c,
    z.object({ messages: z.array(chatMessage).min(1).max(30), selections: z.record(z.string(), z.object({ materialId: z.string(), variantId: z.string() })).optional(), lang: z.enum(['en', 'ar']).default('en') }),
  );
  if (b.messages[b.messages.length - 1]!.role !== 'user') throw new HttpError(400, 'last_message_must_be_user');
  requireAi(c.env);
  await checkAiQuota(c.env, row.id, 'customer');
  const [catalog, saved] = await Promise.all([loadCatalog(c.env.DB), loadSelections(c.env.DB, row.id)]);
  const scene = parseScene(row);
  const selections: Selections = { ...saved, ...(b.selections ?? {}) };
  const changes: { elementId: string; slotId: string; materialId: string; variantId: string }[] = [];
  const context = `Design options (JSON):\n${JSON.stringify(customerSceneSummary(scene, catalog, selections))}\n\nWrite your reply in ${b.lang === 'ar' ? 'Arabic (العربية)' : 'English'}. If the message names a kind of part in general (fronts, countertop, handles, body…), use set_selection_everywhere.\n\nCustomer message:`;
  const { text, calls } = await runLoop(c.env, CUSTOMER_SYSTEM, CUSTOMER_TOOLS, toApiMessages(b.messages, context), (name, input) => {
    if (name === 'explain_options') {
      const elementId = String((input as { elementId?: unknown })?.elementId ?? '');
      const info = customerSceneSummary(scene, catalog, selections).find((e) => e.elementId === elementId);
      return info ? { ok: true, result: JSON.stringify(info) } : { ok: false, result: 'Unknown element or nothing editable.' };
    }
    if (name === 'set_selection_everywhere') {
      const p = z.object({ slotId: z.string(), materialId: z.string(), variantId: z.string() }).safeParse(input);
      if (!p.success) return { ok: false, result: 'Invalid input.' };
      const targets = [
        ...(['floor', 'walls', 'ceiling'] as const).filter((k) => scene.room.surfaces[k]?.id === p.data.slotId).map(() => ROOM_ELEMENT_ID),
        ...scene.elements.filter((e) => e.slots.some((sl) => sl.id === p.data.slotId)).map((e) => e.id),
      ];
      const changed: string[] = [];
      const skipped: string[] = [];
      for (const elementId of targets) {
        const sel = { elementId, slotId: p.data.slotId, materialId: p.data.materialId, variantId: p.data.variantId };
        // Same server-side guard as a single selection.
        if (validateSelection(scene, catalog, elementId, p.data.slotId, sel).ok) {
          selections[selectionKey(elementId, p.data.slotId)] = { materialId: sel.materialId, variantId: sel.variantId };
          changes.push(sel);
          changed.push(elementId);
        } else skipped.push(elementId);
      }
      if (!changed.length) return { ok: false, result: 'No element allows that option for this part. Choose one of the allowed options.' };
      return { ok: true, result: `changed on: ${changed.join(', ')}${skipped.length ? `; not allowed on: ${skipped.join(', ')}` : ''}` };
    }
    if (name === 'set_customer_selection') {
      const p = z.object({ elementId: z.string(), slotId: z.string(), materialId: z.string(), variantId: z.string() }).safeParse(input);
      if (!p.success) return { ok: false, result: 'Invalid input.' };
      // Server-side guard: the AI can never set an option the designer did not allow.
      const check = validateSelection(scene, catalog, p.data.elementId, p.data.slotId, p.data);
      if (!check.ok) return { ok: false, result: `Not allowed: ${check.reason}. Choose one of the allowed options.` };
      selections[selectionKey(p.data.elementId, p.data.slotId)] = { materialId: p.data.materialId, variantId: p.data.variantId };
      changes.push(p.data);
      return { ok: true, result: 'ok' };
    }
    return { ok: false, result: 'Unknown tool.' };
  });
  await logAi(c.env, row.id, 'customer', b.messages[b.messages.length - 1]!.content, calls);
  const chips = describeActions(
    scene,
    changes.map((ch) => ({ type: 'set_slot_material', input: ch })),
    catalog,
    b.lang,
  );
  return c.json({ text, selections: changes, chips });
});

// re-export helpers used in tests / other modules
export { findSlot, elementSlotArea, roomSurfaceArea };
