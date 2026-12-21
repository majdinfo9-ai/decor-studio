import { forwardRef, useImperativeHandle, useRef, useState } from 'react';
import type { SceneAction } from '../../../../shared/sceneOps';
import type { Scene } from '../../../../shared/types';
import { AiChat, type ChatTurn } from '../../components/AiChat';
import { useToast } from '../../components/ui';
import { api, fileUrl } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { blobToBase64, resizeImage } from '../../lib/image';
import type { Photo } from './PhotosPanel';
import { useEditor } from './store';

export interface AiPanelHandle {
  photoAssist: (photos: Photo[]) => void;
}

interface AiResponse {
  text: string;
  actions: SceneAction[];
  chips: string[];
}

export const AiPanel = forwardRef<AiPanelHandle, { projectId: string; configured: boolean | null }>(function AiPanel({ projectId, configured }, ref) {
  const { t, lang } = useT();
  const toast = useToast((s) => s.show);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const store = useRef(new Map<number, { before: Scene; actions: SceneAction[] }>());
  const pendingImages = useRef<{ media_type: 'image/jpeg'; data: string }[] | null>(null);
  const [busyPhotos, setBusyPhotos] = useState(false);

  async function send(history: ChatTurn[]) {
    const { scene } = useEditor.getState();
    const images = pendingImages.current;
    pendingImages.current = null;
    const r = await api<AiResponse>('/ai/designer', {
      body: { projectId, scene, lang, messages: history.map((h) => ({ role: h.role, content: h.content })), images: images ?? undefined },
    });
    const id = Date.now();
    if (r.actions.length === 0) return { text: r.text, chips: r.chips };
    if (images) {
      // Photo suggestions are drafts: the designer confirms before anything changes.
      store.current.set(id, { before: scene, actions: r.actions });
      return { text: r.text, chips: r.chips, undoId: id, draft: true };
    }
    try {
      useEditor.getState().dispatch(r.actions);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
    store.current.set(id, { before: scene, actions: r.actions });
    return { text: r.text, chips: r.chips, undoId: id };
  }

  useImperativeHandle(ref, () => ({
    photoAssist: async (photos) => {
      setBusyPhotos(true);
      try {
        const imgs = await Promise.all(
          photos.map(async (p) => {
            const blob = await (await fetch(fileUrl(p.r2_key))).blob();
            const small = await resizeImage(blob, 1024, 'image/jpeg', 0.8);
            return { media_type: 'image/jpeg' as const, data: await blobToBase64(small) };
          }),
        );
        pendingImages.current = imgs;
        const { scene } = useEditor.getState();
        const xs = scene.room.floor.map((p) => p[0]);
        const zs = scene.room.floor.map((p) => p[1]);
        const dims = `${(Math.max(...xs) - Math.min(...xs)).toFixed(2)} × ${(Math.max(...zs) - Math.min(...zs)).toFixed(2)} m, ${scene.room.wallHeight} m`;
        const msg =
          lang === 'ar'
            ? `اقترح شكل الغرفة ومواقع الأبواب والنوافذ من الصور المرفقة (${imgs.length}). المقاسات المدخلة حاليًا: ${dims}.`
            : `Suggest the room shape and where the doors and windows are from the attached photos (${imgs.length}). Dimensions entered so far: ${dims}.`;
        const history: ChatTurn[] = [...turns, { role: 'user', content: `📷 ${msg}` }];
        setTurns(() => history);
        try {
          const r = await send(history);
          setTurns((cur) => [...cur, { role: 'assistant', content: r.text || '✓', chips: r.chips, undoId: r.undoId, draft: r.draft }]);
        } catch {
          setTurns((cur) => [...cur, { role: 'assistant', content: t('aiUnavailable') }]);
        }
      } finally {
        setBusyPhotos(false);
      }
    },
  }));

  return (
    <div className="flex h-[calc(100vh-180px)] min-h-[360px] flex-col lg:h-[calc(100vh-150px)]">
      {busyPhotos && <div className="mb-2 rounded-lg bg-amber-50 p-2 text-xs text-amber-900">📷 {t('loading')}</div>}
      <AiChat
        placeholder={t('aiDesignerPlaceholder')}
        configured={configured}
        turns={turns}
        setTurns={(fn) => setTurns(fn)}
        onSend={send}
        onUndo={(id) => {
          const entry = store.current.get(id);
          if (entry) useEditor.getState().restore(entry.before);
        }}
        renderDraft={(turn, i) => (
          <div className="mt-2 space-y-2 rounded-xl bg-amber-50 p-2 text-xs text-amber-900 ring-1 ring-amber-200">
            <div className="font-semibold">{t('draftSuggestion')}</div>
            <div>{t('photoAssistNote')}</div>
            <div className="flex gap-2">
              <button
                className="btn-brand btn-sm"
                onClick={() => {
                  const entry = turn.undoId !== undefined ? store.current.get(turn.undoId) : undefined;
                  if (!entry) return;
                  store.current.set(turn.undoId!, { ...entry, before: useEditor.getState().scene });
                  try {
                    useEditor.getState().dispatch(entry.actions);
                  } catch (e) {
                    toast((e as Error).message, 'error');
                  }
                  setTurns((cur) => cur.map((x, j) => (j === i ? { ...x, draft: false } : x)));
                }}
              >
                {t('applySuggestion')}
              </button>
              <button className="btn-ghost btn-sm" onClick={() => setTurns((cur) => cur.map((x, j) => (j === i ? { ...x, draft: false, undone: true } : x)))}>
                {t('discard')}
              </button>
            </div>
          </div>
        )}
      />
    </div>
  );
});
