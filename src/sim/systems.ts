import { clamp } from '../core/rng';
import type { SimPlayer } from './prep';

/**
 * Offensive and defensive systems (mechanics 6.01, 6.02, 6.04). Each system nudges shot mix, shot
 * quality, pace, turnovers and fatigue. How much of the effect a team gets depends on how well it
 * knows the system (familiarity) and how well its players fit it.
 */

export interface OffenseSystem {
  id: string;
  name: string;
  blurb: string;
  wRim: number; wPost: number; wMid: number; wThree: number;
  /** Seconds added to a normal half-court trip. */
  secs: number;
  /** Turnover rate change. */
  to: number;
  /** Assist odds multiplier. */
  ast: number;
  /** Shot-quality change for every shot. */
  pct: number;
  /** -1..1: how well a roster suits it. */
  fit: (ps: SimPlayer[]) => number;
}

export interface DefenseSystem {
  id: string;
  name: string;
  blurb: string;
  zone: boolean;
  press: boolean;
  /** Shot mix the opponent ends up taking. */
  wRim: number; wPost: number; wMid: number; wThree: number;
  /** Make-chance change against it, by shot type. */
  rimPct: number; postPct: number; midPct: number; threePct: number;
  to: number;
  /** Steal share of turnovers. */
  steal: number;
  /** Seconds added to the opponent's trip. */
  secs: number;
  foul: number;
  /** Offensive rebound odds for the opponent. */
  orb: number;
  /** Fatigue multiplier for the defense. */
  drain: number;
  /** Takes the opponent's best scorer away (box-and-one, triangle-and-two). */
  chaser?: boolean;
  fit: (ps: SimPlayer[]) => number;
}

const avg = (ps: SimPlayer[], f: (p: SimPlayer) => number) => (ps.length ? ps.reduce((a, p) => a + f(p), 0) / ps.length : 0);
const top8 = (ps: SimPlayer[]) => [...ps].sort((a, b) => b.value - a.value).slice(0, 8);
/** Compare a roster skill with its overall level; +-10 points maps to about +-1. */
const rel = (ps: SimPlayer[], f: (p: SimPlayer) => number) => {
  const t = top8(ps);
  return clamp((avg(t, f) - avg(t, (p) => p.value)) / 10, -1, 1);
};

const O = (o: Partial<OffenseSystem> & Pick<OffenseSystem, 'id' | 'name' | 'blurb' | 'fit'>): OffenseSystem => ({ wRim: 1, wPost: 1, wMid: 1, wThree: 1, secs: 0, to: 0, ast: 1, pct: 0, ...o });
const D = (d: Partial<DefenseSystem> & Pick<DefenseSystem, 'id' | 'name' | 'blurb' | 'fit'>): DefenseSystem => ({
  zone: false, press: false, wRim: 1, wPost: 1, wMid: 1, wThree: 1, rimPct: 0, postPct: 0, midPct: 0, threePct: 0, to: 0, steal: 0, secs: 0, foul: 1, orb: 0, drain: 1, ...d,
});

export const OFFENSES: OffenseSystem[] = [
  O({ id: 'motion', name: 'Motion', blurb: 'Screens away from the ball and cuts. Rewards smart passers.', ast: 1.07, pct: 0.004, fit: (ps) => rel(ps, (p) => (p.pass + p.iq) / 2) }),
  O({ id: 'pace-and-space', name: 'Five-out pace and space', blurb: 'Four or five shooters, drive and kick, lots of threes.', wThree: 1.25, wMid: 0.7, secs: -1, fit: (ps) => rel(ps, (p) => p.threeO) }),
  O({ id: 'princeton', name: 'Princeton', blurb: 'Backdoor cuts and patience. Slow, careful, hard to guard.', wRim: 1.1, wThree: 1.1, wMid: 0.8, secs: 2, to: -0.008, ast: 1.08, fit: (ps) => rel(ps, (p) => (p.pass + p.iq + p.threeO) / 3) }),
  O({ id: 'flex', name: 'Flex', blurb: 'Baseline screens and elbow jumpers, run over and over.', wMid: 1.2, secs: 1, to: -0.004, fit: (ps) => rel(ps, (p) => p.midO) }),
  O({ id: 'swing', name: 'Swing', blurb: 'Ball reversals and wing screens; a cousin of the flex.', wMid: 1.2, ast: 1.04, fit: (ps) => rel(ps, (p) => (p.midO + p.pass) / 2) }),
  O({ id: 'dribble-drive', name: 'Dribble drive', blurb: 'Spread the floor and attack gaps off the bounce.', wRim: 1.25, to: 0.006, fit: (ps) => rel(ps, (p) => (p.rimO + p.handle) / 2) }),
  O({ id: 'post-centric', name: 'Inside-out', blurb: 'Play through the post and kick out when doubled.', wPost: 1.8, wThree: 0.85, fit: (ps) => rel(ps, (p) => (p.big ? p.postO + 6 : p.threeO - 4)) }),
  O({ id: 'ball-screen heavy', name: 'Ball-screen spread', blurb: 'High ball screens all night with shooters spaced around them.', wRim: 1.1, wMid: 1.15, wThree: 1.05, fit: (ps) => rel(ps, (p) => (p.guard ? p.handle : p.rimO)) }),
  O({ id: 'read-and-react', name: 'Read and react', blurb: 'Rules instead of plays; players read the defense.', ast: 1.05, pct: 0.004, to: 0.004, fit: (ps) => rel(ps, (p) => p.iq) }),
  O({ id: 'triangle', name: 'Triangle', blurb: 'Sideline triangle and post entries with constant reads.', wPost: 1.4, wMid: 1.15, secs: 1.5, ast: 1.06, to: 0.004, fit: (ps) => rel(ps, (p) => (p.postO + p.pass + p.iq) / 3) }),
  O({ id: 'four-out', name: 'Four-out, one-in', blurb: 'One big on the block, four perimeter players around him.', wPost: 1.25, wThree: 1.12, fit: (ps) => rel(ps, (p) => (p.big ? p.postO : p.threeO)) }),
  O({ id: 'run-and-gun', name: 'Run and gun', blurb: 'Push every miss and make, shoot early, out-possess people.', wRim: 1.15, wThree: 1.1, wMid: 0.8, secs: -3.2, to: 0.012, pct: -0.006, fit: (ps) => rel(ps, (p) => (p.stamina + p.rimO) / 2) }),
  O({ id: 'grind-it-out', name: 'Grind it out', blurb: 'Milk the shot clock, pound it inside, shorten the game.', wPost: 1.3, wThree: 0.85, secs: 3.5, to: -0.01, pct: 0.004, fit: (ps) => rel(ps, (p) => (p.postO + p.iq) / 2) }),
];

export const DEFENSES: DefenseSystem[] = [
  D({ id: 'pack-line', name: 'Pack line', blurb: 'Help defenders sag inside an imaginary line; protect the paint, live with contested threes.', wThree: 1.1, wRim: 0.9, rimPct: -0.025, postPct: -0.025, threePct: 0.008, to: -0.01, fit: (ps) => rel(ps, (p) => (p.intD + p.iq) / 2) }),
  D({ id: 'man pressure', name: 'Pressure man', blurb: 'Deny passing lanes and crowd the ball.', to: 0.012, steal: 0.04, foul: 1.05, drain: 1.04, rimPct: 0.006, fit: (ps) => rel(ps, (p) => (p.perD + p.steal) / 2) }),
  D({ id: 'switching man', name: 'Switching man', blurb: 'Switch every screen. Needs players who can guard more than one spot.', midPct: -0.008, threePct: -0.006, postPct: 0.01, fit: (ps) => rel(ps, (p) => Math.min(p.perD, p.intD) + 5) }),
  D({ id: 'no-middle', name: 'No-middle man', blurb: 'Force everything baseline into help.', wMid: 0.85, rimPct: -0.008, fit: (ps) => rel(ps, (p) => (p.perD + p.intD) / 2) }),
  D({ id: 'run-and-jump', name: 'Run and jump', blurb: 'Surprise traps and rotations out of man.', to: 0.018, steal: 0.06, rimPct: 0.012, threePct: 0.006, foul: 1.04, drain: 1.05, fit: (ps) => rel(ps, (p) => (p.steal + p.stamina) / 2) }),
  D({ id: '2-3 zone', name: '2-3 zone', blurb: 'Two up, three back. Walls off the paint, gives up threes and offensive boards.', zone: true, wThree: 1.2, wRim: 0.85, wPost: 0.85, rimPct: -0.015, postPct: -0.015, threePct: 0.006, secs: 0.8, orb: 0.02, foul: 0.95, drain: 0.97, fit: (ps) => rel(ps, (p) => p.intD + (p.heightIn - 78) * 0.6) }),
  D({ id: '3-2 zone', name: '3-2 zone', blurb: 'Takes away wing threes, softer in the middle.', zone: true, wThree: 0.95, wMid: 1.2, wPost: 1.1, threePct: -0.006, midPct: 0.01, postPct: 0.01, secs: 0.8, orb: 0.02, foul: 0.95, drain: 0.97, fit: (ps) => rel(ps, (p) => p.perD) }),
  D({ id: '1-3-1 zone', name: '1-3-1 zone', blurb: 'Long and odd-shaped; traps the wings and corners.', zone: true, wThree: 1.15, wRim: 0.9, to: 0.012, steal: 0.03, rimPct: -0.01, threePct: 0.01, secs: 0.8, orb: 0.03, drain: 1.0, fit: (ps) => rel(ps, (p) => p.steal + (p.heightIn - 78) * 0.5) }),
  D({ id: 'matchup zone', name: 'Matchup zone', blurb: 'Looks like man, plays like a zone. Hard to read, hard to learn.', zone: true, wThree: 1.08, wRim: 0.9, rimPct: -0.012, threePct: 0.002, secs: 0.8, orb: 0.015, fit: (ps) => rel(ps, (p) => p.iq) }),
  D({ id: 'box-and-one', name: 'Box-and-one', blurb: 'Four in a zone, one chases the best scorer everywhere.', zone: true, chaser: true, wThree: 1.1, rimPct: -0.01, threePct: 0.012, secs: 0.6, orb: 0.02, fit: (ps) => rel(ps, (p) => p.perD) }),
  D({ id: 'triangle-and-two', name: 'Triangle-and-two', blurb: 'Three in a zone, two chasers on the top two scorers.', zone: true, chaser: true, wThree: 1.05, wRim: 1.05, rimPct: 0.006, threePct: 0.012, secs: 0.6, orb: 0.025, fit: (ps) => rel(ps, (p) => p.perD) }),
  D({ id: 'full-court press', name: 'Full-court man press', blurb: 'Pick up full court and turn it into a track meet.', press: true, to: 0.025, steal: 0.06, secs: -1.6, rimPct: 0.01, foul: 1.06, drain: 1.12, fit: (ps) => rel(ps, (p) => (p.stamina + p.steal + p.perD) / 3) }),
  D({ id: '1-2-1-1 press', name: '1-2-1-1 diamond press', blurb: 'Trap the first pass, gamble on steals.', press: true, to: 0.028, steal: 0.07, secs: -1.8, rimPct: 0.02, threePct: 0.006, foul: 1.04, drain: 1.12, fit: (ps) => rel(ps, (p) => (p.stamina + p.steal) / 2) }),
  D({ id: '2-2-1 press', name: '2-2-1 three-quarter press', blurb: 'Slow the ball down and burn clock; traps near half court.', press: true, to: 0.014, steal: 0.03, secs: 1.2, foul: 1.02, drain: 1.06, fit: (ps) => rel(ps, (p) => (p.stamina + p.perD) / 2) }),
  D({ id: 'half-court trap', name: 'Half-court trap', blurb: 'Trap the ball as soon as it crosses half court.', to: 0.022, steal: 0.05, rimPct: 0.012, threePct: 0.01, foul: 1.03, drain: 1.07, fit: (ps) => rel(ps, (p) => (p.steal + p.perD) / 2) }),
];

const OFF_BY_ID = new Map(OFFENSES.map((o) => [o.id, o]));
const DEF_BY_ID = new Map(DEFENSES.map((d) => [d.id, d]));
export const offenseById = (id: string): OffenseSystem => OFF_BY_ID.get(id) ?? OFFENSES[0];
export const defenseById = (id: string): DefenseSystem => DEF_BY_ID.get(id) ?? DEFENSES[0];
export const isZone = (id: string) => defenseById(id).zone;

/** Familiarity 0..1 scales the system effects; a new system costs some sloppiness until learned. */
export function systemStrength(familiarity: number, fit: number): { scale: number; sloppy: number; bonus: number } {
  const f = clamp(familiarity, 0, 1);
  return { scale: 0.45 + 0.55 * f, sloppy: (1 - f) * 0.025, bonus: clamp(fit, -1, 1) * 0.008 * (0.5 + 0.5 * f) };
}

/** Tempo in words (1-20 scale). */
export function tempoWords(t: number): string {
  if (t <= 4) return 'Crawl';
  if (t <= 8) return 'Deliberate';
  if (t <= 12) return 'Balanced';
  if (t <= 16) return 'Up-tempo';
  return 'All-out pace';
}
