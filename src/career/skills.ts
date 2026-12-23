import type { Coach, CoachSkills, UserCareer, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { ageOf, coachTrait, jobValue, typicalSalary, userCoach, userTeam } from './people';
import type { TeamResult } from './results';

/** How coaches change (3.05-3.09, 10.09): growth, age, reputation, and the style other people see. */

const KEYS: (keyof CoachSkills)[] = ['offense', 'defense', 'inGame', 'recruiting', 'development', 'motivation', 'discipline', 'media', 'scouting', 'networking', 'adaptability'];
/** Which skills fade first with age. Knowing the game lasts longest. */
const FADE: Partial<Record<keyof CoachSkills, number>> = { adaptability: 1.5, recruiting: 1.3, motivation: 1.1, inGame: 0.9, scouting: 0.8, development: 0.6, media: 0.5, offense: 0.6, defense: 0.6 };

function ageing(c: Coach, age: number, rng: Rng): void {
  if (age < 59) return;
  const rate = clamp((age - 58) * 0.035, 0, 0.6);
  for (const [k, f] of Object.entries(FADE)) c.skills[k as keyof CoachSkills] = clamp(c.skills[k as keyof CoachSkills] - rate * f * rng.range(0.4, 1.4), 1, 20);
}

/** July 1 for every coach in the country but you. */
export function coachesYear(world: World, results: Map<string, TeamResult>, rng: Rng): void {
  const mine = userTeam(world);
  const mentor = userCoach(world);
  for (const id in world.coaches) {
    const c = world.coaches[id];
    if (id === world.userCoachId) continue;
    const age = ageOf(world, c) + 1;
    c.face.age = age;
    const t = c.teamId ? world.teams[c.teamId] : null;
    if (!t || c.retired) {
      // Names nobody needs any more fade out of the file.
      const gone = world.season - (c.lastSeason ?? world.season - 9);
      const known = c.real || mentor?.id === c.mentorId || (c.honors?.titles ?? 0) > 0 || c.careerWins > 250;
      c.reputation = Math.max(1, c.reputation - 3);
      if (!known && (c.retired ? gone > 1 : gone > 2)) delete world.coaches[id];
      continue;
    }
    c.yearsAtSchool++;
    c.contractYears--;
    const r = results.get(t.id);
    if (c.role === 'HC') {
      if (r) {
        const h = (c.honors ??= { tourneys: 0, finalFours: 0, titles: 0, conf: 0 });
        if (r.run) h.tourneys++;
        if (r.finalFour) h.finalFours++;
        if (r.champion) h.titles++;
        if (r.confTitle) h.conf++;
        const target = clamp(jobValue(t) + (r.pct - r.exp) * 100 * 0.32 + Math.max(0, r.run - 1) * 4 + (r.champion ? 14 : 0), 4, 99);
        c.reputation = clamp(c.reputation + (target - c.reputation) * 0.16, 1, 99);
        if ((c.seat ?? 0) < 12 && (c.contractYears <= 3 || r.pct > r.exp + 0.15)) { c.contractYears = Math.max(c.contractYears, rng.int(4, 6)); c.salary = Math.max(c.salary * 1.04, typicalSalary(world, t) * 0.95); }
      }
    } else {
      const target = jobValue(t) * 0.7 + (r ? r.pct * 12 : 0);
      c.reputation = clamp(c.reputation + (target - c.reputation) * 0.12 + rng.normal(0, 1.5), 1, 90);
      if (t !== mine && c.contractYears <= 0) c.contractYears = rng.int(1, 3);
    }
    const teacher = t === mine && mentor ? 0.06 + (mentor.skills.development - 9) * 0.012 : 0.05;
    const grow = clamp((52 - age) * 0.011, 0, 0.32) + teacher + (coachTrait(c, 'drive') - 10) * 0.008;
    for (const k of KEYS) if (rng.chance(0.55)) c.skills[k] = clamp(c.skills[k] + grow * rng.range(0.3, 1.7), 1, 20);
    ageing(c, age, rng);
  }
}

/** What you did this year decides what you got better at (3.06). */
export function growUser(world: World, u: UserCareer, r: TeamResult | undefined, signed: number, rng: Rng): void {
  const c = userCoach(world);
  if (!c) return;
  const age = ageOf(world, c) + 1;
  c.face.age = age;
  const w = u.worked;
  const young = clamp(1.25 - (age - 35) * 0.018, 0.25, 1.35);
  const win = r ? clamp(r.pct * 0.35 + r.run * 0.08, 0, 0.9) : 0;
  const up = (k: keyof CoachSkills, n: number) => { c.skills[k] = clamp(c.skills[k] + n * young * (1 - c.skills[k] / 26) * rng.range(0.6, 1.4), 1, 20); };
  const work = (k: string, per: number) => clamp((w[k] ?? 0) / per, 0, 1);
  if (r) {
    up('inGame', 0.18 + win * 0.5 + work('live', 18) * 0.35);
    up('offense', 0.14 + win * 0.35 + (u.philosophy.emphasis === 'offense' ? 0.25 : 0));
    up('defense', 0.14 + win * 0.35 + (u.philosophy.emphasis === 'defense' ? 0.25 : 0));
    up('recruiting', 0.1 + work('recruiting', 260) * 0.45 + clamp(signed, 0, 5) * 0.09);
    up('development', 0.14 + (u.philosophy.emphasis === 'development' ? 0.35 : 0) + work('practice', 24) * 0.2);
    up('motivation', 0.12 + win * 0.25 + work('talks', 20) * 0.3);
    up('discipline', u.philosophy.culture === 'discipline' ? 0.4 : 0.08);
    up('scouting', 0.1 + work('film', 30) * 0.4);
    up('media', 0.12 + work('media', 6) * 0.3);
    up('networking', 0.1 + work('donors', 24) * 0.3 + work('politics', 4) * 0.1);
    up('adaptability', 0.15);
    const x = u.extra;
    const ex = (k: keyof typeof x, n: number) => { x[k] = clamp(x[k] + n * young * rng.range(0.6, 1.4), 1, 20); };
    ex('clutch', 0.1 + win * 0.5);
    ex('bigs', 0.12 + (u.philosophy.emphasis === 'development' ? 0.2 : 0));
    ex('guards', 0.12 + (u.philosophy.emphasis === 'development' ? 0.2 : 0));
    ex('adRelations', 0.1 + work('politics', 4) * 0.3);
    ex('fundraising', 0.05 + work('donors', 24) * 0.45);
  }
  ageing(c, age, rng);
  if (age >= 60) u.extra.clutch = clamp(u.extra.clutch - (age - 59) * 0.02, 1, 20);
  u.worked = {};
}

/** What people say you are (3.08). Read from what you do, not from a menu. */
export function archetype(u: UserCareer, c: Coach): { name: string; text: string } {
  const s = c.skills;
  const scores: [string, number, string][] = [
    ['X\'s and O\'s coach', (s.offense + s.defense + s.inGame) / 3 + (u.philosophy.emphasis === 'offense' || u.philosophy.emphasis === 'defense' ? 1 : 0), 'Opponents talk about how prepared your teams are, and about the play you drew up last time.'],
    ['Recruiter', s.recruiting + (u.philosophy.recruiting === 'stars' || u.philosophy.recruiting === 'portal' ? 1 : 0), 'People say you could sell a recruit anything. Now they want to see you coach him.'],
    ['Developer', (s.development * 2 + u.extra.bigs + u.extra.guards) / 4 + (u.philosophy.emphasis === 'development' ? 1.5 : 0), 'Players leave better than they came. Scouts and parents have noticed.'],
    ['Motivator', s.motivation + (u.philosophy.culture === 'players-first' || u.philosophy.culture === 'family' ? 1 : 0), 'Your teams play hard, and players talk about you like family.'],
    ['CEO', (s.networking + s.media + u.extra.fundraising + u.extra.adRelations) / 4 + 0.5, 'You hire well, raise money, and run the program like a company.'],
  ];
  scores.sort((a, b) => b[1] - a[1]);
  return { name: scores[0][0], text: scores[0][2] };
}

/** How age shows, in words (3.09). */
export function ageWords(age: number): string {
  if (age < 36) return 'One of the youngest head coaches around. Some players are barely younger than you.';
  if (age < 50) return 'The prime working years for a coach.';
  if (age < 60) return 'A veteran. You have seen most of it before.';
  if (age < 67) return 'The recruiting trail feels longer than it used to.';
  if (age < 73) return 'You are losing a step, and people in the business can tell. What you know still counts for a lot.';
  return 'Every season could be the last one.';
}

export function reputationWords(c: Coach): string {
  const r = c.reputation;
  if (r >= 82) return 'one of the biggest names in the sport';
  if (r >= 66) return 'a national name';
  if (r >= 50) return 'well known around the country';
  if (r >= 36) return 'respected by people who follow the game closely';
  if (r >= 22) return 'known in your region';
  return 'still making a name';
}

export function loyaltyWords(v: number): string {
  if (v >= 78) return 'Everyone knows you stay put. Schools and families love it.';
  if (v >= 58) return 'People see you as someone who honors commitments.';
  if (v >= 40) return 'Nobody thinks much about it either way.';
  if (v >= 22) return 'Some athletic directors wonder how long you would stay.';
  return 'You have a reputation for having one foot out the door.';
}

