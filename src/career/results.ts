import type { SeasonState, Team, World } from '../core/types';
import { gameById } from '../season/tourneys';
import { levelRank } from '../season/ratings';

/** How each team's season went, measured the way an athletic director would. */
export interface TeamResult {
  /** 0-1: where the team finished within its level. */
  pct: number;
  /** 0-1: where its standing says it should finish. */
  exp: number;
  /** National tournament: 0 missed it, 1 made it, plus one per win past any play-in. */
  run: number;
  /** Rung on the expectations ladder, 0-8. */
  rung: number;
  champion: boolean;
  finalFour: boolean;
  confTitle: boolean;
  confTourney: boolean;
}

export function seasonResults(world: World, st: SeasonState): Map<string, TeamResult> {
  const out = new Map<string, TeamResult>();
  for (const level of ['D1', 'D2', 'D3', 'NAIA', 'JUCO'] as const) {
    const ranked = levelRank(world, st, level);
    const byName = [...ranked].sort((a, b) => world.teams[b].prestige - world.teams[a].prestige);
    const exp = new Map(byName.map((id, i) => [id, 1 - i / Math.max(1, ranked.length - 1)]));
    ranked.forEach((id, i) => out.set(id, { exp: exp.get(id)!, pct: 1 - i / Math.max(1, ranked.length - 1), run: 0, rung: 0, champion: false, finalFour: false, confTitle: false, confTourney: false }));
  }
  for (const t of Object.values(st.tourneys)) {
    if (t.kind !== 'ncaa' && t.kind !== 'level-champ') continue;
    const n = t.rounds.length;
    for (const s of t.seeds) { const r = out.get(s.teamId); if (r) r.run = 1; }
    t.rounds.forEach((round, ri) => {
      for (const gid of round) {
        const g = gameById(st, gid);
        if (!g) continue;
        if (ri >= n - 2) for (const id of [g.homeId, g.awayId]) { const r = out.get(id); if (r) r.finalFour = true; }
        // The First Four gets you in; it isn't a tournament win anyone hangs a banner for.
        if (!g.result || (t.kind === 'ncaa' && ri === 0)) continue;
        const r = out.get(g.result.hs > g.result.as ? g.homeId : g.awayId);
        if (r) r.run++;
      }
    });
    if (t.championId && out.has(t.championId)) out.get(t.championId)!.champion = true;
  }
  for (const c of Object.values(st.confChamps)) {
    for (const id of c.regular) { const r = out.get(id); if (r) r.confTitle = true; }
    if (c.tourney && out.has(c.tourney)) out.get(c.tourney)!.confTourney = true;
  }
  for (const r of out.values()) {
    r.rung = r.champion ? 8 : r.finalFour ? 7 : r.run >= 3 ? 6 : r.run === 2 ? 5 : r.run === 1 || r.confTitle || r.confTourney ? 4 : r.pct > 0.78 ? 3 : r.pct > 0.55 ? 2 : r.pct > 0.32 ? 1 : 0;
  }
  return out;
}

/** The ladder rungs an athletic director talks about. */
export function goalRung(world: World, t: Team): number {
  const p = t.prestige;
  let r = t.level === 'D1'
    ? (p >= 90 ? 6 : p >= 78 ? 5 : p >= 62 ? 4 : p >= 45 ? 3 : p >= 28 ? 2 : p >= 14 ? 1 : 0)
    : (p >= 85 ? 5 : p >= 70 ? 4 : p >= 50 ? 3 : p >= 34 ? 2 : p >= 16 ? 1 : 0);
  // The best program in a small league is expected to win the league.
  const league = Object.values(world.teams).filter((x) => x.conferenceId === t.conferenceId).sort((a, b) => b.prestige - a.prestige);
  const place = league.indexOf(t);
  if (place <= 1 && r < 3) r = 3;
  else if (place < league.length / 3 && r < 2) r = 2;
  return r;
}

export const GOAL_TEXT = [
  'Show some fight. Nobody expects a winning record yet, but the team should be better in March than in November.',
  'Get close to a winning record and stop being an easy night for the rest of the league.',
  'Finish in the top half of the league with a winning record.',
  'Contend for the conference title.',
  'Win the league or make the national tournament. Watching it on television is not good enough.',
  'Make the national tournament and win when you get there.',
  'Play into the second weekend. This place measures itself in March.',
  'Get to a Final Four.',
  'Win it all.',
];
/** Winning percentage that keeps people calm at each rung. */
export const RUNG_PCT = [0.28, 0.42, 0.53, 0.61, 0.66, 0.7, 0.74, 0.78, 0.82];
