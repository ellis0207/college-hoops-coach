import type { Coach, JobOpening, StaffRole, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { generatedCoach } from '../gen/people';
import { LEVEL_TALENT, assistantSalary } from '../gen/world';
import { enterPortal, entryOdds } from '../roster/portal';
import { isLeaving, listText, nm, openMarket, uncommit } from '../roster/recruiting';
import { addDays, dayKey, seasonCalendar, weekday } from '../season/calendar';
import { notify } from '../season/inbox';
import { showCaused } from '../league/state';
import { recordNow, recordOf, teamGames } from '../season/standings';
import {
  ageOf, coachTrait, endStop, ensureCareer, freshIds, isUser, jobValue, name, standing, startStop, tiesTo, typicalSalary, userOf, userTeam,
} from './people';
import { seasonResults, type TeamResult } from './results';

/**
 * The coaching carousel (12.01-12.05, 7.16, 8.08). Athletic directors judge every head coach when his season ends,
 * jobs open from March into April, and each hire tends to open another job. Real coaches are only ever let go for results.
 */

const REAL_ROLES: StaffRole[] = ['ASSOC', 'AC'];
const short = (world: World, id: string) => world.schools[world.teams[id].schoolId].short;

/** Is this worth a headline for the person playing? */
function newsworthy(world: World, t: Team): boolean {
  const mine = world.seasonState?.followTeamId;
  if (jobValue(t) >= 62) return true;
  return !!mine && world.teams[mine]?.conferenceId === t.conferenceId;
}

function log(world: World, day: string, c: Coach, kind: 'fired' | 'retired' | 'hired' | 'interim', teamId: string, fromId?: string): void {
  const moves = ensureCareer(world).moves;
  moves.push({ season: world.season, day, coachId: c.id, name: name(c), kind, teamId, ...(fromId ? { fromId } : {}) });
  if (moves.length > 900) moves.splice(0, moves.length - 900);
}

// ---------------- judging coaches (12.02) ----------------

/** End-of-season verdict on one coach. Returns why he is out, or null. */
export function judgeCoach(world: World, t: Team, r: TeamResult, rng: Rng): 'fired' | 'retired' | null {
  const c = world.coaches[t.headCoachId];
  if (!c || c.interim || isUser(world, c.id)) return null;
  const ad = world.admins[t.adId];
  const short_ = (r.exp - r.pct) * 100 - r.run * 6 - (r.confTitle ? 8 : 0);
  c.seat = clamp((c.seat ?? 0) * 0.55 + clamp(short_, -35, 45) * 0.8, 0, 100);
  const age = ageOf(world, c);
  if (age >= 61 && rng.chance(clamp((age - 60) * 0.017 + (age >= 72 ? 0.2 : 0) + c.seat / 500, 0, 0.75))) return 'retired';
  const patience = ad?.personality.patience ?? 10;
  const meddling = Math.max(0, ...t.boosterIds.map((id) => world.admins[id]?.personality.meddling ?? 0));
  // Money left on the deal buys time, less so where money is easy.
  const owed = Math.max(0, c.contractYears - 1) * (t.level === 'D1' ? 2.6 - t.prestige / 60 : 1);
  const heat = c.seat - (t.level === 'D1' ? 13 : 21) - (patience - 10) * 1.1 + Math.max(0, meddling - 14) * 0.9 - owed - (c.yearsAtSchool <= 1 ? 26 : c.yearsAtSchool === 2 ? 10 : 0) + (t.prestige > 75 ? 4 : 0);
  if (heat > 0 && rng.chance(clamp(0.35 + heat / 24, 0, 0.95))) return 'fired';
  if (c.contractYears <= 0 && c.seat > 8 && rng.chance(0.5)) return 'fired';
  // Off-court trouble is only ever written for made-up people.
  if (!c.real && c.skills.ethics <= 5 && rng.chance(0.02)) return 'fired';
  return null;
}

/** Judge every team whose season is over, spread over the days that follow. */
function judgeWave(world: World, day: string, late: boolean, rng: Rng): void {
  const st = world.seasonState!;
  const cw = ensureCareer(world);
  const cut = addDays(seasonCalendar(st.year).selectionSunday, 1);
  const results = seasonResults(world, st);
  const stillOn = new Set<string>();
  for (const g of st.games) if (g.day >= cut) { stillOn.add(g.homeId); stillOn.add(g.awayId); }
  for (const t of Object.values(world.teams)) {
    if (stillOn.has(t.id) !== late || cw.openings.some((o) => o.teamId === t.id)) continue;
    const why = judgeCoach(world, t, results.get(t.id)!, rng);
    if (why) cw.due.push({ teamId: t.id, day: addDays(day, late ? rng.int(0, 5) : rng.int(0, 9)), why });
  }
}

// ---------------- jobs open ----------------

/** The head coach is out: an interim runs the program and the search begins. */
export function vacate(world: World, t: Team, why: JobOpening['why'], rng: Rng, quiet = false, fallout = true): JobOpening {
  const cw = ensureCareer(world);
  const day = dayKey(world.date);
  const cal = seasonCalendar(world.season);
  const c = world.coaches[t.headCoachId];
  if (c && c.role === 'HC') {
    if (!isUser(world, c.id)) {
      endStop(world, c, why, recordOf(world.seasonState!, t.id));
      if (why === 'fired') c.reputation = Math.max(3, c.reputation - 7);
      if (why === 'retired') c.retired = true;
      c.lastSeason = world.season;
    }
    if (c.teamId === t.id) c.teamId = null;
    if (why !== 'left') log(world, day, c, why, t.id);
  }
  installInterim(world, t, rng);
  const midseason = day > `${world.season}-10-01` && day < cal.regularEnd;
  const o: JobOpening = {
    teamId: t.id, opened: day, why, prevId: c?.id ?? '', board: [],
    fill: midseason ? addDays(cal.selectionSunday, rng.int(4, 14)) : addDays(day, rng.int(8, 17)),
  };
  cw.openings.push(o);
  o.board = shortList(world, t, rng).slice(0, 4).map((x) => x.c.id);
  if (!quiet && c && newsworthy(world, t)) {
    const line = why === 'fired' ? `${short(world, t.id)} parts ways with ${name(c)}` : why === 'retired' ? `${name(c)} retires` : `${name(c)} leaves ${short(world, t.id)}`;
    const names = o.board.map((id) => world.coaches[id]).filter(Boolean).map((x) => `${name(x)}${x.teamId ? ` (${short(world, x.teamId)})` : ''}`);
    notify(world.seasonState!, world.date, { kind: 'job', title: line, body: `${name(world.coaches[t.headCoachId])} will run the team for now. ${names.length ? `Early names to watch: ${listText(names)}.` : ''}` });
  }
  if (fallout) coachFallout(world, t.id, rng);
  return o;
}

function installInterim(world: World, t: Team, rng: Rng): void {
  const staff = t.staffIds.map((id) => world.coaches[id]).filter(Boolean);
  let c = staff.find((x) => x.role === 'ASSOC') ?? staff.filter((x) => x.role === 'AC').sort((a, b) => b.reputation - a.reputation)[0];
  if (!c) {
    freshIds(world);
    c = generatedCoach(rng, { role: 'ASSOC', teamId: t.id, quality: LEVEL_TALENT[t.level].coach + t.prestige / 14, season: world.season });
    world.coaches[c.id] = c;
  }
  t.staffIds = t.staffIds.filter((id) => id !== c.id);
  c.role = 'HC';
  c.interim = true;
  c.teamId = t.id;
  c.seat = 0;
  t.headCoachId = c.id;
}

// ---------------- hiring (12.04) ----------------

interface Candidate { c: Coach; score: number }

/** Who would take this job and how much the school wants each of them, best first. */
export function shortList(world: World, t: Team, rng: Rng): Candidate[] {
  const J = jobValue(t);
  const out: Candidate[] = [];
  // Nobody takes a second new job in the same spring.
  const moved = new Set(ensureCareer(world).moves.filter((m) => m.season === world.season && m.kind === 'hired').map((m) => m.coachId));
  const taken = new Set(ensureCareer(world).openings.map((o) => o.prevId));
  for (const id in world.coaches) {
    const c = world.coaches[id];
    if (c.retired || moved.has(id) || isUser(world, id) || (c.teamId === t.id && c.role !== 'HC') || (c.interim && c.teamId !== t.id)) continue;
    if (showCaused(world, id) && t.level !== 'JUCO' && t.level !== 'NAIA') continue;
    const cur = c.teamId ? world.teams[c.teamId] : null;
    if (cur ? c.role !== 'HC' && !REAL_ROLES.includes(c.role) : c.careerWins < 25) continue;
    if (taken.has(id) && !cur && world.coaches[id].stops?.at(-1)?.teamId === t.id) continue;
    const s = standing(world, c);
    if (s > J + 16 || s < J - 26) continue;
    if (cur && c.role === 'HC' && !c.interim) {
      const step = J - jobValue(cur);
      const wants = 5 + (coachTrait(c, 'loyalty') - 10) * 0.9 - (coachTrait(c, 'ambition') - 10) * 0.5 - (c.seat ?? 0) / 6 + (c.yearsAtSchool < 2 ? 8 : 0);
      if (step < wants) continue;
    }
    const age = ageOf(world, c);
    if (age > 68) continue;
    const tie = tiesTo(world, c, t);
    const interim = c.interim && c.teamId === t.id ? 3 + (recordNow(world, t.id).w > 20 ? 3 : 0) : 0;
    out.push({ c, score: s + (tie === 'alma mater' ? 7 : tie === 'home state' ? 3 : tie ? 1 : 0) + interim - (c.seat ?? 0) / 5 - Math.max(0, age - 58) * 1.2 + (c.role !== 'HC' ? -2 : 0) + rng.normal(0, 5) });
  }
  return out.sort((a, b) => b.score - a.score).slice(0, 12);
}

/** Give the job to someone and tidy up everything he leaves behind. */
export function hire(world: World, t: Team, c: Coach, rng: Rng): void {
  const cw = ensureCareer(world);
  const day = dayKey(world.date);
  const from = c.teamId ? world.teams[c.teamId] : null;
  const wasHead = c.role === 'HC' && !c.interim;
  const inHouse = from === t;
  cw.openings = cw.openings.filter((o) => o.teamId !== t.id);
  // The interim goes back down the bench, or out the door.
  const interim = world.coaches[t.headCoachId];
  if (interim && interim !== c) {
    interim.interim = false;
    if (t.staffIds.some((id) => world.coaches[id]?.role === 'ASSOC') || (!isUser(world, c.id) && rng.chance(0.4))) release(world, interim); else { interim.role = 'ASSOC'; interim.teamId = t.id; t.staffIds.unshift(interim.id); }
  }
  if (!c.stops) c.stops = c.teamId ? [{ teamId: c.teamId, role: c.interim ? 'ASSOC' : c.role, from: world.season - Math.max(0, c.yearsAtSchool) }] : [];
  if (!inHouse && from && !wasHead) from.staffIds = from.staffIds.filter((id) => id !== c.id);
  const u = userOf(world);
  const mine = userTeam(world);
  if (u && mine && from === mine && !wasHead) {
    u.tree.push({ coachId: c.id, day });
    u.timeline.push({ day, text: `${name(c)} left your staff to become head coach at ${short(world, t.id)}` });
    c.mentorId = u.coachId;
    notify(world.seasonState!, world.date, { kind: 'staff', teamId: mine.id, title: `${name(c)} is a head coach`, body: `${short(world, t.id)} hired your ${c.role === 'ASSOC' ? 'associate head coach' : 'assistant'}. "Everything I know about running a program, I learned here," ${name(c)} said.` });
  } else if (from && !wasHead && !inHouse) c.mentorId ??= from.headCoachId;
  if (from && wasHead && !inHouse) {
    endStop(world, c, 'left', recordOf(world.seasonState!, from.id));
    c.teamId = null;
    vacate(world, from, 'left', rng, jobValue(from) < 50);
    // His top assistant often comes along.
    const pal = from.staffIds.map((id) => world.coaches[id]).find((x) => x?.role === 'AC');
    if (pal && rng.chance(0.4) && t !== mine) { from.staffIds = from.staffIds.filter((id) => id !== pal.id); const out = t.staffIds.map((id) => world.coaches[id]).find((x) => x?.role === 'AC'); if (out) { t.staffIds = t.staffIds.filter((id) => id !== out.id); release(world, out); } pal.teamId = t.id; pal.yearsAtSchool = 0; t.staffIds.push(pal.id); fillStaff(world, from, rng); }
  } else if (!inHouse || c.interim) { const s = c.stops[c.stops.length - 1]; if (s && s.to === undefined) { s.to = world.season; s.left = 'left'; } }
  c.role = 'HC';
  delete c.interim;
  c.specialty = 'none';
  c.teamId = t.id;
  c.yearsAtSchool = 0;
  c.seat = 0;
  c.contractYears = rng.int(4, 6);
  c.salary = typicalSalary(world, t);
  t.headCoachId = c.id;
  startStop(world, c, t.id, 'HC');
  if (from && !wasHead && !inHouse) fillStaff(world, from, rng);
  fillStaff(world, t, rng);
  t.fanMood = clamp(t.fanMood + clamp((standing(world, c) - jobValue(t)) / 2 + 6, -4, 14), 5, 95);
  if (isUser(world, c.id)) return;
  log(world, day, c, 'hired', t.id, from && !inHouse ? from.id : undefined);
  if (newsworthy(world, t) || (from && newsworthy(world, from) && wasHead)) {
    notify(world.seasonState!, world.date, { kind: 'job', title: `${short(world, t.id)} hires ${name(c)}`, body: inHouse ? 'The interim gets the job for good.' : from ? `${wasHead ? 'The new coach' : 'A first-time head coach,'} comes from ${short(world, from.id)}.` : 'The new coach has been out of work and gets another chance.' });
  }
}

function release(world: World, c: Coach): void {
  const t = c.teamId ? world.teams[c.teamId] : null;
  if (t) t.staffIds = t.staffIds.filter((id) => id !== c.id);
  c.teamId = null;
  c.lastSeason = world.season;
  if (c.role === 'HC') c.role = 'ASSOC';
}

/** Teams that run themselves replace whoever left. Yours waits for you, except to keep the lights on. */
export function fillStaff(world: World, t: Team, rng: Rng): void {
  if (t === userTeam(world)) return;
  const tier = world.conferences[t.conferenceId]?.tier;
  const want: StaffRole[] = (['ASSOC', 'AC', 'AC', 'DBO', 'GM', 'ANALYST', 'SC'] as StaffRole[]).slice(0, t.level === 'D1' ? (tier === 'power' ? 7 : tier === 'high' ? 6 : 4) : LEVEL_TALENT[t.level].staff);
  freshIds(world);
  for (const role of ['ASSOC', 'AC', 'DBO', 'GM', 'ANALYST', 'SC'] as StaffRole[]) {
    let have = t.staffIds.filter((id) => world.coaches[id]?.role === role).length;
    const need = want.filter((x) => x === role).length;
    while (have++ < need) {
      const c = generatedCoach(rng, { role, teamId: t.id, quality: LEVEL_TALENT[t.level].coach - 1 + t.prestige / 12, season: world.season });
      c.salary = assistantSalary(rng, t.prestige, role, t.level);
      c.yearsAtSchool = 0;
      world.coaches[c.id] = c;
      t.staffIds.push(c.id);
    }
  }
}

// ---------------- what a change does to the roster (7.16, 8.08, 12.15) ----------------

/** Commitments wobble and players get a window to leave. `follow` is where the old coach went, if players may come along. */
export function coachFallout(world: World, teamId: string, rng: Rng, follow?: { teamId: string; rel: Record<string, number>; trust: number }): { left: string[]; followed: string[] } {
  const t = world.teams[teamId];
  const day = dayKey(world.date);
  const cal = seasonCalendar(world.season);
  const mine = world.seasonState!.followTeamId;
  const m = openMarket(world, day, `change:${teamId}`);
  const left: string[] = [];
  const followed: string[] = [];
  t.coachLeft = day;
  const court = (p: (typeof m.files)[number], rel: number) => {
    if (!follow || !p.recruit) return;
    p.recruit.suitors[follow.teamId] = { i: clamp(rel + 12, 40, 95), offer: 'firm' };
    delete p.recruit.flipped;
    followed.push(nm(p));
  };
  for (const p of m.files) {
    const f = p.recruit;
    if (!f || f.to !== teamId) continue;
    const rel = follow?.rel[p.id] ?? 0;
    if (!rng.chance(f.signed ? 0.16 + (rel > 65 ? 0.25 : 0) : 0.42 + (rel > 55 ? 0.25 : 0) - (p.personality.loyalty - 10) * 0.015)) continue;
    uncommit(m, p);
    f.decide = addDays(day, rng.int(8, 30));
    if (f.suitors[teamId]) f.suitors[teamId].i = Math.max(0, f.suitors[teamId].i - 18);
    left.push(nm(p));
    if (rel > 45) court(p, rel);
  }
  // A coaching change opens the portal for that team at any time of year.
  const inSeason = day > cal.opening && day < cal.selectionSunday;
  if (!inSeason && day > cal.selectionSunday) {
    for (const id of [...t.playerIds]) {
      const p = world.players[id];
      if (!p || isLeaving(p, t) || p.recruit) continue;
      const rel = follow?.rel[id] ?? 0;
      const comes = rel > 62 && rng.chance((rel - 50) / 75);
      if (!comes && !rng.chance(entryOdds(world, p, t) * 0.4)) continue;
      enterPortal(m, p);
      if (comes) court(p, rel);
    }
  }
  if (left.length && mine === teamId) notify(world.seasonState!, world.date, { kind: 'recruiting', teamId, title: `${left.length} ${left.length === 1 ? 'recruit backs' : 'recruits back'} out after the coaching change`, body: `${listText(left)} ${left.length === 1 ? 'is' : 'are'} reopening ${left.length === 1 ? 'his' : 'their'} recruitment. ${left.length === 1 ? 'He is' : 'They are'} willing to hear from whoever gets the job.` });
  return { left, followed };
}

// ---------------- day by day ----------------

export function carouselDay(world: World, day: string): void {
  const st = world.seasonState!;
  const cw = ensureCareer(world);
  const cal = seasonCalendar(st.year);
  const rng = new Rng(`carousel:${world.seed}:${day}`);
  if (day === addDays(cal.selectionSunday, 1)) judgeWave(world, day, false, rng.fork('early'));
  if (day === addDays(cal.title, 1)) judgeWave(world, day, true, rng.fork('late'));

  // Now and then a school can't wait for March (12.03).
  if (weekday(day) === 1 && day > `${st.year + 1}-01-05` && day < addDays(cal.regularEnd, -10)) {
    for (const t of Object.values(world.teams)) {
      const c = world.coaches[t.headCoachId];
      if (t.level !== 'D1' || !c || c.interim || isUser(world, c.id) || (c.seat ?? 0) < 14) continue;
      const r = recordNow(world, t.id);
      if (r.w / Math.max(1, r.w + r.l) < 0.36 && rng.chance(0.012)) cw.due.push({ teamId: t.id, day: addDays(day, 1), why: 'fired' });
    }
  }

  const now = cw.due.filter((d) => d.day <= day);
  if (now.length) {
    cw.due = cw.due.filter((d) => d.day > day);
    for (const d of now) {
      const t = world.teams[d.teamId];
      if (t && t !== userTeam(world) && !cw.openings.some((o) => o.teamId === t.id)) vacate(world, t, d.why, rng);
    }
  }

  const jobs = userOf(world)?.jobs ?? [];
  // The best jobs go first, and their hires open the next ones.
  const ready = cw.openings.filter((o) => o.fill <= day).sort((a, b) => jobValue(world.teams[b.teamId]) - jobValue(world.teams[a.teamId]));
  for (const o of ready) {
    if (jobs.some((j) => j.teamId === o.teamId)) { o.fill = addDays(day, 1); continue; }
    const t = world.teams[o.teamId];
    const list = shortList(world, t, rng);
    let c = list[0]?.c;
    if (!c) {
      freshIds(world);
      c = generatedCoach(rng, { role: 'HC', teamId: null, quality: LEVEL_TALENT[t.level].coach + t.prestige / 10, season: world.season });
      world.coaches[c.id] = c;
    }
    hire(world, t, c, rng);
  }
  // Nobody heads into summer practice without a coach.
  if (day === addDays(cal.rollover, -8)) for (const o of cw.openings) if (o.fill > addDays(day, 5)) o.fill = addDays(day, 2);
}

/** Has this team played its last game? */
export const seasonOver = (world: World, teamId: string): boolean => {
  const gs = teamGames(world.seasonState!, teamId);
  return gs.length > 0 && gs.every((g) => g.result);
};
