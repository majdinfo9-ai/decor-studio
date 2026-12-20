import { create } from 'zustand';
import type { Catalog, Settings } from '../../../shared/types';
import { api } from './api';

interface CatalogState {
  catalog: Catalog | null;
  settings: Settings | null;
  loading: boolean;
  load: (force?: boolean) => Promise<Catalog>;
  loadSettings: () => Promise<Settings>;
}

export const useCatalog = create<CatalogState>((set, get) => ({
  catalog: null,
  settings: null,
  loading: false,
  load: async (force) => {
    const cur = get().catalog;
    if (cur && !force) return cur;
    set({ loading: true });
    try {
      const { catalog } = await api<{ catalog: Catalog }>('/catalog');
      set({ catalog });
      return catalog;
    } finally {
      set({ loading: false });
    }
  },
  loadSettings: async () => {
    const cur = get().settings;
    if (cur) return cur;
    const { settings } = await api<{ settings: Settings }>('/public/settings');
    set({ settings });
    return settings;
  },
}));
