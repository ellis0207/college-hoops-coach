import type { Coach, PendingTalk, Player, ProgramState, SchedGame, Suitor, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { overall } from '../gen/player';
import { addDays, dayKey, daysBetween, longDate, shortDate, weekday, type DayKey } from '../season/calendar';
import { notify } from '../season/inbox';
import { askingPrice, freshMoney, hash01, teamQuality, type ContractTerms } from './market';
import {
  homeOf, influencerOf, isInternational, nationalRanks, nm, openFile, openMarket, pull, regionOf, returningPlayers, uncommit, type Market,
} from './recruiting';
import { canMessage, canVisitOfficially, contactPeriod, ruleSetFor, type ContactPeriod } from './rules';
import { distanceMiles } from '../gen/geo';
import { homeTies, hoursExtra } from '../career/effects';

/**
 * Your side of roster building: weekly hours, the board, contact, visits, offers and the staff who do it
 * for you (7.02, 7.06-7.10, 7.14, 7.22, 7.23, 7.25, 7.26). AI programs use the same market without the desk work.
 */

/** The team you run, or null. */
export const myTeam = (world: World): Team | null => (world.seasonState?.followTeamId ? world.teams[world.seasonState.followTeamId] : null);

export function ensureProgram(world: World, teamId: string): ProgramState {
  const t = world.teams[teamId];
  if (t.program) return t.program;
  const s = world.schools[t.schoolId];
  const staff = t.staffIds.map((id) => world.coaches[id]).filter((c) => c && (c.role === 'ASSOC' || c.role === 'AC'));
  const money = freshMoney(world, t);
  t.program = {
    board: [], delegate: { recruiting: true, contracts: true, locker: false },
    hours: { week: mondayOf(dayKey(world.date)), used: 0, counts: {} },
    rel: {}, scout: {}, visits: [],
    pipelines: { [regionOfState(s.state)]: 35, [s.state]: 45 },
    regions: Object.fromEntries(staff.map((c) => [c.id, regionOfState(c.hometown.state || s.state)])),
    promises: [], heat: 0, trust: 70, money, captains: [], chemistry: 50, tutoring: 1, seen: {}, talks: {}, pending: [], nextTalkId: 1, apr: 0.75,
  };
  for (const [k, v] of Object.entries(homeTies(world, t))) t.program.pipelines[k] = Math.min(100, (t.program.pipelines[k] ?? 0) + v);
  for (const id of t.playerIds) if (world.players[id]) t.program.rel[id] = 45 + Math.round(hash01(`rel:${id}`) * 25);
  return t.program;
}

function regionOfState(code: string): string {
  return regionOf({ hometown: { state: code, city: '', country: 'USA' } } as Player);
}

export function mondayOf(day: DayKey): DayKey { return addDays(day, -((weekday(day) + 6) % 7)); }

// ---------------- hours (7.06) ----------------

const ROLE_HOURS: Partial<Record<Coach['role'], number>> = { ASSOC: 10, AC: 8, DBO: 3, GM: 5, ANALYST: 3, VIDEO: 2, GA: 2 };

export function weeklyHours(world: World, t: Team): number {
  const pr = t.program;
  let h = 14 + t.staffIds.reduce((a, id) => a + (ROLE_HOURS[world.coaches[id]?.role] ?? 0), 0);
  h += hoursExtra(world, t);
  h -= (pr?.tutoring ?? 0) * 2;
  if (pr?.sanction && pr.sanction.until >= dayKey(world.date)) h *= 0.6;
  return Math.round(h);
}

export function hoursLeft(world: World, t: Team): number {
  const pr = t.program!;
  const week = mondayOf(dayKey(world.date));
  if (pr.hours.week !== week) pr.hours = { week, used: 0, counts: {} };
  return weeklyHours(world, t) - pr.hours.used;
}

export function spend(world: World, t: Team, hours: number): boolean {
  if (hoursLeft(world, t) < hours) return false;
  t.program!.hours.used += hours;
  return true;
}

// ---------------- actions (7.07) ----------------

export type ActionId =
  | 'text' | 'dm' | 'letter' | 'call' | 'influencer' | 'film' | 'watch' | 'event' | 'school-visit' | 'home-visit' | 'negative' | 'gift' | 'illegal-visit';

export interface ActionDef {
  id: ActionId; name: string; hours: number; blurb: string;
  /** What the calendar has to allow. */
  needs: 'nothing' | 'message' | 'off-campus' | 'evaluate';
  risky?: boolean;
}

export const ACTIONS: ActionDef[] = [
  { id: 'text', name: 'Text him', hours: 0.5, needs: 'message', blurb: 'Quick and easy. Too many in a week gets old.' },
  { id: 'dm', name: 'Message on social media', hours: 0.5, needs: 'message', blurb: 'React to his clips. Works on players who live online.' },
  { id: 'letter', name: 'Send a handwritten letter', hours: 0.5, needs: 'nothing', blurb: 'Old-school. Allowed at any age, and families remember it.' },
  { id: 'call', name: 'Call him', hours: 1, needs: 'message', blurb: 'A real conversation. The backbone of recruiting.' },
  { id: 'influencer', name: 'Call the people around him', hours: 1, needs: 'message', blurb: 'Parents, coaches and handlers. Someone else may be making this decision.' },
  { id: 'film', name: 'Study his film', hours: 1, needs: 'nothing', blurb: 'Sharpens your read on him from the office.' },
  { id: 'watch', name: 'Watch him play', hours: 4, needs: 'evaluate', blurb: 'The best read you can get, and he sees you in the gym.' },
  { id: 'event', name: 'Work a travel-ball event', hours: 8, needs: 'evaluate', blurb: 'See everyone on your board from his region, and build ties there.' },
  { id: 'school-visit', name: 'Visit his school', hours: 4, needs: 'off-campus', blurb: 'Time with him and his high school coach.' },
  { id: 'home-visit', name: 'Visit his home', hours: 6, needs: 'off-campus', blurb: 'Sit at the kitchen table with the whole family.' },
  { id: 'negative', name: 'Go negative on the leader', hours: 1, needs: 'message', blurb: 'Tell him what the other school is hiding. It can backfire.' },
  { id: 'illegal-visit', name: 'Meet him when you should not', hours: 3, needs: 'nothing', risky: true, blurb: 'A "chance" meeting outside the rules. Works well. So does the NCAA.' },
  { id: 'gift', name: 'Take care of the family', hours: 1, needs: 'nothing', risky: true, blurb: 'Improper benefits. A big push, and a big problem if it comes out.' },
];

export function periodNow(world: World, t: Team): ContactPeriod {
  return ruleSetFor(world, t).contactCalendar ? contactPeriod(dayKey(world.date)) : 'recruiting';
}

/** Why an action can't happen today, or null. */
export function blocked(world: World, t: Team, p: Player, a: ActionDef): string | null {
  const day = dayKey(world.date);
  const cal = ruleSetFor(world, t).contactCalendar;
  const period = periodNow(world, t);
  if (p.recruit?.signed) return 'He has already signed.';
  if (hoursLeft(world, t) < a.hours) return 'Not enough hours left this week.';
  const inCollege = p.status === 'college';
  if (inCollege && p.recruit?.kind !== 'portal' && p.recruit?.kind !== 'juco') return 'He is on another roster.';
  if (a.needs === 'message' && !inCollege && !canMessage(p.gradYear, day, cal)) return 'Too young. Calls and texts open June 15 after his sophomore year.';
  if (a.needs === 'off-campus') {
    if (!inCollege && !canVisitOfficially(p.gradYear, day, cal)) return 'Too young for in-person contact.';
    if (period !== 'recruiting') return `Not during a ${period} period.`;
  }
  if (a.needs === 'evaluate') {
    if (p.recruit?.kind === 'portal') return 'His season is over. Study the film.';
    if (period === 'dead' || period === 'quiet') return `Not during a ${period} period.`;
  }
  return null;
}

/** Put your school on his list if it isn't already. */
export function ensureSuitor(world: World, t: Team, p: Player): Suitor {
  const day = dayKey(world.date);
  if (!p.recruit) {
    const m = openMarket(world, day, `file:${p.id}`);
    const rank = nationalRanks(world, p.gradYear).get(p.id) ?? 4000;
    const expects = teamQuality(m.ladder[clamp(m.ladder.length - 1 - Math.floor(rank / 3), 0, m.ladder.length - 1)]);
    openFile(m, p, 'hs', expects, `${p.gradYear - 1}-10-${String(10 + (rank % 18)).padStart(2, '0')}`);
  }
  const f = p.recruit!;
  if (!f.suitors[t.id]) {
    const pr = ensureProgram(world, t.id);
    const pipe = pipelineStrength(world, pr, p);
    f.suitors[t.id] = { i: Math.round(8 + pipe * 0.18) };
    pr.rel[p.id] ??= Math.round(8 + pipe * 0.15);
  }
  return f.suitors[t.id];
}

/** 0-100 (7.23): region, state, high school and travel program ties. */
export function pipelineStrength(world: World, pr: ProgramState, p: Player): number {
  const hs = world.highSchools[p.highSchoolId];
  const keys = [regionOf(p), isInternational(p) ? p.hometown.country : p.hometown.state, p.highSchoolId, hs?.aauProgramId ?? ''];
  const w = [0.25, 0.35, 0.6, 0.45];
  return clamp(keys.reduce((a, k, i) => a + (pr.pipelines[k] ?? 0) * w[i], 0), 0, 100);
}

function growPipelines(world: World, pr: ProgramState, p: Player, amount: number) {
  const hs = world.highSchools[p.highSchoolId];
  const add = (k: string | null | undefined, v: number) => { if (k) pr.pipelines[k] = clamp((pr.pipelines[k] ?? 0) + v, 0, 100); };
  add(regionOf(p), amount * 0.25);
  add(isInternational(p) ? p.hometown.country : p.hometown.state, amount * 0.5);
  add(p.highSchoolId, amount);
  add(hs?.aauProgramId, amount * 0.8);
}


function recruiterFor(world: World, t: Team, p: Player): { skill: number; name: string } {
  const pr = t.program!;
  const hc = world.coaches[t.headCoachId];
  const entry = pr.board.find((b) => b.id === p.id);
  const c = entry?.staffId ? world.coaches[entry.staffId] : hc;
  const region = entry?.staffId && pr.regions[entry.staffId] === regionOf(p) ? 3 : 0;
  return { skill: clamp((c?.skills.recruiting ?? 10) + region + (c?.specialty === 'recruiting' ? 1 : 0), 1, 22), name: c ? nm(c) : 'The staff' };
}

export interface ActionResult { ok: boolean; text: string }

const BASE: Record<ActionId, number> = { text: 1.3, dm: 1.2, letter: 1, call: 3.2, influencer: 3.2, film: 0, watch: 2.8, event: 2, 'school-visit': 4.5, 'home-visit': 7.5, negative: 0, gift: 14, 'illegal-visit': 7 };
const SCOUT: Partial<Record<ActionId, number>> = { film: 0.12, watch: 0.24, event: 0.16, call: 0.02, 'school-visit': 0.08, 'home-visit': 0.05 };

/** Do one thing on the recruiting trail. */
export function act(world: World, teamId: string, playerId: string, id: ActionId, rng = new Rng(`act:${world.seed}:${dayKey(world.date)}:${playerId}:${id}:${world.teams[teamId].program?.hours.used ?? 0}`)): ActionResult {
  const t = world.teams[teamId];
  const pr = ensureProgram(world, teamId);
  const p = world.players[playerId];
  const a = ACTIONS.find((x) => x.id === id)!;
  const why = blocked(world, t, p, a);
  if (why) return { ok: false, text: why };
  const abroad = isInternational(p) && (a.needs === 'evaluate' || a.needs === 'off-campus');
  const cost = abroad ? a.hours * 1.5 : a.hours;
  if (!spend(world, t, cost)) return { ok: false, text: abroad ? 'The trip overseas takes more hours than you have left this week.' : 'Not enough hours left this week.' };
  const s = ensureSuitor(world, t, p);
  if (!pr.board.some((b) => b.id === p.id)) pr.board.push({ id: p.id, priority: 2, note: '' });
  const key = `${p.id}:${id}`;
  const times = (pr.hours.counts[key] = (pr.hours.counts[key] ?? 0) + 1);
  const { skill } = recruiterFor(world, t, p);
  const know = SCOUT[id];
  if (know) pr.scout[p.id] = clamp((pr.scout[p.id] ?? 0) + know * (0.6 + bestScout(world, t) / 25), 0, 1);
  growPipelines(world, pr, p, id === 'event' ? 4 : a.hours * 0.6);

  if (id === 'film') return { ok: true, text: `You worked through his tape. ${knowledgeWords(pr.scout[p.id] ?? 0)}` };

  if (id === 'negative') {
    const m = openMarket(world, dayKey(world.date), 'neg');
    const rival = rivals(m, p, t.id)[0];
    if (!rival) return { ok: true, text: 'Nobody else is really in it. There was nothing to say.' };
    const media = world.coaches[t.headCoachId]?.skills.media ?? 10;
    const backfire = 0.18 + p.personality.maturity * 0.012 - media * 0.006;
    if (rng.chance(backfire)) {
      s.i = Math.max(0, s.i - 7); pr.trust = Math.max(0, pr.trust - 1);
      return { ok: true, text: `It landed badly. "Coach, I would rather hear about you than about ${world.schools[rival.id].short}," he said.` };
    }
    p.recruit!.suitors[rival.id].i = Math.max(0, p.recruit!.suitors[rival.id].i - rng.range(3, 8));
    return { ok: true, text: `You planted some doubt about ${world.schools[rival.id].short}: their depth chart, and how long that staff will be there.` };
  }

  let mult = (0.45 + skill / 18) * (1 - s.i / 140) / (1 + (times - 1) * 0.9);
  const inf = influencerOf(world, p);
  let note = '';
  if (id === 'influencer') {
    if (inf.key === 'self') { mult *= 0.45; note = 'They were polite, but he is making this call himself.'; } else { mult *= 1.7; note = `${inf.label} asked good questions. ${inf.line}`; }
  }
  if (id === 'home-visit' && inf.key === 'parent') { mult *= 1.3; note = 'His parents walked you to the car. That matters here.'; }
  if (id === 'school-visit' && inf.key === 'hs-coach') { mult *= 1.4; note = 'His coach is a fan of yours now.'; }
  if (id === 'dm') { mult *= p.personality.ego >= 13 ? 1.8 : 0.8; if (p.personality.ego >= 13) note = 'He reposted it within a minute.'; }
  if (id === 'letter') { mult *= inf.key === 'parent' ? 1.6 : 1; }
  if ((id === 'text' || id === 'dm') && times > 3) { mult = -0.8; note = 'He has stopped answering. Give him some space.'; }
  if (a.risky) {
    pr.heat = clamp(pr.heat + (id === 'gift' ? 16 : 7), 0, 100);
    if (id === 'gift' && p.personality.maturity >= 16) { mult = -1.2; note = 'The family was offended and showed you the door.'; }
  }
  const gain = BASE[id] * mult * rng.range(0.75, 1.25);
  s.i = clamp(s.i + gain, 0, 100);
  s.out = s.out && s.i < 35 ? true : undefined;
  pr.rel[p.id] = clamp((pr.rel[p.id] ?? 10) + gain * 1.15, 0, 100);
  if (id === 'event') {
    let seen = 0;
    for (const b of pr.board) {
      const q = world.players[b.id];
      if (!q || q.id === p.id || q.status !== 'hs' || regionOf(q) !== regionOf(p)) continue;
      pr.scout[q.id] = clamp((pr.scout[q.id] ?? 0) + 0.12, 0, 1); seen++;
    }
    note = seen ? `You also got eyes on ${seen} other ${seen === 1 ? 'player' : 'players'} on your board.` : 'You shook every hand in the gym.';
  }
  const mood = gain > 4 ? 'That went very well.' : gain > 1.8 ? 'Good conversation.' : gain > 0.4 ? 'It keeps you on his mind.' : gain >= 0 ? 'He was polite about it.' : 'That did more harm than good.';
  return { ok: true, text: [mood, note].filter(Boolean).join(' ') };
}

function bestScout(world: World, t: Team): number {
  return [t.headCoachId, ...t.staffIds].reduce((a, id) => Math.max(a, world.coaches[id]?.skills.scouting ?? 0), 0);
}

/** How sharp your read on a player is (7.02): feeds `observerSkill` in describe.ts. */
export function readOn(world: World, p: Player): number {
  const t = myTeam(world);
  if (!t) return 7;
  const scout = bestScout(world, t);
  if (p.teamId === t.id) return clamp(8 + scout * 0.6, 8, 20);
  const k = t.program?.scout[p.id] ?? 0;
  const base = p.status === 'college' ? 8 : 2;
  return clamp(base + k * (6 + scout * 0.6), 1, 20);
}

export function knowledgeWords(k: number): string {
  if (k >= 0.85) return 'You know his game as well as anyone.';
  if (k >= 0.55) return 'You have a good read on him now.';
  if (k >= 0.25) return 'The picture is getting clearer.';
  if (k > 0) return 'You have only seen a little.';
  return 'You are going off hearsay and highlight clips.';
}

export function rivals(m: Market, p: Player, mine: string | null): { id: string; v: number; s: Suitor }[] {
  return Object.entries(p.recruit?.suitors ?? {}).filter(([id, s]) => id !== mine && !s.out).map(([id, s]) => ({ id, s, v: pull(m, id, p, s) })).sort((a, b) => b.v - a.v);
}

/** Where you stand, as your staff reads it (7.11). Never a number, and it can be off. */
export function standingWords(world: World, t: Team, p: Player, m = openMarket(world, dayKey(world.date), 'stand')): string {
  const f = p.recruit;
  const s = f?.suitors[t.id];
  if (f?.to === t.id) return f.signed ? 'Signed with you.' : 'Committed to you.';
  if (f?.to) return f.signed ? `Signed with ${world.schools[f.to].short}.` : `Committed to ${world.schools[f.to].short}.`;
  if (!s) return 'You have not talked to him.';
  if (s.out) return 'You are off his list.';
  const known = 0.4 + (t.program?.scout[p.id] ?? 0) * 0.4 + (t.program?.rel[p.id] ?? 0) / 300;
  const me = pull(m, t.id, p, s) + new Rng(`stand:${p.id}:${mondayOf(m.day)}`).normal(0, 6 * (1 - known));
  const top = rivals(m, p, t.id)[0]?.v ?? 0;
  const d = me - top;
  if (me < 28) return 'He barely knows who you are.';
  if (d > 10) return 'He is yours to lose.';
  if (d > 3) return 'You feel like the leader.';
  if (d > -3) return 'It is a coin flip between you and someone else.';
  if (d > -9) return 'You are in it, but behind.';
  if (d > -18) return 'You have a lot of ground to make up.';
  return 'A long shot.';
}

// ---------------- offers (7.10, 8.04) ----------------

export function makeOffer(world: World, teamId: string, playerId: string, kind: 'firm' | 'soft' | 'walk-on', terms?: ContractTerms): ActionResult {
  const t = world.teams[teamId];
  const pr = ensureProgram(world, teamId);
  const p = world.players[playerId];
  if (p.recruit?.signed || p.recruit?.to) return { ok: false, text: p.recruit.to === teamId ? 'He is already committed to you.' : 'He has already picked a school.' };
  const rules = ruleSetFor(world, t);
  if (kind === 'firm' && spotsLeft(world, t) <= 0) return { ok: false, text: 'You have no open roster spots for next season. Free one up first, or make it a non-commitable offer.' };
  const s = ensureSuitor(world, t, p);
  const first = !s.offer;
  const before = s.pay ?? 0;
  s.offer = kind;
  delete s.out;
  if (kind !== 'walk-on' && terms && terms.amount > 0) {
    s.pay = Math.round(terms.amount);
    s.terms = { years: terms.years, buyout: terms.buyout, clawback: terms.clawback, source: rules.schoolPay ? terms.source : 'collective' };
  } else { delete s.pay; delete s.terms; }
  if (first) { s.i = clamp(s.i + (kind === 'firm' ? 9 : kind === 'soft' ? 3 : 1), 0, 100); pr.rel[p.id] = clamp((pr.rel[p.id] ?? 10) + (kind === 'firm' ? 7 : 2), 0, 100); }
  if (!first && (s.pay ?? 0) < before) { s.i = Math.max(0, s.i - 6); }
  if (!pr.board.some((b) => b.id === p.id)) pr.board.push({ id: p.id, priority: 1, note: '' });
  const ask = askingPrice(world, p, t);
  const words = kind === 'walk-on' ? 'You offered him a preferred walk-on spot.'
    : kind === 'soft' ? 'He has an offer, but not one he can accept until you say so.'
      : `He has a real offer${rules.scholarships ? '' : ' to join the program'}.`;
  const money = kind === 'walk-on' || ask < 1500 ? '' : !s.pay ? ' There is no money in it, and he noticed.' : s.pay > ask * 1.25 ? ' The money got his attention.' : s.pay > ask * 0.85 ? ' The money is in the right range.' : s.pay > ask * 0.5 ? ' He was hoping for more money.' : ' The money is well short of what he expects.';
  return { ok: true, text: words + money };
}

export function pullOffer(world: World, teamId: string, playerId: string): ActionResult {
  const t = world.teams[teamId];
  const pr = ensureProgram(world, teamId);
  const p = world.players[playerId];
  const s = p.recruit?.suitors[teamId];
  if (!s?.offer) return { ok: false, text: 'He has no offer to pull.' };
  if (p.recruit?.to === teamId) {
    if (p.recruit.signed) return { ok: false, text: 'He signed. The offer is binding.' };
    uncommit(openMarket(world, dayKey(world.date), 'pull'), p);
    p.recruit.decide = addDays(dayKey(world.date), 14);
    pr.trust = Math.max(0, pr.trust - 6);
    growPipelines(world, pr, p, -12);
  }
  delete s.offer; delete s.pay; delete s.terms;
  s.out = true;
  s.i = Math.max(0, s.i - 25);
  pr.trust = Math.max(0, pr.trust - 1);
  void t;
  return { ok: true, text: 'You pulled the offer. His high school coach will remember it.' };
}

/** Open spots next season after everyone you expect back and everyone committed. */
export function spotsLeft(world: World, t: Team): number {
  let commits = 0;
  for (const p of Object.values(world.players)) if (p.recruit?.to === t.id) commits++;
  return t.rosterLimit - returningPlayers(world, t).length - commits;
}

// ---------------- visits (7.09) ----------------

export const OFFICIAL_VISITS_PER_YEAR = 14;

export interface VisitSlot { day: DayKey; label: string; gameId?: number }

/** Days you could bring him in: home games, Midnight Madness, and quiet weekends. */
export function visitSlots(world: World, t: Team): VisitSlot[] {
  const st = world.seasonState!;
  const now = dayKey(world.date);
  const cal = ruleSetFor(world, t).contactCalendar;
  const ok = (d: DayKey) => d > now && (!cal || contactPeriod(d) !== 'dead');
  const out: VisitSlot[] = [];
  const madness = midnightMadness(st.year);
  if (ok(madness) && daysBetween(now, madness) < 60) out.push({ day: madness, label: `${shortDate(madness)}: Midnight Madness` });
  const rivalIds = new Set(st.rivalries.filter((r) => r.a === t.id || r.b === t.id).map((r) => (r.a === t.id ? r.b : r.a)));
  for (const g of st.games) {
    if (g.homeId !== t.id || g.neutral || g.result || !g.awayId || !ok(g.day) || daysBetween(now, g.day) > 45) continue;
    out.push({ day: g.day, gameId: g.id, label: `${shortDate(g.day)}: home game vs. ${world.schools[g.awayId].short}${rivalIds.has(g.awayId) ? ' (rivalry)' : ''}` });
    if (out.length >= 8) break;
  }
  for (let d = addDays(now, 1), n = 0; n < 3; d = addDays(d, 1)) {
    if (daysBetween(now, d) > 60) break;
    if (weekday(d) === 6 && ok(d) && !out.some((x) => x.day === d)) { out.push({ day: d, label: `${shortDate(d)}: a quiet weekend on campus` }); n++; }
  }
  if (cal && out.length < 2) for (let d = addDays(now, 1), n = 0; n < 4 && daysBetween(now, d) < 30; d = addDays(d, 1)) if (ok(d) && !out.some((x) => x.day === d)) { out.push({ day: d, label: `${shortDate(d)}: a weekday visit` }); n++; }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

export function midnightMadness(season: number): DayKey {
  let d = `${season}-10-15`;
  while (weekday(d) !== 5) d = addDays(d, 1);
  return d;
}

export function planVisit(world: World, teamId: string, playerId: string, slot: VisitSlot, kind: 'official' | 'unofficial'): ActionResult {
  const t = world.teams[teamId];
  const pr = ensureProgram(world, teamId);
  const p = world.players[playerId];
  if (p.recruit?.to) return { ok: false, text: 'He has already picked a school.' };
  if (p.status === 'hs' && !canVisitOfficially(p.gradYear, slot.day, ruleSetFor(world, t).contactCalendar) && kind === 'official') return { ok: false, text: 'Official visits open August 1 before his junior year.' };
  if (pr.visits.some((v) => v.id === p.id && (v.kind === 'official' || !v.done))) return { ok: false, text: 'He already has a visit with you this year.' };
  if (kind === 'official' && pr.visits.filter((v) => v.kind === 'official').length >= OFFICIAL_VISITS_PER_YEAR) return { ok: false, text: 'You have used all of your official visits for the year.' };
  const s = ensureSuitor(world, t, p);
  if (s.i < (kind === 'official' ? 24 : 32)) return { ok: false, text: 'He is not interested enough to make the trip yet.' };
  if (kind === 'unofficial') {
    const home = homeOf(p);
    const sc = world.schools[t.schoolId];
    if (!home || distanceMiles(home.lat, home.lon, sc.lat, sc.lon) > 700) return { ok: false, text: 'He would have to pay his own way, and it is too far.' };
  }
  if (!spend(world, t, kind === 'official' ? 6 : 2)) return { ok: false, text: 'Not enough hours left this week.' };
  pr.visits.push({ id: p.id, day: slot.day, kind, ...(slot.gameId !== undefined ? { gameId: slot.gameId } : {}) });
  if (p.recruit!.decide <= slot.day) p.recruit!.decide = addDays(slot.day, 3);
  return { ok: true, text: `He is coming ${longDate(slot.day)}.` };
}

/** Visits happen in the evening, after any game that day. */
export function runVisits(world: World, t: Team, day: DayKey): void {
  const pr = t.program!;
  const st = world.seasonState!;
  for (const v of pr.visits) {
    if (v.done || v.day > day) continue;
    v.done = true;
    const p = world.players[v.id];
    if (!p?.recruit || p.recruit.to) continue;
    const rng = new Rng(`visit:${world.seed}:${v.id}:${v.day}`);
    const s = ensureSuitor(world, t, p);
    const g: SchedGame | undefined = v.gameId !== undefined ? st.games.find((x) => x.id === v.gameId) : undefined;
    let q = (v.kind === 'official' ? 9 : 5) + rng.normal(0, 2.5) + ((world.coaches[t.headCoachId]?.skills.recruiting ?? 10) - 10) * 0.25;
    const bits: string[] = [];
    if (g?.result) {
      const won = g.result.hs > g.result.as;
      const rival = st.rivalries.some((r) => (r.a === g.homeId && r.b === g.awayId) || (r.b === g.homeId && r.a === g.awayId));
      q += won ? 2.5 : -1.5;
      q += (t.fanMood - 50) / 14 + (rival ? 3 : 0);
      bits.push(won ? `He was in the building for the win over ${world.schools[g.awayId].short}${rival ? ', and the place was shaking' : ''}.` : `He watched you lose to ${world.schools[g.awayId].short}.`);
    } else if (v.day === midnightMadness(st.year)) { q += 4; bits.push('Midnight Madness put on a show, and the student section chanted his name.'); } else bits.push('He toured campus, sat in on a class and ate with the team.');
    const chem = pr.chemistry;
    if (chem > 65) { q += 2; bits.push('Your players looked after him all night.'); } else if (chem < 35) { q -= 3; bits.push('He picked up on some tension in the locker room.'); }
    if (p.motivations.academics >= 7 && world.schools[t.schoolId].academics >= 4) { q += 2; bits.push('The meeting with the academic staff impressed his family.'); }
    s.visited = true;
    s.i = clamp(s.i + q, 0, 100);
    pr.rel[p.id] = clamp((pr.rel[p.id] ?? 15) + q, 0, 100);
    pr.scout[p.id] = clamp((pr.scout[p.id] ?? 0) + 0.12, 0, 1);
    const close = q > 13 ? 'His host says he did not want to leave.' : q > 8 ? 'It went well.' : q > 4 ? 'It was fine, nothing special.' : 'It was a flat visit.';
    notify(st, world.date, { kind: 'recruiting', teamId: t.id, title: `${nm(p)}'s ${v.kind} visit`, body: `${bits.join(' ')} ${close}` });
  }
}

// ---------------- the staff's week (7.26) ----------------

/** Assistants work the players you gave them, out of the shared hours. */
export function staffWeek(world: World, t: Team): void {
  const pr = t.program!;
  const rng = new Rng(`staff:${world.seed}:${dayKey(world.date)}`);
  const lines: string[] = [];
  for (const b of [...pr.board].sort((x, y) => x.priority - y.priority)) {
    if (!b.staffId || !world.coaches[b.staffId]) continue;
    const p = world.players[b.id];
    if (!p || p.recruit?.to || (p.status === 'college' && !p.recruit)) continue;
    const plan: ActionId[] = b.priority === 1 ? ['call', 'influencer', (pr.scout[p.id] ?? 0) < 0.6 ? 'watch' : 'text'] : b.priority === 2 ? ['call', 'film'] : ['text'];
    for (const id of plan) if (hoursLeft(world, t) > 6) act(world, t.id, p.id, id, rng);
    if (b.priority === 1) lines.push(`${nm(world.coaches[b.staffId])} on ${nm(p)}: ${standingWords(world, t, p)}`);
  }
  if (lines.length) notify(world.seasonState!, world.date, { kind: 'recruiting', teamId: t.id, title: 'Recruiting notes from the staff', body: lines.slice(0, 6).join(' ') });
}

/** Rivals talk about you too (7.14), and old rule-breaking has a way of surfacing (7.22). */
export function programWeek(world: World, t: Team, m: Market): void {
  const pr = t.program!;
  const st = world.seasonState!;
  const { rng, day } = m;
  for (const b of pr.board) {
    const p = world.players[b.id];
    const s = p?.recruit?.suitors[t.id];
    if (!p || !s || s.out || p.recruit!.to || p.stars < 3 || !rng.chance(0.03)) continue;
    const rival = rivals(m, p, t.id)[0];
    if (!rival) continue;
    s.i = Math.max(0, s.i - rng.range(2, 6));
    const angle = rng.pick(['your depth chart at his position', 'how your last recruiting class turned out', 'how long you plan to stay', 'the size of your crowds', 'what your players get paid']);
    notify(st, world.date, { kind: 'recruiting', teamId: t.id, title: `${world.schools[rival.id].short} is talking about you`, body: `Word is their staff has been telling ${nm(p)} about ${angle}. It may be worth a call.` });
  }
  pr.board = pr.board.filter((b) => world.players[b.id] && !(world.players[b.id].status === 'former'));
  if (pr.sanction && pr.sanction.until < day) delete pr.sanction;
  if (pr.heat > 8 && rng.chance((pr.heat / 100) ** 1.4 * 0.05)) {
    const bad = pr.heat > 55;
    pr.sanction = { until: addDays(day, bad ? 240 : 90), text: bad ? 'Major violations: recruiting hours are cut and official visits are suspended.' : 'Secondary violations: recruiting hours are cut.' };
    pr.trust = Math.max(0, pr.trust - (bad ? 18 : 6));
    if (bad) { pr.money.collective = Math.round(pr.money.collective * 0.75); t.prestige = Math.max(1, t.prestige - 3); for (const b of pr.board) { const s = world.players[b.id]?.recruit?.suitors[t.id]; if (s) s.i *= 0.7; } }
    pr.heat *= 0.35;
    notify(st, world.date, { kind: 'news', teamId: t.id, title: bad ? 'NCAA finds major recruiting violations' : 'School self-reports recruiting violations', body: `${pr.sanction.text} The penalty runs through ${longDate(pr.sanction.until)}.` });
  } else pr.heat = Math.max(0, pr.heat - 0.25);
}

/** Names your staff likes that you have not looked at yet (7.25). */
export function staffSuggestions(world: World, t: Team, n = 12): Player[] {
  const m = openMarket(world, dayKey(world.date), 'suggest');
  const q = teamQuality(t);
  const on = new Set(t.program?.board.map((b) => b.id));
  const shown = new Map<string, number>();
  const need = new Map<string, number>();
  for (const p of returningPlayers(world, t)) need.set(p.position, (need.get(p.position) ?? 0) + 1);
  const pool = Object.values(world.players).filter((p) => p.recruit && !p.recruit.to && !p.recruit.withdrew && !on.has(p.id) && p.teamId !== t.id
    && Math.abs(p.recruit.expects - q) < 6 && (p.status !== 'hs' || p.gradYear === world.season + 1));
  return pool.map((p) => ({ p, v: overall(p.ratings, p.position) * 0.3 + pull(m, t.id, p, p.recruit!.suitors[t.id] ?? { i: 25 }) * 0.6 - (need.get(p.position) ?? 0) * 5 + hash01(`sug:${p.id}:${world.date.month}`) * 14 }))
    .sort((a, b) => b.v - a.v).map((x) => x.p)
    // A mix of positions, not four versions of the same player.
    .filter((p) => { const c = (shown.get(p.position) ?? 0) + 1; shown.set(p.position, c); return c <= Math.ceil(n / 4); }).slice(0, n);
}

export function pushTalk(pr: ProgramState, talk: Omit<PendingTalk, 'id'>): void {
  if (pr.pending.some((x) => x.playerId === talk.playerId && x.topic === talk.topic)) return;
  pr.pending.push({ ...talk, id: pr.nextTalkId++ });
  if (pr.pending.length > 12) pr.pending.shift();
}

