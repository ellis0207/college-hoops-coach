import type { HcContract, JobOpening, JobTalk, Team, UserCareer, World } from '../core/types';
import { Rng, clamp, hashString } from '../core/rng';
import { ensureStrategy } from '../coach/strategy';
import { hash01 } from '../roster/market';
import { ensureProgram, type ActionResult } from '../roster/program';
import { dropProgram } from '../roster/tick';
import { addDays, dayKey, seasonCalendar } from '../season/calendar';
import { notify } from '../season/inbox';
import { showCaused } from '../league/state';
import { lostJob, newJob } from '../media/tick';
import { recordOf } from '../season/standings';
import { coachFallout, hire, shortList, vacate } from './carousel';
import { standardBonus } from './create';
import { FACILITIES, ensureDept, normalPool } from './dept';
import { hallVote, recordSeason } from './legacy';
import { ageOf, ensureCareer, jobValue, last, name, nudge, standing, tidyPay, tiesTo, typicalSalary, userCoach, userOf, userTeam } from './people';
import { closeScenes } from './scenes';
import { setGoal } from './security';

/** Your own job market (12.05-12.17): agents, calls, interviews, offers, contracts, leaving, firing and time off. */

const short = (world: World, id: string) => world.schools[world.teams[id].schoolId].short;

// ---------------- agents (12.08) ----------------

export interface AgentInfo { id: number; name: string; skill: number; needs: number; cut: number; blurb: string }
const AGENTS: Omit<AgentInfo, 'id'>[] = [
  { name: 'Walt Brannigan', skill: 6, needs: 12, cut: 0.03, blurb: 'Works out of a strip mall and returns every call. Knows small-college athletic directors by first name.' },
  { name: 'Priya Raman', skill: 10, needs: 24, cut: 0.03, blurb: 'Young, organized, and building a client list. She reads every clause.' },
  { name: 'Dex Holloway', skill: 12, needs: 34, cut: 0.05, blurb: 'Leaks to reporters like a faucet. It gets people talking about you.' },
  { name: 'Marian Kessler', skill: 15, needs: 46, cut: 0.04, blurb: 'Represents a third of the coaches in the big leagues. Doors open for her.' },
  { name: 'Sterling Voss', skill: 18, needs: 60, cut: 0.05, blurb: 'The power agent. If he takes your call, you have already made it.' },
];
export const agentList = (): AgentInfo[] => AGENTS.map((a, id) => ({ ...a, id }));
export const myAgent = (u: UserCareer): AgentInfo | null => (u.agent ? agentList()[u.agent.id] ?? null : null);

export function hireAgent(world: World, id: number): ActionResult {
  const u = userOf(world);
  const c = userCoach(world);
  const a = agentList()[id];
  if (!u || !c || !a) return { ok: false, text: 'Nobody answered.' };
  if (standing(world, c) < a.needs) return { ok: false, text: `${a.name} was polite and is not taking on coaches at your level right now.` };
  u.agent = { id, since: dayKey(world.date) };
  return { ok: true, text: `${a.name} represents you now, for ${Math.round(a.cut * 100)} percent of your salary.` };
}
export function dropAgent(world: World): ActionResult {
  const u = userOf(world);
  const a = u && myAgent(u);
  if (!u || !a) return { ok: false, text: 'You do not have an agent.' };
  delete u.agent;
  return { ok: true, text: `You and ${a.name} parted ways.` };
}

// ---------------- how much a school wants you ----------------

/** Hidden: how strong a candidate you are for a job, on the job-value scale. */
export function candidacy(world: World, t: Team): number {
  const u = userOf(world)!;
  const c = userCoach(world)!;
  const tie = tiesTo(world, c, t);
  const recent = u.seasons.slice(-2);
  const form = recent.reduce((a, s) => a + (s.met === 'beat' ? 4 : s.met === 'met' ? 1.5 : s.met === 'missed' ? -4 : 0) + Math.max(0, s.run - 1) * 1.5, 0);
  const age = ageOf(world, c);
  return standing(world, c) + form + (tie === 'alma mater' ? 9 : tie === 'home state' ? 4 : tie ? 1.5 : 0) + (myAgent(u)?.skill ?? 0) * 0.35
    + (u.loyalty - 50) * 0.07 + ((world.press?.rep.ads ?? 50) - 50) * 0.11 + ((world.press?.rep.coaches ?? 50) - 50) * 0.04 + goodWord(world, t) - (barred(world, c.id, t) ? 38 : 0) - Math.max(0, age - 60) * 0.9 - (u.out ? u.out.carousels * 3 : 0) + (hash01(`like:${t.id}:${world.season}`) - 0.5) * 8;
}
/** A show-cause order scares off every NCAA school. Junior colleges and the NAIA answer to someone else (12.18). */
/** Athletic directors call around the league. Coaches there who like you say so, and so do the ones who do not (13.16). */
export const goodWord = (world: World, t: Team): number => clamp(Object.entries(world.press?.bonds ?? {}).reduce((a, [id, b]) => {
  const at = world.coaches[id]?.teamId;
  return at && at !== t.id && world.teams[at]?.conferenceId === t.conferenceId ? a + b.v / 25 : a;
}, 0), -5, 5);
const barred = (world: World, coachId: string, t: Team) => showCaused(world, coachId) && t.level !== 'JUCO' && t.level !== 'NAIA';
const sig = (x: number) => 1 / (1 + Math.exp(-x));

/** Division I schools rarely look at a coach with nobody making calls for him, unless the resume is loud (12.08). */
const access = (world: World, u: UserCareer, t: Team) => (t.level !== 'D1' || u.agent || candidacy(world, t) > jobValue(t) + 9 ? 1 : 0.35);

export function chancesWords(world: World, t: Team): string {
  const d = candidacy(world, t) - jobValue(t);
  if (d > 8) return 'You would be one of the first calls.';
  if (d > 1) return 'You would be a serious candidate.';
  if (d > -6) return 'A stretch, though people get stretch jobs every year.';
  return 'They are looking at bigger names.';
}

/** New vacancy: does the phone ring? */
export function considerYou(world: World, o: JobOpening, rng: Rng): void {
  const u = userOf(world);
  const c = userCoach(world);
  const t = world.teams[o.teamId];
  if (!u || !c || u.status === 'retired' || !t || u.closed[t.id] || u.jobs.length >= 3 || u.jobs.some((j) => j.teamId === t.id)) return;
  const mine = userTeam(world);
  if (mine === t) return;
  const J = jobValue(t);
  const want = candidacy(world, t);
  if (mine && J < jobValue(mine) + 4) return;
  if (!mine && J < want - 26) return;
  const odds = sig((want - J - 2) / 4.2) * access(world, u, t) * (mine ? 0.55 : 0.6) * (mine && world.season - u.hired < 2 ? 0.45 : 1);
  if (rng.chance(odds)) invite(world, t, rng, true);
}

function invite(world: World, t: Team, rng: Rng, theyCalled: boolean): void {
  const u = userOf(world)!;
  const day = dayKey(world.date);
  const a = myAgent(u);
  const pool = rng.shuffle(QUESTIONS.map((_, i) => i)).slice(0, 4);
  u.jobs.push({ id: u.nextId++, teamId: t.id, stage: 'interview', until: addDays(day, 6), score: 0, step: 0, asked: pool, promises: [] });
  notify(world.seasonState!, world.date, {
    kind: 'job', title: theyCalled ? `${short(world, t.id)} wants to talk to you` : `${short(world, t.id)} will interview you`,
    body: `${a ? `${a.name} called: ` : ''}${theyCalled ? `${short(world, t.id)} has an opening and your name is on the list.` : 'They heard you out and set up an interview.'} You have a few days to sit down with them. Open the Jobs page when you are ready.`,
  });
}

/** Reach out about an opening yourself, or have your agent do it (12.06). */
export function reachOut(world: World, teamId: string): ActionResult {
  const u = userOf(world);
  const t = world.teams[teamId];
  if (!u || u.status === 'retired') return { ok: false, text: 'You are done with all that.' };
  const cw = ensureCareer(world);
  const mine = userTeam(world);
  const day = dayKey(world.date);
  const o = cw.openings.find((x) => x.teamId === teamId);
  if (mine?.id === teamId) return { ok: false, text: 'That is your job already.' };
  if (!o) return { ok: false, text: 'That job is not open.' };
  if (u.jobs.some((j) => j.teamId === teamId)) return { ok: false, text: 'You are already talking to them.' };
  if (u.closed[teamId]) return { ok: false, text: 'They have moved on to other candidates.' };
  if (u.called[teamId]) return { ok: false, text: 'You already reached out. It is their move.' };
  u.called[teamId] = day;
  const rng = new Rng(`reach:${world.seed}:${teamId}:${day}`);
  const d = candidacy(world, t) - jobValue(t);
  const a = myAgent(u);
  let leak = '';
  // Word gets around, faster when you make the calls yourself.
  if (mine && rng.chance(a ? (a.id === 2 ? 0.45 : 0.16) : 0.32)) {
    u.ad = nudge(u.ad, -4); u.loyalty = nudge(u.loyalty, -2); mine.fanMood = clamp(mine.fanMood - 2, 5, 95);
    leak = ' It got out. A reporter had it by dinner, and your athletic director had it by dessert.';
  }
  if (rng.chance(sig((d + 1.5) / 4) * access(world, u, t))) { invite(world, t, rng, false); return { ok: true, text: `They want to meet.${leak}` }; }
  u.closed[teamId] = day;
  return { ok: false, text: `${a ? `${a.name} made the call.` : 'You left a message and got a call back from a search firm.'} ${d < -8 ? 'They are aiming higher.' : 'They like you, but they are going another way.'}${leak}` };
}

// ---------------- the interview (12.07) ----------------

export interface Question { q: string; options: { label: string; tone: string; score: (x: { priority: string; patience: number; media: number; rung: number; level: string }) => number; promise?: { kind: string; text: string; years: number }; reply: string }[] }

export const QUESTIONS: Question[] = [
  { q: '"Walk me through the first year. What does success look like?"', options: [
    { label: 'Tell the truth: it will take time to do it right.', tone: 'Patient', score: (x) => (x.patience >= 11 ? 2 : -1.5), reply: 'There was a long pause while they wrote that down.' },
    { label: 'Promise a winning record within two years.', tone: 'A promise', score: () => 1.6, promise: { kind: 'winning', text: 'A winning season within two years.', years: 1 }, reply: 'Heads nodded around the table.' },
    { label: 'Promise a conference championship within three years.', tone: 'A big promise', score: (x) => (x.priority === 'winning' ? 3.2 : 2.2), promise: { kind: 'conf-title', text: 'A conference championship within three years.', years: 2 }, reply: 'Someone at the end of the table said, "Now we are talking."' }] },
  { q: '"Our donors want to know what kind of players you will bring in."', options: [
    { label: 'Winners. I will go get talent wherever it is.', tone: 'Aggressive', score: (x) => (x.priority === 'winning' ? 2 : x.priority === 'academics' ? -1 : 0.8), reply: 'The donor in the corner smiled.' },
    { label: 'Students who can play, in that order.', tone: 'By the book', score: (x) => (x.priority === 'academics' || x.priority === 'image' ? 2.4 : 0), reply: 'The president sat up a little straighter.' },
    { label: 'Promise to keep the grades up, every year.', tone: 'A promise', score: (x) => (x.priority === 'academics' ? 3.2 : 1.2), promise: { kind: 'grades', text: 'The team will keep its grades up.', years: 3 }, reply: 'The faculty representative asked you to say it again.' }] },
  { q: '"This building has been half empty. How do you fix that?"', options: [
    { label: 'Win. That is the only marketing that lasts.', tone: 'Blunt', score: (x) => (x.priority === 'winning' ? 1.5 : 0.2), reply: 'It got a laugh, and maybe an eye roll.' },
    { label: 'Go to every dorm, every booster lunch, every radio show.', tone: 'Energetic', score: (x) => 1 + (x.media - 10) * 0.18, reply: 'You could see them picturing it.' },
    { label: 'Promise big crowds by the third year.', tone: 'A promise', score: (x) => (x.priority === 'finances' ? 3 : 1.6), promise: { kind: 'crowds', text: 'The building will be close to full by the third year.', years: 2 }, reply: 'The chief financial officer underlined something.' }] },
  { q: '"Player money is a sore subject here. How would you handle it?"', options: [
    { label: 'Ask for more. You get what you pay for.', tone: 'Demanding', score: (x) => (x.priority === 'winning' ? 1.2 : x.priority === 'finances' || x.priority === 'football' ? -2 : -0.3), reply: 'The room cooled off a few degrees.' },
    { label: 'Promise to stay inside the budget, every dollar.', tone: 'A promise', score: (x) => (x.priority === 'finances' || x.priority === 'football' ? 3 : 1.2), promise: { kind: 'roster-spend', text: 'Never go over the roster budget.', years: 3 }, reply: 'You got a very sincere thank you.' },
    { label: 'Spend it on a few players and develop the rest.', tone: 'Practical', score: () => 1, reply: 'They liked that you had an answer.' }] },
  { q: '"Why are you leaving where you are?" Or, as someone else put it, "Would you do the same to us?"', options: [
    { label: 'This is the job I have wanted my whole life.', tone: 'Heartfelt', score: (x) => 0.6 + (x.media - 10) * 0.2, reply: 'It landed, mostly.' },
    { label: 'I finish what I start. Look at my record.', tone: 'Loyal', score: (x) => (x.patience >= 11 ? 1.6 : 0.6), reply: 'Two of them had already looked.' },
    { label: 'I want to win at the highest level I can.', tone: 'Honest', score: (x) => (x.priority === 'winning' ? 1.4 : -0.6), reply: 'Honest. Maybe a little too honest.' }] },
  { q: '"Tell us about a time it went wrong."', options: [
    { label: 'Own it, and explain what you changed.', tone: 'Humble', score: () => 1.5, reply: 'It was the best answer of the day.' },
    { label: 'Explain the injuries and the schedule.', tone: 'Defensive', score: () => -1.4, reply: 'You heard yourself making excuses halfway through.' },
    { label: 'Turn it into a story and get them laughing.', tone: 'Charming', score: (x) => (x.media - 9) * 0.35, reply: 'You read the room and went for it.' }] },
  { q: '"Our last coach never showed up for the community. What about you?"', options: [
    { label: 'Camps, clinics, hospital visits. The whole team goes.', tone: 'Warm', score: (x) => (x.priority === 'image' ? 2.4 : 1), reply: 'The communications director was already writing the press release.' },
    { label: 'My job is to win games. The rest follows.', tone: 'Blunt', score: (x) => (x.priority === 'winning' ? 0.8 : -1.6), reply: 'Nobody argued. Nobody smiled either.' },
    { label: 'Ask them what the community needs most.', tone: 'Curious', score: () => 1.2, reply: 'They talked for ten minutes, which is always a good sign.' }] },
  { q: '"What style of basketball will people see?"', options: [
    { label: 'Fast, fun, and hard to look away from.', tone: 'Exciting', score: (x) => (x.priority === 'finances' || x.priority === 'image' ? 1.6 : 0.6), reply: 'The ticket office likes you already.' },
    { label: 'Whatever wins with the players we have.', tone: 'Practical', score: () => 1.1, reply: 'A coach\'s answer. They have heard it before, and they liked it anyway.' },
    { label: 'Get up and draw it on the whiteboard.', tone: 'Teacher', score: (x) => (x.rung >= 4 ? 1.5 : 0.7), reply: 'You filled the board. Half the room followed.' }] },
  { q: '"Our expectation is March. Every year. Are you comfortable with that?"', options: [
    { label: 'I would be insulted by anything less.', tone: 'Bold', score: (x) => (x.rung >= 4 ? 2.4 : 0.8), reply: 'The board chair pointed a pen at you and grinned.' },
    { label: 'Promise the national tournament within three years.', tone: 'A promise', score: (x) => (x.rung >= 4 ? 2.8 : 2), promise: { kind: 'tourney', text: 'The national tournament within three years.', years: 2 }, reply: 'They wrote down the number three and circled it.' },
    { label: 'Talk about building something that lasts.', tone: 'Measured', score: (x) => (x.patience >= 12 ? 1.6 : -0.8), reply: 'It was a good speech. You are not sure it was the one they wanted.' }] },
];

export function interviewQuestion(talk: JobTalk): Question | null { return QUESTIONS[talk.asked[talk.step]] ?? null; }

export function answerInterview(world: World, id: number, option: number): string {
  const u = userOf(world)!;
  const j = u.jobs.find((x) => x.id === id);
  const q = j && interviewQuestion(j);
  if (!j || !q || j.stage !== 'interview') return 'The meeting is over.';
  const t = world.teams[j.teamId];
  const ad = world.admins[t.adId];
  const o = q.options[option];
  const c = userCoach(world)!;
  const day = dayKey(world.date);
  j.score += o.score({ priority: ad?.priority ?? 'winning', patience: ad?.personality.patience ?? 10, media: c.skills.media, rung: t.prestige > 60 ? 5 : t.prestige > 40 ? 3 : 1, level: t.level });
  const next = dayKey(world.date) > seasonCalendar(world.season).regularEnd ? world.season + 1 : world.season;
  if (o.promise) j.promises.push({ kind: o.promise.kind, text: o.promise.text, season: next + o.promise.years });
  j.step++;
  if (j.step < j.asked.length) return o.reply;
  j.score += (c.skills.media - 10) * 0.12;
  j.stage = 'waiting';
  j.until = addDays(day, new Rng(`hear:${world.seed}:${j.id}`).int(1, 3));
  u.worked.media = (u.worked.media ?? 0) + 1;
  return `${o.reply} ${last(ad)} walked you to the door. "We will be in touch."`;
}

// ---------------- offers and negotiation (12.09) ----------------

export function writeOffer(world: World, t: Team, want: number, rng: Rng): HcContract {
  const d1 = t.level === 'D1';
  const pay = tidyPay(typicalSalary(world, t) * clamp(0.82 + (want - jobValue(t)) * 0.012, 0.68, 1.12) * rng.range(0.95, 1.05));
  return {
    salary: pay, years: d1 ? rng.int(4, 6) : rng.int(2, 4), buyout: tidyPay(pay * (d1 ? rng.range(0.6, 1.4) : 0.15)), guarantee: d1 ? 0.65 : 0.3,
    staffPool: 0, nil: 0, bonus: standardBonus(t, pay),
  };
}

/** What a set of asks costs, in hidden units of goodwill. */
function askCost(world: World, t: Team, from: HcContract, to: HcContract): number {
  const up = (a: number, b: number, base: number) => Math.max(0, (b - a) / Math.max(1, base));
  const pool = normalPool(world, t);
  return up(from.salary, to.salary, from.salary) * 11 + Math.max(0, to.years - from.years) * 0.9 + up(to.buyout, from.buyout, from.salary) * 1.3
    + up(from.guarantee, to.guarantee, 1) * 5 + up(from.staffPool, to.staffPool, pool) * 6 + up(from.nil, to.nil, Math.max(100_000, from.salary)) * 3 + (to.facility && to.facility !== from.facility ? (FACILITIES.find((f) => f.key === to.facility)!.cost > 5_000_000 ? 2.6 : 1.3) : 0)
    - Math.max(0, (from.salary - to.salary) / from.salary) * 6 - Math.max(0, from.years - to.years) * 0.3;
}

/** Put your terms on the table. They take them, meet you partway, or start to lose patience. */
export function counterOffer(world: World, id: number, terms: HcContract): ActionResult {
  const u = userOf(world)!;
  const j = u.jobs.find((x) => x.id === id);
  if (!j?.offer) return { ok: false, text: 'There is no offer on the table.' };
  const t = world.teams[j.teamId];
  const own = userTeam(world) === t;
  const cost = askCost(world, t, j.offer, terms);
  if (cost <= 0.01) return { ok: false, text: 'That is already in the offer.' };
  // Another school at the door is worth something, once (12.11).
  const others = u.jobs.some((x) => x.id !== id && x.stage === 'offer');
  const room = (j.room ?? 1) + (others ? 1.6 : 0);
  const ad = last(world.admins[t.adId]);
  if (cost <= room) { j.offer = { ...terms }; j.room = (j.room ?? 1) - cost; j.until = addDays(dayKey(world.date), 4); return { ok: true, text: `"Done," ${ad} said. The new terms are in writing.` }; }
  if (cost <= room * 1.9 + 0.8) {
    const f = clamp(room / cost, 0.25, 0.8);
    const mix = (a: number, b: number) => tidyPay(a + (b - a) * f);
    const o = j.offer;
    j.offer = { ...o, salary: mix(o.salary, terms.salary), years: Math.round(o.years + (terms.years - o.years) * f), buyout: mix(o.buyout, terms.buyout), guarantee: Math.round((o.guarantee + (terms.guarantee - o.guarantee) * f) * 20) / 20, staffPool: mix(o.staffPool, terms.staffPool), nil: mix(o.nil, terms.nil), ...(terms.facility && room > 2.2 ? { facility: terms.facility } : {}) };
    j.room = (j.room ?? 1) - cost * 0.7 - 0.4;
    j.until = addDays(dayKey(world.date), 4);
    return { ok: true, text: `They came partway. "That is about as far as I can stretch," ${ad} said.` };
  }
  j.room = (j.room ?? 1) - 1.4;
  if (own) u.ad = nudge(u.ad, -2);
  if ((j.room ?? 0) < -1.6 && !own) { closeTalk(world, j, `${short(world, t.id)} pulls its offer`, 'You pushed too far. They have moved on to someone else.'); return { ok: false, text: 'They pulled the offer.' }; }
  return { ok: false, text: `"We are not close," ${ad} said. ${own ? 'The old offer stands.' : 'The offer still stands, but the mood in the room changed.'}` };
}

function closeTalk(world: World, j: JobTalk, title?: string, body?: string): void {
  const u = userOf(world)!;
  u.jobs = u.jobs.filter((x) => x !== j);
  u.closed[j.teamId] = dayKey(world.date);
  const o = ensureCareer(world).openings.find((x) => x.teamId === j.teamId);
  if (o) o.fill = addDays(dayKey(world.date), 1);
  if (title) notify(world.seasonState!, world.date, { kind: 'job', title, body: body ?? '' });
}

/** Say no. Staying put for the right reasons earns you something at home (12.13). */
export function decline(world: World, id: number): ActionResult {
  const u = userOf(world)!;
  const j = u.jobs.find((x) => x.id === id);
  if (!j) return { ok: false, text: 'That conversation is over.' };
  const mine = userTeam(world);
  const t = world.teams[j.teamId];
  const real = j.stage === 'offer' && mine && mine !== t;
  closeTalk(world, j);
  if (mine === t) { delete u.closed[t.id]; u.called.extension = dayKey(world.date); return { ok: true, text: 'You left the extension on the table. Your current deal stands.' }; }
  if (real) {
    u.loyalty = nudge(u.loyalty, 6); u.ad = nudge(u.ad, 5); u.security = nudge(u.security, 4); mine.fanMood = clamp(mine.fanMood + 4, 5, 95);
    if (mine.program) mine.program.trust = nudge(mine.program.trust, 3);
    u.timeline.push({ day: dayKey(world.date), text: `Turned down ${short(world, t.id)} to stay at ${short(world, mine.id)}` });
    return { ok: true, text: `You are staying. Word got around campus fast, and so did the thank-you notes.` };
  }
  return { ok: true, text: 'You thanked them and passed.' };
}

export function acceptOffer(world: World, id: number): ActionResult {
  const u = userOf(world)!;
  const j = u.jobs.find((x) => x.id === id);
  if (!j?.offer) return { ok: false, text: 'There is no offer to accept.' };
  const t = world.teams[j.teamId];
  const mine = userTeam(world);
  if (mine === t) {
    u.contract = { ...j.offer };
    const c = userCoach(world)!;
    c.salary = j.offer.salary; c.contractYears = j.offer.years;
    schoolPromises(world, t, j.offer);
    u.jobs = u.jobs.filter((x) => x !== j);
    u.security = nudge(u.security, 6); u.loyalty = nudge(u.loyalty, 4);
    if (t.dept) t.dept.staffPool += j.offer.staffPool;
    if (t.program) t.program.trust = nudge(t.program.trust, 3);
    u.called.extension = dayKey(world.date);
    u.timeline.push({ day: dayKey(world.date), text: `Signed an extension at ${short(world, t.id)}` });
    notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: `You signed a new deal at ${short(world, t.id)}`, body: `${j.offer.years} seasons at $${j.offer.salary.toLocaleString()} a year. Recruits like knowing who will be coaching them.` });
    return { ok: true, text: 'Signed. You are not going anywhere for a while.' };
  }
  const offer = j.offer;
  const promises = j.promises;
  leave(world, 'left', t);
  takeTeam(world, t.id, offer, false);
  const now = dayKey(world.date);
  for (const p of promises) u.promises.push({ by: 'you', kind: p.kind, text: p.text, made: now, season: p.season, teamId: t.id, status: 'open' });
  return { ok: true, text: `You are the new head coach at ${short(world, t.id)}.` };
}

function schoolPromises(world: World, t: Team, k: HcContract): void {
  const u = userOf(world)!;
  const made = dayKey(world.date);
  u.promises = u.promises.filter((p) => !(p.by === 'school' && p.teamId === t.id && p.status === 'open'));
  if (k.nil > 0) u.promises.push({ by: 'school', kind: 'nil', text: `$${k.nil.toLocaleString()} more for players every year.`, made, season: world.season + k.years, teamId: t.id, amount: k.nil, status: 'open' });
  if (k.facility) u.promises.push({ by: 'school', kind: 'facility', text: `A new ${FACILITIES.find((f) => f.key === k.facility)!.name.toLowerCase()}, approved as soon as you ask.`, made, season: world.season + 3, teamId: t.id, status: 'open' });
}

// ---------------- extensions (12.11) ----------------

/** Go upstairs and ask for a new deal. */
export function askExtension(world: World): ActionResult {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t || !u.contract) return { ok: false, text: 'You need a job first.' };
  const day = dayKey(world.date);
  if (u.jobs.some((j) => j.teamId === t.id)) return { ok: false, text: 'There is already an offer on the table.' };
  if ((u.called.extension ?? '') > addDays(day, -200)) return { ok: false, text: 'You went through this not long ago. Win some games first.' };
  const others = u.jobs.some((j) => j.stage === 'offer');
  u.called.extension = day;
  const rng = new Rng(`extend:${world.seed}:${day}`);
  const odds = clamp((u.security - 48) / 40 + (u.ad - 50) / 120 + (others ? 0.35 : 0) + (u.contract.years <= 2 ? 0.1 : 0), 0.02, 0.96);
  if (!rng.chance(odds)) { u.ad = nudge(u.ad, -2); return { ok: false, text: `"Let us see how next season goes," ${last(world.admins[t.adId])} said.` }; }
  offerExtension(world, rng, others);
  return { ok: true, text: 'They will put something in writing. It is on the Jobs page.' };
}

export function offerExtension(world: World, rng: Rng, leverage: boolean): void {
  const u = userOf(world)!;
  const t = userTeam(world)!;
  const old = u.contract!;
  const day = dayKey(world.date);
  const good = clamp((u.security - 50) / 50, 0, 1);
  const pay = tidyPay(Math.max(old.salary * (1.05 + good * 0.22 + (leverage ? 0.15 : 0)), typicalSalary(world, t) * (0.75 + good * 0.25)));
  const offer: HcContract = { ...old, salary: pay, years: Math.max(old.years + 1, t.level === 'D1' ? 5 : 3), buyout: tidyPay(Math.max(old.buyout, pay * (t.level === 'D1' ? 0.8 : 0.15))), staffPool: 0, bonus: standardBonus(t, pay), guarantee: Math.min(0.9, old.guarantee + 0.05) };
  delete offer.facility;
  u.jobs.push({ id: u.nextId++, teamId: t.id, stage: 'offer', until: addDays(day, 12), score: 0, step: 0, asked: [], promises: [], offer, room: 0.8 + good * 1.8 + (myAgent(u)?.skill ?? 3) * 0.07 + (leverage ? 1.2 : 0) + rng.range(0, 0.6) });
  notify(world.seasonState!, world.date, { kind: 'job', teamId: t.id, title: `${short(world, t.id)} wants to extend your contract`, body: `${last(world.admins[t.adId])} has a new deal ready. Look it over on the Jobs page. You can push back on the terms.` });
}

// ---------------- coming and going (12.10, 12.14, 12.15) ----------------

/** Walk out of a job: the buyout, the hard feelings and the players who want to come along. */
function leave(world: World, how: 'left' | 'retired', to?: Team): void {
  const u = userOf(world)!;
  const t = userTeam(world);
  const c = userCoach(world)!;
  if (!t) return;
  const day = dayKey(world.date);
  const rng = new Rng(`leave:${world.seed}:${day}`);
  recordSeason(world, 'none', dayKey(world.date) < seasonCalendar(world.season).selectionSunday);
  const tenure = world.season - u.hired + 1;
  const k = u.contract;
  const rel = { ...(t.program?.rel ?? {}) };
  const trust = t.program?.trust ?? 60;
  if (to && k) {
    // The new school usually covers the buyout. Small ones can't cover all of it.
    const cover = typicalSalary(world, to) * 1.6;
    const mine = Math.max(0, k.buyout - cover);
    if (mine > 0) { u.earnings -= mine; notify(world.seasonState!, world.date, { kind: 'career', title: 'Your buyout came due', body: `You owed ${short(world, t.id)} $${k.buyout.toLocaleString()}. The new school covered part of it, and $${Math.round(mine).toLocaleString()} came out of your pocket.` }); }
    const sameLeague = to.conferenceId === t.conferenceId;
    const rival = world.seasonState!.rivalries.some((r) => (r.a === t.id && r.b === to.id) || (r.b === t.id && r.a === to.id));
    const early = tenure <= 2 ? 14 : tenure <= 4 ? 6 : 1;
    u.loyalty = nudge(u.loyalty, -early - (k.years >= 3 ? 3 : 0) - (rival ? 9 : sameLeague ? 5 : 0));
    const mood = rival ? 'They burned a jersey in the parking lot, and you were not even a player.' : tenure <= 2 ? '"We were sold a five-year plan and got one trip around the sun," one fan wrote.' : tenure >= 7 ? 'The student section hung a sign that said thank you.' : 'Some fans wished you well. Some did not.';
    notify(world.seasonState!, world.date, { kind: 'career', title: `You leave ${short(world, t.id)} for ${short(world, to.id)}`, body: mood });
  }
  endUserStop(world, how === 'retired' ? 'retired' : 'left');
  for (const id of Object.keys(t.program?.rel ?? {})) if (!world.players[id]) delete rel[id];
  clearTeam(world, t);
  c.teamId = null;
  u.status = 'unemployed';
  world.seasonState!.followTeamId = null;
  vacate(world, t, how, rng, true, !to);
  if (to) {
    const { left, followed } = coachFallout(world, t.id, rng.fork('follow'), { teamId: to.id, rel, trust });
    if (left.length || followed.length) notify(world.seasonState!, world.date, { kind: 'recruiting', title: 'Who might come with you', body: followed.length ? `${followed.slice(0, 6).join(', ')} ${followed.length === 1 ? 'wants' : 'want'} to hear about ${short(world, to.id)}. They are in the portal or back on the market, and you are on their lists.` : 'Nobody has said they will follow you yet.' });
  }
}

function endUserStop(world: World, how: 'fired' | 'left' | 'retired'): void {
  const c = userCoach(world)!;
  const u = userOf(world)!;
  const s = c.stops?.[c.stops.length - 1];
  if (!s || s.to !== undefined) return;
  const rows = u.seasons.filter((x) => x.teamId === s.teamId && x.season >= s.from);
  s.to = world.season; s.left = how;
  s.w = rows.reduce((a, x) => a + x.w, 0); s.l = rows.reduce((a, x) => a + x.l, 0);
}

/** The program goes back to running itself, on its next coach's plan. */
function clearTeam(world: World, t: Team): void {
  dropProgram(world, t.id);
  delete t.strategy;
  delete t.dept;
  closeScenes(world);
}

/** Take over a program. */
export function takeTeam(world: World, teamId: string, k: HcContract, first: boolean): void {
  const u = userOf(world)!;
  const c = userCoach(world)!;
  const t = world.teams[teamId];
  const st = world.seasonState!;
  const rng = new Rng(`take:${world.seed}:${teamId}:${dayKey(world.date)}`);
  const cal = seasonCalendar(world.season);
  const after = dayKey(world.date) > cal.selectionSunday;
  if (first) t.headCoachId = '';
  hire(world, t, c, rng);
  c.salary = k.salary;
  c.contractYears = k.years;
  u.contract = { ...k };
  u.status = 'employed';
  delete u.out;
  u.hired = after ? world.season + 1 : world.season;
  u.security = 58 + (tiesTo(world, c, t) === 'alma mater' ? 8 : 0);
  u.ad = 58;
  u.president = 50;
  u.boosters = {};
  u.jobs = [];
  u.closed = {};
  u.called = {};
  u.deadMoney = 0;
  u.search = {};
  if (tiesTo(world, c, t) === 'alma mater') t.fanMood = clamp(t.fanMood + 7, 5, 95);
  const rec = recordOf(st, t.id);
  u.base = { w: rec.w, l: rec.l };
  st.followTeamId = t.id;
  ensureProgram(world, t.id);
  ensureStrategy(world, t.id);
  ensureDept(world, t);
  if (!first) {
    schoolPromises(world, t, k);
    u.timeline.push({ day: dayKey(world.date), text: `Hired as head coach at ${short(world, t.id)}`, big: true });
    notify(st, world.date, { kind: 'career', teamId: t.id, title: `${name(c)} is introduced at ${short(world, t.id)}`, body: `${tiesTo(world, c, t) === 'alma mater' ? 'You held up the same colors you wore as a student. ' : ''}The band played, the cameras clicked, and ${last(world.admins[t.adId])} said the word "excited" six times. You inherit ${t.playerIds.length} players and a staff that is not sure it still has jobs.` });
  }
  setGoal(world, after ? world.season + 1 : world.season);
  newJob(world, first);
}

/** Fired (12.16). The school pays what it owes, and your name takes a hit. */
export function fireUser(world: World, when: 'season' | 'midseason' | 'expired'): void {
  const u = userOf(world)!;
  const t = userTeam(world)!;
  const c = userCoach(world)!;
  const day = dayKey(world.date);
  const k = u.contract!;
  recordSeason(world, 'missed', when === 'midseason');
  const owed = when === 'expired' ? 0 : Math.round(k.salary * Math.max(0, k.years) * k.guarantee);
  u.earnings += owed;
  c.reputation = Math.max(3, c.reputation * (when === 'expired' ? 0.93 : 0.82) - 2);
  u.timeline.push({ day, text: when === 'expired' ? `Contract not renewed at ${short(world, t.id)}` : `Fired by ${short(world, t.id)}`, big: true });
  notify(world.seasonState!, world.date, { kind: 'job', title: when === 'expired' ? `${short(world, t.id)} is letting your contract run out` : `${short(world, t.id)} fires you`, body: `${last(world.admins[t.adId])} came to your office and closed the door. "${when === 'midseason' ? 'We could not wait until March.' : 'We are going in a different direction.'}"${owed ? ` The school owes you $${owed.toLocaleString()} on the rest of your deal.` : ''} Your next job could come from the Jobs page.` });
  endUserStop(world, 'fired');
  clearTeam(world, t);
  c.teamId = null;
  delete u.contract;
  delete u.goal;
  u.jobs = [];
  u.status = 'unemployed';
  u.out = { since: day, work: 'none', carousels: 0 };
  u.closed = { [t.id]: day };
  u.called = {};
  world.seasonState!.followTeamId = null;
  vacate(world, t, 'fired', new Rng(`fired:${world.seed}:${day}`), true);
  lostJob(world, t.id);
}

/** Walk away without another job. */
export function resign(world: World): ActionResult {
  const u = userOf(world);
  const t = userTeam(world);
  if (!u || !t) return { ok: false, text: 'You do not have a job to leave.' };
  const day = dayKey(world.date);
  leave(world, 'left');
  delete u.contract;
  delete u.goal;
  u.out = { since: day, work: 'none', carousels: 0 };
  u.loyalty = nudge(u.loyalty, -4);
  u.timeline.push({ day, text: `Resigned at ${short(world, t.id)}`, big: true });
  notify(world.seasonState!, world.date, { kind: 'career', title: `You step down at ${short(world, t.id)}`, body: 'You cleaned out the office yourself. The phone will tell you what comes next.' });
  return { ok: true, text: 'You are a free agent.' };
}

/** The end of the road (3.10, 3.11). */
export function retire(world: World, why: 'retired' | 'forced' | 'unemployed'): void {
  const u = userOf(world);
  const c = userCoach(world);
  if (!u || !c || u.status === 'retired') return;
  const day = dayKey(world.date);
  if (u.status === 'employed') leave(world, 'retired');
  u.status = 'retired';
  c.retired = true;
  c.teamId = null;
  c.lastSeason = world.season;
  u.jobs = []; u.scenes = [];
  delete u.out; delete u.goal;
  u.timeline.push({ day, text: why === 'unemployed' ? 'The phone stopped ringing' : 'Retired from coaching', big: true });
  u.verdict = hallVote(world, u, why);
  notify(world.seasonState!, world.date, { kind: 'career', title: why === 'unemployed' ? 'Your coaching career is over' : 'You retire from coaching', body: u.verdict.hallOfFame ? 'The Hall of Fame called the same week.' : 'The Hall of Fame voters have had their say. Your career page has the full story.' });
}

// ---------------- between jobs (12.17) ----------------

export type OutWork = 'none' | 'tv' | 'clinics' | 'consultant';
export const OUT_WORK: { id: OutWork; name: string; blurb: string; pay: number }[] = [
  { id: 'none', name: 'Take a break', blurb: 'Rest, watch film, wait for the phone. Your name fades a little every month.', pay: 0 },
  { id: 'tv', name: 'Television analyst', blurb: 'People keep seeing your face, and you get better at talking to them.', pay: 180_000 },
  { id: 'clinics', name: 'Run clinics and camps', blurb: 'Stay close to high school coaches and the players they coach.', pay: 45_000 },
  { id: 'consultant', name: 'Consult for other staffs', blurb: 'Sit in on practices around the country and steal ideas.', pay: 90_000 },
];
export function setOutWork(world: World, id: OutWork): ActionResult {
  const u = userOf(world);
  const c = userCoach(world);
  if (!u?.out || !c) return { ok: false, text: 'You have a job.' };
  if (id === 'tv' && c.reputation + c.skills.media * 1.5 < 38) return { ok: false, text: 'The networks want a bigger name.' };
  u.out.work = id;
  return { ok: true, text: { none: 'You are taking some time.', tv: 'You have a headset and a producer now.', clinics: 'Your summer is booked solid.', consultant: 'Three staffs want you in their gym this month.' }[id] };
}

/** First of each month without a job. */
export function outMonth(world: World, rng: Rng): void {
  const u = userOf(world);
  const c = userCoach(world);
  if (!u?.out || !c) return;
  const w = u.out.work;
  u.earnings += OUT_WORK.find((x) => x.id === w)!.pay / 12;
  c.reputation = clamp(c.reputation - (w === 'tv' ? 0.1 : w === 'consultant' ? 0.35 : w === 'clinics' ? 0.4 : 0.65), 2, 99);
  const up = (k: keyof typeof c.skills, n: number) => { c.skills[k] = clamp(c.skills[k] + n * rng.range(0.5, 1.5), 1, 20); };
  if (w === 'tv') up('media', 0.12);
  if (w === 'clinics') { up('networking', 0.06); up('recruiting', 0.06); up('development', 0.04); }
  if (w === 'consultant') { up('offense', 0.06); up('defense', 0.06); up('adaptability', 0.06); }
}

// ---------------- each day ----------------

export function jobsDay(world: World, day: string): void {
  const u = userOf(world);
  const cw = ensureCareer(world);
  if (!u || u.status === 'retired') return;
  const rng = new Rng(`jobs:${world.seed}:${day}`);
  for (const o of cw.openings) if (o.opened === addDays(day, -1) || (o.opened === day && o.fill > addDays(day, 3))) considerYou(world, o, rng.fork(o.teamId));
  // Out of work in the spring, smaller schools keep calling until someone bites.
  if (u.status === 'unemployed' && !u.jobs.length && cw.openings.length && hashString(day) % 3 === 0) {
    const o = rng.pick(cw.openings);
    considerYou(world, o, rng.fork('again'));
  }
  for (const j of [...u.jobs]) {
    const t = world.teams[j.teamId];
    const own = userTeam(world) === t;
    if (!own && !cw.openings.some((o) => o.teamId === j.teamId)) { u.jobs = u.jobs.filter((x) => x !== j); continue; }
    if (j.until > day) continue;
    if (j.stage === 'interview') { closeTalk(world, j, `${short(world, t.id)} moves on`, 'They did not hear back from you in time.'); continue; }
    if (j.stage === 'offer') {
      if (own) { u.jobs = u.jobs.filter((x) => x !== j); u.called.extension = day; notify(world.seasonState!, world.date, { kind: 'career', teamId: t.id, title: 'The extension offer expired', body: 'Nobody is mad. Your current contract still stands.' }); } else closeTalk(world, j, `${short(world, t.id)} withdraws its offer`, 'They needed an answer and went with someone else.');
      continue;
    }
    const want = candidacy(world, t) + j.score * 1.7;
    const field = shortList(world, t, rng.fork(`field:${t.id}`))[0]?.score ?? jobValue(t) - 6;
    const bar = Math.max(jobValue(t) - 4, Math.min(field, jobValue(t) + 6)) - (u.status === 'unemployed' ? 2 : 0);
    if (!rng.chance(clamp(sig((want - bar + 2) / 4), 0.03, 0.95))) {
      const best = shortList(world, t, rng.fork('no'))[0]?.c;
      closeTalk(world, j, `${short(world, t.id)} goes another way`, best ? `They told you it was close. The word is they want ${name(best)}.` : 'They told you it was close. They always say it was close.');
      continue;
    }
    j.stage = 'offer';
    j.offer = writeOffer(world, t, want, rng);
    j.room = clamp(1.1 + (want - bar) * 0.12, 0.4, 3.6) + (myAgent(u)?.skill ?? 2) * 0.08;
    j.until = addDays(day, 5);
    notify(world.seasonState!, world.date, { kind: 'job', title: `${short(world, t.id)} offers you the job`, body: `${j.offer.years} seasons at $${j.offer.salary.toLocaleString()} a year. You have a few days to answer, and you can negotiate on the Jobs page.` });
  }
}

