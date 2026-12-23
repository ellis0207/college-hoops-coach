import { beforeAll, describe, expect, it } from 'vitest';
import type { PresserKind, World } from '../core/types';
import { Rng } from '../core/rng';
import { randomFace } from '../gen/face';
import { generateWorld } from '../gen/world';
import { startCareer } from '../career/create';
import { answerScene, buildScene, pushScene } from '../career/scenes';
import { goodWord } from '../career/jobs';
import { ensureSeason, recordResult } from '../season/season';
import { newControl, runGame, simulatePrepared } from '../sim/engine';
import { prepareTeam } from '../sim/prep';
import { confAwards, honorsOf, nationalAwards, preseasonPicks, trimAwards } from '../media/awards';
import { bondWith, bondWords, callCoach, knownCoaches, moveBond, rivalHeat, rivalWords, rivalsOf, stir } from '../media/bonds';
import { answerPresser, callPresser, closePresser, currentQuestion, setPressMode, skipPresser } from '../media/press';
import { QUESTIONS } from '../media/questions';
import { POST_KINDS, drafts, postNow, postOpen, postTargets } from '../media/social';
import { ensureMedia, line, moveRep, tell } from '../media/state';
import { repWords, reporterWords } from '../media/words';

let base: World;
const ME = 'dayton';
const NO_DIGITS = /^[^0-9]+$/;
const setDay = (w: World, d: string) => { const [year, month, day] = d.split('-').map(Number); w.date = { year, month, day, hour: 9 }; };
beforeAll(() => {
  base = generateWorld({ seed: 'media-test' }); ensureSeason(base);
  startCareer(base, {
    first: 'Pat', last: 'Tester', age: 41, face: randomFace(new Rng('f'), { age: 41 }), hometown: { city: 'Lima', state: 'OH' }, almaMaterId: 'ohio-state', background: 'career-assistant',
    traits: ['calm', 'teacher'], philosophy: { recruiting: 'balanced', culture: 'balanced', emphasis: 'balanced' }, style: { tempo: 10, offense: 'motion', defense: 'pack-line' },
  }, ME);
  ensureMedia(base).pressers = [];
}, 60_000);
const fresh = () => structuredClone(base);

describe('press conferences (13.08, 13.10)', () => {
  it('asks full questions with more than one answer, for every kind of session', () => {
    const w = fresh();
    const g = w.seasonState!.games.find((x) => x.homeId === ME && x.awayId)!;
    setDay(w, g.day);
    const kinds: PresserKind[] = ['pregame', 'signing', 'hired', 'fired', 'media-day', 'selection', 'season-end', 'sanction', 'radio', 'podcast', 'one-on-one'];
    for (const k of kinds) {
      const p = callPresser(w, k, k === 'pregame' ? { game: g } : {})!;
      expect(p, k).toBeTruthy();
      for (let q = currentQuestion(w, p); q; q = currentQuestion(w, p)) {
        expect(q.text).not.toMatch(/[{}]|undefined/);
        expect(q.options.length).toBeGreaterThan(1);
        for (const o of q.options) expect(o.label).not.toMatch(/[{}]|undefined/);
        expect(answerPresser(w, p.id, q.options[0].i)).not.toMatch(/[{}]|undefined/);
      }
      expect(p.said.length).toBe(p.qs.length);
      closePresser(w, p.id);
    }
    expect(w.press!.pressers.length).toBe(0);
  });

  it('answers move people, and skipping the big ones is noticed', () => {
    const w = fresh();
    const before = JSON.stringify([w.press!.rep, w.press!.reporters, w.press!.bonds]);
    const p = callPresser(w, 'media-day')!;
    for (let q = currentQuestion(w, p); q; q = currentQuestion(w, p)) answerPresser(w, p.id, q.options[0].i);
    expect(JSON.stringify([w.press!.rep, w.press!.reporters, w.press!.bonds])).not.toBe(before);
    const q = callPresser(w, 'sanction')!;
    const media = w.press!.rep.media;
    skipPresser(w, q.id);
    expect(w.press!.rep.media).toBeLessThan(media);
    setPressMode(w, 'staff');
    expect(callPresser(w, 'pregame')).toBeNull();
  });

  it('has no two questions with the same id and no em dashes', () => {
    expect(new Set(QUESTIONS.map((q) => q.id)).size).toBe(QUESTIONS.length);
    expect(JSON.stringify(QUESTIONS.map((q) => [q.q, q.o.map((o) => [o.a, o.r])]))).not.toMatch(/\u2014|undefined/);
  });
});

describe('social media (13.06)', () => {
  it('posts, wears out, and stops you at two a day', () => {
    const w = fresh();
    setDay(w, '2026-12-05');
    const fans = w.press!.rep.fans;
    expect(postNow(w, 'thanks', drafts(w, 'thanks')[0]).ok).toBe(true);
    expect(w.press!.rep.fans).toBeGreaterThan(fans);
    expect(w.press!.social.at(-1)!.by).toBe('you');
    expect(postNow(w, 'thanks', drafts(w, 'thanks')[1]).ok).toBe(true);
    expect(postNow(w, 'thanks', drafts(w, 'thanks')[2]).ok).toBe(false);
  });

  it('naming a recruit is a violation', () => {
    const w = fresh();
    setDay(w, '2026-12-05');
    const kid = Object.values(w.players).find((p) => p.status === 'hs' && p.recruit && !p.recruit.signed)!;
    w.teams[ME].program!.board = [{ id: kid.id } as never];
    const heat = w.teams[ME].program!.heat;
    expect(postNow(w, 'named', drafts(w, 'named', kid.id)[0], kid.id).ok).toBe(true);
    expect(w.teams[ME].program!.heat).toBeGreaterThan(heat);
    expect(w.teams[ME].program!.flags!.length).toBeGreaterThan(0);
  });

  it('only takes a listed target, and leaves game talk for the season', () => {
    const w = fresh();
    expect(postNow(w, 'rival', drafts(w, 'rival', 'duke')[0], 'nobody').ok).toBe(false);
    expect(postTargets(w, 'rival').length).toBeGreaterThan(0);
    expect(postOpen(w, POST_KINDS.find((k) => k.id === 'guarantee')!)).toBe(false);
  });
});

describe('rivals and coaches (13.15, 13.16)', () => {
  it('heats up and stays in words', () => {
    const w = fresh();
    const r = rivalsOf(w, ME)[0];
    const was = rivalHeat(w, ME, r.id);
    stir(w, ME, r.id, 10, 'It got ugly.');
    expect(rivalHeat(w, ME, r.id)).toBeGreaterThan(was);
    for (let v = 0; v <= 100; v += 5) { expect(rivalWords(v)).toMatch(NO_DIGITS); expect(bondWords(v * 2 - 100)).toMatch(NO_DIGITS); }
  });

  it('lets you call a coach once a month', () => {
    const w = fresh();
    const { c } = knownCoaches(w)[0];
    moveBond(w, c.id, 60);
    const v = bondWith(w, c.id);
    expect(callCoach(w, c.id).ok).toBe(true);
    expect(bondWith(w, c.id)).toBeGreaterThan(v - 0.01);
    expect(callCoach(w, c.id).ok).toBe(false);
  });

  it('gets you a good word, or a bad one, when a school nearby is hiring', () => {
    const w = fresh();
    const t = Object.values(w.teams).find((x) => x.level === 'D1' && x.conferenceId !== w.teams[ME].conferenceId)!;
    const pal = Object.values(w.teams).find((x) => x.conferenceId === t.conferenceId && x !== t)!.headCoachId;
    const before = goodWord(w, t);
    moveBond(w, pal, 90);
    expect(goodWord(w, t)).toBeGreaterThan(before);
    moveBond(w, pal, -200);
    expect(goodWord(w, t)).toBeLessThan(before);
  });

  it('agrees to a series', () => {
    const w = fresh();
    const opp = Object.values(w.teams).find((t) => t.level === 'D1' && t.conferenceId !== w.teams[ME].conferenceId)!;
    pushScene(w, { kind: 'x-series', personId: opp.headCoachId, title: 'A call', data: { teamId: opp.id } });
    const p = w.career!.user!.scenes.find((s) => s.kind === 'x-series')!;
    const s = buildScene(w, p);
    if (w.coaches[opp.headCoachId].real) expect(s.says).not.toMatch(/"/);
    answerScene(w, p, 'yes');
    expect(w.seasonState!.rivalries.some((r) => [r.a, r.b].includes(ME) && [r.a, r.b].includes(opp.id))).toBe(true);
  });
});

describe('reputations (13.13)', () => {
  it('never shows a number', () => {
    const w = fresh();
    const id = Object.keys(w.media)[0];
    for (let v = 0; v <= 100; v += 10) {
      for (const k of Object.keys(w.press!.rep) as (keyof NonNullable<World['press']>['rep'])[]) { moveRep(w, k, -200); moveRep(w, k, v); }
      w.press!.reporters[id] = v;
      for (const r of repWords(w)) expect(r.text).toMatch(NO_DIGITS);
      expect(reporterWords(w, id)).toMatch(NO_DIGITS);
    }
  });
});

describe('the news desk (13.01, 13.22)', () => {
  it('does not repeat a line until the others have had a turn', () => {
    const w = fresh();
    const bank = ['a', 'b', 'c', 'd', 'e', 'f'];
    const rng = new Rng('lines');
    let prev = '';
    for (let i = 0; i < 40; i++) { const x = line(w, 'test-bank', bank, rng); expect(x).not.toBe(prev); prev = x; }
  });

  it('keeps a limited archive', () => {
    const w = fresh();
    for (let i = 0; i < 1500; i++) tell(w, { scope: 'national', topic: 'opinion', title: `t${i}`, body: 'b', teamIds: [] });
    expect(w.press!.news.length).toBeLessThan(800);
    expect(w.press!.news.at(-1)!.title).toBe('t1499');
  });
});

describe('awards (13.12, 13.19)', () => {
  it('picks a preseason order for every league and hands out trophies from the numbers', () => {
    const w = fresh();
    const picks = preseasonPicks(w);
    for (const t of Object.values(w.teams)) expect(picks.conf[t.conferenceId]).toContain(t.id);
    const st = w.seasonState!;
    // A quick slate so there are stats to vote on.
    for (const g of st.games.filter((x) => x.homeId && x.awayId && w.teams[x.homeId].conferenceId === w.teams[ME].conferenceId && w.teams[x.awayId].conferenceId === w.teams[ME].conferenceId)) {
      recordResult(w, st, g, simulatePrepared(prepareTeam(w, g.homeId), prepareTeam(w, g.awayId), { seed: `t${g.id}` }));
    }
    const rows = confAwards(w, w.teams[ME].conferenceId);
    expect(rows.length).toBeGreaterThan(2);
    for (const r of rows) for (const x of r.winners) expect(w.teams[x.teamId].conferenceId).toBe(w.teams[ME].conferenceId);
    w.press!.awards.push(...rows.filter((r) => !w.press!.awards.includes(r)));
    expect(honorsOf(w, rows[0].winners[0].id).length).toBeGreaterThan(0);
    expect(nationalAwards(w).length).toBeGreaterThan(0);
    w.season += 40; trimAwards(w);
    expect(w.press!.awards.length).toBeLessThan(rows.length + 40);
  }, 30_000);
});

describe('losing your temper (13.17)', () => {
  it('two technicals send you to the locker room, and the staff finishes the game', () => {
    let out = 0;
    for (let i = 0; i < 6; i++) {
      const ctl = newControl('home');
      const gen = runGame(prepareTeam(base, ME), prepareTeam(base, 'xavier'), { seed: `argue${i}`, live: true, playByPlay: true }, ctl);
      let n = gen.next();
      while (!n.done) { if (!ctl.ejected) ctl.argue = true; n = gen.next(); }
      expect(ctl.techs ?? 0).toBeLessThanOrEqual(2);
      if (n.value.ejected) { out++; expect(n.value.techs).toBe(2); expect(ctl.autoSubs).toBe(true); }
      expect(n.value.home.score).toBeGreaterThan(30);
    }
    expect(out).toBeGreaterThan(0);
  });
});
