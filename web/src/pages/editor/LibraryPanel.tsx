import { useState } from 'react';
import { ELEMENT_SPECS } from '../../../../shared/elements';
import { applyAction, newId, type SceneAction } from '../../../../shared/sceneOps';
import type { ElementType, Scene } from '../../../../shared/types';
import { useToast } from '../../components/ui';
import { api } from '../../lib/api';
import { useT } from '../../lib/i18n';
import { useEditor } from './store';

const ICONS: Record<ElementType, string> = {
  cabinet_base: '▭',
  cabinet_wall: '▔',
  tall_unit: '▯',
  wall_panel: '▥',
  shelf: '☰',
  door: '🚪',
  table: '┳',
  custom_glb: '⬢',
};

/** New elements inherit slot settings from the most recent element that has a slot with the same id. */
function inheritSlots(scene: Scene, elementId: string): Scene {
  const el = scene.elements.find((e) => e.id === elementId);
  if (!el) return scene;
  const others = scene.elements.filter((e) => e.id !== elementId).reverse();
  const slots = el.slots.map((s) => {
    const src = others.flatMap((o) => o.slots).find((x) => x.id === s.id && x.allowedMaterialIds.length > 0);
    return src ? { ...s, allowedMaterialIds: src.allowedMaterialIds, allowedVariantIds: src.allowedVariantIds, default: src.default, customerEditable: src.customerEditable } : s;
  });
  return { ...scene, elements: scene.elements.map((e) => (e.id === elementId ? { ...e, slots } : e)) };
}

export function LibraryPanel() {
  const { t, lang } = useT();
  const toast = useToast((s) => s.show);
  const mutate = useEditor((s) => s.mutate);
  const select = useEditor((s) => s.select);
  const catalog = useEditor((s) => s.catalog);
  const locked = useEditor((s) => s.locked);
  const [uploading, setUploading] = useState(false);

  function add(type: ElementType, glbKey?: string) {
    const id = newId('el');
    mutate((s) => {
      const xs = s.room.floor.map((p) => p[0]);
      const zs = s.room.floor.map((p) => p[1]);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
      const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
      const action: SceneAction = { type: 'add_element', input: { id, type, position: [+cx.toFixed(2), ELEMENT_SPECS[type].elevation, +cz.toFixed(2)], glbKey } };
      return inheritSlots(applyAction(s, action, catalog ?? undefined), id);
    });
    select(id);
  }

  async function uploadGlb(file: File) {
    setUploading(true);
    try {
      const form = new FormData();
      form.append('kind', 'model');
      form.append('file', new File([file], file.name, { type: 'model/gltf-binary' }));
      const r = await api<{ key: string }>('/files', { form });
      add('custom_glb', r.key);
    } catch {
      toast(t('error'), 'error');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="space-y-3">
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(ELEMENT_SPECS) as ElementType[])
          .filter((k) => k !== 'custom_glb')
          .map((type) => {
            const spec = ELEMENT_SPECS[type];
            return (
              <button key={type} disabled={locked} onClick={() => add(type)} className="flex flex-col items-start gap-1 rounded-xl bg-white p-3 text-start ring-1 ring-stone-200 hover:ring-stone-500 disabled:opacity-50">
                <span className="text-2xl leading-none">{ICONS[type]}</span>
                <span className="text-sm font-medium">{lang === 'ar' ? spec.name_ar : spec.name_en}</span>
                <span className="text-[11px] text-stone-500" dir="ltr">
                  {spec.params.width}×{spec.params.height}×{spec.params.depth} m
                </span>
              </button>
            );
          })}
      </div>
      <label className={`btn-ghost w-full cursor-pointer ${locked ? 'pointer-events-none opacity-50' : ''}`}>
        ⬢ {uploading ? t('loading') : t('uploadGlb')}
        <input type="file" accept=".glb,model/gltf-binary" hidden onChange={(e) => e.target.files?.[0] && void uploadGlb(e.target.files[0])} />
      </label>
    </div>
  );
}
