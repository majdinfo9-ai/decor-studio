import { useState } from 'react';
import { useToast } from '../../components/ui';
import { api, fileUrl } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { resizeImage } from '../../lib/image';

export interface Photo {
  id: string;
  r2_key: string;
  caption: string;
}

export function PhotosPanel({
  projectId,
  photos,
  setPhotos,
  selected,
  setSelected,
  onAssist,
  canAssist,
}: {
  projectId: string;
  photos: Photo[];
  setPhotos: (p: Photo[]) => void;
  selected: string[];
  setSelected: (ids: string[]) => void;
  onAssist: () => void;
  canAssist: boolean;
}) {
  const { t } = useT();
  const toast = useToast((s) => s.show);
  const [busy, setBusy] = useState(false);
  const [zoom, setZoom] = useState<Photo | null>(null);

  async function upload(files: FileList) {
    setBusy(true);
    const added: Photo[] = [];
    try {
      for (const f of Array.from(files)) {
        const blob = await resizeImage(f, 2048, 'image/jpeg', 0.85);
        const form = new FormData();
        form.append('file', new File([blob], 'photo.jpg', { type: 'image/jpeg' }));
        added.push(await api<Photo>(`/projects/${projectId}/photos`, { form }));
      }
    } catch {
      toast(t('error'), 'error');
    } finally {
      setPhotos([...photos, ...added]);
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3">
      <label className="btn-primary w-full cursor-pointer">
        📷 {busy ? t('loading') : t('uploadPhotos')}
        <input type="file" accept="image/*" multiple hidden onChange={(e) => e.target.files && void upload(e.target.files)} />
      </label>
      <div className="grid grid-cols-2 gap-2">
        {photos.map((p) => {
          const on = selected.includes(p.id);
          return (
            <div key={p.id} className={`group relative overflow-hidden rounded-xl ring-2 ${on ? 'ring-amber-500' : 'ring-transparent'}`}>
              <img src={fileUrl(p.r2_key)} alt={p.caption} className="aspect-[4/3] w-full cursor-zoom-in object-cover" loading="lazy" onClick={() => setZoom(p)} />
              <label className="absolute start-1.5 top-1.5 flex items-center rounded bg-white/90 px-1.5 py-0.5 text-xs">
                <input type="checkbox" checked={on} onChange={() => setSelected(on ? selected.filter((x) => x !== p.id) : [...selected, p.id].slice(-4))} />
              </label>
              <button
                className="absolute end-1.5 top-1.5 rounded bg-white/90 px-1.5 text-xs text-red-600 opacity-0 group-hover:opacity-100"
                onClick={async () => {
                  if (!confirm(t('confirmDelete'))) return;
                  await api(`/projects/${projectId}/photos/${p.id}`, { method: 'DELETE' });
                  setPhotos(photos.filter((x) => x.id !== p.id));
                }}
              >
                ✕
              </button>
            </div>
          );
        })}
      </div>
      {photos.length > 0 && canAssist && (
        <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-xs text-amber-900 ring-1 ring-amber-200">
          <p>{t('photoAssistNote')}</p>
          <button className="btn-brand btn-sm w-full" disabled={selected.length === 0} onClick={onAssist}>
            ✨ {t('photoAssist')} ({selected.length})
          </button>
        </div>
      )}
      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setZoom(null)}>
          <img src={fileUrl(zoom.r2_key)} alt="" className="max-h-full max-w-full rounded-xl" />
        </div>
      )}
    </div>
  );
}
