import { Suspense, lazy, useEffect, useMemo, useState } from 'react';
import { formatSAR } from '../../../../shared/pricing';
import type { Catalog, Material, MaterialVariant } from '../../../../shared/types';
import { Swatch } from '../../components/Swatch';
import { Modal, useToast } from '../../components/ui';
import { api, ApiError } from '../../lib/api';
import { useCatalog } from '../../lib/catalog';
import { useT } from '../../lib/i18n';
import { resizeImage } from '../../lib/image';

const VariantPreview = lazy(() => import('./VariantPreview'));

type SortKey = 'manual' | 'name' | 'price';

export function MaterialsPage() {
  const { t, n, lang } = useT();
  const toast = useToast((s) => s.show);
  const { load } = useCatalog();
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [sort, setSort] = useState<SortKey>('manual');
  const [editMat, setEditMat] = useState<Partial<Material> | null>(null);
  const [editVar, setEditVar] = useState<Partial<MaterialVariant> | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const refresh = async () => setCatalog(await load(true));
  useEffect(() => {
    void refresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const grouped = useMemo(() => {
    if (!catalog) return [];
    const term = q.trim().toLowerCase();
    return catalog.categories
      .filter((c) => !cat || c.id === cat)
      .map((c) => {
        let mats = catalog.materials.filter((m) => m.category_id === c.id);
        if (term) mats = mats.filter((m) => `${m.name_en} ${m.name_ar} ${m.description}`.toLowerCase().includes(term));
        if (activeFilter !== 'all') mats = mats.filter((m) => m.active === (activeFilter === 'active'));
        mats = [...mats].sort((a, b) =>
          sort === 'name' ? n(a).localeCompare(n(b)) : sort === 'price' ? a.base_price_per_m2 - b.base_price_per_m2 : a.sort_order - b.sort_order,
        );
        return { category: c, mats };
      });
  }, [catalog, q, cat, activeFilter, sort, n]);

  if (!catalog) return null;

  async function saveMaterial() {
    if (!editMat) return;
    const body = {
      category_id: editMat.category_id,
      name_en: editMat.name_en,
      name_ar: editMat.name_ar,
      description: editMat.description ?? '',
      base_price_per_m2: Number(editMat.base_price_per_m2 ?? 0),
      active: editMat.active ?? true,
    };
    try {
      if (editMat.id) await api(`/admin/materials/${editMat.id}`, { method: 'PUT', body });
      else {
        const r = await api<{ id: string }>('/admin/materials', { body });
        setOpen(r.id);
      }
      setEditMat(null);
      void refresh();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'error');
    }
  }

  async function toggleActive(m: Material) {
    await api(`/admin/materials/${m.id}`, { method: 'PUT', body: { active: !m.active } });
    void refresh();
  }

  async function deleteMaterial(m: Material) {
    if (!confirm(t('confirmDelete'))) return;
    try {
      await api(`/admin/materials/${m.id}`, { method: 'DELETE' });
      void refresh();
    } catch (e) {
      toast(e instanceof ApiError && e.status === 409 ? t('usedInApproved') : t('error'), 'error');
    }
  }

  async function reorder(categoryId: string, fromId: string, toId: string) {
    if (!catalog || fromId === toId) return;
    const ids = catalog.materials
      .filter((m) => m.category_id === categoryId)
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((m) => m.id);
    const from = ids.indexOf(fromId);
    const to = ids.indexOf(toId);
    if (from < 0 || to < 0) return;
    ids.splice(to, 0, ids.splice(from, 1)[0]!);
    setCatalog({ ...catalog, materials: catalog.materials.map((m) => (ids.includes(m.id) ? { ...m, sort_order: ids.indexOf(m.id) } : m)) });
    await api('/admin/materials/reorder', { body: { ids } });
  }

  return (
    <div className="space-y-4">
      <div className="card flex flex-wrap items-center gap-2 p-3">
        <input className="input max-w-xs" placeholder={t('search')} value={q} onChange={(e) => setQ(e.target.value)} />
        <select className="input w-auto" value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="">
            {t('category')}: {t('all')}
          </option>
          {catalog.categories.map((c) => (
            <option key={c.id} value={c.id}>
              {n(c)}
            </option>
          ))}
        </select>
        <select className="input w-auto" value={activeFilter} onChange={(e) => setActiveFilter(e.target.value as typeof activeFilter)}>
          <option value="all">{t('all')}</option>
          <option value="active">{t('active')}</option>
          <option value="inactive">{t('inactive')}</option>
        </select>
        <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value as SortKey)}>
          <option value="manual">{t('sortBy')}: ⇅</option>
          <option value="name">{t('sortBy')}: {t('name')}</option>
          <option value="price">{t('sortBy')}: {t('price')}</option>
        </select>
        <button
          className="btn-primary ms-auto"
          onClick={() => setEditMat({ category_id: cat || catalog.categories[0]?.id, name_en: '', name_ar: '', base_price_per_m2: 0, active: true })}
        >
          + {t('newMaterial')}
        </button>
      </div>

      {grouped.map(({ category, mats }) => (
        <section key={category.id}>
          <h2 className="mb-2 px-1 text-sm font-semibold uppercase tracking-wide text-stone-500">{n(category)}</h2>
          <div className="card divide-y divide-stone-100">
            {mats.length === 0 && <div className="p-4 text-sm text-stone-400">—</div>}
            {mats.map((m) => {
              const vars = catalog.variants.filter((v) => v.material_id === m.id).sort((a, b) => a.sort_order - b.sort_order);
              return (
                <div
                  key={m.id}
                  draggable={sort === 'manual'}
                  onDragStart={() => setDragId(m.id)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dragId && void reorder(category.id, dragId, m.id)}
                  className={dragId === m.id ? 'opacity-50' : ''}
                >
                  <div className="flex flex-wrap items-center gap-3 p-3">
                    {sort === 'manual' && <span className="cursor-grab select-none text-stone-400">⋮⋮</span>}
                    <div className="flex -space-x-2 rtl:space-x-reverse">
                      {vars.slice(0, 4).map((v) => (
                        <Swatch key={v.id} variant={v} size={30} className="rounded-full ring-2 ring-white" />
                      ))}
                    </div>
                    <button className="min-w-40 flex-1 text-start" onClick={() => setOpen(open === m.id ? null : m.id)}>
                      <div className="font-medium">
                        {n(m)} {!m.active && <span className="chip ms-1">{t('inactive')}</span>}
                      </div>
                      <div className="text-xs text-stone-500">
                        {formatSAR(m.base_price_per_m2, lang)}
                        {t('perM2')} · {vars.length} {t('variants')}
                      </div>
                    </button>
                    <div className="flex gap-1">
                      <button className="btn-ghost btn-sm" onClick={() => setEditMat(m)}>
                        {t('edit')}
                      </button>
                      <button className="btn-ghost btn-sm" onClick={() => void toggleActive(m)}>
                        {m.active ? t('deactivate') : t('activate')}
                      </button>
                      <button className="btn-ghost btn-sm text-red-600" onClick={() => void deleteMaterial(m)}>
                        {t('delete')}
                      </button>
                    </div>
                  </div>
                  {open === m.id && (
                    <div className="bg-stone-50 p-3">
                      <div className="mb-2 flex items-center justify-between">
                        <h3 className="text-sm font-semibold">{t('variants')}</h3>
                        <button
                          className="btn-ghost btn-sm"
                          onClick={() =>
                            setEditVar({
                              material_id: m.id,
                              name_en: '',
                              name_ar: '',
                              color_hex: '#c8a274',
                              texture_key: null,
                              normal_map_key: null,
                              roughness: 0.6,
                              metalness: 0,
                              texture_scale_m: 1,
                              price_modifier_per_m2: 0,
                              active: true,
                              sort_order: vars.length,
                            })
                          }
                        >
                          + {t('addVariant')}
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                        {vars.map((v) => (
                          <button key={v.id} className="flex items-center gap-3 rounded-xl bg-white p-2 text-start ring-1 ring-stone-200 hover:ring-stone-400" onClick={() => setEditVar(v)}>
                            <Swatch variant={v} size={44} />
                            <div className="text-sm">
                              <div className="font-medium">
                                {n(v)} {!v.active && <span className="chip">{t('inactive')}</span>}
                              </div>
                              <div className="text-xs text-stone-500">
                                {v.price_modifier_per_m2 >= 0 ? '+' : ''}
                                {formatSAR(v.price_modifier_per_m2, lang)}
                                {t('perM2')}
                              </div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      ))}

      <Modal open={!!editMat} onClose={() => setEditMat(null)} title={editMat?.id ? t('edit') : t('newMaterial')}>
        {editMat && (
          <div className="space-y-3">
            <div>
              <label className="label">{t('category')}</label>
              <select className="input" value={editMat.category_id} onChange={(e) => setEditMat({ ...editMat, category_id: e.target.value })}>
                {catalog.categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {n(c)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="label">{t('nameEn')}</label>
                <input className="input" dir="ltr" value={editMat.name_en ?? ''} onChange={(e) => setEditMat({ ...editMat, name_en: e.target.value })} />
              </div>
              <div>
                <label className="label">{t('nameAr')}</label>
                <input className="input" dir="rtl" value={editMat.name_ar ?? ''} onChange={(e) => setEditMat({ ...editMat, name_ar: e.target.value })} />
              </div>
            </div>
            <div>
              <label className="label">{t('description')}</label>
              <textarea className="input" rows={2} value={editMat.description ?? ''} onChange={(e) => setEditMat({ ...editMat, description: e.target.value })} />
            </div>
            <div>
              <label className="label">{t('basePrice')}</label>
              <input className="input" type="number" min={0} step={1} value={editMat.base_price_per_m2 ?? 0} onChange={(e) => setEditMat({ ...editMat, base_price_per_m2: Number(e.target.value) })} />
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={editMat.active ?? true} onChange={(e) => setEditMat({ ...editMat, active: e.target.checked })} /> {t('active')}
            </label>
            <button className="btn-primary w-full" disabled={!editMat.name_en || !editMat.name_ar} onClick={() => void saveMaterial()}>
              {t('save')}
            </button>
          </div>
        )}
      </Modal>

      <Modal open={!!editVar} onClose={() => setEditVar(null)} title={editVar?.id ? t('edit') : t('addVariant')} wide>
        {editVar && <VariantForm value={editVar} onChange={setEditVar} onDone={() => { setEditVar(null); void refresh(); }} />}
      </Modal>
    </div>
  );
}

const PROC_OPTIONS = ['', 'proc:wood', 'proc:marble', 'proc:speckle', 'proc:tile', 'proc:brushed'];

function VariantForm({ value: v, onChange, onDone }: { value: Partial<MaterialVariant>; onChange: (v: Partial<MaterialVariant>) => void; onDone: () => void }) {
  const { t } = useT();
  const toast = useToast((s) => s.show);
  const [uploading, setUploading] = useState(false);
  const preview: MaterialVariant = {
    id: v.id ?? 'preview',
    material_id: v.material_id ?? '',
    name_en: v.name_en ?? '',
    name_ar: v.name_ar ?? '',
    color_hex: v.color_hex ?? '#cccccc',
    texture_key: v.texture_key ?? null,
    normal_map_key: v.normal_map_key ?? null,
    roughness: v.roughness ?? 0.6,
    metalness: v.metalness ?? 0,
    texture_scale_m: v.texture_scale_m ?? 1,
    price_modifier_per_m2: v.price_modifier_per_m2 ?? 0,
    active: v.active ?? true,
    sort_order: v.sort_order ?? 0,
  };
  const isUpload = !!v.texture_key && !v.texture_key.startsWith('proc:');

  async function upload(file: File) {
    setUploading(true);
    try {
      const blob = await resizeImage(file, 2048, 'image/webp', 0.88);
      const form = new FormData();
      form.append('kind', 'texture');
      form.append('file', new File([blob], 'texture', { type: blob.type }));
      const r = await api<{ key: string }>('/files', { form });
      onChange({ ...v, texture_key: r.key });
    } catch {
      toast(t('error'), 'error');
    } finally {
      setUploading(false);
    }
  }

  async function save() {
    const body = { ...preview };
    const { id: _id, material_id: _m, sort_order: _s, ...rest } = body;
    try {
      if (v.id) await api(`/admin/variants/${v.id}`, { method: 'PUT', body: rest });
      else await api(`/admin/materials/${v.material_id}/variants`, { body: rest });
      onDone();
    } catch (e) {
      toast(e instanceof ApiError ? e.message : t('error'), 'error');
    }
  }

  async function remove() {
    if (!v.id || !confirm(t('confirmDelete'))) return;
    try {
      await api(`/admin/variants/${v.id}`, { method: 'DELETE' });
      onDone();
    } catch (e) {
      toast(e instanceof ApiError && e.status === 409 ? t('usedInApproved') : t('error'), 'error');
    }
  }

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">{t('nameEn')}</label>
            <input className="input" dir="ltr" value={v.name_en ?? ''} onChange={(e) => onChange({ ...v, name_en: e.target.value })} />
          </div>
          <div>
            <label className="label">{t('nameAr')}</label>
            <input className="input" dir="rtl" value={v.name_ar ?? ''} onChange={(e) => onChange({ ...v, name_ar: e.target.value })} />
          </div>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <label className="label">{t('color')}</label>
            <input type="color" className="h-11 w-16 cursor-pointer rounded-lg border border-stone-300" value={preview.color_hex} onChange={(e) => onChange({ ...v, color_hex: e.target.value })} />
          </div>
          <input className="input font-mono" dir="ltr" value={preview.color_hex} onChange={(e) => /^#[0-9a-fA-F]{0,6}$/.test(e.target.value) && onChange({ ...v, color_hex: e.target.value })} />
        </div>
        <div>
          <label className="label">{t('texture')}</label>
          <div className="flex flex-wrap items-center gap-2">
            <select className="input w-auto" value={isUpload ? 'upload' : (v.texture_key ?? '')} onChange={(e) => e.target.value !== 'upload' && onChange({ ...v, texture_key: e.target.value || null })}>
              {PROC_OPTIONS.map((p) => (
                <option key={p} value={p}>
                  {p ? p.replace('proc:', '◇ ') : '—'}
                </option>
              ))}
              {isUpload && <option value="upload">⬆ upload</option>}
            </select>
            <label className="btn-ghost btn-sm cursor-pointer">
              {uploading ? '…' : t('uploadTexture')}
              <input type="file" accept="image/*" hidden onChange={(e) => e.target.files?.[0] && void upload(e.target.files[0])} />
            </label>
          </div>
        </div>
        <Slider label={t('roughness')} value={preview.roughness} onChange={(x) => onChange({ ...v, roughness: x })} />
        <Slider label={t('metalness')} value={preview.metalness} onChange={(x) => onChange({ ...v, metalness: x })} />
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">{t('tileSize')}</label>
            <input className="input" type="number" min={0.05} step={0.05} value={preview.texture_scale_m} onChange={(e) => onChange({ ...v, texture_scale_m: Number(e.target.value) })} />
          </div>
          <div>
            <label className="label">{t('priceModifier')}</label>
            <input className="input" type="number" step={1} value={preview.price_modifier_per_m2} onChange={(e) => onChange({ ...v, price_modifier_per_m2: Number(e.target.value) })} />
          </div>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={preview.active} onChange={(e) => onChange({ ...v, active: e.target.checked })} /> {t('active')}
        </label>
      </div>
      <div className="space-y-3">
        <Suspense fallback={<div className="h-48 rounded-xl bg-stone-200" />}>
          <VariantPreview variant={preview} />
        </Suspense>
        <div className="flex gap-2">
          <button className="btn-primary flex-1" disabled={!preview.name_en || !preview.name_ar || preview.color_hex.length !== 7} onClick={() => void save()}>
            {t('save')}
          </button>
          {v.id && (
            <button className="btn-ghost text-red-600" onClick={() => void remove()}>
              {t('delete')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Slider({ label, value, onChange }: { label: string; value: number; onChange: (v: number) => void }) {
  return (
    <div>
      <label className="label flex justify-between">
        <span>{label}</span>
        <span className="font-mono">{value.toFixed(2)}</span>
      </label>
      <input type="range" min={0} max={1} step={0.01} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-stone-900" />
    </div>
  );
}
