import { Hono } from 'hono';
import type { AppEnv } from '../env';
import { requireStaff } from '../lib/auth';
import { uuid } from '../lib/crypto';
import { HttpError } from '../lib/http';
import { getFile, putFile } from '../lib/storage';

export const fileRoutes = new Hono<AppEnv>();

const KINDS: Record<string, { types: RegExp; max: number }> = {
  texture: { types: /^image\/(webp|png|jpeg)$/, max: 6 * 1024 * 1024 },
  logo: { types: /^image\/(webp|png|jpeg|svg\+xml)$/, max: 2 * 1024 * 1024 },
  model: { types: /^(model\/gltf-binary|application\/octet-stream|)$/, max: 25 * 1024 * 1024 },
};

fileRoutes.post('/', requireStaff, async (c) => {
  const form = await c.req.formData();
  const file = form.get('file');
  const kind = String(form.get('kind') ?? '');
  const rule = KINDS[kind];
  if (!rule) throw new HttpError(400, 'invalid_kind');
  if (!(file instanceof File)) throw new HttpError(400, 'file_required');
  if (!rule.types.test(file.type)) throw new HttpError(400, 'invalid_type');
  if (file.size > rule.max) throw new HttpError(413, 'file_too_large');
  if (kind === 'model') {
    const head = new Uint8Array(await file.slice(0, 4).arrayBuffer());
    if (String.fromCharCode(...head) !== 'glTF') throw new HttpError(400, 'not_a_glb');
  }
  const ext =
    kind === 'model' ? 'glb' : ({ 'image/webp': 'webp', 'image/png': 'png', 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' } as Record<string, string>)[file.type];
  const key = `${kind}s/${uuid()}.${ext}`;
  await putFile(c.env, key, await file.arrayBuffer(), kind === 'model' ? 'model/gltf-binary' : file.type);
  return c.json({ key });
});

// Keys are random UUIDs, so they are not guessable; files are served publicly with long caching.
fileRoutes.get('/:key{.+}', async (c) => {
  const key = c.req.param('key');
  const obj = await getFile(c.env, key);
  if (!obj) return c.json({ error: 'not_found' }, 404);
  const headers = new Headers();
  headers.set('content-type', obj.contentType);
  headers.set('etag', obj.etag);
  headers.set('cache-control', 'public, max-age=31536000, immutable');
  if (key.endsWith('.svg')) headers.set('content-security-policy', "default-src 'none'; style-src 'unsafe-inline'");
  return new Response(obj.body, { headers });
});
