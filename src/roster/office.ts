import type { Player, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { assignStars, generatePlayer, resetPlayerIds } from '../gen/player';
import { strengthToQuality } from '../gen/world';
import { addDays, dayKey, seasonCalendar } from '../season/calendar';
import { notify } from '../season/inbox';
import { clearinghouseOdds, committedMoney, initContracts, makeContract, marketValue, tidy, type ContractTerms } from './market';
import { moraleOf } from './morale';
import { ensureProgram, spend, type ActionResult } from './program';
import { nm, openClass, rerate, uncommit, type Market } from './recruiting';
import { ruleSetFor } from './rules';

/** Program business: starting records, fundraising, walk-ons, captains and the clearinghouse. */

/** Give a world its recruiting files, contracts and records. Safe to call on every load. */
export function ensureRoster(world: World): void {
  if (world.roster) return;
  world.roster = { portal: { open: false, moves: [] }, drafts: {}, pros: {}, graduates: [] };
  rerate(world);
  const rng = new Rng(`contracts:${world.seed}:${world.season}`);
  for (const t of Object.values(world.teams)) initContracts(world, t, rng.fork(t.id));
  openClass(world, dayKey(world.date));
}

/** Make sure new players never reuse an id. */
export function ensurePlayerIdCounter(world: World): void {
  let max = 0;
  for (const id of Object.keys(world.players)) {
    const n = parseInt(id.slice(1), 36);
    if (n > max) max = n;
  }
  resetPlayerIds(max + 1);
}

// ---------------- fundraising (8.07) ----------------

const FUNDRAISE_HOURS = 3;
const ASK_LINES = {
  big: ['He wrote the check before dessert.', 'She asked one question: "Will it help you win?"', 'He wants two seats behind the bench. You can live with that.'],
  some: ['He is in, but not for as much as you hoped.', 'She will give, once she sees how the season goes.', 'He gave what he gave last year, plus a story about the 1987 team.'],
  none: ['He feels like all he ever gets from you is a hand out.', 'She is worried about where the money goes.', 'He talked about the offense for an hour and never reached for his wallet.'],
};

/** Ask a booster for money. Going back too soon wears them out. */
export function askBooster(world: World, teamId: string, boosterId: string): ActionResult {
  const t = world.teams[teamId];
  const pr = ensureProgram(world, teamId);
  const b = world.admins[boosterId];
  const day = dayKey(world.date);
  if (!b) return { ok: false, text: 'Nobody answered.' };
  const last = pr.money.asked[boosterId];
  if (last && last > addDays(day, -45)) return { ok: false, text: 'You asked recently. Give it some time.' };
  if (!spend(world, t, FUNDRAISE_HOURS)) return { ok: false, text: 'Not enough hours left this week.' };
  const rng = new Rng(`ask:${world.seed}:${boosterId}:${day}`);
  const net = world.coaches[t.headCoachId]?.skills.networking ?? 10;
  const odds = clamp(0.3 + net * 0.02 + (t.fanMood - 50) / 130 - (last ? 0.12 : 0), 0.08, 0.92);
  pr.money.asked[boosterId] = day;
  const roll = rng.next();
  if (roll > odds) return { ok: true, text: rng.pick(ASK_LINES.none) };
  const big = roll < odds * 0.35;
  const got = tidy(Math.min((b.wealth ?? 0) * (big ? 0.05 : 0.018), pr.money.collective * (big ? 0.12 : 0.05) + 2000) * rng.range(0.7, 1.3));
  pr.money.collective += got;
  return { ok: true, text: `${rng.pick(big ? ASK_LINES.big : ASK_LINES.some)} The collective is up $${got.toLocaleString()}.` };
}

// ---------------- walk-ons (7.21) ----------------

export function makeWalkOn(world: World, rng: Rng, t: Team, drop = 8): Player {
  const s = world.schools[t.schoolId];
  const local = Object.values(world.highSchools).filter((h) => h.state === s.state);
  const hs = rng.pick(local.length ? local : Object.values(world.highSchools));
  const p = generatePlayer(rng, {
    quality: strengthToQuality(t.prestige, t.level) - drop, growthRoom: 12, classYear: 'FR', gradYear: world.season, age: 18,
    hometown: { city: hs.city, state: hs.state, country: hs.country }, highSchoolId: hs.id, status: 'college', teamId: t.id,
  });
  p.walkOn = true;
  p.scholarship = false;
  p.stars = Math.min(1, assignStars(rng, p));
  p.jersey = freeJersey(world, t, rng);
  world.players[p.id] = p;
  t.playerIds.push(p.id);
  return p;
}

export function freeJersey(world: World, t: Team, rng: Rng, want?: number): number {
  const used = new Set(t.playerIds.map((id) => world.players[id]?.jersey));
  if (want !== undefined && !used.has(want)) return want;
  for (let i = 0; i < 60; i++) { const n = rng.int(0, 55); if (!used.has(n)) return n; }
  return rng.int(56, 99);
}

/** Open tryouts: one afternoon, a gym full of students, maybe a player. */
export function holdTryouts(world: World, teamId: string): ActionResult {
  const t = world.teams[teamId];
  const pr = ensureProgram(world, teamId);
  const day = dayKey(world.date);
  const cal = seasonCalendar(world.season);
  if (day < `${world.season}-08-20` || day > addDays(cal.confStart, 20)) return { ok: false, text: 'Tryouts run from the start of classes to midseason.' };
  if (t.playerIds.length >= t.rosterLimit) return { ok: false, text: `The roster is full at ${t.rosterLimit}.` };
  if (pr.preseasonWalkOns === world.season) return { ok: false, text: 'You already held tryouts this season.' };
  if (!spend(world, t, 3)) return { ok: false, text: 'Not enough hours left this week.' };
  pr.preseasonWalkOns = world.season;
  ensurePlayerIdCounter(world);
  const rng = new Rng(`tryout:${world.seed}:${teamId}:${world.season}`);
  const n = Math.min(t.rosterLimit - t.playerIds.length, rng.int(1, 2));
  const got: Player[] = [];
  for (let i = 0; i < n; i++) got.push(makeWalkOn(world, rng, t, rng.chance(0.08) ? 2 : 9));
  for (const p of got) pr.rel[p.id] = 65;
  return { ok: true, text: `Forty students showed up. ${got.map((p) => `${nm(p)}, a ${p.position}`).join(', and ')}, ${n === 1 ? 'made' : 'made'} the team.` };
}

/** Reward a walk-on, or anyone, with a scholarship. */
export function giveScholarship(world: World, teamId: string, playerId: string): ActionResult {
  const t = world.teams[teamId];
  const p = world.players[playerId];
  const pr = ensureProgram(world, teamId);
  if (!ruleSetFor(world, t).scholarships) return { ok: false, text: 'There are no athletic scholarships at this level.' };
  if (p.scholarship) return { ok: false, text: 'He is already on scholarship.' };
  if (t.playerIds.filter((id) => world.players[id]?.scholarship).length >= t.scholarshipLimit) return { ok: false, text: 'You have no scholarships left.' };
  p.scholarship = true; p.walkOn = false;
  p.morale = clamp(moraleOf(world, p) + 22, 0, 100);
  pr.rel[p.id] = clamp((pr.rel[p.id] ?? 50) + 18, 0, 100);
  pr.chemistry = clamp(pr.chemistry + 6, 0, 100);
  return { ok: true, text: `You told ${p.firstName} in front of the whole team. They mobbed him.` };
}

// ---------------- captains (9.17) ----------------

export function toggleCaptain(world: World, teamId: string, playerId: string): ActionResult {
  const pr = ensureProgram(world, teamId);
  const p = world.players[playerId];
  if (pr.captains.includes(playerId)) {
    pr.captains = pr.captains.filter((x) => x !== playerId);
    p.morale = clamp(moraleOf(world, p) - 14, 0, 100);
    pr.rel[p.id] = clamp((pr.rel[p.id] ?? 50) - 10, 0, 100);
    return { ok: true, text: `${p.firstName} handed the title back. He did not say much.` };
  }
  if (pr.captains.length >= 3) return { ok: false, text: 'Three captains is plenty.' };
  pr.captains.push(playerId);
  p.morale = clamp(moraleOf(world, p) + 7, 0, 100);
  const l = p.personality.leadership;
  return { ok: true, text: l >= 14 ? 'The whole room clapped. It was an easy choice.' : l >= 9 ? 'The team is good with it.' : 'There were a few looks around the room.' };
}

// ---------------- the clearinghouse (8.06) ----------------

/** Rulings on outside deals come back a few days after signing. */
export function clearinghouseDay(m: Market): void {
  const { world, day, rng } = m;
  const mine = world.seasonState!.followTeamId;
  for (const p of m.deals) {
    const c = p.nextContract?.review ? p.nextContract : p.contract?.review ? p.contract : undefined;
    if (!c) {
      // A committed player whose deal was thrown out does not wait forever for a new one.
      if (p.nextContract?.rejected && p.recruit?.to && p.nextContract.teamId === mine && rng.chance(0.03)) {
        uncommit(m, p);
        p.recruit.decide = addDays(day, 4);
        notify(world.seasonState!, world.date, { kind: 'recruiting', teamId: mine!, title: `${nm(p)} reopens his recruitment`, body: 'His deal was rejected and nothing replaced it.' });
      }
      continue;
    }
    if (c.review!.until > day) continue;
    delete c.review;
    const t = world.teams[c.teamId];
    const pr = t.program;
    if (rng.chance(clearinghouseOdds(world, p, t, c.amount, pr?.heat ?? 0))) {
      if (pr) notify(world.seasonState!, world.date, { kind: 'money', teamId: t.id, title: `${nm(p)}'s deal is cleared`, body: 'The clearinghouse found a real business purpose and a fair price.' });
      continue;
    }
    if (!pr || pr.delegate.contracts) {
      // Staff rework the deal at a price that passes.
      c.amount = tidy(Math.min(c.amount, marketValue(world, p) * 0.95));
      if (pr) notify(world.seasonState!, world.date, { kind: 'money', teamId: t.id, title: `${nm(p)}'s deal is reworked`, body: 'The clearinghouse sent it back as too rich. The staff rewrote it at a lower number.' });
      continue;
    }
    c.rejected = true;
    pr.heat = clamp(pr.heat + 6, 0, 100);
    if (p.teamId === t.id) p.morale = clamp(moraleOf(world, p) - 9, 0, 100);
    notify(world.seasonState!, world.date, { kind: 'money', teamId: t.id, title: `Clearinghouse rejects ${nm(p)}'s deal`, body: 'It says the price is out of line with the market. Offer him a new deal on his page, or he gets nothing.' });
  }
}

/** Replace a rejected deal with one that can pass. */
export function reworkDeal(world: World, teamId: string, playerId: string, terms: ContractTerms): ActionResult {
  const t = world.teams[teamId];
  const p = world.players[playerId];
  const key = p.nextContract?.rejected ? 'nextContract' : p.contract?.rejected ? 'contract' : null;
  if (!key) return { ok: false, text: 'There is no rejected deal to fix.' };
  const day = dayKey(world.date);
  p[key] = makeContract(world, p, t, terms, day, new Rng(`rework:${world.seed}:${playerId}:${day}`), addDays);
  return { ok: true, text: terms.source === 'collective' ? 'He signed the new version. It goes back to the clearinghouse.' : 'He signed. The school is paying him directly now.' };
}

// ---------------- cap compliance (8.20) ----------------

/** July 1 audit: going over the school's share means fines out of next year's money. */
export function capAudit(world: World, t: Team): number {
  const pr = t.program;
  if (!pr) return 0;
  const over = committedMoney(world, t, 'now', 'share') - pr.money.share;
  const total = committedMoney(world, t, 'now') - pr.money.share - pr.money.collective;
  const worst = Math.max(over, total);
  if (worst <= Math.max(10_000, (pr.money.share + pr.money.collective) * 0.03)) return 0;
  pr.heat = clamp(pr.heat + 12, 0, 100);
  pr.trust = clamp(pr.trust - 3, 0, 100);
  return tidy(worst * 1.25);
}

