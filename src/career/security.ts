import { opt } from '../core/options';
import type { AdminPerson, CareerGoal, Team, UserCareer, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { gpaOf } from '../roster/locker';
import { seasonCalendar, weekday } from '../season/calendar';
import { notify } from '../season/inbox';
import { banFor } from '../league/state';
import { recordNow } from '../season/standings';
import { boosterRel } from './dept';
import { fireUser } from './jobs';
import { recordSeason, seasonRow } from './legacy';
import { coachTrait, last, name, nudge, userCoach, userOf, userTeam } from './people';
import { GOAL_TEXT, RUNG_PCT, goalRung, seasonResults, type TeamResult } from './results';
import { pushScene } from './scenes';

/** What your bosses expect, how they feel about you, and what happens when it goes wrong (11.13, 12.12, 12.16). All hidden. */

const SIDE_TEXT: Record<CareerGoal['side'], string> = {
  grades: 'Keep the players in class. A bad semester gets noticed upstairs.',
  image: 'Keep the program out of the headlines for the wrong reasons.',
  gate: 'Put people in the seats. Empty rows look bad on television and worse on a budget.',
  budget: 'Money is tight. Stay inside what you are given.',
  none: '',
};

/** Set this year's expectations and put the AD on your calendar (11.13). */
export function setGoal(world: World, season: number, quiet = false): void {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t) return;
  const ad = world.admins[t.adId];
  const tenure = season - u.hired;
  let rung = goalRung(world, t);
  if (tenure <= 0) rung -= rung >= 5 ? 1 : rung >= 2 ? 1 : 0;
  if (tenure >= 3 && (ad?.personality.ambition ?? 10) >= 15) rung += 1;
  if (banFor(world, t.id, season)) rung = Math.min(rung, 3);
  rung = clamp(rung, 0, 8);
  const side: CareerGoal['side'] = ad?.priority === 'academics' ? 'grades' : ad?.priority === 'image' ? 'image' : ad?.priority === 'finances' ? 'gate' : ad?.priority === 'football' ? 'budget' : 'none';
  u.goal = { season, rung, text: GOAL_TEXT[rung], side };
  if (!quiet) pushScene(world, { kind: 'goals', personId: t.adId, title: `${last(ad)} wants to go over the season` });
}
export const goalSideText = (g: CareerGoal) => SIDE_TEXT[g.side];

/** Every Monday in season: the pressure builds or eases, and people start talking. */
export function pressureWeek(world: World, day: string): void {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t || !u.goal) return;
  const cal = seasonCalendar(world.season);
  const rng = new Rng(`pressure:${world.seed}:${day}`);
  if (day < `${world.season}-12-07` || day > cal.regularEnd) return;
  const r = recordNow(world, t.id);
  const gp = r.w + r.l;
  if (gp < 8) return;
  const gap = r.w / gp - RUNG_PCT[clamp(u.goal.rung, 0, 8)];
  const heat = opt(world, 'security');
  u.security = nudge(u.security, clamp(gap * 9, -2.4, 0.9) * (gap < 0 ? heat : 1));
  u.ad = nudge(u.ad, clamp(gap * 5, -1.2, 0.9));
  const st = world.seasonState!;
  const n = Math.round((Date.parse(day) - Date.parse(`${world.season}-12-07`)) / 604_800_000);
  if (gap < -0.16 && n % 3 === 0) {
    const media = pressVoice(world, t, rng);
    const lines = u.security < 25
      ? [`"At some point the athletic department has to ask whether this is working," ${media} wrote.`, `Callers on the postgame show want a change. ${media} says the donors are asking too.`, `Someone put up a billboard near campus. It is about you, and it is not kind.`]
      : [`"This is not what anyone signed up for," ${media} wrote after another loss.`, `Fans booed on the way to halftime. ${media} asked how long the patience lasts.`, `${media} has started a weekly segment about what is wrong with the program.`];
    notify(st, world.date, { kind: 'career', teamId: t.id, title: u.security < 25 ? 'The noise is getting louder' : 'Questions about the season', body: rng.pick(lines).replace(/(^|\. )the local/, '$1The local') });
    if (u.security < 34 && !u.scenes.some((x) => x.kind === 'pressure')) pushScene(world, { kind: 'pressure', personId: t.adId, title: `${last(world.admins[t.adId])} asked to see you` });
  } else if (gap > 0.14 && n % 5 === 2) {
    notify(st, world.date, { kind: 'career', teamId: t.id, title: 'People are noticing', body: rng.pick([`"Whatever they are paying, it is not enough," ${pressVoice(world, t, rng)} wrote.`, 'The student section has your face on a stick.', `${last(world.admins[t.adId])} stopped by practice just to watch.`]) });
  }
  // The rare change before March (12.03).
  if (weekday(day) === 1 && day > `${world.season + 1}-01-20` && u.security < 7 && gap < -0.25 && world.season > u.hired && rng.chance(0.12 * heat)) fireUser(world, 'midseason');
}

function pressVoice(world: World, t: Team, rng: Rng): string {
  const beat = Object.values(world.media).filter((m) => m.beatTeamIds.includes(t.id));
  return beat.length ? name(rng.pick(beat)) : 'the local paper';
}

function sideMet(world: World, t: Team, u: UserCareer, g: CareerGoal): boolean | null {
  if (g.side === 'none') return null;
  if (g.side === 'grades') { const ps = t.playerIds.map((id) => world.players[id]).filter(Boolean); return ps.length ? ps.reduce((a, p) => a + gpaOf(p), 0) / ps.length > 2.75 : null; }
  if (g.side === 'image') return !t.program?.sanction && (u.worked.trouble ?? 0) < 3;
  if (g.side === 'gate') { const x = t.dept?.gate; return x?.games ? x.fans / x.seats > 0.52 : null; }
  return (t.program?.money.fined ?? 0) === 0 && (u.worked.politics ?? 0) < 4;
}

export type Verdict = 'beat' | 'met' | 'missed';
export const verdictOf = (g: CareerGoal, r: TeamResult): Verdict => (r.rung > g.rung ? 'beat' : r.rung === g.rung ? 'met' : 'missed');

/** The season is over. The AD decides what comes next. */
export function reviewSeason(world: World): void {
  const u = userOf(world);
  const t = userTeam(world);
  const c = userCoach(world);
  if (!u || !t || !c || !u.goal || u.goal.met !== undefined || u.goal.season !== world.season) return;
  const r = seasonResults(world, world.seasonState!).get(t.id)!;
  const g = u.goal;
  const ad = world.admins[t.adId];
  const v = verdictOf(g, r);
  g.met = v !== 'missed';
  const rec = recordNow(world, t.id);
  const miss = g.rung - r.rung;
  const tenure = world.season - u.hired;
  const patience = ad?.personality.patience ?? 10;
  const near = v === 'missed' && rec.w / Math.max(1, rec.w + rec.l) > RUNG_PCT[g.rung];
  const heat = opt(world, 'security');
  u.security = nudge(u.security, v === 'missed' ? -heat * miss * (15 - patience * 0.35) * (tenure <= 0 ? 0.45 : tenure === 1 ? 0.75 : 1) * (near ? 0.55 : 1) : 9 + (r.rung - g.rung) * 7 + (r.champion ? 25 : 0));
  u.ad = nudge(u.ad, v === 'missed' ? -miss * 3 : 5 + (r.rung - g.rung) * 2);
  u.president = nudge(u.president, v === 'missed' ? -miss : 3);
  const side = sideMet(world, t, u, g);
  if (side !== null) { u.ad = nudge(u.ad, side ? 3 : -4); u.security = nudge(u.security, side ? 2 : -3); }
  settlePromises(world, t, r);
  recordSeason(world, v);
  const donors = donorPressure(world, t);
  const owed = u.contract ? u.contract.salary * u.contract.years * u.contract.guarantee : 0;
  const line = (heat - 1) * 9 + 21 - (patience - 10) * 0.7 + donors - (tenure <= 0 ? 16 : tenure === 1 ? 6 : 0) - clamp(owed / Math.max(1, (t.dept?.ops ?? 1) * 14), 0, 6);
  const c2 = coachTrait(ad ?? c, 'temper');
  if (heat && (u.security < line || ((u.contract?.years ?? 1) <= 0 && u.security < 40))) { fireUser(world, 'season'); return; }
  pushScene(world, { kind: 'review', personId: t.adId, title: `End-of-season meeting with ${last(ad)}`, data: { verdict: v, mood: u.security > 68 ? 'happy' : u.security > 40 ? 'fine' : c2 > 12 ? 'angry' : 'cold' } });
}

/** Unhappy donors with loud voices move the line (10.16, 12.02). */
function donorPressure(world: World, t: Team): number {
  let p = 0;
  for (const id of t.boosterIds) {
    const b: AdminPerson | undefined = world.admins[id];
    if (!b) continue;
    const rel = boosterRel(world, id);
    if (rel < 35) p += ((35 - rel) / 35) * (b.personality.meddling / 20) * 4;
    else if (rel > 70) p -= ((rel - 70) / 30) * (b.personality.meddling / 20) * 2.5;
  }
  return clamp(p, -5, 8);
}

/** Promises made in interviews and at the contract table come due (12.07, 8.23). */
export function settlePromises(world: World, t: Team, r: TeamResult): void {
  const u = userOf(world)!;
  const row = seasonRow(world, t.id);
  for (const p of u.promises) {
    if (p.status !== 'open' || p.teamId !== t.id || p.by !== 'you') continue;
    const done = p.kind === 'conf-title' ? r.confTitle || r.confTourney : p.kind === 'tourney' ? r.run > 0 : p.kind === 'title-run' ? r.finalFour : p.kind === 'winning' ? row.w > row.l : p.kind === 'crowds' ? (t.dept?.gate.games ? t.dept.gate.fans / t.dept.gate.seats > 0.7 : false) : p.kind === 'grades' ? sideMet(world, t, u, { season: 0, rung: 0, text: '', side: 'grades' }) !== false : p.kind === 'roster-spend' ? (t.program?.money.fined ?? 0) === 0 : false;
    const always = p.kind === 'grades' || p.kind === 'roster-spend';
    if (done && !always) { p.status = 'kept'; u.security = nudge(u.security, 5); u.ad = nudge(u.ad, 4); notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: 'You kept your word', body: `You promised it when you took the job: ${p.text.toLowerCase()} People remember that.` }); }
    else if (p.season <= world.season || (always && !done)) {
      p.status = done ? 'kept' : 'broken';
      if (!done) { u.security = nudge(u.security, -9); u.ad = nudge(u.ad, -7); notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: 'A promise you made has not happened', body: `When you took the job you said: "${p.text}" ${last(world.admins[t.adId])} brought it up.` }); }
    }
  }
}

/** How the job feels, from what people say. Never a number (12.12). */
export function securityWords(world: World): string {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t) return 'You are between jobs.';
  const ad = last(world.admins[t.adId]);
  const s = u.security;
  if (s >= 80) return `You could run for mayor. ${ad} returns your calls before the first ring ends.`;
  if (s >= 62) return `${ad} is happy with where this is going.`;
  if (s >= 44) return `Things are fine. ${ad} is polite, busy, and watching.`;
  if (s >= 28) return `${ad} has been short with you lately. Donors have gone quiet.`;
  if (s >= 14) return `People stop talking when you walk into the athletic department.`;
  return `Reporters have started asking ${ad} about the size of your buyout.`;
}

export function adWords(world: World): string {
  const u = userOf(world)!;
  const ad = world.admins[userTeam(world)?.adId ?? ''];
  const r = u.ad;
  return r >= 78 ? `${last(ad)} would go to the wall for you.` : r >= 60 ? `You and ${last(ad)} get along.` : r >= 42 ? `You and ${last(ad)} have a working relationship.` : r >= 25 ? `${last(ad)} keeps the meetings short.` : `You and ${last(ad)} mostly talk through other people.`;
}

const PRIORITY: Record<string, string> = { winning: 'cares about banners first', academics: 'reads the grade report before the box score', finances: 'thinks in budgets', image: 'worries about how things look', football: 'came up through football, and it shows' };
/** Who your boss is (10.14, 10.15). */
export function adminWords(p?: AdminPerson): string {
  if (!p) return '';
  const x = p.personality;
  const bits = [PRIORITY[p.priority] ?? 'keeps their cards close'];
  if (x.patience >= 15) bits.push('gives people time'); else if (x.patience <= 6) bits.push('does not wait long for results');
  if (x.meddling >= 15) bits.push('has opinions about your rotation'); else if (x.meddling <= 5) bits.push('stays out of your way');
  if (x.ego >= 16) bits.push('likes credit');
  if (x.integrity >= 16) bits.push('has no patience for shortcuts');
  const s = bits.length > 1 ? `${bits.slice(0, -1).join(', ')} and ${bits[bits.length - 1]}` : bits[0];
  return `${s[0].toUpperCase()}${s.slice(1)}.`;
}
