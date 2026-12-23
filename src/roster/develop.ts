import type { DevFocus, Player, PlayerRatings, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { RATING_KEYS, overall } from '../gen/player';
import { growthExtra } from '../career/effects';

/** How players grow (9.05-9.07, 7.27). Runs once a year on July 1, on top of what practice adds in season. */

export const FOCUSES: { id: DevFocus; name: string; blurb: string; keys: (keyof PlayerRatings)[] }[] = [
  { id: 'balanced', name: 'Balanced', blurb: 'A little of everything. The default.', keys: [] },
  { id: 'shooting', name: 'Shooting', blurb: 'Threes, pull-ups and free throws.', keys: ['three', 'midRange', 'freeThrow'] },
  { id: 'finishing', name: 'Finishing', blurb: 'Scoring at the rim through contact.', keys: ['finishing', 'close'] },
  { id: 'post', name: 'Post game', blurb: 'Footwork and touch on the block.', keys: ['postMoves', 'close'] },
  { id: 'playmaking', name: 'Playmaking', blurb: 'Handle, passing and seeing the floor.', keys: ['ballHandling', 'passing', 'courtVision'] },
  { id: 'perimeter-defense', name: 'Perimeter defense', blurb: 'Staying in front of the ball and jumping passing lanes.', keys: ['perimeterD', 'steal'] },
  { id: 'interior-defense', name: 'Interior defense', blurb: 'Rim protection, positioning and help.', keys: ['postD', 'block', 'helpD'] },
  { id: 'rebounding', name: 'Rebounding', blurb: 'Boxing out and going to get it.', keys: ['offReb', 'defReb'] },
  { id: 'strength', name: 'Strength and size', blurb: 'Add weight and muscle. Costs a little quickness.', keys: ['strength', 'durability'] },
  { id: 'athleticism', name: 'Speed and conditioning', blurb: 'Quicker, bouncier, fresher late in games.', keys: ['speed', 'vertical', 'stamina'] },
  { id: 'basketball-iq', name: 'Basketball IQ', blurb: 'Film, reads and composure.', keys: ['iq', 'consistency', 'courtVision', 'helpD'] },
];

export interface GrowthInputs {
  /** 0-1: share of a full starter's minutes. */
  minutes: number;
  /** 0-1: how well the staff teaches. */
  teaching: number;
  /** 0-1: strength coach. */
  strength: number;
}

export function growthInputs(world: World, t: Team, p: Player): GrowthInputs {
  const staff = [t.headCoachId, ...t.staffIds].map((id) => world.coaches[id]).filter(Boolean);
  const hc = world.coaches[t.headCoachId]?.skills.development ?? 10;
  const best = staff.reduce((a, c) => Math.max(a, c.skills.development + (fits(c.specialty, p) ? 2 : 0)), 1);
  const sc = staff.find((c) => c.role === 'SC')?.skills.development ?? hc * 0.7;
  const line = world.seasonState?.playerStats[p.id];
  const extra = growthExtra(world, t, p);
  return { minutes: line ? clamp(line[2] / 60 / 30 / 28, 0, 1) : 0, teaching: clamp((hc + best) / 40 + extra.teaching, 0, 1.15), strength: clamp(sc / 20 + extra.strength, 0, 1.15) };
}

function fits(specialty: string, p: Player): boolean {
  const big = p.position === 'PF' || p.position === 'C';
  return specialty === 'player-development' || (specialty === 'big-men' && big) || (specialty === 'guards' && !big) || (specialty === 'shooting' && p.focus === 'shooting');
}

/** A year of growth. Returns a line worth telling the coach when something unusual happened. */
export function growYear(rng: Rng, p: Player, g: GrowthInputs): string | null {
  const before = overall(p.ratings, p.position);
  const late = p.traits.includes('late-bloomer');
  const early = p.traits.includes('early-peak');
  const ageMult = (p.age <= 19 ? 1.08 : p.age >= 22 ? 0.85 : 1) * (late ? (p.age >= 20 ? 1.45 : 0.75) : 1) * (early ? (p.age <= 19 ? 1.25 : 0.6) : 1);
  const room = Math.max(0, p.potential - before);
  const effort = 0.6 + p.personality.workEthic / 25;
  const mult = (0.67 + g.minutes * 0.34 + g.teaching * 0.38) * ageMult;
  const gain = room * rng.range(0.18, 0.38) * effort * mult;
  const focus = FOCUSES.find((f) => f.id === p.focus) ?? FOCUSES[0];
  const keys = new Set(focus.keys);
  const rest = focus.keys.length ? 0.82 : 1;
  for (const k of RATING_KEYS) {
    const physical = k === 'speed' || k === 'vertical';
    let v = physical ? gain * 0.3 : k === 'strength' ? gain * (0.9 + g.strength) : gain;
    v = keys.has(k) ? v * 1.35 + 1.6 + g.teaching * 1.6 : v * rest;
    p.ratings[k] = Math.round(clamp(p.ratings[k] + v + rng.normal(0, 1.5), 1, 99));
  }
  let note: string | null = null;
  // Late growth spurts (9.07).
  if (p.age <= 19 && p.heightIn < 86 && rng.chance(p.age <= 17 ? 0.12 : 0.045)) {
    const inches = rng.chance(0.25) ? 2 : 1;
    p.heightIn += inches; p.wingspanIn += inches;
    p.ratings.block = Math.min(99, p.ratings.block + 3 * inches);
    note = `${p.firstName} ${p.lastName} grew ${inches === 1 ? 'an inch' : 'two inches'} since last season.`;
  }
  p.weightLb = Math.round(clamp(p.weightLb + rng.range(2, 7) + g.strength * 4 + (p.focus === 'strength' ? 6 : 0), 150, 310));
  if (p.focus === 'strength') p.ratings.speed = Math.max(1, p.ratings.speed - 1);
  // Now and then the ceiling itself turns out to be different (9.01).
  if (rng.chance(0.06)) p.potential = Math.round(clamp(p.potential + rng.range(-3, 7), overall(p.ratings, p.position), 99));
  p.age += 1;
  p.face.age = p.age;
  const after = overall(p.ratings, p.position);
  if (!note && after - before >= 7) note = `${p.firstName} ${p.lastName} looks like a different player.`;
  else if (!note && after - before <= 0 && room > 8) note = `${p.firstName} ${p.lastName} has not made the jump the staff hoped for.`;
  return note;
}

/** High school stock moves during the season (7.27). */
export function hsPops(world: World, rng: Rng): void {
  for (const p of Object.values(world.players)) {
    if (p.status !== 'hs' || !rng.chance(0.09)) continue;
    const up = rng.chance(0.6);
    const d = up ? rng.range(2, 5) : -rng.range(1, 3);
    for (const k of RATING_KEYS) p.ratings[k] = Math.round(clamp(p.ratings[k] + d * rng.range(0.4, 1.3), 1, 99));
    p.potential = Math.round(clamp(p.potential + d, overall(p.ratings, p.position), 99));
  }
}
