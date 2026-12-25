import type { Coach, Gameplan, Level, Player, PlayerTrait, World } from '../core/types';
import { clamp } from '../core/rng';
import { overall } from '../gen/player';
import { distanceMiles } from '../gen/geo';
import { dayKey } from '../season/calendar';
import { crowdExtra, travelEase, withStaff } from '../career/effects';

/**
 * Turns world data into the compact numbers the possession engine reads (mechanics 4.02-4.04).
 * Composite skills blend the 24 hidden ratings; measurements and traits adjust them.
 */

/** Typical rating at each level. The sim compares players mostly to each other, so a D-III game
 * plays like a D-III game rather than a D-I blowout of everyone. Absolute skills (free throws)
 * shift part of the way toward D-I so lower levels still shoot a little worse. */
export const LEVEL_BASE: Record<Level, number> = { D1: 44, D2: 32, JUCO: 33, NAIA: 31, D3: 25 };

export interface SimPlayer {
  id: string;
  name: string;
  short: string;
  jersey: number;
  position: Player['position'];
  big: boolean;
  guard: boolean;
  heightIn: number;
  value: number; // overall, used by the AI for rotation
  usage: number; // how much the offense runs through him
  rimO: number;
  postO: number;
  midO: number;
  threeO: number;
  ft: number; // absolute free-throw skill
  handle: number;
  pass: number;
  perD: number;
  intD: number;
  block: number;
  steal: number;
  orb: number;
  drb: number;
  stamina: number;
  durability: number;
  clutch: number;
  iq: number;
  /** Game-day form: a hot or cold night, drawn at tip from consistency. */
  form: number;
  discipline: number; // fewer fouls
  traits: Set<PlayerTrait>;
}

export interface SimTeam {
  id: string;
  short: string;
  level: Level;
  players: SimPlayer[];
  coach: { name: string; offense: number; defense: number; inGame: number; motivation: number; adaptability: number };
  offense: string;
  defense: string;
  tempo: number; // 1-20
  chemistry: number; // -1..1
  /** Home crowd strength 0-1 (only matters at home). */
  crowd: number;
  altitudeFt: number;
  /** 1 is ordinary travel; lower is easier on the legs. */
  travelEase?: number;
  /** What the road has taken out of them before the tip (2.11): off the shot, and onto the drain. */
  trip?: { shot: number; drain: number };
  lat: number;
  lon: number;
  /** Hidden 0..1 knowledge of each system (6.04); missing means well learned. */
  familiarity: Record<string, number>;
  /** Depth chart, rotation size and scoring options (6.06, 6.07). */
  depth?: string[];
  rotation?: number;
  options?: string[];
  lastShot?: string;
  /** Tonight's gameplan pieces (6.09, 6.10). */
  focus?: string;
  deny?: string;
  leaveOpen?: string;
  matchups?: Record<string, string>;
}

const has = (p: Player, t: PlayerTrait) => p.traits.includes(t);

export function simPlayer(p: Player, level: Level): SimPlayer {
  const r = p.ratings;
  const shift = (44 - LEVEL_BASE[level]) * 0.7;
  const reach = (p.wingspanIn - p.heightIn) * 1.2;
  const rimO = r.finishing * 0.45 + r.close * 0.3 + r.vertical * 0.1 + r.strength * 0.15 + (p.heightIn - 78) * 0.6;
  const postO = r.postMoves * 0.6 + r.strength * 0.25 + r.close * 0.15 + (p.heightIn - 79) * 0.5;
  const threeO = r.three + (has(p, 'shooter') ? 5 : 0) + (has(p, 'stretch-big') ? 3 : 0);
  const midO = r.midRange + (has(p, 'shooter') ? 2 : 0);
  const handle = r.ballHandling * 0.45 + r.passing * 0.25 + r.iq * 0.3 + (has(p, 'floor-general') ? 4 : 0);
  const pass = r.passing * 0.5 + r.courtVision * 0.35 + r.iq * 0.15 + (has(p, 'floor-general') ? 4 : 0);
  const perD = r.perimeterD * 0.6 + r.speed * 0.2 + r.iq * 0.2 + reach * 0.5 + (has(p, 'lockdown') ? 6 : 0);
  const intD = r.postD * 0.4 + r.block * 0.3 + r.helpD * 0.2 + r.strength * 0.1 + (p.heightIn - 79) * 0.8 + reach * 0.5 + (has(p, 'rim-protector') ? 5 : 0);
  const shotTop = Math.max(rimO, threeO, midO, postO);
  let usage = shotTop * 0.6 + (rimO + threeO + midO) / 3 * 0.25 + handle * 0.15;
  if (has(p, 'microwave')) usage += 4;
  if (has(p, 'quiet')) usage -= 3;
  if (has(p, 'showman')) usage += 2;
  return {
    id: p.id,
    name: `${p.firstName} ${p.lastName}`,
    short: p.lastName,
    jersey: p.jersey,
    position: p.position,
    big: p.position === 'PF' || p.position === 'C',
    guard: p.position === 'PG' || p.position === 'SG',
    heightIn: p.heightIn,
    value: overall(r, p.position),
    usage,
    rimO,
    postO,
    midO,
    threeO,
    ft: r.freeThrow + shift,
    handle,
    pass,
    perD,
    intD,
    block: r.block + (p.heightIn - 79) * 0.8 + reach + (has(p, 'rim-protector') ? 6 : 0),
    steal: r.steal + reach * 0.5,
    orb: r.offReb * 0.7 + r.vertical * 0.15 + r.strength * 0.15 + (p.heightIn - 79) * 0.7 + (has(p, 'glass-cleaner') ? 6 : 0),
    drb: r.defReb * 0.7 + r.vertical * 0.1 + r.strength * 0.2 + (p.heightIn - 79) * 0.7 + (has(p, 'glass-cleaner') ? 6 : 0),
    stamina: r.stamina + (has(p, 'iron-man') ? 10 : 0),
    durability: r.durability - (has(p, 'injury-prone') ? 15 : 0) + (has(p, 'iron-man') ? 8 : 0),
    clutch: r.clutch + (has(p, 'clutch-gene') ? 12 : 0),
    iq: r.iq,
    form: 0,
    discipline: r.iq * 0.5 + p.personality.temperament * 2 - (has(p, 'hot-head') ? 8 : 0),
    traits: new Set(p.traits),
  };
}

/** Team chemistry, -1 to 1. Your team's grows week to week (9.13); others are read from who is back and who leads. */
export function teamChemistry(world: World, teamId: string): number {
  const program = world.teams[teamId].program;
  if (program) return clamp((program.chemistry - 50) / 45, -1, 1);
  const ps = world.teams[teamId].playerIds.map((id) => world.players[id]);
  if (!ps.length) return 0;
  const returning = ps.filter((p) => p.classYear !== 'FR' && p.transferredFrom.length === 0).length / ps.length;
  const leaders = ps.filter((p) => p.traits.includes('leader') || p.personality.leadership >= 15).length;
  const egos = ps.filter((p) => p.personality.ego >= 16).length;
  return clamp((returning - 0.45) * 1.2 + Math.min(leaders, 3) * 0.12 - egos * 0.1, -1, 1);
}

/** Healthy but not allowed to play: suspended, ineligible, waiting on a visa or redshirting (7.19, 9.10, 9.11, 9.16). */
export function sittingOut(p: Player, day: string): boolean {
  return !!p.suspension || !!p.redshirting || !!p.visa || (!!p.ineligibleUntil && p.ineligibleUntil > day);
}

function coachOf(c: Coach | undefined) {
  if (!c) return { name: 'Interim', offense: 10, defense: 10, inGame: 10, motivation: 10, adaptability: 10 };
  return {
    name: `${c.firstName} ${c.lastName}`,
    offense: c.skills.offense,
    defense: c.skills.defense,
    inGame: c.skills.inGame,
    motivation: c.skills.motivation,
    adaptability: c.skills.adaptability,
  };
}

/** Ready a team for a game. With a stored strategy (6.01-6.10) its systems, depth chart and gameplan apply. */
export function prepareTeam(world: World, teamId: string, plan?: Gameplan): SimTeam {
  const t = world.teams[teamId];
  const s = world.schools[t.schoolId];
  const hc = world.coaches[t.headCoachId];
  const day = dayKey(world.date);
  const healthy = t.playerIds.map((id) => world.players[id]).filter((p) => p && !(p.injury && p.injury.days > 0));
  let dressed = healthy.filter((p) => !sittingOut(p, day));
  // Never leave a team without enough bodies: redshirts burn first, then anyone who can stand.
  if (dressed.length < 7) dressed = healthy.filter((p) => !p.suspension && !p.visa && !(p.ineligibleUntil && p.ineligibleUntil > day));
  if (dressed.length < 6) dressed = healthy.length >= 6 ? healthy : t.playerIds.map((id) => world.players[id]).filter(Boolean);
  const players = dressed.map((p) => simPlayer(p, t.level));
  // Crowd: fan base, building size relative to the level, and current fan mood.
  const bigGym = t.level === 'D1' ? 12000 : 3000;
  const crowd = clamp(0.25 + s.fanBase * 0.1 + Math.min(1, s.arena.capacity / bigGym) * 0.15 + (t.fanMood - 50) / 400 + crowdExtra(world, t), 0.1, 1);
  const st = t.strategy;
  const avail = new Set(players.map((p) => p.id));
  return {
    id: teamId,
    short: s.short,
    level: t.level,
    players,
    coach: withStaff(coachOf(hc), world, t),
    travelEase: travelEase(t),
    offense: plan?.offense ?? st?.offense ?? hc?.style.offense ?? 'motion',
    defense: plan?.defense ?? st?.defense ?? hc?.style.defense ?? 'pack-line',
    tempo: plan?.tempo ?? st?.tempo ?? hc?.style.tempo ?? 10,
    familiarity: st?.familiarity ?? {},
    depth: st?.depth.filter((id) => avail.has(id)),
    rotation: st?.rotation,
    options: st?.options,
    lastShot: st?.lastShot,
    focus: plan?.focus,
    deny: plan?.deny,
    leaveOpen: plan?.leaveOpen,
    matchups: plan?.matchups,
    chemistry: teamChemistry(world, teamId),
    crowd,
    altitudeFt: s.arena.altitudeFt,
    lat: s.lat,
    lon: s.lon,
  };
}

export function travelMiles(a: SimTeam, b: SimTeam): number {
  return distanceMiles(a.lat, a.lon, b.lat, b.lon);
}
