import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { PriceBreakdown, Settings } from '../../../../shared/types';
import { BreakdownTable } from '../../components/Breakdown';
import { LangToggle, Spinner, formatDate } from '../../components/ui';
import { api, fileUrl } from '../../lib/api';
import { useT } from '../../lib/i18n';

interface SummaryData {
  code: string;
  customer_name: string;
  approved: boolean;
  approved_at?: string;
  customer_name_typed?: string;
  price: PriceBreakdown;
  settings: Settings;
}

export default function Summary() {
  const { code = '' } = useParams();
  const { t, lang } = useT();
  const [data, setData] = useState<SummaryData | null>(null);
  const [err, setErr] = useState(false);
  useEffect(() => {
    api<SummaryData>(`/public/projects/${encodeURIComponent(code)}/summary`)
      .then(setData)
      .catch(() => setErr(true));
  }, [code]);
  if (err) return <div className="p-8 text-center">{t('wrongCode')}</div>;
  if (!data) return <Spinner label={t('loading')} />;
  return (
    <div className="mx-auto max-w-3xl bg-white p-6 sm:my-6 sm:rounded-2xl sm:shadow print:my-0 print:shadow-none">
      <div className="no-print mb-4 flex items-center justify-between gap-2">
        <Link to={`/p/${data.code}`} className="btn-ghost btn-sm">
          ← 3D
        </Link>
        <div className="flex gap-2">
          <LangToggle />
          <button className="btn-primary btn-sm" onClick={() => window.print()}>
            {t('print')}
          </button>
        </div>
      </div>
      <header className="mb-6 flex items-start justify-between gap-4 border-b border-stone-200 pb-4">
        <div className="flex items-center gap-3">
          {data.settings.logo_key ? <img src={fileUrl(data.settings.logo_key)} alt="" className="h-12 w-auto" /> : <img src="/favicon.svg" alt="" className="h-12 w-12" />}
          <div>
            <div className="text-lg font-semibold">{data.settings.company_name}</div>
            <div className="text-sm text-stone-500">{t('summaryTitle')}</div>
          </div>
        </div>
        <dl className="text-end text-sm">
          <div>
            <dt className="inline text-stone-500">{t('projectCode')}: </dt>
            <dd className="inline font-mono">{data.code}</dd>
          </div>
          <div>
            <dt className="inline text-stone-500">{t('customer')}: </dt>
            <dd className="inline">{data.customer_name}</dd>
          </div>
          <div>
            <dt className="inline text-stone-500">{t('date')}: </dt>
            <dd className="inline">{formatDate(data.approved_at ?? new Date().toISOString(), lang)}</dd>
          </div>
        </dl>
      </header>
      {data.approved ? (
        <div className="mb-5 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-900 ring-1 ring-emerald-200">
          ✓ {t('approvedOn')} {formatDate(data.approved_at!, lang)} — {t('approvedBy')}: <strong>{data.customer_name_typed}</strong>
        </div>
      ) : (
        <div className="mb-5 rounded-xl bg-amber-50 p-3 text-sm text-amber-900 ring-1 ring-amber-200">{t('notApprovedYet')}</div>
      )}
      <BreakdownTable price={data.price} />
    </div>
  );
}
