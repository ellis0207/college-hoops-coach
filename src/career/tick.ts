import { opt } from '../core/options';
import type { SeasonState, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { addDays, seasonCalendar, weekday } from '../season/calendar';
import { notify } from '../season/inbox';
import { mondayOf } from '../roster/program';
import { carouselDay, seasonOver } from './carousel';
import { deptYear, ensureDept, leadershipTurnover, projectDay, shiftPriorities } from './dept';
import { fireUser, jobsDay, offerExtension, outMonth, retire } from './jobs';
import { checkFeats } from './feats';
import { recordSeason } from './legacy';
import { ageOf, ensureCareer, last, userCoach, userOf, userTeam } from './people';
import { seasonResults, type TeamResult } from './results';
import { pressureWeek, reviewSeason, setGoal } from './security';
import { coachesYear, growUser } from './skills';
import { noteGraduates, poachDay, staffWeekly, staffYear } from './staff';
import { sceneDay } from './scenes';

/** Everything the coaching world does as days go by. Called at midnight, before roster business. */
export function careerDay(world: World, day: string): void {
  yourDay(world, day);
  checkFeats(world);
}

function yourDay(world: World, day: string): void {
  ensureCareer(world);
  carouselDay(world, day);
  const u = userOf(world);
  if (!u || u.status === 'retired') return;
  const cal = seasonCalendar(world.season);
  const rng = new Rng(`career:${world.seed}:${day}`);
  jobsDay(world, day);
  const t = userTeam(world);
  const c = userCoach(world)!;
  if (!t) {
    if (day.endsWith('-01')) outMonth(world, rng);
    return;
  }
  ensureDept(world, t);
  const monday = weekday(day) === 1;
  // The week's work, before the hours reset.
  const pr = t.program;
  if (monday && pr && pr.hours.week === addDays(mondayOf(day), -7)) u.worked.recruiting = (u.worked.recruiting ?? 0) + pr.hours.used;
  if (day.endsWith('-01') && u.contract) u.earnings += u.contract.salary / 12;
  if (monday && t.strategy && !t.strategy.practice.delegate) u.worked.practice = (u.worked.practice ?? 0) + 1;
  projectDay(world, t, day);
  sceneDay(world, day);
  if (monday) { pressureWeek(world, day); if (userTeam(world) !== t) return; staffWeekly(world, day); }
  poachDay(world, day);
  if (day === `${world.season}-08-12` && world.season > u.hired) setGoal(world, world.season);

  // The year in review, once the last game is in the books.
  if (day > addDays(cal.selectionSunday, 1) && day < cal.rollover && u.goal?.season === world.season && u.goal.met === undefined && seasonOver(world, t.id)) reviewSeason(world);
  if (userTeam(world) !== t) return;
  // A good year brings a new deal, whether or not you ask.
  if (day === addDays(cal.title, 6) && u.contract && u.goal?.met && u.security > 64 && u.contract.years <= 4 && !u.jobs.some((j) => j.teamId === t.id) && (u.called.extension ?? '') < addDays(day, -200) && rng.chance(0.75)) { u.called.extension = day; offerExtension(world, rng, u.jobs.some((j) => j.stage === 'offer')); }
  if (day === addDays(cal.rollover, -20) && ageOf(world, c) >= 78) retire(world, 'forced');
}

/** Before the season turns over: results for every coach, bonuses, contracts and the people upstairs. */
export function careerRollover(world: World, old: SeasonState): Map<string, TeamResult> {
  const cw = ensureCareer(world);
  const rng = new Rng(`career-year:${world.seed}:${old.year}`);
  const results = seasonResults(world, old);
  const u = userOf(world);
  const t = userTeam(world);
  if (u && t && u.goal?.season === old.year && u.goal.met === undefined) reviewSeason(world);
  if (u && userTeam(world)) recordSeason(world, 'none');
  const mine = userTeam(world);
  const c = userCoach(world);
  shiftPriorities(world, new Map([...results].filter(([id]) => world.teams[id].level === 'D1').map(([id, r]) => [id, ((r.pct - r.exp) * 100) / 40 + Math.max(0, r.run - 1) * 0.4])));
  const row = u?.seasons.find((s) => s.season === old.year && !s.partial) ?? u?.seasons.find((s) => s.season === old.year);
  if (u && c && row) {
    // Bonuses land with the last paycheck of the season.
    const b = u.contract?.bonus;
    if (b && mine?.id === row.teamId) { const got = (row.confTitle || row.confTourney ? b.conf : 0) + (row.ncaa ? b.tourney : 0) + (results.get(row.teamId)?.finalFour ? b.finalFour : 0) + (row.title ? b.title : 0); if (got) { u.earnings += got; notify(old, world.date, { kind: 'career', title: `Bonuses: $${got.toLocaleString()}`, body: 'Paid out for the season you just had.' }); } }
    row.drafted = (world.roster?.drafts[old.year + 1] ?? []).filter((x) => x.college === row.teamId).length;
    const res = results.get(row.teamId);
    const h = (c.honors ??= { tourneys: 0, finalFours: 0, titles: 0, conf: 0 });
    if (row.ncaa) h.tourneys++;
    if (res?.finalFour) h.finalFours++;
    if (row.title) h.titles++;
    if (row.confTitle) h.conf++;
    if (res) { const T = world.teams[row.teamId]; const target = clamp((T.level === 'D1' ? 20 + T.prestige * 0.72 : 8 + T.prestige * 0.22) + (res.pct - res.exp) * 40 + Math.max(0, res.run - 1) * 5 + (res.champion ? 14 : 0) + (res.confTitle ? 3 : 0), 4, 99); c.reputation = clamp(c.reputation + (target - c.reputation) * 0.27, 2, 99); }
  }
  // Freshmen signed for you this year.
  const signed = mine ? Object.values(world.players).filter((p) => p.recruit?.to === mine.id && p.recruit.kind === 'hs') : [];
  if (u) { u.recruits.five += signed.filter((p) => p.stars === 5).length; u.recruits.four += signed.filter((p) => p.stars === 4).length; }
  if (u && c && u.status !== 'retired') growUser(world, u, row && mine ? results.get(row.teamId) : undefined, signed.filter((p) => p.stars >= 4).length, rng.fork('you'));
  if (mine) noteGraduates(world, mine.playerIds.map((id) => world.players[id]).filter((p) => p && (p.classYear === 'GR' || p.classYear === 'SR') && p.returning !== true));
  if (u && mine && c) { u.loyalty = clamp(u.loyalty + 1.5, 0, 100); c.yearsAtSchool++; }
  coachesYear(world, results, rng.fork('coaches'));
  for (const x of Object.values(world.teams)) if (x.coachLeft && x.coachLeft < `${old.year + 1}-06-01`) delete x.coachLeft;
  cw.due = [];
  return results;
}

/** After the new season is set up: new budgets, new bosses, contracts one year shorter. */
export function careerNewYear(world: World, results: Map<string, TeamResult>): void {
  const rng = new Rng(`career-new:${world.seed}:${world.season}`);
  leadershipTurnover(world, rng.fork('leaders'));
  const u = userOf(world);
  const c = userCoach(world);
  if (!u || !c || u.status === 'retired') return;
  u.base = { w: 0, l: 0 };
  u.closed = {};
  u.called = Object.fromEntries(Object.entries(u.called).filter(([k]) => k === 'extension' || k === 'meal' || k === 'farewell'));
  const t = userTeam(world);
  if (!t) {
    if (u.out) {
      u.out.carousels++;
      const age = ageOf(world, c);
      if (u.out.carousels >= 3 || age >= 74 || (u.out.carousels >= 2 && c.reputation < 9)) { retire(world, 'unemployed'); return; }
      notify(world.seasonState!, world.date, { kind: 'career', title: 'Another spring went by without a job', body: 'The phone will ring less each year. A smaller school might be the way back, and so might a year on television.' });
    }
    return;
  }
  // Taken this spring: the first full year starts now, so nothing comes off the deal yet.
  const newJob = u.hired === world.season;
  // Nobody lives off last year's banner forever, and a bad year fades too.
  if (!newJob) { u.security = 54 + (u.security - 54) * 0.7; u.ad = 52 + (u.ad - 52) * 0.85; }
  if (u.contract && !newJob) {
    u.contract.years--;
    c.contractYears = u.contract.years;
    u.contract.salary = Math.round((u.contract.salary * 1.02) / 1000) * 1000;
    c.salary = u.contract.salary;
    if (u.contract.years <= 0) {
      if (u.security < 42 && opt(world, 'security')) { fireUser(world, 'expired'); return; }
      u.contract.years = 1; c.contractYears = 1;
      notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: 'Your contract was renewed for one year', body: `The old deal ran out and ${last(world.admins[t.adId])} kept you on for another season. A longer deal is worth asking about.` });
    } else if (u.contract.years === 1) notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: 'One year left on your contract', body: 'Rival coaches will tell every recruit about it. An extension would quiet them down.' });
  }
  if (farewellOver(world)) { delete u.called.farewell; retire(world, 'retired'); return; }
  const r = results.get(t.id);
  deptYear(world, t, newJob || !r ? 0 : clamp((r.pct - r.exp) * 4 + Math.max(0, r.run - 1) * 0.5, -2, 3));
  staffYear(world);
  if (u.goal?.season !== world.season) setGoal(world, world.season, true);
}

/** You said it was one more run. That was last year. */
function farewellOver(world: World): boolean {
  const said = userOf(world)!.called.farewell;
  return !!said && said < `${world.season - 1}-07-01`;
}
