import type { Coach, Player, StaffRole, StaffSpecialty, Team, UserCareer, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { generatedCoach } from '../gen/people';
import { LEVEL_TALENT, assistantSalary } from '../gen/world';
import { hash01 } from '../roster/market';
import { spend, type ActionResult } from '../roster/program';
import { addDays, dayKey, seasonCalendar } from '../season/calendar';
import { notify } from '../season/inbox';
import { ensureDept, payroll } from './dept';
import { coachTrait, freshIds, jobValue, name, nudge, regionOfState, startStop, tidyPay, userCoach, userOf, userTeam } from './people';
import { pushScene } from './scenes';

/** The people who work for you (Part 10). */

export const ROLE_NAME: Record<StaffRole, string> = {
  HC: 'Head coach', ASSOC: 'Associate head coach', AC: 'Assistant coach', DBO: 'Director of basketball operations', GM: 'General manager',
  ANALYST: 'Analytics coordinator', SC: 'Strength coach', VIDEO: 'Video coordinator', TRAINER: 'Athletic trainer', ACADEMIC: 'Academic advisor', GA: 'Graduate assistant',
};
export const ROLE_JOB: Record<StaffRole, string> = {
  HC: '', ASSOC: 'Your right hand. Recruits, coaches, and runs the team if you are gone.', AC: 'Recruits, teaches, and scouts.', DBO: 'Keeps the trains running and gives your staff more hours.',
  GM: 'Handles the roster budget and tells you where it stands.', ANALYST: 'Finds edges in the numbers and sharpens scouting.', SC: 'Makes players stronger over the summer.',
  VIDEO: 'Cuts film for every opponent, so you study less and know more.', TRAINER: 'Gets injured players back sooner.', ACADEMIC: 'Keeps players eligible.', GA: 'Cheap, eager, and up at five in the morning.',
};
/** Titles you can hand an assistant (10.02). */
export const SPECIALTIES: { id: StaffSpecialty; name: string }[] = [
  { id: 'recruiting', name: 'Recruiting coordinator' }, { id: 'defense', name: 'Defensive coordinator' }, { id: 'offense', name: 'Offensive coordinator' },
  { id: 'big-men', name: 'Big man coach' }, { id: 'guards', name: 'Guards coach' }, { id: 'shooting', name: 'Shooting coach' },
  { id: 'player-development', name: 'Player development' }, { id: 'scouting', name: 'Scouting coordinator' },
];
export const specialtyName = (s: StaffSpecialty) => SPECIALTIES.find((x) => x.id === s)?.name ?? '';

export const ROLE_ORDER: StaffRole[] = ['ASSOC', 'AC', 'GM', 'DBO', 'ANALYST', 'VIDEO', 'SC', 'TRAINER', 'ACADEMIC', 'GA'];
export function slots(world: World, t: Team): Partial<Record<StaffRole, number>> {
  const tier = world.conferences[t.conferenceId]?.tier;
  if (t.level === 'D1') return { ASSOC: 1, AC: tier === 'power' || tier === 'high' ? 3 : 2, GM: 1, DBO: 1, ANALYST: 1, VIDEO: 1, SC: 1, TRAINER: 1, ACADEMIC: 1, GA: 2 };
  return { ASSOC: 1, AC: 2, DBO: 1, SC: 1, TRAINER: 1, ACADEMIC: 1, GA: 2 };
}
export const openSlots = (world: World, t: Team, role: StaffRole) => (slots(world, t)[role] ?? 0) - t.staffIds.filter((id) => world.coaches[id]?.role === role).length;

export const staffRel = (world: World, id: string) => userOf(world)?.staff[id] ?? 46 + Math.round(hash01(`staff:${id}`) * 12);
/** Pay left after everyone on staff and anyone you let go. */
export const poolLeft = (world: World, t: Team) => ensureDept(world, t).staffPool - payroll(world, t) - (userOf(world)?.deadMoney ?? 0);

/** The skill that matters most for a role. */
export function roleSkill(c: Coach, role = c.role): number {
  const s = c.skills;
  switch (role) {
    case 'GM': return (s.networking * 2 + s.media) / 3;
    case 'DBO': return (s.discipline + s.networking) / 2;
    case 'ANALYST': return (s.scouting + s.adaptability) / 2;
    case 'VIDEO': return s.scouting;
    case 'SC': return s.development;
    case 'TRAINER': return (s.development + s.discipline) / 2;
    case 'ACADEMIC': return (s.discipline + s.motivation) / 2;
    default: return (s.recruiting + s.development + s.scouting + Math.max(s.offense, s.defense)) / 4;
  }
}

const GRADE: [number, string][] = [[17, 'One of the best in the business'], [14.5, 'Excellent'], [12, 'Very good'], [9.5, 'Solid'], [7, 'Learning on the job'], [4.5, 'Overmatched'], [0, 'A favor to someone']];
const TIERS: [number, string][] = [[17, 'elite'], [14, 'a real strength'], [11, 'good'], [8, 'fine'], [5, 'a weak spot'], [0, 'a problem']];
/** Reading someone else's assistant takes an interview; your own you see every day. Can be off. */
export function staffRead(world: World, c: Coach, role: StaffRole = c.role): { grade: string; notes: string[] } {
  const u = userOf(world);
  const mine = c.teamId && userTeam(world)?.id === c.teamId;
  const known = !!mine || !!u?.interviewed[c.id];
  const fog = known ? 0.7 : 2.8;
  const n = (v: number, k: string) => v + new Rng(`read:${c.id}:${k}:${known}`).normal(0, fog);
  const word = (list: [number, string][], v: number) => (list.find(([t]) => v >= t) ?? list[list.length - 1])[1];
  const grade = word(GRADE, n(roleSkill(c, role), 'role'));
  const notes: string[] = [];
  const s = c.skills;
  const areas: [string, number][] = role === 'ASSOC' || role === 'AC' || role === 'GA'
    ? [['Recruiting', s.recruiting], ['Teaching', s.development], ['Scouting', s.scouting], ['Offense', s.offense], ['Defense', s.defense]] : [];
  const ranked = areas.map(([k, v]) => [k, n(v, k)] as [string, number]).sort((a, b) => b[1] - a[1]);
  if (ranked.length) { notes.push(`${ranked[0][0]} is ${word(TIERS, ranked[0][1])}.`); if (known) notes.push(`${ranked[1][0]} is ${word(TIERS, ranked[1][1])}. ${ranked[4][0]} is ${word(TIERS, ranked[4][1])}.`); }
  if (known) notes.push(...personalityNotes(c));
  return { grade, notes };
}
export function personalityNotes(c: Coach): string[] {
  const out: string[] = [];
  const a = coachTrait(c, 'ambition');
  const l = coachTrait(c, 'loyalty');
  if (a >= 14) out.push('Wants to run a program someday, and soon.'); else if (a <= 6) out.push('Happy being an assistant.');
  if (l >= 14) out.push('Loyal to the people who hired them.'); else if (l <= 6) out.push('Always has a resume ready.');
  if (coachTrait(c, 'temper') >= 15) out.push('Runs hot.');
  if (coachTrait(c, 'ego') >= 15) out.push('Likes credit.');
  if (coachTrait(c, 'drive') >= 15) out.push('Outworks everyone.');
  return out.length ? out : ['Gets along with everybody.'];
}
export function relWords(v: number): string {
  if (v >= 80) return 'Would follow you anywhere';
  if (v >= 62) return 'Believes in you';
  if (v >= 44) return 'Professional';
  if (v >= 26) return 'Keeping some distance';
  return 'Looking for the exit';
}
export function staffRoomWords(v: number): string {
  if (v >= 76) return 'The staff room is full of laughter and arguments about ball screens.';
  if (v >= 58) return 'The staff works well together.';
  if (v >= 40) return 'Everyone does their job and goes home.';
  if (v >= 24) return 'Two camps have formed, and they eat lunch at different times.';
  return 'The staff room is quiet in a bad way.';
}

// ---------------- searching and hiring (10.04, 10.06) ----------------

/** What someone wants to be paid to come work for you. */
export function staffAsk(world: World, c: Coach, role: StaffRole, t: Team): number {
  const base = assistantSalary(new Rng(`ask:${c.id}:${role}:${t.id}`), t.prestige, role, t.level);
  const quality = 0.72 + clamp(roleSkill(c, role) / 20, 0, 1) * 0.62;
  const from = c.teamId ? Math.max(0, c.salary * 1.05) : 0;
  return tidyPay(Math.max(base * quality, c.role === 'HC' ? 0 : from) * (1 - (staffRel(world, c.id) - 50) / 400));
}

/** Applicants for an open job, refreshed every few weeks. Former staff show up when they would come. */
export function candidates(world: World, role: StaffRole): Coach[] {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t) return [];
  const day = dayKey(world.date);
  const hit = u.search[role];
  if (hit && hit.day > addDays(day, -30)) return hit.ids.map((id) => world.coaches[id]).filter((c) => c && c.teamId !== t.id && !c.retired);
  const rng = new Rng(`search:${world.seed}:${role}:${day}`);
  const ids: string[] = [];
  const bench = role === 'ASSOC' || role === 'AC';
  if (role === 'GA') {
    freshIds(world);
    for (const g of u.gaHopefuls) ids.push(playerToCoach(world, g, t.id).id);
    u.gaHopefuls = [];
  }
  // People you have worked with before.
  if (role !== 'GA') for (const id of Object.keys(u.staff)) {
    const c = world.coaches[id];
    if (c && !c.retired && c.teamId !== t.id && c.role !== 'HC' && (u.staff[id] ?? 0) > 50 && (bench ? ['ASSOC', 'AC', 'GA'].includes(c.role) : c.role === role)) ids.push(id);
  }
  const J = jobValue(t);
  const pool = Object.values(world.coaches).filter((c) => !c.retired && !ids.includes(c.id) && c.id !== u.coachId && (bench ? c.role === 'AC' || c.role === 'ASSOC' : c.role === role)
    && (c.teamId ? c.teamId !== t.id && jobValue(world.teams[c.teamId]) < J + (role === 'ASSOC' && c.role === 'AC' ? 8 : 1) && jobValue(world.teams[c.teamId]) > J - 28 : true));
  const free = rng.shuffle(pool.filter((c) => !c.teamId)).slice(0, 3);
  const busy = rng.shuffle(pool.filter((c) => c.teamId)).slice(0, role === 'GA' ? 0 : 4);
  ids.push(...free.map((c) => c.id), ...busy.map((c) => c.id));
  freshIds(world);
  while (ids.length < 7) {
    const c = generatedCoach(rng, { role, teamId: null, quality: LEVEL_TALENT[t.level].coach - 1 + t.prestige / 12 + (role === 'GA' ? -3 : 0) + rng.normal(0, 1.5), season: world.season });
    c.lastSeason = world.season;
    world.coaches[c.id] = c;
    ids.push(c.id);
  }
  u.search[role] = { day, ids };
  return ids.map((id) => world.coaches[id]);
}

function playerToCoach(world: World, g: UserCareer['gaHopefuls'][number], teamId: string): Coach {
  const rng = new Rng(`ga:${g.name}:${world.season}`);
  const c = generatedCoach(rng, { role: 'GA', teamId: null, quality: 5 + g.iq / 16, season: world.season });
  Object.assign(c, { firstName: g.first, lastName: g.last, birthYear: world.season - g.age, hometown: g.home, face: { ...g.face, age: g.age }, almaMater: world.schools[teamId].short, playedFor: teamId, lastSeason: world.season });
  c.skills.motivation = clamp(c.skills.motivation + g.lead / 5, 1, 20);
  world.coaches[c.id] = c;
  userOf(world)!.staff[c.id] = 78;
  return c;
}

/** Players who might stay on after they graduate (10.13). Called on July 1, before they are gone. */
export function noteGraduates(world: World, ps: Player[]): void {
  const u = userOf(world);
  if (!u) return;
  u.gaHopefuls = ps.filter((p) => p.ratings.iq >= 55 && p.personality.leadership >= 12 && !p.draft?.staying).sort((a, b) => b.ratings.iq - a.ratings.iq).slice(0, 2)
    .map((p) => ({ name: name(p), first: p.firstName, last: p.lastName, iq: p.ratings.iq, lead: p.personality.leadership, home: { city: p.hometown.city, state: p.hometown.state }, face: p.face, age: p.age + 1 }));
  if (u.gaHopefuls.length) { delete u.search.GA; notify(world.seasonState!, world.date, { kind: 'staff', title: `${u.gaHopefuls[0].name} wants to coach`, body: 'He asked about staying on as a graduate assistant. He will be on the list if you have a spot on the Staff page.' }); }
}

export function interviewStaff(world: World, id: string): ActionResult {
  const u = userOf(world);
  const t = userTeam(world);
  const c = world.coaches[id];
  if (!u || !t || !c) return { ok: false, text: 'Nobody answered.' };
  if (u.interviewed[id]) return { ok: false, text: 'You have already sat down together.' };
  if (!spend(world, t, 1)) return { ok: false, text: 'Not enough hours left this week.' };
  u.interviewed[id] = dayKey(world.date);
  return { ok: true, text: `You spent an hour with ${name(c)}. ${personalityNotes(c)[0]}` };
}

export function hireStaff(world: World, id: string, role: StaffRole, salary: number, years: number, specialty?: StaffSpecialty): ActionResult {
  const u = userOf(world);
  const t = userTeam(world);
  const c = world.coaches[id];
  if (!u || !t || !c) return { ok: false, text: 'Nobody answered.' };
  if (openSlots(world, t, role) <= 0) return { ok: false, text: `You have no open spot for ${ROLE_NAME[role].toLowerCase()}. Let someone go first.` };
  if (salary > poolLeft(world, t)) return { ok: false, text: 'That is more than the salary pool has left.' };
  const day = dayKey(world.date);
  const cal = seasonCalendar(world.season);
  const from = c.teamId ? world.teams[c.teamId] : null;
  if (from && day > cal.opening && day < cal.regularEnd) return { ok: false, text: `${name(c)} will not leave a team in the middle of a season.` };
  if ((u.closed[`staff:${id}`] ?? '') > addDays(day, -30)) return { ok: false, text: 'That conversation is over for now.' };
  const ask = staffAsk(world, c, role, t);
  const pull = salary / Math.max(1, ask) - 1 + (years - 2) * 0.03 + (staffRel(world, id) - 50) / 220 + (role === 'ASSOC' && c.role === 'AC' ? 0.12 : 0) + (from ? (jobValue(t) - jobValue(from)) / 90 : 0.06) - (from && coachTrait(c, 'loyalty') > 13 ? 0.08 : 0);
  const rng = new Rng(`hire:${world.seed}:${id}:${day}:${salary}`);
  if (pull < rng.range(-0.07, 0.03)) {
    if (pull < -0.25) { u.closed[`staff:${id}`] = day; return { ok: false, text: `${name(c)} was insulted, and hung up.` }; }
    return { ok: false, text: rng.pick([`${name(c)} wants more than that.`, `"I would love to, but I have to look after myself," ${name(c)} said.`, `${name(c)} likes the job, not the number.`]) };
  }
  if (from) { from.staffIds = from.staffIds.filter((x) => x !== id); const s = c.stops?.at(-1); if (s && s.to === undefined) { s.to = world.season; s.left = 'left'; } }
  c.role = role;
  if (specialty) c.specialty = specialty;
  c.teamId = t.id;
  c.salary = salary;
  c.contractYears = years;
  c.yearsAtSchool = 0;
  startStop(world, c, t.id, role);
  t.staffIds.push(id);
  u.staff[id] = nudge(staffRel(world, id), 6);
  if (t.program && (role === 'ASSOC' || role === 'AC')) t.program.regions[id] = regionOfState(c.hometown.state || world.schools[t.schoolId].state) ?? 'Midwest';
  if (u.search[role]) u.search[role]!.ids = u.search[role]!.ids.filter((x) => x !== id);
  // A recruiter's home ties come along.
  if (t.program && c.hometown.state) t.program.pipelines[c.hometown.state] = clamp((t.program.pipelines[c.hometown.state] ?? 0) + c.skills.recruiting * 1.1, 0, 100);
  return { ok: true, text: `${name(c)} is on your staff${from ? `, away from ${world.schools[from.schoolId].short}` : ''}.` };
}

/** What letting someone go costs this year. */
export const staffBuyout = (c: Coach) => tidyPay(c.salary * Math.max(0, c.contractYears - 0.5) * 0.5);

export function fireStaff(world: World, id: string): ActionResult {
  const u = userOf(world);
  const t = userTeam(world);
  const c = world.coaches[id];
  if (!u || !t || !c || !t.staffIds.includes(id)) return { ok: false, text: 'They do not work for you.' };
  const cost = staffBuyout(c);
  t.staffIds = t.staffIds.filter((x) => x !== id);
  for (const b of t.program?.board ?? []) if (b.staffId === id) delete b.staffId;
  delete t.program?.regions[id];
  c.teamId = null;
  c.lastSeason = world.season;
  const s = c.stops?.at(-1);
  if (s && s.to === undefined) { s.to = world.season; s.left = 'fired'; }
  u.staff[id] = nudge(staffRel(world, id), -35);
  u.deadMoney += cost;
  for (const x of t.staffIds) u.staff[x] = nudge(staffRel(world, x), -3);
  u.staffChemistry = nudge(u.staffChemistry, -5);
  return { ok: true, text: `You let ${name(c)} go.${cost ? ` The rest of the deal costs $${cost.toLocaleString()} from this year's pool.` : ''} The others noticed.` };
}

/** New deal or new title for someone already here. */
export function reworkStaff(world: World, id: string, salary: number, years: number, role: StaffRole, specialty: StaffSpecialty): ActionResult {
  const u = userOf(world);
  const t = userTeam(world);
  const c = world.coaches[id];
  if (!u || !t || !c || !t.staffIds.includes(id)) return { ok: false, text: 'They do not work for you.' };
  if (salary - c.salary > poolLeft(world, t)) return { ok: false, text: 'The salary pool cannot cover that raise.' };
  if (role !== c.role && openSlots(world, t, role) <= 0) return { ok: false, text: `Someone already has that job: ${ROLE_NAME[role].toLowerCase()}.` };
  if (salary < c.salary * 0.98) return { ok: false, text: 'Nobody signs up for a pay cut.' };
  const up = (salary - c.salary) / Math.max(1, c.salary);
  const better = ROLE_ORDER.indexOf(role) < ROLE_ORDER.indexOf(c.role);
  const lift = clamp(up * 45, 0, 14) + (better ? 9 : role !== c.role ? -10 : 0) + (years > c.contractYears ? 3 : 0);
  c.salary = salary; c.contractYears = years; c.role = role; c.specialty = specialty;
  u.staff[id] = nudge(staffRel(world, id), lift);
  return { ok: true, text: lift > 8 ? `${name(c)} shook your hand twice.` : lift >= 0 ? `Done. ${name(c)} is on the new terms.` : `${name(c)} signed it without saying much.` };
}

export function staffMeal(world: World): ActionResult {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t) return { ok: false, text: 'You need a staff first.' };
  const day = dayKey(world.date);
  if ((u.called.meal ?? '') > addDays(day, -14)) return { ok: false, text: 'You just did that. Let them get some work done.' };
  if (!spend(world, t, 2)) return { ok: false, text: 'Not enough hours left this week.' };
  u.called.meal = day;
  for (const id of t.staffIds) u.staff[id] = nudge(staffRel(world, id), 2);
  u.staffChemistry = nudge(u.staffChemistry, 5);
  return { ok: true, text: 'You took everyone to dinner. Basketball came up after four minutes.' };
}

// ---------------- the staff room over time (10.08, 10.10) ----------------

const clash = (a: Coach, b: Coach) => hash01(`pair:${[a.id, b.id].sort().join(':')}`) + (coachTrait(a, 'ego') + coachTrait(b, 'ego') + coachTrait(a, 'temper') + coachTrait(b, 'temper') - 42) / 60;

export function staffWeekly(world: World, day: string): void {
  const u = userOf(world);
  const t = userTeam(world);
  const me = userCoach(world);
  if (!u || !t || !me) return;
  const rng = new Rng(`staffroom:${world.seed}:${day}`);
  const staff = t.staffIds.map((id) => world.coaches[id]).filter(Boolean);
  let worst: { a: Coach; b: Coach; v: number } | null = null;
  let sum = 0;
  let n = 0;
  const bench = staff.filter((c) => c.role === 'ASSOC' || c.role === 'AC' || c.role === 'GM');
  for (let i = 0; i < bench.length; i++) for (let j = i + 1; j < bench.length; j++) { const v = clash(bench[i], bench[j]); sum += v; n++; if (v > (worst?.v ?? 0)) worst = { a: bench[i], b: bench[j], v }; }
  const target = clamp(80 - (n ? sum / n : 0.5) * 48 + (me.skills.motivation - 10) * 1.2, 10, 92);
  u.staffChemistry = nudge(u.staffChemistry, (target - u.staffChemistry) * 0.05 + rng.normal(0, 0.8));
  for (const c of staff) {
    const fair = c.salary / Math.max(1, staffAsk(world, c, c.role, t));
    const aim = 50 + clamp((fair - 1) * 60, -18, 14) + (u.staffChemistry - 50) * 0.25 + (coachTrait(c, 'loyalty') - 10) * 1.3 + (u.security - 50) * 0.1;
    u.staff[c.id] = nudge(staffRel(world, c.id), (aim - staffRel(world, c.id)) * 0.035);
  }
  if (worst && worst.v > 0.86 && rng.chance(0.02) && !u.scenes.some((s) => s.kind === 'staff-clash')) pushScene(world, { kind: 'staff-clash', personId: worst.a.id, title: `${name(worst.a)} and ${name(worst.b)} are not speaking`, data: { other: worst.b.id } });
  const upset = staff.find((c) => ['ASSOC', 'AC', 'GM'].includes(c.role) && staffRel(world, c.id) < 34);
  if (upset && rng.chance(0.05) && !u.scenes.some((s) => s.kind === 'staff-raise')) pushScene(world, { kind: 'staff-raise', personId: upset.id, title: `${name(upset)} wants to talk about the job` });
}

/** Spring: other schools want your people, more so after a good year. */
export function poachDay(world: World, day: string): void {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t) return;
  const cal = seasonCalendar(world.season);
  if (day < addDays(cal.selectionSunday, 5) || day > addDays(cal.title, 40)) return;
  const rng = new Rng(`poach:${world.seed}:${day}`);
  // Two calls is a bad spring. Nobody gets a whole staff raided at once.
  if (Object.entries(u.called).filter(([k, v]) => k.startsWith('poach:') && v > addDays(day, -120)).length >= 2) return;
  for (const id of t.staffIds) {
    const c = world.coaches[id];
    if (!c || !['ASSOC', 'AC', 'GM', 'SC'].includes(c.role) || u.scenes.some((s) => s.kind === 'poach') || (u.called[`poach:${id}`] ?? '') > addDays(day, -120)) continue;
    const odds = 0.0016 + clamp(roleSkill(c) - 11, 0, 8) * 0.0012 + clamp((u.seasons.at(-1)?.run ?? 0) - 1, 0, 6) * 0.0009 + (coachTrait(c, 'ambition') - 10) * 0.0002;
    if (!rng.chance(odds)) continue;
    const J = jobValue(t);
    const to = rng.shuffle(Object.values(world.teams).filter((x) => x !== t && x.level === t.level && jobValue(x) > J - 4 && jobValue(x) < J + 22))[0];
    if (!to) continue;
    u.called[`poach:${id}`] = day;
    const offer = tidyPay(Math.max(c.salary * rng.range(1.2, 1.6), assistantSalary(rng, to.prestige, c.role, to.level)));
    pushScene(world, { kind: 'poach', personId: id, title: `${world.schools[to.schoolId].short} wants ${name(c)}`, data: { to: to.id, pay: offer } });
    return;
  }
}

/** He took the other job. */
export function loseStaff(world: World, id: string, toId: string, pay: number): void {
  const t = userTeam(world)!;
  const u = userOf(world)!;
  const c = world.coaches[id];
  const to = world.teams[toId];
  t.staffIds = t.staffIds.filter((x) => x !== id);
  for (const b of t.program?.board ?? []) if (b.staffId === id) delete b.staffId;
  delete t.program?.regions[id];
  const out = to.staffIds.map((x) => world.coaches[x]).find((x) => x?.role === c.role);
  if (out) { to.staffIds = to.staffIds.filter((x) => x !== out.id); out.teamId = null; out.lastSeason = world.season; }
  const s = c.stops?.at(-1);
  if (s && s.to === undefined) { s.to = world.season; s.left = 'left'; }
  c.teamId = toId; c.salary = pay; c.yearsAtSchool = 0; c.contractYears = 3;
  startStop(world, c, toId, c.role);
  to.staffIds.push(id);
  u.staff[id] = staffRel(world, id);
}

/** July 1 for your staff: contracts run down, and some come back to the table. */
export function staffYear(world: World): void {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t) return;
  u.deadMoney = 0;
  for (const id of [...t.staffIds]) {
    const c = world.coaches[id];
    if (!c || c.contractYears > 0) continue;
    if (c.role === 'GA' && c.yearsAtSchool >= 2) {
      t.staffIds = t.staffIds.filter((x) => x !== id);
      c.teamId = null; c.role = 'AC'; c.lastSeason = world.season; c.reputation = Math.max(c.reputation, 18);
      notify(world.seasonState!, world.date, { kind: 'staff', teamId: t.id, title: `${name(c)} finishes as a graduate assistant`, body: 'The degree is done, and it is time for a real coaching job. You could be the one to offer it.' });
      continue;
    }
    if (staffRel(world, id) < 30) {
      t.staffIds = t.staffIds.filter((x) => x !== id);
      c.teamId = null; c.lastSeason = world.season;
      notify(world.seasonState!, world.date, { kind: 'staff', teamId: t.id, title: `${name(c)} lets the contract run out`, body: 'It had not been working for a while. You have a spot to fill.' });
    } else {
      c.contractYears = 1;
      c.salary = tidyPay(c.salary * 1.03);
      notify(world.seasonState!, world.date, { kind: 'staff', teamId: t.id, title: `${name(c)} is back on a one-year deal`, body: 'The old contract ran out, and they stayed on for one more year. A longer deal would settle things.' });
    }
  }
  for (const k of Object.keys(u.staff)) if (!world.coaches[k]) delete u.staff[k];
}

/** Everyone you coached with who became a head coach (10.11). */
export function coachingTree(world: World): { c: Coach; now: string; record: string; titles: number }[] {
  const u = userOf(world);
  if (!u) return [];
  return u.tree.map((x) => world.coaches[x.coachId]).filter(Boolean).map((c) => ({
    c, now: c.retired ? 'Retired' : c.teamId ? `${ROLE_NAME[c.role]}, ${world.schools[c.teamId].short}` : 'Between jobs', record: `${c.careerWins}-${c.careerLosses}`, titles: c.honors?.titles ?? 0,
  }));
}
