import { describe, expect, it } from 'vitest';
import { generateWorld } from '../gen/world';
import { ensureStrategy, practiceDay, scoutingReport } from '../coach/strategy';
import { ensureSeason } from '../season/season';
import { prepareTeam } from '../sim/prep';
import { simulatePrepared } from '../sim/engine';
import { DEFENSES, OFFENSES } from '../sim/systems';
import { leagueAverages } from '../sim/calibrate';

describe('strategy and practice', () => {
  const world = generateWorld({ seed: 'strategy-test' });
  const st = ensureSeason(world);
  const id = 'kansas';

  it('has a full library of systems', () => {
    expect(OFFENSES.length).toBeGreaterThanOrEqual(13);
    expect(DEFENSES.length).toBeGreaterThanOrEqual(15);
  });

  it('applies the team strategy and gameplan to the sim', () => {
    const s = ensureStrategy(world, id);
    s.defense = '2-3 zone';
    s.offense = 'pace-and-space';
    s.tempo = 18;
    const t = prepareTeam(world, id, { deny: world.teams.duke.playerIds[0], defense: 'full-court press' });
    expect(t.defense).toBe('full-court press');
    expect(t.offense).toBe('pace-and-space');
    expect(t.tempo).toBe(18);
    expect(t.depth?.length).toBeGreaterThan(5);
  });

  it('faster tempo and threes-first offense change the box score', () => {
    const s = ensureStrategy(world, id);
    const run = (offense: string, tempo: number) => {
      s.offense = offense; s.tempo = tempo; s.familiarity[offense] = 1;
      return leagueAverages(Array.from({ length: 60 }, (_, i) => simulatePrepared(prepareTeam(world, id), prepareTeam(world, 'duke'), { seed: `s${i}` })));
    };
    const slow = run('grind-it-out', 2);
    const fast = run('pace-and-space', 19);
    expect(fast.pace).toBeGreaterThan(slow.pace + 3);
    expect(fast.threeRate).toBeGreaterThan(slow.threeRate);
  });

  it('practice teaches the current systems', () => {
    const s = ensureStrategy(world, id);
    s.offense = 'triangle';
    s.familiarity.triangle = 0.2;
    s.practice.delegate = false;
    s.practice.blocks = [{ kind: 'install', minutes: 90 }];
    for (let d = 1; d <= 20; d++) practiceDay(world, st, id, `2026-10-${String(d).padStart(2, '0')}`, false);
    expect(s.familiarity.triangle).toBeGreaterThan(0.35);
  });

  it('writes a scouting report in words', () => {
    const r = scoutingReport(world, st, id, 'duke');
    expect(r.lines.length).toBeGreaterThan(2);
    expect(r.lines.join(' ')).not.toMatch(/\d{2}/);
    expect(r.keyPlayers.length).toBe(3);
  });
});
