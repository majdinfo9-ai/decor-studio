// "Realistic view": snapshot of the 3D view -> AI photo-style render, with before/after and download.
import { useEffect, useRef, useState } from 'react';
import { ApiError, api } from '../lib/api';
import { useT } from '../lib/i18n';
import { blobToBase64 } from '../lib/image';
import { Modal, Spinner } from './ui';

export interface Snapshot {
  large: string;
  small: string;
  width: number;
  height: number;
  preview: string;
}

/** Takes the snapshot from a SceneView handle: 1024 px for Gemini, 496 px for FLUX.2 (inputs must be under 512). */
export async function takeSnapshot(snap: (sizes: number[]) => Promise<Blob[]>): Promise<Snapshot> {
  const [large, small] = await snap([1024, 496]);
  if (!large || !small) throw new Error('snapshot failed');
  const bmp = await createImageBitmap(large);
  const out = { large: await blobToBase64(large), small: await blobToBase64(small), width: bmp.width, height: bmp.height, preview: URL.createObjectURL(large) };
  bmp.close();
  return out;
}

export function RenderModal({
  open,
  onClose,
  capture,
  endpoint,
  extraBody,
}: {
  open: boolean;
  onClose: () => void;
  capture: () => Promise<Snapshot>;
  endpoint: string;
  extraBody?: Record<string, unknown>;
}) {
  const { t } = useT();
  const [shot, setShot] = useState<Snapshot | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showBefore, setShowBefore] = useState(false);
  const [note, setNote] = useState('');
  const started = useRef(false);

  const run = async (s: Snapshot, n: string) => {
    setBusy(true);
    setError(null);
    try {
      const { preview: _preview, ...img } = s;
      const r = await api<{ image: string }>(endpoint, { body: { ...img, ...extraBody, note: n.trim() || undefined } });
      setResult(r.image);
      setShowBefore(false);
    } catch (e) {
      const code = e instanceof ApiError ? e.code : '';
      setError(
        code === 'ai_daily_limit'
          ? t('aiDailyLimit')
          : code === 'ai_rate_limited' || code === 'ai_busy'
            ? t('renderLimit')
            : code === 'ai_not_configured'
              ? t('aiNotConfigured')
              : t('renderFailed'),
      );
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open) {
      started.current = false;
      return;
    }
    if (started.current) return;
    started.current = true;
    setResult(null);
    setError(null);
    capture()
      .then((s) => {
        setShot(s);
        void run(s, note);
      })
      .catch(() => setError(t('renderFailed')));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const shown = showBefore || !result ? shot?.preview : result;

  return (
    <Modal open={open} onClose={onClose} title={<span>✨ {t('realisticView')}</span>} wide>
      <div className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl bg-stone-100" style={{ aspectRatio: shot ? `${shot.width} / ${shot.height}` : '4 / 3' }}>
          {shown && <img src={shown} alt="" className={`h-full w-full object-cover transition ${busy ? 'opacity-50 blur-[2px]' : ''}`} />}
          {busy && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-sm font-medium text-stone-800">
              <Spinner />
              <span className="rounded-full bg-white/80 px-3 py-1">{t('renderWorking')}</span>
            </div>
          )}
          {result && !busy && (
            <span className="absolute start-3 top-3 rounded-full bg-black/60 px-2.5 py-1 text-xs text-white">{showBefore ? t('before3d') : t('afterAi')}</span>
          )}
        </div>
        {error && <p className="text-sm text-red-600">{error}</p>}
        {result && !busy && (
          <div className="flex flex-wrap gap-2">
            <button
              className="btn-ghost btn-sm"
              onPointerDown={() => setShowBefore(true)}
              onPointerUp={() => setShowBefore(false)}
              onPointerLeave={() => setShowBefore(false)}
              onClick={(e) => e.preventDefault()}
            >
              👁 {t('holdToCompare')}
            </button>
            <a className="btn-ghost btn-sm" href={result} download="decor-studio-render.png">
              ⬇ {t('download')}
            </a>
          </div>
        )}
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (shot && !busy) void run(shot, note);
          }}
        >
          <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} placeholder={t('renderNotePlaceholder')} disabled={busy} />
          <button className="btn-brand btn-sm whitespace-nowrap" disabled={busy || !shot}>
            ↻ {t('tryAgain')}
          </button>
        </form>
        <p className="text-xs text-stone-500">{t('renderDisclaimer')}</p>
      </div>
    </Modal>
  );
}
