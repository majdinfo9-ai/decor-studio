import { describe, expect, it } from 'vitest';
import { SEED_CATALOG, buildDemoScene } from '../../../shared/seed-data';
import { buildRenderPrompt, describeMaterials } from './render';

const catalog = { categories: SEED_CATALOG.categories, materials: SEED_CATALOG.materials, variants: SEED_CATALOG.variants } as never;

describe('render prompt', () => {
  it('lists the chosen finishes, using customer picks over defaults', () => {
    const scene = buildDemoScene();
    const lines = describeMaterials(scene, catalog, { 'el_tall::front': { materialId: 'mat_walnut', variantId: 'var_walnut_dark' } });
    expect(lines.find((l) => l.startsWith('Tall pantry'))).toContain('Walnut veneer, Dark');
    expect(lines.find((l) => l.startsWith('floor'))).toContain('Porcelain tile');
  });
  it('asks to keep the layout and includes the user note', () => {
    const p = buildRenderPrompt(buildDemoScene(), catalog, {}, 'evening light');
    expect(p).toContain('Keep EXACTLY the same camera angle');
    expect(p).toContain('evening light');
  });
});
