import { beforeAll, describe, expect, it } from 'vitest';
import type { Player, World } from '../core/types';
import { generateWorld } from '../gen/world';
import { addDays, seasonCalendar } from '../season/calendar';
import { advance, ensureSeason } from '../season/season';
import { migrate } from '../save/saves';
import { sittingOut, prepareTeam } from '../sim/prep';
import { FOCUSES } from '../roster/develop';
import { academicWords, aprWords, offCourtTraits, setRedshirt } from '../roster/locker';
import { askingPrice, budgetWords, clearinghouseOdds, committedMoney, marketValue, shareBudget, totalBudget } from '../roster/market';
import { chemistryWords, moraleWords } from '../roster/morale';
import { askBooster, holdTryouts, toggleCaptain } from '../roster/office';
import { offerExtension, tamper } from '../roster/portal';
import { ACTIONS, act, blocked, ensureProgram, hoursLeft, knowledgeWords, makeOffer, planVisit, pullOffer, readOn, spotsLeft, standingWords, visitSlots, weeklyHours } from '../roster/program';
import { classRankings, isLeaving, nationalRanks, serviceStars, services } from '../roster/recruiting';
import { canMessage, canVisitOfficially, contactPeriod, eligibilityDone, revenueCap, ruleSetFor, seasonsLeft, signingOpen } from '../roster/rules';
import { answerTalk, startTalk, topicsFor } from '../roster/talks';
import { rosterDay } from '../roster/tick';

let w: World;
const ME = 'dayton';
const college = (x: World) => Object.values(x.players).filter((p) => p.status === 'college');
/** Move the calendar without playing games. */
function runDays(x: World, from: string, to: string) {
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const [year, month, day] = d.split('-').map(Number);
    x.date = { year, month, day, hour: 0 };
    rosterDay(x, d);
  }
}

beforeAll(() => {
  w = generateWorld({ seed: 'roster-test' });
  ensureSeason(w);
  w.seasonState!.followTeamId = ME;
  ensureProgram(w, ME);
}, 60_000);

describe('rules', () => {
  it('follows the Division I contact calendar', () => {
    expect(contactPeriod('2026-08-05')).toBe('dead');
    expect(contactPeriod('2026-08-25')).toBe('quiet');
    expect(contactPeriod('2026-10-10')).toBe('recruiting');
    expect(contactPeriod('2026-12-25')).toBe('dead');
    expect(canMessage(2028, '2026-06-14', true)).toBe(false);
    expect(canMessage(2028, '2026-06-15', true)).toBe(true);
    expect(canVisitOfficially(2028, '2026-07-31', true)).toBe(false);
    expect(canMessage(2030, '2026-06-14', false)).toBe(true);
  });
  it('has two signing windows and a rising cap', () => {
    const cal = seasonCalendar(2026);
    expect(signingOpen(cal.earlySigning, 2026)).toBe(true);
    expect(signingOpen('2027-01-15', 2026)).toBe(false);
    expect(signingOpen(cal.springSigning, 2026)).toBe(true);
    expect(revenueCap(2026)).toBe(21_300_000);
    expect(revenueCap(2027)).toBeGreaterThan(revenueCap(2026));
  });
  it('gives Division I players five seasons and others four plus a redshirt', () => {
    const p = { classYear: 'SR', redshirted: false } as Player;
    expect(eligibilityDone(p, 'D1')).toBe(false);
    expect(eligibilityDone(p, 'D2')).toBe(true);
    expect(eligibilityDone({ ...p, redshirted: true }, 'D2')).toBe(false);
    expect(eligibilityDone({ ...p, classYear: 'SO' }, 'JUCO')).toBe(true);
    expect(seasonsLeft({ ...p, classYear: 'FR' }, 'D1')).toBe(5);
  });
});

describe('money', () => {
  it('puts budgets in realistic ranges and nobody starts over them', () => {
    const duke = w.teams.duke;
    expect(totalBudget(w, duke)).toBeGreaterThan(12_000_000);
    expect(shareBudget(w, duke)).toBeLessThan(revenueCap(2026) * 0.41);
    const d3 = Object.values(w.teams).find((t) => t.level === 'D3')!;
    expect(ruleSetFor(w, d3).schoolPay).toBe(false);
    expect(shareBudget(w, d3)).toBe(0);
    for (const t of Object.values(w.teams)) if (t.level === 'D1') expect(committedMoney(w, t, 'now')).toBeLessThanOrEqual(totalBudget(w, t) * 1.03 + 5000);
  });
  it('prices players by what the public sees', () => {
    const vals = college(w).map((p) => marketValue(w, p)).sort((a, b) => b - a);
    expect(vals[0]).toBeLessThanOrEqual(6_000_000);
    expect(vals[0]).toBeGreaterThan(1_500_000);
    expect(vals[Math.floor(vals.length / 2)]).toBeLessThan(40_000);
  });
  it('is harder on inflated outside deals', () => {
    const t = w.teams[ME];
    const p = w.players[t.playerIds[0]];
    const v = Math.max(60_000, marketValue(w, p));
    expect(clearinghouseOdds(w, p, t, v * 3, 0)).toBeLessThan(clearinghouseOdds(w, p, t, v * 0.9, 0));
  });
});

describe('recruiting', () => {
  it('has services that disagree and rank the class in tiers', () => {
    const ranks = nationalRanks(w, 2027);
    const seniors = Object.values(w.players).filter((p) => p.status === 'hs' && p.gradYear === 2027);
    expect(ranks.size).toBe(seniors.length);
    expect(seniors.filter((p) => p.stars === 5).length).toBeLessThan(35);
    const sv = services(w);
    expect(sv.length).toBeGreaterThan(1);
    expect(seniors.some((p) => serviceStars(w, p, sv[0].id) !== serviceStars(w, p, sv[1].id))).toBe(true);
    expect(seniors.every((p) => p.recruit && Object.keys(p.recruit.suitors).length > 0)).toBe(true);
  });
  it('spends hours, respects the calendar, and builds a relationship', () => {
    const t = w.teams[ME];
    w.date = { year: 2026, month: 8, day: 3, hour: 9 };
    const p = Object.values(w.players).find((x) => x.status === 'hs' && x.gradYear === 2027 && x.stars === 3 && !x.recruit!.to)!;
    const before = hoursLeft(w, t);
    expect(before).toBe(weeklyHours(w, t));
    const home = ACTIONS.find((a) => a.id === 'home-visit')!;
    expect(blocked(w, t, p, home)).toMatch(/dead period/);
    const r = act(w, ME, p.id, 'call');
    expect(r.ok).toBe(true);
    expect(hoursLeft(w, t)).toBe(before - 1);
    expect(t.program!.board.some((b) => b.id === p.id)).toBe(true);
    const read = readOn(w, p);
    act(w, ME, p.id, 'film');
    expect(readOn(w, p)).toBeGreaterThan(read);
    expect(makeOffer(w, ME, p.id, 'firm', { amount: 20_000, years: 1, buyout: 0, clawback: false, source: 'share' }).ok).toBe(true);
    p.recruit!.suitors[ME].i = 60;
    expect(planVisit(w, ME, p.id, visitSlots(w, t)[0], 'official').ok).toBe(true);
    expect(planVisit(w, ME, p.id, visitSlots(w, t)[0], 'official').ok).toBe(false);
    expect(pullOffer(w, ME, p.id).ok).toBe(true);
    expect(p.recruit!.suitors[ME].out).toBe(true);
    while (hoursLeft(w, t) >= 1) act(w, ME, p.id, 'film');
    expect(act(w, ME, p.id, 'film').ok).toBe(false);
  });
});

describe('conversations', () => {
  it('rarely repeats itself and has an answer for every option', () => {
    const t = w.teams[ME];
    const pr = t.program!;
    const topics = ['minutes', 'pay', 'losing', 'unhappy', 'role', 'homesick', 'extra-work', 'teammate', 'nba', 'academic', 'family', 'checkin', 'future', 'fifth'];
    const lines = new Set<string>();
    for (const [i, topic] of topics.entries()) {
      const p = w.players[t.playerIds[i % 5]];
      const first = startTalk(w, ME, p.id, topic);
      const again = startTalk(w, ME, p.id, topic);
      expect(again.says).not.toBe(first.says);
      for (const o of first.options) {
        const reply = answerTalk(w, ME, first, o.id);
        expect(reply.length).toBeGreaterThan(5);
        expect(reply).not.toMatch(/undefined|NaN/);
      }
      lines.add(first.scene);
    }
    expect(lines.size).toBeGreaterThanOrEqual(8);
    expect(pr.promises.length).toBeGreaterThan(0);
    const player = w.players[t.playerIds[2]];
    expect(topicsFor(w, t, player).length).toBeGreaterThan(0);
  });
  it('punishes in a way that sticks', () => {
    const t = w.teams[ME];
    const p = w.players[t.playerIds[0]];
    const talk = startTalk(w, ME, p.id, 'trouble', undefined, { event: 'curfew', severity: 2 });
    answerTalk(w, ME, talk, 'sit1');
    expect(p.suspension?.games).toBe(1);
    expect(sittingOut(p, '2026-11-10')).toBe(true);
    expect(prepareTeam(w, ME).players.some((x) => x.id === p.id)).toBe(false);
    delete p.suspension;
  });
});

describe('running the program', () => {
  it('handles captains, tryouts, boosters, tampering and redshirts', () => {
    const t = w.teams[ME];
    w.date = { year: 2026, month: 9, day: 1, hour: 9 };
    expect(toggleCaptain(w, ME, t.playerIds[1]).ok).toBe(true);
    expect(t.program!.captains).toHaveLength(1);
    expect(askBooster(w, ME, t.boosterIds[0]).ok).toBe(true);
    expect(askBooster(w, ME, t.boosterIds[0]).ok).toBe(false);
    const heat = t.program!.heat;
    const other = w.players[w.teams.duke.playerIds[0]];
    tamper(w, ME, other.id);
    expect(t.program!.heat).toBeGreaterThan(heat);
    expect(setRedshirt(w, t, w.players[t.playerIds[1]], true)).toMatch(/no longer has redshirts/);
    const n = t.playerIds.length;
    const r = holdTryouts(w, ME);
    expect(t.playerIds.length > n).toBe(r.ok);
  });
  it('lets a fair extension through and laughs at a bad one', () => {
    const t = w.teams[ME];
    const p = t.playerIds.map((id) => w.players[id]).filter((x) => !eligibilityDone(x, 'D1')).sort((a, b) => askingPrice(w, b, t) - askingPrice(w, a, t))[0];
    const ask = askingPrice(w, p, t);
    const terms = { years: 1, buyout: 0, clawback: false, source: 'share' as const };
    expect(offerExtension(w, ME, p.id, { ...terms, amount: ask * 0.1 }).ok).toBe(false);
    w.date = { ...w.date, day: 2 };
    expect(offerExtension(w, ME, p.id, { ...terms, amount: ask * 2 }).ok).toBe(true);
    expect(p.nextContract?.teamId).toBe(ME);
  });
  it('never puts a hidden number in words', () => {
    const t = w.teams[ME];
    const p = w.players[t.playerIds[0]];
    const said: string[] = [];
    for (let v = 0; v <= 100; v += 5) said.push(moraleWords(v), chemistryWords(v), knowledgeWords(v / 100), aprWords(v / 100));
    said.push(budgetWords(w, t, 'now'), budgetWords(w, t, 'next'), academicWords(p), ...offCourtTraits(p), ...FOCUSES.map((f) => f.blurb));
    for (const x of Object.values(w.players).filter((q) => q.recruit).slice(0, 40)) said.push(standingWords(w, t, x));
    for (const s of said) expect(s).not.toMatch(/\d/);
  });
});

describe('a full offseason', () => {
  it('runs signing day, the portal, the draft and the rollover', () => {
    const cal = seasonCalendar(2026);
    runDays(w, '2026-09-02', addDays(cal.earlySigning, 1));
    const signed = Object.values(w.players).filter((p) => p.recruit?.signed);
    expect(signed.length).toBeGreaterThan(300);
    expect(classRankings(w, 'hs').length).toBeGreaterThan(100);
    // Blue-chip recruits land at big programs far more often than not.
    const tops = signed.filter((p) => p.status === 'hs' && p.stars >= 4);
    const big = tops.filter((p) => { const t = w.teams[p.recruit!.to!]; return t.level === 'D1' && t.prestige >= 50; });
    expect(big.length / tops.length).toBeGreaterThan(0.75);
    runDays(w, '2027-03-20', addDays(cal.portalCloses, 1));
    expect(w.roster!.portal.moves.length).toBeGreaterThan(900);
    expect(w.roster!.portal.moves.length).toBeLessThan(3500);
    expect(w.roster!.portal.open).toBe(false);
    runDays(w, addDays(cal.portalCloses, 2), addDays(cal.draft, 1));
    expect(w.roster!.drafts[2027]).toHaveLength(60);
    expect(spotsLeft(w, w.teams[ME])).toBeGreaterThanOrEqual(0);

    // Whoever is leaving is gone on July 1, and whoever committed shows up.
    const committed = Object.values(w.players).filter((p) => p.recruit?.to && p.recruit.kind === 'portal').slice(0, 200).map((p) => ({ id: p.id, to: p.recruit!.to! }));
    const gone = college(w).filter((p) => p.draft?.staying || (isLeaving(p, w.teams[p.teamId!]) && !p.recruit)).slice(0, 200).map((p) => p.id);
    w.seasonState!.games = [];
    w.date = { year: 2027, month: 6, day: 30, hour: 23 };
    advance(w, Date.UTC(2027, 6, 1) / 3_600_000);
    expect(w.season).toBe(2027);
    const landed = committed.filter((c) => w.players[c.id]?.teamId === c.to).length;
    expect(landed).toBeGreaterThan(committed.length * 0.95);
    for (const id of gone) expect(w.players[id]?.teamId ?? null).toBeNull();
    for (const t of Object.values(w.teams)) {
      expect(t.playerIds.length).toBeGreaterThanOrEqual(11);
      expect(t.playerIds.length).toBeLessThanOrEqual(t.rosterLimit);
      expect(new Set(t.playerIds).size).toBe(t.playerIds.length);
      for (const id of t.playerIds) expect(w.players[id].teamId).toBe(t.id);
    }
    // Three high school classes again, and the new seniors have lists.
    const grads = new Set(Object.values(w.players).filter((p) => p.status === 'hs').map((p) => p.gradYear));
    expect([...grads].sort()).toEqual([2028, 2029, 2030]);
    expect(w.teams[ME].program!.money.year).toBe(2027);
  }, 120_000);

  it('brings an older save up to date', () => {
    const old = generateWorld({ seed: 'old-save', recruitClasses: 2 });
    ensureSeason(old);
    delete old.roster;
    old.version = 2;
    const now = migrate(old);
    expect(now.version).toBe(4);
    expect(now.roster).toBeDefined();
    expect(Object.values(now.players).some((p) => p.status === 'hs' && p.gradYear === 2029)).toBe(true);
  }, 60_000);
});
