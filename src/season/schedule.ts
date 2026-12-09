import type { ConferenceData, Level, SchedGame, SeasonState, Team, Tourney, World } from '../core/types';
import { Rng, clamp, hashString } from '../core/rng';
import { distanceMiles } from '../gen/geo';
import { addDays, daysBetween, seasonCalendar, weekday, type DayKey } from './calendar';

/**
 * Season schedule for every program (mechanics 2.06-2.11): conference round robins on a twice-a-week
 * rhythm, non-conference games by distance and prestige (guarantee games included), rivalry series,
 * Feast Week multi-team events, and game times with TV slots.
 */

interface LevelRules {
  total: number;
  confCap: number;
  nonconfStartOffset: number; // days relative to opening night
  confStart: (season: number) => DayKey;
  maxPerWeek: number;
}

export const RULES: Record<Level, LevelRules> = {
  D1: { total: 31, confCap: 20, nonconfStartOffset: 0, confStart: (y) => `${y}-12-30`, maxPerWeek: 3 },
  D2: { total: 27, confCap: 22, nonconfStartOffset: 5, confStart: (y) => `${y}-12-03`, maxPerWeek: 3 },
  D3: { total: 25, confCap: 18, nonconfStartOffset: 5, confStart: (y) => `${y}-12-03`, maxPerWeek: 3 },
  NAIA: { total: 29, confCap: 20, nonconfStartOffset: -7, confStart: (y) => `${y}-12-03`, maxPerWeek: 3 },
  JUCO: { total: 29, confCap: 16, nonconfStartOffset: -3, confStart: (y) => `${y}-12-03`, maxPerWeek: 3 },
};

/** Days off for the holidays at the lower levels (D-I plays straight through). */
const inHolidayBreak = (day: DayKey) => {
  const md = day.slice(5);
  return md >= '12-19' || md <= '01-01';
};

export function confGameTarget(conf: ConferenceData, n: number): number {
  if (n < 2 || conf.tourneyFormat === 'none') return 0;
  if (conf.level === 'D1') {
    if (conf.tier === 'power') return conf.id === 'sec' ? 18 : 20;
    return Math.min(2 * (n - 1), 18);
  }
  return Math.min(2 * (n - 1), RULES[conf.level].confCap);
}

/** Last regular-season day for a conference, before its tournament. */
export function confEndDay(conf: ConferenceData, season: number): DayKey {
  const c = seasonCalendar(season);
  if (conf.level === 'D1') return conf.tier === 'power' || conf.tier === 'high' ? c.regularEnd : addDays(c.regularEnd, -7);
  if (conf.level === 'D3') return addDays(c.selectionSunday, -21);
  return addDays(c.selectionSunday, -16);
}

const MTE_SITES = [
  'Maui', 'Nassau', 'Las Vegas', 'Orlando', 'Cancun', 'Myrtle Beach', 'Charleston', 'Fort Myers', 'Anaheim', 'Brooklyn',
  'Kansas City', 'Montego Bay', 'Grand Cayman', 'Naples', 'Destin', 'San Diego', 'Niceville', 'St. Thomas', 'Honolulu',
  'Atlantic City', 'Nashville', 'Phoenix', 'Daytona Beach', 'Fort Lauderdale', 'Henderson', 'Uncasville', 'Palm Springs',
  'Kissimmee', 'Sioux Falls', 'Belfast', 'Paradise Island', 'Punta Cana',
];
const MTE_NAMES = ['Invitational', 'Classic', 'Showcase', 'Tip-Off', 'Holiday Hoops', 'Challenge', 'Shootout', 'Legends Classic'];

export interface ScheduleOutput {
  games: SchedGame[];
  tourneys: Record<string, Tourney>;
  rivalries: SeasonState['rivalries'];
  nextGameId: number;
}

export function buildSchedule(world: World, rng: Rng, prevRivalries: SeasonState['rivalries'] = []): ScheduleOutput {
  const season = world.season;
  const cal = seasonCalendar(season);
  const teams = Object.values(world.teams);
  const games: SchedGame[] = [];
  let nextId = 1;
  const tourneys: Record<string, Tourney> = {};

  // Per-team bookkeeping.
  const days = new Map<string, Set<DayKey>>(); // team -> busy days
  const homeCount = new Map<string, number>();
  const played = new Map<string, Set<string>>(); // team -> opponents
  for (const t of teams) { days.set(t.id, new Set()); homeCount.set(t.id, 0); played.set(t.id, new Set()); }
  const busy = (id: string, d: DayKey) => days.get(id)!.has(d) || days.get(id)!.has(addDays(d, -1)) || days.get(id)!.has(addDays(d, 1));
  const add = (g: Omit<SchedGame, 'id'>): SchedGame => {
    const game = { ...g, id: nextId++ } as SchedGame;
    games.push(game);
    if (g.homeId) { days.get(g.homeId)!.add(g.day); if (!g.neutral) homeCount.set(g.homeId, homeCount.get(g.homeId)! + 1); }
    if (g.awayId) days.get(g.awayId)!.add(g.day);
    if (g.homeId && g.awayId) { played.get(g.homeId)!.add(g.awayId); played.get(g.awayId)!.add(g.homeId); }
    return game;
  };
  const school = (id: string) => world.schools[id];
  const miles = (a: string, b: string) => distanceMiles(school(a).lat, school(a).lon, school(b).lat, school(b).lon);

  // ---------- conference round robins (2.06) ----------
  const byConf = new Map<string, Team[]>();
  for (const t of teams) (byConf.get(t.conferenceId) ?? byConf.set(t.conferenceId, []).get(t.conferenceId)!).push(t);
  const confGames = new Map<string, number>();
  for (const [cid, members] of byConf) {
    const conf = world.conferences[cid];
    const target = confGameTarget(conf, members.length);
    if (!target) continue;
    const r = rng.fork(`conf:${cid}`);
    const ids = r.shuffle(members.map((m) => m.id));
    if (ids.length % 2) ids.push('');
    const n = ids.length;
    const base: [string, string][][] = [];
    const rot = [...ids];
    for (let round = 0; round < n - 1; round++) {
      const pairs: [string, string][] = [];
      for (let i = 0; i < n / 2; i++) {
        const a = rot[i];
        const b = rot[n - 1 - i];
        pairs.push(round % 2 === 0 ? [a, b] : [b, a]);
      }
      base.push(pairs);
      rot.splice(1, 0, rot.pop()!);
    }
    const rounds: [string, string][][] = [...base];
    for (let k = 0; rounds.length < target && k < base.length; k++) rounds.push(base[k].map(([a, b]) => [b, a]));
    // Spread rounds across the conference window on a two-games-a-week rhythm.
    const start = RULES[conf.level].confStart(season);
    const end = confEndDay(conf, season);
    const h = hashString(cid);
    const weekdays = conf.level === 'D1' ? [h % 2 ? 2 : 3, 6] : [3, 6];
    const slots: DayKey[] = [];
    for (let d = start; d <= end; d = addDays(d, 1)) {
      if (conf.level !== 'D1' && inHolidayBreak(d)) continue;
      if (weekdays.includes(weekday(d))) slots.push(d);
    }
    if (slots.length < rounds.length) {
      for (let d = start; d <= end && slots.length < rounds.length; d = addDays(d, 1)) {
        if ((weekday(d) === 4 || weekday(d) === 1) && !(conf.level !== 'D1' && inHolidayBreak(d))) slots.push(d);
      }
      slots.sort();
    }
    rounds.forEach((pairs, ri) => {
      const day = slots[Math.min(slots.length - 1, Math.floor((ri * slots.length) / rounds.length))];
      for (const [a, b] of pairs) {
        if (!a || !b) continue;
        add({ day, hour: 19, homeId: a, awayId: b, neutral: false, kind: 'conf' });
        confGames.set(a, (confGames.get(a) ?? 0) + 1);
        confGames.set(b, (confGames.get(b) ?? 0) + 1);
      }
    });
  }

  // ---------- Feast Week MTEs (2.08) ----------
  const d1 = teams.filter((t) => t.level === 'D1');
  const mteRng = rng.fork('mte');
  const mteTeams = mteRng.shuffle(d1.filter((t) => mteRng.chance(0.35 + t.prestige / 200))).slice(0, 8 * 22 + 4 * 6);
  mteTeams.sort((a, b) => b.prestige - a.prestige);
  const events: { size: 8 | 4; teams: Team[] }[] = [];
  for (let i = 0; i < 22; i++) events.push({ size: 8, teams: [] });
  for (let i = 0; i < 6; i++) events.push({ size: 4, teams: [] });
  // Snake draft so each event gets a mix of headliners and filler.
  let dir = 1;
  let ei = 0;
  for (const t of mteTeams) {
    let guard = 0;
    while ((events[ei].teams.length >= events[ei].size || events[ei].teams.some((x) => x.conferenceId === t.conferenceId)) && guard++ < events.length * 2) {
      ei += dir;
      if (ei >= events.length) { ei = events.length - 1; dir = -1; }
      if (ei < 0) { ei = 0; dir = 1; }
    }
    if (events[ei].teams.length < events[ei].size) events[ei].teams.push(t);
    ei += dir;
    if (ei >= events.length) { ei = events.length - 1; dir = -1; }
    if (ei < 0) { ei = 0; dir = 1; }
  }
  const sites = mteRng.shuffle([...MTE_SITES]);
  const mteDays = [addDays(cal.thanksgiving, -1), cal.thanksgiving, addDays(cal.thanksgiving, 2)];
  events.forEach((ev, i) => {
    if (ev.teams.length !== ev.size) return;
    const site = sites[i % sites.length];
    const id = `mte-${i}`;
    const name = `${site} ${MTE_NAMES[hashString(site) % MTE_NAMES.length]}`;
    const seeds = [...ev.teams].sort((a, b) => b.prestige - a.prestige).map((t, k) => ({ teamId: t.id, seed: k + 1 }));
    const tr = makeBracket({ id, name, kind: 'mte', level: 'D1', format: ev.size === 8 ? 'mte8' : 'mte4', seeds, days: ev.size === 8 ? mteDays : [mteDays[1], mteDays[2]], site, campus: false }, add);
    tourneys[id] = tr;
  });

  // ---------- rivalry series (2.09) ----------
  const rivalries: SeasonState['rivalries'] = prevRivalries.filter((r) => r.yearsLeft > 0 && world.teams[r.a] && world.teams[r.b] && world.teams[r.a].conferenceId !== world.teams[r.b].conferenceId);
  const inRivalry = new Set(rivalries.flatMap((r) => [r.a, r.b]));
  const rivRng = rng.fork('rivals');
  for (const t of [...d1].sort((a, b) => b.prestige - a.prestige)) {
    if (inRivalry.has(t.id)) continue;
    let best: Team | null = null;
    let bestD = Infinity;
    for (const o of d1) {
      if (o.id === t.id || inRivalry.has(o.id) || o.conferenceId === t.conferenceId) continue;
      const d = miles(t.id, o.id);
      const sameState = school(t.id).state === school(o.id).state;
      const ok = (d < 120 && o.prestige >= 30) || (sameState && d < 350 && t.prestige >= 50 && o.prestige >= 50);
      if (ok && d < bestD) { bestD = d; best = o; }
    }
    if (best && rivRng.chance(0.8)) {
      rivalries.push({ a: t.id, b: best.id, yearsLeft: rivRng.int(2, 4) });
      inRivalry.add(t.id);
      inRivalry.add(best.id);
    }
  }
  const nonconfNeed = new Map<string, number>();
  for (const t of teams) {
    nonconfNeed.set(t.id, RULES[t.level].total - (confGames.get(t.id) ?? 0));
  }
  for (const tr of Object.values(tourneys)) for (const s of tr.seeds) nonconfNeed.set(s.teamId, nonconfNeed.get(s.teamId)! - (tr.format === 'mte8' ? 3 : 2));
  // Rivalry games: a December weekend, home alternating by year.
  const rivDays = [addDays(cal.thanksgiving, 9), addDays(cal.thanksgiving, 16), addDays(cal.thanksgiving, 23)];
  for (const r of rivalries) {
    const homeFirst = (season + hashString(r.a + r.b)) % 2 === 0;
    const day = rivDays.find((d) => !busy(r.a, d) && !busy(r.b, d));
    if (!day) continue;
    add({ day, hour: 19, homeId: homeFirst ? r.a : r.b, awayId: homeFirst ? r.b : r.a, neutral: false, kind: 'nonconf' });
    nonconfNeed.set(r.a, nonconfNeed.get(r.a)! - 1);
    nonconfNeed.set(r.b, nonconfNeed.get(r.b)! - 1);
  }

  // ---------- non-conference matching (2.07) ----------
  const ncRng = rng.fork('nonconf');
  const cross: Record<Level, Partial<Record<Level, number>>> = {
    D1: { D1: 1, D2: 0.06, NAIA: 0.06, D3: 0.03 },
    D2: { D2: 1, NAIA: 0.35, D1: 0.05, D3: 0.05 },
    D3: { D3: 1, NAIA: 0.08, D2: 0.05 },
    NAIA: { NAIA: 1, D2: 0.35, D3: 0.1, D1: 0.04 },
    JUCO: { JUCO: 1 },
  };
  // Candidate lists: neighbors at the same level, a random spread, plus guarantee-game opponents.
  const byLevel: Record<string, Team[]> = {};
  for (const t of teams) (byLevel[t.level] ??= []).push(t);
  const candidates = new Map<string, string[]>();
  for (const t of teams) {
    const list: string[] = [];
    for (const [lv, w] of Object.entries(cross[t.level]) as [Level, number][]) {
      const pool = (byLevel[lv] ?? []).filter((o) => o.id !== t.id && o.conferenceId !== t.conferenceId);
      const near = [...pool].sort((a, b) => miles(t.id, a.id) - miles(t.id, b.id)).slice(0, Math.round(45 * w));
      list.push(...near.map((o) => o.id));
      for (let k = 0; k < Math.round(20 * w); k++) if (pool.length) list.push(ncRng.pick(pool).id);
      if (lv === 'D1' && t.level === 'D1' && t.prestige >= 55) {
        const low = pool.filter((o) => o.prestige <= 40);
        for (let k = 0; k < 30 && low.length; k++) list.push(ncRng.pick(low).id);
      }
    }
    candidates.set(t.id, [...new Set(list)]);
  }

  const ncDays: DayKey[] = [];
  const firstNc = addDays(cal.opening, Math.min(...Object.values(RULES).map((r) => r.nonconfStartOffset)));
  for (let d = firstNc; d < `${season + 1}-01-01`; d = addDays(d, 1)) ncDays.push(d);
  const windowFor = (t: Team): [DayKey, DayKey] => {
    const start = addDays(cal.opening, RULES[t.level].nonconfStartOffset);
    const end = t.level === 'D1' ? addDays(cal.confStart, -1) : `${season}-12-31`;
    return [start, end];
  };
  const homeNeed = (t: Team) => Math.ceil(RULES[t.level].total / 2);
  const isOpen = (t: Team, d: DayKey) => {
    const [s, e] = windowFor(t);
    if (d < s || d > e) return false;
    if (t.level !== 'D1' && d > `${season}-12-18` && d < `${season}-12-28`) return false;
    return !busy(t.id, d);
  };
  for (const day of ncDays) {
    const open = teams.filter((t) => nonconfNeed.get(t.id)! > 0 && isOpen(t, day));
    // Who should play today: those furthest behind their pace.
    const want = open.filter((t) => {
      const e = windowFor(t)[1];
      const left = Math.max(1, daysBetween(day, e) + 1);
      const need = nonconfNeed.get(t.id)!;
      return ncRng.chance(clamp((need * 2.6) / left, 0.05, 1));
    });
    ncRng.shuffle(want);
    const free = new Set(want.map((t) => t.id));
    for (const t of want) {
      if (!free.has(t.id)) continue;
      const cands = candidates.get(t.id)!.filter((o) => free.has(o) && !played.get(t.id)!.has(o));
      if (!cands.length) continue;
      let best = '';
      let bestScore = -Infinity;
      for (const o of cands) {
        const ot = world.teams[o];
        const d = miles(t.id, o);
        let score = -d / 300 + ncRng.next() * 1.5;
        if (ot.level !== t.level) score -= 1.5;
        if (t.level === 'D1' && ot.level === 'D1' && Math.abs(t.prestige - ot.prestige) > 25) score += 0.6;
        if (score > bestScore) { bestScore = score; best = o; }
      }
      if (!best) continue;
      const ot = world.teams[best];
      free.delete(t.id);
      free.delete(best);
      // Home: the bigger program buys the game, otherwise whoever needs home dates.
      let home: Team;
      const gap = t.prestige - ot.prestige + (t.level === 'D1' ? 30 : 0) - (ot.level === 'D1' ? 30 : 0);
      if (Math.abs(gap) > 20 && ncRng.chance(Math.abs(gap) > 35 ? 0.96 : 0.85)) home = gap > 0 ? t : ot;
      else home = homeNeed(t) - homeCount.get(t.id)! >= homeNeed(ot) - homeCount.get(ot.id)! ? t : ot;
      const away = home === t ? ot : t;
      add({ day, hour: 19, homeId: home.id, awayId: away.id, neutral: false, kind: 'nonconf' });
      nonconfNeed.set(t.id, nonconfNeed.get(t.id)! - 1);
      nonconfNeed.set(best, nonconfNeed.get(best)! - 1);
    }
  }

  // ---------- game times and TV (2.10) ----------
  assignSlots(world, games, rng.fork('tv'), games);
  return { games, tourneys, rivalries, nextGameId: nextId };
}

/** A game holds its TV window for about two hours, so one network can't start games closer than this. */
export const GAME_HOURS = 2;

/** Streaming services can carry any number of games at once; linear channels can't. */
const isLinear = (tv?: string) => !!tv && tv !== 'ESPN+' && tv !== 'Streaming';

/** Which hours each linear channel is booked on each day, per season (keyed by the season's games list). */
const books = new WeakMap<SchedGame[], Map<string, number[]>>();
function bookFor(all: SchedGame[]): Map<string, number[]> {
  let b = books.get(all);
  if (!b) {
    b = new Map();
    for (const g of all) if (isLinear(g.tv)) (b.get(`${g.day}|${g.tv}`) ?? b.set(`${g.day}|${g.tv}`, []).get(`${g.day}|${g.tv}`)!).push(g.hour);
    books.set(all, b);
  }
  return b;
}
function unbook(book: Map<string, number[]>, g: SchedGame) {
  if (!isLinear(g.tv)) return;
  const hs = book.get(`${g.day}|${g.tv}`);
  const i = hs ? hs.indexOf(g.hour) : -1;
  if (i >= 0) hs!.splice(i, 1);
}
const free = (book: Map<string, number[]>, day: string, tv: string, hour: number) =>
  !(book.get(`${day}|${tv}`) ?? []).some((h) => Math.abs(h - hour) < GAME_HOURS);

/**
 * Times and TV partners (2.10): big games in prime time on national TV, the rest on streaming.
 * `all` is every game of the season, so a channel never carries two games at once.
 * `minHour` keeps a re-slotted game from landing before its feeder games have finished.
 */
export function assignSlots(world: World, games: SchedGame[], rng: Rng, all: SchedGame[], minHour = 0): void {
  const book = bookFor(all);
  for (const g of games) {
    unbook(book, g);
    if (!g.homeId || !g.awayId) { g.hour = Math.max(g.hour || 19, minHour); g.tv = g.kind === 'ncaa' ? g.tv : undefined; continue; }
    const h = world.teams[g.homeId];
    const a = world.teams[g.awayId];
    const wd = weekday(g.day);
    const weekend = wd === 0 || wd === 6;
    const top = Math.min(h.prestige, a.prestige);
    const big = Math.max(h.prestige, a.prestige);
    let channels: string[];
    let hours: number[];
    let fallback: string | undefined;
    if (g.kind === 'ncaa') {
      // The tournament sets its own tip times; only the network moves, then the hour if all four are busy.
      channels = (g.round ?? 0) >= 5 ? ['TBS'] : (g.round ?? 0) >= 3 ? ['CBS', 'TBS'] : rng.shuffle(['CBS', 'TBS', 'TNT', 'truTV']);
      hours = [g.hour, g.hour + 1, g.hour + 2, g.hour + 3, g.hour - 1].filter((x) => x >= 11 && x <= 22);
      fallback = 'truTV';
    } else if (h.level !== 'D1') {
      channels = [h.level === 'JUCO' ? '' : 'Streaming'];
      hours = weekend ? [13, 14, 15, 16, 18] : [18, 19, 19, 20];
    } else {
      const conf = world.conferences[h.conferenceId];
      const partners = conf.mediaDeal ? conf.mediaDeal.split('/').map((x) => x.trim()).filter(Boolean) : [];
      const confNet = conf.tier === 'power' && g.kind === 'conf' ? `${conf.short} Network` : undefined;
      if (big >= 70 && top >= 45) {
        channels = rng.shuffle(partners.length ? [...partners] : ['ESPN', 'ESPN2', 'CBS', 'FOX']);
        if (!partners.length || partners.includes('ESPN')) channels.push('ESPN2', 'ESPNU');
        if (confNet) channels.push(confNet);
        hours = weekend ? [12, 14, 16, 18, 20] : [19, 21, 20, 18];
        fallback = 'ESPN+';
      } else if (big >= 50) {
        channels = confNet ? [confNet] : partners.length && big >= 60 ? rng.shuffle([...partners]) : ['ESPN+'];
        hours = weekend ? [12, 13, 14, 15, 16, 17, 18] : [18, 19, 20, 21];
        fallback = 'ESPN+';
      } else {
        channels = ['ESPN+'];
        hours = weekend ? [12, 13, 14, 15, 16, 17] : [18, 19, 19, 20];
      }
    }
    if (g.kind !== 'ncaa') hours = rng.shuffle([...hours]);
    hours = hours.filter((x) => x >= minHour);
    if (!hours.length) hours = [Math.min(23, minHour)];
    let done = false;
    for (const hr of hours) {
      for (const tv of channels) {
        if (isLinear(tv) && !free(book, g.day, tv, hr)) continue;
        g.hour = hr;
        g.tv = tv || undefined;
        done = true;
        break;
      }
      if (done) break;
    }
    if (!done) { g.hour = hours[0]; g.tv = fallback; }
    if (isLinear(g.tv)) (book.get(`${g.day}|${g.tv}`) ?? book.set(`${g.day}|${g.tv}`, []).get(`${g.day}|${g.tv}`)!).push(g.hour);
  }
}

/**
 * Builds a bracket and its first-round games. Later rounds are created now with empty teams and
 * filled as results come in (links say where each winner or loser goes).
 */
export function makeBracket(
  spec: {
    id: string; name: string; kind: Tourney['kind']; level: Level; format: Tourney['format']; seeds: { teamId: string; seed: number; region?: string }[];
    days: DayKey[]; site?: string; campus: boolean; conferenceId?: string; roundNames?: string[]; regions?: string[]; hour?: number;
  },
  add: (g: Omit<SchedGame, 'id'>) => SchedGame,
): Tourney {
  const tr: Tourney = {
    id: spec.id, name: spec.name, kind: spec.kind, level: spec.level, conferenceId: spec.conferenceId, rounds: [], roundDays: spec.days,
    roundNames: spec.roundNames ?? [], site: spec.site, campus: spec.campus, seeds: spec.seeds, format: spec.format, links: {}, regions: spec.regions,
  };
  const game = (round: number, home: string | null, away: string | null) =>
    add({ day: spec.days[Math.min(round, spec.days.length - 1)], hour: spec.hour ?? 19, homeId: home ?? '', awayId: away ?? '', neutral: !spec.campus, site: spec.site, kind: spec.kind, tourneyId: spec.id, round });
  const link = (from: SchedGame, to: SchedGame, side: 'h' | 'a', loser = false) => (tr.links[from.id] ??= []).push({ to: to.id, side, loser });

  if (spec.format === 'mte8' || spec.format === 'mte4') {
    const s = spec.seeds.map((x) => x.teamId);
    if (spec.format === 'mte4') {
      const r0 = [game(0, s[0], s[3]), game(0, s[1], s[2])];
      const fin = game(1, null, null);
      const third = game(1, null, null);
      link(r0[0], fin, 'h'); link(r0[1], fin, 'a'); link(r0[0], third, 'h', true); link(r0[1], third, 'a', true);
      tr.rounds = [r0.map((g) => g.id), [fin.id, third.id]];
      tr.roundNames = ['Semifinals', 'Final and third place'];
      return tr;
    }
    const r0 = [game(0, s[0], s[7]), game(0, s[3], s[4]), game(0, s[2], s[5]), game(0, s[1], s[6])];
    const r1 = [game(1, null, null), game(1, null, null), game(1, null, null), game(1, null, null)];
    link(r0[0], r1[0], 'h'); link(r0[1], r1[0], 'a'); link(r0[2], r1[1], 'h'); link(r0[3], r1[1], 'a');
    link(r0[0], r1[2], 'h', true); link(r0[1], r1[2], 'a', true); link(r0[2], r1[3], 'h', true); link(r0[3], r1[3], 'a', true);
    const r2 = [game(2, null, null), game(2, null, null), game(2, null, null), game(2, null, null)];
    link(r1[0], r2[0], 'h'); link(r1[1], r2[0], 'a'); link(r1[0], r2[1], 'h', true); link(r1[1], r2[1], 'a', true);
    link(r1[2], r2[2], 'h'); link(r1[3], r2[2], 'a'); link(r1[2], r2[3], 'h', true); link(r1[3], r2[3], 'a', true);
    tr.rounds = [r0, r1, r2].map((r) => r.map((g) => g.id));
    tr.roundNames = ['First round', 'Semifinals', 'Placement games'];
    return tr;
  }

  // Single elimination with byes for top seeds. Seeds sorted 1..n; bracket size = next power of two.
  const n = spec.seeds.length;
  let size = 1;
  while (size < n) size *= 2;
  const order = bracketOrder(size); // seed numbers in bracket line order
  const bySeed = new Map(spec.seeds.map((x) => [x.seed, x.teamId]));
  // Round 0 entries: pairs of lines. A missing seed is a bye: the other team advances straight on.
  type Entry = { team: string | null; from: SchedGame | null };
  let entries: Entry[] = order.map((sd) => ({ team: bySeed.get(sd) ?? null, from: null }));
  let round = 0;
  const roundGames: number[][] = [];
  const created: SchedGame[][] = [];
  while (entries.length > 1) {
    const next: Entry[] = [];
    const rg: number[] = [];
    const cg: SchedGame[] = [];
    for (let i = 0; i < entries.length; i += 2) {
      const a = entries[i];
      const b = entries[i + 1];
      const aEmpty = !a.team && !a.from;
      const bEmpty = !b.team && !b.from;
      if (aEmpty || bEmpty) { next.push(aEmpty ? b : a); continue; }
      const g = game(round, a.from ? null : a.team, b.from ? null : b.team);
      if (a.from) link(a.from, g, 'h');
      if (b.from) link(b.from, g, 'a');
      rg.push(g.id);
      cg.push(g);
      next.push({ team: null, from: g });
    }
    if (rg.length) { roundGames.push(rg); created.push(cg); round++; }
    entries = next;
  }
  // Re-date rounds now that byes may have removed some.
  tr.rounds = roundGames;
  tr.roundDays = roundGames.map((_, i) => spec.days[Math.max(0, spec.days.length - roundGames.length + i)] ?? spec.days[spec.days.length - 1]);
  created.forEach((cg, i) => { for (const g of cg) { g.day = tr.roundDays[i]; g.round = i; } });
  return tr;
}

/** Standard bracket line order: 1, 16, 8, 9, 5, 12, 4, 13, ... for any power of two. */
export function bracketOrder(size: number): number[] {
  let order = [1];
  while (order.length < size) {
    const n = order.length * 2;
    order = order.flatMap((s) => [s, n + 1 - s]);
  }
  return order;
}
