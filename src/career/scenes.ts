import type { AdminPerson, BackgroundId, Coach, FaceParams, PendingScene, Team, UserCareer, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { generatePlayer } from '../gen/player';
import { ensurePlayerIdCounter, freeJersey } from '../roster/office';
import { strengthToQuality } from '../gen/world';
import { addDays, dayKey, seasonCalendar, weekday } from '../season/calendar';
import { notify } from '../season/inbox';
import { recordNow } from '../season/standings';
import { boosterRel, ensureDept } from './dept';
import { offerExtension, retire } from './jobs';
import { ageOf, coachTrait, last, name, nudge, tidyPay, userCoach, userOf, userTeam } from './people';
import { goalSideText } from './security';
import { answerWorldScene, buildWorldScene, quietAnswer } from '../media/scenes';
import { loseStaff, poolLeft, staffRel, ROLE_NAME } from './staff';

/** Conversations with everyone who isn't a player: your AD, donors, staff, reporters, and people from your past (10.14-10.16, 15.08). */

export interface SceneOption { id: string; label: string; tone?: string }
export interface Scene { pending: PendingScene; title: string; place: string; who: { name: string; role: string; face: FaceParams } | null; says: string; options: SceneOption[] }

export function pushScene(world: World, s: Omit<PendingScene, 'id' | 'day'>): void {
  const u = userOf(world);
  if (!u || u.scenes.length >= 6) return;
  const day = dayKey(world.date);
  u.scenes.push({ ...s, id: u.nextId++, day });
  const t = userTeam(world);
  notify(world.seasonState!, world.date, { kind: 'career', ...(t ? { teamId: t.id } : {}), title: s.title, body: 'You can take the meeting from your office or the Career page.' });
}
export function closeScenes(world: World): void { const u = userOf(world); if (u) u.scenes = []; }

/** Meetings you never took. People draw their own conclusions. */
export function staleScenes(world: World, day: string): void {
  const u = userOf(world);
  if (!u) return;
  for (const s of [...u.scenes]) {
    if (quietAnswer[s.kind]) { if (s.day <= addDays(day, -18)) answerScene(world, s, quietAnswer[s.kind]); continue; }
    if (s.kind === 'poach') { if (s.day <= addDays(day, -5)) { answerScene(world, s, 'go'); } continue; }
    if (s.day > addDays(day, -21)) continue;
    u.scenes = u.scenes.filter((x) => x !== s);
    if (s.kind === 'goals' || s.kind === 'pressure' || s.kind === 'review') { u.ad = nudge(u.ad, -4); u.security = nudge(u.security, -1); }
    if (s.kind.startsWith('booster') && s.personId) u.boosters[s.personId] = nudge(boosterRel(world, s.personId), -8);
    if (s.kind.startsWith('staff') && s.personId) u.staff[s.personId] = nudge(staffRel(world, s.personId), -6);
  }
}

// ---------------- donors who want things (10.16) ----------------

interface Demand { id: string; title: (n: string) => string; says: string; yes: string; maybe: string; no: string }
const DEMANDS: Demand[] = [
  { id: 'nephew', title: (n) => `${n} has a favor to ask`, says: '"My nephew plays a little ball. He is a walk-on type, great kid. I would love to see him in the uniform."', yes: 'Give the kid a spot on the roster.', maybe: 'Offer him a job as a team manager.', no: 'Tell the truth: he is not good enough.' },
  { id: 'rotation', title: (n) => `${n} has thoughts about your rotation`, says: '"I have watched this team for thirty years, and I am telling you, you are playing the wrong guys."', yes: 'Take notes and thank them for the help.', maybe: 'Invite them to watch practice and see for themselves.', no: 'Say you do not take lineup advice from anyone in a suite.' },
  { id: 'seat', title: (n) => `${n} wants closer seats`, says: '"All I am asking for is two seats behind the bench. And maybe a word in the locker room before the big ones."', yes: 'Make it happen, both of them.', maybe: 'The seats, yes. The locker room is for the team.', no: 'Send them to the ticket office like everyone else.' },
  { id: 'coach', title: (n) => `${n} knows a guy`, says: '"There is a young coach I have been helping out. Sharp as a tack. You should put him on your staff."', yes: 'Promise him the next opening.', maybe: 'Agree to meet him for coffee.', no: 'Say you hire your own staff.' },
  { id: 'schedule', title: (n) => `${n} wants a bigger name on the schedule`, says: '"I did not write that check to watch us play teams I have never heard of."', yes: 'Promise a marquee game soon.', maybe: 'Explain how scheduling works, over a long lunch.', no: 'Tell them wins matter more than names.' },
];

// ---------------- your past (3.02) ----------------

interface Story { after: string; title: string; who: string; place: string; says: string; options: { id: string; label: string; tone: string; reply: string; fx: (w: World, u: UserCareer, c: Coach, t: Team | null) => void }[] }
const skill = (c: Coach, k: keyof Coach['skills'], n: number) => { c.skills[k] = clamp(c.skills[k] + n, 1, 20); };
const trust = (t: Team | null, n: number) => { if (t?.program) t.program.trust = nudge(t.program.trust, n); };
const chem = (t: Team | null, n: number) => { if (t?.program) t.program.chemistry = nudge(t.program.chemistry, n); };
const mood = (t: Team | null, n: number) => { if (t) t.fanMood = clamp(t.fanMood + n, 5, 95); };

const STORIES: Record<BackgroundId, Story[]> = {
  'star-player': [
    { after: '09-20', title: 'An old teammate is on the phone', who: 'A teammate from your playing days', place: 'A call that starts with a nickname nobody uses anymore.', says: '"They are putting our team in a documentary. Cameras would follow you around for a week. It would be great for recruiting. It might also be a circus."', options: [
      { id: 'yes', label: 'Let the cameras in.', tone: 'Famous again', reply: 'It aired in prime time. Recruits quoted lines from it. Two of your players thought it was about you and not them.', fx: (_w, _u, c, t) => { c.reputation = nudge(c.reputation, 3); skill(c, 'media', 0.4); mood(t, 5); chem(t, -4); } },
      { id: 'no', label: 'Do the interview, but keep them out of practice.', tone: 'Careful', reply: 'You talked for two hours in an empty gym. It came out well, and the team never noticed.', fx: (_w, _u, c, t) => { c.reputation = nudge(c.reputation, 1); mood(t, 2); } }] },
    { after: '01-12', title: 'A columnist says you got the job on your name', who: 'A national columnist', place: 'The piece went up overnight. Everyone has read it, including your players.', says: '"He was a great player. That is the whole resume."', options: [
      { id: 'pin', label: 'Pin it to the locker room wall.', tone: 'Fuel', reply: 'Nobody said a word about it. Practice was the best of the year.', fx: (_w, _u, c, t) => { chem(t, 6); skill(c, 'motivation', 0.4); } },
      { id: 'call', label: 'Call the writer and offer an hour of film.', tone: 'Prove it', reply: 'You broke down eleven possessions. The follow-up column was a lot kinder.', fx: (_w, _u, c) => { skill(c, 'media', 0.5); c.reputation = nudge(c.reputation, 2); } }] }],
  'career-assistant': [
    { after: '10-05', title: 'Your old boss wants to come by', who: 'The coach you worked under for years', place: 'He is sitting in the back row of your gym before you get there.', says: '"You run a nice practice. You also run it exactly like I did. Is that on purpose?"', options: [
      { id: 'learn', label: 'Ask him what he would change.', tone: 'Humble', reply: 'He filled three pages. You kept two of them.', fx: (_w, _u, c) => { skill(c, 'inGame', 0.6); skill(c, 'adaptability', 0.3); } },
      { id: 'own', label: 'Tell him you are about to find out who you are.', tone: 'Your own coach', reply: 'He laughed and shook your hand. "Good answer," he said.', fx: (_w, u, c) => { skill(c, 'motivation', 0.5); u.extra.clutch = clamp(u.extra.clutch + 0.6, 1, 20); } }] },
    { after: '02-02', title: 'A coach you came up with needs help', who: 'A friend from your assistant days', place: 'A long voicemail, then another one.', says: '"They let our whole staff go. You know what I can do. Do you have anything?"', options: [
      { id: 'yes', label: 'Tell him you will make some calls.', tone: 'Good to people', reply: 'He landed somewhere within a month. The story got around the business.', fx: (_w, u, c) => { skill(c, 'networking', 0.7); u.loyalty = nudge(u.loyalty, 4); } },
      { id: 'no', label: 'Be honest: you are full.', tone: 'Direct', reply: 'He understood. He always did.', fx: (_w, u) => { u.staffChemistry = nudge(u.staffChemistry, 2); } }] }],
  'hs-legend': [
    { after: '09-25', title: 'Your old school wants to name the court after you', who: 'The principal at your old high school', place: 'The ceremony is on a Friday, the same night as a recruiting event.', says: '"The whole town will be there. Half of them played for you."', options: [
      { id: 'go', label: 'Go home for it.', tone: 'Your people', reply: 'Every high school coach in the state was in that gym. Your phone has not stopped.', fx: (w, u, c, t) => { if (t?.program) { const k = c.hometown.state; t.program.pipelines[k] = clamp((t.program.pipelines[k] ?? 0) + 14, 0, 100); } u.loyalty = nudge(u.loyalty, 2); void w; } },
      { id: 'work', label: 'Send a video and work the event.', tone: 'All business', reply: 'You saw four players you liked. A few old friends were hurt.', fx: (_w, _u, c) => { skill(c, 'recruiting', 0.5); } }] },
    { after: '12-10', title: 'A booster called you "the high school guy"', who: 'A rumor from the donor lounge', place: 'Your assistant heard it. He was not sure he should tell you.', says: '"This is not the state tournament," is how the sentence ended.', options: [
      { id: 'laugh', label: 'Open your next speech with it.', tone: 'Disarm them', reply: '"I am the high school guy," you began. By the end they were on their feet.', fx: (_w, u, c, t) => { for (const b of t?.boosterIds ?? []) u.boosters[b] = nudge(u.boosters[b] ?? 45, 5); skill(c, 'media', 0.4); } },
      { id: 'use', label: 'Say nothing and win on Saturday.', tone: 'Quiet', reply: 'Your players found out anyway. They took it personally.', fx: (_w, _u, c, t) => { chem(t, 4); skill(c, 'motivation', 0.3); } }] }],
  'nba-assistant': [
    { after: '09-30', title: 'Your old head coach offers his gym', who: 'The pro coach you worked for', place: 'A text at midnight, which is when he does all his talking.', says: '"Bring your guys out for two days. They can watch how pros work. Fair warning, it will scare a few of them."', options: [
      { id: 'go', label: 'Take the team.', tone: 'Show them the league', reply: 'Your best player did not say a word on the flight home. He was in the gym at six the next morning.', fx: (_w, _u, c, t) => { skill(c, 'development', 0.5); trust(t, 4); } },
      { id: 'stay', label: 'Borrow his playbook instead.', tone: 'Just the good parts', reply: 'He sent four out-of-bounds plays and a joke about your handwriting.', fx: (_w, u, c) => { skill(c, 'offense', 0.5); u.extra.clutch = clamp(u.extra.clutch + 0.5, 1, 20); } }] },
    { after: '11-25', title: 'High school coaches say they never hear from you', who: 'Your recruiting staff', place: 'A Monday meeting. Someone finally said it.', says: '"They think you look down on the college game. A couple of them said so."', options: [
      { id: 'road', label: 'Get in the car and visit ten gyms.', tone: 'Do the work', reply: 'By the sixth gym they were asking you to diagram plays on pizza boxes.', fx: (w, _u, c, t) => { skill(c, 'recruiting', 0.9); if (t?.program) { const k = w.schools[t.schoolId].state; t.program.pipelines[k] = clamp((t.program.pipelines[k] ?? 0) + 8, 0, 100); } } },
      { id: 'pitch', label: 'Sell the pros harder.', tone: 'Lean into it', reply: 'It works on some of them. The others already made up their minds.', fx: (_w, _u, c) => { skill(c, 'recruiting', 0.4); c.reputation = nudge(c.reputation, 1); } }] }],
  analytics: [
    { after: '10-08', title: 'A veteran player does not like the spreadsheets', who: 'Your most experienced player', place: 'He waited until everyone else had left the film room.', says: '"No disrespect, Coach. My whole life I have taken that shot. Now a computer says I cannot?"', options: [
      { id: 'show', label: 'Show him his own numbers, shot by shot.', tone: 'Teach it', reply: 'He argued with four of them and gave you the rest. It was a real conversation.', fx: (_w, _u, c, t) => { skill(c, 'motivation', 0.6); trust(t, 3); } },
      { id: 'bend', label: 'Tell him he has earned two of those a game.', tone: 'Give a little', reply: 'He grinned. "Two," he said. He takes three.', fx: (_w, _u, c, t) => { chem(t, 5); skill(c, 'adaptability', 0.3); } }] },
    { after: '01-20', title: 'A radio host calls you "the robot"', who: 'Drive-time radio', place: 'It has become a bit. There is a sound effect.', says: '"Does he high-five the calculator after a win?"', options: [
      { id: 'on', label: 'Go on the show with a calculator.', tone: 'Own the joke', reply: 'You high-fived it on the air. They like you now, or at least they stopped the sound effect.', fx: (_w, _u, c, t) => { skill(c, 'media', 0.8); mood(t, 4); } },
      { id: 'ignore', label: 'Let the results answer.', tone: 'Ice cold', reply: 'You never mentioned it. Your analysts made shirts.', fx: (_w, u) => { u.staffChemistry = nudge(u.staffChemistry, 6); } }] }],
};

// ---------------- building each conversation ----------------

const nice = (n: number) => `$${n.toLocaleString()}`;

export function buildScene(world: World, p: PendingScene): Scene {
  const u = userOf(world)!;
  const t = userTeam(world);
  const admin: AdminPerson | undefined = p.personId ? world.admins[p.personId] : undefined;
  const coach: Coach | undefined = p.personId ? world.coaches[p.personId] : undefined;
  const who = admin ? { name: name(admin), role: { AD: 'Athletic director', PRESIDENT: 'University president', BOOSTER: 'Booster' }[admin.role], face: admin.face } : coach ? { name: name(coach), role: ROLE_NAME[coach.role], face: coach.face } : null;
  const base = { pending: p, title: p.title, who };
  if (p.kind.startsWith('x-')) return { ...base, ...buildWorldScene(world, p) };
  switch (p.kind) {
    case 'goals': {
      const g = u.goal!;
      const side = goalSideText(g);
      return { ...base, place: 'Two chairs, a coffee, and a one-page agenda.', says: `"Here is where I am this year. ${g.text}${side ? ` And one more thing. ${side}` : ''}"`, options: [
        { id: 'more', label: 'We will do better than that.', tone: 'Raise the bar on yourself' }, { id: 'ok', label: 'That is fair. We will get it done.', tone: 'Agree' }, { id: 'less', label: 'With this roster, I need more time.', tone: 'Ask for patience' }, { id: 'money', label: 'Then help me. What can you do about the budget?', tone: 'Trade' }] };
    }
    case 'review': {
      const v = String(p.data?.verdict);
      const m = String(p.data?.mood);
      const s = u.seasons.at(-1);
      const says = v === 'beat' ? `"I have been doing this a long time, and that was fun. ${s ? `${s.w} wins. ` : ''}Tell me what you need to do it again."` : v === 'met' ? '"You did what we asked. The next step is harder. Where are you taking this?"' : m === 'angry' ? '"I am not going to pretend that was good enough. Make me believe next year is different."' : m === 'cold' ? '"We need to talk about the season. I have had some calls. More than some."' : '"Not the year either of us wanted. I am still with you. What happened?"';
      return { ...base, place: 'The season is over. The trophy case is right outside the door.', says, options: v === 'missed'
        ? [{ id: 'own', label: 'That is on me, and here is the plan.', tone: 'Take responsibility' }, { id: 'excuse', label: 'Injuries and bad breaks. It will turn.', tone: 'Explain' }, { id: 'fight', label: 'You want wins? Give me the budget the others have.', tone: 'Push back' }]
        : [{ id: 'credit', label: 'The players and the staff did it.', tone: 'Share the credit' }, { id: 'staff', label: 'Take care of my assistants.', tone: 'Ask for your staff' }, { id: 'deal', label: 'Let us talk about my contract.', tone: 'Strike while it is hot' }] };
    }
    case 'pressure': return { ...base, place: 'The blinds are closed. That is new.', says: '"I am going to say something nice about you in public this week. I need you to understand what that means."', options: [
      { id: 'own', label: 'I understand. Judge me at the end of the year.', tone: 'Steady' }, { id: 'change', label: 'I will shake things up this week.', tone: 'Promise change' }, { id: 'angry', label: 'If you want to fire me, fire me.', tone: 'Call the bluff' }] };
    case 'president': return { ...base, place: 'The big office, with the good chairs.', says: '"I enjoy the games. I also have a faculty senate. Tell me what this program does for the university when it loses."', options: [
      { id: 'grades', label: 'We graduate players, and I check on it myself.', tone: 'Academics' }, { id: 'brand', label: 'It is two hours of advertising, every game.', tone: 'The brand' }, { id: 'joke', label: 'We do not plan on losing.', tone: 'A joke' }] };
    case 'booster': {
      const d = DEMANDS.find((x) => x.id === p.data?.demand) ?? DEMANDS[0];
      return { ...base, place: `${last(admin)} picked the restaurant, and the bill has already been handled.`, says: d.says, options: [{ id: 'yes', label: d.yes, tone: 'Give in' }, { id: 'maybe', label: d.maybe, tone: 'Meet halfway' }, { id: 'no', label: d.no, tone: 'Hold the line' }] };
    }
    case 'staff-clash': {
      const b = world.coaches[String(p.data?.other)];
      return { ...base, place: 'The door was already closed when you got there.', says: `"I cannot work with ${b ? b.lastName : 'him'} anymore. He changes my scouting report and tells the players it was his idea."`, options: [
        { id: 'both', label: 'Bring them both in and settle it now.', tone: 'Referee' }, { id: 'side', label: `Back ${coach?.lastName ?? 'him'}.`, tone: 'Pick a side' }, { id: 'ignore', label: 'Tell him to work it out.', tone: 'Stay out of it' }] };
    }
    case 'staff-raise': {
      const pay = tidyPay((coach?.salary ?? 40_000) * 1.15);
      return { ...base, place: 'He asked for ten minutes and closed the door.', says: '"I give you everything I have. Lately I am not sure anyone sees it."', options: [
        { id: 'raise', label: `Give him a raise to ${nice(pay)}.`, tone: 'Money' }, { id: 'praise', label: 'Tell him exactly what he means to this program.', tone: 'Words' }, { id: 'no', label: 'Tell him everybody is tired.', tone: 'Brush it off' }] };
    }
    case 'poach': {
      const pay = Number(p.data?.pay ?? 0);
      const to = world.schools[String(p.data?.to)]?.short ?? 'Another school';
      return { ...base, place: 'He told you himself, which counts for something.', says: `"${to} offered me ${nice(pay)}. I have not said yes. I wanted you to hear it from me."`, options: [
        { id: 'match', label: `Match it: ${nice(pay)} a year.`, tone: t && pay - (coach?.salary ?? 0) > poolLeft(world, t) ? 'More than your pool has left' : 'Pay up' }, { id: 'ask', label: 'Ask him to stay and finish what you started.', tone: 'Loyalty' }, { id: 'go', label: 'Tell him to take it, and mean it.', tone: 'Let him go' }] };
    }
    case 'reporter': return { ...base, place: 'After practice, with a recorder already running.', says: '"Your name is all over the coaching boards tonight. Are you interested in other jobs?"', options: [
      { id: 'no', label: 'I am the coach here, and I plan to stay.', tone: 'Shut it down' }, { id: 'open', label: 'I never comment on other jobs.', tone: 'Leave the door open' }, { id: 'flirt', label: 'It is nice to be wanted.', tone: 'Let people wonder' }] };
    case 'age': return { ...base, place: `${last(admin)} brought two coffees, and ${last(admin)} does not drink coffee.`, says: '"You have given this sport your whole life. Nobody here is going to push you. I only want to know what you are thinking."', options: [
      { id: 'stay', label: 'I have more in the tank.', tone: 'Keep going' }, { id: 'last', label: 'One more run.', tone: 'A farewell year' }, { id: 'done', label: 'It is time. I am retiring.', tone: 'Ends your career' }] };
    default: {
      const s = STORIES[u.background][Number(p.data?.n ?? 0)];
      return { ...base, who: null, title: s.title, place: `${s.who}. ${s.place}`, says: s.says, options: s.options.map((o) => ({ id: o.id, label: o.label, tone: o.tone })) };
    }
  }
}

export function answerScene(world: World, p: PendingScene, id: string): string {
  const u = userOf(world)!;
  const t = userTeam(world);
  const c = userCoach(world)!;
  const day = dayKey(world.date);
  const rng = new Rng(`scene:${world.seed}:${p.id}:${id}`);
  u.scenes = u.scenes.filter((x) => x.id !== p.id);
  const ad = t ? world.admins[t.adId] : undefined;
  const who = p.personId ? world.coaches[p.personId] ?? world.admins[p.personId] : undefined;
  if (!t && p.kind !== 'story' && p.kind !== 'age') return 'That job is behind you now.';
  if (p.kind.startsWith('x-')) return answerWorldScene(world, p, id, rng);
  const adv = u.extra.adRelations;
  switch (p.kind) {
    case 'goals': {
      const g = u.goal!;
      if (id === 'more') { g.rung = Math.min(8, g.rung + 1); u.ad = nudge(u.ad, 6); return `${last(ad)} raised an eyebrow. "I am writing that down." The bar just moved up.`; }
      if (id === 'less') {
        if ((ad?.personality.patience ?? 10) + adv / 2 > 14 && g.rung > 0) { g.rung--; u.ad = nudge(u.ad, -2); return '"All right. But I need to see progress I can point to."'; }
        u.ad = nudge(u.ad, -6); return '"I did not hire you to ask for time." The number on the page did not change.';
      }
      if (id === 'money') {
        if (rng.chance(clamp(0.25 + (u.ad - 45) / 100 + adv / 60, 0.08, 0.8))) { const d = ensureDept(world, t!); const add = tidyPay(d.ops * 0.08); d.ops += add; return `${last(ad)} found ${nice(add)} somewhere. "Do not tell the soccer coach."`; }
        u.ad = nudge(u.ad, -2); return '"Win, and the money follows. That is how it works here."';
      }
      u.ad = nudge(u.ad, 3); return `You shook hands. ${last(ad)} seemed glad it was short.`;
    }
    case 'review': {
      if (id === 'own') { u.security = nudge(u.security, 5); u.ad = nudge(u.ad, 3); return 'You laid out four things you would change. Three of them got a nod.'; }
      if (id === 'excuse') { u.ad = nudge(u.ad, adv > 13 ? 0 : -5); return `${last(ad)} looked at the schedule on the wall for a while. "Everybody has injuries."`; }
      if (id === 'fight') {
        if (rng.chance(clamp((u.ad - 30) / 90, 0.05, 0.7))) { const d = ensureDept(world, t!); d.ops = tidyPay(d.ops * 1.1); u.security = nudge(u.security, -4); return '"You will get some of it. And then I do not want to have this talk again."'; }
        u.ad = nudge(u.ad, -7); u.security = nudge(u.security, -4); return '"The others have won something," came the answer.';
      }
      if (id === 'credit') { u.ad = nudge(u.ad, 3); u.staffChemistry = nudge(u.staffChemistry, 6); for (const x of t!.staffIds) u.staff[x] = nudge(staffRel(world, x), 2); return 'It got back to the staff room, as you knew it would.'; }
      if (id === 'staff') { const d = ensureDept(world, t!); const add = tidyPay(d.staffPool * 0.07); d.staffPool += add; for (const x of t!.staffIds) u.staff[x] = nudge(staffRel(world, x), 4); return `Another ${nice(add)} for the staff pool. Your assistants heard you asked for them first.`; }
      if (u.security > 62 && !u.jobs.some((j) => j.teamId === t!.id)) { offerExtension(world, rng, u.jobs.some((j) => j.stage === 'offer')); return '"I thought you might ask." There is a folder on the desk already.'; }
      return '"Not yet. Give me one more year like that."';
    }
    case 'pressure': {
      if (id === 'own') { u.ad = nudge(u.ad, 3); u.security = nudge(u.security, 2); return `"${ad?.personality.patience! > 10 ? 'I can do that.' : 'I will try.'}"`; }
      if (id === 'change') { u.security = nudge(u.security, 5); if (t!.program) t!.program.chemistry = nudge(t!.program.chemistry, -6); return 'You changed the starting five, the bus schedule and the seating chart. The players are walking on eggshells.'; }
      const bold = rng.chance(0.35 + adv / 60);
      u.security = nudge(u.security, bold ? 6 : -9); u.ad = nudge(u.ad, bold ? 2 : -12);
      return bold ? 'A long silence, and then a laugh. "All right. Go coach your team."' : '"Do not tempt me," came the answer, with no smile at all.';
    }
    case 'president': {
      const smart = world.admins[t!.presidentId]?.priority === 'academics';
      const good = id === 'grades' ? (smart ? 9 : 4) : id === 'brand' ? (smart ? 0 : 6) : c.skills.media > 12 ? 4 : -4;
      u.president = nudge(u.president, good);
      return good > 5 ? '"That is the best answer I have heard from a coach," the president said.' : good > 0 ? 'You got a handshake and a tour of the art collection.' : 'The joke did not land. You were back in the hall within five minutes.';
    }
    case 'booster': {
      const b = p.personId!;
      const demand = p.data?.demand;
      const rel = boosterRel(world, b);
      if (id === 'no') { const respect = (world.admins[b]?.personality.ego ?? 10) < 9; u.boosters[b] = nudge(rel, respect ? 2 : -14); return respect ? `"Fair enough," ${last(who)} said. "I like a coach with a spine."` : `${last(who)} folded the napkin very slowly.`; }
      if (id === 'maybe') { u.boosters[b] = nudge(rel, 2 + (c.skills.networking - 10) * 0.5); return `It was not a yes, and somehow ${last(who)} left happy.`; }
      u.boosters[b] = nudge(rel, 13);
      if (demand === 'nephew') {
        if (t!.playerIds.length >= t!.rosterLimit) return 'The roster is full. You promised him the first open spot, and that was enough for tonight.';
        ensurePlayerIdCounter(world);
        const s = world.schools[t!.schoolId];
        const hs = Object.values(world.highSchools).find((h) => h.state === s.state) ?? Object.values(world.highSchools)[0];
        const kid = generatePlayer(rng, { quality: strengthToQuality(t!.prestige, t!.level) - 15, growthRoom: 5, classYear: 'FR', gradYear: world.season, age: 18, hometown: { city: s.city, state: s.state, country: 'USA' }, highSchoolId: hs.id, status: 'college', teamId: t!.id });
        kid.walkOn = true; kid.scholarship = false; kid.stars = 0; kid.lastName = world.admins[b]?.lastName ?? kid.lastName; kid.jersey = freeJersey(world, t!, rng);
        world.players[kid.id] = kid; t!.playerIds.push(kid.id);
        if (t!.program) { t!.program.rel[kid.id] = 70; t!.program.chemistry = nudge(t!.program.chemistry, -4); }
        return `${name(kid)} is on the roster. He tries hard. The other players know why he is there.`;
      }
      if (demand === 'rotation') { u.security = nudge(u.security, 1); if (t!.program) t!.program.trust = nudge(t!.program.trust, -2); return `${last(who)} told the whole suite that you listened. By morning the players had heard that too.`; }
      if (demand === 'coach') { u.staffChemistry = nudge(u.staffChemistry, -6); return 'Your assistants found out by lunchtime. They have questions.'; }
      if (demand === 'seat') { if (t!.program) t!.program.chemistry = nudge(t!.program.chemistry, -3); return `${last(who)} gave a speech before the next game. It went on for nine minutes.`; }
      t!.fanMood = clamp(t!.fanMood + 1, 5, 95);
      return `${last(who)} is already telling people who is coming. You had better make a call.`;
    }
    case 'staff-clash': {
      const a = p.personId!; const b = String(p.data?.other);
      if (id === 'both') { const ok = rng.chance(clamp(0.3 + c.skills.motivation / 32, 0.2, 0.9)); u.staffChemistry = nudge(u.staffChemistry, ok ? 9 : -4); for (const x of [a, b]) u.staff[x] = nudge(staffRel(world, x), ok ? 3 : -3); return ok ? 'It took an hour and one long walk around the arena. They are fine.' : 'They agreed to be professional, in the tone people use when they are not going to be.'; }
      if (id === 'side') { u.staff[a] = nudge(staffRel(world, a), 9); u.staff[b] = nudge(staffRel(world, b), -13); return 'One of them is very happy with you.'; }
      u.staffChemistry = nudge(u.staffChemistry, -8); return 'They have not worked it out.';
    }
    case 'staff-raise': {
      const x = p.personId!;
      if (id === 'raise') { const pay = tidyPay((who as Coach).salary * 1.15); if (pay - (who as Coach).salary > poolLeft(world, t!)) { u.staff[x] = nudge(staffRel(world, x), -3); return 'You said yes, and then the business office said no. That was worse than saying nothing.'; } (who as Coach).salary = pay; u.staff[x] = nudge(staffRel(world, x), 16); return 'He called home from the parking lot. You could see it from your window.'; }
      if (id === 'praise') { const g = 4 + c.skills.motivation * 0.5; u.staff[x] = nudge(staffRel(world, x), g); return g > 9 ? 'He had to look at the floor for a second.' : '"I appreciate that," he said, and mostly meant it.'; }
      u.staff[x] = nudge(staffRel(world, x), -10); return 'He nodded and left the door open on his way out.';
    }
    case 'poach': {
      const s = who as Coach | undefined;
      if (!s || s.teamId !== t!.id) return 'He is already gone.';
      const pay = Number(p.data?.pay ?? 0);
      const to = String(p.data?.to);
      const place = world.schools[to]?.short ?? 'the other school';
      if (id === 'match') {
        if (pay - s.salary > poolLeft(world, t!)) { loseStaff(world, s.id, to, pay); return `The pool could not cover it. He is going to ${place}.`; }
        s.salary = pay; s.contractYears = Math.max(2, s.contractYears); u.staff[s.id] = nudge(staffRel(world, s.id), 9);
        return 'He tore up the other offer in front of you. It was a photocopy, but still.';
      }
      if (id === 'ask' && rng.chance(clamp((staffRel(world, s.id) - 40) / 55 + (coachTrait(s, 'loyalty') - 10) * 0.05 - (coachTrait(s, 'ambition') - 10) * 0.03, 0.04, 0.92))) { u.staff[s.id] = nudge(staffRel(world, s.id), 3); return '"I am not done here either," he said.'; }
      loseStaff(world, s.id, to, pay);
      u.staff[s.id] = nudge(staffRel(world, s.id), id === 'go' ? 8 : 0);
      notify(world.seasonState!, world.date, { kind: 'staff', teamId: t!.id, title: `${name(s)} leaves for ${place}`, body: 'You have a spot to fill on the bench.' });
      return id === 'go' ? 'He hugged you, which neither of you planned on. People remember who let them grow.' : `He thought about it for a day. He is going to ${place}.`;
    }
    case 'reporter': {
      if (id === 'no') { u.loyalty = nudge(u.loyalty, 3); u.ad = nudge(u.ad, 3); t!.fanMood = clamp(t!.fanMood + 2, 5, 95); u.called.pledged = day; return 'It was on every phone in town within the hour. Hold on to that quote, because everyone else will.'; }
      if (id === 'open') return 'The headline was exactly what you thought it would be.';
      u.ad = nudge(u.ad, -3); c.reputation = nudge(c.reputation, 1); t!.fanMood = clamp(t!.fanMood - 2, 5, 95); return 'It made you sound important. It also made your recruits nervous.';
    }
    case 'age': {
      if (id === 'done') { retire(world, 'retired'); return 'You said it out loud, and it was easier than you thought. Your career page has the full story.'; }
      if (id === 'last') { if (t) t.fanMood = clamp(t.fanMood + 6, 5, 95); u.security = nudge(u.security, 8); u.called.farewell = day; return 'Every building on the schedule is planning a rocking chair.'; }
      return '"Then let us get to work."';
    }
    default: {
      const o = STORIES[u.background][Number(p.data?.n ?? 0)]?.options.find((x) => x.id === id);
      if (!o) return '';
      o.fx(world, u, c, t);
      return o.reply;
    }
  }
}

// ---------------- when people come looking for you ----------------

export function sceneDay(world: World, day: string): void {
  const u = userOf(world);
  const t = userTeam(world);
  const c = userCoach(world);
  if (!u || !c) return;
  staleScenes(world, day);
  if (!t) return;
  const rng = new Rng(`scenes:${world.seed}:${day}`);
  const y = world.season;
  // Your past turns up in your first two seasons.
  STORIES[u.background].forEach((s, n) => {
    const when = `${s.after < '07-01' ? y + 1 : y}-${s.after}`;
    if (y - u.started === n && day === when) pushScene(world, { kind: 'story', title: s.title, data: { n } });
  });
  const cal = seasonCalendar(y);
  const monday = weekday(day) === 1;
  if (monday && day > `${y}-09-01` && day < cal.title && !u.scenes.some((s) => s.kind === 'booster') && t.boosterIds.length) {
    const b = world.admins[rng.pick(t.boosterIds)];
    if (b && rng.chance(0.03 + b.personality.meddling * 0.0045)) {
      const d = rng.pick(DEMANDS);
      pushScene(world, { kind: 'booster', personId: b.id, title: d.title(name(b)), data: { demand: d.id } });
    }
  }
  if (day === `${y}-10-22` && rng.chance(0.45)) pushScene(world, { kind: 'president', personId: t.presidentId, title: 'The president invited you over' });
  // Winning makes you a rumor.
  const r = recordNow(world, t.id);
  if (monday && day > `${y + 1}-02-01` && day < cal.title && !u.called[`rumor:${y}`] && r.w / Math.max(1, r.w + r.l) > 0.68 && rng.chance(0.3)) { u.called[`rumor:${y}`] = day; pushScene(world, { kind: 'reporter', title: 'Your name keeps coming up for other jobs' }); }
  if (day === addDays(cal.title, 12) && ageOf(world, c) >= 68) pushScene(world, { kind: 'age', personId: t.adId, title: `${last(world.admins[t.adId])} asked about your plans` });
}
