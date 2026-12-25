import { opt } from '../core/options';
import type { Player, PlayerPromise, ProgramState, PromiseKind, Team, World } from '../core/types';
import { clamp } from '../core/rng';
import { overall } from '../gen/player';
import { addDays, dayKey, seasonCalendar, type DayKey } from '../season/calendar';
import { recordOf, teamGames } from '../season/standings';
import { notify } from '../season/inbox';
import { checkApr, gradeOffer } from '../league/ncaa';
import { hash01 } from './market';
import { chemistryTarget, moraleOf, moraleTarget } from './morale';
import { pushTalk } from './program';
import { listText, nm, type Market } from './recruiting';
import { ruleSetFor } from './rules';
import { draftBoard } from './draft';
import { advisorHelp, troubleOdds } from '../career/effects';

/** The locker room: morale week to week, promises, grades, trouble and leadership (9.04, 9.11-9.18). */

// ---------------- off-court traits (9.04) ----------------

export function offCourtTraits(p: Player): string[] {
  const out: string[] = [];
  const pe = p.personality;
  if (p.academicRisk >= 15) out.push('Needs watching in the classroom');
  else if (p.academicRisk <= 3) out.push('Honor-roll student');
  if ((pe.ego >= 14 || p.traits.includes('showman')) && hash01(`social:${p.id}`) < 0.6) out.push('Big social media following');
  if (pe.leadership >= 15) out.push('Locker room leader');
  if (pe.maturity <= 5 || (pe.temperament <= 4 && pe.maturity <= 9)) out.push('Trouble tends to find him');
  if (pe.loyalty >= 16) out.push('Loyal to people who are loyal to him');
  if (pe.workEthic >= 17) out.push('Lives in the gym');
  return out;
}

// ---------------- academics (9.11) ----------------

export function gpaOf(p: Player): number {
  if (p.gpa !== undefined) return p.gpa;
  return Math.round(clamp(3.75 - p.academicRisk * 0.095 + (p.personality.maturity - 10) * 0.03 + (hash01(`gpa:${p.id}`) - 0.5) * 0.5, 1.3, 4) * 100) / 100;
}
export function academicWords(p: Player): string {
  const g = gpaOf(p);
  if (g >= 3.5) return 'Excellent standing';
  if (g >= 2.8) return 'Good standing';
  if (g >= 2.2) return 'Getting by';
  if (g >= 2) return 'On the edge';
  return 'Below the eligibility line';
}
export function aprWords(v: number): string {
  if (v >= 0.85) return 'Among the best academic records in the league.';
  if (v >= 0.65) return 'Comfortably above the NCAA line.';
  if (v >= 0.45) return 'Above the NCAA line, but the academic office is keeping an eye on it.';
  return 'Close to the penalty line. Another bad semester could cost scholarships or a postseason.';
}

/** End of a semester: grades post, and some players sit until the next ones. */
export function gradesPost(m: Market, until: DayKey): void {
  const { world, rng, day } = m;
  const mine = world.seasonState!.followTeamId;
  for (const t of m.ladder) {
    const tutoring = (t.program?.tutoring ?? 1) + advisorHelp(world, t);
    let good = 0;
    let n = 0;
    for (const id of t.playerIds) {
      const p = world.players[id];
      if (!p) continue;
      if (t.program || p.academicRisk >= 14) {
        const g = gpaOf(p);
        const target = 3.7 - p.academicRisk * 0.1 + (p.personality.maturity - 10) * 0.03 + (tutoring - 1) * 0.16;
        p.gpa = Math.round(clamp(g * 0.6 + target * 0.4 + rng.normal(0, 0.17), 0.8, 4) * 100) / 100;
        if (p.gpa < 1.9 && !(p.recruit?.kind === 'portal')) p.ineligibleUntil = until;
      }
      if (p.ineligibleUntil && p.ineligibleUntil <= day) delete p.ineligibleUntil;
      n++;
      if (gpaOf(p) >= 2.3) good++;
    }
    if (t.program) t.program.apr = clamp(t.program.apr * 0.7 + (n ? good / n : 0.8) * 0.3, 0, 1);
    if (t.id === mine) {
      const out = t.playerIds.map((id) => world.players[id]).filter((p) => p?.ineligibleUntil === until);
      const best = [...t.playerIds].map((id) => world.players[id]).filter(Boolean).sort((a, b) => gpaOf(b) - gpaOf(a))[0];
      notify(world.seasonState!, world.date, { kind: 'locker', teamId: t.id, title: out.length ? `${listText(out.map(nm))} academically ineligible` : 'Grades are in, and everyone is eligible', body: `${out.length ? `${out.length === 1 ? 'He' : 'They'} will miss time until the next grades post. ` : ''}${best ? `${nm(best)} led the team with a ${gpaOf(best).toFixed(2)}. ` : ''}${aprWords(t.program?.apr ?? 0.75)}` });
      for (const p of out) if (t.program) { p.morale = clamp(moraleOf(world, p) - 8, 0, 100); if (!t.program.delegate.locker) pushTalk(t.program, { topic: 'academic', playerId: p.id, day }); }
      gradeOffer(world, t, out, day);
      if (day.slice(5, 7) === '05') checkApr(world, t);
    }
  }
}

// ---------------- promises (9.15) ----------------

export const PROMISE_TEXT: Record<PromiseKind, string> = {
  start: 'He will be a starter', minutes: 'He will play at least twenty minutes a game', raise: 'He will get a raise after the season', 'nba-support': 'You will back him if the NBA is ready for him', position: 'He will play his natural position', 'stay-put': 'You will not recruit over him',
};

export function addPromise(world: World, pr: ProgramState, p: Player, kind: PromiseKind): void {
  if (pr.promises.some((x) => x.playerId === p.id && x.kind === kind && x.status === 'open')) return;
  const next = p.status === 'hs' || (p.recruit && !p.recruit.withdrew) || dayKey(world.date) > seasonCalendar(world.season).title;
  pr.promises.push({ playerId: p.id, kind, made: dayKey(world.date), season: next && kind !== 'raise' ? world.season + 1 : world.season, status: 'open' });
}

/** Is a promise on track? null when it can't be judged yet. */
export function promiseOnTrack(world: World, t: Team, x: PlayerPromise): boolean | null {
  const p = world.players[x.playerId];
  if (!p || p.teamId !== t.id || x.season !== world.season) return null;
  const rec = recordOf(world.seasonState!, t.id);
  const gp = rec.w + rec.l;
  const line = world.seasonState!.playerStats[p.id];
  const asked = askedToSit(p);
  if (x.kind === 'start') return gp < 6 ? null : asked ? null : (line?.[1] ?? 0) / Math.max(1, line?.[0] ?? gp) >= 0.6;
  if (x.kind === 'minutes') return gp < 6 ? null : asked ? null : (line?.[2] ?? 0) / 60 / Math.max(1, line?.[0] ?? gp) >= 19;
  if (x.kind === 'raise') return p.nextContract ? p.nextContract.amount > (p.contract?.amount ?? 0) * 1.05 : null;
  if (x.kind === 'nba-support') return (p.draftAdvice ?? 0) >= 0;
  if (x.kind === 'stay-put') return !Object.values(world.players).some((q) => q.recruit?.to === t.id && q.position === p.position && q.recruit.kind !== 'hs' && overall(q.ratings, q.position) > overall(p.ratings, p.position) + 1);
  return true;
}
const askedToSit = (p: Player) => !!p.injury || !!p.suspension || !!p.ineligibleUntil || !!p.redshirting || !!p.visa;

/** After the season (or on July 1 for money): keep your word or pay for it. */
export function judgePromises(world: World, t: Team, final: boolean): void {
  const pr = t.program!;
  for (const x of pr.promises) {
    if (x.status !== 'open' || x.season !== world.season) continue;
    const late = x.kind === 'raise' || x.kind === 'stay-put' || x.kind === 'nba-support';
    if (late !== final) continue;
    const p = world.players[x.playerId];
    if (!p || p.teamId !== t.id) { x.status = 'kept'; continue; }
    const ok = promiseOnTrack(world, t, x);
    if (ok === null && !(x.kind === 'raise' && final)) { x.status = 'kept'; continue; }
    x.status = ok ? 'kept' : 'broken';
    const d = ok ? 7 : -22;
    p.morale = clamp(moraleOf(world, p) + d, 0, 100);
    pr.rel[p.id] = clamp((pr.rel[p.id] ?? 50) + d, 0, 100);
    pr.trust = clamp(pr.trust + (ok ? 2 : -7), 0, 100);
    if (!ok) notify(world.seasonState!, world.date, { kind: 'locker', teamId: t.id, title: `You broke a promise to ${nm(p)}`, body: `You told him: "${PROMISE_TEXT[x.kind].toLowerCase()}." It did not happen, and people talk.` });
  }
  pr.promises = pr.promises.filter((x) => x.status === 'open' || x.season >= world.season - 1);
}

// ---------------- trouble (9.18) ----------------

export interface Trouble { id: string; severity: 0 | 1 | 2 | 3; title: string; body: (n: string) => string; weight: (p: Player) => number }
const wild = (p: Player) => Math.max(0.2, (22 - p.personality.maturity) / 8 + (12 - p.personality.temperament) / 10);
export const TROUBLES: Trouble[] = [
  { id: 'late', severity: 1, title: 'missed the team bus', body: (n) => `${n} overslept and the bus left without him. He got there on his own, an hour late.`, weight: wild },
  { id: 'class', severity: 1, title: 'has been skipping class', body: (n) => `The academic office called: ${n} has missed six classes this month.`, weight: (p) => p.academicRisk / 7 },
  { id: 'practice', severity: 1, title: 'got into it at practice', body: (n) => `${n} and a teammate had to be separated during a scrimmage. Nobody was hurt, but it got loud.`, weight: (p) => (18 - p.personality.temperament) / 6 },
  { id: 'post', severity: 1, title: 'posted something he should not have', body: (n) => `${n} went after a fan account at two in the morning. The screenshots are everywhere.`, weight: (p) => p.personality.ego / 9 },
  { id: 'curfew', severity: 2, title: 'broke curfew on the road', body: (n) => `Hotel security found ${n} coming in at 3 a.m. the night before a game.`, weight: wild },
  { id: 'citation', severity: 2, title: 'was cited by campus police', body: (n) => `${n} was cited after a noise complaint at an off-campus party. It made the student paper.`, weight: wild },
  { id: 'cheating', severity: 2, title: 'is in an academic honesty case', body: (n) => `A professor says ${n} turned in work that was not his. The school is looking into it.`, weight: (p) => p.academicRisk / 9 },
  { id: 'arrest', severity: 3, title: 'was arrested', body: (n) => `${n} was arrested overnight after an altercation downtown. His lawyer says there is more to the story. Reporters are already outside the facility.`, weight: (p) => Math.max(0.05, (9 - p.personality.maturity) / 8) },
  { id: 'betting', severity: 3, title: 'is being asked about sports betting', body: (n) => `The conference has flagged wagers tied to an account in the name of ${n}'s roommate.`, weight: (p) => Math.max(0.04, (8 - p.personality.maturity) / 12) },
  { id: 'family', severity: 0, title: 'needs to go home', body: (n) => `${n}'s grandmother is in the hospital. He is asking to be with his family for a few days.`, weight: () => 1.1 },
  { id: 'viral', severity: 0, title: 'went viral for the right reasons', body: (n) => `A video of ${n} helping a kid with his jump shot after practice has millions of views.`, weight: (p) => p.personality.maturity / 9 },
  { id: 'injury', severity: 0, title: 'hurt himself away from the gym', body: (n) => `${n} rolled his ankle playing pickup at the rec center, where he was not supposed to be.`, weight: () => 0.6 },
];

function trouble(world: World, t: Team, m: Market): void {
  const { rng, day } = m;
  const pr = t.program!;
  if (!rng.chance(0.13 * troubleOdds(world, t) * opt(world, 'scandals'))) return;
  const ps = t.playerIds.map((id) => world.players[id]).filter(Boolean);
  const p = rng.weighted(ps, ps.map(wild));
  const ev = rng.weighted(TROUBLES, TROUBLES.map((e) => Math.max(0.01, e.weight(p)) / (1 + e.severity * 0.8)));
  if (ev.id === 'viral') {
    p.morale = clamp(moraleOf(world, p) + 6, 0, 100); t.fanMood = Math.min(95, t.fanMood + 1);
    notify(world.seasonState!, world.date, { kind: 'locker', teamId: t.id, title: `${nm(p)} ${ev.title}`, body: ev.body(nm(p)) });
    return;
  }
  if (ev.id === 'injury') p.injury ??= { description: 'rolled ankle', days: rng.int(3, 14) };
  notify(world.seasonState!, world.date, { kind: 'locker', teamId: t.id, title: `${nm(p)} ${ev.title}`, body: ev.body(nm(p)) });
  if (ev.severity >= 2 && world.career?.user) world.career.user.worked.trouble = (world.career.user.worked.trouble ?? 0) + 1;
  if (pr.delegate.locker) {
    if (ev.severity >= 2) p.suspension = { games: ev.severity === 3 ? 4 : 1, reason: 'team rules' };
    return;
  }
  pushTalk(pr, { topic: ev.id === 'family' ? 'family' : ev.id === 'injury' ? 'checkin' : 'trouble', playerId: p.id, day, data: { event: ev.id, severity: ev.severity } });
}

/** Around the country: now and then a good player elsewhere sits. */
function troubleElsewhere(world: World, m: Market): void {
  const { rng } = m;
  if (!rng.chance(Math.min(0.9, 0.35 * opt(world, 'scandals')))) return;
  const t = m.ladder[m.ladder.length - 1 - rng.int(0, 120)];
  if (t.program) return;
  const best = t.playerIds.map((id) => world.players[id]).filter((p) => p && !p.injury && !p.suspension).sort((a, b) => overall(b.ratings, b.position) - overall(a.ratings, a.position)).slice(0, 7);
  if (!best.length) return;
  const p = rng.weighted(best, best.map(wild));
  p.suspension = { games: rng.int(1, 4), reason: 'a violation of team rules' };
  notify(world.seasonState!, world.date, { kind: 'news', title: `${world.schools[t.schoolId].short} suspends ${nm(p)}`, body: `The school said he violated team rules and will miss ${p.suspension.games === 1 ? 'a game' : `${p.suspension.games} games`}.` });
}

// ---------------- week to week ----------------

export function lockerWeek(world: World, t: Team, m: Market): void {
  const pr = t.program!;
  const { rng, day } = m;
  const cal = seasonCalendar(world.season);
  const inSeason = day >= cal.practiceStart && day <= cal.title;
  const talking = !pr.delegate.locker;
  const nba = new Set(draftBoard(world).slice(0, 60).map((x) => x.p.id));
  for (const id of t.playerIds) {
    const p = world.players[id];
    if (!p) continue;
    const target = moraleTarget(world, p);
    const now = p.morale ?? clamp(target.value, 40, 75);
    p.morale = clamp(now + (target.value - now) * 0.2 + rng.normal(0, 1.2), 0, 100);
    pr.rel[id] = clamp((pr.rel[id] ?? 50) + (55 - (pr.rel[id] ?? 50)) * 0.01, 0, 100);
    if (!talking) { if (p.morale < 35) p.morale += 1.5; continue; }
    if (pr.pending.length >= 4 || (pr.talks[id] ?? '') > addDays(day, -18)) continue;
    const top = target.reasons.find((r) => r.weight < 0)?.text ?? '';
    if (p.morale < 40 && rng.chance(0.3)) {
      const topic = /playing more/.test(top) ? 'minutes' : /make|making/.test(top) ? 'pay' : /losing/.test(top) ? 'losing' : 'unhappy';
      ask(world, t, p, topic, day);
    } else if (inSeason && rng.chance(0.012)) ask(world, t, p, rng.pick(['role', 'homesick', 'extra-work', 'teammate']), day);
    else if (nba.has(id) && day > `${world.season + 1}-01-15` && rng.chance(0.06)) ask(world, t, p, 'nba', day);
  }
  for (const x of pr.promises) {
    if (x.status !== 'open' || x.warned || promiseOnTrack(world, t, x) !== false) continue;
    x.warned = true;
    const p = world.players[x.playerId];
    if (p && talking) ask(world, t, p, 'promise', day, { kind: x.kind });
  }
  pr.chemistry = clamp(pr.chemistry + (chemistryTarget(world, t) - pr.chemistry) * 0.16, 0, 100);
  // Doors you never opened.
  pr.pending = pr.pending.filter((x) => {
    const p = world.players[x.playerId];
    if (!p || p.teamId !== t.id) return x.topic === 'buyout' && !!p;
    if (x.day > addDays(day, -15) || x.topic === 'buyout') return true;
    p.morale = clamp(moraleOf(world, p) - 5, 0, 100); pr.rel[p.id] = clamp((pr.rel[p.id] ?? 50) - 5, 0, 100);
    return false;
  });
  if (inSeason) { trouble(world, t, m); troubleElsewhere(world, m); }
}

function ask(world: World, t: Team, p: Player, topic: string, day: DayKey, data?: Record<string, string | number>): void {
  const pr = t.program!;
  pushTalk(pr, { topic, playerId: p.id, day, ...(data ? { data } : {}) });
  pr.talks[p.id] = day;
  notify(world.seasonState!, world.date, { kind: 'locker', teamId: t.id, title: `${nm(p)} wants to talk`, body: 'He stopped by your office. You can find him on the My team page.' });
}

/** The last home game of the regular season (9.24). */
export function seniorDay(world: World, t: Team, day: DayKey): void {
  const st = world.seasonState!;
  const homes = teamGames(st, t.id).filter((g) => g.homeId === t.id && !g.neutral && (g.kind === 'conf' || g.kind === 'nonconf'));
  const last = homes[homes.length - 1];
  if (last?.day !== day || last.result) return;
  const seniors = t.playerIds.map((id) => world.players[id]).filter((p) => p && (p.classYear === 'SR' || p.classYear === 'GR' || (t.level === 'JUCO' && p.classYear === 'SO')));
  if (!seniors.length) return;
  const pr = t.program;
  for (const p of seniors) if (pr) p.morale = clamp(moraleOf(world, p) + 6, 0, 100);
  if (pr) pr.chemistry = clamp(pr.chemistry + 3, 0, 100);
  notify(st, world.date, { kind: 'locker', teamId: t.id, title: t.level === 'JUCO' ? 'Sophomore night' : 'Senior day', body: `${listText(seniors.map(nm))} ${seniors.length === 1 ? 'takes' : 'take'} the floor with family at center court before the final home game against ${world.schools[last.awayId].short}.` });
}

export function setRedshirt(world: World, t: Team, p: Player, on: boolean): string {
  const rules = ruleSetFor(world, t);
  if (!rules.redshirts) return 'Division I no longer has redshirts. Every player gets five seasons in five years, played or not.';
  if (p.redshirted) return 'He has already used his redshirt year.';
  if ((world.seasonState!.playerStats[p.id]?.[0] ?? 0) > 0) return 'He has already played this season, so the year counts.';
  if (on) { p.redshirting = 'planned'; p.morale = clamp(moraleOf(world, p) - (p.personality.maturity >= 12 ? 1 : 8), 0, 100); return 'He will sit out this season and save the year.'; }
  delete p.redshirting;
  return 'The redshirt is off. He is available.';
}

