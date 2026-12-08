import type { ClassYear, Player, SeasonHistory, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { assignStars, developSeasons, generatePlayer, overall, resetPlayerIds } from '../gen/player';
import { LEVEL_TALENT, generateRecruitClass, strengthToQuality, type Pickers } from '../gen/world';
import { STATES, distanceMiles } from '../gen/geo';
import { createSeasonState } from './season';
import { gameById } from './tourneys';
import { levelRank } from './ratings';

/**
 * Season rollover (mechanic 2.20), on July 1: the season goes into the history books, seniors
 * leave, everyone else grows a year, and the incoming freshman class lands on rosters.
 *
 * Until recruiting is built (Phase 5), freshmen are placed by a simple draft: stronger programs
 * choose first and prefer players closer to home.
 */

const NEXT: Record<ClassYear, ClassYear> = { FR: 'SO', SO: 'JR', JR: 'SR', SR: 'GR', GR: 'GR' };
const ROSTER_TARGET = { D1: 13, D2: 15, D3: 16, NAIA: 15, JUCO: 14 } as const;

export function rolloverSeason(world: World): void {
  const old = world.seasonState!;
  const rng = new Rng(`rollover:${world.seed}:${old.year}`);
  ensurePlayerIdCounter(world);

  // ---------- history ----------
  const ncaa = old.tourneys.ncaa;
  const finalGame = ncaa ? gameById(old, ncaa.rounds[6]?.[0]) : undefined;
  const entry: SeasonHistory = {
    season: old.year,
    champion: ncaa?.championId,
    runnerUp: finalGame?.result ? (finalGame.result.hs > finalGame.result.as ? finalGame.awayId : finalGame.homeId) : undefined,
    finalFour: ncaa ? (ncaa.rounds[5] ?? []).flatMap((id) => { const g = gameById(old, id); return g ? [g.homeId, g.awayId] : []; }) : undefined,
    nit: old.tourneys.nit?.championId,
    cbi: old.tourneys.cbi?.championId,
    levelChamps: Object.fromEntries(Object.values(old.tourneys).filter((t) => t.kind === 'level-champ' && t.championId).map((t) => [t.level, t.championId!])),
    apNo1: old.ap[old.ap.length - 1]?.entries[0]?.teamId,
    confChamps: old.confChamps,
  };
  world.history = [...(world.history ?? []), entry];

  // ---------- program prestige and fan mood drift with results ----------
  const ncaaWins = new Map<string, number>();
  if (ncaa) for (const round of ncaa.rounds) for (const id of round) {
    const g = gameById(old, id);
    if (!g?.result) continue;
    const w = g.result.hs > g.result.as ? g.homeId : g.awayId;
    ncaaWins.set(w, (ncaaWins.get(w) ?? 0) + 1);
  }
  const inNcaa = new Set(ncaa?.seeds.map((s) => s.teamId) ?? []);
  for (const level of ['D1', 'D2', 'D3', 'NAIA', 'JUCO'] as const) {
    const ranked = levelRank(world, old, level);
    ranked.forEach((id, i) => {
      const t = world.teams[id];
      const pct = 1 - i / Math.max(1, ranked.length - 1);
      let target = pct * 100;
      if (inNcaa.has(id)) target += 8 + (ncaaWins.get(id) ?? 0) * 5;
      if (old.tourneys[`champ-${level}`]?.championId === id) target += 15;
      t.prestige = Math.round(clamp(t.prestige + (target - t.prestige) * 0.08, 1, 99));
      t.fanMood = Math.round(clamp(t.fanMood * 0.5 + (pct * 100) * 0.5 + (inNcaa.has(id) ? 8 : 0), 5, 95));
    });
  }

  // ---------- players leave and grow ----------
  for (const t of Object.values(world.teams)) {
    const keep: string[] = [];
    for (const pid of t.playerIds) {
      const p = world.players[pid];
      if (!p) continue;
      const done = p.classYear === 'GR' || (p.classYear === 'SR' && !p.redshirted) || (t.level === 'JUCO' && p.classYear === 'SO');
      if (done) {
        p.status = 'former';
        p.teamId = null;
        continue;
      }
      p.classYear = p.classYear === 'SR' ? 'GR' : NEXT[p.classYear];
      if (p.classYear === 'GR') p.redshirted = false;
      developSeasons(rng, p, 1);
      keep.push(pid);
    }
    t.playerIds = keep;
  }
  // Former players don't need to stay in the save forever: keep them one season for history pages.
  for (const p of Object.values(world.players)) {
    if (p.status === 'former' && p.gradYear < old.year - 1) delete world.players[p.id];
  }

  // ---------- freshmen arrive ----------
  const incoming = Object.values(world.players).filter((p) => p.status === 'hs' && p.gradYear === old.year + 1);
  placeFreshmen(world, rng.fork('freshmen'), incoming);
  for (const p of Object.values(world.players)) {
    if (p.status === 'hs') developSeasons(rng, p, 1);
  }

  // ---------- a new high school class enters the pool ----------
  const pickers = makePickers(world, rng.fork('hometowns'));
  const d1 = Object.values(world.teams).filter((t) => t.level === 'D1').length;
  const lower = Object.values(world.teams).reduce((n, t) => n + (t.level === 'D1' ? 0 : LEVEL_TALENT[t.level].recruitShare), 0);
  const newGrad = old.year + 3;
  const nextSeason = old.year + 1;
  for (const p of generateRecruitClass(rng.fork('class-n'), newGrad, nextSeason, pickers, Math.round(d1 * 4.2))) world.players[p.id] = p;
  for (const p of generateRecruitClass(rng.fork('class-s'), newGrad, nextSeason, pickers, Math.round(lower), 'small-college')) world.players[p.id] = p;

  // ---------- coaches age implicitly; the new season begins ----------
  world.season = nextSeason;
  const rivalries = old.rivalries.map((r) => ({ ...r, yearsLeft: r.yearsLeft - 1 }));
  world.seasonState = createSeasonState(world, rivalries, old.followTeamId);
}

function makePickers(world: World, rng: Rng): Pickers {
  const hsByState: Record<string, typeof world.highSchools[string][]> = {};
  for (const h of Object.values(world.highSchools)) (hsByState[h.country === 'USA' ? h.state : h.country] ??= []).push(h);
  return { rng, hsByState };
}

function ensurePlayerIdCounter(world: World) {
  let max = 0;
  for (const id of Object.keys(world.players)) {
    const n = parseInt(id.slice(1), 36);
    if (n > max) max = n;
  }
  resetPlayerIds(max + 1);
}

/** Snake draft of the incoming class: programs in order of strength, each taking the best nearby player. */
function placeFreshmen(world: World, rng: Rng, incoming: Player[]) {
  const pool = incoming.map((p) => ({ p, ovr: overall(p.ratings, p.position) })).sort((a, b) => b.ovr - a.ovr);
  const taken = new Set<string>();
  const levelOrder = { D1: 0, JUCO: 1, D2: 2, NAIA: 3, D3: 4 } as const;
  const teams = Object.values(world.teams).sort((a, b) => levelOrder[a.level] - levelOrder[b.level] || b.prestige - a.prestige);
  const need = new Map(teams.map((t) => [t.id, Math.max(0, ROSTER_TARGET[t.level] - t.playerIds.length)]));
  let cursor = 0;
  for (let round = 0; round < 8; round++) {
    const order = round % 2 === 0 ? teams : [...teams].reverse();
    for (const t of order) {
      if (need.get(t.id)! <= 0) continue;
      while (cursor < pool.length && taken.has(pool[cursor].p.id)) cursor++;
      const s = world.schools[t.schoolId];
      // Look at the next dozen available, prefer close to home and the right position mix.
      let best: (typeof pool)[number] | null = null;
      let bestScore = -Infinity;
      let seen = 0;
      for (let i = cursor; i < pool.length && seen < 12; i++) {
        const c = pool[i];
        if (taken.has(c.p.id)) continue;
        seen++;
        const st = STATES.find((x) => x.code === c.p.hometown.state);
        const d = st ? distanceMiles(s.lat, s.lon, st.lat, st.lon) : 3000;
        const score = c.ovr - d / 400 + rng.normal(0, 1.5) - (seen - 1) * 0.3;
        if (score > bestScore) { bestScore = score; best = c; }
      }
      if (best) {
        taken.add(best.p.id);
        joinTeam(best.p, t);
      } else {
        joinTeam(walkOn(world, rng, t), t, world);
      }
      need.set(t.id, need.get(t.id)! - 1);
    }
  }
  // Prospects nobody took stop playing organized basketball.
  for (const c of pool) if (!taken.has(c.p.id)) delete world.players[c.p.id];
}

function joinTeam(p: Player, t: Team, world?: World) {
  p.status = 'college';
  p.teamId = t.id;
  p.classYear = 'FR';
  p.scholarship = t.level !== 'D3';
  if (world) world.players[p.id] = p;
  t.playerIds.push(p.id);
}

function walkOn(world: World, rng: Rng, t: Team): Player {
  const s = world.schools[t.schoolId];
  const hs = Object.values(world.highSchools).find((h) => h.state === s.state) ?? Object.values(world.highSchools)[0];
  const p = generatePlayer(rng, {
    quality: strengthToQuality(t.prestige, t.level) - 8,
    growthRoom: 12,
    classYear: 'FR',
    gradYear: world.season + 1,
    age: 18,
    hometown: { city: hs.city, state: hs.state, country: hs.country },
    highSchoolId: hs.id,
    status: 'college',
    teamId: t.id,
  });
  p.walkOn = true;
  p.stars = Math.min(1, assignStars(rng, p));
  return p;
}
