import type { Coach, Player, PlayerRatings, SchoolData, Team } from './types';
import { overall } from '../gen/player';
import { Rng, hashString } from './rng';

/**
 * Hidden truth, visible signals (design principle 2). The UI calls these to turn hidden values
 * into words. A staff member's read can be off; `observerSkill` (1-20) sets how far.
 */

function noisy(value: number, observerSkill: number, seed: string): number {
  const rng = new Rng(hashString(seed));
  const sd = Math.max(1, (21 - observerSkill) * 0.7);
  return value + rng.normal(0, sd);
}

const ABILITY_WORDS: [number, string][] = [
  [82, 'a future pro, the best player we will see this year'],
  [74, 'an all-conference caliber player at a high-major'],
  [66, 'a high-major starter'],
  [58, 'a solid rotation player at this level'],
  [50, 'a starter at a mid-major'],
  [43, 'a bench piece who can give you minutes'],
  [36, 'a developmental player, not ready yet'],
  [0, 'a practice player'],
];

export function describeAbility(p: Player, observerSkill = 12): string {
  const v = noisy(overall(p.ratings, p.position), observerSkill, `abl:${p.id}`);
  // A shaky read on a weak player can land below the scale.
  return (ABILITY_WORDS.find(([t]) => v >= t) ?? ABILITY_WORDS[ABILITY_WORDS.length - 1])[1];
}

export function describePotential(p: Player, observerSkill = 12): string {
  const ovr = overall(p.ratings, p.position);
  const ceiling = noisy(p.potential, observerSkill, `pot:${p.id}`);
  const room = ceiling - ovr;
  if (ceiling >= 85 && room > 8) return 'The ceiling is an NBA player.';
  if (room > 18) return 'Raw, but the upside is huge.';
  if (room > 10) return 'Still has a lot of room to grow.';
  if (room > 5) return 'Should keep getting better.';
  return 'Pretty close to a finished product.';
}

const SKILL_GROUPS: { label: string; keys: (keyof PlayerRatings)[] }[] = [
  { label: 'shooting', keys: ['three', 'midRange', 'freeThrow'] },
  { label: 'finishing at the rim', keys: ['finishing', 'close'] },
  { label: 'post game', keys: ['postMoves', 'close'] },
  { label: 'ball handling', keys: ['ballHandling'] },
  { label: 'passing and vision', keys: ['passing', 'courtVision'] },
  { label: 'on-ball defense', keys: ['perimeterD', 'steal'] },
  { label: 'rim protection', keys: ['block', 'postD'] },
  { label: 'rebounding', keys: ['offReb', 'defReb'] },
  { label: 'athleticism', keys: ['speed', 'vertical'] },
  { label: 'strength', keys: ['strength'] },
  { label: 'basketball IQ', keys: ['iq'] },
  { label: 'motor and conditioning', keys: ['stamina'] },
];

/** Best and worst skill areas in words, relative to the player himself. */
export function describeStrengthsWeaknesses(p: Player, observerSkill = 12): { strengths: string[]; weaknesses: string[] } {
  const scored = SKILL_GROUPS.map((g) => ({
    label: g.label,
    v: noisy(g.keys.reduce((s, k) => s + p.ratings[k], 0) / g.keys.length, observerSkill, `sw:${p.id}:${g.label}`),
  })).sort((a, b) => b.v - a.v);
  return { strengths: scored.slice(0, 2).map((s) => s.label), weaknesses: scored.slice(-2).reverse().map((s) => s.label) };
}

export function describePersonality(p: Player): string[] {
  const out: string[] = [];
  const pe = p.personality;
  if (pe.workEthic >= 16) out.push('First one in the gym, last one out.');
  else if (pe.workEthic <= 5) out.push('Has to be pushed to put the work in.');
  if (pe.coachability >= 16) out.push('Takes coaching well.');
  else if (pe.coachability <= 5) out.push('Does not always listen.');
  if (pe.ego >= 16) out.push('Wants the spotlight.');
  if (pe.leadership >= 16) out.push('Teammates follow him.');
  if (pe.temperament <= 5) out.push('Can lose his cool.');
  if (pe.maturity <= 5) out.push('Still growing up off the court.');
  if (out.length === 0) out.push('No red flags, nothing that jumps out.');
  return out;
}

const LEVEL_NAME: Record<Team['level'], string> = { D1: 'Division I', D2: 'Division II', D3: 'Division III', NAIA: 'NAIA', JUCO: 'junior college' };

export function describeProgram(team: Team, school: SchoolData): string {
  const p = team.prestige;
  if (team.level !== 'D1') {
    const lv = LEVEL_NAME[team.level];
    if (p >= 80) return `${school.short} is one of the best-known ${lv} programs in the country, with national titles in its sights most years.`;
    if (p >= 62) return `${school.short} is a ${lv} power that expects to win its league and make a run in March.`;
    if (p >= 45) return `${school.short} is a steady ${lv} program that is usually in the conference race.`;
    if (p >= 28) return `${school.short} is a middle-of-the-pack ${lv} program where a winning season is a good season.`;
    return `${school.short} has rarely won at the ${lv} level. Whoever turns it around will make a name for himself.`;
  }
  if (p >= 90) return `${school.short} is a blue blood. Banners in the rafters, a national brand, and a job everyone wants.`;
  if (p >= 75) return `${school.short} is a perennial power that expects to contend every March.`;
  if (p >= 60) return `${school.short} is a solid high-major program that makes the tournament more often than not.`;
  if (p >= 45) return `${school.short} is a respectable program with occasional runs of success.`;
  if (p >= 30) return `${school.short} is a mid-major with a loyal following and a shot at a conference crown in a good year.`;
  if (p >= 15) return `${school.short} is a lower-level program where a winning season is a good season.`;
  return `${school.short} has rarely won. Whoever turns this program around will make a name for himself.`;
}

export function describeFanMood(team: Team): string {
  const m = team.fanMood;
  if (m >= 80) return 'The fan base is buzzing.';
  if (m >= 60) return 'Fans are optimistic.';
  if (m >= 40) return 'Fans are waiting to see.';
  if (m >= 20) return 'Fans are restless.';
  return 'Fans are angry, and attendance shows it.';
}

export function describeCoach(c: Coach): string {
  const s = c.skills;
  const best = (Object.entries(s) as [keyof typeof s, number][])
    .filter(([k]) => k !== 'ethics')
    .sort((a, b) => b[1] - a[1])[0][0];
  const label: Record<string, string> = {
    offense: 'an offensive mind', defense: 'a defensive teacher', inGame: 'a sharp in-game tactician', recruiting: 'a relentless recruiter',
    development: 'a player developer', motivation: 'a motivator', discipline: 'a disciplinarian', media: 'a polished public face',
    scouting: 'a meticulous scout', networking: 'a well-connected operator', adaptability: 'a flexible coach',
  };
  const rep = c.reputation >= 80 ? 'one of the most respected names in the sport' : c.reputation >= 60 ? 'well regarded around the country' : c.reputation >= 35 ? 'respected in his region' : 'largely unknown nationally';
  return `Known as ${label[best]}; ${rep}.`;
}

export function heightString(inches: number): string {
  return `${Math.floor(inches / 12)}-${inches % 12}`;
}
