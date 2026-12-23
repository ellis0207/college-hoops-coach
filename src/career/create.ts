import type { BackgroundId, Coach, CoachSkills, FaceParams, HcContract, Philosophy, SchoolData, Team, UserCareer, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { nextCoachId } from '../gen/people';
import { dayKey } from '../season/calendar';
import { notify } from '../season/inbox';
import { recordOf } from '../season/standings';
import { defenseById, offenseById } from '../sim/systems';
import { takeTeam } from './jobs';
import { endStop, ensureCareer, freshIds, jobValue, name, tidyPay, typicalSalary } from './people';

/** Making your coach and picking a first job (3.01-3.04, 3.07). */

export interface Background { id: BackgroundId; name: string; blurb: string; good: string; bad: string; age: [number, number]; reputation: number; skills: Partial<CoachSkills>; extra?: Partial<UserCareer['extra']> }

export const BACKGROUNDS: Background[] = [
  { id: 'star-player', name: 'Former college star', age: [30, 45], reputation: 36, blurb: 'You filled arenas as a player. People still ask for autographs, and some of them wonder if you can coach.', good: 'Recruits and players listen. Cameras love you.', bad: 'You have never run a scouting report, and expectations come early.', skills: { recruiting: 13, motivation: 13, media: 13, offense: 10, networking: 11, defense: 8, inGame: 7, scouting: 6, development: 9 }, extra: { clutch: 12 } },
  { id: 'career-assistant', name: 'Career assistant', age: [33, 58], reputation: 29, blurb: 'Fifteen years on other people\'s benches. You have done every job in the building except this one.', good: 'You teach the game well and know everyone in the business.', bad: 'Nobody outside the business knows who you are.', skills: { development: 12, scouting: 12, networking: 12, defense: 11, recruiting: 11, offense: 10, inGame: 9, media: 7, motivation: 9 }, extra: { bigs: 11, guards: 11 } },
  { id: 'hs-legend', name: 'High school legend', age: [35, 60], reputation: 22, blurb: 'State titles, a gym with your name on it, and players who would run through a wall for you.', good: 'You build players and people, and your home state is yours.', bad: 'College money, media and politics are all new.', skills: { development: 13, motivation: 13, discipline: 13, recruiting: 10, offense: 10, defense: 11, inGame: 10, media: 6, networking: 6 }, extra: { fundraising: 7, adRelations: 8 } },
  { id: 'nba-assistant', name: 'NBA assistant', age: [32, 60], reputation: 39, blurb: 'You drew up plays for pros. Now you want your own team.', good: 'Sharp on the board and late in games, and players see a road to the league.', bad: 'You have never had to recruit anyone, and college players are not pros.', skills: { offense: 13, defense: 12, inGame: 13, scouting: 12, development: 11, adaptability: 11, recruiting: 6, motivation: 8, networking: 8, media: 9 }, extra: { clutch: 13 } },
  { id: 'analytics', name: 'Analytics hire', age: [27, 45], reputation: 20, blurb: 'You made your name with a laptop. The old guard is waiting for you to fail.', good: 'You see matchups and value before anyone else does.', bad: 'You have to win the locker room over, and the boosters too.', skills: { scouting: 14, adaptability: 14, inGame: 12, offense: 12, defense: 11, recruiting: 8, motivation: 7, media: 8, networking: 7, development: 9 }, extra: { fundraising: 7 } },
];

export interface CoachTraitDef { id: string; name: string; blurb: string; skills?: Partial<CoachSkills>; extra?: Partial<UserCareer['extra']> }
/** Pick two. Each nudges how people respond to you. */
export const COACH_TRAITS: CoachTraitDef[] = [
  { id: 'fiery', name: 'Fiery', blurb: 'You wear it on your sleeve. Big moments get bigger.', skills: { motivation: 2, media: -1 }, extra: { clutch: 1 } },
  { id: 'calm', name: 'Even-keeled', blurb: 'You never look rattled, so your team rarely is.', skills: { inGame: 1, adaptability: 1 }, extra: { clutch: 2 } },
  { id: 'charming', name: 'Charming', blurb: 'Boosters, parents and reporters all think you are their friend.', skills: { media: 2, networking: 1 }, extra: { fundraising: 2 } },
  { id: 'demanding', name: 'Demanding', blurb: 'Nobody works harder than your team, or complains more about it.', skills: { discipline: 3, development: 1, recruiting: -1 } },
  { id: 'teacher', name: 'Teacher', blurb: 'You would run practice twice a day if they let you.', skills: { development: 2 }, extra: { bigs: 1, guards: 1 } },
  { id: 'grinder', name: 'Grinder', blurb: 'One more film session, one more phone call.', skills: { recruiting: 1, scouting: 2 } },
  { id: 'straight', name: 'Straight shooter', blurb: 'People always know where they stand with you.', skills: { ethics: 4, recruiting: 1 }, extra: { adRelations: 2 } },
  { id: 'ambitious', name: 'Ambitious', blurb: 'You are always looking one step up. Athletic directors can tell.', skills: { networking: 2 }, extra: { adRelations: -2 } },
];

export const RECRUITING_WAYS: { id: Philosophy['recruiting']; name: string; blurb: string }[] = [
  { id: 'balanced', name: 'Take the best mix', blurb: 'No single plan. Whatever the roster needs.' },
  { id: 'stars', name: 'Chase stars', blurb: 'Highly rated players hear you want them most. Role players notice.' },
  { id: 'fits', name: 'Find fits', blurb: 'You sell a role and a plan. Works on overlooked players.' },
  { id: 'local', name: 'Win your backyard', blurb: 'Players near campus come first.' },
  { id: 'portal', name: 'Live in the portal', blurb: 'Older players, one or two years at a time. High schoolers feel it.' },
];
export const CULTURES: { id: Philosophy['culture']; name: string; blurb: string }[] = [
  { id: 'balanced', name: 'Steady', blurb: 'Fair rules, no slogans.' },
  { id: 'players-first', name: 'Players\' coach', blurb: 'Freedom and trust. Moods stay up, and so does the mischief.' },
  { id: 'discipline', name: 'Tight ship', blurb: 'Rules are rules. Less trouble and better grades, and some players chafe.' },
  { id: 'family', name: 'Family', blurb: 'Once you are in, you are in. Players stick around.' },
  { id: 'pros', name: 'Pro factory', blurb: 'You run it like the league. Talent likes it, and leaves sooner.' },
];
export const EMPHASES: { id: Philosophy['emphasis']; name: string; blurb: string }[] = [
  { id: 'balanced', name: 'Balanced', blurb: 'A little of everything.' },
  { id: 'defense', name: 'Defense first', blurb: 'You win with stops. Your teams learn that side faster.' },
  { id: 'offense', name: 'Offense first', blurb: 'You win with points. Your teams learn that side faster.' },
  { id: 'development', name: 'Player development', blurb: 'Every player leaves better than he came.' },
  { id: 'win-now', name: 'Win now', blurb: 'Polish over potential. Sharper in games, slower growth.' },
];

export interface CoachProfile {
  first: string; last: string; age: number; face: FaceParams;
  hometown: { city: string; state: string };
  almaMaterId: string;
  background: BackgroundId;
  traits: string[];
  philosophy: Philosophy;
  style: Coach['style'];
}

/** How hard a first job would be, in words (3.04). */
export function difficultyWords(world: World, teamId: string): { label: string; text: string } {
  const t = world.teams[teamId];
  const s = world.schools[t.schoolId];
  const expect = t.level === 'D1' ? t.prestige : t.prestige * 0.6;
  const place = `${s.short} is ${t.level === 'D1' ? 'a Division I job' : t.level === 'JUCO' ? 'a junior college job, where the roster turns over every spring' : 'a small-college job with a small budget'}.`;
  if (t.level === 'D1' && expect >= 78) return { label: 'Win right now', text: `${place} You get the best players and the most money in the sport, and very little patience. Two flat years could end it.` };
  if (expect >= 58) return { label: 'High expectations', text: `${place} The tools to win are here. So are people who expect it.` };
  if (expect >= 36) return { label: 'A fair fight', text: `${place} A good coach can win here, and a bad one gets a few years to prove it.` };
  if (expect >= 16) return { label: 'A climb', text: `${place} Money and talent run short. A winning season would turn heads.` };
  return { label: 'The hard way', text: `${place} Few people expect anything. Win here and everyone will want to know your name.` };
}

export const defaultStyle = (): Coach['style'] => ({ tempo: 10, offense: 'motion', defense: 'pack-line' });

/** The deal waiting for a first-time head coach. */
export function firstContract(world: World, t: Team): HcContract {
  const pay = tidyPay(typicalSalary(world, t) * (t.level === 'D1' && t.prestige > 60 ? 0.62 : 0.85));
  return {
    salary: pay, years: t.level === 'D1' ? 5 : 3, buyout: tidyPay(pay * (t.level === 'D1' ? 0.75 : 0.15)), guarantee: t.level === 'D1' ? 0.6 : 0.25,
    staffPool: 0, nil: 0, bonus: standardBonus(t, pay),
  };
}
export function standardBonus(t: Team, pay: number): HcContract['bonus'] {
  const k = t.level === 'D1' ? 1 : 0.6;
  return { conf: tidyPay(pay * 0.05 * k), tourney: tidyPay(pay * 0.06 * k), finalFour: tidyPay(pay * 0.15 * k), title: tidyPay(pay * 0.3 * k) };
}

/** Put your coach in the world and in charge of a program. */
export function startCareer(world: World, profile: CoachProfile, teamId: string): UserCareer {
  const career = ensureCareer(world);
  if (career.user) return career.user;
  freshIds(world);
  const bg = BACKGROUNDS.find((b) => b.id === profile.background)!;
  const rng = new Rng(`create:${world.seed}:${profile.first}:${profile.last}`);
  const skills: CoachSkills = { offense: 10, defense: 10, inGame: 9, recruiting: 10, development: 10, motivation: 10, discipline: 10, media: 9, scouting: 10, ethics: 12, networking: 9, adaptability: 10, ...bg.skills };
  const extra: UserCareer['extra'] = { clutch: 10, bigs: 10, guards: 10, adRelations: 10, fundraising: 10, ...bg.extra };
  for (const id of profile.traits) {
    const tr = COACH_TRAITS.find((x) => x.id === id);
    for (const [k, v] of Object.entries(tr?.skills ?? {})) skills[k as keyof CoachSkills] += v;
    for (const [k, v] of Object.entries(tr?.extra ?? {})) extra[k as keyof typeof extra] += v;
  }
  for (const k of Object.keys(skills) as (keyof CoachSkills)[]) skills[k] = clamp(skills[k] + rng.normal(0, 1), 3, 17);
  const school = world.schools[profile.almaMaterId];
  const c: Coach = {
    id: nextCoachId(), firstName: profile.first.trim() || 'Coach', lastName: profile.last.trim() || 'Smith', real: false,
    birthYear: world.season - profile.age, almaMater: school?.short ?? 'Unknown', hometown: { ...profile.hometown },
    role: 'HC', specialty: 'none', teamId: null, skills, reputation: bg.reputation, style: { ...profile.style },
    careerWins: 0, careerLosses: 0, yearsAtSchool: 0, salary: 0, contractYears: 0, face: { ...profile.face, age: profile.age }, stops: [],
  };
  world.coaches[c.id] = c;
  world.userCoachId = c.id;
  const day = dayKey(world.date);
  career.user = {
    coachId: c.id, background: profile.background, almaMaterId: profile.almaMaterId, traits: [...profile.traits], philosophy: { ...profile.philosophy },
    status: 'unemployed', started: world.season, hired: world.season, security: 60, ad: 55, president: 50, loyalty: 60, boosters: {}, staff: {},
    extra, worked: {}, promises: [], earnings: 0, seasons: [], timeline: [], milestones: [], recruits: { five: 0, four: 0, classes: 0 }, tree: [],
    scenes: [], jobs: [], closed: {}, called: {}, nextId: 1, base: { w: 0, l: 0 }, delegate: { film: true, grades: true }, staffChemistry: 55, gaHopefuls: [], search: {}, interviewed: {}, deadMoney: 0, firsts: {},
  };
  // Whoever had the job is out, with his record intact.
  const t = world.teams[teamId];
  const prev = world.coaches[t.headCoachId];
  if (prev) {
    const r = world.seasonState ? recordOf(world.seasonState, teamId) : { w: 0, l: 0 };
    endStop(world, prev, 'left', r);
    prev.teamId = null;
    prev.lastSeason = world.season;
  }
  takeTeam(world, teamId, firstContract(world, t), true);
  career.user.timeline.push({ day, text: `Hired as head coach at ${world.schools[t.schoolId].short}`, big: true });
  notify(world.seasonState!, world.date, { kind: 'career', teamId, title: `${name(c)} takes over at ${world.schools[t.schoolId].short}`, body: `${bg.name}, ${profile.age} years old, first head coaching job in college. ${difficultyWords(world, teamId).text}` });
  return career.user;
}

/** Schools a new coach might like to start at, from easy names to long shots. */
export function suggestedJobs(world: World, almaMaterId: string, state: string, seed: string): { teamId: string; why: string }[] {
  const rng = new Rng(`suggest:${seed}`);
  const out: { teamId: string; why: string }[] = [];
  const add = (teamId: string | undefined, why: string) => { if (teamId && !out.some((x) => x.teamId === teamId)) out.push({ teamId, why }); };
  const all = Object.values(world.teams);
  const d1 = all.filter((t) => t.level === 'D1');
  if (world.teams[almaMaterId]) add(almaMaterId, 'Your alma mater');
  const home = d1.filter((t) => world.schools[t.schoolId].state === state).sort((a, b) => jobValue(a) - jobValue(b));
  add(home[Math.floor(home.length * 0.3)]?.id, 'Close to home');
  add(rng.pick(d1.filter((t) => t.prestige > 82)).id, 'The biggest stage');
  add(rng.pick(d1.filter((t) => t.prestige > 58 && t.prestige < 72 && t.fanMood < 50)).id, 'A power program in a rut');
  add(rng.pick(d1.filter((t) => t.prestige > 28 && t.prestige < 45)).id, 'A solid mid-major');
  add(rng.pick(d1.filter((t) => t.prestige < 12)).id, 'Nowhere to go but up');
  add(rng.pick(all.filter((t) => t.level === 'D2' && t.prestige > 60)).id, 'A small-college winner');
  add(rng.pick(all.filter((t) => t.level === 'JUCO')).id, 'The junior college route');
  return out;
}

export const styleWords = (c: Coach) => `${offenseById(c.style.offense).name} on offense, ${defenseById(c.style.defense).name.toLowerCase()} on defense`;

export function schoolFacts(s: SchoolData): string {
  return `${s.type === 'public' ? 'Public' : 'Private'}${s.religion ? ` ${s.religion}` : ''}, about ${Math.max(1, Math.round(s.enrollment))},000 students in ${s.city}, ${s.state}`;
}
