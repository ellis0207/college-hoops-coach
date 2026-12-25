import { useState } from 'react';
import type { CareerSeason, Philosophy, UserCareer, World } from '../../core/types';
import { BACKGROUNDS, COACH_TRAITS, CULTURES, EMPHASES, RECRUITING_WAYS, styleWords } from '../../career/create';
import { FEATS, FEAT_GROUPS, challengeById, challengeWords } from '../../career/feats';
import { resign, retire } from '../../career/jobs';
import { legacyParts, programRecord, scoreWords, winsList } from '../../career/legacy';
import { ageOf, an, last, name, userCoach, userTeam } from '../../career/people';
import { adWords, goalSideText, securityWords } from '../../career/security';
import { ageWords, archetype, loyaltyWords, reputationWords } from '../../career/skills';
import { coachingTree } from '../../career/staff';
import { dayKey, shortDate, longDate } from '../../season/calendar';
import { recordNow } from '../../season/standings';
import { Face } from '../Face';
import { RowFace, TeamBadge, TeamLink } from '../bits';
import { Note, dollars } from '../roster/shared';
import { useGame } from '../store';
import { PhilosophyPicker } from './Create';
import { Meetings } from './SceneBox';

const label = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
type Tab = 'now' | 'history' | 'tree' | 'records' | 'feats';
const TABS: { id: Tab; label: string }[] = [{ id: 'now', label: 'Right now' }, { id: 'history', label: 'Career history' }, { id: 'tree', label: 'Coaching tree and players' }, { id: 'records', label: 'All-time lists' }, { id: 'feats', label: 'Achievements' }];

export function CareerPage({ tab: first }: { tab?: Tab }) {
  const { world, go } = useGame();
  useGame((s) => s.tick);
  const w = world!;
  const u = w.career?.user;
  const c = userCoach(w);
  const [tab, setTab] = useState<Tab>(first ?? (u?.status === 'retired' ? 'history' : 'now'));
  if (!u || !c) return <div className="page"><h1 className="page-title">Career</h1><p className="lede">You have not made a coach yet.</p><button className="primary" onClick={() => go({ page: 'create' })}>Create your coach</button></div>;
  const t = userTeam(w);
  const kind = archetype(u, c);
  return (
    <div className="page">
      <header className="player-head">
        <Face of={c} face={c.face} size={132} jersey={t ? w.schools[t.schoolId].colors.primary : undefined} />
        <div>
          <h1 className="page-title">{name(c)}</h1>
          <p className="lede">{u.status === 'retired' ? 'Retired' : t ? <>Head coach at <TeamLink id={t.id} /></> : 'Between jobs'}. {ageOf(w, c)} years old, {reputationWords(c)}.</p>
          <p className="muted">{c.careerWins}-{c.careerLosses} as a head coach. {dollars(Math.round(u.earnings))} earned. From {c.hometown.city}, {c.hometown.state}. Went to {c.almaMater}.</p>
          <p><strong>{an(/^(X|CEO)/.test(kind.name) ? kind.name : kind.name.toLowerCase()).replace(/^./, (x) => x.toUpperCase())}.</strong> {kind.text}</p>
        </div>
      </header>
      {u.verdict && <Verdict u={u} />}
      <div className="level-tabs" role="tablist">{TABS.filter((x) => x.id !== 'now' || u.status !== 'retired').map((x) => <button key={x.id} role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'level-tab on' : 'level-tab'} onClick={() => setTab(x.id)}>{x.label}</button>)}</div>
      {tab === 'now' && <Now w={w} u={u} />}
      {tab === 'history' && <History w={w} u={u} />}
      {tab === 'tree' && <Tree w={w} />}
      {tab === 'records' && <Records w={w} />}
      {tab === 'feats' && <Achievements w={w} />}
    </div>
  );
}

function Now({ w, u }: { w: World; u: UserCareer }) {
  const { act, go, mutate } = useGame();
  const c = userCoach(w)!;
  const t = userTeam(w);
  const [sure, setSure] = useState<'resign' | 'retire' | null>(null);
  const [edit, setEdit] = useState<Philosophy | null>(null);
  const k = u.contract;
  const open = u.promises.filter((p) => p.status === 'open');
  const find = <T extends { id: string; name: string }>(l: T[], id: string) => l.find((x) => x.id === id)?.name ?? '';
  const changed = u.philosophyChanged === w.season;
  return (
    <>
      <Meetings />
      <section className="two-col">
        <div>
          {t && (
            <>
              <h2>What people are saying</h2>
              <p className="prose">{securityWords(w)}</p>
              <p className="prose">{adWords(w)}</p>
            </>
          )}
          <p className="prose">{loyaltyWords(u.loyalty)} {ageWords(ageOf(w, c))}</p>
          {u.goal && t && (<><h2>What {last(w.admins[t.adId])} expects</h2><p className="prose">{u.goal.text} {goalSideText(u.goal)}</p></>)}
          <h2>Promises</h2>
          <ul className="plain">{open.map((p, i) => <li key={i}><strong>{p.by === 'you' ? 'You said:' : 'The school said:'}</strong> {p.text} <span className="muted small">By the end of {label(p.season)}.</span></li>)}{!open.length && <li className="muted">None open, in either direction.</li>}</ul>
        </div>
        <div>
          <h2>Your contract</h2>
          {k && t ? (
            <>
              <dl className="facts">
                <dt>Salary</dt><dd>{dollars(k.salary)} a year</dd>
                <dt>Length</dt><dd>{k.years} {k.years === 1 ? 'season' : 'seasons'} left</dd>
                <dt>If you leave</dt><dd>You owe {dollars(k.buyout)}</dd>
                <dt>If they fire you</dt><dd>They owe {Math.round(k.guarantee * 100)}% of what is left</dd>
                <dt>Bonuses</dt><dd>League title {dollars(k.bonus.conf)}, tournament {dollars(k.bonus.tourney)}, Final Four {dollars(k.bonus.finalFour)}, championship {dollars(k.bonus.title)}</dd>
                {k.nil > 0 && <><dt>Player money</dt><dd>{dollars(k.nil)} more a year</dd></>}
              </dl>
              <button className="ghost" onClick={() => go({ page: 'jobs' })}>Extensions, agents and other jobs</button>
            </>
          ) : <p className="prose">You do not have one. <button className="link" onClick={() => go({ page: 'jobs' })}>See who is hiring</button></p>}
          <h2>How you coach</h2>
          <p className="prose">{find(RECRUITING_WAYS, u.philosophy.recruiting)} in recruiting, {find(CULTURES, u.philosophy.culture).toLowerCase()} culture, {find(EMPHASES, u.philosophy.emphasis).toLowerCase()} emphasis. On the floor: {styleWords(c)}.</p>
          <p className="muted small">{find(BACKGROUNDS, u.background)}. Known as {u.traits.map((x) => find(COACH_TRAITS, x).toLowerCase()).join(', ')}.</p>
          <button className="ghost" disabled={changed} onClick={() => setEdit({ ...u.philosophy })}>{changed ? 'You already changed it this season' : 'Change your philosophy'}</button>
        </div>
      </section>
      {edit && (
        <section className="report spaced">
          <PhilosophyPicker value={edit} onChange={setEdit} />
          <p className="muted">You can change this once a season. Your players will notice.</p>
          <p className="row"><button className="primary small-btn" onClick={() => { mutate(() => { if (JSON.stringify(edit) !== JSON.stringify(u.philosophy)) { u.philosophy = edit; u.philosophyChanged = w.season; if (t?.program) t.program.chemistry = Math.max(0, t.program.chemistry - 4); } }); setEdit(null); }}>This is who we are now</button><button className="ghost" onClick={() => setEdit(null)}>Never mind</button></p>
        </section>
      )}
      <h2>Moving on</h2>
      {sure ? (
        <div className="ctl-msg bad">
          <p>{sure === 'resign' ? `Resign${k?.buyout ? '? You are not taking another job, so no buyout is due, but the paychecks stop today.' : '? The paychecks stop today.'}` : 'Retire for good? Your career ends here and the Hall of Fame votes. There is no coming back.'}</p>
          <p className="row"><button className="ghost danger" onClick={() => { act('leave', (x) => (sure === 'resign' ? resign(x) : (retire(x, 'retired'), { ok: true, text: 'You retired from coaching.' }))); setSure(null); go({ page: sure === 'resign' ? 'jobs' : 'career', ...(sure === 'retire' ? { tab: 'history' as const } : {}) } as Parameters<typeof go>[0]); }}>{sure === 'resign' ? 'Yes, resign' : 'Yes, retire'}</button><button className="ghost" onClick={() => setSure(null)}>Stay</button></p>
        </div>
      ) : <p className="row">{t && <button className="ghost" onClick={() => setSure('resign')}>Resign</button>}<button className="ghost" onClick={() => setSure('retire')}>Retire</button></p>}
      <Note k="leave" />
    </>
  );
}

const trophies = (s: CareerSeason) => [s.title && 'National champions', s.confTitle && 'League champions', s.confTourney && 'Conference tournament champions'].filter(Boolean) as string[];

function History({ w, u }: { w: World; u: UserCareer }) {
  const t = userTeam(w);
  const now = t ? recordNow(w, t.id) : null;
  const won = u.seasons.flatMap((s) => trophies(s).map((x) => ({ x, s })));
  const rec = t ? programRecord(w, t.id) : null;
  const mine = t ? u.seasons.filter((s) => s.teamId === t.id).reduce((a, s) => a + s.w, 0) : 0;
  return (
    <>
      <h2>Trophy case</h2>
      {won.length ? <ul className="trophies">{won.map(({ x, s }, i) => <li key={i} className={x === 'National champions' ? 'big' : ''} style={{ borderTopColor: w.schools[s.teamId]?.colors.primary }}><strong>{x}</strong><span>{w.schools[s.teamId]?.short}, {label(s.season)}</span></li>)}</ul> : <p className="muted">{u.status === 'retired' ? 'Empty.' : 'Empty for now. There is a light in it, though.'}</p>}
      <h2>Season by season</h2>
      {u.seasons.length ? (
        <table className="table compact">
          <thead><tr><th>Season</th><th>School</th><th>Record</th><th>League</th><th>Finish</th><th>AP</th><th>Postseason</th><th>Drafted</th><th>Salary</th></tr></thead>
          <tbody>{u.seasons.map((s, i) => <tr key={i}><td>{label(s.season)}{s.partial ? ' (part)' : ''}</td><td><TeamLink id={s.teamId} /></td><td>{s.w}-{s.l}{s.vacated && <span className="muted small"> (was {s.vacated}, vacated)</span>}</td><td>{s.cw}-{s.cl}</td><td>{s.place ? ord(s.place) : ''}</td><td>{s.ap ?? ''}</td><td className="small">{[s.post, ...trophies(s).filter((x) => x !== 'National champions')].join('. ')}</td><td>{s.drafted || ''}</td><td>{dollars(s.salary)}</td></tr>)}</tbody>
        </table>
      ) : <p className="muted">{now && now.w + now.l ? `Your first season is under way: ${now.w}-${now.l}.` : 'Your first season has not started.'}</p>}
      <section className="two-col">
        <div>
          <h2>Timeline</h2>
          <ol className="timeline">{[...u.timeline].reverse().map((x, i) => <li key={i} className={x.big ? 'big' : ''}><span className="muted small">{longDate(x.day)}</span><br />{x.text}</li>)}</ol>
        </div>
        <div>
          {u.status !== 'retired' && <><h2>If it ended today</h2><p className="prose">{scoreWords(legacyParts(w, u).reduce((a, p) => a + p.points, 0))}</p></>}
          {t && rec && <><h2>Chasing history at {w.schools[t.schoolId].short}</h2><p className="prose">{mine > rec.wins ? `You have more wins here than any coach since this world began: ${mine}.` : `${rec.name} holds the mark since this world began with ${rec.wins} wins. You have ${mine} from finished seasons.`}</p></>}
          <h2>Recruits and players</h2>
          <p className="prose">{u.recruits.five} five-stars and {u.recruits.four} four-stars signed.</p>
        </div>
      </section>
    </>
  );
}
const ord = (n: number) => { const s = ['th', 'st', 'nd', 'rd']; const v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };

function Verdict({ u }: { u: UserCareer }) {
  const v = u.verdict!;
  return (
    <section className={v.hallOfFame ? 'verdict in' : 'verdict'}>
      <h2>{v.hallOfFame ? 'Hall of Fame' : 'The Hall of Fame vote: not this time'}</h2>
      <p>{v.votes} of {v.voters} voters said yes, {shortDate(v.day)}, {v.day.slice(0, 4)}. {Math.ceil(v.voters * 0.75)} were needed.</p>
      <p className="verdict-line">{scoreWords(v.score)}</p>
      <table className="table compact"><thead><tr><th>What counted</th><th></th><th>Legacy points</th></tr></thead><tbody>{v.parts.map((p) => <tr key={p.label}><td>{p.label}</td><td>{p.detail}</td><td>{p.points}</td></tr>)}<tr className="current"><td><strong>Legacy score</strong></td><td></td><td><strong>{v.score}</strong></td></tr></tbody></table>
      {v.quotes.map((q) => <blockquote key={q.name}>{q.text}<cite>{q.name}{q.outlet ? `, ${q.outlet}` : ''}</cite></blockquote>)}
    </section>
  );
}

function Tree({ w }: { w: World }) {
  const go = useGame((s) => s.go);
  const tree = coachingTree(w);
  const pros = Object.entries(w.roster?.pros ?? {}).filter(([, p]) => p.yours);
  return (
    <section className="two-col">
      <div>
        <h2>Coaches who worked for you</h2>
        {tree.length ? <table className="table compact"><thead><tr><th>Coach</th><th>Now</th><th>Record</th></tr></thead><tbody>{tree.map((x) => <tr key={x.c.id}><td><button className="link" onClick={() => go({ page: 'coach', id: x.c.id })}>{name(x.c)}</button></td><td>{x.now}</td><td>{x.record}{x.titles ? `, ${x.titles} ${x.titles === 1 ? 'title' : 'titles'}` : ''}</td></tr>)}</tbody></table> : <p className="prose">Nobody yet. When your assistants get head coaching jobs, they show up here.</p>}
      </div>
      <div>
        <h2>Players you sent to the pros</h2>
        {pros.length ? <ul className="plain">{pros.slice(-40).reverse().map(([id, p]) => <li key={id}><button className="link" onClick={() => go({ page: 'draft' })}>{p.name}</button> <span className="muted small">{p.pick ? `pick ${p.pick}` : 'undrafted'}</span></li>)}</ul> : <p className="prose">Nobody yet.</p>}
      </div>
    </section>
  );
}

function Achievements({ w }: { w: World }) {
  const got = w.feats?.earned ?? {};
  const ch = w.feats?.challenge;
  const def = ch && challengeById(ch.id);
  return (
    <>
      {ch && def && (
        <section className={`report challenge ${ch.status}`}>
          <h2>{ch.status === 'won' ? 'Challenge complete' : ch.status === 'lost' ? 'Challenge over' : 'Your challenge'}: {def.name}</h2>
          <p>{def.goal}</p>
          <p><strong>{challengeWords(w)}</strong></p>
        </section>
      )}
      <p className="lede">{Object.keys(got).length} of {FEATS.length} earned.</p>
      {FEAT_GROUPS.map((g) => (
        <section key={g.id}>
          <h2>{g.label}</h2>
          <ul className="feats">{FEATS.filter((f) => f.group === g.id).map((f) => <li key={f.id} className={got[f.id] ? 'got' : ''}><strong>{f.name}</strong><span>{f.text}</span>{got[f.id] && <em>{longDate(got[f.id])}</em>}</li>)}</ul>
        </section>
      ))}
    </>
  );
}

function Records({ w }: { w: World }) {
  const go = useGame((s) => s.go);
  const me = w.userCoachId;
  const [all, setAll] = useState(false);
  const t = userTeam(w);
  const list = winsList(w, all ? undefined : t?.level ?? 'D1');
  const mine = list.findIndex((c) => c.id === me);
  const row = (i: number) => { const c = list[i]; return <tr key={c.id} className={c.id === me ? 'current' : ''}><td>{i + 1}</td><td><button className="link with-face" onClick={() => go({ page: 'coach', id: c.id })}><RowFace p={c} />{name(c)}</button></td><td>{c.teamId ? <span className="team-cell"><TeamBadge school={w.schools[c.teamId]} size={20} />{w.schools[c.teamId].short}</span> : c.retired ? 'Retired' : ''}</td><td>{c.careerWins}-{c.careerLosses}</td></tr>; };
  return (
    <>
      <h2>Most career wins</h2>
      <label className="ctl-check"><input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} /> Every level, and coaches who have retired</label>
      <table className="table compact spaced"><thead><tr><th></th><th>Coach</th><th>School</th><th>Record</th></tr></thead><tbody>{list.slice(0, 25).map((_, i) => row(i))}{mine >= 25 && row(mine)}</tbody></table>
      <p className="muted small">Records from before {label(Math.min(w.season, w.career?.user?.started ?? w.season))} are approximate. Today is {longDate(dayKey(w.date))}.</p>
    </>
  );
}
