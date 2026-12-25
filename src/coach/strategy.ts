import type { Gameplan, Player, PracticeBlockKind, PracticePlan, SeasonState, Team, TeamStrategy, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { overall } from '../gen/player';
import { DEFENSES, OFFENSES, defenseById, offenseById, tempoWords } from '../sim/systems';
import { prepareTeam, type SimPlayer } from '../sim/prep';
import { addDays, seasonCalendar, weekday, type DayKey } from '../season/calendar';
import { STAT_KEYS } from '../season/stats';
import { tripWords } from '../season/travel';
import { filmHelp, learnRate, scoutExtra } from '../career/effects';

/* Team strategy and practice (Part 6). Everything here is hidden math; the screens show words. */

export const PRACTICE_BLOCKS: { kind: PracticeBlockKind; name: string; blurb: string }[] = [
  { kind: 'skills', name: 'Individual skill work', blurb: 'Ball handling, finishing, footwork. Slow, steady development.' },
  { kind: 'shooting', name: 'Shooting', blurb: 'Reps from three, midrange and the line.' },
  { kind: 'install', name: 'Scheme install', blurb: 'Learn your offense and defense. Builds familiarity fastest.' },
  { kind: 'scrimmage', name: 'Live scrimmage', blurb: 'Game speed. Builds chemistry and familiarity, with some injury risk.' },
  { kind: 'conditioning', name: 'Conditioning', blurb: 'Builds stamina; tiring in the short run.' },
  { kind: 'film', name: 'Film', blurb: 'Basketball IQ and opponent prep. No wear on legs.' },
  { kind: 'rest', name: 'Rest and recovery', blurb: 'Treatment and stretching. Lowers injury risk.' },
];

/** Templates by phase of the year (6.14). Minutes per day; NCAA limits in-season practice to 4 hours a day, 20 a week. */
export const PRACTICE_TEMPLATES: Record<string, PracticePlan> = {
  'Preseason install': { template: 'Preseason install', intensity: 3, delegate: false, blocks: [{ kind: 'install', minutes: 50 }, { kind: 'skills', minutes: 30 }, { kind: 'shooting', minutes: 20 }, { kind: 'scrimmage', minutes: 30 }, { kind: 'conditioning', minutes: 20 }, { kind: 'film', minutes: 15 }] },
  'In-season balanced': { template: 'In-season balanced', intensity: 2, delegate: false, blocks: [{ kind: 'install', minutes: 25 }, { kind: 'skills', minutes: 20 }, { kind: 'shooting', minutes: 20 }, { kind: 'scrimmage', minutes: 20 }, { kind: 'film', minutes: 20 }, { kind: 'rest', minutes: 15 }] },
  'Development focus': { template: 'Development focus', intensity: 2, delegate: false, blocks: [{ kind: 'skills', minutes: 45 }, { kind: 'shooting', minutes: 30 }, { kind: 'install', minutes: 15 }, { kind: 'scrimmage', minutes: 15 }, { kind: 'film', minutes: 10 }] },
  'Tournament time': { template: 'Tournament time', intensity: 1, delegate: false, blocks: [{ kind: 'film', minutes: 30 }, { kind: 'install', minutes: 20 }, { kind: 'shooting', minutes: 20 }, { kind: 'rest', minutes: 30 }] },
  'Off-season': { template: 'Off-season', intensity: 2, delegate: false, blocks: [{ kind: 'skills', minutes: 40 }, { kind: 'shooting', minutes: 30 }, { kind: 'conditioning', minutes: 40 }] },
};

export const PRACTICE_DAY_LIMIT = 240;

/** Hidden: how well the head coach and staff teach, 0..1. */
function teaching(world: World, t: Team): number {
  const hc = world.coaches[t.headCoachId];
  const staff = t.staffIds.map((id) => world.coaches[id]).filter(Boolean);
  const best = staff.reduce((m, c) => Math.max(m, c.skills.development ?? 10), 0);
  return clamp((((hc?.skills.development ?? 10) + best) / 2) / 20, 0.1, 1);
}

/** The team's strategy as it plays today: yours if set, otherwise the head coach's habits. */
export function strategyOf(world: World, teamId: string): TeamStrategy {
  const t = world.teams[teamId];
  return t.strategy ?? defaultStrategy(world, teamId);
}

export function defaultStrategy(world: World, teamId: string): TeamStrategy {
  const t = world.teams[teamId];
  const hc = world.coaches[t.headCoachId];
  const off = hc?.style.offense ?? 'motion';
  const def = hc?.style.defense ?? 'pack-line';
  const familiarity: Record<string, number> = {};
  // A program knows its coach's systems; anything else is mostly new.
  const rng = new Rng(`fam:${teamId}`);
  for (const o of OFFENSES) familiarity[o.id] = o.id === off ? 0.9 : rng.range(0.1, 0.35);
  for (const d of DEFENSES) familiarity[d.id] = d.id === def ? 0.9 : rng.range(0.1, 0.35);
  const sim = prepareTeam(world, teamId);
  const depth = autoDepth(world, t);
  return {
    offense: off, defense: def, tempo: hc?.style.tempo ?? 10, depth, rotation: 9,
    options: [...sim.players].sort((a, b) => b.usage - a.usage).slice(0, 3).map((p) => p.id),
    lastShot: [...sim.players].sort((a, b) => b.clutch + b.usage - (a.clutch + a.usage))[0]?.id,
    familiarity, practice: { ...PRACTICE_TEMPLATES['In-season balanced'], blocks: PRACTICE_TEMPLATES['In-season balanced'].blocks.map((b) => ({ ...b })) },
    plans: {}, film: {}, presets: [],
  };
}

/** Best players first, starters with a sane shape. */
export function autoDepth(world: World, t: Team): string[] {
  const ps = t.playerIds.map((id) => world.players[id]).filter(Boolean);
  return [...ps].sort((a, b) => overall(b.ratings, b.position) - overall(a.ratings, a.position)).map((p) => p.id);
}

/** Make the team's strategy editable (stored on the team from now on). */
export function ensureStrategy(world: World, teamId: string): TeamStrategy {
  const t = world.teams[teamId];
  if (!t.strategy) t.strategy = defaultStrategy(world, teamId);
  // Keep the depth chart in step with roster changes.
  const ids = new Set(t.playerIds);
  t.strategy.depth = t.strategy.depth.filter((id) => ids.has(id));
  for (const id of autoDepth(world, t)) if (!t.strategy.depth.includes(id)) t.strategy.depth.push(id);
  t.strategy.options = t.strategy.options.filter((id) => ids.has(id));
  if (t.strategy.lastShot && !ids.has(t.strategy.lastShot)) t.strategy.lastShot = undefined;
  return t.strategy;
}

/** Familiarity in words (6.04). */
export function familiarityWords(f: number): string {
  if (f >= 0.85) return 'second nature';
  if (f >= 0.65) return 'comfortable';
  if (f >= 0.45) return 'getting there';
  if (f >= 0.25) return 'still learning it';
  return 'brand new to them';
}

/** Fit in words, from the coach's eye. */
export function fitWords(fit: number): string {
  if (fit >= 0.45) return 'made for this roster';
  if (fit >= 0.15) return 'a good fit';
  if (fit >= -0.15) return 'a workable fit';
  if (fit >= -0.45) return 'an awkward fit';
  return 'a poor fit for these players';
}

export function systemFit(world: World, teamId: string, kind: 'offense' | 'defense', id: string): number {
  const ps = prepareTeam(world, teamId).players;
  return kind === 'offense' ? offenseById(id).fit(ps) : defenseById(id).fit(ps);
}

// ---------------- practice (6.12-6.15) ----------------

const BUMP: Partial<Record<PracticeBlockKind, (keyof Player['ratings'])[]>> = {
  skills: ['ballHandling', 'finishing', 'postMoves', 'passing', 'perimeterD', 'postD', 'close'],
  shooting: ['three', 'midRange', 'freeThrow'],
  conditioning: ['stamina', 'speed', 'strength'],
  film: ['iq', 'courtVision', 'helpD'],
  scrimmage: ['iq', 'clutch'],
};

/** Staff pick the plan when practice is delegated (6.15). */
export function delegatedTemplate(day: DayKey, season: number): string {
  const cal = seasonCalendar(season);
  if (day < cal.opening) return 'Preseason install';
  if (day >= addDays(cal.regularEnd, -7)) return 'Tournament time';
  return 'In-season balanced';
}

/**
 * One day of practice for a team with a stored strategy. Small rating gains, familiarity, fatigue
 * and injury risk. Returns notes for the weekly report.
 */
export function practiceDay(world: World, state: SeasonState, teamId: string, day: DayKey, hasGame: boolean): string[] {
  const t = world.teams[teamId];
  const st = t.strategy;
  if (!st) return [];
  const cal = seasonCalendar(state.year);
  if (day < cal.practiceStart || day > cal.title) return [];
  if (weekday(day) === 1 && !hasGame) return []; // the NCAA-required day off
  const plan = st.practice.delegate ? PRACTICE_TEMPLATES[delegatedTemplate(day, state.year)] : st.practice;
  const rng = new Rng(`practice:${teamId}:${day}`);
  const teach = teaching(world, t);
  const scale = hasGame ? 0.35 : 1; // walkthrough on game days
  const total = plan.blocks.reduce((a, b) => a + b.minutes, 0);
  const capped = Math.min(1, PRACTICE_DAY_LIMIT / Math.max(1, total));
  const mins = (k: PracticeBlockKind) => plan.blocks.filter((b) => b.kind === k).reduce((a, b) => a + b.minutes, 0) * capped * scale;
  const intensity = plan.intensity;
  const notes: string[] = [];

  // Familiarity: install and scrimmage teach the current systems; others fade slowly.
  const learn = (mins('install') / 60) * 0.03 + (mins('scrimmage') / 60) * 0.012;
  for (const id of Object.keys(st.familiarity)) {
    const current = id === st.offense || id === st.defense;
    st.familiarity[id] = clamp(st.familiarity[id] + (current ? learn * learnRate(world, t, id === st.offense ? 'offense' : 'defense') * teach * (1 - st.familiarity[id] * 0.6) : -0.0015), 0.05, 1);
  }

  // Playing together builds chemistry; running a group into the ground wears on it (6.13).
  if (t.program) t.program.chemistry = clamp(t.program.chemistry + (mins('scrimmage') / 60) * 0.35 + (mins('rest') / 60) * 0.1 - (intensity >= 3 ? 0.12 : 0), 0, 100);

  // Development: small nudges to the ratings each block trains.
  const players = t.playerIds.map((id) => world.players[id]).filter((p) => p && !p.visa && !(p.injury && p.injury.days > 0));
  for (const [kind, keys] of Object.entries(BUMP) as [PracticeBlockKind, (keyof Player['ratings'])[]][]) {
    const m = mins(kind);
    if (!m) continue;
    for (const p of players) {
      const room = (p.potential - overall(p.ratings, p.position)) / 30;
      const work = 0.5 + p.personality.workEthic / 40;
      const gain = (m / 60) * 0.02 * teach * work * (0.6 + 0.2 * intensity) * clamp(0.4 + room, 0.15, 1.4);
      const k = rng.pick(keys);
      p.ratings[k] = clamp(p.ratings[k] + gain, 1, 99);
    }
  }

  // Wear and tear: hard practice and scrimmages risk injuries; rest lowers it.
  const risk = (0.00025 * intensity + (mins('scrimmage') / 60) * 0.0005 + (mins('conditioning') / 60) * 0.0002) * (1 - Math.min(0.6, mins('rest') / 60));
  for (const p of players) {
    if (rng.chance(risk * (1.6 - p.ratings.durability / 100))) {
      const days = rng.int(2, 12);
      p.injury = { description: rng.pick(['tweaked ankle', 'sore hamstring', 'jammed finger', 'back spasms']), days };
      notes.push(`${p.firstName} ${p.lastName} got hurt in practice (${p.injury.description}).`);
    }
  }
  // Standouts the staff mention.
  if (!hasGame && players.length && rng.chance(0.35)) {
    const p = rng.pick([...players].sort((a, b) => b.personality.workEthic - a.personality.workEthic).slice(0, 5));
    notes.push(rng.pick([`${p.firstName} ${p.lastName} had a strong day.`, `${p.firstName} ${p.lastName} is putting in extra work after practice.`, `The staff liked what they saw from ${p.firstName} ${p.lastName}.`]));
  }

  // How the day felt (6.13). Small, but it adds up over a season. Kept on its own dice so nothing above moves.
  if (t.program) {
    const mood = new Rng(`practice-mood:${teamId}:${day}`);
    const worked = Math.min(total, PRACTICE_DAY_LIMIT) * scale;
    const grind = Math.max(0, intensity - 2) * 0.16 + Math.max(0, worked - 135) * 0.003 + Math.max(0, mins('film') - 45) * 0.004;
    // An ordinary balanced day comes out even.
    const fun = -0.15 * scale + (mins('scrimmage') / 60) * 0.2 + (mins('rest') / 60) * 0.35 + (intensity <= 1 ? 0.08 : 0);
    for (const p of players) {
      if (p.morale === undefined) continue;
      // Gym rats like the hard days. Others do not.
      const taste = clamp(1 - (p.personality.workEthic - 10) * 0.09, 0.1, 1.8);
      p.morale = clamp(p.morale + fun - grind * taste, 0, 100);
    }
    const say = (yes: string[]) => { if (!hasGame && mood.chance(0.12)) notes.push(mood.pick(yes)); };
    if (grind - fun > 0.2) say(['The players are dragging, and the locker room was quiet after practice.', 'A couple of veterans asked an assistant when the next light day is.', 'Practice got chippy. The long days are wearing on them.']);
    else if (fun - grind > 0.12) say(['Practice was loud in a good way.', 'The group stayed late to shoot and talk trash.', 'Legs looked fresh, and so did the mood.']);
  }
  return notes;
}

export function practiceMinutes(plan: PracticePlan): number {
  return plan.blocks.reduce((a, b) => a + b.minutes, 0);
}

// ---------------- scouting (6.08, 6.11) ----------------

/** Hidden scouting quality of a staff, 0..1, raised by film study for a game. */
export function scoutingQuality(world: World, teamId: string, filmHours = 0): number {
  const t = world.teams[teamId];
  const staff = [t.headCoachId, ...t.staffIds].map((id) => world.coaches[id]).filter(Boolean);
  const best = staff.reduce((m, c) => Math.max(m, c.skills.scouting ?? 10), 0);
  return clamp(best / 20 * 0.75 + Math.min(filmHours + filmHelp(world, t), 8) * 0.03 + scoutExtra(world, t), 0.1, 1);
}

export interface ScoutingReport { lines: string[]; keyPlayers: { id: string; note: string }[] }

/** A written report on an opponent, from your staff. Low-quality staff miss things or get them wrong. */
export function scoutingReport(world: World, state: SeasonState, myTeamId: string, oppId: string, gameId?: number): ScoutingReport {
  const st = world.teams[myTeamId].strategy;
  const q = scoutingQuality(world, myTeamId, gameId !== undefined ? st?.film[gameId] ?? 0 : 0);
  const rng = new Rng(`scout:${myTeamId}:${oppId}:${state.year}:${gameId ?? 0}`);
  const opp = prepareTeam(world, oppId);
  const school = world.schools[oppId].short;
  const misread = () => !rng.chance(q);
  const offName = misread() ? rng.pick(OFFENSES).name : offenseById(opp.offense).name;
  const defName = misread() ? rng.pick(DEFENSES).name : defenseById(opp.defense).name;
  const lines: string[] = [];
  lines.push(`${school} runs ${/^[AEIOU]/i.test(offName) ? 'an' : 'a'} ${offName.toLowerCase()} offense and plays ${defName.toLowerCase()} on defense.`);
  lines.push(`Pace: ${tempoWords(misread() ? clamp(opp.tempo + rng.int(-5, 5), 1, 20) : opp.tempo).toLowerCase()}.`);

  // The road, for both sides (2.11).
  const g = gameId === undefined ? undefined : state.games.find((x) => x.id === gameId);
  if (g) for (const x of [tripWords(world, myTeamId, g), tripWords(world, oppId, g, school)]) if (x) lines.push(x);

  // Team tendencies from this season's numbers if there are any.
  const stats = teamTotals(state, world.teams[oppId].playerIds);
  if (stats.gp >= 3) {
    const threeRate = stats.tpa / Math.max(1, stats.fga);
    const toRate = stats.tov / Math.max(1, stats.fga + 0.44 * stats.fta + stats.tov);
    if (threeRate > 0.42) lines.push('They live behind the arc. Run them off the line.');
    else if (threeRate < 0.32) lines.push('They don\'t shoot many threes. Pack the paint.');
    if (toRate > 0.19) lines.push('They turn it over. Pressure should bother them.');
    else if (toRate < 0.15) lines.push('They take care of the ball; don\'t gamble for steals.');
    if (stats.oreb / Math.max(1, stats.oreb + stats.dreb) > 0.33) lines.push('They crash the offensive glass hard. Box out.');
  } else lines.push('No game film from this season yet; the staff is going off last year and summer tape.');

  // Strength and weakness of their top eight, as a coach would say it.
  const top = [...opp.players].sort((a, b) => b.value - a.value).slice(0, 8);
  const areas: [string, (p: SimPlayer) => number, string, string][] = [
    ['three', (p) => p.threeO, 'They can really shoot it.', 'Their shooting is shaky; make them hit jumpers.'],
    ['rim', (p) => p.rimO, 'They finish well inside.', 'They struggle to finish at the rim.'],
    ['handle', (p) => p.handle, 'Their guards handle pressure well.', 'Their ballhandlers can be sped up.'],
    ['size', (p) => p.intD, 'They protect the rim.', 'They are soft inside on defense.'],
  ];
  const lvl = top.reduce((a, p) => a + p.value, 0) / Math.max(1, top.length);
  const scored = areas.map(([k, f, good, bad]) => ({ k, v: top.reduce((a, p) => a + f(p), 0) / Math.max(1, top.length) - lvl, good, bad }));
  scored.sort((a, b) => b.v - a.v);
  if (scored.length) {
    const best = misread() ? rng.pick(scored) : scored[0];
    const worst = misread() ? rng.pick(scored) : scored[scored.length - 1];
    lines.push(best.good);
    if (worst !== best) lines.push(worst.bad);
  }
  const keyPlayers = [...opp.players].sort((a, b) => b.usage - a.usage).slice(0, 3).map((p) => {
    const strong = p.threeO >= Math.max(p.rimO, p.postO, p.midO) ? 'a shooter; stay attached' : p.postO >= Math.max(p.rimO, p.midO) && p.big ? 'a post scorer; front him or bring help' : p.rimO >= p.midO ? 'a driver; keep him out of the lane' : 'a midrange scorer; crowd his pull-up';
    return { id: p.id, note: misread() ? 'tape on him is thin' : strong };
  });
  return { lines, keyPlayers };
}

function teamTotals(state: SeasonState, ids: string[]) {
  const i = (k: (typeof STAT_KEYS)[number]) => STAT_KEYS.indexOf(k);
  let gp = 0; const t = { fga: 0, tpa: 0, fta: 0, tov: 0, oreb: 0, dreb: 0 };
  for (const id of ids) {
    const l = state.playerStats[id];
    if (!l) continue;
    gp = Math.max(gp, l[i('gp')]);
    t.fga += l[i('fga')]; t.tpa += l[i('tpa')]; t.fta += l[i('fta')]; t.tov += l[i('tov')]; t.oreb += l[i('oreb')]; t.dreb += l[i('dreb')];
  }
  return { gp, ...t };
}

/** The gameplan in effect for a game, if the team has one. */
export function planFor(world: World, teamId: string, gameId: number): Gameplan | undefined {
  return world.teams[teamId].strategy?.plans[gameId];
}

