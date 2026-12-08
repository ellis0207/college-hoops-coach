import { describe, expect, it } from 'vitest';
import { generateWorld } from '../gen/world';
import { overall } from '../gen/player';

describe('world generation', () => {
  const t0 = Date.now();
  const world = generateWorld({ seed: 'test-seed' });
  const ms = Date.now() - t0;
  const teams = Object.values(world.teams);
  const players = Object.values(world.players);
  const college = players.filter((p) => p.status === 'college');

  it('builds every team with a full staff and roster', () => {
    expect(teams.length).toBe(1530);
    expect(teams.filter((t) => t.level === 'D1').length).toBe(365);
    for (const t of teams) {
      expect(world.coaches[t.headCoachId]?.role).toBe('HC');
      expect(t.playerIds.length).toBeGreaterThanOrEqual(12);
      expect(t.playerIds.length).toBeLessThanOrEqual(t.rosterLimit);
      expect(world.admins[t.adId]?.role).toBe('AD');
    }
    console.log(`generated in ${ms} ms: ${players.length} players, ${Object.keys(world.coaches).length} coaches, ${Object.keys(world.media).length} media, ${Object.keys(world.highSchools).length} high schools`);
  });

  it('is reproducible from a seed', () => {
    const again = generateWorld({ seed: 'test-seed' });
    const a = Object.values(again.players).slice(0, 50).map((p) => p.firstName + p.lastName + p.ratings.three);
    const b = players.slice(0, 50).map((p) => p.firstName + p.lastName + p.ratings.three);
    expect(a).toEqual(b);
  });

  it('gives different program strength in a different seed', () => {
    const other = generateWorld({ seed: 'another-seed' });
    const avg = (w: typeof world, id: string) => {
      const ps = w.teams[id].playerIds.map((pid) => w.players[pid]);
      return ps.reduce((s, p) => s + overall(p.ratings, p.position), 0) / ps.length;
    };
    const diffs = ['duke', 'kansas', 'vermont', 'drake'].map((id) => Math.abs(avg(world, id) - avg(other, id)));
    expect(Math.max(...diffs)).toBeGreaterThan(0.5);
  });

  it('makes blue bloods stronger than low-majors on average', () => {
    const avgFor = (ids: string[]) => {
      const ps = ids.flatMap((id) => world.teams[id].playerIds.map((pid) => world.players[pid]));
      return ps.reduce((s, p) => s + overall(p.ratings, p.position), 0) / ps.length;
    };
    expect(avgFor(['duke', 'kansas', 'kentucky', 'north-carolina', 'uconn'])).toBeGreaterThan(avgFor(['chicago-state', 'mvsu', 'new-hampshire', 'le-moyne']) + 12);
  });

  it('has realistic heights by position', () => {
    const avgH = (pos: string) => {
      const ps = college.filter((p) => p.position === pos);
      return ps.reduce((s, p) => s + p.heightIn, 0) / ps.length;
    };
    expect(avgH('PG')).toBeGreaterThan(72);
    expect(avgH('PG')).toBeLessThan(76);
    expect(avgH('C')).toBeGreaterThan(81);
    expect(avgH('C')).toBeLessThan(85);
  });

  it('puts the best small colleges near the bottom of D-I, and D-III below', () => {
    const avgLevel = (lv: string, top: boolean) => {
      const ts = teams.filter((t) => t.level === lv).sort((a, b) => b.prestige - a.prestige);
      const pick = top ? ts.slice(0, 10) : ts.slice(-40);
      const ps = pick.flatMap((t) => t.playerIds.map((pid) => world.players[pid]));
      return ps.reduce((s, p) => s + overall(p.ratings, p.position), 0) / ps.length;
    };
    const d1Low = avgLevel('D1', false);
    console.log(`avg overall: D1 bottom ${d1Low.toFixed(1)}, D2 top ${avgLevel('D2', true).toFixed(1)}, JUCO top ${avgLevel('JUCO', true).toFixed(1)}, D3 top ${avgLevel('D3', true).toFixed(1)}`);
    expect(avgLevel('D2', true)).toBeGreaterThan(d1Low - 6);
    expect(avgLevel('D2', true)).toBeLessThan(d1Low + 4);
    expect(avgLevel('D3', true)).toBeLessThan(avgLevel('D2', true));
  });

  it('produces high school classes with a star pyramid', () => {
    const seniors = players.filter((p) => p.status === 'hs' && p.gradYear === 2027);
    const d1Pool = 365 * 4.2;
    const five = seniors.filter((p) => p.stars === 5).length;
    const four = seniors.filter((p) => p.stars === 4).length;
    console.log(`class of 2027: ${seniors.length} prospects, ${five} five-star, ${four} four-star`);
    expect(five).toBeGreaterThan(10);
    expect(five).toBeLessThan(45);
    expect(four).toBeGreaterThan(five);
    expect(seniors.length).toBeGreaterThan(d1Pool);
    const intl = seniors.filter((p) => p.hometown.country !== 'USA').length / seniors.length;
    expect(intl).toBeGreaterThan(0.04);
    expect(intl).toBeLessThan(0.15);
  });

  it('keeps names varied', () => {
    // ~25,000 college players across five levels; common names repeat, as they do in real rosters.
    const names = new Set(college.map((p) => `${p.firstName} ${p.lastName}`));
    expect(names.size / college.length).toBeGreaterThan(0.85);
  });
});
