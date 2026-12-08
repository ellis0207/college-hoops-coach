import { create } from 'zustand';
import type { World } from '../core/types';

export type Route =
  | { page: 'home' }
  | { page: 'conference'; id: string }
  | { page: 'team'; id: string }
  | { page: 'player'; id: string }
  | { page: 'coach'; id: string }
  | { page: 'recruits' }
  | { page: 'media' }
  | { page: 'saves' };

interface GameState {
  world: World | null;
  saveName: string;
  slot: string | null;
  route: Route;
  history: Route[];
  setWorld: (w: World | null, name?: string, slot?: string | null) => void;
  setSlot: (slot: string, name: string) => void;
  go: (r: Route) => void;
  back: () => void;
}

export const useGame = create<GameState>((set) => ({
  world: null,
  saveName: '',
  slot: null,
  route: { page: 'home' },
  history: [],
  setWorld: (world, name = '', slot = null) => set({ world, saveName: name, slot, route: { page: 'home' }, history: [] }),
  setSlot: (slot, saveName) => set({ slot, saveName }),
  go: (route) => set((s) => ({ route, history: [...s.history.slice(-30), s.route] })),
  back: () => set((s) => (s.history.length ? { route: s.history[s.history.length - 1], history: s.history.slice(0, -1) } : s)),
}));
