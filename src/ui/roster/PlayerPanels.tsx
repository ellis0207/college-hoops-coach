import { useMemo, useState } from 'react';
import type { DevFocus, Player, Team, World } from '../../core/types';
import { dayKey, daysBetween, longDate, shortDate } from '../../season/calendar';
import { fileWaiver, needsVisa, pushVisa, waiverWhy } from '../../roster/clearance';
import { FOCUSES } from '../../roster/develop';
import { projection } from '../../roster/draft';
import { PROMISE_TEXT, academicWords, gpaOf, setRedshirt } from '../../roster/locker';
import { agentOf, agentWords, askingPrice, endorsements, endorsementsAt, marketValue } from '../../roster/market';
import { moraleOf, moraleTarget, moraleWords } from '../../roster/morale';
import { giveScholarship, reworkDeal, toggleCaptain } from '../../roster/office';
import { offerExtension, tamper, wantsLine, welcomeBack } from '../../roster/portal';
import { ACTIONS, act, blocked, ensureProgram, hoursLeft, makeOffer, planVisit, pullOffer, rivals, spotsLeft, standingWords, visitSlots } from '../../roster/program';
import { clearanceRisk, influencerOf, isInternational, listText, nationalRanks, openMarket, rumor, serviceStars, services } from '../../roster/recruiting';
import { eligibilityDone, ruleSetFor, seasonsLeft } from '../../roster/rules';
import { dismiss, knownMotives, pitchBlocked, topicsFor } from '../../roster/talks';
import { Stars, TeamLink } from '../bits';
import { useGame } from '../store';
import { DealForm, Note, dealExtras, dollars, useProgram } from './shared';

/** Everything you can do with a player, depending on whose he is. */
export function PlayerPanels({ p }: { p: Player }) {
  const { w, t } = useProgram();
  if (p.status === 'former') return null;
  const mine = t && p.teamId === t.id;
  const open = p.recruit && !p.recruit.withdrew;
  return (
    <>
      {p.status === 'hs' && <ServicesPanel w={w} p={p} />}
      {p.status === 'college' && <StatusPanel w={w} p={p} mine={!!mine} />}
      {t && mine && <OwnPanel w={w} t={t} p={p} />}
      {t && !mine && (p.status === 'hs' || open) && <RecruitPanel w={w} t={t} p={p} />}
      {t && !mine && p.status === 'college' && !open && !eligibilityDone(p, w.teams[p.teamId!]?.level ?? 'D1') && <TamperPanel p={p} />}
    </>
  );
}

function ServicesPanel({ w, p }: { w: World; p: Player }) {
  return (
    <section>
      <h2>What the services say</h2>
      <table className="table compact">
        <thead><tr><th>Service</th><th>Rating</th><th>National rank, class of {p.gradYear}</th></tr></thead>
        <tbody>
          {services(w).map((s) => { const r = nationalRanks(w, p.gradYear, s.id).get(p.id); return <tr key={s.id}><td>{s.name}</td><td><Stars n={serviceStars(w, p, s.id)} /></td><td>{r && r <= 1000 ? `No. ${r}` : 'Not ranked'}</td></tr>; })}
          <tr><td><strong>Composite</strong></td><td><Stars n={p.stars} /></td><td>{(() => { const r = nationalRanks(w, p.gradYear).get(p.id); return r && r <= 1000 ? `No. ${r}` : 'Not ranked'; })()}</td></tr>
        </tbody>
      </table>
    </section>
  );
}

function StatusPanel({ w, p, mine }: { w: World; p: Player; mine: boolean }) {
  const t = w.teams[p.teamId!];
  const day = dayKey(w.date);
  const left = seasonsLeft(p, t.level);
  const lines: string[] = [];
  if (p.injury) lines.push(`Out with a ${p.injury.description}.`);
  if (p.suspension) lines.push(`Sitting out ${p.suspension.games === 1 ? 'the next game' : `the next ${p.suspension.games} games`} for ${p.suspension.reason}.`);
  if (p.visa) lines.push(`Still in ${p.hometown.country}, waiting on a student visa. He can't practice or play until it comes.`);
  if (p.ineligibleUntil && p.ineligibleUntil > day) lines.push(p.waiver
    ? `Not eligible until ${longDate(p.ineligibleUntil)}, because ${waiverWhy(p)}.${p.waiver.status === 'filed' ? ' The NCAA has his waiver request.' : p.waiver.status === 'denied' ? ' The NCAA turned down his waiver.' : ''}`
    : `Academically ineligible until ${longDate(p.ineligibleUntil)}.`);
  if (p.redshirting) lines.push(p.redshirting === 'medical' ? 'On a medical redshirt.' : 'Redshirting this season.');
  if (p.recruit?.kind === 'portal' && !p.recruit.withdrew && !p.recruit.to) lines.push(`In the transfer portal since ${shortDate(p.recruit.entered ?? day)}.`);
  if (p.recruit?.to) lines.push(`${p.recruit.kind === 'portal' ? 'Transferring' : 'Headed'} to ${w.schools[p.recruit.to].short} next season.`);
  if (p.draft?.declared) lines.push(p.draft.staying ? 'Staying in the NBA Draft.' : p.draft.withdrew ? 'Tested the NBA Draft and came back.' : 'Testing the NBA Draft.');
  const proj = projection(w, p);
  if (!proj.startsWith('Not')) lines.push(proj);
  const ends = endorsements(w, p);
  return (
    <section>
      <h2>Status</h2>
      <p className="prose">{lines.join(' ') || 'Healthy and eligible.'} {left <= 1 ? (t.level === 'JUCO' ? 'This is his last season at a junior college. He can still play at a four-year school.' : 'This is his last season of eligibility.') : `He can play ${left === 2 ? 'one more season' : `${left - 1} more seasons`} after this one.`}</p>
      {marketValue(w, p) >= 10_000 && <p className="muted">Reporters put his market price around {rumor(marketValue(w, p), `mv:${p.id}`)} a year at a school that can pay.{mine && ends >= 5000 ? ` Outside endorsements bring him about ${dollars(ends)} on top.` : ''}</p>}
    </section>
  );
}

function TamperPanel({ p }: { p: Player }) {
  const attempt = useGame((s) => s.attempt);
  return (
    <section>
      <h2>He is on another roster</h2>
      <p className="prose">You can&apos;t recruit him until he enters the portal. Plenty of coaches send word through a friend anyway. It is against the rules.</p>
      <button className="ghost" onClick={() => attempt('tamper', (w, me) => tamper(w, me, p.id))}>Send word through a friend</button>
      <Note k="tamper" />
    </section>
  );
}

// ---------------- recruiting him ----------------

function RecruitPanel({ w, t, p }: { w: World; t: Team; p: Player }) {
  const { attempt, openTalk, mutate } = useGame();
  const tick = useGame((s) => s.tick);
  const [slot, setSlot] = useState(0);
  const pr = t.program;
  const day = dayKey(w.date);
  const f = p.recruit;
  const s = f?.suitors[t.id];
  const rel = pr?.rel[p.id] ?? 0;
  const { standing, field } = useMemo(() => {
    void tick;
    const m = openMarket(w, dayKey(w.date), 'panel');
    return { standing: standingWords(w, t, p, m), field: rivals(m, p, t.id).slice(0, f && f.trim >= 1 ? [0, 10, 5, 3][f.trim] : 8) };
  }, [w, t, p, f, tick]);
  const entry = pr?.board.find((b) => b.id === p.id);
  const slots = useMemo(() => { void tick; return visitSlots(w, t); }, [w, t, tick]);
  const cares = knownMotives(w, p);
  const agent = agentOf(w, p);
  const risk = clearanceRisk(p);
  const ask = askingPrice(w, p, t);
  const local = endorsementsAt(w, p, t);
  const staff = t.staffIds.map((id) => w.coaches[id]).filter((c) => c && (c.role === 'ASSOC' || c.role === 'AC'));
  const done = !!f?.to;
  const why = pitchBlocked(w, t, p) ?? (pr && hoursLeft(w, t) < 1 ? 'No hours left this week.' : null);
  const visit = pr?.visits.find((v) => v.id === p.id && !v.done);
  const days = f ? daysBetween(day, f.decide) : 0;
  const best = [...field].sort((a, b) => (b.s.pay ?? 0) - (a.s.pay ?? 0))[0];
  return (
    <section className="recruit-panel">
      <h2>Recruiting him</h2>
      <p className="prose"><strong>{standing}</strong> {!done && f && (days <= 10 ? 'He is about to decide.' : days <= 35 ? 'He wants to decide within a month.' : days <= 90 ? 'He is a couple of months from a decision.' : 'He is in no hurry.')} {visit ? `He is visiting ${longDate(visit.day)}.` : s?.visited ? 'He has been to campus.' : ''}</p>
      <p className="prose">
        {cares.length ? `What matters to him: ${listText(cares)}.` : 'You don\'t know him well enough yet to say what he wants.'} {rel > 25 || f?.kind === 'portal' ? influencerOf(w, p).line : 'You are not sure who he listens to.'}
        {agent && ` His agent is ${agent.name}, who ${agentWords[agent.kind]}.`}
        {isInternational(p) && risk !== 'none' && ` ${risk === 'former-pro' ? 'He has played for a professional club, so the NCAA will want to look at his case.' : 'The NCAA may ask questions about his time with a club team.'}`}
        {p.status === 'hs' && needsVisa(p) && ' He will need a student visa, and those sometimes run late.'}
        {p.status === 'hs' && p.academicRisk >= 16 && rel > 30 && ' His grades are a concern.'}
      </p>
      {field.length > 0 && !done && <p className="muted">{f!.trim ? 'On his list' : 'Schools involved'}: {field.map((x, i) => <span key={x.id}>{i ? ', ' : ''}<TeamLink id={x.id} />{x.s.offer === 'firm' ? '' : ' (no offer)'}</span>)}.{best?.s.pay && best.s.pay >= 25_000 ? ` The top offer is rumored to be around ${rumor(best.s.pay, `${p.id}:${best.id}`)} from ${w.schools[best.id].short}.` : ''}</p>}

      {!done && (
        <>
          <div className="row">
            <button className="primary small-btn" disabled={!!why} title={why ?? undefined} onClick={() => openTalk(p.id, 'pitch')}>Make your pitch (1 hour)</button>
            <button className="ghost" onClick={() => mutate((x) => { const g = ensureProgram(x, t.id); const i = g.board.findIndex((b) => b.id === p.id); if (i >= 0) g.board.splice(i, 1); else g.board.push({ id: p.id, priority: 2, note: '' }); })}>{entry ? 'Take him off your board' : 'Add to your board'}</button>
            <span className="muted small">{hoursLeftText(w, t)}</span>
          </div>
          <div className="action-grid">
            {ACTIONS.map((a) => {
              const b = pr ? blocked(w, t, p, a) : null;
              return (
                <button key={a.id} className={a.risky ? 'action risky' : 'action'} disabled={!!b} onClick={() => attempt('act', (x, me) => act(x, me, p.id, a.id))}>
                  <strong>{a.name}</strong><span className="small muted">{b ?? a.blurb}</span><span className="small">{a.hours} {a.hours === 1 ? 'hour' : 'hours'}{a.risky ? ', against the rules' : ''}</span>
                </button>
              );
            })}
          </div>
          <Note k="act" />

          <h3>Offer</h3>
          <p className="muted">{s?.offer ? `${s.offer === 'firm' ? 'He has an offer he can accept' : s.offer === 'soft' ? 'He has an offer, but he can\'t commit to it yet' : 'He has a preferred walk-on offer'}${s.pay ? ` with ${dollars(s.pay)} a year` : ''}.` : 'He has no offer from you.'} {local >= 5000 ? `Companies around ${w.schools[t.id].short} would pay him about ${rumor(local, `end:${p.id}:${t.id}`)} on top. ` : ''}You expect {spotsLeft(w, t) === 1 ? 'one open spot' : `${Math.max(0, spotsLeft(w, t))} open spots`} next season.{ask >= 3000 ? ` He is looking for something like ${rumor(ask, `ask:${p.id}`)} from a school like yours.` : ''}</p>
          <DealForm key={`${p.id}:${s?.pay ?? 0}`} team={t} player={p} start={s?.pay ?? 0} moneyless={ask < 500 && t.level !== 'D1'} button={s?.offer === 'firm' ? 'Change the offer' : 'Make an offer he can accept'} onSubmit={(terms) => attempt('offer', (x, me) => makeOffer(x, me, p.id, 'firm', terms))} />
          <div className="row">
            {s?.offer !== 'soft' && <button className="ghost" onClick={() => attempt('offer', (x, me) => makeOffer(x, me, p.id, 'soft'))}>Offer, but not one he can accept yet</button>}
            <button className="ghost" onClick={() => attempt('offer', (x, me) => makeOffer(x, me, p.id, 'walk-on'))}>Preferred walk-on</button>
            {s?.offer && <button className="ghost" onClick={() => attempt('offer', (x, me) => pullOffer(x, me, p.id))}>Pull the offer</button>}
          </div>
          <Note k="offer" />

          <h3>Campus visit</h3>
          {slots.length ? (
            <div className="row">
              <select aria-label="Visit day" value={Math.min(slot, slots.length - 1)} onChange={(e) => setSlot(Number(e.target.value))}>{slots.map((x, i) => <option key={x.day} value={i}>{x.label}</option>)}</select>
              <button className="ghost" onClick={() => attempt('visit', (x, me) => planVisit(x, me, p.id, slots[Math.min(slot, slots.length - 1)], 'official'))}>Official visit (6 hours)</button>
              <button className="ghost" onClick={() => attempt('visit', (x, me) => planVisit(x, me, p.id, slots[Math.min(slot, slots.length - 1)], 'unofficial'))}>Unofficial, on his own dime (2 hours)</button>
            </div>
          ) : <p className="muted">No visit days are open in the next few weeks.</p>}
          <Note k="visit" />
        </>
      )}
      {f?.to === t.id && (
        <>
          {p.nextContract?.rejected && <><p className="error">The clearinghouse rejected his deal. Write one that can pass.</p><DealForm team={t} player={p} start={p.nextContract.amount} button="Send him the new deal" onSubmit={(terms) => attempt('rework', (x, me) => reworkDeal(x, me, p.id, terms))} /><Note k="rework" /></>}
          {p.nextContract && !p.nextContract.rejected && <p className="muted">Next season: {dollars(p.nextContract.amount)} for {p.nextContract.years === 1 ? 'one year' : `${p.nextContract.years} years`}{p.nextContract.review ? ', waiting on the clearinghouse' : ''}. {dealExtras(p.nextContract)}</p>}
          {!f.signed && <button className="ghost" onClick={() => attempt('offer', (x, me) => pullOffer(x, me, p.id))}>Pull his offer</button>}<Note k="offer" />
        </>
      )}
      {entry && pr && (
        <>
          <h3>Your board</h3>
          <div className="row">
            <label className="ctl-field">Priority<select value={entry.priority} onChange={(e) => mutate(() => { entry.priority = Number(e.target.value) as 1 | 2 | 3; })}><option value={1}>Must have</option><option value={2}>Want him</option><option value={3}>Backup plan</option></select></label>
            <label className="ctl-field">Lead recruiter<select value={entry.staffId ?? ''} onChange={(e) => mutate(() => { if (e.target.value) entry.staffId = e.target.value; else delete entry.staffId; })}><option value="">You</option>{staff.map((c) => <option key={c.id} value={c.id}>{c.firstName} {c.lastName} ({pr.regions[c.id] ?? 'anywhere'})</option>)}</select></label>
            <label className="ctl-field wide">Your notes<input value={entry.note} onChange={(e) => mutate(() => { entry.note = e.target.value; })} /></label>
          </div>
        </>
      )}
    </section>
  );
}

export function hoursLeftText(w: World, t: Team): string {
  if (!t.program) return '';
  const h = hoursLeft(w, t);
  return h <= 0 ? 'No recruiting hours left this week.' : `${h} staff hours left this week.`;
}

// ---------------- your own player ----------------

function OwnPanel({ w, t, p }: { w: World; t: Team; p: Player }) {
  const { attempt, openTalk, mutate, go } = useGame();
  const [sure, setSure] = useState(false);
  const pr = t.program;
  if (!pr) return <p className="muted">Your staff is getting settled. Move the clock a day to see his file.</p>;
  const rules = ruleSetFor(w, t);
  const read = moraleTarget(w, p);
  const inPortal = p.recruit?.kind === 'portal' && !p.recruit.withdrew;
  const deal = p.contract;
  const next = p.nextContract;
  const promises = pr.promises.filter((x) => x.playerId === p.id && x.status === 'open');
  const waiting = pr.pending.filter((x) => x.playerId === p.id);
  const ask = askingPrice(w, p, t);
  const ends = endorsements(w, p);
  const canReturn = !eligibilityDone(p, t.level);
  return (
    <section className="recruit-panel">
      <h2>In your program</h2>
      <p className="prose"><strong>{moraleWords(moraleOf(w, p))}.</strong> {read.reasons.slice(0, 3).map((r) => r.text).join(' ')} {pr.captains.includes(p.id) ? 'He is a team captain.' : ''}</p>
      <p className="muted">GPA {gpaOf(p).toFixed(2)}, {academicWords(p).toLowerCase()}. What matters to him: {listText(knownMotives(w, p))}.</p>
      {promises.length > 0 && <p className="prose">You promised: {promises.map((x) => PROMISE_TEXT[x.kind].toLowerCase()).join('; ')}.</p>}
      <div className="row">
        {waiting.map((x) => <button key={x.id} className="primary small-btn" onClick={() => openTalk(p.id, x.topic, x.id, x.data)}>He wants to talk</button>)}
        {topicsFor(w, t, p).map((x) => <button key={x.topic} className="ghost" onClick={() => openTalk(p.id, x.topic)}>{x.label}</button>)}
        <button className="ghost" onClick={() => attempt('own', (x, me) => toggleCaptain(x, me, p.id))}>{pr.captains.includes(p.id) ? 'Take away the captaincy' : 'Name him captain'}</button>
        {rules.redshirts && <button className="ghost" onClick={() => attempt('own', (x) => ({ ok: true, text: setRedshirt(x, t, p, !p.redshirting) }))}>{p.redshirting ? 'End the redshirt' : 'Redshirt him'}</button>}
        {p.waiver?.status === 'open' && <button className="primary small-btn" onClick={() => attempt('own', (x, me) => fileWaiver(x, me, p.id))}>Ask the NCAA for a waiver (3 hours)</button>}
        {p.visa && <button className="primary small-btn" onClick={() => attempt('own', (x, me) => pushVisa(x, me, p.id))}>Put the lawyer on his visa (2 hours)</button>}
        {!p.scholarship && rules.scholarships && <button className="ghost" onClick={() => attempt('own', (x, me) => giveScholarship(x, me, p.id))}>Give him a scholarship</button>}
      </div>
      <Note k="own" />

      <label className="ctl-field wide">Development focus
        <select value={p.focus ?? 'balanced'} onChange={(e) => mutate(() => { p.focus = e.target.value as DevFocus; })}>{FOCUSES.map((f) => <option key={f.id} value={f.id}>{f.name}: {f.blurb}</option>)}</select>
      </label>

      <h3>Money</h3>
      <p className="prose">
        {deal ? `He makes ${dollars(deal.amount)} this season from the ${deal.source === 'share' ? 'school' : 'collective'}${deal.years > 1 ? `, with ${deal.years - 1} more ${deal.years === 2 ? 'year' : 'years'} on the deal` : ', and the deal ends after it'}${deal.buyout ? ` and a ${dollars(deal.buyout)} buyout` : ''}${deal.review ? '. It is waiting on the clearinghouse' : ''}${deal.rejected ? '. The clearinghouse rejected it, so he is not being paid' : ''}.` : 'He has no contract with you this season.'} {dealExtras(deal)}{deal?.paid ? ` He earned ${dollars(deal.paid)} in bonuses.` : ''}
        {next ? ` Next season he is signed for ${dollars(next.amount)}${next.review ? ', pending review' : next.rejected ? ', but the clearinghouse rejected it' : ''}. ${dealExtras(next)}` : ''}
        {ends >= 5000 ? ` Endorsements bring in about ${dollars(ends)} more, and he counts it when he thinks about what he makes here.` : ''}
      </p>
      {(deal?.rejected || next?.rejected) && <DealForm team={t} player={p} start={(next?.rejected ? next : deal!).amount} button="Send him a new version" onSubmit={(terms) => attempt('deal', (x, me) => reworkDeal(x, me, p.id, terms))} />}
      {canReturn && !inPortal && !next?.rejected && (
        <>
          <p className="muted">{wantsLine(w, p, t)}</p>
          {ask >= 500 || t.level === 'D1' ? <DealForm key={p.id} team={t} player={p} start={next?.amount ?? 0} button={next ? 'Replace next season\'s deal' : 'Offer a deal for next season'} onSubmit={(terms) => attempt('deal', (x, me) => offerExtension(x, me, p.id, terms))} /> : null}
        </>
      )}
      <Note k="deal" />
      {inPortal && !p.recruit!.to && <><p className="prose">He is in the portal.</p><button className="ghost" onClick={() => attempt('back', (x, me) => welcomeBack(x, me, p.id))}>Ask him to come back</button></>}
      <Note k="back" />

      <h3>Dismissal</h3>
      {sure ? (
        <div className="row"><span>This can&apos;t be undone.</span>
          <button className="ghost danger" onClick={() => { mutate((x) => dismiss(x, t, p)); go({ page: 'myteam' }); }}>Yes, dismiss {p.firstName}</button>
          <button className="ghost" onClick={() => setSure(false)}>Keep him</button></div>
      ) : <button className="ghost" onClick={() => setSure(true)}>Dismiss him from the team</button>}
    </section>
  );
}
