import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { LangToggle } from '../components/ui';
import { api, ApiError } from '../lib/api';
import { useT } from '../lib/i18n';

export default function Login() {
  const { t } = useT();
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      await api('/auth/login', { body: { email, password } });
      nav('/admin/projects');
    } catch (e) {
      setErr(e instanceof ApiError && e.status === 429 ? t('tooManyAttempts') : e instanceof ApiError && e.status === 401 ? t('invalidCredentials') : t('error'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="flex min-h-full items-center justify-center bg-stone-100 p-4">
      <form onSubmit={submit} className="card w-full max-w-sm space-y-4 p-6">
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-semibold">{t('staffLogin')}</h1>
          <LangToggle />
        </div>
        <div>
          <label className="label">{t('email')}</label>
          <input className="input" type="email" dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="username" required />
        </div>
        <div>
          <label className="label">{t('password')}</label>
          <input className="input" type="password" dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required />
        </div>
        {err && <p className="text-sm text-red-600">{err}</p>}
        <button className="btn-primary w-full" disabled={busy}>
          {busy ? t('loading') : t('login')}
        </button>
      </form>
    </div>
  );
}
