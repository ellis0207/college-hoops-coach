import type { MediaOutlet, Motivations, Player, Position, RecruitFile, Suitor, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { overall } from '../gen/player';
import { INTERNATIONAL, STATES, distanceMiles } from '../gen/geo';
import { addDays, dayKey, seasonCalendar, type DayKey } from '../season/calendar';
import { recordNow } from '../season/standings';
import { notify } from '../season/inbox';
import { agentMarkup, agentOf, aiPay, askingPrice, committedMoney, hash01, hashNormal, makeContract, marketValue, offerWorth, publicQuality, teamQuality, tidy, totalBudget } from './market';
import { eligibilityDone, ruleSetFor, signingOpen } from './rules';
import { opt } from '../core/options';
import { coachPull } from '../career/effects';

/**
 * The recruiting market (Part 7), shared by high school seniors, junior college transfers and the portal.
 * Every player has a list of schools after him, each with a hidden mix of fit and effort. AI programs and
 * yours are scored by the same rules when he decides.
 */

// ---------------- recruiting services (7.03) ----------------

export const services = (world: World): MediaOutlet[] => Object.values(world.mediaOutlets).filter((o) => o.kind === 'recruiting');

const yearsOut = (world: World, p: Player) => Math.max(0, p.gradYear - world.season - 1);

/** One service's private grade. They share some blind spots and disagree on the rest. */
function grade(world: World, p: Player, service: string): number {
  const base = overall(p.ratings, p.position) * 0.45 + p.potential * 0.55 + (p.heightIn - 78) * 0.4 + yearsOut(world, p) * 2.4;
  return base + hashNormal(`svc:${p.id}`) * 2.8 + hashNormal(`svc:${service}:${p.id}`) * 3.2;
}
/** Stars go by place in the class, the way real services hand them out. */
const starsFor = (rank: number) => (rank <= 26 ? 5 : rank <= 140 ? 4 : rank <= 520 ? 3 : rank <= 1400 ? 2 : rank <= 2400 ? 1 : 0);

export function serviceStars(world: World, p: Player, service: string): number {
  return p.status === 'hs' ? starsFor(nationalRanks(world, p.gradYear, service).get(p.id) ?? 9999) : p.stars;
}

const rankMemo = new WeakMap<World, Map<string, Map<string, number>>>();

/** National rank by service, or the composite when no service is named. */
export function nationalRanks(world: World, gradYear: number, service?: string): Map<string, number> {
  const memo = rankMemo.get(world) ?? rankMemo.set(world, new Map()).get(world)!;
  const key = `${gradYear}:${service ?? 'all'}:${world.date.year}-${world.date.month}`;
  const hit = memo.get(key);
  if (hit) return hit;
  const ids = service ? [service] : services(world).map((s) => s.id);
  const list = Object.values(world.players).filter((p) => p.gradYear === gradYear && p.status === 'hs');
  const g = new Map(list.map((p) => [p.id, ids.reduce((a, s) => a + grade(world, p, s), 0) / Math.max(1, ids.length)]));
  list.sort((a, b) => g.get(b.id)! - g.get(a.id)! || (a.id < b.id ? -1 : 1));
  const out = new Map(list.map((p, i) => [p.id, i + 1]));
  memo.set(key, out);
  return out;
}

/** Services update their ratings (7.27). Returns the biggest movers. */
export function rerate(world: World): { p: Player; from: number; to: number }[] {
  rankMemo.delete(world);
  const movers: { p: Player; from: number; to: number }[] = [];
  for (const p of Object.values(world.players)) {
    if (p.status !== 'hs') continue;
    const to = starsFor(nationalRanks(world, p.gradYear).get(p.id) ?? 9999);
    if (to !== p.stars) { movers.push({ p, from: p.stars, to }); p.stars = to; }
  }
  return movers.sort((a, b) => Math.max(b.to, b.from) - Math.max(a.to, a.from));
}

// ---------------- the people around him (7.05) ----------------

export interface Influencer { key: 'parent' | 'hs-coach' | 'travel-coach' | 'handler' | 'self'; label: string; line: string }

/** Who really drives the decision. Hidden until your staff gets close. */
export function influencerOf(world: World, p: Player): Influencer {
  const r = hash01(`infl:${p.id}`);
  const aau = world.aau[world.highSchools[p.highSchoolId]?.aauProgramId ?? ''];
  if (p.recruit?.kind === 'portal' || r < 0.25) return { key: 'self', label: 'The player', line: 'He is making this decision himself.' };
  if (r < 0.6) return { key: 'parent', label: 'His parents', line: 'His parents have the final say.' };
  if (r < 0.78) return { key: 'hs-coach', label: 'His high school coach', line: 'He leans on his high school coach for everything.' };
  if (r < 0.93 && aau) return { key: 'travel-coach', label: 'His travel-ball coach', line: `His coach with ${aau.name} is steering this.` };
  return { key: 'handler', label: 'A family friend', line: 'A family friend is handling the process, and he wants to be courted.' };
}

export const isInternational = (p: Player) => p.hometown.country !== 'USA';

/** Former pros and others whose amateur status needs clearing (7.19, 8.14). */
export function clearanceRisk(p: Player): 'none' | 'review' | 'former-pro' {
  if (!isInternational(p)) return 'none';
  const r = hash01(`amateur:${p.id}`);
  return r < 0.12 ? 'former-pro' : r < 0.32 ? 'review' : 'none';
}

// ---------------- shared context for one day of the market ----------------

interface TeamView { q: number; depth: Record<Position, number[]>; dev: number; recruiting: number; pct: number; returning: number }

export interface Market {
  world: World;
  day: DayKey;
  rng: Rng;
  /** Teams from weakest to strongest. */
  ladder: Team[];
  commits: Map<string, number>;
  /** Money promised to each school's commitments for next season. */
  promised: Map<string, number>;
  /** Everyone with a recruiting file, and everyone whose deal is under review, as the day began. */
  files: Player[];
  deals: Player[];
  views: Map<string, TeamView>;
  /** After the season, a full AI program can move on from its last man to take a clearly better player. */
  makeRoom?: (teamId: string, p: Player) => boolean;
}

export function openMarket(world: World, day: DayKey, label: string): Market {
  const ladder = Object.values(world.teams).sort((a, b) => teamQuality(a) - teamQuality(b) || (a.id < b.id ? -1 : 1));
  const commits = new Map<string, number>();
  const promised = new Map<string, number>();
  const files: Player[] = [];
  const deals: Player[] = [];
  for (const id in world.players) {
    const p = world.players[id];
    if (p.nextContract?.review || p.contract?.review || p.nextContract?.rejected) deals.push(p);
    if (!p.recruit) continue;
    files.push(p);
    const to = p.recruit.to;
    if (!to) continue;
    commits.set(to, (commits.get(to) ?? 0) + 1);
    if (p.nextContract && !p.nextContract.rejected) promised.set(to, (promised.get(to) ?? 0) + p.nextContract.amount);
  }
  return { world, day, rng: new Rng(`${label}:${world.seed}:${day}`), ladder, commits, promised, files, deals, views: new Map() };
}

/** Will he be gone next season, as far as anyone knows today? */
export function isLeaving(p: Player, t: Team): boolean {
  if (p.recruit?.kind === 'portal' && !p.recruit.withdrew) return true;
  if (p.draft?.staying) return true;
  if (eligibilityDone(p, t.level)) return true;
  return t.level === 'D1' && p.classYear === 'SR' && p.returning !== true;
}

export function returningPlayers(world: World, t: Team): Player[] {
  return t.playerIds.map((id) => world.players[id]).filter((p) => p && !isLeaving(p, t));
}

function view(m: Market, id: string): TeamView {
  const hit = m.views.get(id);
  if (hit) return hit;
  const { world } = m;
  const t = world.teams[id];
  const staff = [t.headCoachId, ...t.staffIds].map((c) => world.coaches[c]).filter(Boolean);
  const back = returningPlayers(world, t);
  const depth: TeamView['depth'] = { PG: [], SG: [], SF: [], PF: [], C: [] };
  for (const p of back) depth[p.position].push(overall(p.ratings, p.position));
  const rec = recordNow(world, id);
  const gp = rec.w + rec.l;
  const best = (k: 'development' | 'recruiting') => staff.reduce((a, c) => Math.max(a, c.skills[k]), 1);
  const v: TeamView = {
    q: teamQuality(t),
    depth,
    dev: ((world.coaches[t.headCoachId]?.skills.development ?? 10) + best('development')) / 40,
    recruiting: ((world.coaches[t.headCoachId]?.skills.recruiting ?? 10) + best('recruiting')) / 2,
    pct: gp >= 8 ? rec.w / gp : clamp(0.25 + t.prestige / 160 + (t.fanMood - 50) / 250, 0.2, 0.85),
    returning: back.length,
  };
  m.views.set(id, v);
  return v;
}

const CLASS_SIZE = { D1: 3, D2: 3, D3: 5, NAIA: 3, JUCO: 8 } as const;

/** Is there a spot for one more? Before the season ends, high school classes are held to a normal size. */
export function hasRoom(m: Market, id: string, p?: Player): boolean {
  const t = m.world.teams[id];
  const commits = m.commits.get(id) ?? 0;
  const mine = !!t.program && !t.program.delegate.recruiting;
  // Staffs hold a spot for a star, and stretch the class to take one.
  const star = !!p && p.status === 'hs' && p.stars >= 4;
  const limit = mine || star ? t.rosterLimit : ruleSetFor(m.world, t).target;
  if (view(m, id).returning + commits >= limit) return false;
  if (mine) return true;
  const beforeTitle = m.day <= seasonCalendar(m.world.season).title;
  return !beforeTitle || commits < CLASS_SIZE[t.level] + (star ? 2 : 0);
}

// ---------------- fit (7.04) ----------------

export const MOTIVE_KEYS: (keyof Motivations)[] = ['playingTime', 'winning', 'money', 'closeToHome', 'development', 'academics', 'prestige', 'coachRelationship', 'exposure'];

const TIER_EXPOSURE = { power: 1, high: 0.7, mid: 0.42, low: 0.25 } as const;

/** How a school really stacks up on each thing a player can care about, 0-1. Hidden. */
export function schoolStrengths(m: Market, id: string, p: Player, s?: Suitor): Record<keyof Motivations, number> {
  const { world } = m;
  const t = world.teams[id];
  const sc = world.schools[t.schoolId];
  const v = view(m, id);
  const mine = overall(p.ratings, p.position);
  const ahead = v.depth[p.position].filter((o) => o > mine + 1).length;
  const home = homeOf(p);
  const miles = home ? distanceMiles(sc.lat, sc.lon, home.lat, home.lon) : 3000;
  const ask = askingPrice(world, p, t);
  const pay = offerWorth(p, t, s?.pay ?? 0, s?.terms);
  // A bigger fan base means more companies calling (8.05).
  const market = sc.fanBase - 3;
  return {
    playingTime: clamp(1 - ahead / 2.5, 0, 1),
    winning: clamp(v.pct * 0.75 + (t.level === 'D1' ? 0.2 : 0.1), 0, 1),
    money: ask < 4000 ? 0.5 : clamp(0.1 + (0.62 * pay) / ask + market * 0.012, 0, 1.25),
    closeToHome: clamp(1.05 - miles / 1300, 0, 1),
    development: clamp(v.dev, 0, 1),
    academics: sc.academics / 5,
    prestige: clamp(0.55 + (v.q - (p.recruit?.expects ?? v.q)) / 16, 0, 1),
    coachRelationship: t.program ? clamp((t.program.rel[p.id] ?? 15) / 100, 0, 1) : clamp((s?.i ?? 40) / 100, 0, 1),
    exposure: (t.level === 'D1' ? TIER_EXPOSURE[world.conferences[t.conferenceId].tier] : 0.12) + market * 0.02,
  };
}

export function homeOf(p: Player): { lat: number; lon: number } | null {
  const st = STATES.find((x) => x.code === p.hometown.state);
  return st ? { lat: st.lat, lon: st.lon } : null;
}

/** Hidden 0-100 fit between a player and a school. */
export function fitScore(m: Market, id: string, p: Player, s?: Suitor): number {
  const have = schoolStrengths(m, id, p, s);
  let sum = 0;
  let total = 0;
  const rich = askingPrice(m.world, p, m.world.teams[id]) > 200_000;
  for (const k of MOTIVE_KEYS) {
    const w = p.motivations[k] ** 1.6 * (k === 'money' && rich ? 1.8 : 1);
    sum += w * have[k];
    total += w;
  }
  let fit = (sum / total) * 100;
  // A real step down in level is a hard sell whatever the pitch.
  const gap = (p.recruit?.expects ?? 0) - view(m, id).q;
  if (gap > 4) fit -= (gap - 4) * 3.4;
  return fit;
}

/** The number he decides on: fit, plus the work a school has put in. Hidden. */
export function pull(m: Market, id: string, p: Player, s: Suitor): number {
  const t = m.world.teams[id];
  let v = fitScore(m, id, p, s) * 0.62 + s.i * 0.38 + (s.visited ? 4 : 0);
  if (t.program) v += (t.program.trust - 70) * 0.12 + coachPull(m.world, t, p);
  return v;
}

// ---------------- building a player's list ----------------

const SUITORS = [4, 4, 5, 7, 8, 10];

function nearIndex(m: Market, q: number): number {
  let lo = 0;
  let hi = m.ladder.length - 1;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (teamQuality(m.ladder[mid]) < q) lo = mid + 1; else hi = mid; }
  return lo;
}

export function openFile(m: Market, p: Player, kind: RecruitFile['kind'], expects: number, decide: DayKey): RecruitFile {
  const file: RecruitFile = { kind, suitors: {}, expects, decide, trim: 0 };
  p.recruit = file;
  // Somebody always comes looking, even if it takes a wider search.
  for (let lower = 0; lower <= 9 && !Object.keys(file.suitors).length; lower += 3) addSuitors(m, p, SUITORS[p.stars] ?? 5, lower);
  return file;
}

/** Add schools that would plausibly want him, tilted toward home. */
export function addSuitors(m: Market, p: Player, n: number, lower: number, needRoom = false): number {
  const { world, rng, ladder } = m;
  const file = p.recruit!;
  const center = nearIndex(m, file.expects - lower);
  // Harder rivals: more schools on every player, and more work on each one (14.02).
  const push = opt(world, 'rivals');
  if (push !== 1) n = Math.max(2, Math.round(n * push));
  const spread = 28 + ladder.length * 0.02 + lower * 14;
  const home = homeOf(p);
  let added = 0;
  const value = marketValue(world, p);
  for (let i = 0; i < n * 7 && added < n; i++) {
    const t = ladder[clamp(Math.round(center + rng.normal(0, spread)), 0, ladder.length - 1)];
    if (file.suitors[t.id] || t.id === p.teamId || file.flipped?.includes(t.id)) continue;
    if (file.kind !== 'hs' && t.level === 'JUCO') continue;
    if (t.program && !t.program.delegate.recruiting) continue;
    if (needRoom && !m.makeRoom && !hasRoom(m, t.id, p)) continue;
    const s = world.schools[t.schoolId];
    const miles = home ? distanceMiles(s.lat, s.lon, home.lat, home.lon) : 1500;
    const reach = t.level === 'D1' ? 900 + t.prestige * 14 : 420;
    if (!rng.chance(clamp(1.1 - miles / (reach * 2), 0.12, 1))) continue;
    const skill = view(m, t.id).recruiting;
    const su: Suitor = { i: Math.round(clamp((22 + skill * 1.7) * push + rng.normal(0, 9), 5, 80)) };
    if (needRoom || rng.chance(0.75)) su.offer = 'firm';
    if (value > 8000) { const pay = aiPay(world, p, t, rng); if (pay >= 1000) su.pay = pay; }
    file.suitors[t.id] = su;
    added++;
  }
  return added;
}

/** Give next year's seniors their lists. Called at the start of each season. */
export function openClass(world: World, day: DayKey): void {
  const m = openMarket(world, day, 'open-class');
  const grad = world.season + 1;
  const ranks = nationalRanks(world, grad);
  const cal = seasonCalendar(world.season);
  const n = m.ladder.length;
  for (const p of Object.values(world.players)) {
    if (p.status !== 'hs' || p.gradYear !== grad) continue;
    const rank = ranks.get(p.id) ?? 4000;
    const expects = teamQuality(m.ladder[clamp(n - 1 - Math.floor(rank / 3), 0, n - 1)]);
    const r = m.rng.next();
    const late = p.stars <= 2 ? 0.3 : 0;
    const decide = r < 0.14 - late / 3 ? addDays(day, m.rng.int(1, 25))
      : r < 0.62 - late ? addDays(`${world.season}-08-25`, m.rng.int(0, 78))
        : addDays(cal.earlySigning, m.rng.int(4, p.stars <= 2 ? 190 : 165));
    if (p.recruit) { p.recruit.expects = expects; p.recruit.decide = decide; addSuitors(m, p, 5, 0); } else openFile(m, p, 'hs', expects, decide < day ? addDays(day, 3) : decide);
  }
  // Junior college sophomores can sign with four-year schools all year (7.20).
  for (const t of m.ladder) {
    if (t.level !== 'JUCO') continue;
    for (const id of t.playerIds) {
      const p = world.players[id];
      if (p && !p.recruit && eligibilityDone(p, 'JUCO')) openFile(m, p, 'juco', publicQuality(world, p) - 1.5, addDays(cal.earlySigning, m.rng.int(0, 200)));
    }
  }
}

// ---------------- the week on the trail ----------------

const TOP_WORDS = ['', 'his top ten', 'his top five', 'his final three'];

/** Every Monday: schools keep working, lists get cut, soft commitments wobble. */
export function weeklyMarket(m: Market): void {
  const { world, day, rng } = m;
  const st = world.seasonState!;
  const mine = st.followTeamId;
  const push = opt(world, 'rivals');
  for (const p of m.files) {
    const f = p.recruit;
    if (!f || f.withdrew) continue;
    if (f.to) { if (!f.signed) maybeFlip(m, p); continue; }
    for (const [id, s] of Object.entries(f.suitors)) {
      if (s.out) continue;
      const t = world.teams[id];
      if (t.program && !t.program.delegate.recruiting) { s.i = Math.max(0, s.i - 0.8); continue; }
      const skill = view(m, id).recruiting;
      const cap = (38 + skill * 2.4) * push;
      if (s.i < cap) s.i = Math.min(cap, s.i + (rng.range(0, 1.2) + skill / 14) * push);
      if (!s.offer && rng.chance(0.25)) s.offer = 'firm';
    }
    if (f.kind === 'portal') continue;
    const left = daysTo(day, f.decide);
    const stage = left <= 14 ? 3 : left <= 45 ? 2 : left <= 90 ? 1 : 0;
    if (stage > f.trim && p.stars >= 3) cutList(m, p, stage as 1 | 2 | 3, mine);
  }
}

const daysTo = (a: DayKey, b: DayKey) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

/** Top ten, top five, finalists (7.11). */
export function cutList(m: Market, p: Player, stage: 1 | 2 | 3, mine: string | null): void {
  const f = p.recruit!;
  const keep = [0, 10, 5, 3][stage];
  const live = Object.entries(f.suitors).filter(([, s]) => !s.out).map(([id, s]) => ({ id, s, v: pull(m, id, p, s) + m.rng.normal(0, 3) })).sort((a, b) => b.v - a.v);
  f.trim = stage;
  if (live.length <= keep) return;
  for (const x of live.slice(keep)) x.s.out = true;
  if (!mine) return;
  const mySuit = f.suitors[mine];
  const onBoard = m.world.teams[mine].program?.board.some((b) => b.id === p.id);
  if (!mySuit || (!onBoard && !(mySuit.i > 45 && p.stars >= 4))) return;
  const names = live.slice(0, keep).map((x) => m.world.schools[x.id].short);
  const out = !!mySuit.out;
  notify(m.world.seasonState!, m.world.date, {
    kind: 'recruiting', teamId: mine,
    title: out ? `${nm(p)} cuts ${m.world.schools[mine].short} from his list` : `${nm(p)} names ${TOP_WORDS[stage]}, and you made it`,
    body: `${stars(p)}${p.position} ${nm(p)} is down to ${listText(m.rng.shuffle([...names]))}.`,
  });
}

export const nm = (p: { firstName: string; lastName: string }) => `${p.firstName} ${p.lastName}`;
export const stars = (p: Player) => (p.stars ? `${['', 'One', 'Two', 'Three', 'Four', 'Five'][p.stars]}-star ` : '');
export const listText = (a: string[]) => (a.length <= 1 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`);

/** Commitments can break until papers are signed (7.16). */
function maybeFlip(m: Market, p: Player): void {
  const f = p.recruit!;
  const cur = f.to!;
  const mine = m.world.seasonState!.followTeamId;
  const loyalty = p.personality.loyalty;
  if (!m.rng.chance(0.012 + (20 - loyalty) * 0.0012)) return;
  const curS = f.suitors[cur];
  const now = curS ? pull(m, cur, p, curS) : 40;
  const best = Object.entries(f.suitors)
    .filter(([id, s]) => id !== cur && s.offer === 'firm' && hasRoom(m, id, p))
    .map(([id, s]) => ({ id, v: pull(m, id, p, s) + m.rng.normal(4, 5) })).sort((a, b) => b.v - a.v)[0];
  if (!best || best.v < now + 2) return;
  uncommit(m, p);
  (f.flipped ??= []).push(cur);
  commit(m, p, best.id, true);
  if (cur === mine) {
    notify(m.world.seasonState!, m.world.date, { kind: 'recruiting', teamId: mine, title: `${nm(p)} flips to ${m.world.schools[best.id].short}`, body: `He had been committed to you, but nothing was signed. "After talking with my family, this was the right move for me," he posted.` });
  }
}

export function uncommit(m: Market, p: Player): void {
  const f = p.recruit!;
  if (!f.to) return;
  m.commits.set(f.to, (m.commits.get(f.to) ?? 1) - 1);
  if (p.nextContract) m.promised.set(f.to, (m.promised.get(f.to) ?? 0) - p.nextContract.amount);
  delete f.to; delete f.committedOn; delete f.signed; delete p.nextContract;
}

const ANNOUNCE = [
  (n: string, s: string) => `With a table of hats in front of him in a packed gym, ${n} reached for the ${s} cap.`,
  (n: string, s: string) => `${n} went live from his living room, unzipped his jacket and showed off a ${s} shirt.`,
  (n: string, s: string) => `${n} let his little brother pull the ${s} jersey out of the bag. The room went crazy.`,
  (n: string, s: string) => `Surrounded by teammates, ${n} thanked every coach by name, then said it: "I'm going to ${s}."`,
  (n: string, s: string) => `${n} dropped a two-minute video at midnight. The last frame was the ${s} logo.`,
];

/** He picks a school. */
export function commit(m: Market, p: Player, id: string, quiet = false): void {
  const { world, day, rng } = m;
  const f = p.recruit!;
  const st = world.seasonState!;
  const mine = st.followTeamId;
  f.to = id;
  f.committedOn = day;
  m.commits.set(id, (m.commits.get(id) ?? 0) + 1);
  if (f.kind === 'portal' || signingOpen(day, world.season)) f.signed = true;
  const s = f.suitors[id];
  const t = world.teams[id];
  delete p.nextContract;
  if (s?.pay && !s.terms) {
    // Staffs that run their own books don't promise money they don't have.
    s.pay = tidy(Math.min(s.pay, Math.max(0, totalBudget(world, t) - committedMoney(world, t, 'next', undefined, m.promised.get(id) ?? 0)) * 0.7));
  }
  if (s?.pay) {
    const ask = askingPrice(world, p, t);
    const school = ruleSetFor(world, t).schoolPay;
    const terms = s.terms ?? { years: rng.chance(0.3) ? 2 : 1, buyout: rng.chance(0.4) ? s.pay * 0.3 : 0, clawback: rng.chance(0.3), source: school && (rng.chance(0.6) || s.pay > ask * 1.1) ? 'share' as const : 'collective' as const };
    p.nextContract = makeContract(world, p, t, { amount: s.pay, ...terms }, day, rng, addDays);
    m.promised.set(id, (m.promised.get(id) ?? 0) + p.nextContract.amount);
  }
  const move = world.roster?.portal.moves.find((x) => x.id === p.id && !x.to);
  if (f.kind === 'portal' && move) move.to = id;
  if (quiet) return;
  const school = world.schools[id].short;
  const tracked = !!mine && (id === mine || !!world.teams[mine].program?.board.some((b) => b.id === p.id) || !!f.suitors[mine]?.offer);
  const big = p.stars >= 5 && f.kind === 'hs';
  if (!tracked && !big) return;
  const show = p.stars >= 4 && f.kind === 'hs' && (p.personality.ego >= 9 || p.stars === 5);
  const pay = s?.pay && s.pay > 100_000 ? ` The money is rumored to be around ${rumor(s.pay, `${p.id}:${id}`)} a year.` : '';
  notify(st, world.date, {
    kind: f.kind === 'portal' ? 'portal' : 'recruiting',
    teamId: id === mine ? mine! : undefined,
    title: id === mine ? `${nm(p)} commits to you` : `${nm(p)} picks ${school}`,
    body: `${show ? rng.pick(ANNOUNCE)(nm(p), school) : `${stars(p)}${p.position} ${nm(p)} ${f.kind === 'portal' ? `is leaving ${world.schools[p.teamId ?? '']?.short ?? 'his school'} for ${school}` : `quietly told the staff he is coming to ${school}`}.`}${id === mine ? (f.signed ? ' The paperwork is signed.' : ' Nothing is binding until the signing period.') : pay}`,
  });
}

/** Reporters hear numbers, and they are close more often than not (8.11). */
export function rumor(pay: number, key: string): string {
  const v = pay * (1 + hashNormal(`rumor:${key}`) * 0.18);
  return v >= 1_000_000 ? `$${(v / 1_000_000).toFixed(1)} million` : `$${Math.max(5, Math.round(v / 10_000) * 10)},000`;
}

/** Decision day. */
export function decide(m: Market, p: Player): void {
  const { world, rng, day } = m;
  const f = p.recruit!;
  const mine = world.seasonState!.followTeamId;
  const agent = agentOf(world, p);
  const options = Object.entries(f.suitors).filter(([, s]) => !s.out && s.offer && s.offer !== 'soft')
    .map(([id, s]) => ({ id, s, v: pull(m, id, p, s) + rng.normal(0, 4) - (s.offer === 'walk-on' ? 14 : 0) - (s.pay && agentMarkup(agent) > 1.1 && s.pay < askingPrice(world, p, world.teams[id]) ? 3 : 0) }))
    .sort((a, b) => b.v - a.v);
  const mySuit = mine ? f.suitors[mine] : undefined;
  const onBoard = !!mine && !!world.teams[mine].program?.board.some((b) => b.id === p.id);
  for (const o of options) {
    if (!hasRoom(m, o.id, p) && !m.makeRoom?.(o.id, p)) {
      if (o.id === mine && (mySuit?.terms || onBoard)) notify(world.seasonState!, world.date, { kind: 'recruiting', teamId: mine!, title: `No room for ${nm(p)}`, body: 'He was ready to commit, but the roster is full. He is looking elsewhere.' });
      o.s.out = true;
      continue;
    }
    // A school far below what he pictured doesn't close it on the first try.
    if (f.expects - teamQuality(world.teams[o.id]) > 8 && (f.tries ?? 0) < 2) continue;
    commit(m, p, o.id);
    return;
  }
  if (mySuit?.offer === 'soft' && !mySuit.out) {
    notify(world.seasonState!, world.date, { kind: 'recruiting', teamId: mine!, title: `${nm(p)} tried to commit`, body: 'Your offer was not one he could accept yet, so he is keeping his options open. He did not love hearing that.' });
    mySuit.i = Math.max(0, mySuit.i - 15);
  }
  f.tries = (f.tries ?? 0) + 1;
  addSuitors(m, p, 4, f.tries * (p.stars >= 4 && p.status === 'hs' ? 1 : 2.5), true);
  f.decide = addDays(day, f.kind === 'portal' ? rng.int(3, 8) : rng.int(7, 21));
}

/** Everyone whose decision day has come. */
export function decisions(m: Market): void {
  for (const p of m.files) {
    const f = p.recruit;
    if (!f || f.to || f.withdrew || f.decide > m.day) continue;
    if ((f.tries ?? 0) > 8) continue;
    if (p.status === 'hs' && p.gradYear !== m.world.season + 1) { f.decide = addDays(m.day, 200); continue; }
    decide(m, p);
  }
}

/** Signing day (7.17): commitments become binding. */
export function signCommits(m: Market): number {
  const mine = m.world.seasonState!.followTeamId;
  const signed: Player[] = [];
  let n = 0;
  for (const p of m.files) {
    const f = p.recruit;
    if (!f?.to || f.signed) continue;
    f.signed = true;
    n++;
    if (f.to === mine) signed.push(p);
  }
  if (mine && signed.length) notify(m.world.seasonState!, m.world.date, { kind: 'recruiting', teamId: mine, title: `${signed.length} ${signed.length === 1 ? 'player signs' : 'players sign'} with ${m.world.schools[mine].short}`, body: `${listText(signed.map(nm))} made it official.` });
  return n;
}

/** Some juniors move up a year, some seniors take a prep year (7.18). */
export function reclassify(m: Market): void {
  const { world, rng } = m;
  const grad = world.season + 1;
  const mine = world.seasonState!.followTeamId;
  const board = new Set(mine ? world.teams[mine].program?.board.map((b) => b.id) : []);
  for (const p of Object.values(world.players)) {
    if (p.status !== 'hs' || p.recruit?.signed) continue;
    let news = '';
    if (p.gradYear === grad + 1 && p.stars >= 4 && p.age >= 16 && rng.chance(0.05)) {
      p.gradYear = grad;
      news = 'He is skipping ahead a year and wants to be in college next fall.';
      const n = m.ladder.length;
      const expects = teamQuality(m.ladder[clamp(n - 1 - (p.stars === 5 ? 8 : 40), 0, n - 1)]);
      const decideOn = addDays(m.day, rng.int(20, 90));
      if (p.recruit) { p.recruit.expects = expects; p.recruit.decide = decideOn; } else openFile(m, p, 'hs', expects, decideOn);
    } else if (p.gradYear === grad && !p.recruit?.to && p.stars <= 2 && rng.chance(0.012)) {
      p.gradYear = grad + 1;
      if (p.recruit) p.recruit.decide = addDays(p.recruit.decide, 365);
      news = 'He is taking a prep year and will come out with the next class.';
    }
    if (news && (p.stars === 5 || board.has(p.id))) notify(world.seasonState!, world.date, { kind: 'recruiting', title: `${nm(p)} reclassifies to ${p.gradYear}`, body: news });
  }
  rankMemo.delete(world);
}

// ---------------- class rankings (7.24) ----------------

export function classPoints(world: World, players: Player[], service?: string): number {
  const ids = service ? [service] : services(world).map((s) => s.id);
  const pts = players.map((p) => Math.max(0, ids.reduce((a, s) => a + grade(world, p, s), 0) / Math.max(1, ids.length) - 40)).sort((a, b) => b - a);
  return pts.reduce((a, v, i) => a + v * 0.82 ** i, 0);
}

export function classRankings(world: World, kind: 'hs' | 'portal', service?: string): { teamId: string; players: Player[]; points: number }[] {
  const by = new Map<string, Player[]>();
  for (const p of Object.values(world.players)) {
    const f = p.recruit;
    if (!f?.to || (kind === 'portal' ? f.kind === 'hs' : f.kind !== 'hs')) continue;
    (by.get(f.to) ?? by.set(f.to, []).get(f.to)!).push(p);
  }
  return [...by].map(([teamId, players]) => ({
    teamId, players: players.sort((a, b) => b.stars - a.stars),
    points: kind === 'hs' ? classPoints(world, players, service) : portalPoints(world, players),
  })).sort((a, b) => b.points - a.points);
}

function portalPoints(world: World, players: Player[]): number {
  return players.map((p) => Math.max(0, publicQuality(world, p) - 38)).sort((a, b) => b - a).reduce((a, v, i) => a + v * 0.85 ** i, 0);
}

/** Region a recruit belongs to, for pipelines and assistants' territories (7.23). */
export function regionOf(p: Player): string {
  if (isInternational(p)) return 'International';
  return STATES.find((s) => s.code === p.hometown.state)?.region ?? 'Midwest';
}
export const REGIONS = [...new Set(STATES.map((s) => s.region as string)), 'International'];
export const COUNTRIES = INTERNATIONAL.map((i) => i.country);

export const today = (world: World): DayKey => dayKey(world.date);
