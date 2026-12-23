import type { Level, Player, Team, World } from '../core/types';
import { hashString } from '../core/rng';
import { opt } from '../core/options';
import { stateEdge } from '../league/state';
import { addDays, seasonCalendar, weekday, type DayKey } from '../season/calendar';

/**
 * Rule sets by level (mechanics 7.08, 7.17, 7.21, 8.02, 8.08, 8.14, 8.19, 9.09, 9.10). D-I dates follow the
 * NCAA's 2026-27 men's basketball recruiting calendar, moved to match each season's own calendar.
 */

export type RuleSetId = 'd1-power' | 'd1-opt-in' | 'd1-other' | 'd2' | 'd3' | 'naia' | 'juco';

export interface RuleSet {
  id: RuleSetId;
  name: string;
  /** Can the school itself pay players? */
  schoolPay: boolean;
  /** Are there athletic scholarships? */
  scholarships: boolean;
  /** Outside (third-party) money compared with Division I. */
  outside: number;
  /** Does the clearinghouse review outside deals? */
  clearinghouse: boolean;
  /** Seasons a player may play. */
  seasons: number;
  /** Does sitting out a year save it? */
  redshirts: boolean;
  /** Does the NCAA D-I contact calendar apply? */
  contactCalendar: boolean;
  /** Players the staff wants on a roster. */
  target: number;
  summary: string;
}

const RULES: Record<RuleSetId, RuleSet> = {
  'd1-power': { id: 'd1-power', name: 'Division I, power conference', schoolPay: true, scholarships: true, outside: 1, clearinghouse: true, seasons: 5, redshirts: false, contactCalendar: true, target: 14, summary: 'The school pays players from its revenue-share pool, and outside deals go through the clearinghouse. Fifteen roster spots. Players get five seasons in five years.' },
  'd1-opt-in': { id: 'd1-opt-in', name: 'Division I, opted in to revenue sharing', schoolPay: true, scholarships: true, outside: 0.8, clearinghouse: true, seasons: 5, redshirts: false, contactCalendar: true, target: 14, summary: 'The school opted in to revenue sharing, with a small pool. Outside deals go through the clearinghouse. Fifteen roster spots. Players get five seasons in five years.' },
  'd1-other': { id: 'd1-other', name: 'Division I, not opted in', schoolPay: false, scholarships: true, outside: 0.6, clearinghouse: true, seasons: 5, redshirts: false, contactCalendar: true, target: 14, summary: 'No direct pay from the school. Local outside deals only, reviewed by the clearinghouse. Players get five seasons in five years.' },
  d2: { id: 'd2', name: 'Division II', schoolPay: false, scholarships: true, outside: 0.05, clearinghouse: false, seasons: 4, redshirts: true, contactCalendar: false, target: 15, summary: 'Partial scholarships and small local deals. Four seasons, with redshirts. Coaches may contact recruits at any time.' },
  d3: { id: 'd3', name: 'Division III', schoolPay: false, scholarships: false, outside: 0.01, clearinghouse: false, seasons: 4, redshirts: true, contactCalendar: false, target: 16, summary: 'No athletic scholarships and almost no outside money. You win recruits on academics, playing time and fit.' },
  naia: { id: 'naia', name: 'NAIA', schoolPay: false, scholarships: true, outside: 0.07, clearinghouse: false, seasons: 4, redshirts: true, contactCalendar: false, target: 15, summary: 'Partial scholarships and the loosest outside-deal rules. Four seasons, with redshirts. No recruiting calendar.' },
  juco: { id: 'juco', name: 'Junior college', schoolPay: false, scholarships: true, outside: 0.03, clearinghouse: false, seasons: 2, redshirts: true, contactCalendar: false, target: 14, summary: 'Two-year schools. Sophomores move on to four-year programs every spring, so half the roster turns over.' },
};

export function ruleSetFor(world: World, team: Team): RuleSet {
  const base = levelRules(world, team);
  // The NIL era slider (14.02) rolls the money back.
  const era = opt(world, 'nilEra');
  if (era >= 2 || base.outside === 0) return base;
  if (era === 1) return base.schoolPay ? { ...base, schoolPay: false, summary: `Schools do not pay players in this world. ${base.clearinghouse ? 'Outside deals go through the clearinghouse.' : 'Nobody reviews outside deals.'} Players get ${base.seasons} seasons.` } : base;
  return { ...base, schoolPay: false, outside: 0, clearinghouse: false, summary: `${base.scholarships ? 'Scholarships only.' : 'No athletic scholarships.'} Nobody gets paid in this world. Players get ${base.seasons} seasons.` };
}

function levelRules(world: World, team: Team): RuleSet {
  if (team.level !== 'D1') return RULES[({ D2: 'd2', D3: 'd3', NAIA: 'naia', JUCO: 'juco' } as const)[team.level as Exclude<Level, 'D1'>]];
  const tier = world.conferences[team.conferenceId]?.tier;
  if (tier === 'power') return current(world, team, RULES['d1-power']);
  // Opt-in status by school is an estimate: most upper mid-majors, some mid-majors, few low-majors.
  const odds = tier === 'high' ? 0.9 : tier === 'mid' ? 0.45 : 0.15;
  return current(world, team, RULES[(hashString(`optin:${team.id}`) % 1000) / 1000 < odds ? 'd1-opt-in' : 'd1-other']);
}

/** Division I rules as they stand this year, after any votes and state laws (1.20, 8.22). */
function current(world: World, team: Team, base: RuleSet): RuleSet {
  const r = world.life?.rules;
  if (!r) return base;
  const edge = stateEdge(world, team);
  if (edge === 1 && r.rosterD1 === 15 && r.seasons === 5 && r.clearinghouse !== 'off') return base;
  const count = ({ 14: 'Fourteen', 15: 'Fifteen', 16: 'Sixteen', 17: 'Seventeen' } as Record<number, string>)[r.rosterD1] ?? 'Fifteen';
  let summary = base.summary.replace('Fifteen roster spots.', `${count} roster spots.`);
  if (r.clearinghouse === 'off') summary = summary.replace(/ and outside deals go through the clearinghouse/, ' and nobody reviews outside deals anymore').replace(/Outside deals go through the clearinghouse/, 'Nobody reviews outside deals anymore').replace(/, reviewed by the clearinghouse/, ', and nobody reviews them anymore');
  if (r.seasons === 4) summary = summary.replace('Players get five seasons in five years.', 'Players who enroll now get four seasons.');
  if (edge > 1) summary += ' State law here lets donors do more.';
  return { ...base, clearinghouse: base.clearinghouse && r.clearinghouse !== 'off', seasons: r.seasons, target: Math.min(Math.max(base.target, r.rosterD1 - 2), r.rosterD1 - 1), outside: base.outside * edge, summary };
}

// ---------------- eligibility ----------------

const YEAR_INDEX = { FR: 0, SO: 1, JR: 2, SR: 3, GR: 4 } as const;

/**
 * Has he played his last season at this level? In Division I everyone still eligible after 2025-26 gets five
 * seasons in five years, so seniors can come back once. Elsewhere it is four seasons, plus a saved redshirt year.
 */
export function eligibilityDone(p: Player, level: Level): boolean {
  if (level === 'JUCO') return YEAR_INDEX[p.classYear] >= (p.redshirted ? 2 : 1);
  if (p.classYear === 'GR') return true;
  if (level === 'D1' && p.maxSeasons === 4 && p.classYear === 'SR') return !p.redshirted;
  if (p.classYear !== 'SR') return false;
  return level !== 'D1' && !p.redshirted;
}

export function seasonsLeft(p: Player, level: Level): number {
  if (level === 'JUCO') return Math.max(0, (p.redshirted ? 3 : 2) - YEAR_INDEX[p.classYear]);
  const last = (level === 'D1' && p.maxSeasons !== 4) || p.redshirted ? 5 : 4;
  return Math.max(0, last - YEAR_INDEX[p.classYear]);
}

// ---------------- contact calendar (7.08) ----------------

export type ContactPeriod = 'recruiting' | 'evaluation' | 'quiet' | 'dead';

const PERIOD_TEXT: Record<ContactPeriod, { name: string; text: string }> = {
  recruiting: { name: 'Recruiting period', text: 'Coaches can meet recruits and watch them play, on or off campus.' },
  evaluation: { name: 'Evaluation period', text: 'Coaches can watch recruits play, but not meet with them off campus.' },
  quiet: { name: 'Quiet period', text: 'In-person contact only on your campus. No watching games on the road.' },
  dead: { name: 'Dead period', text: 'No in-person contact and no visits. Calls and messages are fine.' },
};
export const periodText = (p: ContactPeriod) => PERIOD_TEXT[p];

/** Which Division I period a day falls in. Other levels have no calendar. */
export function contactPeriod(day: DayKey): ContactPeriod {
  const month = Number(day.slice(5, 7));
  const year = Number(day.slice(0, 4));
  const md = day.slice(5);
  const season = month >= 7 ? year : year - 1;
  const cal = seasonCalendar(season);
  const dow = weekday(day);
  if (month === 7) return (md >= '07-08' && md <= '07-18' && (dow === 4 || dow === 5 || dow === 6 || dow === 0)) ? 'evaluation' : md >= '07-19' && md <= '07-25' ? 'quiet' : 'dead';
  if (md >= '08-01' && md <= '08-19') return 'dead';
  if (md >= '08-20' && md <= '09-08') return 'quiet';
  if (day >= addDays(cal.earlySigning, -2) && day <= addDays(cal.earlySigning, 1)) return 'dead';
  if (md >= '12-24' && md <= '12-26') return 'dead';
  if (day >= addDays(cal.finalFour, -2) && day <= addDays(cal.title, 3)) return 'dead';
  if (month === 5 || month === 6) {
    if (md >= '05-28' && md <= '06-06') return 'dead';
    if ((dow === 5 || dow === 6 || dow === 0) && ((md >= '05-13' && md <= '05-17') || (md >= '06-10' && md <= '06-14') || (md >= '06-24' && md <= '06-28'))) return 'evaluation';
    return 'quiet';
  }
  return 'recruiting';
}

/** Next day the period changes, for the calendar page. */
export function periodRuns(from: DayKey, days: number): { period: ContactPeriod; from: DayKey; to: DayKey }[] {
  const out: { period: ContactPeriod; from: DayKey; to: DayKey }[] = [];
  let d = from;
  for (let i = 0; i < days; i++, d = addDays(d, 1)) {
    const p = contactPeriod(d);
    const last = out[out.length - 1];
    if (last && last.period === p) last.to = d; else out.push({ period: p, from: d, to: d });
  }
  return out;
}

/** Can staff call, text and message him yet? D-I waits for June 15 after sophomore year. */
export function canMessage(gradYear: number, day: DayKey, calendar: boolean): boolean {
  if (!calendar) return true;
  return day >= `${gradYear - 2}-06-15`;
}
/** Official visits open August 1 before junior year in high school. */
export const canVisitOfficially = (gradYear: number, day: DayKey, calendar: boolean) => !calendar || day >= `${gradYear - 2}-08-01`;

/** Signing windows (7.17). Players who commit outside them sign when the next one opens. */
export function signingOpen(day: DayKey, season: number): boolean {
  const cal = seasonCalendar(season);
  return (day >= cal.earlySigning && day <= addDays(cal.earlySigning, 7)) || (day >= cal.springSigning && day < cal.rollover);
}

/** NIL and revenue sharing: the national cap for one school, all sports (8.02). */
export function revenueCap(season: number, growth = 1): number {
  const start = 21_300_000;
  let cap = start;
  for (let y = 2027; y <= season; y++) cap *= 1 + ((y - 2025) % 3 === 0 ? 0.08 : 0.04) * growth; // recalculated every third year
  return cap;
}

export function retentionOpen(day: DayKey, season: number, lastGame: DayKey | null): boolean {
  const cal = seasonCalendar(season);
  return day > (lastGame ?? cal.regularEnd) && day > cal.regularEnd && day <= cal.portalCloses;
}
