import { useEffect, useState, type FormEvent } from 'react';
import { formatDate, useToast } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import type { StaffUser } from '../../lib/auth';
import { useT } from '../../lib/i18n';

export function UsersPage({ me }: { me: StaffUser }) {
  const { t, lang } = useT();
  const toast = useToast((s) => s.show);
  const [users, setUsers] = useState<(StaffUser & { created_at: string })[]>([]);
  const [form, setForm] = useState({ name: '', email: '', password: '', role: 'designer' });
  const load = () => api<{ users: (StaffUser & { created_at: string })[] }>('/admin/users').then((r) => setUsers(r.users));
  useEffect(() => {
    void load();
  }, []);
  async function create(e: FormEvent) {
    e.preventDefault();
    try {
      await api('/admin/users', { body: form });
      setForm({ name: '', email: '', password: '', role: 'designer' });
      toast('✓');
      void load();
    } catch (err) {
      toast(err instanceof ApiError ? err.message : t('error'), 'error');
    }
  }
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
      <div className="card overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-stone-50 text-start text-xs text-stone-500">
            <tr>
              <th className="px-4 py-2 text-start">{t('name')}</th>
              <th className="px-4 py-2 text-start">{t('email')}</th>
              <th className="px-4 py-2 text-start">{t('role')}</th>
              <th className="px-4 py-2 text-start">{t('date')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className="border-t border-stone-100">
                <td className="px-4 py-2">{u.name}</td>
                <td className="px-4 py-2" dir="ltr">
                  {u.email}
                </td>
                <td className="px-4 py-2">{t(u.role)}</td>
                <td className="px-4 py-2 text-stone-500">{formatDate(u.created_at, lang)}</td>
                <td className="px-4 py-2 text-end">
                  {u.id !== me.id && (
                    <button
                      className="btn-ghost btn-sm text-red-600"
                      onClick={async () => {
                        if (!confirm(t('confirmDelete'))) return;
                        await api(`/admin/users/${u.id}`, { method: 'DELETE' });
                        void load();
                      }}
                    >
                      {t('delete')}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form onSubmit={create} className="card space-y-3 p-4">
        <h2 className="font-semibold">{t('newUser')}</h2>
        <input className="input" placeholder={t('name')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} required />
        <input className="input" type="email" dir="ltr" placeholder={t('email')} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
        <input
          className="input"
          type="password"
          dir="ltr"
          placeholder={`${t('password')} (8+)`}
          minLength={8}
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          required
        />
        <select className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })}>
          <option value="designer">{t('designer')}</option>
          <option value="admin">{t('admin')}</option>
        </select>
        <button className="btn-primary w-full">{t('create')}</button>
      </form>
    </div>
  );
}
