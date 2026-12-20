import { useMemo, useState } from 'react';
import type { MaterialVariant } from '../../../shared/types';
import { fileUrl } from '../lib/api';
import { proceduralTexture } from '../three/textures';

const swatchCache = new Map<string, string>();
export function swatchUrl(v: MaterialVariant): string | null {
  if (v.texture_key?.startsWith('proc:')) {
    const key = `${v.texture_key}|${v.color_hex}`;
    let url = swatchCache.get(key);
    if (!url) {
      const tex = proceduralTexture(v.texture_key.slice(5), v.color_hex, 1);
      const canvas = tex?.image as HTMLCanvasElement | undefined;
      if (!canvas) return null;
      const small = document.createElement('canvas');
      small.width = small.height = 96;
      small.getContext('2d')!.drawImage(canvas, 0, 0, canvas.width / 2.5, canvas.height / 2.5, 0, 0, 96, 96);
      url = small.toDataURL('image/jpeg', 0.8);
      swatchCache.set(key, url);
    }
    return url;
  }
  if (v.texture_key) return fileUrl(v.texture_key);
  return null;
}

export function Swatch({ variant, size = 40, className = '' }: { variant: MaterialVariant | null | undefined; size?: number; className?: string }) {
  const [broken, setBroken] = useState(false);
  const url = useMemo(() => (variant ? swatchUrl(variant) : null), [variant]);
  return (
    <span
      className={`inline-block shrink-0 overflow-hidden rounded-lg ring-1 ring-black/10 ${className}`}
      style={{ width: size, height: size, background: variant?.color_hex ?? '#ddd' }}
    >
      {url && !broken && <img src={url} alt="" className="h-full w-full object-cover" onError={() => setBroken(true)} loading="lazy" />}
    </span>
  );
}

