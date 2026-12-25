import type { SchedGame, SeasonState, SchoolData, World } from '../core/types';
import { travelEase } from '../career/effects';
import { distanceMiles } from '../gen/geo';
import { addDays } from './calendar';

/**
 * What the road does to a team before the tip (2.11). Distance itself is in the engine; this adds time
 * zones, one road game after another, and playing on consecutive days.
 */

export interface Trip {
  /** Time zones crossed. Positive is east, where a noon tip comes early in the morning. */
  zones: number;
  miles: number;
  /** Games in a row away from home right before this one. */
  legs: number;
  /** Played yesterday. */
  backToBack: boolean;
}

const PACIFIC = new Set(['CA', 'WA', 'OR', 'NV']);
const MOUNTAIN = new Set(['AZ', 'CO', 'UT', 'NM', 'WY', 'MT', 'ID']);
const CENTRAL = new Set(['TX', 'OK', 'KS', 'NE', 'SD', 'ND', 'MN', 'IA', 'MO', 'AR', 'LA', 'WI', 'IL', 'MS', 'AL', 'TN']);

/** Hours from Greenwich in the winter. States split between two zones go by longitude. */
export function timeZone(s: Pick<SchoolData, 'state' | 'lat' | 'lon'>): number {
  const { state, lat, lon } = s;
  if (state === 'HI') return -10;
  if (state === 'AK') return -9;
  if (state === 'PR' || state === 'VI') return -4;
  if (state === 'ID' && lat > 45.5) return -8;
  if (state === 'TN' && lon > -85.6) return -5;
  if ((state === 'KY' && lon < -86) || (state === 'FL' && lon < -85.1) || (state === 'IN' && lon < -87.2)) return -6;
  if ((state === 'TX' && lon < -104.9) || ((state === 'SD' || state === 'ND') && lon < -101.5)) return -7;
  return PACIFIC.has(state) ? -8 : MOUNTAIN.has(state) ? -7 : CENTRAL.has(state) ? -6 : -5;
}

const byDay = new WeakMap<SeasonState, { n: number; days: Map<string, SchedGame[]> }>();
function gamesOn(state: SeasonState, day: string): SchedGame[] {
  let hit = byDay.get(state);
  if (hit?.n !== state.games.length) {
    const days = new Map<string, SchedGame[]>();
    for (const g of state.games) (days.get(g.day) ?? days.set(g.day, []).get(g.day)!).push(g);
    byDay.set(state, (hit = { n: state.games.length, days }));
  }
  return hit!.days.get(day) ?? [];
}

const WINDOW = 7;

export function tripFor(world: World, teamId: string, g: SchedGame): Trip {
  const me = world.schools[teamId];
  const host = world.schools[g.homeId];
  const road = !g.neutral && g.homeId !== teamId && !!host;
  let legs = 0;
  let backToBack = false;
  const state = world.seasonState;
  if (state) {
    for (let d = 1; d <= WINDOW; d++) {
      const x = gamesOn(state, addDays(g.day, -d)).find((y) => y.homeId === teamId || y.awayId === teamId);
      if (!x) continue;
      if (d === 1) backToBack = true;
      // Sleeping in your own bed ends a trip, and a home game never starts one.
      if ((g.homeId === teamId && !g.neutral) || (x.homeId === teamId && !x.neutral)) break;
      legs++;
    }
  }
  return { zones: road ? timeZone(host) - timeZone(me) : 0, miles: road ? distanceMiles(me.lat, me.lon, host.lat, host.lon) : 0, legs, backToBack };
}

const shotCost = (t: Trip) => (Math.abs(t.zones) >= 2 ? 0.0015 * Math.abs(t.zones) + (t.zones > 0 ? 0.001 : 0) : 0) + Math.min(t.legs, 3) * 0.002;
const drainCost = (t: Trip) => Math.max(0, Math.abs(t.zones) - 1) * 0.015 + Math.min(t.legs, 3) * 0.015 + (t.backToBack ? 0.04 : 0);

/** The trip in the form the engine reads. A charter and a good hotel take the edge off all of it. */
export function tripToll(world: World, teamId: string, g: SchedGame): { shot: number; drain: number } {
  const t = tripFor(world, teamId, g);
  const ease = travelEase(world.teams[teamId]);
  return { shot: shotCost(t) * ease, drain: drainCost(t) * ease };
}

const NUM = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven'];
/** What the trip means, in plain words. Null when there is nothing to say. */
export function tripWords(world: World, teamId: string, g: SchedGame, who = 'You'): string | null {
  const t = tripFor(world, teamId, g);
  const have = who === 'You' ? 'You have' : `${who} has`;
  const parts: string[] = [];
  const z = Math.abs(t.zones);
  if (z >= 2) parts.push(`${who} ${who === 'You' ? 'cross' : 'crosses'} ${NUM[z] ?? z} time zones${t.zones > 0 ? ' going east, so the tip comes early for the body clock' : ' going west'}.`);
  if (t.legs) parts.push(`${have} been away from home for ${t.legs === 1 ? 'one game already' : `${NUM[t.legs] ?? t.legs} games already`} on this trip.`);
  if (t.backToBack) parts.push(`${who} played yesterday, so legs will go sooner.`);
  if (!parts.length && t.miles > 800) parts.push(`${who} ${who === 'You' ? 'fly' : 'flies'} about ${Math.round(t.miles / 50) * 50} miles to get there.`);
  return parts.length ? parts.join(' ') : null;
}
