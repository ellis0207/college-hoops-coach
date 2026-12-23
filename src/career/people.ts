import type { AdminPerson, CareerWorld, Coach, StaffRole, Team, UserCareer, World } from '../core/types';
import { clamp, hashString } from '../core/rng';
import { ensurePeopleIds } from '../gen/people';
import { LEVEL_TALENT } from '../gen/world';
import { STATES } from '../gen/geo';

/** Shared pieces of the coaching world: hidden personalities, how good a job is, how big a name is. */

export type CoachTrait = 'ambition' | 'loyalty' | 'ego' | 'temper' | 'drive';

/** Hidden 1-20 personality, fixed for each person. */
export function coachTrait(c: { id: string }, k: CoachTrait): number {
  const h = hashString(`trait:${k}:${c.id}`);
  // Two dice, so most people land near the middle.
  return 1 + Math.round(((h % 1000) / 1000 + ((h >>> 11) % 1000) / 1000) * 9.5);
}

export const ageOf = (world: World, c: Coach) => world.season - c.birthYear;
export const name = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
export const isUser = (world: World, id: string) => !!world.userCoachId && world.userCoachId === id;

export function ensureCareer(world: World): CareerWorld {
  world.career ??= { openings: [], due: [], moves: [] };
  return world.career;
}
export const userOf = (world: World): UserCareer | null => world.career?.user ?? null;
export const userCoach = (world: World): Coach | null => (world.userCoachId ? world.coaches[world.userCoachId] ?? null : null);

/** The program you coach, or null when you are between jobs, retired, or only watching. */
export function userTeam(world: World): Team | null {
  const u = userOf(world);
  if (!u || u.status !== 'employed') return null;
  const id = world.coaches[u.coachId]?.teamId;
  return id ? world.teams[id] : null;
}

export const freshIds = (world: World) => ensurePeopleIds(Object.keys(world.coaches), Object.keys(world.admins));

// ---------------- jobs and names on one scale ----------------

const JOB: Record<Team['level'], [number, number]> = { D1: [20, 0.72], D2: [8, 0.22], NAIA: [5, 0.2], JUCO: [6, 0.21], D3: [4, 0.2] };

/** Hidden: how good a job this is, 0-100 across every level. */
export function jobValue(t: Team): number {
  const [base, slope] = JOB[t.level];
  return base + t.prestige * slope;
}

/** Hidden: how big a job this person could get, on the same scale as `jobValue`. */
export function standing(world: World, c: Coach): number {
  const t = c.teamId ? world.teams[c.teamId] : null;
  if (!t) return c.reputation * 0.8;
  if (c.role === 'HC') return jobValue(t) * 0.48 + c.reputation * 0.52;
  const rank: Partial<Record<StaffRole, number>> = { ASSOC: 0.78, AC: 0.66 };
  return (jobValue(t) * 0.55 + c.reputation * 0.45) * (rank[c.role] ?? 0.45);
}

/** What a school like this usually pays its head coach. */
export function typicalSalary(world: World, t: Team): number {
  const inflation = 1.04 ** Math.max(0, world.season - 2026);
  const base = t.level === 'D1' ? 170_000 * Math.exp(t.prestige / 26) : LEVEL_TALENT[t.level].hcPay * (0.7 + t.prestige / 100);
  return tidyPay(base * inflation);
}

export const tidyPay = (n: number) => { const step = n >= 1_000_000 ? 25_000 : n >= 200_000 ? 5_000 : 1_000; return Math.max(0, Math.round(n / step) * step); };

export function regionOfState(code: string): string | null {
  return STATES.find((s) => s.code === code)?.region ?? null;
}

/** Hometown and alma mater ties between a coach and a school (3.03). */
export function tiesTo(world: World, c: Coach, t: Team): 'alma mater' | 'home state' | 'home region' | null {
  const s = world.schools[t.schoolId];
  const u = userOf(world);
  if (u && c.id === u.coachId ? u.almaMaterId === t.id : c.almaMater === s.short) return 'alma mater';
  if (c.hometown.state && c.hometown.state === s.state) return 'home state';
  if (c.hometown.state && regionOfState(c.hometown.state) === regionOfState(s.state)) return 'home region';
  return null;
}

/** Forced moves write themselves into each coach's history. */
export function startStop(world: World, c: Coach, teamId: string, role: StaffRole): void {
  c.stops = [...(c.stops ?? []), { teamId, role, from: world.season }];
}
export function endStop(world: World, c: Coach, left: 'fired' | 'left' | 'retired', rec?: { w: number; l: number }): void {
  c.stops ??= c.teamId ? [{ teamId: c.teamId, role: c.role, from: world.season - Math.max(0, c.yearsAtSchool) }] : [];
  const last = c.stops[c.stops.length - 1];
  if (!last || last.to !== undefined) return;
  last.to = world.season;
  last.left = left;
  if (rec) { last.w = (last.w ?? 0) + rec.w; last.l = (last.l ?? 0) + rec.l; }
}

export const adOf = (world: World, t: Team): AdminPerson | undefined => world.admins[t.adId];
export const nudge = (v: number, d: number) => clamp(v + d, 0, 100);
export const an = (word: string) => (/^[aeiou]/i.test(word) ? `an ${word}` : `a ${word}`);
/** They and them, him and her: the AD and boosters can be anyone, so lines about them use the name. */
export const last = (p?: { lastName: string }) => p?.lastName ?? 'The athletic director';
