import { useState } from 'react';
import type { DevFocus, Player, Team, World } from '../../core/types';
import { describeAbility, describeFanMood, describePotential } from '../../core/describe';
import { sittingOut } from '../../sim/prep';
import { dayKey, shortDate } from '../../season/calendar';
import { FOCUSES } from '../../roster/develop';
import { PROMISE_TEXT, academicWords, aprWords, gpaOf } from '../../roster/locker';
import { askingPrice, budgetWords } from '../../roster/market';
import { chemistryWords, moraleOf, moraleWords } from '../../roster/morale';
import { askBooster, holdTryouts } from '../../roster/office';
import { readOn, spotsLeft } from '../../roster/program';
import { isLeaving, rumor } from '../../roster/recruiting';
import { eligibilityDone, ruleSetFor } from '../../roster/rules';
import { Face } from '../Face';
import { TeamBadge } from '../bits';
import { useGame } from '../store';
import { hoursLeftText } from './PlayerPanels';
import { NeedTeam, Note, PlayerLink, dollars, useProgram } from './shared';

type Tab = 'roster' | 'locker' | 'money';
const TABS: { id: Tab; label: string }[] = [{ id: 'roster', label: 'Roster and development' }, { id: 'locker', label: 'Locker room' }, { id: 'money', label: 'Contracts and money' }];

export function MyTeamPage({ tab: first }: { tab?: Tab }) {
  const { w, t } = useProgram();
  const [tab, setTab] = useState<Tab>(first ?? 'roster');
  if (!t) return <NeedTeam title="My team" />;
  const s = w.schools[t.id];
  const roster = t.playerIds.map((id) => w.players[id]).filter(Boolean).sort((a, b) => ORDER[a.position] - ORDER[b.position] || a.jersey - b.jersey);
  return (
    <div className="page">
      <h1 className="page-title team-cell"><TeamBadge school={s} size={52} /> {s.short} {s.nickname}</h1>
      <div className="level-tabs" role="tablist">
        {TABS.map((x) => <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'level-tab on' : 'level-tab'} onClick={() => setTab(x.id)}>{x.label}</button>)}
      </div>
      {!t.program && <p className="ctl-msg">Your staff is getting settled. Move the clock to the next day to open the full files.</p>}
      {tab === 'roster' && <Roster w={w} t={t} roster={roster} />}
      {tab === 'locker' && <Locker w={w} t={t} roster={roster} />}
      {tab === 'money' && <Money w={w} t={t} roster={roster} />}
    </div>
  );
}
const ORDER = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };

function statusOf(w: World, t: Team, p: Player): string {
  const day = dayKey(w.date);
  if (p.injury) return `Out, ${p.injury.description}`;
  if (p.suspension) return `Suspended or away, ${p.suspension.games === 1 ? 'one game' : `${p.suspension.games} games`}`;
  if (p.redshirting) return p.redshirting === 'medical' ? 'Medical redshirt' : 'Redshirting';
  if (sittingOut(p, day)) return 'Academically ineligible';
  if (p.recruit?.to) return `Leaving for ${w.schools[p.recruit.to].short}`;
  if (p.recruit?.kind === 'portal' && !p.recruit.withdrew) return 'In the portal';
  if (p.draft?.declared && !p.draft.withdrew) return p.draft.staying ? 'NBA Draft' : 'Testing the NBA Draft';
  if (eligibilityDone(p, t.level)) return 'Last season';
  if (p.classYear === 'SR' && t.level === 'D1') return p.returning ? 'Coming back for a fifth year' : 'Can play a fifth year';
  return 'Available';
}

function Roster({ w, t, roster }: { w: World; t: Team; roster: Player[] }) {
  const { mutate, attempt } = useGame();
  return (
    <>
      <p className="lede">{roster.length} of {t.rosterLimit} roster spots filled. {ruleSetFor(w, t).redshirts ? '' : 'Everyone gets five seasons in five years, and there are no redshirts.'}</p>
      <table className="table compact">
        <thead><tr><th></th><th>Player</th><th>Pos</th><th>Yr</th><th>What the staff sees</th><th>Room to grow</th><th>Work on</th><th>Status</th></tr></thead>
        <tbody>
          {roster.map((p) => (
            <tr key={p.id}>
              <td className="face-cell"><Face face={p.face} size={34} jersey={w.schools[t.id].colors.primary} /></td>
              <td><PlayerLink p={p} />{t.program?.captains.includes(p.id) && <span className="tag">captain</span>}{p.walkOn && <span className="tag">walk-on</span>}</td>
              <td>{p.position}</td><td>{p.classYear}{p.redshirted ? ' (RS)' : ''}</td>
              <td className="small">{describeAbility(p, readOn(w, p))}</td><td className="small">{describePotential(p, readOn(w, p))}</td>
              <td><select aria-label={`Focus for ${p.lastName}`} value={p.focus ?? 'balanced'} onChange={(e) => mutate(() => { p.focus = e.target.value as DevFocus; })}>{FOCUSES.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}</select></td>
              <td className="small">{statusOf(w, t, p)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="row spaced"><button className="ghost" onClick={() => attempt('tryouts', holdTryouts)}>Hold open tryouts (3 hours)</button><span className="muted small">Fills empty spots with walk-ons.</span></div>
      <Note k="tryouts" />
    </>
  );
}

function Locker({ w, t, roster }: { w: World; t: Team; roster: Player[] }) {
  const { openTalk, mutate, go } = useGame();
  const pr = t.program;
  if (!pr) return null;
  const pending = pr.pending.filter((x) => w.players[x.playerId]);
  const promises = pr.promises.filter((x) => x.status === 'open' && w.players[x.playerId]);
  const caps = pr.captains.map((id) => w.players[id]).filter(Boolean);
  return (
    <>
      <p className="lede">{chemistryWords(pr.chemistry)} {pr.trust >= 80 ? 'Players say your word is gold.' : pr.trust >= 55 ? '' : pr.trust >= 35 ? 'Some players wonder whether you mean what you say.' : 'Nobody in there believes your promises.'}</p>
      <label className="ctl-check delegate"><input type="checkbox" checked={pr.delegate.locker} onChange={(e) => mutate(() => { pr.delegate.locker = e.target.checked; })} /> Let the staff handle day-to-day problems and discipline</label>
      <h2>At your door</h2>
      {pending.length ? (
        <ul className="plain">{pending.map((x) => { const p = w.players[x.playerId]; return <li key={x.id} className="row"><Face face={p.face} size={40} /><span><strong>{p.firstName} {p.lastName}</strong> <span className="muted small">since {shortDate(x.day)}</span></span><button className="primary small-btn" onClick={() => openTalk(p.id, x.topic, x.id, x.data)}>{x.topic === 'trouble' ? 'Deal with it' : x.topic === 'buyout' ? 'Settle the buyout' : 'Bring him in'}</button></li>; })}</ul>
      ) : <p className="muted">Nobody is waiting.</p>}
      <section className="two-col">
        <div>
          <h2>Moods</h2>
          <table className="table compact"><thead><tr><th>Player</th><th>Mood</th><th>Grades</th><th></th></tr></thead>
            <tbody>{roster.map((p) => <tr key={p.id}><td><PlayerLink p={p} face /></td><td>{moraleWords(moraleOf(w, p))}</td><td className="small">{gpaOf(p).toFixed(2)}, {academicWords(p).toLowerCase()}</td><td><button className="ghost tiny" onClick={() => openTalk(p.id, 'checkin')}>Check in</button></td></tr>)}</tbody></table>
        </div>
        <div>
          <h2>Captains</h2>
          <p className="prose">{caps.length ? caps.map((p) => `${p.firstName} ${p.lastName}`).join(', ') : 'You have not named any. Pick up to three from their player pages.'}</p>
          <h2>Promises you have made</h2>
          <ul className="plain">{promises.map((x, i) => { const p = w.players[x.playerId]; return <li key={i}><button className="link" onClick={() => go({ page: 'player', id: p.id })}>{p.firstName} {p.lastName}</button>: {PROMISE_TEXT[x.kind].toLowerCase()}{x.season > w.season ? ' (next season)' : ''}</li>; })}{!promises.length && <li className="muted">None open.</li>}</ul>
          <h2>Academics</h2>
          <p className="prose">{aprWords(pr.apr)}</p>
          <label className="ctl-field wide">Tutoring support
            <select value={pr.tutoring} onChange={(e) => mutate(() => { pr.tutoring = Number(e.target.value) as 0 | 1 | 2; })}><option value={0}>Bare minimum (no staff hours)</option><option value={1}>Normal (2 staff hours a week)</option><option value={2}>Heavy (4 staff hours a week)</option></select>
          </label>
        </div>
      </section>
    </>
  );
}

function Money({ w, t, roster }: { w: World; t: Team; roster: Player[] }) {
  const { mutate, attempt, go } = useGame();
  const pr = t.program;
  const rules = ruleSetFor(w, t);
  if (!pr) return null;
  const back = roster.filter((p) => !eligibilityDone(p, t.level));
  const order = [...roster].sort((a, b) => (b.contract?.amount ?? 0) - (a.contract?.amount ?? 0));
  const deal = (c: Player['contract']) => (c ? `${dollars(c.amount)}, ${c.source === 'share' ? 'school' : 'collective'}` : 'None');
  const flag = (c: Player['contract']) => (c?.rejected ? <span className="error"> Rejected</span> : c?.review ? <span className="tag">in review</span> : null);
  return (
    <>
      <p className="lede">{rules.name}. {rules.summary}</p>
      <label className="ctl-check delegate"><input type="checkbox" checked={pr.delegate.contracts} onChange={(e) => mutate(() => { pr.delegate.contracts = e.target.checked; })} /> Let the staff negotiate new deals with your returning players</label>
      <section className="two-col">
        <div className="report"><h2>From the front office</h2>
          <p><strong>This season.</strong> {budgetWords(w, t, 'now')}</p>
          <p><strong>Next season.</strong> {budgetWords(w, t, 'next')} You expect {Math.max(0, spotsLeft(w, t))} open {spotsLeft(w, t) === 1 ? 'spot' : 'spots'}.</p>
          {pr.money.fined ? <p>This year&apos;s money is lower by {dollars(pr.money.fined)} because last year&apos;s payments went over the limit.</p> : null}
        </div>
        <div>
          <h2>Boosters</h2>
          <p className="muted">{describeFanMood(t)} Asking takes 3 hours. {hoursLeftText(w, t)}</p>
          <ul className="plain">{t.boosterIds.map((id) => w.admins[id]).filter(Boolean).map((b) => <li key={b.id} className="row"><strong>{b.firstName} {b.lastName}</strong><button className="ghost tiny" onClick={() => attempt('booster', (x, me) => askBooster(x, me, b.id))}>Ask for money</button>{pr.money.asked[b.id] && <span className="muted small">last asked {shortDate(pr.money.asked[b.id])}</span>}</li>)}</ul>
          <Note k="booster" />
        </div>
      </section>
      <h2>Payroll</h2>
      <table className="table compact">
        <thead><tr><th>Player</th><th>Yr</th><th>This season</th><th>Years left</th><th>Buyout</th><th>Portal penalty</th><th>Bonuses</th><th>Next season</th><th>Going rate</th><th></th></tr></thead>
        <tbody>{order.map((p) => (
          <tr key={p.id}>
            <td><PlayerLink p={p} face /></td><td>{p.classYear}</td>
            <td>{deal(p.contract)}{flag(p.contract)}</td><td>{p.contract ? p.contract.years : ''}</td><td>{p.contract?.buyout ? dollars(p.contract.buyout) : ''}</td><td>{p.contract?.exit ? dollars(p.contract.exit) : ''}</td><td className="small">{p.contract?.paid ? `${dollars(p.contract.paid)} earned` : p.contract?.bonuses?.length ? `Up to ${dollars(p.contract.bonuses.reduce((a, b) => a + b.amount, 0))}` : ''}</td>
            <td>{p.nextContract ? <>{deal(p.nextContract)}{flag(p.nextContract)}</> : p.contract && p.contract.years > 1 && !isLeaving(p, t) ? 'Under contract' : p.recruit?.kind === 'portal' && !p.recruit.withdrew ? 'In the portal' : back.includes(p) ? <span className="muted">Not signed</span> : <span className="muted">Out of eligibility</span>}</td>
            <td className="small">{askingPrice(w, p, t) >= 3000 ? rumor(askingPrice(w, p, t), `ask:${p.id}`) : 'Little or none'}</td>
            <td>{back.includes(p) && <button className="ghost tiny" onClick={() => go({ page: 'player', id: p.id })}>Negotiate</button>}</td>
          </tr>
        ))}</tbody>
      </table>
    </>
  );
}
