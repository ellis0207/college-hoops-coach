import type { AauProgram, HighSchool } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { INTERNATIONAL, STATES } from './geo';

/** High school, prep and AAU world (mechanic 1.11). All names are generated. */

const HS_SUFFIX = ['High School', 'High School', 'High School', 'Academy', 'Prep', 'Christian', 'Catholic'];
const HS_PREFIX = ['Central', 'North', 'South', 'East', 'West', 'Lincoln', 'Washington', 'Jefferson', 'Roosevelt', 'Kennedy', 'Madison', 'Franklin', 'Riverside', 'Lakeview', 'Hillcrest', 'Oak Ridge', 'Cedar Grove', 'Summit', 'Westfield', 'Northside', 'Southwest', 'Eastside', 'Mount Zion', 'St. Joseph', 'St. Anthony', 'Bishop', 'Archbishop', 'Douglass', 'Carver', 'Wheatley', 'King', 'Dunbar', 'Valley', 'Heritage', 'Liberty', 'Grace', 'Faith', 'Victory', 'Pinecrest', 'Brookwood', 'Millbrook'];
const PREP_NAMES = ['Ridgeline Prep', 'Stonebridge Academy', 'Capital Christian Academy', 'Iron Gate Prep', 'Blue Ridge Academy', 'Sunshine Prep', 'Lakeshore Academy', 'Granite Hills Prep', 'Prolific Hoops Academy', 'Elevation Prep', 'Overtime Academy', 'Northfield Prep', 'Coastal Christian Academy', 'Hillside Prep', 'Bayview Academy', 'Crossroads Prep', 'Patriot Academy', 'Summit Ridge Prep', 'Desert Sky Academy', 'Highland Prep', 'Canyon View Academy', 'Bridgeport Prep', 'Arrowhead Christian', 'Legacy Prep', 'Pinnacle Academy', 'Sierra Prep', 'Kingdom Prep', 'Rise Academy', 'Fortress Prep', 'Vanguard Academy'];
const AAU_WORDS = ['Elite', 'Express', 'Select', 'Wildcats', 'Warriors', 'Hoopers', 'Running Rebels', 'Stars', 'All-Stars', 'Lightning', 'Heat', 'Dream', 'Ballers', 'Thunder', 'Mustangs', 'Fire', 'Legends', 'Phenoms', 'Spartans', 'Nation'];

export interface HsWorld {
  highSchools: HighSchool[];
  aau: AauProgram[];
}

export function generateHsWorld(rng: Rng): HsWorld {
  const aau: AauProgram[] = [];
  const highSchools: HighSchool[] = [];

  for (const st of STATES) {
    const nAau = Math.max(1, Math.round(st.talent * 2.2));
    for (let i = 0; i < nAau; i++) {
      const circuit: AauProgram['circuit'] = i === 0 && st.talent > 1.5 ? 'shoe-elite' : i < 3 && st.talent > 0.8 ? 'shoe-mid' : 'independent';
      aau.push({
        id: `aau${aau.length}`,
        name: `${rng.chance(0.5) ? rng.pick(st.cities) : st.name} ${rng.pick(AAU_WORDS)}`,
        state: st.code,
        circuit,
        strength: Math.round(clamp(rng.normal(circuit === 'shoe-elite' ? 16 : circuit === 'shoe-mid' ? 12 : 8, 2.5), 1, 20)),
      });
    }
  }

  for (const st of STATES) {
    const stateAau = aau.filter((a) => a.state === st.code);
    const n = Math.max(4, Math.round(st.talent * 22));
    for (let i = 0; i < n; i++) {
      const city = rng.pick(st.cities);
      const suffix = rng.pick(HS_SUFFIX);
      const prefix = rng.chance(0.35) ? city : rng.pick(HS_PREFIX);
      const kind: HighSchool['kind'] = suffix === 'High School' ? 'public' : 'private';
      highSchools.push({
        id: `hs${highSchools.length}`,
        name: `${prefix} ${suffix}`,
        city,
        state: st.code,
        country: 'USA',
        kind,
        strength: Math.round(clamp(rng.normal(9, 4), 1, 20)),
        reputation: Math.round(clamp(rng.normal(8, 4), 1, 20)),
        aauProgramId: rng.chance(0.9) ? rng.pick(stateAau).id : null,
      });
    }
  }

  // National prep academies: few, strong, spread across talent-rich states.
  const prepStates = STATES.filter((s) => s.talent >= 1.5);
  for (const name of PREP_NAMES) {
    const st = rng.weighted(prepStates, prepStates.map((s) => s.talent));
    highSchools.push({
      id: `hs${highSchools.length}`,
      name,
      city: rng.pick(st.cities),
      state: st.code,
      country: 'USA',
      kind: 'prep',
      strength: Math.round(clamp(rng.normal(16, 2.5), 8, 20)),
      reputation: Math.round(clamp(rng.normal(16, 2.5), 8, 20)),
      aauProgramId: null,
    });
  }

  // International academies and club programs.
  for (const c of INTERNATIONAL) {
    const n = Math.max(1, Math.round(c.weight / 2));
    for (let i = 0; i < n; i++) {
      highSchools.push({
        id: `hs${highSchools.length}`,
        name: `${rng.pick(c.cities)} ${rng.pick(['Basketball Academy', 'Youth Club', 'National Academy', 'Sports Institute'])}`,
        city: rng.pick(c.cities),
        state: '',
        country: c.country,
        kind: 'academy',
        strength: Math.round(clamp(rng.normal(11, 3), 1, 20)),
        reputation: Math.round(clamp(rng.normal(10, 3), 1, 20)),
        aauProgramId: null,
      });
    }
  }

  return { highSchools, aau };
}
