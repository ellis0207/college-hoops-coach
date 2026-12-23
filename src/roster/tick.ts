import type { World } from '../core/types';
import { overall } from '../gen/player';
import { addDays, seasonCalendar, weekday, type DayKey } from '../season/calendar';
import { notify } from '../season/inbox';
import { teamGames } from '../season/standings';
import { settleBonuses } from './bonuses';
import { clearanceDay } from './clearance';
import { hsPops } from './develop';
import { declareForDraft, draftNight, withdrawalDay } from './draft';
import { gradesPost, judgePromises, lockerWeek, seniorDay } from './locker';
import { clearinghouseDay } from './office';
import { clearSpot, portalDay, portalLedger, portalWithdrawals, rivalsTamper, settleSeniors, staffExtensions } from './portal';
import { ensureProgram, myTeam, programWeek, runVisits, staffWeek } from './program';
import { decisions, listText, nm, openMarket, reclassify, rerate, signCommits, weeklyMarket } from './recruiting';
import { contactPeriod, periodText, ruleSetFor } from './rules';

/** Everything roster building does as days go by. Called at midnight by the season clock. */
export function rosterDay(world: World, day: DayKey): void {
  const st = world.seasonState!;
  const roster = world.roster!;
  const cal = seasonCalendar(st.year);
  const y = st.year;
  const y1 = y + 1;
  const monday = weekday(day) === 1;
  // Only the team you run keeps a program file.
  for (const t of Object.values(world.teams)) if (t.program && t.id !== st.followTeamId) dropProgram(world, t.id);
  if (st.followTeamId) ensureProgram(world, st.followTeamId);
  const mine = myTeam(world);
  const m = openMarket(world, day, 'market');
  if (day >= cal.portalOpens) m.makeRoom = (id, p) => clearSpot(m, id, p);

  if (day === `${y1}-01-10`) hsPops(world, m.rng.fork('pops'));
  if (day === `${y}-08-15` || day === `${y1}-05-10`) reclassify(m);
  if (day === `${y}-11-20` || day === `${y1}-01-15` || day === `${y1}-04-01`) {
    const moved = rerate(world);
    const up = moved.filter((x) => x.to > x.from && x.to >= 4).slice(0, 4);
    const down = moved.filter((x) => x.to < x.from && x.from >= 4).slice(0, 3);
    if (up.length || down.length) notify(st, world.date, { kind: 'recruiting', title: 'Recruiting services update their rankings', body: [up.length ? `Rising: ${listText(up.map((x) => `${nm(x.p)} (now ${x.to} stars)`))}.` : '', down.length ? `Falling: ${listText(down.map((x) => `${nm(x.p)} (now ${x.to})`))}.` : ''].filter(Boolean).join(' ') });
  }

  if (day === cal.earlySigning || day === cal.springSigning) signCommits(m);

  // Redshirts at the levels that still have them (9.10).
  if (day === cal.opening) aiRedshirts(world, m);
  if (monday && day > cal.opening && day <= cal.regularEnd) medicalRedshirts(world);

  // Grades post in December and May (9.11).
  if (day === `${y}-12-18`) gradesPost(m, `${y1}-05-15`);
  if (day === `${y1}-05-15`) gradesPost(m, `${y1}-12-18`);

  if (mine && day <= cal.regularEnd) seniorDay(world, mine, day);

  // The offseason: retention, then the portal, then the draft.
  // After Selection Sunday, a team with nothing left on the schedule is done.
  if (mine && day > cal.selectionSunday && day < cal.portalOpens && !stillPlaying(world, mine.id) && mine.program!.talks.retention !== cal.portalOpens) {
    mine.program!.talks.retention = cal.portalOpens;
    notify(st, world.date, { kind: 'portal', teamId: mine.id, title: 'The retention window is open', body: `The portal opens in ${Math.round((Date.parse(cal.portalOpens) - Date.parse(day)) / 86_400_000)} days. ${mine.program!.delegate.contracts ? 'Your staff will handle new deals, but players still want to hear from you.' : 'Sit down with the players you want back and get new deals signed before then.'}` });
  }
  if (day === cal.title) {
    settleSeniors(world, m.rng.fork('seniors'));
    if (mine) judgePromises(world, mine, false);
  }
  if (day === cal.portalOpens) {
    const rng = m.rng.fork('extensions');
    for (const t of m.ladder) if (t.level === 'D1' && (!t.program || t.program.delegate.contracts)) staffExtensions(world, t, rng);
    roster.portal = { open: true, moves: [] };
    portalDay(m, true);
    portalNews(world, 'opens');
  } else if (roster.portal.open) {
    portalDay(m, false);
    if (day >= cal.portalCloses) { roster.portal.open = false; portalNews(world, 'closes'); }
  }
  if (day > addDays(cal.portalOpens, 6) && day < cal.rollover) portalWithdrawals(m);
  if (day === addDays(cal.title, 19)) declareForDraft(m);
  if (day === cal.draftWithdrawal) withdrawalDay(m);
  if (day === cal.draft) draftNight(m);

  if (monday) {
    weeklyMarket(m);
    if (mine) {
      programWeek(world, mine, m);
      staffWeek(world, mine);
      lockerWeek(world, mine, m);
      if (day >= `${y1}-02-01` && day <= cal.portalCloses) rivalsTamper(world, mine, m);
    }
  }
  decisions(m);
  clearinghouseDay(m);
  clearanceDay(world, day);
  if (mine && day === addDays(cal.title, 1)) settleBonuses(world, mine);

  if (mine && ruleSetFor(world, mine).contactCalendar && !mine.program!.delegate.recruiting) {
    const now = contactPeriod(day);
    if (now !== contactPeriod(addDays(day, -1)) && now !== 'evaluation' && day.slice(5, 7) !== '07') notify(st, world.date, { kind: 'recruiting', teamId: mine.id, title: `${periodText(now).name} begins`, body: periodText(now).text });
  }
}

/** Visits wrap up at night, after any home game. */
export function rosterEvening(world: World, day: DayKey): void {
  const t = myTeam(world);
  if (t?.program?.visits.some((v) => !v.done && v.day <= day)) runVisits(world, t, day);
}

/** You left this team: it goes back to running itself. */
export function dropProgram(world: World, id: string): void {
  const t = world.teams[id];
  delete t.program;
  for (const pid of t.playerIds) { const p = world.players[pid]; if (p) delete p.morale; }
}

export function lastGameDay(world: World, teamId: string): DayKey | null {
  const played = teamGames(world.seasonState!, teamId).filter((g) => g.result);
  return played.length ? played[played.length - 1].day : null;
}

/** Still has a game on the schedule. */
function stillPlaying(world: World, teamId: string): boolean {
  return teamGames(world.seasonState!, teamId).some((g) => !g.result);
}

function aiRedshirts(world: World, m: ReturnType<typeof openMarket>): void {
  for (const t of m.ladder) {
    if (t.program || !ruleSetFor(world, t).redshirts) continue;
    const ps = t.playerIds.map((id) => world.players[id]).filter(Boolean).sort((a, b) => overall(b.ratings, b.position) - overall(a.ratings, a.position));
    ps.slice(12).forEach((p) => { if (p.classYear === 'FR' && !p.redshirted && m.rng.chance(0.4)) p.redshirting = 'planned'; });
  }
}

/** A season lost early to injury doesn't count, where redshirts exist. */
function medicalRedshirts(world: World): void {
  const st = world.seasonState!;
  for (const t of Object.values(world.teams)) {
    if (!ruleSetFor(world, t).redshirts) continue;
    for (const id of t.playerIds) {
      const p = world.players[id];
      if (!p?.injury || p.injury.days < 45 || p.redshirted || p.redshirting || (st.playerStats[id]?.[0] ?? 0) > 9) continue;
      p.redshirting = 'medical';
      if (t.id === st.followTeamId) notify(st, world.date, { kind: 'locker', teamId: t.id, title: `${nm(p)} gets a medical redshirt`, body: 'His season is over, but he keeps the year of eligibility.' });
    }
  }
}

function portalNews(world: World, when: 'opens' | 'closes'): void {
  const st = world.seasonState!;
  const moves = world.roster!.portal.moves;
  const best = [...moves].sort((a, b) => b.value - a.value).slice(0, 5);
  if (when === 'opens') {
    notify(st, world.date, { kind: 'portal', title: `${moves.length} players enter the portal on day one`, body: best.length ? `The biggest names: ${listText(best.map((x) => `${x.name} (${world.schools[x.from].short})`))}.` : 'A quiet first day.' });
    return;
  }
  const led = portalLedger(world);
  const short = (id: string) => world.schools[id].short;
  notify(st, world.date, { kind: 'portal', title: 'The transfer portal closes', body: `${moves.length} players entered. Winners so far: ${listText(led.slice(0, 3).map((x) => short(x.teamId)))}. Hit hardest: ${listText(led.slice(-3).map((x) => short(x.teamId)))}. Players already in can keep choosing schools.` });
}
