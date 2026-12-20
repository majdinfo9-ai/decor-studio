// Material/texture management. Procedural textures ("proc:<kind>") are generated on a canvas
// in the variant's color; uploaded textures are loaded from R2. Missing textures fall back to color_hex.
import * as THREE from 'three';
import type { MaterialVariant } from '../../../shared/types';
import { fileUrl } from '../lib/api';

const SIZE = 512;

// --- small deterministic value noise
function makeNoise(seed: number) {
  const perm = new Uint8Array(512);
  let s = seed;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const p = Array.from({ length: 256 }, (_, i) => i).sort(() => rnd() - 0.5);
  for (let i = 0; i < 512; i++) perm[i] = p[i & 255]!;
  const grad = (h: number) => (h & 1 ? 1 : -1) * ((h >> 1) & 1 ? 0.5 : 1);
  const fade = (t: number) => t * t * (3 - 2 * t);
  return (x: number, y: number) => {
    const xi = Math.floor(x) & 255;
    const yi = Math.floor(y) & 255;
    const xf = x - Math.floor(x);
    const yf = y - Math.floor(y);
    const v = (ix: number, iy: number) => grad(perm[perm[(xi + ix) & 255]! + ((yi + iy) & 255)]!);
    const u = fade(xf);
    const w = fade(yf);
    const a = v(0, 0) + (v(1, 0) - v(0, 0)) * u;
    const b = v(0, 1) + (v(1, 1) - v(0, 1)) * u;
    return a + (b - a) * w; // ~[-1, 1]
  };
}

function hexToRgb(hex: string): [number, number, number] {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function luminance([r, g, b]: [number, number, number]) {
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

type Painter = (x: number, y: number) => number | [number, number, number];

function paint(hex: string, painter: Painter, size = SIZE): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const base = hexToRgb(hex);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const v = painter(x / size, y / size);
      const i = (y * size + x) * 4;
      if (typeof v === 'number') {
        img.data[i] = Math.min(255, Math.max(0, base[0] * v));
        img.data[i + 1] = Math.min(255, Math.max(0, base[1] * v));
        img.data[i + 2] = Math.min(255, Math.max(0, base[2] * v));
      } else {
        img.data[i] = v[0];
        img.data[i + 1] = v[1];
        img.data[i + 2] = v[2];
      }
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

const tileable = (noise: (x: number, y: number) => number, x: number, y: number, period: number) => {
  // blend 4 samples so the texture tiles seamlessly
  const a = noise(x * period, y * period);
  const b = noise((x - 1) * period, y * period);
  const c = noise(x * period, (y - 1) * period);
  const d = noise((x - 1) * period, (y - 1) * period);
  return (a * (1 - x) + b * x) * (1 - y) + (c * (1 - x) + d * x) * y;
};

function fbm(noise: (x: number, y: number) => number, x: number, y: number, period: number, oct = 4) {
  let s = 0;
  let amp = 0.5;
  let p = period;
  for (let i = 0; i < oct; i++) {
    s += amp * tileable(noise, x, y, p);
    p *= 2;
    amp *= 0.5;
  }
  return s;
}

const proceduralPainters: Record<string, (hex: string) => HTMLCanvasElement> = {
  wood: (hex) => {
    const n = makeNoise(7);
    const n2 = makeNoise(13);
    return paint(hex, (x, y) => {
      // straight-ish grain running along v (vertical in texture space)
      const warp = fbm(n, x, y * 0.25, 2, 3);
      const t = x * 9 + warp * 0.9;
      const ring = t - Math.floor(t);
      const late = Math.pow(Math.sin(ring * Math.PI), 6); // darker latewood bands
      const fine = tileable(n2, x, y * 0.02, 140);
      const pores = tileable(n2, x * 1.3, y, 300) > 0.6 ? -0.05 : 0;
      return 0.97 - late * 0.12 + fine * 0.05 + warp * 0.04 + pores;
    });
  },
  marble: (hex) => {
    const n = makeNoise(21);
    const dark = luminance(hexToRgb(hex)) < 0.35;
    const base = hexToRgb(hex);
    return paint(hex, (x, y) => {
      const t = fbm(n, x, y, 2, 5);
      const vein = Math.abs(Math.sin((x * 3 + y * 2 + t * 4) * Math.PI));
      const v = Math.pow(1 - vein, 14);
      const cloud = 0.96 + t * 0.06;
      if (dark) {
        const k = v * 0.85;
        return [base[0] * cloud * (1 - k) + 235 * k, base[1] * cloud * (1 - k) + 235 * k, base[2] * cloud * (1 - k) + 232 * k];
      }
      const veinCol = hex.toLowerCase() === '#f1eadc' ? [176, 140, 80] : [120, 120, 126];
      const k = v * 0.7;
      return [base[0] * cloud * (1 - k) + veinCol[0]! * k, base[1] * cloud * (1 - k) + veinCol[1]! * k, base[2] * cloud * (1 - k) + veinCol[2]! * k];
    });
  },
  speckle: (hex) => {
    const n = makeNoise(5);
    let s = 1;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const dark = luminance(hexToRgb(hex)) < 0.35;
    const c = paint(hex, (x, y) => 0.97 + tileable(n, x, y, 8) * 0.05);
    const ctx = c.getContext('2d')!;
    for (let i = 0; i < 2600; i++) {
      const r = rnd() * 1.6 + 0.3;
      ctx.fillStyle = dark ? `rgba(255,255,255,${0.15 + rnd() * 0.4})` : `rgba(60,60,60,${0.08 + rnd() * 0.25})`;
      ctx.beginPath();
      ctx.arc(rnd() * SIZE, rnd() * SIZE, r, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  },
  tile: (hex) => {
    const n = makeNoise(9);
    return paint(hex, (x, y) => {
      // 2×2 tiles with grout per texture repeat
      const gx = (x * 2) % 1;
      const gy = (y * 2) % 1;
      const grout = gx < 0.006 || gx > 0.994 || gy < 0.006 || gy > 0.994;
      if (grout) return 0.72;
      return 0.97 + fbm(n, x, y, 4) * 0.08;
    });
  },
  brushed: (hex) => {
    const n = makeNoise(3);
    return paint(hex, (x, y) => 0.92 + tileable(n, x * 0.02, y, 300) * 0.08 + tileable(n, x, y, 6) * 0.03);
  },
  paint: (hex) => {
    const n = makeNoise(11);
    return paint(hex, (x, y) => 0.99 + tileable(n, x, y, 40) * 0.015, 128);
  },
};

const canvasCache = new Map<string, THREE.Texture>();
const urlCache = new Map<string, Promise<THREE.Texture | null>>();
const loader = new THREE.TextureLoader();

function setupTexture(tex: THREE.Texture, scale: number) {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.repeat.set(1 / scale, 1 / scale);
  tex.needsUpdate = true;
}

export function proceduralTexture(kind: string, hex: string, scale: number): THREE.Texture | null {
  const painter = proceduralPainters[kind];
  if (!painter) return null;
  const key = `${kind}|${hex}|${scale}`;
  let tex = canvasCache.get(key);
  if (!tex) {
    tex = new THREE.CanvasTexture(painter(hex));
    setupTexture(tex, scale);
    canvasCache.set(key, tex);
  }
  return tex;
}

function loadUrlTexture(key: string, scale: number): Promise<THREE.Texture | null> {
  const cacheKey = `${key}|${scale}`;
  let p = urlCache.get(cacheKey);
  if (!p) {
    p = loader
      .loadAsync(fileUrl(key))
      .then((tex) => {
        setupTexture(tex, scale);
        return tex;
      })
      .catch(() => null);
    urlCache.set(cacheKey, p);
  }
  return p;
}

const materialCache = new Map<string, THREE.MeshStandardMaterial>();

function variantSignature(v: MaterialVariant) {
  return [v.id, v.color_hex, v.texture_key, v.roughness, v.metalness, v.texture_scale_m].join('|');
}

/** Shared material for a variant. Uploaded textures load asynchronously; until then (or on failure) color_hex is used. */
export function materialForVariant(v: MaterialVariant | null | undefined): THREE.MeshStandardMaterial {
  if (!v) return fallbackMaterial;
  const sig = variantSignature(v);
  const cached = materialCache.get(sig);
  if (cached) return cached;
  const mat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(v.color_hex),
    roughness: v.roughness,
    metalness: v.metalness,
  });
  const scale = v.texture_scale_m > 0 ? v.texture_scale_m : 1;
  if (v.texture_key?.startsWith('proc:')) {
    const tex = proceduralTexture(v.texture_key.slice(5), v.color_hex, scale);
    if (tex) {
      mat.map = tex;
      mat.color.set('#ffffff');
    }
  } else if (v.texture_key) {
    void loadUrlTexture(v.texture_key, scale).then((tex) => {
      if (!tex) return; // keep color_hex fallback
      mat.map = tex;
      mat.color.set('#ffffff');
      mat.needsUpdate = true;
    });
  } else {
    const tex = proceduralTexture('paint', v.color_hex, 1);
    if (tex) {
      mat.map = tex;
      mat.color.set('#ffffff');
    }
  }
  if (v.normal_map_key) {
    void loadUrlTexture(v.normal_map_key, scale).then((tex) => {
      if (!tex) return;
      tex.colorSpace = THREE.NoColorSpace;
      mat.normalMap = tex;
      mat.needsUpdate = true;
    });
  }
  materialCache.set(sig, mat);
  return mat;
}

export const fallbackMaterial = new THREE.MeshStandardMaterial({ color: '#d9d4cc', roughness: 0.8 });
export const glassMaterial = new THREE.MeshPhysicalMaterial({
  color: '#cfe6f2',
  roughness: 0.05,
  metalness: 0,
  transparent: true,
  opacity: 0.25,
  depthWrite: false,
});
export const frameMaterial = new THREE.MeshStandardMaterial({ color: '#f4f2ee', roughness: 0.5 });
