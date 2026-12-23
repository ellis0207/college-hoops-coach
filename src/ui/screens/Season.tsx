import { useEffect, useMemo, useState } from 'react';
import type { Level, Poll, SchedGame, SeasonState, Tourney, World } from '../../core/types';
import { addDays, dayKey, hourIndex, hourText, longDate, parseKey, seasonCalendar, shortDate } from '../../season/calendar';
import { GAME_HOURS } from '../../season/schedule';
import { STAT_KEYS } from '../../season/season';
import { confStandings, confWl, recordOf, teamGames, wl } from '../../season/standings';
import { apRank, resume } from '../../season/ratings';
import { attendance } from '../../career/dept';
import { Meetings } from '../career/SceneBox';
import { RowFace, TeamBadge, TeamLink, readableOn } from '../bits';
import { SchoolPicker } from '../SchoolPicker';
import { useGame } from '../store';
import { GameView } from './Game';
import { Bubble } from '../media/Media';
import { OfficeNews } from '../media/News';
import { PressWaiting } from '../media/PressBox';
import { Note } from '../roster/shared';
import { LiveButton } from './Live';
import { onOff, playerRates, seasonLineups, seasonZones, teamRates, type PlayerRates, type TeamRates } from '../../season/analytics';
import { LineupTable, ShotZones, ZoneTable, minutes, pct1, signed } from '../Charts';

/* Season screens (Phase 3): office hub, inbox, scoreboard, rankings, brackets, stats, box scores. */

const seasonLabel = (y: number) => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
const LEVEL_NAME: Record<Level, string> = { D1: 'Division I', D2: 'Division II', D3: 'Division III', NAIA: 'NAIA', JUCO: 'Junior college' };
const S = Object.fromEntries(STAT_KEYS.map((k, i) => [k, i])) as Record<(typeof STAT_KEYS)[number], number>;

function useSeason(): { w: World; st: SeasonState } {
  const { world } = useGame();
  useGame((s) => s.tick);
  return { w: world!, st: world!.seasonState! };
}

/** Tipped off but not final yet. */
const isLive = (w: World, g: SchedGame) => {
  if (g.result) return false;
  const now = hourIndex(w.date);
  const tip = hourIndex({ ...parseKey(g.day), hour: g.hour });
  return now >= tip && now < tip + GAME_HOURS;
};

const name = (w: World, id: string) => w.schools[id]?.short ?? 'TBD';

/** "No. 4 Duke" when ranked in the latest AP poll. */
function RankedLink({ id, st }: { id: string; st: SeasonState }) {
  const r = id ? apRank(st, id) : null;
  if (!id) return <span className="muted">To be decided</span>;
  return <span className="ranked">{r ? <span className="rank-no">{r}</span> : null}<TeamLink id={id} /></span>;
}

function seedOf(st: SeasonState, g: SchedGame, id: string): number | null {
  if (!g.tourneyId) return null;
  const t = st.tourneys[g.tourneyId];
  if (!t || t.kind === 'mte') return null;
  return t.seeds.find((s) => s.teamId === id)?.seed ?? null;
}

const KIND_LABEL: Partial<Record<SchedGame['kind'], string>> = {
  conf: 'Conference', mte: 'Early-season event', 'conf-tourney': 'Conference tournament', ncaa: 'NCAA tournament', nit: 'NIT', cbi: 'CBI', 'level-champ': 'National championship',
};

/* ---------------- Clock bar ---------------- */

export function ClockBar() {
  const { world, skip: rawSkip, busy: rawBusy, lastStop, live } = useGame();
  useGame((s) => s.tick);
  const w = world!;
  const st = w.seasonState;
  const inGame = !!live && !live.result;
  const busy = rawBusy ?? (inGame ? { label: 'A live game is on. Finish it or sim to the end to move the clock.', pct: 0 } : null);
  const skip = rawSkip;
  const blocked = !!busy;
  // Keyboard (15.11): H next hour, D next day, W next week, G through your next game.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || e.altKey || e.ctrlKey || e.metaKey || blocked) return;
      const k = e.key.toLowerCase();
      if (k === 'h') rawSkip('hour'); else if (k === 'd') rawSkip('day'); else if (k === 'w') rawSkip('week'); else if (k === 'g' && st?.followTeamId) rawSkip('next-game');
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [blocked, rawSkip, st]);
  if (!st) return null;
  const day = dayKey(w.date);
  const f = st.followTeamId;
  return (
    <div className="clockbar">
      <div className="clock-now">
        <span className="clock-date">{longDate(day)}</span>
        <span className="clock-hour">{hourText(w.date.hour)}</span>
      </div>
      <div className="clock-skips" role="group" aria-label="Move the clock">
        <button className="ghost" disabled={!!busy} onClick={() => skip('hour')}>Next hour</button>
        <button className="ghost" disabled={!!busy} onClick={() => skip('day')}>Next day</button>
        <button className="ghost" disabled={!!busy} onClick={() => skip('week')}>Next week</button>
        {f && <button className="ghost" disabled={!!busy} onClick={() => skip('next-game')}>Through {name(w, f)}'s next game</button>}
        <button className="ghost" disabled={!!busy} onClick={() => skip('next-event')}>To the next big moment</button>
        <select
          aria-label="Jump ahead"
          disabled={!!busy}
          value=""
          onChange={(e) => { if (e.target.value) skip(e.target.value as Parameters<typeof skip>[0]); }}
        >
          <option value="">Jump ahead to…</option>
          <option value="regular-end">End of the regular season</option>
          <option value="selection">Selection Sunday</option>
          <option value="season-end">After the national championship</option>
          <option value="new-season">The new season (July 1)</option>
        </select>
      </div>
      {busy ? (
        <div className="clock-busy" role="status">
          <span>{busy.label}</span>
          <div className="clock-track"><div style={{ width: `${Math.round(busy.pct * 100)}%` }} /></div>
        </div>
      ) : lastStop ? <div className="clock-stop" role="status">Stopped: {lastStop}</div> : null}
    </div>
  );
}

/* ---------------- Office hub (15.03) ---------------- */

export function OfficePage() {
  const { w, st } = useSeason();
  const { go, mutate } = useGame();
  const day = dayKey(w.date);
  const cal = seasonCalendar(st.year);
  const unread = st.inbox.filter((m) => !m.read).length;
  const latestAp = st.ap[st.ap.length - 1];

  // The biggest games of today, or the next day with games.
  const showcase = useMemo(() => {
    let d = day;
    for (let i = 0; i < 30; i++, d = addDays(d, 1)) {
      const gs = st.games.filter((g) => g.day === d && g.homeId && g.awayId && w.teams[g.homeId]?.level === 'D1');
      if (gs.length) {
        const score = (g: SchedGame) => -((st.netRank[g.homeId] ?? 400) + (st.netRank[g.awayId] ?? 400));
        return { day: d, games: gs.sort((a, b) => score(b) - score(a)).slice(0, 8) };
      }
    }
    return null;
  }, [st, w, day]);

  return (
    <div className="page">
      <h1 className="page-title">The office</h1>
      <p className="lede">{phaseLine(st, day, cal)}</p>

      <section className="office-grid">
        <div className="office-main">
          <Meetings />
          <PressWaiting />
          <Note k="press" />
          <FollowCard />
          {showcase && (
            <>
              <h2>{showcase.day === day ? 'Games to watch today' : `Next on the schedule, ${shortDate(showcase.day)}`}</h2>
              <ScoreTiles games={showcase.games} st={st} w={w} />
              <p><button className="link" onClick={() => go({ page: 'scores', day: showcase.day })}>Every game that day</button></p>
            </>
          )}
        </div>
        <aside className="office-side">
          <OfficeNews />
          <h2>Inbox{unread ? ` (${unread} new)` : ''}</h2>
          <ul className="inbox-mini">
            {st.inbox.slice(-6).reverse().map((m) => (
              <li key={m.id} className={m.read ? '' : 'unread'}>
                <button className="link-plain" onClick={() => { mutate(() => { m.read = true; }); go({ page: 'inbox' }); }}>
                  <span className="muted small">{shortDate(m.day)}</span> {m.title}
                </button>
              </li>
            ))}
            {st.inbox.length === 0 && <li className="muted">Nothing yet. News lands here as the season moves.</li>}
          </ul>
          <h2>{latestAp ? (latestAp.week === 0 ? 'Preseason AP Top 25' : `AP Top 25, week ${latestAp.week}`) : 'AP Top 25'}</h2>
          {latestAp ? <MiniPoll poll={latestAp} st={st} /> : <p className="muted">The preseason poll comes out the last Monday of October.</p>}
          <p><button className="link" onClick={() => go({ page: 'rankings' })}>All rankings</button></p>
          {(w.history?.length ?? 0) > 0 && <PastChampions />}
        </aside>
      </section>
    </div>
  );
}

function phaseLine(st: SeasonState, day: string, cal: ReturnType<typeof seasonCalendar>): string {
  if (day < cal.practiceStart) return `The ${seasonLabel(st.year)} season hasn't started. Practice opens ${shortDate(cal.practiceStart)}, and games tip off ${shortDate(cal.opening)}.`;
  if (day < cal.opening) return `Practice is under way. The season opens ${longDate(cal.opening)}.`;
  if (day < cal.confStart) return 'Non-conference season: early-season events, guarantee games and rivalry trips.';
  if (day <= cal.regularEnd) return `Conference play. Selection Sunday is ${longDate(cal.selectionSunday)}.`;
  if (day < cal.selectionSunday) return 'Championship week: conference tournaments are handing out automatic bids.';
  if (day <= cal.title) return 'March is here. The NCAA tournament and every level\'s national championship are on.';
  return 'The offseason. The transfer portal, signings and the draft come before the new season on July 1.';
}

function FollowCard() {
  const { w, st } = useSeason();
  const { go, mutate } = useGame();
  const f = st.followTeamId;
  const career = w.career?.user;
  if (!f && career) {
    return (
      <div className="follow-card">
        <h2>{career.status === 'retired' ? 'You are retired' : 'Between jobs'}</h2>
        <p className="prose">{career.status === 'retired' ? 'The game goes on without you. Your career page has the whole story.' : 'No team, no film, no practice at three. Most jobs open up in March and April.'}</p>
        <button className="primary" onClick={() => go({ page: career.status === 'retired' ? 'career' : 'jobs' })}>{career.status === 'retired' ? 'Your career' : 'Look for a job'}</button>
      </div>
    );
  }
  if (!f) {
    return (
      <div className="follow-card">
        <h2>Follow a team</h2>
        <p className="prose">Pick a program to follow. Its games, news and injuries come to your inbox, and the clock can run straight to its next game.</p>
        <SchoolPicker placeholder="Find a school" label="Team to follow" onPick={(id) => mutate((x) => { x.seasonState!.followTeamId = id; })} />
      </div>
    );
  }
  const s = w.schools[f];
  const t = w.teams[f];
  const rec = recordOf(st, f);
  const games = teamGames(st, f);
  const next = games.find((g) => !g.result && g.homeId && g.awayId);
  const recent = games.filter((g) => g.result).slice(-5).reverse();
  const ap = apRank(st, f);
  const standing = confStandings(w, st, t.conferenceId).indexOf(f) + 1;
  return (
    <div className="follow-card" style={{ borderTopColor: s.colors.primary }}>
      <div className="row follow-head">
        <TeamBadge school={s} size={44} />
        <div>
          <h2 className="follow-name"><button className="link-plain" onClick={() => go({ page: 'team', id: f })}>{ap ? `No. ${ap} ` : ''}{s.short} {s.nickname}</button></h2>
          <span className="muted">
            {rec.w + rec.l ? `${wl(rec)} overall, ${confWl(rec)} in the ${w.conferences[t.conferenceId].short}, ${ordinal(standing)} in the league` : `No games yet. ${w.conferences[t.conferenceId].short}, ${LEVEL_NAME[t.level]}`}
            {st.netRank[f] && rec.w + rec.l ? `. NET No. ${st.netRank[f]}` : ''}
          </span>
        </div>
        {!career && <button className="ghost follow-change" onClick={() => mutate((x) => { x.seasonState!.followTeamId = null; })}>Follow someone else</button>}
      </div>
      {next && (
        <p className="follow-next">
          <strong>{isLive(w, next) ? 'In progress:' : 'Next:'}</strong> {gameHeadline(w, st, next, f)}, {longDate(next.day)} at {hourText(next.hour)}{next.tv ? ` on ${next.tv}` : ''}.
        </p>
      )}
      {next && (
        <div className="row">
          <LiveButton gameId={next.id} coach={next.homeId === f ? 'home' : 'away'} label="Coach this game live" />
          <button className="ghost" onClick={() => go({ page: 'strategy', tab: 'gameplan' })}>Gameplan and scouting</button>
        </div>
      )}
      {recent.length > 0 && (
        <table className="table compact">
          <tbody>
            {recent.map((g) => <TeamGameRow key={g.id} g={g} id={f} />)}
          </tbody>
        </table>
      )}
    </div>
  );
}

function gameHeadline(w: World, st: SeasonState, g: SchedGame, id: string): string {
  const opp = g.homeId === id ? g.awayId : g.homeId;
  const r = apRank(st, opp);
  const where = g.neutral ? `vs. ${r ? `No. ${r} ` : ''}${name(w, opp)} in ${g.site ?? 'a neutral site'}` : g.homeId === id ? `home against ${r ? `No. ${r} ` : ''}${name(w, opp)}` : `at ${r ? `No. ${r} ` : ''}${name(w, opp)}`;
  return where;
}

function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function MiniPoll({ poll, st }: { poll: Poll; st: SeasonState }) {
  return (
    <ol className="mini-poll">
      {poll.entries.map((e) => (
        <li key={e.teamId}><TeamLink id={e.teamId} /> <span className="muted small">{wl(recordOf(st, e.teamId))}</span></li>
      ))}
    </ol>
  );
}

function PastChampions() {
  const { w } = useSeason();
  return (
    <>
      <h2>Past national champions</h2>
      <ul className="plain">
        {[...(w.history ?? [])].reverse().slice(0, 8).map((h) => (
          <li key={h.season}>{seasonLabel(h.season)}: {h.champion ? <TeamLink id={h.champion} /> : 'none'}{h.runnerUp ? <span className="muted"> over {name(w, h.runnerUp)}</span> : null}</li>
        ))}
      </ul>
    </>
  );
}

/* ---------------- Game lists ---------------- */

/** Games the way TV shows them: two color bars and a score (15.02). */
function ScoreTiles({ games, st, w }: { games: SchedGame[]; st: SeasonState; w: World }) {
  const { go } = useGame();
  const side = (g: SchedGame, id: string, pts: number | undefined, won: boolean) => {
    const s = w.schools[id];
    const n = seedOf(st, g, id) ?? apRank(st, id);
    return (
      <button className={`tile-team${g.result && !won ? ' lost' : ''}`} style={{ background: s.colors.primary, color: readableOn(s.colors.primary, s.colors.secondary) }} onClick={() => go({ page: 'team', id })}>
        <span>{n ? <small>{n} </small> : null}{s.short}</span><strong>{pts ?? ''}</strong>
      </button>
    );
  };
  return (
    <div className="tiles">
      {games.map((g) => {
        const r = g.result;
        return (
          <article key={g.id} className="tile">
            {side(g, g.awayId, r?.as, !!r && r.as > r.hs)}
            {side(g, g.homeId, r?.hs, !!r && r.hs > r.as)}
            <footer>
              <strong>{r ? (r.ot ? `Final/${r.ot > 1 ? r.ot : ''}OT` : 'Final') : isLive(w, g) ? <span className="is-live">In progress</span> : hourText(g.hour)}</strong>
              <span>{[g.tv, g.tourneyId ? st.tourneys[g.tourneyId]?.name : KIND_LABEL[g.kind], g.neutral && !g.tourneyId ? 'Neutral site' : ''].filter(Boolean).join(', ')}</span>
              {r && st.boxScores[g.id] ? <button className="link small" onClick={() => go({ page: 'box', gameId: g.id })}>Box score</button> : !r && g.day === dayKey(w.date) ? <WatchCell g={g} st={st} w={w} /> : null}
            </footer>
          </article>
        );
      })}
    </div>
  );
}

/** Watch any game today (5.14), unless the team you follow is playing at the same time. Your own game you coach. */
function WatchCell({ g, st, w }: { g: SchedGame; st: SeasonState; w: World }) {
  const f = st.followTeamId;
  if (f && (g.homeId === f || g.awayId === f)) return <LiveButton gameId={g.id} coach={g.homeId === f ? 'home' : 'away'} label="Coach" />;
  const clash = f && st.games.some((x) => x.day === g.day && !x.result && (x.homeId === f || x.awayId === f) && Math.abs(x.hour - g.hour) < GAME_HOURS);
  if (clash) return <span className="muted small">Your game is on</span>;
  void w;
  return <LiveButton gameId={g.id} coach={null} label="Watch" />;
}

/** One row of a team's schedule, from that team's side. */
export function TeamGameRow({ g, id }: { g: SchedGame; id: string }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const opp = g.homeId === id ? g.awayId : g.homeId;
  const r = g.result;
  const mine = r ? (g.homeId === id ? r.hs : r.as) : 0;
  const theirs = r ? (g.homeId === id ? r.as : r.hs) : 0;
  return (
    <tr>
      <td className="muted small">{shortDate(g.day)}</td>
      <td className="muted">{g.neutral ? 'vs.' : g.homeId === id ? '' : 'at'}</td>
      <td>{opp ? <RankedLink id={opp} st={st} /> : <span className="muted">To be decided</span>}{opp && w.teams[opp] && w.teams[opp].level !== w.teams[id].level ? <span className="muted small"> ({LEVEL_NAME[w.teams[opp].level]})</span> : null}</td>
      <td>{r ? <span className={mine > theirs ? 'ok' : 'error'}>{mine > theirs ? 'W' : 'L'} {mine}-{theirs}{r.ot ? ` (${r.ot > 1 ? r.ot : ''}OT)` : ''}</span> : isLive(w, g) ? <span className="is-live">In progress{g.tv ? `, ${g.tv}` : ''}</span> : <span className="muted">{hourText(g.hour)}{g.tv ? `, ${g.tv}` : ''}</span>}</td>
      <td className="muted small">{g.tourneyId ? st.tourneys[g.tourneyId]?.name : KIND_LABEL[g.kind] ?? ''}{g.site && g.neutral ? `, ${g.site}` : ''}</td>
      <td>{r && st.boxScores[g.id] ? <button className="link small" onClick={() => go({ page: 'box', gameId: g.id })}>Box score</button> : null}</td>
    </tr>
  );
}

/* ---------------- Inbox (15.04) ---------------- */

export function InboxPage() {
  const { st } = useSeason();
  const { mutate } = useGame();
  const [open, setOpen] = useState<number | null>(null);
  const items = [...st.inbox].reverse();
  return (
    <div className="page">
      <h1 className="page-title">Inbox</h1>
      <div className="row">
        <button className="ghost" onClick={() => mutate((x) => x.seasonState!.inbox.forEach((m) => { m.read = true; }))}>Mark everything read</button>
      </div>
      <ul className="inbox">
        {items.map((m) => (
          <li key={m.id} className={m.read ? '' : 'unread'}>
            <button className="inbox-head" aria-expanded={open === m.id} onClick={() => { setOpen(open === m.id ? null : m.id); mutate(() => { m.read = true; }); }}>
              <span className="muted small inbox-date">{shortDate(m.day)}, {hourText(m.hour)}</span>
              <span className="inbox-title">{m.title}</span>
            </button>
            {open === m.id && <p className="prose inbox-body">{m.body}</p>}
          </li>
        ))}
        {items.length === 0 && <li className="muted">No messages yet.</li>}
      </ul>
    </div>
  );
}

/* ---------------- Scoreboard (15.07) ---------------- */

export function ScoresPage({ day: initial }: { day?: string }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const [level, setLevel] = useState<Level>('D1');
  const day = initial ?? dayKey(w.date);
  const games = useMemo(
    () => st.games.filter((g) => g.day === day && (w.teams[g.homeId]?.level === level || w.teams[g.awayId]?.level === level)).sort((a, b) => a.hour - b.hour || a.id - b.id),
    [st, w, day, level],
  );
  return (
    <div className="page">
      <h1 className="page-title">Scoreboard</h1>
      <div className="row">
        <button className="ghost" onClick={() => go({ page: 'scores', day: addDays(day, -1) })}>Previous day</button>
        <strong className="score-day">{longDate(day)}</strong>
        <button className="ghost" onClick={() => go({ page: 'scores', day: addDays(day, 1) })}>Next day</button>
        <button className="link" onClick={() => go({ page: 'scores' })}>Today</button>
      </div>
      <LevelTabs level={level} setLevel={setLevel} />
      {games.length ? <ScoreTiles games={games} st={st} w={w} /> : <p className="muted">No {LEVEL_NAME[level]} games this day.</p>}
    </div>
  );
}

function LevelTabs({ level, setLevel }: { level: Level; setLevel: (l: Level) => void }) {
  return (
    <div className="level-tabs" role="tablist">
      {(Object.keys(LEVEL_NAME) as Level[]).map((l) => (
        <button key={l} role="tab" aria-selected={l === level} className={l === level ? 'level-tab on' : 'level-tab'} onClick={() => setLevel(l)}>{LEVEL_NAME[l]}</button>
      ))}
    </div>
  );
}

/* ---------------- Rankings (13.08–13.11) ---------------- */

type RankTab = 'ap' | 'coaches' | 'net' | 'bracketology' | 'power' | 'preseason';

export function RankingsPage({ tab: initial }: { tab?: RankTab }) {
  const { w, st } = useSeason();
  const [tab, setTab] = useState<RankTab | 'ballot'>(initial ?? 'ap');
  const votes = w.career?.user?.status === 'employed' && w.teams[st.followTeamId ?? '']?.level === 'D1';
  const tabs = [['ap', 'AP Top 25'], ['coaches', 'Coaches poll'], ['net', 'NET'], ['bracketology', 'Bracketology'], ['power', 'Power rankings'], ['preseason', 'Preseason picks'], ...(votes ? [['ballot', 'Your ballot'] as const] : [])] as const;
  return (
    <div className="page">
      <h1 className="page-title">Rankings</h1>
      <div className="level-tabs" role="tablist">
        {tabs.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'level-tab on' : 'level-tab'} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab === 'ap' && <PollView polls={st.ap} label="AP" voters={61} />}
      {tab === 'coaches' && <PollView polls={st.coaches} label="coaches" voters={32} />}
      {tab === 'ballot' && <Ballot />}
      {tab === 'net' && <NetView />}
      {tab === 'bracketology' && <><Bubble w={w} /><BracketologyView /></>}
      {tab === 'power' && <PowerView />}
      {tab === 'preseason' && <PreseasonView />}
    </div>
  );
}

/** One writer's list, updated every week, with opinions (13.12). */
function PowerView() {
  const { w, st } = useSeason();
  const list = w.press?.power ?? [];
  const [i, setI] = useState(list.length - 1);
  const p = list[Math.min(Math.max(0, i), list.length - 1)];
  if (!p) return <p className="muted">Power rankings start once there are games to argue about.</p>;
  const by = w.media[p.byId];
  return (
    <>
      <div className="row">
        <select aria-label="Which week" value={list.indexOf(p)} onChange={(e) => setI(Number(e.target.value))}>{list.map((x, j) => <option key={x.day} value={j}>{shortDate(x.day)}</option>)}</select>
        {by && <span className="muted">By {by.firstName} {by.lastName}, {w.mediaOutlets[by.outletId]?.name}. One person's opinion, and they stand by it.</span>}
      </div>
      <table className="table"><thead><tr><th>Rank</th><th>Team</th><th>Record</th><th>Last time</th><th></th></tr></thead><tbody>
        {p.rows.map((r, k) => <tr key={r.teamId}><td className="num">{k + 1}</td><td><TeamLink id={r.teamId} /></td><td>{wl(recordOf(st, r.teamId))}</td><td className="muted">{r.prev ?? 'Not ranked'}</td><td className="small">{r.note}</td></tr>)}
      </tbody></table>
    </>
  );
}

/** Where the media picked everyone to finish (13.12). */
function PreseasonView() {
  const { w, st } = useSeason();
  const picks = w.press?.preseason;
  const mine = w.teams[st.followTeamId ?? '']?.conferenceId;
  const confs = Object.keys(picks?.conf ?? {}).filter((id) => w.conferences[id]).sort((a, b) => w.conferences[a].short.localeCompare(w.conferences[b].short, undefined, { numeric: true }));
  const [conf, setConf] = useState(mine ?? confs.find((c) => w.conferences[c].tier === 'power') ?? confs[0]);
  if (!picks || picks.season !== st.year) return <p className="muted">The writers make their picks in October.</p>;
  const now = confStandings(w, st, conf);
  return (
    <>
      <label className="inline">Conference <select value={conf} onChange={(e) => setConf(e.target.value)}>{confs.map((c) => <option key={c} value={c}>{w.conferences[c].short}</option>)}</select></label>
      <table className="table spaced"><thead><tr><th>Picked</th><th>Team</th><th>In the standings now</th></tr></thead><tbody>
        {(picks.conf[conf] ?? []).filter((id) => w.teams[id]).map((id, i) => <tr key={id}><td className="num">{i + 1}</td><td><TeamLink id={id} /></td><td>{recordOf(st, id).w + recordOf(st, id).l ? ordinal(now.indexOf(id) + 1) : ''}</td></tr>)}
      </tbody></table>
    </>
  );
}

/** Your vote in the coaches poll (13.09). */
function Ballot() {
  const { w, st } = useSeason();
  const { mutate } = useGame();
  const u = w.career!.user!;
  const last = st.coaches[st.coaches.length - 1];
  const list = u.ballot ?? [];
  const start = () => {
    const from = last ? last.entries.map((e) => e.teamId) : Object.values(w.teams).filter((t) => t.level === 'D1' && st.netRank[t.id]).sort((a, b) => st.netRank[a.id] - st.netRank[b.id]).slice(0, 25).map((t) => t.id);
    mutate(() => { u.ballot = from; });
  };
  const move = (i: number, by: number) => mutate(() => { const b = [...list]; const [x] = b.splice(i, 1); b.splice(i + by, 0, x); u.ballot = b; });
  if (!list.length) return <><p className="prose">You have a vote in the coaches poll. Your ballot counts every week until you change it. Without one, your staff leaves it blank.</p><button className="primary" onClick={start}>{last ? 'Start from this week\'s poll' : 'Start a ballot'}</button></>;
  return (
    <>
      <p className="prose">This ballot goes in every Monday. Put your own team wherever your conscience allows.</p>
      <div className="row"><button className="ghost" onClick={start}>Start over from this week&apos;s poll</button><button className="ghost" onClick={() => mutate(() => { delete u.ballot; })}>Stop voting</button></div>
      <div className="picker-narrow spaced"><SchoolPicker placeholder="Add a school at the bottom" label="Add a school to your ballot" onPick={(id) => { if (w.teams[id]?.level === 'D1') mutate(() => { u.ballot = [...list.filter((x) => x !== id).slice(0, 24), id]; }); }} /></div>
      <table className="table compact spaced"><thead><tr><th>Vote</th><th>Team</th><th>Record</th><th></th></tr></thead><tbody>
        {list.map((id, i) => <tr key={id}><td>{i + 1}</td><td><TeamLink id={id} /></td><td>{wl(recordOf(st, id))}</td><td className="nowrap"><button className="ghost tiny" disabled={i === 0} aria-label={`Move ${name(w, id)} up`} onClick={() => move(i, -1)}>Up</button> <button className="ghost tiny" disabled={i === list.length - 1} aria-label={`Move ${name(w, id)} down`} onClick={() => move(i, 1)}>Down</button> <button className="ghost tiny" onClick={() => mutate(() => { u.ballot = list.filter((x) => x !== id); })}>Drop</button></td></tr>)}
      </tbody></table>
    </>
  );
}

function PollView({ polls, label, voters }: { polls: Poll[]; label: string; voters: number }) {
  const { st } = useSeason();
  const [i, setI] = useState(polls.length - 1);
  const idx = Math.min(Math.max(0, i), polls.length - 1);
  const p = polls[idx];
  if (!p) return <p className="muted">The preseason {label} poll comes out the last Monday of October.</p>;
  return (
    <>
      <div className="row">
        <select aria-label="Poll week" value={idx} onChange={(e) => setI(Number(e.target.value))}>
          {polls.map((q, j) => <option key={j} value={j}>{q.week === 0 ? 'Preseason' : `Week ${q.week}`}, {shortDate(q.day)}</option>)}
        </select>
        <span className="muted">{voters} voters</span>
      </div>
      <table className="table">
        <thead><tr><th>Rank</th><th>Team</th><th>Record</th><th className="num">Points</th><th>Last week</th></tr></thead>
        <tbody>
          {p.entries.map((e, k) => (
            <tr key={e.teamId}>
              <td className="num">{k + 1}</td>
              <td><TeamLink id={e.teamId} />{e.firstPlace ? <span className="muted small"> ({e.firstPlace})</span> : null}</td>
              <td>{wl(recordOf(st, e.teamId))}</td>
              <td className="num">{e.points.toLocaleString()}</td>
              <td className="muted">{e.prev ?? 'Not ranked'}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {p.others.length > 0 && (
        <p className="prose small"><strong>Others receiving votes:</strong> {p.others.map((o) => `${shortName(o.teamId)} ${o.points}`).join(', ')}.</p>
      )}
    </>
  );
}

function shortName(id: string) {
  return useGame.getState().world!.schools[id]?.short ?? id;
}

function NetView() {
  const { w, st } = useSeason();
  const ranked = Object.entries(st.netRank).sort((a, b) => a[1] - b[1]);
  const [n, setN] = useState(100);
  return (
    <>
      <p className="muted">The NCAA's ranking of all Division I teams, built from results and per-possession scoring margins, adjusted for opponent and site.</p>
      <table className="table">
        <thead><tr><th>NET</th><th>Team</th><th>Conference</th><th>Record</th><th>Quad 1</th><th>Quad 2</th><th>Quad 3</th><th>Quad 4</th></tr></thead>
        <tbody>
          {ranked.slice(0, n).map(([id, r]) => {
            const q = resume(w, st, id).q;
            return (
              <tr key={id}>
                <td className="num">{r}</td>
                <td><TeamLink id={id} /></td>
                <td className="muted">{w.conferences[w.teams[id].conferenceId].short}</td>
                <td>{wl(recordOf(st, id))}</td>
                {q.map((x, k) => <td key={k}>{x.w}-{x.l}</td>)}
              </tr>
            );
          })}
        </tbody>
      </table>
      {n < ranked.length && <button className="ghost" onClick={() => setN(ranked.length)}>Show all {ranked.length}</button>}
    </>
  );
}

function BracketologyView() {
  const { st } = useSeason();
  const b = st.bracketology;
  if (st.tourneys.ncaa) return <p className="prose">The field is set. See the <TourneyLinkInline id="ncaa" /> bracket.</p>;
  if (!b) return <p className="muted">Bracket projections start in January and update every Monday.</p>;
  const lines: Record<number, string[]> = {};
  for (const f of b.field) (lines[f.seed] ??= []).push(f.teamId);
  return (
    <>
      <p className="muted">Projected field by {b.author}, {longDate(b.day)}.</p>
      <table className="table">
        <thead><tr><th>Seed</th><th>Teams</th></tr></thead>
        <tbody>
          {Object.entries(lines).map(([seed, ids]) => (
            <tr key={seed}><td className="num">{seed}</td><td>{ids.map((id, k) => <span key={id}>{k ? ', ' : ''}<TeamLink id={id} /></span>)}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function TourneyLinkInline({ id }: { id: string }) {
  const { go } = useGame();
  const { st } = useSeason();
  return <button className="link" onClick={() => go({ page: 'tourneys', id })}>{st.tourneys[id]?.name ?? id}</button>;
}

/* ---------------- Tournaments and brackets (2.08, 2.13–2.18, 15.07) ---------------- */

const TOURNEY_GROUPS: { label: string; test: (t: Tourney) => boolean }[] = [
  { label: 'Postseason', test: (t) => ['ncaa', 'nit', 'cbi', 'level-champ'].includes(t.kind) },
  { label: 'Conference tournaments', test: (t) => t.kind === 'conf-tourney' },
  { label: 'Early-season events', test: (t) => t.kind === 'mte' },
];

export function TourneysPage({ id }: { id?: string }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const [level, setLevel] = useState<Level>('D1');
  if (id && st.tourneys[id]) return <BracketPage t={st.tourneys[id]} />;
  const all = Object.values(st.tourneys);
  return (
    <div className="page">
      <h1 className="page-title">Tournaments</h1>
      <p className="lede">Brackets fill in as games are played. Conference tournaments are drawn when the regular season ends; the NCAA field comes out on Selection Sunday.</p>
      <LevelTabs level={level} setLevel={setLevel} />
      {TOURNEY_GROUPS.map((grp) => {
        const ts = all.filter((t) => grp.test(t) && t.level === level).sort((a, b) => a.name.localeCompare(b.name));
        if (!ts.length) return null;
        return (
          <section key={grp.label}>
            <h2>{grp.label}</h2>
            <div className="conf-grid">
              {ts.map((t) => (
                <button key={t.id} className="conf-tile" onClick={() => go({ page: 'tourneys', id: t.id })}>
                  <span className="conf-name">{t.name}</span>
                  <span className="conf-count">{t.championId ? `Won by ${name(w, t.championId)}` : `${t.seeds.length} teams${t.site ? `, ${t.site}` : ''}`}</span>
                </button>
              ))}
            </div>
          </section>
        );
      })}
      {!all.some((t) => t.level === level && TOURNEY_GROUPS.some((g) => g.test(t))) && <p className="muted">No {LEVEL_NAME[level]} tournaments are set yet.</p>}
    </div>
  );
}

function BracketPage({ t }: { t: Tourney }) {
  const { st } = useSeason();
  const [region, setRegion] = useState<string | null>(t.regions?.[0] ?? null);
  const regionOf = (teamId: string) => t.seeds.find((s) => s.teamId === teamId)?.region;
  return (
    <div className="page">
      <h1 className="page-title">{t.name}</h1>
      <p className="lede">
        {t.championId ? <>Champion: <TeamLink id={t.championId} />. </> : null}
        {t.seeds.length} teams{t.site ? `, final rounds in ${t.site}` : ''}{t.campus ? ', early rounds on campus' : ''}.
      </p>
      {t.regions && (
        <div className="level-tabs" role="tablist">
          {[...t.regions, 'Final Four'].map((r) => (
            <button key={r} role="tab" aria-selected={region === r} className={region === r ? 'level-tab on' : 'level-tab'} onClick={() => setRegion(r)}>{r}</button>
          ))}
        </div>
      )}
      <div className="bracket">
        {t.rounds.map((ids, ri) => {
          const byId = (gid: number) => st.games.find((g) => g.id === gid)!;
          let games = ids.map(byId).filter(Boolean);
          if (t.regions && region) {
            const last = t.rounds.length - 2; // national semifinals onward
            if (region === 'Final Four') games = ri >= last ? games : [];
            else if (ri >= last) games = [];
            else if (ri === 0) games = games.filter((g) => regionOf(g.homeId) === region || regionOf(g.awayId) === region);
            else {
              // Regional rounds are stored region by region, in bracket order.
              const per = ids.length / t.regions.length;
              const k = t.regions.indexOf(region);
              games = ids.slice(k * per, (k + 1) * per).map(byId);
            }
          }
          if (!games.length) return null;
          return (
            <div className="bracket-round" key={ri}>
              <h3>{t.roundNames[ri] ?? `Round ${ri + 1}`}</h3>
              <span className="muted small">{shortDate(t.roundDays[ri] ?? games[0].day)}</span>
              {games.map((g) => <BracketGame key={g.id} g={g} t={t} />)}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function BracketGame({ g, t }: { g: SchedGame; t: Tourney }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const seed = (id: string) => (t.kind === 'mte' ? null : t.seeds.find((s) => s.teamId === id)?.seed ?? null);
  const r = g.result;
  const line = (id: string, pts: number | undefined, won: boolean) => (
    <div className={`bg-line${won ? ' won' : ''}`}>
      <span className="seed">{id ? seed(id) ?? '' : ''}</span>
      <span className="bg-team">{id ? <TeamLink id={id} /> : <span className="muted">To be decided</span>}</span>
      <span className="num">{pts ?? ''}</span>
    </div>
  );
  return (
    <div className="bracket-game">
      {line(g.awayId, r?.as, !!r && r.as > r.hs)}
      {line(g.homeId, r?.hs, !!r && r.hs > r.as)}
      <div className="bg-foot muted small">
        {r ? (st.boxScores[g.id] ? <button className="link small" onClick={() => go({ page: 'box', gameId: g.id })}>Box score</button> : 'Final') : isLive(w, g) ? <span className="is-live">In progress</span> : `${shortDate(g.day)}, ${hourText(g.hour)}`}
        {g.site && g.neutral ? `, ${g.site}` : ''}
      </div>
    </div>
  );
}

/* ---------------- Stats hub (15.06) ---------------- */

const LEADER_CATS: { label: string; value: (l: number[]) => number; fmt: (v: number) => string; min?: (l: number[]) => boolean }[] = [
  { label: 'Points per game', value: (l) => l[S.pts] / l[S.gp], fmt: (v) => v.toFixed(1) },
  { label: 'Rebounds per game', value: (l) => (l[S.oreb] + l[S.dreb]) / l[S.gp], fmt: (v) => v.toFixed(1) },
  { label: 'Assists per game', value: (l) => l[S.ast] / l[S.gp], fmt: (v) => v.toFixed(1) },
  { label: 'Steals per game', value: (l) => l[S.stl] / l[S.gp], fmt: (v) => v.toFixed(1) },
  { label: 'Blocks per game', value: (l) => l[S.blk] / l[S.gp], fmt: (v) => v.toFixed(1) },
  { label: 'Field goal percentage', value: (l) => l[S.fgm] / l[S.fga], fmt: (v) => (v * 100).toFixed(1), min: (l) => l[S.fgm] >= l[S.gp] * 4 },
  { label: 'Three-point percentage', value: (l) => l[S.tpm] / l[S.tpa], fmt: (v) => (v * 100).toFixed(1), min: (l) => l[S.tpm] >= l[S.gp] * 1.5 },
  { label: 'Free throw percentage', value: (l) => l[S.ftm] / l[S.fta], fmt: (v) => (v * 100).toFixed(1), min: (l) => l[S.ftm] >= l[S.gp] * 2.5 },
];

type StatsTab = 'leaders' | 'players' | 'teams' | 'mine';
export function StatsPage() {
  const { w, st } = useSeason();
  const [tab, setTab] = useState<StatsTab>('leaders');
  const [level, setLevel] = useState<Level>(() => (st.followTeamId ? w.teams[st.followTeamId].level : 'D1'));
  const f = st.followTeamId;
  return (
    <div className="page">
      <h1 className="page-title">Stats</h1>
      <div className="row stats-tabs" role="tablist">
        {([['leaders', 'National leaders'], ['players', 'Advanced: players'], ['teams', 'Advanced: teams'], ...(f ? [['mine', `Inside ${w.schools[f].short}`]] : [])] as [StatsTab, string][]).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'seg on' : 'seg'} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      {tab !== 'mine' && <LevelTabs level={level} setLevel={setLevel} />}
      {tab === 'leaders' && <Leaders level={level} />}
      {tab === 'players' && <AdvancedPlayers level={level} />}
      {tab === 'teams' && <AdvancedTeams level={level} />}
      {tab === 'mine' && f && <InsideTeam teamId={f} />}
    </div>
  );
}

function Leaders({ level }: { level: Level }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const boards = useMemo(() => {
    const maxGp = Math.max(1, ...Object.values(st.playerStats).map((l) => l[S.gp]));
    const pool = Object.entries(st.playerStats).filter(([pid, l]) => {
      const p = w.players[pid];
      return p && p.teamId && w.teams[p.teamId]?.level === level && l[S.gp] >= maxGp * 0.6;
    });
    return LEADER_CATS.map((c) => ({
      c,
      rows: pool.filter(([, l]) => !c.min || c.min(l)).map(([pid, l]) => ({ pid, v: c.value(l) })).filter((r) => isFinite(r.v)).sort((a, b) => b.v - a.v).slice(0, 10),
    }));
  }, [st, w, level]);
  return (
    <>
      {boards[0].rows.length === 0 && <p className="muted">Leaders show up once teams have played a few games.</p>}
      <div className="leader-grid">
        {boards.map(({ c, rows }) => rows.length ? (
          <section key={c.label}>
            <h3>{c.label}</h3>
            <table className="table compact">
              <tbody>
                {rows.map((r, i) => {
                  const p = w.players[r.pid];
                  return (
                    <tr key={r.pid}>
                      <td className="num muted">{i + 1}</td>
                      <td><button className="link with-face" onClick={() => go({ page: 'player', id: r.pid })}><RowFace p={p} />{p.firstName} {p.lastName}</button> <span className="muted small">{name(w, p.teamId!)}</span></td>
                      <td className="num">{c.fmt(r.v)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        ) : null)}
      </div>
    </>
  );
}

/** Click a heading to sort by it. */
function SortHead<K extends string>({ cols, by, setBy }: { cols: [K, string, string][]; by: K; setBy: (k: K) => void }) {
  return <>{cols.map(([k, l, tip]) => <th key={k} aria-sort={by === k ? 'descending' : undefined}><button className={by === k ? 'sort on' : 'sort'} title={tip} onClick={() => setBy(k)}>{l}</button></th>)}</>;
}

const PLAYER_COLS: [keyof PlayerRates, string, string][] = [
  ['min', 'Min', 'Minutes this season'], ['usage', 'Usage', 'Share of the team\'s trips he finishes while on the floor'], ['ts', 'TS%', 'True shooting: twos, threes and free throws in one number'], ['efg', 'eFG%', 'Effective field goal percentage: a three counts for one and a half twos'],
  ['ast', 'AST%', 'Share of teammates\' baskets he set up'], ['tov', 'TO%', 'Turnovers per 100 trips he finishes'], ['orb', 'OR%', 'Share of available offensive rebounds'], ['drb', 'DR%', 'Share of available defensive rebounds'], ['per40', 'Pts/40', 'Points per 40 minutes'], ['gameScore', 'Game score', 'A box score boiled down to one number, per game'], ['pm', '+/-', 'Points better than the other team with him on the floor, all season'],
];
const LOW_IS_GOOD = new Set<string>(['tov', 'def', 'dEfg', 'dFtr']);
const playerCell = (k: keyof PlayerRates, v: number) => (k === 'min' ? Math.round(v).toLocaleString() : k === 'per40' || k === 'gameScore' ? v.toFixed(1) : k === 'pm' ? signed(v) : pct1(v));

function AdvancedPlayers({ level }: { level: Level }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const [by, setBy] = useState<keyof PlayerRates>('gameScore');
  const all = useMemo(() => Object.keys(st.playerStats).flatMap((id) => {
    const p = w.players[id];
    const g = p?.teamId ? st.teamTotals?.[p.teamId]?.[0] ?? 0 : 0;
    // Enough minutes that a rate means something.
    if (!p?.teamId || w.teams[p.teamId]?.level !== level || st.playerStats[id][S.sec] < g * 60 * 14) return [];
    const r = playerRates(st, p.teamId, id);
    return r ? [{ p, r }] : [];
  }), [w, st, level, st.games]);
  const rows = [...all].sort((a, b) => (LOW_IS_GOOD.has(by) ? a.r[by] - b.r[by] : b.r[by] - a.r[by])).slice(0, 50);
  if (!rows.length) return <p className="muted">These fill in once teams have played a few games.</p>;
  return (
    <>
      <p className="muted small">Regulars only, about 14 minutes a game or more. Top 50 by whichever column you pick. Hover over a heading for what it means.</p>
      <div className="scroll"><table className="table compact numeric">
        <thead><tr><th>Player</th><SortHead cols={PLAYER_COLS} by={by} setBy={setBy} /></tr></thead>
        <tbody>{rows.map(({ p, r }) => <tr key={p.id} className="clickable" onClick={() => go({ page: 'player', id: p.id })}><td><span className="with-face"><RowFace p={p} />{p.firstName} {p.lastName}</span> <span className="muted small">{name(w, p.teamId!)}</span></td>{PLAYER_COLS.map(([k]) => <td key={k} className={k === by ? 'sorted' : ''}>{playerCell(k, r[k])}</td>)}</tr>)}</tbody>
      </table></div>
    </>
  );
}

const TEAM_COLS: [keyof TeamRates, string, string][] = [
  ['net', 'Net', 'Offensive rating minus defensive rating'], ['off', 'Off.', 'Points scored per 100 trips'], ['def', 'Def.', 'Points allowed per 100 trips'], ['pace', 'Pace', 'Trips per 40 minutes'],
  ['efg', 'eFG%', 'Effective field goal percentage'], ['tov', 'TO%', 'Turnovers per 100 trips'], ['orb', 'OR%', 'Share of its own misses it gets back'], ['ftr', 'FTA/FGA', 'Free throws per shot'],
  ['dEfg', 'Opp. eFG%', 'Effective field goal percentage allowed'], ['dTov', 'Opp. TO%', 'Turnovers forced per 100 trips'], ['drb', 'DR%', 'Share of opponents\' misses it rebounds'], ['dFtr', 'Opp. FTA/FGA', 'Free throws allowed per shot'],
];
const teamCell = (k: keyof TeamRates, v: number) => (k === 'net' ? signed(v, 1) : k === 'off' || k === 'def' || k === 'pace' ? v.toFixed(1) : k === 'ftr' || k === 'dFtr' ? v.toFixed(2) : pct1(v));

function AdvancedTeams({ level }: { level: Level }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const [by, setBy] = useState<keyof TeamRates>('net');
  const [conf, setConf] = useState('');
  const rows = Object.values(w.teams).filter((t) => t.level === level && (!conf || t.conferenceId === conf)).flatMap((t) => { const r = teamRates(st, t.id); return r ? [{ t, r }] : []; }).sort((a, b) => (LOW_IS_GOOD.has(by) ? a.r[by] - b.r[by] : b.r[by] - a.r[by]));
  const confs = Object.values(w.conferences).filter((c) => c.level === level).sort((a, b) => a.short.localeCompare(b.short));
  return (
    <>
      <div className="row"><label className="inline">Conference <select value={confs.some((c) => c.id === conf) ? conf : ''} onChange={(e) => setConf(e.target.value)}><option value="">All of them</option>{confs.map((c) => <option key={c.id} value={c.id}>{c.short}</option>)}</select></label><span className="muted small">Not adjusted for schedule. The NET on the rankings page is.</span></div>
      {rows.length ? <div className="scroll"><table className="table compact numeric">
        <thead><tr><th>Team</th><SortHead cols={TEAM_COLS} by={by} setBy={setBy} /></tr></thead>
        <tbody>{rows.slice(0, 100).map(({ t, r }, i) => <tr key={t.id} className={`clickable${t.id === st.followTeamId ? ' mine' : ''}`} onClick={() => go({ page: 'team', id: t.id })}><td>{i + 1}. {name(w, t.id)}</td>{TEAM_COLS.map(([k]) => <td key={k} className={k === by ? 'sorted' : ''}>{teamCell(k, r[k])}</td>)}</tr>)}</tbody>
      </table></div> : <p className="muted">These fill in once teams have played.</p>}
    </>
  );
}

/** Lineups, on and off numbers, and the season shot chart for the team you follow. */
function InsideTeam({ teamId }: { teamId: string }) {
  const { w, st } = useSeason();
  const [who, setWho] = useState<string>('team');
  const five = seasonLineups(st, teamId);
  const nm = (id: string) => { const p = w.players[id]; return p ? `${p.firstName} ${p.lastName}` : 'Former player'; };
  if (!five.length) return <p className="muted">Nothing here yet. It starts with the next game {name(w, teamId)} plays.</p>;
  const zones = seasonZones(st, teamId, who);
  const shooters = Object.keys(st.charts![teamId].shots).filter((id) => w.players[id]);
  const mates = w.teams[teamId].playerIds.map((id) => onOff(five, id)).filter((x) => x.onSec >= 1200).sort((a, b) => (b.on - b.off) - (a.on - a.off));
  return (
    <>
      <section className="two-col">
        <div>
          <h2>Shot chart</h2>
          <label className="inline">Show <select value={who} onChange={(e) => setWho(e.target.value)}><option value="team">The whole team</option><option value="against">What opponents shoot against you</option>{shooters.map((id) => <option key={id} value={id}>{nm(id)}</option>)}</select></label>
          <ShotZones zones={zones} title="Season shot chart by zone" />
        </div>
        <div><h2>By spot</h2><ZoneTable zones={zones} /></div>
      </section>
      <h2>Lineups</h2>
      <LineupTable rows={five} name={nm} limit={12} />
      <p className="muted small">A few minutes together does not prove much. Look for fives with 40 or more.</p>
      <h2>On and off the floor</h2>
      <p className="prose">How the team does per 100 trips with each player in the game, and with him sitting.</p>
      <table className="table compact numeric"><thead><tr><th>Player</th><th>Min</th><th>On</th><th>Off</th><th>Difference</th></tr></thead>
        <tbody>{mates.map((x) => <tr key={x.id}><td>{nm(x.id)}</td><td>{minutes(x.onSec)}</td><td>{signed(x.on, 1)}</td><td>{x.offSec >= 1200 ? signed(x.off, 1) : '-'}</td><td>{x.offSec >= 1200 ? signed(x.on - x.off, 1) : '-'}</td></tr>)}</tbody></table>
    </>
  );
}

/** One player's advanced numbers, with his shot chart when he plays for the team you follow. */
export function PlayerNumbers({ id }: { id: string }) {
  const { w, st } = useSeason();
  const teamId = w.players[id]?.teamId;
  const r = teamId ? playerRates(st, teamId, id) : null;
  if (!r || !teamId) return null;
  const zones = seasonZones(st, teamId, id);
  return (
    <>
      <h3>Advanced</h3>
      <div className="scroll"><table className="table compact numeric"><thead><tr>{PLAYER_COLS.map(([k, l, tip]) => <th key={k} title={tip}>{l}</th>)}</tr></thead><tbody><tr>{PLAYER_COLS.map(([k]) => <td key={k}>{playerCell(k, r[k])}</td>)}</tr></tbody></table></div>
      {zones.some((x) => x > 0) && <ShotZones zones={zones} title="Shot chart this season" />}
    </>
  );
}

/** A player's season line as a table row group: GP, MPG, PPG, RPG, APG, shooting. */
export function SeasonLine({ line }: { line: number[] | undefined }) {
  if (!line || !line[S.gp]) return <p className="muted">Hasn't played this season.</p>;
  const gp = line[S.gp];
  const pct = (m: number, a: number) => (a ? ((m / a) * 100).toFixed(1) : '-');
  return (
    <table className="table compact">
      <thead><tr><th>G</th><th>GS</th><th>Min</th><th>Pts</th><th>Reb</th><th>Ast</th><th>Stl</th><th>Blk</th><th>TO</th><th>FG%</th><th>3P%</th><th>FT%</th></tr></thead>
      <tbody>
        <tr>
          <td>{gp}</td><td>{line[S.gs]}</td><td>{(line[S.sec] / 60 / gp).toFixed(1)}</td><td>{(line[S.pts] / gp).toFixed(1)}</td>
          <td>{((line[S.oreb] + line[S.dreb]) / gp).toFixed(1)}</td><td>{(line[S.ast] / gp).toFixed(1)}</td><td>{(line[S.stl] / gp).toFixed(1)}</td>
          <td>{(line[S.blk] / gp).toFixed(1)}</td><td>{(line[S.tov] / gp).toFixed(1)}</td>
          <td>{pct(line[S.fgm], line[S.fga])}</td><td>{pct(line[S.tpm], line[S.tpa])}</td><td>{pct(line[S.ftm], line[S.fta])}</td>
        </tr>
      </tbody>
    </table>
  );
}

/** Per-game stats for a whole roster (team page). */
export function RosterStats({ teamId }: { teamId: string }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const rows = w.teams[teamId].playerIds.map((pid) => ({ p: w.players[pid], l: st.playerStats[pid] })).filter((r) => r.l && r.l[S.gp]).sort((a, b) => b.l[S.pts] / b.l[S.gp] - a.l[S.pts] / a.l[S.gp]);
  if (!rows.length) return <p className="muted">No games played yet.</p>;
  const pct = (m: number, a: number) => (a ? ((m / a) * 100).toFixed(1) : '-');
  return (
    <table className="table compact">
      <thead><tr><th>Player</th><th>G</th><th>GS</th><th>Min</th><th>Pts</th><th>Reb</th><th>Ast</th><th>Stl</th><th>Blk</th><th>TO</th><th>FG%</th><th>3P%</th><th>FT%</th></tr></thead>
      <tbody>
        {rows.map(({ p, l }) => {
          const gp = l[S.gp];
          return (
            <tr key={p.id} className="clickable" onClick={() => go({ page: 'player', id: p.id })}>
              <td>{p.firstName} {p.lastName}</td><td>{gp}</td><td>{l[S.gs]}</td><td>{(l[S.sec] / 60 / gp).toFixed(1)}</td><td>{(l[S.pts] / gp).toFixed(1)}</td>
              <td>{((l[S.oreb] + l[S.dreb]) / gp).toFixed(1)}</td><td>{(l[S.ast] / gp).toFixed(1)}</td><td>{(l[S.stl] / gp).toFixed(1)}</td><td>{(l[S.blk] / gp).toFixed(1)}</td>
              <td>{(l[S.tov] / gp).toFixed(1)}</td><td>{pct(l[S.fgm], l[S.fga])}</td><td>{pct(l[S.tpm], l[S.tpa])}</td><td>{pct(l[S.ftm], l[S.fta])}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

/** Team page: how it plays, in one line of numbers. */
function TeamNumbers({ teamId }: { teamId: string }) {
  const { st } = useSeason();
  const r = teamRates(st, teamId);
  if (!r) return null;
  return <div className="scroll"><table className="table compact numeric"><thead><tr>{TEAM_COLS.map(([k, l, tip]) => <th key={k} title={tip}>{l}</th>)}</tr></thead><tbody><tr>{TEAM_COLS.map(([k]) => <td key={k}>{teamCell(k, r[k])}</td>)}</tr></tbody></table></div>;
}

/** Team page: record line, schedule and results. */
export function TeamSeason({ teamId }: { teamId: string }) {
  const { w, st } = useSeason();
  const games = teamGames(st, teamId);
  const rec = recordOf(st, teamId);
  const t = w.teams[teamId];
  const place = confStandings(w, st, t.conferenceId).indexOf(teamId) + 1;
  const ap = apRank(st, teamId);
  const parts = [
    `${wl(rec)} overall`,
    `${confWl(rec)} in conference (${ordinal(place)})`,
    `${rec.hw}-${rec.hl} at home, ${rec.aw}-${rec.al} on the road, ${rec.nw}-${rec.nl} neutral`,
  ];
  if (ap) parts.push(`No. ${ap} in the AP poll`);
  if (st.netRank[teamId] && rec.w + rec.l) parts.push(`NET No. ${st.netRank[teamId]}`);
  if (rec.streak) parts.push(`${rec.streak > 0 ? 'won' : 'lost'} ${Math.abs(rec.streak)} straight`);
  return (
    <>
      <h2>The {seasonLabel(st.year)} season</h2>
      <p className="prose">{rec.w + rec.l ? parts.join(', ') + '.' : `${games.length} games on the schedule. The opener is ${games[0] ? longDate(games[0].day) : 'not set'}.`}</p>
      <table className="table compact">
        <tbody>{games.map((g) => <TeamGameRow key={g.id} g={g} id={teamId} />)}</tbody>
      </table>
      <h2>Season stats</h2>
      <TeamNumbers teamId={teamId} />
      <RosterStats teamId={teamId} />
    </>
  );
}

/** Conference page: standings. */
export function ConfStandings({ confId }: { confId: string }) {
  const { w, st } = useSeason();
  const order = confStandings(w, st, confId);
  const champs = st.confChamps[confId];
  return (
    <>
      <h2>Standings</h2>
      <table className="table">
        <thead><tr><th></th><th>Team</th><th>Conf</th><th>Overall</th><th>Home</th><th>Away</th><th>Streak</th>{w.conferences[confId].level === 'D1' && <th>NET</th>}</tr></thead>
        <tbody>
          {order.map((id, i) => {
            const r = recordOf(st, id);
            return (
              <tr key={id}>
                <td className="num muted">{i + 1}</td>
                <td><RankedLink id={id} st={st} /></td>
                <td>{confWl(r)}</td>
                <td>{wl(r)}</td>
                <td>{r.hw}-{r.hl}</td>
                <td>{r.aw}-{r.al}</td>
                <td>{r.streak ? `${r.streak > 0 ? 'W' : 'L'}${Math.abs(r.streak)}` : ''}</td>
                {w.conferences[confId].level === 'D1' && <td>{r.w + r.l ? st.netRank[id] ?? '' : ''}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
      {champs && (
        <p className="prose">
          {champs.regular.length ? <>Regular-season {champs.regular.length > 1 ? 'co-champions' : 'champion'}: {champs.regular.map((id, k) => <span key={id}>{k ? ', ' : ''}<TeamLink id={id} /></span>)}. </> : null}
          {champs.tourney ? <>Tournament champion: <TeamLink id={champs.tourney} />.</> : null}
        </p>
      )}
      {st.tourneys[`ct-${confId}`] && <p><TourneyLinkInline id={`ct-${confId}`} /></p>}
    </>
  );
}

/* ---------------- Box score ---------------- */

export function BoxPage({ gameId }: { gameId: number }) {
  const { w, st } = useSeason();
  const { go } = useGame();
  const box = st.boxScores[gameId];
  const g = st.games.find((x) => x.id === gameId);
  if (!box || !g) return <div className="page"><p className="muted">That box score wasn't kept. The game keeps box scores for the team you follow, tournament games and the last few days.</p></div>;
  return (
    <div className="page">
      <p className="muted">{longDate(g.day)}{g.site && g.neutral ? `, ${g.site}` : `, ${w.schools[g.homeId].arena.name}`}{g.tourneyId ? `. ${st.tourneys[g.tourneyId]?.name}` : ''}{g.neutral ? '' : `. Attendance: ${attendance(w, g).toLocaleString()} of ${w.schools[g.homeId].arena.capacity.toLocaleString()}`}</p>
      <GameView g={box} onTeam={(id) => go({ page: 'team', id })} />
    </div>
  );
}

export function unreadCount(st: SeasonState | undefined): number { return st ? st.inbox.filter((m) => !m.read).length : 0; }
