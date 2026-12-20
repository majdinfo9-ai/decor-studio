// File storage: R2 when the BUCKET binding exists, otherwise a D1 table (see migrations/0002).
import type { Env } from '../env';
import { HttpError } from './http';

/** D1 rows are capped at 2 MB; keep a margin. */
export const D1_FILE_MAX = 1_900_000;

export function hasR2(env: Env): boolean {
  return !!env.BUCKET;
}

export async function putFile(env: Env, key: string, data: ArrayBuffer, contentType: string): Promise<void> {
  if (env.BUCKET) {
    await env.BUCKET.put(key, data, { httpMetadata: { contentType } });
    return;
  }
  if (data.byteLength > D1_FILE_MAX) throw new HttpError(413, 'file_too_large');
  await env.DB.prepare('INSERT OR REPLACE INTO files (key, content_type, data) VALUES (?, ?, ?)').bind(key, contentType, data).run();
}

export async function getFile(env: Env, key: string): Promise<{ body: ReadableStream | ArrayBuffer; contentType: string; etag: string } | null> {
  if (env.BUCKET) {
    const obj = await env.BUCKET.get(key);
    if (!obj) return null;
    return { body: obj.body, contentType: obj.httpMetadata?.contentType ?? 'application/octet-stream', etag: obj.httpEtag };
  }
  const row = await env.DB.prepare('SELECT content_type, data FROM files WHERE key = ?').bind(key).first<{ content_type: string; data: number[] | ArrayBuffer }>();
  if (!row) return null;
  const bytes = row.data instanceof ArrayBuffer ? row.data : new Uint8Array(row.data).buffer;
  return { body: bytes, contentType: row.content_type, etag: `"${key}"` };
}

export async function deleteFiles(env: Env, keys: string[]): Promise<void> {
  if (!keys.length) return;
  if (env.BUCKET) {
    await env.BUCKET.delete(keys);
    return;
  }
  await env.DB.batch(keys.map((k) => env.DB.prepare('DELETE FROM files WHERE key = ?').bind(k)));
}
