import type { Route } from '../ui/store';
import type { LiveView } from '../sim/types';
import type { World } from '../core/types';
import { Rng } from '../core/rng';
import { randomFace } from '../gen/face';
import { startCareer } from '../career/create';
import { callPresser } from '../media/press';
import { addDays, dayKey, hourIndex, parseKey, seasonCalendar, type SeasonCalendar } from '../season/calendar';
import { advance, ensureSeason } from '../season/season';

/**
 * Tutorial mode (14.03). Each lesson drops you into a job, a level and a time of year, and asks you to do
 * a few real things there. The worlds are throwaway: nothing in them is saved or counted.
 */

/** What a step can check: the world now, the page on screen, the live game, and how things stood when the lesson began. */
export interface Look { w: World; route: Route; live: { view: LiveView | null; over: boolean; calls: number } | null; base: Base }
export interface Base { hour: number; board: number; messages: number; hours: number; style: string; practice: string; pressers: number; portal: number; jobs: number; talks: number; staff: string; asks: string }

export interface LessonStep {
  text: string;
  /** Where "Show me" goes. */
  go?: Route;
  /** Moves on by itself once this is true. Steps without one wait for Next. */
  done?: (l: Look) => boolean;
}

export interface Lesson {
  id: string;
  title: string;
  when: string;
  where: string;
  text: string;
  pick: (w: World) => string[];
  /** The day to start on. */
  day: (c: SeasonCalendar) => string;
  setup?: (w: World) => void;
  /** Start in a live game near the end. */
  live?: boolean;
  start: Route;
  steps: LessonStep[];
}

const teams = (level: string, lo: number, hi: number) => (w: World) => Object.values(w.teams).filter((t) => t.level === level && t.prestige >= lo && t.prestige <= hi).sort((a, b) => a.id.localeCompare(b.id)).map((t) => t.id);
const mine = (w: World) => w.teams[w.seasonState!.followTeamId!];
const on = (page: Route['page'], tab?: string) => (l: Look) => l.route.page === page && (!tab || (l.route as { tab?: string }).tab === tab);

export function baseOf(w: World): Base {
  const t = mine(w);
  const p = t.program;
  const s = t.strategy;
  return {
    hour: hourIndex(w.date), board: p?.board.length ?? 0, messages: w.seasonState!.inbox.filter((m) => m.read).length, hours: p?.hours.used ?? 0,
    style: JSON.stringify([s?.offense, s?.defense, s?.tempo, s?.depth, s?.options, s?.rotation]), practice: JSON.stringify(s?.practice ?? null), pressers: w.press?.pressers.length ?? 0,
    portal: p?.board.filter((b) => w.players[b.id]?.recruit?.kind === 'portal').length ?? 0, jobs: Object.keys(w.career?.user?.called ?? {}).length + (w.career?.user?.jobs.length ?? 0),
    talks: Object.keys(p?.talks ?? {}).length, staff: JSON.stringify(t.staffIds), asks: JSON.stringify(p?.money.asked ?? {}),
  };
}

export const LESSONS: Lesson[] = [
  {
    id: 'office', title: 'Your first day', when: 'August 1', where: 'a mid-major in Division I', text: 'How the clock works, where the news comes in, and what your boss wants.',
    pick: teams('D1', 32, 45), day: (c) => `${c.season}-08-01`, start: { page: 'office' },
    steps: [
      { text: 'This is your office. Everything starts here: your next game, the biggest games in the country and the news. The bar at the top is the clock.' },
      { text: 'Time moves an hour at a time, but nobody plays it that way. Press Next day, or the D key. The clock stops early when something needs you.', done: (l) => hourIndex(l.w.date) > l.base.hour },
      { text: 'Your inbox holds everything people send you. Open a message to read it.', go: { page: 'inbox' }, done: (l) => l.w.seasonState!.inbox.filter((m) => m.read).length > l.base.messages },
      { text: 'Career shows your contract and what your athletic director expects this season. Nobody will give you a number for how safe you are. You read it from what people say.', go: { page: 'career', tab: 'now' }, done: on('career') },
      { text: 'Your players are under My team. Ratings are never shown. Stats, practice notes and what your staff tells you are all you get, the same as a real coach.', go: { page: 'myteam', tab: 'roster' }, done: on('myteam') },
      { text: 'That is the loop: look around, make a few decisions, move the clock. Save and load is at the bottom of the menu, and the game also saves itself every few minutes.' },
    ],
  },
  {
    id: 'strategy', title: 'Set up your team', when: 'October, before practice gets serious', where: 'a Division III school with no scholarships', text: 'Systems, the depth chart and a practice plan.',
    pick: teams('D3', 45, 75), day: (c) => `${c.season}-10-05`, start: { page: 'strategy', tab: 'systems' },
    steps: [
      { text: 'Pick an offense and a defense that suit the players you have. Your staff tells you how well each one fits. Changing systems costs you: the team has to learn the new one.' },
      { text: 'Change something: the offense, the defense or the pace.', go: { page: 'strategy', tab: 'systems' }, done: (l) => baseOf(l.w).style !== l.base.style },
      { text: 'The depth chart decides who starts and who plays. The first five start. Move somebody up or down, or choose your scoring options.', go: { page: 'strategy', tab: 'depth' }, done: (l) => l.route.page === 'strategy' && l.route.tab === 'depth' },
      { text: 'Practice is where players get better and learn your system. Take over from your staff, or pick a different plan. Hard weeks teach more and wear people out.', go: { page: 'strategy', tab: 'practice' }, done: (l) => baseOf(l.w).practice !== l.base.practice },
      { text: 'Once games start, the gameplan tab has a scouting report on the next opponent. An hour of film makes it sharper.', go: { page: 'strategy', tab: 'gameplan' }, done: on('strategy', 'gameplan') },
      { text: 'You can leave any of this to your assistants. They do a decent job, depending on the assistants.' },
    ],
  },
  {
    id: 'live', title: 'The last four minutes', when: 'a preseason game in October', where: 'a big gym in a power conference', text: 'Coach the end of a close game: speed, timeouts, defense and who shoots.',
    pick: teams('D1', 72, 86), day: (c) => `${c.season}-10-20`, live: true, start: { page: 'live' },
    steps: [
      { text: 'Close game, about four minutes left. The speed buttons sit under the court and Space pauses. Press Next possession to go one trip at a time.' },
      { text: 'Your controls are on the right. Call a set, change your defense or send in a sub. Try one now. Your team runs it on the next trip.', done: (l) => (l.live?.calls ?? 0) > 0 || !!l.live?.over },
      { text: 'Timeouts rest your players, slow the other team down and let you set up a play. You can take them to the final seconds, but you cannot take them home.' },
      { text: 'When Bonus shows up under a team, fouling that team sends a shooter to the line. If you are behind late, fouling on purpose stops the clock.' },
      { text: 'Finish the game. Press Next possession, or pick a speed and watch.', done: (l) => !!l.live?.over },
      { text: 'After the horn you get the box score. When a game does not need you, the clock can play it, and your staff follows your plan.' },
    ],
  },
  {
    id: 'recruiting', title: 'Land a recruit', when: 'September', where: 'a power conference school', text: 'Build a board, spend your hours and read what a player wants.',
    pick: teams('D1', 66, 80), day: (c) => `${c.season}-09-08`, start: { page: 'recruiting', tab: 'board' },
    steps: [
      { text: 'Your board is the list of players your staff is chasing. You have a set number of recruiting hours each week, so a long board means less for each name.' },
      { text: 'Find a player and add him to the board. Stars come from recruiting services, and services are wrong a lot.', go: { page: 'recruiting', tab: 'find' }, done: (l) => baseOf(l.w).board > l.base.board },
      { text: 'Back on your board, open a player and spend some hours: watch film, text or call him, or go see him play. What you may do depends on the time of year.', go: { page: 'recruiting', tab: 'board' }, done: (l) => baseOf(l.w).hours > l.base.hours },
      { text: 'Everybody wants something different: playing time, money, the NBA, home. He, his family and his coach will drop hints. Sell him what he cares about.' },
      { text: 'The calendar tab shows when you may call, visit and sign players at your level.', go: { page: 'recruiting', tab: 'calendar' }, done: on('recruiting', 'calendar') },
      { text: 'Move the clock a week and see who answered.', done: (l) => hourIndex(l.w.date) >= l.base.hour + 100 },
    ],
  },
  {
    id: 'locker', title: 'Your locker room and staff', when: 'late October', where: 'a Division II school with a small staff', text: 'Talk to players, name captains and get to know the people who work for you.',
    pick: teams('D2', 40, 70), day: (c) => `${c.season}-10-26`, start: { page: 'myteam', tab: 'locker' },
    steps: [
      { text: 'The locker room tab shows how each player is feeling, in words. Unhappy players practice badly and leave in April.' },
      { text: 'Talk to a player. What you say matters, and so does whether you keep your promises.', go: { page: 'myteam', tab: 'locker' }, done: (l) => baseOf(l.w).talks > l.base.talks },
      { text: 'Your staff recruits, teaches and runs what you hand off. Take a look at who you have, and who has been here longest.', go: { page: 'staff' }, done: on('staff') },
      { text: 'Good assistants get offers. Pay them, promote them or replace them. When one becomes a head coach, he joins your coaching tree.' },
      { text: 'Program is the building around the team: budget, facilities, boosters, tickets and the compliance office.', go: { page: 'program', tab: 'budget' }, done: on('program') },
      { text: 'Small schools run on small money, so spend yours where you will notice it.' },
    ],
  },
  {
    id: 'media', title: 'Face the press', when: 'media day in October', where: 'one of the biggest programs in the sport', text: 'Answer questions, read the paper and find out what the fans think.',
    pick: teams('D1', 90, 100), day: (c) => `${c.season}-10-14`, setup: (w) => { if (!w.press?.pressers.length) callPresser(w, 'media-day'); }, start: { page: 'media', tab: 'headlines' },
    steps: [
      { text: 'At a school this size, everything you say is a story. Reporters are waiting for you now.' },
      { text: 'Take the press conference and answer the questions. A guarantee fires people up until you lose. Calling out a player works on some players.', go: { page: 'media', tab: 'press' }, done: (l) => (l.w.press?.pressers.length ?? 0) < Math.max(1, l.base.pressers) },
      { text: 'Fans post about you all day. Some of them are even right.', go: { page: 'media', tab: 'social' }, done: on('media', 'social') },
      { text: 'Message boards say what the fan base thinks before your athletic director does. When the mood turns there, listen.', go: { page: 'media', tab: 'boards' }, done: on('media', 'boards') },
      { text: 'You can send an assistant to most of these. People notice that, too.' },
    ],
  },
  {
    id: 'march', title: 'March', when: 'the week before Selection Sunday', where: 'a small school from a one-bid league', text: 'Conference tournaments, the bubble and the bracket.',
    pick: teams('D1', 18, 30), day: (c) => addDays(c.selectionSunday, -6), start: { page: 'tourneys' },
    steps: [
      { text: 'The regular season is over. In a league like yours, one team goes to the NCAA Tournament: the one that wins the conference tournament.' },
      { text: 'Open a bracket and see how the leagues are settling it.', go: { page: 'tourneys' }, done: (l) => l.route.page === 'tourneys' && !!l.route.id },
      { text: 'Bigger leagues send several. The projected field and the bubble are on the rankings page.', go: { page: 'rankings', tab: 'bracketology' }, done: on('rankings', 'bracketology') },
      { text: 'Now jump ahead to Selection Sunday. The menu in the clock bar has the big dates.', done: (l) => dayKey(l.w.date) >= seasonCalendar(l.w.season).selectionSunday },
      { text: 'The committee picks 68 teams from results: who you beat, where you beat them and how you rank in the NET. Open the NCAA bracket.', go: { page: 'tourneys', id: 'ncaa' }, done: (l) => l.route.page === 'tourneys' && l.route.id === 'ncaa' },
      { text: 'You can watch any of these games live. Win one of them from a job like this and people will learn your name.' },
    ],
  },
  {
    id: 'portal', title: 'Keep your team together', when: 'April, the day the portal opens', where: 'a good Division I program', text: 'Contracts, the market and the fifteen busiest days of the year.',
    pick: teams('D1', 58, 70), day: (c) => c.portalOpens, start: { page: 'myteam', tab: 'money' },
    steps: [
      { text: 'Players can leave for fifteen days. This page shows what you pay now, what you have for next year and who has not agreed to come back.' },
      { text: 'Money comes from two places: the school\'s capped share and outside deals from boosters. Outside deals far above market get stopped by the clearinghouse.' },
      { text: 'Pick a player you want back and open his page to make an offer. He knows about what he is worth, and so do the schools calling him.', go: { page: 'myteam', tab: 'money' }, done: (l) => l.route.page === 'player' },
      { text: 'Now see who is available. Add a transfer to your board before somebody else calls him first.', go: { page: 'portal' }, done: (l) => baseOf(l.w).portal > l.base.portal },
      { text: 'Move the clock a day. In April a day is a long time.', done: (l) => hourIndex(l.w.date) >= l.base.hour + 12 },
      { text: 'Keep your best players first, then fill the holes. Losing a starter costs more than signing one.' },
    ],
  },
  {
    id: 'jobs', title: 'Get a better job', when: 'late March, when jobs open', where: 'a junior college', text: 'Openings, interviews and what a school thinks of you.',
    pick: teams('JUCO', 55, 90), day: (c) => addDays(c.selectionSunday, 10), start: { page: 'jobs', tab: 'market' },
    steps: [
      { text: 'Coaches get fired in March, and every opening makes another one. These are the open jobs right now.' },
      { text: 'Pick a school and let them know you are interested. The words next to each job tell you whether you have a chance.', go: { page: 'jobs', tab: 'market' }, done: (l) => baseOf(l.w).jobs > l.base.jobs },
      { text: 'If a school likes you, it asks you to interview, and your talks show up here. Some of what you promise goes into your contract.', go: { page: 'jobs', tab: 'talks' }, done: on('jobs', 'talks') },
      { text: 'From a junior college, the next step is usually Division II or a small Division I school. Win there and the calls get better.' },
      { text: 'You can say no, use an offer to get a raise, or hire an agent to do the talking. Every career ends with a Hall of Fame vote. Good luck.' },
    ],
  },
];
export const lessonById = (id: string) => LESSONS.find((l) => l.id === id);

/** Turn a fresh world into a lesson: hire a stand-in coach, then play ahead to the day. */
export function stageLesson(world: World, id: string, onProgress?: (label: string, pct: number) => void): World {
  const l = lessonById(id)!;
  world.tutorial = id;
  // Nobody gets fired or arrested in class.
  world.options = { sliders: { security: 0, scandals: 0 } };
  const st = ensureSeason(world);
  const rng = new Rng(`lesson:${id}`);
  const teamId = rng.pick(l.pick(world));
  const alma = rng.pick(Object.keys(world.schools).filter((x) => x !== teamId && world.teams[x]?.level === 'D1').sort());
  const c = seasonCalendar(world.season);
  const day = l.day(c);
  // A lesson late in the year has to play the season first. Other levels sit out to keep that short.
  if (day > c.opening) {
    const level = world.teams[teamId].level;
    st.games = st.games.filter((g) => [g.homeId, g.awayId].some((x) => !x || world.teams[x].level === 'D1' || world.teams[x].level === level));
  }
  startCareer(world, {
    first: 'Sam', last: 'Whitfield', age: 44, face: randomFace(new Rng('lesson-face'), { age: 44 }), hometown: { city: 'Marion', state: 'OH' }, almaMaterId: alma,
    background: 'career-assistant', traits: ['charming', 'teacher'], philosophy: { recruiting: 'balanced', culture: 'balanced', emphasis: 'balanced' }, style: { tempo: 10, offense: 'motion', defense: 'pack-line' },
  }, teamId);
  const until = hourIndex({ ...parseKey(day), hour: 10 });
  if (until > hourIndex(world.date)) advance(world, until, { onProgress });
  l.setup?.(world);
  // Only what came in lately is still new.
  for (const m of world.seasonState!.inbox) if (m.day < addDays(day, -3)) m.read = true;
  return world;
}
