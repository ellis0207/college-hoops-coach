import type { SchedGame, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { addDays, seasonCalendar, weekday } from '../season/calendar';
import { recordNow } from '../season/standings';
import { awardsDay, preseasonPicks, trimAwards } from './awards';
import { bondGame, bondsDay, bondsNewYear, isRival, rivalryGame, stir } from './bonds';
import { chatter, localRecap, playerOfWeek, powerRankings, recruitingBeat, transactions, yesterday, bubbleWatch } from './desk';
import { applyFx } from './fx';
import { callPresser, postgamePresser, pressDay } from './press';
import { gameBuzz, settleBets, socialDay } from './social';
import { ensureMedia, freshRep, homeTeam, me, schoolName } from './state';
import { stormDay, storyDay } from './stories';

/** The media's day. Runs at midnight, after careers, rosters and the league have moved. */
export function mediaDay(world: World, day: string): void {
  const m = ensureMedia(world);
  const root = new Rng(`media:${world.seed}:${day}`);
  const cal = seasonCalendar(world.season);
  yesterday(world, day, root.fork('games'));
  transactions(world, day, root.fork('moves'));
  recruitingBeat(world, day, root.fork('recruits'));
  chatter(world, day, root.fork('talk'));
  socialDay(world, day, root.fork('social'));
  if (weekday(day) === 1 && day > cal.opening && day <= addDays(cal.title, 1)) playerOfWeek(world);
  if (weekday(day) === 2 && day > addDays(cal.opening, 14) && day < cal.selectionSunday) powerRankings(world, root.fork('power'));
  if (day === `${world.season}-10-14` || (m.preseason?.season !== world.season && day > `${world.season}-10-14` && day < cal.opening)) preseasonPicks(world);
  awardsDay(world, day);
  if (day > `${world.season + 1}-02-05` && day < cal.selectionSunday && (weekday(day) === 1 || weekday(day) === 4 || day > addDays(cal.selectionSunday, -6))) bubbleWatch(world, day, root.fork('bubble'));
  if (weekday(day) === 1) settle(world, day);
  bondsDay(world, day);
  storyDay(world, day);
  stormDay(world, day, root.fork('storm'));
  pressDay(world, day);
}

/** Nobody stays thrilled or furious forever, and in season the scoreboard sets the mood (13.08). */
function settle(world: World, day: string): void {
  const m = ensureMedia(world);
  for (const k of Object.keys(m.rep) as (keyof typeof m.rep)[]) m.rep[k] += (50 - m.rep[k]) * (k === 'fans' ? 0.03 : 0.015);
  const t = me(world)?.t;
  if (!t || day < `${world.season}-11-25`) return;
  const r = recordNow(world, t.id);
  if (r.w + r.l < 6) return;
  const want = 22 + (r.w / (r.w + r.l)) * 52 + (m.rep.fans - 50) * 0.3;
  t.fanMood = clamp(t.fanMood + (want - t.fanMood) * 0.07, 5, 95);
}

/** Any finished game. */
export function mediaGame(world: World, g: SchedGame, techs = 0): void {
  ensureMedia(world);
  rivalryGame(world, g);
  const mine = homeTeam(world);
  if (!mine || !g.result || (g.homeId !== mine.id && g.awayId !== mine.id)) return;
  const rng = new Rng(`media-game:${world.seed}:${world.season}:${g.id}`);
  const won = (g.homeId === mine.id) === g.result.hs > g.result.as;
  localRecap(world, g, rng.fork('recap'));
  gameBuzz(world, g, rng.fork('buzz'));
  if (!me(world)) return;
  const opp = g.homeId === mine.id ? g.awayId : g.homeId;
  bondGame(world, g, techs);
  if (isRival(world, mine.id, opp)) applyFx(world, won ? { fans: 3, boosters: 0.8, ad: 0.8 } : { fans: -2.5, boosters: -0.6 });
  settleBets(world, g, won);
  postgamePresser(world, g, techs);
}

/** You were ejected from a game you coached yourself. */
export function ejected(world: World, g: SchedGame): void {
  const x = me(world);
  if (!x) return;
  const opp = g.homeId === x.t.id ? g.awayId : g.homeId;
  applyFx(world, { fans: 1.5, chem: 2, ad: -4, ads: -2, media: 1, recruits: -0.5 });
  stir(world, x.t.id, opp, 4, `The ${schoolName(world, x.t.id)} coach was thrown out.`);
}

/** Before the new season is drawn up. */
export function mediaRollover(world: World): void { trimAwards(world); bondsNewYear(world); const m = ensureMedia(world); m.bets = []; m.week = []; m.power = []; delete m.bubble; }

/** A new job: a new town, a new set of fans, and a press conference (12.07). */
export function newJob(world: World, first: boolean): void {
  const m = ensureMedia(world);
  if (first) m.rep = freshRep();
  m.rep.fans = 54; m.rep.rivals = 46;
  m.pressers = []; m.bets = []; delete m.storm;
  callPresser(world, 'hired');
}
/** Fired: one last walk to the podium. */
export function lostJob(world: World, teamId: string): void { const m = ensureMedia(world); m.pressers = []; m.bets = []; delete m.storm; callPresser(world, 'fired', { teamId }); }
