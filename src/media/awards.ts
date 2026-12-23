import type { AwardRow, AwardWinner, Coach, Level, Player, PreseasonPicks, StatLine, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { adultName } from '../gen/names';
import { overall } from '../gen/player';
import { addDays, dayKey, seasonCalendar } from '../season/calendar';
import { preseasonPrior } from '../season/ratings';
import { records } from '../season/standings';
import { confTourneyDrawDay, gameById } from '../season/tourneys';
import { andList, ensureMedia, moveRep, personName, schoolName, tell } from './state';

/** Every award the sport hands out (13.19), preseason picks (13.12) and the Hall of Fame class (13.20). */

interface Row { p: Player; teamId: string; v: number; g: number; d: number; pts: number; reb: number; ast: number }

/** One number for a player's season, the way a voter would feel it: production, and whether the team won. Hidden. */
function seasonRows(world: World, level: Level): Row[] {
  const st = world.seasonState!;
  const recs = records(st);
  const out: Row[] = [];
  for (const t of Object.values(world.teams)) {
    if (t.level !== level) continue;
    const r = recs.get(t.id);
    const games = r ? r.w + r.l : 0;
    if (games < 10) continue;
    const pct = r!.w / games;
    for (const id of t.playerIds) {
      const p = world.players[id];
      const s: StatLine | undefined = st.playerStats[id];
      if (!p || !s || s[0] < games * 0.6 || s[2] / 60 / s[0] < 18) continue;
      const g = s[0];
      const score = (s[3] + 0.4 * s[4] - 0.7 * s[5] - 0.4 * (s[9] - s[8]) + 0.7 * s[10] + 0.3 * s[11] + s[13] + 0.7 * s[12] + 0.7 * s[14] - 0.4 * s[16] - s[15]) / g;
      const d = (s[13] * 1.6 + s[14] * 1.5 + s[11] * 0.35) / g + p.ratings.perimeterD * 0.02 + p.ratings.helpD * 0.02;
      out.push({ p, teamId: t.id, v: score + (st.net[t.id] ?? 0) * 0.16 + pct * 5, g, d: d + pct * 2, pts: s[3] / g, reb: (s[10] + s[11]) / g, ast: s[12] / g });
    }
  }
  return out.sort((a, b) => b.v - a.v);
}
const statNote = (r: Row) => `${r.pts.toFixed(1)} points, ${r.reb.toFixed(1)} rebounds and ${r.ast.toFixed(1)} assists a game`;
const pw = (r: Row, note?: string): AwardWinner => ({ id: r.p.id, kind: 'player', name: personName(r.p), teamId: r.teamId, ...(note ? { note } : {}) });

/** Coaches ranked by how far past expectations they took their teams. */
function coachRows(world: World, level: Level, confId?: string): { c: Coach; teamId: string; v: number; w: number; l: number }[] {
  const st = world.seasonState!;
  const recs = records(st);
  const ts = Object.values(world.teams).filter((t) => t.level === level && (!confId || t.conferenceId === confId));
  const exp = new Map([...ts].sort((a, b) => b.prestige - a.prestige).map((t, i) => [t.id, 1 - i / ts.length]));
  const did = new Map([...ts].sort((a, b) => (st.net[b.id] ?? 0) - (st.net[a.id] ?? 0)).map((t, i) => [t.id, 1 - i / ts.length]));
  const picks = world.press?.preseason?.season === world.season && confId ? world.press.preseason.conf[confId] : undefined;
  return ts.map((t) => {
    const c = world.coaches[t.headCoachId];
    const r = recs.get(t.id);
    const n = r ? r.w + r.l : 0;
    const pre = picks ? 1 - picks.indexOf(t.id) / picks.length : exp.get(t.id)!;
    return { c, teamId: t.id, w: r?.w ?? 0, l: r?.l ?? 0, v: (did.get(t.id)! - pre) * 26 + did.get(t.id)! * 34 + (n ? r!.w / n : 0) * 40 };
  }).filter((x) => x.c && !x.c.interim).sort((a, b) => b.v - a.v);
}

function give(world: World, r: Omit<AwardRow, 'season' | 'day'>): AwardRow {
  const m = ensureMedia(world);
  const row: AwardRow = { season: world.season, day: dayKey(world.date), ...r };
  m.awards.push(row);
  const mine = world.seasonState?.followTeamId;
  const you = world.career?.user;
  for (const w of row.winners) {
    if (w.kind === 'player') {
      const p = world.players[w.id];
      if (w.teamId === mine && p?.morale !== undefined) p.morale = clamp(p.morale + 4, 0, 100);
    } else {
      const c = world.coaches[w.id];
      if (!c) continue;
      (c.honors ??= { tourneys: 0, finalFours: 0, titles: 0, conf: 0 }).coy = (c.honors.coy ?? 0) + 1;
      c.reputation = clamp(c.reputation + (r.scope === 'national' ? 4 : 1.5), 0, 99);
      if (you && you.coachId === w.id) {
        you.timeline.push({ day: row.day, text: row.award, big: r.scope === 'national' });
        you.security = clamp(you.security + 6, 0, 100);
        moveRep(world, 'coaches', 3); moveRep(world, 'ads', 4); moveRep(world, 'fans', 3); moveRep(world, 'recruits', 2);
      }
    }
  }
  return row;
}
const involves = (world: World, ws: AwardWinner[]) => ws.some((w) => w.teamId === world.seasonState?.followTeamId);

/** All-league teams and league honors, the day after the regular season (13.19). */
export function confAwards(world: World, confId: string): AwardRow[] {
  const conf = world.conferences[confId];
  const rows = seasonRows(world, conf.level).filter((r) => world.teams[r.teamId].conferenceId === confId);
  if (rows.length < 10) return [];
  const at = { level: conf.level, scope: confId };
  const out: AwardRow[] = [];
  const team = (n: number) => rows.slice(n * 5, n * 5 + 5).map((r) => pw(r));
  out.push(give(world, { ...at, award: `${conf.short} Player of the Year`, winners: [pw(rows[0], statNote(rows[0]))] }));
  const coy = coachRows(world, conf.level, confId)[0];
  if (coy) out.push(give(world, { ...at, award: `${conf.short} Coach of the Year`, winners: [{ id: coy.c.id, kind: 'coach', name: personName(coy.c), teamId: coy.teamId, note: `${coy.w}-${coy.l}` }] }));
  const dpoy = [...rows].sort((a, b) => b.d - a.d)[0];
  out.push(give(world, { ...at, award: `${conf.short} Defensive Player of the Year`, winners: [pw(dpoy)] }));
  const fr = rows.filter((r) => r.p.classYear === 'FR');
  if (fr.length) out.push(give(world, { ...at, award: `${conf.short} Freshman of the Year`, winners: [pw(fr[0])] }));
  const st = world.seasonState!;
  const bench = rows.filter((r) => st.playerStats[r.p.id][1] / r.g < 0.4);
  if (bench.length) out.push(give(world, { ...at, award: `${conf.short} Sixth Man of the Year`, winners: [pw(bench[0])] }));
  out.push(give(world, { ...at, award: `First team All-${conf.short}`, winners: team(0) }));
  out.push(give(world, { ...at, award: `Second team All-${conf.short}`, winners: team(1) }));
  if (fr.length >= 5) out.push(give(world, { ...at, award: `${conf.short} All-Freshman team`, winners: fr.slice(0, 5).map((r) => pw(r)) }));
  const mine = out.flatMap((x) => (x.winners.some((w) => w.teamId === st.followTeamId) ? [{ a: x.award, w: x.winners.filter((w) => w.teamId === st.followTeamId) }] : []));
  const near = !!st.followTeamId && world.teams[st.followTeamId]?.conferenceId === confId;
  tell(world, {
    scope: 'conference', confId, topic: 'award', teamIds: [rows[0].teamId], title: `${personName(rows[0].p)} is ${conf.short} Player of the Year`, big: conf.tier === 'power' && conf.level === 'D1',
    body: `The ${schoolName(world, rows[0].teamId)} star averaged ${statNote(rows[0])}. ${coy ? `${personName(coy.c)} of ${schoolName(world, coy.teamId)} is Coach of the Year.` : ''} ${mine.length ? `Honors for ${schoolName(world, st.followTeamId!)}: ${andList(mine.flatMap((x) => x.w.map((w) => `${w.name} (${x.a.replace(`${conf.short} `, '')})`)))}.` : ''}`.trim(), inbox: near, you: mine.length > 0 && near,
  });
  return out;
}

/** The names on the real trophies, kept as data so they are easy to change. */
const D1_POY = ['Naismith Trophy', 'John R. Wooden Award', 'AP Player of the Year', 'Oscar Robertson Trophy', 'NABC Player of the Year'];
const D1_COY = ['Naismith Coach of the Year', 'AP Coach of the Year', 'Henry Iba Award', 'NABC Coach of the Year'];
const D1_POSITION: [string, Player['position']][] = [['Bob Cousy Award (point guard)', 'PG'], ['Jerry West Award (shooting guard)', 'SG'], ['Julius Erving Award (small forward)', 'SF'], ['Karl Malone Award (power forward)', 'PF'], ['Kareem Abdul-Jabbar Award (center)', 'C']];

export function allAmericans(world: World): AwardRow[] {
  const rows = seasonRows(world, 'D1');
  if (rows.length < 20) return [];
  const names = ['First', 'Second', 'Third'];
  const out = names.map((n, i) => give(world, { level: 'D1', scope: 'national', award: `${n} team All-American`, winners: rows.slice(i * 5, i * 5 + 5).map((r) => pw(r, i === 0 ? statNote(r) : undefined)) }));
  const fr = rows.filter((r) => r.p.classYear === 'FR').slice(0, 5);
  out.push(give(world, { level: 'D1', scope: 'national', award: 'Freshman All-American', winners: fr.map((r) => pw(r)) }));
  const first = out[0].winners;
  tell(world, { scope: 'national', topic: 'award', big: true, title: `All-America first team: ${first[0].name} leads the way`, body: `${andList(first.map((w) => `${w.name} (${schoolName(world, w.teamId)})`))} made the first team.`, teamIds: first.map((w) => w.teamId), inbox: out.some((x) => involves(world, x.winners)) });
  return out;
}

/** Player, coach and position awards, handed out at the Final Four. Voters do not always agree. */
export function nationalAwards(world: World): AwardRow[] {
  const rows = seasonRows(world, 'D1');
  if (rows.length < 20) return [];
  const rng = new Rng(`awards:${world.seed}:${world.season}`);
  const vote = <T extends { v: number }>(xs: T[], wobble: number) => [...xs.slice(0, 6)].map((x) => ({ x, v: x.v + rng.normal(0, wobble) })).sort((a, b) => b.v - a.v)[0].x;
  const out: AwardRow[] = [];
  const nat = (award: string, winners: AwardWinner[]) => { const r = give(world, { level: 'D1', scope: 'national', award, winners }); out.push(r); return r; };
  for (const a of D1_POY) { const r = vote(rows, 0.7); nat(a, [pw(r, statNote(r))]); }
  const cs = coachRows(world, 'D1');
  for (const a of D1_COY) { const c = vote(cs, 2.2); nat(a, [{ id: c.c.id, kind: 'coach', name: personName(c.c), teamId: c.teamId, note: `${c.w}-${c.l}` }]); }
  const tier = (id: string) => world.conferences[world.teams[id].conferenceId].tier;
  const mid = cs.filter((c) => tier(c.teamId) === 'mid' || tier(c.teamId) === 'low');
  if (mid.length) { const c = vote(mid, 1.5); nat('Hugh Durham Award (mid-major coach)', [{ id: c.c.id, kind: 'coach', name: personName(c.c), teamId: c.teamId, note: `${c.w}-${c.l}` }]); }
  const midP = rows.filter((r) => tier(r.teamId) !== 'power');
  if (midP.length) nat('Lou Henson Award (mid-major player)', [pw(midP[0])]);
  nat('Naismith Defensive Player of the Year', [pw([...rows].sort((a, b) => b.d + b.v * 0.08 - (a.d + a.v * 0.08))[0])]);
  const fr = rows.filter((r) => r.p.classYear === 'FR');
  if (fr.length) nat('Wayman Tisdale Award (freshman)', [pw(fr[0])]);
  for (const [a, pos] of D1_POSITION) { const r = rows.find((x) => x.p.position === pos); if (r) nat(a, [pw(r)]); }
  // Whoever won the most of the big five is the player of the year in the headlines.
  const count = new Map<string, number>();
  for (const r of out.slice(0, 5)) count.set(r.winners[0].id, (count.get(r.winners[0].id) ?? 0) + 1);
  const [top, n] = [...count].sort((a, b) => b[1] - a[1])[0];
  const w = out.find((r) => r.winners[0].id === top)!.winners[0];
  const cw = out[5].winners[0];
  tell(world, { scope: 'national', topic: 'award', big: true, title: n === 5 ? `${w.name} sweeps the player of the year awards` : `${w.name} wins the ${out.find((r) => r.winners[0].id === top)!.award}`, body: `The ${schoolName(world, w.teamId)} ${world.players[w.id]?.classYear === 'FR' ? 'freshman' : 'star'} averaged ${w.note}. ${cw.name} of ${schoolName(world, cw.teamId)} was named coach of the year.`, teamIds: [w.teamId, cw.teamId], inbox: true, you: cw.id === world.career?.user?.coachId });
  return out;
}

/** After the title game: Most Outstanding Player, and the small-college honors. */
export function titleAwards(world: World): void {
  const st = world.seasonState!;
  const tr = st.tourneys.ncaa;
  if (tr?.championId) {
    const tot = new Map<string, { n: string; v: number; pts: number }>();
    for (const id of [...(tr.rounds[5] ?? []), ...(tr.rounds[6] ?? [])]) {
      const g = gameById(st, id);
      const box = st.boxScores[id];
      const side = g && box ? (g.homeId === tr.championId ? box.home : g.awayId === tr.championId ? box.away : null) : null;
      for (const l of side?.players ?? []) { const t = tot.get(l.playerId) ?? { n: l.name, v: 0, pts: 0 }; t.v += l.pts + (l.oreb + l.dreb) * 0.6 + l.ast * 0.7 + (l.stl + l.blk) - l.tov; t.pts += l.pts; tot.set(l.playerId, t); }
    }
    const best = [...tot].sort((a, b) => b[1].v - a[1].v)[0];
    if (best) {
      const p = world.players[best[0]];
      give(world, { level: 'D1', scope: 'national', award: 'Final Four Most Outstanding Player', winners: [{ id: best[0], kind: 'player', name: p ? personName(p) : best[1].n, teamId: tr.championId, note: `${best[1].pts} points in two games` }] });
      tell(world, { scope: 'national', topic: 'award', title: `${p ? personName(p) : best[1].n} is the Most Outstanding Player of the Final Four`, body: `He scored ${best[1].pts} points in two games for ${schoolName(world, tr.championId)}.`, teamIds: [tr.championId], big: true });
    }
  }
  for (const level of ['D2', 'D3', 'NAIA', 'JUCO'] as const) {
    const rows = seasonRows(world, level);
    if (rows.length < 5) continue;
    const label = { D2: 'Division II', D3: 'Division III', NAIA: 'NAIA', JUCO: 'NJCAA' }[level];
    give(world, { level, scope: 'national', award: `${label} Player of the Year`, winners: [pw(rows[0], statNote(rows[0]))] });
    const c = coachRows(world, level)[0];
    if (c) give(world, { level, scope: 'national', award: `${label} Coach of the Year`, winners: [{ id: c.c.id, kind: 'coach', name: personName(c.c), teamId: c.teamId, note: `${c.w}-${c.l}` }] });
    const aa = give(world, { level, scope: 'national', award: `${label} All-American`, winners: rows.slice(0, 10).map((r) => pw(r)) });
    const near = world.teams[st.followTeamId ?? '']?.level === level;
    tell(world, { scope: near ? 'national' : 'conference', confId: world.teams[rows[0].teamId].conferenceId, topic: 'award', title: `${personName(rows[0].p)} is the ${label} Player of the Year`, body: `He averaged ${statNote(rows[0])} for ${schoolName(world, rows[0].teamId)}.`, teamIds: [rows[0].teamId], inbox: near && involves(world, aa.winners), you: near && rows[0].teamId === st.followTeamId });
  }
}

export function awardsDay(world: World, day: string): void {
  const cal = seasonCalendar(world.season);
  const mine = world.seasonState?.followTeamId ? world.teams[world.seasonState.followTeamId]?.conferenceId : undefined;
  for (const c of Object.values(world.conferences)) if ((c.level === 'D1' || c.id === mine) && confTourneyDrawDay(world, c.id, world.season) === day) confAwards(world, c.id);
  if (day === addDays(cal.selectionSunday, 2)) allAmericans(world);
  if (day === addDays(cal.finalFour, -1)) nationalAwards(world);
  if (day === cal.finalFour) hallClass(world);
  if (day === addDays(cal.title, 1)) titleAwards(world);
}

/** Everything one player or coach has won, newest first. */
export function honorsOf(world: World, id: string): { season: number; award: string }[] {
  return (world.press?.awards ?? []).filter((a) => a.winners.some((w) => w.id === id)).map((a) => ({ season: a.season, award: a.award })).reverse();
}

/** League-by-league rows fade from memory after a few years, except for people you coached. */
export function trimAwards(world: World): void {
  const m = ensureMedia(world);
  const you = world.career?.user;
  const yours = new Set([world.seasonState?.followTeamId, ...(you?.seasons.map((s) => s.teamId) ?? [])]);
  m.awards = m.awards.filter((a) => a.season > world.season - 3 || a.winners.some((w) => yours.has(w.teamId)) || (a.scope === 'national' && a.season > world.season - 15) || (a.scope === 'national' && a.level === 'D1' && a.winners.length === 1));
}

// ---------------- preseason (13.12) ----------------

export function preseasonPicks(world: World): PreseasonPicks {
  const rng = new Rng(`preseason:${world.seed}:${world.season}`);
  const conf: Record<string, string[]> = {};
  const prior = new Map(Object.keys(world.teams).map((id) => [id, preseasonPrior(world, id)]));
  for (const t of Object.values(world.teams)) (conf[t.conferenceId] ??= []).push(t.id);
  for (const ids of Object.values(conf)) { const v = new Map(ids.map((id) => [id, prior.get(id)! + world.teams[id].prestige * 0.12 + rng.normal(0, 2.2)])); ids.sort((a, b) => v.get(b)! - v.get(a)!); }
  const stars = Object.values(world.teams).filter((t) => t.level === 'D1').flatMap((t) => t.playerIds.map((id) => world.players[id]).filter(Boolean).map((p) => ({ p, t, v: overall(p.ratings, p.position) + p.stars * 0.6 + (prior.get(t.id) ?? 0) * 0.12 + rng.normal(0, 1.6) }))).sort((a, b) => b.v - a.v).slice(0, 5);
  const picks: PreseasonPicks = { season: world.season, conf, allAmericans: stars.map(({ p, t }) => ({ id: p.id, kind: 'player', name: personName(p), teamId: t.id })) };
  ensureMedia(world).preseason = picks;
  tell(world, { scope: 'national', topic: 'rankings', big: true, title: `Preseason All-America team: ${picks.allAmericans[0].name} headlines`, body: `${andList(picks.allAmericans.map((w) => `${w.name} (${schoolName(world, w.teamId)})`))} are the preseason first team.`, teamIds: picks.allAmericans.map((w) => w.teamId) });
  const f = world.seasonState?.followTeamId;
  const t = f ? world.teams[f] : null;
  if (t) {
    const c = world.conferences[t.conferenceId];
    const order = conf[c.id];
    const i = order.indexOf(t.id);
    tell(world, { scope: 'conference', confId: c.id, topic: 'rankings', title: `${c.short} preseason poll: ${schoolName(world, order[0])} is the favorite`, body: `${schoolName(world, t.id)} is picked to finish ${place(i + 1)} of ${order.length}. The top four: ${andList(order.slice(0, 4).map((id) => schoolName(world, id)))}.`, teamIds: [order[0], t.id], inbox: true, you: true });
  }
  return picks;
}
export const place = (n: number): string => `${n}${n % 100 > 10 && n % 100 < 14 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`;

// ---------------- the Hall of Fame (13.20) ----------------

const BUILDERS = ['called games on the radio for {n} years', 'officiated {n} national tournaments', 'coached high school teams to {n} state titles', 'ran the summer circuit out of a church gym for {n} years', 'wrote about the sport for {n} years'];

/** The class is announced at the Final Four. Only people from this world: real careers are not ours to judge. */
export function hallClass(world: World): void {
  const m = ensureMedia(world);
  const rng = new Rng(`hall-class:${world.seed}:${world.season}`);
  const inAlready = new Set(m.hall.flatMap((h) => h.names.map((n) => n.name)));
  const names: { name: string; note: string; you?: boolean }[] = [];
  const u = world.career?.user;
  const you = u && world.coaches[u.coachId];
  if (u?.verdict?.hallOfFame && you && !m.hall.some((h) => h.names.some((n) => n.you))) names.push({ name: personName(you), note: `${you.careerWins} wins as a head coach`, you: true });
  const coaches = Object.values(world.coaches).filter((c) => c.retired && !c.real && c !== you && (c.careerWins >= 420 || (c.honors?.titles ?? 0) >= 2 || (c.honors?.finalFours ?? 0) >= 4) && !inAlready.has(personName(c))).sort((a, b) => b.careerWins - a.careerWins);
  for (const c of coaches.slice(0, 2)) names.push({ name: personName(c), note: `${c.careerWins} wins as a head coach` });
  const pros = Object.values(world.roster?.pros ?? {}).filter((p) => p.status === 'retired' && p.seasons.filter((s) => s.note).length >= 3 && !inAlready.has(p.name)).sort((a, b) => b.peak - a.peak);
  for (const p of pros.slice(0, 2)) names.push({ name: p.name, note: `${p.seasons.filter((s) => s.note).length} All-Star seasons${p.collegeId ? ` after playing at ${schoolName(world, p.collegeId)}` : ''}` });
  while (names.length < 3) { const n = adultName(rng); names.push({ name: `${n.first} ${n.last}`, note: rng.pick(BUILDERS).replace('{n}', String(rng.int(11, 44))) }); }
  m.hall.push({ season: world.season, names });
  tell(world, { scope: 'national', topic: 'hall', big: true, title: names[0].you ? 'You are going into the Hall of Fame' : `Hall of Fame class of ${world.season + 1}: ${names[0].name} leads the group`, body: `${names.map((n) => `${n.name}, who ${/^(called|officiated|coached|ran|wrote)/.test(n.note) ? n.note : `finished with ${n.note}`}`).join('. ')}. The ceremony is in the fall.`, teamIds: [], you: names.some((n) => n.you), inbox: names.some((n) => n.you) });
}
