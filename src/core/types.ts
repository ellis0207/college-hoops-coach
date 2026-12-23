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
  status: 'hs' | 'college' | 'former';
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
  // ---- Roster building (Phase 5). Optional so most of the 37,000 players stay small in a save. ----
  /** Recruiting file: high school seniors and juniors, JUCO sophomores and portal players. */
  recruit?: RecruitFile;
  contract?: Contract;
  /** Signed for next season; becomes `contract` on July 1. */
  nextContract?: Contract;
  /** Hidden 0-100, kept only for the team you run. Others are worked out when needed. */
  morale?: number;
  focus?: DevFocus;
  /** Games left to sit out, and why. */
  suspension?: { games: number; reason: string };
  /** Academically ineligible until this day. */
  ineligibleUntil?: string;
  gpa?: number;
  /** Sitting out this season to save a year (levels that still have redshirts). */
  redshirting?: 'planned' | 'medical';
  /** For players who could come back for another year: decided after the season. */
  returning?: boolean;
  draft?: { declared?: string; withdrew?: boolean; staying?: boolean };
  /** NBA talk: your advice nudges the decision (-1 come back .. 1 go). */
  draftAdvice?: number;
}

export type DevFocus =
  | 'balanced' | 'shooting' | 'finishing' | 'post' | 'playmaking' | 'perimeter-defense' | 'interior-defense' | 'rebounding' | 'strength' | 'athleticism' | 'basketball-iq';

/** One school recruiting one player. */
export interface Suitor {
  /** Hidden 0-100: how much work the school has put in and how it has landed. */
  i: number;
  offer?: 'soft' | 'firm' | 'walk-on';
  /** Yearly pay on the table, in dollars. */
  pay?: number;
  /** Contract details you attached to the offer. AI schools leave this empty. */
  terms?: { years: number; buyout: number; clawback: boolean; source: 'share' | 'collective' };
  visited?: boolean;
  /** Cut from the player's list. */
  out?: boolean;
}

export interface RecruitFile {
  kind: 'hs' | 'juco' | 'portal';
  suitors: Record<string, Suitor>;
  /** Hidden: the caliber of program this player expects to land at. */
  expects: number;
  /** Hidden: the day he plans to decide. */
  decide: string;
  /** 0 open, 1 top ten, 2 top five, 3 finalists. */
  trim: 0 | 1 | 2 | 3;
  tries?: number;
  to?: string;
  committedOn?: string;
  signed?: boolean;
  /** Portal: the day he entered. */
  entered?: string;
  /** Portal: he pulled his name out and went back. */
  withdrew?: boolean;
  /** Schools he has already backed out on. */
  flipped?: string[];
}

export interface Contract {
  teamId: string;
  /** Dollars per year. */
  amount: number;
  /** Seasons left, counting the current one. */
  years: number;
  /** Owed if he leaves early. */
  buyout: number;
  clawback?: boolean;
  source: 'share' | 'collective';
  /** Outside deals wait on the clearinghouse. */
  review?: { until: string };
  rejected?: boolean;
}

export type PromiseKind = 'start' | 'minutes' | 'raise' | 'nba-support' | 'position' | 'stay-put';
export interface PlayerPromise {
  playerId: string;
  kind: PromiseKind;
  made: string;
  /** Season it is judged in. */
  season: number;
  status: 'open' | 'kept' | 'broken';
  warned?: boolean;
}

export interface BoardEntry { id: string; priority: 1 | 2 | 3; note: string; staffId?: string }

export interface PlannedVisit { id: string; day: string; kind: 'official' | 'unofficial'; gameId?: number; done?: boolean }

/** Something that needs your answer: an off-court event, a contract dispute, a player at your door. */
export interface PendingTalk { id: number; topic: string; playerId: string; day: string; data?: Record<string, string | number> }

/** Everything about running a program that belongs to the team you control (Phase 5). */
export interface ProgramState {
  board: BoardEntry[];
  /** Jobs your staff does for you. */
  delegate: { recruiting: boolean; contracts: boolean; locker: boolean };
  hours: { week: string; used: number; counts: Record<string, number> };
  /** Hidden 0-100 relationship with recruits and players. */
  rel: Record<string, number>;
  /** Hidden 0-1: how well your staff knows a player. */
  scout: Record<string, number>;
  visits: PlannedVisit[];
  /** Hidden 0-100 standing with states, countries, high schools and travel programs. */
  pipelines: Record<string, number>;
  /** Assistants' home regions, by staff id. */
  regions: Record<string, string>;
  promises: PlayerPromise[];
  /** Hidden 0-100: how much rule-breaking there is to find. */
  heat: number;
  /** Hidden 0-100: whether players and recruits believe you. */
  trust: number;
  sanction?: { until: string; text: string };
  money: { year: number; share: number; collective: number; asked: Record<string, string>; fined?: number };
  captains: string[];
  /** Hidden 0-100. */
  chemistry: number;
  tutoring: 0 | 1 | 2;
  /** Dialogue lines used lately, so they don't repeat. */
  seen: Record<string, number>;
  talks: Record<string, string>;
  pending: PendingTalk[];
  nextTalkId: number;
  /** Rolling academic progress, 0-1 (hidden; shown in words). */
  apr: number;
  preseasonWalkOns?: number;
}

export interface PortalMove { id: string; name: string; position: Position; from: string; to?: string; day: string; value: number; stars: number }
export interface DraftPick { pick: number; nbaTeam: string; playerId: string; name: string; position: Position; from: string; college?: string; classYear?: string }
export interface ProSeason { year: number; league: string; team: string; gp: number; ppg: number; rpg: number; apg: number; note?: string }
export interface ProCareer {
  id: string; name: string; position: Position; collegeId?: string; left: number; pick?: number;
  /** Hidden talent used to play out his career. */
  level: number; peak: number; age: number;
  status: 'nba' | 'g-league' | 'overseas' | 'retired';
  /** You coached him. */
  yours?: boolean;
  seasons: ProSeason[];
}

/** World-wide roster building records (Phase 5). */
export interface RosterWorld {
  portal: { open: boolean; moves: PortalMove[] };
  drafts: Record<number, DraftPick[]>;
  pros: Record<string, ProCareer>;
  /** Signed classes by season, for your program's page. */
  graduates: { season: number; names: string[] }[];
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
  /** Strategy you set (Part 6). AI teams leave this empty and play their coach's style. */
  strategy?: TeamStrategy;
  /** Recruiting, money and locker room for the team you run (Phase 5). */
  program?: ProgramState;
}

/** Per-game plan (6.09, 6.10). Anything left out falls back to the team strategy. */
export interface Gameplan {
  offense?: string;
  defense?: string;
  tempo?: number;
  /** Opposing player your defense takes away. */
  deny?: string;
  /** Opposing player you sag off and dare to shoot. */
  leaveOpen?: string;
  /** Your player the offense runs through tonight. */
  focus?: string;
  /** Opposing player id to your defender's player id. */
  matchups?: Record<string, string>;
}

export type PracticeBlockKind = 'skills' | 'install' | 'conditioning' | 'scrimmage' | 'film' | 'shooting' | 'rest';
export interface PracticePlan {
  template: string;
  /** Minutes per block in a normal practice day. */
  blocks: { kind: PracticeBlockKind; minutes: number }[];
  /** 1 light, 2 normal, 3 hard. */
  intensity: 1 | 2 | 3;
  /** Let the staff pick plans and run practice. */
  delegate: boolean;
}

export interface TeamStrategy {
  offense: string;
  defense: string;
  /** 1 (crawl) to 20 (all-out pace). */
  tempo: number;
  /** Player ids in depth-chart order; the first five start. */
  depth: string[];
  /** How many players get regular minutes. */
  rotation: number;
  /** Up to three scoring options, in order. */
  options: string[];
  /** Who takes the last shot. */
  lastShot?: string;
  /** Hidden 0..1 knowledge of each system. */
  familiarity: Record<string, number>;
  practice: PracticePlan;
  /** Gameplans by game id. */
  plans: Record<number, Gameplan>;
  /** Hours of film study by game id (6.11). */
  film: Record<number, number>;
  presets: { name: string; kind: 'gameplan' | 'practice'; gameplan?: Gameplan; practice?: PracticePlan }[];
  /** Last practice report, in words. */
  practiceNotes?: string[];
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
  /** The current season: schedule, results, stats, polls, tournaments (Phase 3). */
  seasonState?: SeasonState;
  /** One line per finished season. */
  history?: SeasonHistory[];
  roster?: RosterWorld;
}

export type GameKind = 'conf' | 'nonconf' | 'mte' | 'conf-tourney' | 'ncaa' | 'nit' | 'cbi' | 'level-champ' | 'exhibition';

export interface SchedGame {
  id: number;
  day: string; // 'YYYY-MM-DD'
  hour: number;
  homeId: string;
  awayId: string;
  neutral: boolean;
  site?: string;
  kind: GameKind;
  tv?: string;
  tourneyId?: string;
  round?: number;
  /** Final score, once played. */
  result?: { hs: number; as: number; ot: number; poss: number };
}

/** Compact season line: [gp, gs, sec, pts, fgm, fga, tpm, tpa, ftm, fta, oreb, dreb, ast, stl, blk, tov, pf]. */
export type StatLine = number[];

export interface PollEntry { teamId: string; points: number; firstPlace: number; prev: number | null }
export interface Poll { day: string; week: number; entries: PollEntry[]; others: { teamId: string; points: number }[] }

export interface TourneySlot { teamId: string | null; seed: number; fromGame?: number; loserOf?: boolean }

export interface Tourney {
  id: string;
  name: string;
  kind: GameKind;
  level: Level;
  conferenceId?: string;
  /** Games by round; ids into the season's games list. Later rounds fill in as winners advance. */
  rounds: number[][];
  roundDays: string[];
  roundNames: string[];
  site?: string;
  campus: boolean;
  /** For brackets with regions (NCAA). */
  regions?: string[];
  seeds: { teamId: string; seed: number; region?: string }[];
  championId?: string;
  format: 'single' | 'mte8' | 'mte4';
  /** Where each game's winner (or loser) goes next. */
  links: Record<number, { to: number; side: 'h' | 'a'; loser?: boolean }[]>;
  /** For MTEs: final placing per team, 1 = winner. */
  places?: Record<string, number>;
}

export interface InboxItem {
  id: number;
  day: string;
  hour: number;
  title: string;
  body: string;
  kind: 'news' | 'result' | 'poll' | 'injury' | 'event' | 'tournament' | 'recruiting' | 'portal' | 'locker' | 'money' | 'draft';
  teamId?: string;
  read: boolean;
}

export interface SeasonState {
  year: number;
  games: SchedGame[];
  tourneys: Record<string, Tourney>;
  playerStats: Record<string, StatLine>;
  ap: Poll[];
  coaches: Poll[];
  /** NET-style power rating per D-I team (points per 100 possessions above average) and its rank. */
  net: Record<string, number>;
  netRank: Record<string, number>;
  bracketology: { day: string; author: string; field: { teamId: string; seed: number }[] } | null;
  inbox: InboxItem[];
  followTeamId: string | null;
  /** Box scores kept for followed-team, tournament and recent games. */
  boxScores: Record<number, import('../sim/types').GameResult>;
  rivalries: { a: string; b: string; yearsLeft: number }[];
  nextInboxId: number;
  phase: 'preseason' | 'regular' | 'postseason' | 'offseason';
  /** Conference champions: regular season and tournament. */
  confChamps: Record<string, { regular: string[]; tourney?: string }>;
  nextGameId: number;
}

export interface SeasonHistory {
  season: number;
  champion?: string;
  runnerUp?: string;
  finalFour?: string[];
  nit?: string;
  cbi?: string;
  levelChamps: Record<string, string>;
  apNo1?: string;
  confChamps: Record<string, { regular: string[]; tourney?: string }>;
}
