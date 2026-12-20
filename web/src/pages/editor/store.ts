// Editor state. Every change goes through applyAction (shared/sceneOps) or mutate(),
// both of which push an undo snapshot. AI actions use the same path.
import { create } from 'zustand';
import { applyAction, type SceneAction } from '../../../../shared/sceneOps';
import type { Catalog, Scene } from '../../../../shared/types';

const MAX_HISTORY = 100;

export interface EditorState {
  projectId: string;
  scene: Scene;
  history: Scene[];
  future: Scene[];
  selectedId: string | null;
  selectedWall: number | null;
  locked: boolean;
  catalog: Catalog | null;
  meshInfo: Record<string, { name: string; area: number }[]>;
  init: (projectId: string, scene: Scene, locked: boolean, catalog: Catalog) => void;
  dispatch: (actions: SceneAction | SceneAction[]) => Scene;
  mutate: (fn: (s: Scene) => Scene) => void;
  /** start a continuous change (drag): one undo snapshot, then transient updates */
  begin: () => void;
  transient: (fn: (s: Scene) => Scene) => void;
  undo: () => void;
  redo: () => void;
  restore: (snapshot: Scene) => void;
  select: (id: string | null) => void;
  selectWall: (i: number | null) => void;
  setMeshInfo: (elementId: string, info: { name: string; area: number }[]) => void;
}

const push = (history: Scene[], s: Scene) => [...history.slice(-MAX_HISTORY + 1), s];

export const useEditor = create<EditorState>((set, get) => ({
  projectId: '',
  scene: { version: 1, room: { id: 'room_1', name_en: '', name_ar: '', floor: [[0, 0], [1, 0], [1, 1]], wallHeight: 2.8, openings: [], surfaces: {} }, elements: [] },
  history: [],
  future: [],
  selectedId: null,
  selectedWall: null,
  locked: false,
  catalog: null,
  meshInfo: {},
  init: (projectId, scene, locked, catalog) => set({ projectId, scene, locked, catalog, history: [], future: [], selectedId: null, selectedWall: null }),
  dispatch: (actions) => {
    const { scene, catalog, locked } = get();
    if (locked) return scene;
    const list = Array.isArray(actions) ? actions : [actions];
    let next = scene;
    for (const a of list) next = applyAction(next, a, catalog ?? undefined);
    set((s) => ({ scene: next, history: push(s.history, scene), future: [] }));
    return next;
  },
  mutate: (fn) => {
    if (get().locked) return;
    set((s) => ({ scene: fn(s.scene), history: push(s.history, s.scene), future: [] }));
  },
  begin: () => {
    if (get().locked) return;
    set((s) => ({ history: push(s.history, s.scene), future: [] }));
  },
  transient: (fn) => {
    if (get().locked) return;
    set((s) => ({ scene: fn(s.scene) }));
  },
  undo: () =>
    set((s) => {
      const prev = s.history[s.history.length - 1];
      if (!prev || s.locked) return s;
      return { scene: prev, history: s.history.slice(0, -1), future: [s.scene, ...s.future] };
    }),
  redo: () =>
    set((s) => {
      const next = s.future[0];
      if (!next || s.locked) return s;
      return { scene: next, future: s.future.slice(1), history: push(s.history, s.scene) };
    }),
  restore: (snapshot) => get().mutate(() => snapshot),
  select: (id) => set({ selectedId: id }),
  selectWall: (i) => set({ selectedWall: i }),
  setMeshInfo: (elementId, info) => set((s) => ({ meshInfo: { ...s.meshInfo, [elementId]: info } })),
}));
