import { formatSAR } from '../../../shared/pricing';
import type { PriceBreakdown, PriceLine } from '../../../shared/types';
import { useT } from '../lib/i18n';

export function BreakdownTable({ price, compact }: { price: PriceBreakdown; compact?: boolean }) {
  const { t, lang } = useT();
  const groups = new Map<string, PriceLine[]>();
  for (const l of price.lines) {
    const arr = groups.get(l.elementId) ?? [];
    arr.push(l);
    groups.set(l.elementId, arr);
  }
  const ar = lang === 'ar';
  return (
    <div className="space-y-3 text-sm">
      {[...groups.values()].map((lines) => {
        const head = lines[0]!;
        const sum = lines.reduce((s, l) => s + l.price, 0);
        return (
          <div key={head.elementId} className="rounded-xl ring-1 ring-stone-200">
            <div className="flex items-center justify-between rounded-t-xl bg-stone-50 px-3 py-2 font-medium">
              <span>{ar ? head.element_ar : head.element_en}</span>
              <span>{formatSAR(sum, lang)}</span>
            </div>
            <table className="w-full">
              <tbody>
                {lines.map((l) => (
                  <tr key={l.slotId} className="border-t border-stone-100 align-top">
                    <td className="px-3 py-1.5 text-stone-600">{ar ? l.slot_ar : l.slot_en}</td>
                    <td className="px-3 py-1.5">
                      {ar ? l.material_ar : l.material_en} / {ar ? l.variant_ar : l.variant_en}
                      {!compact && (
                        <div className="text-xs text-stone-500" dir="ltr">
                          {l.areaM2.toFixed(2)} m² × {formatSAR(l.pricePerM2, lang)}
                        </div>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-3 py-1.5 text-end">{formatSAR(l.price, lang)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
      <div className="space-y-1 rounded-xl bg-stone-900 p-3 text-white">
        <div className="flex justify-between text-stone-300">
          <span>{t('subtotal')}</span>
          <span>{formatSAR(price.subtotal, lang)}</span>
        </div>
        <div className="flex justify-between text-stone-300">
          <span>
            {t('vat')} ({Math.round(price.vatRate * 1000) / 10}%)
          </span>
          <span>{formatSAR(price.vat, lang)}</span>
        </div>
        <div className="flex justify-between text-base font-semibold">
          <span>{t('total')}</span>
          <span>{formatSAR(price.total, lang)}</span>
        </div>
      </div>
    </div>
  );
}
