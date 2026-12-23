import type { ClassYear, InboxItem, Player, SeasonHistory, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { developSeasons, overall } from '../gen/player';
import { LEVEL_TALENT, generateRecruitClass, type Pickers } from '../gen/world';
import { STATES, distanceMiles } from '../gen/geo';
import { createSeasonState } from './season';
import { gameById } from './tourneys';
import { levelRank } from './ratings';
import { dayKey } from './calendar';
import { notify } from './inbox';
import { ensureStrategy } from '../coach/strategy';
import { growYear, growthInputs } from '../roster/develop';
import { proYear } from '../roster/draft';
import { judgePromises } from '../roster/locker';
import { freshMoney } from '../roster/market';
import { capAudit, ensurePlayerIdCounter, freeJersey, makeWalkOn } from '../roster/office';
import { clearances } from '../roster/clearance';
import { clearanceRisk, isLeaving, listText, nm, openClass, rerate } from '../roster/recruiting';
import { eligibilityDone } from '../roster/rules';
import { careerNewYear, careerRollover } from '../career/tick';
import { leagueNewYear, leagueRollover } from '../league/tick';
import { mediaRollover } from '../media/tick';

/**
 * Season rollover (mechanic 2.20), on July 1: the season goes into the history books, seniors
 * leave, everyone else grows a year, and the incoming freshman class lands on rosters.
 *
 * Commitments made during the year (src/roster) decide who goes where. Whoever is left over signs late with
 * programs that still need bodies.
 */

const NEXT: Record<ClassYear, ClassYear> = { FR: 'SO', SO: 'JR', JR: 'SR', SR: 'GR', GR: 'GR' };
const ROSTER_TARGET = { D1: 13, D2: 15, D3: 16, NAIA: 15, JUCO: 14 } as const;

export function rolloverSeason(world: World): void {
  const old = world.seasonState!;
  const rng = new Rng(`rollover:${world.seed}:${old.year}`);
  ensurePlayerIdCounter(world);
  world.roster ??= { portal: { open: false, moves: [] }, drafts: {}, pros: {}, graduates: [] };
  // Coaches first: bosses judge the year that was, before anyone leaves or grows.
  const results = careerRollover(world, old);

  // ---------- history ----------
  const ncaa = old.tourneys.ncaa;
  const finalGame = ncaa ? gameById(old, ncaa.rounds[6]?.[0]) : undefined;
  const entry: SeasonHistory = {
    season: old.year,
    champion: ncaa?.championId,
    runnerUp: finalGame?.result ? (finalGame.result.hs > finalGame.result.as ? finalGame.awayId : finalGame.homeId) : undefined,
    finalFour: ncaa ? (ncaa.rounds[5] ?? []).flatMap((id) => { const g = gameById(old, id); return g ? [g.homeId, g.awayId] : []; }) : undefined,
    nit: old.tourneys.nit?.championId,
    cbi: old.tourneys.cbi?.championId,
    levelChamps: Object.fromEntries(Object.values(old.tourneys).filter((t) => t.kind === 'level-champ' && t.championId).map((t) => [t.level, t.championId!])),
    apNo1: old.ap[old.ap.length - 1]?.entries[0]?.teamId,
    confChamps: old.confChamps,
  };
  world.history = [...(world.history ?? []), entry];

  // ---------- program prestige and fan mood drift with results ----------
  const ncaaWins = new Map<string, number>();
  if (ncaa) for (const round of ncaa.rounds) for (const id of round) {
    const g = gameById(old, id);
    if (!g?.result) continue;
    const w = g.result.hs > g.result.as ? g.homeId : g.awayId;
    ncaaWins.set(w, (ncaaWins.get(w) ?? 0) + 1);
  }
  const inNcaa = new Set(ncaa?.seeds.map((s) => s.teamId) ?? []);
  for (const level of ['D1', 'D2', 'D3', 'NAIA', 'JUCO'] as const) {
    const ranked = levelRank(world, old, level);
    ranked.forEach((id, i) => {
      const t = world.teams[id];
      const pct = 1 - i / Math.max(1, ranked.length - 1);
      let target = pct * 100;
      if (inNcaa.has(id)) target += 8 + (ncaaWins.get(id) ?? 0) * 5;
      if (old.tourneys[`champ-${level}`]?.championId === id) target += 15;
      t.prestige = Math.round(clamp(t.prestige + (target - t.prestige) * 0.08, 1, 99));
      t.fanMood = Math.round(clamp(t.fanMood * 0.5 + (pct * 100) * 0.5 + (inNcaa.has(id) ? 8 : 0), 5, 95));
    });
  }

  // ---------- promises come due and the books close ----------
  const mine = old.followTeamId ? world.teams[old.followTeamId] : null;
  const news: Omit<InboxItem, 'id' | 'day' | 'hour' | 'read'>[] = [];
  let fine = 0;
  if (mine?.program) {
    judgePromises(world, mine, true);
    fine = capAudit(world, mine);
  }

  // ---------- players leave, move and grow ----------
  const nextSeason = old.year + 1;
  const movers: { p: Player; from: Team; to: Team }[] = [];
  // Leagues change shape first. Players whose program is gone look for a new one.
  mediaRollover(world);
  const loose: { p: Player; from: Team }[] = leagueRollover(world, nextSeason);
  const graduates: string[] = [];
  const growthNotes: string[] = [];
  for (const t of Object.values(world.teams)) {
    const keep: string[] = [];
    for (const pid of t.playerIds) {
      const p = world.players[pid];
      if (!p) continue;
      const file = p.recruit;
      const leaving = !!file && (file.kind === 'portal' ? !file.withdrew : file.kind === 'juco' && eligibilityDone(p, t.level));
      const done = p.draft?.staying || (!leaving && isLeaving(p, t));
      if (done) {
        if (t === mine && !p.draft?.staying) graduates.push(nm(p));
        retire(p);
        continue;
      }
      const note = growYear(rng, p, growthInputs(world, t, p));
      if (note && t === mine && !leaving) growthNotes.push(note);
      // The class year moves on; a year sat out is kept in the bank for later.
      if (p.redshirting) p.redshirted = true;
      p.classYear = t.level === 'JUCO' && leaving ? 'JR' : NEXT[p.classYear];
      if (p.classYear === 'GR') p.redshirted = false;
      const signedHere = p.nextContract && (leaving ? p.nextContract.teamId === file!.to : p.nextContract.teamId === t.id);
      if (signedHere) p.contract = p.nextContract;
      else if (!leaving && p.contract && p.contract.years > 1) { p.contract = { ...p.contract, years: p.contract.years - 1 }; delete p.contract.paid; }
      else delete p.contract;
      resetYear(p);
      if (leaving) {
        const to = file!.to ? world.teams[file!.to] : null;
        if (to) { p.walkOn = file!.suitors[to.id]?.offer === 'walk-on'; movers.push({ p, from: t, to }); } else loose.push({ p, from: t });
      } else {
        delete p.recruit;
        keep.push(pid);
      }
    }
    t.playerIds = keep;
  }
  for (const { p, from, to } of movers) moveTeam(world, rng, p, from, to);
  if (graduates.length) {
    world.roster.graduates.push({ season: old.year, names: graduates });
    news.push({ kind: 'locker', teamId: mine!.id, title: `${graduates.length} ${graduates.length === 1 ? 'player leaves' : 'players leave'} the program`, body: `${listText(graduates)} ${graduates.length === 1 ? 'has' : 'have'} played ${graduates.length === 1 ? 'his' : 'their'} last game for you.` });
  }

  // ---------- signed freshmen arrive ----------
  const incoming = Object.values(world.players).filter((p) => p.status === 'hs' && p.gradYear === old.year + 1);
  const unsigned: Player[] = [];
  for (const p of incoming) {
    const file = p.recruit;
    const t = file?.to ? world.teams[file.to] : null;
    if (!t) { unsigned.push(p); continue; }
    const contract = p.nextContract;
    const walkOnSpot = file!.suitors[t.id]?.offer === 'walk-on';
    resetYear(p);
    delete p.recruit;
    if (t.level === 'D1' && p.academicRisk >= 18 && rng.chance(0.3)) {
      if (t === mine) news.push({ kind: 'recruiting', teamId: t.id, title: `${nm(p)} does not qualify`, body: 'His transcript fell short of the NCAA core course standard. He is headed to junior college.' });
      unsigned.push(p);
      continue;
    }
    joinTeam(p, t);
    if (t.level === 'D1' && world.life?.rules.seasons === 4) p.maxSeasons = 4;
    p.jersey = freeJersey(world, t, rng, p.jersey);
    if (walkOnSpot) { p.walkOn = true; p.scholarship = false; }
    if (contract) p.contract = contract;
    const risk = t.level === 'D1' ? clearanceRisk(p) : 'none';
    if (risk !== 'none' && rng.chance(risk === 'former-pro' ? 0.7 : 0.3)) {
      p.suspension = { games: risk === 'former-pro' ? rng.int(4, 12) : rng.int(1, 4), reason: 'an NCAA amateurism ruling' };
      if (t === mine) news.push({ kind: 'recruiting', teamId: t.id, title: `The NCAA rules on ${nm(p)}`, body: `He is eligible, but he sits the first ${p.suspension.games === 1 ? 'game' : `${p.suspension.games} games`} for his time with a club team overseas.` });
    }
  }

  // ---------- rosters settle: cuts, late signings and walk-ons ----------
  for (const t of Object.values(world.teams)) {
    if (t.playerIds.length <= t.rosterLimit) continue;
    const order = t.playerIds.map((id) => world.players[id]).sort((a, b) => Number(b.walkOn) - Number(a.walkOn) || overall(a.ratings, a.position) - overall(b.ratings, b.position));
    const cut = order.slice(0, t.playerIds.length - t.rosterLimit);
    const ids = new Set(cut.map((p) => p.id));
    t.playerIds = t.playerIds.filter((id) => !ids.has(id));
    for (const p of cut) retire(p);
    if (t === mine) news.push({ kind: 'locker', teamId: t.id, title: `Over the roster limit`, body: `You had more players than the ${t.rosterLimit} spots allowed. ${listText(cut.map(nm))} had to go.` });
  }
  fillRosters(world, rng.fork('freshmen'), unsigned, loose.filter((x) => (rng.chance(0.7) ? true : (retire(x.p), false))), mine);
  for (const p of Object.values(world.players)) {
    // Teenagers grow, but far from finished: most of the jump comes in college.
    if (p.status === 'hs') developSeasons(rng, p, 1, 0.55);
    // Former players live on in the draft and pro records, not on rosters.
    else if (p.status === 'former' && p.gradYear < old.year - 1) delete world.players[p.id];
  }

  // ---------- the new season begins ----------
  world.season = nextSeason;
  leagueNewYear(world);
  world.roster.portal.open = false;
  addMissingClasses(world);
  const rivalries = old.rivalries.map((r) => ({ ...r, yearsLeft: r.yearsLeft - 1 }));
  world.seasonState = createSeasonState(world, rivalries, old.followTeamId);
  rerate(world);
  openClass(world, dayKey(world.date));
  proYear(world, rng.fork('pros'), old.year);
  if (mine?.program) turnProgram(world, mine, fine, news, growthNotes);
  clearances(world, [...movers, ...loose].map((x) => x.p).filter((p) => p.transferredFrom.length), incoming);
  careerNewYear(world, results);
  for (const n of news) notify(world.seasonState, world.date, n);
}

/** Clear everything that belongs to one season. */
function resetYear(p: Player): void {
  for (const k of ['nextContract', 'suspension', 'draft', 'draftAdvice', 'returning', 'redshirting', 'visa', 'waiver'] as const) delete p[k];
}

function retire(p: Player): void {
  p.status = 'former';
  p.teamId = null;
  resetYear(p);
  delete p.recruit; delete p.contract; delete p.morale; delete p.focus; delete p.ineligibleUntil;
}

function moveTeam(world: World, rng: Rng, p: Player, from: Team, to: Team): void {
  const move = world.roster!.portal.moves.find((x) => x.id === p.id && !x.to);
  if (move) move.to = to.id;
  p.transferredFrom.push(from.id);
  p.teamId = to.id;
  p.scholarship = to.level !== 'D3' && !p.walkOn;
  delete p.recruit; delete p.morale; delete p.focus;
  p.jersey = freeJersey(world, to, rng, p.jersey);
  to.playerIds.push(p.id);
}

/** The program file rolls into a new year. */
function turnProgram(world: World, t: Team, fine: number, news: Omit<InboxItem, 'id' | 'day' | 'hour' | 'read'>[], growth: string[]): void {
  const pr = t.program!;
  pr.money = freshMoney(world, t);
  if (fine > 0) {
    pr.money.fined = fine;
    const cut = Math.min(pr.money.share, fine);
    pr.money.share -= cut;
    pr.money.collective = Math.max(0, pr.money.collective - (fine - cut));
    news.push({ kind: 'money', teamId: t.id, title: 'The program went over its money limits', body: `Last year's payments were more than the school could cover. The conference fined the program $${fine.toLocaleString()}, and it comes out of this year's roster money.` });
  }
  pr.visits = [];
  const here = new Set(t.playerIds);
  pr.captains = pr.captains.filter((id) => here.has(id));
  pr.pending = pr.pending.filter((x) => here.has(x.playerId));
  pr.board = pr.board.filter((b) => world.players[b.id]?.status === 'hs');
  for (const id of t.playerIds) pr.rel[id] = clamp(pr.rel[id] ?? 50, 0, 100);
  for (const k of Object.keys(pr.rel)) if (!world.players[k] || world.players[k].status === 'former') delete pr.rel[k];
  for (const k of Object.keys(pr.scout)) if (!world.players[k] || world.players[k].status === 'former') delete pr.scout[k];
  for (const [k, day] of Object.entries(pr.talks)) if (day < `${world.season}-02-01`) delete pr.talks[k];
  for (const k of Object.keys(pr.pipelines)) { pr.pipelines[k] *= 0.93; if (pr.pipelines[k] < 1) delete pr.pipelines[k]; }
  pr.chemistry = clamp(pr.chemistry * 0.55 + 22, 0, 100);
  if (growth.length) news.push({ kind: 'locker', teamId: t.id, title: 'Offseason workouts: who changed', body: growth.slice(0, 6).join(' ') });
  if (t.strategy) ensureStrategy(world, t.id);
}

/** High school classes three years deep. Fills in any that a save is missing. */
export function addMissingClasses(world: World): void {
  ensurePlayerIdCounter(world);
  const have = new Set<number>();
  for (const p of Object.values(world.players)) if (p.status === 'hs') have.add(p.gradYear);
  const d1 = Object.values(world.teams).filter((t) => t.level === 'D1').length;
  const lower = Object.values(world.teams).reduce((n, t) => n + (t.level === 'D1' ? 0 : LEVEL_TALENT[t.level].recruitShare), 0);
  for (let grad = world.season + 1; grad <= world.season + 3; grad++) {
    if (have.has(grad)) continue;
    const rng = new Rng(`class:${world.seed}:${grad}`);
    const pickers = makePickers(world, rng.fork('hometowns'));
    for (const p of generateRecruitClass(rng.fork('class-n'), grad, world.season, pickers, Math.round(d1 * 4.2))) world.players[p.id] = p;
    for (const p of generateRecruitClass(rng.fork('class-s'), grad, world.season, pickers, Math.round(lower), 'small-college')) world.players[p.id] = p;
  }
}

function makePickers(world: World, rng: Rng): Pickers {
  const hsByState: Record<string, typeof world.highSchools[string][]> = {};
  for (const h of Object.values(world.highSchools)) (hsByState[h.country === 'USA' ? h.state : h.country] ??= []).push(h);
  return { rng, hsByState };
}

/**
 * Late signings: programs still short of players take the best of what is left, stronger programs first, each
 * preferring players close to home. Your own roster is only topped up with walk-ons unless your staff recruits for you.
 */
function fillRosters(world: World, rng: Rng, freshmen: Player[], transfers: { p: Player; from: Team }[], mine: Team | null): void {
  const from = new Map(transfers.map((x) => [x.p.id, x.from]));
  const pool = [...freshmen, ...transfers.map((x) => x.p)].map((p) => ({ p, ovr: overall(p.ratings, p.position) })).sort((a, b) => b.ovr - a.ovr);
  const taken = new Set<string>();
  const levelOrder = { D1: 0, JUCO: 1, D2: 2, NAIA: 3, D3: 4 } as const;
  const teams = Object.values(world.teams).sort((a, b) => levelOrder[a.level] - levelOrder[b.level] || b.prestige - a.prestige);
  const handsOn = (t: Team) => t === mine && !!t.program && !t.program.delegate.recruiting;
  const need = new Map(teams.map((t) => [t.id, Math.max(0, (handsOn(t) ? 11 : ROSTER_TARGET[t.level]) - t.playerIds.length)]));
  let cursor = 0;
  for (let round = 0; round < 16; round++) {
    let open = false;
    const order = round % 2 === 0 ? teams : [...teams].reverse();
    for (const t of order) {
      if (need.get(t.id)! <= 0) continue;
      open = true;
      while (cursor < pool.length && taken.has(pool[cursor].p.id)) cursor++;
      const s = world.schools[t.schoolId];
      // Look at the next dozen available, prefer close to home.
      let best: (typeof pool)[number] | null = null;
      let bestScore = -Infinity;
      let seen = 0;
      for (let i = cursor; !handsOn(t) && i < pool.length && seen < 12; i++) {
        const c = pool[i];
        if (taken.has(c.p.id) || (t.level === 'JUCO' && from.has(c.p.id)) || from.get(c.p.id) === t) continue;
        seen++;
        const st = STATES.find((x) => x.code === c.p.hometown.state);
        const d = st ? distanceMiles(s.lat, s.lon, st.lat, st.lon) : 3000;
        const score = c.ovr - d / 400 + rng.normal(0, 1.5) - (seen - 1) * 0.3;
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (best) {
        const p = best.p;
        taken.add(p.id);
        const old = from.get(p.id);
        if (old) moveTeam(world, rng, p, old, t);
        else { delete p.recruit; resetYear(p); joinTeam(p, t); p.jersey = freeJersey(world, t, rng, p.jersey); }
      } else makeWalkOn(world, rng, t);
      need.set(t.id, need.get(t.id)! - 1);
    }
    if (!open) break;
  }
  // Prospects nobody took stop playing organized basketball.
  for (const c of pool) if (!taken.has(c.p.id)) { if (from.has(c.p.id)) retire(c.p); else delete world.players[c.p.id]; }
}

function joinTeam(p: Player, t: Team): void {
  p.status = 'college';
  p.teamId = t.id;
  p.classYear = 'FR';
  p.scholarship = t.level !== 'D3';
  t.playerIds.push(p.id);
}
