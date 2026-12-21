import { formatSAR } from '../../../../shared/pricing';
import { allowedMaterialsFor, allowedVariantsFor } from '../../../../shared/selection';
import type { Catalog, SelectionRef, Slot } from '../../../../shared/types';
import { Swatch } from '../../components/Swatch';
import { useT } from '../../lib/i18n';

interface Props {
  slot: Slot;
  catalog: Catalog;
  current: SelectionRef | null;
  isCustom: boolean;
  readOnly: boolean;
  onPick: (sel: SelectionRef) => void;
  onReset: () => void;
}

/** Material cards, then colors of the chosen material only. */
export function SlotPicker({ slot, catalog, current, isCustom, readOnly, onPick, onReset }: Props) {
  const { t, n, lang } = useT();
  const materials = allowedMaterialsFor(slot, catalog);
  const curMat = current ? catalog.materials.find((m) => m.id === current.materialId) : null;
  const variants = curMat ? allowedVariantsFor(slot, curMat.id, catalog) : [];

  if (!slot.customerEditable || materials.length === 0) {
    const v = current ? catalog.variants.find((x) => x.id === current.variantId) : null;
    return (
      <div className="flex items-center gap-3 rounded-xl bg-stone-50 p-3">
        <Swatch variant={v} size={36} />
        <div className="text-sm">
          <div className="font-medium">
            {n(curMat)} {v && `/ ${n(v)}`}
          </div>
          <div className="text-xs text-stone-500">{t('notEditable')}</div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div>
        <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-stone-500">{t('material')}</div>
        <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1">
          {materials.map((m) => {
            const vs = allowedVariantsFor(slot, m.id, catalog);
            const first = vs.find((v) => v.id === current?.variantId) ?? vs[0];
            const selected = current?.materialId === m.id;
            const minPrice = Math.min(...vs.map((v) => m.base_price_per_m2 + v.price_modifier_per_m2));
            return (
              <button
                key={m.id}
                type="button"
                disabled={readOnly}
                onClick={() => first && onPick({ materialId: m.id, variantId: first.id })}
                className={`flex w-32 shrink-0 snap-start flex-col items-start gap-1.5 rounded-2xl p-2 text-start ring-2 transition ${
                  selected ? 'bg-brand-50 ring-brand-500' : 'bg-white ring-stone-200 hover:ring-stone-400'
                }`}
              >
                <Swatch variant={first} size={112} className="!h-16 !w-full" />
                <span className="line-clamp-1 text-sm font-medium">{n(m)}</span>
                <span className="text-xs text-stone-500">
                  {formatSAR(minPrice, lang)}
                  {t('perM2')}
                </span>
              </button>
            );
          })}
        </div>
      </div>
      {curMat && variants.length > 0 && (
        <div>
          <div className="mb-1.5 text-xs font-medium uppercase tracking-wide text-stone-500">
            {t('color')} — {n(curMat)}
          </div>
          <div className="flex flex-wrap gap-2">
            {variants.map((v) => {
              const selected = current?.variantId === v.id;
              return (
                <button
                  key={v.id}
                  type="button"
                  disabled={readOnly}
                  onClick={() => onPick({ materialId: curMat.id, variantId: v.id })}
                  className={`flex min-h-12 items-center gap-2 rounded-xl py-1.5 pe-3 ps-1.5 ring-2 transition ${
                    selected ? 'bg-brand-50 ring-brand-500' : 'bg-white ring-stone-200 hover:ring-stone-400'
                  }`}
                >
                  <Swatch variant={v} size={36} />
                  <span className="text-start text-sm leading-tight">
                    {n(v)}
                    <span className="block text-xs text-stone-500">
                      {formatSAR(curMat.base_price_per_m2 + v.price_modifier_per_m2, lang)}
                      {t('perM2')}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
      {isCustom && !readOnly && (
        <button type="button" className="text-xs text-stone-600 underline" onClick={onReset}>
          ↺ {t('resetSlot')}
        </button>
      )}
    </div>
  );
}
