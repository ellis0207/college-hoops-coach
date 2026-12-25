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
  /** Stuck overseas until this day, which nobody in the program knows (7.19). */
  visa?: { until: string; pushed?: string };
  /** A transfer whose credits came up short, and where his waiver stands (8.14). */
  waiver?: { why: string; status: 'open' | 'filed' | 'denied'; ruling?: string };
  /** Sitting out this season to save a year (levels that still have redshirts). */
  redshirting?: 'planned' | 'medical';
  /** Set when he enrolled under a rule that shortens a career. */
  maxSeasons?: number;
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
  terms?: { years: number; buyout: number; clawback: boolean; exit?: number; bonuses?: ContractBonus[]; source: 'share' | 'collective' };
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

export type BonusKind = 'starts' | 'points' | 'league' | 'tourney' | 'grades';
export interface ContractBonus { kind: BonusKind; amount: number }

export interface Contract {
  teamId: string;
  /** Dollars per year. */
  amount: number;
  /** Seasons left, counting the current one. */
  years: number;
  /** Owed if he leaves early. */
  buyout: number;
  clawback?: boolean;
  /** Held out of his last check if he enters the portal, even in the final year. The buyout is separate. */
  exit?: number;
  /** Paid after the season for what he or the team did. */
  bonuses?: ContractBonus[];
  /** Bonus money earned this season, once it is settled. */
  paid?: number;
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
  /** Seasons in a row under the academic line. */
  aprMisses?: number;
  /** What the compliance office has asked you to be careful about. */
  flags?: { day: string; text: string }[];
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

export type StaffRole = 'HC' | 'ASSOC' | 'AC' | 'DBO' | 'GM' | 'ANALYST' | 'SC' | 'VIDEO' | 'TRAINER' | 'ACADEMIC' | 'GA';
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
  /** Hidden 0-100 pressure on a head coach's job, carried from year to year (12.02). */
  seat?: number;
  /** Running a program until the school hires someone. */
  interim?: boolean;
  /** Where he has been since this world began. */
  stops?: CoachStop[];
  honors?: CoachHonors;
  /** The head coach he learned under (10.11). */
  mentorId?: string;
  /** Season he was last on a staff, for coaches between jobs. */
  lastSeason?: number;
  retired?: boolean;
  /** Team he played for, when he is a former player (10.13). */
  playedFor?: string;
}

export interface CoachStop { teamId: string; role: StaffRole; from: number; to?: number; w?: number; l?: number; left?: 'fired' | 'left' | 'retired' }
export interface CoachHonors { tourneys: number; finalFours: number; titles: number; conf: number; coy?: number }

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
  /** Hidden facility quality, 0-10 each, once it differs from what the program's standing implies (11.06). */
  facilities?: Partial<Record<FacilityKey, number>>;
  /** Budgets, tickets and building projects for the team you run (Part 11). */
  dept?: DeptState;
  /** Day a coaching change opened the door for players and commits (7.16, 8.08). */
  coachLeft?: string;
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
  /** The human coach, once created. */
  userCoachId: string | null;
  /** The current season: schedule, results, stats, polls, tournaments (Phase 3). */
  seasonState?: SeasonState;
  /** One line per finished season. */
  history?: SeasonHistory[];
  roster?: RosterWorld;
  career?: CareerWorld;
  /** Headlines, social posts, reporters, reputations, rivalries and awards (Phase 7). */
  press?: MediaWorld;
  /** Realignment, rule changes, NCAA cases and programs coming and going (Phase 7). */
  life?: LeagueLife;
  /** Difficulty and realism sliders, by step. Missing means realistic (Phase 8). */
  options?: WorldOptionsState;
  /** Career achievements and the challenge this world was started for (Phase 8). */
  feats?: Feats;
  /** A practice world: which lesson it was built for. Never saved (Phase 8). */
  tutorial?: string;
}

export interface WorldOptionsState { sliders: Partial<Record<import('./options').SliderId, number>> }

export interface Feats {
  /** Achievement id to the day it was earned. */
  earned: Record<string, string>;
  challenge?: { id: string; teamId: string; started: number; status: 'open' | 'won' | 'lost'; ended?: string; text?: string };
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
  kind: 'news' | 'result' | 'poll' | 'injury' | 'event' | 'tournament' | 'recruiting' | 'portal' | 'locker' | 'money' | 'draft' | 'career' | 'job' | 'staff';
  teamId?: string;
  read: boolean;
}

export interface SeasonChart {
  /** Player ids joined by '|': seconds, points for, points against, trips on offense, trips on defense, games. */
  lineups: Record<string, number[]>;
  /** Makes and attempts by spot on the floor, two numbers per zone. */
  shots: Record<string, number[]>;
  /** The same for what opponents took. */
  against: number[];
}

export interface SeasonState {
  year: number;
  games: SchedGame[];
  tourneys: Record<string, Tourney>;
  playerStats: Record<string, StatLine>;
  /** Season totals for and against, for the four factors (15.06). Order in season/analytics.ts. */
  teamTotals?: Record<string, number[]>;
  /** Fives and shot spots for teams whose play-by-play was kept: your team, in practice (15.06). */
  charts?: Record<string, SeasonChart>;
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

// ---------------- the coaching career (Phase 6) ----------------

export type FacilityKey = 'arena' | 'practice' | 'locker' | 'training' | 'film' | 'housing';
export type OpsKey = 'travel' | 'recruiting' | 'nutrition' | 'analytics' | 'equipment';

export interface Project {
  key: FacilityKey;
  cost: number;
  pledged: number;
  /** Donor money needed before the school breaks ground. */
  need: number;
  approved: string;
  started?: string;
  done?: string;
}

export interface DeptState {
  /** Operating money the athletic director gave you this year. */
  ops: number;
  /** 0 bare bones, 1 normal, 2 first class. */
  spend: Record<OpsKey, 0 | 1 | 2>;
  staffPool: number;
  ticket: number;
  project?: Project;
  gate: { games: number; fans: number; seats: number; money: number; last: { gameId: number; fans: number }[] };
  /** How seriously the compliance office is staffed (11.14). Missing means normal. */
  compliance?: 0 | 1 | 2;
  /** Day of the last request, by kind. */
  asked: Record<string, string>;
  donations: number;
}

/** A head coaching vacancy anywhere (12.05). */
export interface JobOpening {
  teamId: string;
  opened: string;
  fill: string;
  why: 'fired' | 'retired' | 'left';
  prevId: string;
  /** Names the writers are throwing around. */
  board: string[];
}

export interface CoachMove {
  season: number;
  day: string;
  coachId: string;
  name: string;
  kind: 'fired' | 'retired' | 'hired' | 'interim';
  teamId: string;
  fromId?: string;
}

export interface HcContract {
  salary: number;
  years: number;
  /** What you owe your school if you leave early. */
  buyout: number;
  /** Share of the remaining salary the school owes if it fires you, 0-1. */
  guarantee: number;
  staffPool: number;
  /** Extra player money the school or its donors commit each year. */
  nil: number;
  facility?: FacilityKey;
  bonus: { tourney: number; finalFour: number; title: number; conf: number };
}

export type BackgroundId = 'star-player' | 'career-assistant' | 'hs-legend' | 'nba-assistant' | 'analytics';
export type RecruitingApproach = 'balanced' | 'stars' | 'fits' | 'local' | 'portal';
export type CultureApproach = 'balanced' | 'players-first' | 'discipline' | 'family' | 'pros';
export type EmphasisApproach = 'balanced' | 'defense' | 'offense' | 'development' | 'win-now';
export interface Philosophy { recruiting: RecruitingApproach; culture: CultureApproach; emphasis: EmphasisApproach }

export interface CareerPromise {
  by: 'school' | 'you';
  kind: string;
  text: string;
  made: string;
  /** Season it comes due. */
  season: number;
  teamId: string;
  amount?: number;
  status: 'open' | 'kept' | 'broken';
}

export interface CareerSeason {
  season: number;
  teamId: string;
  w: number; l: number; cw: number; cl: number;
  place: number;
  ap?: number;
  post: string;
  /** 0 none, 1 made it, then one per win; 7 is the title in Division I. */
  run: number;
  ncaa: boolean;
  title: boolean;
  confTitle: boolean;
  confTourney: boolean;
  goal: string;
  met: 'beat' | 'met' | 'missed' | 'none';
  salary: number;
  topRecruits: number;
  drafted: number;
  partial?: boolean;
  /** Erased by the NCAA: what the season was before it was vacated. */
  vacated?: string;
}

export interface CareerGoal {
  season: number;
  /** Rung on the expectations ladder, hidden. */
  rung: number;
  text: string;
  side: 'grades' | 'image' | 'gate' | 'budget' | 'none';
  met?: boolean;
}

export interface AgentDeal { id: number; since: string }

export interface JobTalk {
  id: number;
  teamId: string;
  stage: 'interview' | 'waiting' | 'offer';
  /** Day it lapses if you do nothing, or the day you hear back. */
  until: string;
  /** Hidden: how the interview went, and how much they wanted you going in. */
  score: number;
  step: number;
  asked: number[];
  promises: { kind: string; text: string; season: number }[];
  offer?: HcContract;
  /** Hidden goodwill left in the negotiation. */
  room?: number;
}

/** A conversation waiting for you: the AD, a booster, an assistant, a reporter, another school. */
export interface PendingScene { id: number; kind: string; personId?: string; day: string; title: string; data?: Record<string, string | number> }

export interface CareerVerdict {
  day: string;
  why: 'retired' | 'forced' | 'unemployed';
  hallOfFame: boolean;
  votes: number;
  voters: number;
  score: number;
  parts: { label: string; detail: string; points: number }[];
  quotes: { name: string; outlet: string; text: string }[];
}

export interface UserCareer {
  coachId: string;
  background: BackgroundId;
  almaMaterId: string;
  traits: string[];
  philosophy: Philosophy;
  status: 'employed' | 'unemployed' | 'retired';
  started: number;
  /** Season you took the job you have now. */
  hired: number;
  contract?: HcContract;
  agent?: AgentDeal;
  /** All hidden, 0-100. */
  security: number;
  ad: number;
  president: number;
  loyalty: number;
  boosters: Record<string, number>;
  staff: Record<string, number>;
  /** Hidden skills beyond the ones every coach has (3.05). */
  extra: { clutch: number; bigs: number; guards: number; adRelations: number; fundraising: number };
  /** What you have been doing this year, which shapes how you grow (3.06). */
  worked: Record<string, number>;
  goal?: CareerGoal;
  promises: CareerPromise[];
  earnings: number;
  seasons: CareerSeason[];
  timeline: { day: string; text: string; big?: boolean }[];
  milestones: string[];
  recruits: { five: number; four: number; classes: number };
  /** Pro players you sent on: player ids already counted. */
  tree: { coachId: string; day: string }[];
  scenes: PendingScene[];
  jobs: JobTalk[];
  /** Schools that said no this spring, or that you turned down. */
  closed: Record<string, string>;
  /** Schools you or your agent called, by day. */
  called: Record<string, string>;
  nextId: number;
  /** Between jobs (12.17). */
  out?: { since: string; work: 'none' | 'tv' | 'clinics' | 'consultant'; carousels: number };
  /** Record when the season started, to split it if you change jobs. */
  base: { w: number; l: number };
  ballot?: string[];
  delegate: { film: boolean; grades: boolean };
  staffChemistry: number;
  gaHopefuls: { name: string; first: string; last: string; iq: number; lead: number; home: { city: string; state: string }; face: FaceParams; age: number }[];
  philosophyChanged?: number;
  /** Open staff searches: who applied, by role. */
  search: Partial<Record<StaffRole, { day: string; ids: string[] }>>;
  interviewed: Record<string, string>;
  /** Money still owed to staff you let go, against this year's pool. */
  deadMoney: number;
  firsts: Record<string, string>;
  verdict?: CareerVerdict;
}

export interface CareerWorld {
  openings: JobOpening[];
  /** Firings and retirements already decided, waiting for the right day. */
  due: { teamId: string; day: string; why: 'fired' | 'retired' }[];
  moves: CoachMove[];
  user?: UserCareer;
}

// ---------------- media (Phase 7, Part 13) ----------------

export type NewsScope = 'national' | 'conference' | 'local';
export type NewsTopic = 'game' | 'rumor' | 'injury' | 'hire' | 'recruiting' | 'rankings' | 'bubble' | 'award' | 'hall' | 'rivalry' | 'controversy' | 'ncaa' | 'league' | 'opinion' | 'story' | 'quote';

export interface NewsItem {
  id: number;
  day: string;
  scope: NewsScope;
  topic: NewsTopic;
  title: string;
  body: string;
  byId?: string;
  teamIds: string[];
  confId?: string;
  /** About you. */
  you?: boolean;
  big?: boolean;
}

export type PosterKind = 'fan' | 'player' | 'recruit' | 'media' | 'coach' | 'school' | 'you';
export interface SocialPost {
  id: number;
  day: string;
  by: PosterKind;
  name: string;
  handle: string;
  /** Player, coach or reporter behind the account. */
  personId?: string;
  teamId?: string;
  text: string;
  likes: number;
  replies?: { name: string; text: string }[];
}

export interface BoardThread { id: number; day: string; teamId: string; title: string; posts: { name: string; text: string }[] }

export interface AwardWinner { id: string; kind: 'player' | 'coach'; name: string; teamId: string; note?: string }
export interface AwardRow { season: number; day: string; level: Level; award: string; scope: 'national' | string; winners: AwardWinner[] }

export interface PowerRanking { day: string; byId: string; rows: { teamId: string; prev: number | null; note: string }[] }
export interface PreseasonPicks { season: number; conf: Record<string, string[]>; allAmericans: AwardWinner[] }

/** How two programs feel about each other (13.15). `heat` is hidden. */
export interface RivalryFile { a: string; b: string; heat: number; notes: { day: string; text: string }[]; name?: string }
/** How another head coach feels about you, -100 to 100, hidden (13.16). */
export interface CoachBond { v: number; notes: { day: string; text: string }[]; called?: string }

/** Hidden 0-100 standing with each group (13.13). Your national name, players and AD live elsewhere. */
export interface Reputations { recruits: number; coaches: number; ads: number; media: number; fans: number; rivals: number }

export type PresserKind = 'pregame' | 'postgame' | 'signing' | 'hired' | 'fired' | 'media-day' | 'selection' | 'season-end' | 'sanction' | 'radio' | 'podcast' | 'one-on-one' | 'sideline';
export interface PresserQuestion { q: string; byId?: string; vars: Record<string, string> }
export interface PresserState {
  id: number;
  kind: PresserKind;
  day: string;
  /** Last day you can still show up. */
  until: string;
  title: string;
  place: string;
  gameId?: number;
  oppId?: string;
  qs: PresserQuestion[];
  step: number;
  said: { q: string; a: string; reply: string }[];
}

export type StoryKind = 'redemption' | 'homecoming' | 'enemy-lines' | 'underdog' | 'hot-seat' | 'old-boss' | 'farewell' | 'builder';
export interface Storyline { id: number; kind: StoryKind; season: number; started: string; stage: number; branch?: string; teamId: string; otherId?: string; done?: 'good' | 'bad' }

export interface MediaWorld {
  nextId: number;
  news: NewsItem[];
  social: SocialPost[];
  boards: BoardThread[];
  /** Template lines used lately, so they don't repeat (13.22). */
  used: Record<string, number[]>;
  awards: AwardRow[];
  power: PowerRanking[];
  preseason?: PreseasonPicks;
  bubble?: { day: string; byId?: string; in: string[]; out: string[] };
  hall: { season: number; names: { name: string; note: string; you?: boolean }[] }[];
  /** Best single games of the week, for player of the week. */
  week: { id: string; teamId: string; v: number; line: string }[];
  rivals: Record<string, RivalryFile>;
  bonds: Record<string, CoachBond>;
  /** Hidden 0-100: how each reporter feels about you. */
  reporters: Record<string, number>;
  rep: Reputations;
  pressers: PresserState[];
  /** Which press conferences you do yourself. */
  mode: 'all' | 'big' | 'staff';
  posts: { day: string; kind: string }[];
  stories: Storyline[];
  /** Things you said that the next result will judge. */
  bets: { kind: 'guarantee' | 'callout'; day: string; oppId?: string; text: string }[];
  /** Trouble that is still in the news (13.17). */
  storm?: { text: string; until: string; kind: string };
}

// ---------------- the changing sport (Phase 7: 1.19-1.21, 8.22, 11.14-11.17, 12.18) ----------------

export interface ConfMove {
  id: number;
  teamId: string;
  from: string;
  to: string;
  /** Day the talk started, and the day it becomes official or dies. */
  rumored: string;
  official: string;
  /** First season in the new league. */
  season: number;
  status: 'rumor' | 'announced' | 'done' | 'dead';
  why: string;
}

export interface Rulebook {
  shotClock: number;
  /** A late timeout moves the ball to the frontcourt. Men's teams cannot do this today. */
  advance?: boolean;
  capMult: number;
  clearinghouse: 'on' | 'strict' | 'off';
  /** Seasons a Division I player gets if he enrolls now. */
  seasons: number;
  rosterD1: number;
  /** States whose laws let schools and donors do more, 1 is no difference. */
  states: Record<string, number>;
  /** A national law that overrides state rules. */
  federal: boolean;
}

export interface RuleChange {
  id: number;
  rule: string;
  title: string;
  text: string;
  data?: Record<string, string>;
  proposed: string;
  vote: string;
  /** First season it applies. */
  season: number;
  status: 'proposed' | 'passed' | 'failed' | 'active' | 'replaced';
}

export interface NcaaPenalties { ban: number; cuts: number; cutYears: number; limitDays: number; showCause: number; vacate: boolean; fine: number; probation: number }
export interface NcaaCase {
  id: number;
  teamId: string;
  coachId: string;
  kind: 'recruiting' | 'academic';
  /** Hidden 0-100. */
  severity: number;
  opened: string;
  stage: 'notice' | 'hearing' | 'ruling' | 'closed';
  next: string;
  charges: string[];
  stance?: 'cooperate' | 'self' | 'fight' | 'blame';
  selfBan?: number;
  yours: boolean;
  /** Season being looked at, for wins that could come off the books. */
  season: number;
  ruling?: { day: string; text: string; penalties: NcaaPenalties };
}

export interface LeagueLife {
  nextId: number;
  rules: Rulebook;
  changes: RuleChange[];
  moves: ConfMove[];
  programs: { day: string; season: number; kind: 'up' | 'new' | 'closed'; teamId: string; name: string; text: string; done: boolean; to?: string }[];
  cases: NcaaCase[];
  /** Seasons each team is kept out of the postseason, and why. */
  bans: Record<string, { season: number; why: 'ncaa' | 'grades' | 'transition' }[]>;
  /** Coaches under a show-cause order, through this season. */
  showCause: Record<string, number>;
  /** Scholarships taken away, through a season. */
  cuts: Record<string, { n: number; until: number }>;
  probation: Record<string, number>;
  lastWave: number;
}
