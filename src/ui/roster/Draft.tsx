import { useMemo, useState } from 'react';
import type { ProCareer } from '../../core/types';
import { heightString } from '../../core/describe';
import { longDate, seasonCalendar } from '../../season/calendar';
import { draftBoard } from '../../roster/draft';
import { TeamLink } from '../bits';
import { useGame } from '../store';
import { PlayerLink, useProgram } from './shared';

const STATUS: Record<ProCareer['status'], string> = { nba: 'NBA', 'g-league': 'G League', overseas: 'Playing overseas', retired: 'Done playing' };

export function DraftPage() {
  const { w, t } = useProgram();
  const { tick, go } = useGame();
  const [tab, setTab] = useState<'mock' | 'results' | 'pros'>('mock');
  const years = Object.keys(w.roster?.drafts ?? {}).map(Number).sort((a, b) => b - a);
  const [year, setYear] = useState<number | null>(null);
  const cal = seasonCalendar(w.season);
  const board = useMemo(() => { void tick; return draftBoard(w).slice(0, 60); }, [w, tick]);
  const y = year ?? years[0];
  const picks = w.roster?.drafts[y] ?? [];
  const pros = Object.values(w.roster?.pros ?? {});
  const yours = pros.filter((c) => c.yours || c.collegeId === t?.id).sort((a, b) => b.left - a.left);
  const stars = pros.filter((c) => c.status === 'nba' && c.seasons.length).sort((a, b) => b.seasons[b.seasons.length - 1].ppg - a.seasons[a.seasons.length - 1].ppg).slice(0, 20);
  return (
    <div className="page">
      <h1 className="page-title">NBA Draft</h1>
      <p className="lede">The {w.season + 1} draft is {longDate(cal.draft)}. Players testing the waters have until {longDate(cal.draftWithdrawal)} to come back to school.</p>
      <div className="level-tabs" role="tablist">
        {([['mock', 'Mock draft'], ['results', 'Results'], ['pros', 'Former players']] as const).map(([id, label]) => <button key={id} role="tab" aria-selected={tab === id} className={tab === id ? 'level-tab on' : 'level-tab'} onClick={() => setTab(id)}>{label}</button>)}
      </div>
      {tab === 'mock' && (
        <table className="table compact"><thead><tr><th>Spot</th><th>Player</th><th>Pos</th><th>Ht</th><th>Yr</th><th>School</th><th>Decision</th></tr></thead>
          <tbody>{board.map(({ p }, i) => <tr key={p.id} className={p.teamId === t?.id ? 'current' : i === 29 ? 'depth-break' : ''}><td>{i + 1}</td><td><PlayerLink p={p} face /></td><td>{p.position}</td><td className="nowrap">{heightString(p.heightIn)}</td><td>{p.classYear}</td><td><TeamLink id={p.teamId!} /></td><td className="small">{p.draft?.staying ? 'Staying in' : p.draft?.declared ? 'Testing the waters' : ''}</td></tr>)}</tbody></table>
      )}
      {tab === 'results' && (years.length ? (
        <>
          <div className="segmented">{years.map((x) => <button key={x} className={x === y ? 'on' : ''} onClick={() => setYear(x)}>{x}</button>)}</div>
          <table className="table compact"><thead><tr><th>Pick</th><th>Team</th><th>Player</th><th>Pos</th><th>From</th></tr></thead>
            <tbody>{picks.map((x) => <tr key={x.pick} className={x.college && x.college === t?.id ? 'current' : x.pick === 30 ? 'depth-break' : ''}><td>{x.pick}</td><td>{x.nbaTeam}</td><td>{w.roster?.pros[x.playerId] ? <button className="link-plain" onClick={() => go({ page: 'player', id: x.playerId })}><strong>{x.name}</strong></button> : <strong>{x.name}</strong>}</td><td>{x.position}</td><td>{x.college ? <TeamLink id={x.college} /> : x.from}{x.classYear ? `, ${x.classYear}` : ''}</td></tr>)}</tbody></table>
        </>
      ) : <p className="muted">No drafts yet. The first one is in June.</p>)}
      {tab === 'pros' && (
        <>
          <h2>{t ? `From ${w.schools[t.id].short}` : 'Your former players'}</h2>
          {yours.length ? <ProTable list={yours} /> : <p className="muted">Nobody has left for the pros yet.</p>}
          {stars.length > 0 && <><h2>Leading scorers from recent drafts</h2><ProTable list={stars} /></>}
        </>
      )}
    </div>
  );
}

function ProTable({ list }: { list: ProCareer[] }) {
  const go = useGame((s) => s.go);
  return (
    <table className="table compact"><thead><tr><th>Player</th><th>College</th><th>Left</th><th>Now</th><th>Last season</th></tr></thead>
      <tbody>{list.map((c) => {
        const s = c.seasons[c.seasons.length - 1];
        return <tr key={c.id}><td><button className="link-plain" onClick={() => go({ page: 'player', id: c.id })}><strong>{c.name}</strong></button>, {c.position}</td><td>{c.collegeId ? <TeamLink id={c.collegeId} /> : ''}</td><td>{c.left}{c.pick ? `, No. ${c.pick} pick` : ''}</td><td>{STATUS[c.status]}</td><td>{s ? `${s.team}: ${s.ppg} points, ${s.rpg} rebounds, ${s.apg} assists${s.note ? ` (${s.note})` : ''}` : 'Rookie season ahead'}</td></tr>;
      })}</tbody></table>
  );
}

/** The page for someone who has left college (9.22, 9.23). */
export function FormerPlayer({ id }: { id: string }) {
  const { w } = useProgram();
  const c = w.roster?.pros[id];
  if (!c) return <div className="page"><h1 className="page-title">He is out of the game</h1><p className="lede">He has left college basketball, and nobody is keeping stats on him anymore.</p></div>;
  return (
    <div className="page narrow">
      <h1 className="page-title">{c.name}</h1>
      <p className="lede">{c.position}, {STATUS[c.status]}. {c.collegeId && <>Played at <TeamLink id={c.collegeId} /> and left in {c.left}. </>}{c.pick ? `The No. ${c.pick} pick in the ${c.left} NBA Draft.` : 'Undrafted.'}{c.yours ? ' You coached him.' : ''}</p>
      {c.seasons.length ? <table className="table compact"><thead><tr><th>Season</th><th>League</th><th>Team</th><th>Games</th><th>Points</th><th>Rebounds</th><th>Assists</th><th></th></tr></thead>
        <tbody>{c.seasons.map((s) => <tr key={s.year}><td>{s.year}-{String((s.year + 1) % 100).padStart(2, '0')}</td><td>{s.league}</td><td>{s.team}</td><td>{s.gp}</td><td>{s.ppg}</td><td>{s.rpg}</td><td>{s.apg}</td><td>{s.note}</td></tr>)}</tbody></table> : <p className="muted">He has not played a pro season yet.</p>}
    </div>
  );
}
