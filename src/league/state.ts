import type { LeagueLife, Team, World } from '../core/types';
import { clamp } from '../core/rng';

/** The parts of the sport that change over the years: who is in which league, the rulebook, and who is in trouble. */

export const LEVEL_LIMITS: Record<Team['level'], { roster: number; scholarships: number }> = {
  D1: { roster: 15, scholarships: 15 },
  D2: { roster: 18, scholarships: 10 },
  D3: { roster: 18, scholarships: 0 },
  NAIA: { roster: 18, scholarships: 11 },
  JUCO: { roster: 15, scholarships: 15 },
};

export function ensureLife(world: World): LeagueLife {
  world.life ??= {
    nextId: 1,
    rules: { shotClock: 30, capMult: 1, clearinghouse: 'on', seasons: 5, rosterD1: 15, states: {}, federal: false },
    changes: [], moves: [], programs: [], cases: [], bans: {}, showCause: {}, cuts: {}, probation: {}, lastWave: 0,
  };
  return world.life;
}

/** Kept out of the postseason this season, and why (2.19). */
export function banFor(world: World, teamId: string, season = world.season): 'ncaa' | 'grades' | 'transition' | null {
  return world.life?.bans[teamId]?.find((b) => b.season === season)?.why ?? null;
}
export const canPlayOn = (world: World, teamId: string): boolean => !banFor(world, teamId);

export function addBan(world: World, teamId: string, season: number, why: 'ncaa' | 'grades' | 'transition'): void {
  const list = (ensureLife(world).bans[teamId] ??= []);
  if (!list.some((b) => b.season === season)) list.push({ season, why });
}

export function banText(world: World, teamId: string): string | null {
  const why = banFor(world, teamId);
  if (!why) return null;
  return why === 'ncaa' ? 'Banned from the postseason this year by the NCAA.' : why === 'grades' ? 'Out of the postseason this year because of its academic record.' : 'Still moving up to Division I, so it cannot play in the NCAA Tournament yet.';
}

/** Is a coach under a show-cause order right now (12.18)? */
export const showCaused = (world: World, coachId: string): boolean => (world.life?.showCause[coachId] ?? 0) >= world.season;

/** Roster and scholarship limits, after the rulebook and any penalties. */
export function applyLimits(world: World, t: Team): void {
  const life = ensureLife(world);
  const base = LEVEL_LIMITS[t.level];
  const cut = life.cuts[t.id] && life.cuts[t.id].until >= world.season ? life.cuts[t.id].n : 0;
  const roster = t.level === 'D1' ? life.rules.rosterD1 : base.roster;
  t.rosterLimit = Math.max(11, roster - cut);
  t.scholarshipLimit = Math.max(0, (t.level === 'D1' ? life.rules.rosterD1 : base.scholarships) - cut);
}

/** Extra outside money allowed by state law, unless a national law has settled it (8.22). */
export function stateEdge(world: World, t: Team): number {
  const r = world.life?.rules;
  if (!r || r.federal || t.level !== 'D1') return 1;
  return clamp(r.states[world.schools[t.schoolId].state] ?? 1, 0.8, 1.4);
}
