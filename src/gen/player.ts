import type { ClassYear, Motivations, Personality, Player, PlayerRatings, PlayerTrait, Position } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { playerName } from './names';
import { randomFace } from './face';

/**
 * Player generator (mechanic 1.08). Ratings are hidden 1-99 values. A player's "overall" is a
 * position-weighted blend used only by the sim and AI; the UI never shows it.
 */

export const RATING_KEYS: (keyof PlayerRatings)[] = [
  'close', 'midRange', 'three', 'freeThrow', 'postMoves', 'finishing',
  'ballHandling', 'passing', 'courtVision',
  'perimeterD', 'postD', 'steal', 'block', 'helpD',
  'offReb', 'defReb',
  'speed', 'strength', 'vertical', 'stamina', 'durability',
  'iq', 'clutch', 'consistency',
];

/** How far each rating sits from the player's base talent, by position. */
const POSITION_PROFILE: Record<Position, Partial<Record<keyof PlayerRatings, number>>> = {
  PG: { ballHandling: 14, passing: 14, courtVision: 12, three: 4, speed: 10, steal: 6, perimeterD: 4, postMoves: -18, postD: -14, block: -18, offReb: -16, defReb: -10, strength: -10, close: -4 },
  SG: { three: 10, midRange: 8, ballHandling: 4, speed: 6, perimeterD: 4, steal: 3, postMoves: -14, postD: -10, block: -14, offReb: -12, defReb: -8, strength: -6 },
  SF: { finishing: 4, midRange: 3, perimeterD: 4, vertical: 4, helpD: 2, postMoves: -6, block: -6, offReb: -4 },
  PF: { close: 6, postMoves: 6, defReb: 8, offReb: 6, strength: 8, postD: 6, block: 4, ballHandling: -10, passing: -6, three: -6, speed: -4 },
  C: { close: 10, postMoves: 10, block: 14, postD: 12, defReb: 14, offReb: 12, strength: 12, ballHandling: -18, three: -16, speed: -10, passing: -8, courtVision: -8, freeThrow: -8, steal: -6, perimeterD: -10 },
};

/** Which ratings matter most for each position's overall. */
const OVERALL_WEIGHTS: Record<Position, Partial<Record<keyof PlayerRatings, number>>> = {
  PG: { ballHandling: 3, passing: 3, courtVision: 3, three: 2.5, midRange: 1.5, finishing: 2, speed: 2, perimeterD: 2, steal: 1, iq: 2.5, freeThrow: 1, consistency: 1 },
  SG: { three: 3, midRange: 2, finishing: 2, ballHandling: 2, perimeterD: 2.5, speed: 1.5, passing: 1, iq: 2, freeThrow: 1, steal: 1, consistency: 1 },
  SF: { finishing: 2.5, three: 2, midRange: 2, perimeterD: 2.5, helpD: 1.5, defReb: 1.5, vertical: 1.5, speed: 1.5, iq: 2, ballHandling: 1, passing: 1, consistency: 1 },
  PF: { close: 2.5, postMoves: 2, defReb: 2.5, offReb: 1.5, postD: 2, helpD: 2, block: 1.5, strength: 2, finishing: 2, iq: 2, three: 1, consistency: 1 },
  C: { close: 3, postMoves: 2.5, block: 3, postD: 3, defReb: 3, offReb: 2, strength: 2.5, helpD: 2, finishing: 2, iq: 1.5, consistency: 1 },
};

export function overall(r: PlayerRatings, pos: Position): number {
  const w = OVERALL_WEIGHTS[pos];
  let sum = 0;
  let total = 0;
  for (const [k, v] of Object.entries(w)) {
    sum += r[k as keyof PlayerRatings] * (v as number);
    total += v as number;
  }
  return Math.round(sum / total);
}

const HEIGHT: Record<Position, [number, number]> = { PG: [74, 2], SG: [76.5, 1.7], SF: [78.5, 1.5], PF: [80.5, 1.4], C: [82.5, 1.6] };
const WEIGHT_PER_IN = 2.7; // lbs per inch above 72, rough frame

export interface PlayerSpec {
  /** Target mean overall for the player's current ability. */
  quality: number;
  /** Mean of hidden potential above current ability (young players have more room). */
  growthRoom: number;
  classYear: ClassYear;
  gradYear: number;
  age: number;
  position?: Position;
  hometown: { city: string; state: string; country: string };
  highSchoolId: string;
  status: Player['status'];
  teamId: string | null;
}

let idCounter = 0;
export const resetPlayerIds = (start = 0) => (idCounter = start);
export const nextPlayerId = () => `p${(idCounter++).toString(36)}`;

export function generatePlayer(rng: Rng, spec: PlayerSpec): Player {
  const position = spec.position ?? rng.weighted<Position>(['PG', 'SG', 'SF', 'PF', 'C'], [1.1, 1.2, 1.1, 1, 0.75]);
  const [hMean, hSd] = HEIGHT[position];
  const heightIn = Math.round(clamp(rng.normal(hMean, hSd), 68, 88));
  const frame = rng.normal(0, 1);
  const ageWeight = spec.age < 19 ? -10 : spec.age > 21 ? 8 : 0;
  const weightLb = Math.round(clamp(175 + (heightIn - 72) * WEIGHT_PER_IN * 2.2 + frame * 14 + ageWeight, 150, 300));
  const wingspanIn = Math.round(heightIn + clamp(rng.normal(3, 2.2), -2, 9));

  const base = rng.normal(spec.quality, 4);
  const profile = POSITION_PROFILE[position];
  const ratings = {} as PlayerRatings;
  for (const k of RATING_KEYS) {
    let v = base + (profile[k] ?? 0) + rng.normal(0, 7);
    // Physical tools follow the body.
    if (k === 'block') v += (wingspanIn - heightIn - 3) * 1.5 + (heightIn - hMean) * 1.5;
    if (k === 'strength') v += frame * 5 + ageWeight * 0.4;
    if (k === 'speed') v -= frame * 3;
    ratings[k] = Math.round(clamp(v, 1, 99));
  }

  // Specialists: some players have one standout skill well above the rest.
  if (rng.chance(0.25)) {
    const k = rng.pick(RATING_KEYS.slice(0, 16));
    ratings[k] = Math.round(clamp(ratings[k] + rng.range(8, 18), 1, 99));
  }

  const ovr = overall(ratings, position);
  const potential = Math.round(clamp(ovr + Math.abs(rng.normal(spec.growthRoom, spec.growthRoom * 0.6)), ovr, 99));

  const personality = randomPersonality(rng);
  const traits = pickTraits(rng, ratings, personality);
  const name = playerName(rng, spec.hometown.country);

  return {
    id: nextPlayerId(),
    firstName: name.first,
    lastName: name.last,
    hometown: spec.hometown,
    highSchoolId: spec.highSchoolId,
    status: spec.status,
    teamId: spec.teamId,
    classYear: spec.classYear,
    gradYear: spec.gradYear,
    redshirted: false,
    transferredFrom: [],
    walkOn: false,
    scholarship: spec.status === 'college',
    position,
    heightIn,
    weightLb,
    wingspanIn,
    age: spec.age,
    ratings,
    potential,
    traits,
    personality,
    motivations: randomMotivations(rng),
    face: randomFace(rng, { age: spec.age, country: spec.hometown.country, build: clamp(0.5 + frame * 0.2, 0, 1) }),
    stars: 0,
    academicRisk: Math.round(clamp(rng.normal(7, 4), 1, 20)),
    jersey: 0,
  };
}

function randomPersonality(rng: Rng): Personality {
  const t = () => Math.round(clamp(rng.normal(11, 4), 1, 20));
  return {
    workEthic: t(), coachability: t(), ego: t(), loyalty: t(), competitiveness: t(), maturity: t(), leadership: t(), temperament: t(),
  };
}

function randomMotivations(rng: Rng): Motivations {
  const m = () => Math.round(clamp(rng.normal(5, 2.2), 1, 10));
  const mot: Motivations = {
    playingTime: m(), winning: m(), money: m(), closeToHome: m(), development: m(), academics: m(), prestige: m(), coachRelationship: m(), exposure: m(),
  };
  // Most players have one or two things they care about far more than the rest.
  const keys = Object.keys(mot) as (keyof Motivations)[];
  for (let i = 0; i < rng.int(1, 2); i++) mot[rng.pick(keys)] = rng.int(8, 10);
  return mot;
}

function pickTraits(rng: Rng, r: PlayerRatings, p: Personality): PlayerTrait[] {
  const t: PlayerTrait[] = [];
  if (r.three >= 75 && rng.chance(0.7)) t.push('shooter');
  if (r.finishing >= 72 && r.speed >= 70 && rng.chance(0.6)) t.push('slasher');
  if (r.passing >= 72 && r.courtVision >= 72 && rng.chance(0.6)) t.push('floor-general');
  if (r.perimeterD >= 72 && rng.chance(0.6)) t.push('lockdown');
  if (r.block >= 72 && rng.chance(0.6)) t.push('rim-protector');
  if ((r.offReb + r.defReb) / 2 >= 72 && rng.chance(0.6)) t.push('glass-cleaner');
  if (r.three >= 65 && r.postD >= 60 && r.block >= 55 && rng.chance(0.4)) t.push('stretch-big');
  if (r.postMoves >= 72 && rng.chance(0.6)) t.push('post-scorer');
  if (r.durability >= 80 && rng.chance(0.5)) t.push('iron-man');
  if (r.durability <= 30 && rng.chance(0.6)) t.push('injury-prone');
  if (r.consistency <= 35 && rng.chance(0.5)) t.push('streaky');
  if (r.clutch >= 80 && rng.chance(0.4)) t.push('clutch-gene');
  if (p.workEthic >= 17 && rng.chance(0.6)) t.push('gym-rat');
  if (p.temperament <= 4 && rng.chance(0.6)) t.push('hot-head');
  if (p.leadership >= 17 && rng.chance(0.6)) t.push('leader');
  if (p.ego >= 17 && rng.chance(0.4)) t.push('showman');
  if (p.leadership <= 5 && rng.chance(0.4)) t.push('quiet');
  if (rng.chance(0.08)) t.push(rng.chance(0.5) ? 'late-bloomer' : 'early-peak');
  if (r.midRange >= 70 && r.three >= 65 && rng.chance(0.15)) t.push('microwave');
  return t.slice(0, 4);
}

/**
 * Recruiting-service stars: an outside, imperfect read of the hidden truth (current + potential).
 * Services miss on some players by a full star or more.
 */
export function assignStars(rng: Rng, p: Player): number {
  const view = (overall(p.ratings, p.position) * 0.45 + p.potential * 0.55) + rng.normal(0, 4) + (p.heightIn - 78) * 0.4;
  if (view >= 79) return 5;
  if (view >= 69) return 4;
  if (view >= 58) return 3;
  if (view >= 50) return 2;
  return 0;
}

/**
 * Age a player forward by whole seasons of development (used for initial rosters so upperclassmen
 * are further along than freshmen). Growth pulls toward potential and depends on work ethic.
 */
export function developSeasons(rng: Rng, p: Player, seasons: number, rate = 1): void {
  for (let s = 0; s < seasons; s++) {
    const ovr = overall(p.ratings, p.position);
    const room = Math.max(0, p.potential - ovr);
    const effort = 0.6 + p.personality.workEthic / 25;
    const gain = room * rng.range(0.18, 0.38) * effort * rate;
    for (const k of RATING_KEYS) {
      const physical = k === 'speed' || k === 'vertical';
      const g = physical ? gain * 0.3 : k === 'strength' ? gain * 1.4 : gain;
      p.ratings[k] = Math.round(clamp(p.ratings[k] + g + rng.normal(0, 1.5), 1, 99));
    }
    p.weightLb = Math.round(clamp(p.weightLb + rng.range(3, 10), 150, 310));
    p.age += 1;
    p.face.age = p.age;
  }
}
