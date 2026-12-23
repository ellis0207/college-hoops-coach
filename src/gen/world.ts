import type {
  AdminPerson, ClassYear, Coach, HighSchool, Level, MediaFigure, MediaOutlet, Player, Position, SchoolData, Team, World,
} from '../core/types';
import { Rng, clamp } from '../core/rng';
import { loadRealData, type RealDataSet } from '../data/realData';
import { INTERNATIONAL, INTERNATIONAL_SHARE, STATES, distanceMiles } from './geo';
import { generateHsWorld } from './highschools';
import { assignStars, generatePlayer, resetPlayerIds } from './player';
import { generateAdmin, generateMediaFigure, generateOutlets, generatedCoach, realHeadCoach, resetPeopleIds } from './people';

export const WORLD_VERSION = 4;

export interface WorldOptions {
  seed: string;
  /** 2026 = the 2026-27 season. */
  season?: number;
  /** How far fresh-world strength may drift from real program prestige (mechanic 1.14). 0-30. */
  randomness?: number;
  /** Generate this many future high school classes (seniors first). */
  recruitClasses?: number;
  onProgress?: (step: string, pct: number) => void;
  data?: RealDataSet;
}

const LEVEL_LIMITS: Record<Level, { roster: number; scholarships: number }> = {
  D1: { roster: 15, scholarships: 15 },
  D2: { roster: 18, scholarships: 10 },
  D3: { roster: 18, scholarships: 0 },
  NAIA: { roster: 18, scholarships: 11 },
  JUCO: { roster: 15, scholarships: 15 },
};

/**
 * Each level's prestige runs 0-100 within that level. This maps it onto one talent scale:
 * mean player overall for a rotation player = base + strength * slope. The best D-II, NAIA and
 * JUCO teams overlap the bottom of D-I; D-III sits below.
 */
export const LEVEL_TALENT: Record<Level, { base: number; slope: number; coach: number; staff: number; hcPay: number; recruitShare: number }> = {
  D1: { base: 36, slope: 0.3, coach: 8, staff: 4, hcPay: 0, recruitShare: 4.2 },
  D2: { base: 28, slope: 0.14, coach: 6, staff: 3, hcPay: 95_000, recruitShare: 3.2 },
  JUCO: { base: 27, slope: 0.16, coach: 5.5, staff: 2, hcPay: 60_000, recruitShare: 6.5 },
  NAIA: { base: 26, slope: 0.14, coach: 5.5, staff: 2, hcPay: 65_000, recruitShare: 3.2 },
  D3: { base: 22, slope: 0.13, coach: 5, staff: 2, hcPay: 70_000, recruitShare: 4 },
};

/** Map hidden team strength (0-100 within its level) to mean player overall for a regular rotation player. */
export function strengthToQuality(strength: number, level: Level = 'D1'): number {
  const t = LEVEL_TALENT[level];
  return t.base + strength * t.slope;
}

const CLASS_AGE: Record<ClassYear, number> = { FR: 18, SO: 19, JR: 20, SR: 21, GR: 22 };
const CLASS_GROWTH: Record<ClassYear, number> = { FR: 14, SO: 10, JR: 7, SR: 4, GR: 3 };
const CLASS_OFFSET: Record<ClassYear, number> = { FR: -5, SO: -2, JR: 1, SR: 3, GR: 4 };

export function generateWorld(opts: WorldOptions): World {
  const season = opts.season ?? 2026;
  const randomness = opts.randomness ?? 12;
  const progress = opts.onProgress ?? (() => {});
  const rng = new Rng(opts.seed);
  const data = opts.data ?? loadRealData();
  resetPlayerIds();
  resetPeopleIds();

  const world: World = {
    version: WORLD_VERSION,
    seed: opts.seed,
    createdAt: new Date().toISOString(),
    season,
    date: { year: season, month: 8, day: 1, hour: 9 },
    conferences: Object.fromEntries(data.conferences.map((c) => [c.id, c])),
    schools: Object.fromEntries(data.schools.map((s) => [s.id, s])),
    teams: {},
    players: {},
    coaches: {},
    admins: {},
    mediaOutlets: {},
    media: {},
    highSchools: {},
    aau: {},
    userCoachId: null,
  };

  progress('High schools and AAU', 0.05);
  const hs = generateHsWorld(rng.fork('hs'));
  for (const h of hs.highSchools) world.highSchools[h.id] = h;
  for (const a of hs.aau) world.aau[a.id] = a;
  const hsByState = groupBy(hs.highSchools, (h) => (h.country === 'USA' ? h.state : h.country));

  const realCoachBySchool = new Map(data.coaches.map((c) => [c.schoolId, c]));
  const pickers = { rng: rng.fork('hometowns'), hsByState };

  progress('Programs, coaches and rosters', 0.15);
  const schools = data.schools;
  const levelOf = (s: SchoolData) => world.conferences[s.conferenceId]?.level ?? 'D1';
  const schoolsByLevel = groupBy(schools, levelOf);
  const teamRng = rng.fork('teams');
  schools.forEach((school, i) => {
    if (i % 100 === 0) progress('Programs, coaches and rosters', 0.15 + 0.55 * (i / schools.length));
    const conf = world.conferences[school.conferenceId];
    const level = conf?.level ?? 'D1';
    const limits = LEVEL_LIMITS[level];
    const r = teamRng.fork(school.id);

    // Fresh-world randomization: current strength drifts from long-run prestige.
    const strength = clamp(school.prestige + r.normal(0, randomness), 0, 100);
    const team: Team = {
      id: school.id,
      schoolId: school.id,
      conferenceId: school.conferenceId,
      level,
      prestige: school.prestige,
      fanMood: Math.round(clamp(50 + (strength - school.prestige) + r.normal(0, 10), 5, 95)),
      headCoachId: '',
      staffIds: [],
      playerIds: [],
      adId: '',
      presidentId: '',
      boosterIds: [],
      scholarshipLimit: limits.scholarships,
      rosterLimit: limits.roster,
    };

    // Coaches
    const real = realCoachBySchool.get(school.id);
    const hc: Coach = real
      ? realHeadCoach(r, real, school, season)
      : generatedCoach(r, { role: 'HC', teamId: school.id, quality: LEVEL_TALENT[level].coach + strength / 10, season });
    if (!real) hc.salary = Math.round((LEVEL_TALENT[level].hcPay * (0.7 + school.prestige / 100) * r.range(0.85, 1.15)) / 1000) * 1000;
    world.coaches[hc.id] = hc;
    team.headCoachId = hc.id;
    const staffRoles: Coach['role'][] = ['ASSOC', 'AC', 'AC', 'DBO', 'GM', 'ANALYST', 'SC'];
    const staffCount = level === 'D1' ? (conf.tier === 'power' ? 7 : conf.tier === 'high' ? 6 : 4) : LEVEL_TALENT[level].staff;
    for (const role of staffRoles.slice(0, staffCount)) {
      const c = generatedCoach(r, { role, teamId: school.id, quality: LEVEL_TALENT[level].coach - 1 + strength / 12, season });
      c.salary = assistantSalary(r, strength, role, level);
      world.coaches[c.id] = c;
      team.staffIds.push(c.id);
    }

    // Administration
    const ad = generateAdmin(r, 'AD', school);
    const pres = generateAdmin(r, 'PRESIDENT', school);
    world.admins[ad.id] = ad;
    world.admins[pres.id] = pres;
    team.adId = ad.id;
    team.presidentId = pres.id;
    const nBoosters = 1 + Math.round(school.prestige / 30 + r.range(0, 1.5));
    for (let b = 0; b < nBoosters; b++) {
      const bo: AdminPerson = generateAdmin(r, 'BOOSTER', school);
      world.admins[bo.id] = bo;
      team.boosterIds.push(bo.id);
    }

    // Roster
    for (const p of generateRoster(r, school, strength, level, season, pickers, schoolsByLevel)) {
      world.players[p.id] = p;
      team.playerIds.push(p.id);
    }
    world.teams[team.id] = team;
  });

  progress('High school recruiting classes', 0.75);
  const recruitRng = rng.fork('recruits');
  const classes = opts.recruitClasses ?? 3;
  for (let c = 0; c < classes; c++) {
    const gradYear = season + 1 + c;
    // One national pyramid sized by D-I demand, plus a deeper pool of small-college prospects.
    const d1Count = schoolsByLevel.D1?.length ?? 0;
    const lowerDemand = schools.reduce((n, s) => n + (levelOf(s) === 'D1' ? 0 : LEVEL_TALENT[levelOf(s)].recruitShare), 0);
    for (const p of generateRecruitClass(recruitRng, gradYear, season, pickers, Math.round(d1Count * 4.2))) {
      world.players[p.id] = p;
    }
    for (const p of generateRecruitClass(recruitRng, gradYear, season, pickers, Math.round(lowerDemand), 'small-college')) {
      world.players[p.id] = p;
    }
  }

  progress('Media', 0.9);
  generateMedia(rng.fork('media'), world, schoolsByLevel.D1 ?? []);

  progress('Done', 1);
  return world;
}

export function assistantSalary(rng: Rng, strength: number, role: Coach['role'], level: Level): number {
  const roleMult: Record<string, number> = { ASSOC: 1, AC: 0.65, DBO: 0.3, GM: 0.6, ANALYST: 0.25, SC: 0.35, VIDEO: 0.2, TRAINER: 0.28, ACADEMIC: 0.18, GA: 0.04 };
  if (level !== 'D1') {
    const base = (level === 'D2' ? 45_000 : 32_000) * (0.75 + strength / 200) * (roleMult[role] ?? 0.5);
    return Math.round(clamp(base * rng.range(0.8, 1.2), role === 'GA' ? 4_000 : 8_000, 120_000) / 1000) * 1000;
  }
  const base = 60_000 * Math.exp(strength / 30) * (roleMult[role] ?? 0.5);
  return Math.round(clamp(base * rng.range(0.8, 1.2), role === 'GA' ? 6_000 : 30_000, 1_800_000) / 1000) * 1000;
}

export interface Pickers {
  rng: Rng;
  hsByState: Record<string, HighSchool[]>;
}

/** Choose a hometown, weighted by state talent and closeness to the school (if any). */
function pickHometown(p: Pickers, near?: { lat: number; lon: number }, intlShare = INTERNATIONAL_SHARE) {
  const rng = p.rng;
  if (rng.chance(intlShare)) {
    const c = rng.weighted(INTERNATIONAL, INTERNATIONAL.map((x) => x.weight));
    const hsList = p.hsByState[c.country];
    const hs = rng.pick(hsList);
    return { hometown: { city: hs.city, state: '', country: c.country }, hs };
  }
  const weights = STATES.map((s) => {
    if (!near) return s.talent;
    const d = distanceMiles(near.lat, near.lon, s.lat, s.lon);
    return s.talent * (0.35 + 2.5 / (1 + d / 250));
  });
  const st = rng.weighted(STATES, weights);
  const hsList = p.hsByState[st.code];
  // Elite players more often finish at national prep academies.
  const hs = rng.pick(hsList);
  return { hometown: { city: hs.city, state: st.code, country: 'USA' }, hs };
}

const ROSTER_POSITIONS: Position[] = ['PG', 'PG', 'SG', 'SG', 'SF', 'SF', 'PF', 'PF', 'C', 'C', 'SG', 'SF', 'PF', 'PG', 'C'];

/** Initial roster generation (mechanic 1.15): class balance, scholarships, walk-ons, transfers. */
export function generateRoster(
  rng: Rng, school: SchoolData, strength: number, level: Level, season: number, pickers: Pickers, byLevel: Record<string, SchoolData[]>,
): Player[] {
  const limits = LEVEL_LIMITS[level];
  // Core roster: scholarship players at D-I and JUCO; elsewhere aid is split, so the core is larger.
  const corePlayers = level === 'D1' ? rng.int(12, Math.min(15, limits.scholarships)) : level === 'JUCO' ? rng.int(12, 15) : rng.int(13, 16);
  const walkOns = Math.max(0, Math.min(limits.roster - corePlayers, rng.int(0, 3)));
  const total = corePlayers + walkOns;
  const baseQ = strengthToQuality(strength, level);
  // Portal era: higher-strength programs lean on older transfers.
  const classWeights: Record<ClassYear, number> = { FR: 3, SO: 2.6, JR: 2.6, SR: 2.6, GR: 1.2 + strength / 50 };
  const classes = (level === 'JUCO' ? ['FR', 'SO'] : Object.keys(classWeights)) as ClassYear[];
  const intlShare = INTERNATIONAL_SHARE * (school.prestige > 60 ? 1 : 1.3);

  const players: Player[] = [];
  const usedJerseys = new Set<number>();
  for (let i = 0; i < total; i++) {
    const walkOn = i >= corePlayers;
    const classYear = rng.weighted(classes, classes.map((c) => classWeights[c]));
    // Talent tiers within a roster: stars, rotation, bench, walk-ons.
    const slotOffset = walkOn ? -14 : i < 2 ? 7 : i < 5 ? 3 : i < 9 ? -1 : -6;
    const quality = baseQ + slotOffset + CLASS_OFFSET[classYear];
    const { hometown, hs } = pickHometown(pickers, walkOn ? school : { lat: school.lat, lon: school.lon }, walkOn ? 0.01 : intlShare);
    const age = CLASS_AGE[classYear] + (rng.chance(0.3) ? 1 : 0);
    const p = generatePlayer(rng, {
      quality,
      growthRoom: CLASS_GROWTH[classYear],
      classYear,
      gradYear: season - ['FR', 'SO', 'JR', 'SR', 'GR'].indexOf(classYear),
      age,
      position: ROSTER_POSITIONS[i % ROSTER_POSITIONS.length],
      hometown,
      highSchoolId: hs.id,
      status: 'college',
      teamId: school.id,
    });
    p.walkOn = walkOn;
    p.scholarship = !walkOn && i < limits.scholarships;
    if (classYear !== 'FR' && rng.chance(classYear === 'GR' ? 0.85 : 0.35)) {
      p.transferredFrom.push(pickPreviousSchool(rng, school, level, byLevel, strength));
    }
    if (classYear !== 'FR' && rng.chance(0.18)) p.redshirted = true;
    p.stars = walkOn ? Math.min(2, assignStars(rng, p)) : assignStars(rng, p);
    let jersey = rng.pick([0, 1, 2, 3, 4, 5, 10, 11, 12, 13, 14, 15, 20, 21, 22, 23, 24, 25, 30, 31, 32, 33, 34, 35, 40, 41, 42, 44, 50, 55]);
    while (usedJerseys.has(jersey)) jersey = rng.int(0, 55);
    usedJerseys.add(jersey);
    p.jersey = jersey;
    players.push(p);
  }
  return players;
}

function pickPreviousSchool(rng: Rng, school: SchoolData, level: Level, byLevel: Record<string, SchoolData[]>, strength: number): string {
  // Many four-year players started at a junior college; most others moved within their level.
  if (level !== 'JUCO' && byLevel.JUCO?.length && rng.chance(level === 'D1' ? 0.12 : 0.3)) {
    const juco = byLevel.JUCO;
    const good = juco.filter((s) => s.prestige >= (level === 'D1' ? 55 : 30));
    return rng.pick(good.length ? good : juco).id;
  }
  const all = byLevel[level] ?? [school];
  // Transfers usually move up a little, sometimes sideways or down.
  const target = strength - rng.range(-8, 25);
  const candidates = all.filter((s) => s.id !== school.id && Math.abs(s.prestige - target) < 12);
  return (candidates.length ? rng.pick(candidates) : rng.pick(all)).id;
}

/** A high school graduating class (mechanic 1.10): talent spread by state, plus international. */
export function generateRecruitClass(
  rng: Rng, gradYear: number, season: number, pickers: Pickers, size: number, pool: 'national' | 'small-college' = 'national',
): Player[] {
  const yearsOut = gradYear - season - 1; // 0 = current seniors
  const classYearLabel: ClassYear = 'FR';
  const out: Player[] = [];
  for (let i = 0; i < size; i++) {
    // Steep talent pyramid: a few elite prospects, many fringe D-I players.
    const tier = rng.next();
    const quality = pool === 'small-college'
      ? (tier < 0.15 ? 31 : tier < 0.5 ? 27 : 23)
      : tier < 0.01 ? 56 : tier < 0.05 ? 50 : tier < 0.18 ? 44 : tier < 0.45 ? 38 : 32;
    const { hometown, hs } = pickHometown(pickers);
    const p = generatePlayer(rng, {
      quality: quality - yearsOut * 4,
      growthRoom: 22 + yearsOut * 3 + (tier < 0.05 ? 6 : 0),
      classYear: classYearLabel,
      gradYear,
      age: 17 - yearsOut,
      hometown,
      highSchoolId: hs.id,
      status: 'hs',
      teamId: null,
    });
    p.scholarship = false;
    p.stars = assignStars(rng, p);
    out.push(p);
  }
  return out;
}

function generateMedia(rng: Rng, world: World, schools: SchoolData[]): void {
  const outlets = generateOutlets(rng);
  for (const o of outlets) world.mediaOutlets[o.id] = o;
  const regionalByState = groupBy(outlets.filter((o) => o.region), (o) => o.region as string);
  const national = outlets.filter((o) => !o.region);
  const add = (m: MediaFigure) => (world.media[m.id] = m);

  // Beat writers: one per D-I school (two for big programs).
  for (const s of schools) {
    const local = regionalByState[s.state] ?? national;
    const n = s.prestige >= 70 ? 2 : 1;
    for (let i = 0; i < n; i++) add(generateMediaFigure(rng, 'beat-writer', rng.pick(local).id, [s.id]));
  }
  const pickOutlet = (kinds: MediaOutlet['kind'][]) => rng.pick(national.filter((o) => kinds.includes(o.kind)));
  for (let i = 0; i < 10; i++) add(generateMediaFigure(rng, 'national-columnist', pickOutlet(['national', 'digital']).id));
  for (let i = 0; i < 12; i++) add(generateMediaFigure(rng, 'tv-analyst', pickOutlet(['tv']).id));
  for (let i = 0; i < 10; i++) add(generateMediaFigure(rng, 'recruiting-writer', pickOutlet(['recruiting']).id));
  for (let i = 0; i < 3; i++) add(generateMediaFigure(rng, 'bracketologist', pickOutlet(['digital', 'national', 'tv']).id));
  for (let i = 0; i < 6; i++) add(generateMediaFigure(rng, 'podcaster', pickOutlet(['digital']).id));
  for (const st of STATES.filter((s) => s.talent >= 1.5)) {
    const local = regionalByState[st.code];
    if (local) add(generateMediaFigure(rng, 'radio-host', rng.pick(local).id));
  }
}

function groupBy<T>(items: T[], key: (t: T) => string): Record<string, T[]> {
  const out: Record<string, T[]> = {};
  for (const it of items) (out[key(it)] ??= []).push(it);
  return out;
}
