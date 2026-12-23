import type { NewsItem, World } from '../../core/types';
import { addDays, dayKey, shortDate } from '../../season/calendar';
import { byline } from '../../media/state';
import { Face } from '../Face';
import { TeamLink } from '../bits';
import { useGame } from '../store';

/** What the paper would call the section. */
const SECTION: Record<NewsItem['topic'], string> = {
  game: 'Game day', rumor: 'Rumor', injury: 'Injury', hire: 'Coaching', recruiting: 'Recruiting', rankings: 'Rankings', bubble: 'Bubble watch', award: 'Awards',
  hall: 'Hall of Fame', rivalry: 'Rivalry', controversy: 'Controversy', ncaa: 'NCAA', league: 'Around the sport', opinion: 'Opinion', story: 'Feature', quote: 'Quote',
};

/** One story in a list. The lead story gets the bigger type. */
export function Story({ n, lead }: { n: NewsItem; lead?: boolean }) {
  const { world } = useGame();
  const w = world!;
  const by = n.byId ? w.media[n.byId] : undefined;
  return (
    <article className={`story${lead ? ' lead' : ''}${n.you ? ' you' : ''}`}>
      <p className="story-tag">{SECTION[n.topic]}, {shortDate(n.day)}</p>
      <h3>{n.title}</h3>
      <p className="prose">{n.body}</p>
      <p className="story-by">
        {by && <Face face={by.face} size={28} />}
        <span>{byline(w, n.byId)}</span>
        {n.teamIds.slice(0, 3).map((id) => <TeamLink key={id} id={id} />)}
      </p>
    </article>
  );
}

/** Newest first. The biggest story of the last few days leads. */
export function frontPage(w: World, items: NewsItem[]): NewsItem[] {
  const list = [...items].reverse();
  const since = addDays(dayKey(w.date), -4);
  const i = list.findIndex((n) => n.big && n.day >= since);
  return i > 0 ? [list[i], ...list.slice(0, i), ...list.slice(i + 1)] : list;
}

/** The few headlines worth seeing on the office page. */
export function OfficeNews() {
  const { world, go } = useGame();
  const news = world!.press?.news ?? [];
  if (!news.length) return null;
  const near = new Set([world!.teams[world!.seasonState?.followTeamId ?? '']?.conferenceId]);
  const mine = world!.seasonState?.followTeamId;
  const list = frontPage(world!, news.filter((n) => n.scope === 'national' || n.you || (mine && n.teamIds.includes(mine)) || (n.confId && near.has(n.confId)))).slice(0, 5);
  return (
    <>
      <h2>Headlines</h2>
      <ul className="inbox-mini">
        {list.map((n) => <li key={n.id}><button className="link-plain" onClick={() => go({ page: 'media' })}><span className="muted small">{shortDate(n.day)}</span> {n.title}</button></li>)}
      </ul>
      <p><button className="link" onClick={() => go({ page: 'media' })}>All the news</button></p>
    </>
  );
}
