import { useMemo, useState } from 'react';
import { simulateGame } from '../../sim/engine';
import type { GameResult, PlayerLine, TeamBox } from '../../sim/types';
import { simOptionsFor } from '../../core/options';
import { SchoolPicker } from '../SchoolPicker';
import { RowFace, TeamBadge, readableOn } from '../bits';
import { useGame } from '../store';
import { GameNumbers } from '../Charts';

/**
 * Play any matchup (mechanics 4.18, 5.15 preview): pick two programs, sim the game, read the box
 * score and play-by-play. Live coaching comes in Phase 4; this is the engine on its own.
 */
export function GamePage({ homeId }: { homeId?: string }) {
  const { world, lastGame, setLastGame, go, startLive } = useGame();
  const w = world!;
  const [home, setHome] = useState<string | null>(homeId ?? lastGame?.homeId ?? null);
  const [away, setAway] = useState<string | null>(lastGame && !homeId ? lastGame.awayId : null);
  const [neutral, setNeutral] = useState(lastGame?.neutral ?? false);
  const [count, setCount] = useState(1);
  const game = lastGame && lastGame.homeId === home && lastGame.awayId === away ? lastGame : null;

  const play = () => {
    if (!home || !away) return;
    const seed = `${w.seed}:${home}:${away}:${Date.now()}`;
    setCount((c) => c + 1);
    setLastGame(simulateGame(w, home, away, { seed, neutral, playByPlay: true, ...simOptionsFor(w) }));
  };

  return (
    <div className="page">
      <h1 className="page-title">Play a game</h1>
      <p className="lede">Pick any two programs, at any level. Sim it in a blink, coach one side live, or just watch. Exhibitions don't count in the standings.</p>
      <div className="matchup-form">
        <label>
          <span>Home</span>
          <SchoolPicker key={`h${home}`} label="Home team" placeholder="Search for a school" initial={home ? w.schools[home].short : ''} onPick={setHome} />
        </label>
        <span className="vs">vs</span>
        <label>
          <span>Visitor</span>
          <SchoolPicker key={`a${away}`} label="Visiting team" placeholder="Search for a school" initial={away ? w.schools[away].short : ''} onPick={setAway} />
        </label>
        <label className="check">
          <input type="checkbox" checked={neutral} onChange={(e) => setNeutral(e.target.checked)} />
          <span>Neutral court</span>
        </label>
        <button className="primary" disabled={!home || !away || home === away} onClick={play}>
          {game ? 'Sim it again' : 'Sim the game'}
        </button>
        <button className="ghost" disabled={!home || !away || home === away} onClick={() => startLive({ homeId: home!, awayId: away!, neutral, coach: 'home' })}>Coach the home team live</button>
        <button className="ghost" disabled={!home || !away || home === away} onClick={() => startLive({ homeId: home!, awayId: away!, neutral, coach: null })}>Watch it live</button>
      </div>
      {home && away && home === away && <p className="muted">Pick two different teams.</p>}
      {game && <GameView g={game} key={count} onTeam={(id) => go({ page: 'team', id })} />}
    </div>
  );
}

export function GameView({ g, onTeam }: { g: GameResult; onTeam: (id: string) => void }) {
  const { world } = useGame();
  const w = world!;
  const hs = w.schools[g.homeId];
  const as = w.schools[g.awayId];
  const [half, setHalf] = useState(0);
  const periods = g.home.periods.length;
  const status = g.overtimes ? `Final, ${g.overtimes > 1 ? `${g.overtimes} overtimes` : 'overtime'}` : 'Final';
  const plays = useMemo(() => g.plays.filter((p) => p.kind !== 'sub' || half !== 0).filter((p) => (half === 0 ? true : half === 3 ? p.period >= 3 : p.period === half)), [g, half]);

  return (
    <>
      <div className="scorebug" role="group" aria-label="Final score">
        {[{ s: as, b: g.away }, { s: hs, b: g.home }].map(({ s, b }) => {
          const won = g.winnerId === s.id;
          return (
            <button key={s.id} className={`bug-team${won ? ' won' : ''}`} style={{ background: s.colors.primary, color: readableOn(s.colors.primary, s.colors.secondary) }} onClick={() => onTeam(s.id)}>
              <TeamBadge school={s} size={44} />
              <span className="bug-name">{s.short}<small>{s.nickname}</small></span>
              <span className="bug-score">{b.score}</span>
            </button>
          );
        })}
        <div className="bug-status">{status}{g.neutral ? ', neutral court' : `, at ${hs.arena.name}`}</div>
      </div>

      <section className="two-col game-summary">
        <div>
          <h2>Line score</h2>
          <table className="table numeric">
            <thead><tr><th></th>{Array.from({ length: periods }, (_, i) => <th key={i}>{i === 0 ? '1st' : i === 1 ? '2nd' : `OT${periods > 3 ? i - 1 : ''}`}</th>)}<th>T</th></tr></thead>
            <tbody>
              {[{ s: as, b: g.away }, { s: hs, b: g.home }].map(({ s, b }) => (
                <tr key={s.id}><td>{s.short}</td>{b.periods.map((p, i) => <td key={i}>{p}</td>)}<td><strong>{b.score}</strong></td></tr>
              ))}
            </tbody>
          </table>
          <p className="muted small">Officials: crew chief {g.crewChief}.</p>
          {g.injuries.length > 0 && (
            <p className="prose small">
              {g.injuries.map((inj) => {
                const p = w.players[inj.playerId];
                return <span key={inj.playerId}>{p.firstName} {p.lastName} ({w.schools[inj.teamId].short}) left with a {inj.description}. </span>;
              })}
            </p>
          )}
        </div>
        <div>
          <h2>Team stats</h2>
          <TeamCompare a={g.away} b={g.home} an={as.short} bn={hs.short} />
        </div>
      </section>

      <BoxScore title={as.short} box={g.away} />
      <BoxScore title={hs.short} box={g.home} />

      <GameNumbers g={g} />

      <h2>Play-by-play</h2>
      <div className="level-tabs" role="tablist">
        {['All', '1st half', '2nd half', ...(periods > 2 ? ['Overtime'] : [])].map((l, i) => (
          <button key={l} role="tab" aria-selected={half === i} className={half === i ? 'level-tab on' : 'level-tab'} onClick={() => setHalf(i)}>{l}</button>
        ))}
      </div>
      <ol className="pbp">
        {plays.map((p, i) => {
          const s = p.teamId ? w.schools[p.teamId] : null;
          const scoring = p.kind === 'made' || p.kind === 'ft-made';
          return (
            <li key={i} className={`${scoring ? 'scoring' : ''} ${p.kind === 'period-end' || p.kind === 'game-end' ? 'marker' : ''}`}>
              <span className="pbp-clock">{p.period > 2 ? `OT${p.period > 3 ? p.period - 2 : ''} ` : ''}{clockText(p.clock)}</span>
              <span className="pbp-team" style={s ? { background: s.colors.primary } : undefined} aria-hidden="true" />
              <span className="pbp-text">{p.text}</span>
              <span className="pbp-score">{p.away}-{p.home}</span>
            </li>
          );
        })}
      </ol>
    </>
  );
}

function TeamCompare({ a, b, an, bn }: { a: TeamBox; b: TeamBox; an: string; bn: string }) {
  const tot = (x: TeamBox) => x.players.reduce(
    (t, l) => ({ fgm: t.fgm + l.fgm, fga: t.fga + l.fga, tpm: t.tpm + l.tpm, tpa: t.tpa + l.tpa, ftm: t.ftm + l.ftm, fta: t.fta + l.fta, reb: t.reb + l.oreb + l.dreb, oreb: t.oreb + l.oreb, ast: t.ast + l.ast, tov: t.tov + l.tov, stl: t.stl + l.stl, blk: t.blk + l.blk }),
    { fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, reb: 0, oreb: 0, ast: 0, tov: 0, stl: 0, blk: 0 },
  );
  const x = tot(a);
  const y = tot(b);
  const pct = (m: number, n: number) => (n ? `${((m / n) * 100).toFixed(1)}%` : '-');
  const rows: [string, string, string][] = [
    ['Field goals', `${x.fgm}-${x.fga} (${pct(x.fgm, x.fga)})`, `${y.fgm}-${y.fga} (${pct(y.fgm, y.fga)})`],
    ['Three-pointers', `${x.tpm}-${x.tpa} (${pct(x.tpm, x.tpa)})`, `${y.tpm}-${y.tpa} (${pct(y.tpm, y.tpa)})`],
    ['Free throws', `${x.ftm}-${x.fta} (${pct(x.ftm, x.fta)})`, `${y.ftm}-${y.fta} (${pct(y.ftm, y.fta)})`],
    ['Rebounds (offensive)', `${x.reb} (${x.oreb})`, `${y.reb} (${y.oreb})`],
    ['Assists', String(x.ast), String(y.ast)],
    ['Turnovers', String(x.tov), String(y.tov)],
    ['Steals', String(x.stl), String(y.stl)],
    ['Blocks', String(x.blk), String(y.blk)],
    ['Largest lead', String(a.bigLead), String(b.bigLead)],
    ['Possessions', String(a.possessions), String(b.possessions)],
  ];
  return (
    <table className="table numeric compare">
      <thead><tr><th></th><th>{an}</th><th>{bn}</th></tr></thead>
      <tbody>{rows.map(([k, l, r]) => <tr key={k}><td>{k}</td><td>{l}</td><td>{r}</td></tr>)}</tbody>
    </table>
  );
}

function BoxScore({ title, box }: { title: string; box: TeamBox }) {
  const { go, world } = useGame();
  const lines = [...box.players].filter((l) => l.seconds > 0).sort((p, q) => Number(q.starter) - Number(p.starter) || q.seconds - p.seconds);
  const dnp = box.players.filter((l) => l.seconds === 0);
  const sum = (f: (l: PlayerLine) => number) => box.players.reduce((s, l) => s + f(l), 0);
  return (
    <>
      <h2>{title}</h2>
      <div className="scroll">
        <table className="table numeric box">
          <thead>
            <tr><th>Player</th><th>Min</th><th>Pts</th><th>FG</th><th>3PT</th><th>FT</th><th>Reb</th><th>Ast</th><th>Stl</th><th>Blk</th><th>TO</th><th>PF</th><th>+/-</th></tr>
          </thead>
          <tbody>
            {lines.map((l, i) => (
              <tr key={l.playerId} className={`clickable${i === 4 ? ' bench-break' : ''}`} onClick={() => go({ page: 'player', id: l.playerId })}>
                <td><span className="with-face"><RowFace p={world?.players[l.playerId]} size={26} /><strong>{l.name}</strong></span> <span className="muted">{l.position}</span>{l.fouledOut && <span className="tag">fouled out</span>}{l.injured && <span className="tag">injured</span>}</td>
                <td>{Math.round(l.seconds / 60)}</td>
                <td><strong>{l.pts}</strong></td>
                <td>{l.fgm}-{l.fga}</td>
                <td>{l.tpm}-{l.tpa}</td>
                <td>{l.ftm}-{l.fta}</td>
                <td>{l.oreb + l.dreb}</td>
                <td>{l.ast}</td>
                <td>{l.stl}</td>
                <td>{l.blk}</td>
                <td>{l.tov}</td>
                <td>{l.pf}</td>
                <td>{l.plusMinus > 0 ? `+${l.plusMinus}` : l.plusMinus}</td>
              </tr>
            ))}
            <tr className="totals">
              <td>Totals</td><td></td><td>{box.score}</td>
              <td>{sum((l) => l.fgm)}-{sum((l) => l.fga)}</td><td>{sum((l) => l.tpm)}-{sum((l) => l.tpa)}</td><td>{sum((l) => l.ftm)}-{sum((l) => l.fta)}</td>
              <td>{sum((l) => l.oreb + l.dreb)}</td><td>{sum((l) => l.ast)}</td><td>{sum((l) => l.stl)}</td><td>{sum((l) => l.blk)}</td><td>{sum((l) => l.tov)}</td><td>{sum((l) => l.pf)}</td><td></td>
            </tr>
          </tbody>
        </table>
      </div>
      {dnp.length > 0 && <p className="muted small">Did not play: {dnp.map((l) => l.name).join(', ')}.</p>}
    </>
  );
}

function clockText(secs: number): string {
  const m = Math.floor(secs / 60);
  const s = Math.floor(secs % 60);
  return `${m}:${String(s).padStart(2, '0')}`;
}
