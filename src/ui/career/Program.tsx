import { useState } from 'react';
import { DONOR_EVENTS, FACILITIES, OPS, REQUESTS, askPledge, boosterRel, complianceCost, setCompliance, defaultTicket, donorEvent, ensureDept, facility, facilityWords, gateWords, opsCost, opsSpent, priorityWords, projectCost, proposeProject, requestBudget, revenueLines, setSpend, ticketWords } from '../../career/dept';
import { COMPLIANCE, caseWords, complianceLevel, complianceWords, openCase } from '../../league/ncaa';
import { banText } from '../../league/state';
import { schoolFacts } from '../../career/create';
import { name } from '../../career/people';
import { adWords, adminWords, goalSideText } from '../../career/security';
import { relWords } from '../../career/staff';
import { describeFanMood } from '../../core/describe';
import type { AdminPerson } from '../../core/types';
import { shortDate } from '../../season/calendar';
import { Face } from '../Face';
import { TeamBadge } from '../bits';
import { NeedTeam, Note, dollars, useProgram } from '../roster/shared';
import { useGame } from '../store';

type Tab = 'budget' | 'facilities' | 'donors' | 'tickets' | 'compliance';
const TABS: { id: Tab; label: string }[] = [{ id: 'budget', label: 'Leadership and budget' }, { id: 'facilities', label: 'Facilities' }, { id: 'donors', label: 'Boosters' }, { id: 'tickets', label: 'Tickets and revenue' }, { id: 'compliance', label: 'Compliance' }];

/** The athletic department around your team (Part 11). */
export function ProgramPage({ tab: first }: { tab?: Tab }) {
  const { w, t } = useProgram();
  const { act, mutate, go } = useGame();
  const [tab, setTab] = useState<Tab>(first ?? 'budget');
  const u = w.career?.user;
  if (!t || !u) return <NeedTeam title="Program" />;
  const s = w.schools[t.schoolId];
  const d = ensureDept(w, t);
  const ad = w.admins[t.adId];
  const pres = w.admins[t.presidentId];
  const spent = opsSpent(w, t);
  const person = (a: AdminPerson | undefined, role: string) => a && <div className="coach-card"><Face face={a.face} size={72} /><div><h3>{name(a)}</h3><p className="muted">{role}</p><p className="small">{adminWords(a)}</p></div></div>;
  return (
    <div className="page">
      <h1 className="page-title team-cell"><TeamBadge school={s} size={52} /> {s.short} athletics</h1>
      <p className="lede">{schoolFacts(s)}. {priorityWords(w, t)}</p>
      <div className="level-tabs" role="tablist">{TABS.map((x) => <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'level-tab on' : 'level-tab'} onClick={() => setTab(x.id)}>{x.label}</button>)}</div>

      {tab === 'budget' && (
        <>
          <section className="two-col">{person(ad, 'Athletic director')}{person(pres, 'University president')}</section>
          <p className="prose">{adWords(w)}</p>
          {u.goal && <p className="prose"><strong>This year:</strong> {u.goal.text} {goalSideText(u.goal)}</p>}
          <h2>Running the program</h2>
          <p>{dollars(spent)} of {dollars(d.ops)} committed this year.{spent > d.ops ? ' You are over. Cut something before the school notices.' : ''}</p>
          <table className="table compact"><thead><tr><th>Area</th><th>Level</th><th>Cost</th></tr></thead><tbody>
            {OPS.map((o) => <tr key={o.key}><td>{o.name}</td><td><select aria-label={o.name} value={d.spend[o.key]} onChange={(e) => act('ops', (x) => setSpend(x, o.key, Number(e.target.value) as 0 | 1 | 2))}>{o.levels.map((l, i) => <option key={l} value={i}>{l}, {dollars(opsCost(w, t, o.key, i))}</option>)}</select></td><td>{dollars(opsCost(w, t, o.key, d.spend[o.key]))}</td></tr>)}
          </tbody></table>
          <Note k="ops" />
          <h2>Ask for more</h2>
          <p className="muted">Each request takes an hour and some goodwill.</p>
          <div className="action-grid">{REQUESTS.filter((r) => r.kind !== 'nil' || t.level === 'D1').map((r) => <button key={r.kind} className="action" onClick={() => act('ask', (x) => requestBudget(x, r.kind))}><strong>{r.name}</strong><span className="small">{r.blurb}</span>{d.asked[r.kind] && <span className="muted small">Last asked {shortDate(d.asked[r.kind])}</span>}</button>)}</div>
          <Note k="ask" />
        </>
      )}

      {tab === 'facilities' && (
        <>
          {d.project && <div className="report"><h2>{FACILITIES.find((f) => f.key === d.project!.key)!.name}</h2><p>{d.project.started ? `Construction is under way. It should open around ${shortDate(d.project.done!)}, ${d.project.done!.slice(0, 4)}.` : `Approved. Donors have pledged ${dollars(d.project.pledged)} of the ${dollars(d.project.need)} needed to break ground.`}</p>{!d.project.started && <button className="ghost" onClick={() => setTab('donors')}>Ask donors to pledge</button>}</div>}
          <Note k="build" />
          <table className="table compact spaced"><thead><tr><th>Facility</th><th>Where it stands</th><th>What it does</th><th>Upgrade cost</th><th></th></tr></thead><tbody>
            {FACILITIES.map((f) => <tr key={f.key}><td><strong>{f.name}</strong></td><td>{facilityWords(facility(t, f.key))}</td><td className="small">{f.blurb}</td><td>{dollars(projectCost(t, f.key))}</td><td><button className="ghost tiny" disabled={!!d.project} title={d.project ? 'One project at a time' : undefined} onClick={() => act('build', (x) => proposeProject(x, f.key))}>Propose it</button></td></tr>)}
          </tbody></table>
          <p className="muted small">The athletic director and the president both have to agree. Part of the money has to come from donors.</p>
        </>
      )}

      {tab === 'donors' && (
        <>
          <Note k="donor" />
          <ul className="people">{t.boosterIds.map((id) => w.admins[id]).filter(Boolean).map((b) => (
            <li key={b.id} className="coach-card"><Face face={b.face} size={64} /><div><h3>{name(b)}</h3><p className="small">{adminWords(b)} Between you two: {relWords(boosterRel(w, b.id)).toLowerCase().replace(/\.$/, '')}.</p>
              <p className="row"><button className="ghost" onClick={() => act('donor', (x) => donorEvent(x, 'lunch', b.id))}>Lunch (2 hours)</button>{d.project && !d.project.started && <button className="ghost" onClick={() => act('donor', (x) => askPledge(x, b.id))}>Ask for a building pledge (3 hours)</button>}</p></div></li>
          ))}</ul>
          <h2>Events</h2>
          <div className="action-grid">{DONOR_EVENTS.map((e) => <button key={e.id} className="action" onClick={() => act('donor', (x) => donorEvent(x, e.id))}><strong>{e.name}</strong><span className="small">{e.blurb}</span><span className="muted small">{e.hours} hours</span></button>)}</div>
          <p><button className="link" onClick={() => go({ page: 'myteam', tab: 'money' })}>Ask a booster for player money</button></p>
        </>
      )}

      {tab === 'compliance' && (
        <section className="two-col">
          <div>
            <h2>The compliance office</h2>
            <p className="prose">{complianceWords(t)}</p>
            {!!t.program?.flags?.length && <><h3>In the file</h3><ul className="plain">{[...t.program.flags].reverse().map((f, i) => <li key={i}><span className="muted small">{shortDate(f.day)}, {f.day.slice(0, 4)}</span> {f.text}</li>)}</ul></>}
            {openCase(w, t.id) && <div className="report spaced"><h2>The NCAA case</h2><p>{caseWords(openCase(w, t.id)!)}</p><ul className="plain">{openCase(w, t.id)!.charges.map((c) => <li key={c}>{c.replace(/^./, (x) => x.toUpperCase())}.</li>)}</ul></div>}
            {banText(w, t.id) && <p className="error">{banText(w, t.id)}</p>}
          </div>
          <div>
            <h2>How it is staffed</h2>
            <div className="action-grid">{COMPLIANCE.map((c, i) => <button key={c.name} className="action" aria-pressed={complianceLevel(t) === i} disabled={complianceLevel(t) === i} onClick={() => act('comp', (x) => setCompliance(x, i as 0 | 1 | 2))}><strong>{c.name}</strong><span className="small">{c.blurb}</span><span className="muted small">{i === 1 ? 'Already in the budget' : `${dollars(Math.abs(complianceCost(w, t, i)))} ${i ? 'more' : 'less'} a year`}{complianceLevel(t) === i ? '. What you have now' : ''}</span></button>)}</div>
            <Note k="comp" />
          </div>
        </section>
      )}

      {tab === 'tickets' && (
        <section className="two-col">
          <div>
            <h2>{s.arena.name}</h2>
            <p className="prose">{gateWords(t)} {describeFanMood(t)}</p>
            <label className="ctl-field wide">Ticket price: ${d.ticket}
              <input type="range" min={2} max={Math.max(20, defaultTicket(t) * 3)} value={d.ticket} onChange={(e) => mutate(() => { d.ticket = Number(e.target.value); })} />
            </label>
            <p className="muted">{ticketWords(t)}</p>
            {d.gate.last.length > 0 && <table className="table compact"><thead><tr><th>Home game</th><th>Attendance</th></tr></thead><tbody>{[...d.gate.last].reverse().slice(0, 10).map((g) => { const x = w.seasonState!.games.find((y) => y.id === g.gameId); return <tr key={g.gameId}><td>{x ? `${shortDate(x.day)}, ${w.schools[x.awayId]?.short}` : ''}</td><td>{g.fans.toLocaleString()} of {s.arena.capacity.toLocaleString()}</td></tr>; })}</tbody></table>}
          </div>
          <div>
            <h2>Where the money comes from</h2>
            <table className="table compact"><tbody>{revenueLines(w, t).map((l) => <tr key={l.label}><td>{l.label}</td><td>{dollars(l.amount)}</td></tr>)}</tbody></table>
            <p className="muted small">Estimates for the whole athletic department this year.</p>
          </div>
        </section>
      )}
    </div>
  );
}
