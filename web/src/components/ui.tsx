import { useEffect, type ReactNode } from 'react';
import { create } from 'zustand';
import type { ProjectStatus } from '../../../shared/types';
import { useLang, useT } from '../lib/i18n';

export function LangToggle({ className = '' }: { className?: string }) {
  const { t } = useT();
  const toggle = useLang((s) => s.toggle);
  return (
    <button type="button" onClick={toggle} className={`btn-ghost btn-sm ${className}`} aria-label="language">
      {t('language')}
    </button>
  );
}

export function Spinner({ label }: { label?: string }) {
  return (
    <div className="flex h-full min-h-40 w-full flex-col items-center justify-center gap-3 text-stone-500">
      <div className="h-8 w-8 animate-spin rounded-full border-2 border-stone-300 border-t-stone-800" />
      {label && <div className="text-sm">{label}</div>}
    </div>
  );
}

export function Modal({ open, onClose, title, children, wide }: { open: boolean; onClose: () => void; title?: ReactNode; children: ReactNode; wide?: boolean }) {
  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center sm:p-4" onClick={onClose}>
      <div
        className={`max-h-[92vh] w-full overflow-auto rounded-t-3xl bg-white p-5 shadow-2xl sm:rounded-3xl ${wide ? 'sm:max-w-3xl' : 'sm:max-w-lg'}`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
      >
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="text-lg font-semibold">{title}</h2>
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="close">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

interface ToastState {
  msg: string | null;
  kind: 'info' | 'error';
  show: (msg: string, kind?: 'info' | 'error') => void;
}
export const useToast = create<ToastState>((set) => ({
  msg: null,
  kind: 'info',
  show: (msg, kind = 'info') => {
    set({ msg, kind });
    setTimeout(() => set((s) => (s.msg === msg ? { msg: null } : s)), 3500);
  },
}));

export function Toaster() {
  const { msg, kind } = useToast();
  if (!msg) return null;
  return (
    <div className="pointer-events-none fixed inset-x-0 top-4 z-[60] flex justify-center px-4">
      <div className={`rounded-xl px-4 py-2.5 text-sm text-white shadow-lg ${kind === 'error' ? 'bg-red-600' : 'bg-stone-900'}`}>{msg}</div>
    </div>
  );
}

export function StatusBadge({ status }: { status: ProjectStatus }) {
  const { t } = useT();
  const cls = status === 'approved' ? 'bg-emerald-100 text-emerald-800' : status === 'shared' ? 'bg-sky-100 text-sky-800' : 'bg-stone-100 text-stone-700';
  return <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${cls}`}>{t(status)}</span>;
}

export function formatDate(iso: string, lang: 'en' | 'ar') {
  const d = new Date(iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z');
  return d.toLocaleString(lang === 'ar' ? 'ar-SA' : 'en-GB', { dateStyle: 'medium', timeStyle: 'short' });
}
