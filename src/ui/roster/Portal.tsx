import { useMemo, useState } from 'react';
import { heightString } from '../../core/describe';
import { dayKey, longDate, seasonCalendar, shortDate } from '../../season/calendar';
import { agentOf, marketValue } from '../../roster/market';
import { portalLedger } from '../../roster/portal';
import { classRankings, rumor } from '../../roster/recruiting';
import { retentionOpen } from '../../roster/rules';
import { lastGameDay } from '../../roster/tick';
import { Stars, TeamLink } from '../bits';
import { useGame } from '../store';
import { PlayerLink, useProgram } from './shared';

export function PortalPage() {
  const { w, t } = useProgram();
  const { tick, go } = useGame();
  const [pos, setPos] = useState('');
  const [show, setShow] = useState<'open' | 'all' | 'mine'>('open');
  const cal = seasonCalendar(w.season);
  const day = dayKey(w.date);
  const roster = w.roster;
  const moves = useMemo(() => {
    void tick;
    return [...(roster?.portal.moves ?? [])].filter((x) => (!pos || x.position === pos) && (show === 'mine' ? x.from === t?.id || x.to === t?.id : show === 'all' || !x.to)).sort((a, b) => b.value - a.value).slice(0, 120);
  }, [roster, pos, show, t, tick]);
  const led = useMemo(() => { void tick; return portalLedger(w); }, [w, tick]);
  const hauls = useMemo(() => { void tick; return classRankings(w, 'portal').slice(0, 10); }, [w, tick]);
  const retention = t && retentionOpen(day, w.season, lastGameDay(w, t.id)) && day < cal.portalOpens;
  const status = roster?.portal.open ? `The window is open through ${longDate(cal.portalCloses)}.` : day < cal.portalOpens ? `The window opens ${longDate(cal.portalOpens)} and lasts 15 days.` : `The window closed ${longDate(cal.portalCloses)}. Players already in can still choose a school.`;
  return (
    <div className="page">
      <h1 className="page-title">Transfer portal</h1>
      <p className="lede">{status}</p>
      {retention && <p className="ctl-msg">Your season is over and the portal is not open yet. This is the time to sit down with your own players. <button className="link" onClick={() => go({ page: 'myteam', tab: 'money' })}>Go to contracts</button></p>}
      <div className="filters">
        <div className="segmented">
          <button className={show === 'open' ? 'on' : ''} onClick={() => setShow('open')}>Best available</button>
          <button className={show === 'all' ? 'on' : ''} onClick={() => setShow('all')}>Every move</button>
          {t && <button className={show === 'mine' ? 'on' : ''} onClick={() => setShow('mine')}>Your program</button>}
        </div>
        <label className="inline">Position<select value={pos} onChange={(e) => setPos(e.target.value)}><option value="">any</option>{['PG', 'SG', 'SF', 'PF', 'C'].map((x) => <option key={x}>{x}</option>)}</select></label>
      </div>
      <section className="office-grid">
        <div>
          <table className="table compact">
            <thead><tr><th>Player</th><th>Pos</th><th>Ht</th><th>Out of high school</th><th>Leaving</th><th>Going to</th><th>Rumored price</th></tr></thead>
            <tbody>
              {moves.map((x) => {
                const p = w.players[x.id];
                const agent = p ? agentOf(w, p) : null;
                return (
                  <tr key={x.id}>
                    <td>{p ? <PlayerLink p={p} face /> : x.name}{agent && p?.recruit ? <><br /><span className="muted small">Agent: {agent.name}</span></> : null}</td>
                    <td>{x.position}</td><td className="nowrap">{p ? heightString(p.heightIn) : ''}</td><td><Stars n={x.stars} /></td>
                    <td><TeamLink id={x.from} /></td>
                    <td>{x.to ? <TeamLink id={x.to} /> : p?.recruit?.withdrew ? 'Withdrew, staying' : <span className="muted">Undecided</span>}</td>
                    <td>{x.value >= 10_000 ? rumor(p ? marketValue(w, p) : x.value, `mv:${x.id}`) : 'Little or none'}</td>
                  </tr>
                );
              })}
              {!moves.length && <tr><td colSpan={7} className="muted">{day < cal.portalOpens ? 'Nobody can enter until the window opens.' : 'Nobody here.'}</td></tr>}
            </tbody>
          </table>
        </div>
        <aside>
          <h2>Best portal classes</h2>
          <ol className="mini-poll">{hauls.map((h) => <li key={h.teamId}><TeamLink id={h.teamId} /> <span className="muted small">{h.players.length} added</span></li>)}</ol>
          {!hauls.length && <p className="muted">No additions yet.</p>}
          <h2>Winners and losers</h2>
          {led.length ? (
            <>
              <h3>Up</h3><ul className="plain">{led.slice(0, 6).map((x) => <li key={x.teamId}><TeamLink id={x.teamId} /> <span className="muted small">{x.in} in, {x.out} out</span></li>)}</ul>
              <h3>Down</h3><ul className="plain">{led.slice(-6).reverse().map((x) => <li key={x.teamId}><TeamLink id={x.teamId} /> <span className="muted small">{x.in} in, {x.out} out</span></li>)}</ul>
            </>
          ) : <p className="muted">Check back when players start moving, around {shortDate(cal.portalOpens)}.</p>}
        </aside>
      </section>
    </div>
  );
}
