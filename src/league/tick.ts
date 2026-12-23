import type { Player, Team, World } from '../core/types';
import { ncaaDay } from './ncaa';
import { applyPrograms, programsDay } from './programs';
import { applyRealignment, realignDay } from './realign';
import { rulesDay, rulesNewYear } from './rulebook';
import { applyLimits, ensureLife } from './state';

/** The sport itself changing, a day at a time. */
export function leagueDay(world: World, day: string): void {
  ensureLife(world);
  realignDay(world, day);
  programsDay(world, day);
  rulesDay(world, day);
  ncaaDay(world, day);
}

/** July 1, once last season is in the books and before rosters turn over. Returns players whose team is gone. */
export function leagueRollover(world: World, nextSeason: number): { p: Player; from: Team }[] {
  const life = ensureLife(world);
  applyRealignment(world, nextSeason);
  const orphans = applyPrograms(world, nextSeason);
  for (const [id, c] of Object.entries(life.cuts)) if (c.until < nextSeason) { delete life.cuts[id]; const t = world.teams[id]; if (t) applyLimits(world, t); }
  for (const [id, list] of Object.entries(life.bans)) { life.bans[id] = list.filter((b) => b.season >= nextSeason - 2); if (!life.bans[id].length) delete life.bans[id]; }
  for (const [id, s] of Object.entries(life.probation)) if (s < nextSeason) delete life.probation[id];
  for (const [id, s] of Object.entries(life.showCause)) if (s < nextSeason) delete life.showCause[id];
  return orphans;
}

/** The new season has a number now: new rules start. */
export const leagueNewYear = (world: World): void => rulesNewYear(world);
