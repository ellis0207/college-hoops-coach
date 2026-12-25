import { Rng, clamp } from '../core/rng';
import { shotSpot } from '../sim/shots';
import { isZone } from '../sim/systems';
import type { LiveSide, LiveView, PlayEvent } from '../sim/types';

/**
 * Turns one possession from the engine into a script the 3D court can act out (5.16-5.18, 5.20).
 * The engine decides what happened; this only decides where people stood while it did. It is pure
 * and seeded, so the same possession always looks the same and a replay is just the script again.
 *
 * Units are feet and seconds. x runs along the floor (baskets at +/-41.75), z across it (benches at
 * negative z, television cameras at positive z), y up.
 */

export const RIM_X = 41.75;
export const RIM_Y = 10;
export const HALF_L = 47;
export const HALF_W = 25;
export const BENCH_Z = -30;
const BALL_R = 0.39;
/** When the ball leaves the hand, in seconds from the start of the act. The recorded shots are lined up with these. */
export const RELEASE = { jumper: 0.55, layup: 0.6, dunk: 0.6, freethrow: 0.8, hook: 0.5 } as const;

export type SideKey = 'home' | 'away';
export interface Pt { x: number; z: number }
export interface P3 extends Pt { y: number }
export type Act = 'jumper' | 'layup' | 'dunk' | 'hook' | 'block' | 'rebound' | 'pass' | 'freethrow' | 'cheer' | 'hands-up' | 'down' | 'tip' | 'huddle';
export interface Key extends Pt { t: number; cut?: boolean }
export interface Track { id: string; side: SideKey; keys: Key[]; acts: { t0: number; t1: number; act: Act }[] }
export type BallSeg =
  | { t0: number; t1: number; kind: 'hold' | 'dribble'; id: string }
  | { t0: number; t1: number; kind: 'fly'; from: string | P3; to: string | P3; arc: number }
  | { t0: number; t1: number; kind: 'drop'; from: P3; to: P3 };
export type MarkKind = 'made' | 'dunk' | 'three' | 'miss' | 'block' | 'steal' | 'turnover' | 'whistle' | 'buzzer' | 'horn' | 'tech' | 'bark' | 'timeout' | 'final' | 'tip' | 'injury' | 'shot' | 'foul';
export interface Mark {
  t: number; kind: MarkKind; side: SideKey | null; big?: boolean; who?: string;
  /** The score and clock once this play is known, and the kind of shot. The crowd reads these. */
  home?: number; away?: number; clock?: number; shot?: PlayEvent['shot'];
  /** A miss that touched nothing. */
  air?: boolean;
}
export interface Script {
  dur: number;
  period: number;
  attack: 1 | -1;
  offense: SideKey;
  tracks: Track[];
  ball: BallSeg[];
  /** When each new play shows up in the feed and on the score bug: total plays known by time t. */
  reveals: { t: number; n: number }[];
  /** Game clock at points in the script. */
  clock: { t: number; c: number }[];
  marks: Mark[];
  /** The part worth seeing again, if any. */
  replay?: { from: number; to: number; who: string; label: string };
  /** Who is shooting free throws, for the name graphic. */
  featured: { t0: number; t1: number; id: string }[];
}

export interface Carry { pos: Record<string, Pt>; holder: string | null }

const POS_ORDER: Record<string, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
/** Half-court spots: feet from the rim toward midcourt, and feet across. */
const SPOTS: [number, number][] = [[25, 1], [17, -18.5], [15, 18.5], [12, -8], [5, 7.5]];
const ZONE: [number, number][] = [[18, -6], [18, 6], [7, -13], [7, 13], [5, 0]];
const LANE: [number, number][] = [[4, 8], [4, -8], [7.5, 8], [7.5, -8], [11, 8], [11, -8]];
export const benchSpot = (side: SideKey, i: number): Pt => ({ x: (side === 'home' ? -1 : 1) * (13 + i * 2.7), z: BENCH_Z });
export const coachSpot = (side: SideKey): Pt => ({ x: side === 'home' ? -15 : 15, z: -26.6 });
const TABLE: Pt = { x: 0, z: -26.5 };

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.z - b.z);
const other = (s: SideKey): SideKey => (s === 'home' ? 'away' : 'home');

/** Which way a team shoots: home attacks the right basket in the first half, the left after. */
export const attackDir = (side: SideKey, period: number): 1 | -1 => ((side === 'home') === (period === 1) ? 1 : -1);

export interface BuildOptions { rate: number; seed: string; from: number }

export function buildScript(prev: LiveView | null, v: LiveView, carry: Carry, o: BuildOptions): Script {
  const rng = new Rng(`court:${o.seed}:${o.from}`);
  const events = v.plays.slice(o.from);
  const sideOf = (teamId: string | null): SideKey | null => (teamId === v.home.id ? 'home' : teamId === v.away.id ? 'away' : null);
  let period = events[0]?.period ?? v.period;
  const samePeriod = !!prev && prev.period === period && prev.stage !== 'halftime';
  const full = (p: number) => (p <= 2 ? 1200 : 300);
  const startClock = prev && prev.period === period ? prev.clock : full(period);

  // Everything after a dead ball moves quicker when the user is watching faster.
  const dead = clamp(2.2 / o.rate, 0.22, 1);
  const players = new Map<string, { side: SideKey; pos: number }>();
  for (const [k, s] of [['home', v.home], ['away', v.away]] as [SideKey, LiveSide][]) for (const p of s.players) players.set(p.id, { side: k, pos: POS_ORDER[p.position] ?? 2 });
  const onIds = (s: LiveSide, on: number[]) => on.map((i) => s.players[i].id);
  const now: Record<SideKey, string[]> = { home: onIds(v.home, v.home.on), away: onIds(v.away, v.away.on) };
  const five: Record<SideKey, string[]> = {
    home: samePeriod ? onIds(prev.home, prev.home.on) : [...now.home],
    away: samePeriod ? onIds(prev.away, prev.away.on) : [...now.away],
  };
  // Someone who checked in mid-possession and did something was already out there, as far as the camera knows.
  const ensure = (id: string | undefined) => {
    const p = id ? players.get(id) : undefined;
    if (!id || !p || five[p.side].includes(id)) return;
    const out = five[p.side].findIndex((x) => !now[p.side].includes(x) && !events.some((e) => e.who === x || e.other === x));
    five[p.side][out >= 0 ? out : 4] = id;
  };
  if (samePeriod) for (const e of events) { if (e.kind !== 'injury') { ensure(e.who); ensure(e.other); } }

  const first = events.find((e) => ['made', 'miss', 'turnover', 'steal', 'block', 'foul', 'ft-made', 'ft-miss', 'tip'].includes(e.kind) && e.teamId);
  const doer = sideOf(first?.teamId ?? null);
  let off: SideKey = !doer ? (prev?.possession ?? v.possession) : ['steal', 'block', 'foul'].includes(first!.kind) ? other(doer) : doer;
  const firstOff = off;

  const tracks = new Map<string, Track>();
  const at: Record<string, Pt> = {};
  let t = 0;
  const track = (id: string): Track => {
    let tr = tracks.get(id);
    if (!tr) {
      const p = players.get(id)!;
      const start = at[id] ?? carry.pos[id] ?? TABLE;
      at[id] = start;
      tr = { id, side: p.side, keys: [{ t: 0, ...start }], acts: [] };
      tracks.set(id, tr);
    }
    return tr;
  };
  const lastKey = (id: string) => { const k = track(id).keys; return k[k.length - 1]; };
  /** Be at a spot by a time, leaving no earlier than t0. If nobody could run that fast, the picture cuts. */
  const go = (id: string, p: Pt, t0: number, t1: number, max = 23) => {
    const tr = track(id);
    let k = lastKey(id);
    if (t0 > k.t + 0.01) { tr.keys.push({ t: t0, x: k.x, z: k.z }); k = lastKey(id); }
    const span = Math.max(0.02, t1 - k.t);
    const d = dist(k, p);
    if (d / span > max) {
      const f = 1 - (max * span) / d;
      tr.keys.push({ t: k.t, x: k.x + (p.x - k.x) * f, z: k.z + (p.z - k.z) * f, cut: true });
    }
    tr.keys.push({ t: k.t + span, x: p.x, z: p.z });
    at[id] = p;
  };
  const act = (id: string, a: Act, t0: number, t1: number) => { track(id).acts.push({ t0, t1, act: a }); };
  for (const s of ['home', 'away'] as const) for (const id of five[s]) track(id);

  const ball: BallSeg[] = [];
  const marks: Mark[] = [];
  const reveals: Script['reveals'] = [];
  const clock: Script['clock'] = [{ t: 0, c: startClock }];
  const featured: Script['featured'] = [];
  let ballT = 0;
  let holder: string | null = carry.holder && players.has(carry.holder) ? carry.holder : null;
  const hold = (to: number, dribble: boolean) => { if (holder && to > ballT + 0.001) { ball.push({ t0: ballT, t1: to, kind: dribble ? 'dribble' : 'hold', id: holder }); ballT = to; } };
  const pass = (to: string, t0: number, dur: number) => {
    if (!holder || holder === to) return;
    hold(t0, true);
    act(holder, 'pass', t0 - 0.2, t0 + 0.25);
    ball.push({ t0: ballT, t1: ballT + dur, kind: 'fly', from: holder, to, arc: 0.6 });
    ballT += dur;
    holder = to;
  };
  const fly = (to: string | P3, dur: number, arc: number, from: string | P3) => { ball.push({ t0: ballT, t1: ballT + dur, kind: 'fly', from, to, arc }); ballT += dur; };

  let dir = attackDir(off, period);
  const rim = (): P3 => ({ x: dir * RIM_X, y: RIM_Y, z: 0 });
  const spot = (d: number, z: number): Pt => ({ x: dir * (RIM_X - d), z: clamp(z, -HALF_W + 1.2, HALF_W - 1.2) });
  const sorted = (s: SideKey) => [...five[s]].sort((a, b) => players.get(a)!.pos - players.get(b)!.pos || (a < b ? -1 : 1));
  const guardOf = (s: SideKey) => sorted(s)[0];

  /** Defenders stay between their man and the rim, or in their area. */
  const defend = (t0: number, t1: number) => {
    const d = sorted(other(off));
    const o5 = sorted(off);
    const zone = isZone((off === 'home' ? v.away : v.home).defense);
    const hp = holder && at[holder] ? at[holder] : spot(22, 0);
    d.forEach((id, i) => {
      let p: Pt;
      if (zone) p = spot(ZONE[i][0], ZONE[i][1] + clamp(hp.z * 0.35, -6, 6));
      else {
        const m = at[o5[i]] ?? spot(20, 0);
        const r = rim();
        const away = Math.max(0.1, dist(m, r));
        const gap = o5[i] === holder ? Math.min(3.4, away * 0.4) : clamp(away * 0.3, 2.6, 8);
        p = { x: m.x + ((r.x - m.x) / away) * gap, z: m.z + ((r.z - m.z) / away) * gap };
      }
      go(id, p, t0, t1 + 0.12, 25);
    });
  };

  interface Aim { id: string; helper?: string; at: Pt; drive: boolean }
  /** Bring it up, move it around, and end with the ball where the play needs it, dt seconds from now. */
  const lead = (dt: number, aim: Aim | null, fresh: boolean) => {
    const t0 = t;
    const end = t + dt;
    const quick = dt < 1.9;
    const o5 = sorted(off);
    if (!holder || players.get(holder)?.side !== off || !five[off].includes(holder)) { hold(t0, false); holder = quick && aim ? aim.helper ?? aim.id : guardOf(off); }
    const settle = quick ? 0.02 : fresh ? Math.min(dt * 0.5, 4.6) : Math.min(dt * 0.35, 1.4);
    const flip = rng.chance(0.5) ? -1 : 1;
    o5.forEach((id, i) => {
      const [d, z] = SPOTS[i];
      const p = spot(d + rng.range(-2, 2), z * flip + rng.range(-2, 2));
      if (quick && aim?.id === id) return;
      go(id, p, t0, t0 + settle * rng.range(0.85, 1), quick ? 23 : 21);
    });
    if (!quick && fresh && holder !== guardOf(off) && dt > 3.4) pass(guardOf(off), t0 + 0.45, 0.45);
    defend(t0, t0 + settle);
    let c = t0 + settle;
    const stop = end - (aim?.helper ? 1.15 : 1.9);
    // Work it around.
    while (stop - c > 2.4) {
      const step = rng.range(1.7, 2.8);
      const to = rng.pick(o5.filter((x) => x !== holder));
      const mover = rng.pick(o5.filter((x) => x !== to && x !== holder));
      const s = SPOTS[rng.int(0, 4)];
      go(mover, spot(s[0] + rng.range(-3, 3), s[1] * flip + rng.range(-3, 3)), c, c + step, 15);
      const h = holder!;
      go(h, { x: at[h].x + rng.range(-3, 3), z: clamp(at[h].z + rng.range(-4, 4), -23, 23) }, c, c + step * 0.6, 10);
      if (rng.chance(0.75)) pass(to, c + step * 0.62, 0.42);
      defend(c, c + step);
      c += step;
    }
    if (aim) {
      if (aim.helper && holder !== aim.helper && !quick) pass(aim.helper, Math.max(c, end - 2), 0.38);
      else if (aim.helper && quick) holder = aim.helper;
      const catchAt = aim.helper ? Math.max(ballT + 0.05, end - (aim.drive ? 0.85 : 0.9)) : Math.max(ballT + 0.05, end - (aim.drive ? 1.8 : 1.5));
      if (quick && !fresh) go(aim.id, spot(aim.drive ? 13 : 16, aim.at.z * 0.7), t0, t0 + 0.02);
      go(aim.id, aim.at, Math.max(lastKey(aim.id).t, end - (aim.drive ? 1.05 : 1.3)), end - (aim.drive ? 0 : 0.28), 22);
      if (holder !== aim.id) { if (end - ballT > 0.5) pass(aim.id, Math.min(catchAt, end - 0.45), 0.34); else { hold(Math.max(ballT, t0), false); holder = aim.id; } }
      defend(Math.max(c, end - 1), end);
    }
    hold(end, true);
    ballT = Math.max(ballT, end);
    t = end;
  };

  // The same spots the shot charts use, so what you saw is what gets charted.
  const spotFor = (e: PlayEvent): { at: Pt; drive: boolean } => {
    const { out, across } = shotSpot(e);
    return { at: spot(out, across), drive: e.shot === 'rim' };
  };
  const shotAct = (e: PlayEvent): Act => (e.shot === 'rim' ? (/dunk/.test(e.text) ? 'dunk' : /floater/.test(e.text) ? 'jumper' : 'layup') : e.shot === 'post' ? 'hook' : 'jumper');

  let linedUp = false;
  const lineUp = (shooter: string) => {
    if (linedUp) return;
    linedUp = true;
    const t1 = t + 1.7 * dead + 0.12;
    go(shooter, spot(13.75, 0), t, t1, 60);
    const mates = sorted(off).filter((x) => x !== shooter).reverse();
    const foes = sorted(other(off)).reverse();
    [foes[0], foes[1], mates[0], mates[1], foes[2]].forEach((id, i) => go(id, spot(...LANE[i]), t, t1, 60));
    [mates[2], mates[3], foes[3], foes[4]].forEach((id, i) => go(id, spot(24 + i * 1.5, (i % 2 ? 1 : -1) * (6 + i * 2)), t, t1, 60));
    holder = shooter;
    ballT = Math.max(ballT, t);
    hold(t1, false);
    t = t1;
  };
  const change = (s: SideKey) => {
    const out = five[s].filter((id) => !now[s].includes(id));
    const inn = now[s].filter((id) => !five[s].includes(id));
    out.forEach((id, i) => {
      const n = inn[i];
      if (!n) return;
      const p = at[id];
      go(id, { x: benchSpot(s, i + 1).x, z: BENCH_Z + 3 }, t, t + 1.6 * dead + 0.2, 26);
      at[n] = { x: TABLE.x + (s === 'home' ? -3 : 3) - i * 1.5, z: TABLE.z };
      const tr = track(n);
      tr.keys = [{ t: 0, ...at[n] }];
      go(n, { x: clamp(p.x, -44, 44), z: clamp(p.z, -20, 22) }, t, t + 1.8 * dead + 0.2, 26);
      five[s][five[s].indexOf(id)] = n;
    });
    if (out.length && inn.length) { hold(t + 1.2 * dead, false); t += 1.2 * dead; ballT = Math.max(ballT, t); }
  };
  const highlight = (score: number, e: PlayEvent, from: number, to: number, label: string) => {
    if (score >= 2 && e.who && (!best || score > best.score)) best = { score, from: Math.max(0, from), to, who: e.who, label };
  };
  let best: { score: number; from: number; to: number; who: string; label: string } | null = null as { score: number; from: number; to: number; who: string; label: string } | null;

  // Nothing to act out (the game was joined or skipped ahead): just show the next set.
  if (!events.length) {
    sorted(off).forEach((id, i) => { const p = spot(...SPOTS[i]); at[id] = p; track(id).keys = [{ t: 0, ...p }]; });
    holder = guardOf(off);
    const o5 = sorted(off);
    sorted(other(off)).forEach((id, i) => { const m = at[o5[i]]; const p = { x: m.x + dir * 4, z: m.z * 0.8 }; at[id] = p; track(id).keys = [{ t: 0, ...p }]; });
  }

  let cNow = startClock;
  let fresh = true;
  events.forEach((e, i) => {
    // A new half: the clock goes back up and the teams switch ends.
    if (e.period !== period) { period = e.period; cNow = full(period); clock.push({ t, c: cNow }); dir = attackDir(off, period); fresh = true; holder = null; }
    const next = events[i + 1];
    const s = sideOf(e.teamId);
    const shot = e.kind === 'made' || e.kind === 'miss' || e.kind === 'block';
    const dt = Math.max(0, cNow - e.clock);
    const shooterId = e.kind === 'block' ? e.other : e.who;
    const live = shot || ((e.kind === 'steal' || e.kind === 'turnover' || e.kind === 'foul') && dt > 0);
    if (live) {
      const ballId = shot ? shooterId! : e.kind === 'turnover' ? e.who! : e.other ?? holder ?? guardOf(off);
      if (players.get(ballId)?.side && players.get(ballId)!.side !== off) { off = players.get(ballId)!.side; dir = attackDir(off, period); holder = null; }
      const where = shot ? spotFor(e) : { at: spot(rng.range(15, 25), rng.range(-14, 14)), drive: false };
      const span = clamp(dt / o.rate, fresh ? (o.rate > 8 ? 1.1 : 3.2) : o.rate > 8 ? 0.7 : 1.5, 28);
      lead(span, { id: ballId, helper: e.kind === 'made' && e.other !== ballId ? e.other : undefined, ...where }, fresh);
      fresh = false;
    }
    cNow = Math.min(cNow, e.clock);
    clock.push({ t, c: cNow });
    const show = (when: number) => reveals.push({ t: when, n: o.from + i + 1 });
    const crunch = e.period >= 2 && e.clock <= 90 && Math.abs(e.home - e.away) <= 5;
    const had = marks.length;

    if (e.kind === 'tip' && e.who && e.other) {
      go(e.who, { x: e.who < e.other ? -1 : 1, z: 0 }, t, t + 0.02, 1e6);
      go(e.other, { x: e.who < e.other ? 1 : -1, z: 0 }, t, t + 0.02, 1e6);
      for (const k of ['home', 'away'] as const) five[k].filter((x) => x !== e.who && x !== e.other).forEach((id, n) => { const a = n * 1.55 + (k === 'home' ? 0.35 : 1.1); go(id, { x: Math.cos(a) * 8.5, z: Math.sin(a) * 8.5 }, t, t + 0.02, 1e6); });
      act(e.who, 'tip', 0.35, 1.5); act(e.other, 'tip', 0.4, 1.5);
      ball.push({ t0: 0, t1: 0.9, kind: 'fly', from: { x: 0, y: 5, z: 0 }, to: { x: 0, y: 11, z: 0 }, arc: 1.5 });
      ballT = 0.9;
      const to = sorted(off).find((x) => x !== e.who)!;
      ball.push({ t0: 0.9, t1: 1.6, kind: 'fly', from: { x: 0, y: 11, z: 0 }, to, arc: 0.4 });
      ballT = 1.6; holder = to; t = 1.6;
      marks.push({ t: 0.1, kind: 'whistle', side: null }, { t: 0.9, kind: 'tip', side: s });
      show(0.9);
    } else if (e.kind === 'made' || e.kind === 'miss') {
      const id = e.who!;
      const a = shotAct(e);
      const from = t;
      const r = rim();
      act(id, a, t - RELEASE[a as keyof typeof RELEASE], t + (a === 'hook' ? 0.5 : 0.8));
      const guard = sorted(other(off))[sorted(off).indexOf(id)];
      if (guard && !isZone((off === 'home' ? v.away : v.home).defense)) act(guard, 'block', t - 0.15, t + 0.45);
      const d = dist(at[id], r);
      const made = e.kind === 'made';
      marks.push({ t, kind: 'shot', side: s, who: id });
      // Now and then a missed three misses everything. Its own dice, so nothing else in the script moves.
      const air = !made && e.shot === 'three' && next?.kind === 'dreb' && rng.fork(`air:${i}`).chance(0.07);
      const lip: P3 = made ? r : air ? { x: r.x - dir * 1.5, y: RIM_Y - 1.2, z: at[id].z > 0 ? -0.9 : 0.9 } : { x: r.x + rng.range(-0.6, 0.6), y: RIM_Y + 0.4, z: rng.range(-0.7, 0.7) };
      if (a === 'dunk') fly(made ? { ...r, y: RIM_Y + 0.35 } : lip, 0.12, 0, id);
      else fly(lip, a === 'layup' ? 0.42 : 0.62 + d * 0.021, a === 'layup' ? 1.6 : 3.2 + d * 0.13, id);
      t = ballT;
      const threes = e.shot === 'three';
      if (made) {
        marks.push({ t, kind: a === 'dunk' ? 'dunk' : threes ? 'three' : 'made', side: s, big: crunch || a === 'dunk', who: id });
        ball.push({ t0: t, t1: t + 0.62, kind: 'drop', from: { ...r }, to: { x: r.x - dir * rng.range(0, 1.5), y: BALL_R, z: rng.range(-1, 1) } });
        ballT = t + 0.62; holder = null;
        if (a === 'dunk' || crunch) act(id, 'cheer', t + 0.6, t + 1.7);
        highlight((a === 'dunk' ? 3 : 0) + (/deep/.test(e.text) ? 2 : 0) + (crunch ? 2 : 0) + (threes && rng.chance(0.2) ? 2 : 0), e, from - 2.2, t + 0.9, a === 'dunk' ? 'The dunk' : threes ? 'From downtown' : 'The big bucket');
      } else marks.push({ t, kind: 'miss', side: s, air });
      show(t + (made ? 0.05 : 0));
      if (made) t += next && (next.kind === 'foul') ? 0.4 : 0.75;
    } else if (e.kind === 'block') {
      const id = shooterId!;
      const b = e.who!;
      { const a = e.shot === 'mid' ? 'jumper' : 'layup'; act(id, a, t - RELEASE[a], t + 0.8); }
      const p = at[id];
      go(b, { x: p.x + dir * 1.8, z: p.z * 0.8 }, Math.max(lastKey(b).t, t - 0.6), t, 30);
      act(b, 'block', t - 0.3, t + 0.5);
      fly({ x: p.x + dir * 1.4, y: 9.4, z: p.z * 0.85 }, 0.14, 0.1, id);
      t = ballT;
      marks.push({ t, kind: 'block', side: s, big: true, who: b });
      const land: P3 = { x: clamp(p.x - dir * rng.range(5, 10), -44, 44), y: 1.2, z: clamp(p.z + rng.range(-7, 7), -22, 22) };
      fly(land, 0.5, 1, { x: p.x + dir * 1.4, y: 9.4, z: p.z * 0.85 });
      holder = null;
      highlight(rng.chance(0.6) || crunch ? 2.5 : 0, e, t - 2, t + 0.9, 'The block');
      show(t);
      t = ballT;
    } else if (e.kind === 'oreb' || e.kind === 'dreb') {
      const id = e.who!;
      const lastSeg = ball[ball.length - 1];
      const src: P3 = lastSeg && lastSeg.kind === 'fly' && typeof lastSeg.to !== 'string' ? lastSeg.to : lastSeg?.kind === 'drop' ? lastSeg.to : rim();
      const high = src.y > 5;
      const land: Pt = high ? spot(rng.range(3, 7.5), rng.range(-7, 7)) : { x: src.x, z: src.z };
      const dur = high ? 0.6 : 0.45;
      const flown = sorted(off).concat(sorted(other(off))).filter((x) => x !== id && players.get(x)!.pos >= 2);
      for (const x of flown.slice(0, 5)) go(x, spot(rng.range(3, 10), rng.range(-9, 9)), Math.max(lastKey(x).t, t - 0.5), t + dur, 18);
      go(id, land, Math.max(Math.min(lastKey(id).t, t), t - 0.9), t + dur, 24);
      if (high) act(id, 'rebound', t + dur - 0.35, t + dur + 0.35);
      ballT = Math.max(ballT, t);
      fly(id, dur, high ? 1.6 : 0.8, src);
      holder = id;
      t += dur;
      show(t);
      hold(t + 0.25, false);
      t += 0.25;
      if (e.kind === 'dreb') { off = players.get(id)!.side; dir = attackDir(off, period); }
      fresh = e.kind === 'dreb';
      linedUp = false;
    } else if (e.kind === 'steal') {
      const from = e.other && at[e.other] ? at[e.other] : at[holder ?? guardOf(off)];
      const id = e.who!;
      go(id, { x: from.x - dir * 1.2, z: from.z }, Math.max(lastKey(id).t, t - 0.5), t + 0.15, 26);
      holder = e.other ?? holder;
      hold(t, true);
      if (holder && holder !== id) fly(id, 0.22, 0.2, holder);
      holder = id;
      marks.push({ t, kind: 'steal', side: s, who: id });
      show(t + 0.15);
      off = s!; dir = attackDir(off, period);
      const away = { x: clamp(at[id].x + dir * 13, -40, 40), z: at[id].z * 0.8 };
      go(id, away, t + 0.2, t + 1.1, 22);
      hold(t + 1.1, true);
      t += 1.1;
      fresh = true;
    } else if (e.kind === 'turnover') {
      const id = e.who!;
      holder = id;
      const oob = /out of bounds/.test(e.text);
      if (oob) {
        const p = at[id];
        const edge = Math.sign(p.z || 1);
        go(id, { x: p.x + dir * 2, z: edge * 24 }, t, t + 0.7, 22);
        hold(t + 0.5, true);
        fly({ x: p.x + dir * 5, y: BALL_R, z: edge * 28.5 }, 0.5, 0.8, id);
        holder = null;
        t += 0.75;
      } else act(id, 'hands-up', t + 0.15, t + 1.2);
      marks.push({ t, kind: 'whistle', side: null }, { t: t + 0.05, kind: 'turnover', side: s });
      show(t);
      hold(t + 0.8 * dead, false);
      t += 0.8 * dead;
      off = other(s!); dir = attackDir(off, period);
      holder = null; ballT = Math.max(ballT, t);
      fresh = true;
    } else if (e.kind === 'foul') {
      const techy = /echnical/.test(e.text);
      marks.push({ t, kind: 'whistle', side: null });
      marks.push(techy ? { t: t + 0.1, kind: 'tech', side: s, big: true } : { t: t + 0.05, kind: 'foul', side: s });
      show(t + 0.1);
      if (e.who) act(e.who, 'hands-up', t + 0.1, t + 1.1);
      if (next && (next.kind === 'ft-made' || next.kind === 'ft-miss') && next.who) { off = players.get(next.who)!.side; dir = attackDir(off, period); }
      hold(t + 0.8 * dead, false);
      t += 0.8 * dead;
      ballT = Math.max(ballT, t);
      linedUp = false;
      fresh = false;
    } else if (e.kind === 'ft-made' || e.kind === 'ft-miss') {
      const id = e.who!;
      const p = players.get(id)!;
      if (p.side !== off) { off = p.side; dir = attackDir(off, period); }
      const start = t;
      lineUp(id);
      holder = id;
      const wait = 0.9 * clamp(dead * 1.4, 0.35, 1);
      hold(t + wait, false);
      marks.push({ t: t + 0.05, kind: 'shot', side: s, who: id });
      act(id, 'freethrow', t + wait - RELEASE.freethrow, t + wait + 0.8);
      const made = e.kind === 'ft-made';
      const r = rim();
      const lip = made ? r : { x: r.x + rng.range(-0.5, 0.5), y: RIM_Y + 0.4, z: rng.range(-0.6, 0.6) };
      fly(lip, 0.85, 3.6, id);
      t = ballT;
      featured.push({ t0: start, t1: t + 0.6, id });
      marks.push({ t, kind: made ? 'made' : 'miss', side: s, big: crunch });
      show(t);
      holder = null;
      if (made) { ball.push({ t0: t, t1: t + 0.55, kind: 'drop', from: { ...r }, to: { x: r.x, y: BALL_R, z: 0 } }); ballT = t + 0.55; t += 0.6; }
      const more = next && (next.kind === 'ft-made' || next.kind === 'ft-miss');
      if (!more && made) { fresh = true; linedUp = false; }
      if (more && !made) { ball.push({ t0: ballT, t1: ballT + 0.6, kind: 'drop', from: lip, to: { x: r.x - dir * 3, y: BALL_R, z: 1 } }); ballT += 0.6; t = ballT; }
    } else if (e.kind === 'sub') {
      show(t);
      if (s) change(s);
    } else if (e.kind === 'timeout' || e.kind === 'media-timeout') {
      const bark = /barking|huddle and change/.test(e.text);
      const real = e.kind === 'media-timeout' || /calls timeout/.test(e.text);
      show(t);
      if (bark && s) marks.push({ t, kind: 'bark', side: s, big: true });
      if (real) {
        marks.push({ t, kind: 'timeout', side: s });
        const len = 3.4 * dead;
        for (const k of ['home', 'away'] as const) five[k].forEach((id, n) => { const c = { x: (k === 'home' ? -1 : 1) * 19, z: -25.5 }; const a = n * 1.25; go(id, { x: c.x + Math.cos(a) * 2.6, z: c.z + Math.sin(a) * 1.9 }, t, t + len * 0.6, 40); act(id, 'huddle', t + len * 0.55, t + len); });
        t += len; ballT = Math.max(ballT, t); holder = null;
        fresh = true;
      } else t += bark ? 1.6 * dead : 0.3 * dead;
    } else if (e.kind === 'injury') {
      show(t);
      if (e.who && tracks.has(e.who)) act(e.who, 'down', t, t + 2.2);
      marks.push({ t, kind: 'injury', side: s, who: e.who }, { t, kind: 'whistle', side: null });
    } else if (e.kind === 'period-end' || e.kind === 'game-end') {
      show(t);
      if (e.kind === 'period-end') marks.push({ t, kind: 'buzzer', side: null });
      if (e.kind === 'game-end') {
        const w: SideKey = e.home > e.away ? 'home' : 'away';
        marks.push({ t: t + 0.1, kind: 'final', side: w, big: true });
        five[w].forEach((id) => { go(id, { x: rng.range(-5, 5), z: rng.range(-6, 4) }, t, t + 1.6, 24); act(id, 'cheer', t + 0.4, t + 4); });
        t += 3.6;
      } else if (next?.kind !== 'game-end') {
        for (const k of ['home', 'away'] as const) five[k].forEach((id, n) => go(id, { x: benchSpot(k, n).x, z: -26 }, t, t + 2 * dead + 0.4, 40));
        t += 2 * dead;
      }
      ballT = Math.max(ballT, t);
    } else {
      if (e.kind === 'tip') { marks.push({ t, kind: 'horn', side: null }); }
      show(t);
    }
    for (let j = had; j < marks.length; j++) Object.assign(marks[j], { home: e.home, away: e.away, clock: e.clock, shot: e.shot });
    clock.push({ t, c: cNow });
  });
  // Time that ran off without a play, and anyone who came in without a line in the play-by-play.
  if (samePeriod || !prev) for (const s of ['home', 'away'] as const) if (five[s].some((x) => !now[s].includes(x))) change(s);
  const dur = Math.max(t, 0.3);
  if (v.stage === 'live' && v.period === period) clock.push({ t: dur, c: Math.min(cNow, v.clock) });
  hold(dur, false);
  const pos: Record<string, Pt> = {};
  for (const id of [...five.home, ...five.away]) pos[id] = at[id];
  carry.pos = pos;
  carry.holder = holder;
  // Later reveals can never come before earlier ones.
  for (let i = 1; i < reveals.length; i++) reveals[i].t = Math.max(reveals[i].t, reveals[i - 1].t);
  return {
    dur, period, attack: attackDir(firstOff, events[events.length - 1]?.period ?? period), offense: firstOff, tracks: [...tracks.values()], ball, reveals, clock, marks, featured,
    ...(best ? { replay: { from: best.from, to: Math.min(best.to, dur), who: best.who, label: best.label } } : {}),
  };
}

// ---------------- reading a script ----------------

export interface PlayerState extends Pt { vx: number; vz: number; speed: number; act: Act | null; phase: number; sec: number; len: number }

export function playerAt(tr: Track, t: number): PlayerState {
  const k = tr.keys;
  let i = 0;
  while (i < k.length - 1 && (k[i + 1].t <= t || k[i + 1].cut)) i++;
  const a = k[i];
  const b = k[i + 1];
  let x = a.x, z = a.z, vx = 0, vz = 0;
  if (b && b.t > a.t) {
    const u = clamp((t - a.t) / (b.t - a.t), 0, 1);
    // Mostly steady with a soft start and stop, the way people run to a spot.
    const e = u * 0.6 + u * u * (3 - 2 * u) * 0.4;
    const de = (0.6 + 0.4 * 6 * u * (1 - u)) / (b.t - a.t);
    x = a.x + (b.x - a.x) * e; z = a.z + (b.z - a.z) * e;
    vx = (b.x - a.x) * de; vz = (b.z - a.z) * de;
  }
  let act: Act | null = null;
  let phase = 0, sec = 0, len = 0;
  for (const c of tr.acts) if (t >= c.t0 && t <= c.t1) { act = c.act; sec = t - c.t0; len = c.t1 - c.t0; phase = sec / len; }
  return { x, z, vx, vz, speed: Math.hypot(vx, vz), act, phase, sec, len };
}

/** The part of the script under way: who has it, or where it is in the air. */
export function ballSeg(s: Script, t: number): BallSeg | null {
  let cur: BallSeg | null = null;
  for (const b of s.ball) { if (b.t0 <= t) cur = b; else break; }
  return cur;
}

/** A point along a pass or a shot. */
export function flight(from: P3, to: P3, u: number, arc: number): P3 {
  return { x: from.x + (to.x - from.x) * u, z: from.z + (to.z - from.z) * u, y: from.y + (to.y - from.y) * u + 4 * arc * u * (1 - u) };
}

export function clockAt(s: Script, t: number): number {
  const c = s.clock;
  for (let i = 1; i < c.length; i++) if (c[i].t >= t) { const a = c[i - 1]; const u = c[i].t > a.t ? (t - a.t) / (c[i].t - a.t) : 1; return a.c + (c[i].c - a.c) * u; }
  return c[c.length - 1]?.c ?? 0;
}

export function shownAt(s: Script, t: number, before: number): number {
  let n = before;
  for (const r of s.reveals) if (r.t <= t) n = r.n; else break;
  return n;
}
