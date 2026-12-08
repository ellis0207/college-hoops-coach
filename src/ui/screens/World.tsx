import { useMemo, useState } from 'react';
import type { Coach, ConferenceTier, Level, Player, Team, World } from '../../core/types';
import {
  describeAbility, describeCoach, describeFanMood, describePersonality, describePotential, describeProgram, describeStrengthsWeaknesses, heightString,
} from '../../core/describe';
import { Face } from '../Face';
import { Stars, TeamBadge, TeamLink, money, readableOn } from '../bits';
import { useGame } from '../store';
import { courtFor, describeAtmosphere, uniformsFor, type Uniform } from '../../data/branding';
import type { SchoolData } from '../../core/types';
import { ConfStandings, SeasonLine, TeamSeason } from './Season';

const TIER_LABEL: Record<ConferenceTier, string> = { power: 'Power conferences', high: 'Upper mid-majors', mid: 'Mid-majors', low: 'Low-majors' };
const ROLE_LABEL: Record<string, string> = { HC: 'Head coach', ASSOC: 'Associate head coach', AC: 'Assistant coach', DBO: 'Director of basketball operations', GM: 'General manager', ANALYST: 'Video and analytics', SC: 'Strength and conditioning' };
const fullName = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
const seasonLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;

const LEVELS: { id: Level; label: string; blurb: string }[] = [
  { id: 'D1', label: 'Division I', blurb: 'Division I programs' },
  { id: 'D2', label: 'Division II', blurb: 'Division II programs' },
  { id: 'D3', label: 'Division III', blurb: 'Division III programs' },
  { id: 'NAIA', label: 'NAIA', blurb: 'NAIA programs' },
  { id: 'JUCO', label: 'Junior college', blurb: 'NJCAA Division I junior colleges, grouped by region' },
];

export function Home() {
  const { world, go } = useGame();
  const w = world!;
  const [level, setLevel] = useState<Level>('D1');
  const { teamsByConf, confsByLevel } = useMemo(() => {
    const teamsByConf: Record<string, Team[]> = {};
    for (const t of Object.values(w.teams)) (teamsByConf[t.conferenceId] ??= []).push(t);
    const confsByLevel: Record<string, Record<string, string[]>> = {};
    for (const c of Object.values(w.conferences)) ((confsByLevel[c.level] ??= {})[c.tier] ??= []).push(c.id);
    return { teamsByConf, confsByLevel };
  }, [w]);
  const groups = confsByLevel[level] ?? {};
  const confCount = Object.values(groups).reduce((n, g) => n + g.length, 0);
  const teamCount = Object.values(groups).flat().reduce((n, cid) => n + (teamsByConf[cid]?.length ?? 0), 0);
  const info = LEVELS.find((l) => l.id === level)!;
  const tile = (cid: string) => {
    const c = w.conferences[cid];
    const teams = teamsByConf[cid] ?? [];
    return (
      <button key={cid} className="conf-tile" onClick={() => go({ page: 'conference', id: cid })}>
        <span className="conf-name">{c.short}</span>
        <span className="conf-badges">
          {teams.slice(0, 8).map((t) => <TeamBadge key={t.id} school={w.schools[t.schoolId]} size={18} />)}
        </span>
        <span className="conf-count">{teams.length} teams</span>
      </button>
    );
  };
  return (
    <div className="page">
      <h1 className="page-title">The {seasonLabel(w.season)} season</h1>
      <p className="lede">
        {Object.keys(w.teams).length.toLocaleString()} college programs across five levels. Pick a level, then a conference to look around.
      </p>
      <div className="level-tabs" role="tablist">
        {LEVELS.map((l) => (
          <button key={l.id} role="tab" aria-selected={l.id === level} className={l.id === level ? 'level-tab on' : 'level-tab'} onClick={() => setLevel(l.id)}>
            {l.label}
          </button>
        ))}
      </div>
      <p className="muted">{teamCount} {info.blurb} in {confCount} {level === 'JUCO' ? 'regions' : 'conferences'}.</p>
      {level === 'D1' ? (
        (['power', 'high', 'mid', 'low'] as ConferenceTier[]).map((tier) => (
          <section key={tier} className="tier">
            <h2>{TIER_LABEL[tier]}</h2>
            <div className="conf-grid">{(groups[tier] ?? []).map(tile)}</div>
          </section>
        ))
      ) : (
        <section className="tier">
          <div className="conf-grid">
            {Object.values(groups).flat().sort((a, b) => w.conferences[a].short.localeCompare(w.conferences[b].short, undefined, { numeric: true })).map(tile)}
          </div>
        </section>
      )}
    </div>
  );
}

export function ConferencePage({ id }: { id: string }) {
  const { world, go } = useGame();
  const w = world!;
  const c = w.conferences[id];
  const teams = Object.values(w.teams).filter((t) => t.conferenceId === id).sort((a, b) => w.schools[a.schoolId].short.localeCompare(w.schools[b.schoolId].short));
  return (
    <div className="page">
      <h1 className="page-title">{c.name}</h1>
      <p className="lede">{teams.length} members. {c.tourneyFormat !== 'none' && <>Tournament: {formatTourney(c.tourneyFormat)}. </>}{c.mediaDeal && <>TV partners: {c.mediaDeal}.</>}</p>
      {w.seasonState && <ConfStandings confId={id} />}
      <h2>Members</h2>
      <table className="table">
        <thead><tr><th>School</th><th>Location</th><th>Head coach</th><th>Arena</th></tr></thead>
        <tbody>
          {teams.map((t) => {
            const s = w.schools[t.schoolId];
            const hc = w.coaches[t.headCoachId];
            return (
              <tr key={t.id} className="clickable" onClick={() => go({ page: 'team', id: t.id })}>
                <td><span className="team-cell"><TeamBadge school={s} size={26} /><span><strong>{s.short}</strong> <span className="muted">{s.nickname}</span></span></span></td>
                <td>{s.city}, {s.state}</td>
                <td>{fullName(hc)}</td>
                <td>{s.arena.name} <span className="muted">({s.arena.capacity.toLocaleString()})</span></td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function formatTourney(f: string): string {
  const map: Record<string, string> = {
    'all-teams': 'every team qualifies', 'all-teams-15': 'all 15 top teams qualify', 'top-15': 'top 15 qualify', 'top-8': 'top eight qualify',
    'top-4': 'top four qualify', 'top-10': 'top 10 qualify', stepladder: 'stepladder bracket', 'all-teams-campus': 'every team, games on campus', 'top-8-campus': 'top eight, games on campus',
    'top-6': 'top six qualify', region: 'region tournament, winner goes to the national tournament',
  };
  return map[f] ?? f;
}

export function TeamPage({ id }: { id: string }) {
  const { world, go } = useGame();
  const w = world!;
  const t = w.teams[id];
  const s = w.schools[t.schoolId];
  const c = w.conferences[t.conferenceId];
  const hc = w.coaches[t.headCoachId];
  const ink = readableOn(s.colors.primary, s.colors.secondary);
  const roster = t.playerIds.map((pid) => w.players[pid]).sort(rosterSort);
  const staff = t.staffIds.map((cid) => w.coaches[cid]);
  const ad = w.admins[t.adId];
  const pres = w.admins[t.presidentId];
  const beat = Object.values(w.media).filter((m) => m.beatTeamIds.includes(id));

  return (
    <div className="page">
      <header className="team-hero" style={{ background: s.colors.primary, color: ink, borderColor: s.colors.secondary }}>
        <div className="team-hero-main">
          <span className="team-hero-conf">{c.short}</span>
          <h1 className="team-hero-name">{s.short}</h1>
          <span className="team-hero-nick">{s.nickname}</span>
        </div>
        <dl className="team-hero-facts">
          <div><dt>Home</dt><dd>{s.arena.name}, {s.arena.capacity.toLocaleString()} seats</dd></div>
          <div><dt>Campus</dt><dd>{s.city}, {s.state}{s.arena.altitudeFt >= 4000 ? `, ${s.arena.altitudeFt.toLocaleString()} ft up` : ''}</dd></div>
          <div><dt>History</dt><dd>{t.level === 'D1' ? historyLine(s.history) : 'Records for this level are still being gathered'}</dd></div>
        </dl>
      </header>

      <section className="two-col">
        <div>
          <h2>The program</h2>
          <p className="prose">{describeProgram(t, s)} {describeFanMood(t)}</p>
          <p className="prose muted">
            {s.type === 'public' ? 'Public' : 'Private'}{s.religion ? ` ${s.religion}` : ''} university, about {s.enrollment.toLocaleString()},000 students.
            {s.basketballPriority >= 4 ? ' Basketball is the main event here.' : s.basketballPriority <= 2 ? ' Football comes first on this campus.' : ''}
          </p>
        </div>
        <div className="coach-card clickable" onClick={() => go({ page: 'coach', id: hc.id })}>
          <Face face={hc.face} size={88} jersey={s.colors.primary} />
          <div>
            <h3>{fullName(hc)}</h3>
            <p className="muted">Head coach, {w.season - hc.birthYear} years old{hc.almaMater !== 'Unknown' ? `, played or studied at ${hc.almaMater}` : ''}</p>
            <p className="prose">{describeCoach(hc)}</p>
          </div>
        </div>
      </section>

      <p><button className="primary" onClick={() => go({ page: 'game', homeId: id })}>Play a game at {s.short}</button></p>

      <section className="look">
        <div>
          <h2>Uniforms</h2>
          <div className="uniforms">
            {uniformsFor(s).map((u) => (
              <figure key={u.name}>
                <Jersey u={u} />
                <figcaption>{u.name}</figcaption>
              </figure>
            ))}
          </div>
        </div>
        <div>
          <h2>The floor</h2>
          <Court s={s} />
          <p className="prose muted">{describeAtmosphere(s, t.level)}</p>
        </div>
      </section>

      {w.seasonState && <TeamSeason teamId={id} />}

      <h2>Roster</h2>
      <table className="table roster">
        <thead><tr><th></th><th>#</th><th>Player</th><th>Pos</th><th>Yr</th><th>Ht</th><th>Wt</th><th>Hometown</th><th>Recruiting rank</th></tr></thead>
        <tbody>
          {roster.map((p) => (
            <tr key={p.id} className="clickable" onClick={() => go({ page: 'player', id: p.id })}>
              <td className="face-cell"><Face face={p.face} size={34} jersey={s.colors.primary} /></td>
              <td>{p.jersey}</td>
              <td><strong>{fullName(p)}</strong>{p.walkOn && <span className="tag">walk-on</span>}{p.transferredFrom.length > 0 && <span className="tag">transfer</span>}</td>
              <td>{p.position}</td>
              <td>{p.classYear}{p.redshirted ? ' (RS)' : ''}</td>
              <td>{heightString(p.heightIn)}</td>
              <td>{p.weightLb}</td>
              <td>{hometownLine(p)}</td>
              <td><Stars n={p.stars} /></td>
            </tr>
          ))}
        </tbody>
      </table>

      <section className="two-col">
        <div>
          <h2>Staff</h2>
          <ul className="people">
            {staff.map((c2) => (
              <li key={c2.id} className="clickable" onClick={() => go({ page: 'coach', id: c2.id })}>
                <Face face={c2.face} size={40} jersey={s.colors.primary} />
                <span><strong>{fullName(c2)}</strong><br /><span className="muted">{ROLE_LABEL[c2.role]}{c2.specialty !== 'none' && c2.role !== 'SC' && c2.role !== 'GM' && c2.role !== 'ANALYST' ? `, ${c2.specialty.replace('-', ' ')}` : ''}</span></span>
              </li>
            ))}
          </ul>
        </div>
        <div>
          <h2>Administration and media</h2>
          <ul className="people">
            {[ad, pres].map((a) => (
              <li key={a.id}>
                <Face face={a.face} size={40} />
                <span><strong>{fullName(a)}</strong><br /><span className="muted">{a.role === 'AD' ? 'Athletic director' : 'University president'}</span></span>
              </li>
            ))}
            {t.boosterIds.map((bid) => w.admins[bid]).map((b) => (
              <li key={b.id}>
                <Face face={b.face} size={40} />
                <span><strong>{fullName(b)}</strong><br /><span className="muted">Booster</span></span>
              </li>
            ))}
            {beat.map((m) => (
              <li key={m.id}>
                <Face face={m.face} size={40} />
                <span><strong>{fullName(m)}</strong><br /><span className="muted">Beat writer, {w.mediaOutlets[m.outletId].name}</span></span>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </div>
  );
}

const POS_ORDER = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };
function rosterSort(a: Player, b: Player) {
  return POS_ORDER[a.position] - POS_ORDER[b.position] || a.jersey - b.jersey;
}

function historyLine(h: { ncaaAppearances: number; finalFours: number; titles: number }): string {
  if (h.ncaaAppearances === 0) return 'Still waiting on a first NCAA tournament trip';
  const parts = [`${h.ncaaAppearances} NCAA tournament ${h.ncaaAppearances === 1 ? 'trip' : 'trips'}`];
  if (h.finalFours) parts.push(`${h.finalFours} Final Four${h.finalFours > 1 ? 's' : ''}`);
  if (h.titles) parts.push(`${h.titles} national title${h.titles > 1 ? 's' : ''}`);
  return parts.join(', ');
}

function hometownLine(p: Player): string {
  return p.hometown.country === 'USA' ? `${p.hometown.city}, ${p.hometown.state}` : `${p.hometown.city}, ${p.hometown.country}`;
}

export function PlayerPage({ id }: { id: string }) {
  const { world } = useGame();
  const w = world!;
  const p = w.players[id];
  const team = p.teamId ? w.teams[p.teamId] : null;
  const school = team ? w.schools[team.schoolId] : null;
  const hs = w.highSchools[p.highSchoolId];
  const sw = describeStrengthsWeaknesses(p);
  const scout = team ? w.coaches[team.staffIds[0]] ?? w.coaches[team.headCoachId] : null;
  return (
    <div className="page narrow">
      <header className="player-head">
        <Face face={p.face} size={132} jersey={school?.colors.primary} />
        <div>
          <h1 className="page-title">{fullName(p)}</h1>
          <p className="lede">
            {p.position}, {heightString(p.heightIn)}, {p.weightLb} lbs. {p.status === 'hs' ? `High school class of ${p.gradYear}` : `${p.classYear}${p.redshirted ? ' (redshirted)' : ''}`}
            {school && <> at <TeamLink id={school.id} /></>}.
          </p>
          <p className="muted">From {hometownLine(p)}. {hs ? hs.name : ''}{hs?.aauProgramId ? `, plays travel ball for ${w.aau[hs.aauProgramId].name}` : ''}.</p>
          {p.transferredFrom.length > 0 && <p className="muted">Transferred from {p.transferredFrom.map((tid) => w.schools[tid]?.short ?? tid).join(', ')}.</p>}
          <p>Recruiting services: <Stars n={p.stars} /></p>
        </div>
      </header>
      {p.status === 'college' && w.seasonState && (
        <section>
          <h2>This season</h2>
          <SeasonLine line={w.seasonState.playerStats[id]} />
        </section>
      )}
      <article className="report">
        <h2>Scouting report</h2>
        {scout && <p className="byline">From {fullName(scout)}, {ROLE_LABEL[scout.role].toLowerCase()}</p>}
        <p>He projects as {describeAbility(p)}. {describePotential(p)}</p>
        <p>Best at {sw.strengths.join(' and ')}. Needs work on {sw.weaknesses.join(' and ')}.</p>
        <p>{describePersonality(p).join(' ')}</p>
        <p className="muted">Wingspan {heightString(p.wingspanIn)}.</p>
      </article>
    </div>
  );
}

export function CoachPage({ id }: { id: string }) {
  const { world } = useGame();
  const w = world!;
  const c: Coach = w.coaches[id];
  const school = c.teamId ? w.schools[c.teamId] : null;
  return (
    <div className="page narrow">
      <header className="player-head">
        <Face face={c.face} size={132} jersey={school?.colors.primary} />
        <div>
          <h1 className="page-title">{fullName(c)}</h1>
          <p className="lede">{ROLE_LABEL[c.role]}{school && <> at <TeamLink id={school.id} /></>}. {w.season - c.birthYear} years old.</p>
          {c.almaMater !== 'Unknown' && <p className="muted">Alma mater: {c.almaMater}.</p>}
          {c.role === 'HC' && c.careerWins + c.careerLosses > 0 && <p className="muted">Career record about {c.careerWins}-{c.careerLosses}.</p>}
          {c.salary > 0 && <p className="muted">Reported salary around {money(c.salary)}.</p>}
        </div>
      </header>
      <article className="report">
        <h2>Around the sport</h2>
        <p>{describeCoach(c)}</p>
        <p>Likes to play {c.style.tempo >= 14 ? 'fast' : c.style.tempo <= 6 ? 'slow and deliberate' : 'at a moderate pace'}, running a {c.style.offense} offense and a {c.style.defense} defense.</p>
      </article>
    </div>
  );
}

export function RecruitsPage() {
  const { world, go } = useGame();
  const w = world!;
  const years = [...new Set(Object.values(w.players).filter((p) => p.status === 'hs').map((p) => p.gradYear))].sort();
  const [year, setYear] = useState(years[0]);
  const [state, setState] = useState('');
  const list = useMemo(
    () => Object.values(w.players)
      .filter((p) => p.status === 'hs' && p.gradYear === year && (!state || (state === 'INTL' ? p.hometown.country !== 'USA' : p.hometown.state === state)))
      .sort((a, b) => b.stars - a.stars || a.lastName.localeCompare(b.lastName))
      .slice(0, 300),
    [w, year, state],
  );
  const states = [...new Set(Object.values(w.players).filter((p) => p.status === 'hs').map((p) => p.hometown.state).filter(Boolean))].sort();
  return (
    <div className="page">
      <h1 className="page-title">High school prospects</h1>
      <p className="lede">Star ratings come from the recruiting services. They are often right and sometimes badly wrong.</p>
      <div className="filters">
        <div className="segmented">
          {years.map((y) => <button key={y} className={y === year ? 'on' : ''} onClick={() => setYear(y)}>Class of {y}</button>)}
        </div>
        <label className="inline">
          From
          <select value={state} onChange={(e) => setState(e.target.value)}>
            <option value="">everywhere</option>
            <option value="INTL">outside the US</option>
            {states.map((s) => <option key={s} value={s}>{s}</option>)}
          </select>
        </label>
      </div>
      <table className="table">
        <thead><tr><th></th><th>Prospect</th><th>Pos</th><th>Ht</th><th>Hometown</th><th>School</th><th>Rating</th></tr></thead>
        <tbody>
          {list.map((p) => (
            <tr key={p.id} className="clickable" onClick={() => go({ page: 'player', id: p.id })}>
              <td className="face-cell"><Face face={p.face} size={34} /></td>
              <td><strong>{fullName(p)}</strong></td>
              <td>{p.position}</td>
              <td>{heightString(p.heightIn)}</td>
              <td>{hometownLine(p)}</td>
              <td>{w.highSchools[p.highSchoolId]?.name}</td>
              <td><Stars n={p.stars} /></td>
            </tr>
          ))}
        </tbody>
      </table>
      {list.length === 300 && <p className="muted">Showing the top 300.</p>}
    </div>
  );
}

export function MediaPage() {
  const { world } = useGame();
  const w: World = world!;
  const ROLE: Record<string, string> = { 'national-columnist': 'National columnists', 'tv-analyst': 'TV analysts', 'recruiting-writer': 'Recruiting writers', bracketologist: 'Bracketologists', podcaster: 'Podcasters', 'radio-host': 'Radio hosts' };
  const groups = Object.keys(ROLE).map((r) => ({ role: r, people: Object.values(w.media).filter((m) => m.role === r) }));
  return (
    <div className="page">
      <h1 className="page-title">Media</h1>
      <p className="lede">The people who will cover you. Every school also has its own beat writers, listed on the team page.</p>
      {groups.map((g) => (
        <section key={g.role}>
          <h2>{ROLE[g.role]}</h2>
          <ul className="people grid">
            {g.people.map((m) => (
              <li key={m.id}>
                <Face face={m.face} size={44} />
                <span><strong>{fullName(m)}</strong><br /><span className="muted">{w.mediaOutlets[m.outletId].name}, {styleWord(m.style)}</span></span>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

const styleWord = (s: string) => ({ measured: 'measured', 'hot-take': 'loves a hot take', analytical: 'numbers-driven', 'old-school': 'old-school', insider: 'well-sourced insider' }[s] ?? s);

function Jersey({ u }: { u: Uniform }) {
  return (
    <svg viewBox="0 0 80 90" width="80" height="90" role="img" aria-label={`${u.name} jersey`}>
      <path d="M22 4 L32 4 Q40 16 48 4 L58 4 L60 22 Q66 30 66 40 L66 86 L14 86 L14 40 Q14 30 20 22 Z" fill={u.jersey} stroke="rgba(0,0,0,.25)" />
      <path d="M32 4 Q40 16 48 4" fill="none" stroke={u.trim} strokeWidth="4" />
      <path d="M22 4 L20 22 Q14 30 14 40 M58 4 L60 22 Q66 30 66 40" fill="none" stroke={u.trim} strokeWidth="3" />
      <text x="40" y="62" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif" fontWeight="800" fontSize="28" fill={u.numbers} stroke={u.trim === u.numbers ? 'none' : u.trim} strokeWidth="0.8">23</text>
    </svg>
  );
}

function Court({ s }: { s: SchoolData }) {
  const c = courtFor(s);
  const ink = readableOn(c.paint);
  return (
    <svg className="court" viewBox="0 0 300 160" role="img" aria-label={`${s.short} home court`}>
      <rect x="0" y="0" width="300" height="160" fill={c.border} />
      <rect x="10" y="10" width="280" height="140" fill={c.woodColor} stroke="#fff" strokeWidth="1.5" />
      <rect x="10" y="57" width="52" height="46" fill={c.paint} stroke="#fff" strokeWidth="1.5" />
      <rect x="238" y="57" width="52" height="46" fill={c.paint} stroke="#fff" strokeWidth="1.5" />
      <path d="M10 22 L30 22 A62 62 0 0 1 30 138 L10 138" fill="none" stroke="#fff" strokeWidth="1.5" />
      <path d="M290 22 L270 22 A62 62 0 0 0 270 138 L290 138" fill="none" stroke="#fff" strokeWidth="1.5" />
      <line x1="150" y1="10" x2="150" y2="150" stroke="#fff" strokeWidth="1.5" />
      <circle cx="150" cy="80" r="22" fill={c.paint} stroke="#fff" strokeWidth="1.5" />
      <text x="150" y="84" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif" fontWeight="800" fontSize={c.centerText.length > 8 ? 7 : 10} fill={ink}>{c.centerText}</text>
      <text x="150" y="7.5" textAnchor="middle" fontFamily="Barlow Condensed, sans-serif" fontWeight="700" fontSize="6" fill={readableOn(c.border)}>{c.baselineText}</text>
    </svg>
  );
}
