// 2D top-down plan: draw the floor shape (5 cm grid + 90° snapping), view walls/openings/elements.
import { useMemo, useRef, useState } from 'react';
import { getWalls, polygonArea, type Vec2 } from '../../../../shared/geometry';
import { useT } from '../../lib/i18n';
import { useEditor } from './store';

const SNAP = 0.05;
const snap = (v: number) => Math.round(v / SNAP) * SNAP;

export function PlanEditor({ drawing, onDrawingDone }: { drawing: boolean; onDrawingDone: () => void }) {
  const { t } = useT();
  const scene = useEditor((s) => s.scene);
  const dispatch = useEditor((s) => s.dispatch);
  const select = useEditor((s) => s.select);
  const selectedId = useEditor((s) => s.selectedId);
  const selectedWall = useEditor((s) => s.selectedWall);
  const selectWall = useEditor((s) => s.selectWall);
  const svgRef = useRef<SVGSVGElement>(null);
  const [pts, setPts] = useState<Vec2[]>([]);
  const [hover, setHover] = useState<Vec2 | null>(null);
  const [snap90, setSnap90] = useState(true);
  const [typed, setTyped] = useState('');

  const floor = scene.room.floor;
  const view = useMemo(() => {
    const all = drawing ? [...floor, ...pts, [0, 0] as Vec2, [6, 6] as Vec2] : floor;
    const xs = all.map((p) => p[0]);
    const zs = all.map((p) => p[1]);
    const minX = Math.min(...xs) - 1;
    const minZ = Math.min(...zs) - 1;
    const w = Math.max(...xs) - minX + 1;
    const h = Math.max(...zs) - minZ + 1;
    return { minX, minZ, w: Math.max(w, 4), h: Math.max(h, 4) };
  }, [floor, pts, drawing]);
  const walls = useMemo(() => getWalls(floor), [floor]);

  function toWorld(e: React.PointerEvent): Vec2 {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    return [p.x, p.y];
  }

  function snapped(raw: Vec2): Vec2 {
    let [x, z] = [snap(raw[0]), snap(raw[1])];
    const last = pts[pts.length - 1];
    if (snap90 && last) {
      if (Math.abs(x - last[0]) < Math.abs(z - last[1])) x = last[0];
      else z = last[1];
    }
    const first = pts[0];
    if (first && pts.length >= 3 && Math.hypot(raw[0] - first[0], raw[1] - first[1]) < 0.2) return first;
    return [x, z];
  }

  function addPoint(p: Vec2) {
    const first = pts[0];
    if (first && pts.length >= 3 && p[0] === first[0] && p[1] === first[1]) return finish(pts);
    setPts([...pts, p]);
  }

  function finish(points: Vec2[]) {
    if (points.length < 3) return;
    const minX = Math.min(...points.map((p) => p[0]));
    const minZ = Math.min(...points.map((p) => p[1]));
    dispatch({ type: 'set_room_polygon', input: { points: points.map(([x, z]) => [x - minX, z - minZ] as [number, number]) } });
    setPts([]);
    onDrawingDone();
  }

  function addTyped() {
    const len = Number(typed);
    const last = pts[pts.length - 1];
    if (!last || !hover || !(len > 0)) return;
    const dx = hover[0] - last[0];
    const dz = hover[1] - last[1];
    const d = Math.hypot(dx, dz) || 1;
    setPts([...pts, [snap(last[0] + (dx / d) * len), snap(last[1] + (dz / d) * len)]]);
    setTyped('');
  }

  const fs = Math.max(view.w, view.h) / 45;
  const gridLines: React.ReactElement[] = [];
  for (let x = Math.floor(view.minX); x <= view.minX + view.w; x += 0.5)
    gridLines.push(<line key={`x${x}`} x1={x} y1={view.minZ} x2={x} y2={view.minZ + view.h} stroke={x % 1 === 0 ? '#d6d3d1' : '#ece9e6'} strokeWidth={fs / 12} />);
  for (let z = Math.floor(view.minZ); z <= view.minZ + view.h; z += 0.5)
    gridLines.push(<line key={`z${z}`} x1={view.minX} y1={z} x2={view.minX + view.w} y2={z} stroke={z % 1 === 0 ? '#d6d3d1' : '#ece9e6'} strokeWidth={fs / 12} />);

  const preview = drawing && hover ? snapped(hover) : null;

  return (
    <div className="relative h-full w-full bg-white">
      {drawing && (
        <div className="absolute inset-x-2 top-2 z-10 flex flex-wrap items-center gap-2 rounded-xl bg-white/95 p-2 text-xs shadow ring-1 ring-stone-200">
          <span className="text-stone-600">{t('drawHint')}</span>
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={snap90} onChange={(e) => setSnap90(e.target.checked)} /> {t('snap90')}
          </label>
          <input
            className="input w-28 py-1"
            placeholder={t('length')}
            inputMode="decimal"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addTyped()}
            disabled={pts.length === 0}
          />
          <button className="btn-ghost btn-sm" onClick={() => setPts(pts.slice(0, -1))} disabled={!pts.length}>
            ↶
          </button>
          <button className="btn-ghost btn-sm" onClick={() => setPts([])}>
            {t('clearShape')}
          </button>
          <button className="btn-primary btn-sm" onClick={() => finish(pts)} disabled={pts.length < 3}>
            {t('closeShape')}
          </button>
          <button className="btn-ghost btn-sm" onClick={() => { setPts([]); onDrawingDone(); }}>
            {t('cancel')}
          </button>
        </div>
      )}
      <svg
        ref={svgRef}
        className="h-full w-full touch-none select-none"
        viewBox={`${view.minX} ${view.minZ} ${view.w} ${view.h}`}
        preserveAspectRatio="xMidYMid meet"
        onPointerMove={(e) => drawing && setHover(toWorld(e))}
        onPointerDown={(e) => {
          if (!drawing) return;
          const p = snapped(toWorld(e));
          addPoint(p);
        }}
      >
        {gridLines}
        {!drawing && (
          <>
            <polygon points={floor.map((p) => p.join(',')).join(' ')} fill="#f5efe6" stroke="none" />
            {scene.elements.map((el) => {
              const w = el.params.width;
              const d = el.params.depth;
              return (
                <g
                  key={el.id}
                  transform={`translate(${el.position[0]} ${el.position[2]}) rotate(${-el.rotationY})`}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    select(el.id);
                  }}
                  className="cursor-pointer"
                >
                  <rect
                    x={-w / 2}
                    y={-d / 2}
                    width={w}
                    height={d}
                    fill={selectedId === el.id ? '#fde68a' : el.position[1] > 1 ? 'rgba(120,113,108,0.25)' : '#d6c4a8'}
                    stroke={selectedId === el.id ? '#d97706' : '#78716c'}
                    strokeWidth={fs / 8}
                    strokeDasharray={el.position[1] > 1 ? `${fs / 3} ${fs / 4}` : undefined}
                  />
                  <line x1={-w / 2} y1={d / 2} x2={w / 2} y2={d / 2} stroke="#44403c" strokeWidth={fs / 4} />
                </g>
              );
            })}
            {walls.map((w) => {
              const mid: Vec2 = [(w.start[0] + w.end[0]) / 2, (w.start[1] + w.end[1]) / 2];
              const label: Vec2 = [mid[0] - w.inward[0] * fs * 1.6, mid[1] - w.inward[1] * fs * 1.6];
              const sel = selectedWall === w.index;
              return (
                <g key={w.index} onPointerDown={() => selectWall(sel ? null : w.index)} className="cursor-pointer">
                  <line x1={w.start[0]} y1={w.start[1]} x2={w.end[0]} y2={w.end[1]} stroke="transparent" strokeWidth={fs * 1.5} />
                  <line x1={w.start[0]} y1={w.start[1]} x2={w.end[0]} y2={w.end[1]} stroke={sel ? '#d97706' : '#1c1917'} strokeWidth={fs / 2.5} strokeLinecap="square" />
                  <text x={label[0]} y={label[1]} fontSize={fs} textAnchor="middle" dominantBaseline="middle" fill={sel ? '#b45309' : '#57534e'}>
                    {`${w.index + 1}: ${w.length.toFixed(2)} m`}
                  </text>
                </g>
              );
            })}
            {scene.room.openings.map((o) => {
              const w = walls[o.wallIndex];
              if (!w) return null;
              const a: Vec2 = [w.start[0] + w.dir[0] * o.offset, w.start[1] + w.dir[1] * o.offset];
              const b: Vec2 = [a[0] + w.dir[0] * o.width, a[1] + w.dir[1] * o.width];
              return <line key={o.id} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} stroke={o.type === 'door' ? '#16a34a' : '#0284c7'} strokeWidth={fs / 1.6} />;
            })}
            <text x={view.minX + 0.3} y={view.minZ + view.h - 0.3} fontSize={fs} fill="#78716c">
              {polygonArea(floor).toFixed(2)} m²
            </text>
          </>
        )}
        {drawing && (
          <>
            {pts.length > 0 && (
              <polyline points={[...pts, ...(preview ? [preview] : [])].map((p) => p.join(',')).join(' ')} fill="none" stroke="#1c1917" strokeWidth={fs / 3} />
            )}
            {pts.map((p, i) => (
              <circle key={i} cx={p[0]} cy={p[1]} r={fs / 2.2} fill={i === 0 ? '#d97706' : '#1c1917'} />
            ))}
            {pts.slice(1).map((p, i) => {
              const a = pts[i]!;
              return (
                <text key={`l${i}`} x={(a[0] + p[0]) / 2} y={(a[1] + p[1]) / 2 - fs * 0.6} fontSize={fs} textAnchor="middle" fill="#b45309">
                  {Math.hypot(p[0] - a[0], p[1] - a[1]).toFixed(2)}
                </text>
              );
            })}
            {preview && pts.length > 0 && (
              <text x={preview[0]} y={preview[1] - fs} fontSize={fs} textAnchor="middle" fill="#57534e">
                {Math.hypot(preview[0] - pts[pts.length - 1]![0], preview[1] - pts[pts.length - 1]![1]).toFixed(2)} m
              </text>
            )}
            {preview && <circle cx={preview[0]} cy={preview[1]} r={fs / 3} fill="#d97706" opacity={0.6} />}
          </>
        )}
      </svg>
    </div>
  );
}
