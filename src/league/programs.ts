import type { Player, SchoolData, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { ensurePeopleIds, generateAdmin, generatedCoach } from '../gen/people';
import { STATES, distanceMiles } from '../gen/geo';
import { LEVEL_TALENT, assistantSalary } from '../gen/world';
import { weekday } from '../season/calendar';
import { schoolName, seasonText, tell } from '../media/state';
import { addBan, applyLimits, ensureLife } from './state';

/** Programs that move up, start up and shut down (1.21). All of it is announced months ahead and happens on July 1. */

const LEVEL_NAME: Record<Team['level'], string> = { D1: 'Division I', D2: 'Division II', D3: 'Division III', NAIA: 'NAIA', JUCO: 'junior college' };
/** Seasons a school moving up has to wait for the NCAA Tournament, counting its first. */
const TRANSITION = 3;

export const miles = (a: SchoolData, b: SchoolData): number => distanceMiles(a.lat, a.lon, b.lat, b.lon);
export const members = (world: World, confId: string): Team[] => Object.values(world.teams).filter((t) => t.conferenceId === confId);

/** Teams you have worked for stay in the world, so your history always has somewhere to point. */
function safeFromClosing(world: World, id: string): boolean {
  const c = world.userCoachId ? world.coaches[world.userCoachId] : null;
  return world.seasonState?.followTeamId === id || !!c?.stops?.some((s) => s.teamId === id) || world.career?.user?.almaMaterId === id;
}

/** A Division II school ready for the jump, near a league that wants it. */
export function findClimber(world: World, near: SchoolData[], rng: Rng, taken: Set<string>): Team | null {
  const pool = Object.values(world.teams).filter((t) => t.level === 'D2' && t.prestige >= 58 && !taken.has(t.id));
  if (!pool.length) return null;
  const score = (t: Team) => { const s = world.schools[t.schoolId]; return t.prestige + s.enrollment * 0.6 + s.fanBase * 3 - Math.min(...near.map((n) => miles(n, s)), 2500) / 22 + rng.normal(0, 6); };
  return pool.map((t) => ({ t, v: score(t) })).sort((a, b) => b.v - a.v)[0].t;
}

export function announceClimb(world: World, t: Team, confId: string, day: string): void {
  const life = ensureLife(world);
  if (life.programs.some((p) => p.teamId === t.id && !p.done)) return;
  const conf = world.conferences[confId];
  const text = `${schoolName(world, t.id)} is moving up to Division I and will join the ${conf.name}. The school will have to wait ${TRANSITION} seasons before it can play in the NCAA Tournament.`;
  life.programs.push({ day, season: world.season + 1, kind: 'up', teamId: t.id, name: schoolName(world, t.id), text, done: false, to: confId });
  tell(world, { scope: 'national', topic: 'league', big: true, title: `${schoolName(world, t.id)} is headed to Division I`, body: text, teamIds: [t.id], confId, inbox: world.seasonState?.followTeamId === t.id || nearMine(world, confId) });
}
const nearMine = (world: World, confId: string) => { const f = world.seasonState?.followTeamId; return !!f && world.teams[f]?.conferenceId === confId; };

export function programsDay(world: World, day: string): void {
  if (weekday(day) !== 1) return;
  const md = day.slice(5);
  const life = ensureLife(world);
  const rng = new Rng(`programs:${world.seed}:${day}`);
  // Schools make these calls in winter and spring, when next year's budget is on the table.
  if (md < '01-05' || md > '05-25') return;
  const waiting = new Set(life.programs.filter((p) => !p.done).map((p) => p.teamId));
  if (rng.chance(0.011) && waiting.size < 4) {
    const low = Object.values(world.conferences).filter((c) => c.level === 'D1' && c.tier === 'low' && members(world, c.id).length < 12);
    if (low.length) {
      const conf = rng.pick(low);
      const t = findClimber(world, members(world, conf.id).map((x) => world.schools[x.schoolId]), rng, waiting);
      if (t) announceClimb(world, t, conf.id, day);
    }
  }
  if (rng.chance(0.012)) {
    const level = rng.pick(['D3', 'NAIA', 'JUCO', 'D2'] as const);
    const s = inventSchool(world, level, rng);
    if (s) {
      world.schools[s.id] = s;
      const text = `${s.name} in ${s.city}, ${s.state} will start a men's basketball program next season at the ${LEVEL_NAME[level]} level. The first practice will have more folding chairs than players.`;
      life.programs.push({ day, season: world.season + 1, kind: 'new', teamId: s.id, name: s.short, text, done: false, to: s.conferenceId });
      tell(world, { scope: 'national', topic: 'league', title: `${s.short} is starting a basketball program`, body: text, teamIds: [s.id] });
    }
  }
  if (rng.chance(0.01)) {
    const pool = Object.values(world.teams).filter((t) => t.level !== 'D1' && t.prestige < 40 && !safeFromClosing(world, t.id) && !waiting.has(t.id) && members(world, t.conferenceId).length > 6);
    if (pool.length) {
      const t = rng.pick(pool);
      const text = `${schoolName(world, t.id)} will drop men's basketball after this season as part of a wider round of budget cuts. Its players are free to transfer, and coaches around the country are already calling.`;
      life.programs.push({ day, season: world.season + 1, kind: 'closed', teamId: t.id, name: schoolName(world, t.id), text, done: false });
      tell(world, { scope: 'national', topic: 'league', title: `${schoolName(world, t.id)} is ending its basketball program`, body: text, teamIds: [t.id] });
    }
  }
}

const COLORS: [string, string][] = [['#0B3D2E', '#E9C46A'], ['#4A1942', '#C9ADA7'], ['#1D3557', '#E76F51'], ['#7A1F1F', '#F1E3D3'], ['#264653', '#F4A261'], ['#2B2D42', '#EF8354']];
const NICKNAMES = ['Kingfishers', 'Ironwoods', 'Night Herons', 'Millers', 'Copperheads', 'Lamplighters', 'Muskies', 'Wranglers', 'Stonecutters', 'Red Foxes', 'Ferrymen', 'Thunderbirds'];

/** A made-up school in a real part of the country. */
function inventSchool(world: World, level: Exclude<Team['level'], 'D1'>, rng: Rng): SchoolData | null {
  const confs = Object.values(world.conferences).filter((c) => c.level === level && c.tourneyFormat !== 'none' && members(world, c.id).length >= 4 && members(world, c.id).length < 15);
  if (!confs.length) return null;
  const conf = rng.pick(confs);
  const near = world.schools[rng.pick(members(world, conf.id)).schoolId];
  const st = STATES.find((s) => s.code === near.state) ?? STATES[0];
  const suffix = level === 'JUCO' ? ['Community College', 'Technical College'] : ['College', 'Union', 'Polytechnic'];
  const names = new Set(Object.values(world.schools).flatMap((s) => [s.short, s.name]));
  const root = rng.pick(['Cedar Ridge', 'Harlow', 'Fort Bellamy', 'Lake Marion', 'Stonebridge', 'Westfall', 'Ashgrove', 'Copper Valley', 'Millbrook', 'Redwater', 'Oak Hollow', 'Pine Bend']);
  const name = `${root} ${rng.pick(suffix)}`;
  if (names.has(name) || names.has(root) || Object.values(world.schools).some((s) => s.short === root)) return null;
  const [primary, secondary] = rng.pick(COLORS);
  return {
    id: `new-${root.toLowerCase().replace(/ /g, '-')}`, name, short: root, nickname: rng.pick(NICKNAMES), conferenceId: conf.id, city: rng.pick(st.cities), state: st.code,
    lat: st.lat + rng.range(-0.8, 0.8), lon: st.lon + rng.range(-0.8, 0.8), type: level === 'JUCO' ? 'public' : 'private', religion: '', enrollment: Math.round(rng.range(1, 6)), academics: rng.int(1, 4),
    colors: { primary, secondary }, arena: { name: `${root} Fieldhouse`, capacity: rng.int(8, 22) * 100, altitudeFt: 500 }, prestige: rng.int(8, 22), fanBase: 1, basketballPriority: rng.int(2, 4),
    history: { ncaaAppearances: 0, finalFours: 0, titles: 0 },
  };
}

/** July 1, before rosters turn over: do everything that was announced. Returns players whose program is gone. */
export function applyPrograms(world: World, season: number): { p: Player; from: Team }[] {
  const life = ensureLife(world);
  const orphans: { p: Player; from: Team }[] = [];
  const rng = new Rng(`programs-apply:${world.seed}:${season}`);
  for (const x of life.programs) {
    if (x.done || x.season > season) continue;
    x.done = true;
    if (x.kind === 'up') {
      const t = world.teams[x.teamId];
      const conf = x.to ? world.conferences[x.to] : undefined;
      if (!t || conf?.level !== 'D1') continue;
      t.conferenceId = conf.id;
      t.level = 'D1';
      // A small-college power starts near the bottom of the big league.
      t.prestige = Math.round(clamp(2 + (t.prestige - 50) * 0.16 + world.schools[t.schoolId].fanBase * 1.5, 2, 16));
      for (let k = 0; k < TRANSITION; k++) addBan(world, t.id, season + k, 'transition');
      applyLimits(world, t);
      const s = world.schools[t.schoolId];
      if (t.dept) { t.dept.ticket = Math.max(t.dept.ticket, 9); t.dept.ops = Math.round(t.dept.ops * 1.8); }
      world.schools[t.schoolId] = { ...s, arena: { ...s.arena, capacity: Math.max(s.arena.capacity, 2600) } };
      if (world.career?.user && world.coaches[world.career.user.coachId]?.teamId === t.id) world.career.user.timeline.push({ day: `${season}-07-01`, text: `${schoolName(world, t.id)} joined Division I on your watch`, big: true });
    } else if (x.kind === 'new') openProgram(world, x.teamId, season, rng.fork(x.teamId));
    else orphans.push(...closeProgram(world, x.teamId));
  }
  return orphans;
}

function openProgram(world: World, id: string, season: number, rng: Rng): void {
  const s = world.schools[id];
  const conf = s && world.conferences[s.conferenceId];
  if (!s || !conf || world.teams[id]) return;
  ensurePeopleIds(Object.keys(world.coaches), Object.keys(world.admins));
  const level = conf.level;
  const t: Team = { id, schoolId: id, conferenceId: conf.id, level, prestige: s.prestige, fanMood: 60, headCoachId: '', staffIds: [], playerIds: [], adId: '', presidentId: '', boosterIds: [], scholarshipLimit: 0, rosterLimit: 0 };
  applyLimits(world, t);
  const hc = generatedCoach(rng, { role: 'HC', teamId: id, quality: LEVEL_TALENT[level].coach, season });
  hc.salary = Math.round(LEVEL_TALENT[level].hcPay * 0.7 / 1000) * 1000; hc.yearsAtSchool = 0; hc.contractYears = 4;
  world.coaches[hc.id] = hc; t.headCoachId = hc.id;
  const ac = generatedCoach(rng, { role: 'ASSOC', teamId: id, quality: LEVEL_TALENT[level].coach - 1, season });
  ac.salary = assistantSalary(rng, s.prestige, 'ASSOC', level); ac.yearsAtSchool = 0;
  world.coaches[ac.id] = ac; t.staffIds.push(ac.id);
  for (const role of ['AD', 'PRESIDENT', 'BOOSTER'] as const) {
    const a = generateAdmin(rng, role, s);
    world.admins[a.id] = a;
    if (role === 'AD') t.adId = a.id; else if (role === 'PRESIDENT') t.presidentId = a.id; else t.boosterIds.push(a.id);
  }
  world.teams[id] = t;
}

function closeProgram(world: World, id: string): { p: Player; from: Team }[] {
  const t = world.teams[id];
  if (!t || safeFromClosing(world, id)) return [];
  const out = t.playerIds.map((pid) => world.players[pid]).filter((p): p is Player => !!p).map((p) => ({ p, from: t }));
  for (const cid of [t.headCoachId, ...t.staffIds]) {
    const c = world.coaches[cid];
    if (!c) continue;
    c.teamId = null; c.lastSeason = world.season; delete c.interim;
    const stop = c.stops?.at(-1);
    if (stop && stop.to === undefined) { stop.to = world.season; stop.left = 'left'; }
  }
  for (const p of Object.values(world.players)) {
    const f = p.recruit;
    if (!f) continue;
    delete f.suitors[id];
    if (f.to === id) { delete f.to; delete f.signed; delete f.committedOn; delete p.nextContract; }
  }
  if (world.career) {
    world.career.openings = world.career.openings.filter((o) => o.teamId !== id);
    world.career.due = world.career.due.filter((o) => o.teamId !== id);
    if (world.career.user) world.career.user.jobs = world.career.user.jobs.filter((j) => j.teamId !== id);
  }
  for (const a of [t.adId, t.presidentId, ...t.boosterIds]) delete world.admins[a];
  delete world.teams[id];
  return out;
}

/** Shown on a school's page once its team is gone. */
export function closedNote(world: World, id: string): string {
  const p = ensureLife(world).programs.find((x) => x.teamId === id && x.kind !== 'up');
  if (p?.kind === 'closed' && p.done) return `${p.name} dropped men's basketball after the ${seasonText(p.season - 1)} season. The banners are still up.`;
  return p?.text ?? 'This school does not have a team right now.';
}

export const planned = (world: World, id: string) => ensureLife(world).programs.find((p) => p.teamId === id && !p.done);

