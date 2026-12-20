import { Hono } from 'hono';
import { z } from 'zod';
import type { AppEnv } from '../env';
import { createSession, currentUser, destroySession } from '../lib/auth';
import { verifyPassword } from '../lib/crypto';
import { HttpError, parseJson } from '../lib/http';
import { clientIp, currentCount, increment } from '../lib/ratelimit';

export const authRoutes = new Hono<AppEnv>();

const LOGIN_LIMIT = 10;
const LOGIN_WINDOW = 15 * 60;

authRoutes.post('/login', async (c) => {
  const { email, password } = await parseJson(c, z.object({ email: z.string().email().max(200), password: z.string().min(1).max(200) }));
  const rlKey = `login:${clientIp(c.req.raw)}`;
  if ((await currentCount(c.env.DB, rlKey, LOGIN_WINDOW)) >= LOGIN_LIMIT) throw new HttpError(429, 'too_many_attempts');
  const user = await c.env.DB.prepare('SELECT id, email, role, name, password_hash FROM users WHERE email = ?')
    .bind(email.toLowerCase())
    .first<{ id: string; email: string; role: 'admin' | 'designer'; name: string; password_hash: string }>();
  if (!user || !(await verifyPassword(password, user.password_hash))) {
    await increment(c.env.DB, rlKey, LOGIN_WINDOW);
    throw new HttpError(401, 'invalid_credentials');
  }
  await createSession(c, user.id);
  return c.json({ user: { id: user.id, email: user.email, role: user.role, name: user.name } });
});

authRoutes.post('/logout', async (c) => {
  await destroySession(c);
  return c.json({ ok: true });
});

authRoutes.get('/me', async (c) => {
  return c.json({ user: await currentUser(c) });
});
