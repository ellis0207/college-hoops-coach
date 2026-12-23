import type { World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { adultName } from '../gen/names';
import { prepareTeam, travelMiles, type SimPlayer, type SimTeam } from './prep';
import { defenseById, isZone, offenseById, systemStrength, type DefenseSystem, type OffenseSystem } from './systems';
import type { GameControl, GameResult, InjuryReport, LineupLine, LiveSide, LiveView, PlayEvent, PlayKind, PlayerLine, SimOptions, TeamBox } from './types';

/**
 * Possession-by-possession game engine (mechanics 4.01-4.21).
 *
 * Each possession: maybe a foul away from the ball, maybe a turnover, else a shot chosen by who has
 * the ball and what the defense gives up. Makes come from the shooter's composite skill against his
 * defender's, plus fatigue, form, crowd, coaching, momentum and the clock. Misses go to a rebound
 * battle. Coaches (AI) sub at dead balls, call timeouts to stop runs, adjust at half, and manage the
 * end of games. Everything draws from one seeded Rng, so a seed replays the same game.
 */

const HALF = 1200;
const OT = 300;
const MEDIA_MARKS = [960, 720, 480, 240];
type ShotType = 'rim' | 'post' | 'mid' | 'three';
const POS_INDEX: Record<string, number> = { PG: 0, SG: 1, SF: 2, PF: 3, C: 4 };

interface Side {
  t: SimTeam;
  box: TeamBox;
  lines: PlayerLine[];
  on: number[];
  energy: number[];
  fouls: number[];
  out: boolean[];
  starters: Set<number>;
  teamFouls: number;
  timeouts: number;
  run: number;
  defense: string;
  shotAdj: number;
  foulMult: number;
  drainMult: number;
  /** Usage multipliers: scoring options and the focus player. */
  usageMult: number[];
  baseUsage: number[];
  /** Opposing players this defense takes away (indices into the other side's players). */
  denied: Set<number>;
  /** Opposing player this defense dares to shoot. */
  sagOff: number;
  /** Opposing player index to my defender index. */
  matchups: Map<number, number>;
  lastShot: number;
  /** Depth-chart position by player index (lower is higher on the chart), and rotation size. */
  depthRank: number[];
  rotation: number;
  /** Bump from halftime talk or a fired-up bench, fades over time. */
  spark: number;
  // halftime adjustment inputs
  oppThreeA: number;
  oppThreeM: number;
  oppRimA: number;
  oppRimM: number;
  /** Fives that have played together, by the indices on the floor. */
  fives: Map<string, LineupLine>;
}

export function simulateGame(world: World, homeId: string, awayId: string, opts: SimOptions): GameResult {
  return simulatePrepared(prepareTeam(world, homeId), prepareTeam(world, awayId), opts);
}

export function simulatePrepared(homeTeam: SimTeam, awayTeam: SimTeam, opts: SimOptions): GameResult {
  const it = runGame(homeTeam, awayTeam, opts);
  for (;;) {
    const n = it.next();
    if (n.done) return n.value;
  }
}

/** A blank set of coaching inputs for the side you control. */
export function newControl(side: 'home' | 'away'): GameControl {
  return {
    side, autoSubs: true, autoTimeouts: false, autoLate: true, pendingSubs: [], timeout: false, play: 'auto',
    foulNow: false, holdForLast: false, argue: false, challenge: false, messages: [],
    glass: 'normal', contact: 'normal', guard: 'normal', foulUp3: false, advance: true,
  };
}

/**
 * The game as a sequence of dead balls (5.01, 5.02). It yields a view after every possession, and
 * at halftime, so a screen can draw the court and the coach can change things in between. With no
 * control it runs straight through, exactly as the bulk sim.
 */
export function* runGame(homeTeam: SimTeam, awayTeam: SimTeam, opts: SimOptions, ctl?: GameControl): Generator<LiveView | null, GameResult, void> {
  const rng = new Rng(`game:${opts.seed}`);
  const neutral = !!opts.neutral;
  const liveMode = !!ctl || !!opts.live;
  const pbp = !!opts.playByPlay || liveMode;
  const plays: PlayEvent[] = [];
  const injuries: InjuryReport[] = [];

  // Officials (4.13): how tight the crew calls it, and a crew chief for the box score.
  const tune = opts.tune;
  const tight = clamp(rng.normal(1, 0.08), 0.8, 1.2) * (tune?.fouls ?? 1);
  const chief = adultName(rng);

  const home = makeSide(homeTeam, rng);
  const away = makeSide(awayTeam, rng);
  linkSides(home, away);
  linkSides(away, home);
  const SHOT = opts.shotClock ?? 30;
  let techs = 0;
  const mine = ctl ? (ctl.side === 'home' ? home : away) : null;
  const sys = (s: Side) => ({ o: offenseById(s.t.offense), d: defenseById(s.defense) });
  const strength = (s: Side, id: string, fit: number) => systemStrength(s.t.familiarity[id] ?? 0.9, fit);
  const fits = new Map<string, number>();
  const fitOf = (s: Side, k: 'o' | 'd', x: OffenseSystem | DefenseSystem) => {
    const key = `${s.t.id}|${k}|${x.id}`;
    let v = fits.get(key);
    if (v === undefined) { v = x.fit(s.t.players); fits.set(key, v); }
    return v;
  };
  const offStr = (s: Side) => { const o = sys(s).o; return strength(s, o.id, fitOf(s, 'o', o)); };
  const defStr = (s: Side) => { const d = sys(s).d; return strength(s, d.id, fitOf(s, 'd', d)); };
  let lastTurnover: { side: Side; oob: boolean; period: number; clock: number } | null = null;
  let challengesLeft = 1;

  // Home court (4.11), travel and altitude (4.12).
  if (!neutral) {
    const loud = tune?.homeCourt ?? 1;
    home.shotAdj += 0.02 * (0.5 + homeTeam.crowd) * loud;
    away.foulMult *= 1 + 0.07 * homeTeam.crowd * loud;
    home.foulMult *= 1 - 0.03 * homeTeam.crowd * loud;
    if (homeTeam.altitudeFt >= 4000 && awayTeam.altitudeFt < 3000) away.drainMult *= 1.12;
  }
  // Charter flights and good hotels take some of the road out of a road trip.
  const miles = travelMiles(homeTeam, awayTeam) * (awayTeam.travelEase ?? 1);
  if (miles > 800) { away.shotAdj -= 0.004; away.drainMult *= 1.02; }
  if (miles > 1800) { away.shotAdj -= 0.004; away.drainMult *= 1.02; }

  // Time zones and one road game after another (2.11).
  for (const s of [home, away]) if (s.t.trip) { s.shotAdj -= s.t.trip.shot; s.drainMult *= 1 + s.t.trip.drain; }

  if (tune) {
    home.drainMult *= tune.fatigue;
    away.drainMult *= tune.fatigue;
    // The upset slider stretches or shrinks the gap between two rosters.
    const best8 = (t: SimTeam) => { const v = t.players.map((p) => p.value).sort((a, b) => b - a).slice(0, 8); return v.reduce((a, b) => a + b, 0) / Math.max(1, v.length); };
    const gap = clamp((best8(homeTeam) - best8(awayTeam)) * 0.0022 * (1 - tune.upsets), -0.06, 0.06);
    home.shotAdj += gap;
    away.shotAdj -= gap;
  }

  let period = 1;
  let clock = HALF;
  let nextMedia = 0;
  let mediaPending = false;
  let fastBreak = false;

  const scoreOf = (s: Side) => s.box.score;
  const log = (teamId: string | null, kind: PlayKind, text: string, who?: string, other?: string, shot?: PlayEvent['shot']) => {
    if (pbp) plays.push({ period, clock: Math.max(0, Math.round(clock)), teamId, kind, text, home: home.box.score, away: away.box.score, ...(who ? { who } : {}), ...(other ? { other } : {}), ...(shot ? { shot } : {}) });
  };
  // Calls that only the coach of a live game makes. Without one, everything below is neutral.
  const glass = (s: Side) => (s === mine && ctl ? ctl.glass : 'normal');
  const contact = (s: Side) => (s === mine && ctl ? ctl.contact : 'normal');
  const guard = (s: Side) => (s === mine && ctl ? ctl.guard : 'normal');
  const whistle = (s: Side) => s.foulMult * (contact(s) === 'careful' ? 0.7 : contact(s) === 'physical' ? 1.28 : 1);
  /** A play drawn up in a late timeout, and whether the ball starts in the frontcourt. */
  let drawn: { side: Side; up: boolean } | null = null;
  const crunch = () => period >= 2 && clock <= 60;
  const drawUp = (s: Side, move: boolean) => {
    if (s !== off || !crunch()) return false;
    drawn = { side: s, up: !!opts.advance && move };
    return drawn.up;
  };
  /** The line for the five on the floor (15.06). Only kept when the play-by-play is. */
  const five = (s: Side): LineupLine => {
    const on = [...s.on].sort((a, b) => a - b);
    const key = on.join();
    let l = s.fives.get(key);
    if (!l) { l = { ids: on.map((i) => s.t.players[i].id), sec: 0, pf: 0, pa: 0, poss: 0, dposs: 0 }; s.fives.set(key, l); }
    return l;
  };
  const pid = (s: Side, i: number) => s.t.players[i].id;
  const name = (s: Side, i: number) => s.t.players[i].name;

  // Opening tip: the tallest, bounciest big on each side.
  const jumper = (s: Side) => s.on.reduce((b, i) => (s.t.players[i].heightIn > s.t.players[b].heightIn ? i : b), s.on[0]);
  const hj = jumper(home);
  const aj = jumper(away);
  let off = rng.chance(0.5 + (home.t.players[hj].heightIn - away.t.players[aj].heightIn) * 0.04) ? home : away;
  let def = off === home ? away : home;
  const secondHalfFirst = def;
  log(off.t.id, 'tip', `${name(off, off === home ? hj : aj)} wins the opening tip for ${off.t.short}.`, pid(off, off === home ? hj : aj), pid(def, off === home ? aj : hj));

  const swap = () => { const t = off; off = def; def = t; };

  // ---------- helpers ----------
  const eff = (s: Side, i: number) => (s.energy[i] >= 92 ? 1 : 1 - (92 - s.energy[i]) * 0.012);
  const fatigueAdj = (s: Side, i: number) => -(100 - s.energy[i]) * 0.0011;

  const pickWeighted = (s: Side, f: (p: SimPlayer, i: number) => number, exclude = -1): number => {
    let total = 0;
    const w: number[] = [];
    for (const i of s.on) {
      const v = i === exclude ? 0 : Math.max(0.01, f(s.t.players[i], i));
      w.push(v);
      total += v;
    }
    let r = rng.next() * total;
    for (let k = 0; k < s.on.length; k++) { r -= w[k]; if (r < 0) return s.on[k]; }
    return s.on[s.on.length - 1];
  };

  const defenderFor = (shooter: SimPlayer, shooterIdx: number): number => {
    // Man: matching position, or the matchup the coach assigned (6.10). Zones: whoever is in that area.
    const zone = isZone(def.defense);
    const assigned = def.matchups.get(shooterIdx);
    if (!zone && assigned !== undefined && def.on.includes(assigned)) return assigned;
    const target = POS_INDEX[shooter.position];
    let best = def.on[0];
    let bestD = 99;
    for (const i of def.on) {
      const d = Math.abs(POS_INDEX[def.t.players[i].position] - target) + (zone ? rng.next() * 2 : rng.next() * 0.5);
      if (d < bestD) { bestD = d; best = i; }
    }
    return best;
  };

  const teamAvg = (s: Side, f: (p: SimPlayer) => number) => s.on.reduce((a, i) => a + f(s.t.players[i]) * eff(s, i), 0) / s.on.length;

  const addPoints = (s: Side, pts: number) => {
    s.box.score += pts;
    const pi = Math.min(period, 3) - 1 + Math.max(0, period - 3);
    s.box.periods[pi] = (s.box.periods[pi] ?? 0) + pts;
    for (const i of s.on) s.lines[i].plusMinus += pts;
    const o = s === home ? away : home;
    for (const i of o.on) o.lines[i].plusMinus -= pts;
    if (pbp) { five(s).pf += pts; five(o).pa += pts; }
    s.run += pts;
    o.run = 0;
    const lead = s.box.score - o.box.score;
    if (lead > s.box.bigLead) s.box.bigLead = lead;
  };

  const momentum = (s: Side) => {
    // A run lifts the team on it; a motivating coach steadies his side (4.10).
    if (s.run < 6) return 0;
    const o = s === home ? away : home;
    return Math.min(0.02, (s.run - 4) * 0.003) * (1 - (o.t.coach.motivation - 10) * 0.04);
  };

  const elapse = (secs: number) => {
    const before = clock;
    clock -= secs;
    for (const s of [home, away]) {
      if (pbp) five(s).sec += secs;
      const d = defenseById(s.defense);
      const pace = (1 + (d.press ? 0.12 : 0) + ((s === off ? s.t.tempo : def.t.tempo) - 10) * 0.01) * (s === def ? d.drain : 1);
      for (let i = 0; i < s.t.players.length; i++) {
        if (s.on.includes(i)) {
          s.lines[i].seconds += secs;
          s.energy[i] = Math.max(20, s.energy[i] - secs * 0.056 * (1.55 - s.t.players[i].stamina / 100) * pace * s.drainMult);
        } else {
          s.energy[i] = Math.min(100, s.energy[i] + secs * 0.07);
        }
      }
    }
    if (period <= 2) {
      for (const m of MEDIA_MARKS) if (before > m && clock <= m && m < (nextMedia || 99999)) { mediaPending = true; nextMedia = m; }
    }
  };

  const injuryCheck = (s: Side) => {
    for (const i of s.on) {
      const p = s.t.players[i];
      if (rng.chance(0.00006 * (1.6 - p.durability / 100) * (tune?.injuries ?? 1))) {
        const roll = rng.next();
        const [desc, days] = roll < 0.55 ? ['ankle sprain', rng.int(3, 14)] : roll < 0.8 ? ['knee injury', rng.int(10, 45)] : roll < 0.92 ? ['hamstring strain', rng.int(7, 21)] : ['broken hand', rng.int(30, 60)];
        s.out[i] = true;
        s.lines[i].injured = true;
        injuries.push({ playerId: p.id, teamId: s.t.id, description: desc as string, days: days as number });
        log(s.t.id, 'injury', `${p.name} goes down with an apparent ${desc} and heads to the locker room.`, p.id);
        subs(s, true);
        return;
      }
    }
  };

  // ---------- AI coaching (4.16) ----------
  const subValue = (s: Side, i: number) => {
    if (s.out[i] || s.fouls[i] >= 5) return -999;
    const p = s.t.players[i];
    let v = p.value * eff(s, i);
    if (s.starters.has(i)) v += 1;
    // Depth chart (6.06): the coach's order and rotation size.
    const rank = s.depthRank[i];
    if (rank >= 0) v += (s.rotation - rank) * 0.35 - (rank >= s.rotation ? 8 : 0);
    const f = s.fouls[i];
    if (period === 1 && f >= 2 && clock > 240) v -= 6 + (f - 2) * 8;
    if (period >= 2 && f === 4 && clock > 300) v -= 8;
    // Garbage time: empty the bench.
    const margin = Math.abs(home.box.score - away.box.score);
    if (period >= 2 && clock < 240 && margin > 18 && s.starters.has(i)) v -= 30;
    return v;
  };

  const subs = (s: Side, forced = false) => {
    // The coach in charge of this side makes his own subs unless he left them to the staff.
    if (s === mine && ctl && !ctl.autoSubs && !forced) return;
    const changes: string[] = [];
    for (let k = 0; k < 5; k++) {
      const cur = s.on[k];
      const curV = subValue(s, cur);
      let best = -1;
      let bestV = -Infinity;
      for (let i = 0; i < s.t.players.length; i++) {
        if (s.on.includes(i)) continue;
        const p = s.t.players[i];
        const cp = s.t.players[cur];
        let v = subValue(s, i);
        if (p.big !== cp.big) v -= 4;
        if (p.guard !== cp.guard) v -= 2;
        if (v > bestV) { bestV = v; best = i; }
      }
      if (best >= 0 && (bestV > curV + 1.5 || (forced && curV < -100 && bestV > -100))) {
        s.on[k] = best;
        if (pbp) changes.push(`${s.t.players[best].short} in for ${s.t.players[cur].short}`);
      }
    }
    if (changes.length) log(s.t.id, 'sub', `${s.t.short} substitution: ${changes.join(', ')}.`);
  };

  const timeoutCheck = (s: Side) => {
    if (s === mine && ctl && !ctl.autoTimeouts) return;
    const o = s === home ? away : home;
    const threshold = 10 - (s.t.coach.inGame - 10) * 0.3;
    const reserve = period >= 2 ? 1 : 2;
    if (o.run >= threshold && s.timeouts > reserve) {
      s.timeouts--;
      o.run = 0;
      for (const i of s.on) s.energy[i] = Math.min(100, s.energy[i] + 4);
      log(s.t.id, 'timeout', `${s.t.short} calls timeout to stop a ${threshold.toFixed(0)}-plus point run.`);
      subs(s);
    }
  };

  /** Down to the last shot or two, a staff with a timeout left uses it to draw something up (5.08). */
  const lateTimeout = (s: Side) => {
    if (s === mine && ctl && !ctl.autoTimeouts) return;
    const margin = s.box.score - (s === home ? away : home).box.score;
    if (s !== off || s.timeouts < 1 || period < 2 || clock > 20 || clock < 1 || margin > 0 || margin < -3 || drawn) return;
    s.timeouts--;
    for (const i of s.on) s.energy[i] = Math.min(100, s.energy[i] + 4);
    const up = drawUp(s, true);
    log(s.t.id, 'timeout', `${s.t.short} calls timeout to ${up ? 'move the ball up and ' : ''}draw up a play.`);
    subs(s);
  };

  const halftimeAdjust = (s: Side) => {
    if (s === mine) return;
    const sharp = (s.t.coach.inGame + s.t.coach.adaptability) / 2;
    if (!rng.chance(clamp((sharp - 6) / 12, 0.05, 0.9))) return;
    const zone = isZone(s.defense);
    if (zone && s.oppThreeA >= 8 && s.oppThreeM / s.oppThreeA > 0.42) {
      s.defense = 'man pressure';
      log(s.t.id, 'timeout', `${s.t.short} comes out of the locker room in man-to-man after getting torched from three.`);
    } else if (!zone && s.oppRimA >= 10 && s.oppRimM / s.oppRimA > 0.65) {
      s.defense = '2-3 zone';
      log(s.t.id, 'timeout', `${s.t.short} switches to a 2-3 zone to wall off the paint.`);
    }
  };

  // ---------- free throws ----------
  const freeThrows = (shooterIdx: number, n: number, oneAndOne: boolean): boolean => {
    const p = off.t.players[shooterIdx];
    const line = off.lines[shooterIdx];
    const late = period >= 2 && clock < 120 && Math.abs(home.box.score - away.box.score) <= 6;
    const pct = clamp(0.355 + p.ft * 0.0075 + (late ? (p.clutch - 45) * 0.0012 : 0) + p.form * 0.5 + fatigueAdj(off, shooterIdx) * 0.5, 0.3, 0.95);
    let lastMade = false;
    for (let k = 0; k < n; k++) {
      line.fta++;
      if (rng.chance(pct)) {
        line.ftm++;
        line.pts++;
        addPoints(off, 1);
        lastMade = true;
        log(off.t.id, 'ft-made', `${p.name} makes free throw ${k + 1} of ${oneAndOne && k === 0 ? 'a one-and-one' : n}.`, p.id, undefined, 'ft');
        if (oneAndOne && k === 0) n = 2;
      } else {
        lastMade = false;
        log(off.t.id, 'ft-miss', `${p.name} misses free throw ${k + 1}.`, p.id, undefined, 'ft');
        if (oneAndOne && k === 0) break;
      }
    }
    return lastMade;
  };

  /** Defensive foul on the floor: returns true if it sent the offense to the line. */
  const commonFoul = (shooterIdx: number, fouler: number, intentional = false): 'ft-made' | 'ft-miss' | 'inbound' => {
    def.fouls[fouler]++;
    def.lines[fouler].pf++;
    def.teamFouls++;
    log(def.t.id, 'foul', `${intentional ? 'Intentional foul' : 'Foul'} on ${name(def, fouler)}${def.fouls[fouler] >= 3 ? ` (${def.fouls[fouler]})` : ''}.`, pid(def, fouler), pid(off, shooterIdx));
    checkFoulOut(def, fouler);
    subs(def);
    subs(off);
    if (def.teamFouls >= 10) return freeThrows(shooterIdx, 2, false) ? 'ft-made' : 'ft-miss';
    if (def.teamFouls >= 7) return freeThrows(shooterIdx, 1, true) ? 'ft-made' : 'ft-miss';
    return 'inbound';
  };

  const checkFoulOut = (s: Side, i: number) => {
    if (s.fouls[i] >= 5) {
      s.lines[i].fouledOut = true;
      log(s.t.id, 'foul-out', `${name(s, i)} has fouled out.`, pid(s, i));
      subs(s, true);
    }
  };

  const rebound = (shotType: ShotType | 'ft', blocked: boolean): boolean => {
    const offR = teamAvg(off, (p) => p.orb);
    const defR = teamAvg(def, (p) => p.drb);
    let pOrb = shotType === 'ft' ? 0.13 : 0.285 + (offR - defR) * 0.002 + (shotType === 'three' ? 0.02 : 0) + (blocked ? 0.04 : 0);
    if (shotType !== 'ft') {
      pOrb += sys(def).d.orb * defStr(def).scale;
      pOrb += glass(off) === 'crash' ? 0.036 : glass(off) === 'back' ? -0.045 : glass(off) === 'defensive' ? -0.015 : 0;
      pOrb -= glass(def) === 'defensive' ? 0.03 : 0;
    }
    if (rng.chance(clamp(pOrb, 0.08, 0.55))) {
      const r = pickWeighted(off, (p, i) => (p.orb * eff(off, i)) ** 2);
      off.lines[r].oreb++;
      log(off.t.id, 'oreb', `Offensive rebound, ${name(off, r)}.`, pid(off, r));
      return true;
    }
    const r = pickWeighted(def, (p, i) => (p.drb * eff(def, i)) ** 2);
    def.lines[r].dreb++;
    log(def.t.id, 'dreb', `Rebound ${name(def, r)}.`, pid(def, r));
    // Send everybody to the glass and nobody is home when it comes out the other way.
    if (shotType !== 'ft' && glass(off) === 'crash') fastBreak = rng.chance(0.36);
    return false;
  };

  // ---------- one possession ----------
  /** Returns true when the ball changes hands. */
  const playSegment = (maxSecs: number, secondChance: boolean): void => {
    const margin = scoreOf(off) - scoreOf(def);
    const late = period >= 2 && clock <= 60;
    const timeLeft = clock;
    const offCoach = off.t.coach;
    const defCoach = def.t.coach;

    // End of game (4.17, 5.08): trailing defense fouls on purpose. The coach can order it, or leave it to the staff.
    const aiFoul = period >= 2 && margin > 0 && margin <= 6 && timeLeft <= 30 + (defCoach.inGame - 10) * 2 + (margin > 3 ? 25 : 0);
    const userFoul = def === mine && ctl && ctl.foulNow && margin > 0;
    if (userFoul || (aiFoul && !(def === mine && ctl && !ctl.autoLate))) {
      elapse(rng.range(1, 4));
      const target = defCoach.inGame >= 13
        ? off.on.reduce((b, i) => (off.t.players[i].ft < off.t.players[b].ft ? i : b), off.on[0])
        : off.on[rng.int(0, 4)];
      const fouler = def.on.reduce((b, i) => (def.fouls[i] < def.fouls[b] ? i : b), def.on[0]);
      const res = commonFoul(target, fouler, true);
      if (res === 'inbound') { playSegment(maxSecs - 3, secondChance); return; }
      if (res === 'ft-miss' && rebound('ft', false)) { playSegment(20, true); return; }
      swap();
      return;
    }

    // Up three with the clock running out (5.08): foul, and they never get to shoot the three.
    const staffCalls = !(def === mine && ctl && !ctl.autoLate);
    if (period >= 2 && margin === -3 && timeLeft <= 14 && timeLeft > 2 && ((def === mine && ctl?.foulUp3) || (staffCalls && defCoach.inGame >= 15))) {
      elapse(Math.min(timeLeft - 0.5, timeLeft > 7 ? timeLeft - rng.range(3.5, 6.5) : rng.range(0.6, 1.8)));
      const fouler = def.on.reduce((b, i) => (def.fouls[i] < def.fouls[b] ? i : b), def.on[0]);
      const res = commonFoul(pickWeighted(off, (p) => p.handle), fouler, true);
      if (res === 'inbound') { playSegment(SHOT, secondChance); return; }
      if (res === 'ft-miss' && rebound('ft', false)) { playSegment(20, true); return; }
      swap();
      return;
    }

    // How long this trip takes.
    const { o: oSys } = sys(off);
    const { d: dSys } = sys(def);
    const oStr = offStr(off);
    const dStr = defStr(def);
    let base = secondChance ? 9 : 16.8 - (off.t.tempo - 10) * 0.28 - (def.t.tempo - 10) * 0.08;
    if (!secondChance) base += (SHOT - 30) * 0.32;
    if (!secondChance) base += dSys.secs * dStr.scale + oSys.secs * oStr.scale;
    const call = off === mine && ctl ? ctl.play : 'auto';
    if (!secondChance && call === 'clock') base = Math.max(base, SHOT - 5);
    if (!secondChance && call === 'quick') base = Math.min(base, 8);
    let secs = fastBreak ? rng.range(4, 8) : clamp(rng.normal(base, call === 'clock' ? 2.5 : 5), 3, Math.min(maxSecs, SHOT));
    let forceThree = false;
    let lateClock = secs > 26;
    if (late) {
      if (margin > 0 && timeLeft <= 35) { secs = Math.min(timeLeft, SHOT) - rng.range(0, 2); lateClock = true; }
      else if (margin >= -2 && margin <= 0 && timeLeft <= SHOT) { secs = Math.max(timeLeft - rng.range(2, 5), 1); }
      else if (margin === -3 && timeLeft <= 25) { forceThree = true; secs = Math.min(secs, Math.max(timeLeft - 4, 1)); }
      else if (margin < -3) { secs = rng.range(4, 8); if (margin <= -4) forceThree = rng.chance(0.6); }
    }
    // Hold for the last shot (5.08).
    if (off === mine && ctl && ctl.holdForLast && timeLeft <= 35 && timeLeft > 3) { secs = Math.max(1, timeLeft - rng.range(2, 4)); lateClock = true; }
    if (secs >= timeLeft) secs = Math.max(0.5, timeLeft - 0.3);
    fastBreak = false;

    // Foul away from the ball (reach-ins, holds, illegal screens get folded into turnovers).
    if (!late && rng.chance(0.1 * whistle(def) * dSys.foul * tight)) {
      elapse(secs * 0.45);
      const fouled = pickWeighted(off, (p) => p.handle);
      const fouler = pickWeighted(def, (p) => 60 - p.discipline * 0.5);
      const res = commonFoul(fouled, fouler);
      if (res === 'inbound') { playSegment(Math.max(5, SHOT - secs * 0.45), false); return; }
      if (res === 'ft-miss' && rebound('ft', false)) { playSegment(20, true); return; }
      swap();
      return;
    }

    elapse(secs);
    injuryCheck(off);
    injuryCheck(def);

    // Turnover check.
    const handlerIdx = pickWeighted(off, (p) => p.handle ** 2);
    const handler = off.t.players[handlerIdx];
    const pressure = teamAvg(def, (p) => (p.steal + p.perD) / 2);
    let pTo = 0.152 + (pressure - (handler.handle * eff(off, handlerIdx) * 0.6 + teamAvg(off, (p) => p.handle) * 0.4)) * 0.0014;
    pTo += dSys.to * dStr.scale + oSys.to * oStr.scale + oStr.sloppy - dStr.sloppy * 0.4;
    if (call === 'quick') pTo += 0.01;
    pTo -= off.t.chemistry * 0.01;
    if (lateClock) pTo += 0.02;
    pTo += contact(def) === 'careful' ? -0.012 : contact(def) === 'physical' ? 0.01 : 0;
    if (rng.chance(clamp(pTo, 0.08, 0.32))) {
      const lost = rng.chance(0.55) ? handlerIdx : pickWeighted(off, (p) => p.usage);
      off.lines[lost].tov++;
      const stealOdds = 0.52 + (pressure - 45) * 0.004 + dSys.steal * dStr.scale;
      lastTurnover = { side: off, oob: false, period, clock };
      if (rng.chance(clamp(stealOdds, 0.3, 0.75))) {
        const st = pickWeighted(def, (p) => p.steal ** 2);
        def.lines[st].stl++;
        log(def.t.id, 'steal', `${name(def, st)} steals it from ${name(off, lost)}.`, pid(def, st), pid(off, lost));
        fastBreak = rng.chance(glass(off) === 'back' ? 0.38 : glass(def) === 'defensive' ? 0.3 : 0.55);
      } else if (rng.chance(0.25)) {
        off.fouls[lost]++;
        off.lines[lost].pf++;
        log(off.t.id, 'turnover', `Offensive foul on ${name(off, lost)}.`, pid(off, lost));
        checkFoulOut(off, lost);
        subs(off);
        subs(def);
      } else {
        const oob = rng.chance(0.5);
        lastTurnover.oob = oob;
        log(off.t.id, 'turnover', `Turnover by ${name(off, lost)}${oob ? ', stepped out of bounds' : ', traveling'}.`, pid(off, lost));
        subs(off);
        subs(def);
      }
      swap();
      return;
    }

    // Who shoots and what shot (5.05, 6.07): scoring options, the focus player, and players the defense takes away.
    let sIdx = pickWeighted(off, (p, i) => (p.usage * off.usageMult[i] * (def.denied.has(i) ? 0.55 : 1) * (def.sagOff === i ? 1.35 : 1) * (0.7 + 0.3 * eff(off, i))) ** 3.2);
    if (late && margin <= 0 && margin >= -3 && timeLeft <= 30 && off.lastShot >= 0 && off.on.includes(off.lastShot) && rng.chance(0.7)) sIdx = off.lastShot;
    const sh = off.t.players[sIdx];
    const type = forceThree ? 'three' : pickShot(sh, off, def, rng, secondChance, call, def.sagOff === sIdx, guard(def));
    const dIdx = defenderFor(sh, sIdx);
    const dp = def.t.players[dIdx];
    const dEff = eff(def, dIdx);
    const clutchy = period >= 2 && clock < 120 && Math.abs(margin) <= 5;

    let p: number;
    if (type === 'rim') p = 0.64 + 0.002 * (sh.rimO * eff(off, sIdx) - (dp.intD * dEff * 0.55 + teamAvg(def, (x) => x.intD) * 0.45));
    else if (type === 'post') p = 0.56 + 0.002 * (sh.postO * eff(off, sIdx) - dp.intD * dEff);
    else if (type === 'mid') p = 0.40 + 0.0017 * (sh.midO * eff(off, sIdx) - dp.perD * dEff);
    else p = 0.33 + 0.0015 * (sh.threeO * eff(off, sIdx) - (dp.perD * dEff * 0.7 + teamAvg(def, (x) => x.perD) * 0.3));
    p += sh.form + off.shotAdj + momentum(off) + fatigueAdj(off, sIdx);
    p += (offCoach.offense - 10) * 0.0015 - (defCoach.defense - 10) * 0.0015;
    p += off.t.chemistry * 0.006 + off.spark;
    p += (type === 'rim' ? dSys.rimPct : type === 'post' ? dSys.postPct : type === 'mid' ? dSys.midPct : dSys.threePct) * dStr.scale - dStr.bonus;
    p += oSys.pct * oStr.scale + oStr.bonus;
    if (def.denied.has(sIdx)) p -= 0.03; else if (def.denied.size) p += 0.005;
    if (def.sagOff === sIdx && (type === 'three' || type === 'mid')) p += 0.03; else if (def.sagOff >= 0) p -= 0.004;
    if (fastBreakShot(secs)) p += type === 'rim' ? 0.08 : 0.02;
    if (secondChance && type === 'rim' && secs < 4) p += 0.05;
    if (lateClock) p -= 0.04;
    if (clutchy) p += (sh.clutch - 45) * 0.001;
    if (forceThree && late) p -= 0.03;
    if (contact(def) === 'careful') p += 0.014; else if (contact(def) === 'physical') p -= 0.009;
    // Five men back means a set defense every time down.
    if (glass(def) === 'back') p -= 0.014;
    if (guard(def) === 'arc') p += type === 'three' ? -0.04 : type === 'mid' ? 0.008 : 0.028;
    else if (guard(def) === 'paint') p += type === 'three' ? 0.04 : type === 'mid' ? 0 : -0.04;
    // Seconds left and the whole floor to go: a drawn-up play helps, and starting past half court helps more.
    const play = drawn?.side === off ? drawn : null;
    if (late && !secondChance && timeLeft <= 7 && !play?.up) p -= (7 - timeLeft) * (play ? 0.01 : 0.02);
    if (play && !secondChance) p += 0.012 + (offCoach.inGame - 10) * 0.0015;
    p = clamp(p, 0.12, 0.88);

    const foulBase = type === 'rim' ? 0.215 : type === 'post' ? 0.235 : type === 'mid' ? 0.06 : 0.02;
    const fouled = rng.chance(foulBase * whistle(def) * dSys.foul * tight * (1 + (55 - dp.discipline) * 0.004));
    // Blocks happen on the attempt, before the make roll.
    let blocked = false;
    if (!fouled && type !== 'three') {
      const blk = (type === 'mid' ? 0.035 : 0.15) + (dp.block * dEff - sh.rimO * 0.6 - 18) * 0.002;
      blocked = rng.chance(clamp(blk, 0.01, 0.25));
    }
    const made = !blocked && rng.chance(fouled ? p * 0.55 : p);
    const pts = type === 'three' ? 3 : 2;
    const line = off.lines[sIdx];
    line.fga++;
    if (type === 'three') line.tpa++;
    if (type === 'three') { def.oppThreeA++; if (made) def.oppThreeM++; }
    if (type === 'rim') { def.oppRimA++; if (made) def.oppRimM++; }

    if (made) {
      line.fgm++;
      if (type === 'three') line.tpm++;
      line.pts += pts;
      addPoints(off, pts);
      let assist = '';
      let helper: string | undefined;
      const astOdds = ({ rim: 0.47, post: 0.3, mid: 0.42, three: 0.82 } as const)[type] * (1 + off.t.chemistry * 0.1) * oSys.ast;
      if (!secondChance && rng.chance(astOdds)) {
        const a = pickWeighted(off, (x) => x.pass ** 3, sIdx);
        if (a !== sIdx) { off.lines[a].ast++; helper = pid(off, a); assist = ` (${off.t.players[a].short} assists)`; }
      }
      log(off.t.id, 'made', `${sh.name} ${shotText(type, true, rng)}${assist}.`, sh.id, helper, type);
      if (fouled) {
        const fouler = dIdx;
        def.fouls[fouler]++;
        def.lines[fouler].pf++;
        def.teamFouls++;
        log(def.t.id, 'foul', `And one! Foul on ${dp.name}.`, dp.id, sh.id);
        checkFoulOut(def, fouler);
        const ftMade = freeThrows(sIdx, 1, false);
        if (!ftMade && rebound('ft', false)) { playSegment(20, true); return; }
        subs(def);
        subs(off);
      }
      timeoutCheck(def);
      swap();
      return;
    }

    // Missed or blocked.
    if (blocked) {
      def.lines[dIdx].blk++;
      log(def.t.id, 'block', `${dp.name} blocks ${sh.name}'s shot.`, dp.id, sh.id, type);
    }
    if (!blocked) log(off.t.id, 'miss', `${sh.name} ${shotText(type, false, rng)}.`, sh.id, undefined, type);
    if (fouled) {
      def.fouls[dIdx]++;
      def.lines[dIdx].pf++;
      def.teamFouls++;
      line.fga--;
      if (type === 'three') { line.tpa--; def.oppThreeA--; }
      if (type === 'rim') def.oppRimA--;
      log(def.t.id, 'foul', `Shooting foul on ${dp.name}.`, dp.id, sh.id);
      checkFoulOut(def, dIdx);
      subs(def);
      subs(off);
      const ftMade = freeThrows(sIdx, pts, false);
      if (!ftMade && rebound('ft', false)) { playSegment(20, true); return; }
      swap();
      return;
    }
    if (clock <= 0.3) { swap(); return; }
    if (rebound(type, blocked)) {
      if (clock > 1) { playSegment(20, true); return; }
    }
    swap();
  };

  const fastBreakShot = (secs: number) => secs <= 8 && fastBreakFlag;
  let fastBreakFlag = false;

  // ---------- game loop ----------
  const startPeriod = () => {
    if (pbp && period > 1) log(null, 'tip', period === 2 ? 'Second half underway.' : `Overtime ${period - 2} underway.`);
  };
  // ---------- the coach's inputs between possessions (5.03-5.10) ----------
  const say = (m: string) => { if (ctl) { ctl.messages.push(m); if (ctl.messages.length > 30) ctl.messages.shift(); } };
  const applyControl = () => {
    if (!ctl || !mine) return;
    const opp = mine === home ? away : home;
    // Thrown out: the assistants run the team from here (13.17).
    if (ctl.ejected) { Object.assign(ctl, { argue: false, challenge: false, timeout: false, foulNow: false, holdForLast: false, glass: 'normal', contact: 'normal', guard: 'normal', foulUp3: false, play: 'auto', pendingSubs: [], autoSubs: true, autoTimeouts: true, autoLate: true }); return; }
    if (ctl.defense && ctl.defense !== mine.defense) { mine.defense = ctl.defense; log(mine.t.id, 'timeout', `${mine.t.short} switches to ${defenseById(mine.defense).name.toLowerCase()}.`); }
    if (ctl.offense && ctl.offense !== mine.t.offense) mine.t.offense = ctl.offense;
    if (ctl.tempo !== undefined) mine.t.tempo = ctl.tempo;
    // Focus and deny calls.
    for (let i = 0; i < mine.usageMult.length; i++) mine.usageMult[i] = mine.baseUsage[i] * (ctl.focus === mine.t.players[i].id ? 1.6 : 1);
    if (ctl.deny !== undefined) {
      mine.denied = new Set(ctl.deny ? [opp.t.players.findIndex((p) => p.id === ctl.deny)].filter((i) => i >= 0) : []);
      if (defenseById(mine.defense).chaser) chaseScorers(mine, opp);
    }
    if (ctl.timeout) {
      ctl.timeout = false;
      if (mine.timeouts > 0) {
        mine.timeouts--;
        opp.run = 0;
        for (const i of mine.on) mine.energy[i] = Math.min(100, mine.energy[i] + 4);
        const up = drawUp(mine, ctl.advance);
        log(mine.t.id, 'timeout', `${mine.t.short} calls timeout${up ? ' and moves the ball to the frontcourt' : ''}.`);
        say(drawn?.side === mine ? (up ? 'You drew one up, and the ball comes in past half court.' : 'You drew one up. They still have to go the length of the floor.') : 'Timeout called. The players get a breather.');
      } else say('No timeouts left.');
    }
    if (ctl.pendingSubs.length) {
      const changes: string[] = [];
      for (const { out, in: inn } of ctl.pendingSubs) {
        const oi = mine.t.players.findIndex((p) => p.id === out);
        const ii = mine.t.players.findIndex((p) => p.id === inn);
        const slot = mine.on.indexOf(oi);
        if (slot < 0 || ii < 0 || mine.on.includes(ii) || mine.out[ii] || mine.fouls[ii] >= 5) continue;
        mine.on[slot] = ii;
        changes.push(`${mine.t.players[ii].short} in for ${mine.t.players[oi].short}`);
      }
      ctl.pendingSubs = [];
      if (changes.length) log(mine.t.id, 'sub', `${mine.t.short} substitution: ${changes.join(', ')}.`);
    }
    if (ctl.argue) {
      ctl.argue = false;
      // Working the officials (5.10): sometimes it fires the team up, sometimes it costs a technical.
      const temper = mine.t.coach.motivation;
      const r = rng.next();
      if (r > 0.985 && lastTurnover?.side === mine && off !== mine) {
        // Almost never: they talk it over and change the call.
        log(mine.t.id, 'timeout', `The officials huddle and change the call. ${mine.t.short} ball.`);
        say('They got together, and they changed it. In all your years, you can count those on one hand.');
        off = mine; def = opp; lastTurnover = null;
        mine.spark = Math.min(0.02, mine.spark + 0.012);
      } else if (r < 0.18 + techs * 0.14) {
        techs++;
        ctl.techs = techs;
        log(mine.t.id, 'foul', techs > 1 ? `Second technical on the ${mine.t.short} coach. He is ejected.` : `Technical foul on the ${mine.t.short} bench.`);
        say(techs > 1 ? 'That is two. You are done for the night. Your assistants have the team.' : 'The official gave you a technical. One more and you are watching from the bus.');
        if (techs > 1) { ctl.ejected = true; mine.spark = Math.min(0.02, mine.spark + 0.008); }
        const shooter = opp.on.reduce((b, i) => (opp.t.players[i].ft > opp.t.players[b].ft ? i : b), opp.on[0]);
        const savedOff = off;
        off = opp; def = mine;
        freeThrows(shooter, 2, false);
        off = savedOff; def = off === home ? away : home;
        mine.foulMult *= 1.01;
      } else if (r < 0.55 + temper * 0.01) {
        mine.spark = Math.min(0.02, mine.spark + 0.012);
        mine.foulMult *= 0.985;
        say('The bench is fired up, and the crew heard you.');
        log(mine.t.id, 'timeout', `The ${mine.t.short} coach is up and barking at the officials.`);
      } else say('The officials ignore you.');
    }
    if (ctl.challenge) {
      ctl.challenge = false;
      // Coach's challenge (5.09): out-of-bounds calls in the last two minutes of the second half or overtime.
      const ok = lastTurnover && lastTurnover.side === mine && lastTurnover.oob && lastTurnover.period >= 2 && lastTurnover.clock <= 120 && challengesLeft > 0 && mine.timeouts > 0;
      if (!ok) say('Nothing to challenge right now. Only out-of-bounds calls against you in the last two minutes can be reviewed.');
      else {
        challengesLeft--;
        if (rng.chance(0.38)) {
          log(mine.t.id, 'timeout', `After review, the call is overturned. ${mine.t.short} ball.`);
          say('Overturned. Your ball.');
          if (off !== mine) { off = mine; def = mine === home ? away : home; }
        } else {
          mine.timeouts--;
          log(mine.t.id, 'timeout', `After review, the call stands. ${mine.t.short} loses a timeout.`);
          say('The call stands, and it cost you a timeout.');
        }
        lastTurnover = null;
      }
    }
    if (ctl.foulNow && scoreOf(mine) > scoreOf(opp)) { ctl.foulNow = false; say('You have the lead, so the staff called off the fouling.'); }
  };
  const sideView = (s: Side): LiveSide => ({
    id: s.t.id, short: s.t.short, score: s.box.score, timeouts: s.timeouts, teamFouls: s.teamFouls, defense: s.defense, offense: s.t.offense, tempo: s.t.tempo,
    on: [...s.on], run: s.run, coach: s.t.coach.name,
    players: s.t.players.map((p, i) => ({ id: p.id, name: p.name, short: p.short, jersey: p.jersey, position: p.position, energy: s.energy[i], fouls: s.fouls[i], out: s.out[i] || s.fouls[i] >= 5, line: s.lines[i], form: p.form })),
    oppThreeA: s.oppThreeA, oppThreeM: s.oppThreeM, oppRimA: s.oppRimA, oppRimM: s.oppRimM,
  });
  const view = (stage: LiveView['stage']): LiveView => ({
    stage, period, clock: Math.max(0, clock), possession: off === home ? 'home' : 'away', home: sideView(home), away: sideView(away), plays, canAdvance: !!opts.advance, neutral, crewChief: `${chief.first} ${chief.last}`,
  });

  for (;;) {
    startPeriod();
    while (clock > 0.3) {
      fastBreakFlag = fastBreak;
      off.box.possessions++;
      if (pbp) { five(off).poss++; five(def).dposs++; }
      const before = off;
      for (const s of [home, away]) s.spark *= 0.97;
      playSegment(SHOT, false);
      drawn = null;
      if (mediaPending) {
        mediaPending = false;
        for (const s of [home, away]) { for (const i of s.on) s.energy[i] = Math.min(100, s.energy[i] + 7); s.run = Math.floor(s.run / 2); }
        log(null, 'media-timeout', 'Media timeout.');
        subs(home);
        subs(away);
      } else if (before !== off) {
        timeoutCheck(off);
      }
      if (before !== off && period >= 2 && clock <= 20) lateTimeout(off);
      if (liveMode) {
        yield view('live');
        applyControl();
      }
    }
    log(null, 'period-end', period === 1 ? `Halftime: ${home.t.short} ${home.box.score}, ${away.t.short} ${away.box.score}.` : `End of ${period === 2 ? 'regulation' : `overtime ${period - 2}`}.`);
    if (period >= 2 && home.box.score !== away.box.score) break;
    if (period === 1) {
      if (liveMode) yield view('halftime');
      if (ctl && mine) {
        // Halftime talk (5.13): a motivator gets more out of it; the wrong tone can backfire.
        const talk = ctl.halftimeTalk ?? 'calm';
        const trailing = scoreOf(mine) < scoreOf(mine === home ? away : home);
        const skill = (mine.t.coach.motivation - 10) * 0.0015;
        const fitTone = talk === 'fire' ? (trailing ? 0.01 : 0.002) : talk === 'challenge' ? (trailing ? 0.008 : -0.002) : talk === 'praise' ? (trailing ? -0.004 : 0.006) : 0.003;
        mine.spark = clamp(fitTone + skill + rng.normal(0, 0.004), -0.01, 0.025);
        say(mine.spark > 0.008 ? 'The locker room comes out with a jolt.' : mine.spark < 0 ? 'That talk fell flat.' : 'The team settles in for the second half.');
        ctl.halftimeTalk = undefined;
        applyControl();
      }
      halftimeAdjust(home);
      halftimeAdjust(away);
      for (const s of [home, away]) {
        s.teamFouls = 0;
        s.timeouts = Math.min(s.timeouts, 3);
        for (let i = 0; i < s.energy.length; i++) s.energy[i] = Math.min(100, s.energy[i] + 25);
        s.on = [...s.starters].filter((i) => !s.out[i] && s.fouls[i] < 5);
        s.run = 0;
        if (s.on.length < 5) subsFill(s);
        subs(s);
      }
      off = secondHalfFirst;
      def = off === home ? away : home;
      clock = HALF;
    } else {
      // Overtime: team fouls carry over from the second half; one extra timeout each.
      for (const s of [home, away]) { s.timeouts++; s.run = 0; for (let i = 0; i < s.energy.length; i++) s.energy[i] = Math.min(100, s.energy[i] + 10); }
      off = rng.chance(0.5) ? home : away;
      def = off === home ? away : home;
      clock = OT;
    }
    period++;
    nextMedia = 0;
  }

  const overtimes = Math.max(0, period - 2);
  const winner = home.box.score > away.box.score ? home : away;
  log(null, 'game-end', `Final${overtimes ? `/${overtimes > 1 ? overtimes : ''}OT` : ''}: ${winner.t.short} wins ${winner.box.score}-${(winner === home ? away : home).box.score}.`);
  home.box.timeoutsLeft = home.timeouts;
  away.box.timeoutsLeft = away.timeouts;
  if (pbp) for (const s of [home, away]) s.box.lineups = [...s.fives.values()].map((l) => ({ ...l, sec: Math.round(l.sec) })).sort((a, b) => b.sec - a.sec);
  if (liveMode) yield view('final');
  return {
    homeId: home.t.id,
    awayId: away.t.id,
    neutral,
    home: home.box,
    away: away.box,
    overtimes,
    winnerId: winner.t.id,
    plays,
    injuries,
    crewChief: `${chief.first} ${chief.last}`,
    ...(techs ? { techs } : {}),
    ...(ctl?.ejected ? { ejected: true } : {}),
  };

  function subsFill(s: Side) {
    const order = s.t.players.map((_, i) => i).filter((i) => !s.out[i] && s.fouls[i] < 5).sort((a, b) => s.t.players[b].value - s.t.players[a].value);
    for (let i = 0; order.length < 5 && i < s.t.players.length; i++) if (!order.includes(i)) order.push(i);
    s.on = order.slice(0, 5);
  }
}

function makeSide(t: SimTeam, rng: Rng): Side {
  // Game-day form from consistency (streaky players swing more).
  for (const p of t.players) {
    const sd = 0.012 + (100 - clamp(p.iq, 1, 99)) * 0.0002 + (p.traits.has('streaky') ? 0.02 : 0);
    p.form = rng.normal(0, sd);
  }
  const depthIdx = (t.depth ?? []).map((id) => t.players.findIndex((p) => p.id === id)).filter((i) => i >= 0);
  const starters = depthIdx.length >= 5 ? depthIdx.slice(0, 5) : chooseStarters(t.players);
  const depthRank = t.players.map((_, i) => depthIdx.indexOf(i));
  const optionMult = [1.25, 1.12, 1.05];
  const baseUsage = t.players.map((p) => {
    const k = (t.options ?? []).indexOf(p.id);
    return (k >= 0 ? optionMult[k] : 1) * (t.focus === p.id ? 1.6 : 1);
  });
  const lines: PlayerLine[] = t.players.map((p, i) => ({
    playerId: p.id, name: p.name, jersey: p.jersey, position: p.position, starter: starters.includes(i),
    seconds: 0, pts: 0, fgm: 0, fga: 0, tpm: 0, tpa: 0, ftm: 0, fta: 0, oreb: 0, dreb: 0, ast: 0, stl: 0, blk: 0, tov: 0, pf: 0, plusMinus: 0,
    fouledOut: false, injured: false,
  }));
  return {
    t,
    box: { teamId: t.id, score: 0, periods: [0, 0], players: lines, possessions: 0, timeoutsLeft: 4, bigLead: 0 },
    lines,
    on: [...starters],
    energy: t.players.map(() => 100),
    fouls: t.players.map(() => 0),
    out: t.players.map(() => false),
    starters: new Set(starters),
    teamFouls: 0,
    timeouts: 4,
    run: 0,
    defense: t.defense,
    usageMult: [...baseUsage],
    baseUsage,
    denied: new Set(),
    sagOff: -1,
    matchups: new Map(),
    lastShot: t.lastShot ? t.players.findIndex((p) => p.id === t.lastShot) : -1,
    depthRank,
    rotation: depthIdx.length >= 5 ? (t.rotation ?? 9) : 99,
    spark: 0,
    shotAdj: 0,
    foulMult: 1,
    drainMult: 1,
    oppThreeA: 0,
    oppThreeM: 0,
    oppRimA: 0,
    oppRimM: 0,
    fives: new Map(),
  };
}

/** Best five with a sane shape: at least two guards, no more than three bigs (4.16). */
export function chooseStarters(players: SimPlayer[]): number[] {
  const order = players.map((_, i) => i).sort((a, b) => players[b].value - players[a].value);
  const pick: number[] = [];
  const guards = () => pick.filter((i) => players[i].guard).length;
  const bigs = () => pick.filter((i) => players[i].big).length;
  for (const i of order) {
    if (pick.length >= 5) break;
    const p = players[i];
    const slotsLeft = 5 - pick.length;
    if (p.big && bigs() >= 3) continue;
    if (!p.guard && guards() < 2 && slotsLeft <= 2 - guards()) continue;
    pick.push(i);
  }
  for (const i of order) if (pick.length < 5 && !pick.includes(i)) pick.push(i);
  return pick;
}

/** Shot selection (4.05, 4.06): the player's strengths, scheme, and what the defense allows. */
function pickShot(p: SimPlayer, off: Side, def: Side, rng: Rng, secondChance: boolean, call: string, open: boolean, guard: string): ShotType {
  if (secondChance && rng.chance(0.45)) return p.big ? 'rim' : rng.chance(0.6) ? 'rim' : 'three';
  const avg = (p.rimO + p.threeO + p.midO) / 3;
  let wRim = 0.36 * (p.rimO / avg) ** 3;
  let wPost = p.big ? 0.1 * (p.postO / avg) ** 3 : 0.015;
  let wMid = 0.16 * (p.midO / avg) ** 3;
  let wThree = 0.265 * (p.threeO / avg) ** 4;
  if (p.traits.has('slasher')) wRim *= 1.3;
  if (p.traits.has('post-scorer')) wPost *= 1.6;
  if (p.traits.has('stretch-big')) wThree *= 1.5;
  const o = offenseById(off.t.offense);
  wRim *= o.wRim; wPost *= o.wPost; wMid *= o.wMid; wThree *= o.wThree;
  const d = defenseById(def.defense);
  wRim *= d.wRim; wPost *= d.wPost; wMid *= d.wMid; wThree *= d.wThree;
  // Play calls (5.05).
  if (call === 'rim') wRim *= 2;
  if (call === 'post') wPost *= p.big ? 3 : 1.5;
  if (call === 'three') wThree *= 2.2;
  if (call === 'pnr') { wRim *= 1.35; wMid *= 1.4; }
  if (open) { wThree *= 1.6; wMid *= 1.3; }
  if (guard === 'arc') { wThree *= 0.62; wRim *= 1.2; }
  if (guard === 'paint') { wThree *= 1.35; wRim *= 0.75; wPost *= 0.7; }
  const total = wRim + wPost + wMid + wThree;
  let r = rng.next() * total;
  if ((r -= wRim) < 0) return 'rim';
  if ((r -= wPost) < 0) return 'post';
  if ((r -= wMid) < 0) return 'mid';
  return 'three';
}

function shotText(type: ShotType, made: boolean, rng: Rng): string {
  const pick = (a: string[]) => a[Math.floor(rng.next() * a.length)];
  if (made) {
    if (type === 'rim') return pick(['scores at the rim', 'finishes a layup', 'throws down a dunk', 'banks in a layup', 'scores on a floater']);
    if (type === 'post') return pick(['scores on a post move', 'hits a turnaround hook', 'drops in a jump hook']);
    if (type === 'mid') return pick(['hits a pull-up jumper', 'knocks down a midrange jumper', 'drains an elbow jumper']);
    return pick(['buries a three', 'hits a three from the wing', 'drains a corner three', 'knocks down a deep three']);
  }
  // Misses name the same spots as makes, or the shot charts would show floaters and elbow jumpers that never miss.
  if (type === 'rim') return pick(['misses a layup', 'can\'t finish at the rim', 'misses a contested layup', 'misses at the rim', 'misses a floater', 'leaves a floater short']);
  if (type === 'post') return pick(['misses a hook shot', 'misses in the post']);
  if (type === 'mid') return pick(['misses a jumper', 'misses a pull-up', 'misses an elbow jumper']);
  return pick(['misses a three', 'misses a three from the wing', 'misses a corner three', 'misses a deep three']);
}

/** Gameplan pieces that point at the other team: deny, sag off, matchups (6.09, 6.10). */
function linkSides(s: Side, opp: Side) {
  const idx = (id?: string) => (id ? opp.t.players.findIndex((p) => p.id === id) : -1);
  const d = idx(s.t.deny);
  if (d >= 0) s.denied.add(d);
  s.sagOff = idx(s.t.leaveOpen);
  for (const [oppId, mineId] of Object.entries(s.t.matchups ?? {})) {
    const o = idx(oppId);
    const m = s.t.players.findIndex((p) => p.id === mineId);
    if (o >= 0 && m >= 0) s.matchups.set(o, m);
  }
  if (defenseById(s.defense).chaser) chaseScorers(s, opp);
}

/** Box-and-one and triangle-and-two chase the opponent's top one or two scorers. */
function chaseScorers(s: Side, opp: Side) {
  const n = s.defense === 'triangle-and-two' ? 2 : 1;
  const order = opp.t.players.map((_, i) => i).sort((a, b) => opp.t.players[b].usage - opp.t.players[a].usage);
  for (const i of order.slice(0, n)) s.denied.add(i);
}
