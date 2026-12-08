import { create } from 'zustand';
import type { World } from '../core/types';
import type { GameResult } from '../sim/types';
import type { SkipKind } from '../season/season';
import { runSkip } from '../worker/advance';

export type Route =
  | { page: 'office' }
  | { page: 'inbox' }
  | { page: 'scores'; day?: string }
  | { page: 'rankings'; tab?: 'ap' | 'coaches' | 'net' | 'bracketology' }
  | { page: 'tourneys'; id?: string }
  | { page: 'stats'; level?: string }
  | { page: 'box'; gameId: number }
  | { page: 'home' }
  | { page: 'conference'; id: string }
  | { page: 'team'; id: string }
  | { page: 'player'; id: string }
  | { page: 'coach'; id: string }
  | { page: 'recruits' }
  | { page: 'media' }
  | { page: 'saves' }
  | { page: 'game'; homeId?: string };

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
  lastGame: GameResult | null;
  setLastGame: (g: GameResult | null) => void;
  /** Bumped whenever the world changes in place, so screens redraw. */
  tick: number;
  touch: () => void;
  /** Change the world in place, then redraw. */
  mutate: (fn: (w: World) => void) => void;
  busy: { label: string; pct: number } | null;
  lastStop: string | null;
  skip: (kind: SkipKind) => Promise<void>;
}

export const useGame = create<GameState>((set, get) => ({
  world: null,
  saveName: '',
  slot: null,
  route: { page: 'office' },
  history: [],
  lastGame: null,
  setLastGame: (lastGame) => set({ lastGame }),
  tick: 0,
  touch: () => set((s) => ({ tick: s.tick + 1 })),
  mutate: (fn) => { const w = get().world; if (w) { fn(w); set((s) => ({ tick: s.tick + 1 })); } },
  busy: null,
  lastStop: null,
  skip: async (kind) => {
    const w = get().world;
    if (!w || get().busy) return;
    set({ busy: { label: 'Moving the clock', pct: 0 } });
    try {
      const { world, result } = await runSkip(w, kind, (label, pct) => set({ busy: { label, pct } }));
      set((s) => ({ world, busy: null, lastStop: result.stopped, tick: s.tick + 1 }));
    } catch (e) {
      set({ busy: null, lastStop: `The clock stopped: ${e instanceof Error ? e.message : String(e)}` });
    }
  },
  setWorld: (world, name = '', slot = null) => set({ world, saveName: name, slot, route: { page: 'office' }, history: [] }),
  setSlot: (slot, saveName) => set({ slot, saveName }),
  go: (route) => set((s) => ({ route, history: [...s.history.slice(-30), s.route] })),
  back: () => set((s) => (s.history.length ? { route: s.history[s.history.length - 1], history: s.history.slice(0, -1) } : s)),
}));
