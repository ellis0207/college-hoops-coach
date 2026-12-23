import { useMemo, useState } from 'react';
import type { Player, World } from '../../core/types';
import { describeAbility, heightString } from '../../core/describe';
import { dayKey, longDate, seasonCalendar, shortDate } from '../../season/calendar';
import { hoursLeft, readOn, spotsLeft, staffSuggestions, standingWords, weeklyHours } from '../../roster/program';
import { REGIONS, classRankings, isInternational, nationalRanks, openMarket, serviceStars, services } from '../../roster/recruiting';
import { contactPeriod, periodRuns, periodText, ruleSetFor } from '../../roster/rules';
import { Stars, TeamLink } from '../bits';
import { useGame } from '../store';
import { NeedTeam, PlayerLink, useProgram } from './shared';

type Tab = 'board' | 'find' | 'classes' | 'calendar';
const TABS: { id: Tab; label: string }[] = [{ id: 'board', label: 'Your board' }, { id: 'find', label: 'Find players' }, { id: 'classes', label: 'Commitments and class rankings' }, { id: 'calendar', label: 'Calendar and staff' }];

const from = (p: Player) => (p.hometown.country === 'USA' ? `${p.hometown.city}, ${p.hometown.state}` : `${p.hometown.city}, ${p.hometown.country}`);
const kindText = (w: World, p: Player) => (p.status === 'hs' ? `Class of ${p.gradYear}` : p.recruit?.kind === 'juco' ? `JUCO, ${w.schools[p.teamId!]?.short ?? ''}` : `Portal, ${w.schools[p.teamId!]?.short ?? ''}`);

export function RecruitingPage({ tab: first }: { tab?: Tab }) {
  const { w, t } = useProgram();
  const mutate = useGame((s) => s.mutate);
  const [tab, setTab] = useState<Tab>(first ?? 'board');
  if (!t) return <NeedTeam title="Recruiting" />;
  const pr = t.program;
  const rules = ruleSetFor(w, t);
  const period = periodText(rules.contactCalendar ? contactPeriod(dayKey(w.date)) : 'recruiting');
  return (
    <div className="page">
      <h1 className="page-title">Recruiting</h1>
      <p className="lede">{rules.contactCalendar ? `${period.name}. ${period.text}` : 'No recruiting calendar at this level. You can contact players any time.'} {pr && `${Math.max(0, hoursLeft(w, t))} of ${weeklyHours(w, t)} staff hours left this week.`} {spotsText(spotsLeft(w, t))}</p>
      {pr && (
        <p className="delegate"><label className="ctl-check"><input type="checkbox" checked={pr.delegate.recruiting} onChange={(e) => mutate(() => { pr.delegate.recruiting = e.target.checked; })} /> Let the staff fill the class. They recruit on their own, and anything you do is on top of it. Turn this off and only players you offer can commit. Offers the staff already made still stand.</label></p>
      )}
      {!pr && <p className="ctl-msg">Your staff is getting settled. Move the clock a day to open the recruiting files, or start working on a player now.</p>}
      {pr?.sanction && <p className="ctl-msg bad">{pr.sanction.text} Runs through {longDate(pr.sanction.until)}.</p>}
      <div className="level-tabs" role="tablist">
        {TABS.map((x) => <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'level-tab on' : 'level-tab'} onClick={() => setTab(x.id)}>{x.label}</button>)}
      </div>
      {tab === 'board' && <Board />}
      {tab === 'find' && <Find />}
      {tab === 'classes' && <Classes />}
      {tab === 'calendar' && <CalendarTab />}
    </div>
  );
}

const spotsText = (n: number) => (n <= 0 ? 'No open roster spots for next season.' : `${n} open roster ${n === 1 ? 'spot' : 'spots'} for next season.`);

function Board() {
  const { w, t } = useProgram();
  const { tick, mutate } = useGame();
  const pr = t!.program;
  const rows = useMemo(() => {
    void tick;
    const m = openMarket(w, dayKey(w.date), 'board');
    return (pr?.board ?? []).map((b) => ({ b, p: w.players[b.id] })).filter((x) => x.p).map((x) => ({ ...x, standing: standingWords(w, t!, x.p, m) }))
      .sort((a, b) => a.b.priority - b.b.priority || b.p.stars - a.p.stars);
  }, [w, t, pr, tick]);
  const picks = useMemo(() => { void tick; return staffSuggestions(w, t!); }, [w, t, tick]);
  return (
    <>
      {rows.length ? (
        <table className="table">
          <thead><tr><th>Priority</th><th>Player</th><th>Pos</th><th>Rating</th><th>Where he is</th><th>Where you stand</th><th>Lead</th><th>Notes</th></tr></thead>
          <tbody>
            {rows.map(({ b, p, standing }) => (
              <tr key={p.id}>
                <td><select aria-label={`Priority for ${p.lastName}`} value={b.priority} onChange={(e) => mutate(() => { b.priority = Number(e.target.value) as 1 | 2 | 3; })}><option value={1}>Must have</option><option value={2}>Want him</option><option value={3}>Backup</option></select></td>
                <td><PlayerLink p={p} face /><br /><span className="muted small">{from(p)}</span></td>
                <td>{p.position}</td><td><Stars n={p.stars} /></td><td className="small">{kindText(w, p)}</td>
                <td>{standing}{p.recruit?.suitors[t!.id]?.offer === 'firm' && !p.recruit.to ? <span className="tag">offered</span> : null}</td>
                <td className="small">{b.staffId && w.coaches[b.staffId] ? w.coaches[b.staffId].lastName : 'You'}</td>
                <td className="small">{b.note}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : <p className="prose">Your board is empty. Add players from your staff&apos;s list below, or look for your own.</p>}
      <h2>Your staff likes</h2>
      <p className="muted">Players who fit your roster and might listen.</p>
      <PlayerTable w={w} list={picks} addable />
    </>
  );
}

function PlayerTable({ w, list, addable }: { w: World; list: Player[]; addable?: boolean }) {
  const { t } = useProgram();
  const mutate = useGame((s) => s.mutate);
  const on = new Set(t?.program?.board.map((b) => b.id));
  return (
    <table className="table compact">
      <thead><tr><th>Player</th><th>Pos</th><th>Ht</th><th>Rating</th><th>From</th><th>Where he is</th><th>Your read</th>{addable && <th></th>}</tr></thead>
      <tbody>
        {list.map((p) => (
          <tr key={p.id}>
            <td><PlayerLink p={p} face /></td><td>{p.position}</td><td className="nowrap">{heightString(p.heightIn)}</td><td><Stars n={p.stars} /></td><td>{from(p)}</td>
            <td className="small">{p.recruit?.to ? <>{p.recruit.signed ? 'Signed with' : 'Committed to'} <TeamLink id={p.recruit.to} /></> : kindText(w, p)}</td>
            <td className="small">{describeAbility(p, readOn(w, p))}</td>
            {addable && <td>{t?.program && !on.has(p.id) && !p.recruit?.to ? <button className="ghost tiny" onClick={() => mutate(() => { t.program!.board.push({ id: p.id, priority: 2, note: '' }); })}>Add</button> : on.has(p.id) ? <span className="muted small">On board</span> : null}</td>}
          </tr>
        ))}
        {!list.length && <tr><td colSpan={8} className="muted">Nobody matches.</td></tr>}
      </tbody>
    </table>
  );
}

function Find() {
  const { w } = useProgram();
  const tick = useGame((s) => s.tick);
  const [pool, setPool] = useState<string>(String(w.season + 1));
  const [pos, setPos] = useState('');
  const [region, setRegion] = useState('');
  const [stars, setStars] = useState('');
  const [open, setOpen] = useState(true);
  const list = useMemo(() => {
    void tick;
    const hs = /^\d+$/.test(pool);
    const ranks = hs ? nationalRanks(w, Number(pool)) : null;
    return Object.values(w.players).filter((p) => (hs ? p.status === 'hs' && p.gradYear === Number(pool) : p.recruit?.kind === 'juco')
      && (!pos || p.position === pos) && (!stars || p.stars === Number(stars)) && (!open || !p.recruit?.to)
      && (!region || (region === 'INTL' ? isInternational(p) : p.hometown.state === region)))
      .sort((a, b) => (ranks ? ranks.get(a.id)! - ranks.get(b.id)! : b.stars - a.stars || a.lastName.localeCompare(b.lastName))).slice(0, 150);
  }, [w, tick, pool, pos, region, stars, open]);
  const stateList = useMemo(() => [...new Set(Object.values(w.highSchools).map((h) => h.state).filter(Boolean))].sort(), [w]);
  return (
    <>
      <div className="filters">
        <div className="segmented">
          {[1, 2, 3].map((n) => <button key={n} className={pool === String(w.season + n) ? 'on' : ''} onClick={() => setPool(String(w.season + n))}>Class of {w.season + n}</button>)}
          <button className={pool === 'juco' ? 'on' : ''} onClick={() => setPool('juco')}>Junior college</button>
        </div>
        <label className="inline">Position<select value={pos} onChange={(e) => setPos(e.target.value)}><option value="">any</option>{['PG', 'SG', 'SF', 'PF', 'C'].map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="inline">Rating<select value={stars} onChange={(e) => setStars(e.target.value)}><option value="">any</option>{[5, 4, 3, 2, 1].map((x) => <option key={x} value={x}>{x} star</option>)}</select></label>
        <label className="inline">From<select value={region} onChange={(e) => setRegion(e.target.value)}><option value="">everywhere</option><option value="INTL">outside the US</option>{stateList.map((x) => <option key={x}>{x}</option>)}</select></label>
        <label className="ctl-check"><input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} /> Undecided only</label>
      </div>
      <p className="muted">Best composite rankings first. The services are often right and sometimes badly wrong. &quot;Your read&quot; is a guess until your staff studies him.</p>
      <PlayerTable w={w} list={list} addable />
      {list.length === 150 && <p className="muted">Showing the top 150.</p>}
    </>
  );
}

function Classes() {
  const { w, t } = useProgram();
  const tick = useGame((s) => s.tick);
  const [service, setService] = useState('');
  const { ranks, mine, late } = useMemo(() => {
    void tick;
    const ranks = classRankings(w, 'hs', service || undefined).filter((r) => w.teams[r.teamId].level === t!.level);
    const mine = Object.values(w.players).filter((p) => p.recruit?.to === t!.id);
    const late = Object.values(w.players).filter((p) => p.recruit?.committedOn && p.stars >= 4 && p.status === 'hs').sort((a, b) => b.recruit!.committedOn!.localeCompare(a.recruit!.committedOn!)).slice(0, 12);
    return { ranks, mine, late };
  }, [w, t, tick, service]);
  const place = ranks.findIndex((r) => r.teamId === t!.id);
  const show = ranks.slice(0, 25);
  if (place >= 25) show.push(ranks[place]);
  return (
    <>
      <h2>Coming to {w.schools[t!.id].short}</h2>
      {mine.length ? (
        <table className="table compact"><thead><tr><th>Player</th><th>Pos</th><th>Rating</th><th>From</th><th>Status</th></tr></thead>
          <tbody>{mine.map((p) => <tr key={p.id}><td><PlayerLink p={p} face /></td><td>{p.position}</td><td><Stars n={p.stars} /></td><td>{kindText(w, p)}</td><td>{p.recruit!.signed ? 'Signed' : `Committed ${shortDate(p.recruit!.committedOn!)}, not signed`}{p.nextContract?.rejected ? <span className="error"> Deal rejected</span> : ''}</td></tr>)}</tbody></table>
      ) : <p className="muted">Nobody has committed yet.</p>}
      <section className="two-col">
        <div>
          <h2>High school class rankings</h2>
          <label className="inline">According to<select value={service} onChange={(e) => setService(e.target.value)}><option value="">the composite</option>{services(w).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <table className="table compact"><thead><tr><th>Rank</th><th>School</th><th>Commits</th><th>Best player</th></tr></thead>
            <tbody>{show.map((r) => <tr key={r.teamId} className={r.teamId === t!.id ? 'current' : ''}><td>{ranks.indexOf(r) + 1}</td><td><TeamLink id={r.teamId} /></td><td>{r.players.length}</td><td><PlayerLink p={r.players[0]} /> <Stars n={service ? serviceStars(w, r.players[0], service) : r.players[0].stars} /></td></tr>)}
              {!show.length && <tr><td colSpan={4} className="muted">No commitments yet.</td></tr>}</tbody></table>
        </div>
        <div>
          <h2>Latest big commitments</h2>
          <ul className="plain">{late.map((p) => <li key={p.id}><span className="muted small">{shortDate(p.recruit!.committedOn!)}</span> <PlayerLink p={p} /> ({p.position}, <Stars n={p.stars} />) to {p.recruit!.to ? <TeamLink id={p.recruit!.to} /> : 'undecided'}</li>)}{!late.length && <li className="muted">None yet.</li>}</ul>
        </div>
      </section>
    </>
  );
}

function CalendarTab() {
  const { w, t } = useProgram();
  const mutate = useGame((s) => s.mutate);
  const day = dayKey(w.date);
  const cal = seasonCalendar(w.season);
  const rules = ruleSetFor(w, t!);
  const pr = t!.program;
  const staff = t!.staffIds.map((id) => w.coaches[id]).filter((c) => c && (c.role === 'ASSOC' || c.role === 'AC'));
  const pipes = Object.entries(pr?.pipelines ?? {}).filter(([, v]) => v >= 12).sort((a, b) => b[1] - a[1]).slice(0, 12);
  const pipeName = (k: string) => w.highSchools[k]?.name ?? w.aau[k]?.name ?? k;
  const visits = (pr?.visits ?? []).filter((v) => !v.done && w.players[v.id]);
  const signing: [string, string][] = [['Early signing period', cal.earlySigning], ['Spring signing period', cal.springSigning], ['Transfer portal opens', cal.portalOpens], ['Transfer portal closes', cal.portalCloses]];
  return (
    <section className="two-col">
      <div>
        <h2>Coming up</h2>
        <ul className="plain">
          {signing.filter(([, d]) => d >= day).map(([n, d]) => <li key={n}><strong>{n}</strong>: {longDate(d)}</li>)}
          {visits.map((v) => <li key={v.id}><strong>Visit</strong>: <PlayerLink p={w.players[v.id]} />, {longDate(v.day)}</li>)}
        </ul>
        {rules.contactCalendar && (
          <>
            <h2>Contact calendar</h2>
            <table className="table compact"><thead><tr><th>Dates</th><th>Period</th><th>What it means</th></tr></thead>
              <tbody>{periodRuns(day, 300).slice(0, 14).map((r) => <tr key={r.from}><td>{shortDate(r.from)}{r.to !== r.from ? ` to ${shortDate(r.to)}` : ''}</td><td>{periodText(r.period).name}</td><td className="small muted">{periodText(r.period).text}</td></tr>)}</tbody></table>
          </>
        )}
        <h2>The rules here</h2>
        <p className="prose">{rules.name}. {rules.summary} Your roster limit is {t!.rosterLimit}.</p>
      </div>
      <div>
        <h2>Assistants</h2>
        <p className="muted">Give each one a home region. They do better with players from there. Assign them to a player on his page.</p>
        {pr ? <ul className="plain">{staff.map((c) => (
          <li key={c.id} className="row"><strong>{c.firstName} {c.lastName}</strong><select aria-label={`Region for ${c.lastName}`} value={pr.regions[c.id] ?? ''} onChange={(e) => mutate(() => { pr.regions[c.id] = e.target.value; })}>{REGIONS.map((r) => <option key={r}>{r}</option>)}</select><span className="muted small">{pr.board.filter((b) => b.staffId === c.id).length} players</span></li>
        ))}{!staff.length && <li className="muted">You have no assistant coaches on the road.</li>}</ul> : null}
        <h2>Your ties</h2>
        <p className="muted">Where doors open for you. Every visit and phone call adds a little.</p>
        <ul className="plain">{pipes.map(([k, v]) => <li key={k}><strong>{pipeName(k)}</strong>: {v >= 60 ? 'they send you their best' : v >= 40 ? 'strong ties' : v >= 25 ? 'good relationships' : 'a start'}</li>)}</ul>
      </div>
    </section>
  );
}
