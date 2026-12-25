import type { SeasonChart, SeasonState, StatLine } from '../core/types';
import { ZONES, shotsOf } from '../sim/shots';
import type { GameResult, LineupLine, PlayerLine, TeamBox } from '../sim/types';
import { STAT_KEYS } from './stats';

/**
 * The numbers behind the numbers (15.06): efficiency, the four factors, player rates, lineups, plus-minus
 * and shot charts. All of it comes from box scores, so nothing hidden gets out.
 */

const S = Object.fromEntries(STAT_KEYS.map((k, i) => [k, i])) as Record<(typeof STAT_KEYS)[number], number>;

const KEYS = ['g', 'sec', 'pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'ast', 'tov', 'poss'] as const;
export type Totals = Record<(typeof KEYS)[number], number>;
const N = KEYS.length;

function boxTotals(b: TeamBox): number[] {
  const t = new Array<number>(N).fill(0);
  t[0] = 1; t[2] = b.score; t[13] = b.possessions;
  for (const l of b.players) { t[1] += l.seconds; t[3] += l.fgm; t[4] += l.fga; t[5] += l.tpm; t[6] += l.tpa; t[7] += l.ftm; t[8] += l.fta; t[9] += l.oreb; t[10] += l.dreb; t[11] += l.ast; t[12] += l.tov; }
  t[1] = Math.round(t[1] / 5);
  return t;
}
const named = (xs: number[]): Totals => Object.fromEntries(KEYS.map((k, i) => [k, xs[i] ?? 0])) as Totals;

/** Add a finished game. Lineups and shot spots only for the team you follow, whose play-by-play is always kept. */
export function addAnalytics(state: SeasonState, res: GameResult, follow: string | null): void {
  const h = boxTotals(res.home);
  const a = boxTotals(res.away);
  const all = (state.teamTotals ??= {});
  const add = (id: string, us: number[], them: number[]) => {
    const t = (all[id] ??= new Array<number>(N * 2).fill(0));
    for (let i = 0; i < N; i++) { t[i] += us[i]; t[N + i] += them[i]; }
  };
  add(res.homeId, h, a);
  add(res.awayId, a, h);
  if (!follow || (follow !== res.homeId && follow !== res.awayId) || !res.plays.length) return;
  const c: SeasonChart = ((state.charts ??= {})[follow] ??= { lineups: {}, shots: {}, against: new Array<number>(ZONES.length * 2).fill(0) });
  for (const l of (follow === res.homeId ? res.home : res.away).lineups ?? []) {
    const x = (c.lineups[[...l.ids].sort().join('|')] ??= [0, 0, 0, 0, 0, 0]);
    x[0] += l.sec; x[1] += l.pf; x[2] += l.pa; x[3] += l.poss; x[4] += l.dposs; x[5]++;
  }
  for (const s of shotsOf(res.plays, res.homeId, res.awayId)) {
    const row = s.teamId === follow ? (c.shots[s.who] ??= new Array<number>(ZONES.length * 2).fill(0)) : c.against;
    if (s.made) row[s.zone * 2]++;
    row[s.zone * 2 + 1]++;
  }
}

const div = (a: number, b: number) => (b > 0 ? a / b : 0);

export interface TeamRates {
  g: number;
  /** Points per 100 trips, for and against, and trips per 40 minutes. */
  off: number; def: number; net: number; pace: number;
  /** The four factors on each end: shooting, turnovers, offensive rebounds, free throws. */
  efg: number; tov: number; orb: number; ftr: number;
  dEfg: number; dTov: number; drb: number; dFtr: number;
  threeRate: number; astRate: number;
}
export function rates(us: Totals, them: Totals): TeamRates {
  const off = div(us.pts, us.poss) * 100;
  const def = div(them.pts, them.poss) * 100;
  return {
    g: us.g, off, def, net: off - def, pace: div((us.poss + them.poss) / 2, us.sec) * 2400,
    efg: div(us.fgm + 0.5 * us.tpm, us.fga), tov: div(us.tov, us.poss), orb: div(us.oreb, us.oreb + them.dreb), ftr: div(us.fta, us.fga),
    dEfg: div(them.fgm + 0.5 * them.tpm, them.fga), dTov: div(them.tov, them.poss), drb: div(us.dreb, us.dreb + them.oreb), dFtr: div(them.fta, them.fga),
    threeRate: div(us.tpa, us.fga), astRate: div(us.ast, us.fgm),
  };
}
export function teamRates(state: SeasonState, teamId: string): TeamRates | null {
  const t = state.teamTotals?.[teamId];
  return t ? rates(named(t.slice(0, N)), named(t.slice(N))) : null;
}
export const gameRates = (us: TeamBox, them: TeamBox): TeamRates => rates(named(boxTotals(us)), named(boxTotals(them)));

export interface PlayerRates { min: number; efg: number; ts: number; usage: number; ast: number; tov: number; orb: number; drb: number; per40: number; gameScore: number; pm: number }
type Counts = Record<(typeof STAT_KEYS)[number], number>;
const lineOf = (l: StatLine): Counts => Object.fromEntries(STAT_KEYS.map((k, i) => [k, l[i] ?? 0])) as Counts;

function ratesFor(p: Counts, us: Totals, them: Totals): PlayerRates {
  // Share of the team's floor time, for the rates that depend on what his teammates did.
  const share = div(p.sec, us.sec);
  const ends = p.fga + 0.44 * p.fta + p.tov;
  return {
    min: p.sec / 60, efg: div(p.fgm + 0.5 * p.tpm, p.fga), ts: div(p.pts, 2 * (p.fga + 0.44 * p.fta)),
    usage: div(ends, share * (us.fga + 0.44 * us.fta + us.tov)), ast: div(p.ast, share * us.fgm - p.fgm), tov: div(p.tov, ends),
    orb: div(p.oreb, share * (us.oreb + them.dreb)), drb: div(p.dreb, share * (us.dreb + them.oreb)),
    per40: div(p.pts, p.sec) * 2400, pm: p.pm,
    gameScore: div(p.pts + 0.4 * p.fgm - 0.7 * p.fga - 0.4 * (p.fta - p.ftm) + 0.7 * p.oreb + 0.3 * p.dreb + p.stl + 0.7 * p.ast + 0.7 * p.blk - 0.4 * p.pf - p.tov, p.gp),
  };
}
/** A player's season rates. Team numbers are scaled to the games he played, which is close enough to compare players. */
export function playerRates(state: SeasonState, teamId: string, playerId: string): PlayerRates | null {
  const l = state.playerStats[playerId];
  const t = state.teamTotals?.[teamId];
  if (!l || !t || l[S.sec] < 60 || !t[0]) return null;
  const p = lineOf(l);
  const k = Math.min(1, p.gp / t[0]);
  const scale = (xs: number[]) => named(xs.map((x) => x * k));
  return ratesFor(p, scale(t.slice(0, N)), scale(t.slice(N)));
}
export function gamePlayerRates(l: PlayerLine, us: TeamBox, them: TeamBox): PlayerRates {
  return ratesFor({ ...l, gp: 1, gs: 0, sec: l.seconds, pm: l.plusMinus }, named(boxTotals(us)), named(boxTotals(them)));
}

export interface LineupRow { ids: string[]; sec: number; pf: number; pa: number; poss: number; dposs: number; g: number; off: number; def: number }
const row = (l: LineupLine, g: number): LineupRow => ({ ...l, g, off: div(l.pf, l.poss) * 100, def: div(l.pa, l.dposs) * 100 });
export const gameLineups = (b: TeamBox): LineupRow[] => (b.lineups ?? []).filter((l) => l.sec >= 30).map((l) => row(l, 1));
export function seasonLineups(state: SeasonState, teamId: string): LineupRow[] {
  return Object.entries(state.charts?.[teamId]?.lineups ?? {})
    .map(([k, [sec, pf, pa, poss, dposs, g]]) => row({ ids: k.split('|'), sec, pf, pa, poss, dposs }, g)).sort((a, b) => b.sec - a.sec);
}

export interface OnOff { id: string; onSec: number; on: number; off: number; offSec: number }
/** Points better or worse per 100 trips with a player on the floor and with him sitting. */
export function onOff(lineups: LineupRow[], id: string): OnOff {
  const net = (xs: LineupRow[]) => {
    const t = xs.reduce((a, l) => ({ pf: a.pf + l.pf, pa: a.pa + l.pa, o: a.o + l.poss, d: a.d + l.dposs, sec: a.sec + l.sec }), { pf: 0, pa: 0, o: 0, d: 0, sec: 0 });
    return { v: (div(t.pf, t.o) - div(t.pa, t.d)) * 100, sec: t.sec };
  };
  const a = net(lineups.filter((l) => l.ids.includes(id)));
  const b = net(lineups.filter((l) => !l.ids.includes(id)));
  return { id, onSec: a.sec, on: a.v, off: b.v, offSec: b.sec };
}

/** Makes and attempts by zone for one player, the whole team, or everyone who played against it. */
export function seasonZones(state: SeasonState, teamId: string, who: string | 'team' | 'against'): number[] {
  const c = state.charts?.[teamId];
  const sum = new Array<number>(ZONES.length * 2).fill(0);
  if (!c) return sum;
  if (who === 'against') return c.against;
  for (const [id, xs] of Object.entries(c.shots)) if (who === 'team' || who === id) xs.forEach((x, i) => { sum[i] += x; });
  return sum;
}
export function zonesOf(shots: { zone: number; made: boolean }[]): number[] {
  const z = new Array<number>(ZONES.length * 2).fill(0);
  for (const s of shots) { z[s.zone * 2 + 1]++; if (s.made) z[s.zone * 2]++; }
  return z;
}
