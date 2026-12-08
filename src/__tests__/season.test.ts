import { describe, expect, it } from 'vitest';
import { generateWorld } from '../gen/world';
import { advance, ensureSeason, skipTarget } from '../season/season';
import { recordOf } from '../season/standings';
import { RULES } from '../season/schedule';
import { addDays, seasonCalendar, weekday } from '../season/calendar';

describe('season', () => {
  const world = generateWorld({ seed: 'season-test' });
  const st = ensureSeason(world);

  it('builds a full schedule for every level', () => {
    const counts = new Map<string, number>();
    for (const g of st.games) for (const id of [g.homeId, g.awayId]) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);
    // Independents and remote schools (Puerto Rico, far-off JUCOs) can come up a few games short, as they do in real life.
    let short = 0;
    const teams = Object.values(world.teams);
    for (const t of teams) {
      const n = counts.get(t.id) ?? 0;
      const target = RULES[t.level].total;
      if (n < target - 3) short++;
      expect(n, t.id).toBeGreaterThanOrEqual(target - 10);
      expect(n, t.id).toBeLessThanOrEqual(target + 1);
    }
    expect(short).toBeLessThan(teams.length * 0.01);
    // No team plays twice in one day.
    const seen = new Set<string>();
    for (const g of st.games) for (const id of [g.homeId, g.awayId]) {
      if (!id) continue;
      const k = `${id}|${g.day}`;
      expect(seen.has(k), k).toBe(false);
      seen.add(k);
    }
  });

  it('puts Selection Sunday on a Sunday in mid-March', () => {
    const cal = seasonCalendar(2026);
    expect(weekday(cal.selectionSunday)).toBe(0);
    expect(cal.selectionSunday >= '2027-03-11' && cal.selectionSunday <= '2027-03-17').toBe(true);
    expect(cal.title).toBe(addDays(cal.selectionSunday, 22));
  });

  it('plays a whole season, crowns every champion and rolls over', () => {
    advance(world, skipTarget(world, 'season-end').until);
    const s = world.seasonState!;
    const left = s.games.filter((g) => !g.result && g.homeId && g.awayId);
    expect(left.length).toBe(0);
    for (const id of ['ncaa', 'nit', 'cbi', 'champ-D2', 'champ-D3', 'champ-NAIA', 'champ-JUCO']) {
      expect(s.tourneys[id]?.championId, id).toBeTruthy();
    }
    expect(s.tourneys.ncaa.seeds.length).toBe(68);
    expect(s.ap.length).toBeGreaterThan(15);
    expect(s.ap[0].entries.length).toBe(25);
    const champ = s.tourneys.ncaa.championId!;
    expect(recordOf(s, champ).w).toBeGreaterThan(20);

    advance(world, skipTarget(world, 'new-season').until);
    expect(world.season).toBe(2027);
    expect(world.history?.[0]?.champion).toBe(champ);
    expect(world.seasonState!.year).toBe(2027);
    for (const t of Object.values(world.teams)) expect(t.playerIds.length, t.id).toBeGreaterThanOrEqual(9);
  }, 240_000);
});
