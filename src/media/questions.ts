import type { PresserKind } from '../core/types';
import type { Fx } from './fx';

/** Every question the press can ask you (13.04-13.06, 13.18, 13.22), and what your answers do. Effects are never shown. */

export interface Ctx {
  won?: boolean; margin: number; ranked: boolean; oppRanked: boolean; rival: boolean; streak: number; early: boolean; late: boolean; winPct: number; hot: boolean; hurt: boolean; star: boolean; kid: boolean;
  techs: boolean; storm: boolean; ot: boolean; upset: boolean; postseason: boolean; portal: boolean; bubble: boolean; realign: boolean; friend: boolean; foe: boolean; level: string; ban: boolean; inField: boolean; tenure: number; title: boolean;
}
export interface Answer {
  a: string; r: string; fx: Fx;
  /** What the headline says, when they use it. */
  h?: string;
  bet?: 'guarantee';
  /** Effect on the opposing coach, the featured player, or the person asking. */
  opp?: number; star?: number; ask?: number;
}
export interface Question { id: string; k: PresserKind[]; if?: (c: Ctx) => boolean; w?: number; q: string[]; o: Answer[] }

export const QUESTIONS: Question[] = [
  // ---- before games ----
  { id: 'pre-opp', k: ['pregame'], q: ['What do you see when you watch {opp}?', 'What worries you about {opp}?', 'You have had some time with the film. What stands out about {opp}?'], o: [
    { a: 'They are well coached, and they do not beat themselves.', r: 'Pens moved for about two seconds and then stopped.', fx: { coaches: 1.5, media: -0.4 }, opp: 3 },
    { a: 'If we play our game, I like our chances against anybody.', r: 'That one will be on the radio by dinner.', fx: { fans: 1.5, chem: 0.8 }, h: '"I like our chances against anybody"' },
    { a: 'They are bigger than us, and I have not slept.', r: 'People laughed. Your center did not.', fx: { media: 1.8, players: -1 } },
    { a: 'We are winning that game.', r: 'Every head in the room came up at once.', fx: { fans: 3, chem: 1.5, rivals: -2, media: 1.5 }, h: '"We are winning that game"', bet: 'guarantee', opp: -6 }] },
  { id: 'pre-rival', k: ['pregame'], if: (c) => c.rival, w: 5, q: ['What does this rivalry mean to you?', 'You have heard what people around here say about {opp}. Do you feel it too?', 'Is this just another game?'], o: [
    { a: 'It is one game. It counts the same as the others.', r: 'You could feel the town\'s disappointment through the wall.', fx: { fans: -2.5, ad: 0.5 }, h: '"It is one game"' },
    { a: 'I hated them before I got here. Now I get paid for it.', r: 'The student paper has its front page.', fx: { fans: 4, rivals: -5, coaches: -0.8 }, h: '"Now I get paid for it"', opp: -5 },
    { a: 'It matters to the people in this town, so it matters to me.', r: 'An older man in the back nodded and wrote it down word for word.', fx: { fans: 2.6, ad: 1, rivals: 0.5 }, h: '"It matters to me"' },
    { a: 'Ask my players. They grew up in this.', r: 'So they did. Your players had plenty to say.', fx: { players: 1.6, media: 1, rivals: -1 } }] },
  { id: 'pre-ranked', k: ['pregame'], if: (c) => c.oppRanked && !c.ranked, w: 4, q: ['They are ranked and you are not. Does that change anything?', 'Nobody outside this building is picking you. Did you notice?'], o: [
    { a: 'We read everything. Thank you for the help.', r: 'It was on the locker room wall within the hour.', fx: { chem: 2.5, media: -0.6, fans: 1 }, h: '"We read everything"' },
    { a: 'They earned that number. We have to earn ours.', r: 'A clean answer. Your athletic director liked it.', fx: { ad: 1.2, coaches: 1, players: 0.4 }, opp: 2 },
    { a: 'Rankings are for people who do not have practice today.', r: 'Two of the writers are voters. They laughed, a little.', fx: { fans: 1.4, media: -1.2, national: 0.5 }, h: '"Rankings are for people who do not have practice"' }] },
  { id: 'pre-favorite', k: ['pregame'], if: (c) => c.ranked && !c.oppRanked, w: 3, q: ['Is there a danger of looking past this one?', 'You are supposed to win this. How do you keep them awake?'], o: [
    { a: 'If they look past anybody, they will be looking at it from the bench.', r: 'Word got back to the players before you did.', fx: { players: -0.8, chem: 1, ad: 0.8 } },
    { a: 'We respect everybody we play, and I mean that.', r: 'Nobody wrote it down, which was the point.', fx: { coaches: 1.2, media: -0.5 }, opp: 2 },
    { a: 'Honestly, we should win by a lot.', r: 'The visiting team\'s bus had that quote taped to the dashboard.', fx: { fans: 1.4, rivals: -2, coaches: -1.5, media: 1.5 }, h: '"We should win by a lot"', opp: -7 }] },
  { id: 'pre-star', k: ['pregame'], if: (c) => c.star, q: ['How much of this comes down to {star}?', 'Is {star} ready for this?'], o: [
    { a: 'He is the best player in this league, and I would not trade him.', r: '{star} pretended he had not heard. He had.', fx: { players: -0.5, recruits: 0.8 }, h: '"The best player in this league"', star: 6 },
    { a: 'We have never been about one guy.', r: 'The bench liked that one. {star} was quieter at practice.', fx: { chem: 1.6 }, star: -3 },
    { a: 'He knows what I expect of him, and he expects more.', r: '{star} grinned when he read it.', fx: { players: 0.6 }, star: 2 }] },
  { id: 'pre-hurt', k: ['pregame'], if: (c) => c.hurt, w: 3, q: ['Any update on the injuries?', 'Who is available?'], o: [
    { a: 'You will find out when we do.', r: 'Six people sighed at the same time.', fx: { media: -1.6 }, ask: -3 },
    { a: 'I will tell you exactly who is out, and it hurts.', r: 'They thanked you. The other bench will too.', fx: { media: 2, fans: 0.4 }, ask: 3 },
    { a: 'Next man up. That is why they all practice.', r: 'You have said it before. So has every coach since 1910.', fx: { players: 0.8, media: -0.3 } }] },
  { id: 'pre-foe', k: ['pregame', 'radio'], if: (c) => c.foe, w: 5, q: ['You and the coach at {opp} do not send each other cards. What is the story there?', 'People say you and their coach are not friends. Is that fair?'], o: [
    { a: 'We are fine. We are both busy.', r: 'Nobody in the room believed you, and nobody could prove it.', fx: { coaches: 0.8 }, opp: 3 },
    { a: 'You would have to ask him what he told people about me.', r: 'They did ask him. That was the start of a long afternoon.', fx: { media: 2.2, coaches: -2, fans: 1.6 }, h: '"Ask him what he told people about me"', opp: -12 },
    { a: 'He can coach. I will give him that, and only that.', r: 'It was the "only that" that made the papers.', fx: { media: 1.4, fans: 1, coaches: -0.5 }, h: '"I will give him that, and only that"', opp: -3 }] },
  { id: 'pre-friend', k: ['pregame'], if: (c) => c.friend, w: 4, q: ['You and the coach at {opp} go way back. Is it hard to play him?'], o: [
    { a: 'I love the man. I would like to beat him by thirty.', r: 'He sent you the clip with a laughing face.', fx: { media: 1.4, fans: 1 }, opp: 4, h: '"I love the man. I would like to beat him by thirty"' },
    { a: 'It is the worst night of the year. One of us goes home sick.', r: 'It was honest, and it read that way.', fx: { media: 1.2, coaches: 1.2 }, opp: 5 },
    { a: 'I am not doing the friendship story today.', r: 'They did it without you.', fx: { media: -1 }, opp: -2, ask: -2 }] },
  { id: 'pre-post', k: ['pregame', 'selection'], if: (c) => c.postseason, w: 4, q: ['What have you told them about playing in March?', 'Win or go home. Do you coach it differently?'], o: [
    { a: 'I told them to have fun. I am the one who is supposed to be nervous.', r: 'Your seniors told the same story an hour later, with an impression of you.', fx: { chem: 2, media: 1.2 } },
    { a: 'I told them nobody remembers who lost in the first round.', r: 'It got very quiet, in the room and in the team hotel.', fx: { players: -1.2, chem: 0.6, media: 1 }, h: '"Nobody remembers who lost"' },
    { a: 'We do what we have done since October. The floor is the same size.', r: 'Someone checked. It is.', fx: { players: 1, ad: 0.6 } }] },

  // ---- after games ----
  { id: 'win-how', k: ['postgame', 'sideline'], if: (c) => c.won === true, q: ['What was the difference tonight?', 'How did you get that one?', 'Where did you win that game?'], o: [
    { a: 'The players. I stood there with my arms folded.', r: 'Your assistants laughed, because you had not sat down in two hours.', fx: { players: 1.4, media: 0.8 } },
    { a: 'We guarded. When we guard, we can beat people.', r: 'Your defensive coordinator texted you a heart.', fx: { staff: 1.4, players: 0.4 } },
    { a: 'We made an adjustment at halftime that I am pretty proud of.', r: 'The staff noticed the word "I."', fx: { national: 0.8, staff: -1.6, media: 0.6 } },
    { a: 'We were lucky, and I will take it.', r: 'Refreshing, said one writer. Alarming, said a donor.', fx: { media: 1.8, boosters: -0.6, players: -0.4 }, opp: 2 }] },
  { id: 'win-star', k: ['postgame', 'sideline'], if: (c) => c.won === true && c.star, w: 1.4, q: ['Tell us about {star} tonight.', 'Have you seen {star} play better?', '{star} looked like the best player on the floor. Did you expect that?'], o: [
    { a: 'He does that at practice every day. You finally got to see it.', r: 'His mother cut it out of the paper.', fx: { recruits: 0.5 }, star: 5 },
    { a: 'He was good. He also missed two box-outs that I will show him tomorrow.', r: '{star} was told before he had his shoes off.', fx: { media: 1, ad: 0.4 }, star: -1 },
    { a: 'Talk to the guys who set the screens for him.', r: 'Your big men have never liked you more.', fx: { chem: 1.8 }, star: -1 },
    { a: 'He is a pro. There, I said it.', r: 'Two agents called before midnight.', fx: { recruits: 1.4, players: -0.4, media: 1.4 }, star: 6, h: '"He is a pro"' }] },
  { id: 'win-upset', k: ['postgame', 'sideline'], if: (c) => c.won === true && c.upset, w: 6, q: ['Did you believe this could happen?', 'How big is this win for the program?', 'Where does this one rank for you?'], o: [
    { a: 'I believed it on Monday. They believed it by Wednesday.', r: 'The writers had their first paragraph.', fx: { players: 2, fans: 2.4, national: 1.2, media: 1 }, h: '"They believed it by Wednesday"' },
    { a: 'It is one win. Ask me in March.', r: 'Your players were still dancing next door while you said it.', fx: { ad: 1, fans: -0.8, media: -0.4 } },
    { a: 'People laughed at this program. Laugh now.', r: 'Someone in the hallway cheered.', fx: { fans: 4, rivals: -2.5, national: 0.8, coaches: -0.8 }, h: '"Laugh now"' }] },
  { id: 'win-ugly', k: ['postgame', 'sideline'], if: (c) => c.won === true && c.margin <= 5 && !c.upset, w: 3, q: ['Did you think you let them hang around?', 'Why was it so close?'], o: [
    { a: 'You take the wins that are ugly and frame them.', r: 'The equipment manager is looking for a frame.', fx: { fans: 1, media: 0.8 } },
    { a: 'We stopped playing with ten minutes left. That is a coaching problem.', r: 'The team heard you take it on yourself.', fx: { players: 2, ad: 0.4, media: 1 } },
    { a: 'Some of our guys thought it was over. They will run tomorrow.', r: 'They did run. They also read why.', fx: { players: -2, chem: 0.6, media: 1.2 }, h: '"They will run tomorrow"' }] },
  { id: 'win-big', k: ['postgame'], if: (c) => c.won === true && c.margin >= 25, w: 4, q: ['Did you think about calling it off sooner?', 'Some people on the other side felt you ran it up. Did you?'], o: [
    { a: 'My walk-ons practice every day. They are allowed to shoot.', r: 'Your walk-ons have made it their phone background.', fx: { players: 1.8, chem: 1.4, media: 0.5 } },
    { a: 'It is not my job to stop us from scoring.', r: 'Their coach saw the quote on the bus.', fx: { fans: 2, coaches: -2.4, rivals: -2 }, opp: -10, h: '"It is not my job to stop us"' },
    { a: 'I should have slowed it down sooner. I told their coach so.', r: 'It got back to him, and to a few others in the business.', fx: { coaches: 2.4, fans: -0.6 }, opp: 8 }] },
  { id: 'win-ot', k: ['postgame', 'sideline'], if: (c) => c.won === true && c.ot, w: 3, q: ['What did you say to them before overtime?'], o: [
    { a: 'I asked who was tired. Nobody answered, so we kept going.', r: 'It is already on a T-shirt.', fx: { fans: 2, chem: 1 }, h: '"I asked who was tired"' },
    { a: 'Nothing worth repeating in front of your mothers.', r: 'The clip got more views than the game.', fx: { media: 1.6, fans: 1, ad: -0.8 } },
    { a: 'The captains did the talking. I got out of the way.', r: 'Your captains stood a little taller at the next practice.', fx: { players: 2.2, chem: 1 } }] },
  { id: 'loss-why', k: ['postgame', 'sideline'], if: (c) => c.won === false, q: ['What went wrong?', 'How do you explain that one?', 'Where did it get away from you?'], o: [
    { a: 'I did not have them ready. That is mine.', r: 'A few players looked at the floor when they heard about it.', fx: { players: 2.2, ad: 0.6, boosters: -0.5, security: -0.4 }, h: '"That is mine"' },
    { a: 'We did not play hard, and I will not make excuses for them.', r: 'The bus ride was very long.', fx: { players: -3, fans: 1.6, media: 1.4 }, h: '"We did not play hard"' },
    { a: 'They made shots and we did not. That is most of basketball.', r: 'True, and nobody printed it.', fx: { media: -0.8 } },
    { a: 'Give them credit. They were better.', r: 'Their coach mentioned it later. He meant to thank you.', fx: { coaches: 1.8, fans: -1 }, opp: 5 }] },
  { id: 'loss-refs', k: ['postgame'], if: (c) => c.won === false && c.margin <= 8, w: 3, q: ['Did the officiating play a part?', 'What did you see on that last whistle?', 'You had a long conversation with the officials. What about?'], o: [
    { a: 'I will be writing a check if I answer that.', r: 'You did not say it. Everyone heard it.', fx: { fans: 2, media: 1.4, ad: -0.6 }, h: '"I will be writing a check"' },
    { a: 'They have a hard job, and we had chances to win.', r: 'The head of officials read it, and remembered your name.', fx: { ad: 1.2, ads: 0.8, fans: -1.2, coaches: 0.6 } },
    { a: 'That was the worst call I have seen in my life.', r: 'The league office called before you reached your car.', fx: { fans: 3.4, chem: 1.6, ad: -3, ads: -1.6 }, h: '"The worst call I have seen in my life"' }] },
  { id: 'loss-late', k: ['postgame'], if: (c) => c.won === false && c.margin <= 4, w: 4, q: ['Walk us through the last play. Is that what you drew up?', 'Why not call timeout at the end?'], o: [
    { a: 'We got the shot we wanted. It did not go in.', r: '{star} sent you a short text that night. It said thanks.', fx: { players: 1.2 }, star: 3 },
    { a: 'No. That is not what I drew.', r: 'The player who took the shot found out from his phone.', fx: { players: -2.4, media: 1.6 }, h: '"That is not what I drew"' },
    { a: 'I trusted them to play. I would do it again.', r: 'The callers hated it. The locker room did not.', fx: { players: 2.2, fans: -1.2, security: -0.3 }, h: '"I would do it again"' }] },
  { id: 'loss-bad', k: ['postgame'], if: (c) => c.won === false && c.margin >= 18, w: 4, q: ['Are you embarrassed?', 'What do you tell the people who paid to see that?'], o: [
    { a: 'Yes. And I will be here at six in the morning.', r: 'The honesty bought you a few days.', fx: { fans: 1.4, media: 1.6, players: -0.6 }, h: '"Yes"' },
    { a: 'I tell them there is a next game.', r: 'It did not calm anybody down.', fx: { fans: -1.6, media: -0.5 } },
    { a: 'I would tell them to try coaching this group for a week.', r: 'You wished you had it back before you finished saying it.', fx: { players: -5, chem: -3, media: 2, ad: -2, recruits: -1.6 }, h: '"Try coaching this group for a week"' },
    { a: 'Next question.', r: 'There were no more questions. There was a column.', fx: { media: -2.6, fans: -0.6 }, ask: -5 }] },
  { id: 'loss-streak', k: ['postgame', 'pregame', 'radio'], if: (c) => c.streak <= -3, w: 5, q: ['That is {n} losses in a row. How do you stop it?', 'Have you lost this team?', 'Are you worried about your job?'], o: [
    { a: 'I worry about my players. I do not worry about my job.', r: 'It was a good line. Whether it is true is another matter.', fx: { players: 1.8, media: 0.8 }, h: '"I do not worry about my job"' },
    { a: 'Every spot in the lineup is open. Every one.', r: 'Practice was fierce. Nobody ate together afterward.', fx: { chem: -1.6, fans: 1.6, players: -0.8 }, h: '"Every spot is open"' },
    { a: 'We are closer than it looks. Watch the next two weeks.', r: 'Your athletic director circled the date.', fx: { fans: 0.8, security: -0.6, players: 1 } },
    { a: 'If you know how, I would love to hear it.', r: 'It got a laugh, and a very long phone call from upstairs.', fx: { media: 1.2, ad: -1.8 } }] },
  { id: 'win-streak', k: ['postgame', 'radio', 'sideline'], if: (c) => c.streak >= 5 && c.won !== false, w: 3, q: ['{n} in a row. Is this team as good as it looks?', 'Has anybody in the locker room mentioned the streak?'], o: [
    { a: 'We are not talking about it, and now you have ruined it.', r: 'Everybody knocked on the nearest piece of wood.', fx: { media: 1.4, fans: 1 } },
    { a: 'I think we can beat anybody in the country.', r: 'So does everyone in the building, as of tonight.', fx: { fans: 2.4, chem: 1, national: 0.6, coaches: -0.6 }, h: '"We can beat anybody in the country"' },
    { a: 'I have a list of eleven things we are bad at.', r: 'You read four of them out loud. The players can recite the rest.', fx: { ad: 0.8, players: -0.8, media: 0.8 } }] },
  { id: 'techs', k: ['postgame'], if: (c) => c.techs, w: 8, q: ['What did you say to get the technical?', 'Did the technical help or hurt?'], o: [
    { a: 'I asked about his family.', r: 'The room fell apart. The league office did not.', fx: { media: 2, fans: 1.8, ad: -0.8 }, h: '"I asked about his family"' },
    { a: 'My players needed to know somebody was fighting for them.', r: 'They knew. Two of them told the same reporter so.', fx: { players: 2.6, chem: 1, ad: -0.6 } },
    { a: 'I lost my temper, and I should not have.', r: 'It was the right thing to say, and it was not fun.', fx: { ad: 1.8, ads: 1, fans: -0.6 } }] },
  { id: 'post-kid', k: ['postgame'], if: (c) => c.kid, q: ['The freshmen played a lot tonight. What do you see?', 'Is it hard to be patient with young players?'], o: [
    { a: 'They are going to be really good, and I get to watch.', r: 'Three recruits shared the clip.', fx: { recruits: 1.6, players: 0.6 } },
    { a: 'They are not freshmen anymore. It is time.', r: 'The older players nodded. The freshmen swallowed hard.', fx: { players: -0.4, chem: 0.6, media: 0.6 } },
    { a: 'I was patient once. It was 1997.', r: 'You will be hearing that one again.', fx: { media: 1.6, fans: 0.6, recruits: -0.6 } }] },

  // ---- the long season ----
  { id: 'day-goals', k: ['media-day', 'radio'], if: (c) => c.early, w: 3, q: ['What would make this a good season?', 'Give us a number. How many wins?', 'What should the fans expect?'], o: [
    { a: 'A banner. Anything else and we will talk about what went wrong.', r: 'Your athletic director smiled for the cameras and texted you a question mark.', fx: { fans: 3.4, security: -1.6, chem: 1, recruits: 0.8 }, h: '"A banner"' },
    { a: 'Better in March than we are today.', r: 'Every coach in the hotel gave the same answer. It is a good answer.', fx: { ad: 0.8, media: -0.5 } },
    { a: 'I expect them to be a pain to play against.', r: 'It became the team\'s motto by accident.', fx: { chem: 1.6, fans: 1.2, media: 0.6 }, h: '"A pain to play against"' },
    { a: 'Lower the ticket price and I will tell you.', r: 'The ticket office was not amused. Everybody else was.', fx: { fans: 2, ad: -1.6, media: 1.2 } }] },
  { id: 'day-picked', k: ['media-day'], w: 4, q: ['The league picked you {place}. Fair?', 'What did you think of the preseason poll? You are {place}.'], o: [
    { a: 'I voted us higher.', r: 'It got a laugh, and then somebody checked. You cannot vote for yourself.', fx: { media: 1.4, fans: 1 } },
    { a: 'I put it on the wall in the weight room.', r: 'The strength coach asked for a bigger printout.', fx: { chem: 2, fans: 1 }, h: '"I put it on the wall"' },
    { a: 'They have not seen us practice. Neither have you. That is on purpose.', r: 'The beat writers have been asking for a practice ever since.', fx: { media: -1, fans: 1.2 } },
    { a: 'It is about right, to be honest.', r: 'Your captains wanted to know what you meant by that.', fx: { players: -2, media: 1.4, security: 0.6 }, h: '"It is about right"' }] },
  { id: 'day-league', k: ['media-day', 'podcast'], q: ['Who is the best coach in this league?', 'Which gym do you hate going to?'], o: [
    { a: 'Whoever is coaching against me on a Tuesday.', r: 'Three coaches sent the same joke back.', fx: { coaches: 2, media: 0.6 } },
    { a: 'You are talking to him.', r: 'Half the room laughed. The other half wrote it down as if you meant it.', fx: { fans: 1.8, coaches: -3, media: 1.4, national: 0.6 }, h: '"You are talking to him"' },
    { a: 'I have a list, and I am not on it yet.', r: 'It was the most popular thing you said all day.', fx: { coaches: 2.6, media: 1.2, ads: 0.6 } }] },
  { id: 'day-change', k: ['media-day', 'podcast', 'one-on-one'], q: ['If you could change one rule, what would it be?', 'Is the sport better or worse than when you started?'], o: [
    { a: 'Players getting paid is the best thing to happen to it.', r: 'Your players shared it. A few donors did not.', fx: { players: 2, recruits: 2, boosters: -1, ads: -0.6 }, h: '"The best thing to happen to it"' },
    { a: 'I miss knowing my team for four years.', r: 'A lot of coaches called to say the same.', fx: { coaches: 1.8, recruits: -1.2, fans: 0.8 }, h: '"I miss knowing my team"' },
    { a: 'I would ban the phrase "at the end of the day."', r: 'At the end of the day, it was your best answer.', fx: { media: 2 } }] },
  { id: 'realign', k: ['media-day', 'radio', 'podcast', 'pregame'], if: (c) => c.realign, w: 5, q: ['Teams are moving all over the map. Is your school next?', 'What do you make of all the conference talk?'], o: [
    { a: 'I coach the team. Other people have the maps.', r: 'The people with the maps appreciated it.', fx: { ad: 1.4, ads: 1 } },
    { a: 'If somebody better calls, I hope we pick up.', r: 'Your own commissioner picked up. He was calling you.', fx: { fans: 1.4, ad: -2.4, ads: -1.4, media: 1.6 }, h: '"I hope we pick up"' },
    { a: 'I feel for the players on those planes.', r: 'It was the only answer all week that mentioned them.', fx: { players: 1.6, media: 1, recruits: 0.6 } }] },
  { id: 'bubble', k: ['pregame', 'postgame', 'radio'], if: (c) => c.bubble, w: 4, q: ['Are you a tournament team?', 'Make your case to the committee.', 'Do you look at the brackets?'], o: [
    { a: 'We are in. Print it.', r: 'The bracketologists printed it, with a question mark.', fx: { fans: 2.4, chem: 1, media: 0.8, security: -0.4 }, h: '"We are in. Print it"' },
    { a: 'My mother sends them to me. I have asked her to stop.', r: 'Your mother is now a guest on a podcast.', fx: { media: 2, fans: 1 } },
    { a: 'We have not earned it yet.', r: 'It was fair, and your seniors hated hearing it.', fx: { players: -1, ad: 0.8, media: 0.4 } }] },
  { id: 'storm', k: ['pregame', 'postgame', 'radio', 'one-on-one'], if: (c) => c.storm, w: 9, q: ['We have to ask about {storm}.', 'What do you want people to know about {storm}?'], o: [
    { a: 'I am responsible for this program. Blame starts here.', r: 'The follow-up questions were shorter than you expected.', fx: { ad: 2, media: 2.2, players: 1.4, security: -0.5 }, h: '"Blame starts here"' },
    { a: 'I cannot get into that.', r: 'They asked it four more ways.', fx: { media: -1.4, ad: 0.6 } },
    { a: 'You people love this part of the job.', r: 'They do, now.', fx: { media: -4.5, fans: 1.2, ad: -2 }, ask: -8, h: '"You people love this"' }] },
  { id: 'ban', k: ['pregame', 'media-day', 'radio', 'season-end'], if: (c) => c.ban, w: 6, q: ['How do you coach a team that cannot play in March?', 'What are you playing for this year?'], o: [
    { a: 'We are going to ruin everybody else\'s year.', r: 'It is on the front of the media guide now.', fx: { fans: 3, chem: 3, rivals: -2 }, h: '"Ruin everybody else\'s year"' },
    { a: 'They get forty minutes a few times a week. I want them to love it.', r: 'Two parents wrote to thank you.', fx: { players: 2.6, media: 1.4 } },
    { a: 'I would rather not talk about it.', r: 'It became the only thing anyone talked about.', fx: { media: -1.8, chem: -0.6 } }] },

  // ---- shows and long talks ----
  { id: 'radio-caller', k: ['radio'], q: ['A caller named Gary wants to know why you do not press more.', 'Gary is on line two again. He wants to see more zone.'], o: [
    { a: 'Gary, come to practice Thursday. Bring your shoes.', r: 'Gary came. Gary lasted four minutes. He is your biggest fan.', fx: { fans: 3, media: 1.4 } },
    { a: 'Because we would give up a hundred points, that is why.', r: 'Gary hung up. The station got eleven more calls.', fx: { fans: -0.8, media: 0.8 } },
    { a: 'That is a good thought, and we have looked at it.', r: 'The host winked at you. Gary was thrilled.', fx: { fans: 1.4 } }] },
  { id: 'radio-food', k: ['radio', 'podcast'], q: ['Best meal on the road in this league?', 'What do you eat after a loss?', 'What is in your office refrigerator?'], o: [
    { a: 'Gas station peanuts. I am not proud.', r: 'A gas station chain has sent you forty pounds of peanuts.', fx: { fans: 2, media: 1.2 } },
    { a: 'Nothing. I watch the film until it is light out.', r: 'Your assistants confirmed it, wearily.', fx: { ad: 0.8, staff: -0.8, boosters: 0.6 } },
    { a: 'There is a diner in town that has seen things.', r: 'The diner named a sandwich after you.', fx: { fans: 2.2, boosters: 0.5 } }] },
  { id: 'radio-hot', k: ['radio', 'podcast'], if: (c) => c.hot, w: 4, q: ['Your name keeps coming up for bigger jobs. Are you listening?', 'If the right school called tomorrow, would you answer?'], o: [
    { a: 'I live here. My mail comes here.', r: 'The fans exhaled. You will be reminded of it one day.', fx: { fans: 3, ad: 2, recruits: 1.4 }, h: '"I live here"' },
    { a: 'You never say never in this business.', r: 'Recruiting got harder by the time you hung up.', fx: { fans: -3, recruits: -2.4, ads: 1.4, ad: -1.4 }, h: '"Never say never"' },
    { a: 'My phone is so old I would not know how.', r: 'You got out of it. Your agent sent a thumbs up.', fx: { media: 1.4, fans: 0.4 } }] },
  { id: 'pod-why', k: ['podcast', 'one-on-one'], q: ['Why do you do this?', 'When did you know you wanted to coach?', 'What would you be doing if you were not a coach?'], o: [
    { a: 'A coach believed in me when he did not have to.', r: 'You had not planned to tell that story. It went a long way.', fx: { recruits: 2.4, media: 1.6, players: 1 }, h: '"He did not have to"' },
    { a: 'I hate losing more than I like sleeping.', r: 'It is on a poster in somebody\'s basement.', fx: { fans: 2, national: 0.6 } },
    { a: 'I would be yelling at a different group of people.', r: 'Your players confirmed this.', fx: { media: 1.6, fans: 1, recruits: -0.4 } }] },
  { id: 'pod-pro', k: ['podcast', 'one-on-one'], q: ['Would a player like the ones you coached with pick this school today?', 'How do you talk to a seventeen-year-old about money?'], o: [
    { a: 'I tell him the number and then I tell him the truth.', r: 'Two high school coaches called to say thank you.', fx: { recruits: 2.6, media: 1 }, h: '"Then I tell him the truth"' },
    { a: 'I let his people and my people do that.', r: 'It was true. It also sounded like a law firm.', fx: { recruits: -1.2 } },
    { a: 'I ask what he wants to be when he is thirty.', r: 'The president forwarded it to the faculty.', fx: { recruits: 1.2, ad: 1.6, ads: 0.8 } }] },
  { id: 'pod-old', k: ['podcast', 'one-on-one'], if: (c) => c.tenure >= 3, q: ['You have been here a while now. What have you learned?', 'What would you tell yourself on your first day here?'], o: [
    { a: 'Buy better shoes, and talk less in the second half.', r: 'It got the biggest laugh of the hour.', fx: { media: 1.6, fans: 1 } },
    { a: 'That the job is mostly listening.', r: 'Someone in your locker room said it was true, eventually.', fx: { players: 1.6, recruits: 1.2 } },
    { a: 'Not to trust anybody who says "we are a family."', r: 'Several people in the building took it personally.', fx: { media: 1.4, staff: -2, ad: -1.4 }, h: '"Not to trust anybody"' }] },
  { id: 'one-hard', k: ['one-on-one'], w: 3, q: ['There are people who say you are hard to play for. Are you?', 'What is the worst thing you have done as a coach?'], o: [
    { a: 'Yes. Ask me again when they are forty.', r: 'It ran as the headline, with a very serious photograph.', fx: { fans: 1.6, recruits: -1.4, national: 1 }, h: '"Ask me again when they are forty"' },
    { a: 'I benched a kid for something he did not do. I still think about it.', r: 'He called you the night it ran. You talked for an hour.', fx: { players: 2.4, media: 2.4, recruits: 1 }, h: '"I still think about it"' },
    { a: 'Who said that?', r: 'The writer smiled and turned the page.', fx: { media: -1.6, players: -1 }, ask: -4 }] },
  { id: 'one-legacy', k: ['one-on-one'], q: ['What do you want people to say about you when you are done?', 'Do you think about the Hall of Fame?'], o: [
    { a: 'That my players came back to visit.', r: 'Four of them came by the next week, on purpose.', fx: { players: 2, recruits: 1.4, media: 1 } },
    { a: 'That I won. Everything else is a speech.', r: 'Half the country agreed with you. Loudly.', fx: { fans: 2, national: 1.2, coaches: -0.6 }, h: '"Everything else is a speech"' },
    { a: 'That I was on time.', r: 'Your assistants would like it noted that you are not.', fx: { media: 1.6 } }] },

  // ---- moments ----
  { id: 'hired-why', k: ['hired'], w: 9, q: ['Why this job?', 'What did they tell you that made you say yes?'], o: [
    { a: 'Because I think we can win here, and soon.', r: 'The room stood up. The athletic director wrote down the word "soon."', fx: { fans: 5, security: -2, boosters: 1.6 }, h: '"We can win here, and soon"' },
    { a: 'It felt like a place where people know each other.', r: 'You had dinner invitations before you left the podium.', fx: { fans: 3, boosters: 1.4, ad: 1 } },
    { a: 'There is a lot of work to do. I will not pretend there is not.', r: 'It was honest. The people who hired the last coach looked at their shoes.', fx: { security: 2.5, fans: -1, media: 1.6 }, h: '"A lot of work to do"' }] },
  { id: 'hired-first', k: ['hired'], w: 8, q: ['What do you say to the players who are here?', 'What will people see that is different?'], o: [
    { a: 'I called every one of them before I called my own family.', r: 'Your family found out from the broadcast.', fx: { players: 4, media: 1 } },
    { a: 'They will see a team that guards somebody.', r: 'There was a small, hopeful cheer.', fx: { fans: 2, players: -0.5 } },
    { a: 'If they want to be here, we want them here. If not, good luck.', r: 'Two phones in the locker room lit up at the same time.', fx: { players: -3.5, fans: 1.6, media: 1 }, h: '"If not, good luck"' }] },
  { id: 'hired-money', k: ['hired'], w: 5, q: ['The last staff left under pressure. Is there more patience for you?', 'How long will this take?'], o: [
    { a: 'Give me one recruiting class.', r: 'Somebody has already made a countdown.', fx: { fans: 1.6, security: -0.8, recruits: 1 } },
    { a: 'I do not have a clock. I have a gym and a key.', r: 'It was a good line, and you knew it.', fx: { media: 1.8, fans: 1.2 }, h: '"A gym and a key"' },
    { a: 'I would ask the boss, but the boss is standing right there.', r: 'The athletic director laughed first, which helped.', fx: { ad: 1.4, media: 1 } }] },
  { id: 'fired-how', k: ['fired'], w: 9, q: ['How do you feel about the decision?', 'Were you treated fairly?', 'Is there anything you want to say?'], o: [
    { a: 'I got to coach here. Not many people can say that.', r: 'A few people in the back were wiping their eyes.', fx: { ads: 5, coaches: 2, media: 2.4, national: 1.4 }, h: '"I got to coach here"' },
    { a: 'We were one year away, and everybody in there knows it.', r: 'The players who were watching agreed. The school did not comment.', fx: { players: 1, ads: -1, media: 1.2, coaches: 1 }, h: '"One year away"' },
    { a: 'Ask them where the money went.', r: 'You could hear the phones start ringing down the hall.', fx: { ads: -7, media: 3, national: -1, coaches: 1 }, h: '"Ask them where the money went"' }] },
  { id: 'fired-next', k: ['fired'], w: 7, q: ['What is next for you?', 'Do you want to coach again?'], o: [
    { a: 'I am going to sleep until Thursday, and then I will start calling.', r: 'You were calling by Wednesday.', fx: { ads: 1.4, media: 1.2 } },
    { a: 'I will coach a church league if that is what is open.', r: 'Two church leagues called.', fx: { ads: 2, fans: 1, media: 1.4 }, h: '"A church league"' },
    { a: 'Somebody is going to get a very angry coach.', r: 'At least one athletic director liked the sound of that.', fx: { ads: 0.4, national: 1, media: 1 }, h: '"A very angry coach"' }] },
  { id: 'sign-class', k: ['signing'], w: 5, q: ['How do you feel about this class?', 'Who is the steal of this group?', 'Did you get everybody you wanted?'], o: [
    { a: 'We got the players we wanted, in the order we wanted them.', r: 'The recruiting writers have your old target list. They were polite about it.', fx: { fans: 1.6, media: -0.6 } },
    { a: 'A couple of schools are going to be sorry they did not call these kids.', r: 'Your signees shared it with the schools in question.', fx: { recruits: 2, players: 0.6, chem: 0.6 }, h: '"They are going to be sorry"' },
    { a: 'Ask me in three years. That is when you know.', r: 'It was the truest thing said about recruiting all day.', fx: { media: 1.2, ad: 0.6, fans: -0.6 } },
    { a: 'We lost one that hurt. I will not pretend we did not.', r: 'He read it. You never know with the portal.', fx: { recruits: 1, media: 1.6, fans: -0.4 }, h: '"We lost one that hurt"' }] },
  { id: 'sel-in', k: ['selection'], if: (c) => c.inField, w: 7, q: ['What was it like in that room when your name came up?', 'What do you know about your draw?'], o: [
    { a: 'Our walk-on broke a chair. I am going to let it go.', r: 'The chair is on display in the student union.', fx: { chem: 1.6, fans: 1.6, media: 1.4 } },
    { a: 'We are not going there to take pictures.', r: 'The players left the cameras at home. Most of them.', fx: { chem: 1.6, fans: 1 }, h: '"Not going there to take pictures"' },
    { a: 'I have already started on the film. Excuse me.', r: 'You walked off in the middle of the next question. Nobody minded.', fx: { fans: 1.4, media: -0.4, staff: -0.4 } }] },
  { id: 'sel-out', k: ['selection'], if: (c) => !c.inField, w: 7, q: ['You did not hear your name. What do you tell them?', 'Did the committee get it wrong?'], o: [
    { a: 'They got it wrong, and I will send them the numbers.', r: 'The committee thanked you for the numbers.', fx: { fans: 2.4, chem: 1.4, ads: -1.6 }, h: '"They got it wrong"' },
    { a: 'We left it up to somebody else. That is our fault.', r: 'It will be the first thing they see when they come back in the fall.', fx: { ad: 1.4, media: 1, players: -0.4 }, h: '"That is our fault"' },
    { a: 'I told the seniors I was sorry. That is all I have got.', r: 'You left after that, and nobody stopped you.', fx: { players: 2.6, media: 1.2 } }] },
  { id: 'end-sum', k: ['season-end'], w: 5, q: ['How will you remember this team?', 'Sum up the season for us.'], o: [
    { a: 'As the group that taught me something.', r: 'The seniors asked for a copy.', fx: { players: 2, media: 0.8 } },
    { a: 'Not good enough. We all know it.', r: 'The returning players know who you meant.', fx: { fans: 1.6, players: -1.6, ad: 0.6 }, h: '"Not good enough"' },
    { a: 'We were four or five plays from a very different conversation.', r: 'You can name all five. You did.', fx: { fans: -0.6, media: 0.6, security: 0.6 } }] },
  { id: 'end-title', k: ['season-end'], if: (c) => c.title, w: 20, q: ['You are a national champion. What is going through your head?'], o: [
    { a: 'Every bus ride. All of them, at once.', r: 'There was not a dry eye in the front row.', fx: { fans: 5, players: 3, national: 3, recruits: 3, media: 2 }, h: '"Every bus ride"' },
    { a: 'That we have to do it again.', r: 'Your captains groaned. Then they started talking about next year.', fx: { fans: 4, national: 3, recruits: 2, chem: 1 }, h: '"We have to do it again"' },
    { a: 'My phone has nine hundred messages, and one is from my dentist.', r: 'Your dentist has framed it.', fx: { fans: 4, media: 3, national: 2 } }] },
  { id: 'end-portal', k: ['season-end'], if: (c) => c.portal, w: 3, q: ['How many players do you expect to lose to the portal?', 'What is your message to the players who are thinking about leaving?'], o: [
    { a: 'My door is open. It opens both ways.', r: 'One player took it as a joke. One did not.', fx: { players: -1.4, media: 1 }, h: '"It opens both ways"' },
    { a: 'I want every one of them back, and I have told them that.', r: 'They had not all been told. You spent the evening on the phone.', fx: { players: 2.4 } },
    { a: 'We will be shopping too.', r: 'Your bench read that with interest.', fx: { fans: 1.6, players: -2, recruits: 1 }, h: '"We will be shopping too"' }] },
  { id: 'sanction-hit', k: ['sanction'], w: 9, q: ['Did you know?', 'What do you say to the fans tonight?', 'Should you still be the coach here?'], o: [
    { a: 'It happened while I was in charge. That is the answer.', r: 'It was not the answer the lawyers wrote. It was better.', fx: { media: 3, ad: 1.4, ads: 1.6, players: 1.6, security: -0.6 }, h: '"While I was in charge"' },
    { a: 'I followed the advice I was given.', r: 'The compliance office read that sentence several times.', fx: { ad: -2, staff: -2.4, media: -1 } },
    { a: 'We are going to fight every word of it.', r: 'The fans loved it. The lawyers put their heads in their hands.', fx: { fans: 4, chem: 2, ads: -2.4, media: -1 }, h: '"Every word of it"' }] },
  { id: 'sanction-players', k: ['sanction'], w: 6, q: ['What did you tell the players?', 'What happens to the kids who had nothing to do with this?'], o: [
    { a: 'I told them anybody who wants to leave can use my phone.', r: 'Nobody did, that night.', fx: { players: 3.6, media: 1.6 }, h: '"They can use my phone"' },
    { a: 'I told them to stay off the internet.', r: 'They did not.', fx: { players: -0.6, media: 0.4 } },
    { a: 'They came here to play, and we are going to play.', r: 'Practice was loud the next day, in a good way.', fx: { chem: 2.4, players: 1 } }] },
];
export const question = (id: string) => QUESTIONS.find((q) => q.id === id);
