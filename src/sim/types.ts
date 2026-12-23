/**
 * Game simulation types (Part 4). Box scores and play-by-play are public facts, so the UI may
 * show them as numbers. The hidden ratings that produce them never leave the sim.
 */

export interface PlayerLine {
  playerId: string;
  name: string;
  jersey: number;
  position: string;
  starter: boolean;
  seconds: number;
  pts: number;
  fgm: number;
  fga: number;
  tpm: number;
  tpa: number;
  ftm: number;
  fta: number;
  oreb: number;
  dreb: number;
  ast: number;
  stl: number;
  blk: number;
  tov: number;
  pf: number;
  plusMinus: number;
  fouledOut: boolean;
  injured: boolean;
}

export interface TeamBox {
  teamId: string;
  score: number;
  /** Points by period: two halves, then overtimes. */
  periods: number[];
  players: PlayerLine[];
  possessions: number;
  timeoutsLeft: number;
  /** Largest lead held. */
  bigLead: number;
  /** Every five that played together, kept when the play-by-play is (15.06). */
  lineups?: LineupLine[];
}

/** What happened while one group of five was on the floor. */
export interface LineupLine {
  ids: string[];
  sec: number;
  /** Points for and against, and trips on offense and defense. */
  pf: number;
  pa: number;
  poss: number;
  dposs: number;
}

export type PlayKind =
  | 'tip' | 'made' | 'miss' | 'ft-made' | 'ft-miss' | 'oreb' | 'dreb' | 'turnover' | 'steal' | 'block'
  | 'foul' | 'sub' | 'timeout' | 'media-timeout' | 'period-end' | 'injury' | 'foul-out' | 'game-end';

export interface PlayEvent {
  period: number;
  /** Seconds left in the period. */
  clock: number;
  teamId: string | null;
  kind: PlayKind;
  text: string;
  home: number;
  away: number;
  /** For the court view: the player who did it, the other player involved, and the kind of shot. */
  who?: string;
  other?: string;
  shot?: 'rim' | 'post' | 'mid' | 'three' | 'ft';
}

export interface InjuryReport {
  playerId: string;
  teamId: string;
  description: string;
  /** Days the player is expected to miss. */
  days: number;
}

export interface GameResult {
  homeId: string;
  awayId: string;
  neutral: boolean;
  home: TeamBox;
  away: TeamBox;
  overtimes: number;
  winnerId: string;
  plays: PlayEvent[];
  injuries: InjuryReport[];
  /** Name of the officiating crew chief (generated). */
  crewChief: string;
  /** Technical fouls you picked up while coaching this one, and whether you saw the end of it. */
  techs?: number;
  ejected?: boolean;
}

export interface SimOptions {
  /** Seconds on the shot clock, when the rulebook has changed it. */
  shotClock?: number;
  /** Men's teams cannot move the ball up after a timeout today; a rule change can allow it (1.20, 5.08). */
  advance?: boolean;
  /** Realism sliders (4.22). Missing means realistic. */
  tune?: import('../core/options').SimTune;
  /** Seed text; the same seed and rosters give the same game. */
  seed: string;
  neutral?: boolean;
  /** Record play-by-play text (costs time; off for bulk sims). */
  playByPlay?: boolean;
  /** Yield a view after every possession so a screen can show the game live. */
  live?: boolean;
}

/** Offensive play call for the next trips (5.05). */
export type PlayCall = 'auto' | 'rim' | 'post' | 'three' | 'pnr' | 'clock' | 'quick';

/** Where the five go when a shot is up (5.07). */
export type GlassCall = 'normal' | 'crash' | 'back' | 'defensive';
/** How hard to play a man with the whistle in mind (5.07). */
export type ContactCall = 'normal' | 'careful' | 'physical';
/** What to give up (5.08): run them off the line, or make them shoot over you. */
export type GuardCall = 'normal' | 'arc' | 'paint';

/**
 * What the coach of one side can do during a live game (5.03-5.10). The screen writes here between
 * possessions; the engine reads it at the next dead ball and writes short replies into `messages`.
 */
export interface GameControl {
  side: 'home' | 'away';
  autoSubs: boolean;
  autoTimeouts: boolean;
  /** Let the staff handle late-game fouling. */
  autoLate: boolean;
  pendingSubs: { out: string; in: string }[];
  timeout: boolean;
  play: PlayCall;
  defense?: string;
  offense?: string;
  tempo?: number;
  focus?: string;
  /** Opposing player id to deny; '' clears it. */
  deny?: string;
  foulNow: boolean;
  holdForLast: boolean;
  glass: GlassCall;
  contact: ContactCall;
  guard: GuardCall;
  /** Up three in the last seconds: foul before they can shoot a three. */
  foulUp3: boolean;
  /** Under a rule change, take the ball in the frontcourt after a late timeout. */
  advance: boolean;
  argue: boolean;
  techs?: number;
  /** Two technicals. The staff has the team for the rest of the game. */
  ejected?: boolean;
  challenge: boolean;
  halftimeTalk?: 'calm' | 'fire' | 'challenge' | 'praise';
  messages: string[];
}

export interface LivePlayer {
  id: string;
  name: string;
  short: string;
  jersey: number;
  position: string;
  /** Hidden; the screen turns it into words. */
  energy: number;
  fouls: number;
  out: boolean;
  line: PlayerLine;
  /** Hidden game-day form; words only. */
  form: number;
}

export interface LiveSide {
  id: string;
  short: string;
  coach: string;
  score: number;
  timeouts: number;
  teamFouls: number;
  defense: string;
  offense: string;
  tempo: number;
  on: number[];
  run: number;
  players: LivePlayer[];
  /** What this side's defense has allowed (for staff reads). */
  oppThreeA: number;
  oppThreeM: number;
  oppRimA: number;
  oppRimM: number;
}

export interface LiveView {
  stage: 'live' | 'halftime' | 'final';
  period: number;
  clock: number;
  possession: 'home' | 'away';
  home: LiveSide;
  away: LiveSide;
  plays: PlayEvent[];
  /** The rulebook lets a team move the ball up after a late timeout. */
  canAdvance: boolean;
  neutral: boolean;
  crewChief: string;
}
