import { describe, expect, it } from 'vitest';
import { generateWorld } from '../gen/world';
import { runGame } from '../sim/engine';
import { prepareTeam } from '../sim/prep';
import { HALF_L, RIM_X, ballSeg, buildScript, playerAt, shownAt, type Carry, type Script } from '../court3d/script';
import type { LiveView } from '../sim/types';

describe('3D court scripts', () => {
  const world = generateWorld({ seed: 'court-test' });
  const play = (rate: number, seed: string) => {
    const it = runGame(prepareTeam(world, 'kansas'), prepareTeam(world, 'duke'), { seed, live: true });
    const carry: Carry = { pos: {}, holder: null };
    const out: { s: Script; from: number; v: LiveView; total: number }[] = [];
    let prev: LiveView | null = null;
    let from = 0;
    for (let n = it.next(); !n.done; n = it.next()) {
      const v = n.value!;
      out.push({ s: buildScript(prev, v, carry, { rate, seed, from }), from, v, total: v.plays.length });
      from = v.plays.length;
      prev = { ...v };
    }
    return out;
  };

  for (const rate of [1, 4, 15]) {
    it(`acts out a whole game at ${rate}x without losing a play, a player or the ball`, () => {
      const all = play(rate, `g${rate}`);
      let fastest = 0;
      let made = 0;
      for (const { s, from, total } of all) {
        // Every play is revealed, in order, by the time the possession ends.
        expect(shownAt(s, s.dur + 1, from)).toBe(total);
        expect(s.dur).toBeLessThan(75);
        expect(s.reveals.every((r, i) => !i || r.t >= s.reveals[i - 1].t)).toBe(true);
        for (let i = 1; i < s.clock.length; i++) expect(s.clock[i].c <= s.clock[i - 1].c || s.clock[i].c === 1200 || s.clock[i].c === 300).toBe(true);
        for (const side of ['home', 'away'] as const) expect(s.tracks.filter((t) => t.side === side).length).toBeGreaterThanOrEqual(5);
        for (let i = 1; i < s.ball.length; i++) expect(s.ball[i].t0).toBeGreaterThanOrEqual(s.ball[i - 1].t0 - 1e-6);
        for (const tr of s.tracks) {
          for (let i = 1; i < tr.keys.length; i++) {
            const [a, b] = [tr.keys[i - 1], tr.keys[i]];
            expect(b.t).toBeGreaterThanOrEqual(a.t - 1e-6);
            expect(Number.isFinite(b.x + b.z)).toBe(true);
            expect(Math.abs(b.x)).toBeLessThanOrEqual(HALF_L);
            if (!b.cut && b.t - a.t > 0.05) fastest = Math.max(fastest, Math.hypot(b.x - a.x, b.z - a.z) / (b.t - a.t));
          }
          const mid = playerAt(tr, s.dur / 2);
          expect(Number.isFinite(mid.x + mid.vx)).toBe(true);
        }
        for (const m of s.marks) if (m.kind === 'made' || m.kind === 'three' || m.kind === 'dunk') {
          made++;
          const seg = ballSeg(s, m.t - 0.01)!;
          expect(seg.kind).toBe('fly');
          if (seg.kind === 'fly' && typeof seg.to !== 'string') expect(Math.abs(seg.to.x)).toBeCloseTo(RIM_X, 1);
        }
      }
      expect(fastest).toBeLessThan(62);
      expect(made).toBeGreaterThan(50);
      const minutes = all.reduce((a, x) => a + x.s.dur, 0) / 60;
      if (rate === 1) expect(minutes).toBeGreaterThan(35); else expect(minutes).toBeLessThan(rate === 4 ? 25 : 12);
    });
  }

  it('is the same every time', () => {
    const strip = (x: ReturnType<typeof play>) => JSON.stringify(x.slice(0, 20).map((y) => y.s));
    expect(strip(play(4, 'same'))).toBe(strip(play(4, 'same')));
  });

  it('finds plays worth replaying, but not every play', () => {
    const all = play(4, 'replays');
    const n = all.filter((x) => x.s.replay).length;
    expect(n).toBeGreaterThan(3);
    expect(n).toBeLessThan(all.length * 0.3);
  });
});
