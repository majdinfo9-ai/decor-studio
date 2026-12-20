import { useEffect, useState } from 'react';
import type { Settings } from '../../../../shared/types';
import { useToast } from '../../components/ui';
import { api, fileUrl } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { resizeImage } from '../../lib/image';

export function SettingsPage() {
  const { t } = useT();
  const toast = useToast((s) => s.show);
  const [s, setS] = useState<Settings | null>(null);
  const [vat, setVat] = useState('15');
  useEffect(() => {
    api<{ settings: Settings }>('/settings').then((r) => {
      setS(r.settings);
      setVat(String(Math.round(r.settings.vat_rate * 10000) / 100));
    });
  }, []);
  if (!s) return null;
  async function save() {
    if (!s) return;
    await api('/admin/settings', { method: 'PUT', body: { vat_rate: Number(vat) / 100, company_name: s.company_name, logo_key: s.logo_key } });
    toast(t('saved'));
  }
  return (
    <div className="card max-w-lg space-y-4 p-5">
      <div>
        <label className="label">{t('companyName')}</label>
        <input className="input" value={s.company_name} onChange={(e) => setS({ ...s, company_name: e.target.value })} />
      </div>
      <div>
        <label className="label">{t('vatRate')}</label>
        <input className="input" type="number" min={0} max={100} step={0.5} value={vat} onChange={(e) => setVat(e.target.value)} />
      </div>
      <div>
        <label className="label">{t('logo')}</label>
        <div className="flex items-center gap-3">
          {s.logo_key && <img src={fileUrl(s.logo_key)} alt="" className="h-12 w-auto rounded bg-stone-100 p-1" />}
          <label className="btn-ghost btn-sm cursor-pointer">
            {t('uploadLogo')}
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp"
              hidden
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                const blob = await resizeImage(f, 512, 'image/webp', 0.9);
                const form = new FormData();
                form.append('kind', 'logo');
                form.append('file', new File([blob], 'logo', { type: blob.type }));
                const r = await api<{ key: string }>('/files', { form });
                setS({ ...s, logo_key: r.key });
              }}
            />
          </label>
          {s.logo_key && (
            <button className="btn-ghost btn-sm" onClick={() => setS({ ...s, logo_key: null })}>
              {t('delete')}
            </button>
          )}
        </div>
      </div>
      <button className="btn-primary" onClick={() => void save()}>
        {t('save')}
      </button>
    </div>
  );
}
