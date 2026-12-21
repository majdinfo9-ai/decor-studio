import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { computePrice, formatSAR } from '../../../../shared/pricing';
import { effectiveSelection, findSlot } from '../../../../shared/selection';
import type { Catalog, PublicProject, SelectionRef, Selections, Settings, Slot } from '../../../../shared/types';
import { ROOM_ELEMENT_ID, selectionKey } from '../../../../shared/types';
import { AiChat, type ChatTurn } from '../../components/AiChat';
import { BreakdownTable } from '../../components/Breakdown';
import { RenderModal, takeSnapshot } from '../../components/RenderModal';
import { LangToggle, Modal, Spinner, formatDate, useToast } from '../../components/ui';
import { api, ApiError, fileUrl } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { SceneView, type SceneViewHandle } from '../../three/SceneView';
import { SlotPicker } from './SlotPicker';

export default function CustomerView() {
  const { code = '' } = useParams();
  const { t, n, lang } = useT();
  const toast = useToast((s) => s.show);
  const [project, setProject] = useState<PublicProject | null>(null);
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [selections, setSelections] = useState<Selections>({});
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showTip, setShowTip] = useState(() => !localStorage.getItem('tipSeen'));
  const [showBreakdown, setShowBreakdown] = useState(false);
  const [showApprove, setShowApprove] = useState(false);
  const [showAi, setShowAi] = useState(false);
  const [showRender, setShowRender] = useState(false);
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [canRender, setCanRender] = useState(false);
  const [turns, setTurns] = useState<ChatTurn[]>([]);
  const [saving, setSaving] = useState(0);
  const viewRef = useRef<SceneViewHandle>(null);
  const undoStack = useRef(new Map<number, Selections>());

  useEffect(() => {
    let alive = true;
    Promise.all([
      api<{ project: PublicProject }>(`/public/projects/${encodeURIComponent(code)}`),
      api<{ catalog: Catalog }>('/catalog'),
      api<{ settings: Settings }>('/public/settings'),
    ])
      .then(([p, c, s]) => {
        if (!alive) return;
        setProject(p.project);
        setSelections(p.project.selections);
        setCatalog(c.catalog);
        setSettings(s.settings);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof ApiError && e.status === 429 ? t('tooManyAttempts') : e instanceof ApiError && e.status === 404 ? t('wrongCode') : t('error'));
      });
    api<{ configured: boolean }>('/ai/status')
      .then((r) => alive && setAiConfigured(r.configured))
      .catch(() => alive && setAiConfigured(false));
    api<{ engine: string | null }>('/ai/render/status')
      .then((r) => alive && setCanRender(!!r.engine))
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code]);

  const scene = project?.scene;
  const readOnly = project?.status === 'approved';

  const resolve = useCallback(
    (elementId: string, slot: Slot) => {
      if (!scene || !catalog) return null;
      const sel = effectiveSelection(scene, catalog, selections, elementId, slot);
      return sel ? (catalog.variants.find((v) => v.id === sel.variantId) ?? null) : null;
    },
    [scene, catalog, selections],
  );

  const price = useMemo(
    () => (scene && catalog && settings ? computePrice(scene, catalog, selections, settings.vat_rate) : null),
    [scene, catalog, selections, settings],
  );

  // Keep the page in sync with the designer (scene changes, approval/reopen) without clobbering
  // a choice the customer is still saving.
  const pendingSaves = useRef(0);
  const lastLocalEdit = useRef(0);
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      const started = Date.now();
      api<{ project: PublicProject }>(`/public/projects/${encodeURIComponent(code)}`)
        .then(({ project: p }) => {
          setProject((cur) => {
            if (!cur) return cur;
            const same = cur.status === p.status && JSON.stringify(cur.scene) === JSON.stringify(p.scene) && JSON.stringify(cur.approval) === JSON.stringify(p.approval);
            return same ? cur : { ...cur, status: p.status, scene: p.scene, approval: p.approval };
          });
          if (pendingSaves.current === 0 && lastLocalEdit.current < started) {
            setSelections((cur) => (JSON.stringify(cur) === JSON.stringify(p.selections) ? cur : p.selections));
          }
        })
        .catch(() => {});
    }, 10000);
    return () => clearInterval(id);
  }, [code]);

  const saveSelection = useCallback(
    async (elementId: string, slotId: string, sel: SelectionRef | null) => {
      setSaving((s) => s + 1);
      pendingSaves.current++;
      lastLocalEdit.current = Date.now();
      try {
        if (sel) await api(`/public/projects/${code}/selections`, { method: 'PUT', body: { elementId, slotId, ...sel } });
        else await api(`/public/projects/${code}/selections`, { method: 'DELETE', body: { elementId, slotId } });
      } catch {
        toast(t('error'), 'error');
      } finally {
        setSaving((s) => s - 1);
        pendingSaves.current--;
        lastLocalEdit.current = Date.now();
      }
    },
    [code, toast, t],
  );

  const pick = (elementId: string, slotId: string, sel: SelectionRef) => {
    setSelections((cur) => ({ ...cur, [selectionKey(elementId, slotId)]: sel }));
    void saveSelection(elementId, slotId, sel);
  };
  const resetSlot = (elementId: string, slotId: string) => {
    setSelections((cur) => {
      const next = { ...cur };
      delete next[selectionKey(elementId, slotId)];
      return next;
    });
    void saveSelection(elementId, slotId, null);
  };
  const resetAll = async () => {
    setSelections({});
    pendingSaves.current++;
    lastLocalEdit.current = Date.now();
    try {
      await api(`/public/projects/${code}/selections`, { method: 'DELETE', body: {} });
    } catch {
      toast(t('error'), 'error');
    } finally {
      pendingSaves.current--;
      lastLocalEdit.current = Date.now();
    }
  };

  /** Restore a previous selections map (used by AI chip undo) and persist the differences. */
  const restoreSelections = (prev: Selections) => {
    const cur = selections;
    const keys = new Set([...Object.keys(cur), ...Object.keys(prev)]);
    for (const k of keys) {
      const [el, sl] = k.split('::') as [string, string];
      const a = cur[k];
      const b = prev[k];
      if (a?.materialId === b?.materialId && a?.variantId === b?.variantId) continue;
      void saveSelection(el, sl, b ?? null);
    }
    setSelections(prev);
  };

  if (error)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-4 p-6 text-center">
        <p className="text-stone-700">{error}</p>
        <Link to="/" className="btn-primary">
          {t('enterCode')}
        </Link>
      </div>
    );
  if (!project || !scene || !catalog || !settings || !price) return <Spinner label={t('loading')} />;

  // Selected element's editable slots
  let panelTitle = '';
  let panelSlots: { elementId: string; slot: Slot }[] = [];
  if (selectedId?.startsWith('room:')) {
    const key = selectedId.slice(5) as 'floor' | 'walls';
    const slot = scene.room.surfaces[key];
    panelTitle = slot ? n(slot) : '';
    if (slot) panelSlots = [{ elementId: ROOM_ELEMENT_ID, slot }];
  } else if (selectedId) {
    const el = scene.elements.find((e) => e.id === selectedId);
    if (el) {
      panelTitle = n(el);
      panelSlots = el.slots.map((slot) => ({ elementId: el.id, slot }));
    }
  }
  const SLOT_ORDER = ['front', 'panel', 'leaf', 'top', 'shelf', 'floor', 'walls', 'body', 'frame', 'legs', 'handles', 'handle'];
  const rank = (id: string) => (SLOT_ORDER.indexOf(id) === -1 ? 50 : SLOT_ORDER.indexOf(id));
  panelSlots.sort((a, b) => Number(b.slot.customerEditable) - Number(a.slot.customerEditable) || rank(a.slot.id) - rank(b.slot.id));

  return (
    <div className="relative h-full w-full overflow-hidden bg-stone-200">
      <SceneView
        ref={viewRef}
        scene={scene}
        resolve={resolve}
        selectedId={selectedId}
        onSelect={(id) => {
          if (id && !isSelectable(scene, id)) id = null;
          setSelectedId(id);
          if (id) {
            setShowTip(false);
            localStorage.setItem('tipSeen', '1');
          }
        }}
      />

      {/* Header */}
      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start justify-between gap-2 p-3">
        <div className="pointer-events-auto flex items-center gap-2 rounded-2xl bg-white/90 px-3 py-2 shadow-sm backdrop-blur">
          {settings.logo_key ? <img src={fileUrl(settings.logo_key)} alt="" className="h-7 w-auto" /> : <img src="/favicon.svg" alt="" className="h-7 w-7" />}
          <div className="leading-tight">
            <div className="text-sm font-semibold">{settings.company_name}</div>
            <div className="font-mono text-[11px] text-stone-500" dir="ltr">
              {project.code}
            </div>
          </div>
        </div>
        <div className="pointer-events-auto flex flex-col items-end gap-2">
          <LangToggle className="shadow-sm" />
          {saving > 0 && <span className="chip bg-white/90">{t('saving')}</span>}
        </div>
      </div>

      {/* Camera presets */}
      <div className="absolute start-3 top-20 flex flex-col gap-1.5">
        {(['overview', 'front', 'top'] as const).map((p) => (
          <button key={p} className="btn-ghost btn-sm min-h-10 shadow-sm" onClick={() => viewRef.current?.setPreset(p)}>
            {t(p)}
          </button>
        ))}
        {canRender && (
          <button
            className="btn-brand btn-sm min-h-10 shadow-sm"
            onClick={() => {
              setSelectedId(null);
              setShowRender(true);
            }}
          >
            ✨ {t('realisticView')}
          </button>
        )}
        {/* TODO: optional first-person "walk" mode */}
      </div>

      <RenderModal
        open={showRender}
        onClose={() => setShowRender(false)}
        capture={() => takeSnapshot((sizes) => viewRef.current!.snapshot(sizes))}
        endpoint={`/ai/render/customer/${code}`}
        extraBody={{ selections }}
      />

      {readOnly && project.approval && (
        <div className="absolute inset-x-3 top-20 mx-auto max-w-md rounded-2xl bg-emerald-600 p-3 text-center text-sm text-white shadow-lg sm:top-3">
          ✓ {t('approvedOn')} {formatDate(project.approval.approved_at, lang)} — {t('readOnly')}{' '}
          <Link to={`/p/${project.code}/summary`} className="font-semibold underline">
            {t('printSummary')}
          </Link>
        </div>
      )}

      {showTip && !readOnly && (
        <div className="absolute inset-x-0 top-1/3 flex justify-center px-6">
          <div className="pointer-events-auto max-w-xs rounded-2xl bg-stone-900/90 p-4 text-center text-white shadow-xl">
            <div className="mb-3 text-3xl">👆</div>
            <p className="mb-3 text-sm">{t('tapTip')}</p>
            <button
              className="btn-brand btn-sm"
              onClick={() => {
                setShowTip(false);
                localStorage.setItem('tipSeen', '1');
              }}
            >
              {t('gotIt')}
            </button>
          </div>
        </div>
      )}

      {/* Slot panel: bottom sheet on mobile, side panel on desktop */}
      {selectedId && panelSlots.length > 0 && (
        <div className="absolute inset-x-0 bottom-[76px] max-h-[50vh] overflow-y-auto rounded-t-3xl bg-white p-4 shadow-2xl sm:inset-x-auto sm:bottom-[88px] sm:end-3 sm:top-3 sm:max-h-none sm:w-[380px] sm:rounded-3xl">
          <div className="mx-auto mb-2 h-1.5 w-10 rounded-full bg-stone-300 sm:hidden" />
          <div className="mb-3 flex items-center justify-between gap-2">
            <h2 className="text-lg font-semibold">{panelTitle}</h2>
            <button className="btn-ghost btn-sm min-h-9" onClick={() => setSelectedId(null)} aria-label={t('close')}>
              ✕
            </button>
          </div>
          <div className="space-y-5">
            {panelSlots.map(({ elementId, slot }) => {
              const cur = effectiveSelection(scene, catalog, selections, elementId, slot);
              const line = price.lines.find((l) => l.elementId === elementId && l.slotId === slot.id);
              return (
                <section key={slot.id}>
                  <div className="mb-2 flex items-baseline justify-between">
                    <h3 className="font-medium">{n(slot)}</h3>
                    {line && <span className="text-sm text-stone-600">{formatSAR(line.price, lang)}</span>}
                  </div>
                  <SlotPicker
                    slot={slot}
                    catalog={catalog}
                    current={cur}
                    isCustom={!!selections[selectionKey(elementId, slot.id)]}
                    readOnly={readOnly}
                    onPick={(sel) => pick(elementId, slot.id, sel)}
                    onReset={() => resetSlot(elementId, slot.id)}
                  />
                </section>
              );
            })}
          </div>
        </div>
      )}

      {/* AI helper */}
      {!readOnly && aiConfigured !== false && (
        <button
          className="absolute bottom-[90px] end-3 flex h-12 items-center gap-2 rounded-full bg-brand-600 px-4 text-sm font-medium text-white shadow-lg sm:bottom-[100px]"
          onClick={() => setShowAi(true)}
          style={{ display: selectedId ? 'none' : undefined }}
        >
          ✨ {t('aiHelper')}
        </button>
      )}

      {/* Price bar */}
      <div className="absolute inset-x-0 bottom-0 border-t border-stone-200 bg-white/95 px-4 pb-[max(env(safe-area-inset-bottom),12px)] pt-3 backdrop-blur sm:inset-x-3 sm:bottom-3 sm:rounded-2xl sm:border-0 sm:shadow-lg">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3">
          <button className="text-start" onClick={() => setShowBreakdown(true)}>
            <div className="text-xl font-semibold leading-tight">{formatSAR(price.total, lang)}</div>
            <div className="text-xs text-stone-500">
              {t('inclVat')} {formatSAR(price.vat, lang)} · <span className="underline">{t('seeBreakdown')}</span>
            </div>
          </button>
          {readOnly ? (
            <Link to={`/p/${project.code}/summary`} className="btn-ghost min-h-12">
              {t('printSummary')}
            </Link>
          ) : (
            <button className="btn-brand min-h-12 px-5" onClick={() => setShowApprove(true)}>
              {t('approveDesign')}
            </button>
          )}
        </div>
      </div>

      <Modal open={showBreakdown} onClose={() => setShowBreakdown(false)} title={t('breakdown')} wide>
        <BreakdownTable price={price} />
        {!readOnly && Object.keys(selections).length > 0 && (
          <button className="btn-ghost mt-4 w-full" onClick={() => void resetAll()}>
            ↺ {t('resetAll')}
          </button>
        )}
      </Modal>

      <ApproveModal
        open={showApprove}
        onClose={() => setShowApprove(false)}
        code={project.code}
        priceNode={<BreakdownTable price={price} compact />}
        onApproved={(approval) => {
          setProject({ ...project, status: 'approved', approval });
          setShowApprove(false);
          setSelectedId(null);
        }}
      />

      <Modal open={showAi} onClose={() => setShowAi(false)} title={`✨ ${t('aiHelper')}`}>
        <div className="h-[60vh]">
          <AiChat
            placeholder={t('aiPlaceholder')}
            configured={aiConfigured}
            turns={turns}
            setTurns={(fn) => setTurns(fn)}
            onSend={async (history) => {
              const before = selections;
              const r = await api<{ text: string; chips: string[]; selections: ({ elementId: string; slotId: string } & SelectionRef)[] }>(
                `/ai/customer/${code}`,
                { body: { messages: history.map((h) => ({ role: h.role, content: h.content })), selections, lang } },
              );
              if (r.selections.length === 0) return { text: r.text, chips: r.chips };
              const next = { ...before };
              for (const s of r.selections) {
                if (!findSlot(scene, s.elementId, s.slotId)) continue;
                next[selectionKey(s.elementId, s.slotId)] = { materialId: s.materialId, variantId: s.variantId };
                void saveSelection(s.elementId, s.slotId, { materialId: s.materialId, variantId: s.variantId });
              }
              setSelections(next);
              const id = Date.now();
              undoStack.current.set(id, before);
              return { text: r.text, chips: r.chips, undoId: id };
            }}
            onUndo={(id) => {
              const prev = undoStack.current.get(id);
              if (prev) restoreSelections(prev);
            }}
          />
        </div>
      </Modal>
    </div>
  );
}

function ApproveModal({
  open,
  onClose,
  code,
  priceNode,
  onApproved,
}: {
  open: boolean;
  onClose: () => void;
  code: string;
  priceNode: React.ReactNode;
  onApproved: (a: NonNullable<PublicProject['approval']>) => void;
}) {
  const { t } = useT();
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  async function approve() {
    setBusy(true);
    setErr(null);
    try {
      const r = await api<{ approval: NonNullable<PublicProject['approval']> }>(`/public/projects/${code}/approve`, { body: { customerName: name } });
      onApproved(r.approval);
    } catch (e) {
      setErr(e instanceof ApiError && e.code === 'unavailable_materials' ? t('unavailableMaterials') : t('error'));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={t('approveTitle')} wide>
      <p className="mb-4 text-sm text-stone-600">{t('approveExplain')}</p>
      {priceNode}
      <div className="mt-5">
        <label className="label">{t('typeName')}</label>
        <input className="input py-3 text-base" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
      </div>
      {err && <p className="mt-2 text-sm text-red-600">{err}</p>}
      <button className="btn-brand mt-4 w-full py-3.5 text-base" disabled={busy || name.trim().length < 2} onClick={() => void approve()}>
        {busy ? t('loading') : t('confirmApprove')}
      </button>
    </Modal>
  );
}

/** Customers can only pick things that have at least one customer-editable slot. */
function isSelectable(scene: PublicProject['scene'], id: string): boolean {
  if (id.startsWith('room:')) {
    const key = id.slice(5) as keyof typeof scene.room.surfaces;
    return !!scene.room.surfaces[key]?.customerEditable;
  }
  return !!scene.elements.find((e) => e.id === id)?.slots.some((s) => s.customerEditable);
}
