import { Rng } from '../core/rng';
import type { PlayEvent } from './types';

/**
 * Where shots came from (5.11, 15.06). The engine only decides what kind of shot it was and says so in the
 * play-by-play. This turns that line into a spot on the floor, the same one every time, for the shot charts
 * and the 3D court. It never touches the game's own random numbers.
 */

/** Feet from the rim: `out` toward half court, `across` toward the sideline (negative is the shooter's left). */
export interface Spot { out: number; across: number }

export function shotSpot(e: PlayEvent): Spot {
  const rng = new Rng(`spot:${e.period}:${e.clock}:${e.who}:${e.other ?? ''}:${e.home}-${e.away}`);
  const side = rng.chance(0.5) ? -1 : 1;
  const txt = e.text;
  if (e.shot === 'three') {
    if (/corner/.test(txt)) return { out: rng.range(-0.5, 2), across: side * rng.range(22.1, 23.2) };
    if (/deep/.test(txt)) return { out: rng.range(25, 27.5), across: rng.range(-6, 6) };
    const a = /wing/.test(txt) ? side * rng.range(0.6, 0.95) : rng.range(-1, 1);
    const r = rng.range(22.8, 24.4);
    return { out: Math.cos(a) * r, across: Math.sin(a) * r };
  }
  if (e.shot === 'mid') {
    if (/elbow/.test(txt)) return { out: rng.range(12.8, 14.2), across: side * rng.range(6.2, 7.8) };
    const a = rng.range(-1.1, 1.1);
    const r = rng.range(12, 17);
    return { out: Math.cos(a) * r, across: Math.sin(a) * r };
  }
  if (e.shot === 'post') return { out: rng.range(4.5, 6.5), across: side * rng.range(4, 6) };
  if (/dunk/.test(txt)) return { out: rng.range(0.8, 2), across: side * rng.range(0.2, 0.9) };
  if (/floater/.test(txt)) return { out: rng.range(6, 8), across: side * rng.range(0.5, 2.6) };
  return { out: rng.range(1.2, 3.2), across: side * rng.range(1, 2.8) };
}

export const ZONES = ['At the rim', 'In the paint', 'Left midrange', 'Center midrange', 'Right midrange', 'Left corner three', 'Left wing three', 'Top of the key three', 'Right wing three', 'Right corner three'] as const;
/** What Division I teams make from each zone in this game, measured over 200 simulated games, to say whether a number is good. */
export const ZONE_NORM = [0.61, 0.55, 0.41, 0.41, 0.41, 0.345, 0.335, 0.335, 0.335, 0.345];
export const isThree = (zone: number) => zone >= 5;

export function zoneOf(s: Spot, shot: PlayEvent['shot']): number {
  if (shot === 'three') {
    if (s.out < 6) return s.across < 0 ? 5 : 9;
    return s.across < -9 ? 6 : s.across > 9 ? 8 : 7;
  }
  if (shot === 'mid') return s.across < -5.5 ? 2 : s.across > 5.5 ? 4 : 3;
  return shot === 'rim' && s.out < 5 ? 0 : 1;
}

export interface Shot extends Spot { who: string; teamId: string; made: boolean; zone: number; period: number; text: string }

/** Every counted field goal attempt in a play-by-play. A miss on a shooting foul is not an attempt. */
export function shotsOf(plays: PlayEvent[], homeId: string, awayId: string): Shot[] {
  const out: Shot[] = [];
  plays.forEach((e, i) => {
    if (!e.shot || e.shot === 'ft' || !e.who || !e.teamId) return;
    const block = e.kind === 'block';
    if (!block && e.kind !== 'made' && e.kind !== 'miss') return;
    if (e.kind === 'miss' && plays[i + 1]?.text.startsWith('Shooting foul')) return;
    const spot = shotSpot(e);
    out.push({
      ...spot, who: block ? e.other! : e.who, teamId: block ? (e.teamId === homeId ? awayId : homeId) : e.teamId,
      made: e.kind === 'made', zone: zoneOf(spot, e.shot), period: e.period, text: e.text,
    });
  });
  return out;
}
