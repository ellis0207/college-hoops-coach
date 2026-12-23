import type { MediaFigure, Player, SchedGame, SocialPost, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { overall } from '../gen/player';
import { isUser } from '../career/people';
import { addHeat } from '../league/ncaa';
import { addDays, dayKey, seasonCalendar } from '../season/calendar';
import { apRank } from '../season/ratings';
import { recordOf } from '../season/standings';
import type { ActionResult } from '../roster/program';
import { rivalsOf, stir, hcOf, moveBond, isRival } from './bonds';
import { applyFx, type Fx } from './fx';
import { ensureMedia, homeTeam, line, me, moveRep, personName, reporters, say, schoolName, tell, thread } from './state';

/** The social feed (13.08, 13.09), message boards (13.10) and your own account. */

const FAN_FIRST = ['Section', 'Loud', 'Old', 'Big', 'Sad', 'True', 'Just', 'Real', 'Baseline', 'Row', 'Midnight', 'Upper', 'Left Corner', 'Tuesday'];
const FAN_LAST = ['Season Ticket', 'Hoops', 'Buckets', 'Bracket', 'Tailgate', 'Nachos', 'Box Score', 'Overtime', 'Free Throws', 'Student Section', 'Radio', 'Road Trip', 'Backcourt', 'Bleachers'];
const fanName = (world: World, teamId: string, rng: Rng) => {
  const nick = world.schools[teamId]?.nickname.split(' ').at(-1) ?? 'Hoops';
  return rng.pick([`${rng.pick(FAN_FIRST)} ${nick}`, `${nick} ${rng.pick(FAN_LAST)}`, `${rng.pick(FAN_FIRST)} ${rng.pick(FAN_LAST)}`, `${nick} since ${rng.int(1968, 2016)}`, `${rng.pick(FAN_LAST)} Guy`]);
};
const handle = (name: string) => `@${name.replace(/[^A-Za-z0-9]/g, '')}`;
export const reporterHandle = (m: MediaFigure) => handle(`${m.firstName}${m.lastName}`);

const WIN_POSTS = ['I am not crying, you are crying. {t} by {m}.', '{star} is HIM.', 'Told everybody at work. Told them.', 'Somebody check on {o}.', 'That is how you play basketball.', 'We are so back.', '{star} just made my whole week.', 'I have watched the last play eleven times.', 'My neighbor is an {o} fan. I am mowing his lawn at 6 a.m. to be nice.', 'Do not let this distract you from the fact that {t} is {rec}.', 'Beautiful. Ugly, but beautiful.', 'Dad called me after the game. Dad never calls.', '{pts} from {star}. The refs tried their best.', 'If you left early you are not allowed to come back.', 'Bench mob was the best part of that.', 'I need this team to stop doing this to my heart.'];
const LOSS_POSTS = ['I am turning my phone off until Thursday.', 'Can we make a layup? One layup?', '{o} is not even good. That is the worst part.', 'I have seen enough.', 'Somebody explain the last five minutes to me.', 'We are so over.', 'Still love them. Do not like them tonight.', 'Every year I say I will not care this much.', 'Who is guarding the corner? Anyone?', 'My kid asked why I was yelling. I did not have a good answer.', 'Lost by {m} and it felt like more.', 'I drove four hours for that.', 'The free throws. The FREE THROWS.', 'Tough one. We bounce back.', 'Season is not over. It just feels like it.', 'Whatever that offense was in the second half, delete it.'];
const COACH_HOT = ['Is it the players or is it the coach? Asking for the entire section.', 'I would like to speak to whoever draws up the plays after timeouts.', 'Buyout is what again?', 'I believed in this staff. Past tense.', 'The rotation tonight was chosen by raffle.'];
const COACH_LOVE = ['Do whatever it takes to keep this coach. Sell the parking lot.', 'Best thing to happen to this program in years, and he is on our bench.', 'Coach could run for mayor and win.', 'Watch the bench when the coach talks. Every eye is up. That is the whole thing.'];
const PLAYER_WIN = ['On to the next.', 'Family.', 'Appreciate the love tonight. This building is different.', 'Proud of my brothers.', 'Work does not lie.', 'Felt good. Not satisfied.', 'Shoutout to whoever brought that sign.', 'Locked in.'];
const PLAYER_LOSS = ['That one is on me.', 'Back to work.', 'We will see them again.', 'Not who we are.', 'Phones down. Head down.'];
const PLAYER_OFF = ['Dining hall changed the cookie recipe. We need to talk.', 'Two-a-days and a chemistry final. Pray for me.', 'Who took my charger out of the film room.', 'Freshman carried the bags wrong and now he has to sing.', 'Nap game undefeated.', 'Somebody tell {mate} he cannot dunk like that in a pickup game.', 'Up at 5. Gym smells the same.', 'Grandma is coming to the next home game. Pray for the refs.'];
const RECRUIT_POSTS = ['Great talk with the coaches at {t} today.', 'Grateful for every school that believes in me. Decision is coming.', 'My top schools are my business. Stop texting my mom.', 'Blessed to be on campus at {t} this weekend.', 'Tune out the noise.', 'Best gym I have been in all year was at {t}. Just saying.', '{t} fans are wild. Respect.', 'Shoutout to my AAU team. Love y\'all.'];
const MEDIA_TAKES: Record<MediaFigure['style'], string[]> = {
  measured: ['Watched {t} twice this week. Better than the score lines say.', 'One thing to watch on {t}: how they finish halves.', 'Quietly, {t} is having a very good month.'],
  'hot-take': ['{t} is winning the whole thing. Screenshot it.', '{t} is the most overrated team in America and I will not be taking questions.', 'If {t} makes the second weekend I will eat my press pass.'],
  analytical: ['{t} gets more good shots than almost anyone. The makes will come.', 'Ran the numbers on {t}. I ran them again. They are real.', '{t} is winning the possession game by a mile.'],
  'old-school': ['{t} boxes out. I nearly wept.', 'Watching {t} play defense took me back thirty years.', 'Somebody at {t} set a real screen tonight. God bless him.'],
  insider: ['Hearing good things about how {t} is practicing.', 'Keep an eye on {t} this week. That is all I can say.', 'Two NBA scouts at the {t} game tonight. Not for the popcorn.'],
};
const MEDIA_SUMMER = ['{t} had a good few weeks on the recruiting trail. Remember that in January.', 'Went back and watched {t} film from last year. Do not ask why.', 'Too early to rank anybody. {t} would be high.', 'Nobody is talking about {t} this summer. Give it time.', 'Hearing {t} has a loaded practice gym. We hear that about everybody in the summer.', 'It is the offseason and I am thinking about {t}. This job has done something to me.'];
const COACH_POSTS = ['Proud of this group. The film will humble us by morning.', 'If you see one of our players on campus, tell him to go to class.', 'Best part of the job is a full gym in {month}.', 'Congratulations to my old roommate on his 100th win. He still owes me forty dollars.', 'Every coach in America is telling his team the same thing tonight. One of them will be believed.'];
const NATIONAL = ['{a} over {b}? In this economy?', 'My bracket does not exist yet and it is already busted.', 'College basketball on a weeknight. Nothing better.', '{a} just beat {b} and I had to pull the car over.', 'Imagine explaining {a} beating {b} to somebody from last year.', 'Every game is on at the same time and I have two eyes.'];

const REPLY_FAN = ['This is the way.', 'Delete this.', 'Screenshotted.', 'Love it.', 'Fix the free throws first.', 'My man.', 'Say it louder.', 'Sir, this is a Wednesday.', 'Print the shirt.', 'I have never agreed with anything more.', 'Hmm.', 'Okay, that made me laugh.', 'You had me until the end.', 'Win Saturday and I will believe it.'];
const REPLY_RIVAL = ['Cute.', 'See you in {month}.', 'Big talk.', 'We are saving this one.', 'Enjoy it while it lasts.', 'Scoreboard.'];

const likesFor = (world: World, teamId: string | undefined, rng: Rng, k = 1) => Math.max(1, Math.round((8 + (teamId ? world.teams[teamId]?.prestige ?? 20 : 40) ** 1.75 * 0.4) * k * Math.exp(rng.normal(0, 0.7))));
const replies = (world: World, teamId: string, rng: Rng, n: number, rival?: string) => Array.from({ length: n }, (_, i) => {
  const r = rival && i === n - 1;
  return { name: fanName(world, r ? rival : teamId, rng), text: r ? line(world, 'rep-r', REPLY_RIVAL, rng, { month: 'March' }) : line(world, 'rep-f', REPLY_FAN, rng) };
});

/** The feed after one of your games. */
export function gameBuzz(world: World, g: SchedGame, rng: Rng): void {
  const mine = homeTeam(world);
  if (!mine || !g.result) return;
  const st = world.seasonState!;
  const opp = g.homeId === mine.id ? g.awayId : g.homeId;
  const won = (g.homeId === mine.id) === g.result.hs > g.result.as;
  const box = st.boxScores[g.id];
  const side = box ? (box.homeId === mine.id ? box.home : box.away) : null;
  const top = side ? [...side.players].sort((a, b) => b.pts - a.pts)[0] : null;
  const r = recordOf(st, mine.id);
  const v = { t: schoolName(world, mine.id), o: schoolName(world, opp), m: Math.abs(g.result.hs - g.result.as), star: top?.name.split(' ').at(-1) ?? 'That team', pts: top?.pts ?? 0, rec: `${r.w}-${r.l}` };
  const hot = Math.abs(v.m) > 15 || isRival(world, mine.id, opp) || g.kind === 'ncaa';
  for (let i = 0; i < (hot ? 3 : 2); i++) { const name = fanName(world, mine.id, rng); say(world, { by: 'fan', name, handle: handle(name), teamId: mine.id, text: line(world, won ? 's-win' : 's-loss', won ? WIN_POSTS : LOSS_POSTS, rng, v), likes: likesFor(world, mine.id, rng, 0.5), replies: replies(world, mine.id, rng, rng.int(0, 2), hot ? opp : undefined) }); }
  if (me(world) && rng.chance(0.3)) {
    const gp = r.w + r.l;
    const bad = gp > 7 && r.w / gp < 0.42 && !won; const good = gp > 7 && r.w / gp > 0.75 && won;
    if (bad || good) { const name = fanName(world, mine.id, rng); say(world, { by: 'fan', name, handle: handle(name), teamId: mine.id, text: line(world, bad ? 's-cold' : 's-love', bad ? COACH_HOT : COACH_LOVE, rng), likes: likesFor(world, mine.id, rng), replies: replies(world, mine.id, rng, 2) }); }
  }
  const p = top && world.players[top.playerId];
  if (p && rng.chance(0.5)) say(world, playerPost(world, p, line(world, won ? 's-pw' : 's-pl', won ? PLAYER_WIN : PLAYER_LOSS, rng), rng));
  if (rng.chance(hot ? 0.8 : 0.3)) board(world, mine.id, won, v, rng);
}
const playerPost = (world: World, p: Player, text: string, rng: Rng): Omit<SocialPost, 'id' | 'day'> => ({ by: p.status === 'hs' ? 'recruit' : 'player', name: personName(p), handle: `@${p.firstName}${p.lastName}${p.jersey || ''}`.replace(/[^@A-Za-z0-9]/g, ''), personId: p.id, ...(p.teamId ? { teamId: p.teamId } : {}), text, likes: likesFor(world, p.teamId ?? undefined, rng, 0.8 + p.stars * 0.4) });

// ---------------- message boards ----------------

const B_WIN: [string, string[]][] = [
  ['Postgame thread: {t} beats {o}', ['{star} was the best player on the floor by a lot.', 'Can we talk about the bench minutes? That is a real rotation now.', 'I have been coming to games since 1981. That was a good one.', 'Enjoy it. The next one is harder.', 'Mods, lock the "fire everyone" thread from last week.']],
  ['How good is this team?', ['Good enough to scare people. Not good enough to scare me.', 'We rebound. That travels.', 'Ask me after the next road game.', 'I am booking a hotel for March. My wife does not know.', 'I have been hurt before.']],
  ['{star} appreciation thread', ['{pts} tonight and he could have had more.', 'His handshake line manners are elite too.', 'He held the door for my mom at the grocery store.', 'Do not let any other school read this thread.', 'Retire the number. I am only half joking.']],
];
const B_LOSS: [string, string[]][] = [
  ['Postgame thread: {o} beats {t}', ['No energy from the first possession.', 'We were right there. That is the thing about this team, we are always right there.', 'I turned it off and turned it back on. It was worse.', 'Credit to {o}. They wanted it.', 'Can somebody who knows basketball explain the end of the first half?']],
  ['What would you change?', ['The lineup. The defense. The uniforms.', 'Play the young guys. What are we saving them for?', 'Nothing. It is a long season. Go outside.', 'I would put the pep band closer to their bench.', 'Free throws. An hour a day. Nobody leaves.']],
  ['Is it time to worry?', ['I started in November.', 'No. Yes. No.', 'We lost by {m}, not by a hundred.', 'Every good season has one of these.', 'My therapist asked me to stop reading this board.']],
];
const B_OFF: [string, string[]][] = [
  ['Who are we getting in the portal?', ['Somebody tall. Anybody tall.', 'My cousin works in the ticket office and he says big things are coming.', 'Your cousin said that last year.', 'I just want one shooter who is not afraid.']],
  ['Best player in program history, no recency bias', ['Everybody here is under thirty, so this will go badly.', 'My dad says it is not close. He will not say who.', 'I am going to need a spreadsheet for this.']],
  ['Schedule wish list', ['Somebody we can drive to.', 'I want one big home game before Christmas. One.', 'No more games that tip at 9.', 'Bring back the old rivalry. You know the one.']],
  ['Recruiting thread, part 41', ['He liked a photo of our arena. It is done.', 'He likes every photo. He is seventeen.', 'I heard he loved the visit.', 'From who?', 'I cannot say.', 'So, nobody.']],
];
function board(world: World, teamId: string, won: boolean | null, v: Record<string, string | number>, rng: Rng): void {
  const bank = won === null ? B_OFF : won ? B_WIN : B_LOSS;
  const i = Number(line(world, `board-${won}`, bank.map((_, k) => String(k)), rng));
  const [title, posts] = bank[i];
  const put = (s: string) => s.replace(/\{(\w+)\}/g, (_m, k: string) => String(v[k] ?? ''));
  const n = Math.min(posts.length, rng.int(3, 5));
  thread(world, teamId, put(title), rng.shuffle(posts.map((_, i) => i)).slice(0, n).sort((a, b) => a - b).map((i) => posts[i]).map((text) => ({ name: fanName(world, teamId, rng), text: put(text) })));
}

/** A little of everything, every day. */
export function socialDay(world: World, day: string, rng: Rng): void {
  const st = world.seasonState!;
  const mine = homeTeam(world);
  const cal = seasonCalendar(world.season);
  const inSeason = day > cal.opening && day <= cal.title;
  const good = Object.values(world.teams).filter((t) => t.level === 'D1' && t.prestige > 55);
  if (mine && rng.chance(0.14)) {
    const ps = mine.playerIds.map((id) => world.players[id]).filter(Boolean);
    if (ps.length > 2) { const p = rng.pick(ps); const mate = rng.pick(ps.filter((x) => x !== p)); say(world, playerPost(world, p, line(world, 's-po', PLAYER_OFF, rng, { mate: mate.firstName }), rng)); }
  }
  if (rng.chance(0.16)) {
    const kids = Object.values(world.players).filter((p) => p.status === 'hs' && p.recruit && !p.recruit.to && (p.stars === 5 || (!!mine && !!p.recruit.suitors[mine.id]?.offer && p.stars > 0)));
    if (kids.length) { const p = rng.pick(kids); const ids = Object.entries(p.recruit!.suitors).filter(([id, s]) => s.offer && !s.out && world.teams[id]).map(([id]) => id); if (ids.length) { const t = mine && ids.includes(mine.id) && rng.chance(0.5) ? mine.id : rng.pick(ids); say(world, { ...playerPost(world, p, line(world, 's-rec', RECRUIT_POSTS, rng, { t: schoolName(world, t) }), rng), teamId: t }); } }
  }
  if (rng.chance(inSeason ? 0.3 : 0.08) && good.length) {
    const ms = reporters(world, ['national-columnist', 'tv-analyst', 'podcaster', 'radio-host']);
    if (ms.length) { const m = rng.pick(ms); const t = rng.pick(good); say(world, { by: 'media', name: personName(m), handle: reporterHandle(m), personId: m.id, teamId: t.id, text: line(world, inSeason ? `s-m-${m.style}` : 's-m-off', inSeason ? MEDIA_TAKES[m.style] : MEDIA_SUMMER, rng, { t: schoolName(world, t.id) }), likes: likesFor(world, undefined, rng, 2), replies: replies(world, t.id, rng, rng.int(0, 2)) }); }
  }
  if (inSeason && rng.chance(0.1)) {
    // Invented coaches only: real people do not get words put in their mouths.
    const cs = Object.values(world.teams).map((t) => world.coaches[t.headCoachId]).filter((c) => c && !c.real && !isUser(world, c.id) && c.teamId && (world.teams[c.teamId]?.conferenceId === mine?.conferenceId || (world.teams[c.teamId]?.prestige ?? 0) > 70));
    if (cs.length) { const c = rng.pick(cs); say(world, { by: 'coach', name: `Coach ${personName(c)}`, handle: handle(`Coach${c.lastName}`), personId: c.id, teamId: c.teamId!, text: line(world, 's-co', COACH_POSTS, rng, { month: inSeason ? 'winter' : 'July' }), likes: likesFor(world, c.teamId!, rng) }); }
  }
  if (inSeason && rng.chance(0.4)) {
    const y = st.games.filter((g) => g.day === addDays(day, -1) && g.result && apRank(st, g.result.hs > g.result.as ? g.awayId : g.homeId));
    if (y.length) { const g = rng.pick(y); const hw = g.result!.hs > g.result!.as; const name = rng.pick(['Hoops Forever', 'Night Shift Basketball', 'Bracket Goblin', 'The Extra Pass', 'Couch Scout', 'Full Court Press Box', 'One Shining Mess']); say(world, { by: 'fan', name, handle: handle(name), teamId: hw ? g.homeId : g.awayId, text: line(world, 's-nat', NATIONAL, rng, { a: schoolName(world, hw ? g.homeId : g.awayId), b: schoolName(world, hw ? g.awayId : g.homeId) }), likes: likesFor(world, undefined, rng, 1.4) }); }
  }
  if (mine && !inSeason && rng.chance(0.07)) board(world, mine.id, null, {}, rng);
}

// ---------------- your account ----------------

export interface PostKind { id: string; name: string; blurb: string; pick?: 'player' | 'recruit' | 'rival'; lines: string[]; fx: Fx; mode?: 'risky'; games?: true }
export const POST_KINDS: PostKind[] = [
  { id: 'thanks', games: true, name: 'Thank the fans', blurb: 'For the noise, the drive and the parking.', fx: { fans: 3 }, lines: ['To everybody who was loud tonight: we heard you, and so did they.', 'You drove in the snow for us. We will not forget it.', 'The best sixth man in the country buys his own ticket.', 'I looked up in the second half and saw the top row standing. Thank you.'] },
  { id: 'students', games: true, name: 'Call out the students', blurb: 'Ask for a full student section.', fx: { fans: 2.5, chem: 0.6 }, lines: ['Students: pizza is on me for the first two hundred through the door.', 'I want the student section so full the fire marshal knows my name.', 'Finals can wait two hours. Do not tell your professors I said that.', 'Bring a friend. Bring a drum. Leave the vuvuzela.'] },
  { id: 'praise', name: 'Praise a player', blurb: 'Put one of your own in the spotlight.', pick: 'player', fx: { players: 1.4, fans: 1 }, lines: ['First one in the gym this morning: {p}. Again.', 'Nobody will write about what {p} did on defense this week. I just did.', '{p} got an A on a test he was scared of. That was my favorite win this week.', 'If you want to know what this program is about, watch {p} when he is on the bench.'] },
  { id: 'challenge', name: 'Challenge a player', blurb: 'Say in public what you would normally say in private.', pick: 'player', mode: 'risky', fx: { fans: 1 }, lines: ['{p} has another level. We are all waiting to see it.', '{p} and I agree on one thing: that was not good enough.', 'The best version of {p} starts for anybody. I would like to meet him this week.'] },
  { id: 'hype', games: true, name: 'Hype the next game', blurb: 'Fill the building and raise the stakes.', fx: { fans: 2.5, rivals: -1 }, lines: ['Next one is big. They are all big. This one is bigger.', 'If you have a ticket, use it. If you do not, find one.', 'Our guys have had this one circled. Come see why.', 'Somebody check the roof. It may not survive the next home game.'] },
  { id: 'guarantee', games: true, name: 'Guarantee a win', blurb: 'You had better be right.', mode: 'risky', fx: { fans: 4, rivals: -4, chem: 1.5 }, lines: ['We are going to win the next one. You can write that down.', 'See you after the win.', 'I do not make many promises. Here is one: we win the next game.'] },
  { id: 'rival', name: 'Take a shot at a rival', blurb: 'Your fans will frame it. So will theirs.', pick: 'rival', mode: 'risky', fx: { fans: 4, rivals: -6, ad: -1.5, coaches: -1.5, media: 1 }, lines: ['Beautiful day here. I hear it is raining at {o}.', 'I was asked to name something I admire about {o}. I will get back to you.', 'Our bus driver takes the long way so we do not have to look at {o}.', 'My dog chewed up a {o} hat. He is getting a treat.'] },
  { id: 'kind', name: 'Say something nice about a rival', blurb: 'Class, or weakness, depending on who is reading.', pick: 'rival', fx: { rivals: 4, coaches: 2.5, fans: -1, ads: 1.5 }, lines: ['{o} plays the right way. We hate losing to them, which is a compliment.', 'Respect to {o}. This league is better because of them.', 'I had a good talk with the staff at {o} today. Do not worry, I still want to beat them.'] },
  { id: 'recruits', name: 'Sell the program', blurb: 'Show off the place without naming names.', fx: { recruits: 2.6 }, lines: ['The lights in our gym are on at midnight. If that sounds good to you, we should talk.', 'We do not promise minutes. We promise you will be better.', 'Players leave here with a degree, a jumper and forty people who will answer the phone.', 'A tour of our weight room, filmed by somebody who has never held a camera. Me.'] },
  { id: 'named', name: 'Post about a recruit', blurb: 'Name a player you want. The rules have opinions about that until he signs.', pick: 'recruit', mode: 'risky', fx: { recruits: 1.5, fans: 2 }, lines: ['{p} can really play. I will leave it there.', 'Great having {p} on campus.', 'Watched {p} tonight. Wow.'] },
  { id: 'academics', name: 'Brag about grades', blurb: 'The president reads your page too.', fx: { ad: 2.4, ads: 2, fans: -0.3 }, lines: ['Highest team grade point average we have had since I got here. That goes on the wall too.', 'Four players made the dean\'s list. One of them will not stop telling me.', 'Graduation day is my championship game.'] },
  { id: 'community', name: 'Community visit', blurb: 'The hospital, the school, the food bank.', fx: { fans: 1.8, ad: 1.4, players: 0.6, national: 0.4 }, lines: ['The team spent the morning reading to second graders. They had better questions than the press.', 'Two hours at the food bank. Our center can reach every shelf.', 'Thank you to the nurses who let us visit today. You are the ones with the hard job.'] },
  { id: 'joke', name: 'Tell a joke', blurb: 'Coaches are allowed to be funny. Some of them are.', fx: {}, lines: ['They tell me I talk about basketball in my sleep. Apparently I also call timeout.', 'I asked our freshman what year I was born. He said "before Wi-Fi." He is running tomorrow.', 'Film session at 6 a.m. The coffee is a player on this team.', 'I drew a play on a napkin at dinner. It works. I am out a napkin and they are charging me for it.', 'Our plane was delayed three hours. The team learned to juggle. We are now a circus.'] },
  { id: 'refs', games: true, name: 'Complain about officiating', blurb: 'It will feel good for about a minute.', mode: 'risky', fx: { fans: 3, chem: 1.5, ad: -3, ads: -2, media: 0.5 }, lines: ['I have watched it forty times. It gets worse every time.', 'I am told I cannot say what I think about the last call. So picture my face.', 'I would like to thank two of the three officials for their work tonight.'] },
  { id: 'media', name: 'Go after a reporter', blurb: 'They buy ink by the barrel, or whatever the phone version is.', mode: 'risky', fx: { fans: 1.8, media: -7, chem: 1, ad: -2 }, lines: ['Somebody who has never been to a practice wrote about our practices today.', 'Read a column about my team this morning. I enjoyed the crossword more.', 'If you are going to quote unnamed people, at least pick ones who know something.'] },
  { id: 'alumni', name: 'Welcome back the alumni', blurb: 'The people who built it, and who write the checks.', fx: { boosters: 1.6, fans: 1.2, ad: 0.6 }, lines: ['The 1990s team came by practice today. They still talk too much trash.', 'To everybody who wore this jersey before us: the door is open and the coffee is bad.', 'An old captain spoke to the team. Nobody looked at a phone for twenty minutes.'] },
];
export const postKind = (id: string) => POST_KINDS.find((k) => k.id === id);

/** Some things only make sense while there are games to play. */
export const postOpen = (world: World, k: PostKind): boolean => { const cal = seasonCalendar(world.season); const d = dayKey(world.date); return !k.games || (d >= addDays(cal.opening, -10) && d <= cal.title); };

/** Drafts for a kind of post, different every week. */
export function drafts(world: World, id: string, target?: string): string[] {
  const k = postKind(id);
  if (!k) return [];
  const rng = new Rng(`drafts:${world.seed}:${dayKey(world.date).slice(0, 7)}:${Math.floor(Number(dayKey(world.date).slice(8)) / 7)}:${id}`);
  const p = target ? world.players[target] : undefined;
  return rng.shuffle([...k.lines]).slice(0, 3).map((t) => t.replace('{p}', p ? personName(p) : 'him').replace(/\{o\}/g, target && world.schools[target] ? schoolName(world, target) : 'them'));
}
export function postTargets(world: World, id: string): { id: string; name: string }[] {
  const x = me(world);
  const k = postKind(id);
  if (!x || !k?.pick) return [];
  if (k.pick === 'player') return x.t.playerIds.map((pid) => world.players[pid]).filter(Boolean).sort((a, b) => overall(b.ratings, b.position) - overall(a.ratings, a.position)).map((p) => ({ id: p.id, name: personName(p) }));
  if (k.pick === 'recruit') return (x.t.program?.board ?? []).map((b) => world.players[b.id]).filter((p): p is Player => !!p && !p.recruit?.signed).map((p) => ({ id: p.id, name: personName(p) }));
  return rivalsOf(world, x.t.id, 8).map((r) => ({ id: r.id, name: schoolName(world, r.id) }));
}

export function postNow(world: World, id: string, text: string, target?: string): ActionResult {
  const x = me(world);
  const k = postKind(id);
  if (!x || !k) return { ok: false, text: 'You need a team before anyone cares what you post.' };
  if (!postOpen(world, k)) return { ok: false, text: 'Save that one for the season.' };
  if (!drafts(world, id, target).includes(text)) return { ok: false, text: 'Pick one of the drafts.' };
  if (k.pick && !postTargets(world, id).some((y) => y.id === target)) return { ok: false, text: 'Pick who it is about.' };
  const m = ensureMedia(world);
  const day = dayKey(world.date);
  if (m.posts.filter((p) => p.day === day).length >= 2) return { ok: false, text: 'Two posts in one day is plenty. Put the phone down.' };
  const c = world.coaches[x.u.coachId];
  const rng = new Rng(`post:${world.seed}:${day}:${id}:${m.posts.length}`);
  const week = m.posts.filter((p) => p.day > addDays(day, -7)).length;
  const same = m.posts.filter((p) => p.kind === id && p.day > addDays(day, -30)).length;
  // The same bit wears out, and a coach who never stops posting is background noise.
  const fresh = Math.pow(0.55, same) * Math.pow(0.86, week);
  const skill = clamp(0.55 + c.skills.media / 20, 0.6, 1.5);
  const good = Object.fromEntries(Object.entries(k.fx).map(([a, b]) => [a, b! > 0 ? b! * fresh * skill : b])) as Fx;
  m.posts = [...m.posts, { day, kind: id }].slice(-60);
  let note = same >= 2 ? 'People have started to scroll past this one.' : rng.pick(['It is out there now.', 'Your phone started buzzing before you put it down.', 'Posted. Your sports information director let out a long breath.']);
  let k2 = 1;
  if (id === 'joke') {
    const lands = rng.chance(clamp(0.35 + c.skills.media / 32, 0.3, 0.92));
    applyFx(world, lands ? { fans: 2.4 * fresh, media: 1.6 * fresh, recruits: 1 * fresh, national: 0.6 * fresh } : { fans: -0.6, media: -0.4 });
    note = lands ? 'It is everywhere. Somebody put it on a mug.' : 'Four likes, and one of them was your mother.';
    k2 = lands ? 3 : 0.1;
  } else applyFx(world, good);
  if (id === 'praise' || id === 'challenge') {
    const p = world.players[target!];
    const pr = x.t.program;
    if (pr) {
      const tough = p.personality.competitiveness + p.personality.maturity + p.personality.coachability;
      const d = id === 'praise' ? 5 * fresh : tough > 36 ? 2 : -9;
      pr.rel[p.id] = clamp((pr.rel[p.id] ?? 50) + d, 0, 100);
      if (p.morale !== undefined) p.morale = clamp(p.morale + d, 0, 100);
      if (id === 'praise' && same >= 3) pr.chemistry = clamp(pr.chemistry - 2, 0, 100);
      if (id === 'challenge') { note = d > 0 ? `${p.lastName} liked the post. Then he showed up an hour early.` : `${p.lastName} saw it before you could talk to him. His family saw it too.`; applyFx(world, { recruits: d > 0 ? 0.3 : -1.5 }); }
    }
  }
  if (id === 'guarantee') m.bets.push({ kind: 'guarantee', day, text });
  if (id === 'hype') m.bets.push({ kind: 'callout', day, text });
  if (id === 'rival' || id === 'kind') {
    stir(world, x.t.id, target!, id === 'rival' ? 6 : -2, id === 'rival' ? 'You took a shot at them online.' : undefined);
    moveBond(world, hcOf(world, target!)?.id, id === 'rival' ? -9 : 6, id === 'rival' ? 'You took a shot at his program online.' : 'You said something kind about his program.');
    note = id === 'rival' ? `${schoolName(world, target!)} fans have found it. All of them.` : note;
  }
  if (id === 'named') {
    const p = world.players[target!];
    addHeat(x.t, 7);
    if (x.t.program) x.t.program.flags = [...(x.t.program.flags ?? []), { day, text: `You posted about ${personName(p)} before he signed. Schools may not do that.` }].slice(-8);
    const s = p.recruit?.suitors[x.t.id];
    if (s) s.i = clamp(s.i + 1.5, 0, 100);
    note = 'The compliance office called within the hour. You are not supposed to name a recruit until he signs.';
  }
  if (id === 'refs') {
    const fine = Math.round(clamp(x.t.prestige * 280, 500, 25_000) / 500) * 500;
    if (rng.chance(x.t.level === 'D1' ? 0.7 : 0.3)) { x.u.earnings = Math.max(0, x.u.earnings - fine); note = `The league office fined you $${fine.toLocaleString()}. Your players put it on a shirt.`; tell(world, { scope: 'conference', confId: x.t.conferenceId, topic: 'controversy', title: `${world.conferences[x.t.conferenceId].short} fines the ${schoolName(world, x.t.id)} coach`, body: `The league said a post about the officials broke its sportsmanship rules. The fine is $${fine.toLocaleString()}.`, teamIds: [x.t.id], you: true }); }
  }
  if (id === 'media') for (const r of Object.values(world.media).filter((y) => y.beatTeamIds.includes(x.t.id))) m.reporters[r.id] = clamp((m.reporters[r.id] ?? 50) - 9, 0, 100);
  if (week >= 5) { moveRep(world, 'media', -0.8); if (week === 5) note += ' Someone upstairs asked, kindly, how much time you spend on this.'; }
  const rival = id === 'rival' ? target : rivalsOf(world, x.t.id, 1)[0]?.id;
  say(world, { by: 'you', name: personName(c), handle: handle(`Coach${c.lastName}`), personId: c.id, teamId: x.t.id, text, likes: likesFor(world, x.t.id, rng, (0.6 + c.reputation / 45) * k2 * Math.max(0.2, fresh)), replies: replies(world, x.t.id, rng, 3, k.mode === 'risky' || rng.chance(0.4) ? rival : undefined) });
  if (k.mode === 'risky' && id !== 'refs' && id !== 'named' && rng.chance(0.55)) tell(world, { scope: 'local', topic: 'quote', title: `${schoolName(world, x.t.id)} coach's post gets people talking`, body: `"${text}"`, teamIds: [x.t.id, ...(k.pick === 'rival' && target ? [target] : [])], you: true });
  return { ok: true, text: note };
}

/** Bets made out loud are settled by the next game. */
export function settleBets(world: World, g: SchedGame, won: boolean): void {
  const m = ensureMedia(world);
  const x = me(world);
  if (!x || !m.bets.length) return;
  const opp = g.homeId === x.t.id ? g.awayId : g.homeId;
  const g0 = m.bets.find((b) => b.kind === 'guarantee' && (!b.oppId || b.oppId === opp));
  if (g0) {
    applyFx(world, won ? { fans: 4, players: 2.5, national: 2, media: 1.5, recruits: 1.5 } : { fans: -6, players: -2, national: -1.5, media: -1, ad: -2, rivals: 2 });
    tell(world, { scope: 'local', topic: 'quote', title: won ? 'You said it, and then you did it' : 'About that guarantee', body: won ? `You promised a win, and ${schoolName(world, x.t.id)} beat ${schoolName(world, opp)}. The clip is on every phone in town.` : `"${g0.text}" That was before ${schoolName(world, opp)} won. The clip is on every phone in the league.`, teamIds: [x.t.id, opp], you: true, inbox: true });
  } else if (m.bets.some((b) => b.kind === 'callout')) applyFx(world, won ? { fans: 1 } : { fans: -1.5 });
  m.bets = [];
}
