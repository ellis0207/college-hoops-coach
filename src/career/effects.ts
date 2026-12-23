import { opt } from '../core/options';
import type { Coach, Player, Team, World } from '../core/types';
import { clamp } from '../core/rng';
import { STATES } from '../gen/geo';
import { defaultTicket, facilityEdge } from './dept';
import { userOf } from './people';

/**
 * Where career decisions touch the rest of the game. Everything here is small and does nothing for teams you
 * don't run, except that every staff helps its head coach on game day.
 */

const mine = (world: World, t: Team) => {
  const u = userOf(world);
  return u && u.status === 'employed' && world.coaches[u.coachId]?.teamId === t.id ? u : null;
};
const staffOf = (world: World, t: Team, role: Coach['role']) => t.staffIds.reduce<Coach | null>((a, id) => { const c = world.coaches[id]; return c?.role === role && (!a || c.skills.scouting > a.skills.scouting) ? c : a; }, null);
const region = (code: string) => STATES.find((s) => s.code === code)?.region as string | undefined;

/** Extra player money written into your deal (12.09). */
export const nilExtra = (world: World, t: Team): number => mine(world, t)?.contract?.nil ?? 0;

/** Your hometown and alma mater open doors on the trail (3.03, 7.23). */
export function homeTies(world: World, t: Team): Record<string, number> {
  const u = mine(world, t);
  const c = u && world.coaches[u.coachId];
  const out: Record<string, number> = {};
  if (!u || !c) return out;
  const add = (k: string | undefined, v: number) => { if (k) out[k] = (out[k] ?? 0) + v; };
  add(c.hometown.state, u.background === 'hs-legend' ? 45 : 24);
  add(region(c.hometown.state), u.background === 'hs-legend' ? 16 : 9);
  const alma = world.schools[u.almaMaterId];
  add(alma?.state, u.almaMaterId === t.id ? 16 : 7);
  return out;
}

/** What a player thinks of your building, your plan and your word (3.03, 3.07, 11.06, 12.13). */
export function coachPull(world: World, t: Team, p: Player): number {
  const u = mine(world, t);
  if (!u) return 0;
  const c = world.coaches[u.coachId];
  let v = opt(world, 'recruiting') + (facilityEdge(t, 'locker') + facilityEdge(t, 'housing') + facilityEdge(t, 'practice') * 0.6 + facilityEdge(t, 'arena') * 0.6) * 0.42;
  v += (u.loyalty - 50) * 0.03 + (c.reputation - 40) * 0.035;
  if ((u.contract?.years ?? 3) <= 1) v -= 2.5;
  v += ((world.press?.rep.recruits ?? 50) - 50) * 0.06;
  if (u.security < 25) v -= 3;
  v += ((t.dept?.spend.equipment ?? 1) - 1) * 0.9;
  const hs = p.status === 'hs';
  const state = world.schools[t.schoolId].state;
  const near = p.hometown.state === state ? 1 : region(p.hometown.state) === region(state) ? 0.45 : 0;
  switch (u.philosophy.recruiting) {
    case 'stars': v += p.stars >= 4 ? 3.2 : -1.6; break;
    case 'fits': v += p.stars <= 3 ? 2 : -1; break;
    case 'local': v += near ? near * 4.2 : -1.3; break;
    case 'portal': v += hs ? -2 : 3.4; break;
    default: v += 0.3;
  }
  switch (u.philosophy.culture) {
    case 'players-first': v += 0.9; break;
    case 'family': v += p.personality.loyalty >= 12 ? 1.8 : 0; break;
    case 'discipline': v += p.personality.maturity >= 13 ? 1 : -0.9; break;
    case 'pros': v += p.potential >= 72 ? 2.6 : 0; break;
    default: break;
  }
  if (u.background === 'star-player' && hs) v += 1.4;
  if (u.background === 'nba-assistant' && p.potential >= 70) v += 1.6;
  if (u.almaMaterId === t.id) v += 1;
  return clamp(v, -14, 15);
}

/** How your culture keeps players around, or doesn't. Added to the odds of leaving. */
export function stayOdds(world: World, t: Team): number {
  const u = mine(world, t);
  if (!u) return 0;
  const k = { balanced: 0, 'players-first': -0.015, discipline: 0.015, family: -0.045, pros: 0.025 }[u.philosophy.culture];
  return k - facilityEdge(t, 'housing') * 0.004;
}

export function moraleExtra(world: World, t: Team): number {
  const u = mine(world, t);
  if (!u) return 0;
  return { balanced: 0, 'players-first': 4, discipline: -2.5, family: 2, pros: 0 }[u.philosophy.culture] + ((t.dept?.spend.travel ?? 1) - 1) * 1.4 + ((t.dept?.spend.nutrition ?? 1) - 1) * 0.8;
}
export function troubleOdds(world: World, t: Team): number {
  const u = mine(world, t);
  if (!u) return 1;
  return { balanced: 1, 'players-first': 1.25, discipline: 0.6, family: 0.9, pros: 1.1 }[u.philosophy.culture] * (1.2 - world.coaches[u.coachId].skills.discipline * 0.02);
}

export function growthExtra(world: World, t: Team, p: Player): { teaching: number; strength: number } {
  const u = mine(world, t);
  if (!u) return { teaching: 0, strength: 0 };
  const big = p.position === 'PF' || p.position === 'C';
  return {
    teaching: ((big ? u.extra.bigs : u.extra.guards) - 10) * 0.012 + facilityEdge(t, 'practice') * 0.014 + (u.philosophy.emphasis === 'development' ? 0.07 : u.philosophy.emphasis === 'win-now' ? -0.07 : 0),
    strength: ((t.dept?.spend.nutrition ?? 1) - 1) * 0.1 + facilityEdge(t, 'training') * 0.02,
  };
}

/** Extra staff hours each week from the travel budget. */
export const hoursExtra = (_world: World, t: Team): number => (t.dept ? (t.dept.spend.recruiting - 1) * 4 : 0);
/** Your analytics and film room sharpen scouting. */
export const scoutExtra = (_world: World, t: Team): number => (t.dept ? (t.dept.spend.analytics - 1) * 0.06 + facilityEdge(t, 'film') * 0.012 : 0);
/** Film the staff cuts for you when you hand it over (10.07). */
export function filmHelp(world: World, t: Team): number {
  const u = mine(world, t);
  if (!u?.delegate.film) return 0;
  const v = staffOf(world, t, 'VIDEO') ?? staffOf(world, t, 'ANALYST');
  return v ? clamp(v.skills.scouting / 4, 1, 5) : 0;
}
/** An academic advisor is worth extra tutoring (10.07). */
export function advisorHelp(world: World, t: Team): number {
  const u = mine(world, t);
  const a = u?.delegate.grades ? staffOf(world, t, 'ACADEMIC') : null;
  return a ? (a.skills.discipline + a.skills.motivation) / 34 + (u!.philosophy.culture === 'discipline' ? 0.3 : 0) : u?.philosophy.culture === 'discipline' ? 0.3 : 0;
}
/** Emphasis changes how fast each side of the ball sinks in at practice (3.07). */
export function learnRate(world: World, t: Team, side: 'offense' | 'defense'): number {
  const e = mine(world, t)?.philosophy.emphasis;
  return e === side ? 1.4 : e === 'win-now' ? 1.15 : (e === 'offense' || e === 'defense') ? 0.85 : 1;
}

/** Trainers and training rooms get players back sooner. */
export function healDays(world: World, p: Player, days: number): number {
  const t = p.teamId ? world.teams[p.teamId] : null;
  if (!t || !mine(world, t)) return days;
  const tr = staffOf(world, t, 'TRAINER');
  const k = 1.04 - (tr ? (tr.skills.development + tr.skills.discipline) * 0.007 : 0) - facilityEdge(t, 'training') * 0.02 - ((t.dept?.spend.nutrition ?? 1) - 1) * 0.03;
  return Math.max(1, Math.round(days * clamp(k, 0.6, 1.15)));
}

export const travelEase = (t: Team): number => (t.dept ? [1.25, 1, 0.6][t.dept.spend.travel] : 1);
export function crowdExtra(world: World, t: Team): number {
  if (!t.dept || !mine(world, t)) return 0;
  return clamp((defaultTicket(t) / Math.max(2, t.dept.ticket) - 1) * 0.1, -0.14, 0.14) + facilityEdge(t, 'arena') * 0.012;
}

interface GameCoach { name: string; offense: number; defense: number; inGame: number; motivation: number; adaptability: number }
/** A good bench covers for what the head coach lacks (10.01), and your late-game touch and emphasis come through (3.05). */
export function withStaff(hc: GameCoach, world: World, t: Team): GameCoach {
  let off = 0; let def = 0; let game = 0;
  for (const id of t.staffIds) {
    const c = world.coaches[id];
    if (!c || (c.role !== 'ASSOC' && c.role !== 'AC')) continue;
    off = Math.max(off, c.skills.offense + (c.specialty === 'offense' ? 1 : 0));
    def = Math.max(def, c.skills.defense + (c.specialty === 'defense' ? 1 : 0));
    game = Math.max(game, c.skills.inGame);
  }
  const mix = (h: number, s: number) => (s ? clamp(h * 0.78 + s * 0.22, 1, 20) : h);
  const out = { ...hc, offense: mix(hc.offense, off), defense: mix(hc.defense, def), inGame: game ? clamp(hc.inGame * 0.86 + game * 0.14, 1, 20) : hc.inGame };
  const u = mine(world, t);
  if (u) {
    out.inGame = clamp(out.inGame + (u.extra.clutch - 10) * 0.22 + (u.philosophy.emphasis === 'win-now' ? 0.7 : 0), 1, 20);
    if (u.philosophy.emphasis === 'offense') out.offense = clamp(out.offense + 0.6, 1, 20);
    if (u.philosophy.emphasis === 'defense') out.defense = clamp(out.defense + 0.6, 1, 20);
  }
  return out;
}
