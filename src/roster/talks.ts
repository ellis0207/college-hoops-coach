import type { Motivations, Player, ProgramState, PromiseKind, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { ensureStrategy } from '../coach/strategy';
import { addDays, dayKey, seasonCalendar } from '../season/calendar';
import { projection, draftBoard } from './draft';
import { PROMISE_TEXT, TROUBLES, addPromise, gpaOf } from './locker';
import { agentOf, agentWords, askingPrice } from './market';
import { moraleOf } from './morale';
import { resolveDispute, wantsLine } from './portal';
import { ensureProgram, ensureSuitor, spend } from './program';
import { influencerOf, nm, openMarket, rumor, schoolStrengths } from './recruiting';
import { canMessage, eligibilityDone, ruleSetFor } from './rules';

/**
 * Conversations (7.12, 9.14, 9.16, 15.08). A talk is plain data: a scene, what he says, and what you can say
 * back. The words depend on who he is and what is going on, and lines you heard lately are skipped.
 */

export interface TalkOption { id: string; label: string; tone?: string }
export interface Talk {
  topic: string;
  playerId: string;
  pendingId?: number;
  data?: Record<string, string | number>;
  title: string;
  scene: string;
  says: string;
  options: TalkOption[];
}

type Voice = 'blunt' | 'quiet' | 'mature' | 'easy';
export function voiceOf(p: Player): Voice {
  if (p.personality.ego >= 14 || p.personality.temperament <= 6) return 'blunt';
  if (p.personality.leadership <= 7 || p.traits.includes('quiet')) return 'quiet';
  return p.personality.maturity >= 13 ? 'mature' : 'easy';
}

/** Pick the line heard longest ago (or never). */
function fresh(pr: ProgramState, key: string, lines: string[]): string {
  let best = 0;
  let when = Infinity;
  lines.forEach((_, i) => { const s = pr.seen[`${key}:${i}`] ?? 0; if (s < when) { when = s; best = i; } });
  pr.seen.n = (pr.seen.n ?? 0) + 1;
  pr.seen[`${key}:${best}`] = pr.seen.n;
  return lines[best];
}

const SCENES = [
  'He knocks on the open door and waits.', 'He is sitting outside your office when you get in.', 'He catches you in the hallway after film.', 'He stays behind while the others head to the showers.',
  'You find him alone in the gym, still in his practice gear.', 'He texts first: "You got a minute, Coach?"', 'He drops into the chair across from you and looks at the floor.', 'You are both early for the bus.',
  'He closes the door behind him.', 'You run into him outside the training room, ice on both knees.',
];
const YOUR_SCENES = [
  'You call him in before practice.', 'You pull up a chair next to his locker.', 'You walk with him from class to the arena.', 'You ask him to stay a minute after shootaround.', 'You send a manager to find him.',
  'You take him to lunch at the diner off campus.', 'You sit down beside him on the baseline while he stretches.',
];

const SAYS: Record<string, Record<Voice, string[]>> = {
  minutes: {
    blunt: ['"I should be playing more. You know it, I know it, everybody in that gym knows it."', '"Who do I have to beat out? Just tell me, because I am beating him every day in practice."', '"I did not come here to clap."'],
    quiet: ['"I just... wanted to ask what I need to do to get out there more."', '"My mom asked why I am not playing. I did not know what to tell her."', '"I am trying, Coach. I do not know if you see it."'],
    mature: ['"I am not here to complain. I want to understand where I stand and what would change it."', '"I trust you, but I need to hear the plan for me."', '"If it is my defense, tell me. I can take it."'],
    easy: ['"So, Coach, the bench and I are getting pretty close."', '"Any chance I see more run? I feel ready."', '"I feel like I could help us if I got a longer look."'],
  },
  pay: {
    blunt: ['"I know what guys like me are getting. I talk to people."', '"My numbers are better than his. My check is not."', '"I love it here, but love does not pay my family\'s rent."'],
    quiet: ['"My family has been asking about the money. I told them I would bring it up."', '"I feel bad even saying this, but I think I am behind other guys."', '"Somebody showed me a list. I did not know it was that different."'],
    mature: ['"This is business, so I will be straight with you. I would like to talk about next year\'s number."', '"I am not going anywhere mid-season. I do want us to get ahead of this."', '"I would rather hear it from you than from other people."'],
    easy: ['"So... the whole money thing. Can we talk about it?"', '"My cousin thinks he is my agent now. He says I should ask for more."', '"I am not great at this conversation, but here goes."'],
  },
  losing: {
    blunt: ['"I am sick of losing. Are you not sick of it?"', '"We are better than this, and half the room has quit."', '"I did not lose this many games in my life."'],
    quiet: ['"It is hard to come in every day right now."', '"Nobody is talking after games anymore."', '"I keep going over every game. I cannot sleep."'],
    mature: ['"The guys need to hear something from you. They are drifting."', '"I will say what I can in the room, but it has to come from both of us."', '"I still believe in this. Not everyone does."'],
    easy: ['"Feels like we forgot how to have fun out there."', '"We need one win. Just one. Then it turns."', '"Can we burn the film from the last one?"'],
  },
  unhappy: {
    blunt: ['"Honestly? I do not feel like you have my back."', '"This is not what you sold me."', '"I am just being real with you. I am not happy here."'],
    quiet: ['"I do not know. It just has not felt right."', '"I have been thinking about whether this is the place for me."', '"I am fine." He is not fine.'],
    mature: ['"I want to be honest before this turns into something bigger."', '"I need more from this staff than I have been getting."', '"I have thought about this for a while. I am struggling here."'],
    easy: ['"I have not been myself lately, Coach."', '"It is a lot of little things, you know?"', '"I am having a rough stretch."'],
  },
  role: {
    blunt: ['"What am I out there? A scorer? A stopper? Because it changes every night."', '"Run something for me. Once."', '"Give me the ball at the end of a game. I want it."'],
    quiet: ['"When I come in, what do you want from me first?"', '"I am not sure what my job is on this team."', '"Is it okay to shoot when I am open? I never know."'],
    mature: ['"I will do whatever role we need. I want to know which one it is."', '"I think I can lead the second group if you let me."', '"Where do you see me by March?"'],
    easy: ['"So what is my thing on this team? Everybody has a thing."', '"I can be the energy guy. I would be a great energy guy."', '"I have an idea for the lineup. It has me in it."'],
  },
  homesick: {
    blunt: ['"I hate it here in the winter. There, I said it."', '"I have not been home in months."', '"Everybody has family at the games but me."'],
    quiet: ['"I miss my little sister. She just turned eight."', '"I have not told anyone, but I have been pretty down."', '"I call home every night. It makes it worse."'],
    mature: ['"My dad lost his job. I am trying to keep my head here, but it is hard."', '"I am all right. I could use a couple of days at home when the schedule allows."', '"Being the oldest is a lot from a thousand miles away."'],
    easy: ['"Dining hall food is not my grandma\'s cooking, Coach."', '"Everybody back home is having a great time without me."', '"I think I am just homesick. Is that dumb?"'],
  },
  'extra-work': {
    blunt: ['"Get me a key to the gym. I am tired of waiting on managers."', '"I want the toughest assistant working me out. Not the nice one."', '"I missed two at the line and it cost us. That will not happen again."'],
    quiet: ['"Is it okay if I come in at six? Before everybody?"', '"Could somebody rebound for me after practice?"', '"I made a list of things I am bad at. It is long."'],
    mature: ['"I want to build a plan for the rest of the year, not just wing it."', '"I have been watching film of pros at my position. Can we go through it?"', '"What is the one thing that changes my game?"'],
    easy: ['"I am thinking of becoming good at free throws. Thoughts?"', '"Want to bet me on fifty threes?"', '"I need somebody to push me. You are pretty loud. You will do."'],
  },
  teammate: {
    blunt: ['"Somebody needs to talk to him before I do."', '"He does not pass. You have the film. Watch it."', '"I am not covering for him anymore."'],
    quiet: ['"There is some stuff going on in the room. I do not want to say who."', '"Two of the guys are not speaking."', '"Everybody eats at different tables now."'],
    mature: ['"There is a problem between a couple of guys, and I think I can fix it if you give me a day."', '"The younger guys feel left out. I should have caught it sooner."', '"We need a players-only meeting. I wanted you to know first."'],
    easy: ['"My roommate and I are in a cold war over the thermostat, and now it is about the team."', '"Practice is getting weird, Coach."', '"Somebody took somebody\'s shoes and it is a whole thing."'],
  },
  nba: {
    blunt: ['"I am going to the league. The question is when."', '"Scouts were here for me last week. You saw them."', '"Tell me why I should come back."'],
    quiet: ['"People keep telling me I should go. What do you think?"', '"I do not want to let anyone down."', '"I never thought this would be a real question."'],
    mature: ['"I want your honest read, not the one that helps you."', '"I would like to test it and hear what the teams say."', '"My family wants to sit down with you about the draft."'],
    easy: ['"So... the NBA. That is a thing that might happen?"', '"I saw my name on a mock draft and dropped my phone in the sink."', '"Do I need a suit?"'],
  },
  promise: {
    blunt: ['"You gave me your word."', '"I remember exactly what you said in my living room."', '"Was that just recruiting talk?"'],
    quiet: ['"I thought... when I signed, you said something different."', '"My parents remember what you told us."', '"I do not want to make it a big deal, but you did say it."'],
    mature: ['"You made me a promise, and I would like to know if it still stands."', '"I am giving you a chance to make this right."', '"I kept my end."'],
    easy: ['"Remember that thing you promised? Because I do."', '"I had it written on a sticky note, Coach."', '"Quick reminder about our deal."'],
  },
  academic: {
    blunt: ['"That professor has it out for me."', '"I did not come here to write essays."', '"It is one class."'],
    quiet: ['"I let everybody down."', '"I did not tell you because I thought I could fix it."', '"I am embarrassed, Coach."'],
    mature: ['"That is on me. I have already met with my advisor."', '"I took too many hours during the season. I will not do that again."', '"I have a plan to get back."'],
    easy: ['"In my defense, organic chemistry is not a real thing."', '"I thought the final was Thursday. It was not Thursday."', '"Statistics got me. The irony."'],
  },
  family: {
    blunt: ['"I am going either way. I wanted to tell you to your face."', '"This is bigger than basketball."', '"I need to go home."'],
    quiet: ['"My mom called. It is not good."', '"I do not know how long I will be gone."', '"I am sorry to ask right now."'],
    mature: ['"I need a few days. I will stay on top of film."', '"She raised me. I have to be there."', '"I know the timing is bad."'],
    easy: ['"I have been trying to hold it together all day."', '"I would not ask if it was not serious."', '"Can I go see my grandma?"'],
  },
  trouble: {
    blunt: ['"It is not as bad as people are making it."', '"So everybody is against me now?"', '"I said what I said."'],
    quiet: ['He does not say anything for a while. "I messed up."', '"I am sorry."', '"I do not have an excuse."'],
    mature: ['"I will take whatever you decide."', '"I hurt the team. I know that."', '"I already apologized to the guys."'],
    easy: ['"Okay, so, there is a story here."', '"In hindsight, Coach, not my best night."', '"How mad are you? Scale of one to running stairs?"'],
  },
  checkin: {
    blunt: ['"I am good. We good?"', '"Just let me hoop."', '"What did I do?"'],
    quiet: ['"I am all right, Coach." He seems glad you asked.', '"It has been okay. A lot, but okay."', '"Thanks for checking. Nobody really does."'],
    mature: ['"Things are good. The young guys are coming along."', '"Classes are steady, body feels fine. I want to win more."', '"I appreciate you asking. How are you doing?"'],
    easy: ['"Living the dream, Coach."', '"I am great. My jumper is great. The cafeteria is not great."', '"Better now that you are buying."'],
  },
  future: {
    blunt: ['"People are calling. I am not going to lie to you about it."', '"Show me you want me."', '"What does next year look like for me? Really."'],
    quiet: ['"I want to stay. I think. I just have some questions."', '"I have not decided anything."', '"My phone has been blowing up. I keep it off."'],
    mature: ['"Let us talk about next year like adults."', '"I owe it to my family to listen. I also owe it to you to tell you that."', '"I would like to finish what we started, if it makes sense."'],
    easy: ['"I am not trying to pack up my apartment, Coach. Give me a reason."', '"Everybody wants to know what I am doing. I want to know what I am doing."', '"Is this the talk? This is the talk."'],
  },
  fifth: {
    blunt: ['"I have got one more year if I want it. Do you want it?"', '"I am not coming back to sit."', '"Four years is a lot of suicides, Coach."'],
    quiet: ['"I was not sure you would ask."', '"I could come back. If there is a place for me."', '"I have a job lined up. I am not sure I want it yet."'],
    mature: ['"I have my degree. If I come back, it is to win."', '"I would start a master\'s program. What do you need from me?"', '"I have thought hard about one more run."'],
    easy: ['"One more year of dining hall? You drive a hard bargain."', '"I bought a graduation gown already. I can return it."', '"I am basically an uncle to these freshmen."'],
  },
  buyout: {
    blunt: ['"I am leaving. Talk to my agent."', '"You are really going to come after a college kid?"', '"It is business. You taught me that."'],
    quiet: ['"I hope this does not get ugly."', '"I did not really read that part."', '"I am sorry about how this went."'],
    mature: ['"I signed it, so I will deal with it. I hope we can be fair to each other."', '"Can we settle this between us?"', '"I still respect you. I need a fresh start."'],
    easy: ['"So about that paper I signed..."', '"No hard feelings? Some hard feelings?"', '"I was kind of hoping you forgot."'],
  },
};

const FOLLOW: Partial<Record<string, string[]>> = {
  minutes: ['He has the box scores on his phone.', 'He waits for a real answer.', 'You can tell he rehearsed this.'],
  trouble: ['Your next move will be watched by the whole room.', 'The other players are waiting to see what you do.'],
  promise: ['He is right. You did say it.', 'He looks you in the eye the whole time.'],
};

const OPTIONS: Record<string, TalkOption[]> = {
  minutes: [
    { id: 'plan', label: '"Here is what I need to see, and here is when."', tone: 'Honest' },
    { id: 'promise-minutes', label: '"You will get twenty minutes a night. You have my word."', tone: 'Promise' },
    { id: 'promise-start', label: '"You are starting from here on out."', tone: 'Promise' },
    { id: 'earn', label: '"Minutes are earned at practice. Go earn them."', tone: 'Tough' },
    { id: 'patience', label: '"Your time is coming. Stay ready."', tone: 'Soft' },
  ],
  pay: [
    { id: 'promise-raise', label: '"You will get a raise after the season. That is a promise."', tone: 'Promise' },
    { id: 'honest-money', label: '"Here is what we have, and here is where it goes."', tone: 'Honest' },
    { id: 'team-first', label: '"Win games, and the money follows."', tone: 'Tough' },
    { id: 'dodge', label: '"Let me talk to some people and get back to you."', tone: 'Soft' },
  ],
  losing: [
    { id: 'own-it', label: '"That is on me. We are going to change some things."', tone: 'Honest' },
    { id: 'enlist', label: '"I need your voice in that room. Help me."', tone: 'Trust' },
    { id: 'mirror', label: '"Start with what you gave us the last three games."', tone: 'Tough' },
    { id: 'patience', label: '"One win changes everything. Hang in there."', tone: 'Soft' },
  ],
  unhappy: [
    { id: 'listen', label: 'Put the phone away and listen.', tone: 'Patient' },
    { id: 'plan', label: '"Tell me the one thing that would change it, and we will build a plan."', tone: 'Honest' },
    { id: 'earn', label: '"Nobody said this would be easy."', tone: 'Tough' },
    { id: 'door', label: '"If you do not want to be here, I will not beg."', tone: 'Cold' },
  ],
  role: [
    { id: 'define', label: '"Here is your job, exactly."', tone: 'Honest' },
    { id: 'freedom', label: '"Play your game. I trust you."', tone: 'Trust' },
    { id: 'earn', label: '"Guard somebody and we will talk about your role."', tone: 'Tough' },
  ],
  homesick: [
    { id: 'home-days', label: '"Take two days and go home. Basketball will be here."', tone: 'Kind' },
    { id: 'listen', label: 'Tell him about your own first year away.', tone: 'Patient' },
    { id: 'push', label: '"Everybody goes through it. Get in the gym."', tone: 'Tough' },
  ],
  'extra-work': [
    { id: 'join', label: '"Six a.m. I will rebound for you myself."', tone: 'All in' },
    { id: 'assign', label: '"I will put my best assistant on it."', tone: 'Helpful' },
    { id: 'rest', label: '"Your body needs rest more than it needs another hundred shots."', tone: 'Careful' },
  ],
  teammate: [
    { id: 'mediate', label: '"Get everyone in here. We settle it today."', tone: 'Direct' },
    { id: 'players', label: '"Handle it in the room. I trust you."', tone: 'Trust' },
    { id: 'ignore', label: '"Stay out of it and play."', tone: 'Cold' },
  ],
  nba: [
    { id: 'go', label: '"You are ready. Go, with my blessing."', tone: 'Supportive' },
    { id: 'test', label: '"Test the waters. Get real feedback, then decide."', tone: 'Honest' },
    { id: 'stay', label: '"One more year makes you a lot more money."', tone: 'Selling' },
    { id: 'promise-nba', label: '"If they tell you first round, I will drive you to the airport."', tone: 'Promise' },
  ],
  promise: [
    { id: 'keep', label: '"I have not forgotten. I will make it right."', tone: 'Recommit' },
    { id: 'explain', label: '"Things changed. I should have come to you first."', tone: 'Honest' },
    { id: 'deny', label: '"I never put it that way."', tone: 'Cold' },
  ],
  academic: [
    { id: 'support', label: '"We are getting you a tutor, and I am checking in every week."', tone: 'Supportive' },
    { id: 'hard', label: '"You embarrassed yourself. Study hall, every night."', tone: 'Tough' },
    { id: 'shrug', label: '"Just get it done."', tone: 'Cold' },
  ],
  family: [
    { id: 'go-home', label: '"Go. Take as long as you need."', tone: 'Kind' },
    { id: 'short', label: '"Go, but I need you back for the next game."', tone: 'Firm' },
    { id: 'no', label: '"We need you here right now."', tone: 'Cold' },
  ],
  trouble: [
    { id: 'pass', label: 'Let it go with a warning.' },
    { id: 'run', label: 'Extra conditioning at 5 a.m.' },
    { id: 'bench', label: 'Take away his starting spot for now.' },
    { id: 'sit1', label: 'Suspend him for a game.' },
    { id: 'sit4', label: 'Suspend him for four games.' },
    { id: 'dismiss', label: 'Dismiss him from the team.' },
  ],
  checkin: [
    { id: 'praise', label: '"I like what I am seeing from you."', tone: 'Praise' },
    { id: 'critique', label: '"You have more in you than you are giving me."', tone: 'Push' },
    { id: 'define', label: '"Let me tell you how I see your role."', tone: 'Honest' },
    { id: 'personal', label: 'Skip basketball. Ask about his family.', tone: 'Personal' },
  ],
  future: [
    { id: 'vision', label: '"Here is what next year looks like with you in it."', tone: 'Honest' },
    { id: 'promise-start', label: '"You are my starter next year. Count on it."', tone: 'Promise' },
    { id: 'promise-stay', label: '"I will not bring anyone in over you."', tone: 'Promise' },
    { id: 'door', label: '"If you want to look around, I will not stop you."', tone: 'Cold' },
  ],
  fifth: [
    { id: 'come-back', label: '"I want you back. This team needs you."', tone: 'Selling' },
    { id: 'promise-start', label: '"Come back, and you start."', tone: 'Promise' },
    { id: 'thanks', label: '"You gave us everything. It is time to go live your life."', tone: 'Goodbye' },
  ],
  buyout: [
    { id: 'waive', label: 'Let him go and waive the buyout.' },
    { id: 'settle', label: 'Settle for part of it.' },
    { id: 'sue', label: 'Take it to court.' },
  ],
};

const TITLES: Record<string, string> = {
  minutes: 'Playing time', pay: 'Money', losing: 'The losing', unhappy: 'Something is wrong', role: 'His role', homesick: 'Far from home', 'extra-work': 'Extra work', teammate: 'Trouble in the room',
  nba: 'The NBA', promise: 'Your promise', academic: 'Grades', family: 'A family emergency', trouble: 'Discipline', checkin: 'Checking in', future: 'Next season', fifth: 'One more year', buyout: 'The buyout', pitch: 'Recruiting call',
};

/** Open a conversation. Changes the program a little (which lines were used), so call it inside a mutation. */
export function startTalk(world: World, teamId: string, playerId: string, topic: string, pendingId?: number, data?: Record<string, string | number>): Talk {
  const pr = ensureProgram(world, teamId);
  const p = world.players[playerId];
  if (topic === 'pitch') return pitchTalk(world, teamId, p);
  const v = voiceOf(p);
  const mine = topic === 'checkin' || topic === 'future' || topic === 'fifth';
  let scene = fresh(pr, mine ? 'scene-you' : 'scene', mine ? YOUR_SCENES : SCENES);
  if (topic === 'trouble') {
    const ev = TROUBLES.find((x) => x.id === data?.event);
    if (ev) scene = ev.body(nm(p));
  }
  if (topic === 'buyout') scene = `${nm(p)} has left for the portal with time on his deal. The contract says he owes $${Number(data?.buyout ?? 0).toLocaleString()}.`;
  let says = fresh(pr, `${topic}:${v}`, SAYS[topic]?.[v] ?? SAYS.checkin[v]);
  const f = FOLLOW[topic];
  if (f) says += ` ${fresh(pr, `f:${topic}`, f)}`;
  if (topic === 'promise' && data?.kind) says += ` You told him: "${PROMISE_TEXT[data.kind as PromiseKind].toLowerCase()}."`;
  if (topic === 'nba') says += ` ${projection(world, p)}`;
  if (topic === 'future') says += ` ${wantsLine(world, p, world.teams[teamId])}`;
  if (topic === 'academic') says += ` His GPA is ${gpaOf(p).toFixed(2)}.`;
  const options = OPTIONS[topic].filter((o) => !(o.id === 'promise-raise' && askingPrice(world, p, world.teams[teamId]) < 1500));
  return { topic, playerId, pendingId, data, title: `${TITLES[topic]}: ${nm(p)}`, scene, says, options };
}

/** What you want to raise with him right now. */
export function topicsFor(world: World, t: Team, p: Player): { topic: string; label: string }[] {
  const cal = seasonCalendar(world.season);
  const day = dayKey(world.date);
  const out = [{ topic: 'checkin', label: 'Check in' }];
  if (!eligibilityDone(p, t.level) && day > addDays(cal.regularEnd, -30)) out.push(t.level === 'D1' && p.classYear === 'SR' ? { topic: 'fifth', label: 'Ask about one more year' } : { topic: 'future', label: 'Talk about next season' });
  if (draftBoard(world).slice(0, 100).some((x) => x.p.id === p.id)) out.push({ topic: 'nba', label: 'Talk about the NBA' });
  return out;
}

const RIGHT = ['He nods. That seems to be what he needed.', 'He sits up a little straighter.', 'He shakes your hand on the way out.', '"Appreciate you, Coach."', 'You hear him laughing in the hallway a minute later.', '"That is all I wanted to hear."'];
const OKAY = ['He thinks about it. "Okay."', 'He shrugs, but he heard you.', '"We will see," he says, not unkindly.', 'He leaves without saying much more.', '"All right, Coach."'];
const WRONG = ['His jaw tightens. "Got it."', 'He is up and out of the chair before you finish.', '"Whatever you say, Coach."', 'He laughs, but there is nothing funny about it.', 'The door closes a little harder than it needs to.', 'He stares at you for a second, then leaves.'];

/** Say something. Returns how it went, in words. */
export function answerTalk(world: World, teamId: string, talk: Talk, optionId: string): string {
  const t = world.teams[teamId];
  const pr = ensureProgram(world, teamId);
  const p = world.players[talk.playerId];
  if (talk.pendingId !== undefined) pr.pending = pr.pending.filter((x) => x.id !== talk.pendingId);
  if (talk.topic === 'pitch') return answerPitch(world, t, p, optionId);
  if (talk.topic === 'buyout') return resolveDispute(world, t, p, Number(talk.data?.buyout ?? 0), optionId as 'waive' | 'settle' | 'sue');
  const day = dayKey(world.date);
  const me = world.career?.user;
  if (me) me.worked.talks = (me.worked.talks ?? 0) + 1;
  const recent = (pr.talks[`talk:${p.id}`] ?? '') > addDays(day, -5);
  pr.talks[`talk:${p.id}`] = day;
  pr.talks[p.id] = day;
  const rng = new Rng(`talk:${world.seed}:${p.id}:${day}:${talk.topic}:${optionId}`);
  const pe = p.personality;
  const hc = world.coaches[t.headCoachId]?.skills.motivation ?? 10;
  const skill = (hc - 10) * 0.25;
  let mood = 0;
  let extra = '';
  const line = world.seasonState!.playerStats[p.id];
  const mpg = line?.[0] ? line[2] / 60 / line[0] : 0;
  const promise = (k: PromiseKind) => { addPromise(world, pr, p, k); extra = `You made a promise: ${PROMISE_TEXT[k].toLowerCase()}.`; };

  switch (optionId) {
    case 'plan': mood = 4 + (pe.maturity - 10) * 0.5 + (pe.coachability - 10) * 0.3; break;
    case 'define': mood = 4 + (pe.coachability - 10) * 0.4; break;
    case 'promise-minutes': mood = 9 + pr.trust / 20; promise('minutes'); break;
    case 'promise-start': mood = 11 + pr.trust / 20; promise('start'); if (talk.topic === 'fifth') p.returning = true; break;
    case 'promise-raise': mood = 9; promise('raise'); break;
    case 'promise-stay': mood = 7; promise('stay-put'); break;
    case 'promise-nba': mood = 8; promise('nba-support'); p.draftAdvice = 0.2; break;
    case 'earn': case 'mirror': case 'team-first': case 'critique': case 'push': mood = (pe.competitiveness - 11) * 0.8 + (pe.coachability - 10) * 0.5 - (pe.ego > 14 ? 4 : 0) - 1; break;
    case 'patience': case 'dodge': mood = 1.5 - (pe.ego - 10) * 0.35 - (moraleOf(world, p) < 35 ? 2 : 0); break;
    case 'honest-money': mood = 3 + (pe.maturity - 10) * 0.6 - (p.motivations.money - 5) * 0.5; break;
    case 'own-it': mood = 5; pr.trust = clamp(pr.trust + 1, 0, 100); break;
    case 'enlist': mood = pe.leadership >= 12 ? 8 : 1; if (pe.leadership >= 12) pr.chemistry = clamp(pr.chemistry + 4, 0, 100); break;
    case 'listen': case 'personal': mood = 5 + (p.motivations.coachRelationship - 5) * 0.8; break;
    case 'door': mood = pe.ego > 13 ? -9 : -5; if (pe.competitiveness > 15 && rng.chance(0.3)) { mood = 4; extra = 'Something in that got through to him.'; } break;
    case 'freedom': mood = 6 + (pe.ego - 10) * 0.3; if (pe.maturity < 7) extra = 'You may regret this the next time he pulls up from thirty feet.'; break;
    case 'home-days': mood = 10; p.suspension ??= { games: 1, reason: 'a trip home' }; extra = 'He will miss the next game.'; break;
    case 'join': if (spend(world, t, 2)) { mood = 9; bump(p, rng); } else { mood = -1; extra = 'Then you look at your calendar. There are no hours left this week.'; } break;
    case 'assign': mood = 5; bump(p, rng); break;
    case 'rest': mood = pe.workEthic > 14 ? -1 : 3; break;
    case 'mediate': mood = 2; pr.chemistry = clamp(pr.chemistry + 3 + skill, 0, 100); extra = 'The meeting got loud, then it got honest.'; break;
    case 'players': { const ok = pr.captains.some((id) => (world.players[id]?.personality.leadership ?? 0) >= 12) || pe.leadership >= 13; mood = ok ? 6 : 0; pr.chemistry = clamp(pr.chemistry + (ok ? 6 : -4), 0, 100); extra = ok ? 'By the next day it was handled.' : 'It dragged on. Nobody in that room had the standing to fix it.'; break; }
    case 'ignore': mood = -4; pr.chemistry = clamp(pr.chemistry - 4, 0, 100); break;
    case 'go': mood = 8; p.draftAdvice = 1; break;
    case 'test': mood = 5; p.draftAdvice = 0; break;
    case 'stay': { const top = draftBoard(world).findIndex((x) => x.p.id === p.id); mood = top >= 0 && top < 28 ? -5 : 3; p.draftAdvice = -1; if (top >= 0 && top < 28) extra = 'He has seen the mock drafts. He knows whose interest that serves.'; break; }
    case 'keep': mood = 6; break;
    case 'explain': mood = pe.maturity >= 11 ? 2 : -4; pr.trust = clamp(pr.trust - 1, 0, 100); break;
    case 'deny': mood = -12; pr.trust = clamp(pr.trust - 5, 0, 100); break;
    case 'support': mood = 6; p.gpa = Math.min(4, Math.round((gpaOf(p) + 0.08) * 100) / 100); break;
    case 'hard': mood = pe.coachability >= 11 ? 1 : -4; p.gpa = Math.min(4, Math.round((gpaOf(p) + 0.12) * 100) / 100); break;
    case 'shrug': mood = -2; break;
    case 'go-home': mood = 12; pr.trust = clamp(pr.trust + 2, 0, 100); p.suspension = { games: rng.int(1, 3), reason: 'a family matter' }; extra = 'He will be away from the team for a bit.'; break;
    case 'short': mood = 2; break;
    case 'no': mood = -16; pr.trust = clamp(pr.trust - 5, 0, 100); extra = 'The whole team knew by dinner.'; break;
    case 'praise': mood = 5 - (recent ? 4 : 0) + (pe.ego - 10) * 0.2; break;
    case 'vision': mood = 7 + (mpg > 18 ? 2 : 0); break;
    case 'come-back': {
      const yes = rng.chance(clamp(0.45 + (moraleOf(world, p) - 50) * 0.01 + ((pr.rel[p.id] ?? 50) - 50) * 0.008 + skill * 0.05, 0.05, 0.95));
      p.returning = yes; mood = yes ? 6 : 1; extra = yes ? '"All right. One more."' : '"I think I am done, Coach. I am at peace with it."'; break;
    }
    case 'thanks': p.returning = false; mood = 2; extra = 'You both got a little choked up.'; break;
    case 'pass': case 'run': case 'bench': case 'sit1': case 'sit4': case 'dismiss': return discipline(world, t, p, optionId, Number(talk.data?.severity ?? 1), rng);
    default: mood = 0;
  }
  if (recent && mood > 0) mood *= 0.5;
  mood += skill + rng.normal(0, 1);
  p.morale = clamp(moraleOf(world, p) + mood, 0, 100);
  pr.rel[p.id] = clamp((pr.rel[p.id] ?? 50) + mood * 0.8, 0, 100);
  const tail = mood > 3.5 ? fresh(pr, 'right', RIGHT) : mood > -1.5 ? fresh(pr, 'okay', OKAY) : fresh(pr, 'wrong', WRONG);
  return [tail, extra].filter(Boolean).join(' ');
}

function bump(p: Player, rng: Rng) {
  const k = rng.pick(['three', 'freeThrow', 'finishing', 'ballHandling', 'perimeterD', 'postMoves'] as const);
  p.ratings[k] = Math.min(99, p.ratings[k] + 0.6);
}

/** Discipline (9.16): the room is watching whether it fits. */
export function discipline(world: World, t: Team, p: Player, how: string, severity: number, rng: Rng): string {
  const pr = ensureProgram(world, t.id);
  const weight = { pass: 0, run: 1, bench: 1.4, sit1: 2, sit4: 3, dismiss: 4.2 }[how] ?? 1;
  const gap = weight - severity;
  let text = '';
  if (how === 'run') { p.ratings.stamina = Math.min(99, p.ratings.stamina + 0.5); text = 'He was on the line before sunrise, and he finished every rep.'; }
  if (how === 'bench') {
    const st = ensureStrategy(world, t.id);
    st.depth = [...st.depth.filter((id) => id !== p.id)]; st.depth.splice(Math.min(6, st.depth.length), 0, p.id);
    text = 'He is out of the starting five until you put him back.';
  }
  if (how === 'sit1' || how === 'sit4') { p.suspension = { games: how === 'sit1' ? 1 : 4, reason: 'a violation of team rules' }; text = `The school put out a two-line statement. He sits ${how === 'sit1' ? 'a game' : 'four games'}.`; }
  if (how === 'dismiss') { dismiss(world, t, p); text = `${nm(p)} is no longer part of the program.`; }
  if (how !== 'dismiss') p.morale = clamp(moraleOf(world, p) - weight * 3 - Math.max(0, gap) * 5 + (p.personality.maturity - 10) * 0.3, 0, 100);
  if (gap <= -1.5) { pr.trust = clamp(pr.trust - 4, 0, 100); pr.chemistry = clamp(pr.chemistry - 4, 0, 100); text += ` ${rng.pick(['The rest of the team noticed that nothing happened.', 'Your athletic director called to ask if that was really the end of it.'])}`; } else if (gap >= 1.8) { pr.chemistry = clamp(pr.chemistry - 5, 0, 100); text += ' His teammates think you went too far.'; } else { pr.chemistry = clamp(pr.chemistry + 2, 0, 100); text += ' The room thinks it was fair.'; }
  return text.trim();
}

export function dismiss(world: World, t: Team, p: Player): void {
  t.playerIds = t.playerIds.filter((id) => id !== p.id);
  p.status = 'former';
  p.teamId = null;
  delete p.contract; delete p.nextContract; delete p.recruit; delete p.morale; delete p.suspension;
  const pr = t.program;
  if (pr) { pr.captains = pr.captains.filter((id) => id !== p.id); pr.pending = pr.pending.filter((x) => x.playerId !== p.id); }
  if (t.strategy) ensureStrategy(world, t.id);
}

// ---------------- recruiting pitches (7.12) ----------------

export const PITCHES: { id: keyof Motivations; label: string; yes: string[]; no: string[]; doubt: string[] }[] = [
  { id: 'playingTime', label: 'You can play right away here.', yes: ['"That is what I want to hear. I do not want to sit."', '"So I would have a real shot at starting?"', '"Everyone else keeps telling me to wait my turn."'], no: ['"I am not worried about that. I will earn mine."', '"Okay. That is good to know, I guess."'], doubt: ['"You have three guys at my spot, Coach. I looked."', '"That is not what your roster says."'] },
  { id: 'winning', label: 'We are going to win, and you will be part of it.', yes: ['"I have never been on a losing team. I am not starting now."', '"I want to play in March."', '"That is everything to me."'], no: ['"Sure. Everybody says that."', '"Winning is nice. I am thinking about other stuff."'], doubt: ['"No offense, but I saw your record."', '"Are you, though?"'] },
  { id: 'money', label: 'We will take care of you financially.', yes: ['"My family needs me to take that seriously."', '"Then let us talk numbers."', '"I appreciate you not dancing around it."'], no: ['"It is not about that for me."', '"My parents would rather talk about something else."'], doubt: ['"The other schools have already put a number on paper."', '"That is not what I have been hearing about your budget."'] },
  { id: 'closeToHome', label: 'Your family can be at every home game.', yes: ['"My mom lit up when you said that."', '"I would like my little brother to see me play."', '"I do not want to be on a plane every time I go home."'], no: ['"Honestly, I am trying to get out of here."', '"Distance does not matter to me."'], doubt: ['"Coach, that is an eleven-hour drive."', '"Have you looked at a map?"'] },
  { id: 'development', label: 'Look at what we do with players like you.', yes: ['"I want to be pushed. I want a plan."', '"Who would I be working with every day?"', '"That is how I am choosing. Who makes me better."'], no: ['"I already have a trainer."', '"Cool."'], doubt: ['"Who was the last guy you got better?"', '"I asked around about that, and I am not sure."'] },
  { id: 'academics', label: 'You will leave with a degree that means something.', yes: ['"My grandmother is going to love you."', '"I want to study engineering. Can I really do that here?"', '"Finally, somebody asked."'], no: ['"School is school."', '"I will be honest, that is not my top thing."'], doubt: ['"My counselor had a few other schools ahead of you."', '"Is it known for that?"'] },
  { id: 'prestige', label: 'This program is bigger than any one player.', yes: ['"I grew up watching you guys."', '"That jersey means something."', '"I have a poster of your arena. That is not a joke."'], no: ['"Names on a banner do not help me."', '"I do not really care about history."'], doubt: ['"I had to look up where you are, to be honest."', '"My friends had not heard of it."'] },
  { id: 'coachRelationship', label: 'I am going to be in your corner for life.', yes: ['"You are the only coach who asks about me and not my vertical."', '"That is what my dad wants to know. Who has my back."', '"I believe you."'], no: ['"I appreciate that, Coach."', '"Everyone says that."'], doubt: ['"We have talked, like, twice."', '"We are still getting to know each other."'] },
  { id: 'exposure', label: 'You will be on national television all winter.', yes: ['"I want everyone to see me play."', '"That helps my brand. It just does."', '"Scouts watch those games."'], no: ['"I do not care about being on TV."', '"I get nervous on camera, honestly."'], doubt: ['"Your last few games were on a stream my dad could not find."', '"Which channel?"'] },
];

function pitchTalk(world: World, teamId: string, p: Player): Talk {
  const pr = ensureProgram(world, teamId);
  const inf = influencerOf(world, p);
  const known = (pr.rel[p.id] ?? 0) > 25;
  const opening: Record<Voice, string[]> = {
    blunt: ['"Go ahead. What makes you different?"', '"I have got ten minutes before a workout."', '"I have heard a lot of pitches this week. Surprise me."'],
    quiet: ['"Hi, Coach." There is a long pause.', '"I am good. Just finished homework."', '"My mom is here too, if that is okay."'],
    mature: ['"Thanks for calling. I wrote down some questions."', '"I have been doing my research on you."', '"I appreciate the time. I want to make this decision the right way."'],
    easy: ['"Coach! What is good?"', '"Hey, did you see my game on Friday?"', '"Perfect timing. I am hiding from my sister."'],
  };
  const agent = agentOf(world, p);
  const extra = p.recruit?.kind === 'portal' && agent ? ` His agent, ${agent.name}, ${agentWords[agent.kind]}. He wants to hear something around ${rumor(askingPrice(world, p, world.teams[teamId]) * 1.05, `ask:${p.id}`)}.` : '';
  return {
    topic: 'pitch', playerId: p.id, title: `${TITLES.pitch}: ${nm(p)}`,
    scene: known ? `He picks up on the second ring. ${inf.line}` : 'He does not have your number saved yet.',
    says: fresh(pr, `pitch:${voiceOf(p)}`, opening[voiceOf(p)]) + extra,
    options: [
      ...PITCHES.map((x) => ({ id: `pitch:${x.id}`, label: `"${x.label}"` })),
      { id: 'vow:start', label: '"Come here and you start. I promise."', tone: 'Promise' },
      { id: 'vow:minutes', label: '"I promise you twenty minutes a night."', tone: 'Promise' },
    ],
  };
}

export const PITCH_HOURS = 1;

/** Why a pitch call can't happen now, or null. */
export function pitchBlocked(world: World, t: Team, p: Player): string | null {
  const day = dayKey(world.date);
  if (p.recruit?.to) return 'He has already picked a school.';
  if (p.status === 'hs' && !canMessage(p.gradYear, day, ruleSetFor(world, t).contactCalendar)) return 'Too young to call yet.';
  if (t.program?.talks[`pitch:${p.id}`] === day) return 'You already talked today.';
  return null;
}

function answerPitch(world: World, t: Team, p: Player, optionId: string): string {
  const pr = ensureProgram(world, t.id);
  const why = pitchBlocked(world, t, p);
  if (why) return why;
  if (!spend(world, t, PITCH_HOURS)) return 'You ran out of hours this week before you could call.';
  const s = ensureSuitor(world, t, p);
  if (!pr.board.some((b) => b.id === p.id)) pr.board.push({ id: p.id, priority: 2, note: '' });
  const day = dayKey(world.date);
  pr.talks[`pitch:${p.id}`] = day;
  const rng = new Rng(`pitch:${world.seed}:${p.id}:${day}:${optionId}`);
  const skill = ((world.coaches[t.headCoachId]?.skills.recruiting ?? 10) - 10) * 0.15;
  if (optionId.startsWith('vow:')) {
    const kind = optionId.slice(4) as PromiseKind;
    addPromise(world, pr, p, kind);
    const gain = (3 + p.motivations.playingTime) * (pr.trust / 75) * (1 - s.i / 170);
    s.i = clamp(s.i + gain, 0, 100);
    pr.rel[p.id] = clamp((pr.rel[p.id] ?? 10) + gain, 0, 100);
    return `${pr.trust < 45 ? '"I have heard you say that to other guys," he says, but he is listening.' : '"You mean that?" You can hear him smiling.'} You made a promise: ${PROMISE_TEXT[kind].toLowerCase()}.`;
  }
  const id = optionId.slice(6) as keyof Motivations;
  const pitch = PITCHES.find((x) => x.id === id)!;
  const m = openMarket(world, day, 'pitch');
  const real = schoolStrengths(m, t.id, p, s)[id];
  const cares = p.motivations[id];
  const heard = (pr.seen[`p:${p.id}:${id}`] ?? 0) > 0;
  pr.seen[`p:${p.id}:${id}`] = (pr.seen[`p:${p.id}:${id}`] ?? 0) + 1;
  let gain: number;
  let text: string;
  if (real < 0.3 && cares >= 4) { gain = -2 - cares * 0.3; text = fresh(pr, `d:${id}`, pitch.doubt); } else if (cares >= 7) { gain = 4 + (cares - 6) * 1.2 + real * 4 + skill; text = fresh(pr, `y:${id}`, pitch.yes); } else { gain = 0.8 + real * 1.5 - (cares <= 3 ? 1.2 : 0); text = fresh(pr, `n:${id}`, pitch.no); }
  if (heard) { gain = gain > 0 ? gain * 0.25 : gain; text += ' You have been over this before.'; }
  gain *= gain > 0 ? 1 - s.i / 170 : 1;
  s.i = clamp(s.i + gain + rng.normal(0, 0.5), 0, 100);
  pr.rel[p.id] = clamp((pr.rel[p.id] ?? 10) + gain * 0.9, 0, 100);
  return text;
}

/** What he has told you he cares about, once you know him a little (7.04, 9.03). */
export function knownMotives(world: World, p: Player): string[] {
  const t = world.seasonState?.followTeamId;
  const pr = t ? world.teams[t].program : undefined;
  const closeness = p.teamId && p.teamId === t ? 80 : pr?.rel[p.id] ?? 0;
  const n = closeness >= 60 ? 3 : closeness >= 38 ? 2 : closeness >= 20 ? 1 : 0;
  const label: Record<keyof Motivations, string> = {
    playingTime: 'playing right away', winning: 'winning', money: 'the money', closeToHome: 'staying close to home', development: 'getting better for the next level', academics: 'his education', prestige: 'a big-name program', coachRelationship: 'a coach he trusts', exposure: 'being seen',
  };
  return (Object.entries(p.motivations) as [keyof Motivations, number][]).sort((a, b) => b[1] - a[1]).slice(0, n).map(([k]) => label[k]);
}

