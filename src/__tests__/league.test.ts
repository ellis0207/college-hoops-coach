import { beforeAll, describe, expect, it } from 'vitest';
import type { World } from '../core/types';
import { Rng } from '../core/rng';
import { randomFace } from '../gen/face';
import { generateWorld } from '../gen/world';
import { ensureSeason } from '../season/season';
import { buildSchedule } from '../season/schedule';
import { startCareer } from '../career/create';
import { answerScene, buildScene } from '../career/scenes';
import { ensureDept, setCompliance } from '../career/dept';
import { complianceWords, openCase, rule, startCase } from '../league/ncaa';
import { announceClimb, applyPrograms, closedNote, findClimber, members, planned } from '../league/programs';
import { applyRealignment, comingAndGoing, realignDay, startWave } from '../league/realign';
import { RULE_IDEAS, propose, rulesDay, rulesNewYear } from '../league/rulebook';
import { LEVEL_LIMITS, addBan, applyLimits, banText, canPlayOn, ensureLife, showCaused, stateEdge } from '../league/state';

let base: World;
const setDay = (w: World, d: string) => { const [year, month, day] = d.split('-').map(Number); w.date = { year, month, day, hour: 9 }; };
const coach = (w: World, team = 'dayton') => startCareer(w, {
  first: 'Pat', last: 'Tester', age: 41, face: randomFace(new Rng('f'), { age: 41 }), hometown: { city: 'Lima', state: 'OH' }, almaMaterId: 'ohio-state', background: 'career-assistant',
  traits: ['calm', 'teacher'], philosophy: { recruiting: 'balanced', culture: 'balanced', emphasis: 'balanced' }, style: { tempo: 10, offense: 'motion', defense: 'pack-line' },
}, team);
const fresh = () => structuredClone(base);
beforeAll(() => { base = generateWorld({ seed: 'league-test' }); ensureSeason(base); }, 60_000);

describe('realignment (1.19)', () => {
  it('moves schools up the ladder, fills holes, and leaves every league able to play', () => {
    let moved = 0;
    for (const seed of ['a', 'b', 'c', 'd']) {
      const w = fresh();
      const ms = startWave(w, '2027-01-10', true, new Rng(seed));
      expect(new Set(ms.map((m) => m.teamId)).size).toBe(ms.length);
      moved += ms.length;
      for (const m of ms) m.status = 'announced';
      if (ms.length) expect(comingAndGoing(w, ms[0].to).coming.length).toBeGreaterThan(0);
      const later = Math.max(w.season + 1, ...ms.map((m) => m.season));
      applyPrograms(w, later); applyRealignment(w, later);
      for (const m of ms) expect(w.teams[m.teamId].conferenceId).toBe(m.to);
      for (const c of Object.values(w.conferences).filter((x) => x.level === 'D1')) {
        const n = members(w, c.id).length;
        expect(n === 0 || n >= 6).toBe(true);
        expect(n).toBeLessThanOrEqual(20);
        if (c.autoBid) expect(n).toBeGreaterThanOrEqual(6);
      }
      const { games } = buildSchedule(w, new Rng(seed));
      const count: Record<string, number> = {};
      for (const g of games) { count[g.homeId] = (count[g.homeId] ?? 0) + 1; count[g.awayId] = (count[g.awayId] ?? 0) + 1; }
      for (const m of ms) { expect(count[m.teamId]).toBeGreaterThanOrEqual(26); expect(count[m.teamId]).toBeLessThanOrEqual(33); }
    }
    expect(moved).toBeGreaterThan(4);
  }, 60_000);

  it('announces a rumor before the move, and tells the story', () => {
    const w = fresh();
    const ms = startWave(w, '2027-01-10', true, new Rng('x'));
    for (const day of [...new Set(ms.flatMap((m) => [m.rumored, m.official]))].sort()) { setDay(w, day); realignDay(w, day); }
    expect(ms.every((m) => m.status === 'announced' || m.status === 'dead')).toBe(true);
    expect(w.press!.news.some((n) => n.topic === 'rumor')).toBe(true);
    expect(w.press!.news.some((n) => n.topic === 'league')).toBe(true);
  });
});

describe('programs coming and going (1.21)', () => {
  it('moves a small college up, with a wait for the big tournament', () => {
    const w = fresh();
    const conf = Object.values(w.conferences).find((c) => c.level === 'D1' && c.tier === 'low')!;
    const t = findClimber(w, members(w, conf.id).map((x) => w.schools[x.schoolId]), new Rng('up'), new Set())!;
    announceClimb(w, t, conf.id, '2027-02-01');
    expect(planned(w, t.id)).toBeTruthy();
    applyPrograms(w, w.season + 1);
    w.season++;
    expect(w.teams[t.id].level).toBe('D1');
    expect(w.teams[t.id].conferenceId).toBe(conf.id);
    expect(canPlayOn(w, t.id)).toBe(false);
    expect(banText(w, t.id)).toMatch(/moving up/);
    w.season += 3;
    expect(canPlayOn(w, t.id)).toBe(true);
  });

  it('closes a program and frees its players', () => {
    const w = fresh();
    const t = Object.values(w.teams).find((x) => x.level === 'D3' && !w.seasonState!.rivalries.some((r) => r.a === x.id || r.b === x.id))!;
    const n = t.playerIds.length;
    ensureLife(w).programs.push({ day: '2027-02-01', season: w.season + 1, kind: 'closed', teamId: t.id, name: 'X', text: 'Closing.', done: false });
    const out = applyPrograms(w, w.season + 1);
    expect(out.length).toBe(n);
    expect(w.teams[t.id]).toBeUndefined();
    expect(closedNote(w, t.id)).toMatch(/dropped/);
    expect(Object.values(w.coaches).some((c) => c.teamId === t.id)).toBe(false);
  });
});

describe('the rulebook (1.20, 8.22)', () => {
  it('proposes, votes and applies each kind of change', () => {
    const w = fresh();
    const year = w.season;
    for (const idea of RULE_IDEAS) {
      w.season = year; delete w.life;
      const r = ensureLife(w).rules;
      // Put the opposite rule in place first where there is one.
      if (idea.id === 'shot-30') r.shotClock = 24;
      if (idea.id === 'five-years') r.seasons = 4;
      expect(idea.when(w)).toBe(true);
      const before = JSON.stringify(r);
      const c = propose(w, idea, '2027-02-01', new Rng(idea.id));
      expect(c.text.length).toBeGreaterThan(20);
      c.status = 'passed'; w.season = c.season;
      rulesNewYear(w);
      expect(c.status).toBe('active');
      expect(JSON.stringify(w.life!.rules)).not.toBe(before);
    }
  });

  it('holds the vote on the day it said it would', () => {
    const w = fresh();
    const c = propose(w, RULE_IDEAS[0], '2027-02-01', new Rng('vote'));
    setDay(w, c.vote); rulesDay(w, c.vote);
    expect(['passed', 'failed']).toContain(c.status);
  });

  it('gives schools in some states more room until a national law ends it', () => {
    const w = fresh();
    const t = w.teams.dayton;
    ensureLife(w).rules.states[w.schools.dayton.state] = 1.3;
    expect(stateEdge(w, t)).toBeCloseTo(1.3);
    w.life!.rules.federal = true;
    expect(stateEdge(w, t)).toBe(1);
  });
});

describe('the NCAA (2.19, 11.14 to 11.16, 12.18)', () => {
  it('runs a case from the notice to the ruling, and the penalties bite', () => {
    const w = fresh(); coach(w); setDay(w, '2026-12-10');
    const t = w.teams.dayton;
    const c = startCase(w, t, 'recruiting', 80, new Rng('case'));
    expect(openCase(w, t.id)).toBe(c);
    const p = w.career!.user!.scenes.find((s) => s.kind === 'x-ncaa-notice')!;
    const s = buildScene(w, p);
    expect(s.options.length).toBeGreaterThan(2);
    expect(answerScene(w, p, 'cooperate').length).toBeGreaterThan(10);
    expect(c.stance).toBe('cooperate');
    w.career!.user!.security = 100;
    rule(w, c, new Rng('r'), { ban: 1, cuts: 2, cutYears: 2, limitDays: 90, showCause: 2, vacate: false, fine: 100000, probation: 3 });
    expect(canPlayOn(w, t.id)).toBe(false);
    expect(t.scholarshipLimit).toBe(LEVEL_LIMITS.D1.scholarships - 2);
    expect(showCaused(w, w.career!.user!.coachId)).toBe(true);
    expect(w.press!.pressers.some((x) => x.kind === 'sanction')).toBe(true);
    expect(c.ruling!.text).toMatch(/show-cause/);
    w.season += 3; applyLimits(w, t);
    expect(t.scholarshipLimit).toBe(LEVEL_LIMITS.D1.scholarships);
    expect(showCaused(w, w.career!.user!.coachId)).toBe(false);
  });

  it('never writes a real coach into a scandal', () => {
    const w = fresh();
    for (const day of ['2026-11-02', '2026-11-09', '2026-11-16']) { setDay(w, day); }
    for (const c of ensureLife(w).cases) expect(w.coaches[c.coachId].real).toBe(false);
    const real = Object.values(w.teams).find((t) => w.coaches[t.headCoachId].real)!;
    const c = startCase(w, real, 'recruiting', 90, new Rng('q'));
    rule(w, c, new Rng('r'), { ban: 0, cuts: 0, cutYears: 0, limitDays: 30, showCause: 3, vacate: true, fine: 0, probation: 1 });
    expect(showCaused(w, c.coachId)).toBe(false);
  });

  it('lets you pay for a compliance office, and it speaks in words', () => {
    const w = fresh(); coach(w);
    const t = w.teams.dayton; ensureDept(w, t); t.dept!.ops *= 3;
    expect(setCompliance(w, 2).ok).toBe(true);
    for (const h of [0, 20, 45, 90]) for (const lv of [0, 1, 2] as const) { t.dept!.compliance = lv; t.program!.heat = h; expect(complianceWords(t)).toMatch(/^[^0-9]+$/); }
  });

  it('keeps bans in the season they belong to', () => {
    const w = fresh();
    addBan(w, 'dayton', w.season + 1, 'grades');
    expect(canPlayOn(w, 'dayton')).toBe(true);
    w.season++;
    expect(canPlayOn(w, 'dayton')).toBe(false);
  });
});
