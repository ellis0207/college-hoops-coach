import { describe, expect, it } from 'vitest';
import { generateWorld } from '../gen/world';
import { simulateGame } from '../sim/engine';
import { leagueAverages } from '../sim/calibrate';
import { Rng } from '../core/rng';

describe('game simulation', () => {
  const world = generateWorld({ seed: 'sim-test' });
  const d1 = Object.values(world.teams).filter((t) => t.level === 'D1').map((t) => t.id);
  const rng = new Rng('pairs');
  const games = Array.from({ length: 250 }, (_, i) => {
    const a = rng.pick(d1);
    let b = rng.pick(d1);
    while (b === a) b = rng.pick(d1);
    return simulateGame(world, a, b, { seed: `t${i}` });
  });

  it('produces realistic D-I stat lines (4.19)', () => {
    const a = leagueAverages(games);
    console.log(Object.entries(a).map(([k, v]) => `${k}=${v.toFixed(3)}`).join(' '));
    expect(a.ppg).toBeGreaterThan(66);
    expect(a.ppg).toBeLessThan(79);
    expect(a.pace).toBeGreaterThan(64);
    expect(a.pace).toBeLessThan(72);
    expect(a.fgPct).toBeGreaterThan(0.42);
    expect(a.fgPct).toBeLessThan(0.48);
    expect(a.threePct).toBeGreaterThan(0.31);
    expect(a.threePct).toBeLessThan(0.37);
    expect(a.threeRate).toBeGreaterThan(0.34);
    expect(a.threeRate).toBeLessThan(0.45);
    expect(a.ftPct).toBeGreaterThan(0.67);
    expect(a.ftPct).toBeLessThan(0.76);
    expect(a.ftRate).toBeGreaterThan(0.24);
    expect(a.ftRate).toBeLessThan(0.38);
    expect(a.toPct).toBeGreaterThan(0.15);
    expect(a.toPct).toBeLessThan(0.2);
    expect(a.orbPct).toBeGreaterThan(0.25);
    expect(a.orbPct).toBeLessThan(0.34);
    expect(a.starterMinutes).toBeGreaterThan(27);
    expect(a.topMinutes).toBeLessThan(38);
  });

  it('keeps every box score internally consistent (4.18)', () => {
    for (const g of games) {
      for (const b of [g.home, g.away]) {
        const pts = b.players.reduce((s, l) => s + l.pts, 0);
        expect(pts).toBe(b.score);
        for (const l of b.players) expect(l.pts).toBe(2 * l.fgm + l.tpm + l.ftm);
        const mins = b.players.reduce((s, l) => s + l.seconds, 0) / 60;
        expect(Math.abs(mins - 5 * (40 + 5 * g.overtimes))).toBeLessThan(3);
        expect(b.periods.reduce((s, p) => s + p, 0)).toBe(b.score);
      }
      expect(g.home.score).not.toBe(g.away.score);
    }
  });

  it('replays the same game from the same seed', () => {
    const a = simulateGame(world, 'duke', 'unc' in world.teams ? 'unc' : 'north-carolina', { seed: 'replay', playByPlay: true });
    const b = simulateGame(world, 'duke', 'unc' in world.teams ? 'unc' : 'north-carolina', { seed: 'replay', playByPlay: true });
    expect(a.home.score).toBe(b.home.score);
    expect(a.plays.length).toBe(b.plays.length);
    expect(a.plays.length).toBeGreaterThan(250);
  });

  it('gives the home team an edge of a few points (4.11)', () => {
    let home = 0;
    let neutral = 0;
    const n = 300;
    for (let i = 0; i < n; i++) {
      const h = simulateGame(world, 'drake', 'drake', { seed: `h${i}` });
      const m = simulateGame(world, 'drake', 'drake', { seed: `n${i}`, neutral: true });
      home += h.home.score - h.away.score;
      neutral += m.home.score - m.away.score;
    }
    expect(home / n - neutral / n).toBeGreaterThan(1.5);
    expect(home / n - neutral / n).toBeLessThan(6);
  });

  it('plays lower levels like their own level, and mismatches across levels (4.20)', () => {
    const d3 = Object.values(world.teams).filter((t) => t.level === 'D3').map((t) => t.id);
    const d3games = Array.from({ length: 120 }, (_, i) => simulateGame(world, d3[i % d3.length], d3[(i * 7 + 3) % d3.length], { seed: `d3${i}` }));
    const a = leagueAverages(d3games);
    expect(a.ppg).toBeGreaterThan(62);
    expect(a.ppg).toBeLessThan(80);
    expect(a.ftPct).toBeLessThan(leagueAverages(games).ftPct);
    let margin = 0;
    for (let i = 0; i < 20; i++) {
      const g = simulateGame(world, 'duke', d3[i], { seed: `x${i}` });
      margin += g.home.score - g.away.score;
    }
    expect(margin / 20).toBeGreaterThan(25);
  });

  it('sims a full day for every program quickly (4.21)', () => {
    const ids = Object.keys(world.teams);
    const t0 = performance.now();
    for (let i = 0; i + 1 < ids.length; i += 2) simulateGame(world, ids[i], ids[i + 1], { seed: `day${i}` });
    const ms = performance.now() - t0;
    console.log(`full slate: ${ids.length / 2} games in ${ms.toFixed(0)} ms`);
    expect(ms).toBeLessThan(15000);
  });
});
