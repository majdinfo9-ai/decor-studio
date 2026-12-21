import { useState } from 'react';
import { getWalls, type Vec2 } from '../../../../shared/geometry';
import type { Opening } from '../../../../shared/types';
import { useT } from '../../lib/i18n';
import { NumField } from './fields';
import { SlotConfig } from './SlotConfig';
import { useEditor } from './store';

/** Change wall i's length by moving every corner that lies "beyond" it along its direction (keeps right angles). */
function stretchWall(floor: Vec2[], i: number, newLen: number): Vec2[] {
  const walls = getWalls(floor);
  const w = walls[i]!;
  const delta = newLen - w.length;
  const endProj = w.end[0] * w.dir[0] + w.end[1] * w.dir[1];
  return floor.map(([x, z]) => {
    const proj = x * w.dir[0] + z * w.dir[1];
    return proj >= endProj - 1e-6 ? ([x + w.dir[0] * delta, z + w.dir[1] * delta] as Vec2) : ([x, z] as Vec2);
  });
}

export function RoomPanel({ onDraw }: { onDraw: () => void }) {
  const { t } = useT();
  const scene = useEditor((s) => s.scene);
  const dispatch = useEditor((s) => s.dispatch);
  const mutate = useEditor((s) => s.mutate);
  const selectedWall = useEditor((s) => s.selectedWall);
  const selectWall = useEditor((s) => s.selectWall);
  const locked = useEditor((s) => s.locked);
  const room = scene.room;
  const walls = getWalls(room.floor);
  const xs = room.floor.map((p) => p[0]);
  const zs = room.floor.map((p) => p[1]);
  const [rect, setRect] = useState({ length: +(Math.max(...xs) - Math.min(...xs)).toFixed(2), width: +(Math.max(...zs) - Math.min(...zs)).toFixed(2), height: room.wallHeight });
  const [op, setOp] = useState<Omit<Opening, 'id' | 'wallIndex'>>({ type: 'window', offset: 0.5, width: 1.2, height: 1.2, sillHeight: 0.9 });

  const updateOpening = (id: string, changes: Partial<Opening>) =>
    mutate((s) => ({ ...s, room: { ...s.room, openings: s.room.openings.map((o) => (o.id === id ? { ...o, ...changes } : o)) } }));

  return (
    <div className="space-y-5">
      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t('quickMode')}</h3>
        <div className="grid grid-cols-3 gap-2">
          <NumField label={t('length')} value={rect.length} step={0.05} onChange={(v) => setRect({ ...rect, length: v })} />
          <NumField label={t('width')} value={rect.width} step={0.05} onChange={(v) => setRect({ ...rect, width: v })} />
          <NumField label={t('height')} value={rect.height} step={0.05} onChange={(v) => setRect({ ...rect, height: v })} />
        </div>
        <div className="flex gap-2">
          <button className="btn-primary btn-sm flex-1" disabled={locked} onClick={() => dispatch({ type: 'set_room_rectangle', input: rect })}>
            {t('applyRect')}
          </button>
          <button className="btn-ghost btn-sm flex-1" disabled={locked} onClick={onDraw}>
            ✎ {t('shapeMode')}
          </button>
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">
          {t('walls')} · {t('wallHeight')}
        </h3>
        <NumField
          label={t('wallHeight')}
          value={room.wallHeight}
          step={0.05}
          onChange={(v) => v >= 2 && mutate((s) => ({ ...s, room: { ...s.room, wallHeight: v } }))}
        />
        <div className="space-y-1">
          {walls.map((w) => (
            <div key={w.index} className={`flex items-center gap-2 rounded-lg p-1.5 ${selectedWall === w.index ? 'bg-amber-50 ring-1 ring-amber-300' : ''}`}>
              <button className="w-16 text-start text-xs font-medium" onClick={() => selectWall(selectedWall === w.index ? null : w.index)}>
                {t('wall')} {w.index + 1}
              </button>
              <input
                className="input py-1"
                type="number"
                step={0.05}
                min={0.2}
                defaultValue={w.length.toFixed(2)}
                key={`${w.index}-${w.length.toFixed(3)}`}
                disabled={locked}
                onBlur={(e) => {
                  const v = Number(e.target.value);
                  if (v > 0.1 && Math.abs(v - w.length) > 0.001) mutate((s) => ({ ...s, room: { ...s.room, floor: stretchWall(s.room.floor, w.index, v) } }));
                }}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              />
              <span className="text-xs text-stone-500">m</span>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">{t('openings')}</h3>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <label className="label">{t('wall')}</label>
            <select className="input py-1.5" value={selectedWall ?? ''} onChange={(e) => selectWall(e.target.value === '' ? null : Number(e.target.value))}>
              <option value="">—</option>
              {walls.map((w) => (
                <option key={w.index} value={w.index}>
                  {t('wall')} {w.index + 1} ({w.length.toFixed(2)} m)
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label">&nbsp;</label>
            <select className="input py-1.5" value={op.type} onChange={(e) => {
              const type = e.target.value as Opening['type'];
              setOp(type === 'door' ? { ...op, type, width: 0.9, height: 2.1, sillHeight: 0 } : { ...op, type, width: 1.2, height: 1.2, sillHeight: 0.9 });
            }}>
              <option value="window">{t('window')}</option>
              <option value="door">{t('door')}</option>
            </select>
          </div>
          <NumField label={t('offset')} value={op.offset} step={0.05} onChange={(v) => setOp({ ...op, offset: v })} />
          <NumField label={t('width')} value={op.width} step={0.05} onChange={(v) => setOp({ ...op, width: v })} />
          <NumField label={t('height')} value={op.height} step={0.05} onChange={(v) => setOp({ ...op, height: v })} />
          {op.type === 'window' && <NumField label={t('sill')} value={op.sillHeight} step={0.05} onChange={(v) => setOp({ ...op, sillHeight: v })} />}
        </div>
        <button
          className="btn-primary btn-sm w-full"
          disabled={selectedWall === null || locked}
          onClick={() => selectedWall !== null && dispatch({ type: 'add_opening', input: { ...op, wallIndex: selectedWall } })}
        >
          + {op.type === 'door' ? t('addDoor') : t('addWindow')}
        </button>
        <div className="space-y-2">
          {room.openings.map((o) => (
            <div key={o.id} className="rounded-xl p-2 ring-1 ring-stone-200">
              <div className="mb-1 flex items-center justify-between text-xs font-medium">
                <span>
                  {o.type === 'door' ? '🚪 ' + t('door') : '🪟 ' + t('window')} · {t('wall')} {o.wallIndex + 1}
                </span>
                <button className="text-red-600" disabled={locked} onClick={() => dispatch({ type: 'remove_opening', input: { openingId: o.id } })}>
                  {t('delete')}
                </button>
              </div>
              <div className="grid grid-cols-4 gap-1">
                <NumField small label={t('offset')} value={o.offset} step={0.05} onChange={(v) => updateOpening(o.id, { offset: v })} />
                <NumField small label={t('width')} value={o.width} step={0.05} onChange={(v) => updateOpening(o.id, { width: v })} />
                <NumField small label={t('height')} value={o.height} step={0.05} onChange={(v) => updateOpening(o.id, { height: v })} />
                {o.type === 'window' && <NumField small label={t('sill')} value={o.sillHeight} step={0.05} onChange={(v) => updateOpening(o.id, { sillHeight: v })} />}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h3 className="text-sm font-semibold">{t('roomSurfaces')}</h3>
        {(['floor', 'walls', 'ceiling'] as const).map((key) => (
          <SlotConfig key={key} elementId="room" surfaceKey={key} slot={room.surfaces[key]} />
        ))}
      </section>
    </div>
  );
}
