import { hashString } from '../core/rng';
import type { Mark, Script, SideKey } from './script';

/**
 * How the building feels (5.19, 5.20). It reads what is about to happen on the floor and says who reacts, how, and
 * how much. The fans' bodies and the noise both follow this, so what you hear is what you see.
 */

export interface CrowdBase { fill: number; size: number; rivalry: boolean; big: boolean; neutral: boolean }
/** Where the game stood when a script began. */
export interface GameState { period: number; clock: number; home: number; away: number; homeRun: number; awayRun: number }

/** rise: holding their breath on a shot. hush: quiet for their own free throws, or a player down. wave: trying to rattle a shooter. */
export type Feel = 'cheer' | 'erupt' | 'groan' | 'boo' | 'rise' | 'hush' | 'wave' | 'gasp' | 'clap';
export interface Cue { t: number; end: number; who: SideKey; feel: Feel; size: number; /** Carried over from the play before, so its sound has already started. */ old?: boolean }
export interface Chant { kind: 'defense' | 'airball' | 'claps'; from: number; to: number; who: SideKey }
export interface CrowdPlan { cues: Cue[]; chants: Chant[] }
export interface Feeling { energy: number; feel: Feel | null; size: number; age: number }
export interface Room { home: Feeling; away: Feeling; chant: Chant | null }

/** Seconds from one chant to the next. The recordings and the arm movements are both cut to this. */
export const CHANT_BEAT = { defense: 2.4, airball: 2.4, claps: 2.4 } as const;

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));

/** How loud the room sits between plays, 0 to 1 (attendance, stakes, a rivalry, the score and the clock). */
export function restingNoise(b: Pick<CrowdBase, 'fill' | 'size' | 'rivalry' | 'big'>, g: { period: number; clock: number; margin: number; homeRun: number; awayRun: number }): number {
  let v = 0.1 + b.fill * 0.22 + Math.min(0.08, b.size / 200_000);
  if (b.rivalry) v += 0.09;
  if (b.big) v += 0.06;
  const late = g.period >= 2 && g.clock < 300;
  if (late && Math.abs(g.margin) <= 8) v += 0.14 + (g.clock < 60 ? 0.12 : 0);
  if (g.homeRun >= 7) v += Math.min(0.2, (g.homeRun - 5) * 0.03);
  if (g.awayRun >= 8) v -= 0.07;
  if (late && g.margin < -18) v -= 0.12;
  return clamp(v, 0.04, 0.85);
}

const other = (s: SideKey): SideKey => (s === 'home' ? 'away' : 'home');

/** Every reaction in a script, worked out before it plays. `before` is the last script's plan, whose cheers and chants may not be over. */
export function planCrowd(s: Script, g: GameState, b: CrowdBase, seed: string, before?: { plan: CrowdPlan; dur: number }): CrowdPlan {
  const cues: Cue[] = (before?.plan.cues ?? []).filter((c) => c.end > before!.dur + 0.1).map((c) => ({ ...c, t: c.t - before!.dur, end: c.end - before!.dur, old: true }));
  const chants: Chant[] = (before?.plan.chants ?? []).filter((c) => c.kind === 'airball' && c.to > before!.dur + 0.5).map((c) => ({ ...c, from: c.from - before!.dur, to: c.to - before!.dur }));
  let home = g.home, away = g.away;
  const runs = { home: g.homeRun, away: g.awayRun };
  const add = (t: number, who: SideKey, feel: Feel, size: number, len: number) => {
    cues.push({ t, end: t + len, who, feel, size: clamp(size) });
  };
  const marks = [...s.marks].sort((a, z) => a.t - z.t);
  const resolves = (m: Mark) => marks.find((x) => x.t > m.t && ['made', 'three', 'dunk', 'miss', 'block'].includes(x.kind));
  for (const m of marks) {
    const h = m.home ?? home, a = m.away ?? away, clock = m.clock ?? g.clock;
    const gap = Math.abs(h - a);
    const late = s.period >= 2 && clock <= 240 && gap <= 8;
    const crunch = s.period >= 2 && clock <= 60 && gap <= 5;
    const rout = gap >= 22;
    const heat = (late ? 0.14 : 0) + (crunch ? 0.12 : 0) + (b.rivalry ? 0.05 : 0) + (b.big ? 0.04 : 0);
    const damp = rout ? 0.6 : 1;
    const side = m.side;
    const ft = m.shot === 'ft';
    /** One side is delighted, the other is not. */
    const good = (who: SideKey, size: number, pain: number) => {
      const n = (size + heat) * damp;
      add(m.t, who, n >= 0.8 ? 'erupt' : 'cheer', n, 1.2 + n * 3.2);
      if (pain > 0) add(m.t + 0.12, other(who), 'groan', (pain + heat * 0.8) * damp, 1.1 + pain * 1.6);
    };
    switch (m.kind) {
      case 'made': case 'three': case 'dunk': {
        if (!side) break;
        const was = home - away, is = h - a;
        const swung = was !== is && (Math.sign(was) !== Math.sign(is));
        if (h > home) { runs.home += h - home; runs.away = 0; } else if (a > away) { runs.away += a - away; runs.home = 0; }
        const run = Math.min(0.2, Math.max(0, runs[side] - 5) * 0.03);
        if (ft) good(side, 0.16 + (crunch ? 0.3 : 0), crunch ? 0.25 : 0);
        else {
          const size = (m.kind === 'dunk' ? 0.88 : m.kind === 'three' ? 0.66 : 0.38) + run + (swung ? 0.12 : 0);
          good(side, size, m.kind === 'made' ? (swung || late ? 0.24 : 0.08) : m.kind === 'dunk' ? 0.45 : 0.4);
        }
        break;
      }
      case 'miss':
        if (!side) break;
        add(m.t, side, 'groan', ((ft ? 0.3 : m.shot === 'three' ? 0.34 : 0.22) + heat) * damp, 1.3);
        add(m.t + 0.1, other(side), 'cheer', ((ft ? 0.42 : m.air ? 0.6 : 0.2) + heat) * damp, 1.3 + (ft ? 0.6 : 0));
        if (m.air) chants.push({ kind: 'airball', from: m.t + 1, to: m.t + 1 + CHANT_BEAT.airball * 3, who: other(side) });
        break;
      case 'block': if (side) good(side, 0.8, 0.42); break;
      case 'steal': if (side) good(side, 0.52, 0.36); break;
      case 'turnover': if (side) good(other(side), 0.4, 0.3); break;
      case 'foul':
        // Nobody ever thinks their own team fouled.
        if (!side) break;
        add(m.t + 0.35, side, 'boo', 0.3 + heat * 1.3 + (b.rivalry ? 0.08 : 0), 2 + heat * 4);
        add(m.t + 0.2, other(side), 'clap', 0.26 + heat, 1.6);
        break;
      case 'tech': if (side) { add(m.t + 0.2, side, 'boo', 0.95, 5); add(m.t + 0.2, other(side), 'erupt', 0.8, 3); } break;
      case 'bark': if (side) { add(m.t, side, 'cheer', 0.42, 2); add(m.t + 0.2, other(side), 'boo', 0.4, 2.4); } break;
      case 'timeout': if (side && runs[other(side)] >= 6) add(m.t, other(side), 'erupt', 0.82 + heat, 4.2); else if (side) add(m.t, 'home', 'clap', 0.3, 2.2); break;
      case 'injury': for (const who of ['home', 'away'] as const) { add(m.t, who, 'gasp', 0.5, 0.8); add(m.t + 0.8, who, 'hush', 0.8, 4); } break;
      case 'tip': add(m.t - 0.6, 'home', 'erupt', 0.72 + heat, 3); add(m.t - 0.6, 'away', 'cheer', 0.6, 2.5); break;
      case 'shot': {
        if (!side) break;
        const end = resolves(m)?.t ?? m.t + 1;
        if (ft) { add(m.t, side, 'hush', 0.7, end - m.t); add(m.t, other(side), 'wave', 0.42 + heat, end - m.t); } else if (m.shot === 'three' || late) add(m.t, side, 'rise', 0.34 + heat, end - m.t);
        break;
      }
      case 'buzzer': { const up = h - a; if (up >= 0) add(m.t + 0.2, 'home', 'cheer', 0.5, 3); else add(m.t + 0.2, 'home', up <= -15 && !b.neutral ? 'boo' : 'clap', up <= -15 ? 0.5 : 0.24, 3); if (up < 0) add(m.t + 0.2, 'away', 'cheer', 0.6, 3); break; }
      case 'final': if (side) { add(m.t, side, 'erupt', gap <= 8 || b.big || b.rivalry ? 1 : 0.75, 9); add(m.t, other(side), gap <= 5 ? 'gasp' : 'groan', gap <= 8 ? 0.7 : 0.3, 1.6); add(m.t + 1.6, other(side), 'hush', 0.7, 8); } break;
      default: break;
    }
    home = h; away = a;
  }

  // Chants fill the space between reactions.
  const luck = (n: string) => (hashString(`${seed}:${g.period}:${Math.round(g.clock)}:${n}`) % 1000) / 1000;
  const base = restingNoise(b, { period: g.period, clock: g.clock, margin: g.home - g.away, homeRun: g.homeRun, awayRun: g.awayRun });
  const stop = marks.find((m) => m.t > 0.8 && m.kind !== 'bark')?.t ?? s.dur;
  const from = Math.max(1.2, ...chants.filter((c) => c.from < 1).map((c) => c.to + 0.6));
  const room = Math.min(6, Math.floor((stop - 0.2 - from) / CHANT_BEAT.defense));
  if (room >= 1) {
    const keen = clamp((base - 0.2) * 1.7) + (g.homeRun >= 6 ? 0.25 : 0) + (g.period >= 2 && g.clock < 240 && Math.abs(g.home - g.away) <= 8 ? 0.4 : 0);
    const loud: SideKey = b.neutral && s.offense === 'home' ? 'away' : 'home';
    if (s.offense !== loud) { if (luck('d') < keen) chants.push({ kind: 'defense', from, to: from + room * CHANT_BEAT.defense, who: loud }); } else if (luck('c') < keen * 0.4) chants.push({ kind: 'claps', from, to: from + room * CHANT_BEAT.claps, who: loud });
  }
  return { cues, chants };
}

const WEIGHT: Record<Feel, number> = { erupt: 1, cheer: 1, boo: 0.8, groan: 0.55, gasp: 0.6, wave: 0.9, rise: 0.6, clap: 0.7, hush: 0 };

/** What each set of fans is doing at a moment. */
export function readRoom(p: CrowdPlan, t: number, base: number, neutral = false): Room {
  const one = (who: SideKey): Feeling => {
    const rest = who === 'home' ? base : base * (neutral ? 1 : 0.6);
    let energy = rest, best: Cue | null = null, push = 0;
    for (const c of p.cues) {
      if (c.who !== who || t < c.t || t > c.end) continue;
      const age = t - c.t, len = c.end - c.t;
      const v = c.size * (c.feel === 'rise' || c.feel === 'wave' ? 0.5 + 0.5 * (age / len) : Math.min(1, (c.end - t) / (len * 0.65)));
      if (c.feel === 'hush') energy = Math.min(energy, rest * (1 - c.size)); else { const w = v * WEIGHT[c.feel]; energy = Math.max(energy, w + rest * 0.6 * (1 - w)); }
      // The newest strong feeling wins; a small one does not end a celebration.
      if (v + 0.02 >= push * 0.75) { best = c; push = v; }
    }
    return { energy: clamp(energy), feel: best?.feel ?? null, size: best?.size ?? 0, age: best ? t - best.t : 0 };
  };
  return { home: one('home'), away: one('away'), chant: p.chants.find((c) => t >= c.from && t < c.to) ?? null };
}
