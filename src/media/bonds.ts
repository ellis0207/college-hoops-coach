import type { Coach, CoachBond, PendingScene, RivalryFile, SchedGame, World } from '../core/types';
import { Rng, clamp, hashString } from '../core/rng';
import { ageOf, coachTrait, name } from '../career/people';
import { pushScene, type SceneOption } from '../career/scenes';
import { distanceMiles } from '../gen/geo';
import { apRank } from '../season/ratings';
import { addDays, dayKey, weekday } from '../season/calendar';
import { spend, type ActionResult } from '../roster/program';
import { ensureMedia, line, me, moveRep, rivalKey, schoolName, tell } from './state';

/** Rivalries between programs (13.15) and how other coaches feel about you (13.16). Every value here is hidden. */

// ---------------- rivalries ----------------

const TROPHIES = ['the Old Lantern', 'the Iron Skillet', 'the River Bell', 'the Copper Whistle', 'the Railroad Spike', 'the Governor\'s Ladder', 'the Milk Can', 'the Broken Oar'];

/** Where a rivalry starts before anything has happened: maps, leagues and a yearly series. */
function baseHeat(world: World, a: string, b: string): number {
  const x = world.teams[a]; const y = world.teams[b];
  if (!x || !y || x.level !== y.level) return 0;
  const s = world.schools[a]; const o = world.schools[b];
  const d = distanceMiles(s.lat, s.lon, o.lat, o.lon);
  const league = x.conferenceId === y.conferenceId;
  const series = world.seasonState?.rivalries.some((r) => rivalKey(r.a, r.b) === rivalKey(a, b));
  return clamp((league ? 16 : 0) + (series ? 34 : 0) + (d < 60 ? 26 : d < 150 ? 16 : d < 300 ? 6 : 0) + (s.state === o.state ? 9 : 0) + Math.min(x.prestige, y.prestige) * 0.12, 0, 78);
}
export const rivalHeat = (world: World, a: string, b: string): number => world.press?.rivals[rivalKey(a, b)]?.heat ?? baseHeat(world, a, b);
export const isRival = (world: World, a: string, b: string): boolean => rivalHeat(world, a, b) >= 48;

export function stir(world: World, a: string, b: string, d: number, note?: string): RivalryFile | null {
  if (!world.teams[a] || !world.teams[b] || a === b) return null;
  const m = ensureMedia(world);
  const k = rivalKey(a, b);
  const f = (m.rivals[k] ??= { a: k.split('|')[0], b: k.split('|')[1], heat: baseHeat(world, a, b), notes: [] });
  const was = f.heat;
  f.heat = clamp(f.heat + d * (d > 0 ? (110 - f.heat) / 80 : 1), 0, 100);
  if (note) f.notes = [...f.notes, { day: dayKey(world.date), text: note }].slice(-8);
  if (was < 70 && f.heat >= 70 && !f.name && world.teams[a].level === 'D1') f.name = TROPHIES[hashString(k) % TROPHIES.length];
  return f;
}

/** The programs a school can't stand, worst first. */
export function rivalsOf(world: World, id: string, n = 5): { id: string; heat: number; file?: RivalryFile }[] {
  const ids = new Set<string>();
  for (const r of world.seasonState?.rivalries ?? []) { if (r.a === id) ids.add(r.b); if (r.b === id) ids.add(r.a); }
  for (const f of Object.values(world.press?.rivals ?? {})) { if (f.a === id) ids.add(f.b); if (f.b === id) ids.add(f.a); }
  const conf = world.teams[id]?.conferenceId;
  for (const t of Object.values(world.teams)) if (t.conferenceId === conf && t.id !== id) ids.add(t.id);
  return [...ids].filter((x) => world.teams[x]).map((x) => ({ id: x, heat: rivalHeat(world, id, x), file: world.press?.rivals[rivalKey(id, x)] })).filter((x) => x.heat >= 38).sort((a, b) => b.heat - a.heat).slice(0, n);
}

export function rivalWords(heat: number): string {
  if (heat >= 86) return 'Pure hatred. Families split over it.';
  if (heat >= 70) return 'Circled on every calendar in town.';
  if (heat >= 55) return 'A real rivalry, and it is getting worse.';
  if (heat >= 42) return 'They would love to beat you, and the other way around.';
  return 'Not much between them yet.';
}

/** A finished game adds or takes away heat. */
export function rivalryGame(world: World, g: SchedGame): void {
  if (!g.result || !g.homeId || !g.awayId) return;
  const st = world.seasonState!;
  const mine = st.followTeamId;
  const known = world.press?.rivals[rivalKey(g.homeId, g.awayId)];
  const margin = Math.abs(g.result.hs - g.result.as);
  const won = g.result.hs > g.result.as ? g.homeId : g.awayId;
  const lost = won === g.homeId ? g.awayId : g.homeId;
  const big = g.kind === 'ncaa' || g.kind === 'conf-tourney';
  const ranked = !!apRank(st, g.homeId) && !!apRank(st, g.awayId);
  const isMine = g.homeId === mine || g.awayId === mine;
  // Only keep a file on pairs with something between them, so saves stay small.
  if (!known && !isMine && !(world.teams[g.homeId]?.level === 'D1' && (big || ranked) && baseHeat(world, g.homeId, g.awayId) > 30)) return;
  let d = -0.6;
  if (margin <= 4 || g.result.ot) d += 4;
  if (big) d += 5;
  if (ranked) d += 3;
  if (margin >= 28) d += 3;
  const note = big ? `${schoolName(world, won)} knocked out ${schoolName(world, lost)}, ${Math.max(g.result.hs, g.result.as)}-${Math.min(g.result.hs, g.result.as)}.` : g.result.ot ? `${schoolName(world, won)} won in overtime.` : margin >= 28 ? `${schoolName(world, won)} won by ${margin} and did not slow down.` : margin <= 2 ? `${schoolName(world, won)} won it at the end.` : undefined;
  stir(world, g.homeId, g.awayId, d, note);
}

// ---------------- other head coaches ----------------

export const hcOf = (world: World, teamId: string): Coach | undefined => world.coaches[world.teams[teamId]?.headCoachId ?? ''];

/** Where you two start: old bosses, shared staffs, and how easy he is to like. */
function startBond(world: World, c: Coach): number {
  const u = world.career?.user;
  const you = u && world.coaches[u.coachId];
  if (!u || !you) return 0;
  let v = (hashString(`bond:${c.id}`) % 31) - 13 + (you.skills.networking - 10) * 1.2 - (coachTrait(c, 'ego') - 10) * 0.8;
  if (c.mentorId === u.coachId) v += 45;
  if (you.mentorId === c.id) v += 40;
  if (Math.abs(ageOf(world, c) - ageOf(world, you)) < 4) v += 4;
  return clamp(v, -40, 70);
}
export const bondWith = (world: World, coachId: string): number => world.press?.bonds[coachId]?.v ?? (world.coaches[coachId] ? startBond(world, world.coaches[coachId]) : 0);
export function moveBond(world: World, coachId: string | undefined, d: number, note?: string): CoachBond | null {
  const c = coachId ? world.coaches[coachId] : undefined;
  if (!c || !world.career?.user || coachId === world.career.user.coachId) return null;
  const m = ensureMedia(world);
  const b = (m.bonds[c.id] ??= { v: startBond(world, c), notes: [] });
  b.v = clamp(b.v + d, -100, 100);
  if (note) b.notes = [...b.notes, { day: dayKey(world.date), text: note }].slice(-6);
  return b;
}
export function bondWords(v: number): string {
  if (v >= 60) return 'A real friend. He would pick up at two in the morning.';
  if (v >= 30) return 'You get along well and trade film in the summer.';
  if (v >= 8) return 'Friendly. A handshake and a joke before tip.';
  if (v > -12) return 'You know each other. That is about it.';
  if (v > -40) return 'Cold. The handshake lasts as long as it has to.';
  return 'He cannot stand you, and he has said so to other coaches.';
}

/** Coaches worth listing: the ones in your league and anyone you have history with. */
export function knownCoaches(world: World): { c: Coach; v: number; bond?: CoachBond }[] {
  const x = me(world);
  const ids = new Set(Object.keys(world.press?.bonds ?? {}));
  if (x) for (const t of Object.values(world.teams)) if (t.conferenceId === x.t.conferenceId && t !== x.t) ids.add(t.headCoachId);
  return [...ids].map((id) => world.coaches[id]).filter((c): c is Coach => !!c && !c.retired && c.role === 'HC').map((c) => ({ c, v: bondWith(world, c.id), bond: world.press?.bonds[c.id] })).sort((a, b) => Math.abs(b.v) - Math.abs(a.v));
}

/** Pick up the phone. An hour, once a month for each coach. */
export function callCoach(world: World, coachId: string): ActionResult {
  const x = me(world);
  const c = world.coaches[coachId];
  if (!x || !c) return { ok: false, text: 'Nobody picked up.' };
  const day = dayKey(world.date);
  const b = moveBond(world, coachId, 0)!;
  if (b.called && b.called > addDays(day, -28)) return { ok: false, text: 'You talked not long ago. Give it a few weeks.' };
  if (!spend(world, x.t, 1)) return { ok: false, text: 'Not enough hours left this week.' };
  b.called = day;
  const rng = new Rng(`call:${world.seed}:${coachId}:${day}`);
  const warm = b.v + world.coaches[x.u.coachId].skills.networking * 2 + rng.normal(0, 14);
  if (warm < -8) { moveBond(world, coachId, -2); return { ok: true, text: `It went to voicemail. ${c.lastName} sent back one word: "Busy."` }; }
  moveBond(world, coachId, rng.range(5, 10), 'You talked on the phone.');
  moveRep(world, 'coaches', 0.8);
  if (b.v > 45 && rng.chance(0.4)) { x.u.called[`tip:${coachId}`] = day; world.coaches[x.u.coachId].skills.scouting = clamp(world.coaches[x.u.coachId].skills.scouting + 0.12, 1, 20); return { ok: true, text: `You and ${c.lastName} talked for an hour, mostly about how to guard one play. You wrote it on the back of an envelope.` }; }
  return { ok: true, text: rng.pick([`${c.lastName} wanted to talk about anything except basketball. It was a good call.`, `You and ${c.lastName} complained about the same official for ten minutes.`, `${c.lastName} asked how your family was before he asked about your point guard. That counts.`]) };
}

/** After your games: handshakes, blowouts and long memories. */
export function bondGame(world: World, g: SchedGame, techs: number): void {
  const x = me(world);
  if (!x || !g.result || (g.homeId !== x.t.id && g.awayId !== x.t.id)) return;
  const opp = g.homeId === x.t.id ? g.awayId : g.homeId;
  const c = hcOf(world, opp);
  if (!c) return;
  const margin = (g.homeId === x.t.id ? 1 : -1) * (g.result.hs - g.result.as);
  const touchy = coachTrait(c, 'ego') + coachTrait(c, 'temper');
  if (margin >= 30) moveBond(world, c.id, -2 - Math.max(0, touchy - 18) * 0.6, `You beat him by ${margin}.`);
  else if (margin > 0 && (g.kind === 'ncaa' || g.kind === 'conf-tourney')) moveBond(world, c.id, -3, 'You ended his season.');
  else if (Math.abs(margin) <= 5) moveBond(world, c.id, 1.5);
  else moveBond(world, c.id, 0.3);
  if (techs) moveBond(world, c.id, -1.5);
}

/** A recruiting battle one of you just won (7.13). */
export function battle(world: World, winner: string, loser: string, who: string, stars: number): void {
  stir(world, winner, loser, 2 + stars, `${schoolName(world, winner)} beat ${schoolName(world, loser)} for ${who}.`);
  const x = me(world);
  if (x && loser === x.t.id) return;
  if (x && winner === x.t.id) moveBond(world, hcOf(world, loser)?.id, -1 - stars * 0.8, `You beat him for ${who}.`);
}

// ---------------- what friends and enemies do ----------------

export function bondsDay(world: World, day: string): void {
  const x = me(world);
  if (!x) return;
  const rng = new Rng(`bonds:${world.seed}:${day}`);
  const md = day.slice(5);
  if (weekday(day) === 4 && md > '05-01' && md < '06-25' && !x.u.scenes.some((s) => s.kind === 'x-series') && rng.chance(0.09)) {
    // A friend wants a home-and-home. The schedule for next season is built on July 1.
    const pals = Object.values(world.teams).filter((t) => t.level === x.t.level && t.conferenceId !== x.t.conferenceId && t.id !== x.t.id && Math.abs(t.prestige - x.t.prestige) < 30).map((t) => ({ t, c: world.coaches[t.headCoachId] })).filter((y) => y.c && !world.seasonState!.rivalries.some((r) => rivalKey(r.a, r.b) === rivalKey(x.t.id, y.t.id)) && bondWith(world, y.c.id) > 14);
    if (pals.length) { const y = rng.pick(pals); pushScene(world, { kind: 'x-series', personId: y.c.id, title: `${name(y.c)} has an idea for the schedule`, data: { teamId: y.t.id } }); }
  }
  if (weekday(day) !== 1) return;
  // People who do not like you make phone calls.
  const foes = Object.entries(ensureMedia(world).bonds).filter(([id, b]) => b.v < -45 && world.coaches[id]?.role === 'HC' && !world.coaches[id].real);
  if (foes.length && (x.t.program?.heat ?? 0) > 12 && rng.chance(0.04)) {
    x.t.program!.heat = clamp(x.t.program!.heat + 6, 0, 100);
    x.t.program!.flags = [...(x.t.program!.flags ?? []), { day, text: 'Someone at another school reported you to the league office.' }].slice(-8);
    tell(world, { scope: 'local', topic: 'rumor', title: 'Somebody filed a complaint about your recruiting', body: line(world, 'complaint', ['The league office would not say who called. You have a guess.', 'An anonymous tip, sent on a Sunday, with dates and times. Whoever it was has been keeping notes.', 'The complaint came from another coach. That is all your athletic director would tell you.'], rng), teamIds: [x.t.id], you: true, inbox: true });
  }
}

export function seriesScene(world: World, p: PendingScene): { place: string; says: string; options: SceneOption[] } {
  const id = String(p.data?.teamId);
  return { place: 'A call that starts with ten minutes about golf.', says: world.coaches[p.personId ?? '']?.real ? `He wants two years of home and home: his place, then yours. ${schoolName(world, id)} against your team every December. He thinks the players would love it, and so would the people who sell tickets.` : `"Two years. You come here, then we come to you. ${schoolName(world, id)} against your guys, every December. The players would love it, and so would the people who sell tickets."`, options: [{ id: 'yes', label: 'Put it on paper.' }, { id: 'long', label: 'Make it four years and give it a trophy.' }, { id: 'no', label: 'I like you too much to play you.' }] };
}
export function answerSeries(world: World, p: PendingScene, id: string): string {
  const x = me(world);
  const opp = String(p.data?.teamId);
  if (!x || !world.teams[opp]) return 'It never got past the idea.';
  if (id === 'no') { moveBond(world, p.personId, -3); return 'He laughed. He also stopped laughing a little early.'; }
  world.seasonState!.rivalries.push({ a: x.t.id, b: opp, yearsLeft: id === 'long' ? 5 : 3 });
  moveBond(world, p.personId, 9, 'You agreed to play each other every year.');
  stir(world, x.t.id, opp, id === 'long' ? 14 : 7, 'The two coaches agreed to a yearly series.');
  tell(world, { scope: 'local', topic: 'rivalry', title: `${schoolName(world, x.t.id)} and ${schoolName(world, opp)} agree to a series`, body: `The teams will meet every December for the next ${id === 'long' ? 'four' : 'two'} years.${id === 'long' ? ' There will be a trophy, once somebody finds one ugly enough.' : ''}`, teamIds: [x.t.id, opp], you: true });
  return id === 'long' ? 'You spent another hour arguing about what the trophy should be.' : 'It starts next season.';
}

/** Once a year, old arguments cool off. */
export function bondsNewYear(world: World): void {
  const m = ensureMedia(world);
  for (const [k, f] of Object.entries(m.rivals)) {
    if (!world.teams[f.a] || !world.teams[f.b]) { delete m.rivals[k]; continue; }
    const base = baseHeat(world, f.a, f.b);
    f.heat = base + (f.heat - base) * 0.82;
    f.notes = f.notes.slice(-5);
  }
  const mine = world.seasonState?.followTeamId;
  const all = Object.entries(m.rivals).filter(([, f]) => f.a !== mine && f.b !== mine).sort((a, b) => b[1].heat - a[1].heat);
  for (const [k] of all.slice(220)) delete m.rivals[k];
  for (const [id, b] of Object.entries(m.bonds)) { b.v *= 0.93; if (!world.coaches[id] || world.coaches[id].retired) delete m.bonds[id]; }
}
