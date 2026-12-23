import { useState } from 'react';
import type { AwardRow, NewsScope, SocialPost, World } from '../../core/types';
import { caseWords } from '../../league/ncaa';
import { activeRules } from '../../league/rulebook';
import { banText } from '../../league/state';
import { bondWords, callCoach, knownCoaches, rivalWords, rivalsOf } from '../../media/bonds';
import { setPressMode } from '../../media/press';
import { POST_KINDS, drafts, postNow, postOpen, postTargets, reporterHandle } from '../../media/social';
import { personName, schoolName, seasonText } from '../../media/state';
import { storyLine, storyNow } from '../../media/stories';
import { STYLE_WORDS, credibilityWords, repWords, reporterWords } from '../../media/words';
import { dayKey, longDate, shortDate } from '../../season/calendar';
import { Face } from '../Face';
import { TeamBadge, TeamLink } from '../bits';
import { Note } from '../roster/shared';
import { useGame } from '../store';
import { Story, frontPage } from './News';
import { PressWaiting } from './PressBox';

export type MediaTab = 'headlines' | 'social' | 'boards' | 'press' | 'rivals' | 'sport' | 'awards' | 'people';
const TABS: { id: MediaTab; label: string }[] = [
  { id: 'headlines', label: 'Headlines' }, { id: 'social', label: 'Social' }, { id: 'boards', label: 'Message boards' }, { id: 'press', label: 'Press' },
  { id: 'rivals', label: 'Rivals and coaches' }, { id: 'sport', label: 'Around the sport' }, { id: 'awards', label: 'Awards' }, { id: 'people', label: 'People' },
];

/** Everything being written, posted and yelled about (Part 13). */
export function MediaPage({ tab: first }: { tab?: MediaTab }) {
  const { world } = useGame();
  useGame((s) => s.tick);
  const w = world!;
  const [tab, setTab] = useState<MediaTab>(first ?? 'headlines');
  const coach = !!w.career?.user;
  return (
    <div className="page">
      <h1 className="page-title">Media</h1>
      <div className="level-tabs" role="tablist">
        {TABS.filter((t) => coach || t.id !== 'press').map((t) => <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'level-tab on' : 'level-tab'} onClick={() => setTab(t.id)}>{t.label}</button>)}
      </div>
      {tab === 'headlines' && <Headlines w={w} />}
      {tab === 'social' && <Social w={w} />}
      {tab === 'boards' && <Boards w={w} />}
      {tab === 'press' && <Press w={w} />}
      {tab === 'rivals' && <Rivals w={w} />}
      {tab === 'sport' && <Sport w={w} />}
      {tab === 'awards' && <Awards w={w} />}
      {tab === 'people' && <People w={w} />}
    </div>
  );
}

const PAGE = 20;

function Headlines({ w }: { w: World }) {
  const [scope, setScope] = useState<'all' | NewsScope | 'you'>('all');
  const [n, setN] = useState(PAGE);
  const mine = w.seasonState?.followTeamId;
  const conf = mine ? w.teams[mine]?.conferenceId : undefined;
  const news = (w.press?.news ?? []).filter((x) =>
    scope === 'all' ? x.scope !== 'conference' || !x.confId || x.confId === conf
      : scope === 'you' ? x.you || (!!mine && x.teamIds.includes(mine))
        : scope === 'conference' ? x.scope === 'conference' && (!x.confId || x.confId === conf) : x.scope === scope);
  const list = frontPage(w, news);
  const story = storyNow(w);
  const now = story && storyLine(w, story);
  const pick = (s: typeof scope) => { setScope(s); setN(PAGE); };
  return (
    <>
      <div className="filters">
        <div className="segmented" role="group" aria-label="Which news">
          {([['all', 'Everything'], ['national', 'National'], ...(mine ? [['conference', 'Our conference'], ['local', 'Local'], ['you', 'About us']] : [])] as [typeof scope, string][]).map(([k, l]) => <button key={k} className={scope === k ? 'on' : ''} aria-pressed={scope === k} onClick={() => pick(k)}>{l}</button>)}
        </div>
      </div>
      <Masthead w={w} local={scope === 'local' || scope === 'you'} />
      {!list.length && <p className="muted">Nothing here yet. Move the clock and the writers will find something.</p>}
      <div className="paper">
        <div className="paper-main">{list.slice(0, n).map((x, i) => <Story key={x.id} n={x} lead={i === 0} />)}
          {list.length > n && <button className="ghost" onClick={() => setN(n + PAGE)}>Older stories</button>}
        </div>
        <aside className="paper-side">
          {now && <div className="report"><h2>The story of your season</h2><h3>{now.title}</h3><p>{now.body}</p></div>}
          {w.press?.storm && <div className="report storm"><h2>Still in the news</h2><p>People are still asking about {w.press.storm.text}.</p></div>}
          <Bubble w={w} />
        </aside>
      </div>
    </>
  );
}

function localPaper(w: World, teamId: string): string | undefined {
  const s = w.schools[teamId];
  const papers = Object.values(w.mediaOutlets).filter((o) => (o.kind === 'local' || o.kind === 'regional') && o.region === s.state);
  return (papers.find((o) => o.name.startsWith(s.city)) ?? papers.find((o) => o.kind === 'regional') ?? papers[0])?.name;
}

/** The top of the front page (15.02). Your local paper when you have one, the national desk otherwise. */
function Masthead({ w, local }: { w: World; local: boolean }) {
  const mine = w.seasonState?.followTeamId;
  const paper = local && mine ? localPaper(w, mine) : undefined;
  return (
    <header className="masthead">
      <h2>{paper ?? 'The National Hoops Desk'}</h2>
      <p><span>{longDate(dayKey(w.date))}</span><span>{paper ? `Covering ${w.schools[mine!].short} ${w.schools[mine!].nickname}` : 'All of college basketball, every morning'}</span></p>
    </header>
  );
}

/** Last teams in and first teams out, with a name on it (13.11). */
export function Bubble({ w }: { w: World }) {
  const b = w.press?.bubble;
  if (!b) return null;
  const by = b.byId ? w.media[b.byId] : undefined;
  return (
    <div className="report">
      <h2>Bubble watch</h2>
      <p className="byline">{by ? `${personName(by)}, ` : ''}{shortDate(b.day)}</p>
      <p><strong>Last ones in:</strong> {b.in.map((id, i) => <span key={id}>{i > 0 && ', '}<TeamLink id={id} /></span>)}.</p>
      <p><strong>First ones out:</strong> {b.out.map((id, i) => <span key={id}>{i > 0 && ', '}<TeamLink id={id} /></span>)}.</p>
    </div>
  );
}

const count = (n: number) => (n >= 1_000_000 ? `${(n / 1_000_000).toFixed(1)}M` : n >= 10_000 ? `${Math.round(n / 1000)}K` : n.toLocaleString());

function Social({ w }: { w: World }) {
  const [who, setWho] = useState<'all' | 'fan' | 'media' | 'player' | 'you'>('all');
  const [n, setN] = useState(30);
  const u = w.career?.user;
  const list = (w.press?.social ?? []).filter((p) => who === 'all' || p.by === who || (who === 'player' && p.by === 'recruit')).slice().reverse();
  return (
    <section className="paper">
      <div className="paper-main">
        <div className="filters"><div className="segmented" role="group" aria-label="Whose posts">
          {([['all', 'Everyone'], ['fan', 'Fans'], ['media', 'Press'], ['player', 'Players and recruits'], ...(u ? [['you', 'You']] : [])] as [typeof who, string][]).map(([k, l]) => <button key={k} className={who === k ? 'on' : ''} aria-pressed={who === k} onClick={() => setWho(k)}>{l}</button>)}
        </div></div>
        {!list.length && <p className="muted">Quiet for now. {who === 'you' ? 'You have not posted anything.' : 'It will not stay that way.'}</p>}
        <ul className="posts">{list.slice(0, n).map((p) => <Post key={p.id} w={w} p={p} />)}</ul>
        {list.length > n && <button className="ghost" onClick={() => setN(n + 30)}>Keep scrolling</button>}
      </div>
      {u?.status === 'employed' && <aside className="paper-side"><Composer w={w} /></aside>}
    </section>
  );
}

function Post({ w, p }: { w: World; p: SocialPost }) {
  const person = p.personId ? w.players[p.personId] ?? w.coaches[p.personId] ?? w.media[p.personId] : undefined;
  const school = p.teamId ? w.schools[p.teamId] : undefined;
  return (
    <li className={p.by === 'you' ? 'post mine' : 'post'}>
      {person ? <Face face={person.face} size={44} jersey={p.by === 'player' ? school?.colors.primary : undefined} /> : school ? <TeamBadge school={school} size={44} /> : <span className="post-blank" aria-hidden="true">{p.name[0]}</span>}
      <div>
        <p className="post-head"><strong>{p.name}</strong> <span className="muted small">{p.handle.startsWith('@') ? p.handle : `@${p.handle}`}, {shortDate(p.day)}</span></p>
        <p>{p.text}</p>
        <p className="muted small">{count(p.likes)} {p.likes === 1 ? 'like' : 'likes'}</p>
        {!!p.replies?.length && <ul className="replies">{p.replies.map((r, i) => <li key={i}><strong>{r.name}</strong> {r.text}</li>)}</ul>}
      </div>
    </li>
  );
}

/** Your own account (13.06). You pick what it is about and which draft goes out. */
function Composer({ w }: { w: World }) {
  const { act } = useGame();
  const kinds = POST_KINDS.filter((k) => postOpen(w, k));
  const [picked, setKind] = useState(kinds[0].id);
  const k = kinds.find((x) => x.id === picked) ?? kinds[0];
  const targets = k.pick ? postTargets(w, k.id) : [];
  const [at, setAt] = useState('');
  const target = k.pick ? (targets.some((t) => t.id === at) ? at : targets[0]?.id) : undefined;
  const stuck = !!k.pick && !target;
  const today = (w.press?.posts ?? []).filter((p) => p.day === dayKey(w.date)).length;
  return (
    <div className="report">
      <h2>Post something</h2>
      <label className="ctl-field wide">What about?
        <select value={k.id} onChange={(e) => setKind(e.target.value)}>{kinds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>
      </label>
      <p className="muted small">{k.blurb}</p>
      {k.pick && !stuck && <label className="ctl-field wide">Who?<select value={target} onChange={(e) => setAt(e.target.value)}>{targets.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}</select></label>}
      {stuck ? <p className="muted">{k.pick === 'recruit' ? 'There is nobody on your recruiting board to post about.' : 'There is nobody to post about.'}</p> : (
        <ul className="talk-options">{drafts(w, k.id, target).map((d) => <li key={d}><button className="talk" disabled={today >= 2} onClick={() => act('post', (x) => postNow(x, k.id, d, target))}><span>{d}</span></button></li>)}</ul>
      )}
      <Note k="post" />
      <p className="muted small">{today >= 2 ? 'That is enough for one day.' : 'Pick a draft and it goes out right away. New drafts come every week.'}</p>
    </div>
  );
}

function Boards({ w }: { w: World }) {
  const list = [...(w.press?.boards ?? [])].reverse();
  if (!list.length) return <p className="muted">{w.seasonState?.followTeamId ? 'The message boards are quiet. Give them a game to argue about.' : 'Follow a team or take a job to read its message boards.'}</p>;
  return (
    <div className="boards">
      {list.map((b) => (
        <article key={b.id} className="board">
          <h3>{b.title}</h3>
          <p className="muted small">{schoolName(w, b.teamId)} board, {shortDate(b.day)}</p>
          <ul className="replies">{b.posts.map((p, i) => <li key={i}><strong>{p.name}</strong> {p.text}</li>)}</ul>
        </article>
      ))}
    </div>
  );
}

function Press({ w }: { w: World }) {
  const { mutate } = useGame();
  const m = w.press;
  const mine = w.seasonState?.followTeamId;
  const beat = Object.values(w.media).filter((x) => mine && x.beatTeamIds.includes(mine));
  const known = Object.keys(m?.reporters ?? {}).map((id) => w.media[id]).filter((x) => x && !beat.includes(x)).slice(0, 12);
  const waiting = (m?.pressers.length ?? 0) > 0;
  return (
    <section className="two-col">
      <div>
        <h2>Waiting on you</h2>
        <PressWaiting />
        {!waiting && <p className="muted">Nobody needs you at a microphone right now.</p>}
        <Note k="press" />
        <h3>Which ones do you do yourself?</h3>
        <div className="segmented" role="group" aria-label="Press conferences you do yourself">
          {([['all', 'All of them'], ['big', 'The big ones'], ['staff', 'As few as possible']] as const).map(([k, l]) => <button key={k} className={m?.mode === k ? 'on' : ''} aria-pressed={m?.mode === k} onClick={() => mutate((x) => setPressMode(x, k))}>{l}</button>)}
        </div>
        <p className="muted small">Your assistants handle the rest. Some nights only the head coach will do.</p>
        <h2>The people who cover you</h2>
        <ul className="people">
          {[...beat, ...known].map((x) => <li key={x.id}><Face face={x.face} size={44} /><span><strong>{personName(x)}</strong>, {w.mediaOutlets[x.outletId]?.name}<br /><span className="muted">{STYLE_WORDS[x.style] ?? ''}. {reporterWords(w, x.id)}.</span></span></li>)}
          {!beat.length && !known.length && <li className="muted">Nobody covers you right now.</li>}
        </ul>
      </div>
      <div>
        <h2>How you come across</h2>
        <dl className="facts words">{repWords(w).map((r) => <div key={r.label}><dt>{r.label}</dt><dd>{r.text}</dd></div>)}</dl>
      </div>
    </section>
  );
}

function Rivals({ w }: { w: World }) {
  const { act, go } = useGame();
  const mine = w.seasonState?.followTeamId;
  const list = mine ? rivalsOf(w, mine, 6) : [];
  const coaches = w.career?.user ? knownCoaches(w).slice(0, 24) : [];
  if (!mine && !coaches.length) return <p className="muted">Follow a team or take a job to have rivals.</p>;
  return (
    <section className="two-col">
      <div>
        <h2>Rivalries</h2>
        {!list.length && <p className="muted">Nobody hates you yet.</p>}
        {list.map((r) => (
          <div key={r.id} className="coach-card">
            <TeamBadge school={w.schools[r.id]} size={52} />
            <div>
              <h3><TeamLink id={r.id} /></h3>
              <p>{rivalWords(r.heat)}{r.file?.name ? ` The winner takes ${r.file.name}.` : ''}</p>
              {!!r.file?.notes.length && <ul className="replies">{[...r.file.notes].reverse().slice(0, 4).map((n, i) => <li key={i}><span className="muted small">{shortDate(n.day)}, {n.day.slice(0, 4)}</span> {n.text}</li>)}</ul>}
            </div>
          </div>
        ))}
      </div>
      {coaches.length > 0 && (
        <div>
          <h2>Other coaches</h2>
          <p className="muted">A call takes an hour. Friends share scouting, set up games and put in a good word when a school in their league is hiring. People who do not like you make calls too.</p>
          <Note k="call" />
          <ul className="people">{coaches.map(({ c, v, bond }) => (
            <li key={c.id}>
              <Face of={c} face={c.face} size={48} jersey={c.teamId ? w.schools[c.teamId]?.colors.primary : undefined} />
              <span className="grow"><button className="link" onClick={() => go({ page: 'coach', id: c.id })}>{personName(c)}</button>{c.teamId && <span className="muted">, {schoolName(w, c.teamId)}</span>}<br />{bondWords(v)}{bond?.notes.length ? <span className="muted small"> {bond.notes[bond.notes.length - 1].text}</span> : null}</span>
              <button className="ghost" onClick={() => act('call', (x) => callCoach(x, c.id))}>Call</button>
            </li>
          ))}</ul>
        </div>
      )}
    </section>
  );
}

const STATUS: Record<string, string> = { rumor: 'Rumored', announced: 'Announced', done: 'Done', dead: 'Fell through', proposed: 'Up for a vote', passed: 'Passed', failed: 'Voted down', active: 'In effect', replaced: 'Replaced since' };

/** Realignment, the rulebook, programs coming and going, and NCAA trouble (1.19 to 1.21, 11.15). */
function Sport({ w }: { w: World }) {
  const life = w.life;
  const moves = [...(life?.moves ?? [])].reverse().slice(0, 40);
  const changes = [...(life?.changes ?? [])].reverse();
  const programs = [...(life?.programs ?? [])].reverse().slice(0, 24);
  const cases = [...(life?.cases ?? [])].reverse().slice(0, 24);
  const out = Object.keys(life?.bans ?? {}).filter((id) => w.teams[id] && banText(w, id));
  const confName = (id: string) => w.conferences[id]?.short ?? id;
  const rules = activeRules(w);
  return (
    <>
      <h2>Changing leagues</h2>
      {moves.length ? (
        <table className="table compact"><thead><tr><th>School</th><th>From</th><th>To</th><th>Starts</th><th></th></tr></thead><tbody>
          {moves.map((m) => <tr key={m.id}><td><TeamLink id={m.teamId} /></td><td>{confName(m.from)}</td><td>{confName(m.to)}</td><td>{m.status === 'dead' ? '' : seasonText(m.season)}</td><td>{STATUS[m.status]}</td></tr>)}
        </tbody></table>
      ) : <p className="muted">Every league looks the way it did last year. It never lasts.</p>}
      <section className="two-col">
        <div>
          <h2>The rulebook</h2>
          {changes.length ? <ul className="plain ruled">{changes.map((c) => <li key={c.id}><strong>{c.title}</strong> <span className="tag">{STATUS[c.status]}</span><br />{c.text}<br /><span className="muted small">{c.status === 'proposed' ? `The vote is ${longDate(c.vote)}.` : c.status === 'failed' ? '' : `From the ${seasonText(c.season)} season.`}</span></li>)}</ul>
            : <p className="muted">No changes since this world began.</p>}
          {rules.length > 0 && <p className="prose">{rules.join(' ')}</p>}
        </div>
        <div>
          <h2>Programs coming and going</h2>
          {programs.length ? <ul className="plain ruled">{programs.map((p, i) => <li key={i}><strong>{w.teams[p.teamId] ? <TeamLink id={p.teamId} /> : p.name}</strong><br />{p.text}<br /><span className="muted small">{p.kind === 'closed' ? `Its last season was ${seasonText(p.season - 1)}.` : `First season: ${seasonText(p.season)}.`}</span></li>)}</ul> : <p className="muted">Nobody has started, moved up or shut down a team lately.</p>}
        </div>
      </section>
      <h2>In trouble with the NCAA</h2>
      {out.length > 0 && <ul className="plain">{out.map((id) => <li key={id}><TeamLink id={id} />: {banText(w, id)}</li>)}</ul>}
      {cases.length ? <ul className="plain ruled">{cases.map((c) => <li key={c.id}><strong><TeamLink id={c.teamId} /></strong> <span className="muted small">{c.kind === 'recruiting' ? 'Recruiting' : 'Academics'}, opened {shortDate(c.opened)}, {c.opened.slice(0, 4)}</span><br />{caseWords(c)}</li>)}</ul> : <p className="muted">No open cases.</p>}
    </>
  );
}

function Awards({ w }: { w: World }) {
  const { go } = useGame();
  const rows = w.press?.awards ?? [];
  const seasons = [...new Set(rows.map((r) => r.season))].sort((a, b) => b - a);
  const mine = w.teams[w.seasonState?.followTeamId ?? ''];
  const [season, setSeason] = useState<number | null>(null);
  const [scope, setScope] = useState('national');
  const y = season ?? seasons[0];
  const scopes = [...new Set(rows.filter((r) => r.season === y).map((r) => r.scope))].filter((s) => s !== 'national').sort((a, b) => (w.conferences[a]?.short ?? a).localeCompare(w.conferences[b]?.short ?? b, undefined, { numeric: true }));
  const shown = rows.filter((r) => r.season === y && r.scope === (scopes.includes(scope) ? scope : 'national'));
  const levels = [...new Set(shown.map((r) => r.level))];
  const who = (r: AwardRow) => r.winners.map((x, i) => (
    <span key={x.id + i}>{i > 0 && ', '}{(x.kind === 'player' ? w.players[x.id] || w.roster?.pros[x.id] : w.coaches[x.id]) ? <button className="link" onClick={() => go({ page: x.kind, id: x.id })}>{x.name}</button> : x.name} <span className="muted">({schoolName(w, x.teamId)}{x.note ? `, ${x.note}` : ''})</span></span>
  ));
  const pre = w.press?.preseason;
  const hall = [...(w.press?.hall ?? [])].reverse();
  return (
    <>
      {pre && pre.season === w.season && <><h2>Preseason All-America team</h2><p className="prose">{pre.allAmericans.map((x, i) => <span key={x.id}>{i > 0 && ', '}<button className="link" onClick={() => go({ page: 'player', id: x.id })}>{x.name}</button> ({schoolName(w, x.teamId)})</span>)}</p></>}
      <h2>Season awards</h2>
      {seasons.length ? (
        <>
          <div className="filters">
            <label className="inline">Season <select value={y} onChange={(e) => setSeason(Number(e.target.value))}>{seasons.map((s) => <option key={s} value={s}>{seasonText(s)}</option>)}</select></label>
            <label className="inline">Given by <select value={scopes.includes(scope) ? scope : 'national'} onChange={(e) => setScope(e.target.value)}><option value="national">National</option>{mine && scopes.includes(mine.conferenceId) && <option value={mine.conferenceId}>{w.conferences[mine.conferenceId].short} (ours)</option>}{scopes.filter((s) => s !== mine?.conferenceId).map((s) => <option key={s} value={s}>{w.conferences[s]?.short ?? s}</option>)}</select></label>
          </div>
          {levels.map((l) => (
            <section key={l}>
              {levels.length > 1 && <h3>{{ D1: 'Division I', D2: 'Division II', D3: 'Division III', NAIA: 'NAIA', JUCO: 'Junior college' }[l]}</h3>}
              <table className="table compact"><tbody>{shown.filter((r) => r.level === l).map((r, i) => <tr key={i}><td className="award-name"><strong>{r.award}</strong></td><td>{who(r)}</td></tr>)}</tbody></table>
            </section>
          ))}
        </>
      ) : <p className="muted">The first awards come out in March.</p>}
      <h2>Hall of Fame</h2>
      {hall.length ? hall.map((h) => <section key={h.season}><h3>Class of {h.season + 1}</h3><ul className="plain">{h.names.map((x) => <li key={x.name}><strong>{x.name}</strong>{x.you ? ' (you)' : ''}, {x.note}</li>)}</ul></section>) : <p className="muted">The next class is announced at the Final Four.</p>}
    </>
  );
}

const ROLE: Record<string, string> = { 'national-columnist': 'National columnists', 'tv-analyst': 'TV analysts', 'recruiting-writer': 'Recruiting writers', bracketologist: 'Bracketologists', podcaster: 'Podcasters', 'radio-host': 'Radio hosts' };

function People({ w }: { w: World }) {
  return (
    <>
      <p className="lede">The people who cover the sport. Every school also has its own beat writers, listed on the team page.</p>
      {Object.keys(ROLE).map((r) => (
        <section key={r}>
          <h2>{ROLE[r]}</h2>
          <ul className="people grid">
            {Object.values(w.media).filter((m) => m.role === r).map((m) => (
              <li key={m.id}><Face face={m.face} size={44} /><span><strong>{personName(m)}</strong> <span className="muted small">{reporterHandle(m)}</span><br /><span className="muted">{w.mediaOutlets[m.outletId]?.name}. {STYLE_WORDS[m.style] ?? ''}. {credibilityWords(m.credibility)}</span></span></li>
            ))}
          </ul>
        </section>
      ))}
    </>
  );
}
