import type { Level, SchedGame, SeasonState, Tourney, World } from '../core/types';
import { Rng } from '../core/rng';
import { addDays, seasonCalendar, type DayKey } from './calendar';
import { GAME_HOURS, assignSlots, bracketOrder, confEndDay, makeBracket } from './schedule';
import { confStandings } from './standings';
import { levelRank, selectionScore } from './ratings';
import { banFor, canPlayOn } from '../league/state';

/**
 * Postseason (2.13-2.18): conference tournaments, the NCAA Tournament field and bracket, the NIT
 * and CBI, and the small-college championships. Brackets advance as games finish.
 */

export function addGame(state: SeasonState, g: Omit<SchedGame, 'id'>): SchedGame {
  const game = { ...g, id: state.nextGameId++ } as SchedGame;
  state.games.push(game);
  return game;
}

const gameById = (state: SeasonState, id: number) => {
  // Games are appended in id order; a binary search keeps this fast on 21,000 games.
  const gs = state.games;
  let lo = 0;
  let hi = gs.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (gs[mid].id === id) return gs[mid];
    if (gs[mid].id < id) lo = mid + 1; else hi = mid - 1;
  }
  return gs.find((g) => g.id === id);
};
export { gameById };

const QUALIFY: Record<string, number> = { 'all-teams-15': 15, 'top-15': 15, 'top-10': 10, 'top-8': 8, 'top-8-campus': 8, 'top-6': 6, 'top-4': 4 };

const LEVEL_CHAMPS: Record<Exclude<Level, 'D1'>, { size: number; name: string; site: string; offsets: number[] }> = {
  D2: { size: 64, name: 'NCAA Division II Championship', site: 'Evansville', offsets: [-1, 0, 1, 9, 10, 12] },
  D3: { size: 64, name: 'NCAA Division III Championship', site: 'Fort Wayne', offsets: [-8, -7, -2, -1, 5, 6] },
  NAIA: { size: 64, name: 'NAIA National Championship', site: 'Kansas City', offsets: [-1, 0, 4, 5, 6, 8] },
  JUCO: { size: 24, name: 'NJCAA Division I Championship', site: 'Hutchinson', offsets: [2, 3, 4, 5, 6] },
};

/** When a conference's tournament runs: its last day, counting back one day per round. */
function confTourneyEnd(world: World, confId: string, season: number): DayKey {
  const conf = world.conferences[confId];
  const cal = seasonCalendar(season);
  if (conf.level === 'D1') return conf.tier === 'power' || conf.tier === 'high' ? addDays(cal.selectionSunday, -1) : addDays(confEndDay(conf, season), 7);
  const lc = LEVEL_CHAMPS[conf.level];
  return addDays(cal.selectionSunday, lc.offsets[0] - 3);
}

/** The day a conference tournament is drawn up (the day after its regular season). */
export function confTourneyDrawDay(world: World, confId: string, season: number): DayKey {
  return addDays(confEndDay(world.conferences[confId], season), 1);
}

export function createConfTourney(world: World, state: SeasonState, confId: string): Tourney | null {
  const conf = world.conferences[confId];
  if (conf.tourneyFormat === 'none' || state.tourneys[`ct-${confId}`]) return null;
  const table = confStandings(world, state, confId);
  if (table.length < 2) return null;
  state.confChamps[confId] = { ...(state.confChamps[confId] ?? {}), regular: regularChamps(world, state, table) };
  // A team serving a ban stays home. One still moving up a level can play here, but not in March.
  const order = table.filter((id) => { const why = banFor(world, id); return !why || why === 'transition'; });
  if (order.length < 2) return null;
  const n = Math.min(order.length, QUALIFY[conf.tourneyFormat] ?? order.length);
  const seeds = order.slice(0, n).map((teamId, i) => ({ teamId, seed: i + 1 }));
  const end = confTourneyEnd(world, confId, state.year);
  const days = Array.from({ length: 6 }, (_, i) => addDays(end, i - 5));
  const campus = conf.tourneyFormat.includes('campus') || conf.level === 'JUCO';
  const site = campus ? undefined : world.schools[order[0]].city;
  const tr = makeBracket(
    { id: `ct-${confId}`, name: `${conf.short} Tournament`, kind: 'conf-tourney', level: conf.level, conferenceId: confId, format: 'single', seeds, days, site, campus },
    (g) => addGame(state, g),
  );
  tr.roundNames = roundNames(tr.rounds.length);
  state.tourneys[tr.id] = tr;
  slotTourney(world, state, tr);
  return tr;
}

function regularChamps(_world: World, state: SeasonState, order: string[]): string[] {
  const recs = order.map((id) => state.games.filter((g) => g.kind === 'conf' && g.result && (g.homeId === id || g.awayId === id)).reduce((w, g) => w + ((g.homeId === id) === g.result!.hs > g.result!.as ? 1 : 0), 0));
  return order.filter((_, i) => recs[i] === recs[0]);
}

function roundNames(n: number): string[] {
  const tail = ['Championship', 'Semifinals', 'Quarterfinals', 'Second round', 'First round', 'Opening round'];
  return Array.from({ length: n }, (_, i) => tail[n - 1 - i] ?? `Round ${i + 1}`);
}

function slotTourney(world: World, state: SeasonState, tr: Tourney) {
  const ids = new Set(tr.rounds.flat());
  const gs = state.games.filter((g) => ids.has(g.id));
  for (const g of gs) if (!g.homeId || !g.awayId) g.hour = 19;
  assignSlots(world, gs, new Rng(`slots:${tr.id}`), state.games);
}

/** After a tournament game: send the winner (and loser, in MTEs) on. */
export function advanceTourney(world: World, state: SeasonState, g: SchedGame): void {
  if (!g.tourneyId || !g.result) return;
  const tr = state.tourneys[g.tourneyId];
  if (!tr) return;
  const homeWon = g.result.hs > g.result.as;
  const winner = homeWon ? g.homeId : g.awayId;
  const loser = homeWon ? g.awayId : g.homeId;
  const seedOf = (id: string) => tr.seeds.find((s) => s.teamId === id)?.seed ?? 99;
  for (const l of tr.links[g.id] ?? []) {
    const target = gameById(state, l.to);
    if (!target) continue;
    const team = l.loser ? loser : winner;
    if (l.side === 'h') target.homeId = team; else target.awayId = team;
    if (target.homeId && target.awayId) {
      // Better seed is the home team (it matters on campus sites).
      if (seedOf(target.awayId) < seedOf(target.homeId)) [target.homeId, target.awayId] = [target.awayId, target.homeId];
      // A same-day next round can't tip before this game is over.
      assignSlots(world, [target], new Rng(`slot:${target.id}`), state.games, target.day === g.day ? g.hour + GAME_HOURS + 1 : 0);
    }
  }
  const last = tr.rounds[tr.rounds.length - 1];
  if (tr.format === 'single' && last.length === 1 && last[0] === g.id) tr.championId = winner;
  if (tr.format !== 'single' && tr.rounds[tr.rounds.length - 1].includes(g.id)) {
    const idx = tr.rounds[tr.rounds.length - 1].indexOf(g.id);
    tr.places ??= {};
    tr.places[winner] = idx * 2 + 1;
    tr.places[loser] = idx * 2 + 2;
    if (idx === 0) tr.championId = winner;
  }
  if (tr.kind === 'conf-tourney' && tr.championId && tr.conferenceId) {
    state.confChamps[tr.conferenceId] = { ...(state.confChamps[tr.conferenceId] ?? { regular: [] }), tourney: tr.championId };
  }
}

// ---------- NCAA Tournament (2.14, 2.15, 2.16) ----------

const REGIONS = ['East', 'West', 'South', 'Midwest'];
const FIRST_SITES = ['Greenville', 'Providence', 'Lexington', 'Milwaukee', 'Denver', 'Seattle', 'Oklahoma City', 'Philadelphia', 'Spokane', 'Columbus', 'Buffalo', 'Tampa', 'Sacramento', 'Raleigh', 'San Diego', 'Birmingham'];
const REGIONAL_SITES = ['Newark', 'San Francisco', 'Houston', 'Chicago', 'Atlanta', 'Boston', 'Los Angeles', 'Indianapolis', 'Dallas', 'Detroit'];
const FINAL_FOUR_SITES = ['Detroit', 'Indianapolis', 'Las Vegas', 'Houston', 'San Antonio', 'Phoenix', 'Atlanta', 'New Orleans'];

export interface FieldEntry { teamId: string; seed: number; region: string; auto: boolean; firstFour: boolean; overall: number }

/** The committee's field (2.15): 32 automatic bids, 36 at-large, seeded on an S-curve. */
export function selectField(world: World, state: SeasonState, rng: Rng, noise = 0.6): FieldEntry[] {
  const d1confs = Object.values(world.conferences).filter((c) => c.level === 'D1' && c.autoBid);
  const autos = new Set<string>();
  for (const c of d1confs) {
    const champ = state.confChamps[c.id]?.tourney ?? state.tourneys[`ct-${c.id}`]?.championId;
    if (champ && canPlayOn(world, champ)) autos.add(champ);
    else {
      // Projection before the tournaments: the current standings leader. Also the backup when the champion can't go.
      const order = confStandings(world, state, c.id).filter((id) => canPlayOn(world, id));
      if (order[0]) autos.add(order[0]);
    }
  }
  const score = new Map<string, number>();
  for (const id of Object.keys(state.netRank)) score.set(id, selectionScore(world, state, id, rng, noise));
  const atLarge = Object.keys(state.netRank).filter((id) => !autos.has(id) && canPlayOn(world, id)).sort((a, b) => score.get(b)! - score.get(a)!).slice(0, 68 - autos.size);
  const field = [...autos, ...atLarge].sort((a, b) => score.get(b)! - score.get(a)!);
  // First Four: the last four at-large teams in and the four lowest automatic qualifiers.
  const ffAt = [...atLarge].sort((a, b) => score.get(a)! - score.get(b)!).slice(0, 4);
  const ffAuto = [...autos].sort((a, b) => score.get(a)! - score.get(b)!).slice(0, 4);
  const ffSet = new Set([...ffAt, ...ffAuto]);
  // Seed lines: 64 bracket spots; each First Four pair shares one spot.
  const spots: string[][] = [];
  const pendingAt = [...ffAt].sort((a, b) => score.get(b)! - score.get(a)!);
  const pendingAuto = [...ffAuto].sort((a, b) => score.get(b)! - score.get(a)!);
  for (const id of field) {
    if (!ffSet.has(id)) { spots.push([id]); continue; }
    if (pendingAt[0] === id) { spots.push([pendingAt.shift()!, pendingAt.shift()!]); }
    else if (pendingAuto[0] === id) { spots.push([pendingAuto.shift()!, pendingAuto.shift()!]); }
  }
  const out: FieldEntry[] = [];
  for (let line = 0; line < 16; line++) {
    const four = spots.slice(line * 4, line * 4 + 4);
    // Snake the S-curve, then swap to keep conference mates apart in the top lines.
    let regions = line % 2 === 0 ? [...REGIONS] : [...REGIONS].reverse();
    regions = bestRegionOrder(world, out, four, regions);
    four.forEach((spot, k) => {
      for (const teamId of spot) out.push({ teamId, seed: line + 1, region: regions[k], auto: autos.has(teamId), firstFour: spot.length > 1, overall: line * 4 + k + 1 });
    });
  }
  return out;
}

function bestRegionOrder(world: World, placed: FieldEntry[], spots: string[][], base: string[]): string[] {
  const perms: string[][] = [];
  const permute = (a: string[], k = 0) => {
    if (k === a.length) { perms.push([...a]); return; }
    for (let i = k; i < a.length; i++) { [a[k], a[i]] = [a[i], a[k]]; permute(a, k + 1); [a[k], a[i]] = [a[i], a[k]]; }
  };
  permute([...base]);
  const conflicts = (order: string[]) => {
    let c = 0;
    spots.forEach((spot, k) => {
      for (const id of spot) {
        const conf = world.teams[id].conferenceId;
        c += placed.filter((p) => p.region === order[k] && world.teams[p.teamId].conferenceId === conf).length;
      }
    });
    return c + (order.join() === base.join() ? 0 : 0.1);
  };
  return perms.sort((a, b) => conflicts(a) - conflicts(b))[0];
}

export function createNcaaTournament(world: World, state: SeasonState): Tourney {
  const cal = seasonCalendar(state.year);
  const rng = new Rng(`ncaa:${state.year}`);
  const field = selectField(world, state, rng);
  const ss = cal.selectionSunday;
  const tr: Tourney = {
    id: 'ncaa', name: 'NCAA Tournament', kind: 'ncaa', level: 'D1', rounds: [], roundDays: [],
    roundNames: ['First Four', 'First round', 'Second round', 'Sweet 16', 'Elite Eight', 'Final Four', 'National championship'],
    campus: false, regions: REGIONS, seeds: field.map((f) => ({ teamId: f.teamId, seed: f.seed, region: f.region })), format: 'single', links: {},
    site: rng.pick(FINAL_FOUR_SITES),
  };
  const firstSites = rng.shuffle([...FIRST_SITES]);
  const regSites = rng.shuffle([...REGIONAL_SITES]);
  const g = (round: number, day: DayKey, hour: number, site: string, home = '', away = '') =>
    addGame(state, { day, hour, homeId: home, awayId: away, neutral: true, site, kind: 'ncaa', tourneyId: 'ncaa', round });
  const link = (from: SchedGame, to: SchedGame, side: 'h' | 'a') => (tr.links[from.id] ??= []).push({ to: to.id, side });
  const rounds: SchedGame[][] = [[], [], [], [], [], [], []];
  const regionWinners: SchedGame[] = [];
  REGIONS.forEach((region, ri) => {
    const early = ri < 2; // East and West play Thursday/Saturday; South and Midwest Friday/Sunday
    const bySeed = new Map<number, FieldEntry[]>();
    for (const f of field.filter((x) => x.region === region)) (bySeed.get(f.seed) ?? bySeed.set(f.seed, []).get(f.seed)!).push(f);
    const order = bracketOrder(16);
    let entries: { team: string; from: SchedGame | null }[] = order.map((seed) => {
      const fs = bySeed.get(seed) ?? [];
      if (fs.length === 2) {
        const ff = g(0, early ? cal.firstFour : addDays(cal.firstFour, 1), seed === 16 ? 18 : 21, 'Dayton', fs[0].teamId, fs[1].teamId);
        rounds[0].push(ff);
        return { team: '', from: ff };
      }
      return { team: fs[0]?.teamId ?? '', from: null };
    });
    for (let round = 1; round <= 4; round++) {
      const next: typeof entries = [];
      for (let i = 0; i < entries.length; i += 2) {
        const a = entries[i];
        const b = entries[i + 1];
        const pod = Math.floor((i * 2 ** (round - 1)) / 8); // two pods per region
        const site = round <= 2 ? firstSites[(ri * 2 + pod) % firstSites.length] : regSites[ri];
        const day = round === 1 ? (early ? cal.firstRound : addDays(cal.firstRound, 1))
          : round === 2 ? (early ? addDays(cal.firstRound, 2) : addDays(cal.firstRound, 3))
          : round === 3 ? (early ? cal.sweet16 : addDays(cal.sweet16, 1))
          : early ? addDays(cal.sweet16, 2) : addDays(cal.sweet16, 3);
        const hour = [0, 12 + ((i / 2) % 4) * 3, 12 + ((i / 2) % 2) * 5, 19 + (i / 2) * 2.5, 18][round];
        const game = g(round, day, Math.round(hour), site, a.from ? '' : a.team, b.from ? '' : b.team);
        if (a.from) link(a.from, game, 'h');
        if (b.from) link(b.from, game, 'a');
        rounds[round].push(game);
        next.push({ team: '', from: game });
      }
      entries = next;
    }
    regionWinners.push(entries[0].from!);
  });
  const semi1 = g(5, cal.finalFour, 18, tr.site!);
  const semi2 = g(5, cal.finalFour, 21, tr.site!);
  link(regionWinners[0], semi1, 'h'); link(regionWinners[1], semi1, 'a');
  link(regionWinners[2], semi2, 'h'); link(regionWinners[3], semi2, 'a');
  const fin = g(6, cal.title, 21, tr.site!);
  link(semi1, fin, 'h'); link(semi2, fin, 'a');
  rounds[5].push(semi1, semi2);
  rounds[6].push(fin);
  tr.rounds = rounds.map((r) => r.map((x) => x.id));
  tr.roundDays = [cal.firstFour, cal.firstRound, addDays(cal.firstRound, 2), cal.sweet16, addDays(cal.sweet16, 2), cal.finalFour, cal.title];
  for (const x of rounds.flat()) x.tv = x.round === 0 ? 'truTV' : undefined;
  assignSlots(world, rounds.flat(), rng.fork('tv'), state.games);
  void ss;
  state.tourneys.ncaa = tr;
  return tr;
}

/** NIT (32 best teams left out) and CBI (16 more who accept) (2.17). */
export function createNitCbi(world: World, state: SeasonState): void {
  const cal = seasonCalendar(state.year);
  const ss = cal.selectionSunday;
  const inNcaa = new Set(state.tourneys.ncaa?.seeds.map((s) => s.teamId) ?? []);
  const rest = Object.keys(state.netRank).filter((id) => !inNcaa.has(id) && canPlayOn(world, id)).sort((a, b) => state.netRank[a] - state.netRank[b]);
  const nitTeams = rest.slice(0, 32);
  const nit = makeBracket(
    { id: 'nit', name: 'NIT', kind: 'nit', level: 'D1', format: 'single', seeds: nitTeams.map((teamId, i) => ({ teamId, seed: i + 1 })), days: [addDays(ss, 2), addDays(ss, 6), addDays(ss, 9), addDays(ss, 16), addDays(ss, 18)], campus: true, site: 'Indianapolis' },
    (g) => addGame(state, g),
  );
  nit.roundNames = ['First round', 'Second round', 'Quarterfinals', 'Semifinals', 'Championship'];
  // Semifinals and final at a neutral site.
  for (const id of [...nit.rounds[3], ...nit.rounds[4]]) { const g = gameById(state, id)!; g.neutral = true; g.site = 'Indianapolis'; }
  state.tourneys.nit = nit;
  slotTourney(world, state, nit);
  const rng = new Rng(`cbi:${state.year}`);
  const cbiTeams = rest.slice(32).filter(() => rng.chance(0.7)).slice(0, 16);
  if (cbiTeams.length === 16) {
    const cbi = makeBracket(
      { id: 'cbi', name: 'College Basketball Invitational', kind: 'cbi', level: 'D1', format: 'single', seeds: cbiTeams.map((teamId, i) => ({ teamId, seed: i + 1 })), days: [addDays(ss, 9), addDays(ss, 10), addDays(ss, 11), addDays(ss, 12)], campus: false, site: 'Daytona Beach' },
      (g) => addGame(state, g),
    );
    cbi.roundNames = ['First round', 'Quarterfinals', 'Semifinals', 'Championship'];
    state.tourneys.cbi = cbi;
    slotTourney(world, state, cbi);
  }
}

/** Small-college national championships (2.18): conference champions plus the best at-large teams. */
export function createLevelChampionship(world: World, state: SeasonState, level: Exclude<Level, 'D1'>): Tourney | null {
  const id = `champ-${level}`;
  if (state.tourneys[id]) return null;
  const spec = LEVEL_CHAMPS[level];
  const cal = seasonCalendar(state.year);
  const ranked = levelRank(world, state, level).filter((id) => canPlayOn(world, id));
  const autos = Object.values(world.conferences)
    .filter((c) => c.level === level)
    .map((c) => state.confChamps[c.id]?.tourney ?? state.confChamps[c.id]?.regular?.[0])
    .filter((x): x is string => !!x && canPlayOn(world, x));
  const field = [...new Set([...autos, ...ranked])].slice(0, spec.size);
  field.sort((a, b) => ranked.indexOf(a) - ranked.indexOf(b));
  const days = spec.offsets.map((o) => addDays(cal.selectionSunday, o));
  const tr = makeBracket(
    { id, name: spec.name, kind: 'level-champ', level, format: 'single', seeds: field.map((teamId, i) => ({ teamId, seed: i + 1 })), days, campus: true, site: spec.site },
    (g) => addGame(state, g),
  );
  tr.roundNames = roundNames(tr.rounds.length);
  // The last three rounds are at the championship site.
  for (const r of tr.rounds.slice(-3)) for (const gid of r) { const g = gameById(state, gid)!; g.neutral = true; g.site = spec.site; }
  state.tourneys[id] = tr;
  slotTourney(world, state, tr);
  return tr;
}

export function levelChampDrawDay(level: Exclude<Level, 'D1'>, season: number): DayKey {
  return addDays(seasonCalendar(season).selectionSunday, LEVEL_CHAMPS[level].offsets[0] - 1);
}
