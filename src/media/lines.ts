/** Story templates (13.22). Each bank is picked from without quick repeats, and filled with what really happened. */

export const UPSET_T = ['{w} shocks No. {r} {l}', 'No. {r} {l} goes down to {w}', '{w} takes down No. {r} {l}, {hi}-{lo}', '{l} did not see {w} coming', 'Down goes No. {r}: {w} {hi}, {l} {lo}', '{w} makes a statement against No. {r} {l}', 'Nobody told {w} it was supposed to lose', '{l}\'s bad night is {w}\'s best one', '{w} ruins the week for No. {r} {l}', 'The upset of the night belongs to {w}'];
export const RANKED_T = ['No. {rw} {w} outlasts No. {r} {l}, {hi}-{lo}', '{w} wins the big one over {l}', 'Top 25 clash goes to {w}', '{w} gets the better of {l} in a heavyweight fight', 'No. {rw} {w} looks the part against {l}', '{w} and {l} deliver, and {w} walks away with it', '{w} answers every question {l} asked', 'A March game in {month}: {w} {hi}, {l} {lo}'];
export const OT_T = ['{w} survives {l} in overtime', 'Extra time, extra drama: {w} beats {l}', 'It took {mins} minutes, but {w} got past {l}', '{w} and {l} needed more than forty minutes', 'Overtime belongs to {w}'];
export const CLOSE_T = ['{w} escapes {l} by {m}', '{w} holds on against {l}, {hi}-{lo}', '{l} had a chance, and {w} did not let it go in', '{w} wins a nail-biter over {l}', 'One possession decides {w} and {l}'];
export const ROUT_T = ['{w} buries {l}, {hi}-{lo}', '{w} was never in trouble against {l}', 'It got ugly early: {w} by {m}', '{l} has no answers for {w}', '{w} runs {l} out of the gym'];
export const WIN_T = ['{w} beats {l}, {hi}-{lo}', '{w} takes care of {l}', '{w} pulls away from {l} late', '{w} finds enough to beat {l}', '{star} leads {w} past {l}', '{w} handles {l}', 'A good night for {w} against {l}', '{star} and {w} are too much for {l}'];

export const RECAP_1 = ['{star} had {pts} points {where}.', '{star} scored {pts} and made the plays that mattered.', 'It started with {star}, who finished with {pts}.', '{pts} points from {star} set the tone.', '{l} tried three different defenders on {star}. He still had {pts}.', '{star} was the best player on the floor, with {pts} points.'];
export const RECAP_2 = ['{l} got {lpts} from {lstar}, and not enough from anyone else.', '{lstar} kept {l} in it with {lpts}.', '{lstar} led {l} with {lpts} in the loss.', '{l} leaned on {lstar}, who scored {lpts}.'];
export const RECAP_BIG = ['The lead got as big as {lead}.', '{w} led by as many as {lead}.', 'It was a {lead}-point game at its widest.'];
export const RECAP_COMEBACK = ['{w} trailed by {hole} at one point.', '{l} led by {hole} and could not close the door.', 'The comeback started from {hole} down.'];

export const INJURY_T = ['{p} out for {l}', '{l} loses {p}', '{l} will be without {p}', 'Injury news at {l}: {p} is hurt'];
export const INJURY_B = ['He was averaging {ppg} points a game. The school called it a {inj} and expects him to miss {weeks}.', 'A {inj}, {weeks} on the sideline, and {ppg} points a game to replace.', 'The {inj} will keep him out {weeks}. {l} has not said who starts in his place.'];

export const HIRE_T = ['{t} hires {c}', '{c} is the new coach at {t}', '{t} has its coach: {c}', 'It is official: {c} to {t}'];
export const HIRE_B = ['The search lasted a few weeks and ended with {c}. The roster will look different by summer.', '{c} takes over a program that wanted a new voice.', 'The introductory press conference is set. The recruiting calls have already started.', '{t} moved quickly once {c} said yes.'];
export const FIRE_T = ['{t} makes a change', '{t} parts ways with {c}', '{c} is out at {t}', 'A job opens at {t}'];
export const FIRE_B = ['The school announced the move in a two-paragraph statement. The search begins now.', 'Results did not match what {t} expected. Names are already going around.', 'The players were told in the locker room. The transfer portal will be busy.', '{t} thanked {c} for his work and said it would move quickly.'];
export const RETIRE_T = ['{c} retires at {t}', '{c} is walking away from {t}', 'The end of an era at {t}'];
export const RETIRE_B = ['He leaves with {wins} career wins.', 'The announcement came after a team meeting. He finishes with {wins} career wins.', '{wins} wins, and one last walk out of the gym.'];

export const RUMOR_TEAM = ['People around {t} say practices have gotten very quiet.', 'Scouts have been at the last three {t} practices. They are not there for the free throws.', 'I keep hearing {t} is shopping for one more shooter in the spring.', 'Someone at {t} is not happy with the travel schedule. Someone always is.', '{t} has been working on a new look on defense. Expect to see it against somebody good.', 'The locker room at {t} is as tight as any in the country. That is not a small thing in {month}.', 'A few donors at {t} have started asking about next year already.', 'Watch the bench at {t}. Two players there would start for half the league.', 'Expect {t} to be loud in the portal this spring.', '{t} has told people around the league it wants a tougher schedule next year.', 'The buzz on {t} is real. An opposing scout called it the hardest team to prepare for in the league.', 'There is a growing sense that {t} peaked too early.'];
export const RUMOR_T = ['Hearing things: {t}', 'What people are saying about {t}', 'Notebook: a whisper out of {t}', 'Off the record on {t}', 'The rumor mill stops at {t}'];
export const RUMOR_RECRUIT = ['{p} has people around him pushing {t}, and more people pushing somewhere else.', 'Do not be surprised if {t} is there at the end for {p}.', '{t} thinks it is in better shape with {p} than anyone is letting on.', 'The {p} recruitment has gone quiet. That usually means something is close.', 'One coach told me {t} is the team to beat for {p}. He coaches somewhere else, and he sounded annoyed.'];

export const OPINION: { t: string; b: string }[] = [
  { t: 'The free throw line is still free', b: 'Every year we look for something complicated to explain why good teams lose in March. Then we look at the box score, and it is right there.' },
  { t: 'Let them play more games on campus', b: 'Neutral floors are for tournaments. In November I want a student section, a bad sound system and a visiting team that cannot hear itself.' },
  { t: 'Stop calling timeouts to talk about timeouts', b: 'The last two minutes of a college game took twenty-six minutes last night. I timed it. I had time to.' },
  { t: 'The mid-range jumper is not dead', b: 'The numbers say it is a bad shot. The numbers do not have to guard {star} on the elbow with five seconds left.' },
  { t: 'Somebody has to say it about {t}', b: 'They are good. I do not care who they have played. Watch them for ten minutes with the sound off and tell me I am wrong.' },
  { t: 'I was wrong about {t}', b: 'In the fall I said this team would finish in the middle of its league. I would like to thank everyone who saved the clip.' },
  { t: 'I am not buying {t} yet', b: 'The record is lovely. The schedule is a pillow. Call me when they win one on the road.' },
  { t: 'The best conference is the one that travels', b: 'We argue about leagues every winter. I look at who wins in somebody else\'s gym. Right now that is the {conf}.' },
  { t: 'In praise of the senior who stayed', b: 'There are a few hundred of them out there. No portal, no headlines, four years in one jersey. Buy one of them dinner.' },
  { t: 'Bench players win leagues', b: 'Starters win Saturdays. Leagues are won on a Tuesday, on the road, by the eighth man.' },
  { t: 'The rest of the country should be watching {star}', b: 'He plays for {t}, and his games end after half the country is asleep. Stay up once. You will do it again.' },
  { t: 'Give me the team that hates losing', b: 'I talked to a dozen coaches about what separates the top of the sport. Not one of them said talent first.' },
  { t: 'Old gyms are better', b: 'The new arena has better parking. The old one had a balcony that shook. I know which one I miss.' },
  { t: 'Zone defense is a mood', b: 'Some teams play it because it works. Some teams play it because they are tired. You can tell from the first possession.' },
];

export const BUBBLE_T = ['Bubble watch: {a} is in, {b} is out, and nobody can relax', 'Bubble watch: sweating it out', 'Bubble watch: {a} is living on the edge', 'Bubble watch: the last spots are up for grabs', 'Bubble watch: {b} has work to do', 'Bubble watch: who wants it?', 'Bubble watch: {a} and {b} are neighbors tonight'];
export const BUBBLE_ME = {
  lock: ['{t} can book a hotel. This team is in.', 'There is no drama with {t}. The only question is the seed.', '{t} is safe and has been for a while.'],
  in: ['{t} is in for now, with very little room to trip.', '{t} would make it today. Today is not Selection Sunday.', '{t} is on the right side of the line. One bad loss changes that.'],
  out: ['{t} is just outside. One good win would do it.', '{t} is close enough to see the bracket and not close enough to be in it.', 'The committee would leave {t} home tonight. It has time to change that.'],
  far: ['{t} probably has to win its conference tournament.', '{t} needs a miracle in March, and people do keep having those.'],
  auto: ['{t} leads its league and holds the automatic bid for now.'],
};

export const POWER_NOTE: Record<'up' | 'down' | 'same' | 'top' | 'new', string[]> = {
  top: ['Until somebody beats them, this is easy.', 'Nobody has a better case right now.', 'The best team I have watched, and it is not that close.', 'They look bored. That is a compliment.', 'Best team in the country, worst team to face on a short week.'],
  up: ['Climbing, and it is deserved.', 'I had them too low last week.', 'The defense has turned a corner.', 'They are a different team than they were a month ago.', 'Two good wins and a lot of confidence.', 'Fun to watch and getting better.', 'My phone lit up when I left them low. Fine, you were right.', 'Playing the best basketball of their season.'],
  down: ['Not panicking, but I noticed.', 'They need a good practice week.', 'The offense has gone cold.', 'That last loss is going to stay with them.', 'Too many turnovers for a team this talented.', 'They looked tired. It happens in the middle of a season.', 'Somebody has to rebound.'],
  same: ['Steady as ever.', 'Did what they were supposed to do.', 'No complaints.', 'I keep waiting for them to slip, and they keep not doing it.', 'Boring in the best way.', 'Exactly who I thought they were.', 'Same spot, same reasons.'],
  new: ['Welcome to the list.', 'They forced their way in.', 'I could not leave them out any longer.', 'Nobody had them here in October.'],
};

export const COMMIT_T = ['{p} picks {t}', '{t} lands {p}', '{p} is headed to {t}', '{t} wins the race for {p}', '{p} makes his choice: {t}'];
export const COMMIT_B = ['The {stars}-star {pos} from {home} chose {t} over {o}.', '{t} beat {o} for the {stars}-star {pos}.', '{o1} thought it had a chance until the end. The {stars}-star {pos} chose {t}.', 'A {stars}-star {pos} from {home}. {o1} finished second, which pays nothing.'];
export const BATTLE_T = ['Battle for {p}: {a} or {b}?', '{a} and {b} are both all in on {p}', 'Inside the fight for {p}', '{p} is down to a few schools, and the calls are getting longer', 'Everybody wants {p}. {a} and {b} want him most'];
export const BATTLE_B = ['The {stars}-star {pos} is expected to decide {when}. {a} has been on him the longest. {b} has the loudest pitch.', 'People close to him say {a} feels good about it. People at {b} say the same thing.', '{a} sent its head coach to his last game. So did {b}. They sat eight seats apart and did not wave.', 'A decision is expected {when}. {a} may have a small lead, and {b} is not done.', '{when}, one of these staffs is going to have a very bad day.'];
