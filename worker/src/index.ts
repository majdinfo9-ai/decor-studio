import { Hono } from 'hono';
import type { AppEnv } from './env';
import { requireStaff } from './lib/auth';
import { loadCatalog, loadSettings } from './lib/data';
import { HttpError } from './lib/http';
import { adminRoutes } from './routes/admin';
import { aiRoutes } from './routes/ai';
import { renderRoutes } from './routes/render';
import { authRoutes } from './routes/auth';
import { fileRoutes } from './routes/files';
import { projectRoutes } from './routes/projects';
import { publicRoutes } from './routes/public';

const app = new Hono<AppEnv>();

app.onError((err, c) => {
  if (err instanceof HttpError) return c.json({ error: err.code, message: err.message }, err.status as 400);
  console.error(err);
  return c.json({ error: 'internal_error' }, 500);
});

const api = new Hono<AppEnv>();
api.get('/health', (c) => c.json({ ok: true }));
api.route('/auth', authRoutes);
api.get('/catalog', async (c) => {
  c.header('cache-control', 'no-store');
  return c.json({ catalog: await loadCatalog(c.env.DB) });
});
api.get('/settings', requireStaff, async (c) => c.json({ settings: await loadSettings(c.env.DB) }));
api.route('/admin', adminRoutes);
api.route('/projects', projectRoutes);
api.route('/public', publicRoutes);
api.route('/files', fileRoutes);
api.route('/ai/render', renderRoutes);
api.route('/ai', aiRoutes);
api.notFound((c) => c.json({ error: 'not_found' }, 404));

app.route('/api', api);
app.all('*', (c) => c.env.ASSETS.fetch(c.req.raw));

export default app;
