import { useState } from 'react';
import { ELEMENT_SPECS, makeSlot } from '../../../../shared/elements';
import { newId, type SceneAction } from '../../../../shared/sceneOps';

type ElementChanges = Extract<SceneAction, { type: 'update_element' }>['input']['changes'];
import type { SceneElement, SurfaceKey } from '../../../../shared/types';
import { useT } from '../../lib/i18n';
import { NumField } from './fields';
import { SlotConfig, updateSlot } from './SlotConfig';
import { useEditor } from './store';

export function PropertiesPanel() {
  const { t } = useT();
  const selectedId = useEditor((s) => s.selectedId);
  const scene = useEditor((s) => s.scene);
  if (!selectedId) return <p className="text-sm text-stone-500">{t('selectSomething')}</p>;
  if (selectedId.startsWith('room:')) {
    const key = selectedId.slice(5) as SurfaceKey;
    return <SlotConfig elementId="room" surfaceKey={key} slot={scene.room.surfaces[key]} />;
  }
  const el = scene.elements.find((e) => e.id === selectedId);
  if (!el) return <p className="text-sm text-stone-500">{t('selectSomething')}</p>;
  return <ElementProps el={el} />;
}

function ElementProps({ el }: { el: SceneElement }) {
  const { t, lang } = useT();
  const dispatch = useEditor((s) => s.dispatch);
  const mutate = useEditor((s) => s.mutate);
  const select = useEditor((s) => s.select);
  const locked = useEditor((s) => s.locked);
  const spec = ELEMENT_SPECS[el.type];
  const update = (changes: ElementChanges) =>
    dispatch({ type: 'update_element', input: { elementId: el.id, changes } });
  const setParam = (k: string, v: number) => update({ params: { [k]: v } });

  return (
    <fieldset disabled={locked} className="space-y-4">
      <div className="grid grid-cols-2 gap-2">
        <div>
          <label className="label">{t('nameEn')}</label>
          <input className="input py-1.5" dir="ltr" defaultValue={el.name_en} key={`en-${el.id}-${el.name_en}`} onBlur={(e) => e.target.value !== el.name_en && update({ name_en: e.target.value })} />
        </div>
        <div>
          <label className="label">{t('nameAr')}</label>
          <input className="input py-1.5" dir="rtl" defaultValue={el.name_ar} key={`ar-${el.id}-${el.name_ar}`} onBlur={(e) => e.target.value !== el.name_ar && update({ name_ar: e.target.value })} />
        </div>
      </div>
      <div className="text-xs text-stone-500">{lang === 'ar' ? spec.name_ar : spec.name_en}</div>

      <div className="grid grid-cols-3 gap-2">
        <NumField label={t('width')} value={el.params.width} step={0.05} min={0.05} onChange={(v) => setParam('width', v)} />
        <NumField label={t('height')} value={el.params.height} step={0.05} min={0.01} onChange={(v) => setParam('height', v)} />
        <NumField label={t('depth')} value={el.params.depth} step={0.01} min={0.01} onChange={(v) => setParam('depth', v)} />
        {spec.extraParams.map((p) => (
          <NumField key={p.key} label={lang === 'ar' ? p.ar : p.en} value={el.params[p.key] ?? 0} step={p.step} min={p.min} max={p.max} onChange={(v) => setParam(p.key, v)} />
        ))}
      </div>

      <div className="grid grid-cols-4 gap-2">
        <NumField label="X" value={el.position[0]} step={0.05} onChange={(v) => update({ position: [v, el.position[1], el.position[2]] })} />
        <NumField label="Z" value={el.position[2]} step={0.05} onChange={(v) => update({ position: [el.position[0], el.position[1], v] })} />
        <NumField label={t('elevation')} value={el.position[1]} step={0.05} onChange={(v) => update({ position: [el.position[0], v, el.position[2]] })} />
        <NumField label="°" value={el.rotationY} step={90} onChange={(v) => update({ rotationY: v })} />
      </div>

      <div className="flex flex-wrap gap-2">
        <button className="btn-ghost btn-sm" onClick={() => update({ rotationY: (((el.rotationY + 90) % 360) + 360) % 360 })}>
          ⟳ {t('rotate')}
        </button>
        <button
          className="btn-ghost btn-sm"
          onClick={() => {
            const id = newId('el');
            mutate((s) => ({ ...s, elements: [...s.elements, { ...structuredClone(el), id, position: [el.position[0] + 0.2, el.position[1], el.position[2] + 0.2] }] }));
            select(id);
          }}
        >
          ⧉ {t('duplicate')}
        </button>
        <button
          className="btn-ghost btn-sm text-red-600"
          onClick={() => {
            dispatch({ type: 'remove_element', input: { elementId: el.id } });
            select(null);
          }}
        >
          🗑 {t('delete')}
        </button>
      </div>

      {el.type === 'custom_glb' && <GlbSlots el={el} />}

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t('slots')}</h3>
        {el.slots.map((s) => (
          <SlotConfig key={s.id} elementId={el.id} slot={s} />
        ))}
      </section>
    </fieldset>
  );
}

function GlbSlots({ el }: { el: SceneElement }) {
  const { t, n } = useT();
  const mutate = useEditor((s) => s.mutate);
  const info = useEditor((s) => s.meshInfo[el.id]) ?? [];
  const [name, setName] = useState('');
  const map = el.meshSlots ?? {};

  const setMapping = (mesh: string, slotId: string) =>
    mutate((s) => {
      const meshSlots = { ...map };
      if (slotId) meshSlots[mesh] = slotId;
      else delete meshSlots[mesh];
      let next = { ...s, elements: s.elements.map((e) => (e.id === el.id ? { ...e, meshSlots } : e)) };
      // area of each slot = sum of its mapped meshes' surface area
      for (const slot of el.slots) {
        const area = info.filter((m) => meshSlots[m.name] === slot.id).reduce((a, m) => a + m.area, 0);
        next = updateSlot(next, el.id, slot.id, undefined, { areaM2: area > 0 ? Math.round(area * 100) / 100 : undefined });
      }
      return next;
    });

  return (
    <section className="space-y-2 rounded-xl bg-stone-50 p-2">
      <h3 className="text-sm font-semibold">{t('meshMapping')}</h3>
      {info.length === 0 && <p className="text-xs text-stone-500">{t('loading')}</p>}
      {info.map((m) => (
        <div key={m.name} className="flex items-center gap-2 text-xs">
          <span className="min-w-0 flex-1 truncate font-mono" title={m.name}>
            {m.name} <span className="text-stone-400">({m.area.toFixed(2)} m²)</span>
          </span>
          <select className="input w-32 py-1 text-xs" value={map[m.name] ?? ''} onChange={(e) => setMapping(m.name, e.target.value)}>
            <option value="">—</option>
            {el.slots.map((s) => (
              <option key={s.id} value={s.id}>
                {n(s)}
              </option>
            ))}
          </select>
        </div>
      ))}
      <div className="flex gap-2">
        <input className="input py-1 text-xs" placeholder={t('name')} value={name} onChange={(e) => setName(e.target.value)} />
        <button
          className="btn-ghost btn-sm"
          disabled={!name.trim()}
          onClick={() => {
            const id = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 30) || newId('slot');
            if (el.slots.some((s) => s.id === id)) return;
            mutate((s) => ({
              ...s,
              elements: s.elements.map((e) => (e.id === el.id ? { ...e, slots: [...e.slots, { ...makeSlot(id), name_en: name.trim(), name_ar: name.trim() }] } : e)),
            }));
            setName('');
          }}
        >
          + {t('addSlot')}
        </button>
      </div>
    </section>
  );
}
