import { useState } from 'react';
import type { FacilityKey, HcContract, JobTalk, Level, UserCareer, World } from '../../core/types';
import { FACILITIES, priorityWords } from '../../career/dept';
import { difficultyWords } from '../../career/create';
import { OUT_WORK, acceptOffer, agentList, answerInterview, askExtension, chancesWords, counterOffer, decline, dropAgent, hireAgent, interviewQuestion, myAgent, reachOut, setOutWork } from '../../career/jobs';
import { coachRankings } from '../../career/legacy';
import { ageOf, jobValue, last, name, typicalSalary, userTeam } from '../../career/people';
import { shortDate } from '../../season/calendar';
import { Face } from '../Face';
import { TeamBadge, TeamLink } from '../bits';
import { Note, dollars } from '../roster/shared';
import { useGame } from '../store';

type Tab = 'talks' | 'market' | 'coaches';
const TABS: { id: Tab; label: string }[] = [{ id: 'talks', label: 'Your talks' }, { id: 'market', label: 'Openings and moves' }, { id: 'coaches', label: 'Coach rankings' }];
const LEVELS: { id: Level; label: string }[] = [{ id: 'D1', label: 'Division I' }, { id: 'D2', label: 'Division II' }, { id: 'D3', label: 'Division III' }, { id: 'NAIA', label: 'NAIA' }, { id: 'JUCO', label: 'Junior college' }];

export function JobsPage({ tab: first }: { tab?: Tab }) {
  const { world, go } = useGame();
  useGame((s) => s.tick);
  const w = world!;
  const u = w.career?.user;
  const [tab, setTab] = useState<Tab>(first ?? 'talks');
  if (!u) return <div className="page"><h1 className="page-title">Jobs</h1><button className="primary" onClick={() => go({ page: 'create' })}>Create your coach</button></div>;
  return (
    <div className="page">
      <h1 className="page-title">Jobs</h1>
      <div className="level-tabs" role="tablist">{TABS.map((x) => <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'level-tab on' : 'level-tab'} onClick={() => setTab(x.id)}>{x.label}</button>)}</div>
      {tab === 'talks' && <Talks w={w} u={u} />}
      {tab === 'market' && <Market w={w} u={u} />}
      {tab === 'coaches' && <Coaches w={w} />}
    </div>
  );
}

function Talks({ w, u }: { w: World; u: UserCareer }) {
  const { act } = useGame();
  const t = userTeam(w);
  const agent = myAgent(u);
  return (
    <>
      <Note k="job" />
      {u.jobs.map((j) => <Talk key={j.id} w={w} j={j} own={t?.id === j.teamId} />)}
      {!u.jobs.length && <p className="lede">{u.status === 'retired' ? 'You are retired.' : 'Nobody is talking to you right now. Most jobs open in March and April, when seasons end.'}</p>}
      {u.status === 'unemployed' && (
        <>
          <h2>In the meantime</h2>
          <p className="prose">Each spring without a job makes the next one harder to get. After three, the phone stops ringing.</p>
          <div className="choice-grid small-choices">{OUT_WORK.map((o) => <button key={o.id} className={u.out?.work === o.id ? 'choice on' : 'choice'} aria-pressed={u.out?.work === o.id} onClick={() => act('out', (x) => setOutWork(x, o.id))}><strong>{o.name}</strong><span>{o.blurb}</span>{o.pay > 0 && <span>{dollars(o.pay)} a year</span>}</button>)}</div>
          <Note k="out" />
        </>
      )}
      {t && u.contract && (
        <>
          <h2>Your deal at {w.schools[t.schoolId].short}</h2>
          <p className="prose">{u.contract.years} {u.contract.years === 1 ? 'season' : 'seasons'} left at {dollars(u.contract.salary)} a year. Another school would owe {dollars(u.contract.buyout)} to hire you away.{u.contract.years <= 2 ? ' Recruits are starting to ask how long you will be here.' : ''}</p>
          <button className="ghost" onClick={() => act('extend', askExtension)}>Ask for an extension</button>
          <Note k="extend" />
        </>
      )}
      {u.status !== 'retired' && (
        <>
          <h2>Your agent</h2>
          {agent ? <p className="prose">{agent.name} represents you for {Math.round(agent.cut * 100)}% of your salary. {agent.blurb} <button className="link" onClick={() => act('agent', dropAgent)}>Part ways</button></p> : <p className="prose">You are representing yourself. Division I schools rarely look at a coach with nobody making calls.</p>}
          <div className="action-grid">{agentList().filter((a) => a.id !== agent?.id).map((a) => <button key={a.id} className="action" onClick={() => act('agent', (x) => hireAgent(x, a.id))}><strong>{a.name}</strong><span className="small">{a.blurb}</span><span className="muted small">Takes {Math.round(a.cut * 100)}%</span></button>)}</div>
          <Note k="agent" />
        </>
      )}
    </>
  );
}

function Talk({ w, j, own }: { w: World; j: JobTalk; own: boolean }) {
  const { mutate, act } = useGame();
  const [reply, setReply] = useState<string | null>(null);
  const t = w.teams[j.teamId];
  const s = w.schools[t.schoolId];
  const ad = w.admins[t.adId];
  const q = j.stage === 'interview' ? interviewQuestion(j) : null;
  return (
    <article className="report job-talk" style={{ borderTopColor: s.colors.primary }}>
      <h2 className="team-cell"><TeamBadge school={s} size={44} /> {own ? `An extension at ${s.short}` : s.short}</h2>
      {!own && <p>{difficultyWords(w, t.id).text} {priorityWords(w, t)} <TeamLink id={t.id} /></p>}
      {reply && <p className="talk-reply">{reply}</p>}
      {q && (
        <>
          <div className="talk-head">{ad && <Face face={ad.face} size={72} />}<div><strong>{ad ? name(ad) : 'The athletic director'}</strong><p className="talk-line">{q.q}</p></div></div>
          <ul className="talk-options">{q.options.map((o, i) => <li key={i}><button className="talk" onClick={() => mutate((x) => setReply(answerInterview(x, j.id, i)))}><span>{o.label}</span><small className="muted">{o.tone}{o.promise ? '. This is a promise.' : ''}</small></button></li>)}</ul>
          <p className="muted small">They want to meet by {shortDate(j.until)}. <button className="link" onClick={() => act('job', (x) => decline(x, j.id))}>Withdraw</button></p>
        </>
      )}
      {j.stage === 'waiting' && <p className="muted">The interview is over. You should hear back around {shortDate(j.until)}.</p>}
      {j.stage === 'offer' && j.offer && <Offer key={JSON.stringify(j.offer)} w={w} j={j} offer={j.offer} own={own} adName={last(ad)} />}
    </article>
  );
}

function Offer({ w, j, offer, own, adName }: { w: World; j: JobTalk; offer: HcContract; own: boolean; adName: string }) {
  const { act, go } = useGame();
  const [k, setK] = useState<HcContract>({ ...offer });
  const t = w.teams[j.teamId];
  const u = w.career!.user!;
  const num = (v: string) => Math.max(0, Math.min(50_000_000, Math.round(Number(v.replace(/[^0-9]/g, '')) || 0)));
  const field = (label: string, key: 'salary' | 'buyout' | 'staffPool' | 'nil') => <label className="ctl-field">{label}<input inputMode="numeric" value={k[key].toLocaleString()} onChange={(e) => setK({ ...k, [key]: num(e.target.value) })} /></label>;
  return (
    <>
      <p><strong>On the table:</strong> {offer.years} seasons at {dollars(offer.salary)} a year. If you leave early you owe {dollars(offer.buyout)}. If they fire you they owe {Math.round(offer.guarantee * 100)}% of what is left.{offer.staffPool ? ` ${dollars(offer.staffPool)} more for staff.` : ''}{offer.nil ? ` ${dollars(offer.nil)} more a year for players.` : ''}{offer.facility ? ` A new ${FACILITIES.find((f) => f.key === offer.facility)!.name.toLowerCase()}.` : ''} They want an answer by {shortDate(j.until)}.</p>
      {!own && u.contract && userTeam(w) && <p>Your buyout at {w.schools[userTeam(w)!.schoolId].short} is {dollars(u.contract.buyout)}. People there will take it hard.</p>}
      <details>
        <summary>Negotiate the terms</summary>
        <div className="row">
          {field('Salary', 'salary')}
          <label className="ctl-field">Seasons<select value={k.years} onChange={(e) => setK({ ...k, years: Number(e.target.value) })}>{[1, 2, 3, 4, 5, 6, 7, 8, 10].map((n) => <option key={n}>{n}</option>)}</select></label>
          {field('Your buyout', 'buyout')}
          <label className="ctl-field">Owed if fired<select value={k.guarantee} onChange={(e) => setK({ ...k, guarantee: Number(e.target.value) })}>{[...new Set([0.25, 0.3, 0.4, 0.5, 0.6, 0.65, 0.7, 0.8, 0.9, 1, offer.guarantee, k.guarantee])].sort().map((n) => <option key={n} value={n}>{Math.round(n * 100)}%</option>)}</select></label>
          {field('Extra for staff', 'staffPool')}
          {t.level === 'D1' && field('Extra for players, a year', 'nil')}
          <label className="ctl-field">Building project<select value={k.facility ?? ''} onChange={(e) => { const n = { ...k }; if (e.target.value) n.facility = e.target.value as FacilityKey; else delete n.facility; setK(n); }}><option value="">None</option>{FACILITIES.map((f) => <option key={f.key} value={f.key}>{f.name}</option>)}</select></label>
        </div>
        <p className="muted small">Ask for too much and {adName} loses patience.{own ? '' : ' Push hard enough and the offer goes away.'}</p>
        <button className="ghost" onClick={() => act('job', (x) => counterOffer(x, j.id, k))}>Send these terms</button>
      </details>
      <p className="row spaced">
        <button className="primary small-btn" onClick={() => { act('job', (x) => acceptOffer(x, j.id)); if (!own) go({ page: 'office' }); }}>{own ? 'Sign the extension' : `Take the job at ${w.schools[t.schoolId].short}`}</button>
        <button className="ghost" onClick={() => act('job', (x) => decline(x, j.id))}>{own ? 'Keep my current deal' : 'Turn it down'}</button>
      </p>
    </>
  );
}

function Market({ w, u }: { w: World; u: UserCareer }) {
  const { act, go } = useGame();
  const t = userTeam(w);
  const [level, setLevel] = useState<Level | 'all'>('all');
  const cw = w.career!;
  const open = cw.openings.filter((o) => o.teamId !== t?.id && (level === 'all' || w.teams[o.teamId].level === level)).sort((a, b) => jobValue(w.teams[b.teamId]) - jobValue(w.teams[a.teamId]));
  const moves = cw.moves.filter((m) => level === 'all' ? w.teams[m.teamId]?.level === 'D1' : w.teams[m.teamId]?.level === level).slice(-60).reverse();
  const why = { fired: 'Fired', retired: 'Retired', left: 'Left for another job' };
  return (
    <>
      <div className="filters"><label className="inline">Level <select value={level} onChange={(e) => setLevel(e.target.value as Level | 'all')}><option value="all">All</option>{LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label></div>
      <h2>Open jobs</h2>
      <Note k="reach" />
      {open.length ? (
        <table className="table compact">
          <thead><tr><th>School</th><th>What happened</th><th>Names in the press</th><th>Usual pay</th><th>Your chances</th><th></th></tr></thead>
          <tbody>{open.slice(0, 60).map((o) => {
            const x = w.teams[o.teamId];
            const talking = u.jobs.some((j) => j.teamId === o.teamId);
            return <tr key={o.teamId}><td><span className="team-cell"><TeamBadge school={w.schools[x.schoolId]} size={24} /><TeamLink id={o.teamId} /></span></td><td className="small">{why[o.why]}, {shortDate(o.opened)}</td><td className="small">{o.board.slice(0, 3).map((id) => w.coaches[id]).filter(Boolean).map(name).join(', ')}</td><td>{dollars(typicalSalary(w, x))}</td><td className="small">{u.status === 'retired' ? '' : chancesWords(w, x)}</td><td>{u.status !== 'retired' && (talking ? <span className="tag">talking</span> : u.closed[o.teamId] ? <span className="tag">closed</span> : <button className="ghost tiny" onClick={() => act('reach', (y) => reachOut(y, o.teamId))}>{myAgent(u) ? 'Have your agent call' : 'Reach out'}</button>)}</td></tr>;
          })}</tbody>
        </table>
      ) : <p className="muted">No head coaching jobs are open at this level right now.</p>}
      {t && <p className="muted small">Reaching out has a price. If word leaks, your athletic director and your fans will hear about it.</p>}
      <h2>{level === 'all' ? 'Recent moves in Division I' : 'Recent moves'}</h2>
      {moves.length ? <table className="table compact"><tbody>{moves.map((m, i) => <tr key={i}><td className="small nowrap">{shortDate(m.day)}, {m.day.slice(0, 4)}</td><td><button className="link" onClick={() => go({ page: 'coach', id: m.coachId })}>{m.name}</button></td><td>{m.kind === 'hired' ? 'Hired by' : m.kind === 'fired' ? 'Out at' : m.kind === 'retired' ? 'Retired at' : 'Interim at'} <TeamLink id={m.teamId} />{m.fromId && w.teams[m.fromId] ? <span className="muted"> from {w.schools[w.teams[m.fromId].schoolId].short}</span> : null}</td></tr>)}</tbody></table> : <p className="muted">No changes yet. The carousel spins in March.</p>}
    </>
  );
}

function Coaches({ w }: { w: World }) {
  const go = useGame((s) => s.go);
  const [level, setLevel] = useState<Level>(userTeam(w)?.level ?? 'D1');
  const list = coachRankings(w, level);
  const mine = list.findIndex((c) => c.id === w.userCoachId);
  const row = (i: number) => { const c = list[i]; return <tr key={c.id} className={c.id === w.userCoachId ? 'current' : ''}><td>{i + 1}</td><td className="face-cell"><Face of={c} face={c.face} size={34} /></td><td><button className="link" onClick={() => go({ page: 'coach', id: c.id })}>{name(c)}</button></td><td><TeamLink id={c.teamId!} /></td><td>{ageOf(w, c)}</td><td>{c.careerWins}-{c.careerLosses}</td><td>{c.honors?.titles || ''}</td><td>{c.honors?.finalFours || ''}</td><td>{dollars(c.salary)}</td></tr>; };
  return (
    <>
      <div className="filters"><label className="inline">Level <select value={level} onChange={(e) => setLevel(e.target.value as Level)}>{LEVELS.map((l) => <option key={l.id} value={l.id}>{l.label}</option>)}</select></label></div>
      <p className="muted">How writers would rank the coaches working today. Titles and Final Fours count from the start of this world.</p>
      <table className="table compact"><thead><tr><th></th><th></th><th>Coach</th><th>School</th><th>Age</th><th>Record</th><th>Titles</th><th>Final Fours</th><th>Salary</th></tr></thead><tbody>{list.slice(0, 50).map((_, i) => row(i))}{mine >= 50 && row(mine)}</tbody></table>
    </>
  );
}
