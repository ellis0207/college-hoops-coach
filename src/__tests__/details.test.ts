import { beforeAll, describe, expect, it } from 'vitest';
import type { World } from '../core/types';
import { generateWorld } from '../gen/world';
import { newControl, runGame, simulatePrepared } from '../sim/engine';
import { prepareTeam, sittingOut } from '../sim/prep';
import { shotSpot, shotsOf, ZONE_NORM, ZONES } from '../sim/shots';
import type { GameControl, GameResult } from '../sim/types';
import { addDays, dayKey, hourIndex, parseKey } from '../season/calendar';
import { advance, ensureSeason, prepareGame } from '../season/season';
import { gameRates, onOff, playerRates, seasonLineups, seasonZones, teamRates } from '../season/analytics';
import { timeZone, tripFor, tripToll, tripWords } from '../season/travel';
import { ensureProgram } from '../roster/program';
import { ensureStrategy, practiceDay } from '../coach/strategy';
import { endorsementsAt, makeContract, offerWorth, termsAppeal, type ContractTerms } from '../roster/market';
import { settleBonuses } from '../roster/bonuses';
import { clearanceDay, clearances, fileWaiver, needsVisa, pushVisa, waiverWords } from '../roster/clearance';
import { enterPortal, entryOdds } from '../roster/portal';
import { openMarket } from '../roster/recruiting';
import { Rng } from '../core/rng';

const ME = 'kansas';
let w: World;
beforeAll(() => {
  w = generateWorld({ seed: 'details' });
  ensureSeason(w);
  w.seasonState!.followTeamId = ME;
  ensureProgram(w, ME);
  ensureStrategy(w, ME);
}, 60_000);

/** Play the same pairing many times with one side coached a certain way. */
function play(set: (c: GameControl) => void, n = 90, opts = {}): GameResult[] {
  return Array.from({ length: n }, (_, i) => {
    const c = newControl('home');
    set(c);
    const it = runGame(prepareTeam(w, ME), prepareTeam(w, 'duke'), { seed: `d${i}`, neutral: true, ...opts }, c);
    for (;;) { const x = it.next(); if (x.done) return x.value; }
  });
}
const sum = (gs: GameResult[], side: 'home' | 'away', k: 'oreb' | 'pf' | 'tpa' | 'fta') => gs.reduce((a, g) => a + g[side].players.reduce((b, l) => b + l[k], 0), 0);

describe('shot charts and lineups', () => {
  it('charts every counted shot exactly once, always in the same spot', () => {
    for (let i = 0; i < 12; i++) {
      const g = simulatePrepared(prepareTeam(w, ME), prepareTeam(w, 'duke'), { seed: `s${i}`, playByPlay: true });
      const shots = shotsOf(g.plays, g.homeId, g.awayId);
      for (const b of [g.home, g.away]) {
        const mine = shots.filter((s) => s.teamId === b.teamId);
        expect(mine.length).toBe(b.players.reduce((a, l) => a + l.fga, 0));
        expect(mine.filter((s) => s.made).length).toBe(b.players.reduce((a, l) => a + l.fgm, 0));
        expect(mine.filter((s) => s.zone >= 5).length).toBe(b.players.reduce((a, l) => a + l.tpa, 0));
        // Lineups account for every second and every point.
        const secs = b.lineups!.reduce((a, l) => a + l.sec, 0);
        expect(Math.abs(secs - (2400 + 300 * g.overtimes))).toBeLessThan(60);
        expect(b.lineups!.reduce((a, l) => a + l.pf, 0)).toBe(b.score);
        expect(b.lineups!.every((l) => new Set(l.ids).size === 5)).toBe(true);
      }
      const e = g.plays.find((p) => p.shot === 'three')!;
      expect(shotSpot(e)).toEqual(shotSpot(e));
      const r = gameRates(g.home, g.away);
      expect(r.off).toBeGreaterThan(60);
      expect(r.off - r.def).toBeCloseTo(r.net, 5);
    }
  });
  it('keeps no lineups when nobody asked for play-by-play', () => {
    expect(simulatePrepared(prepareTeam(w, ME), prepareTeam(w, 'duke'), { seed: 'q' }).home.lineups).toBeUndefined();
  });
});

describe('bench calls', () => {
  const plain = () => play(() => {});
  it('rebounding, fouling and what to guard all move the numbers the way a coach expects', () => {
    const base = plain();
    expect(sum(play((c) => { c.glass = 'crash'; }), 'home', 'oreb')).toBeGreaterThan(sum(base, 'home', 'oreb') * 1.05);
    expect(sum(play((c) => { c.glass = 'back'; }), 'home', 'oreb')).toBeLessThan(sum(base, 'home', 'oreb') * 0.93);
    expect(sum(play((c) => { c.glass = 'defensive'; }), 'away', 'oreb')).toBeLessThan(sum(base, 'away', 'oreb') * 0.95);
    expect(sum(play((c) => { c.contact = 'careful'; }), 'home', 'pf')).toBeLessThan(sum(base, 'home', 'pf') * 0.9);
    expect(sum(play((c) => { c.contact = 'physical'; }), 'home', 'pf')).toBeGreaterThan(sum(base, 'home', 'pf') * 1.05);
    expect(sum(play((c) => { c.guard = 'arc'; }), 'away', 'tpa')).toBeLessThan(sum(base, 'away', 'tpa') * 0.85);
    expect(sum(play((c) => { c.guard = 'paint'; }), 'away', 'tpa')).toBeGreaterThan(sum(base, 'away', 'tpa') * 1.1);
  }, 60_000);
  it('none of the calls is simply better than playing it straight', () => {
    const margin = (gs: GameResult[]) => gs.reduce((a, g) => a + g.home.score - g.away.score, 0) / gs.length;
    const base = margin(play(() => {}, 250));
    for (const f of [(c: GameControl) => { c.glass = 'crash'; }, (c: GameControl) => { c.glass = 'defensive'; }, (c: GameControl) => { c.contact = 'careful'; }, (c: GameControl) => { c.contact = 'physical'; }, (c: GameControl) => { c.guard = 'arc'; }, (c: GameControl) => { c.guard = 'paint'; }]) {
      expect(Math.abs(margin(play(f, 250)) - base), String(f)).toBeLessThan(4.5);
    }
  }, 120_000);
  it('only moves the ball up after a timeout when the rulebook allows it', () => {
    const late = (opts: object) => play((c) => { c.autoTimeouts = true; }, 150, opts).flatMap((g) => g.plays).filter((p) => p.kind === 'timeout' && /draw up a play/.test(p.text));
    const now = late({});
    expect(now.length).toBeGreaterThan(0);
    expect(now.some((p) => /move the ball up/.test(p.text))).toBe(false);
    expect(late({ advance: true }).every((p) => /move the ball up/.test(p.text))).toBe(true);
  }, 60_000);
  it('fouls up three before the shot when told to', () => {
    const up3 = (gs: GameResult[]) => gs.flatMap((g) => g.plays.filter((p) => p.kind === 'foul' && p.period >= 2 && p.clock <= 14 && p.teamId === g.homeId && p.home - p.away === 3 && /Intentional/.test(p.text))).length;
    expect(up3(play((c) => { c.autoLate = false; }, 250))).toBe(0);
    expect(up3(play((c) => { c.autoLate = false; c.foulUp3 = true; }, 250))).toBeGreaterThan(0);
  }, 60_000);
});

describe('the road', () => {
  it('knows the time zones', () => {
    expect(timeZone(w.schools.ucla)).toBe(-8);
    expect(timeZone(w.schools.duke)).toBe(-5);
    expect(timeZone(w.schools.kansas)).toBe(-6);
    expect(timeZone(w.schools.utep)).toBe(-7);
    expect(timeZone(w.schools.hawaii)).toBe(-10);
  });
  it('charges for zones and for one road game after another, and less with a better travel budget', () => {
    const st = w.seasonState!;
    const g = { ...st.games.find((x) => x.homeId && x.awayId)!, id: 999_001, homeId: 'duke', awayId: 'ucla', neutral: false, day: '2027-02-10' };
    const quiet = { ...w, seasonState: { ...st, games: [g] } } as World;
    const t = tripFor(quiet, 'ucla', g);
    expect(t).toMatchObject({ zones: 3, legs: 0, backToBack: false });
    const tired = { ...w, seasonState: { ...st, games: [g, { ...g, id: 999_002, homeId: 'north-carolina', day: '2027-02-07' }, { ...g, id: 999_003, homeId: 'wake-forest', day: '2027-02-09' }] } } as World;
    expect(tripFor(tired, 'ucla', g)).toMatchObject({ legs: 2, backToBack: true });
    expect(tripFor(tired, 'duke', g).legs).toBe(0);
    expect(tripToll(tired, 'ucla', g).drain).toBeGreaterThan(tripToll(quiet, 'ucla', g).drain);
    expect(tripToll(quiet, 'duke', g)).toEqual({ shot: 0, drain: 0 });
    expect(tripWords(tired, 'ucla', g)).toMatch(/three time zones.*two games already.*yesterday/);
    const before = tripToll(tired, 'ucla', g).drain;
    const dept = w.teams.ucla.dept;
    w.teams.ucla.dept = { ...(dept ?? ({} as NonNullable<typeof dept>)), spend: { ...(dept?.spend ?? {}), travel: 2 } } as typeof dept;
    expect(tripToll(tired, 'ucla', g).drain).toBeLessThan(before);
    w.teams.ucla.dept = dept;
    expect(prepareGame(w, st.games.find((x) => x.homeId && x.awayId)!).home.trip).toBeDefined();
  });
});

describe('contracts', () => {
  const terms: ContractTerms = { amount: 200_000, years: 1, buyout: 0, clawback: false, source: 'share' };
  const homegrown = () => w.teams[ME].playerIds.map((id) => w.players[id]).find((p) => p.hometown.country === 'USA' && p.classYear !== 'GR')!;
  it('bonuses sweeten a deal and a portal penalty sours it', () => {
    const p = homegrown();
    const t = w.teams[ME];
    const at = (x: Partial<ContractTerms>) => termsAppeal(w, p, t, { ...terms, ...x });
    expect(at({ bonuses: [{ kind: 'starts', amount: 50_000 }] })).toBeGreaterThan(at({}));
    expect(at({ exit: 100_000 })).toBeLessThan(at({}));
    expect(offerWorth(p, t, 200_000, { ...terms, bonuses: [{ kind: 'points', amount: 50_000 }] })).toBeGreaterThan(200_000);
    expect(offerWorth(p, t, 200_000, undefined)).toBe(200_000);
    const abroad = { ...p, hometown: { ...p.hometown, country: 'France' } };
    const c = (q: typeof p) => makeContract(w, q, t, { ...terms, exit: 20_000, bonuses: [{ kind: 'grades', amount: 10_000 }] }, '2026-08-01', new Rng('c'), addDays);
    expect(c(p).bonuses).toHaveLength(1);
    expect(c(abroad).bonuses).toBeUndefined();
    expect(c(abroad).exit).toBe(20_000);
  });
  it('pays what was earned once, out of the budget', () => {
    const p = homegrown();
    p.gpa = 3.4;
    p.contract = { teamId: ME, amount: 200_000, years: 1, buyout: 0, source: 'share', bonuses: [{ kind: 'grades', amount: 10_000 }, { kind: 'starts', amount: 40_000 }] };
    settleBonuses(w, w.teams[ME]);
    expect(p.contract.paid).toBe(10_000);
    settleBonuses(w, w.teams[ME]);
    expect(p.contract.paid).toBe(10_000);
  });
  it('a portal penalty keeps some players home, and some money when they go', () => {
    const p = homegrown();
    p.contract = { teamId: ME, amount: 200_000, years: 1, buyout: 0, source: 'share' };
    p.motivations.money = 9;
    const loose = entryOdds(w, p, w.teams[ME]);
    p.contract.exit = 100_000;
    expect(entryOdds(w, p, w.teams[ME])).toBeLessThan(loose);
    const before = w.teams[ME].program!.money.collective;
    enterPortal(openMarket(w, dayKey(w.date), 'test'), p);
    expect(w.teams[ME].program!.money.collective).toBe(before + 100_000);
    delete p.recruit;
  });
  it('a bigger fan base means more endorsement money', () => {
    const p = homegrown();
    const [big, small] = ['kentucky', 'duke'].map((id) => ({ ...w.teams[id] }));
    void small;
    const s = w.schools.kentucky;
    const fans = s.fanBase;
    const hi = endorsementsAt(w, p, big);
    s.fanBase = 1;
    expect(endorsementsAt(w, p, big)).toBeLessThan(hi);
    s.fanBase = fans;
  });
});

describe('visas and waivers', () => {
  const y = () => w.season;
  it('holds up some players from abroad, but never Canadians or Americans', () => {
    const t = w.teams[ME];
    const p = w.players[t.playerIds[1]];
    const home = p.hometown;
    const id = p.id;
    let late = 0;
    for (let i = 0; i < 60; i++) {
      p.id = `x${i}`; delete p.visa;
      p.hometown = { city: 'Madrid', state: '', country: 'Spain' };
      clearances(w, [], [p]);
      if (p.visa) { late++; expect(sittingOut(p, `${y()}-07-05`)).toBe(true); }
      delete p.visa;
      p.hometown = { city: 'Toronto', state: 'ON', country: 'Canada' };
      expect(needsVisa(p)).toBe(false);
      clearances(w, [], [p]);
      expect(p.visa).toBeUndefined();
    }
    expect(late).toBeGreaterThan(8);
    expect(late).toBeLessThan(40);
    p.id = id; p.hometown = home;
    p.visa = { until: addDays(dayKey(w.date), 60) };
    const was = p.visa.until;
    w.teams[ME].program!.hours = { ...w.teams[ME].program!.hours };
    expect(pushVisa(w, ME, id).ok).toBe(true);
    expect(p.visa.until <= was).toBe(true);
    expect(pushVisa(w, ME, id).ok).toBe(false);
    clearanceDay(w, addDays(dayKey(w.date), 61));
    expect(p.visa).toBeUndefined();
  });
  it('a waiver is filed once and always gets a ruling', () => {
    const p = w.players[w.teams[ME].playerIds[2]];
    p.ineligibleUntil = addDays(dayKey(w.date), 160);
    p.waiver = { why: 'major', status: 'open' };
    expect(waiverWords(p)).not.toMatch(/\d/);
    expect(fileWaiver(w, ME, p.id).ok).toBe(true);
    expect(fileWaiver(w, ME, p.id).ok).toBe(false);
    clearanceDay(w, addDays(dayKey(w.date), 1));
    expect(p.waiver.status).toBe('filed');
    clearanceDay(w, addDays(dayKey(w.date), 70));
    expect(!p.waiver || p.waiver.status === 'denied').toBe(true);
    if (!p.waiver) expect(p.ineligibleUntil).toBeUndefined();
    clearanceDay(w, addDays(dayKey(w.date), 161));
    expect(p.waiver).toBeUndefined();
    expect(p.ineligibleUntil).toBeUndefined();
  });
});

describe('practice', () => {
  it('long hard weeks wear on the mood, light ones lift it, and a normal day is even', () => {
    const t = w.teams[ME];
    const st = t.strategy!;
    const ps = t.playerIds.map((id) => w.players[id]);
    const keep = st.practice;
    const after = (intensity: 1 | 2 | 3, blocks: typeof keep.blocks) => {
      ps.forEach((p) => { p.morale = 60; delete p.injury; });
      st.practice = { ...keep, delegate: false, intensity, blocks } as typeof keep;
      for (let d = 0; d < 6; d++) practiceDay(w, w.seasonState!, ME, addDays('2026-11-24', d), false);
      return ps.reduce((a, p) => a + p.morale!, 0) / ps.length;
    };
    const hard = after(3, [{ kind: 'conditioning', minutes: 90 }, { kind: 'install', minutes: 90 }]);
    const even = after(2, [{ kind: 'install', minutes: 45 }, { kind: 'skills', minutes: 40 }, { kind: 'scrimmage', minutes: 20 }, { kind: 'rest', minutes: 15 }]);
    const light = after(1, [{ kind: 'shooting', minutes: 30 }, { kind: 'scrimmage', minutes: 20 }, { kind: 'rest', minutes: 30 }]);
    st.practice = keep;
    expect(hard).toBeLessThan(59);
    expect(Math.abs(even - 60)).toBeLessThan(0.5);
    expect(light).toBeGreaterThan(60.5);
  });
});

describe('a month of games', () => {
  it('fills in team rates for everyone and lineups and shots for your team', () => {
    advance(w, hourIndex({ ...parseKey('2026-11-25'), hour: 9 }));
    const st = w.seasonState!;
    const r = teamRates(st, ME)!;
    expect(r.g).toBeGreaterThan(0);
    expect(r.efg).toBeGreaterThan(0.2);
    expect(teamRates(st, 'duke')).toBeTruthy();
    const five = seasonLineups(st, ME);
    expect(five.length).toBeGreaterThan(2);
    const zones = seasonZones(st, ME, 'team');
    const fga = w.teams[ME].playerIds.reduce((a, id) => a + (st.playerStats[id]?.[5] ?? 0), 0);
    expect(zones.reduce((a, x, i) => a + (i % 2 ? x : 0), 0)).toBe(fga);
    const star = five[0].ids[0];
    const p = playerRates(st, ME, star)!;
    expect(p.usage).toBeGreaterThan(0);
    expect(p.usage).toBeLessThan(0.6);
    expect(onOff(five, star).onSec).toBeGreaterThan(600);
  }, 120_000);
});

describe('shot chart spots', () => {
  it('do not give away whether the shot went in', () => {
    const w = generateWorld({ seed: 'spots' });
    const made = ZONES.map(() => 0);
    const all = ZONES.map(() => 0);
    const ids = Object.values(w.teams).filter((t) => t.level === 'D1').map((t) => t.id).slice(0, 80);
    for (let i = 0; i + 1 < ids.length; i += 2) for (let k = 0; k < 5; k++) {
      const g = simulatePrepared(prepareTeam(w, ids[i]), prepareTeam(w, ids[i + 1]), { seed: `sp${i}:${k}`, playByPlay: true });
      for (const s of shotsOf(g.plays!, ids[i], ids[i + 1])) { all[s.zone]++; if (s.made) made[s.zone]++; }
    }
    ZONES.forEach((z, i) => expect(Math.abs(made[i] / all[i] - ZONE_NORM[i]), `${z} ${made[i]}/${all[i]}`).toBeLessThan(0.05));
  }, 60000);
});
