import { simOptionsFor } from '../core/options';
import { usePrefs } from './prefs';
import { create } from 'zustand';
import type { World } from '../core/types';
import type { GameResult } from '../sim/types';
import type { SkipKind } from '../season/season';
import { runSkip, runUntil } from '../worker/advance';
import type { GameControl, LiveView } from '../sim/types';
import { newControl, runGame } from '../sim/engine';
import { gameSeed, prepareGame, recordResult } from '../season/season';
import { hourIndex, parseKey } from '../season/calendar';
import { GAME_HOURS } from '../season/schedule';
import { prepareTeam } from '../sim/prep';
import type { PendingScene } from '../core/types';
import { answerScene, buildScene, type Scene } from '../career/scenes';
import { answerTalk, startTalk, type Talk } from '../roster/talks';

/** A game being shown live (5.01-5.15). */
export interface LiveSession {
  gen: Generator<LiveView | null, GameResult, void>;
  ctl: GameControl | null;
  view: LiveView | null;
  result: GameResult | null;
  gameId: number | null;
  homeId: string;
  awayId: string;
  seed: string;
  recorded: boolean;
}

export type Route =
  | { page: 'office' }
  | { page: 'inbox' }
  | { page: 'scores'; day?: string }
  | { page: 'rankings'; tab?: 'ap' | 'coaches' | 'net' | 'bracketology' | 'power' | 'preseason' }
  | { page: 'tourneys'; id?: string }
  | { page: 'stats'; level?: string }
  | { page: 'box'; gameId: number }
  | { page: 'live' }
  | { page: 'strategy'; tab?: 'systems' | 'depth' | 'gameplan' | 'practice' }
  | { page: 'home' }
  | { page: 'conference'; id: string }
  | { page: 'team'; id: string }
  | { page: 'player'; id: string }
  | { page: 'coach'; id: string }
  | { page: 'recruiting'; tab?: 'board' | 'find' | 'classes' | 'calendar' }
  | { page: 'portal' }
  | { page: 'myteam'; tab?: 'roster' | 'locker' | 'money' }
  | { page: 'draft' }
  | { page: 'media'; tab?: 'headlines' | 'social' | 'boards' | 'press' | 'rivals' | 'sport' | 'awards' | 'people' }
  | { page: 'create' }
  | { page: 'career'; tab?: 'now' | 'history' | 'tree' | 'records' | 'feats' }
  | { page: 'jobs'; tab?: 'talks' | 'market' | 'coaches' }
  | { page: 'staff' }
  | { page: 'program'; tab?: 'budget' | 'facilities' | 'donors' | 'tickets' | 'compliance' }
  | { page: 'saves' }
  | { page: 'settings' }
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
  advanceTo: (until: number) => Promise<void>;
  /** A conversation on screen (9.14, 7.12), and what came of it. */
  talk: { talk: Talk; reply: string | null } | null;
  openTalk: (playerId: string, topic: string, pendingId?: number, data?: Record<string, string | number>) => void;
  answer: (optionId: string) => void;
  closeTalk: () => void;
  /** What happened when you last did something with a player or your program. */
  note: { key: string; ok: boolean; text: string } | null;
  /** Do something in the world and show the result next to whatever you clicked. */
  attempt: (key: string, fn: (w: World, teamId: string) => { ok: boolean; text: string }) => void;
  /** The same, for things about your own career. Works between jobs too. */
  act: (key: string, fn: (w: World) => { ok: boolean; text: string }) => void;
  /** A meeting with your AD, a donor, an assistant or a reporter, and what came of it (15.08). */
  scene: { scene: Scene; reply: string | null } | null;
  openScene: (p: PendingScene) => void;
  answerScene: (optionId: string) => void;
  closeScene: () => void;
  /** The press conference on screen, by id (13.08). */
  presser: number | null;
  openPresser: (id: number | null) => void;
  live: LiveSession | null;
  /** Start a live game: a scheduled one (moves the clock to tip first) or an exhibition. */
  startLive: (o: { gameId?: number; homeId?: string; awayId?: string; neutral?: boolean; coach: 'home' | 'away' | null }) => Promise<string | null>;
  /** Run the live game forward. `until` stops at halftime or the end; otherwise one possession. */
  stepLive: (until?: 'possession' | 'halftime' | 'final') => void;
  /** Put an exhibition on screen near the end, close, for the tutorial. */
  startLesson: () => void;
  closeLive: () => void;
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
      const p = usePrefs.getState();
      const { world, result } = await runSkip(w, kind, (label, pct) => set({ busy: { label, pct } }), { injuries: !p.stopInjuries, calendar: !p.stopCalendar, career: !p.stopCareer });
      set((s) => ({ world, busy: null, lastStop: result.stopped, tick: s.tick + 1 }));
    } catch (e) {
      set({ busy: null, lastStop: `The clock stopped: ${e instanceof Error ? e.message : String(e)}` });
    }
  },
  advanceTo: async (until) => {
    const w = get().world;
    if (!w || get().busy) return;
    set({ busy: { label: 'Moving the clock', pct: 0 } });
    try {
      const { world, result } = await runUntil(w, until, {}, (label, pct) => set({ busy: { label, pct } }));
      set((s) => ({ world, busy: null, lastStop: result.stopped, tick: s.tick + 1 }));
    } catch (e) {
      set({ busy: null, lastStop: `The clock stopped: ${e instanceof Error ? e.message : String(e)}` });
    }
  },
  talk: null,
  openTalk: (playerId, topic, pendingId, data) => {
    const w = get().world;
    const me = w?.seasonState?.followTeamId;
    if (!w || !me || get().busy) return;
    const talk = startTalk(w, me, playerId, topic, pendingId, data);
    set((s) => ({ talk: { talk, reply: null }, tick: s.tick + 1 }));
  },
  answer: (optionId) => {
    const w = get().world;
    const me = w?.seasonState?.followTeamId;
    const cur = get().talk;
    if (!w || !me || !cur || cur.reply) return;
    const reply = answerTalk(w, me, cur.talk, optionId);
    set((s) => ({ talk: { talk: cur.talk, reply }, tick: s.tick + 1 }));
  },
  closeTalk: () => set({ talk: null }),
  note: null,
  attempt: (key, fn) => {
    const w = get().world;
    const me = w?.seasonState?.followTeamId;
    if (!w || !me || get().busy) return;
    const r = fn(w, me);
    set((s) => ({ note: { key, ...r }, tick: s.tick + 1 }));
  },
  act: (key, fn) => {
    const w = get().world;
    if (!w || get().busy) return;
    const r = fn(w);
    set((s) => ({ note: { key, ...r }, tick: s.tick + 1 }));
  },
  scene: null,
  openScene: (p) => {
    const w = get().world;
    if (!w || get().busy) return;
    set({ scene: { scene: buildScene(w, p), reply: null } });
  },
  answerScene: (optionId) => {
    const w = get().world;
    const cur = get().scene;
    if (!w || !cur || cur.reply !== null) return;
    const reply = answerScene(w, cur.scene.pending, optionId);
    set((s) => ({ scene: { scene: cur.scene, reply }, tick: s.tick + 1 }));
  },
  closeScene: () => set({ scene: null }),
  presser: null,
  openPresser: (presser) => { if (!get().busy) set({ presser }); },
  live: null,
  startLive: async ({ gameId, homeId, awayId, neutral, coach }) => {
    let w = get().world;
    if (!w) return 'No world is open.';
    let seed: string;
    let home, away;
    let gid: number | null = null;
    if (gameId !== undefined) {
      const st = w.seasonState!;
      const g0 = st.games.find((x) => x.id === gameId);
      if (!g0) return 'That game is not on the schedule.';
      if (g0.result) return 'That game is already final.';
      const tip = hourIndex({ ...parseKey(g0.day), hour: g0.hour });
      if (hourIndex(w.date) >= tip + GAME_HOURS) return 'That game is already over.';
      if (hourIndex(w.date) < tip) {
        await get().advanceTo(tip);
        w = get().world!;
      }
      const g = w.seasonState!.games.find((x) => x.id === gameId)!;
      if (g.result) return 'That game is already final.';
      seed = gameSeed(w, w.seasonState!, g);
      ({ home, away } = prepareGame(w, g));
      neutral = g.neutral;
      gid = g.id;
      homeId = g.homeId;
      awayId = g.awayId;
    } else {
      if (!homeId || !awayId) return 'Pick two teams.';
      seed = `exhibition:${homeId}:${awayId}:${Date.now()}`;
      home = prepareTeam(w, homeId);
      away = prepareTeam(w, awayId);
    }
    const ctl = coach ? newControl(coach) : null;
    const gen = runGame(home, away, { seed, neutral, playByPlay: true, live: true, ...simOptionsFor(w) }, ctl ?? undefined);
    const first = gen.next();
    set({ live: { gen, ctl, view: first.done ? null : first.value, result: first.done ? first.value : null, gameId: gid, homeId: homeId!, awayId: awayId!, seed, recorded: false }, route: { page: 'live' } });
    return null;
  },
  startLesson: () => {
    const w = get().world;
    const me = w?.seasonState?.followTeamId;
    if (!w || !me) return;
    const league = Object.values(w.teams).filter((t) => t.conferenceId === w.teams[me].conferenceId && t.id !== me).map((t) => t.id).sort();
    // Try games until one is tight with four minutes left.
    for (let i = 0; i < 60; i++) {
      const awayId = league[i % league.length];
      const seed = `lesson:${me}:${awayId}:${i}`;
      const ctl = newControl('home');
      const gen = runGame(prepareTeam(w, me), prepareTeam(w, awayId), { seed, playByPlay: true, live: true, ...simOptionsFor(w) }, ctl);
      let view: LiveView | null = null;
      for (;;) {
        const n = gen.next();
        if (n.done) break;
        if (n.value) view = n.value;
        if (view?.stage === 'live' && view.period === 2 && view.clock <= 245) break;
      }
      if (!view || view.stage !== 'live' || (Math.abs(view.home.score - view.away.score) > 4 && i < 59)) continue;
      set({ live: { gen, ctl, view, result: null, gameId: null, homeId: me, awayId, seed, recorded: false }, route: { page: 'live' }, history: [] });
      return;
    }
  },
  stepLive: (until = 'possession') => {
    const live = get().live;
    if (!live || live.result) return;
    let view = live.view;
    let result: GameResult | null = null;
    for (;;) {
      const n = live.gen.next();
      if (n.done) { result = n.value; break; }
      view = n.value;
      if (until === 'possession') break;
      if (until === 'halftime' && view?.stage === 'halftime') break;
      if (view?.stage === 'final') { const d = live.gen.next(); if (d.done) result = d.value; break; }
    }
    if (view?.stage === 'final' && !result) { const d = live.gen.next(); if (d.done) result = d.value; }
    let recorded = live.recorded;
    if (result && live.gameId !== null && !recorded) {
      const w = get().world!;
      const st = w.seasonState!;
      const g = st.games.find((x) => x.id === live.gameId);
      if (g && !g.result) {
        recordResult(w, st, g, result);
        // Being on the bench for it is how you get better at it (3.06).
        const me = w.career?.user;
        if (me && live.ctl) me.worked.live = (me.worked.live ?? 0) + 1;
      }
      recorded = true;
    }
    set((s) => ({ live: { ...live, view, result, recorded }, tick: s.tick + 1 }));
  },
  closeLive: () => {
    const live = get().live;
    set({ live: null });
    // After a scheduled game, move the clock to when it would have ended.
    if (live?.recorded && live.gameId !== null) {
      const w = get().world!;
      const g = w.seasonState!.games.find((x) => x.id === live.gameId);
      if (g) {
        const end = hourIndex({ ...parseKey(g.day), hour: g.hour }) + GAME_HOURS;
        if (hourIndex(w.date) < end) void get().advanceTo(end);
      }
    }
  },
  setWorld: (world, name = '', slot = null) => set({ world, saveName: name, slot, route: world && !world.career?.user && !world.seasonState?.followTeamId ? { page: 'create' } : { page: 'office' }, history: [], note: null, scene: null, talk: null, presser: null, live: null, lastStop: null }),
  setSlot: (slot, saveName) => set({ slot, saveName }),
  go: (route) => set((s) => ({ route, note: null, history: [...s.history.slice(-30), s.route] })),
  back: () => set((s) => (s.history.length ? { route: s.history[s.history.length - 1], history: s.history.slice(0, -1) } : s)),
}));
