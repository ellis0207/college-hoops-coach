import { opt } from '../core/options';
import type { ConfMove, ConferenceData, ConferenceTier, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { addDays, weekday } from '../season/calendar';
import { andList, schoolName, seasonText, tell } from '../media/state';
import { announceClimb, findClimber, members, miles } from './programs';
import { ensureLife } from './state';

/**
 * Conference realignment (1.19). Leagues with money raid leagues with less, and the leagues that lose members go
 * looking for replacements, so one phone call can move ten schools. Most years nothing happens.
 */

const MAX_SIZE = 20;
const RANK: Record<ConferenceTier, number> = { power: 3, high: 2, mid: 1, low: 0 };
const avg = (xs: number[]) => xs.reduce((a, x) => a + x, 0) / Math.max(1, xs.length);

/** Hidden: how strong a league is, from the programs in it. */
export const leagueStrength = (world: World, confId: string): number => avg(members(world, confId).map((t) => t.prestige));
const d1Confs = (world: World) => Object.values(world.conferences).filter((c) => c.level === 'D1' && members(world, c.id).length > 0);

/** Where everyone will be once every pending move is done. */
function future(world: World): Map<string, string> {
  const at = new Map(Object.values(world.teams).map((t) => [t.id, t.conferenceId]));
  for (const m of ensureLife(world).moves) if (m.status === 'rumor' || m.status === 'announced') at.set(m.teamId, m.to);
  return at;
}
const sizeIn = (at: Map<string, string>, conf: string) => [...at.values()].filter((c) => c === conf).length;

/** How much a league wants a school: a good program, a real fan base, and not too far away. */
function appeal(world: World, t: Team, conf: ConferenceData, rng: Rng): number {
  const s = world.schools[t.schoolId];
  const near = members(world, conf.id).filter((x) => x !== t).map((x) => miles(s, world.schools[x.schoolId])).sort((a, b) => a - b).slice(0, 4);
  const far = avg(near);
  // The biggest leagues follow the money and stopped caring about maps.
  return t.prestige + s.fanBase * 5 - far / (conf.tier === 'power' ? 90 : conf.tier === 'high' ? 45 : 22) + rng.normal(0, 7);
}

export function startWave(world: World, day: string, big: boolean, rng: Rng): ConfMove[] {
  const life = ensureLife(world);
  const confs = d1Confs(world);
  const raiders = confs.filter((c) => (big ? c.tier === 'power' : c.tier === 'high' || c.tier === 'mid') && members(world, c.id).length < MAX_SIZE);
  if (!raiders.length) return [];
  const raider = rng.weighted(raiders, raiders.map((c) => 1 + leagueStrength(world, c.id) / 30));
  const at = future(world);
  const moved = new Set(life.moves.filter((m) => m.status === 'rumor' || m.status === 'announced' || m.season > world.season - 6).map((m) => m.teamId));
  const official = addDays(day, rng.int(9, 26));
  const lateYear = official.slice(5) > '02-15' && official.slice(5) < '07-01';
  const season = world.season + (lateYear || rng.chance(0.35) ? 2 : 1);
  const out: ConfMove[] = [];
  const move = (t: Team, to: ConferenceData, wait: number, why: string) => {
    const m: ConfMove = { id: life.nextId++, teamId: t.id, from: t.conferenceId, to: to.id, rumored: addDays(day, wait + 1), official: addDays(official, wait), season, status: 'rumor', why };
    life.moves.push(m); out.push(m); moved.add(t.id); at.set(t.id, to.id);
  };
  const pickFor = (to: ConferenceData, n: number, wait: number, why: string) => {
    const gone: string[] = [];
    const floor = leagueStrength(world, to.id) - (to.tier === 'power' ? 16 : 14);
    const pool = Object.values(world.teams).filter((t) => {
      const from = world.conferences[t.conferenceId];
      if (t.level !== 'D1' || moved.has(t.id) || from.id === to.id || t.prestige < floor) return false;
      // Nobody leaves a richer league for a poorer one.
      return RANK[from.tier] < RANK[to.tier] || (RANK[from.tier] === RANK[to.tier] && leagueStrength(world, from.id) < leagueStrength(world, to.id) - 2);
    }).map((t) => ({ t, v: appeal(world, t, to, rng) })).sort((a, b) => b.v - a.v);
    for (const { t } of pool) {
      if (gone.length >= n || sizeIn(at, to.id) >= MAX_SIZE) break;
      gone.push(t.conferenceId);
      move(t, to, wait, why);
    }
    return gone;
  };
  const want = big ? rng.int(1, 4) : rng.int(1, 2);
  let holes = pickFor(raider, want, 0, big ? 'television money' : 'a stronger league');
  // The leagues that lost members look down the ladder.
  for (let depth = 1; depth <= 4 && holes.length; depth++) {
    const next: string[] = [];
    for (const id of new Set(holes)) {
      const conf = world.conferences[id];
      const lost = holes.filter((h) => h === id).length;
      const left = sizeIn(at, id);
      const fill = left < 9 ? lost : rng.chance(0.55) ? Math.max(1, lost - rng.int(0, 1)) : 0;
      if (!fill) continue;
      const got = pickFor(conf, fill, depth * rng.int(6, 13), 'a hole to fill');
      next.push(...got);
      if (got.length < fill && conf.tier !== 'power' && left + got.length < 10) {
        const taken = new Set([...moved, ...life.programs.filter((p) => !p.done).map((p) => p.teamId)]);
        const up = findClimber(world, members(world, id).map((x) => world.schools[x.schoolId]), rng, taken);
        if (up) { moved.add(up.id); announceClimb(world, up, id, day); }
      }
    }
    holes = next;
  }
  if (out.length) life.lastWave = world.season;
  return out;
}

/** Rumors, announcements, and now and then the start of something new. */
export function realignDay(world: World, day: string): void {
  const life = ensureLife(world);
  const rng = new Rng(`realign:${world.seed}:${day}`);
  const f = world.seasonState?.followTeamId;
  const mineConf = f ? world.teams[f]?.conferenceId : undefined;
  const close = (m: ConfMove) => m.teamId === f || m.from === mineConf || m.to === mineConf;
  const name = (id: string) => world.conferences[id]?.short ?? 'its league';
  const rumors = life.moves.filter((m) => m.status === 'rumor' && m.rumored === day);
  for (const to of new Set(rumors.map((m) => m.to))) {
    const ms = rumors.filter((m) => m.to === to);
    const who = andList(ms.map((m) => schoolName(world, m.teamId)));
    tell(world, { scope: 'national', topic: 'rumor', title: rng.pick([`Sources: ${name(to)} has talked to ${who}`, `${who} and the ${name(to)}: how real is it?`, `The ${name(to)} is shopping, and ${who} ${ms.length > 1 ? 'are' : 'is'} on the list`]), body: `The reason is ${ms[0].why}. Nobody is saying anything on the record. ${rng.pick(['Athletic directors around the country have started returning calls faster than usual.', 'The other leagues are not waiting to find out.', 'A decision could come within weeks.'])}`, teamIds: ms.map((m) => m.teamId), confId: to, big: world.conferences[to].tier === 'power', inbox: ms.some(close) });
  }
  const now = life.moves.filter((m) => m.status === 'rumor' && m.official <= day);
  for (const m of now) {
    // Some talks go nowhere, unless someone is counting on the spot being filled.
    const dies = m.why !== 'a hole to fill' && rng.chance(0.18);
    m.status = dies ? 'dead' : 'announced';
    if (dies) for (const x of life.moves) if (x.status === 'rumor' && x.to === m.from && x.why === 'a hole to fill') x.status = 'dead';
  }
  for (const m of now.filter((x) => x.status === 'dead')) tell(world, { scope: 'national', topic: 'league', title: `${schoolName(world, m.teamId)} is staying put`, body: `Talks with the ${name(m.to)} are over. The school says it was never close. People who were in the room say otherwise.`, teamIds: [m.teamId], inbox: close(m) });
  const done = now.filter((x) => x.status === 'announced');
  for (const to of new Set(done.map((m) => m.to))) {
    const ms = done.filter((m) => m.to === to);
    const who = andList(ms.map((m) => schoolName(world, m.teamId)));
    const from = andList([...new Set(ms.map((m) => name(m.from)))]);
    tell(world, { scope: 'national', topic: 'league', big: true, title: rng.pick([`It is official: ${who} to the ${name(to)}`, `${who} ${ms.length > 1 ? 'join' : 'joins'} the ${name(to)}`, `The ${name(to)} adds ${who}`]), body: `${who} will leave the ${from} and play in the ${name(to)} starting in ${seasonText(ms[0].season)}. The driving force was ${ms[0].why}. ${rng.pick(['Old rivals will have to find each other in November.', 'Somebody in the travel office is looking at a map.', `The ${from} now has a decision to make.`])}`, teamIds: ms.map((m) => m.teamId), confId: to, inbox: ms.some(close) || world.conferences[to].tier === 'power', kind: 'news' });
  }
  if (weekday(day) !== 3 || life.moves.some((m) => m.status === 'rumor')) return;
  const quiet = world.season - life.lastWave;
  if (life.lastWave && quiet < 2) return;
  const pace = opt(world, 'realignment');
  if (!pace) return;
  const r = rng.next() / pace;
  if (r < 0.0021) startWave(world, day, true, rng); else if (r < 0.0062) startWave(world, day, false, rng);
}

/** July 1, before the new schedule: teams change leagues, tiers shift, and leagues too small to go on fold. */
export function applyRealignment(world: World, season: number): void {
  const life = ensureLife(world);
  const rng = new Rng(`realign-apply:${world.seed}:${season}`);
  for (const m of life.moves) {
    if (m.status !== 'announced' || m.season > season) continue;
    m.status = 'done';
    const t = world.teams[m.teamId];
    if (!t || !world.conferences[m.to]) continue;
    t.conferenceId = m.to;
    // A better league brings money and attention. A worse one does the opposite.
    const step = RANK[world.conferences[m.to].tier] - RANK[world.conferences[m.from]?.tier ?? 'mid'];
    t.prestige = Math.round(clamp(t.prestige + step * 2.5, 1, 99));
    t.fanMood = clamp(t.fanMood + step * 6, 5, 95);
  }
  // Too few members to go on: the rest find homes nearby.
  for (const c of d1Confs(world)) {
    const left = members(world, c.id);
    if (left.length >= 6) continue;
    for (const t of left) {
      const homes = d1Confs(world).filter((x) => x.id !== c.id && members(world, x.id).length < 16 && members(world, x.id).length >= 6 && Math.abs(RANK[x.tier] - RANK[c.tier]) <= 1);
      const to = homes.map((x) => ({ x, v: avg(members(world, x.id).map((o) => miles(world.schools[t.schoolId], world.schools[o.schoolId]))) })).sort((a, b) => a.v - b.v)[0]?.x;
      if (to) { t.conferenceId = to.id; life.moves.push({ id: life.nextId++, teamId: t.id, from: c.id, to: to.id, rumored: `${season}-07-01`, official: `${season}-07-01`, season, status: 'done', why: 'its old league folding' }); }
    }
    if (!members(world, c.id).length) tell(world, { scope: 'national', topic: 'league', big: true, inbox: true, title: `The ${c.short} is no more`, body: `The ${c.name} lost too many members to keep going. Its remaining schools have scattered to other leagues, and an automatic bid goes back into the pool.`, teamIds: left.map((t) => t.id) });
  }
  for (const c of d1Confs(world)) {
    const ok = members(world, c.id).length >= 6;
    if (ok !== c.autoBid) world.conferences[c.id] = { ...c, autoBid: ok };
  }
  retier(world, season, rng);
  if (life.moves.length > 160) life.moves = life.moves.filter((m) => m.status !== 'dead').slice(-160);
}

/** New media deals: leagues that got better get paid, and the ones they passed do not (1.19). */
function retier(world: World, season: number, rng: Rng): void {
  for (const [up, down] of [['high', 'power'], ['mid', 'high'], ['low', 'mid']] as [ConferenceTier, ConferenceTier][]) {
    const best = d1Confs(world).filter((c) => c.tier === up).sort((a, b) => leagueStrength(world, b.id) - leagueStrength(world, a.id))[0];
    const worst = d1Confs(world).filter((c) => c.tier === down).sort((a, b) => leagueStrength(world, a.id) - leagueStrength(world, b.id))[0];
    if (!best || !worst || leagueStrength(world, best.id) < leagueStrength(world, worst.id) + 5 || !rng.chance(0.22)) continue;
    world.conferences[best.id] = { ...best, tier: down };
    // The top of the sport can grow or shrink. Further down, one league's gain is another's loss.
    world.conferences[worst.id] = { ...worst, tier: up };
    tell(world, { scope: 'national', topic: 'league', big: down === 'power', title: `The ${best.short} signs a much bigger media deal`, body: `Years of better basketball paid off. The ${best.name} starts ${seasonText(season)} with the kind of television contract the ${worst.short} used to have, and the ${worst.short} will have to live on less.`, teamIds: [], confId: best.id, inbox: true });
  }
}

/** Upcoming changes to one league, for its page. */
export function comingAndGoing(world: World, confId: string): { coming: ConfMove[]; going: ConfMove[] } {
  const ms = ensureLife(world).moves.filter((m) => m.status === 'announced');
  return { coming: ms.filter((m) => m.to === confId), going: ms.filter((m) => m.from === confId) };
}
