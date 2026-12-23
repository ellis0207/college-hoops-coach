import type { DraftPick, Player, ProCareer, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { parsePsv } from '../data/csv';
import { playerName } from '../gen/names';
import { INTERNATIONAL } from '../gen/geo';
import { overall } from '../gen/player';
import nbaCsv from '../../data/real/nba.csv?raw';
import { dayKey } from '../season/calendar';
import { notify } from '../season/inbox';
import { hashNormal, marketValue } from './market';
import { isLeaving, nm, type Market } from './recruiting';

/** NBA Draft and what comes after (9.19-9.23). */

const NBA = parsePsv(nbaCsv).map((r) => `${r.city} ${r.nickname}`);
const PICKS = 60;
const INTL_PICKS = 9;

/** What scouts see: skill, ceiling, youth and size. Hidden. */
export function proScore(world: World, p: Player): number {
  const line = world.seasonState?.playerStats[p.id];
  const ppg = line && line[0] ? line[3] / line[0] : 0;
  const level = p.teamId ? world.teams[p.teamId]?.level : 'D1';
  return (level === 'D1' ? 0 : level === 'JUCO' ? -7 : -10) + overall(p.ratings, p.position) * 0.52 + p.potential * 0.4 + (21 - p.age) * 1.5 + (p.wingspanIn - 80) * 0.18 + clamp(ppg - 8, -4, 12) * 0.25 + hashNormal(`pro:${p.id}`) * 2;
}

const boards = new WeakMap<World, { key: string; list: { p: Player; score: number }[] }>();

/** The consensus board (9.20), best first. */
export function draftBoard(world: World): { p: Player; score: number }[] {
  const key = `${dayKey(world.date).slice(0, 7)}:${Math.floor(world.date.day / 8)}`;
  const hit = boards.get(world);
  if (hit?.key === key) return hit.list;
  const list = Object.values(world.players).filter((p) => p.status === 'college' && p.teamId && !p.draft?.withdrew)
    .map((p) => ({ p, score: proScore(world, p) })).sort((a, b) => b.score - a.score).slice(0, 160);
  boards.set(world, { key, list });
  return list;
}

export function projection(world: World, p: Player): string {
  const i = draftBoard(world).findIndex((x) => x.p.id === p.id);
  if (i < 0) return 'Not on NBA draft boards.';
  if (i < 5) return 'A projected top-five pick.';
  if (i < 14) return 'A projected lottery pick.';
  if (i < 28) return 'A projected first-round pick.';
  if (i < 48) return 'Scouts see him as a second-round pick.';
  if (i < 90) return 'On the fringe of the draft. A good workout could get him picked.';
  return 'A name scouts know, but not a draft pick today.';
}

/** Early entry deadline: stars go, others test the waters (9.19). */
export function declareForDraft(m: Market): void {
  const { world, rng, day } = m;
  const mine = world.seasonState!.followTeamId;
  const names: string[] = [];
  draftBoard(world).forEach(({ p }, i) => {
    const t = p.teamId ? world.teams[p.teamId] : null;
    if (!t || p.draft?.declared || (p.recruit?.to && i > 40)) return;
    if (isLeaving(p, t) && p.recruit?.kind !== 'portal') return; // out of eligibility: automatically in
    const advice = p.draftAdvice ?? 0;
    const go = i < 10 ? 0.97 : i < 28 ? 0.84 + advice * 0.12 : i < 48 ? 0.5 + advice * 0.25 : i < 100 ? 0.3 + advice * 0.2 : 0.08;
    if (!rng.chance(clamp(go + (p.motivations.prestige - 5) * 0.01, 0, 1))) return;
    p.draft = { declared: day };
    // The sure things hire an agent and don't look back.
    if (i < 14 || (i < 28 && rng.chance(0.6))) p.draft.staying = true;
    if (i < 14) names.push(`${nm(p)} of ${world.schools[t.schoolId].short}`);
    if (t.id === mine) notify(world.seasonState!, world.date, { kind: 'draft', teamId: mine!, title: `${nm(p)} declares for the NBA Draft`, body: p.draft.staying ? `He is signing with an agent and staying in. ${projection(world, p)}` : `He is testing the waters and can still come back until the withdrawal deadline. ${projection(world, p)}` });
  });
  if (names.length) notify(world.seasonState!, world.date, { kind: 'draft', title: 'NBA early entry deadline passes', body: `The biggest names in the draft: ${names.slice(0, 8).join(', ')}.` });
}

export function withdrawalDay(m: Market): void {
  const { world, rng } = m;
  const mine = world.seasonState!.followTeamId;
  const rank = new Map(draftBoard(world).map((x, i) => [x.p.id, i]));
  for (const p of Object.values(world.players)) {
    if (!p.draft?.declared || p.draft.staying || !p.teamId) continue;
    const i = rank.get(p.id) ?? 200;
    const t = world.teams[p.teamId];
    // College pay keeps second-rounders in school.
    const pay = Math.log10(1 + marketValue(world, p) / 100_000);
    const stay = clamp((i < 28 ? 0.88 : i < 45 ? 0.5 : i < 60 ? 0.24 : 0.05) - pay * 0.12 + (p.draftAdvice ?? 0) * 0.18, 0.01, 0.97);
    if (rng.chance(stay)) { p.draft.staying = true; if (p.recruit && !p.recruit.to) delete p.recruit; } else p.draft.withdrew = true;
    if (p.recruit?.to && p.draft.staying) { m.commits.set(p.recruit.to, (m.commits.get(p.recruit.to) ?? 1) - 1); delete p.recruit; delete p.nextContract; }
    if (t.id === mine) notify(world.seasonState!, world.date, { kind: 'draft', teamId: mine!, title: p.draft.staying ? `${nm(p)} stays in the draft` : `${nm(p)} withdraws and is coming back to school`, body: p.draft.staying ? 'His college career is over.' : 'He heard enough from NBA teams to know he needs another year.' });
  }
  boards.delete(world);
}

/** Two rounds, results only (9.21). */
export function draftNight(m: Market): void {
  const { world, rng } = m;
  const st = world.seasonState!;
  const year = world.season + 1;
  if (world.roster!.drafts[year]) return;
  const pool = Object.values(world.players).filter((p) => {
    const t = p.teamId ? world.teams[p.teamId] : null;
    return p.status === 'college' && t && (p.draft?.staying || (isLeaving(p, t) && p.recruit?.kind !== 'portal' && !(t.level === 'JUCO' && p.classYear !== 'GR')));
  }).map((p) => ({ p, v: proScore(world, p) + rng.normal(0, 2.2) })).sort((a, b) => b.v - a.v);
  const order = rng.shuffle([...NBA]);
  const intl = new Set<number>();
  while (intl.size < INTL_PICKS) intl.add(rng.int(3, PICKS));
  const picks: DraftPick[] = [];
  let next = 0;
  for (let n = 1; n <= PICKS; n++) {
    const team = order[(n - 1) % order.length];
    if (intl.has(n)) {
      const c = rng.weighted(INTERNATIONAL, INTERNATIONAL.map((x) => x.weight));
      const name = playerName(rng, c.country);
      picks.push({ pick: n, nbaTeam: team, playerId: '', name: `${name.first} ${name.last}`, position: rng.pick(['PG', 'SG', 'SF', 'PF', 'C'] as const), from: c.country });
      continue;
    }
    const p = pool[next++]?.p;
    if (!p) continue;
    picks.push({ pick: n, nbaTeam: team, playerId: p.id, name: nm(p), position: p.position, from: world.schools[p.teamId!].short, college: p.teamId!, classYear: p.classYear });
    world.roster!.pros[p.id] = newPro(world, p, 'nba', n);
  }
  world.roster!.drafts[year] = picks;
  // Undrafted players worth following: yours, and the next tier nationally (9.22).
  const mine = st.followTeamId;
  pool.slice(next).forEach(({ p, v }, i) => {
    if (i < 90 || p.teamId === mine) world.roster!.pros[p.id] = newPro(world, p, v > 66 ? 'g-league' : v > 52 ? 'overseas' : 'retired');
  });
  const yours = picks.filter((x) => x.college === mine);
  const top = picks[0];
  notify(st, world.date, {
    kind: 'draft', teamId: yours.length ? mine! : undefined,
    title: yours.length ? `${yours.map((x) => x.name).join(' and ')} ${yours.length === 1 ? 'is' : 'are'} headed to the NBA` : `NBA Draft: ${top.nbaTeam} take ${top.name} first`,
    body: yours.length ? yours.map((x) => `No. ${x.pick}: ${x.name}, ${x.nbaTeam}.`).join(' ') : `The ${top.position} from ${top.from} went No. 1. ${picks.filter((x) => x.college).length} college players were picked.`,
  });
}

function newPro(world: World, p: Player, status: ProCareer['status'], pick?: number): ProCareer {
  const c: ProCareer = { id: p.id, name: nm(p), position: p.position, collegeId: p.teamId ?? undefined, left: world.season + 1, level: overall(p.ratings, p.position), peak: p.potential, age: p.age, status, seasons: [] };
  if (pick) c.pick = pick;
  // Yours if he played for you this season, even if you have since moved on.
  const row = world.career?.user?.seasons.at(-1);
  if (p.teamId && (row?.season === world.season ? p.teamId === row.teamId : p.teamId === world.seasonState?.followTeamId)) c.yours = true;
  return c;
}

const OVERSEAS = ['Spain', 'Italy', 'Turkey', 'Germany', 'France', 'Greece', 'Israel', 'Australia', 'Japan', 'Lithuania', 'Puerto Rico', 'Belgium'];

/** One pro season for every former player being tracked (9.22, 9.23). */
export function proYear(world: World, rng: Rng, year: number): void {
  const pros = world.roster!.pros;
  for (const c of Object.values(pros)) {
    if (c.status === 'retired' || c.left > year) continue;
    c.age++;
    c.level += c.age < 27 ? Math.max(0, c.peak + 4 - c.level) * rng.range(0.05, 0.3) : c.age > 32 ? -rng.range(1, 4) : rng.range(-1, 1);
    const n = year - c.left;
    if (c.status === 'nba' && n >= (c.pick && c.pick <= 30 ? 3 : 1) && c.level < 74 && rng.chance(0.5)) c.status = rng.chance(0.4) ? 'g-league' : 'overseas';
    else if (c.status === 'g-league') { if (c.level > 77 && rng.chance(0.45)) c.status = 'nba'; else if (n > 2 && rng.chance(0.4)) c.status = 'overseas'; }
    if (c.age > 36 || (c.status !== 'nba' && c.age > 27 && rng.chance(0.16))) { c.status = 'retired'; continue; }
    const f = clamp((c.level - (c.status === 'nba' ? 66 : c.status === 'g-league' ? 60 : 50)) / 26, 0.04, 1.1);
    const big = c.position === 'PF' || c.position === 'C';
    const last = c.seasons[c.seasons.length - 1];
    const drafted = c.pick ? world.roster!.drafts[c.left]?.find((x) => x.playerId === c.id)?.nbaTeam : undefined;
    const team = c.status === 'nba' ? (last?.league === 'NBA' && rng.chance(0.8) ? last.team : !last && drafted ? drafted : rng.pick(NBA)) : c.status === 'g-league' ? 'G League' : last?.league === 'Overseas' && rng.chance(0.5) ? last.team : rng.pick(OVERSEAS);
    const s = {
      year, league: c.status === 'nba' ? 'NBA' : c.status === 'g-league' ? 'G League' : 'Overseas', team,
      gp: rng.int(c.status === 'nba' ? 35 : 24, c.status === 'nba' ? 80 : 44),
      ppg: round1(2 + f * 23 + rng.normal(0, 1.2)), rpg: round1((big ? 2.5 : 1.2) + f * (big ? 7.5 : 4) + rng.normal(0, 0.5)), apg: round1((c.position === 'PG' ? 1.8 : 0.6) + f * (c.position === 'PG' ? 6 : 3) + rng.normal(0, 0.4)),
      note: undefined as string | undefined,
    };
    if (c.status === 'nba' && s.ppg > 21 && rng.chance(0.7)) s.note = s.ppg > 26 ? 'All-NBA' : 'All-Star';
    if (!s.note) delete s.note;
    c.seasons.push(s);
    if (c.yours && s.note) notify(world.seasonState!, world.date, { kind: 'draft', title: `${c.name}: ${s.note}`, body: `Your former player averaged ${s.ppg} points a game for ${team}.` });
  }
  // Keep the file small: drop long-gone players nobody here coached.
  for (const c of Object.values(pros)) if (!c.yours && c.status === 'retired' && year - c.left > 6) delete pros[c.id];
}
const round1 = (n: number) => Math.max(0, Math.round(n * 10) / 10);
