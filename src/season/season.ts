import { simOptionsFor } from '../core/options';
import type { Level, SchedGame, SeasonState, StatLine, World } from '../core/types';
import { Rng } from '../core/rng';
import { simulatePrepared } from '../sim/engine';
import { prepareTeam } from '../sim/prep';
import { planFor, practiceDay } from '../coach/strategy';
import type { GameResult } from '../sim/types';
import { addDays, calendarEvents, dayKey, fromHourIndex, hourIndex, longDate, parseKey, seasonCalendar, weekday, type CalendarEvent, type DayKey } from './calendar';
import { GAME_HOURS, buildSchedule } from './schedule';
import { apRank, computeRatings, runPoll } from './ratings';
import { advanceTourney, gameById, confTourneyDrawDay, createConfTourney, createLevelChampionship, createNcaaTournament, createNitCbi, levelChampDrawDay, selectField } from './tourneys';
import { recordOf, wl } from './standings';
import { notify } from './inbox';
import { rolloverSeason } from './rollover';
import { rosterDay, rosterEvening } from '../roster/tick';
import { ensureRoster } from '../roster/office';
import { careerDay } from '../career/tick';
import { ensureCareer } from '../career/people';
import { countGate } from '../career/dept';
import { checkFeats } from '../career/feats';
import { checkMilestones } from '../career/legacy';
import { healDays } from '../career/effects';
import { ensureLife } from '../league/state';
import { leagueDay } from '../league/tick';
import { ensureMedia } from '../media/state';
import { ejected, mediaDay, mediaGame } from '../media/tick';

/**
 * The season loop (mechanics 2.01-2.03, 2.20): an hour-by-hour clock that plays every scheduled
 * game when its tip time arrives, runs polls and ratings, draws tournaments, and stops for the
 * events a coach would want to see.
 */

import { addAnalytics } from './analytics';
import { STAT_KEYS } from './stats';
import { tripToll } from './travel';
export { STAT_KEYS, notify };

export function createSeasonState(world: World, prevRivalries: SeasonState['rivalries'] = [], followTeamId: string | null = null): SeasonState {
  const rng = new Rng(`season:${world.seed}:${world.season}`);
  const sched = buildSchedule(world, rng, prevRivalries);
  const state: SeasonState = {
    year: world.season,
    games: sched.games.sort((a, b) => a.id - b.id),
    tourneys: sched.tourneys,
    playerStats: {},
    ap: [],
    coaches: [],
    net: {},
    netRank: {},
    bracketology: null,
    inbox: [],
    followTeamId,
    boxScores: {},
    rivalries: sched.rivalries.map((r) => ({ ...r, yearsLeft: r.yearsLeft })),
    nextInboxId: 1,
    phase: 'preseason',
    confChamps: {},
    nextGameId: sched.nextGameId,
  };
  computeRatings(world, state);
  return state;
}

/** Make sure a world has a season (older saves, fresh worlds). */
export function ensureSeason(world: World): SeasonState {
  if (!world.seasonState) world.seasonState = createSeasonState(world);
  world.history ??= [];
  ensureRoster(world);
  ensureCareer(world);
  ensureLife(world);
  ensureMedia(world);
  return world.seasonState;
}

export interface AdvanceOptions {
  /** Stop at calendar events marked as stops and at news about the followed team. */
  stopOnEvents?: boolean;
  /** Stop right after the followed team's next game. */
  stopAfterFollowedGame?: boolean;
  /** Stop when something happens to your own career: an offer, a firing, a meeting with a deadline. */
  stopOnCareer?: boolean;
  /** Stops the player turned off in settings (14.09). */
  ignore?: { injuries?: boolean; calendar?: boolean; career?: boolean };
  onProgress?: (label: string, pct: number) => void;
}

export interface AdvanceResult {
  stopped: string | null;
  gamesPlayed: number;
}

const PRESEASON_POLL_DAY = (season: number) => {
  // Last Monday of October.
  let d = `${season}-10-31`;
  while (weekday(d) !== 1) d = addDays(d, -1);
  return d;
};

export function isPollDay(day: DayKey, season: number): boolean {
  const cal = seasonCalendar(season);
  if (day === PRESEASON_POLL_DAY(season)) return true;
  if (day === addDays(cal.title, 1)) return true; // final poll
  return weekday(day) === 1 && day > PRESEASON_POLL_DAY(season) && day <= addDays(cal.selectionSunday, 1);
}

/** Advance the clock hour by hour until `untilHour` (an absolute hour index) or a stop. */
export function advance(world: World, untilHour: number, opts: AdvanceOptions = {}): AdvanceResult {
  let state = ensureSeason(world);
  let h = hourIndex(world.date);
  const startH = h;
  let gamesPlayed = 0;
  let index = indexGames(state);
  let events = eventsByHour(state.year);
  let ratingsDirty = false;

  while (h < untilHour) {
    h++;
    world.date = fromHourIndex(h);
    const day = dayKey(world.date);
    const hour = world.date.hour;
    if (opts.onProgress && hour === 0) opts.onProgress(longDate(day), (h - startH) / Math.max(1, untilHour - startH));
    let stop: string | null = null;

    if (hour === 0) {
      const cal = seasonCalendar(state.year);
      if (day === cal.rollover) {
        rolloverSeason(world);
        state = world.seasonState!;
        index = indexGames(state);
        events = eventsByHour(state.year);
        notify(state, world.date, { kind: 'event', title: `The ${state.year}-${String((state.year + 1) % 100).padStart(2, '0')} season begins`, body: 'Rosters have turned over, schedules are out, and preseason practice is a few months away.' });
        if (opts.stopOnEvents) stop = 'A new season begins';
      }
      dailyTasks(world, state, day);
      if (ratingsDirty) { computeRatings(world, state); ratingsDirty = false; }
      if (state.games.length !== index.count) index = indexGames(state);
    }

    if (hour === 22) rosterEvening(world, day);

    // Scheduled tasks within the day.
    const cal = seasonCalendar(state.year);
    if (hour === 12 && isPollDay(day, state.year)) {
      if (ratingsDirty) { computeRatings(world, state); ratingsDirty = false; }
      const ap = runPoll(world, state, 'ap', day);
      state.ap.push(ap);
      state.coaches.push(runPoll(world, state, 'coaches', day));
      const top = world.schools[ap.entries[0].teamId].short;
      const f = state.followTeamId;
      const fr = f ? apRank(state, f) : null;
      notify(state, world.date, {
        kind: 'poll',
        title: state.ap.length === 1 ? `Preseason AP Top 25: ${top} at No. 1` : day === addDays(cal.title, 1) ? `Final AP poll: ${top} finishes No. 1` : `AP Top 25, week ${ap.week}: ${top} is No. 1`,
        body: f ? (fr ? `${world.schools[f].short} is ranked No. ${fr}.` : `${world.schools[f].short} is not in the top 25.`) : `${ap.entries[0].firstPlace} of the first-place votes went to ${top}.`,
        teamId: f ?? undefined,
      });
    }
    if (hour === 13 && weekday(day) === 1 && day >= `${state.year + 1}-01-04` && day < cal.selectionSunday) {
      if (ratingsDirty) { computeRatings(world, state); ratingsDirty = false; }
      bracketology(world, state, day);
    }
    if (day === cal.selectionSunday && hour === 17 && !state.tourneys.ncaa) {
      if (ratingsDirty) { computeRatings(world, state); ratingsDirty = false; }
      createNcaaTournament(world, state);
      index = indexGames(state);
      selectionNews(world, state);
    }
    if (day === cal.selectionSunday && hour === 19 && !state.tourneys.nit) {
      createNitCbi(world, state);
      index = indexGames(state);
    }

    // Games that tipped GAME_HOURS ago go final now; a 7 p.m. game's result is known around 9.
    const tip = fromHourIndex(h - GAME_HOURS);
    const slot = index.byDayHour.get(`${dayKey(tip)}|${tip.hour}`) ?? [];
    let followedPlayed = false;
    for (const g of slot) {
      if (g.result || !g.homeId || !g.awayId) continue;
      playGame(world, state, g);
      gamesPlayed++;
      ratingsDirty = true;
      if (g.homeId === state.followTeamId || g.awayId === state.followTeamId) followedPlayed = true;
      if (g.tourneyId) {
        if (state.games.length !== index.count) index = indexGames(state);
        else for (const l of state.tourneys[g.tourneyId]?.links[g.id] ?? []) {
          const t = gameById(state, l.to);
          // Never re-slot a game into an hour that has already gone by.
          if (t && !t.result && t.day === day && t.hour + GAME_HOURS <= hour) t.hour = Math.min(23, hour - GAME_HOURS + 1);
          reindexGame(index, t);
        }
      }
    }
    if (followedPlayed && opts.stopAfterFollowedGame) stop ??= 'Your game is final';

    for (const ev of events.get(`${day}|${hour}`) ?? []) {
      notify(state, world.date, { kind: 'event', title: ev.title, body: eventBody(world, state, ev) });
      if (ev.stop && opts.stopOnEvents && !opts.ignore?.calendar) stop ??= ev.title;
    }
    if (opts.stopOnEvents && !opts.ignore?.injuries && state.inbox.some((m) => !m.read && m.kind === 'injury' && m.day === day && m.hour === hour)) stop ??= 'Injury news';
    if ((opts.stopOnEvents || opts.stopOnCareer) && !opts.ignore?.career) {
      const call = world.career?.user && [...state.inbox].reverse().find((m) => !m.read && m.day === day && m.hour === hour && isCareerStop(world, m));
      if (call) stop ??= call.title;
    }
    if (stop) return { stopped: stop, gamesPlayed };
  }
  if (ratingsDirty) computeRatings(world, state);
  return { stopped: null, gamesPlayed };
}

/** News about you that should not scroll past: jobs you are up for, being let go, a staff member on the way out. */
function isCareerStop(world: World, m: SeasonState['inbox'][number]): boolean {
  if (m.kind === 'career') return /press conference about|introductory|notice of allegations|wants to go over|asked to see you|End-of-season|introduced at|retire|career is over|contract/i.test(m.title);
  if (m.kind === 'staff') return true;
  const u = world.career!.user!;
  return m.kind === 'job' && (/ you\b|your |the job|moves on|goes another way|its offer/i.test(m.title) || (u.status === 'unemployed' && u.jobs.length > 0 && m.title.includes('offers')));
}

function dailyTasks(world: World, state: SeasonState, day: DayKey) {
  // Injuries heal a day at a time.
  for (const p of Object.values(world.players)) {
    if (p.injury) {
      p.injury.days--;
      if (p.injury.days <= 0) {
        delete p.injury;
        if (p.teamId && p.teamId === state.followTeamId) notify(state, world.date, { kind: 'injury', title: `${p.firstName} ${p.lastName} is cleared to play`, body: 'He is back with the team at full go.', teamId: p.teamId });
      }
    }
  }
  // Conference tournaments are drawn the day after each regular season ends.
  for (const c of Object.values(world.conferences)) {
    if (confTourneyDrawDay(world, c.id, state.year) === day) {
      const tr = createConfTourney(world, state, c.id);
      if (tr && state.followTeamId && world.teams[state.followTeamId].conferenceId === c.id) {
        const seed = tr.seeds.find((s) => s.teamId === state.followTeamId)?.seed;
        notify(state, world.date, { kind: 'tournament', title: `${tr.name} bracket is set`, body: seed ? `${world.schools[state.followTeamId].short} is the No. ${seed} seed.` : `${world.schools[state.followTeamId].short} did not qualify.`, teamId: state.followTeamId });
      }
    }
  }
  for (const lv of ['D2', 'D3', 'NAIA', 'JUCO'] as const) {
    if (levelChampDrawDay(lv, state.year) === day) createLevelChampionship(world, state, lv);
  }
  // Practice for teams whose strategy you set (6.12-6.15), with a weekly report for the followed team.
  const coached = Object.values(world.teams).filter((t) => t.strategy);
  if (coached.length) {
    const playing = new Set<string>();
    for (const g of state.games) if (g.day === day) { playing.add(g.homeId); playing.add(g.awayId); }
    for (const t of coached) {
      const notes = practiceDay(world, state, t.id, day, playing.has(t.id));
      const st = t.strategy!;
      st.practiceNotes = [...(st.practiceNotes ?? []), ...notes].slice(-12);
      if (t.id === state.followTeamId && weekday(day) === 0 && st.practiceNotes.length) {
        notify(state, world.date, { kind: 'news', title: 'Practice report from the staff', body: st.practiceNotes.join(' '), teamId: t.id });
        st.practiceNotes = [];
      }
    }
  }
  careerDay(world, day);
  rosterDay(world, day);
  leagueDay(world, day);
  mediaDay(world, day);
  const cal = seasonCalendar(state.year);
  state.phase = day < cal.opening ? 'preseason' : day <= cal.regularEnd ? 'regular' : day <= cal.title ? 'postseason' : 'offseason';
  // Keep box scores for the followed team, NCAA games and the last two days.
  const cutoff = addDays(day, -2);
  for (const [id, box] of Object.entries(state.boxScores)) {
    const g = gameById(state, Number(id));
    if (!g || g.kind === 'ncaa' || box.homeId === state.followTeamId || box.awayId === state.followTeamId) continue;
    if (g.day < cutoff) delete state.boxScores[Number(id)];
  }
}

/** The seed for a scheduled game; a watched game with no coaching input replays the sim exactly. */
export const gameSeed = (world: World, state: SeasonState, g: SchedGame) => `${world.seed}:${state.year}:${g.id}`;

/** Both teams ready for a scheduled game, with any gameplans they made for it. */
export function prepareGame(world: World, g: SchedGame) {
  const ready = (id: string) => ({ ...prepareTeam(world, id, planFor(world, id, g.id)), trip: tripToll(world, id, g) });
  return { home: ready(g.homeId), away: ready(g.awayId) };
}

function playGame(world: World, state: SeasonState, g: SchedGame) {
  const follow = state.followTeamId;
  const isFollow = g.homeId === follow || g.awayId === follow;
  const { home, away } = prepareGame(world, g);
  const res = simulatePrepared(home, away, { seed: gameSeed(world, state, g), neutral: g.neutral, playByPlay: isFollow || g.kind === 'ncaa', ...simOptionsFor(world) });
  recordResult(world, state, g, res);
}

/** Write a finished game into the season: score, stats, records, injuries, tournaments, news. */
export function recordResult(world: World, state: SeasonState, g: SchedGame, res: GameResult) {
  if (g.result) return;
  const follow = state.followTeamId;
  const isFollow = g.homeId === follow || g.awayId === follow;
  g.result = { hs: res.home.score, as: res.away.score, ot: res.overtimes, poss: Math.round((res.home.possessions + res.away.possessions) / 2) };
  for (const box of [res.home, res.away]) {
    for (const l of box.players) {
      if (l.seconds <= 0) continue;
      const s: StatLine = (state.playerStats[l.playerId] ??= new Array(STAT_KEYS.length).fill(0));
      s[0]++; if (l.starter) s[1]++;
      s[2] += Math.round(l.seconds); s[3] += l.pts; s[4] += l.fgm; s[5] += l.fga; s[6] += l.tpm; s[7] += l.tpa; s[8] += l.ftm; s[9] += l.fta;
      s[10] += l.oreb; s[11] += l.dreb; s[12] += l.ast; s[13] += l.stl; s[14] += l.blk; s[15] += l.tov; s[16] += l.pf; s[17] = (s[17] ?? 0) + l.plusMinus;
    }
  }
  addAnalytics(state, res, follow);
  // Suspensions count down a game at a time.
  for (const id of [g.homeId, g.awayId]) for (const pid of world.teams[id].playerIds) {
    const p = world.players[pid];
    if (p?.suspension && --p.suspension.games <= 0) delete p.suspension;
  }
  const hc = (id: string) => world.coaches[world.teams[id].headCoachId];
  const homeWon = g.result.hs > g.result.as;
  const hh = hc(g.homeId);
  const ah = hc(g.awayId);
  if (hh) { if (homeWon) hh.careerWins++; else hh.careerLosses++; }
  if (ah) { if (homeWon) ah.careerLosses++; else ah.careerWins++; }
  for (const inj of res.injuries) {
    const p = world.players[inj.playerId];
    if (!p) continue;
    inj.days = healDays(world, p, inj.days);
    p.injury = { description: inj.description, days: inj.days };
    if (p.teamId === follow) {
      notify(state, world.date, { kind: 'injury', title: `${p.firstName} ${p.lastName} hurt`, body: `He left the game with a ${inj.description}. The trainers expect him to miss about ${weeksText(inj.days)}.`, teamId: p.teamId ?? undefined });
    }
  }
  state.boxScores[g.id] = res;
  advanceTourney(world, state, g);
  if (isFollow) followNews(world, state, g, res);
  if (isFollow && world.career?.user?.status === 'employed') {
    countGate(world, g);
    const me = world.career.user;
    me.worked.film = (me.worked.film ?? 0) + (world.teams[follow!].strategy?.film[g.id] ?? 0);
    checkMilestones(world, (g.homeId === follow) === homeWon);
    checkFeats(world, g);
  }
  if (g.tourneyId) tourneyNews(world, state, g);
  mediaGame(world, g, res.techs ?? 0);
  if (res.ejected) ejected(world, g);
}

const weeksText = (days: number) => (days < 7 ? `${days} days` : days < 14 ? 'a week' : `${Math.round(days / 7)} weeks`);

function followNews(world: World, state: SeasonState, g: SchedGame, res: GameResult) {
  const me = state.followTeamId!;
  const home = g.homeId === me;
  const mine = home ? res.home : res.away;
  const theirs = home ? res.away : res.home;
  const opp = world.schools[home ? g.awayId : g.homeId].short;
  const won = mine.score > theirs.score;
  const top = [...mine.players].sort((a, b) => b.pts - a.pts)[0];
  const rec = recordOf(state, me);
  notify(state, world.date, {
    kind: 'result',
    title: `${won ? 'Win' : 'Loss'}: ${world.schools[me].short} ${mine.score}, ${opp} ${theirs.score}${res.overtimes ? ' (OT)' : ''}`,
    body: `${top.name} led the way with ${top.pts} points. ${world.schools[me].short} is now ${wl(rec)}.`,
    teamId: me,
  });
}

function tourneyNews(world: World, state: SeasonState, g: SchedGame) {
  const tr = state.tourneys[g.tourneyId!];
  if (!tr || !tr.championId) return;
  const last = tr.rounds[tr.rounds.length - 1];
  if (!last.includes(g.id) || (tr.format !== 'single' && last[0] !== g.id)) return;
  const champ = world.schools[tr.championId].short;
  const important = tr.kind === 'ncaa' || tr.kind === 'level-champ' || tr.kind === 'nit' || tr.championId === state.followTeamId || (tr.kind === 'conf-tourney' && !!state.followTeamId && world.teams[state.followTeamId].conferenceId === tr.conferenceId);
  if (!important) return;
  notify(state, world.date, {
    kind: 'tournament',
    title: tr.kind === 'ncaa' ? `${champ} wins the national championship` : `${champ} wins the ${tr.name}`,
    body: tr.kind === 'conf-tourney' && world.teams[tr.championId].level === 'D1' ? `${champ} earns the conference's automatic bid to the NCAA Tournament.` : `${champ} beat ${world.schools[g.homeId === tr.championId ? g.awayId : g.homeId].short} in the final, ${Math.max(g.result!.hs, g.result!.as)}-${Math.min(g.result!.hs, g.result!.as)}.`,
    teamId: tr.championId,
  });
}

function selectionNews(world: World, state: SeasonState) {
  const ncaa = state.tourneys.ncaa!;
  const ones = ncaa.seeds.filter((s) => s.seed === 1).map((s) => world.schools[s.teamId].short);
  const f = state.followTeamId;
  const mine = f ? ncaa.seeds.find((s) => s.teamId === f) : undefined;
  notify(state, world.date, {
    kind: 'tournament',
    title: 'The NCAA Tournament field is set',
    body: `No. 1 seeds: ${ones.join(', ')}.${f ? (mine ? ` ${world.schools[f].short} is the No. ${mine.seed} seed in the ${mine.region}.` : world.teams[f].level === 'D1' ? ` ${world.schools[f].short} was left out.` : '') : ''}`,
    teamId: f ?? undefined,
  });
}

function bracketology(world: World, state: SeasonState, day: DayKey) {
  const authors = Object.values(world.media).filter((m) => m.role === 'bracketologist');
  const author = authors.length ? authors[parseKey(day).day % authors.length] : null;
  const field = selectField(world, state, new Rng(`bracketology:${day}`), 1.5);
  state.bracketology = { day, author: author ? `${author.firstName} ${author.lastName}` : 'Staff', field: field.map((f) => ({ teamId: f.teamId, seed: f.seed })) };
}

function eventBody(_world: World, state: SeasonState, ev: CalendarEvent): string {
  switch (ev.id) {
    case 'practice': return 'Teams can hold official practices. The season opens in about five weeks.';
    case 'opening': return 'Every level tips off this week.';
    case 'conf-play': return 'Non-conference play is over for most of Division I. League games start now.';
    case 'selection-sunday': return 'The committee has picked and seeded 68 teams.';
    case 'final-four': return state.tourneys.ncaa ? `${state.tourneys.ncaa.site} hosts the national semifinals.` : '';
    case 'portal-open': return 'Players can enter the transfer portal for the next 15 days.';
    default: return longDate(ev.day);
  }
}

interface GameIndex { count: number; byDayHour: Map<string, SchedGame[]>; keyOf: Map<number, string> }
function indexGames(state: SeasonState): GameIndex {
  const byDayHour = new Map<string, SchedGame[]>();
  const keyOf = new Map<number, string>();
  for (const g of state.games) {
    const k = `${g.day}|${g.hour}`;
    (byDayHour.get(k) ?? byDayHour.set(k, []).get(k)!).push(g);
    keyOf.set(g.id, k);
  }
  return { count: state.games.length, byDayHour, keyOf };
}

/** A tournament game can be re-slotted once its teams are known; keep the index in step. */
function reindexGame(index: GameIndex, g: SchedGame | undefined): void {
  if (!g) return;
  const k = `${g.day}|${g.hour}`;
  const old = index.keyOf.get(g.id);
  if (old === k) return;
  if (old) { const arr = index.byDayHour.get(old); if (arr) { const i = arr.indexOf(g); if (i >= 0) arr.splice(i, 1); } }
  (index.byDayHour.get(k) ?? index.byDayHour.set(k, []).get(k)!).push(g);
  index.keyOf.set(g.id, k);
}

function eventsByHour(season: number): Map<string, CalendarEvent[]> {
  const m = new Map<string, CalendarEvent[]>();
  for (const e of calendarEvents(season)) {
    const k = `${e.day}|${e.hour}`;
    (m.get(k) ?? m.set(k, []).get(k)!).push(e);
  }
  return m;
}

// ---------- skip targets (2.02) ----------

export type SkipKind = 'hour' | 'day' | 'week' | 'next-game' | 'next-event' | 'regular-end' | 'selection' | 'season-end' | 'new-season';

/** Where a skip should end, as an absolute hour, and which stops apply. */
export function skipTarget(world: World, kind: SkipKind): { until: number; opts: AdvanceOptions } {
  const state = ensureSeason(world);
  const now = hourIndex(world.date);
  const cal = seasonCalendar(state.year);
  const at = (day: DayKey, hour: number) => hourIndex({ ...parseKey(day), hour });
  const today = dayKey(world.date);
  switch (kind) {
    case 'hour': return { until: now + 1, opts: {} };
    case 'day': return { until: at(addDays(today, 1), 9), opts: { stopOnEvents: true } };
    case 'week': return { until: at(addDays(today, 7), 9), opts: { stopOnEvents: true } };
    case 'next-game': {
      const f = state.followTeamId;
      const next = f ? state.games.filter((g) => !g.result && (g.homeId === f || g.awayId === f) && at(g.day, g.hour) > now).sort((a, b) => at(a.day, a.hour) - at(b.day, b.hour))[0] : undefined;
      if (!next) return { until: now + 24 * 7, opts: { stopOnEvents: true } };
      return { until: at(next.day, next.hour) + 3, opts: { stopAfterFollowedGame: true, stopOnEvents: true } };
    }
    case 'next-event': return { until: now + 24 * 120, opts: { stopOnEvents: true, stopAfterFollowedGame: true } };
    case 'regular-end': return { until: Math.max(now + 1, at(cal.regularEnd, 23)), opts: { stopOnCareer: true } };
    case 'selection': return { until: Math.max(now + 1, at(cal.selectionSunday, 19)), opts: { stopOnCareer: true } };
    case 'season-end': return { until: Math.max(now + 1, at(addDays(cal.title, 1), 13)), opts: { stopOnCareer: true } };
    case 'new-season': return { until: Math.max(now + 1, at(cal.rollover, 1)), opts: { stopOnCareer: true } };
  }
}

export function levelOf(world: World, teamId: string): Level { return world.teams[teamId].level; }
