import QRCode from 'qrcode';
import { useEffect, useState } from 'react';
import { Modal, useToast } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { customerLink } from '../../lib/links';

export function ShareModal({ open, onClose, code }: { open: boolean; onClose: () => void; code: string }) {
  const { t } = useT();
  const toast = useToast((s) => s.show);
  const [qr, setQr] = useState<string | null>(null);
  const link = customerLink(code);
  useEffect(() => {
    if (open) void QRCode.toDataURL(link, { width: 320, margin: 1 }).then(setQr);
  }, [open, link]);
  const copy = async (s: string) => {
    await navigator.clipboard.writeText(s).catch(() => {});
    toast(t('copied'));
  };
  return (
    <Modal open={open} onClose={onClose} title={t('shareTitle')}>
      <div className="space-y-4 text-center">
        <div>
          <div className="label">{t('projectCode')}</div>
          <button className="font-mono text-4xl font-bold tracking-[0.3em]" onClick={() => void copy(code)} dir="ltr">
            {code}
          </button>
        </div>
        {qr && <img src={qr} alt="QR" className="mx-auto h-56 w-56 rounded-xl ring-1 ring-stone-200" />}
        <div>
          <div className="label">{t('customerLink')}</div>
          <div className="flex gap-2">
            <input className="input font-mono text-xs" dir="ltr" readOnly value={link} />
            <button className="btn-primary btn-sm" onClick={() => void copy(link)}>
              {t('copyLink')}
            </button>
          </div>
        </div>
        <a className="btn-ghost btn-sm" href={link} target="_blank" rel="noreferrer">
          ↗ {t('open')}
        </a>
      </div>
    </Modal>
  );
}
