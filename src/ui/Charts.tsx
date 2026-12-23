import type { ReactNode } from 'react';
import type { GameResult, PlayEvent, TeamBox } from '../sim/types';
import { ZONES, ZONE_NORM, isThree, shotsOf, type Shot } from '../sim/shots';
import { gameLineups, gamePlayerRates, gameRates, type LineupRow, type TeamRates } from '../season/analytics';
import { useMemo, useState } from 'react';
import { useGame } from './store';

/* Shot charts, lineups and advanced numbers (5.11, 15.06). Everything here is public record. */

export const pct1 = (x: number) => (Number.isFinite(x) ? (x * 100).toFixed(1) : '-');
export const signed = (x: number, d = 0) => `${x > 0 ? '+' : ''}${x.toFixed(d)}`;
export const minutes = (secs: number) => Math.round(secs / 60);

const X = (across: number) => 250 + across * 10;
const Y = (out: number) => 52 + out * 10;

function HalfCourt({ label, children }: { label: string; children: ReactNode }) {
  return (
    <svg className="shot-chart" viewBox="0 0 500 350" role="img" aria-label={label}>
      <g className="sc-lines">
        <rect x="1" y="1" width="498" height="348" />
        <rect x="190" y="1" width="120" height="189" />
        <circle cx="250" cy="190" r="60" />
        <path d="M 34 1 L 34 98 A 221.5 221.5 0 0 0 466 98 L 466 1" />
        <line x1="220" x2="280" y1="40" y2="40" />
        <circle cx="250" cy="52" r="8" />
      </g>
      {children}
    </svg>
  );
}

/** One mark per shot: filled for a make, an open cross for a miss. */
export function ShotDots({ shots, name }: { shots: Shot[]; name: (id: string) => string }) {
  const made = shots.filter((s) => s.made).length;
  return (
    <figure className="shot-figure">
      <HalfCourt label={`Shot chart: ${made} makes on ${shots.length} shots`}>
        {[...shots].sort((a, b) => Number(a.made) - Number(b.made)).map((s, i) => (
          <g key={i} className={s.made ? 'sc-made' : 'sc-miss'} transform={`translate(${X(s.across)} ${Y(s.out)})`}>
            <title>{`${name(s.who)}: ${s.made ? 'made' : 'missed'}, ${ZONES[s.zone].toLowerCase()}, ${s.period > 2 ? 'overtime' : s.period === 1 ? 'first half' : 'second half'}`}</title>
            <circle r="13" className="sc-hit" />
            {s.made ? <circle r="6" /> : <path d="M -5 -5 L 5 5 M -5 5 L 5 -5" />}
          </g>
        ))}
      </HalfCourt>
      <figcaption className="sc-key"><span><i className="k-made" /> Made</span><span><i className="k-miss">×</i> Missed</span><span className="muted">{made} of {shots.length}</span></figcaption>
    </figure>
  );
}

const CENTER: [number, number][] = [[2, 0], [9, 0], [10, -13], [16, 0], [10, 13], [2, -21.6], [19, -18.5], [25.5, 0], [19, 18.5], [2, 21.6]];

/** Makes and attempts by zone. Size is how often, color is how it compares with a typical team. */
export function ShotZones({ zones, title }: { zones: number[]; title: string }) {
  const total = zones.reduce((a, x, i) => a + (i % 2 ? x : 0), 0);
  if (!total) return <p className="muted">No shots charted yet.</p>;
  const cls = (i: number, m: number, a: number) => (a < 5 ? 'even' : m / a > ZONE_NORM[i] + 0.035 ? 'hot' : m / a < ZONE_NORM[i] - 0.035 ? 'cold' : 'even');
  const word = { hot: 'better than most', cold: 'worse than most', even: 'about typical' } as const;
  return (
    <figure className="shot-figure">
      <HalfCourt label={title}>
        {ZONES.map((z, i) => {
          const [m, a] = [zones[i * 2], zones[i * 2 + 1]];
          if (!a) return null;
          const c = cls(i, m, a);
          const [out, across] = CENTER[i];
          return (
            <g key={z} className={`sc-zone ${c}`} transform={`translate(${X(across)} ${Y(out)})`}>
              <title>{`${z}: ${m} of ${a}, ${pct1(m / a)}%, ${word[c]}. ${pct1(a / total)}% of the shots.`}</title>
              <circle r={Math.max(17, 9 + Math.sqrt(a / total) * 40)} />
              <text y="-1">{Math.round((m / a) * 100)}%</text>
              <text y="13" className="sc-count">{m}-{a}</text>
            </g>
          );
        })}
      </HalfCourt>
      <figcaption className="sc-key"><span><i className="k-hot" /> Better than most</span><span><i className="k-even" /> About typical</span><span><i className="k-cold" /> Worse than most</span><span className="muted">Bigger means more shots.</span></figcaption>
    </figure>
  );
}

/** The same numbers as a table: where the shots come from and what they are worth. */
export function ZoneTable({ zones }: { zones: number[] }) {
  const total = zones.reduce((a, x, i) => a + (i % 2 ? x : 0), 0);
  return (
    <table className="table compact numeric">
      <thead><tr><th>Spot</th><th>FG</th><th>%</th><th>Points a shot</th><th>Share</th></tr></thead>
      <tbody>{ZONES.map((z, i) => {
        const [m, a] = [zones[i * 2], zones[i * 2 + 1]];
        return a ? <tr key={z}><td>{z}</td><td>{m}-{a}</td><td>{pct1(m / a)}</td><td>{((m * (isThree(i) ? 3 : 2)) / a).toFixed(2)}</td><td>{Math.round((a / total) * 100)}%</td></tr> : null;
      })}</tbody>
    </table>
  );
}

const lastName = (s: string) => s.split(' ').slice(1).join(' ') || s;
export function LineupTable({ rows, name, limit = 10 }: { rows: LineupRow[]; name: (id: string) => string; limit?: number }) {
  if (!rows.length) return <p className="muted">No lineups to show yet.</p>;
  return (
    <div className="scroll"><table className="table compact numeric">
      <thead><tr><th>Five on the floor</th><th>Min</th><th>For</th><th>Against</th><th>+/-</th><th>Off. rating</th><th>Def. rating</th></tr></thead>
      <tbody>{rows.slice(0, limit).map((l) => (
        <tr key={l.ids.join()}><td className="five">{l.ids.map((id) => lastName(name(id))).join(', ')}</td><td>{minutes(l.sec)}</td><td>{l.pf}</td><td>{l.pa}</td><td>{signed(l.pf - l.pa)}</td><td>{l.poss ? l.off.toFixed(0) : '-'}</td><td>{l.dposs ? l.def.toFixed(0) : '-'}</td></tr>
      ))}</tbody>
    </table></div>
  );
}

export const FACTORS: [string, (r: TeamRates) => string][] = [
  ['Offensive rating', (r) => r.off.toFixed(1)], ['Defensive rating', (r) => r.def.toFixed(1)], ['Pace', (r) => r.pace.toFixed(1)],
  ['Effective FG%', (r) => pct1(r.efg)], ['Turnover rate', (r) => pct1(r.tov)], ['Offensive rebound rate', (r) => pct1(r.orb)], ['Free throws per shot', (r) => r.ftr.toFixed(2)],
  ['Three-point share', (r) => pct1(r.threeRate)], ['Assisted baskets', (r) => pct1(r.astRate)],
];

/** Everything past the box score for one game: shot chart, advanced lines and the fives that played. */
export function GameNumbers({ g }: { g: GameResult }) {
  const { world } = useGame();
  const w = world!;
  const [side, setSide] = useState<'away' | 'home'>('away');
  const [who, setWho] = useState('');
  const [tab, setTab] = useState<'shots' | 'advanced' | 'lineups'>('shots');
  const shots = useMemo(() => shotsOf(g.plays, g.homeId, g.awayId), [g]);
  const box: TeamBox = g[side];
  const foe: TeamBox = g[side === 'home' ? 'away' : 'home'];
  const names = new Map([...g.home.players, ...g.away.players].map((l) => [l.playerId, l.name]));
  const name = (id: string) => names.get(id) ?? 'Unknown';
  const mine = shots.filter((s) => s.teamId === box.teamId && (!who || s.who === who));
  const [ra, rh] = [gameRates(g.away, g.home), gameRates(g.home, g.away)];
  const lines = box.players.filter((l) => l.seconds > 0).sort((a, b) => b.seconds - a.seconds);
  return (
    <section>
      <h2>Beyond the box score</h2>
      <div className="level-tabs" role="tablist">
        {([['shots', 'Shot chart'], ['advanced', 'Advanced'], ['lineups', 'Lineups']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'level-tab on' : 'level-tab'} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div className="row">
        {(['away', 'home'] as const).map((k) => <button key={k} className={side === k ? 'seg on' : 'seg'} aria-pressed={side === k} onClick={() => { setSide(k); setWho(''); }}>{w.schools[k === 'home' ? g.homeId : g.awayId].short}</button>)}
        {tab === 'shots' && <label className="inline">Player <select value={who} onChange={(e) => setWho(e.target.value)}><option value="">Everyone</option>{lines.filter((l) => l.fga > 0).map((l) => <option key={l.playerId} value={l.playerId}>{l.name}</option>)}</select></label>}
      </div>
      {tab === 'shots' && (shots.length ? <ShotDots shots={mine} name={name} /> : <p className="muted">No play-by-play was kept for this one, so there is no shot chart.</p>)}
      {tab === 'lineups' && (box.lineups ? <LineupTable rows={gameLineups(box)} name={name} /> : <p className="muted">Lineups are kept only for games with play-by-play.</p>)}
      {tab === 'advanced' && (
        <>
          <table className="table numeric compare"><thead><tr><th></th><th>{w.schools[g.awayId].short}</th><th>{w.schools[g.homeId].short}</th></tr></thead><tbody>{FACTORS.map(([k, f]) => <tr key={k}><td>{k}</td><td>{f(ra)}</td><td>{f(rh)}</td></tr>)}</tbody></table>
          <div className="scroll"><table className="table compact numeric">
            <thead><tr><th>Player</th><th>Min</th><th>eFG%</th><th>TS%</th><th>Usage</th><th>AST%</th><th>TO%</th><th>OR%</th><th>DR%</th><th>Game score</th><th>+/-</th></tr></thead>
            <tbody>{lines.map((l) => { const r = gamePlayerRates(l, box, foe); return <tr key={l.playerId}><td>{l.name}</td><td>{Math.round(r.min)}</td><td>{l.fga ? pct1(r.efg) : '-'}</td><td>{l.fga + l.fta ? pct1(r.ts) : '-'}</td><td>{pct1(r.usage)}</td><td>{pct1(r.ast)}</td><td>{pct1(r.tov)}</td><td>{pct1(r.orb)}</td><td>{pct1(r.drb)}</td><td>{r.gameScore.toFixed(1)}</td><td>{signed(l.plusMinus)}</td></tr>; })}</tbody>
          </table></div>
        </>
      )}
    </section>
  );
}

/** The shot chart on the bench (5.11). */
export function LiveShots({ plays, home, away, start, names }: { plays: PlayEvent[]; home: { id: string; short: string }; away: { id: string; short: string }; start: 'home' | 'away'; names: (id: string) => string }) {
  const [side, setSide] = useState(start);
  const shots = useMemo(() => shotsOf(plays, home.id, away.id), [plays, plays.length, home.id, away.id]);
  const id = side === 'home' ? home.id : away.id;
  return (
    <>
      <div className="row">{(['away', 'home'] as const).map((k) => <button key={k} className={side === k ? 'seg on' : 'seg'} aria-pressed={side === k} onClick={() => setSide(k)}>{(k === 'home' ? home : away).short}</button>)}</div>
      <ShotDots shots={shots.filter((s) => s.teamId === id)} name={names} />
    </>
  );
}
