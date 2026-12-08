/**
 * Core world model. Everything a save holds is plain JSON so it can go to IndexedDB or a file.
 * Hidden values (ratings, skills, prestige, personalities) live here but the UI must never print
 * them as numbers: it goes through src/core/describe.ts, which turns them into words.
 */

export type Level = 'D1' | 'D2' | 'D3' | 'NAIA' | 'JUCO';
export type ConferenceTier = 'power' | 'high' | 'mid' | 'low';
export type Position = 'PG' | 'SG' | 'SF' | 'PF' | 'C';
export type ClassYear = 'FR' | 'SO' | 'JR' | 'SR' | 'GR';

/** Real-world data (from data/real). Swappable: nothing in code depends on specific schools. */
export interface ConferenceData {
  id: string;
  name: string;
  short: string;
  level: Level;
  tier: ConferenceTier;
  tourneyFormat: string;
  autoBid: boolean;
  mediaDeal: string;
}

export interface SchoolData {
  id: string;
  name: string;
  short: string;
  nickname: string;
  conferenceId: string;
  city: string;
  state: string;
  lat: number;
  lon: number;
  type: 'public' | 'private';
  religion: string;
  /** Enrollment in thousands. */
  enrollment: number;
  /** 1 (open) to 5 (elite). */
  academics: number;
  colors: { primary: string; secondary: string };
  arena: { name: string; capacity: number; altitudeFt: number };
  /** Seed values for hidden program state. 0-100. */
  prestige: number;
  /** 1-5 fan base size. */
  fanBase: number;
  /** 1 (football school) to 5 (basketball school). */
  basketballPriority: number;
  history: { ncaaAppearances: number; finalFours: number; titles: number };
}

export interface RealCoachData {
  schoolId: string;
  name: string;
  birthYear?: number;
  almaMater?: string;
  /** 1-5 reputation tier, used to seed hidden skills. */
  tier: number;
}

/** Face settings: one parametric system for every person (mechanic 1.16). */
export interface FaceParams {
  shape: number; // 0-1 narrow to wide
  jaw: number; // 0-1 soft to square
  skin: number; // index into skin palette
  hairStyle: number; // index into hair styles (0 = bald)
  hairColor: number; // index into hair palette
  hairline: number; // 0-1 full to receding
  facialHair: number; // 0 none, else style index
  eyebrows: number; // 0-1 thin to thick
  eyes: number; // 0-1 narrow to wide
  nose: number; // 0-1 small to large
  mouth: number; // 0-1 narrow to wide
  ears: number; // 0-1 small to large
  glasses: number; // 0 none, else style
  age: number; // years, drives wrinkles and grey
  build: number; // 0-1 slim to heavy
}

/** Hidden player ratings, 1-99. Never shown as numbers. */
export interface PlayerRatings {
  // Scoring
  close: number;
  midRange: number;
  three: number;
  freeThrow: number;
  postMoves: number;
  finishing: number;
  // Playmaking
  ballHandling: number;
  passing: number;
  courtVision: number;
  // Defense
  perimeterD: number;
  postD: number;
  steal: number;
  block: number;
  helpD: number;
  // Rebounding
  offReb: number;
  defReb: number;
  // Physical
  speed: number;
  strength: number;
  vertical: number;
  stamina: number;
  durability: number;
  // Mental
  iq: number;
  clutch: number;
  consistency: number;
}

export interface Personality {
  workEthic: number; // 1-20
  coachability: number;
  ego: number;
  loyalty: number;
  competitiveness: number;
  maturity: number;
  leadership: number;
  temperament: number; // high = calm
}

/** What a player cares about, weights 1-10. Drives recruiting, portal and morale later. */
export interface Motivations {
  playingTime: number;
  winning: number;
  money: number;
  closeToHome: number;
  development: number;
  academics: number;
  prestige: number;
  coachRelationship: number;
  exposure: number;
}

export type PlayerTrait =
  | 'shooter' | 'slasher' | 'floor-general' | 'lockdown' | 'rim-protector' | 'glass-cleaner'
  | 'stretch-big' | 'post-scorer' | 'microwave' | 'iron-man' | 'injury-prone' | 'late-bloomer'
  | 'early-peak' | 'gym-rat' | 'hot-head' | 'leader' | 'quiet' | 'showman' | 'clutch-gene' | 'streaky';

export interface Player {
  id: string;
  firstName: string;
  lastName: string;
  hometown: { city: string; state: string; country: string };
  highSchoolId: string;
  /** 'hs' = currently a high school recruit; 'college' = on a roster. */
  status: 'hs' | 'college';
  teamId: string | null;
  classYear: ClassYear;
  /** High school graduating year for recruits; college players keep theirs. */
  gradYear: number;
  redshirted: boolean;
  transferredFrom: string[];
  walkOn: boolean;
  scholarship: boolean;
  position: Position;
  heightIn: number;
  weightLb: number;
  wingspanIn: number;
  age: number;
  ratings: PlayerRatings;
  /** Hidden ceiling, 1-99, on the same scale as overall. */
  potential: number;
  traits: PlayerTrait[];
  personality: Personality;
  motivations: Motivations;
  face: FaceParams;
  /** Recruiting-service stars (0 = unrated). Public, but only an outside opinion of the hidden truth. */
  stars: number;
  academicRisk: number; // 1-20 high = risky
  jersey: number;
  /** Current injury, if any (set by the sim, healed day by day in the season loop). */
  injury?: { description: string; days: number };
}

export interface CoachSkills {
  // 1-20, hidden
  offense: number;
  defense: number;
  inGame: number;
  recruiting: number;
  development: number;
  motivation: number;
  discipline: number;
  media: number;
  scouting: number;
  ethics: number;
  networking: number;
  adaptability: number;
}

export type StaffRole = 'HC' | 'ASSOC' | 'AC' | 'DBO' | 'GM' | 'ANALYST' | 'SC';
export type StaffSpecialty =
  | 'recruiting' | 'big-men' | 'guards' | 'shooting' | 'defense' | 'offense' | 'analytics'
  | 'strength' | 'player-development' | 'scouting' | 'nil' | 'none';

export interface Coach {
  id: string;
  firstName: string;
  lastName: string;
  real: boolean;
  birthYear: number;
  almaMater: string;
  hometown: { city: string; state: string };
  role: StaffRole;
  specialty: StaffSpecialty;
  teamId: string | null;
  skills: CoachSkills;
  /** Hidden reputation with peers and media, 0-100. */
  reputation: number;
  style: { tempo: number; offense: string; defense: string };
  careerWins: number;
  careerLosses: number;
  yearsAtSchool: number;
  salary: number;
  contractYears: number;
  face: FaceParams;
}

export type AdminRole = 'AD' | 'PRESIDENT' | 'BOOSTER';
export interface AdminPerson {
  id: string;
  firstName: string;
  lastName: string;
  role: AdminRole;
  teamId: string;
  age: number;
  personality: { patience: number; ambition: number; ego: number; integrity: number; meddling: number };
  /** Booster only: how much money they can bring, in dollars per year. */
  wealth?: number;
  /** What they prioritize: 'winning', 'academics', 'finances', 'image', 'football'. */
  priority: string;
  face: FaceParams;
}

export type MediaRole = 'beat-writer' | 'national-columnist' | 'tv-analyst' | 'recruiting-writer' | 'bracketologist' | 'podcaster' | 'radio-host';
export interface MediaOutlet {
  id: string;
  name: string;
  kind: 'national' | 'regional' | 'local' | 'recruiting' | 'tv' | 'digital';
  reach: number; // 1-10
  region?: string;
}
export interface MediaFigure {
  id: string;
  firstName: string;
  lastName: string;
  role: MediaRole;
  outletId: string;
  /** Teams covered (beat writers) or empty for national. */
  beatTeamIds: string[];
  credibility: number; // 1-20
  bias: number; // -10 (harsh) to +10 (homer)
  style: 'measured' | 'hot-take' | 'analytical' | 'old-school' | 'insider';
  age: number;
  face: FaceParams;
}

export interface HighSchool {
  id: string;
  name: string;
  city: string;
  state: string;
  country: string;
  kind: 'public' | 'private' | 'prep' | 'academy';
  strength: number; // 1-20
  reputation: number; // 1-20
  aauProgramId: string | null;
}

export interface AauProgram {
  id: string;
  name: string;
  state: string;
  circuit: 'shoe-elite' | 'shoe-mid' | 'independent';
  strength: number; // 1-20
}

/** A team in the world: real school data plus hidden, changing program state. */
export interface Team {
  id: string; // same as school id
  schoolId: string;
  conferenceId: string;
  level: Level;
  /** Hidden current prestige 0-100 (moves over time). */
  prestige: number;
  /** Hidden fan mood 0-100. */
  fanMood: number;
  headCoachId: string;
  staffIds: string[];
  playerIds: string[];
  adId: string;
  presidentId: string;
  boosterIds: string[];
  scholarshipLimit: number;
  rosterLimit: number;
}

export interface GameDate {
  year: number;
  month: number; // 1-12
  day: number;
  hour: number; // 0-23
}

export interface World {
  version: number;
  seed: string;
  createdAt: string;
  /** Season label year: 2026 means the 2026-27 season. */
  season: number;
  date: GameDate;
  conferences: Record<string, ConferenceData>;
  schools: Record<string, SchoolData>;
  teams: Record<string, Team>;
  players: Record<string, Player>;
  coaches: Record<string, Coach>;
  admins: Record<string, AdminPerson>;
  mediaOutlets: Record<string, MediaOutlet>;
  media: Record<string, MediaFigure>;
  highSchools: Record<string, HighSchool>;
  aau: Record<string, AauProgram>;
  /** The human coach, once created (Phase 6). */
  userCoachId: string | null;
}
