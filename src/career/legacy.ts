import type { CareerSeason, CareerVerdict, Coach, UserCareer, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { classRankings } from '../roster/recruiting';
import { dayKey } from '../season/calendar';
import { notify } from '../season/inbox';
import { apRank } from '../season/ratings';
import { confStandings, recordOf } from '../season/standings';
import { ageOf, name, userCoach, userOf, userTeam } from './people';
import { seasonResults } from './results';

/** What you leave behind (3.10-3.16, 3.18): season log, milestones, legacy score and the Hall of Fame. */

/** This season so far for the team you coach, minus anything before you got there. */
export function seasonRow(world: World, teamId: string): { w: number; l: number; cw: number; cl: number } {
  const r = recordOf(world.seasonState!, teamId);
  const u = userOf(world);
  return { w: Math.max(0, r.w - (u?.base.w ?? 0)), l: Math.max(0, r.l - (u?.base.l ?? 0)), cw: r.cw, cl: r.cl };
}

const RUN_TEXT_D1 = ['', 'Lost in the first round of the NCAA Tournament', 'Reached the second round', 'Reached the Sweet 16', 'Reached the Elite Eight', 'Reached the Final Four', 'National runner-up', 'National champions'];

/** Write the season into your history. Called once your team is done, or the day you leave. */
export function recordSeason(world: World, met: CareerSeason['met'], partial = false): void {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t || u.seasons.some((s) => s.season === world.season && s.teamId === t.id)) return;
  const st = world.seasonState!;
  const row = seasonRow(world, t.id);
  if (row.w + row.l === 0) return;
  const r = seasonResults(world, st).get(t.id)!;
  const d1 = t.level === 'D1';
  const nit = st.tourneys.nit?.championId === t.id ? 'NIT champions' : st.tourneys.cbi?.championId === t.id ? 'CBI champions' : st.tourneys.nit?.seeds.some((s) => s.teamId === t.id) ? 'Played in the NIT' : '';
  const post = r.champion ? 'National champions' : d1 ? RUN_TEXT_D1[r.run] || nit : r.finalFour ? 'Reached the national semifinals' : r.run ? `Made the national tournament${r.run > 1 ? ` and won ${r.run - 1}` : ''}` : '';
  const mine = Object.values(world.players).filter((p) => p.recruit?.to === t.id && p.status === 'hs');
  u.seasons.push({
    season: world.season, teamId: t.id, ...row, place: confStandings(world, st, t.conferenceId).indexOf(t.id) + 1,
    ...(apRank(st, t.id) ? { ap: apRank(st, t.id)! } : {}), post: post || 'No postseason', run: r.run, ncaa: r.run > 0, title: r.champion, confTitle: r.confTitle, confTourney: r.confTourney,
    goal: u.goal?.text ?? '', met, salary: u.contract?.salary ?? 0, topRecruits: mine.filter((p) => p.stars >= 4).length, drafted: 0, ...(partial ? { partial: true } : {}),
  });
  const say = (text: string, big = true) => u.timeline.push({ day: dayKey(world.date), text, big });
  const short = world.schools[t.schoolId].short;
  if (r.champion) say(`Won the national championship at ${short}`);
  else if (r.finalFour) say(`Took ${short} to the ${d1 ? 'Final Four' : 'national semifinals'}`);
  if (r.confTitle) say(`Won the ${world.conferences[t.conferenceId].short} regular season with ${short}`, false);
  if (r.confTourney) say(`Won the ${world.conferences[t.conferenceId].short} tournament with ${short}`, false);
  const cls = d1 ? classRankings(world, 'hs').findIndex((c) => c.teamId === t.id) : -1;
  if (cls >= 0 && cls < 10) u.recruits.classes++;
}

// ---------------- milestones (3.18) ----------------

const WINS = [1, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000, 1100, 1200];

/** After each of your games. */
export function checkMilestones(world: World, won: boolean): void {
  const u = userOf(world);
  const t = userTeam(world);
  const c = userCoach(world);
  if (!u || !t || !c || !won) return;
  const st = world.seasonState!;
  const mark = (key: string, title: string, body: string) => {
    if (u.milestones.includes(key)) return;
    u.milestones.push(key);
    u.timeline.push({ day: dayKey(world.date), text: title });
    notify(st, world.date, { kind: 'career', teamId: t.id, title, body });
  };
  if (WINS.includes(c.careerWins)) mark(`wins:${c.careerWins}`, c.careerWins === 1 ? 'Your first win as a head coach' : `Career win No. ${c.careerWins}`, c.careerWins === 1 ? 'The players dumped the water cooler on you. The game ball is on your desk.' : 'The team gave you the ball and a very short speech.');
  const here = (u.seasons.filter((s) => s.teamId === t.id).reduce((a, s) => a + s.w, 0)) + (u.seasons.some((s) => s.season === world.season && s.teamId === t.id) ? 0 : seasonRow(world, t.id).w);
  const top = programRecord(world, t.id);
  if (top && here > top.wins && top.coachId !== c.id) mark(`program:${t.id}`, `Most wins of any coach at ${world.schools[t.schoolId].short} in this era`, `You passed ${top.name} for the most wins at the school since this world began.`);
  const mates = Object.values(st.tourneys).find((x) => (x.kind === 'ncaa' || x.kind === 'level-champ') && x.championId === t.id);
  if (mates) {
    const age = ageOf(world, c);
    if (age <= 38) mark('young-title', 'One of the youngest coaches to win a national title', `At ${age}, you have something most coaches never get.`);
    else if (age >= 66) mark('old-title', 'One of the oldest coaches to win a national title', `At ${age}, you cut down the last net.`);
  }
}

/** Most wins at a school since the world began, from the coaches' own histories. */
export function programRecord(world: World, teamId: string): { coachId: string; name: string; wins: number } | null {
  let best: { coachId: string; name: string; wins: number } | null = null;
  for (const c of Object.values(world.coaches)) {
    if (c.id === world.userCoachId) continue;
    const w = (c.stops ?? []).filter((s) => s.teamId === teamId && s.role === 'HC').reduce((a, s) => a + (s.w ?? 0), 0);
    if (w > (best?.wins ?? 0)) best = { coachId: c.id, name: name(c), wins: w };
  }
  return best;
}

/** All-time wins, active and retired (12.19, 3.18). */
export function winsList(world: World, level?: string): Coach[] {
  return Object.values(world.coaches).filter((c) => c.careerWins > 0 && (!level || (c.teamId ? world.teams[c.teamId].level === level : true))).sort((a, b) => b.careerWins - a.careerWins || a.careerLosses - b.careerLosses);
}

/** Who writers would call the best coaches right now (12.19). Order only; the reasons are public. */
export function coachRankings(world: World, level: string): Coach[] {
  return Object.values(world.coaches)
    .filter((c) => c.role === 'HC' && !c.interim && c.teamId && world.teams[c.teamId].level === level)
    .map((c) => ({ c, v: c.reputation + (c.honors?.titles ?? 0) * 6 + (c.honors?.finalFours ?? 0) * 2 + Math.min(12, c.careerWins / 70) }))
    .sort((a, b) => b.v - a.v).map((x) => x.c);
}

// ---------------- the score (3.12) ----------------

const LEVEL_WEIGHT = { D1: 1, D2: 0.4, D3: 0.32, NAIA: 0.34, JUCO: 0.3 } as const;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export function legacyParts(world: World, u: UserCareer): CareerVerdict['parts'] {
  const lv = (id: string) => LEVEL_WEIGHT[world.teams[id]?.level ?? 'D1'];
  const sum = (f: (s: CareerSeason) => number) => u.seasons.reduce((a, s) => a + f(s) * lv(s.teamId), 0);
  const count = (f: (s: CareerSeason) => boolean) => u.seasons.filter(f).length;
  const wins = u.seasons.reduce((a, s) => a + s.w, 0);
  const losses = u.seasons.reduce((a, s) => a + s.l, 0);
  const pct = wins / Math.max(1, wins + losses);
  const years = new Map<string, number>();
  for (const s of u.seasons) years.set(s.teamId, (years.get(s.teamId) ?? 0) + 1);
  const longest = Math.max(0, ...years.values());
  const pros = Object.values(world.roster?.pros ?? {}).filter((p) => p.yours);
  const picks = pros.filter((p) => p.pick).length;
  const stars = pros.filter((p) => p.seasons.some((s) => s.note)).length;
  const heads = u.tree.filter((x) => world.coaches[x.coachId]?.role === 'HC').length;
  const tourneyWins = u.seasons.reduce((a, s) => a + Math.max(0, s.run - 1), 0);
  const parts = [
    { label: 'National championships', detail: plural(count((s) => s.title), 'title'), points: sum((s) => (s.title ? 170 : 0)) },
    { label: 'Tournament wins', detail: `${plural(tourneyWins, 'win')} in ${plural(count((s) => s.ncaa), 'appearance')}`, points: sum((s) => Math.max(0, s.run - 1) * 13 + (s.ncaa ? 9 : 0)) },
    { label: 'Conference championships', detail: `${count((s) => s.confTitle)} regular season, ${count((s) => s.confTourney)} tournament`, points: sum((s) => (s.confTitle ? 22 : 0) + (s.confTourney ? 14 : 0)) },
    { label: 'Career record', detail: `${wins}-${losses}`, points: sum((s) => s.w) * 0.45 + (wins > 100 ? clamp((pct - 0.5) * 420, -40, 120) : 0) },
    { label: 'Players sent to the pros', detail: `${plural(picks, 'draft pick')}, ${plural(stars, 'All-Star', 'All-Stars')}`, points: picks * 7 + stars * 14 + (pros.length - picks) * 0.6 },
    { label: 'Top recruits', detail: `${plural(u.recruits.five, 'five-star')}, ${plural(u.recruits.four, 'four-star')}`, points: u.recruits.five * 5 + u.recruits.four * 1.6 + u.recruits.classes * 4 },
    { label: 'Years at one program', detail: plural(longest, 'season'), points: Math.max(0, longest - 4) * 5 },
    { label: 'Coaching tree', detail: plural(heads, 'head coach', 'head coaches'), points: heads * 9 },
    { label: 'Career earnings', detail: `$${Math.round(u.earnings).toLocaleString()}`, points: clamp(Math.log10(1 + u.earnings / 1_000_000) * 26, 0, 60) },
  ];
  return parts.map((p) => ({ ...p, points: Math.max(p.label === 'Career record' ? -40 : 0, Math.round(p.points)) }));
}
export const legacyScore = (parts: CareerVerdict['parts']) => Math.max(0, parts.reduce((a, p) => a + p.points, 0));

export function scoreWords(score: number): string {
  if (score >= 1400) return 'On the short list of the greatest coaches ever.';
  if (score >= 900) return 'A legend of the sport.';
  if (score >= 560) return 'A great career, the kind people argue about for years.';
  if (score >= 320) return 'A career to be proud of.';
  if (score >= 140) return 'A good run. People at the places you coached remember you well.';
  if (score >= 45) return 'A working coach\'s career.';
  return 'It was short, and it did not go the way you drew it up.';
}

/** The vote (3.13). Fictional writers and broadcasters, each with a taste of their own. */
export function hallVote(world: World, u: UserCareer, why: CareerVerdict['why']): CareerVerdict {
  const c = world.coaches[u.coachId];
  const parts = legacyParts(world, u);
  const score = legacyScore(parts);
  const rng = new Rng(`hall:${world.seed}:${u.coachId}`);
  const pool = Object.values(world.media).filter((m) => m.role !== 'beat-writer' && m.role !== 'recruiting-writer');
  const voters = rng.shuffle([...pool]).slice(0, 24);
  const pt = (l: string) => parts.find((p) => p.label === l)?.points ?? 0;
  const ballots = voters.map((m) => {
    const taste = m.style === 'analytical' ? pt('Career record') * 0.5 : m.style === 'old-school' ? pt('Years at one program') * 0.8 + pt('Conference championships') * 0.2 : m.style === 'hot-take' ? pt('National championships') * 0.25 : pt('Players sent to the pros') * 0.3;
    return { m, v: score + taste * 0.6 + m.bias * 5 + rng.normal(0, 60) };
  });
  const bar = 620;
  const votes = ballots.filter((b) => b.v >= bar).length;
  const inHall = votes >= Math.ceil(voters.length * 0.75);
  const best = [...parts].sort((a, b) => b.points - a.points)[0];
  const n = c.lastName;
  const titles = u.seasons.filter((s) => s.title).length;
  const yes = [`"${n} belongs. Look at the ${best.label.toLowerCase()} and tell me otherwise."`, `"I checked the box for ${n} in about four seconds."`, titles ? `"You do not win ${titles > 1 ? 'more than one' : 'a national title'} by accident. ${n} is a Hall of Famer."` : `"No title, and it does not matter. ${n} changed every place on that resume."`];
  const no = [`"A good coach. The Hall is for more than good."`, `"I went back and forth on ${n} and landed on no. The big March runs are missing."`, u.seasons.length < 12 ? `"There was not enough of it. I wish we had seen ten more years of ${n}."` : `"${n} won plenty of games. I need to see banners."`];
  const quotes = [...ballots].sort((a, b) => Math.abs(b.v - bar) - Math.abs(a.v - bar)).slice(0, 2).concat([...ballots].sort((a, b) => a.v - b.v).slice(0, 1)).filter((b, i, a) => a.indexOf(b) === i)
    .map((b, i) => ({ name: name(b.m), outlet: world.mediaOutlets[b.m.outletId]?.name ?? '', text: (b.v >= bar ? yes : no)[i % 3] }));
  return { day: dayKey(world.date), why, hallOfFame: inHall, votes, voters: voters.length, score, parts, quotes };
}
