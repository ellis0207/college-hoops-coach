import type { GameResult, TeamBox } from './types';

/** League-wide averages over a set of games, per team per game (mechanic 4.19). */
export interface LeagueAverages {
  games: number;
  ppg: number;
  pace: number;
  fgPct: number;
  threePct: number;
  threeRate: number;
  ftPct: number;
  ftRate: number;
  toPct: number;
  orbPct: number;
  astPerGame: number;
  stlPerGame: number;
  blkPerGame: number;
  pfPerGame: number;
  homeWinPct: number;
  otPct: number;
  avgMargin: number;
  starterMinutes: number;
  topMinutes: number;
}

export function leagueAverages(games: GameResult[]): LeagueAverages {
  let pts = 0, poss = 0, fgm = 0, fga = 0, tpm = 0, tpa = 0, ftm = 0, fta = 0, tov = 0, oreb = 0, dreb = 0, ast = 0, stl = 0, blk = 0, pf = 0;
  let homeWins = 0, ots = 0, margin = 0, starterSecs = 0, starters = 0, topSecs = 0;
  const add = (b: TeamBox, opp: TeamBox) => {
    pts += b.score;
    poss += b.possessions;
    for (const l of b.players) {
      fgm += l.fgm; fga += l.fga; tpm += l.tpm; tpa += l.tpa; ftm += l.ftm; fta += l.fta; tov += l.tov;
      oreb += l.oreb; ast += l.ast; stl += l.stl; blk += l.blk; pf += l.pf;
      if (l.starter) { starterSecs += l.seconds; starters++; }
    }
    for (const l of opp.players) dreb += l.dreb;
    topSecs += Math.max(...b.players.map((l) => l.seconds));
  };
  for (const g of games) {
    add(g.home, g.away);
    add(g.away, g.home);
    if (g.winnerId === g.homeId) homeWins++;
    if (g.overtimes) ots++;
    margin += Math.abs(g.home.score - g.away.score);
  }
  const tg = games.length * 2;
  return {
    games: games.length,
    ppg: pts / tg,
    pace: poss / tg,
    fgPct: fgm / fga,
    threePct: tpm / tpa,
    threeRate: tpa / fga,
    ftPct: ftm / fta,
    ftRate: fta / fga,
    toPct: tov / poss,
    orbPct: oreb / (oreb + dreb),
    astPerGame: ast / tg,
    stlPerGame: stl / tg,
    blkPerGame: blk / tg,
    pfPerGame: pf / tg,
    homeWinPct: homeWins / games.length,
    otPct: ots / games.length,
    avgMargin: margin / games.length,
    starterMinutes: starterSecs / starters / 60,
    topMinutes: topSecs / tg / 60,
  };
}
