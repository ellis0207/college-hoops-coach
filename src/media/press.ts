import type { MediaFigure, PresserKind, PresserState, SchedGame, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { overall } from '../gen/player';
import { banFor } from '../league/state';
import { addDays, dayKey, seasonCalendar, weekday } from '../season/calendar';
import { apRank } from '../season/ratings';
import { notify } from '../season/inbox';
import { recordOf, teamGames } from '../season/standings';
import { place } from './awards';
import { bondWith, hcOf, isRival, moveBond, stir } from './bonds';
import { applyFx } from './fx';
import { beatWriters, ensureMedia, fill, line, me, moveRep, moveReporter, reporterRel, reporters, schoolName, tell } from './state';
import { QUESTIONS, question, type Answer, type Ctx } from './questions';

/** Press conferences and interviews (13.04-13.06, 13.18). You pick what to say. What it costs shows up later. */

const TITLES: Record<PresserKind, [string, string]> = {
  pregame: ['Pregame press conference', 'A folding table, a school banner, and a microphone that hums.'], postgame: ['Postgame press conference', 'Ten minutes after the buzzer. Your tie is already off.'],
  sideline: ['On-court interview', 'The band is still playing, and the headset is too big.'], signing: ['Signing day press conference', 'Letters are in. The recruiting writers have the front row.'],
  hired: ['Your introductory press conference', 'A new polo shirt with the fold lines still in it.'], fired: ['One last press conference', 'The parking lot is full of news vans.'],
  'media-day': ['Conference media day', 'A hotel ballroom, every coach in the league, and the same eleven questions.'], selection: ['Selection Sunday', 'The team is in the next room. So are the cameras.'],
  'season-end': ['End-of-season press conference', 'The gym is dark behind you.'], sanction: ['Facing the press about the ruling', 'The lawyers wrote you a page. It is in your pocket.'],
  radio: ['Your weekly radio show', 'A booth at a restaurant in town, with the crowd close enough to touch.'], podcast: ['A podcast wants an hour', 'Headphones, two chairs, and nobody in a hurry.'], 'one-on-one': ['A long interview', 'One writer, one recorder, two cups of coffee.'],
};
const COUNT: Partial<Record<PresserKind, number>> = { sideline: 1, hired: 3, fired: 2, 'media-day': 3, podcast: 3, 'one-on-one': 3, radio: 2, sanction: 2, selection: 2 };
const LAST: Partial<Record<PresserKind, number>> = { postgame: 1, sideline: 0, pregame: 0, radio: 1, podcast: 7, 'one-on-one': 10, fired: 6, hired: 4 };
const ALWAYS: PresserKind[] = ['hired', 'fired', 'sanction'];

export function streakOf(world: World, teamId: string): number {
  let n = 0;
  for (const g of teamGames(world.seasonState!, teamId).filter((x) => x.result).reverse()) {
    const w = (g.homeId === teamId) === g.result!.hs > g.result!.as;
    if (n === 0) n = w ? 1 : -1; else if (w === n > 0) n += w ? 1 : -1; else break;
  }
  return n;
}

function context(world: World, teamId: string, g?: SchedGame, techs = 0): { ctx: Ctx; vars: Record<string, string> } {
  const st = world.seasonState!;
  const t = world.teams[teamId];
  const m = ensureMedia(world);
  const day = dayKey(world.date);
  const cal = seasonCalendar(world.season);
  const opp = g ? (g.homeId === teamId ? g.awayId : g.homeId) : undefined;
  const won = g?.result ? (g.homeId === teamId) === g.result.hs > g.result.as : undefined;
  const box = g ? st.boxScores[g.id] : undefined;
  const side = box ? (box.homeId === teamId ? box.home : box.away) : null;
  const top = side && [...side.players].sort((a, b) => b.pts - a.pts)[0];
  const ps = t.playerIds.map((id) => world.players[id]).filter(Boolean).sort((a, b) => overall(b.ratings, b.position) - overall(a.ratings, a.position));
  const star = (top && world.players[top.playerId]) ?? ps[0];
  const r = recordOf(st, teamId);
  const oc = opp ? hcOf(world, opp) : undefined;
  const b = oc ? bondWith(world, oc.id) : 0;
  const streak = streakOf(world, teamId);
  const order = m.preseason?.season === world.season ? m.preseason.conf[t.conferenceId] ?? [] : [];
  const x = me(world);
  const mine = apRank(st, teamId); const theirs = opp ? apRank(st, opp) : null;
  const ctx: Ctx = {
    won, margin: g?.result ? Math.abs(g.result.hs - g.result.as) : 0, ranked: !!mine, oppRanked: !!theirs, rival: !!opp && isRival(world, teamId, opp), streak, early: day < `${world.season}-11-20` && day > `${world.season}-07-01`, late: day > `${world.season + 1}-02-10`,
    winPct: r.w + r.l ? r.w / (r.w + r.l) : 0.5, hot: !!x && r.w + r.l > 10 && r.w / (r.w + r.l) > 0.72 && (world.coaches[x.u.coachId]?.reputation ?? 0) > 30, hurt: ps.slice(0, 7).some((p) => p.injury && p.injury.days > 5), star: !!star,
    kid: !!side && side.players.filter((l) => l.seconds > 900 && world.players[l.playerId]?.classYear === 'FR').length >= 2, techs: techs > 0, storm: !!m.storm && m.storm.until >= day, ot: !!g?.result?.ot,
    upset: won === true && !!opp && ((!!theirs && (!mine || mine > theirs + 8)) || world.teams[opp].prestige > t.prestige + 28), postseason: !!g && ['ncaa', 'conf-tourney', 'nit', 'cbi', 'level-champ'].includes(g.kind), portal: day > cal.selectionSunday,
    bubble: !!m.bubble && day > `${world.season + 1}-01-25` && day <= cal.selectionSunday && (m.bubble.in.includes(teamId) || m.bubble.out.includes(teamId)), realign: !!world.life?.moves.some((y) => (y.status === 'rumor' || y.status === 'announced') && (y.from === t.conferenceId || y.to === t.conferenceId)),
    friend: b > 38, foe: b < -35, level: t.level, ban: !!banFor(world, teamId), inField: !!st.tourneys.ncaa?.seeds.some((s) => s.teamId === teamId) || Object.values(st.tourneys).some((q) => q.kind === 'level-champ' && q.seeds.some((s) => s.teamId === teamId)),
    tenure: x ? world.season - x.u.hired : 0, title: Object.values(st.tourneys).some((q) => (q.kind === 'ncaa' || q.kind === 'level-champ') && q.championId === teamId),
  };
  const vars: Record<string, string> = { opp: opp ? schoolName(world, opp) : 'them', star: star ? `${star.firstName} ${star.lastName}` : 'your best player', starId: star?.id ?? '', n: ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'][Math.abs(streak)] ?? 'a lot of', place: order.length ? place(order.indexOf(teamId) + 1) : 'in the middle', storm: m.storm?.text ?? 'the story' };
  if (!order.length) vars.noPick = '1';
  return { ctx, vars };
}

/** Put a press conference on your calendar. */
export function callPresser(world: World, kind: PresserKind, o: { game?: SchedGame; techs?: number; byId?: string; teamId?: string } = {}): PresserState | null {
  const x = me(world);
  const teamId = x?.t.id ?? o.teamId;
  const m = ensureMedia(world);
  if (!world.career?.user || !teamId || !world.teams[teamId]) return null;
  if (m.mode === 'staff' && !ALWAYS.includes(kind)) return null;
  if (m.pressers.length >= 3) { if (!ALWAYS.includes(kind) && kind !== 'selection') return null; skipPresser(world, m.pressers[0].id); }
  const day = dayKey(world.date);
  const rng = new Rng(`presser:${world.seed}:${day}:${kind}:${o.game?.id ?? 0}`);
  const { ctx, vars } = context(world, teamId, o.game, o.techs);
  const n = COUNT[kind] ?? (ctx.rival || ctx.postseason || ctx.storm || ctx.techs ? 3 : 2);
  const pool = QUESTIONS.filter((q) => q.k.includes(kind) && (!q.if || q.if(ctx)) && !(q.id === 'day-picked' && vars.noPick));
  const used = (m.used.questions ??= []);
  const qs: PresserState['qs'] = [];
  const team = beatWriters(world, teamId);
  const wide = reporters(world, ['national-columnist', 'tv-analyst']);
  const who = (q: string): MediaFigure | undefined => (o.byId ? world.media[o.byId] : kind === 'radio' ? reporters(world, ['radio-host'])[0] : q.startsWith('realign') || rng.chance(ctx.postseason || kind === 'media-day' ? 0.5 : 0.15) ? (wide.length ? rng.pick(wide) : undefined) : team.length ? rng.pick(team) : wide[0]);
  while (qs.length < n && pool.length) {
    // Recently asked questions wait their turn.
    const q = rng.weighted(pool, pool.map((y) => { const at = used.lastIndexOf(QUESTIONS.indexOf(y)); return (y.w ?? 1) * (at < 0 ? 1 : used.length - at < 6 ? 0.04 : 0.3); }));
    pool.splice(pool.indexOf(q), 1);
    used.push(QUESTIONS.indexOf(q));
    const by = who(q.id);
    qs.push({ q: q.id, ...(by ? { byId: by.id } : {}), vars: { ...vars, text: fill(line(world, `q-${q.id}`, q.q, rng, vars), {}) } });
  }
  used.splice(0, Math.max(0, used.length - 30));
  if (!qs.length) return null;
  const [title, setting] = TITLES[kind];
  const p: PresserState = { id: m.nextId++, kind, day, until: addDays(day, LAST[kind] ?? 3), title: ctx.postseason && kind === 'pregame' ? 'Tournament press conference' : title, place: setting, ...(o.game ? { gameId: o.game.id, oppId: o.game.homeId === teamId ? o.game.awayId : o.game.homeId } : {}), qs, step: 0, said: [] };
  m.pressers.push(p);
  if (kind !== 'postgame' && kind !== 'sideline' && kind !== 'pregame') notify(world.seasonState!, world.date, { kind: 'career', title: p.title, body: kind === 'podcast' || kind === 'one-on-one' ? 'They will work around your schedule. The offer is on the Media page.' : 'The press is waiting. You will find it on the Media page.', teamId });
  return p;
}

export interface Asked { text: string; by: MediaFigure | null; options: { i: number; label: string }[] }
export function currentQuestion(world: World, p: PresserState): Asked | null {
  const s = p.qs[p.step];
  const q = s && question(s.q);
  if (!q) return null;
  // The order changes, so the safe answer is never always in the same place.
  const order = new Rng(`order:${p.id}:${p.step}`).shuffle(q.o.map((_, i) => i));
  return { text: s.vars.text, by: s.byId ? world.media[s.byId] ?? null : null, options: order.map((i) => ({ i, label: fill(q.o[i].a, s.vars) })) };
}

const SLIPS = ['It came out sharper than you meant it.', 'You stumbled over the middle of it, and that is the part they used.', 'You talked for a minute longer than you should have.', 'It sounded better in your head.'];

export function answerPresser(world: World, id: number, i: number): string {
  const m = ensureMedia(world);
  const p = m.pressers.find((x) => x.id === id);
  const s = p?.qs[p.step];
  const q = s && question(s.q);
  const o: Answer | undefined = q?.o[i];
  const u = world.career?.user;
  const c = u && world.coaches[u.coachId];
  if (!p || !s || !o || !c) return '';
  const rng = new Rng(`answer:${world.seed}:${p.id}:${p.step}:${i}`);
  const by = s.byId ? world.media[s.byId] : undefined;
  const rel = by ? reporterRel(world, by.id) : 50;
  // A coach who is good with the press gets more out of a good answer. A hostile reporter gives back less.
  const slip = rng.chance(clamp(0.17 - c.skills.media * 0.011 + (rel < 30 ? 0.06 : 0), 0.01, 0.25));
  const k = clamp(0.6 + c.skills.media / 24 + (rel - 50) / 220, 0.5, 1.5) * (slip ? 0.25 : 1);
  const bad = slip ? 1.5 : clamp(1.25 - c.skills.media / 45, 0.75, 1.2);
  const x = me(world);
  const scaled = Object.fromEntries(Object.entries(o.fx).map(([a, v]) => [a, v! > 0 ? v! * k : v! * bad]));
  if (x) applyFx(world, scaled);
  else for (const key of ['recruits', 'coaches', 'ads', 'media', 'fans', 'rivals'] as const) if (scaled[key]) moveRep(world, key, scaled[key] as number);
  moveReporter(world, by?.id, (o.ask ?? 0) + (o.fx.media ?? 0) * 0.9 + 0.4);
  if (x && o.star && s.vars.starId) {
    const pl = world.players[s.vars.starId];
    if (pl?.morale !== undefined) pl.morale = clamp(pl.morale + o.star, 0, 100);
    if (x.t.program && pl) x.t.program.rel[pl.id] = clamp((x.t.program.rel[pl.id] ?? 50) + o.star * 0.8, 0, 100);
  }
  if (x && o.opp && p.oppId) {
    moveBond(world, hcOf(world, p.oppId)?.id, o.opp, Math.abs(o.opp) >= 5 ? `You said "${fill(o.a, s.vars)}"` : undefined);
    if (o.opp <= -5) stir(world, x.t.id, p.oppId, 3, 'Something said at a press conference.');
  }
  if (o.bet) m.bets.push({ kind: o.bet, day: dayKey(world.date), ...(p.oppId ? { oppId: p.oppId } : {}), text: fill(o.a, s.vars) });
  c.skills.media = clamp(c.skills.media + 0.018, 1, 20);
  const loud = by?.style === 'hot-take' ? 0.9 : 0.6;
  if (o.h && rng.chance(slip ? 1 : loud)) {
    const t = x?.t.id;
    const lead = c.lastName;
    tell(world, { scope: 'local', topic: 'quote', byId: by?.id, title: `${lead}: ${o.h}`, you: true, teamIds: [...(t ? [t] : []), ...(p.oppId ? [p.oppId] : [])], body: `Asked "${s.vars.text}" ${lead} answered: "${fill(o.a, s.vars)}"${slip ? ` ${line(world, 'slip-h', ['The answer went around the league by nightfall.', 'It did not help.', 'The school said the coach would have nothing to add.'], rng)}` : ''}` });
  }
  const reply = `${slip ? `${line(world, 'slip', SLIPS, rng)} ` : ''}${fill(o.r, s.vars)}`;
  p.said.push({ q: s.vars.text, a: fill(o.a, s.vars), reply });
  p.step++;
  return reply;
}
/** Walk away from the microphone. */
export function closePresser(world: World, id: number): void { const m = ensureMedia(world); m.pressers = m.pressers.filter((x) => x.id !== id); }

/** Send an assistant. It costs a little, and more for the big ones. */
export function skipPresser(world: World, id: number): string {
  const m = ensureMedia(world);
  const p = m.pressers.find((x) => x.id === id);
  if (!p) return '';
  closePresser(world, id);
  if (p.step > 0) return 'You thanked everyone and left.';
  const big = ALWAYS.includes(p.kind) || p.kind === 'selection' || p.kind === 'media-day' || p.kind === 'season-end';
  if (p.kind === 'podcast' || p.kind === 'one-on-one') { moveReporter(world, p.qs[0]?.byId, -3); return 'You passed. They said they understood.'; }
  moveRep(world, 'media', big ? -3 : -0.5);
  if (big) { moveRep(world, 'fans', -1); for (const q of p.qs) moveReporter(world, q.byId, -2); }
  return big ? 'An assistant read a statement. The empty chair got more attention than the statement.' : 'One of your assistants took the questions. Nobody seemed to mind.';
}

export function setPressMode(world: World, mode: 'all' | 'big' | 'staff'): void { ensureMedia(world).mode = mode; }

/** After your game. */
export function postgamePresser(world: World, g: SchedGame, techs: number): void {
  const x = me(world);
  if (!x || !g.result) return;
  const m = ensureMedia(world);
  m.pressers = m.pressers.filter((p) => p.kind !== 'pregame');
  const { ctx } = context(world, x.t.id, g, techs);
  const big = ctx.upset || ctx.rival || ctx.postseason || ctx.techs || (ctx.margin >= 30 && !ctx.won) || ctx.streak <= -4 || (ctx.oppRanked && ctx.won) || (ctx.ranked && !ctx.won) || ctx.storm;
  const rng = new Rng(`post:${world.seed}:${g.id}`);
  if (m.mode === 'all' ? rng.chance(big ? 1 : 0.6) : big) callPresser(world, ctx.won && !techs && g.tv && /ESPN$|CBS|FOX|TNT/i.test(g.tv) && rng.chance(0.4) ? 'sideline' : 'postgame', { game: g, techs });
}

export function pressDay(world: World, day: string): void {
  const m = ensureMedia(world);
  for (const p of [...m.pressers]) if (p.until < day) { if (p.step >= p.qs.length) closePresser(world, p.id); else skipPresser(world, p.id); }
  const x = me(world);
  if (!x) return;
  const st = world.seasonState!;
  const cal = seasonCalendar(world.season);
  const rng = new Rng(`press:${world.seed}:${day}`);
  const next = st.games.find((g) => g.day === day && !g.result && (g.homeId === x.t.id || g.awayId === x.t.id));
  if (next?.homeId && next.awayId) {
    const { ctx } = context(world, x.t.id, next);
    if (ctx.rival || ctx.oppRanked || ctx.postseason || ctx.foe ? rng.chance(m.mode === 'all' ? 1 : 0.75) : m.mode === 'all' && rng.chance(0.3)) callPresser(world, 'pregame', { game: next });
  }
  if (day === `${world.season}-10-15`) callPresser(world, 'media-day');
  if (day === addDays(cal.earlySigning, 1) && Object.values(world.players).some((p) => p.recruit?.to === x.t.id && p.recruit.signed)) callPresser(world, 'signing');
  if (day === addDays(cal.selectionSunday, 1) && x.t.level === 'D1' && (st.tourneys.ncaa?.seeds.some((s) => s.teamId === x.t.id) || m.bubble?.in.includes(x.t.id) || m.bubble?.out.includes(x.t.id))) callPresser(world, 'selection');
  if (weekday(day) === 1 && day > cal.opening && day < cal.selectionSunday && (m.mode === 'all' ? rng.chance(0.55) : rng.chance(0.2))) callPresser(world, 'radio');
  const off = day > cal.title || day < cal.opening;
  if (off && rng.chance(0.012)) { const ps = reporters(world, ['podcaster']); if (ps.length) callPresser(world, 'podcast', { byId: rng.pick(ps).id }); }
  if (rng.chance(0.006)) { const ps = [...beatWriters(world, x.t.id), ...reporters(world, ['national-columnist'])]; if (ps.length) callPresser(world, 'one-on-one', { byId: rng.pick(ps).id }); }
  // The season is over when there is nothing left to play.
  const key = `press-end:${world.season}`;
  if (day > cal.selectionSunday && day <= addDays(cal.title, 3) && !x.u.called[key] && !st.games.some((g) => !g.result && (g.homeId === x.t.id || g.awayId === x.t.id)) && x.u.hired <= world.season) { x.u.called[key] = day; callPresser(world, 'season-end'); }
}
