import { opt } from '../core/options';
import type { Coach, NcaaCase, NcaaPenalties, PendingScene, Player, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { fireUser } from '../career/jobs';
import { boosterRel } from '../career/dept';
import { last, name, nudge, userCoach, userOf, userTeam } from '../career/people';
import { pushScene, type SceneOption } from '../career/scenes';
import { overall } from '../gen/player';
import { recordNow } from '../season/standings';
import { addDays, dayKey, longDate, weekday } from '../season/calendar';
import { notify } from '../season/inbox';
import { callPresser } from '../media/press';
import { andList, ensureMedia, moveRep, schoolName, seasonText, tell } from '../media/state';
import { addBan, applyLimits, ensureLife } from './state';

/**
 * Compliance, investigations and penalties (11.14-11.17, 2.19, 12.18). Your cases grow out of what you actually did.
 * Elsewhere, only programs run by made-up coaches ever get in trouble: real people are never accused of anything.
 */

// ---------------- the compliance office (11.14) ----------------

export const COMPLIANCE: { name: string; blurb: string; share: number }[] = [
  { name: 'One person, part time', blurb: 'Cheap, and nobody is checking the phone logs.', share: 0.02 },
  { name: 'A normal office', blurb: 'Someone reviews the big things and sends reminders.', share: 0.05 },
  { name: 'A full staff', blurb: 'They catch problems early, and they will tell you no.', share: 0.11 },
];
export const complianceLevel = (t: Team): 0 | 1 | 2 => t.dept?.compliance ?? 1;

/** Rule-breaking a good office would have talked you out of, or cleaned up before anyone noticed. */
export function addHeat(t: Team, n: number): void {
  const pr = t.program;
  if (pr) pr.heat = clamp(pr.heat + n * [1.2, 1, 0.75][complianceLevel(t)], 0, 100);
}

/** What the office tells you, in words. Stronger offices notice sooner. */
export function complianceWords(t: Team): string {
  const h = t.program?.heat ?? 0;
  const lv = complianceLevel(t);
  if (lv === 0) return h > 60 ? 'Nobody in the office has said a word, which is not the same as good news.' : 'The office has nothing to report. It also has one desk.';
  if (h > 60) return '"I need you to stop what you are doing, and I need you to stop today." The compliance director has started writing things down.';
  if (h > 32) return 'The compliance director wants to go over your phone records and has asked twice about one booster.';
  if (h > 12) return 'A few things did not add up in the last review. The office is keeping an eye on it.';
  return 'The last review came back clean.';
}

/** The office flags what it sees (11.14). Called each Monday for your program. */
export function complianceWeek(world: World, t: Team, rng: Rng): void {
  const pr = t.program!;
  const lv = complianceLevel(t);
  pr.heat = Math.max(0, pr.heat - [0, 0.15, 0.5][lv]);
  if (pr.heat > 22 && lv > 0 && !pr.flags?.some((f) => f.day > addDays(dayKey(world.date), -45)) && rng.chance(0.25 + lv * 0.25)) {
    const what = rng.pick(['calls to recruits outside the allowed window', 'gear that ended up in the wrong suitcase', 'a booster who keeps turning up on official visits', 'expense reports with no names on them', 'messages sent through a friend of a player on another team']);
    pr.flags = [...(pr.flags ?? []), { day: dayKey(world.date), text: `Asked about ${what}.` }].slice(-8);
    notify(world.seasonState!, world.date, { kind: 'news', teamId: t.id, title: 'Compliance has a question', body: `The office asked about ${what}. ${pr.heat > 55 ? '"If I found it, someone else can," the director said.' : 'It may be nothing. They would like you to be more careful.'}` });
  }
}

// ---------------- cases (11.15) ----------------

const RECRUITING_CHARGES = ['impermissible contact with recruits', 'gifts and travel for a recruit\'s family', 'tampering with players on other rosters', 'booster money that skipped the reporting rules', 'failure to monitor the program'];
const ACADEMIC_CHARGES = ['coursework done by someone on staff', 'grades changed after the deadline', 'a tutor paid to look the other way', 'lack of institutional control'];

export const openCase = (world: World, teamId: string): NcaaCase | undefined => world.life?.cases.find((c) => c.teamId === teamId && c.stage !== 'closed');

export function startCase(world: World, t: Team, kind: NcaaCase['kind'], severity: number, rng: Rng): NcaaCase {
  const life = ensureLife(world);
  const day = dayKey(world.date);
  const yours = userTeam(world) === t;
  const bank = rng.shuffle([...(kind === 'academic' ? ACADEMIC_CHARGES : RECRUITING_CHARGES)]);
  const c: NcaaCase = {
    id: life.nextId++, teamId: t.id, coachId: t.headCoachId, kind, severity: clamp(severity, 5, 100), opened: day, stage: 'notice',
    next: addDays(day, yours ? 24 : rng.int(70, 150)), charges: bank.slice(0, severity > 65 ? 3 : severity > 35 ? 2 : 1), yours, season: world.season,
  };
  life.cases.push(c);
  const what = andList(c.charges);
  tell(world, {
    scope: t.level === 'D1' || yours ? 'national' : 'conference', confId: t.conferenceId, topic: 'ncaa', big: t.level === 'D1', you: yours, inbox: yours, teamIds: [t.id],
    title: kind === 'academic' ? `Academic fraud questions at ${schoolName(world, t.id)}` : `NCAA sends ${schoolName(world, t.id)} a notice of allegations`,
    body: `${kind === 'academic' ? 'Investigators' : 'The enforcement staff'} listed ${what}. ${yours ? 'The school has about three weeks to respond, and the response starts with you.' : 'The school says it is reviewing the notice and will have no further comment.'}`,
  });
  if (yours) {
    moveRep(world, 'recruits', -7); moveRep(world, 'ads', -5); moveRep(world, 'media', -4);
    ensureMedia(world).storm = { text: kind === 'academic' ? 'the academic fraud case' : 'the NCAA investigation', until: addDays(day, 60), kind: 'ncaa' };
    pushScene(world, { kind: 'x-ncaa-notice', personId: t.adId, title: 'The notice of allegations is on the table', data: { caseId: c.id } });
  }
  return c;
}

/** The case behind a meeting, if it is still open. */
const caseOf = (world: World, p: PendingScene) => ensureLife(world).cases.find((c) => c.id === Number(p.data?.caseId));

export function noticeScene(world: World, p: PendingScene): { place: string; says: string; options: SceneOption[] } {
  const c = caseOf(world, p);
  const ad = last(world.admins[userTeam(world)?.adId ?? '']);
  return {
    place: 'Two lawyers, a pitcher of water, and a binder with tabs.',
    says: `"They have us on ${andList(c?.charges ?? [])}," ${ad} said. "I have to answer this. Before I do, I want to hear it from you."`,
    options: [
      { id: 'cooperate', label: 'Open every file. Tell them everything we know.' },
      { id: 'self', label: 'Punish ourselves first. Sit out this postseason and take the hit now.' },
      { id: 'fight', label: 'They cannot prove most of this. Fight it.' },
      { id: 'blame', label: 'It was one of my assistants. I will deal with him.' },
    ],
  };
}

export function answerNotice(world: World, p: PendingScene, id: string, rng: Rng): string {
  const c = caseOf(world, p);
  const u = userOf(world);
  const t = userTeam(world);
  if (!c || !u || !t || c.stage === 'closed') return 'The case has moved on without you.';
  c.stance = id as NcaaCase['stance'];
  const ad = world.admins[t.adId];
  if (id === 'cooperate') { u.ad = nudge(u.ad, (ad?.personality.integrity ?? 10) > 12 ? 7 : 1); return 'The lawyers looked relieved. The binder got a lot thicker by Friday.'; }
  if (id === 'self') {
    const season = world.seasonState!.tourneys.ncaa ? world.season + 1 : world.season;
    c.selfBan = season;
    addBan(world, t.id, season, 'ncaa');
    lowerBar(world, season);
    if (t.program) t.program.chemistry = nudge(t.program.chemistry, -8);
    u.ad = nudge(u.ad, 3);
    tell(world, { scope: 'national', topic: 'ncaa', big: true, you: true, inbox: true, title: `${schoolName(world, t.id)} takes itself out of the postseason`, body: `The school will sit out the ${seasonText(season)} postseason while its NCAA case is open. The players found out in a team meeting an hour before everyone else did.`, teamIds: [t.id] });
    return 'You told the team yourself. One of the seniors got up and left the room.';
  }
  if (id === 'fight') { u.ad = nudge(u.ad, (ad?.personality.ego ?? 10) > 12 ? 5 : -4); return `"All right," ${last(ad)} said. The lawyers bill by the hour, and they had stopped looking bored.`; }
  const fall = t.staffIds.map((x) => world.coaches[x]).filter((x): x is Coach => !!x && (x.role === 'AC' || x.role === 'ASSOC'));
  const who = fall.length ? rng.pick(fall) : null;
  u.staffChemistry = nudge(u.staffChemistry, -16);
  if (t.program) t.program.trust = nudge(t.program.trust, -4);
  if (!who) return 'There was nobody on your staff left to blame. The lawyers wrote that down too.';
  t.staffIds = t.staffIds.filter((x) => x !== who.id);
  who.teamId = null; who.lastSeason = world.season; who.reputation = Math.max(1, who.reputation - 15);
  delete u.staff[who.id];
  c.charges = c.charges.slice(0, 2);
  return `${name(who)} cleaned out his desk that afternoon. He did not say goodbye, and he did keep his phone.`;
}

/** An open case is not the time for title talk: the goal comes down to something you can reach without March. */
function lowerBar(world: World, season: number): void {
  const u = userOf(world);
  if (u?.goal?.season === season && u.goal.rung > 3) { u.goal.rung = 3; u.goal.text = 'Contend for the conference title. With no postseason to play for, keep this team together.'; }
}

function hearingNews(world: World, c: NcaaCase, rng: Rng): void {
  const t = world.teams[c.teamId];
  tell(world, { scope: t.level === 'D1' ? 'national' : 'conference', confId: t.conferenceId, topic: 'ncaa', you: c.yours, inbox: c.yours, teamIds: [t.id], title: `${schoolName(world, t.id)} goes before the infractions committee`, body: `The hearing ran ${rng.int(5, 11)} hours. A ruling is expected in the next couple of months.` });
}

function decide(c: NcaaCase, rng: Rng): NcaaPenalties {
  let s = c.severity + rng.normal(0, 7);
  if (c.stance === 'cooperate') s -= 16;
  if (c.stance === 'self') s -= 24;
  if (c.stance === 'fight') s += rng.chance(0.42) ? -30 : 14;
  if (c.stance === 'blame') s += rng.chance(0.5) ? -14 : 16;
  s = clamp(s, 0, 100);
  return {
    ban: s > 82 ? 2 : s > 55 ? 1 : 0, cuts: s > 70 ? 3 : s > 45 ? 2 : s > 25 ? 1 : 0, cutYears: s > 70 ? 2 : 1, limitDays: s > 60 ? 240 : s > 20 ? 120 : 45,
    showCause: s > 84 ? 4 : s > 68 ? 2 : 0, vacate: s > 62, fine: Math.round(s * 1800 / 5000) * 5000, probation: s > 60 ? 3 : s > 25 ? 2 : 1,
  };
}

/** The ruling (11.16): bans, scholarships, recruiting limits, show-cause orders, vacated wins and fines. */
export function rule(world: World, c: NcaaCase, rng: Rng, fixed?: NcaaPenalties): void {
  const life = ensureLife(world);
  const t = world.teams[c.teamId];
  const day = dayKey(world.date);
  c.stage = 'closed';
  if (!t) return;
  const x = fixed ?? decide(c, rng);
  const st = world.seasonState!;
  // A ruling after the bracket is out starts with next season. A season already given up counts.
  const first = st.tourneys.ncaa ? world.season + 1 : world.season;
  let served = c.selfBan !== undefined ? 1 : 0;
  for (let k = 0, s = first; k < x.ban; k++, s++) { if (served) { served--; continue; } addBan(world, t.id, s, 'ncaa'); if (c.yours && userTeam(world) === t) lowerBar(world, s); }
  if (x.cuts) { life.cuts[t.id] = { n: x.cuts, until: world.season + x.cutYears }; applyLimits(world, t); }
  life.probation[t.id] = world.season + x.probation;
  if (t.program) {
    t.program.sanction = { until: addDays(day, x.limitDays), text: `NCAA penalties: recruiting hours are cut and official visits are ${x.limitDays > 100 ? 'suspended' : 'limited'}.` };
    t.program.money.collective = Math.round(t.program.money.collective * (x.ban ? 0.78 : 0.92));
    t.program.heat *= 0.25;
  }
  if (t.dept) t.dept.ops = Math.max(0, t.dept.ops - Math.min(x.fine, t.dept.ops * 0.3));
  t.prestige = clamp(Math.round(t.prestige - (x.ban * 2 + (x.vacate ? 2 : 0) + 1)), 1, 99);
  t.fanMood = clamp(t.fanMood - 6 - x.ban * 4, 5, 95);
  const coach = world.coaches[c.coachId];
  const you = c.yours && c.coachId === world.career?.user?.coachId;
  if (x.showCause && coach && !coach.real) { life.showCause[coach.id] = world.season + x.showCause; coach.reputation = Math.max(2, coach.reputation - 14); }
  const vacated = x.vacate ? vacateWins(world, c) : '';
  const parts = [
    x.ban ? `${x.ban === 1 ? 'a one-year' : 'a two-year'} postseason ban${c.selfBan !== undefined ? ', counting the season the school already gave up' : ''}` : '',
    x.cuts ? `the loss of ${x.cuts} ${x.cuts === 1 ? 'scholarship' : 'scholarships'}` : '',
    'recruiting limits',
    x.vacate ? 'vacated wins' : '',
    x.showCause && coach ? `a show-cause order for ${name(coach)} through ${seasonText(world.season + x.showCause)}` : '',
    x.fine ? `a $${x.fine.toLocaleString()} fine` : '',
    `${x.probation} ${x.probation === 1 ? 'year' : 'years'} of probation`,
  ].filter(Boolean);
  const text = `The penalties: ${andList(parts)}.${vacated}`;
  c.ruling = { day, text, penalties: x };
  tell(world, { scope: t.level === 'D1' || c.yours ? 'national' : 'conference', confId: t.conferenceId, topic: 'ncaa', big: t.level === 'D1' || c.yours, you: c.yours, inbox: c.yours || st.followTeamId === t.id, teamIds: [t.id], title: x.ban ? `NCAA bans ${schoolName(world, t.id)} from the postseason` : `NCAA rules on ${schoolName(world, t.id)}`, body: text });
  if (you) punishYou(world, t, x, rng);
  else if (x.showCause && coach && !coach.real && t.headCoachId === coach.id && userTeam(world) !== t && world.career && !world.career.due.some((d) => d.teamId === t.id)) world.career.due.push({ teamId: t.id, day: addDays(day, rng.int(1, 6)), why: 'fired' });
}

function punishYou(world: World, t: Team, x: NcaaPenalties, rng: Rng): void {
  const u = userOf(world)!;
  const c = userCoach(world)!;
  moveRep(world, 'recruits', -6 - x.ban * 4); moveRep(world, 'ads', -8 - x.showCause * 3); moveRep(world, 'fans', -5); moveRep(world, 'media', -5); moveRep(world, 'coaches', -5);
  u.loyalty = nudge(u.loyalty, -6);
  u.timeline.push({ day: dayKey(world.date), text: x.ban ? `NCAA case: ${schoolName(world, t.id)} banned from the postseason` : `NCAA penalties at ${schoolName(world, t.id)}`, big: true });
  ensureMedia(world).storm = { text: 'the NCAA penalties', until: addDays(dayKey(world.date), 120), kind: 'ncaa' };
  if (userTeam(world) !== t) return;
  callPresser(world, 'sanction');
  const ad = world.admins[t.adId];
  u.security = nudge(u.security, -10 - x.ban * 8 - x.showCause * 6 - Math.max(0, (ad?.personality.integrity ?? 10) - 12) * 2);
  u.ad = nudge(u.ad, -10); u.president = nudge(u.president, -14);
  for (const b of t.boosterIds) u.boosters[b] = nudge(boosterRel(world, b), -4);
  if (t.program) for (const id of t.playerIds) { const p = world.players[id]; if (p) p.morale = clamp((p.morale ?? 55) - 6 - x.ban * 5, 0, 100); }
  if (x.showCause && u.security < 45) { notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: `${last(ad)} asked to see you about your contract`, body: `"I cannot keep a coach I have to explain every morning." ${name(c)} will not be back.` }); fireUser(world, rng.chance(0.5) ? 'midseason' : 'season'); }
}

/** Wins come off the books (11.16). The banners do too. */
function vacateWins(world: World, c: NcaaCase): string {
  const t = world.teams[c.teamId];
  const coach = world.coaches[c.coachId];
  const u = userOf(world);
  if (u && c.coachId === u.coachId) {
    const s = [...u.seasons].reverse().find((x) => x.teamId === t.id && !x.vacated && x.season <= c.season && x.w > 0);
    if (s) {
      s.vacated = `${s.w}-${s.l}${s.ncaa ? `, ${s.post[0].toLowerCase()}${s.post.slice(1)}` : ''}`;
      if (coach) { coach.careerWins = Math.max(0, coach.careerWins - s.w); if (coach.honors) { if (s.ncaa) coach.honors.tourneys = Math.max(0, coach.honors.tourneys - 1); if (s.title) coach.honors.titles = Math.max(0, coach.honors.titles - 1); if (s.confTitle) coach.honors.conf = Math.max(0, coach.honors.conf - 1); if (/Final Four|runner-up|champions/i.test(s.post)) coach.honors.finalFours = Math.max(0, coach.honors.finalFours - 1); } }
      const w = s.w;
      Object.assign(s, { w: 0, run: 0, ncaa: false, title: false, confTitle: false, confTourney: false });
      return ` All ${w} wins from ${seasonText(s.season)} are gone.`;
    }
  }
  const r = recordNow(world, t.id);
  const n = Math.min(r.w, coach?.careerWins ?? 0, 9);
  if (coach && !coach.real && n) { coach.careerWins -= n; return ` ${n === 1 ? "One win is" : `${n} wins are`} gone.`; }
  return '';
}

// ---------------- grades that change by themselves (11.17) ----------------

/** After grades post, someone may offer you a shortcut. */
export function gradeOffer(world: World, t: Team, out: Player[], day: string): void {
  if (!out.length || !userTeam(world)) return;
  const rng = new Rng(`tutor:${world.seed}:${day}`);
  if (!rng.chance([0.6, 0.4, 0.2][complianceLevel(t)])) return;
  const p = [...out].sort((a, b) => overall(b.ratings, b.position) - overall(a.ratings, a.position))[0];
  pushScene(world, { kind: 'x-grade-fix', title: 'Someone from the tutoring center stopped by', data: { playerId: p.id } });
}
export function gradeScene(world: World, p: PendingScene): { place: string; says: string; options: SceneOption[] } {
  const k = world.players[String(p.data?.playerId)];
  return {
    place: 'They waited until your secretary went to lunch.',
    says: `"${k ? name(k) : 'Your player'} is one assignment short. It turns out the assignment was never graded. It could be graded today." They did not sit down.`,
    options: [{ id: 'yes', label: 'I did not hear any of that. Thank you for stopping by.' }, { id: 'no', label: 'No. He sits until he earns it.' }, { id: 'report', label: 'Walk them down the hall to compliance.' }],
  };
}
export function answerGrade(world: World, p: PendingScene, id: string): string {
  const t = userTeam(world);
  const u = userOf(world);
  const k = world.players[String(p.data?.playerId)];
  if (!t?.program || !u) return 'That is somebody else\'s problem now.';
  if (id === 'yes') {
    if (k) { delete k.ineligibleUntil; k.gpa = Math.max(k.gpa ?? 0, 2.05); }
    t.program.talks['fixed-grade'] = dayKey(world.date);
    addHeat(t, 14);
    return `${k ? name(k) : 'He'} is eligible. Three people know why, counting you.`;
  }
  if (id === 'report') { u.president = nudge(u.president, 6); u.ad = nudge(u.ad, 3); t.program.apr = clamp(t.program.apr + 0.02, 0, 1); return 'The president sent a handwritten note. Your player found out too, and he has not looked at you since.'; }
  if (k) k.morale = clamp((k.morale ?? 55) - 3, 0, 100);
  return 'They shrugged, and left the folder on the chair. You put it in the shredder yourself.';
}

/** Two bad years in a row in the classroom cost a postseason (2.19, 9.11). Called when spring grades post. */
export function checkApr(world: World, t: Team): void {
  const pr = t.program;
  if (!pr) return;
  if (pr.apr >= 0.42) { pr.aprMisses = 0; return; }
  pr.aprMisses = (pr.aprMisses ?? 0) + 1;
  if (pr.aprMisses < 2) { notify(world.seasonState!, world.date, { kind: 'locker', teamId: t.id, title: 'The team fell below the academic line', body: 'One more year like this and the program will be left out of the postseason. More tutoring and better students are the two ways out.' }); return; }
  addBan(world, t.id, world.season + 1, 'grades');
  pr.aprMisses = 0;
  const u = userOf(world);
  if (u) { u.president = nudge(u.president, -15); u.ad = nudge(u.ad, -6); u.security = nudge(u.security, -6); }
  tell(world, { scope: 'national', topic: 'ncaa', big: true, you: true, inbox: true, teamIds: [t.id], title: `${schoolName(world, t.id)} loses its next postseason over grades`, body: 'Two straight years below the academic line. The team cannot play past its conference schedule next season.' });
}

// ---------------- each day ----------------

export function ncaaDay(world: World, day: string): void {
  const life = ensureLife(world);
  const rng = new Rng(`ncaa:${world.seed}:${day}`);
  for (const c of [...life.cases]) {
    if (c.stage === 'closed' || c.next > day) continue;
    if (c.stage === 'notice') {
      if (c.yours && !c.stance) c.severity = clamp(c.severity + 8, 0, 100);
      c.stage = 'hearing'; c.next = addDays(day, rng.int(45, 95));
      const u = userOf(world);
      if (u) u.scenes = u.scenes.filter((s) => s.kind !== 'x-ncaa-notice');
    } else if (c.stage === 'hearing') { hearingNews(world, c, rng); c.stage = 'ruling'; c.next = addDays(day, rng.int(20, 60)); } else rule(world, c, rng);
  }
  if (life.cases.length > 60) life.cases = life.cases.filter((c) => c.stage !== 'closed' || c.yours).slice(-60);
  if (weekday(day) !== 1) return;
  const mine = userTeam(world);
  const scandals = opt(world, 'scandals');
  for (const t of Object.values(world.teams)) {
    const hc = world.coaches[t.headCoachId];
    // Real head coaches are never written into a scandal, and neither are the schools they coach.
    if (t === mine || !hc || hc.real || hc.interim || t.level === 'JUCO' || openCase(world, t.id)) continue;
    const loose = Math.max(0, 8 - hc.skills.ethics);
    if (loose && rng.chance(loose * (t.level === 'D1' ? 0.0009 : 0.00012) * scandals)) startCase(world, t, rng.chance(0.24) ? 'academic' : 'recruiting', rng.range(18, 95), rng);
  }
  // The grade nobody was supposed to talk about.
  const pr = mine?.program;
  if (mine && pr?.talks['fixed-grade'] && !openCase(world, mine.id) && rng.chance(0.008 * scandals)) { delete pr.talks['fixed-grade']; startCase(world, mine, 'academic', 48 + rng.range(0, 35), rng); }
}

/** Your week: a chance that somebody comes looking (called with the roster week). True when the NCAA opened a case. */
export function caseWeek(world: World, t: Team, rng: Rng): boolean {
  const pr = t.program!;
  complianceWeek(world, t, rng.fork('office'));
  if (openCase(world, t.id) || pr.heat <= 30) return false;
  if (!rng.chance((pr.heat / 100) ** 1.5 * 0.05 * [1.25, 1, 0.8][complianceLevel(t)] * opt(world, 'scandals'))) return false;
  startCase(world, t, 'recruiting', pr.heat * 0.85 + rng.range(-6, 14), rng);
  return true;
}

export function caseWords(c: NcaaCase): string {
  if (c.ruling) return c.ruling.text;
  if (c.stage === 'notice') return c.stance ? 'The school is preparing its answer.' : `The school has until ${longDate(c.next)} to respond.`;
  if (c.stage === 'hearing') return 'The case is headed for a hearing.';
  return 'The hearing is over. Everyone is waiting on the ruling.';
}
