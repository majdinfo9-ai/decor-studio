import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { computePrice, formatSAR } from '../../../../shared/pricing';
import { effectiveSelection } from '../../../../shared/selection';
import type { Catalog, ProjectStatus, Scene, Selections, Settings, Slot } from '../../../../shared/types';
import { LangToggle, Spinner, StatusBadge, useToast } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useStaff } from '../../lib/auth';
import { useT } from '../../lib/i18n';
import { SceneView, type SceneViewHandle } from '../../three/SceneView';
import { RenderModal, takeSnapshot } from '../../components/RenderModal';
import { AiPanel, type AiPanelHandle } from './AiPanel';
import { LibraryPanel } from './LibraryPanel';
import { PhotosPanel, type Photo } from './PhotosPanel';
import { PlanEditor } from './PlanEditor';
import { PropertiesPanel } from './PropertiesPanel';
import { RoomPanel } from './RoomPanel';
import { ShareModal } from './ShareModal';
import { CustomerChoicesContext } from './customerChoices';
import { useEditor } from './store';

type Tab = 'room' | 'library' | 'props' | 'photos' | 'ai';

interface ProjectDetail {
  id: string;
  code: string;
  customer_name: string;
  status: ProjectStatus;
  scene: Scene;
}

export default function Editor() {
  const { projectId = '' } = useParams();
  const user = useStaff();
  const { t, lang } = useT();
  const toast = useToast((s) => s.show);
  const [project, setProject] = useState<ProjectDetail | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [selectedPhotos, setSelectedPhotos] = useState<string[]>([]);
  const [tab, setTab] = useState<Tab>('room');
  const [view, setView] = useState<'3d' | '2d'>('3d');
  const [drawing, setDrawing] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [showRender, setShowRender] = useState(false);
  const [saveState, setSaveState] = useState<'saved' | 'saving' | 'dirty' | 'error'>('saved');
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);
  const [aiPhotos, setAiPhotos] = useState(false);
  const [canRender, setCanRender] = useState(false);
  const [selections, setSelections] = useState<Selections>({});
  const [showCustomer, setShowCustomer] = useState(true);
  const viewRef = useRef<SceneViewHandle>(null);
  const aiRef = useRef<AiPanelHandle>(null);

  const scene = useEditor((s) => s.scene);
  const catalog = useEditor((s) => s.catalog);
  const selectedId = useEditor((s) => s.selectedId);
  const locked = useEditor((s) => s.locked);
  const canUndo = useEditor((s) => s.history.length > 0);
  const canRedo = useEditor((s) => s.future.length > 0);
  const { undo, redo, select, begin, transient, init, setMeshInfo } = useEditor.getState();

  // Selecting an element (by click or after adding it) brings its properties into view.
  useEffect(() => {
    if (selectedId) setTab((cur) => (cur === 'ai' || cur === 'photos' ? cur : 'props'));
  }, [selectedId]);

  useEffect(() => {
    if (!user) return;
    Promise.all([
      api<{ project: ProjectDetail; photos: Photo[]; selections: Selections }>(`/projects/${projectId}`),
      api<{ catalog: Catalog }>('/catalog'),
      api<{ settings: Settings }>('/settings'),
    ])
      .then(([p, c, s]) => {
        init(p.project.id, p.project.scene, p.project.status === 'approved', c.catalog);
        setProject(p.project);
        setPhotos(p.photos);
        setSelections(p.selections ?? {});
        setSettings(s.settings);
      })
      .catch(() => toast(t('error'), 'error'));
    api<{ configured: boolean; photos?: boolean }>('/ai/status')
      .then((r) => {
        setAiConfigured(r.configured);
        setAiPhotos(!!r.photos);
      })
      .catch(() => setAiConfigured(false));
    api<{ engine: string | null }>('/ai/render/status')
      .then((r) => setCanRender(!!r.engine))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [projectId, user]);

  // Keep the customer's choices and the approval status in sync while the editor is open.
  useEffect(() => {
    if (!user) return;
    const id = setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      api<{ project: ProjectDetail; selections: Selections }>(`/projects/${projectId}`)
        .then((p) => {
          setSelections((cur) => (JSON.stringify(cur) === JSON.stringify(p.selections) ? cur : p.selections));
          setProject((cur) => (cur && cur.status !== p.project.status ? { ...cur, status: p.project.status } : cur));
          const st = useEditor.getState();
          const approved = p.project.status === 'approved';
          if (st.locked !== approved) useEditor.setState({ locked: approved });
        })
        .catch(() => {});
    }, 10000);
    return () => clearInterval(id);
  }, [projectId, user]);

  // Debounced autosave
  const lastSaved = useRef<Scene | null>(null);
  useEffect(() => {
    if (!project || locked) return;
    if (lastSaved.current === null) {
      lastSaved.current = scene;
      return;
    }
    if (lastSaved.current === scene) return;
    setSaveState('dirty');
    const id = setTimeout(async () => {
      setSaveState('saving');
      try {
        await api(`/projects/${project.id}/scene`, { method: 'PUT', body: { scene } });
        lastSaved.current = scene;
        setSaveState('saved');
      } catch (e) {
        setSaveState('error');
        if (e instanceof ApiError && e.code === 'project_approved') toast(t('approvedLocked'), 'error');
      }
    }, 900);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scene, project, locked]);

  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (saveState === 'dirty' || saveState === 'saving') e.preventDefault();
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [saveState]);

  // Keyboard shortcuts
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.closest('input, textarea, select')) return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        redo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId && !selectedId.startsWith('room:')) {
        useEditor.getState().dispatch({ type: 'remove_element', input: { elementId: selectedId } });
        select(null);
      } else if (e.key.toLowerCase() === 'r' && selectedId && !selectedId.startsWith('room:')) {
        const el = useEditor.getState().scene.elements.find((x) => x.id === selectedId);
        if (el) useEditor.getState().dispatch({ type: 'update_element', input: { elementId: el.id, changes: { rotationY: (el.rotationY + 90) % 360 } } });
      }
    };
    window.addEventListener('keydown', h);
    return () => window.removeEventListener('keydown', h);
  }, [undo, redo, select, selectedId]);

  const resolve = useCallback(
    (elementId: string, slot: Slot) => {
      if (!catalog) return null;
      const sel = showCustomer ? effectiveSelection(scene, catalog, selections, elementId, slot) : slot.default;
      return sel ? (catalog.variants.find((v) => v.id === sel.variantId) ?? null) : null;
    },
    [catalog, scene, selections, showCustomer],
  );

  const price = useMemo(() => (catalog && settings ? computePrice(scene, catalog, showCustomer ? selections : {}, settings.vat_rate) : null), [scene, catalog, settings, selections, showCustomer]);

  if (!user || !project || !catalog) return <Spinner label={t('loading')} />;

  async function share() {
    if (!project) return;
    try {
      const r = await api<{ status: ProjectStatus }>(`/projects/${project.id}/share`, { method: 'POST' });
      setProject({ ...project, status: r.status });
      setShareOpen(true);
    } catch {
      toast(t('error'), 'error');
    }
  }

  const tabs: { id: Tab; label: string }[] = [
    { id: 'room', label: t('roomTab') },
    { id: 'library', label: t('elementsTab') },
    { id: 'props', label: t('propsTab') },
    { id: 'photos', label: `${t('photosTab')}${photos.length ? ` (${photos.length})` : ''}` },
    { id: 'ai', label: `✨ ${t('aiTab')}` },
  ];

  return (
    <CustomerChoicesContext.Provider value={selections}>
    <div className="flex h-full flex-col bg-stone-100">
      <header className="flex flex-wrap items-center gap-2 border-b border-stone-200 bg-white px-3 py-2">
        <Link to="/admin/projects" className="btn-ghost btn-sm">
          ← {t('backToProjects')}
        </Link>
        <div className="me-2 leading-tight">
          <div className="text-sm font-semibold">{project.customer_name || '—'}</div>
          <div className="font-mono text-[11px] text-stone-500" dir="ltr">
            {project.code}
          </div>
        </div>
        <StatusBadge status={project.status} />
        <div className="flex gap-1">
          <button className="btn-ghost btn-sm" onClick={undo} disabled={!canUndo || locked} title="Ctrl+Z">
            ↶ <span className="hidden sm:inline">{t('undo')}</span>
          </button>
          <button className="btn-ghost btn-sm" onClick={redo} disabled={!canRedo || locked} title="Ctrl+Shift+Z">
            ↷ <span className="hidden sm:inline">{t('redo')}</span>
          </button>
        </div>
        <span className={`text-xs ${saveState === 'error' ? 'text-red-600' : 'text-stone-500'}`}>
          {saveState === 'saved' ? `✓ ${t('saved')}` : saveState === 'saving' ? t('saving') : saveState === 'dirty' ? t('unsaved') : t('error')}
        </span>
        <div className="ms-auto flex flex-wrap items-center gap-1">
          <div className="flex rounded-lg bg-stone-100 p-0.5">
            <button className={`rounded-md px-3 py-1 text-xs font-medium ${view === '3d' ? 'bg-white shadow' : ''}`} onClick={() => setView('3d')}>
              {t('view3d')}
            </button>
            <button className={`rounded-md px-3 py-1 text-xs font-medium ${view === '2d' ? 'bg-white shadow' : ''}`} onClick={() => setView('2d')}>
              {t('view2d')}
            </button>
          </div>
          {Object.keys(selections).length > 0 && (
            <div className="flex rounded-lg bg-amber-50 p-0.5 ring-1 ring-amber-200">
              <button className={`rounded-md px-3 py-1 text-xs font-medium ${showCustomer ? 'bg-white shadow' : ''}`} onClick={() => setShowCustomer(true)}>
                {t('customerChoices')} ({Object.keys(selections).length})
              </button>
              <button className={`rounded-md px-3 py-1 text-xs font-medium ${!showCustomer ? 'bg-white shadow' : ''}`} onClick={() => setShowCustomer(false)}>
                {t('designDefaults')}
              </button>
            </div>
          )}
          {view === '3d' && (
            <>
              <button className="btn-ghost btn-sm" onClick={() => viewRef.current?.setPreset('overview')}>
                {t('overview')}
              </button>
              <button className="btn-ghost btn-sm" onClick={() => viewRef.current?.setPreset('top')}>
                {t('viewTop')}
              </button>
              {canRender && (
                <button className="btn-ghost btn-sm" onClick={() => setShowRender(true)}>
                  ✨ {t('realisticView')}
                </button>
              )}
            </>
          )}
          <LangToggle />
          <button className="btn-brand btn-sm" onClick={() => void share()}>
            {t('share')}
          </button>
        </div>
      </header>

      {locked && <div className="bg-emerald-600 px-3 py-1.5 text-center text-xs text-white">{t('approvedLocked')}</div>}

      <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
        <div className="relative h-[52vh] shrink-0 lg:h-auto lg:flex-1">
          {view === '3d' ? (
            <SceneView
              ref={viewRef}
              scene={scene}
              resolve={resolve}
              selectedId={selectedId}
              editable={!locked}
              onSelect={(id) => {
                select(id);
                if (id) setTab('props');
              }}
              onMoveStart={() => begin()}
              onMove={(id, position, rotationY) =>
                transient((s) => ({ ...s, elements: s.elements.map((e) => (e.id === id ? { ...e, position, rotationY } : e)) }))
              }
              onMeshInfo={setMeshInfo}
            />
          ) : (
            <PlanEditor drawing={drawing} onDrawingDone={() => setDrawing(false)} />
          )}
          {price && (
            <div className="pointer-events-none absolute bottom-3 start-3 rounded-xl bg-white/90 px-3 py-2 text-xs shadow">
              <div className="font-semibold">{formatSAR(price.total, lang)}</div>
              <div className="text-stone-500">
                {t('inclVat')} {formatSAR(price.vat, lang)}
              </div>
            </div>
          )}
        </div>

        <aside className="flex min-h-0 flex-1 flex-col border-stone-200 bg-white lg:w-[400px] lg:flex-none lg:border-s">
          <nav className="flex gap-1 overflow-x-auto border-b border-stone-200 p-1.5">
            {tabs.map((x) => (
              <button
                key={x.id}
                onClick={() => setTab(x.id)}
                className={`whitespace-nowrap rounded-lg px-3 py-2 text-xs font-medium ${tab === x.id ? 'bg-stone-900 text-white' : 'text-stone-700 hover:bg-stone-100'}`}
              >
                {x.label}
              </button>
            ))}
          </nav>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {tab === 'room' && (
              <RoomPanel
                onDraw={() => {
                  setView('2d');
                  setDrawing(true);
                }}
              />
            )}
            {tab === 'library' && <LibraryPanel />}
            {tab === 'props' && <PropertiesPanel />}
            {tab === 'photos' && (
              <PhotosPanel
                projectId={project.id}
                photos={photos}
                setPhotos={setPhotos}
                selected={selectedPhotos}
                setSelected={setSelectedPhotos}
                canAssist={aiPhotos}
                onAssist={() => {
                  setTab('ai');
                  const chosen = photos.filter((p) => selectedPhotos.includes(p.id));
                  setTimeout(() => aiRef.current?.photoAssist(chosen), 50);
                }}
              />
            )}
            <div className={tab === 'ai' ? '' : 'hidden'}>
              <AiPanel ref={aiRef} projectId={project.id} configured={aiConfigured} />
            </div>
          </div>
        </aside>
      </div>

      <RenderModal
        open={showRender}
        onClose={() => setShowRender(false)}
        capture={() => {
          select(null);
          return new Promise((res) => setTimeout(res, 60)).then(() => takeSnapshot((sizes) => viewRef.current!.snapshot(sizes)));
        }}
        endpoint="/ai/render/designer"
        extraBody={{ projectId: project.id, scene }}
      />
      <ShareModal open={shareOpen} onClose={() => setShareOpen(false)} code={project.code} />
    </div>
    </CustomerChoicesContext.Provider>
  );
}
