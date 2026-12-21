import { useContext, useState } from 'react';
import { makeSlot } from '../../../../shared/elements';
import { elementSlotArea, roomSurfaceArea } from '../../../../shared/geometry';
import { formatSAR } from '../../../../shared/pricing';
import { effectiveSelection } from '../../../../shared/selection';
import { selectionKey } from '../../../../shared/types';
import type { Slot, SurfaceKey } from '../../../../shared/types';
import { Swatch } from '../../components/Swatch';
import { useT } from '../../lib/i18n';
import { CustomerChoicesContext } from './customerChoices';
import { useEditor } from './store';

interface Props {
  elementId: string;
  slot: Slot | undefined;
  surfaceKey?: SurfaceKey;
}

/** Allowed options per slot: materials, optional color narrowing, default, customer-editable, area override. */
export function SlotConfig({ elementId, slot, surfaceKey }: Props) {
  const { t, n, lang } = useT();
  const [open, setOpen] = useState(!slot?.default);
  const catalog = useEditor((s) => s.catalog);
  const scene = useEditor((s) => s.scene);
  const dispatch = useEditor((s) => s.dispatch);
  const mutate = useEditor((s) => s.mutate);
  const locked = useEditor((s) => s.locked);
  const choices = useContext(CustomerChoicesContext);
  if (!catalog) return null;

  if (!slot) {
    if (!surfaceKey) return null;
    return (
      <div className="flex items-center justify-between rounded-xl p-2 ring-1 ring-dashed ring-stone-300">
        <span className="text-sm">{n(makeSlot(surfaceKey))}</span>
        <button
          className="btn-ghost btn-sm"
          disabled={locked}
          onClick={() => mutate((s) => ({ ...s, room: { ...s.room, surfaces: { ...s.room.surfaces, [surfaceKey]: makeSlot(surfaceKey) } } }))}
        >
          + {t('enableSurface')}
        </button>
      </div>
    );
  }

  const el = scene.elements.find((e) => e.id === elementId);
  const autoArea = surfaceKey ? roomSurfaceArea(scene.room, surfaceKey) : el ? elementSlotArea(el, { id: slot.id }) : 0;
  const area = slot.areaM2 && slot.areaM2 > 0 ? slot.areaM2 : autoArea;
  const defMat = slot.default ? catalog.materials.find((m) => m.id === slot.default!.materialId) : null;
  const defVar = slot.default ? catalog.variants.find((v) => v.id === slot.default!.variantId) : null;
  const linePrice = defMat && defVar ? area * (defMat.base_price_per_m2 + defVar.price_modifier_per_m2) : 0;

  const custSel =
    choices[selectionKey(elementId, slot.id)] ? effectiveSelection(scene, catalog, choices, elementId, slot) : null;
  const custVar = custSel && custSel.variantId !== slot.default?.variantId ? catalog.variants.find((v) => v.id === custSel.variantId) : null;
  const custMat = custVar ? catalog.materials.find((m) => m.id === custVar.material_id) : null;

  const setAllowed = (materialIds: string[], variantIds: string[] | null) =>
    dispatch({ type: 'set_allowed_options', input: { elementId, slotId: slot.id, allowedMaterialIds: materialIds, allowedVariantIds: variantIds } });

  const toggleMaterial = (id: string) => {
    const has = slot.allowedMaterialIds.includes(id);
    const mats = has ? slot.allowedMaterialIds.filter((m) => m !== id) : [...slot.allowedMaterialIds, id];
    let vars = slot.allowedVariantIds;
    if (vars && !has) vars = [...vars, ...catalog.variants.filter((v) => v.material_id === id && v.active).map((v) => v.id)];
    setAllowed(mats, vars);
  };

  const toggleVariant = (id: string) => {
    const allIds = catalog.variants.filter((v) => slot.allowedMaterialIds.includes(v.material_id)).map((v) => v.id);
    const cur = slot.allowedVariantIds ?? allIds;
    const next = cur.includes(id) ? cur.filter((v) => v !== id) : [...cur, id];
    setAllowed(slot.allowedMaterialIds, next.length === allIds.length ? null : next);
  };

  const combos = slot.allowedMaterialIds.flatMap((mid) => {
    const m = catalog.materials.find((x) => x.id === mid);
    if (!m) return [];
    return catalog.variants
      .filter((v) => v.material_id === mid && (slot.allowedVariantIds === null || slot.allowedVariantIds.includes(v.id)))
      .map((v) => ({ m, v }));
  });

  return (
    <details
      className="group rounded-xl ring-1 ring-stone-200 open:ring-stone-400"
      open={open}
      onToggle={(e) => setOpen((e.currentTarget as HTMLDetailsElement).open)}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 p-2">
        <Swatch variant={defVar} size={28} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-medium">{n(slot)}</div>
          <div className="truncate text-xs text-stone-500">
            {defMat ? `${n(defMat)} / ${n(defVar)}` : '—'} · {area.toFixed(2)} m² · {formatSAR(linePrice, lang)}
          </div>
          {custVar && custMat && (
            <div className="mt-0.5 flex items-center gap-1 truncate text-xs font-medium text-amber-700">
              <Swatch variant={custVar} size={14} />
              {t('customerChose')}: {n(custMat)} / {n(custVar)}
            </div>
          )}
        </div>
        <span className={`chip ${slot.customerEditable ? 'bg-emerald-100 text-emerald-800' : ''}`}>
          {slot.allowedMaterialIds.length}
          {slot.customerEditable ? ' ✎' : ' 🔒'}
        </span>
      </summary>
      <fieldset disabled={locked} className="space-y-3 border-t border-stone-100 p-2">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={slot.customerEditable}
            onChange={(e) => dispatch({ type: 'set_allowed_options', input: { elementId, slotId: slot.id, allowedMaterialIds: slot.allowedMaterialIds, customerEditable: e.target.checked } })}
          />
          {t('customerCanEdit')}
        </label>

        <div>
          <div className="label">{t('allowedMaterials')}</div>
          <div className="space-y-2">
            {catalog.categories.map((c) => {
              const mats = catalog.materials.filter((m) => m.category_id === c.id && (m.active || slot.allowedMaterialIds.includes(m.id)));
              if (!mats.length) return null;
              return (
                <div key={c.id}>
                  <div className="text-[11px] uppercase text-stone-400">{n(c)}</div>
                  <div className="flex flex-wrap gap-1">
                    {mats.map((m) => {
                      const on = slot.allowedMaterialIds.includes(m.id);
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => toggleMaterial(m.id)}
                          className={`rounded-full px-2.5 py-1 text-xs ring-1 ${on ? 'bg-stone-900 text-white ring-stone-900' : 'bg-white ring-stone-300'} ${!m.active ? 'line-through' : ''}`}
                        >
                          {n(m)}
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {slot.allowedMaterialIds.length > 0 && (
          <div>
            <div className="mb-1 flex items-center justify-between">
              <span className="label !mb-0">{t('allowedColors')}</span>
              <label className="flex items-center gap-1 text-xs">
                <input type="checkbox" checked={slot.allowedVariantIds === null} onChange={(e) => setAllowed(slot.allowedMaterialIds, e.target.checked ? null : catalog.variants.filter((v) => slot.allowedMaterialIds.includes(v.material_id)).map((v) => v.id))} />
                {t('allColors')}
              </label>
            </div>
            {slot.allowedVariantIds !== null && (
              <div className="space-y-1">
                {slot.allowedMaterialIds.map((mid) => {
                  const m = catalog.materials.find((x) => x.id === mid);
                  return (
                    <div key={mid} className="flex flex-wrap items-center gap-1">
                      <span className="w-20 truncate text-[11px] text-stone-500">{n(m)}</span>
                      {catalog.variants
                        .filter((v) => v.material_id === mid)
                        .map((v) => {
                          const on = slot.allowedVariantIds!.includes(v.id);
                          return (
                            <button key={v.id} type="button" title={n(v)} onClick={() => toggleVariant(v.id)} className={`rounded-lg p-0.5 ring-2 ${on ? 'ring-stone-900' : 'opacity-40 ring-transparent'}`}>
                              <Swatch variant={v} size={24} />
                            </button>
                          );
                        })}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <div>
          <label className="label">{t('defaultChoice')}</label>
          <select
            className="input py-1.5"
            value={slot.default ? `${slot.default.materialId}|${slot.default.variantId}` : ''}
            onChange={(e) => {
              const [materialId, variantId] = e.target.value.split('|');
              if (materialId && variantId) dispatch({ type: 'set_slot_material', input: { elementId, slotId: slot.id, materialId, variantId } });
            }}
          >
            <option value="">—</option>
            {combos.map(({ m, v }) => (
              <option key={v.id} value={`${m.id}|${v.id}`}>
                {n(m)} / {n(v)} — {formatSAR(m.base_price_per_m2 + v.price_modifier_per_m2, lang)}
                {t('perM2')}
              </option>
            ))}
          </select>
        </div>

        <div className="flex items-end gap-2">
          <div className="flex-1">
            <label className="label">
              {t('areaOverride')} ({t('auto')}: {autoArea.toFixed(2)})
            </label>
            <input
              className="input py-1.5"
              type="number"
              min={0}
              step={0.01}
              placeholder={t('auto')}
              defaultValue={slot.areaM2 ?? ''}
              key={`${slot.id}-${slot.areaM2 ?? ''}`}
              onBlur={(e) => {
                const v = e.target.value === '' ? undefined : Number(e.target.value);
                if (v === slot.areaM2) return;
                mutate((s) => updateSlot(s, elementId, slot.id, surfaceKey, { areaM2: v && v > 0 ? v : undefined }));
              }}
            />
          </div>
          {surfaceKey && (
            <button
              className="btn-ghost btn-sm text-red-600"
              onClick={() =>
                mutate((s) => {
                  const surfaces = { ...s.room.surfaces };
                  delete surfaces[surfaceKey];
                  return { ...s, room: { ...s.room, surfaces } };
                })
              }
            >
              {t('delete')}
            </button>
          )}
        </div>
      </fieldset>
    </details>
  );
}

import type { Scene } from '../../../../shared/types';
export function updateSlot(s: Scene, elementId: string, slotId: string, surfaceKey: SurfaceKey | undefined, changes: Partial<Slot>): Scene {
  if (surfaceKey) {
    const cur = s.room.surfaces[surfaceKey];
    if (!cur) return s;
    const next = { ...cur, ...changes };
    if (changes.areaM2 === undefined) delete next.areaM2;
    return { ...s, room: { ...s.room, surfaces: { ...s.room.surfaces, [surfaceKey]: next } } };
  }
  return {
    ...s,
    elements: s.elements.map((e) =>
      e.id !== elementId
        ? e
        : {
            ...e,
            slots: e.slots.map((sl) => {
              if (sl.id !== slotId) return sl;
              const next = { ...sl, ...changes };
              if ('areaM2' in changes && changes.areaM2 === undefined) delete next.areaM2;
              return next;
            }),
          },
    ),
  };
}
