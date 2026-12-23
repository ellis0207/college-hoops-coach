import type {
  AdminPerson, Coach, CoachSkills, MediaFigure, MediaOutlet, MediaRole, RealCoachData, SchoolData, StaffRole, StaffSpecialty,
} from '../core/types';
import { Rng, clamp } from '../core/rng';
import { adultName } from './names';
import { randomFace, realCoachFace } from './face';
import { STATES } from './geo';

/** Coaches (1.06, 1.07), ADs/presidents/boosters (1.13) and media (1.12). */

const OFFENSES = ['motion', 'pace-and-space', 'princeton', 'flex', 'dribble-drive', 'post-centric', 'ball-screen heavy', 'swing', 'read-and-react'];
const DEFENSES = ['pack-line', 'man pressure', '2-3 zone', 'matchup zone', 'full-court press', 'switching man', 'no-middle', '1-3-1 zone'];
const ALMA_MATERS = ['Ohio State', 'Indiana', 'Kansas', 'Kentucky', 'Duke', 'Butler', 'Wisconsin-Platteville', 'Division II school', 'Hampden-Sydney', 'Northern Iowa', 'Belmont', 'Marquette', 'Villanova', 'Gonzaga', 'Texas A&M-Kingsville', 'Saint Mary\'s', 'Florida Southern', 'Bellarmine', 'Wofford', 'Southern Indiana', 'Grand Valley State', 'Davidson', 'Princeton', 'Ferris State', 'Drury'];

let coachId = 0;
let adminId = 0;
let mediaId = 0;
export const resetPeopleIds = () => { coachId = 0; adminId = 0; mediaId = 0; };

/** Before making new people in a loaded world, move the counters past every id in use. */
export function ensurePeopleIds(coaches: Iterable<string>, admins: Iterable<string>): void {
  const top = (ids: Iterable<string>) => { let max = -1; for (const id of ids) max = Math.max(max, parseInt(id.slice(1), 36) || 0); return max; };
  coachId = Math.max(coachId, top(coaches) + 1);
  adminId = Math.max(adminId, top(admins) + 1);
}
export const nextCoachId = () => `c${(coachId++).toString(36)}`;

function skills(rng: Rng, mean: number, spread = 3): CoachSkills {
  const s = () => Math.round(clamp(rng.normal(mean, spread), 1, 20));
  return {
    offense: s(), defense: s(), inGame: s(), recruiting: s(), development: s(), motivation: s(), discipline: s(),
    media: s(), scouting: s(), ethics: Math.round(clamp(rng.normal(13, 4), 1, 20)), networking: s(), adaptability: s(),
  };
}

function style(rng: Rng) {
  return { tempo: Math.round(clamp(rng.normal(10, 4), 1, 20)), offense: rng.pick(OFFENSES), defense: rng.pick(DEFENSES) };
}

/** Real D-I head coach: name and known facts from data; hidden skills seeded from reputation tier and program. */
export function realHeadCoach(rng: Rng, data: RealCoachData, school: SchoolData, season: number): Coach {
  const [first, ...rest] = data.name.split(' ');
  const birthYear = data.birthYear ?? season - Math.round(clamp(rng.normal(48, 8), 30, 72));
  const tierMean = [0, 9, 11.5, 13.5, 15.5, 17.5][clamp(data.tier, 1, 5)];
  const sk = skills(rng, tierMean + (school.prestige - 50) / 40, 2.5);
  const age = season - birthYear;
  const yearsHc = Math.max(0, Math.round((age - 32) * rng.range(0.3, 0.8)));
  const winPct = clamp(0.45 + (tierMean - 11) * 0.03 + rng.normal(0, 0.05), 0.3, 0.8);
  const games = yearsHc * 31;
  return {
    id: `c${(coachId++).toString(36)}`,
    firstName: first,
    lastName: rest.join(' '),
    real: true,
    birthYear,
    almaMater: data.almaMater ?? 'Unknown',
    hometown: { city: '', state: '' },
    role: 'HC',
    specialty: 'none',
    teamId: school.id,
    skills: sk,
    reputation: Math.round(clamp(data.tier * 18 + rng.normal(0, 5), 5, 99)),
    style: style(rng),
    careerWins: Math.round(games * winPct),
    careerLosses: Math.round(games * (1 - winPct)),
    yearsAtSchool: Math.max(1, Math.round(rng.range(1, Math.max(1, yearsHc * 0.7)))),
    salary: headCoachSalary(rng, school.prestige, data.tier),
    contractYears: rng.int(2, 6),
    face: realCoachFace(data.name, age),
  };
}

export function headCoachSalary(rng: Rng, prestige: number, tier: number): number {
  const base = 150_000 * Math.exp(prestige / 26) * (0.7 + tier * 0.15);
  return Math.round(clamp(base * rng.range(0.85, 1.15), 120_000, 12_000_000) / 5000) * 5000;
}

/** Generated coach for any role (non-D-I head coaches and all assistants). */
export function generatedCoach(rng: Rng, opts: { role: StaffRole; teamId: string | null; quality: number; season: number; specialty?: StaffSpecialty }): Coach {
  const name = adultName(rng);
  const ageMean = opts.role === 'HC' ? 49 : opts.role === 'ASSOC' ? 42 : opts.role === 'DBO' || opts.role === 'ANALYST' || opts.role === 'VIDEO' ? 30 : opts.role === 'GA' ? 25 : 37;
  const age = Math.round(clamp(rng.normal(ageMean, opts.role === 'GA' ? 1.5 : 7), 23, 72));
  const st = rng.pick(STATES);
  const specialties: StaffSpecialty[] = ['recruiting', 'big-men', 'guards', 'shooting', 'defense', 'offense', 'player-development', 'scouting'];
  const specialty = opts.specialty ?? (opts.role === 'HC' ? 'none' : opts.role === 'SC' ? 'strength' : opts.role === 'GM' ? 'nil' : opts.role === 'ANALYST' ? 'analytics' : opts.role === 'VIDEO' ? 'scouting' : opts.role === 'TRAINER' ? 'strength' : opts.role === 'ACADEMIC' ? 'none' : rng.pick(specialties));
  const sk = skills(rng, opts.quality);
  if (specialty !== 'none') {
    const boost: Partial<Record<StaffSpecialty, keyof CoachSkills>> = {
      recruiting: 'recruiting', 'big-men': 'development', guards: 'development', shooting: 'development', defense: 'defense',
      offense: 'offense', 'player-development': 'development', scouting: 'scouting', analytics: 'scouting', nil: 'networking', strength: 'development',
    };
    const k = boost[specialty];
    if (k) sk[k] = Math.round(clamp(sk[k] + rng.range(2, 5), 1, 20));
  }
  return {
    id: `c${(coachId++).toString(36)}`,
    firstName: name.first,
    lastName: name.last,
    real: false,
    birthYear: opts.season - age,
    almaMater: rng.pick(ALMA_MATERS),
    hometown: { city: rng.pick(st.cities), state: st.code },
    role: opts.role,
    specialty,
    teamId: opts.teamId,
    skills: sk,
    reputation: Math.round(clamp(opts.quality * 4 + rng.normal(0, 8), 1, 90)),
    style: style(rng),
    careerWins: 0,
    careerLosses: 0,
    yearsAtSchool: rng.int(1, 6),
    salary: 0,
    contractYears: rng.int(1, 4),
    face: randomFace(rng, { age }),
  };
}

const PRIORITIES = ['winning', 'academics', 'finances', 'image', 'football'];

export function generateAdmin(rng: Rng, role: AdminPerson['role'], school: SchoolData): AdminPerson {
  const woman = rng.chance(role === 'BOOSTER' ? 0.15 : 0.3);
  const name = adultName(rng, { woman });
  const age = Math.round(clamp(rng.normal(role === 'BOOSTER' ? 63 : 56, 7), 35, 85));
  const t = () => Math.round(clamp(rng.normal(11, 4), 1, 20));
  let priority = rng.pick(PRIORITIES);
  if (role === 'PRESIDENT' && school.academics >= 4 && rng.chance(0.5)) priority = 'academics';
  if (role === 'AD' && school.basketballPriority <= 2 && rng.chance(0.5)) priority = 'football';
  if (role === 'BOOSTER') priority = rng.chance(0.75) ? 'winning' : 'image';
  return {
    id: `a${(adminId++).toString(36)}`,
    firstName: name.first,
    lastName: name.last,
    role,
    teamId: school.id,
    age,
    personality: { patience: t(), ambition: t(), ego: t(), integrity: t(), meddling: role === 'BOOSTER' ? Math.min(20, t() + 3) : t() },
    wealth: role === 'BOOSTER' ? Math.round(Math.exp(rng.normal(11.5 + school.prestige / 30, 1)) / 1000) * 1000 : undefined,
    priority,
    face: randomFace(rng, { age, woman }),
  };
}

/** Fictional national outlets; regional ones are generated per state. */
const NATIONAL_OUTLETS: Omit<MediaOutlet, 'id'>[] = [
  { name: 'The Hardwood Report', kind: 'national', reach: 10 },
  { name: 'Courtside Network', kind: 'tv', reach: 10 },
  { name: 'Full Court Sports', kind: 'tv', reach: 9 },
  { name: 'The Bracket Desk', kind: 'digital', reach: 8 },
  { name: 'National Hoops Weekly', kind: 'national', reach: 8 },
  { name: 'Prep Circuit Scouting', kind: 'recruiting', reach: 8 },
  { name: 'Five Star Insider', kind: 'recruiting', reach: 7 },
  { name: 'Next Up Recruiting', kind: 'recruiting', reach: 6 },
  { name: 'Box and One Podcast Network', kind: 'digital', reach: 6 },
  { name: 'The Mid-Major Beat', kind: 'digital', reach: 5 },
];
const PAPER_SUFFIX = ['Herald', 'Tribune', 'Gazette', 'Courier', 'Ledger', 'Journal', 'Post', 'Sentinel', 'Dispatch', 'Register'];

export function generateOutlets(rng: Rng): MediaOutlet[] {
  const out: MediaOutlet[] = NATIONAL_OUTLETS.map((o, i) => ({ ...o, id: `o${i}` }));
  for (const st of STATES) {
    const n = st.talent > 3 ? 3 : st.talent > 1 ? 2 : 1;
    for (let i = 0; i < n; i++) {
      out.push({ id: `o${out.length}`, name: `${rng.pick(st.cities)} ${rng.pick(PAPER_SUFFIX)}`, kind: i === 0 ? 'regional' : 'local', reach: i === 0 ? rng.int(4, 6) : rng.int(2, 4), region: st.code });
    }
  }
  return out;
}

export function generateMediaFigure(rng: Rng, role: MediaRole, outletId: string, beatTeamIds: string[] = []): MediaFigure {
  const name = adultName(rng, { woman: rng.chance(0.25) });
  const age = Math.round(clamp(rng.normal(44, 11), 24, 75));
  const styles: MediaFigure['style'][] = ['measured', 'hot-take', 'analytical', 'old-school', 'insider'];
  return {
    id: `m${(mediaId++).toString(36)}`,
    firstName: name.first,
    lastName: name.last,
    role,
    outletId,
    beatTeamIds,
    credibility: Math.round(clamp(rng.normal(11, 4), 1, 20)),
    bias: Math.round(clamp(rng.normal(beatTeamIds.length ? 2 : 0, 4), -10, 10)),
    style: role === 'tv-analyst' || role === 'radio-host' ? rng.pick(['hot-take', 'old-school', 'measured']) : rng.pick(styles),
    age,
    face: randomFace(rng, { age }),
  };
}
