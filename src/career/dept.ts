import type { DeptState, FacilityKey, OpsKey, SchedGame, Team, World } from '../core/types';
import { Rng, clamp, hashString } from '../core/rng';
import { generateAdmin } from '../gen/people';
import { hash01 } from '../roster/market';
import { spend, type ActionResult } from '../roster/program';
import { addDays, dayKey, longDate, weekday } from '../season/calendar';
import { notify } from '../season/inbox';
import { COMPLIANCE } from '../league/ncaa';
import { rivalHeat } from '../media/bonds';
import { freshIds, jobValue, last, name, nudge, tidyPay, userCoach, userOf, userTeam } from './people';

/** The athletic department (Part 11): money, facilities, donors, tickets, and the people upstairs. */

// ---------------- facilities (11.06, 11.07) ----------------

export const FACILITIES: { key: FacilityKey; name: string; blurb: string; cost: number; months: number }[] = [
  { key: 'arena', name: 'Arena', blurb: 'More seats, a louder building, and a place recruits remember.', cost: 42_000_000, months: 20 },
  { key: 'practice', name: 'Practice gym', blurb: 'Players get better in a gym they can use at midnight.', cost: 17_000_000, months: 14 },
  { key: 'locker', name: 'Locker room', blurb: 'The first room every recruit takes a picture of.', cost: 3_000_000, months: 5 },
  { key: 'training', name: 'Training room', blurb: 'Fewer injuries, quicker returns, stronger players.', cost: 4_000_000, months: 6 },
  { key: 'film', name: 'Film room', blurb: 'Better scouting reports and better prepared teams.', cost: 1_400_000, months: 4 },
  { key: 'housing', name: 'Player housing', blurb: 'Players live well, and they tell their friends.', cost: 11_000_000, months: 14 },
];

/** Hidden: what a program of this standing usually has, 0-10. */
function usualFacility(t: Team, key: FacilityKey): number {
  return clamp(0.6 + jobValue(t) / 11 + (hash01(`fac:${t.id}:${key}`) - 0.5) * 3, 0.5, 9.8);
}
export const facility = (t: Team, key: FacilityKey): number => t.facilities?.[key] ?? usualFacility(t, key);
/** Hidden: how far ahead of similar programs a facility is, -10 to 10. */
export const facilityEdge = (t: Team, key: FacilityKey): number => (t.facilities ? facility(t, key) - (0.6 + jobValue(t) / 11) : 0);

export function facilityWords(v: number): string {
  if (v >= 9) return 'Among the best in the country.';
  if (v >= 7.4) return 'First class. Recruits talk about it.';
  if (v >= 5.8) return 'Modern and well kept.';
  if (v >= 4.2) return 'Solid, starting to show its age.';
  if (v >= 2.6) return 'Dated. Nobody brags about it.';
  if (v >= 1.4) return 'Rough. Visits skip this stop.';
  return 'Barely usable.';
}

export function projectCost(t: Team, key: FacilityKey): number {
  const f = FACILITIES.find((x) => x.key === key)!;
  return tidyPay(f.cost * clamp((jobValue(t) / 62) ** 1.9, 0.012, 1.8));
}

/** Ask the school for a building. The AD and the president both have to say yes. */
export function proposeProject(world: World, key: FacilityKey): ActionResult {
  const t = userTeam(world);
  const u = userOf(world);
  if (!t || !u) return { ok: false, text: 'You need a program first.' };
  const d = ensureDept(world, t);
  const f = FACILITIES.find((x) => x.key === key)!;
  const day = dayKey(world.date);
  if (d.project) return { ok: false, text: 'The school will only take on one basketball project at a time.' };
  if ((d.asked[`build:${key}`] ?? '') > addDays(day, -200)) return { ok: false, text: 'They already said no this year. Win some games and try again.' };
  const promised = u.promises.find((x) => x.by === 'school' && x.kind === 'facility' && x.status === 'open' && x.teamId === t.id);
  const s = world.schools[t.schoolId];
  const rng = new Rng(`build:${world.seed}:${t.id}:${key}:${day}`);
  const odds = promised ? 1 : clamp(0.1 + (u.ad - 45) / 130 + (u.president - 45) / 170 + (s.basketballPriority - 3) * 0.08 + (t.fanMood - 50) / 260 - facility(t, key) / 40 + (f.cost < 5_000_000 ? 0.22 : 0), 0.04, 0.92);
  if (!rng.chance(odds)) {
    d.asked[`build:${key}`] = day;
    const why = u.president < u.ad - 8 ? `The president does not want to explain ${key === 'arena' ? 'an arena' : 'a basketball building'} to the faculty this year.` : `${last(world.admins[t.adId])} likes the idea, but not this year. There are other sports in line.`;
    return { ok: false, text: why };
  }
  const cost = projectCost(t, key);
  d.project = { key, cost, pledged: 0, need: tidyPay(cost * clamp(0.62 - (s.basketballPriority - 1) * 0.07 - (promised ? 0.2 : 0), 0.15, 0.62)), approved: day };
  if (promised) promised.status = 'kept';
  return { ok: true, text: `Approved. Donors have to cover $${d.project.need.toLocaleString()} of the $${cost.toLocaleString()} before anyone picks up a shovel.` };
}

/** Pledges reach the goal, crews go to work, and one day it opens. */
export function projectDay(world: World, t: Team, day: string): void {
  const d = t.dept;
  const p = d?.project;
  if (!d || !p) return;
  const f = FACILITIES.find((x) => x.key === p.key)!;
  const st = world.seasonState!;
  if (!p.started) {
    if (weekday(day) === 1 && t.fanMood > 55) p.pledged += tidyPay(p.need * (t.fanMood - 50) * 0.00035);
    if (p.pledged < p.need) return;
    p.started = day;
    p.done = addDays(day, f.months * 30);
    notify(st, world.date, { kind: 'career', teamId: t.id, title: `Work begins on the ${f.name.toLowerCase()}`, body: `The donors came through. The school expects to open it around ${longDate(p.done)}.` });
    return;
  }
  if (day < p.done!) return;
  t.facilities = Object.fromEntries(FACILITIES.map((x) => [x.key, facility(t, x.key)]));
  t.facilities[p.key] = clamp(facility(t, p.key) + (p.key === 'arena' ? 2.2 : 2.8), 0, 10);
  if (p.key === 'arena') { const a = world.schools[t.schoolId].arena; a.capacity = Math.round((a.capacity * 1.08) / 10) * 10; }
  t.fanMood = Math.min(95, t.fanMood + 5);
  delete d.project;
  const u = userOf(world);
  if (u && !u.milestones.includes('built')) u.milestones.push('built');
  notify(st, world.date, { kind: 'career', teamId: t.id, title: `The new ${f.name.toLowerCase()} opens`, body: `Ribbon, scissors, photographs. ${f.blurb}` });
}

// ---------------- operating money (11.01, 11.03-11.05) ----------------

export const OPS: { key: OpsKey; name: string; share: number; levels: [string, string, string] }[] = [
  { key: 'travel', name: 'Team travel', share: 0.42, levels: ['Buses and budget airlines', 'Commercial flights', 'Charter flights'] },
  { key: 'recruiting', name: 'Recruiting travel', share: 0.2, levels: ['Drive where you can', 'A normal travel budget', 'Fly anywhere, any day'] },
  { key: 'nutrition', name: 'Food and nutrition', share: 0.12, levels: ['Dining hall', 'Training table', 'Full-time chef and nutritionist'] },
  { key: 'analytics', name: 'Analytics', share: 0.08, levels: ['A spreadsheet', 'Standard software', 'Tracking cameras and custom models'] },
  { key: 'equipment', name: 'Gear and equipment', share: 0.18, levels: ['Last year\'s gear', 'Normal gear', 'The newest of everything'] },
];

const opsNorm = (world: World, t: Team) => {
  const base = t.level === 'D1' ? 190_000 * Math.exp(t.prestige / 27) : { D2: 90_000, NAIA: 65_000, JUCO: 55_000, D3: 60_000 }[t.level] * (0.7 + t.prestige / 130);
  return tidyPay(base * 1.03 ** Math.max(0, world.season - 2026));
};
export const opsCost = (world: World, t: Team, key: OpsKey, level: number) => tidyPay(opsNorm(world, t) * OPS.find((o) => o.key === key)!.share * [0.42, 0.88, 1.75][level]);
export const complianceCost = (world: World, t: Team, level: number) => (level === 1 ? 0 : Math.sign(level - 1) * tidyPay(opsNorm(world, t) * Math.abs(COMPLIANCE[level].share - COMPLIANCE[1].share)));
export const opsSpent = (world: World, t: Team) => (t.dept ? OPS.reduce((a, o) => a + opsCost(world, t, o.key, t.dept!.spend[o.key]), 0) + complianceCost(world, t, t.dept.compliance ?? 1) : 0);

/** How many people check your work (11.14). */
export function setCompliance(world: World, level: 0 | 1 | 2): ActionResult {
  const t = userTeam(world);
  if (!t) return { ok: false, text: 'You need a program first.' };
  const d = ensureDept(world, t);
  const now = d.compliance ?? 1;
  if (level > now && opsSpent(world, t) - complianceCost(world, t, now) + complianceCost(world, t, level) > d.ops) return { ok: false, text: 'There is not enough left in the operating budget. Cut something else, or ask for more.' };
  d.compliance = level;
  return { ok: true, text: `Compliance: ${COMPLIANCE[level].name.toLowerCase()}.` };
}

export const defaultTicket = (t: Team) => Math.max(3, Math.round(t.level === 'D1' ? 6 + t.prestige * 0.42 : 4 + t.prestige * 0.07));

/** Staff pay a program like this carries. */
export function normalPool(world: World, t: Team): number {
  const roles = t.level === 'D1' ? 3.6 : 1.9;
  const base = t.level === 'D1' ? 60_000 * Math.exp(t.prestige / 30) : (t.level === 'D2' ? 45_000 : 32_000) * (0.75 + t.prestige / 200);
  return tidyPay(base * roles * 1.04 ** Math.max(0, world.season - 2026));
}
export const payroll = (world: World, t: Team) => t.staffIds.reduce((a, id) => a + (world.coaches[id]?.salary ?? 0), 0);

export function ensureDept(world: World, t: Team): DeptState {
  if (t.dept) return t.dept;
  const u = userOf(world);
  const s = world.schools[t.schoolId];
  t.dept = {
    ops: tidyPay(opsNorm(world, t) * (0.9 + s.basketballPriority * 0.03)),
    spend: { travel: 1, recruiting: 1, nutrition: 1, analytics: 1, equipment: 1 },
    staffPool: tidyPay(Math.max(normalPool(world, t), payroll(world, t) * 1.04) + (u?.contract?.staffPool ?? 0)),
    ticket: defaultTicket(t), gate: freshGate(), asked: {}, donations: 0,
  };
  return t.dept;
}
const freshGate = (): DeptState['gate'] => ({ games: 0, fans: 0, seats: 0, money: 0, last: [] });

export function setSpend(world: World, key: OpsKey, level: 0 | 1 | 2): ActionResult {
  const t = userTeam(world);
  if (!t) return { ok: false, text: 'You need a program first.' };
  const d = ensureDept(world, t);
  const o = OPS.find((x) => x.key === key)!;
  const after = opsSpent(world, t) - opsCost(world, t, key, d.spend[key]) + opsCost(world, t, key, level);
  if (level > d.spend[key] && after > d.ops) return { ok: false, text: 'There is not enough left in the operating budget. Cut something else, or ask for more.' };
  d.spend[key] = level;
  return { ok: true, text: `${o.name}: ${o.levels[level].toLowerCase()}.` };
}

export type RequestKind = 'ops' | 'staff' | 'nil';
export const REQUESTS: { kind: RequestKind; name: string; blurb: string }[] = [
  { kind: 'ops', name: 'More operating money', blurb: 'For travel, food, gear and technology.' },
  { kind: 'staff', name: 'A bigger staff salary pool', blurb: 'To hire or keep assistants.' },
  { kind: 'nil', name: 'More player money', blurb: 'A larger share for the roster.' },
];

/** Walk into the AD's office and ask (11.05). */
export function requestBudget(world: World, kind: RequestKind): ActionResult {
  const t = userTeam(world);
  const u = userOf(world);
  if (!t || !u) return { ok: false, text: 'You need a program first.' };
  const d = ensureDept(world, t);
  const day = dayKey(world.date);
  if ((d.asked[kind] ?? '') > addDays(day, -150)) return { ok: false, text: 'You asked not long ago. Give it a few months.' };
  if (!spend(world, t, 1)) return { ok: false, text: 'Not enough hours left this week.' };
  d.asked[kind] = day;
  const ad = world.admins[t.adId];
  const rng = new Rng(`budget:${world.seed}:${kind}:${day}`);
  const recent = Object.values(d.asked).filter((x) => x > addDays(day, -60)).length;
  const odds = clamp(0.34 + (u.ad - 50) / 90 + (u.extra.adRelations - 10) * 0.02 + (world.schools[t.schoolId].basketballPriority - 3) * 0.07 + (t.fanMood - 50) / 220 - (ad?.priority === 'finances' || ad?.priority === 'football' ? 0.12 : 0) - (recent - 1) * 0.13, 0.05, 0.93);
  u.worked.politics = (u.worked.politics ?? 0) + 1;
  if (!rng.chance(odds)) {
    u.ad = nudge(u.ad, -2);
    return { ok: false, text: rng.pick([`"I hear you," ${last(ad)} said, which was a no.`, `${last(ad)} slid a spreadsheet across the desk. There is nothing left in it.`, `"Fill the building and we will talk again," ${last(ad)} said.`]) };
  }
  const full = rng.chance(0.45);
  if (kind === 'ops') { const add = tidyPay(d.ops * (full ? 0.18 : 0.09)); d.ops += add; return { ok: true, text: `${full ? 'You got all of it' : 'You got part of it'}: $${add.toLocaleString()} more to run the program.` }; }
  if (kind === 'staff') { const add = tidyPay(d.staffPool * (full ? 0.18 : 0.09)); d.staffPool += add; return { ok: true, text: `${full ? 'You got all of it' : 'You got part of it'}: $${add.toLocaleString()} more for staff.` }; }
  const m = t.program!.money;
  const add = tidyPay((m.share || m.collective * 0.4) * (full ? 0.12 : 0.06));
  if (!add) return { ok: false, text: 'There is no player money at this level to argue about.' };
  if (m.share) m.share += add; else m.collective += add;
  return { ok: true, text: `$${add.toLocaleString()} more for the roster this year. ${last(ad)} wants to see it on the floor.` };
}

/** Where the department's money comes from, for the AD's slide deck (11.01, 11.18). */
/** Tournament games played by your league this year, split between its members. */
function leagueUnits(world: World, t: Team): number {
  if (t.level !== 'D1') return 0;
  const league = (id: string) => world.teams[id]?.conferenceId === t.conferenceId;
  const played = (world.seasonState?.games ?? []).filter((g) => g.kind === 'ncaa' && g.result).reduce((a, g) => a + (league(g.homeId) ? 1 : 0) + (league(g.awayId) ? 1 : 0), 0);
  return played / Math.max(1, Object.values(world.teams).filter((x) => x.conferenceId === t.conferenceId).length);
}
/** Bigger schools pay smaller ones to visit. */
function paidTrips(world: World, t: Team): number {
  if (t.level !== 'D1') return 0;
  return (world.seasonState?.games ?? []).filter((g) => g.kind === 'nonconf' && g.awayId === t.id && !g.neutral && world.teams[g.homeId]?.level === 'D1' && world.teams[g.homeId].prestige > t.prestige + 30).length;
}

export function revenueLines(world: World, t: Team): { label: string; amount: number }[] {
  const s = world.schools[t.schoolId];
  const tier = world.conferences[t.conferenceId]?.tier ?? 'low';
  const media = t.level === 'D1' ? { power: 48_000_000, high: 5_500_000, mid: 1_400_000, low: 500_000 }[tier] : 0;
  const size = t.level === 'D1' ? 1 : 0.08;
  const football = t.level === 'D1' && tier === 'power' ? 62_000_000 * (1.45 - s.basketballPriority * 0.16) : (tier === 'high' ? 6_000_000 : 1_500_000) * size * (1.3 - s.basketballPriority * 0.14);
  const gate = t.dept?.gate.money ?? 0;
  return [
    { label: 'Conference media deal', amount: tidyPay(media) },
    { label: 'Football', amount: tidyPay(football) },
    { label: 'Basketball tickets, this season', amount: tidyPay(gate) },
    { label: 'NCAA tournament money, shared by the league', amount: tidyPay(leagueUnits(world, t) * 2_000_000) },
    { label: 'Paid road games', amount: tidyPay(paidTrips(world, t) * 95_000) },
    { label: 'Donations to basketball', amount: tidyPay((t.dept?.donations ?? 0) + t.boosterIds.reduce((a, id) => a + (world.admins[id]?.wealth ?? 0) * 0.2, 0)) },
    { label: 'Jerseys and merchandise', amount: merchandise(world, t) },
    { label: 'Student fees and university support', amount: tidyPay(s.enrollment * 1000 * (t.level === 'D1' ? (tier === 'power' ? 60 : 420) : 230)) },
  ].filter((x) => x.amount > 0);
}

/** The brand (11.18): fans, winning and a star people want to wear. */
export function merchandise(world: World, t: Team): number {
  const s = world.schools[t.schoolId];
  const star = t.playerIds.reduce((a, id) => Math.max(a, world.players[id]?.stars ?? 0), 0);
  const base = t.level === 'D1' ? 55_000 * Math.exp(t.prestige / 23) : 9_000;
  return tidyPay(base * (0.55 + s.fanBase * 0.13) * (0.6 + t.fanMood / 110) * (1 + Math.max(0, star - 3) * 0.12));
}

// ---------------- donors (10.16, 11.08) ----------------

export type DonorEvent = 'lunch' | 'golf' | 'gala';
export const DONOR_EVENTS: { id: DonorEvent; name: string; hours: number; blurb: string }[] = [
  { id: 'golf', name: 'Host a golf outing', hours: 4, blurb: 'Every donor at once, four hours, no basketball talk until the back nine. Once a month.' },
  { id: 'gala', name: 'Throw a fundraising dinner', hours: 8, blurb: 'Black tie, a highlight video, and an auction. Once a season.' },
];
const donorSkill = (world: World) => { const u = userOf(world); const c = userCoach(world); return u && c ? (u.extra.fundraising + c.skills.networking) / 2 : 10; };

export function boosterRel(world: World, id: string): number {
  return userOf(world)?.boosters[id] ?? 38 + Math.round(hash01(`booster:${id}`) * 22);
}

export function donorEvent(world: World, id: DonorEvent, boosterId?: string): ActionResult {
  const t = userTeam(world);
  const u = userOf(world);
  if (!t || !u) return { ok: false, text: 'You need a program first.' };
  const d = ensureDept(world, t);
  const day = dayKey(world.date);
  const key = id === 'lunch' ? `lunch:${boosterId}` : id;
  const wait = { lunch: 21, golf: 30, gala: 300 }[id];
  if ((d.asked[key] ?? '') > addDays(day, -wait)) return { ok: false, text: id === 'gala' ? 'One dinner a year is plenty.' : 'You just did that. Give it a few weeks.' };
  const hours = id === 'lunch' ? 2 : DONOR_EVENTS.find((e) => e.id === id)!.hours;
  if (!spend(world, t, hours)) return { ok: false, text: 'Not enough hours left this week.' };
  d.asked[key] = day;
  u.worked.donors = (u.worked.donors ?? 0) + hours;
  const rng = new Rng(`donor:${world.seed}:${key}:${day}`);
  const skill = donorSkill(world);
  const lift = (n: number) => n * (0.5 + skill / 20) * rng.range(0.7, 1.3);
  if (id === 'lunch') {
    const b = world.admins[boosterId!];
    u.boosters[b.id] = nudge(boosterRel(world, b.id), lift(8));
    return { ok: true, text: rng.pick([`${name(b)} told you the same story as last time. You laughed in the right places.`, `${name(b)} wanted to talk about the backcourt for an hour. You listened.`, `A good lunch with ${name(b)}. The door is open.`]) };
  }
  for (const b of t.boosterIds) u.boosters[b] = nudge(boosterRel(world, b), lift(id === 'golf' ? 4 : 5));
  const pot = t.boosterIds.reduce((a, b) => a + (world.admins[b]?.wealth ?? 0) * (boosterRel(world, b) / 100), 0);
  const got = tidyPay(pot * (id === 'golf' ? 0.05 : 0.3) * (0.6 + skill / 25) * (0.6 + t.fanMood / 120) * rng.range(0.7, 1.3));
  return { ok: true, text: `${id === 'golf' ? 'You lost on purpose on eighteen.' : 'The highlight video got a standing ovation.'} ${bank(t, got)}` };
}

/** Ask one donor to pay for the building. */
export function askPledge(world: World, boosterId: string): ActionResult {
  const t = userTeam(world);
  const u = userOf(world);
  const d = t?.dept;
  if (!t || !u || !d?.project || d.project.started) return { ok: false, text: 'There is no project waiting on donors.' };
  const day = dayKey(world.date);
  if ((d.asked[`pledge:${boosterId}`] ?? '') > addDays(day, -60)) return { ok: false, text: 'You asked recently. Let it sit.' };
  if (!spend(world, t, 3)) return { ok: false, text: 'Not enough hours left this week.' };
  d.asked[`pledge:${boosterId}`] = day;
  const b = world.admins[boosterId];
  const rel = boosterRel(world, boosterId);
  const rng = new Rng(`pledge:${world.seed}:${boosterId}:${day}`);
  u.worked.donors = (u.worked.donors ?? 0) + 3;
  if (!rng.chance(clamp((rel - 22) / 70 + donorSkill(world) / 90, 0.05, 0.95))) { u.boosters[boosterId] = nudge(rel, -3); return { ok: true, text: `${name(b)} is not ready to put a name on a building.` }; }
  const got = tidyPay(Math.min((b.wealth ?? 0) * rng.range(1.2, 3.4) * (rel / 60), d.project.need * 0.5));
  d.project.pledged += got;
  return { ok: true, text: `${name(b)} pledged $${got.toLocaleString()}.${d.project.pledged >= d.project.need ? ' That is enough to start.' : ''}` };
}

function bank(t: Team, got: number): string {
  const d = t.dept!;
  d.donations += got;
  if (d.project && !d.project.started) { d.project.pledged += got; return `It raised $${got.toLocaleString()} toward the ${FACILITIES.find((f) => f.key === d.project!.key)!.name.toLowerCase()}.`; }
  if (t.program && t.level === 'D1') { t.program.money.collective += got; return `It raised $${got.toLocaleString()} for players.`; }
  d.ops += got;
  return `It raised $${got.toLocaleString()} for the program.`;
}

// ---------------- tickets (11.09, 11.10) ----------------

/** How full the building is, 0-1. Works for every team; yours also answers to your prices. */
export function fillRate(world: World, t: Team, g?: Pick<SchedGame, 'day' | 'awayId' | 'id' | 'kind'>): number {
  const s = world.schools[t.schoolId];
  const roomy = s.arena.capacity / (t.level === 'D1' ? 2200 * s.fanBase + t.prestige * 60 : 900 + s.fanBase * 420);
  let v = 0.33 + s.fanBase * 0.055 + (t.fanMood - 50) / 170 + t.prestige / 420 - Math.max(0, roomy - 1) * 0.12;
  if (g) {
    const opp = world.teams[g.awayId];
    const st = world.seasonState;
    if (opp && t.level === 'D1') v += clamp((jobValue(opp) - jobValue(t)) / 160, -0.12, 0.2);
    if (st?.rivalries.some((r) => (r.a === t.id && r.b === g.awayId) || (r.b === t.id && r.a === g.awayId))) v += 0.18;
    else if (opp && t.level === opp.level) v += Math.max(0, rivalHeat(world, t.id, g.awayId) - 45) * 0.003;
    if ([5, 6, 0].includes(weekday(g.day))) v += 0.05;
    if (g.kind === 'nonconf') v -= 0.05;
    v += (hash01(`gate:${g.id}:${t.id}`) - 0.5) * 0.12;
  }
  if (t.dept) v *= clamp((defaultTicket(t) / Math.max(2, t.dept.ticket)) ** 0.55, 0.3, 1.45);
  return clamp(v, 0.05, 1);
}

export function attendance(world: World, g: SchedGame): number {
  const t = world.teams[g.homeId];
  const cap = world.schools[t.schoolId].arena.capacity;
  if (g.neutral) return 0;
  const n = Math.round(cap * fillRate(world, t, g));
  return n >= cap ? cap : n - (hashString(`seat:${g.id}`) % 7);
}

/** Count the gate after each of your home games. */
export function countGate(world: World, g: SchedGame): void {
  const t = userTeam(world);
  if (!t || g.homeId !== t.id || g.neutral || g.kind === 'ncaa') return;
  const d = ensureDept(world, t);
  const fans = attendance(world, g);
  d.gate.games++; d.gate.fans += fans; d.gate.seats += world.schools[t.schoolId].arena.capacity;
  d.gate.money += Math.round(fans * d.ticket * 0.78);
  d.gate.last = [...d.gate.last, { gameId: g.id, fans }].slice(-20);
}

export function gateWords(t: Team): string {
  const g = t.dept?.gate;
  if (!g?.games) return 'The doors have not opened yet this season.';
  const f = g.fans / g.seats;
  if (f > 0.96) return 'Sold out, night after night.';
  if (f > 0.8) return 'The building is loud and close to full.';
  if (f > 0.6) return 'Good crowds, with empty rows up top.';
  if (f > 0.4) return 'Half the seats are empty most nights.';
  return 'You can hear the coaches from the top row.';
}
export function ticketWords(t: Team): string {
  const r = (t.dept?.ticket ?? 1) / defaultTicket(t);
  if (r > 1.6) return 'Fans are complaining about the prices.';
  if (r > 1.15) return 'A little steep for this market.';
  if (r >= 0.85) return 'About what people expect to pay.';
  if (r >= 0.5) return 'A bargain. Families are coming.';
  return 'Nearly free. The place fills up, and the money does not.';
}

// ---------------- the people upstairs (10.17) ----------------

/** New leaders arrive around the country, and a new boss changes everything for you. */
export function leadershipTurnover(world: World, rng: Rng): void {
  freshIds(world);
  const mine = userTeam(world);
  const u = userOf(world);
  for (const t of Object.values(world.teams)) {
    const s = world.schools[t.schoolId];
    for (const role of ['AD', 'PRESIDENT'] as const) {
      const id = role === 'AD' ? t.adId : t.presidentId;
      const p = world.admins[id];
      if (!p) continue;
      p.age++;
      p.face.age = p.age;
      const odds = p.age > 66 ? 0.3 : role === 'AD' ? 0.07 + (t.fanMood < 25 ? 0.07 : 0) : 0.06;
      if (!rng.chance(odds)) continue;
      const next = generateAdmin(rng, role, s);
      delete world.admins[id];
      world.admins[next.id] = next;
      if (role === 'AD') t.adId = next.id; else t.presidentId = next.id;
      if (t === mine && u) {
        if (role === 'AD') { u.ad = 48; u.security = clamp(u.security * 0.75 + 12, 0, 100); } else u.president = 48;
        notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: `${name(next)} is the new ${role === 'AD' ? 'athletic director' : 'president'}`, body: role === 'AD' ? `${name(p)} is out. The person who will judge your work did not hire you. A sit-down soon would be smart.` : `${name(p)} is stepping down. Big projects and big contracts now go across a new desk.` });
      }
    }
    for (const id of [...t.boosterIds]) {
      const b = world.admins[id];
      if (!b) continue;
      b.age++;
      if (b.age < 84 && !rng.chance(0.025)) continue;
      const next = generateAdmin(rng, 'BOOSTER', s);
      delete world.admins[id];
      world.admins[next.id] = next;
      t.boosterIds = t.boosterIds.map((x) => (x === id ? next.id : x));
      if (t === mine) notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: `${name(b)} steps back from the program`, body: `${name(next)} has taken over that seat at the donor table.` });
    }
  }
}

/** New budgets on July 1, based on how last year went and how much the school cares (11.02, 11.03). */
export function deptYear(world: World, t: Team, wentWell: number): void {
  const d = ensureDept(world, t);
  const u = userOf(world)!;
  const s = world.schools[t.schoolId];
  const fill = d.gate.games ? d.gate.fans / d.gate.seats : 0.5;
  const k = clamp(1 + wentWell * 0.05 + (fill - 0.5) * 0.08 + (u.ad - 50) / 700, 0.88, 1.16);
  d.ops = tidyPay(Math.max(d.ops * 0.5 * k + opsNorm(world, t) * (0.9 + s.basketballPriority * 0.03) * 0.5 * k, opsNorm(world, t) * 0.75));
  d.staffPool = tidyPay(Math.max(d.staffPool * clamp(k + 0.02, 0.96, 1.15), normalPool(world, t)));
  d.gate = freshGate();
  d.donations = 0;
  // Over budget after a cut: trim the biggest luxuries first.
  for (const lv of [2, 1] as const) for (const o of [...OPS].sort((a, b) => b.share - a.share)) if (d.spend[o.key] === lv && opsSpent(world, t) > d.ops) d.spend[o.key] = (lv - 1) as 0 | 1;
  if (t.facilities) for (const f of FACILITIES) t.facilities[f.key] = clamp(facility(t, f.key) - 0.15, 0.3, 10);
  notify(world.seasonState!, world.date, { kind: 'money', teamId: t.id, title: 'This year\'s budgets are in', body: `${wentWell > 0.6 ? 'Winning paid off.' : wentWell < -0.6 ? 'Last season cost you.' : 'About the same as last year.'} You have $${d.ops.toLocaleString()} to run the program and $${d.staffPool.toLocaleString()} for staff salaries.` });
}

/** Schools care more about basketball when it wins and less when it doesn't (11.02). */
export function shiftPriorities(world: World, results: Map<string, number>): void {
  for (const [id, r] of results) {
    const s = world.schools[world.teams[id].schoolId];
    s.basketballPriority = Math.round(clamp(s.basketballPriority + clamp(r, -1.5, 2.5) * 0.07, 1, 5) * 100) / 100;
  }
}

export function priorityWords(world: World, t: Team): string {
  const p = world.schools[t.schoolId].basketballPriority;
  if (p >= 4.4) return 'Basketball is the biggest thing on campus.';
  if (p >= 3.4) return 'Basketball matters here, and it gets heard in budget meetings.';
  if (p >= 2.4) return 'Basketball gets its fair share, no more.';
  return 'Football eats first. Basketball gets what is left.';
}

