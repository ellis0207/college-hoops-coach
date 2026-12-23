import type { Coach, PendingScene, StoryKind, Storyline, Team, UserCareer, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { pushScene, type SceneOption } from '../career/scenes';
import { addDays, dayKey, seasonCalendar, weekday } from '../season/calendar';
import { recordOf } from '../season/standings';
import { hcOf, isRival, moveBond, stir } from './bonds';
import { applyFx, type Fx } from './fx';
import { ensureMedia, homeTeam, line, me, moveRep, schoolName, tell } from './state';

/** Storylines that grow out of your situation and branch on what you do (13.21), and trouble in the headlines (13.17). */

interface Mine { u: UserCareer; t: Team; c: Coach }
interface Choice { id: string; label: string; reply: string; fx: Fx; opp?: number; stay?: boolean }
interface Beat { after: string; title: string; who: string; says: string; options: Choice[] }
interface Arc {
  kind: StoryKind;
  start: (w: World, m: Mine) => { otherId?: string } | null;
  open: { title: string; body: string };
  /** The second beat depends on the first answer. */
  first: Beat;
  then: Record<string, Beat>;
  good: { title: string; body: string }; bad: { title: string; body: string };
  /** Did it end well? */
  end: (w: World, m: Mine, s: Storyline) => boolean;
  goodFx: Fx; badFx: Fx;
}
const pct = (w: World, id: string) => { const r = recordOf(w.seasonState!, id); return r.w + r.l ? r.w / (r.w + r.l) : 0; };
const beatThem = (w: World, me_: string, opp?: string) => w.seasonState!.games.some((g) => g.result && ((g.homeId === me_ && g.awayId === opp && g.result.hs > g.result.as) || (g.awayId === me_ && g.homeId === opp && g.result.as > g.result.hs)));
const playsThem = (w: World, a: string, b: string) => w.seasonState!.games.some((g) => !g.result && ((g.homeId === a && g.awayId === b) || (g.homeId === b && g.awayId === a)));

const ARCS: Arc[] = [
  {
    kind: 'redemption',
    start: (w, m) => { const last = [...m.u.seasons].reverse().find((s) => s.met === 'missed'); const stop = m.c.stops?.find((s) => s.left === 'fired' && s.role === 'HC'); const from = stop?.teamId; return stop && last && m.u.hired >= w.season - 1 && from !== m.t.id ? { otherId: from } : null; },
    open: { title: 'A second chance for a coach who was let go', body: '{o} moved on. {t} did not mind the scar tissue. The question all season is which school got it right.' },
    first: { after: '11-28', title: 'A documentary crew wants the whole story', who: 'A producer with a very soft voice', says: '"We want the day you were fired. All of it. And then we want this season, wherever it goes."', options: [
      { id: 'all', label: 'Tell all of it, on camera.', reply: 'You talked for four hours. You forgot about the lights by the end of the first one.', fx: { media: 3, national: 2, ads: -1 } },
      { id: 'team', label: 'Only if it is about the players.', reply: 'They agreed, and it turned out to be the better film.', fx: { players: 2.5, chem: 2, media: 1 } }] },
    then: {
      all: { after: '02-01', title: 'The first cut is not kind to your old school', who: 'The same producer', says: '"The people at your last job come off badly. Do you want to soften it?"', options: [
        { id: 'soft', label: 'Take out the worst of it.', reply: 'Your old athletic director sent a note. It was two words, and they were good ones.', fx: { ads: 5, coaches: 1.5 } }, { id: 'keep', label: 'Leave it exactly the way it is.', reply: 'It is a better film. You will not be getting a holiday card.', fx: { fans: 3, national: 2, ads: -3 }, opp: -8 }] },
      team: { after: '02-01', title: 'One of your seniors steals the show', who: 'The same producer', says: '"Your senior talks about losing his father. It is the heart of the film. He says ask you first."', options: [
        { id: 'his', label: 'It is his story. He decides.', reply: 'He kept it in. The whole team watched it together.', fx: { players: 4, chem: 3 } }, { id: 'wait', label: 'Ask them to wait until he has graduated.', reply: 'He was a little disappointed. His mother was very grateful.', fx: { players: 1.5, ad: 2 } }] } },
    good: { title: 'The coach who came back', body: 'A year after the phone stopped ringing, {t} finished with a winning record and a coach nobody is laughing at.' }, bad: { title: 'The second act stalls', body: 'The season was supposed to prove {o} wrong. It did not, at least not yet.' },
    end: (w, m) => pct(w, m.t.id) >= 0.55, goodFx: { national: 4, ads: 5, fans: 4 }, badFx: { national: -1, media: -0.5 },
  },
  {
    kind: 'homecoming',
    start: (w, m) => (m.u.almaMaterId === m.t.id && w.season - m.u.hired <= 2 ? {} : null),
    open: { title: 'Home again', body: 'The coach at {t} once walked to class here. The people who remember it are buying season tickets.' },
    first: { after: '10-20', title: 'Your old coach left something for you', who: 'The equipment manager, holding a box', says: '"He said to give you this if you ever got the job. It has been in the closet for years."', options: [
      { id: 'open', label: 'Open it in front of the team.', reply: 'It was a whistle and a list of rules in pencil. The players read them out loud.', fx: { chem: 3.5, fans: 2 } },
      { id: 'desk', label: 'Put it on the shelf and leave it closed.', reply: 'Everybody who comes into your office asks about the box.', fx: { media: 2, fans: 1 } }] },
    then: {
      open: { after: '01-25', title: 'The alumni want the old uniforms back', who: 'Eleven former players in one conference room', says: '"One game. The old colors. We will fill the lower bowl ourselves."', options: [
        { id: 'yes', label: 'One game, and I get to wear the old jacket.', reply: 'The jacket did not fit. Nobody has ever cheered a jacket louder.', fx: { fans: 5, boosters: 3 } }, { id: 'no', label: 'This team should have its own look.', reply: 'Your players appreciated that. The conference room did not.', fx: { players: 3, boosters: -3 } }] },
      desk: { after: '01-25', title: 'A writer found out what is in the box', who: 'The local beat writer', says: '"I know what it is. I will hold it if you want to tell it yourself."', options: [
        { id: 'tell', label: 'Tell the story yourself.', reply: 'It ran on a Sunday. Three generations of players called the office.', fx: { fans: 4, media: 3, boosters: 2 } }, { id: 'keep', label: 'Ask them to let it go.', reply: 'They let it go. You owe one now.', fx: { media: 1.5 } }] } },
    good: { title: 'You can go home again', body: '{t} brought back one of its own, and the building has not been this loud in years.' }, bad: { title: 'Home is harder than it looks', body: 'Everybody at {t} wants it to work. That is what makes the losing so quiet.' },
    end: (w, m) => pct(w, m.t.id) >= 0.52, goodFx: { fans: 6, boosters: 3 }, badFx: { fans: -2 },
  },
  {
    kind: 'enemy-lines',
    start: (w, m) => { const s = m.c.stops?.find((x) => x.teamId !== m.t.id && w.teams[x.teamId] && isRival(w, x.teamId, m.t.id) && w.season - (x.to ?? w.season) <= 4); return s ? { otherId: s.teamId } : null; },
    open: { title: 'Across enemy lines', body: 'You used to work for {o}. Now you coach {t}. Both fan bases have an opinion about that, and neither is quiet.' },
    first: { after: '11-20', title: 'Your own fans are not sure about you', who: 'The head of the student section', says: '"No offense, but there is a picture of you in their colors in every group chat on campus."', options: [
      { id: 'burn', label: 'Hand over the old shirt for the bonfire.', reply: 'It burned for eleven seconds. They sang for an hour.', fx: { fans: 6, rivals: -8, ad: -1 }, opp: -8 },
      { id: 'proud', label: 'Tell them you gave that school everything you had, and now they get it.', reply: 'It took a second, and then somebody started clapping.', fx: { fans: 2.5, coaches: 2, rivals: 2 } }] },
    then: {
      burn: { after: '01-15', title: 'Your old school made a video', who: 'Your social media director', says: '"It is nine minutes of you praising them. It has two million views. Do we answer?"', options: [
        { id: 'laugh', label: 'Share it and rate your own haircut.', reply: 'You gave it a four. It took all the air out of it.', fx: { fans: 4, media: 3, rivals: 1 } }, { id: 'hit', label: 'Answer it on the scoreboard.', reply: 'The players printed that too. No pressure.', fx: { chem: 3, rivals: -3 } }] },
      proud: { after: '01-15', title: 'A player from your old school wants to visit', who: 'Your recruiting coordinator', says: '"He is not in the portal. He just wants to know if you will still talk to him in the spring."', options: [
        { id: 'no', label: 'Tell him to finish his season, and mean it.', reply: 'His coach heard what you said. That does not happen often in this business.', fx: { coaches: 4, ads: 1 }, opp: 8 }, { id: 'yes', label: 'Say the door is always open.', reply: 'It was friendly. It was also about a foot over the line.', fx: { recruits: 2, coaches: -3 }, opp: -10 }] } },
    good: { title: 'The one they let get away', body: '{t} beat {o} this season. The coach on the winning side did not say a word about it, and did not have to.' }, bad: { title: 'They still have the last laugh', body: '{o} will tell you it does not think about its old coach at all. It has mentioned this several times.' },
    end: (w, m, s) => beatThem(w, m.t.id, s.otherId), goodFx: { fans: 6, national: 2, rivals: -3 }, badFx: { fans: -2.5 },
  },
  {
    kind: 'old-boss',
    start: (w, m) => { const foe = Object.values(w.teams).find((t) => t.id !== m.t.id && t.headCoachId && t.headCoachId === m.c.mentorId && playsThem(w, m.t.id, t.id)) ?? Object.values(w.teams).find((t) => t.id !== m.t.id && w.coaches[t.headCoachId]?.mentorId === m.c.id && playsThem(w, m.t.id, t.id)); return foe ? { otherId: foe.id } : null; },
    open: { title: 'Teacher and student, same schedule', body: '{t} and {o} play this season. The two head coaches once shared an office and a coffee maker.' },
    first: { after: '11-15', title: 'The network wants the two of you on camera together', who: 'A television producer', says: '"Side by side, two chairs, old stories. It would run right before the tip."', options: [
      { id: 'yes', label: 'Do it, and bring the embarrassing photographs.', reply: 'You brought four. So did the other chair.', fx: { media: 3, fans: 2, national: 1.5 }, opp: 8 },
      { id: 'no', label: 'After the game. Not before.', reply: 'You got a text later that said "I was hoping you would say no."', fx: { players: 1.5, coaches: 1 }, opp: 2 }] },
    then: {
      yes: { after: '01-08', title: 'An old playbook turns up', who: 'Your video coordinator', says: '"There is a drawer full of the old sets. The names are the same. They still call it the same way."', options: [
        { id: 'use', label: 'Teach our guys every call.', reply: 'It will work exactly once.', fx: { chem: 2, staff: 2, coaches: -1.5 }, opp: -7 }, { id: 'call', label: 'Call and say you have the book.', reply: 'There was a long laugh, and then every name got changed.', fx: { coaches: 3 }, opp: 9 }] },
      no: { after: '01-08', title: 'Somebody is stirring the pot', who: 'A columnist who should know better', says: '"I hear you left on bad terms. I hear you were told you would never run your own team."', options: [
        { id: 'deny', label: 'Say it never happened.', reply: 'It ran anyway, with your denial in the ninth paragraph.', fx: { media: -1, coaches: 1.5 }, opp: 4 }, { id: 'true', label: 'Say it did, and it helped.', reply: 'It was the best line of the winter. You got a call about it.', fx: { media: 3, national: 1.5, fans: 2 }, opp: -5 }] } },
    good: { title: 'The handshake lasted a little longer', body: '{t} got past {o} this season. Two old friends stood at half court until the lights went down.' }, bad: { title: 'One more lesson', body: '{o} still has the upper hand on {t}. "I taught you that," somebody was heard to say.' },
    end: (w, m, s) => beatThem(w, m.t.id, s.otherId), goodFx: { national: 2, fans: 3 }, badFx: { coaches: 1 },
  },
  {
    kind: 'hot-seat',
    start: (_w, m) => (m.u.security < 34 && _w.season > m.u.hired ? {} : null),
    open: { title: 'A season with a clock on it', body: 'Nobody at {t} will say it out loud. Everybody at {t} is saying it quietly. This is the year.' },
    first: { after: '11-25', title: 'Your players know', who: 'Your captain, standing in the doorway', says: '"The guys are reading the stuff. They want to know if they should be worried. I want to know too."', options: [
      { id: 'truth', label: 'Tell the team exactly where things stand.', reply: 'You said it plainly. Nobody moved for a while, and then somebody turned the lights on in the gym.', fx: { players: 4, chem: 4 } },
      { id: 'shield', label: 'Tell him that is your job to worry about.', reply: 'He nodded. He did not look less worried.', fx: { ad: 1.5, players: -0.5 } }] },
    then: {
      truth: { after: '02-05', title: 'They made shirts', who: 'Your equipment manager', says: '"The players paid for them. They have your old high school number on the back. They want to wear them in warmups."', options: [
        { id: 'wear', label: 'Let them wear the shirts.', reply: 'The cameras found them in about four seconds.', fx: { chem: 3, fans: 4, ad: -2, media: 2 } }, { id: 'fold', label: 'Thank them, and ask them to keep it in the locker room.', reply: 'They wore them under their jerseys. You found out later.', fx: { players: 3, ad: 2 } }] },
      shield: { after: '02-05', title: 'A donor offers to settle it', who: 'A donor with a corner table', says: '"I can make a call. You would have two more years by breakfast. You would also owe me one."', options: [
        { id: 'take', label: 'Take the help.', reply: 'The call was made. The favor will be too.', fx: { security: 7, ad: -3, boosters: 2 } }, { id: 'pass', label: 'Say you would rather win.', reply: 'The donor picked up the check and looked at you a little differently.', fx: { boosters: 1.5, national: 1 } }] } },
    good: { title: 'They were ready to move on. Then this happened', body: '{t} finished strong, and the search committee has gone back to being a rumor.' }, bad: { title: 'Out of time at {t}?', body: 'The season is over, and the only question left is who says it first.' },
    end: (w, m) => pct(w, m.t.id) >= 0.54, goodFx: { security: 9, national: 3, fans: 4 }, badFx: { fans: -2 },
  },
  {
    kind: 'farewell',
    start: (_w, m) => (m.u.called.farewell ? {} : null),
    open: { title: 'One last trip around the league', body: 'The coach at {t} says this is the final season. Every gym on the schedule has started planning a gift.' },
    first: { after: '11-18', title: 'The gifts are getting out of hand', who: 'Your operations director', says: '"We have three rocking chairs, a canoe and a goat. The goat needs an answer today."', options: [
      { id: 'goat', label: 'Keep the goat.', reply: 'The goat has a jersey, a parking spot and better press than you.', fx: { fans: 5, media: 4, players: 1 } },
      { id: 'give', label: 'Send everything to the children\'s hospital auction.', reply: 'The canoe alone paid for a new playroom.', fx: { fans: 3, national: 3, ad: 2 } }] },
    then: {
      goat: { after: '02-10', title: 'Who should be next?', who: 'Your athletic director, over a sandwich', says: '"I would never ask in public. I am asking now. Whose name do I write down?"', options: [
        { id: 'staff', label: 'Somebody from my staff.', reply: 'You said the name. It was written down twice.', fx: { staff: 6, ad: 1 } }, { id: 'open', label: 'Hire the best person you can find.', reply: 'It was a generous answer. Your staff heard about it.', fx: { ad: 3, staff: -4 } }] },
      give: { after: '02-10', title: 'The last home game', who: 'Two hundred former players, all calling at once', says: '"We are all coming. Every one of us who can still walk. Where do you want us?"', options: [
        { id: 'floor', label: 'On the floor, with the team.', reply: 'It took twenty minutes to clear the court. Nobody minded.', fx: { fans: 5, players: 3, boosters: 3 } }, { id: 'stands', label: 'In the stands. It is about the team on the floor.', reply: 'They stood the entire game.', fx: { players: 4, chem: 3 } }] } },
    good: { title: 'A proper goodbye', body: 'The last season at {t} ended with more wins than losses, and with everybody standing.' }, bad: { title: 'The ending nobody writes', body: 'The last season at {t} was a hard one. The building was full anyway.' },
    end: (w, m) => pct(w, m.t.id) >= 0.5, goodFx: { national: 4, fans: 5 }, badFx: { fans: 2 },
  },
  {
    kind: 'underdog',
    start: (w, m) => { const order = w.press?.preseason?.season === w.season ? w.press.preseason.conf[m.t.conferenceId] : undefined; return order && order.length >= 8 && order.indexOf(m.t.id) >= order.length - 3 ? {} : null; },
    open: { title: 'Picked to lose', body: 'The preseason poll has {t} near the bottom of the league. Somebody cut it out and taped it to the locker room door.' },
    first: { after: '11-15', title: 'A sign maker has an idea', who: 'A local sign shop owner', says: '"I can put the preseason poll on a billboard. Right across from the arena. Free of charge."', options: [
      { id: 'yes', label: 'Do it. Make the numbers big.', reply: 'You can see it from the practice gym. That was the point.', fx: { fans: 3, chem: 3, ad: -0.5 } },
      { id: 'no', label: 'We do not need a billboard.', reply: 'He put up one that says "They said no." It is somehow better.', fx: { players: 1, fans: 2, media: 1.5 } }] },
    then: {
      yes: { after: '01-20', title: 'The other coaches have seen the billboard', who: 'A friend in the league', says: '"They are getting tired of hearing about it. You know they are going to take it out on you, right?"', options: [
        { id: 'more', label: 'Good. Add the standings.', reply: 'The sign shop changes the numbers every Monday now.', fx: { fans: 4, rivals: -3, chem: 1.5 } }, { id: 'down', label: 'Take it down before somebody uses it.', reply: 'The players kept a piece of it.', fx: { coaches: 2.5, players: 1 } }] },
      no: { after: '01-20', title: 'Your players want to talk about belief', who: 'Two of your quietest players', says: '"We think you are waiting for us to be bad. We are not going to be."', options: [
        { id: 'raise', label: 'Raise the goal on the whiteboard, right then.', reply: 'You handed one of them the marker.', fx: { players: 4, chem: 3, security: -1 } }, { id: 'calm', label: 'Tell them you like where they are.', reply: 'They were hoping for the marker.', fx: { players: 0.5, ad: 1 } }] } },
    good: { title: 'Nobody saw this coming, except them', body: '{t} was picked near the bottom and did not stay there. The poll is still on the door.' }, bad: { title: 'The voters were right, this time', body: '{t} finished about where everyone said it would. The clipping came down in March.' },
    end: (w, m) => pct(w, m.t.id) >= 0.55, goodFx: { national: 4, fans: 6, recruits: 2 }, badFx: {},
  },
  {
    kind: 'builder',
    start: (w, m) => (w.season - m.u.hired >= 4 && m.u.hired > 0 && m.t.prestige < 60 && !(w.press?.stories ?? []).some((s) => s.kind === 'builder' && s.teamId === m.t.id) ? {} : null),
    open: { title: 'What a long time in one place looks like', body: 'Coaches move on from {t}. This one did not. A national writer has asked for a week on campus to find out why.' },
    first: { after: '10-28', title: 'A writer is moving in for a week', who: 'A national writer with one bag', says: '"I want the practices nobody watches. And I want to know why you turned down the others."', options: [
      { id: 'open', label: 'Give them a key.', reply: 'They were at the six in the morning workout. They looked terrible, and they were smiling.', fx: { media: 4, national: 2 } },
      { id: 'part', label: 'Practices, yes. My reasons are mine.', reply: 'The piece had a whole paragraph about the closed door.', fx: { media: 1, players: 1 } }] },
    then: {
      open: { after: '01-30', title: 'The town wants to do something', who: 'The mayor', says: '"We are thinking about a street. It is a short street. It goes to the arena."', options: [
        { id: 'team', label: 'Name it after the teams, not after me.', reply: 'It has the names of every player on it now. It is not that short anymore.', fx: { fans: 5, players: 3 } }, { id: 'me', label: 'I would be honored.', reply: 'You drive on it every morning. You have already gotten a ticket on it.', fx: { fans: 4, media: 1 } }] },
      part: { after: '01-30', title: 'Your first team wants a reunion', who: 'The captain of your first team here', says: '"We were awful. We would like to come back and be cheered anyway."', options: [
        { id: 'yes', label: 'Halftime, next home game.', reply: 'They got a longer ovation than they ever did when they were playing.', fx: { fans: 4, players: 2, boosters: 1.5 } }, { id: 'private', label: 'Dinner at my house instead.', reply: 'Nobody left until two in the morning.', fx: { players: 2, coaches: 1, recruits: 1.5 } }] } },
    good: { title: 'The place that one coach built', body: '{t} is good again, and it is not an accident. It took years, and somebody stayed for all of them.' }, bad: { title: 'The long road at {t}', body: 'It was not the year {t} hoped for. The coach was in the gym the next morning, same as always.' },
    end: (w, m) => pct(w, m.t.id) >= 0.55, goodFx: { national: 5, fans: 4, ads: 3 }, badFx: { fans: 1 },
  },
];

const varsOf = (world: World, s: Storyline) => ({ t: schoolName(world, s.teamId), o: s.otherId ? schoolName(world, s.otherId) : 'the old school' });
const put = (t: string, v: Record<string, string>) => t.replace(/\{(\w+)\}/g, (_m, k: string) => v[k] ?? '');
const dayIn = (season: number, md: string) => `${md >= '07-01' ? season : season + 1}-${md}`;
const mineOf = (world: World): Mine | null => { const x = me(world); return x ? { ...x, c: world.coaches[x.u.coachId] } : null; };

export function storyDay(world: World, day: string): void {
  const m = ensureMedia(world);
  const x = mineOf(world);
  if (!x) { m.stories.forEach((s) => { s.done ??= 'bad'; }); return; }
  const cal = seasonCalendar(world.season);
  const live = m.stories.find((s) => !s.done);
  if (!live) {
    // One a year at most, and only when your situation fits.
    if (day !== `${world.season}-10-18` && day !== `${world.season}-11-05`) return;
    if (m.stories.some((s) => s.season === world.season)) return;
    const rng = new Rng(`arc:${world.seed}:${day}`);
    const seen = (k: StoryKind) => m.stories.filter((s) => s.kind === k && world.season - s.season < 4).length;
    const open = ARCS.map((a) => ({ a, s: seen(a.kind) ? null : a.start(world, x) })).filter((y) => y.s);
    const pick = open.find((y) => y.a.kind === 'farewell') ?? (open.length && rng.chance(0.75) ? rng.pick(open) : null);
    if (!pick) return;
    const s: Storyline = { id: m.nextId++, kind: pick.a.kind, season: world.season, started: day, stage: 0, teamId: x.t.id, ...(pick.s!.otherId ? { otherId: pick.s!.otherId } : {}) };
    m.stories.push(s);
    const v = varsOf(world, s);
    tell(world, { scope: 'national', topic: 'story', title: put(pick.a.open.title, v), body: put(pick.a.open.body, v), teamIds: [x.t.id, ...(s.otherId ? [s.otherId] : [])], you: true, big: true, inbox: true });
    return;
  }
  if (live.teamId !== x.t.id) { live.done = 'bad'; return; }
  const arc = ARCS.find((a) => a.kind === live.kind)!;
  if (live.season === world.season && !x.u.scenes.some((s) => s.kind === 'x-story')) {
    const beat = live.stage === 0 ? arc.first : live.stage === 2 && live.branch ? arc.then[live.branch] : null;
    if (beat && day >= dayIn(world.season, beat.after) && day <= addDays(dayIn(world.season, beat.after), 20)) {
      const before = x.u.scenes.length;
      pushScene(world, { kind: 'x-story', title: beat.title, data: { story: live.id, stage: live.stage } });
      if (x.u.scenes.length > before) live.stage++;
    }
  }
  const over = day > cal.selectionSunday && !world.seasonState!.games.some((g) => !g.result && (g.homeId === x.t.id || g.awayId === x.t.id));
  if (over || live.season < world.season) {
    const good = arc.end(world, x, live);
    live.done = good ? 'good' : 'bad';
    applyFx(world, good ? arc.goodFx : arc.badFx);
    const v = varsOf(world, live);
    const e = good ? arc.good : arc.bad;
    tell(world, { scope: 'national', topic: 'story', title: put(e.title, v), body: put(e.body, v), teamIds: [x.t.id], you: true, big: true, inbox: true });
    if (good) x.u.timeline.push({ day, text: put(e.title, v) });
  }
}
const beatOf = (world: World, p: PendingScene): { s?: Storyline; b?: Beat } => {
  const s = ensureMedia(world).stories.find((y) => y.id === Number(p.data?.story));
  const arc = s && ARCS.find((a) => a.kind === s.kind);
  return { s, b: arc && (Number(p.data?.stage) === 0 ? arc.first : arc.then[s!.branch ?? '']) };
};
export function storyScene(world: World, p: PendingScene): { place: string; says: string; options: SceneOption[] } {
  const { s, b } = beatOf(world, p);
  if (!s || !b) return { place: 'The moment has passed.', says: '"Never mind."', options: [{ id: 'ok', label: 'Move on.' }] };
  const v = varsOf(world, s);
  return { place: put(b.who, v) + '.', says: put(b.says, v), options: b.options.map((o) => ({ id: o.id, label: o.label })) };
}
export function answerStory(world: World, p: PendingScene, id: string): string {
  const { s, b } = beatOf(world, p);
  const o = b?.options.find((y) => y.id === id);
  if (!s || !o) return '';
  if (Number(p.data?.stage) === 0) s.branch = id;
  s.stage++;
  applyFx(world, o.fx);
  if (o.opp && s.otherId) { moveBond(world, hcOf(world, s.otherId)?.id, o.opp); if (o.opp < -5) stir(world, s.teamId, s.otherId, 4, 'The story of the season made it worse.'); }
  return o.reply;
}

// ---------------- controversies (13.17) ----------------

const STORMS: { kind: string; text: string; title: string; body: string }[] = [
  { kind: 'video', text: 'the practice video', title: 'A video from practice is going around', body: 'It is forty seconds long. You are very loud in it. It does not show what happened before.' },
  { kind: 'parent', text: 'the letter from the parent', title: 'A parent\'s letter gets out', body: 'It is three pages about playing time and one page about you. It was sent to the president, and then to everybody.' },
  { kind: 'plane', text: 'the charter flight', title: 'Questions about a charter flight', body: 'The team flew to a game two hours away by bus. A state senator has asked how much it cost.' },
  { kind: 'chat', text: 'the team group chat', title: 'Screenshots from the team chat leak', body: 'Most of it is jokes. Two of the messages are not. Nobody knows who sent the pictures out.' },
  { kind: 'trainer', text: 'how you handle injuries', title: 'A former player questions how injuries were handled', body: 'He says he was asked to play hurt. The school says it followed the doctors.' },
  { kind: 'camp', text: 'the summer camp money', title: 'Where did the camp money go?', body: 'A reporter asked for the summer camp records. The answer took three weeks, which became the story.' },
];
const OTHER_STORMS = ['{t} players and staff are at odds over practice hours, according to people close to the team. The school calls it a misunderstanding.', 'A leaked memo shows {t} wants bigger donors to have a say in the schedule. Nobody at the school will say who wrote it.', 'Two {t} players argued on the bench, and the cameras caught all of it. The coach called it "a family dinner."', '{t} is looking into a fight at an off-campus party. The school says it takes the matter seriously.', '{t} canceled its media availability for the third time this month. The reporters came anyway and interviewed the mascot.', 'Boosters at {t} paid for a billboard about the head coach. It was not a compliment.'];

export function storm(world: World, day: string, kind: string, text: string, days: number): void { ensureMedia(world).storm = { text, until: addDays(day, days), kind }; }

export function stormDay(world: World, day: string, rng: Rng): void {
  const m = ensureMedia(world);
  const x = me(world);
  const cal = seasonCalendar(world.season);
  if (m.storm && m.storm.until < day) delete m.storm;
  if (weekday(day) === 4 && day > cal.opening && day < cal.title && rng.chance(0.2)) {
    // Invented trouble only lands on programs with invented coaches.
    const ts = Object.values(world.teams).filter((t) => t.level === 'D1' && t.id !== x?.t.id && world.coaches[t.headCoachId] && !world.coaches[t.headCoachId].real && t.prestige > 25);
    if (ts.length) { const near = ts.filter((t) => t.conferenceId === homeTeam(world)?.conferenceId); const t = rng.pick(near.length && rng.chance(0.5) ? near : ts); tell(world, { scope: 'national', topic: 'controversy', title: `Trouble at ${schoolName(world, t.id)}`, body: line(world, 'storm-o', OTHER_STORMS, rng, { t: schoolName(world, t.id) }), teamIds: [t.id] }); t.fanMood = clamp(t.fanMood - 2, 5, 95); }
  }
  if (!x) return;
  // Something your players did may already be in the paper.
  const seen = Number(x.u.worked.stormSeen ?? 0);
  const trouble = x.u.worked.trouble ?? 0;
  if (trouble < seen) x.u.worked.stormSeen = trouble;
  if (trouble > seen) { x.u.worked.stormSeen = trouble; if (!m.storm && rng.chance(0.6)) { storm(world, day, 'trouble', 'your player getting in trouble', 9); moveRep(world, 'recruits', -1); } }
  if (m.storm) { if (weekday(day) === 1 && m.storm.kind !== 'trouble') applyFx(world, { recruits: -0.8, ad: -0.6 }); return; }
  if (weekday(day) === 2 && day > `${world.season}-10-10` && day < cal.selectionSunday && rng.chance(0.012 + Math.max(0, 45 - m.rep.media) * 0.0008) && !x.u.scenes.some((s) => s.kind === 'x-storm')) {
    const i = Number(line(world, 'storm-me', STORMS.map((_, k) => String(k)), rng));
    const s = STORMS[i];
    storm(world, day, s.kind, s.text, rng.int(12, 24));
    tell(world, { scope: 'local', topic: 'controversy', title: s.title, body: s.body, teamIds: [x.t.id], you: true, big: true });
    applyFx(world, { fans: -1.5, ad: -2, recruits: -1 });
    pushScene(world, { kind: 'x-storm', personId: x.t.adId, title: s.title, data: { n: i } });
  }
}
export function stormScene(_world: World, p: PendingScene): { place: string; says: string; options: SceneOption[] } {
  const s = STORMS[Number(p.data?.n ?? 0)] ?? STORMS[0];
  return { place: 'Your athletic director shut the door and turned a phone around so you could see it.', says: `"${s.body} I need to know what we are saying, and I need to know in ten minutes."`, options: [{ id: 'front', label: 'I will go out there and answer everything.' }, { id: 'quiet', label: 'We say nothing. It will be gone by Friday.' }, { id: 'deny', label: 'It is not what it looks like, and I want a correction.' }, { id: 'players', label: 'Let the captains speak for the team.' }] };
}
export function answerStorm(world: World, _p: PendingScene, id: string, rng: Rng): string {
  const m = ensureMedia(world);
  const x = me(world);
  if (!x) return '';
  const c = world.coaches[x.u.coachId];
  const trust = x.t.program?.trust ?? 50;
  const day = dayKey(world.date);
  if (id === 'front') { const ok = rng.chance(clamp(0.35 + c.skills.media / 30, 0.3, 0.95)); if (ok) { delete m.storm; applyFx(world, { media: 4, ad: 3, fans: 2 }); return 'Forty minutes, no notes. By the end they were asking about Saturday\'s game.'; } if (m.storm) m.storm.until = addDays(day, 16); applyFx(world, { media: 1, ad: -2 }); return 'You answered everything, including two things nobody had asked. There are new stories now.'; }
  if (id === 'quiet') { if (rng.chance(0.5)) { if (m.storm) m.storm.until = addDays(day, 4); return 'By Friday somebody else was in trouble.'; } applyFx(world, { media: -3, ad: -1.5, recruits: -1.5 }); return 'It was not gone by Friday. It had a name by Friday.'; }
  if (id === 'deny') { if (rng.chance(0.4)) { delete m.storm; applyFx(world, { fans: 4, media: -2, ad: 1 }); return 'They ran a correction on page eleven. Your fans ran it on page one.'; } applyFx(world, { media: -5, ad: -3 }); return 'The reporter had the rest of it saved for exactly this moment.'; }
  if (rng.chance(clamp(trust / 90, 0.1, 0.95))) { delete m.storm; applyFx(world, { players: 3, chem: 4, media: 2, ad: 2, fans: 2 }); return 'Your captains stood up without being asked twice. Nobody wrote anything after that.'; }
  applyFx(world, { players: -3, chem: -4, media: -1 }); return 'Your captain got to the podium and paused for a long time. The pause was the headline.';
}
export const storyNow = (world: World): Storyline | undefined => world.press?.stories.find((s) => !s.done);
export function storyLine(world: World, s: Storyline): { title: string; body: string } { const a = ARCS.find((y) => y.kind === s.kind)!; const v = varsOf(world, s); const e = s.done ? (s.done === 'good' ? a.good : a.bad) : a.open; return { title: put(e.title, v), body: put(e.body, v) }; }
