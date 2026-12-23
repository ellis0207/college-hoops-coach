import type { InboxItem, MediaFigure, MediaWorld, NewsItem, Reputations, SocialPost, Team, UserCareer, World } from '../core/types';
import { Rng, clamp, hashString } from '../core/rng';
import { dayKey } from '../season/calendar';
import { notify } from '../season/inbox';

/** Storage and small helpers shared by everything in the media world. */

const KEEP_NEWS = 520;
const KEEP_SOCIAL = 240;
const KEEP_BOARDS = 36;

export function ensureMedia(world: World): MediaWorld {
  world.press ??= {
    nextId: 1, news: [], social: [], boards: [], used: {}, awards: [], power: [], hall: [], week: [], rivals: {}, bonds: {}, reporters: {},
    rep: freshRep(), pressers: [], mode: 'big', posts: [], stories: [], bets: [],
  };
  return world.press;
}
export const freshRep = (): Reputations => ({ recruits: 50, coaches: 50, ads: 50, media: 50, fans: 50, rivals: 45 });

export const schoolName = (world: World, id: string): string => world.schools[id]?.short ?? 'The school';
export const personName = (p: { firstName: string; lastName: string }): string => `${p.firstName} ${p.lastName}`;
export const seasonText = (y: number): string => `${y}-${String((y + 1) % 100).padStart(2, '0')}`;
/** "a", "a and b", "a, b and c". */
export const andList = (xs: string[]): string => (xs.length < 2 ? xs[0] ?? '' : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`);

// ---------------- templates that rarely repeat (13.22) ----------------

/** Pick a line from a bank, skipping the ones used most recently for the same purpose. */
export function line(world: World, key: string, bank: readonly string[], rng: Rng, vars: Record<string, string | number> = {}): string {
  const m = ensureMedia(world);
  const used = (m.used[key] ??= []);
  const open = bank.map((_, i) => i).filter((i) => !used.includes(i));
  const i = open.length ? rng.pick(open) : rng.int(0, bank.length - 1);
  used.push(i);
  const keep = Math.floor(bank.length * 0.7);
  if (used.length > keep) used.splice(0, used.length - keep);
  return fill(bank[i], vars);
}

/** Swap {name} for its value, and start the sentence with a capital. */
export function fill(text: string, vars: Record<string, string | number>): string {
  const out = text.replace(/\{(\w+)\}/g, (_m, k: string) => String(vars[k] ?? ''));
  return out.replace(/^(["']?)([a-z])/, (_m, q: string, c: string) => q + c.toUpperCase()).replace(/([.!?]["']? )([a-z])/g, (_m, a: string, c: string) => a + c.toUpperCase());
}

// ---------------- writing things down ----------------

type NewsIn = Omit<NewsItem, 'id' | 'day'> & { inbox?: boolean; kind?: InboxItem['kind'] };

/** Publish a story. `inbox` also puts it on your desk. */
export function tell(world: World, n: NewsIn): NewsItem {
  const m = ensureMedia(world);
  const { inbox, kind, ...rest } = n;
  const item: NewsItem = { ...rest, id: m.nextId++, day: dayKey(world.date) };
  m.news.push(item);
  if (m.news.length > KEEP_NEWS) {
    // Small local items go first, then the oldest.
    const cut = m.news.length - KEEP_NEWS;
    for (let k = 0; k < cut; k++) { const i = m.news.findIndex((x, j) => j < m.news.length / 2 && !x.big && !x.you); m.news.splice(Math.max(0, i), 1); }
  }
  if (inbox && world.seasonState) notify(world.seasonState, world.date, { kind: kind ?? 'news', title: n.title, body: n.body, ...(n.teamIds[0] ? { teamId: n.teamIds[0] } : {}) });
  return item;
}

export function say(world: World, p: Omit<SocialPost, 'id' | 'day'>): SocialPost {
  const m = ensureMedia(world);
  const post: SocialPost = { ...p, id: m.nextId++, day: dayKey(world.date) };
  m.social.push(post);
  if (m.social.length > KEEP_SOCIAL) m.social.splice(0, m.social.length - KEEP_SOCIAL);
  return post;
}

export function thread(world: World, teamId: string, title: string, posts: { name: string; text: string }[]): void {
  const m = ensureMedia(world);
  m.boards.push({ id: m.nextId++, day: dayKey(world.date), teamId, title, posts });
  if (m.boards.length > KEEP_BOARDS) m.boards.splice(0, m.boards.length - KEEP_BOARDS);
}

// ---------------- who is writing ----------------

export function beatWriters(world: World, teamId: string): MediaFigure[] {
  return Object.values(world.media).filter((m) => m.beatTeamIds.includes(teamId));
}
export function reporters(world: World, roles: MediaFigure['role'][]): MediaFigure[] {
  return Object.values(world.media).filter((m) => roles.includes(m.role));
}
export function byline(world: World, id?: string): string {
  const m = id ? world.media[id] : undefined;
  return m ? `${personName(m)}, ${world.mediaOutlets[m.outletId]?.name ?? 'freelance'}` : 'Staff report';
}
/** Hidden 0-100 standing with one reporter. Homers start warmer than skeptics. */
export function reporterRel(world: World, id: string): number {
  const m = world.media[id];
  return ensureMedia(world).reporters[id] ?? clamp(50 + (m?.bias ?? 0) * 1.6 + ((hashString(`rel:${id}`) % 100) / 100 - 0.5) * 10, 10, 90);
}
export function moveReporter(world: World, id: string | undefined, d: number): void {
  if (id && world.media[id]) ensureMedia(world).reporters[id] = clamp(reporterRel(world, id) + d, 0, 100);
}

// ---------------- hidden standing (13.13) ----------------

export function moveRep(world: World, k: keyof Reputations, d: number): void {
  const r = ensureMedia(world).rep;
  // The closer to an extreme, the harder it is to move further.
  const room = d > 0 ? (100 - r[k]) / 50 : r[k] / 50;
  r[k] = clamp(r[k] + d * Math.min(1.2, room), 0, 100);
}

export const rivalKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** You, when you are a coach with a team. */
export function me(world: World): { u: UserCareer; t: Team } | null {
  const u = world.career?.user;
  const id = u && u.status === 'employed' ? world.coaches[u.coachId]?.teamId : null;
  return u && id && world.teams[id] ? { u, t: world.teams[id] } : null;
}
/** The team the feed centers on: yours, or the one you follow. */
export const homeTeam = (world: World): Team | null => (world.seasonState?.followTeamId ? world.teams[world.seasonState.followTeamId] ?? null : null);
