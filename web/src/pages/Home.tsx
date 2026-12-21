import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { normalizeCode } from '../../../shared/code';
import type { Settings } from '../../../shared/types';
import { LangToggle } from '../components/ui';
import { api, ApiError, fileUrl } from '../lib/api';
import { useT } from '../lib/i18n';

export function Home() {
  const { t } = useT();
  const nav = useNavigate();
  const [code, setCode] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [settings, setSettings] = useState<Settings | null>(null);

  useEffect(() => {
    api<{ settings: Settings }>('/public/settings')
      .then((r) => setSettings(r.settings))
      .catch(() => {});
    // Warm up the 3D bundle while the customer types.
    void import('./customer/CustomerView');
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const c = normalizeCode(code);
    if (c.length !== 6) return setErr(t('wrongCode'));
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ code: string }>('/public/lookup', { body: { code: c } });
      nav(`/p/${r.code}`);
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 429 ? t('tooManyAttempts') : e instanceof ApiError && e.status === 404 ? t('wrongCode') : t('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full flex-col bg-gradient-to-b from-brand-50 to-stone-100">
      <header className="flex items-center justify-between p-4">
        <div className="flex items-center gap-2">
          {settings?.logo_key ? (
            <img src={fileUrl(settings.logo_key)} alt="" className="h-9 w-auto" />
          ) : (
            <img src="/favicon.svg" alt="" className="h-9 w-9" />
          )}
          <span className="font-semibold">{settings?.company_name ?? t('appName')}</span>
        </div>
        <LangToggle />
      </header>
      <main className="flex flex-1 items-center justify-center px-5 pb-16">
        <form onSubmit={submit} className="w-full max-w-sm text-center">
          <h1 className="mb-2 text-2xl font-semibold tracking-tight">{t('enterCode')}</h1>
          <p className="mb-6 text-sm text-stone-600">{t('enterCodeHint')}</p>
          <input
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().slice(0, 8))}
            inputMode="text"
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            placeholder="ABC234"
            dir="ltr"
            className="input mb-3 py-4 text-center font-mono text-2xl tracking-[0.4em]"
            aria-label={t('enterCode')}
          />
          {err && <p className="mb-3 text-sm text-red-600">{err}</p>}
          <button className="btn-primary w-full py-4 text-base" disabled={busy}>
            {busy ? t('loading') : t('open')}
          </button>
        </form>
      </main>
      <footer className="p-4 text-center">
        <Link to="/login" className="text-xs text-stone-500 hover:underline">
          {t('staffLogin')}
        </Link>
      </footer>
    </div>
  );
}
