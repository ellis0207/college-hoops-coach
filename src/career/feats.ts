import type { SchedGame, Team, UserCareer, World } from '../core/types';
import { Rng } from '../core/rng';
import { addBan, applyLimits, ensureLife } from '../league/state';
import { totalBudget } from '../roster/market';
import { dayKey } from '../season/calendar';
import { notify } from '../season/inbox';
import { apRank } from '../season/ratings';
import { recordOf } from '../season/standings';
import { userCoach, userOf, userTeam } from './people';

/** Achievements (14.06) and challenges (14.07). Both only look at public facts: wins, titles, rankings, jobs. */

// ---------------- achievements ----------------

export type FeatGroup = 'games' | 'seasons' | 'building' | 'career';
export const FEAT_GROUPS: { id: FeatGroup; label: string }[] = [
  { id: 'games', label: 'On the floor' }, { id: 'seasons', label: 'Seasons to remember' }, { id: 'building', label: 'Building a program' }, { id: 'career', label: 'A coaching life' },
];

interface Ctx { u: UserCareer; wins: number; team: Team | undefined; game?: { g: SchedGame; won: boolean; oppId: string } }
export interface FeatDef { id: string; group: FeatGroup; name: string; text: string; test: (w: World, c: Ctx) => boolean }

const level = (w: World, id: string) => w.teams[id]?.level;
const winsFeat = (id: string, n: number, name: string): FeatDef => ({ id, group: 'games', name, text: n === 1 ? 'Win a game as a head coach.' : `Win ${n} games as a head coach.`, test: (_, c) => c.wins >= n });
const runFeat = (id: string, run: number, name: string, text: string): FeatDef => ({ id, group: 'seasons', name, text, test: (w, c) => c.u.seasons.some((s) => level(w, s.teamId) === 'D1' && s.run >= run) });
const titles = (c: Ctx) => c.u.seasons.filter((s) => s.title);
const d1Titles = (w: World, c: Ctx) => titles(c).filter((s) => level(w, s.teamId) === 'D1');

export const FEATS: FeatDef[] = [
  winsFeat('win-1', 1, 'Game ball'),
  winsFeat('win-100', 100, 'Triple digits'),
  winsFeat('win-300', 300, 'Three hundred'),
  winsFeat('win-500', 500, 'Five hundred'),
  winsFeat('win-800', 800, 'Eight hundred'),
  { id: 'beat-1', group: 'games', name: 'Court storm', text: 'Beat the No. 1 team in the AP poll.', test: (w, c) => !!c.game?.won && apRank(w.seasonState!, c.game.oppId) === 1 },
  { id: 'beat-ranked-road', group: 'games', name: 'Quiet building', text: 'Beat a ranked team in its own arena.', test: (w, c) => !!c.game?.won && !c.game.g.neutral && c.game.g.awayId === c.team?.id && !!apRank(w.seasonState!, c.game.oppId) },
  { id: 'beat-alma', group: 'games', name: 'No hard feelings', text: 'Beat the school you went to.', test: (_, c) => !!c.game?.won && c.game.oppId === c.u.almaMaterId },
  { id: 'beat-old', group: 'games', name: 'Remember me?', text: 'Beat a school you used to coach.', test: (_, c) => !!c.game?.won && c.u.seasons.some((s) => s.teamId === c.game!.oppId) },
  { id: 'overtime-2', group: 'games', name: 'Late night', text: 'Win a game in double overtime or longer.', test: (_, c) => !!c.game?.won && (c.game.g.result?.ot ?? 0) >= 2 },

  { id: 'twenty', group: 'seasons', name: 'Twenty wins', text: 'Win 20 games in a season.', test: (_, c) => c.u.seasons.some((s) => s.w >= 20) },
  { id: 'thirty', group: 'seasons', name: 'Thirty wins', text: 'Win 30 games in a season.', test: (_, c) => c.u.seasons.some((s) => s.w >= 30) },
  { id: 'conf', group: 'seasons', name: 'Hang the banner', text: 'Win a conference regular season title.', test: (_, c) => c.u.seasons.some((s) => s.confTitle) },
  { id: 'conf-tourney', group: 'seasons', name: 'Four days in March', text: 'Win a conference tournament.', test: (_, c) => c.u.seasons.some((s) => s.confTourney) },
  runFeat('dance', 1, 'Dancing', 'Reach the NCAA Tournament.'),
  runFeat('dance-win', 2, 'Survive and advance', 'Win an NCAA Tournament game.'),
  runFeat('sweet', 3, 'Second weekend', 'Reach the Sweet 16.'),
  runFeat('final-four', 5, 'Final Four', 'Take a team to the Final Four.'),
  { id: 'title', group: 'seasons', name: 'One Shining Moment', text: 'Win the Division I national championship.', test: (w, c) => d1Titles(w, c).length > 0 },
  { id: 'repeat', group: 'seasons', name: 'Back to back', text: 'Win national titles in consecutive seasons.', test: (_, c) => titles(c).some((s) => titles(c).some((x) => x.season === s.season + 1 && x.teamId === s.teamId)) },
  { id: 'small-title', group: 'seasons', name: 'Small gym, big trophy', text: 'Win a national championship below Division I.', test: (w, c) => titles(c).some((s) => level(w, s.teamId) !== 'D1') },
  { id: 'poll-1', group: 'seasons', name: 'Top of the poll', text: 'Reach No. 1 in the AP poll.', test: (w, c) => !!c.team && apRank(w.seasonState!, c.team.id) === 1 },

  { id: 'five-star', group: 'building', name: 'Five stars', text: 'Sign a five-star recruit.', test: (_, c) => c.u.recruits.five > 0 },
  { id: 'top-class', group: 'building', name: 'The class', text: 'Sign one of the ten best recruiting classes in the country.', test: (_, c) => c.u.recruits.classes > 0 },
  { id: 'lottery', group: 'building', name: 'Green room', text: 'Send a player to the NBA as a lottery pick.', test: (w) => Object.values(w.roster?.pros ?? {}).some((p) => p.yours && !!p.pick && p.pick <= 14) },
  { id: 'ten-pros', group: 'building', name: 'Pipeline', text: 'Have ten of your players drafted.', test: (w) => Object.values(w.roster?.pros ?? {}).filter((p) => p.yours && p.pick).length >= 10 },
  { id: 'ribbon', group: 'building', name: 'Hard hats', text: 'Finish a building project on campus.', test: (_, c) => c.u.milestones.includes('built') },
  { id: 'tree', group: 'building', name: 'Coaching tree', text: 'Have three of your assistants become head coaches.', test: (_, c) => new Set(c.u.tree.map((x) => x.coachId)).size >= 3 },

  { id: 'ten-years', group: 'career', name: 'Part of the furniture', text: 'Coach ten seasons at one school.', test: (_, c) => c.u.seasons.some((s) => c.u.seasons.filter((x) => x.teamId === s.teamId && !x.partial).length >= 10) },
  { id: 'climb', group: 'career', name: 'The long way up', text: 'Start below Division I and become a Division I head coach.', test: (w, c) => c.team?.level === 'D1' && !!c.u.seasons[0] && level(w, c.u.seasons[0].teamId) !== 'D1' && c.u.seasons[0].teamId !== c.team.id },
  { id: 'two-schools', group: 'career', name: 'Anywhere, anytime', text: 'Win national titles at two different schools.', test: (_, c) => new Set(titles(c).map((s) => s.teamId)).size >= 2 },
  { id: 'dynasty', group: 'career', name: 'Dynasty', text: 'Win three Division I national titles.', test: (w, c) => d1Titles(w, c).length >= 3 },
  { id: 'case', group: 'career', name: 'Still standing', text: 'Keep your job through an NCAA case.', test: (w, c) => !!c.team && !!w.life?.cases.some((x) => x.yours && x.stage === 'closed' && x.teamId === c.team!.id) },
  { id: 'second-act', group: 'career', name: 'Second act', text: 'Get fired, then win a conference title somewhere else.', test: (_, c) => c.u.timeline.some((x) => x.text.startsWith('Fired by') && c.u.seasons.some((s) => (s.confTitle || s.confTourney) && `${s.season}` >= x.day.slice(0, 4))) },
  { id: 'hall', group: 'career', name: 'Hall of Fame', text: 'Get voted into the Hall of Fame.', test: (_, c) => !!c.u.verdict?.hallOfFame },
];

export const ensureFeats = (world: World) => (world.feats ??= { earned: {} });

/** Look for anything newly earned, and see how the challenge is going. */
export function checkFeats(world: World, game?: SchedGame): void {
  const u = userOf(world);
  const c = userCoach(world);
  if (!u || !c || world.tutorial) return;
  const team = userTeam(world) ?? undefined;
  const feats = ensureFeats(world);
  const day = dayKey(world.date);
  const ctx: Ctx = { u, wins: c.careerWins, team };
  if (game?.result && team && (game.homeId === team.id || game.awayId === team.id)) {
    const home = game.homeId === team.id;
    ctx.game = { g: game, won: (game.result.hs > game.result.as) === home, oppId: home ? game.awayId : game.homeId };
  }
  for (const f of FEATS) {
    if (feats.earned[f.id] || !f.test(world, ctx)) continue;
    feats.earned[f.id] = day;
    notify(world.seasonState!, world.date, { kind: 'career', title: `Achievement: ${f.name}`, body: `${f.text} Done. It is on the achievements page under Career.` });
  }
  checkChallenge(world, u, team);
}

// ---------------- challenges ----------------

export interface ChallengeDef {
  id: string; name: string; text: string; goal: string;
  /** Seasons you get, counting the first. */
  seasons: number;
  /** Does losing the job end it? */
  keepJob: boolean;
  pick: (w: World, rng: Rng) => string;
  setup?: (w: World, t: Team, u: UserCareer) => void;
  won: (w: World, u: UserCareer, team: Team | undefined, teamId: string) => boolean;
}

const d1 = (w: World) => Object.values(w.teams).filter((t) => t.level === 'D1');
/** Teams in the five leagues with the most weight behind them. */
function power(w: World): Team[] {
  const by = new Map<string, Team[]>();
  for (const t of d1(w)) by.set(t.conferenceId, [...(by.get(t.conferenceId) ?? []), t]);
  const mean = (l: Team[]) => l.reduce((a, t) => a + t.prestige, 0) / l.length;
  return [...by.values()].sort((a, b) => mean(b) - mean(a)).slice(0, 5).flat();
}
const at = (u: UserCareer, teamId: string) => u.seasons.filter((s) => s.teamId === teamId);
const wonLeague = (_: World, u: UserCareer, __: Team | undefined, id: string) => at(u, id).some((s) => s.confTitle || s.confTourney);

export const CHALLENGES: ChallengeDef[] = [
  {
    id: 'rebuild', name: 'The rebuild', seasons: 5, keepJob: true, goal: 'Win a conference title, regular season or tournament, within five seasons.',
    text: 'One of the worst jobs in a power conference. The money is real, the losing is too, and everyone else in the league is better than you.',
    pick: (w, rng) => rng.pick(power(w).sort((a, b) => a.prestige - b.prestige).slice(0, 5)).id, won: wonLeague,
  },
  {
    id: 'low-major', name: 'Cinderella', seasons: 8, keepJob: true, goal: 'Reach the Sweet 16 within eight seasons.',
    text: 'A small school from a one-bid league. You have to win the conference tournament first, then beat people who have never heard of you.',
    pick: (w, rng) => rng.pick(d1(w).filter((t) => t.prestige >= 10 && t.prestige <= 30)).id, won: (_, u, __, id) => at(u, id).some((s) => s.run >= 3),
  },
  {
    id: 'sanctions', name: 'Under sanctions', seasons: 5, keepJob: true, goal: 'Reach the NCAA Tournament within five seasons.',
    text: 'The last staff left a mess. No postseason this year, three fewer scholarships for three years, and probation on every coach\'s lips when they recruit against you.',
    pick: (w, rng) => rng.pick(d1(w).filter((t) => t.prestige >= 48 && t.prestige <= 66)).id,
    setup: (w, t, u) => {
      const life = ensureLife(w);
      addBan(w, t.id, w.season, 'ncaa');
      life.cuts[t.id] = { n: 3, until: w.season + 2 };
      life.probation[t.id] = w.season + 3;
      applyLimits(w, t);
      // Only so many scholarships are left, so the last ones on the depth chart pay their own way.
      const on = t.playerIds.map((id) => w.players[id]).filter((p) => p?.scholarship);
      for (const p of on.slice(t.scholarshipLimit)) p.scholarship = false;
      t.fanMood = Math.min(t.fanMood, 34);
      u.security = Math.max(u.security, 66);
    },
    won: (_, u, __, id) => at(u, id).some((s) => s.ncaa),
  },
  {
    id: 'ladder', name: 'From the bottom', seasons: 12, keepJob: false, goal: 'Become a Division I head coach within twelve seasons.',
    text: 'You start at a junior college with a van, a hot plate and a roster that turns over every spring. Getting fired does not end it. Giving up does.',
    pick: (w, rng) => rng.pick(Object.values(w.teams).filter((t) => t.level === 'JUCO')).id, won: (_, __, team, id) => team?.level === 'D1' && team.id !== id,
  },
  {
    id: 'blue-blood', name: 'Title or bust', seasons: 3, keepJob: true, goal: 'Win the national championship within three seasons.',
    text: 'One of the biggest jobs in the sport, and the last coach was fired for winning 24 games. They are not patient people.',
    pick: (w, rng) => rng.pick(d1(w).sort((a, b) => b.prestige - a.prestige).slice(0, 8)).id, setup: (_, __, u) => { u.security = Math.min(u.security, 46); }, won: (_, u, __, id) => at(u, id).some((s) => s.title),
  },
  {
    id: 'budget', name: 'Smallest budget in the league', seasons: 4, keepJob: true, goal: 'Win a conference title, regular season or tournament, within four seasons.',
    text: 'Everyone you play has more money for players, planes and assistants. You will have to find the ones they missed and teach them.',
    pick: (w, rng) => {
      const by = new Map<string, Team[]>();
      for (const t of d1(w)) by.set(t.conferenceId, [...(by.get(t.conferenceId) ?? []), t]);
      return rng.pick([...by.values()].map((l) => l.sort((a, b) => totalBudget(w, a) - totalBudget(w, b))[0]).filter((t) => t.prestige > 20 && t.prestige < 62)).id;
    },
    won: wonLeague,
  },
];
export const challengeById = (id: string) => CHALLENGES.find((c) => c.id === id);

/** Pick the school when the world is built, so the job is waiting for you. */
export function openChallenge(world: World, id: string): void {
  const def = challengeById(id);
  if (!def) return;
  ensureFeats(world).challenge = { id, teamId: def.pick(world, new Rng(`challenge:${world.seed}:${id}`)), started: world.season, status: 'open' };
}

/** After you take the job. */
export function startChallenge(world: World): void {
  const ch = world.feats?.challenge;
  const def = ch && challengeById(ch.id);
  const u = userOf(world);
  if (!ch || !def || !u) return;
  ch.started = world.season;
  def.setup?.(world, world.teams[ch.teamId], u);
  notify(world.seasonState!, world.date, { kind: 'career', title: `Challenge: ${def.name}`, body: `${def.text} ${def.goal}` });
}

/** The last season that counts. */
export const challengeEnds = (ch: { id: string; started: number }) => ch.started + (challengeById(ch.id)?.seasons ?? 1) - 1;

function checkChallenge(world: World, u: UserCareer, team: Team | undefined): void {
  const ch = world.feats?.challenge;
  const def = ch && challengeById(ch.id);
  if (!ch || !def || ch.status !== 'open') return;
  const end = (status: 'won' | 'lost', text: string) => {
    ch.status = status; ch.ended = dayKey(world.date); ch.text = text;
    u.timeline.push({ day: ch.ended, text: status === 'won' ? `Completed the challenge: ${def.name}` : `The challenge ended: ${def.name}`, big: status === 'won' });
    notify(world.seasonState!, world.date, { kind: 'career', title: status === 'won' ? `Challenge complete: ${def.name}` : `Challenge over: ${def.name}`, body: `${text} Your career goes on if you want it to.` });
  };
  const seasons = Math.min(def.seasons, world.season - ch.started + 1);
  if (def.won(world, u, team, ch.teamId)) end('won', `You did it in ${seasons === 1 ? 'your first season' : `${seasons} seasons`}.`);
  else if (u.status === 'retired') end('lost', 'You retired before it was done.');
  else if (def.keepJob && team?.id !== ch.teamId) end('lost', `You are no longer the coach at ${world.schools[ch.teamId].short}.`);
  else if (world.season > challengeEnds(ch)) end('lost', 'You ran out of seasons.');
}

/** Where the challenge stands, in a sentence. */
export function challengeWords(world: World): string | null {
  const ch = world.feats?.challenge;
  if (!ch || !challengeById(ch.id)) return null;
  if (ch.status !== 'open') return ch.text ?? null;
  const left = challengeEnds(ch) - world.season + 1;
  const t = userTeam(world);
  const r = t && world.seasonState ? recordOf(world.seasonState, t.id) : null;
  return `${left === 1 ? 'This is the last season that counts.' : `${left} seasons left, counting this one.`}${r && r.w + r.l ? ` You are ${r.w}-${r.l}.` : ''}`;
}
