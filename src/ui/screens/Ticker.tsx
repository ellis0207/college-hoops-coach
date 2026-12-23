import type { SchedGame, SeasonState, World } from '../../core/types';
import { addDays, dayKey, hourText } from '../../season/calendar';
import { apRank } from '../../season/ratings';
import { useGame } from '../store';

/** The scores along the edge of the screen (15.02): the last day's biggest games, yours first. */
export function Ticker() {
  const { world, go, route, live } = useGame();
  useGame((s) => s.tick);
  const w = world!;
  const st = w.seasonState;
  if (!st || route.page === 'live' || (live && !live.result)) return null;
  const list = pick(w, st);
  if (!list.length) return null;
  return (
    <div className="ticker" role="region" aria-label="Scores">
      <span className="ticker-tag">Scores</span>
      <div className="ticker-list">
        {list.map((g) => {
          const r = g.result;
          const name = (id: string) => { const n = apRank(st, id); return `${n ? `${n} ` : ''}${w.schools[id].short}`; };
          const homeWon = !!r && r.hs > r.as;
          return (
            <button key={g.id} onClick={() => go(r && st.boxScores[g.id] ? { page: 'box', gameId: g.id } : { page: 'scores', day: g.day })}>
              {r ? <><b className={homeWon ? '' : 'won'}>{name(g.awayId)} {r.as}</b> <b className={homeWon ? 'won' : ''}>{name(g.homeId)} {r.hs}</b>{r.ot ? <i> OT</i> : null}</> : <>{name(g.awayId)} at {name(g.homeId)} <i>{hourText(g.hour)}</i></>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function pick(w: World, st: SeasonState): SchedGame[] {
  const today = dayKey(w.date);
  const f = st.followTeamId;
  const level = f ? w.teams[f].level : 'D1';
  for (const day of [today, addDays(today, -1)]) {
    const all = st.games.filter((g) => g.day === day && g.homeId && g.awayId && (w.teams[g.homeId].level === level || w.teams[g.homeId].level === 'D1'));
    if (day !== today && !all.some((g) => g.result)) continue;
    if (!all.length) continue;
    const rank = (g: SchedGame) => (g.homeId === f || g.awayId === f ? -1000 : 0) + (st.netRank[g.homeId] ?? 400) + (st.netRank[g.awayId] ?? 400);
    // Finals first once there are some, so the strip reads as results.
    const done = all.filter((g) => g.result);
    return (done.length >= 4 ? done : all).sort((a, b) => rank(a) - rank(b)).slice(0, 12);
  }
  return [];
}
