// Fixed-window counters stored in D1.
export async function currentCount(db: D1Database, key: string, windowSec: number): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const row = await db.prepare('SELECT window_start, count FROM rate_limits WHERE key = ?').bind(key).first<{ window_start: number; count: number }>();
  if (!row || row.window_start <= now - windowSec) return 0;
  return row.count;
}

export async function increment(db: D1Database, key: string, windowSec: number): Promise<number> {
  const now = Math.floor(Date.now() / 1000);
  const cutoff = now - windowSec;
  const row = await db
    .prepare(
      `INSERT INTO rate_limits (key, window_start, count) VALUES (?1, ?2, 1)
       ON CONFLICT(key) DO UPDATE SET
         count = CASE WHEN window_start <= ?3 THEN 1 ELSE count + 1 END,
         window_start = CASE WHEN window_start <= ?3 THEN ?2 ELSE window_start END
       RETURNING count`,
    )
    .bind(key, now, cutoff)
    .first<{ count: number }>();
  return row?.count ?? 1;
}

export function clientIp(req: Request): string {
  return req.headers.get('cf-connecting-ip') ?? req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? 'local';
}
