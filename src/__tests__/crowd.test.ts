import { describe, expect, it } from 'vitest';
import { CHANT_BEAT, planCrowd, readRoom, restingNoise, type CrowdBase, type Feel, type GameState } from '../court3d/mood';
import type { Mark, MarkKind, Script, SideKey } from '../court3d/script';
import { bedsFor, hitFor, share } from '../court3d/sound';

const base: CrowdBase = { fill: 0.95, size: 15000, rivalry: false, big: false, neutral: false };
const game: GameState = { period: 1, clock: 700, home: 20, away: 20, homeRun: 0, awayRun: 0 };
const script = (marks: Mark[], o: Partial<Script> = {}) => ({ marks, dur: 20, offense: 'home', period: 1, clock: [{ t: 0, c: 700 }], ...o }) as unknown as Script;
const mark = (kind: MarkKind, side: SideKey | null, o: Partial<Mark> = {}): Mark => ({ t: 8, kind, side, ...o });
const after = (m: Mark, g = game, b = base, at = 0.4) => readRoom(planCrowd(script([m]), g, b, 'x'), m.t + at, restingNoise(b, { ...g, margin: g.home - g.away }), b.neutral);
const happy = (f: Feel | null) => f === 'cheer' || f === 'erupt';

describe('the crowd', () => {
  it('goes louder for a dunk than a three, and a three than a layup', () => {
    const e = (['dunk', 'three', 'made'] as const).map((k) => after(mark(k, 'home', { home: k === 'three' ? 23 : 22, away: 20 })).home.energy);
    expect(e[0]).toBeGreaterThan(e[1]); expect(e[1]).toBeGreaterThan(e[2]);
  });
  it('cheers its own and groans at the visitors', () => {
    const us = after(mark('three', 'home', { home: 23, away: 20 })), them = after(mark('three', 'away', { home: 20, away: 23 }));
    expect(happy(us.home.feel)).toBe(true); expect(us.away.feel).toBe('groan');
    expect(them.home.feel).toBe('groan'); expect(happy(them.away.feel)).toBe(true);
    expect(us.home.energy).toBeGreaterThan(them.home.energy);
  });
  it('boos fouls on its own team, and a technical much more', () => {
    const foul = after(mark('foul', 'home'), game, base, 1), tech = after(mark('tech', 'home'), game, base, 1);
    expect(foul.home.feel).toBe('boo'); expect(tech.home.feel).toBe('boo'); expect(tech.home.size).toBeGreaterThan(foul.home.size);
    expect(after(mark('foul', 'away'), game, base, 0.5).home.feel).toBe('clap');
  });
  it('is quiet for its own free throws and tries to rattle the visitors', () => {
    const at = (side: SideKey) => readRoom(planCrowd(script([mark('shot', side, { shot: 'ft' }), mark('made', side, { t: 10, shot: 'ft' })]), game, base, 'x'), 9, 0.4);
    expect(at('home').home.feel).toBe('hush'); expect(at('away').home.feel).toBe('wave');
    expect(at('away').home.energy).toBeGreaterThan(at('home').home.energy);
  });
  it('chants defense only when the visitors have the ball', () => {
    const tight: GameState = { period: 2, clock: 90, home: 70, away: 69, homeRun: 7, awayRun: 0 };
    const kinds = (offense: SideKey) => new Set(Array.from({ length: 40 }, (_, i) => planCrowd(script([mark('miss', offense, { t: 14 })], { offense, period: 2 }), tight, base, `s${i}`).chants).flat().map((c) => c.kind));
    expect(kinds('away').has('defense')).toBe(true); expect(kinds('home').has('defense')).toBe(false);
  });
  it('carries a chant and a celebration into the next play', () => {
    const air = planCrowd(script([mark('miss', 'away', { t: 18, air: true })]), game, base, 'x');
    const next = planCrowd(script([], { dur: 12 }), game, base, 'x', { plan: air, dur: 20 });
    const c = next.chants.find((q) => q.kind === 'airball')!;
    expect(c.who).toBe('home'); expect(c.to - c.from).toBeCloseTo(CHANT_BEAT.airball * 3); expect(readRoom(next, 1, 0.4).chant).toBe(c);
    expect(next.cues.every((q) => q.old)).toBe(true);
  });
  it('is louder late in a close game than early', () => {
    const late: GameState = { period: 2, clock: 40, home: 70, away: 70, homeRun: 0, awayRun: 0 };
    const m = mark('made', 'home', { home: 72, away: 70, clock: 40 });
    const e = readRoom(planCrowd(script([m], { period: 2 }), late, base, 'x'), 8.4, restingNoise(base, { ...late, margin: 0 })).home.energy;
    expect(e).toBeGreaterThan(after(mark('made', 'home', { home: 22, away: 20 })).home.energy + 0.1);
  });
  it('matches the sound to the feeling', () => {
    expect(bedsFor(0.9, 'erupt', 0.9).roar).toBeGreaterThan(0.8); expect(bedsFor(0.9, 'erupt', 0.9).boo).toBe(0);
    expect(bedsFor(0.9, 'boo', 0.9).roar).toBeLessThan(0.05); expect(bedsFor(0.9, 'boo', 0.9).boo).toBeGreaterThan(0.9);
    expect(hitFor({ feel: 'erupt', size: 0.9 }, true)!.name).toBe('erupt1'); expect(hitFor({ feel: 'groan', size: 0.4 }, true)!.name).toBe('groan1');
    expect(share('away', false)).toBeLessThan(share('home', false) / 3); expect(share('away', true)).toBe(share('home', true));
  });
});
