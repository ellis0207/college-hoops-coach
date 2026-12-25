import { useMemo, useState } from 'react';
import type { Coach, ConferenceTier, Level, Player, Team } from '../../core/types';
import {
  describeAbility, describeCoach, describeFanMood, describePersonality, describePotential, describeProgram, describeStrengthsWeaknesses, heightString,
} from '../../core/describe';
import { Face } from '../Face';
import { Stars, TeamBadge, TeamLink, money, readableOn } from '../bits';
import { usePhotos, shrinkPhoto } from '../photos';
import { useGame } from '../store';
import { courtFor, describeAtmosphere, uniformsFor, type Uniform } from '../../data/branding';
import type { SchoolData } from '../../core/types';
import { knowledgeWords, readOn } from '../../roster/program';
import { offCourtTraits } from '../../roster/locker';
import { FormerPlayer } from '../roster/Draft';
import { PlayerPanels } from '../roster/PlayerPanels';
import { banText, canPlayOn } from '../../league/state';
import { closedNote, planned } from '../../league/programs';
import { comingAndGoing } from '../../league/realign';
import { openCase, caseWords } from '../../league/ncaa';
import { bondWith, bondWords, rivalWords, rivalsOf } from '../../media/bonds';
import { honorsOf } from '../../media/awards';
import { ConfStandings, SeasonLine, PlayerNumbers, TeamSeason } from './Season';

const TIER_LABEL: Record<ConferenceTier, string> = { power: 'Power conferences', high: 'Upper mid-majors', mid: 'Mid-majors', low: 'Low-majors' };
const ROLE_LABEL: Record<string, string> = { HC: 'Head coach', ASSOC: 'Associate head coach', AC: 'Assistant coach', DBO: 'Director of basketball operations', GM: 'General manager', ANALYST: 'Video and analytics', SC: 'Strength and conditioning', VIDEO: 'Video coordinator', TRAINER: 'Athletic trainer', ACADEMIC: 'Academic advisor', GA: 'Graduate assistant' };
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
      <ConfChanges id={id} />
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
  if (!t) return <GoneTeam id={id} />;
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

      <TeamNotices id={id} />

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
          <Face of={hc} face={hc.face} size={88} jersey={s.colors.primary} />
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
          <TeamRivals id={id} />
          <h2>Staff</h2>
          <ul className="people">
            {staff.map((c2) => (
              <li key={c2.id} className="clickable" onClick={() => go({ page: 'coach', id: c2.id })}>
                <Face of={c2} face={c2.face} size={40} jersey={s.colors.primary} />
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

/** A school that shut its team down, or one that has not started yet (1.21). */
function GoneTeam({ id }: { id: string }) {
  const { world } = useGame();
  const s = world!.schools[id];
  return <div className="page narrow"><h1 className="page-title">{s ? s.short : 'No team here'}</h1><p className="lede">{closedNote(world!, id)}</p></div>;
}

/** Bans, investigations and moves that are on the way. */
function TeamNotices({ id }: { id: string }) {
  const w = useGame().world!;
  const move = w.life?.moves.find((m) => m.teamId === id && (m.status === 'announced' || m.status === 'rumor'));
  const plan = planned(w, id);
  const kase = openCase(w, id);
  const notes = [
    !canPlayOn(w, id) && banText(w, id),
    kase && `The NCAA is looking into the program. ${caseWords(kase)}`,
    (w.life?.probation[id] ?? 0) >= w.season && `On NCAA probation through the ${seasonLabel(w.life!.probation[id])} season.`,
    move && (move.status === 'announced' ? `Joins the ${w.conferences[move.to]?.short} for the ${seasonLabel(move.season)} season.` : `There is talk of a move to the ${w.conferences[move.to]?.short}.`),
    plan?.text,
  ].filter((x): x is string => !!x);
  if (!notes.length) return null;
  return <ul className="notices">{notes.map((n) => <li key={n}>{n}</li>)}</ul>;
}

function TeamRivals({ id }: { id: string }) {
  const w = useGame().world!;
  const list = rivalsOf(w, id, 4);
  if (!list.length) return null;
  return <><h2>Rivals</h2><ul className="plain">{list.map((r) => <li key={r.id}><TeamLink id={r.id} />: {rivalWords(r.heat)}{r.file?.name ? ` The winner takes ${r.file.name}.` : ''}</li>)}</ul></>;
}

/** Who is on the way in and out of a league (1.19). */
function ConfChanges({ id }: { id: string }) {
  const w = useGame().world!;
  const { coming, going } = comingAndGoing(w, id);
  if (!coming.length && !going.length) return null;
  const row = (m: (typeof coming)[number], text: string) => <li key={m.id}><TeamLink id={m.teamId} /> {text} {seasonLabel(m.season)}.</li>;
  return <ul className="notices">{coming.map((m) => row(m, `joins from the ${w.conferences[m.from]?.short ?? 'lower levels'} for`))}{going.map((m) => row(m, `leaves for the ${w.conferences[m.to]?.short} in`))}</ul>;
}

/** Awards won, for players and coaches (13.19). */
export function Honors({ id }: { id: string }) {
  const w = useGame().world!;
  const list = honorsOf(w, id);
  if (!list.length) return null;
  return <section><h2>Awards</h2><ul className="plain">{list.map((h, i) => <li key={i}><strong>{h.award}</strong> <span className="muted">{seasonLabel(h.season)}</span></li>)}</ul></section>;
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
  useGame((g) => g.tick);
  const w = world!;
  const p = w.players[id];
  if (!p) return <><FormerPlayer id={id} /><Honors id={id} /></>;
  const team = p.teamId ? w.teams[p.teamId] : null;
  const school = team ? w.schools[team.schoolId] : null;
  const hs = w.highSchools[p.highSchoolId];
  const read = readOn(w, p);
  const sw = describeStrengthsWeaknesses(p, read);
  const me = w.seasonState?.followTeamId ? w.teams[w.seasonState.followTeamId] : null;
  const scout = me ? w.coaches[me.staffIds[0]] ?? w.coaches[me.headCoachId] : team ? w.coaches[team.staffIds[0]] ?? w.coaches[team.headCoachId] : null;
  const traits = offCourtTraits(p);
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
          <PlayerNumbers id={id} />
        </section>
      )}
      <article className="report">
        <h2>Scouting report</h2>
        {scout && <p className="byline">From {fullName(scout)}, {ROLE_LABEL[scout.role].toLowerCase()}</p>}
        <p>He projects as {describeAbility(p, read)}. {describePotential(p, read)}</p>
        <p>Best at {sw.strengths.join(' and ')}. Needs work on {sw.weaknesses.join(' and ')}.</p>
        <p>{describePersonality(p).join(' ')}</p>
        {(p.teamId === me?.id || read >= 12) && traits.length > 0 && <p>{traits.join('. ')}.</p>}
        <p className="muted">Wingspan {heightString(p.wingspanIn)}.{me && p.teamId !== me.id ? ` ${knowledgeWords(me.program?.scout[p.id] ?? 0)}` : ''}</p>
      </article>
      <Honors id={id} />
      <PlayerPanels p={p} />
    </div>
  );
}

/** Use your own picture for a coach (1.17). It never leaves this browser. */
function PhotoSwap({ name }: { name: string }) {
  const { byName, put } = usePhotos();
  const [msg, setMsg] = useState<string | null>(null);
  const pick = async (f: File | undefined) => {
    if (!f) return;
    try { setMsg(put(name, await shrinkPhoto(f)) ? null : 'This browser is out of room, so the picture lasts until you close the page.'); } catch (e) { setMsg((e as Error).message); }
  };
  return (
    <p className="photo-swap small">
      <label className="link">{byName[name] ? 'Change the photo' : 'Use your own photo'}<input type="file" accept="image/*" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ''; }} /></label>
      {byName[name] && <button className="link" onClick={() => { put(name, null); setMsg(null); }}>Go back to the drawing</button>}
      <span className="muted">{msg ?? 'Pictures stay in this browser.'}</span>
    </p>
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
        <Face of={c} face={c.face} size={132} jersey={school?.colors.primary} />
        <div>
          <h1 className="page-title">{fullName(c)}</h1>
          <p className="lede">{c.retired ? 'Retired' : c.teamId ? `${c.interim ? 'Interim head coach' : ROLE_LABEL[c.role]}` : 'Between jobs'}{school && <> at <TeamLink id={school.id} /></>}. {w.season - c.birthYear} years old.</p>
          {c.almaMater !== 'Unknown' && <p className="muted">Alma mater: {c.almaMater}.</p>}
          {c.careerWins + c.careerLosses > 0 && <p className="muted">Career record about {c.careerWins}-{c.careerLosses}.</p>}
          {c.salary > 0 && <p className="muted">Reported salary around {money(c.salary)}.</p>}
          <PhotoSwap name={fullName(c)} />
        </div>
      </header>
      <article className="report">
        <h2>Around the sport</h2>
        <p>{describeCoach(c)}</p>
        <p>Likes to play {c.style.tempo >= 14 ? 'fast' : c.style.tempo <= 6 ? 'slow and deliberate' : 'at a moderate pace'}, running a {c.style.offense} offense and a {c.style.defense} defense.</p>
      </article>
      {w.career?.user && c.role === 'HC' && !c.retired && c.id !== w.career.user.coachId && <article className="report spaced"><h2>You two</h2><p>{bondWords(bondWith(w, c.id))}</p></article>}
      <Honors id={id} />
      {(c.stops?.length || c.honors) && <Resume c={c} />}
    </div>
  );
}

/** Where a coach has been since this world began (12.19). */
function Resume({ c }: { c: Coach }) {
  const h = c.honors;
  const list = ([[h?.titles, 'national title', 'national titles'], [h?.finalFours, 'Final Four', 'Final Fours'], [h?.conf, 'league title', 'league titles'], [h?.tourneys, 'national tournament', 'national tournaments']] as [number | undefined, string, string][]).filter(([n]) => n).map(([n, one, many]) => `${n} ${n === 1 ? one : many}`);
  return (
    <>
      <h2>Resume</h2>
      {list.length > 0 && <p className="prose">Since this world began: {list.join(', ')}.</p>}
      {!!c.stops?.length && (
        <table className="table compact"><thead><tr><th>Years</th><th>School</th><th>Job</th><th>Record</th><th></th></tr></thead><tbody>
          {[...c.stops].reverse().map((s, i) => <tr key={i}><td>{s.from}{s.to === undefined ? ' to now' : s.to === s.from ? '' : ` to ${s.to}`}</td><td><TeamLink id={s.teamId} /></td><td>{ROLE_LABEL[s.role]}</td><td>{s.role === 'HC' && (s.w || s.l) ? `${s.w ?? 0}-${s.l ?? 0}` : ''}</td><td className="muted small">{s.left === 'fired' ? 'Let go' : s.left === 'retired' ? 'Retired' : ''}</td></tr>)}
        </tbody></table>
      )}
    </>
  );
}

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
