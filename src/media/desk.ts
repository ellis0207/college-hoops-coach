import type { MediaFigure, Player, SchedGame, World } from '../core/types';
import { Rng } from '../core/rng';
import type { GameResult, TeamBox } from '../sim/types';
import { overall } from '../gen/player';
import { addDays, daysBetween, dayKey, parseKey, seasonCalendar, weekday } from '../season/calendar';
import { apRank, selectionScore } from '../season/ratings';
import { recordOf, wl } from '../season/standings';
import { selectField } from '../season/tourneys';
import { canPlayOn } from '../league/state';
import { battle, isRival } from './bonds';
import { andList, beatWriters, ensureMedia, homeTeam, line, personName, reporters, schoolName, tell } from './state';
import * as L from './lines';

/** The news desk (13.01-13.03, 13.07, 13.11, 13.14, 7.13): reads what happened yesterday and writes about it. */

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (day: string) => MONTHS[parseKey(day).month - 1];
const starOf = (b: TeamBox) => [...b.players].sort((x, y) => y.pts - x.pts)[0];
const POSITION: Record<Player['position'], string> = { PG: 'point guard', SG: 'shooting guard', SF: 'small forward', PF: 'power forward', C: 'center' };
const pickBy = (world: World, rng: Rng, roles: MediaFigure['role'][]): string | undefined => { const xs = reporters(world, roles); return xs.length ? rng.pick(xs).id : undefined; };
const localBy = (world: World, teamId: string, rng: Rng): string | undefined => { const xs = beatWriters(world, teamId); return xs.length ? rng.pick(xs).id : undefined; };

// ---------------- game stories ----------------

function storyVars(world: World, g: SchedGame, box?: GameResult): Record<string, string | number> {
  const st = world.seasonState!;
  const homeWon = g.result!.hs > g.result!.as;
  const w = homeWon ? g.homeId : g.awayId;
  const l = homeWon ? g.awayId : g.homeId;
  const wb = box ? (homeWon ? box.home : box.away) : null;
  const lb = box ? (homeWon ? box.away : box.home) : null;
  const s = wb && starOf(wb); const o = lb && starOf(lb);
  return {
    w: schoolName(world, w), l: schoolName(world, l), hi: Math.max(g.result!.hs, g.result!.as), lo: Math.min(g.result!.hs, g.result!.as), m: Math.abs(g.result!.hs - g.result!.as),
    r: apRank(st, l) ?? '', rw: apRank(st, w) ?? '', month: monthOf(g.day), mins: 40 + g.result!.ot * 5, star: s?.name ?? schoolName(world, w), pts: s?.pts ?? 0, lstar: o?.name ?? '', lpts: o?.pts ?? 0,
    lead: wb?.bigLead ?? 0, hole: lb?.bigLead ?? 0, where: g.neutral ? (g.site ? `in ${g.site}` : 'on a neutral floor') : homeWon ? 'at home' : 'on the road',
  };
}

export function gameStory(world: World, g: SchedGame, rng: Rng): { title: string; body: string } {
  const st = world.seasonState!;
  const box = st.boxScores[g.id];
  const v = storyVars(world, g, box);
  const m = Number(v.m);
  const say = (k: string, bank: readonly string[]) => line(world, k, bank, rng, v);
  const title = v.r && (!v.rw || Number(v.rw) > Number(v.r) + 12) ? say('g-upset', L.UPSET_T) : v.r && v.rw ? say('g-ranked', L.RANKED_T) : g.result!.ot ? say('g-ot', L.OT_T) : m <= 3 ? say('g-close', L.CLOSE_T) : m >= 25 ? say('g-rout', L.ROUT_T) : say('g-win', L.WIN_T);
  const parts = [title.includes(`${v.hi}-${v.lo}`) ? '' : `Final: ${v.w} ${v.hi}, ${v.l} ${v.lo}${g.result!.ot ? ' in overtime' : ''}.`];
  if (box) {
    parts.push(say('g-r1', L.RECAP_1));
    if (Number(v.hole) >= 12) parts.push(say('g-cb', L.RECAP_COMEBACK)); else if (m >= 20 && Number(v.lead) > m) parts.push(say('g-lead', L.RECAP_BIG)); else parts.push(say('g-r2', L.RECAP_2));
  }
  const winner = g.result!.hs > g.result!.as ? g.homeId : g.awayId;
  parts.push(`${v.w} is ${wl(recordOf(st, winner))}.`);
  return { title, body: parts.filter(Boolean).join(' ') };
}

/** How much a neutral reader would care. */
function interest(world: World, g: SchedGame): number {
  const st = world.seasonState!;
  const a = apRank(st, g.homeId); const b = apRank(st, g.awayId);
  const homeWon = g.result!.hs > g.result!.as;
  const lr = homeWon ? b : a; const wr = homeWon ? a : b;
  const m = Math.abs(g.result!.hs - g.result!.as);
  let v = (a ? 14 - a * 0.3 : 0) + (b ? 14 - b * 0.3 : 0);
  if (lr && !wr) v += 22 - lr * 0.5;
  if (g.result!.ot) v += 4;
  if (m <= 3) v += 3;
  v += (world.teams[g.homeId].prestige + world.teams[g.awayId].prestige) * 0.05;
  if (isRival(world, g.homeId, g.awayId)) v += 5;
  if (g.kind === 'ncaa') v += 18 + (g.round ?? 0) * 6;
  if (g.kind === 'conf-tourney') v += 3;
  return v;
}

export function yesterday(world: World, day: string, rng: Rng): void {
  const st = world.seasonState!;
  const y = addDays(day, -1);
  const mine = homeTeam(world);
  const played = st.games.filter((g) => g.day === y && g.result);
  if (!played.length) return;
  const d1 = played.filter((g) => world.teams[g.homeId]?.level === 'D1' && world.teams[g.awayId]?.level === 'D1').map((g) => ({ g, v: interest(world, g) })).sort((a, b) => b.v - a.v);
  const post = (g: SchedGame, scope: 'national' | 'conference') => {
    const s = gameStory(world, g, rng);
    tell(world, { scope, topic: 'game', ...s, teamIds: [g.homeId, g.awayId], ...(scope === 'conference' ? { confId: world.teams[g.homeId].conferenceId } : {}), byId: pickBy(world, rng, scope === 'national' ? ['national-columnist', 'tv-analyst'] : ['radio-host', 'podcaster', 'tv-analyst']), big: g.kind === 'ncaa' && (g.round ?? 0) >= 4 });
  };
  const isMine = (g: SchedGame) => g.homeId === mine?.id || g.awayId === mine?.id;
  const used = new Set<number>();
  for (const x of d1.filter((q) => !isMine(q.g)).slice(0, d1.length > 60 ? 3 : 2)) if (x.v > 19) { post(x.g, 'national'); used.add(x.g.id); }
  if (mine) {
    const near = played.filter((g) => !used.has(g.id) && !isMine(g) && (world.teams[g.homeId]?.conferenceId === mine.conferenceId || world.teams[g.awayId]?.conferenceId === mine.conferenceId)).map((g) => ({ g, v: interest(world, g) })).sort((a, b) => b.v - a.v);
    if (near[0]) post(near[0].g, 'conference');
  }
  bestLines(world, played.filter((g) => world.teams[g.homeId]?.level === 'D1'));
}

/** Player of the week is chosen from the best single games. */
function bestLines(world: World, gs: SchedGame[]): void {
  const m = ensureMedia(world);
  const conf = homeTeam(world)?.conferenceId;
  for (const g of gs) {
    const box = world.seasonState!.boxScores[g.id];
    if (!box) continue;
    for (const [b, o] of [[box.home, box.away], [box.away, box.home]]) for (const l of b.players) {
      const v = l.pts + (l.oreb + l.dreb) * 0.9 + l.ast * 1.2 + (l.stl + l.blk) * 1.8 - l.tov - (l.fga - l.fgm) * 0.6 + (b.score > o.score ? 5 : 0) + (world.seasonState!.net[o.teamId] ?? 0) * 0.3;
      if (v > (world.teams[b.teamId]?.conferenceId === conf ? 22 : 38)) m.week.push({ id: l.playerId, teamId: b.teamId, v, line: `${andList([`${l.pts} points`, ...(l.oreb + l.dreb > 1 ? [`${l.oreb + l.dreb} rebounds`] : []), ...(l.ast > 1 ? [`${l.ast} assists`] : [])])} against ${schoolName(world, o.teamId)}` });
    }
  }
}

export function playerOfWeek(world: World): void {
  const m = ensureMedia(world);
  const mine = homeTeam(world);
  const rows = [...m.week].sort((a, b) => b.v - a.v);
  m.week = [];
  const give = (r: (typeof rows)[number] | undefined, scope: 'national' | 'conference') => {
    const p = r && world.players[r.id];
    if (!r || !p) return;
    const c = world.conferences[world.teams[r.teamId].conferenceId];
    tell(world, { scope, ...(scope === 'conference' ? { confId: c.id } : {}), topic: 'award', title: `${personName(p)} is the ${scope === 'national' ? 'national' : c.short} player of the week`, body: `The ${schoolName(world, r.teamId)} ${POSITION[p.position]} had ${r.line}.`, teamIds: [r.teamId], you: r.teamId === mine?.id, inbox: r.teamId === mine?.id });
    if (r.teamId === mine?.id && p.morale !== undefined) p.morale = Math.min(100, p.morale + 2);
  };
  give(rows[0], 'national');
  if (mine) give(rows.find((r) => world.teams[r.teamId]?.conferenceId === mine.conferenceId && r !== rows[0]), 'conference');
}

// ---------------- everything around the games ----------------

export function transactions(world: World, day: string, rng: Rng): void {
  const mine = homeTeam(world);
  const you = world.career?.user?.coachId;
  const level = mine?.level ?? 'D1';
  for (const mv of world.career?.moves.filter((x) => x.day === day && x.kind !== 'interim' && x.coachId !== you) ?? []) {
    const t = world.teams[mv.teamId];
    if (!t || (t.level !== 'D1' && t.level !== level)) continue;
    const near = !!mine && t.conferenceId === mine.conferenceId;
    if (!near && t.prestige < 45) continue;
    const v = { t: schoolName(world, t.id), c: mv.name, wins: world.coaches[mv.coachId]?.careerWins ?? 0 };
    const [tt, bb, k] = mv.kind === 'hired' ? [L.HIRE_T, L.HIRE_B, 'hire'] as const : mv.kind === 'fired' ? [L.FIRE_T, L.FIRE_B, 'fire'] as const : [L.RETIRE_T, L.RETIRE_B, 'retire'] as const;
    const from = mv.kind === 'hired' && mv.fromId && world.schools[mv.fromId] && mv.fromId !== t.id ? ` He comes from ${schoolName(world, mv.fromId)}.` : '';
    tell(world, { scope: near ? 'conference' : 'national', ...(near ? { confId: t.conferenceId } : {}), topic: 'hire', title: line(world, `${k}-t`, tt, rng, v), body: line(world, `${k}-b`, bb, rng, v) + from, teamIds: [t.id, ...(mv.fromId && mv.fromId !== t.id ? [mv.fromId] : [])], byId: pickBy(world, rng, ['national-columnist']), big: t.prestige > 82 });
  }
  // Injuries to players people know.
  const st = world.seasonState!;
  let told = 0;
  for (const g of st.games.filter((x) => x.day === addDays(day, -1) && x.result)) for (const inj of st.boxScores[g.id]?.injuries ?? []) {
    const p = world.players[inj.playerId];
    if (!p?.teamId || !p.injury || p.injury.days < 14 || p.teamId === mine?.id || told >= 2) continue;
    const s = st.playerStats[p.id];
    const ppg = s?.[0] ? s[3] / s[0] : 0;
    const near = world.teams[p.teamId].conferenceId === mine?.conferenceId;
    if (!(near ? ppg > 9 : world.teams[p.teamId].level === 'D1' && ppg > 14 && !!apRank(st, p.teamId))) continue;
    told++;
    const wk = Math.round(p.injury.days / 7);
    const v = { p: personName(p), l: schoolName(world, p.teamId), ppg: ppg.toFixed(1), inj: p.injury.description, weeks: wk >= 10 ? 'the rest of the season' : `about ${wk} weeks` };
    tell(world, { scope: near ? 'conference' : 'national', ...(near ? { confId: mine!.conferenceId } : {}), topic: 'injury', title: line(world, 'inj-t', L.INJURY_T, rng, v), body: line(world, 'inj-b', L.INJURY_B, rng, v), teamIds: [p.teamId] });
  }
}

/** Commitments and the fights before them (7.13). */
export function recruitingBeat(world: World, day: string, rng: Rng): void {
  const mine = homeTeam(world);
  const by = pickBy(world, rng, ['recruiting-writer']);
  const label = (p: Player) => ({ p: personName(p), stars: p.stars, pos: POSITION[p.position], home: p.hometown.state ? `${p.hometown.city}, ${p.hometown.state}` : p.hometown.country });
  let told = 0;
  for (const p of Object.values(world.players)) {
    const f = p.recruit;
    if (f?.committedOn !== day || !f.to || !world.teams[f.to]) continue;
    const lost = Object.entries(f.suitors).filter(([id, s]) => id !== f.to && s.offer && !s.out && world.teams[id]).sort((a, b) => b[1].i - a[1].i).map(([id]) => id);
    const inIt = !!mine && (f.to === mine.id || lost.slice(0, 4).includes(mine.id));
    if (lost[0] && (p.stars >= 4 || inIt)) battle(world, f.to, inIt && f.to !== mine!.id ? mine!.id : lost[0], personName(p), p.stars);
    if (!inIt && (p.stars < 5 || told >= 2)) continue;
    if (inIt && p.stars < 2 && world.teams[f.to].level === 'D1') continue;
    if (!inIt) told++;
    const v = { ...label(p), t: schoolName(world, f.to), o: lost.length ? andList(lost.slice(0, 2).map((x) => schoolName(world, x))) : 'a long list of schools', o1: lost[0] ? schoolName(world, lost[0]) : 'Somebody' };
    tell(world, { scope: inIt ? 'local' : 'national', topic: 'recruiting', title: line(world, 'commit-t', L.COMMIT_T, rng, v), body: line(world, 'commit-b', L.COMMIT_B, rng, v), teamIds: [f.to, ...lost.slice(0, 2)], byId: by, you: inIt, big: p.stars === 5 && inIt });
  }
  // Twice a week, a look at a decision that is getting close.
  if (weekday(day) !== 2 && weekday(day) !== 5) return;
  const lately = ensureMedia(world).news.filter((n) => n.topic === 'recruiting' && n.day > addDays(day, -30)).map((n) => `${n.title} ${n.body}`).join(' ');
  const already = { has: (who: string) => lately.includes(who) };
  const close = Object.values(world.players).filter((p) => p.recruit && !p.recruit.to && p.recruit.trim >= 2 && p.recruit.decide > day && daysBetween(day, p.recruit.decide) <= 24).map((p) => {
    const ids = Object.entries(p.recruit!.suitors).filter(([id, s]) => s.offer && !s.out && world.teams[id]).sort((a, b) => b[1].i - a[1].i).map(([id]) => id);
    return { p, ids, you: !!mine && ids.slice(0, 5).includes(mine.id) };
  }).filter((x) => x.ids.length >= 2 && !already.has(personName(x.p)) && (x.p.stars >= 5 || (x.you && x.p.stars >= 1)));
  if (!close.length) return;
  const x = rng.fork('battle').weighted(close, close.map((c) => c.p.stars + (c.you ? 9 : 0)));
  const a = x.ids[0]; const b = x.you && a !== mine!.id ? mine!.id : x.ids[1];
  const d = daysBetween(day, x.p.recruit!.decide);
  const swap = rng.chance(0.4);
  const v = { ...label(x.p), a: schoolName(world, swap ? b : a), b: schoolName(world, swap ? a : b), when: d <= 8 ? 'within the week' : d <= 16 ? 'in the next two weeks' : 'before the month is out' };
  tell(world, { scope: x.you ? 'local' : 'national', topic: 'recruiting', title: line(world, 'battle-t', L.BATTLE_T, rng, v), body: line(world, 'battle-b', L.BATTLE_B, rng, v), teamIds: [a, b], byId: by, you: x.you });
}

/** Whispers and columns: some of it is even true (13.03, 13.07). */
export function chatter(world: World, day: string, rng: Rng): void {
  const st = world.seasonState!;
  const mine = homeTeam(world);
  const cal = seasonCalendar(world.season);
  const inSeason = day > cal.opening && day <= cal.title;
  const d1 = Object.values(world.teams).filter((t) => t.level === 'D1');
  const good = d1.filter((t) => t.prestige > 60);
  const month = monthOf(day);
  if (rng.chance(inSeason ? 0.35 : 0.14)) {
    const near = mine && rng.chance(0.45);
    const t = near ? rng.pick(Object.values(world.teams).filter((x) => x.conferenceId === mine.conferenceId)) : rng.pick(good.length ? good : d1);
    const v = { t: schoolName(world, t.id), month };
    const hot = Object.values(world.players).filter((p) => p.status === 'hs' && p.stars === 5 && p.recruit && !p.recruit.to && p.recruit.trim >= 1);
    if (!near && hot.length && rng.chance(0.4)) {
      const p = rng.pick(hot);
      const ids = Object.entries(p.recruit!.suitors).filter(([id, s]) => !s.out && world.teams[id]).map(([id]) => id);
      if (ids.length) { const s = rng.pick(ids); tell(world, { scope: 'national', topic: 'rumor', title: `The latest on ${personName(p)}`, body: line(world, 'rum-r', L.RUMOR_RECRUIT, rng, { p: personName(p), t: schoolName(world, s) }), teamIds: [s], byId: pickBy(world, rng, ['recruiting-writer']) }); }
    } else tell(world, { scope: near ? 'conference' : 'national', ...(near ? { confId: t.conferenceId } : {}), topic: 'rumor', title: line(world, 'rum-t', L.RUMOR_T, rng, v), body: line(world, 'rum-b', L.RUMOR_TEAM, rng, v), teamIds: [t.id], byId: pickBy(world, rng, ['national-columnist', 'podcaster', 'radio-host']), you: t.id === mine?.id });
  }
  if ((weekday(day) === 3 || weekday(day) === 6) && inSeason) {
    const top = [...good].sort((a, b) => (st.net[b.id] ?? 0) - (st.net[a.id] ?? 0)).slice(0, 25);
    const t = rng.pick(top.length ? top : d1);
    const star = t.playerIds.map((id) => world.players[id]).filter(Boolean).sort((a, b) => overall(b.ratings, b.position) - overall(a.ratings, a.position))[0];
    const confs = Object.values(world.conferences).filter((c) => c.level === 'D1' && c.tier === 'power');
    const v = { t: schoolName(world, t.id), star: star ? personName(star) : 'a senior guard', conf: confs.length ? rng.pick(confs).short : 'one we forget', month };
    const i = Number(line(world, 'opinion', L.OPINION.map((_, k) => String(k)), rng));
    const o = L.OPINION[i];
    const put = (s: string) => s.replace(/\{(\w+)\}/g, (_m, k: string) => v[k as keyof typeof v] ?? '');
    tell(world, { scope: 'national', topic: 'opinion', title: put(o.t), body: put(o.b), teamIds: /\{t\}|\{star\}/.test(o.t + o.b) ? [t.id] : [], byId: pickBy(world, rng, ['national-columnist']) });
  }
}

// ---------------- rankings with a name on them ----------------

export function powerRankings(world: World, rng: Rng): void {
  const m = ensureMedia(world);
  const st = world.seasonState!;
  // The same voice all season, so moves up and down mean something.
  const byId = m.power.at(-1)?.byId ?? pickBy(world, rng, ['national-columnist', 'tv-analyst', 'podcaster']);
  if (!byId || !world.media[byId]) return;
  const who = world.media[byId];
  const last = new Map(m.power.at(-1)?.rows.map((r, i) => [r.teamId, i + 1]) ?? []);
  const wobble = who.style === 'hot-take' ? 1.7 : who.style === 'analytical' ? 0.5 : 1;
  const rows = Object.keys(st.netRank).filter((id) => st.netRank[id] <= 45).map((id) => {
    const r = recordOf(st, id);
    const mom = teamMomentum(world, id);
    return { id, v: (st.net[id] ?? 0) + mom * (who.style === 'hot-take' ? 1.6 : 0.8) + (r.w + r.l ? (r.w / (r.w + r.l)) * 7 : 0) + rng.normal(0, wobble) };
  }).sort((a, b) => b.v - a.v).slice(0, 15);
  if (rows.length < 15) return;
  const ranking = { day: dayKey(world.date), byId, rows: rows.map((r, i) => {
    const prev = last.get(r.id) ?? null;
    const k = i === 0 ? 'top' : prev === null ? (last.size ? 'new' : 'same') : prev > i + 1 ? 'up' : prev < i + 1 ? 'down' : 'same';
    return { teamId: r.id, prev, note: line(world, `pow-${k}`, L.POWER_NOTE[k], rng) };
  }) };
  m.power.push(ranking);
  if (m.power.length > 6) m.power.shift();
  tell(world, { scope: 'national', topic: 'rankings', title: `Power rankings: ${schoolName(world, rows[0].id)} on top`, body: `${andList(rows.slice(0, 5).map((r) => schoolName(world, r.id)))} are the top five this week.`, teamIds: rows.slice(0, 5).map((r) => r.id), byId });
}
/** Wins less losses over the last five. */
export function teamMomentum(world: World, id: string): number {
  const gs = world.seasonState!.games.filter((g) => g.result && (g.homeId === id || g.awayId === id)).slice(-5);
  return gs.reduce((a, g) => a + ((g.homeId === id) === (g.result!.hs > g.result!.as) ? 1 : -1), 0);
}

/** Who is on the edge of the field, from the same numbers the bracketologist uses (13.11). */
export function bubbleWatch(world: World, day: string, rng: Rng): void {
  const st = world.seasonState!;
  const m = ensureMedia(world);
  const field = selectField(world, st, new Rng(`bracketology:${day}`), 1.5);
  const inn = new Set(field.map((f) => f.teamId));
  const sc = (id: string) => selectionScore(world, st, id);
  const at = field.filter((f) => !f.auto).map((f) => f.teamId).sort((a, b) => sc(a) - sc(b));
  const out = Object.keys(st.netRank).filter((id) => !inn.has(id) && canPlayOn(world, id)).sort((a, b) => sc(b) - sc(a)).slice(0, 12);
  if (at.length < 8 || out.length < 8) return;
  const byId = pickBy(world, rng, ['bracketologist']);
  m.bubble = { day, byId, in: at.slice(0, 8), out: out.slice(0, 8) };
  const mine = homeTeam(world);
  const v = { a: schoolName(world, at[0]), b: schoolName(world, out[0]) };
  let you = '';
  if (mine?.level === 'D1' && canPlayOn(world, mine.id)) {
    const e = field.find((f) => f.teamId === mine.id);
    const k = e?.auto ? (e.seed <= 9 ? 'lock' : 'auto') : e ? (at.indexOf(mine.id) < 8 ? 'in' : 'lock') : out.includes(mine.id) ? 'out' : 'far';
    if (k !== 'far' || (st.netRank[mine.id] ?? 999) < 130) you = ` ${line(world, `bub-${k}`, L.BUBBLE_ME[k], rng, { t: schoolName(world, mine.id) })}`;
  }
  tell(world, { scope: 'national', topic: 'bubble', title: line(world, 'bubble-t', L.BUBBLE_T, rng, v), body: `Last four in: ${andList(at.slice(0, 4).map((x) => schoolName(world, x)))}. First four out: ${andList(out.slice(0, 4).map((x) => schoolName(world, x)))}.${you}`, teamIds: [...at.slice(0, 4), ...out.slice(0, 4)], byId, you: !!you, inbox: !!you && weekday(day) === 1 });
}

/** Your own game gets a story the moment it ends. */
export function localRecap(world: World, g: SchedGame, rng: Rng): void {
  const mine = homeTeam(world);
  if (!mine) return;
  const s = gameStory(world, g, rng);
  tell(world, { scope: 'local', topic: 'game', ...s, teamIds: [g.homeId, g.awayId], byId: localBy(world, mine.id, rng), you: true });
}
