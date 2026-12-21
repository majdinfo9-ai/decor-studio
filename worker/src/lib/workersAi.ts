// Free fallback: Cloudflare Workers AI (the `AI` binding), used when no ANTHROPIC_API_KEY is set.
// Same tools and the same server-side validation as the Claude path; only the model call differs.
// Messages are sent as plain role/content text (tool results go back as a user message), which
// every Workers AI chat model accepts.
import { HttpError } from './http';

export const DEFAULT_WORKERS_AI_MODEL = '@cf/openai/gpt-oss-120b';

export interface ToolDef {
  name: string;
  description?: string;
  input_schema: unknown;
}

export interface ChatMsg {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ToolCall {
  name: string;
  input: unknown;
}

interface RawToolCall {
  name?: string;
  arguments?: unknown;
  function?: { name?: string; arguments?: unknown };
}

/** Accepts both the classic Workers AI shape ({response, tool_calls}) and the OpenAI-compatible one ({choices}). */
export function parseWorkersAiResponse(raw: unknown): { text: string; toolCalls: ToolCall[] } {
  const r = (raw ?? {}) as {
    response?: unknown;
    tool_calls?: RawToolCall[];
    choices?: { message?: { content?: unknown; tool_calls?: RawToolCall[] } }[];
  };
  const msg = r.choices?.[0]?.message;
  const textRaw = msg ? msg.content : r.response;
  const rawCalls = (msg ? msg.tool_calls : r.tool_calls) ?? [];
  const toolCalls: ToolCall[] = [];
  for (const c of rawCalls) {
    const name = c.function?.name ?? c.name;
    let args = c.function?.arguments ?? c.arguments ?? {};
    if (typeof args === 'string') {
      try {
        args = JSON.parse(args);
      } catch {
        args = {};
      }
    }
    if (name) toolCalls.push({ name, input: args });
  }
  let text = typeof textRaw === 'string' ? textRaw.trim() : textRaw == null ? '' : JSON.stringify(textRaw);
  // Some models print the tool call as JSON text instead of using tool_calls.
  if (!toolCalls.length && text.startsWith('{') && text.includes('"name"')) {
    try {
      const j = JSON.parse(text) as { name?: string; parameters?: unknown; arguments?: unknown };
      if (j.name) {
        toolCalls.push({ name: j.name, input: j.parameters ?? j.arguments ?? {} });
        text = '';
      }
    } catch {
      /* plain text */
    }
  }
  return { text, toolCalls };
}

export async function runWorkersAi(
  ai: Ai,
  model: string,
  system: string,
  tools: ToolDef[],
  messages: ChatMsg[],
  execute: (name: string, input: unknown) => { ok: boolean; result: string },
  maxTurns: number,
): Promise<{ text: string; calls: { name: string; input: unknown; result: string; ok: boolean }[] }> {
  const fnTools = tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description ?? '', parameters: t.input_schema } }));
  const convo: ChatMsg[] = [{ role: 'system', content: system }, ...messages];
  const calls: { name: string; input: unknown; result: string; ok: boolean }[] = [];
  let text = '';
  for (let turn = 0; turn < maxTurns; turn++) {
    let raw: unknown;
    try {
      // Model ids are configurable, so the typed overloads don't apply here.
      raw = await (ai as unknown as { run: (m: string, i: unknown) => Promise<unknown> }).run(model, { messages: convo, tools: fnTools, max_tokens: 1200 });
    } catch (e) {
      const msg = (e as Error).message ?? '';
      if (/daily free allocation|neurons/i.test(msg)) throw new HttpError(429, 'ai_daily_limit', msg);
      if (/quota|limit|429/i.test(msg)) throw new HttpError(429, 'ai_busy', msg);
      throw new HttpError(502, 'ai_unavailable', msg);
    }
    const { text: t, toolCalls } = parseWorkersAiResponse(raw);
    if (t) text = t;
    if (!toolCalls.length) break;
    const lines = toolCalls.map((tc) => {
      const r = execute(tc.name, tc.input);
      calls.push({ name: tc.name, input: tc.input, result: r.result, ok: r.ok });
      return `${tc.name}(${JSON.stringify(tc.input)}) -> ${r.ok ? '' : 'ERROR: '}${r.result}`;
    });
    convo.push({ role: 'assistant', content: '(using tools)' });
    convo.push({
      role: 'user',
      content: `Tool results:\n${lines.join('\n')}\n\nFix any errors with another tool call if needed; otherwise reply to me with a short summary of what you did (no more tool calls).`,
    });
  }
  return { text: cleanReply(text), calls };
}

/** Removes tool-call echoes (tool names, raw JSON) that small models sometimes put in their reply. */
export function cleanReply(text: string): string {
  const out = text
    .replace(/\\n/g, '\n')
    .split('\n')
    .filter((l) => {
      const t = l.trim();
      if (/^(calling tools|tool results|\(using tools\))/i.test(t)) return false;
      if (/^[a-z_]+\s*[({]/.test(t)) return false; // set_customer_selection {...}
      if (/^[{[]/.test(t) && /"(elementId|slotId|materialId|variantId)"/.test(t)) return false;
      return true;
    })
    .join('\n')
    .trim();
  return out;
}
