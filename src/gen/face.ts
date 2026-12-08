import type { FaceParams } from '../core/types';
import { Rng, hashString } from '../core/rng';
import presetsRaw from '../../data/real/d1/coach-faces.csv?raw';
import { parsePsv } from '../data/csv';

/** One parametric face system for everyone (mechanic 1.16). Rendering lives in src/ui/Face.tsx. */

export const SKIN_TONES = ['#F6D7C3', '#EBC2A3', '#D9A47F', '#C68A5E', '#A86B45', '#8A5233', '#6B3E26', '#4E2C1C'];
export const HAIR_COLORS = ['#1B1410', '#3B2A20', '#5A3D2B', '#8A6142', '#B88A5A', '#D8B57A', '#A0402A', '#9A9A9A', '#D9D9D9'];
export const HAIR_STYLES = 9; // 0 bald, 1 buzz, 2 short, 3 fade, 4 waves, 5 twists, 6 afro, 7 locs, 8 swept
export const FACIAL_HAIR_STYLES = 5; // 0 none, 1 stubble, 2 mustache, 3 goatee, 4 full beard
export const GLASSES_STYLES = 3; // 0 none, 1 thin, 2 thick

/** Skin tone weights for a region (indexes into SKIN_TONES). Broad on purpose. */
const SKIN_BY_REGION: Record<string, number[]> = {
  default: [1, 1.2, 1.2, 1.3, 1.8, 2.2, 2, 1.2],
  westAfrica: [0, 0, 0, 0.2, 0.6, 1.5, 3, 3],
  eastAfrica: [0, 0, 0, 0.1, 0.4, 1.2, 3, 3.5],
  europe: [3, 3, 1.5, 0.6, 0.3, 0.2, 0.1, 0.05],
  latin: [0.6, 1.2, 2, 2, 1.4, 0.8, 0.4, 0.2],
  asia: [1.5, 2.5, 2, 0.8, 0.2, 0.05, 0, 0],
  oceania: [2.5, 2.5, 1.2, 0.6, 0.6, 0.5, 0.3, 0.2],
};

const COUNTRY_REGION: Record<string, string> = {
  Nigeria: 'westAfrica', Senegal: 'westAfrica', Mali: 'westAfrica', Cameroon: 'westAfrica', 'DR Congo': 'westAfrica',
  'South Sudan': 'eastAfrica', Serbia: 'europe', Lithuania: 'europe', Spain: 'europe', Germany: 'europe', Greece: 'europe',
  Finland: 'europe', Latvia: 'europe', Croatia: 'europe', Turkey: 'europe', Italy: 'europe', Israel: 'europe',
  'Dominican Republic': 'latin', 'Puerto Rico': 'latin', Brazil: 'latin', Japan: 'asia', Australia: 'oceania', 'New Zealand': 'oceania',
};

export function randomFace(rng: Rng, opts: { age: number; country?: string; build?: number; woman?: boolean }): FaceParams {
  const region = (opts.country && COUNTRY_REGION[opts.country]) || 'default';
  const skinW = SKIN_BY_REGION[region];
  const skin = rng.weighted(skinW.map((_, i) => i), skinW);
  const old = opts.age >= 45;
  const greyChance = Math.max(0, Math.min(0.9, (opts.age - 38) / 30));
  let hairColor: number;
  if (rng.chance(greyChance)) hairColor = opts.age > 62 ? 8 : 7;
  else if (skin >= 4) hairColor = rng.chance(0.9) ? 0 : 1;
  else hairColor = rng.weighted([0, 1, 2, 3, 4, 5, 6], [2, 2.5, 2, 1.5, 1, 0.7, 0.3]);

  let hairStyle: number;
  if (opts.woman) hairStyle = rng.pick([2, 5, 6, 7, 8]);
  else if (old) hairStyle = rng.weighted([0, 1, 2, 3, 8], [1.5, 2, 3, 1, 2]);
  else if (skin >= 4) hairStyle = rng.weighted([0, 1, 3, 4, 5, 6, 7], [0.6, 2, 3, 2, 1.5, 1, 1.5]);
  else hairStyle = rng.weighted([0, 1, 2, 3, 8], [0.3, 1.5, 3, 2, 2]);

  const facialHair = opts.woman ? 0 : opts.age < 19
    ? (rng.chance(0.15) ? 1 : 0)
    : rng.weighted([0, 1, 2, 3, 4], [4, 2, 0.4, 1.2, 1.2]);

  return {
    shape: rng.next(),
    jaw: rng.next(),
    skin,
    hairStyle,
    hairColor,
    hairline: old && !opts.woman ? rng.range(0.3, 1) : rng.range(0, 0.3),
    facialHair,
    eyebrows: rng.next(),
    eyes: rng.next(),
    nose: rng.next(),
    mouth: rng.next(),
    ears: rng.next(),
    glasses: opts.age > 40 && rng.chance(0.35) ? rng.int(1, 2) : rng.chance(0.04) ? 1 : 0,
    age: opts.age,
    build: opts.build ?? rng.next(),
  };
}

/**
 * Real coach likeness presets (mechanic 1.17). data/real/d1/coach-faces.csv holds hand-tuned
 * settings per coach; any field left blank falls back to a face seeded from the coach's name,
 * so the same coach always looks the same across saves.
 */
const PRESETS: Record<string, Partial<FaceParams>> = {};
for (const row of parsePsv(presetsRaw)) {
  const p: Partial<FaceParams> = {};
  for (const [k, v] of Object.entries(row)) {
    if (k === 'name' || v === '') continue;
    (p as Record<string, number>)[k] = Number(v);
  }
  PRESETS[row.name] = p;
}

export function realCoachFace(name: string, age: number): FaceParams {
  const base = randomFace(new Rng(hashString('face:' + name)), { age });
  return { ...base, ...PRESETS[name], age };
}

export const presetCount = () => Object.keys(PRESETS).length;
