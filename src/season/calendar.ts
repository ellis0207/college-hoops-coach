import type { GameDate } from '../core/types';

/**
 * Real season calendar (mechanics 2.01, 2.04, 2.05). Dates follow the NCAA pattern each year:
 * opening Monday in early November, conference play from late December, Selection Sunday in mid
 * March, the Final Four three weeks later. All math is in UTC days so time zones never shift a date.
 */

export type DayKey = string; // 'YYYY-MM-DD'

export const toUtc = (d: { year: number; month: number; day: number }) => Date.UTC(d.year, d.month - 1, d.day);
export const keyOf = (d: { year: number; month: number; day: number }): DayKey =>
  `${d.year}-${String(d.month).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
export function fromUtc(ms: number): { year: number; month: number; day: number } {
  const d = new Date(ms);
  return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, day: d.getUTCDate() };
}
export const DAY_MS = 86_400_000;
export function addDays(key: DayKey, n: number): DayKey {
  const [y, m, d] = key.split('-').map(Number);
  return keyOf(fromUtc(Date.UTC(y, m - 1, d) + n * DAY_MS));
}
export function dayKey(date: GameDate): DayKey { return keyOf(date); }
export function parseKey(key: DayKey) { const [year, month, day] = key.split('-').map(Number); return { year, month, day }; }
export const weekday = (key: DayKey) => new Date(toUtc(parseKey(key))).getUTCDay(); // 0 Sun
export const daysBetween = (a: DayKey, b: DayKey) => Math.round((toUtc(parseKey(b)) - toUtc(parseKey(a))) / DAY_MS);

/** Absolute hour count, for comparing and stepping a GameDate. */
export const hourIndex = (d: GameDate) => toUtc(d) / 3_600_000 + d.hour;
export function fromHourIndex(h: number): GameDate {
  const day = Math.floor(h / 24);
  const ymd = fromUtc(day * DAY_MS);
  return { ...ymd, hour: h - day * 24 };
}

function nthWeekday(year: number, month: number, dow: number, n: number): DayKey {
  const first = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const day = 1 + ((dow - first + 7) % 7) + (n - 1) * 7;
  return keyOf({ year, month, day });
}

export interface SeasonCalendar {
  season: number;
  practiceStart: DayKey;
  earlySigning: DayKey;
  opening: DayKey;
  thanksgiving: DayKey;
  confStart: DayKey;
  regularEnd: DayKey; // last day of D-I regular season (the Sunday 8 days before Selection Sunday)
  selectionSunday: DayKey;
  firstFour: DayKey;
  firstRound: DayKey;
  sweet16: DayKey;
  finalFour: DayKey;
  title: DayKey;
  portalOpens: DayKey;
  portalCloses: DayKey;
  springSigning: DayKey;
  draftWithdrawal: DayKey;
  draft: DayKey;
  rollover: DayKey; // July 1: next season begins
}

export function seasonCalendar(season: number): SeasonCalendar {
  const y = season;
  const y1 = season + 1;
  // Selection Sunday: the Sunday from March 11-17.
  const selectionSunday = nthWeekday(y1, 3, 0, 2) < `${y1}-03-11` ? nthWeekday(y1, 3, 0, 3) : nthWeekday(y1, 3, 0, 2);
  const title = addDays(selectionSunday, 22);
  return {
    season,
    practiceStart: `${y}-09-28`,
    earlySigning: nthWeekday(y, 11, 3, 2),
    opening: nthWeekday(y, 11, 1, 1),
    thanksgiving: nthWeekday(y, 11, 4, 4),
    confStart: `${y}-12-30`,
    regularEnd: addDays(selectionSunday, -8),
    selectionSunday,
    firstFour: addDays(selectionSunday, 2),
    firstRound: addDays(selectionSunday, 4),
    sweet16: addDays(selectionSunday, 11),
    finalFour: addDays(selectionSunday, 20),
    title,
    portalOpens: addDays(title, 1),
    portalCloses: addDays(title, 15),
    springSigning: nthWeekday(y1, 4, 3, 3),
    draftWithdrawal: `${y1}-05-27`,
    draft: nthWeekday(y1, 6, 3, 4),
    rollover: `${y1}-07-01`,
  };
}

export interface CalendarEvent {
  day: DayKey;
  hour: number;
  id: string;
  title: string;
  /** Auto-stop when skipping time (2.03). */
  stop: boolean;
}

/** Fixed events of the year (2.05 offseason windows included). Polls are added by the season. */
export function calendarEvents(season: number): CalendarEvent[] {
  const c = seasonCalendar(season);
  const ev = (day: DayKey, hour: number, id: string, title: string, stop = true): CalendarEvent => ({ day, hour, id, title, stop });
  return [
    ev(c.practiceStart, 8, 'practice', 'Official practice begins'),
    ev(c.earlySigning, 9, 'early-signing', 'Early signing period opens', false),
    ev(c.opening, 9, 'opening', 'Opening night of the season'),
    ev(c.thanksgiving, 9, 'feast-week', 'Feast Week tournaments', false),
    ev(c.confStart, 9, 'conf-play', 'Conference play begins'),
    ev(addDays(c.regularEnd, 1), 9, 'conf-tourneys', 'Major conference tournaments begin'),
    ev(c.selectionSunday, 18, 'selection-sunday', 'Selection Sunday: the NCAA Tournament field is revealed'),
    ev(c.firstFour, 17, 'first-four', 'First Four in Dayton'),
    ev(c.firstRound, 11, 'first-round', 'NCAA Tournament first round'),
    ev(c.sweet16, 18, 'sweet-16', 'Sweet 16'),
    ev(c.finalFour, 17, 'final-four', 'Final Four'),
    ev(c.title, 20, 'title-game', 'National championship game'),
    ev(c.portalOpens, 9, 'portal-open', 'Transfer portal window opens'),
    ev(c.portalCloses, 23, 'portal-close', 'Transfer portal window closes', false),
    ev(c.springSigning, 9, 'spring-signing', 'Spring signing period opens', false),
    ev(c.draftWithdrawal, 17, 'draft-withdrawal', 'NBA Draft withdrawal deadline', false),
    ev(c.draft, 20, 'draft', 'NBA Draft', false),
    ev(c.rollover, 0, 'new-season', 'A new season begins'),
  ];
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function longDate(key: DayKey): string {
  const d = parseKey(key);
  return `${DAYS[weekday(key)]}, ${MONTHS[d.month - 1]} ${d.day}, ${d.year}`;
}
export function shortDate(key: DayKey): string {
  const d = parseKey(key);
  return `${MONTHS[d.month - 1].slice(0, 3)} ${d.day}`;
}
export function hourText(h: number): string {
  if (h === 0) return 'midnight';
  if (h === 12) return 'noon';
  return h < 12 ? `${h} a.m.` : `${h - 12} p.m.`;
}
