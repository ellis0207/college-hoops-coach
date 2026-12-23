import { beforeAll, describe, expect, it, vi } from 'vitest';
import { generateWorld } from '../gen/world';
import { advance, ensureSeason } from '../season/season';
import { dayKey, hourIndex, parseKey } from '../season/calendar';
import { recordOf } from '../season/standings';
import { PRESETS, SLIDERS, opt, presetOf, setSlider, simOptionsFor, withPreset } from '../core/options';
import { CHALLENGES, FEATS, checkFeats, openChallenge, startChallenge } from '../career/feats';
import { startCareer } from '../career/create';
import { fireUser } from '../career/jobs';
import { randomFace } from '../gen/face';
import { Rng } from '../core/rng';
import { simulatePrepared as runToEnd } from '../sim/engine';
import { prepareTeam } from '../sim/prep';
import { EXPORTS, csvCell, toCsv } from '../save/csv';
import { LESSONS, baseOf, stageLesson } from '../tutorial/lessons';
import { marketValue, shareBudget, totalBudget } from '../roster/market';
import type { World } from '../core/types';

vi.setConfig({ testTimeout: 60_000 });
let fresh: World;
const copy = () => structuredClone(fresh);
const at = (day: string, hour = 10) => hourIndex({ ...parseKey(day), hour });
const me = (w: World, teamId: string) => startCareer(w, {
  first: 'Pat', last: 'Tester', age: 42, face: randomFace(new Rng('f'), { age: 42 }), hometown: { city: 'Lima', state: 'OH' }, almaMaterId: Object.keys(w.teams).find((x) => x !== teamId)!,
  background: 'career-assistant', traits: ['teacher', 'calm'], philosophy: { recruiting: 'balanced', culture: 'balanced', emphasis: 'balanced' }, style: { tempo: 10, offense: 'motion', defense: 'pack-line' },
}, teamId);
const d1 = (w: World) => Object.values(w.teams).filter((t) => t.level === 'D1');

beforeAll(() => { fresh = generateWorld({ seed: 'polish' }); ensureSeason(fresh); }, 60_000);

describe('difficulty and realism (4.22, 14.01, 14.02)', () => {
  it('stores nothing for a realistic world and finds its preset again', () => {
    expect(simOptionsFor(fresh).tune).toBeUndefined();
    for (const p of PRESETS) expect(presetOf(withPreset(p.id))).toBe(p.id);
    const w = { options: undefined } as unknown as World;
    for (const d of SLIDERS) { setSlider(w, d.id, 0); expect(opt(w, d.id)).toBe(d.steps[0].value); setSlider(w, d.id, d.real); }
    expect(w.options!.sliders).toEqual({});
    expect(presetOf(w.options)).toBe('realistic');
  });

  it('moves the games the way the labels say', () => {
    const teams = d1(fresh).slice(0, 40).map((t) => t.id);
    const run = (over: object) => {
      let fouls = 0, home = 0, hurt = 0;
      for (let i = 0; i < 120; i++) {
        const [h, a] = [teams[i % 40], teams[(i * 7 + 3) % 40]];
        if (h === a) continue;
        const r = runToEnd(prepareTeam(fresh, h), prepareTeam(fresh, a), { seed: `t${i}`, tune: { injuries: 1, upsets: 1, fouls: 1, homeCourt: 1, fatigue: 1, ...over } });
        fouls += [...r.home.players, ...r.away.players].reduce((x, p) => x + p.pf, 0); home += r.home.score - r.away.score; hurt += r.injuries.length;
      }
      return { fouls, home, hurt };
    };
    const base = run({});
    expect(run({ fouls: 1.3 }).fouls).toBeGreaterThan(base.fouls * 1.1);
    expect(run({ homeCourt: 0 }).home).toBeLessThan(run({ homeCourt: 1.8 }).home);
    expect(run({ injuries: 0 }).hurt).toBe(0);
  });

  it('plays on with the NIL era switched off', () => {
    const w = generateWorld({ seed: 'amateur', options: { sliders: { nilEra: 0 } } });
    ensureSeason(w);
    const t = d1(w)[0];
    me(w, t.id);
    expect(totalBudget(w, t)).toBe(0);
    expect(marketValue(w, w.players[t.playerIds[0]])).toBe(0);
    advance(w, at(`${w.season}-08-20`));
    const bad = JSON.stringify(w.teams[t.id], (_, v) => (typeof v === 'number' && !Number.isFinite(v) ? 'BAD' : v));
    expect(bad).not.toContain('BAD');
    expect(shareBudget(w, t)).toBe(0);
  });
});

describe('achievements and challenges (14.06, 14.07)', () => {
  it('gives an achievement once, with a note in the inbox', () => {
    const w = copy();
    const t = d1(w)[10];
    me(w, t.id);
    checkFeats(w);
    expect(w.feats!.earned).toEqual({});
    w.coaches[w.userCoachId!].careerWins = 100;
    checkFeats(w); checkFeats(w);
    expect(Object.keys(w.feats!.earned).sort()).toEqual(['win-1', 'win-100']);
    expect(w.seasonState!.inbox.filter((m) => m.title.startsWith('Achievement')).length).toBe(2);
    expect(new Set(FEATS.map((f) => f.id)).size).toBe(FEATS.length);
  });

  it('picks a school for every challenge and starts it clean', () => {
    for (const c of CHALLENGES) {
      const w = copy();
      openChallenge(w, c.id);
      const id = w.feats!.challenge!.teamId;
      expect(w.teams[id]).toBeTruthy();
      me(w, id);
      startChallenge(w);
      checkFeats(w);
      expect(w.feats!.challenge!.status, c.id).toBe('open');
      if (c.id === 'sanctions') { expect(w.life!.bans[id].length).toBe(1); expect(w.teams[id].scholarshipLimit).toBe(12); }
    }
  });

  it('ends a challenge when it is won, or when the job is gone', () => {
    const w = copy();
    openChallenge(w, 'rebuild');
    const id = w.feats!.challenge!.teamId;
    const u = me(w, id);
    startChallenge(w);
    const lost = structuredClone(w);
    u.seasons.push({ season: w.season, teamId: id, w: 24, l: 9, cw: 14, cl: 4, place: 1, post: '', run: 1, ncaa: true, title: false, confTitle: true, confTourney: false, goal: '', met: 'beat', salary: 1, topRecruits: 0, drafted: 0 });
    checkFeats(w);
    expect(w.feats!.challenge!.status).toBe('won');
    expect(w.feats!.earned.conf).toBeTruthy();
    fireUser(lost, 'season');
    checkFeats(lost);
    expect(lost.feats!.challenge!.status).toBe('lost');
  });
});

describe('tutorial (14.03)', () => {
  it('has a job to offer for every lesson', () => {
    for (const l of LESSONS) { expect(l.pick(fresh).length, l.id).toBeGreaterThan(0); expect(l.steps.length).toBeGreaterThan(3); }
  });

  it.each(['office', 'media'])('stages the %s lesson on its day', (id) => {
    const w = stageLesson(copy(), id);
    expect(w.tutorial).toBe(id);
    expect(dayKey(w.date)).toBe(id === 'office' ? '2026-08-01' : '2026-10-14');
    expect(baseOf(w).board).toBeGreaterThanOrEqual(0);
    if (id === 'media') expect(w.press!.pressers.length).toBeGreaterThan(0);
    checkFeats(w);
    expect(w.feats?.earned ?? {}).toEqual({});
  });
});

describe('spreadsheets (14.08)', () => {
  it('quotes what needs it and blocks formulas', () => {
    expect(csvCell('a,b')).toBe('"a,b"');
    expect(csvCell('say "hi"')).toBe('"say ""hi"""');
    expect(csvCell('=1+1')).toBe("'=1+1");
    expect(csvCell(-4)).toBe('-4');
    expect(toCsv(['A', 'B'], [[1, null]])).toBe('A,B\r\n1,\r\n');
  });

  it('exports every sheet without hidden values', () => {
    const w = copy();
    me(w, d1(w)[3].id);
    advance(w, at('2026-11-06'));
    for (const x of EXPORTS) {
      const text = x.build(w);
      const head = text.split('\r\n')[0];
      expect(head).not.toMatch(/rating|potential|prestige|mood|security|skill/i);
      expect(text).not.toMatch(/undefined|NaN/);
    }
    const teams = EXPORTS.find((x) => x.id === 'teams')!.build(w).trim().split('\r\n');
    expect(teams.length).toBe(Object.keys(w.teams).length + 1);
    expect(EXPORTS.find((x) => x.id === 'players')!.build(w).split('\r\n').length).toBeGreaterThan(1000);
    expect(recordOf(w.seasonState!, d1(w)[3].id).w).toBeGreaterThanOrEqual(0);
  });
});
