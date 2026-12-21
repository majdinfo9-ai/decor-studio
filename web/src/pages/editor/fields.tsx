import { useEffect, useState } from 'react';

/** Numeric input that commits on blur/Enter (so typing "1." doesn't fight the value). */
export function NumField({ label, value, onChange, step = 0.01, min, max, small }: { label: string; value: number; onChange: (v: number) => void; step?: number; min?: number; max?: number; small?: boolean }) {
  const [text, setText] = useState(String(round(value)));
  useEffect(() => {
    setText(String(round(value)));
  }, [value]);
  const commit = () => {
    const v = Number(text);
    if (Number.isFinite(v) && v !== value && (min === undefined || v >= min) && (max === undefined || v <= max)) onChange(v);
    else setText(String(round(value)));
  };
  return (
    <div>
      <label className={`label truncate ${small ? '!text-[10px]' : ''}`}>{label}</label>
      <input
        className={`input ${small ? 'px-1.5 py-1 text-xs' : 'py-1.5'}`}
        type="number"
        inputMode="decimal"
        step={step}
        min={min}
        max={max}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && commit()}
      />
    </div>
  );
}

function round(v: number) {
  return Math.round(v * 1000) / 1000;
}
