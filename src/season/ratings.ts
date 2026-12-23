import type { Poll, PollEntry, SeasonState, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { overall } from '../gen/player';
import { LEVEL_BASE } from '../sim/prep';
import { recordOf, records } from './standings';

/**
 * NET-style ratings (13.10), polls (13.08, 13.09), bracketology (13.11) and the resume the
 * selection committee reads (2.15).
 */

const HCA = 3.5; // points per 100 possessions
const PRIOR_GAMES = 4;

/** What a team looked like on paper before tip-off: top-eight talent against its level. */
export function preseasonPrior(world: World, teamId: string): number {
  const t = world.teams[teamId];
  const top = t.playerIds
    .map((id) => world.players[id])
    .filter((p) => p && !(p.injury && p.injury.days > 20))
    .map((p) => overall(p.ratings, p.position))
    .sort((a, b) => b - a)
    .slice(0, 8);
  if (!top.length) return -20;
  const avg = top.reduce((s, v) => s + v, 0) / top.length;
  // Levels sit on one scale: a D-III team's prior is far below D-I's.
  return (avg - (LEVEL_BASE.D1 + 9)) * 1.6;
}

/** Priors only change when rosters do, so they are cached per season and refreshed weekly. */
const priorCache = new WeakMap<SeasonState, { week: number; prior: Map<string, number> }>();
function priors(world: World, state: SeasonState): Map<string, number> {
  const week = Math.floor(hourIndexOf(world) / (24 * 7));
  const hit = priorCache.get(state);
  if (hit && hit.week === week) return hit.prior;
  const prior = new Map(Object.keys(world.teams).map((id) => [id, preseasonPrior(world, id)]));
  priorCache.set(state, { week, prior });
  return prior;
}
const hourIndexOf = (w: World) => Date.UTC(w.date.year, w.date.month - 1, w.date.day) / 3_600_000 + w.date.hour;

export function computeRatings(world: World, state: SeasonState): void {
  const games = state.games.filter((g) => g.result && g.kind !== 'exhibition');
  const adj = new Map<string, { opp: string; m: number }[]>();
  for (const g of games) {
    const r = g.result!;
    const per100 = clamp(((r.hs - r.as) / Math.max(50, r.poss)) * 100, -30, 30);
    const site = g.neutral ? 0 : HCA;
    (adj.get(g.homeId) ?? adj.set(g.homeId, []).get(g.homeId)!).push({ opp: g.awayId, m: per100 - site });
    (adj.get(g.awayId) ?? adj.set(g.awayId, []).get(g.awayId)!).push({ opp: g.homeId, m: -per100 + site });
  }
  const ids = Object.keys(world.teams);
  const prior = priors(world, state);
  const r = new Map(prior);
  for (let iter = 0; iter < 30; iter++) {
    for (const id of ids) {
      const list = adj.get(id);
      if (!list) continue;
      let sum = prior.get(id)! * PRIOR_GAMES;
      for (const x of list) sum += x.m + r.get(x.opp)!;
      r.set(id, sum / (list.length + PRIOR_GAMES));
    }
  }
  // Results part: wins against the schedule played.
  const recs = records(state);
  const net: Record<string, number> = {};
  for (const id of ids) {
    const rec = recs.get(id);
    const list = adj.get(id) ?? [];
    const sos = list.length ? list.reduce((s, x) => s + r.get(x.opp)!, 0) / list.length : 0;
    const wp = rec && rec.w + rec.l ? rec.w / (rec.w + rec.l) : 0.5;
    const results = (wp - 0.5) * 20 + sos * 0.3;
    net[id] = Math.round((r.get(id)! * 0.85 + results * 0.15 * Math.min(1, list.length / 10)) * 100) / 100;
  }
  state.net = net;
  const d1 = ids.filter((id) => world.teams[id].level === 'D1').sort((a, b) => net[b] - net[a]);
  state.netRank = Object.fromEntries(d1.map((id, i) => [id, i + 1]));
}

/** Rank within a level, for small-college fields and pages. */
export function levelRank(world: World, state: SeasonState, level: string): string[] {
  return Object.keys(world.teams).filter((id) => world.teams[id].level === level).sort((a, b) => (state.net[b] ?? 0) - (state.net[a] ?? 0));
}

export type Quad = 1 | 2 | 3 | 4;
export function quadOf(rank: number, site: 'home' | 'neutral' | 'away'): Quad {
  const cut = site === 'home' ? [30, 75, 160] : site === 'neutral' ? [50, 100, 200] : [75, 135, 240];
  return rank <= cut[0] ? 1 : rank <= cut[1] ? 2 : rank <= cut[2] ? 3 : 4;
}

export interface Resume { q: { w: number; l: number }[]; nonD1: number }
const gamesByTeam = new WeakMap<SeasonState, { played: number; map: Map<string, SeasonState['games']> }>();
function playedGames(state: SeasonState, id: string): SeasonState['games'] {
  let played = 0;
  for (const g of state.games) if (g.result) played++;
  let hit = gamesByTeam.get(state);
  if (!hit || hit.played !== played) {
    const map = new Map<string, SeasonState['games']>();
    for (const g of state.games) {
      if (!g.result || g.kind === 'exhibition') continue;
      (map.get(g.homeId) ?? map.set(g.homeId, []).get(g.homeId)!).push(g);
      (map.get(g.awayId) ?? map.set(g.awayId, []).get(g.awayId)!).push(g);
    }
    hit = { played, map };
    gamesByTeam.set(state, hit);
  }
  return hit.map.get(id) ?? [];
}
export function resume(_world: World, state: SeasonState, id: string): Resume {
  const q = [0, 1, 2, 3].map(() => ({ w: 0, l: 0 }));
  let nonD1 = 0;
  for (const g of playedGames(state, id)) {
    if (!g.result) continue;
    const opp = g.homeId === id ? g.awayId : g.homeId;
    const rank = state.netRank[opp];
    if (!rank) { nonD1++; continue; }
    const site = g.neutral ? 'neutral' : g.homeId === id ? 'home' : 'away';
    const won = (g.homeId === id) === g.result.hs > g.result.as;
    const qq = quadOf(rank, site) - 1;
    if (won) q[qq].w++; else q[qq].l++;
  }
  return { q, nonD1 };
}

/** The committee's view of a team (2.15): mostly NET, then quality wins and bad losses. */
export function selectionScore(world: World, state: SeasonState, id: string, rng?: Rng, noise = 0): number {
  const r = resume(world, state, id);
  const rec = recordOf(state, id);
  const wp = rec.w + rec.l ? rec.w / (rec.w + rec.l) : 0;
  let s = (state.net[id] ?? -30) + r.q[0].w * 0.9 - r.q[0].l * 0.15 + r.q[1].w * 0.3 - r.q[2].l * 1.1 - r.q[3].l * 2 + (wp - 0.5) * 6;
  if (rng && noise) s += rng.normal(0, noise);
  return s;
}

// ---------- polls ----------

function perceivedBase(world: World, state: SeasonState, id: string, prev: Map<string, number>, prior: Map<string, number>): number {
  const rec = recordOf(state, id);
  const gp = rec.w + rec.l;
  const t = world.teams[id];
  const pr = (prior.get(id) ?? preseasonPrior(world, id)) + (t.prestige - 50) * 0.08;
  const wp = gp ? rec.w / gp : 0.5;
  const now = (state.net[id] ?? pr) + (wp - 0.5) * 14 - (rec.l > 0 ? rec.l * 0.25 : -1);
  const w = gp / (gp + 5);
  let v = pr * (1 - w) + now * w;
  const p = prev.get(id);
  if (p) v += (26 - p) * 0.06; // voters don't like to move teams far
  return v;
}

export function runPoll(world: World, state: SeasonState, kind: 'ap' | 'coaches', day: string): Poll {
  const list = kind === 'ap' ? state.ap : state.coaches;
  const last = list[list.length - 1];
  const prev = new Map(last ? last.entries.map((e, i) => [e.teamId, i + 1]) : []);
  const rng = new Rng(`poll:${kind}:${day}`);
  // Voters: national writers and beat writers (AP), or head coaches (Coaches Poll).
  const voters: (string | undefined)[] = [];
  if (kind === 'ap') {
    const media = Object.values(world.media).filter((m) => m.role === 'national-columnist' || m.role === 'beat-writer');
    for (const m of rng.shuffle([...media]).slice(0, 61)) voters.push(m.beatTeamIds[0]);
  } else {
    const hcs = Object.values(world.teams).filter((t) => t.level === 'D1');
    for (const t of rng.shuffle([...hcs]).slice(0, 32)) voters.push(t.id);
  }
  // Only plausible teams get a look: top 60 by rating plus anyone ranked last week.
  const pool = new Set(Object.keys(state.netRank).filter((id) => state.netRank[id] <= 60));
  for (const id of prev.keys()) pool.add(id);
  for (const id of Object.keys(world.teams)) if (world.teams[id].level === 'D1' && world.teams[id].prestige >= 75) pool.add(id);
  const points = new Map<string, number>();
  const firsts = new Map<string, number>();
  const prior = priors(world, state);
  const base = new Map([...pool].map((id) => [id, perceivedBase(world, state, id, prev, prior)]));
  for (const homer of voters) {
    const ballot = [...pool].map((id) => ({ id, v: base.get(id)! + (homer === id ? 1.5 : 0) + rng.normal(0, 1.2) })).sort((a, b) => b.v - a.v).slice(0, 25);
    ballot.forEach((b, i) => points.set(b.id, (points.get(b.id) ?? 0) + 25 - i));
    firsts.set(ballot[0].id, (firsts.get(ballot[0].id) ?? 0) + 1);
  }
  // Your own ballot counts like any other coach's (13.09).
  const mine = kind === 'coaches' && world.career?.user?.status === 'employed' ? world.career.user.ballot : undefined;
  if (mine?.length && world.teams[world.seasonState?.followTeamId ?? '']?.level === 'D1') {
    mine.slice(0, 25).forEach((id, i) => points.set(id, (points.get(id) ?? 0) + 25 - i));
    firsts.set(mine[0], (firsts.get(mine[0]) ?? 0) + 1);
  }
  const ranked = [...points.entries()].sort((a, b) => b[1] - a[1]);
  const entries: PollEntry[] = ranked.slice(0, 25).map(([teamId, pts]) => ({ teamId, points: pts, firstPlace: firsts.get(teamId) ?? 0, prev: prev.get(teamId) ?? null }));
  return { day, week: list.length, entries, others: ranked.slice(25, 40).map(([teamId, pts]) => ({ teamId, points: pts })) };
}

export function apRank(state: SeasonState, id: string): number | null {
  const last = state.ap[state.ap.length - 1];
  if (!last) return null;
  const i = last.entries.findIndex((e) => e.teamId === id);
  return i >= 0 ? i + 1 : null;
}
