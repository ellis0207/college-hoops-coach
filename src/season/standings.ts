import type { SchedGame, SeasonState, World } from '../core/types';
import { Rng } from '../core/rng';

/** Records and conference standings with tiebreakers (mechanic 2.12). */

export interface Record_ {
  w: number; l: number; cw: number; cl: number; hw: number; hl: number; aw: number; al: number; nw: number; nl: number;
  pf: number; pa: number; poss: number; streak: number; last: ('W' | 'L')[];
}

const empty = (): Record_ => ({ w: 0, l: 0, cw: 0, cl: 0, hw: 0, hl: 0, aw: 0, al: 0, nw: 0, nl: 0, pf: 0, pa: 0, poss: 0, streak: 0, last: [] });

const cache = new WeakMap<SeasonState, { played: number; recs: Map<string, Record_> }>();

/** Counts only games that count for the record (exhibitions excluded). */
export function records(state: SeasonState): Map<string, Record_> {
  let played = 0;
  for (const g of state.games) if (g.result) played++;
  const hit = cache.get(state);
  if (hit && hit.played === played) return hit.recs;
  const recs = new Map<string, Record_>();
  const get = (id: string) => recs.get(id) ?? recs.set(id, empty()).get(id)!;
  const sorted = state.games.filter((g) => g.result && g.kind !== 'exhibition').sort((a, b) => (a.day + String(a.hour).padStart(2, '0')).localeCompare(b.day + String(b.hour).padStart(2, '0')));
  for (const g of sorted) {
    const r = g.result!;
    const homeWon = r.hs > r.as;
    for (const [id, won, pts, opp, side] of [[g.homeId, homeWon, r.hs, r.as, 'h'], [g.awayId, !homeWon, r.as, r.hs, 'a']] as const) {
      const rec = get(id);
      if (won) rec.w++; else rec.l++;
      if (g.kind === 'conf') { if (won) rec.cw++; else rec.cl++; }
      if (g.neutral) { if (won) rec.nw++; else rec.nl++; }
      else if (side === 'h') { if (won) rec.hw++; else rec.hl++; }
      else if (won) rec.aw++; else rec.al++;
      rec.pf += pts;
      rec.pa += opp;
      rec.poss += r.poss;
      rec.streak = won ? (rec.streak > 0 ? rec.streak + 1 : 1) : rec.streak < 0 ? rec.streak - 1 : -1;
      rec.last.push(won ? 'W' : 'L');
      if (rec.last.length > 10) rec.last.shift();
    }
  }
  cache.set(state, { played, recs });
  return recs;
}

const snaps = new WeakMap<SeasonState, { key: string; recs: Map<string, Record_> }>();
/** A team's record as of this hour. Skips the game count, so it is cheap to call for every player. */
export function recordNow(world: World, id: string): Record_ {
  const state = world.seasonState;
  if (!state) return empty();
  const d = world.date;
  const key = `${d.year}-${d.month}-${d.day}-${d.hour}`;
  let snap = snaps.get(state);
  if (snap?.key !== key) { snap = { key, recs: records(state) }; snaps.set(state, snap); }
  return snap!.recs.get(id) ?? empty();
}

export const recordOf = (state: SeasonState, id: string): Record_ => records(state).get(id) ?? empty();
export const wl = (r: Record_) => `${r.w}-${r.l}`;
export const confWl = (r: Record_) => `${r.cw}-${r.cl}`;

/** Conference standings, ties broken by head-to-head, then record against the top of the league, then rating, then a coin flip. */
export function confStandings(world: World, state: SeasonState, confId: string): string[] {
  const ids = Object.values(world.teams).filter((t) => t.conferenceId === confId).map((t) => t.id);
  const recs = records(state);
  const pct = (id: string) => {
    const r = recs.get(id);
    if (!r || r.cw + r.cl === 0) return 0;
    return r.cw / (r.cw + r.cl);
  };
  const confGames = state.games.filter((g) => g.kind === 'conf' && g.result && world.teams[g.homeId]?.conferenceId === confId);
  const h2h = (group: string[], id: string) => {
    let w = 0;
    let l = 0;
    for (const g of confGames) {
      const other = g.homeId === id ? g.awayId : g.awayId === id ? g.homeId : null;
      if (!other || !group.includes(other)) continue;
      const won = (g.homeId === id) === g.result!.hs > g.result!.as;
      if (won) w++; else l++;
    }
    return w + l ? w / (w + l) : 0.5;
  };
  const coin = new Rng(`tiebreak:${state.year}:${confId}`);
  const flips = new Map(ids.map((id) => [id, coin.next()]));
  const byPct = [...ids].sort((a, b) => pct(b) - pct(a) || (recs.get(b)?.cw ?? 0) - (recs.get(a)?.cw ?? 0));
  // Resolve tied groups.
  const out: string[] = [];
  for (let i = 0; i < byPct.length;) {
    let j = i + 1;
    while (j < byPct.length && pct(byPct[j]) === pct(byPct[i]) && (recs.get(byPct[j])?.cw ?? 0) === (recs.get(byPct[i])?.cw ?? 0)) j++;
    const group = byPct.slice(i, j);
    if (group.length > 1) {
      const top = out.slice(0, 3);
      const vsTop = (id: string) => (top.length ? h2h(top, id) : 0.5);
      group.sort((a, b) => h2h(group, b) - h2h(group, a) || vsTop(b) - vsTop(a) || (state.net[b] ?? 0) - (state.net[a] ?? 0) || flips.get(b)! - flips.get(a)!);
    }
    out.push(...group);
    i = j;
  }
  return out;
}

export function teamGames(state: SeasonState, id: string): SchedGame[] {
  return state.games
    .filter((g) => g.homeId === id || g.awayId === id)
    .sort((a, b) => (a.day + String(a.hour).padStart(2, '0')).localeCompare(b.day + String(b.hour).padStart(2, '0')));
}
