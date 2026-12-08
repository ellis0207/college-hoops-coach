import type { Rng } from '../core/rng';
import usFirstRaw from '../../data/names/us-first.txt?raw';
import usLastRaw from '../../data/names/us-last.txt?raw';
import intlRaw from '../../data/names/intl.txt?raw';

/** Name pools (mechanic 1.09). Earlier names in each list are more common (Zipf-like weights). */
interface Pool { names: string[]; weights: number[] }

function words(raw: string): string[] {
  return raw.split('\n').filter((l) => !l.startsWith('#')).join(' ').split(/\s+/).filter(Boolean);
}

function pool(names: string[], skew = 0.6): Pool {
  const unique = [...new Set(names)];
  return { names: unique, weights: unique.map((_, i) => 1 / Math.pow(i + 8, skew)) };
}

const US_FIRST = pool(words(usFirstRaw));
const US_LAST = pool(words(usLastRaw), 0.5);

const INTL: Record<string, { first: Pool; last: Pool }> = {};
for (const line of intlRaw.split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue;
  const [country, first, last] = line.split('|');
  INTL[country.trim()] = { first: pool(first.trim().split(/\s+/), 0.3), last: pool(last.trim().split(/\s+/), 0.3) };
}

/** Older generations: names for coaches, ADs, media (born 1950s-1990s). */
const OLDER_FIRST = pool(
  ('Mike Mark John Jim Tom Steve Dave Bob Bill Rick Jeff Scott Greg Kevin Brian Chris Dan Tim Paul Matt Joe Gary Larry Kelly Keith Kenny Ron Randy Todd Tony Rob Pat Eric Doug Jerry Terry Ray Ed Andy Jason Travis Shawn Darrell Derrick Anthony Marcus Reggie Lamont Tyrone Andre Antonio Cedric Darryl Dwayne Jerome Kareem Maurice Lonnie Rodney Byron Leon Vince Frank Ken Wayne Glenn Phil Jay Lance Brad Chad Troy Craig Dean Ross Neil Barry Jamie Danny Will Nick Sean Ryan Josh Adam').split(' '),
  0.4,
);
const WOMEN_FIRST = pool(
  ('Jennifer Lisa Michelle Amy Angela Kimberly Melissa Stephanie Nicole Rebecca Laura Rachel Heather Sarah Jessica Monica Tanya Erica Denise Karen Dana Alicia Kristen Lauren Ashley Megan Brittany Tiffany Courtney Kendra Erin Kelly Allison Holly Andrea Maria Vanessa Shannon Kara Jill Pam Linda Carla Robin Debbie Tamika Yolanda Keisha Latoya Jasmine').split(' '),
  0.3,
);

export interface GeneratedName { first: string; last: string }

export function playerName(rng: Rng, country = 'USA'): GeneratedName {
  const intl = INTL[country];
  if (intl) {
    // Some international players carry anglicized or mixed names.
    const first = rng.chance(0.85) ? rng.weighted(intl.first.names, intl.first.weights) : rng.weighted(US_FIRST.names, US_FIRST.weights);
    return { first, last: rng.weighted(intl.last.names, intl.last.weights) };
  }
  return { first: rng.weighted(US_FIRST.names, US_FIRST.weights), last: rng.weighted(US_LAST.names, US_LAST.weights) };
}

export function adultName(rng: Rng, opts: { woman?: boolean } = {}): GeneratedName {
  const firstPool = opts.woman ? WOMEN_FIRST : OLDER_FIRST;
  return { first: rng.weighted(firstPool.names, firstPool.weights), last: rng.weighted(US_LAST.names, US_LAST.weights) };
}

export const poolSizes = () => ({
  usFirst: US_FIRST.names.length,
  usLast: US_LAST.names.length,
  countries: Object.keys(INTL).length,
});
