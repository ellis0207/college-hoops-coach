import type { World, WorldOptionsState } from './types';

/**
 * Difficulty and realism (mechanics 4.22, 14.01, 14.02). These are the player's own settings for one
 * world, saved with it, so unlike ratings they may be shown. Every slider moves in named steps. The
 * step called "Realistic" is always worth exactly 1 (or the real-world value), so a world that never
 * touches this page plays the way the game was tuned.
 */

export type SliderId =
  | 'injuries' | 'upsets' | 'fouls' | 'homeCourt' | 'fatigue'
  | 'recruiting' | 'rivals' | 'security' | 'scandals' | 'realignment'
  | 'nilEra' | 'inflation' | 'capGrowth' | 'clearinghouse' | 'buyouts' | 'ruleChanges';

export interface SliderDef {
  id: SliderId;
  group: 'games' | 'program' | 'nil';
  label: string;
  /** What each step means, and what it is worth to the code that reads it. */
  steps: { label: string; value: number; note: string }[];
  /** Index of the realistic step. */
  real: number;
}

export const SLIDER_GROUPS: { id: SliderDef['group']; label: string; text: string }[] = [
  { id: 'games', label: 'On the floor', text: 'These change every game in the country, yours included.' },
  { id: 'program', label: 'Running a program', text: 'These decide how much help you get and how much trouble finds you.' },
  { id: 'nil', label: 'Money and rules', text: 'These set the market for players. A change takes effect right away, and budgets catch up on July 1.' },
];

const s = (label: string, value: number, note: string) => ({ label, value, note });

export const SLIDERS: SliderDef[] = [
  { id: 'injuries', group: 'games', label: 'Injuries', real: 2, steps: [s('Off', 0, 'Nobody gets hurt in a game.'), s('Few', 0.5, 'About half as many as real life.'), s('Realistic', 1, 'Most teams lose somebody for a while every season.'), s('Many', 1.8, 'Depth matters a lot.'), s('Brutal', 3, 'Finish the season with whoever is standing.')] },
  { id: 'upsets', group: 'games', label: 'Upsets', real: 2, steps: [s('Chalk', 0, 'The better team nearly always wins.'), s('Few', 0.5, 'Favorites are safer than in real life.'), s('Realistic', 1, 'The usual March.'), s('Many', 1.5, 'Nobody is safe on the road.'), s('Madness', 2, 'Talent helps. It does not decide much.')] },
  { id: 'fouls', group: 'games', label: 'Fouls', real: 2, steps: [s('Let them play', 0.7, 'The whistle stays quiet.'), s('Loose', 0.85, 'Fewer trips to the line.'), s('Realistic', 1, 'Real foul rates.'), s('Tight', 1.15, 'Stars sit with foul trouble more often.'), s('Every touch', 1.3, 'Bring a deep bench.')] },
  { id: 'homeCourt', group: 'games', label: 'Home court', real: 1, steps: [s('None', 0, 'The building makes no difference.'), s('Realistic', 1, 'Worth a few points, more with a loud crowd.'), s('Strong', 1.8, 'Winning on the road is an event.')] },
  { id: 'fatigue', group: 'games', label: 'Tired legs', real: 1, steps: [s('Light', 0.7, 'Starters can go forty minutes.'), s('Realistic', 1, 'Eight or nine players is a normal rotation.'), s('Heavy', 1.3, 'You will need your bench.')] },

  { id: 'recruiting', group: 'program', label: 'Recruiting', real: 2, steps: [s('Easy', 6, 'Players want to hear from you.'), s('Friendly', 3, 'You get the benefit of the doubt.'), s('Realistic', 0, 'You get what your program earns.'), s('Hard', -3, 'Everything takes one more call.'), s('Very hard', -6, 'You are somebody\'s second choice.')] },
  { id: 'rivals', group: 'program', label: 'Rival staffs', real: 1, steps: [s('Relaxed', 0.8, 'Other schools are slow to call and careful with money.'), s('Realistic', 1, 'They work as hard as you do.'), s('Aggressive', 1.2, 'More schools on every player, and better offers.'), s('Relentless', 1.45, 'They never sleep, and they overpay.')] },
  { id: 'security', group: 'program', label: 'Job security', real: 2, steps: [s('Safe', 0, 'You can only be fired for something you did.'), s('Patient', 0.6, 'Bosses give you more time.'), s('Realistic', 1, 'Win enough, or explain yourself.'), s('Impatient', 1.4, 'One bad year is one too many.'), s('Hot seat', 1.9, 'You are always coaching for your job.')] },
  { id: 'scandals', group: 'program', label: 'Scandals and trouble', real: 2, steps: [s('Off', 0, 'No off-court trouble and no NCAA cases.'), s('Rare', 0.5, 'A quiet locker room.'), s('Realistic', 1, 'Some, most of it small.'), s('Common', 1.8, 'Your phone rings late at night.'), s('Constant', 3, 'Always something.')] },
  { id: 'realignment', group: 'program', label: 'Realignment', real: 2, steps: [s('Off', 0, 'Conferences stay as they are.'), s('Rare', 0.5, 'A move once in a long while.'), s('Realistic', 1, 'A wave every several years.'), s('Common', 2, 'Learn new road trips often.'), s('Chaos', 4, 'Nobody can draw the map.')] },

  { id: 'nilEra', group: 'nil', label: 'NIL era', real: 2, steps: [s('Off', 0, 'Scholarships only. Nobody gets paid.'), s('NIL only', 1, 'Boosters and brands pay. Schools do not.'), s('Revenue sharing', 2, 'Today\'s rules: schools pay players too.')] },
  { id: 'inflation', group: 'nil', label: 'Market inflation', real: 2, steps: [s('Flat', 1, 'Prices never move.'), s('Slow', 1.03, 'Prices creep up.'), s('Realistic', 1.06, 'Prices climb every year.'), s('Fast', 1.11, 'Every class costs more than the last.'), s('Runaway', 1.18, 'Somebody has to stop this.')] },
  { id: 'capGrowth', group: 'nil', label: 'Revenue-share cap growth', real: 2, steps: [s('Frozen', 0, 'The cap stays where it is.'), s('Slow', 0.5, 'Half the planned growth.'), s('Realistic', 1, 'Four percent most years, more every third.'), s('Fast', 2, 'Twice the planned growth.')] },
  { id: 'clearinghouse', group: 'nil', label: 'Clearinghouse', real: 2, steps: [s('Rubber stamp', 0, 'Every outside deal clears.'), s('Lenient', 0.5, 'Only the silly ones get stopped.'), s('Realistic', 1, 'Deals well above market draw questions.'), s('Strict', 1.6, 'Bring paperwork.'), s('Hawkish', 2.4, 'Anything over market is dead.')] },
  { id: 'buyouts', group: 'nil', label: 'Buyout enforcement', real: 1, steps: [s('Never', 0, 'Contracts hold nobody.'), s('Realistic', 1, 'Some schools collect. Courts are a coin flip.'), s('Strict', 1.7, 'A signature means something.')] },
  { id: 'ruleChanges', group: 'nil', label: 'Rule changes', real: 2, steps: [s('Never', 0, 'The rulebook is closed.'), s('Rare', 0.5, 'Once in a great while.'), s('Realistic', 1, 'A real change every few years.'), s('Often', 2, 'Keep the handbook handy.'), s('Constant', 4, 'New rules most summers.')] },
];

const BY_ID = Object.fromEntries(SLIDERS.map((x) => [x.id, x])) as Record<SliderId, SliderDef>;
export const sliderDef = (id: SliderId) => BY_ID[id];

export type PresetId = 'easygoing' | 'realistic' | 'hard' | 'brutal';

export const PRESETS: { id: PresetId; name: string; text: string; set: Partial<Record<SliderId, number>> }[] = [
  { id: 'easygoing', name: 'Easygoing', text: 'Recruits listen, bosses wait, and not much goes wrong. Good for learning.', set: { injuries: 1, recruiting: 1, rivals: 0, security: 1, scandals: 1 } },
  { id: 'realistic', name: 'Realistic', text: 'The game as it was tuned. Some of it is not fair, which is realistic.', set: {} },
  { id: 'hard', name: 'Hard', text: 'Rivals push harder, recruits need convincing and your boss reads the message boards.', set: { recruiting: 3, rivals: 2, security: 3 } },
  { id: 'brutal', name: 'Brutal', text: 'Everybody wants your players, your job, or both.', set: { injuries: 3, recruiting: 4, rivals: 3, security: 4, scandals: 3 } },
];

/** What a slider is worth in this world. */
export function opt(world: Pick<World, 'options'>, id: SliderId): number {
  const d = BY_ID[id];
  const i = world.options?.sliders[id];
  return d.steps[i ?? d.real]?.value ?? d.steps[d.real].value;
}

export const stepOf = (o: WorldOptionsState | undefined, id: SliderId): number => o?.sliders[id] ?? BY_ID[id].real;

/** Only steps away from realistic are stored, so a default world carries nothing. */
export function withPreset(id: PresetId): WorldOptionsState {
  return { sliders: { ...PRESETS.find((p) => p.id === id)!.set } };
}

export function setSlider(world: World, id: SliderId, step: number): void {
  const o = (world.options ??= { sliders: {} });
  if (step === BY_ID[id].real) delete o.sliders[id]; else o.sliders[id] = step;
}

/** The preset these settings match, if any. */
export function presetOf(o: WorldOptionsState | undefined): PresetId | null {
  return PRESETS.find((p) => SLIDERS.every((d) => stepOf(o, d.id) === (p.set[d.id] ?? d.real)))?.id ?? null;
}

/** The game sliders in the form the engine reads. */
export interface SimTune { injuries: number; upsets: number; fouls: number; homeCourt: number; fatigue: number }

/** Everything a game in this world needs to know about its rules and sliders. */
export function simOptionsFor(world: World): { shotClock?: number; advance?: boolean; tune?: SimTune } {
  const o = world.options?.sliders;
  const touched = o && SLIDERS.some((d) => d.group === 'games' && o[d.id] !== undefined);
  return {
    shotClock: world.life?.rules.shotClock,
    ...(world.life?.rules.advance ? { advance: true } : {}),
    ...(touched ? { tune: { injuries: opt(world, 'injuries'), upsets: opt(world, 'upsets'), fouls: opt(world, 'fouls'), homeCourt: opt(world, 'homeCourt'), fatigue: opt(world, 'fatigue') } } : {}),
  };
}
