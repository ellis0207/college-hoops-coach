import { useState } from 'react';
import type { Coach, StaffRole, StaffSpecialty, Team, World } from '../../core/types';
import { payroll } from '../../career/dept';
import { ageOf, name } from '../../career/people';
import { ROLE_JOB, ROLE_NAME, ROLE_ORDER, SPECIALTIES, candidates, fireStaff, hireStaff, interviewStaff, openSlots, personalityNotes, poolLeft, relWords, reworkStaff, slots, specialtyName, staffAsk, staffBuyout, staffMeal, staffRead, staffRel, staffRoomWords } from '../../career/staff';
import { Face } from '../Face';
import { NeedTeam, Note, dollars, useProgram } from '../roster/shared';
import { useGame } from '../store';

const floor = (r: StaffRole) => r === 'ASSOC' || r === 'AC';

/** Your staff: who they are, what they do, and who you could hire (10.01-10.13). */
export function StaffPage() {
  const { w, t } = useProgram();
  const { act, mutate } = useGame();
  const [open, setOpen] = useState<string | null>(null);
  const [role, setRole] = useState<StaffRole | null>(null);
  const u = w.career?.user;
  if (!t || !u) return <NeedTeam title="Staff" />;
  const left = poolLeft(w, t);
  const staff = t.staffIds.map((id) => w.coaches[id]).filter(Boolean).sort((a, b) => ROLE_ORDER.indexOf(a.role) - ROLE_ORDER.indexOf(b.role));
  const pr = t.program;
  return (
    <div className="page">
      <h1 className="page-title">Staff</h1>
      <p className="lede">{staffRoomWords(u.staffChemistry)}</p>
      <p>Salaries this year: {dollars(payroll(w, t))}. {left >= 0 ? `${dollars(left)} left in the pool.` : `You are ${dollars(-left)} over the pool, so nobody new can come in.`}{u.deadMoney > 0 ? ` That counts ${dollars(u.deadMoney)} owed to people you let go.` : ''}</p>
      <div className="row"><button className="ghost" onClick={() => act('staff', staffMeal)}>Take the staff to dinner (2 hours)</button></div>
      <Note k="staff" />
      <table className="table compact spaced">
        <thead><tr><th></th><th>Name</th><th>Job</th><th>How good</th><th>How you get along</th><th>Pay</th><th>Years</th><th></th></tr></thead>
        <tbody>
          {staff.map((c) => <StaffRow key={c.id} w={w} t={t} c={c} open={open === c.id} onOpen={() => setOpen(open === c.id ? null : c.id)} />)}
          {ROLE_ORDER.flatMap((r) => Array.from({ length: Math.max(0, openSlots(w, t, r)) }, (_, i) => (
            <tr key={`${r}${i}`}><td></td><td className="muted">Open</td><td>{ROLE_NAME[r]}</td><td className="small" colSpan={4}>{ROLE_JOB[r]}</td><td><button className="ghost tiny" onClick={() => setRole(role === r ? null : r)}>{role === r ? 'Close search' : 'Find someone'}</button></td></tr>
          )))}
        </tbody>
      </table>
      {role && (slots(w, t)[role] ?? 0) > 0 && openSlots(w, t, role) > 0 && <Search key={role} w={w} t={t} role={role} left={left} />}
      <h2>Who handles what</h2>
      <p className="muted">The better the person, the better the job they do. Practice, gameplans and recruiting hours have their own switches on the Strategy and Recruiting pages.</p>
      <div className="ctl-checks">
        {pr && <label className="ctl-check"><input type="checkbox" checked={pr.delegate.recruiting} onChange={(e) => mutate(() => { pr.delegate.recruiting = e.target.checked; })} /> The staff runs recruiting</label>}
        {pr && <label className="ctl-check"><input type="checkbox" checked={pr.delegate.contracts} onChange={(e) => mutate(() => { pr.delegate.contracts = e.target.checked; })} /> The front office negotiates with returning players</label>}
        {pr && <label className="ctl-check"><input type="checkbox" checked={pr.delegate.locker} onChange={(e) => mutate(() => { pr.delegate.locker = e.target.checked; })} /> The staff handles discipline</label>}
        {t.strategy && <label className="ctl-check"><input type="checkbox" checked={t.strategy.practice.delegate} onChange={(e) => mutate(() => { t.strategy!.practice.delegate = e.target.checked; })} /> The staff plans practice</label>}
        <label className="ctl-check"><input type="checkbox" checked={u.delegate.film} onChange={(e) => mutate(() => { u.delegate.film = e.target.checked; })} /> The video coordinator prepares film on every opponent</label>
        <label className="ctl-check"><input type="checkbox" checked={u.delegate.grades} onChange={(e) => mutate(() => { u.delegate.grades = e.target.checked; })} /> The academic advisor stays on top of grades</label>
      </div>
    </div>
  );
}

function StaffRow({ w, t, c, open, onOpen }: { w: World; t: Team; c: Coach; open: boolean; onOpen: () => void }) {
  const { act, go } = useGame();
  const [pay, setPay] = useState(String(c.salary));
  const [years, setYears] = useState(Math.max(2, c.contractYears));
  const [role, setRole] = useState<StaffRole>(c.role);
  const [spec, setSpec] = useState<StaffSpecialty>(c.specialty);
  const [sure, setSure] = useState(false);
  const read = staffRead(w, c);
  const n = Math.round(Number(pay.replace(/[^0-9]/g, '')) || 0);
  const canBe = ROLE_ORDER.filter((r) => r === c.role || (floor(c.role) ? r === 'ASSOC' || r === 'AC' : c.role === 'GA' ? r === 'AC' || r === 'VIDEO' || r === 'DBO' : c.role === 'DBO' || c.role === 'VIDEO' ? r === 'AC' : false));
  return (
    <>
      <tr className={open ? 'current' : ''}>
        <td className="face-cell"><Face of={c} face={c.face} size={34} jersey={w.schools[t.schoolId].colors.primary} /></td>
        <td><button className="link-plain" onClick={() => go({ page: 'coach', id: c.id })}><strong>{name(c)}</strong></button> <span className="muted small">{ageOf(w, c)}</span></td>
        <td>{ROLE_NAME[c.role]}{floor(c.role) && c.specialty !== 'none' ? <span className="muted small">, {specialtyName(c.specialty).toLowerCase()}</span> : null}</td>
        <td className="small">{read.grade}</td><td className="small">{relWords(staffRel(w, c.id))}</td><td>{dollars(c.salary)}</td><td>{c.contractYears}</td>
        <td><button className="ghost tiny" aria-expanded={open} onClick={onOpen}>{open ? 'Close' : 'Manage'}</button></td>
      </tr>
      {open && (
        <tr><td colSpan={8}>
          <p className="prose">{[...new Set([...read.notes, ...personalityNotes(c)])].join(' ')}</p>
          <div className="row">
            <label className="ctl-field">Salary<input inputMode="numeric" value={pay} onChange={(e) => setPay(e.target.value)} /></label>
            <label className="ctl-field">Seasons<select value={years} onChange={(e) => setYears(Number(e.target.value))}>{[1, 2, 3, 4].map((x) => <option key={x}>{x}</option>)}</select></label>
            {canBe.length > 1 && <label className="ctl-field">Job<select value={role} onChange={(e) => setRole(e.target.value as StaffRole)}>{canBe.map((r) => <option key={r} value={r}>{ROLE_NAME[r]}</option>)}</select></label>}
            {floor(role) && <label className="ctl-field">Specialty<select value={spec} onChange={(e) => setSpec(e.target.value as StaffSpecialty)}>{spec === 'none' && <option value="none">None</option>}{SPECIALTIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
          </div>
          <p className="row"><button className="primary small-btn" onClick={() => act('staff', (x) => reworkStaff(x, c.id, n, years, role, floor(role) ? spec : c.specialty))}>Offer this deal</button>
            {sure ? <><button className="ghost danger" onClick={() => { act('staff', (x) => fireStaff(x, c.id)); setSure(false); }}>Yes, let {c.lastName} go</button><button className="ghost" onClick={() => setSure(false)}>Never mind</button></> : <button className="ghost" onClick={() => setSure(true)}>Let go{staffBuyout(c) ? ` (costs ${dollars(staffBuyout(c))})` : ''}</button>}</p>
        </td></tr>
      )}
    </>
  );
}

function Search({ w, t, role, left }: { w: World; t: Team; role: StaffRole; left: number }) {
  const { act } = useGame();
  const u = w.career!.user!;
  const list = candidates(w, role);
  return (
    <section className="recruit-panel">
      <h2>{ROLE_NAME[role]} search</h2>
      <p className="muted">{ROLE_JOB[role]} New names come in every few weeks. An hour together tells you what someone is like.</p>
      <Note k="hire" />
      <div className="candidate-grid">{list.map((c) => <Candidate key={c.id} w={w} t={t} c={c} role={role} left={left} met={!!u.interviewed[c.id]} onMeet={() => act('hire', (x) => interviewStaff(x, c.id))} />)}</div>
      {!list.length && <p className="muted">Nobody has applied. Try again in a couple of weeks.</p>}
    </section>
  );
}

function Candidate({ w, t, c, role, left, met, onMeet }: { w: World; t: Team; c: Coach; role: StaffRole; left: number; met: boolean; onMeet: () => void }) {
  const { act } = useGame();
  const ask = staffAsk(w, c, role, t);
  const [pay, setPay] = useState(String(ask));
  const [years, setYears] = useState(2);
  const [spec, setSpec] = useState<StaffSpecialty>(c.specialty === 'none' ? 'recruiting' : c.specialty);
  const read = staffRead(w, c, role);
  const n = Math.round(Number(pay.replace(/[^0-9]/g, '')) || 0);
  return (
    <article className="candidate">
      <div className="talk-head"><Face of={c} face={c.face} size={64} /><div><strong>{name(c)}</strong><p className="muted small">{ageOf(w, c)} years old. {c.teamId ? `${ROLE_NAME[c.role]} at ${w.schools[w.teams[c.teamId].schoolId].short}.` : 'Available now.'}{c.hometown.state ? ` From ${c.hometown.city}, ${c.hometown.state}.` : ''}</p></div></div>
      <p className="small"><strong>{read.grade}.</strong> {[...new Set([...read.notes, ...(met ? personalityNotes(c) : [])])].join(' ')}</p>
      <p className="small">Wants about {dollars(ask)}.{ask > left ? ' More than your pool has left.' : ''}</p>
      <div className="row">
        <label className="ctl-field">Salary<input inputMode="numeric" value={pay} onChange={(e) => setPay(e.target.value)} /></label>
        <label className="ctl-field">Seasons<select value={years} onChange={(e) => setYears(Number(e.target.value))}>{[1, 2, 3, 4].map((x) => <option key={x}>{x}</option>)}</select></label>
        {floor(role) && <label className="ctl-field">Specialty<select value={spec} onChange={(e) => setSpec(e.target.value as StaffSpecialty)}>{SPECIALTIES.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}
      </div>
      <div className="row"><button className="primary small-btn" onClick={() => act('hire', (x) => hireStaff(x, c.id, role, n, years, floor(role) ? spec : undefined))}>Offer the job</button>{!met && <button className="ghost" onClick={onMeet}>Interview (1 hour)</button>}</div>
    </article>
  );
}
