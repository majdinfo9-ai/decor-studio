import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { formatSAR } from '../../../../shared/pricing';
import type { ProjectStatus } from '../../../../shared/types';
import { Modal, StatusBadge, formatDate, useToast } from '../../components/ui';
import { api } from '../../lib/api';
import type { StaffUser } from '../../lib/auth';
import { useT } from '../../lib/i18n';
import { customerLink } from '../../lib/links';

interface ProjectListItem {
  id: string;
  code: string;
  customer_name: string;
  customer_phone: string;
  status: ProjectStatus;
  created_at: string;
  updated_at: string;
  designer_name: string | null;
  approval_count: number;
}

interface ApprovalItem {
  id: string;
  total_price: number;
  customer_name_typed: string;
  approved_at: string;
  reopened_at: string | null;
}


export function ProjectsPage({ user }: { user: StaffUser }) {
  const { t, lang } = useT();
  const nav = useNavigate();
  const toast = useToast((s) => s.show);
  const [items, setItems] = useState<ProjectListItem[]>([]);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [sort, setSort] = useState<'newest' | 'oldest'>('newest');
  const [creating, setCreating] = useState(false);
  const [form, setForm] = useState({ customer_name: '', customer_phone: '' });
  const [history, setHistory] = useState<{ project: ProjectListItem; approvals: ApprovalItem[] } | null>(null);

  const load = () => {
    const p = new URLSearchParams({ q, status, sort });
    void api<{ projects: ProjectListItem[] }>(`/projects?${p}`).then((r) => setItems(r.projects));
  };
  useEffect(() => {
    const id = setTimeout(load, 250);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [q, status, sort]);

  async function create() {
    const r = await api<{ id: string }>('/projects', { body: form });
    nav(`/editor/${r.id}`);
  }

  async function openHistory(p: ProjectListItem) {
    const r = await api<{ approvals: ApprovalItem[] }>(`/projects/${p.id}`);
    setHistory({ project: p, approvals: r.approvals });
  }

  async function copy(text: string) {
    await navigator.clipboard.writeText(text).catch(() => {});
    toast(t('copied'));
  }

  return (
    <div className="space-y-3">
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <input className="input max-w-xs" placeholder={`${t('search')} (${t('projectCode')}, ${t('customerName')}, ${t('customerPhone')})`} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">
            {t('status')}: {t('all')}
          </option>
          <option value="draft">{t('draft')}</option>
          <option value="shared">{t('shared')}</option>
          <option value="approved">{t('approved')}</option>
        </select>
        <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value as 'newest' | 'oldest')}>
          <option value="newest">{t('newest')}</option>
          <option value="oldest">{t('oldest')}</option>
        </select>
        <button className="btn-primary ms-auto" onClick={() => setCreating(true)}>
          + {t('newProject')}
        </button>
      </div>

      <div className="card overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead className="bg-stone-50 text-xs text-stone-500">
            <tr>
              <th className="px-4 py-2 text-start">{t('projectCode')}</th>
              <th className="px-4 py-2 text-start">{t('customer')}</th>
              <th className="px-4 py-2 text-start">{t('status')}</th>
              <th className="px-4 py-2 text-start">{t('designer')}</th>
              <th className="px-4 py-2 text-start">{t('date')}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {items.map((p) => (
              <tr key={p.id} className="border-t border-stone-100">
                <td className="px-4 py-2 font-mono">
                  <button className="hover:underline" onClick={() => void copy(p.code)} title={t('copied')}>
                    {p.code}
                  </button>
                </td>
                <td className="px-4 py-2">
                  <div>{p.customer_name || '—'}</div>
                  <div className="text-xs text-stone-500" dir="ltr">
                    {p.customer_phone}
                  </div>
                </td>
                <td className="px-4 py-2">
                  <StatusBadge status={p.status} />
                </td>
                <td className="px-4 py-2 text-stone-600">{p.designer_name ?? '—'}</td>
                <td className="px-4 py-2 text-stone-500">{formatDate(p.created_at, lang)}</td>
                <td className="px-4 py-2">
                  <div className="flex justify-end gap-1">
                    <Link to={`/editor/${p.id}`} className="btn-primary btn-sm">
                      {t('openEditor')}
                    </Link>
                    <button className="btn-ghost btn-sm" onClick={() => void copy(customerLink(p.code))}>
                      {t('copyLink')}
                    </button>
                    <button className="btn-ghost btn-sm" onClick={() => void openHistory(p)}>
                      {t('approvals')} ({p.approval_count})
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={creating} onClose={() => setCreating(false)} title={t('newProject')}>
        <div className="space-y-3">
          <input className="input" placeholder={t('customerName')} value={form.customer_name} onChange={(e) => setForm({ ...form, customer_name: e.target.value })} />
          <input className="input" dir="ltr" placeholder={t('customerPhone')} value={form.customer_phone} onChange={(e) => setForm({ ...form, customer_phone: e.target.value })} />
          <button className="btn-primary w-full" onClick={() => void create()}>
            {t('create')}
          </button>
        </div>
      </Modal>

      <Modal open={!!history} onClose={() => setHistory(null)} title={`${t('approvals')} — ${history?.project.code ?? ''}`}>
        {history && (
          <div className="space-y-2">
            {history.approvals.length === 0 && <p className="text-sm text-stone-500">—</p>}
            {history.approvals.map((a) => (
              <div key={a.id} className="rounded-xl p-3 ring-1 ring-stone-200">
                <div className="flex justify-between text-sm">
                  <span className="font-medium">{formatSAR(a.total_price, lang)}</span>
                  <span className="text-stone-500">{formatDate(a.approved_at, lang)}</span>
                </div>
                <div className="text-xs text-stone-600">
                  {t('approvedBy')}: {a.customer_name_typed}
                  {a.reopened_at && (
                    <span className="chip ms-2">
                      {t('reopen')}: {formatDate(a.reopened_at, lang)}
                    </span>
                  )}
                </div>
              </div>
            ))}
            <div className="flex gap-2 pt-2">
              <a className="btn-ghost btn-sm" href={`/p/${history.project.code}/summary`} target="_blank" rel="noreferrer">
                {t('printSummary')}
              </a>
              {user.role === 'admin' && history.project.status === 'approved' && (
                <button
                  className="btn-danger btn-sm"
                  onClick={async () => {
                    if (!confirm(t('reopenConfirm'))) return;
                    await api(`/projects/${history.project.id}/reopen`, { method: 'POST' });
                    setHistory(null);
                    load();
                  }}
                >
                  {t('reopen')}
                </button>
              )}
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
