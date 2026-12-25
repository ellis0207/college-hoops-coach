import type { BonusKind, Contract, ContractBonus, Player, ProgramState, Suitor, Team, World } from '../core/types';
import { Rng, clamp, hashString } from '../core/rng';
import { overall } from '../gen/player';
import { strengthToQuality } from '../gen/world';
import { opt } from '../core/options';
import { ruleSetFor, revenueCap } from './rules';
import { stateEdge } from '../league/state';
import { nilExtra } from '../career/effects';

/**
 * The player market (mechanics 8.02-8.07, 8.16, 8.17, 8.20, 8.21). Market value is what the public can see:
 * stars, size, box scores and buzz. It misses the hidden truth on purpose, so good scouts find bargains.
 */

/** Stable per-player random number, so opinions don't change every time a screen draws. */
export function hashNormal(key: string): number {
  return new Rng(hashString(key)).normal(0, 1);
}
export const hash01 = (key: string) => (hashString(key) % 100_003) / 100_003;

export const teamQuality = (t: Team) => strengthToQuality(t.prestige, t.level) + (t.level === 'D1' ? 4 : 0);

/** How good the public thinks he is right now, on the hidden rating scale. Never shown. */
export function publicQuality(world: World, p: Player): number {
  const ovr = overall(p.ratings, p.position);
  let q = p.status === 'hs' ? ovr * 0.6 + p.potential * 0.4 : ovr + Math.max(0, p.potential - ovr) * 0.12;
  q += hashNormal(`pub:${p.id}`) * 2.6 + (p.stars - 2) * (p.status === 'hs' ? 0.8 : 0.4);
  const line = p.status === 'college' ? world.seasonState?.playerStats[p.id] : undefined;
  if (line && line[0] >= 5) {
    const gp = line[0];
    const perGame = (line[3] + 0.7 * line[10] + 0.4 * line[11] + 0.9 * line[12] + line[13] + 0.8 * line[14] - line[15] - 0.55 * (line[5] - line[4])) / gp;
    q += clamp((perGame - 9) * 0.28, -3, 5);
  }
  if (p.position === 'C' || p.position === 'PF') q += 0.7;
  return q;
}

/** His public price in dollars a year (8.16), at a school that can pay the going rate. */
export function marketValue(world: World, p: Player): number {
  if (opt(world, 'nilEra') === 0) return 0;
  const q = publicQuality(world, p);
  const inflation = opt(world, 'inflation') ** Math.max(0, world.season - 2026);
  const raw = 4000 * Math.exp((q - 38) / 5.6) * inflation;
  const capped = raw > 3_500_000 ? 3_500_000 + (raw - 3_500_000) * 0.15 : raw;
  return tidy(Math.min(capped, 6_000_000 * inflation));
}

export function tidy(n: number): number {
  const step = n >= 1_000_000 ? 50_000 : n >= 100_000 ? 10_000 : n >= 10_000 ? 1_000 : 100;
  return Math.max(0, Math.round(n / step) * step);
}

/** What he would ask this school for: lower levels simply don't have the money. */
export function askingPrice(world: World, p: Player, t: Team): number {
  const rules = ruleSetFor(world, t);
  const v = marketValue(world, p);
  if (rules.schoolPay) return v;
  return tidy(v * rules.outside * (t.level === 'D1' ? 0.7 : 1));
}

// ---------------- budgets (8.02, 8.03) ----------------

/** The share of the school's revenue pool the AD gives basketball. */
export function shareBudget(world: World, t: Team): number {
  const rules = ruleSetFor(world, t);
  if (!rules.schoolPay) return 0;
  const s = world.schools[t.schoolId];
  const football = rules.id === 'd1-power';
  const slice = football ? 0.1 + s.basketballPriority * 0.035 + (t.fanMood - 50) / 1500 : 0.02 + (t.prestige / 100) * 0.1 + s.basketballPriority * 0.006;
  return tidy(revenueCap(world.season, opt(world, 'capGrowth')) * (world.life?.rules.capMult ?? 1) * clamp(slice, 0.01, 0.4));
}

/** What boosters put in through the collective: donors, fan base, winning and the coach's pull. */
export function collectiveBudget(world: World, t: Team): number {
  const rules = ruleSetFor(world, t);
  if (opt(world, 'nilEra') === 0) return 0;
  if (t.level !== 'D1') return tidy(6_000_000 * Math.exp((0.3 * (t.prestige - 90)) / 9) * rules.outside * 0.4);
  const s = world.schools[t.schoolId];
  const hc = world.coaches[t.headCoachId];
  const wealth = t.boosterIds.reduce((a, id) => a + (world.admins[id]?.wealth ?? 0), 0);
  const base = 13_500_000 * Math.exp((0.3 * (t.prestige - 90)) / 5.6) * opt(world, 'inflation') ** Math.max(0, world.season - 2026);
  return tidy(base * (0.7 + s.fanBase * 0.08) * (0.75 + t.fanMood / 200) * (0.85 + ((hc?.skills.networking ?? 10) / 20) * 0.3) + Math.min(wealth, base) * 0.15) * stateEdge(world, t) + nilExtra(world, t);
}

export function totalBudget(world: World, t: Team): number {
  if (t.program) return t.program.money.share + t.program.money.collective;
  return shareBudget(world, t) + collectiveBudget(world, t);
}

/** Money promised for this season or the next. */
export function committedMoney(world: World, t: Team, when: 'now' | 'next', source?: Contract['source'], promised?: number): number {
  let sum = 0;
  const add = (c?: Contract) => { if (c && c.teamId === t.id && !c.rejected && (!source || c.source === source)) sum += c.amount + (when === 'now' ? c.paid ?? 0 : 0); };
  if (when === 'now') { for (const id of t.playerIds) add(world.players[id]?.contract); return sum; }
  for (const id of t.playerIds) {
    const p = world.players[id];
    if (!p || p.draft?.staying || (p.recruit?.kind === 'portal' && !p.recruit.withdrew)) continue;
    if (p.nextContract) add(p.nextContract);
    else if (p.contract && p.contract.years > 1) add(p.contract);
  }
  // Commitments, unless the caller already added them up.
  if (promised !== undefined) return sum + promised;
  for (const p of commitsOf(world, t.id)) add(p.nextContract);
  return sum;
}

export function commitsOf(world: World, teamId: string): Player[] {
  const out: Player[] = [];
  for (const p of Object.values(world.players)) if (p.recruit?.to === teamId) out.push(p);
  return out;
}

/** Room left in words (8.21): the GM never says a number. */
export function budgetWords(world: World, t: Team, when: 'now' | 'next'): string {
  const total = totalBudget(world, t);
  const left = total - committedMoney(world, t, when);
  if (total <= 0) return 'There is no player money here. We sell the scholarship, the minutes and the fit.';
  const f = left / total;
  if (f < -0.1) return 'We are over. If everybody cashes these checks, the athletic department has a problem.';
  if (f < 0.03) return 'We are tapped out. Any new money means somebody else takes less.';
  if (f < 0.12) return 'There is a little left, enough for a bench piece.';
  if (f < 0.28) return 'We have room for one more solid player.';
  if (f < 0.5) return 'There is real money left. One big piece or a couple of rotation players.';
  if (f < 0.8) return 'Most of the money is still in the bank.';
  return 'We have barely spent anything. The whole market is open to us.';
}

// ---------------- agents (8.17) ----------------

export type AgentKind = 'shopper' | 'loyal' | 'greedy' | 'straight';
export interface Agent { name: string; kind: AgentKind }
const AGENT_FIRST = ['Darren', 'Mitch', 'Leon', 'Carla', 'Victor', 'Andre', 'Renee', 'Todd', 'Marcus', 'Gina', 'Phil', 'Omar', 'Tasha', 'Neil', 'Curtis', 'Dana'];
const AGENT_LAST = ['Whitlock', 'Baines', 'Castellano', 'Drury', 'Feldman', 'Okafor', 'Pruitt', 'Rosales', 'Sandoval', 'Tillman', 'Voss', 'Yarbrough', 'Keane', 'Lowery', 'Marsh', 'Bettencourt'];

/** Players worth enough hire an agent. The same player always has the same one. */
export function agentOf(world: World, p: Player): Agent | null {
  if (marketValue(world, p) < 120_000) return null;
  const h = hashString(`agent:${p.id}`);
  // A few dozen agents handle the whole market, so names come back.
  const slot = h % 40;
  const a = hashString(`agent-name:${slot}`);
  return { name: `${AGENT_FIRST[a % AGENT_FIRST.length]} ${AGENT_LAST[(a >>> 8) % AGENT_LAST.length]}`, kind: (['shopper', 'loyal', 'greedy', 'straight'] as const)[slot % 4] };
}
export const agentWords: Record<AgentKind, string> = {
  shopper: 'shops every offer around the country',
  loyal: 'cares about the right fit and keeps his word',
  greedy: 'always wants one more bump',
  straight: 'gives you a number and means it',
};

/** What the agent asks for on top of the market. */
export function agentMarkup(a: Agent | null): number {
  return a ? { shopper: 1.1, loyal: 0.95, greedy: 1.22, straight: 1 }[a.kind] : 1;
}

// ---------------- contracts and the clearinghouse (8.04, 8.06, 8.20) ----------------

export interface ContractTerms { amount: number; years: number; buyout: number; clawback: boolean; exit?: number; bonuses?: ContractBonus[]; source: Contract['source'] }

export const BONUSES: Record<BonusKind, { label: string; text: string }> = {
  starts: { label: 'Starts 20 games', text: 'starting 20 games' },
  points: { label: 'Averages 12 points', text: 'averaging 12 points' },
  league: { label: 'Makes an all-league team', text: 'making an all-league team' },
  tourney: { label: 'Team makes the national tournament', text: 'the team making the national tournament' },
  grades: { label: 'Keeps a 3.0 GPA', text: 'keeping a 3.0 GPA' },
};
/** Most schools write bonuses out of deals for players on student visas, who can't be paid for performance. */
export const canHaveBonuses = (p: Player) => p.hometown.country === 'USA';

/** What a player thinks his incentives are worth. He believes in himself a little more than he should. */
function bonusValue(p: Player, t: Team, bonuses: ContractBonus[] | undefined): number {
  const odds: Record<BonusKind, number> = { starts: 0.5, points: 0.35, league: 0.15, tourney: clamp(t.prestige / 130, 0.1, 0.7), grades: clamp(0.95 - p.academicRisk * 0.045, 0.1, 0.9) };
  return (bonuses ?? []).reduce((a, b) => a + b.amount * Math.min(0.95, odds[b.kind] * (1 + p.personality.ego * 0.02)), 0) * 0.85;
}
/** A recruit's view of an offer in one yearly number. */
export const offerWorth = (p: Player, t: Team, pay: number, terms: Suitor['terms']): number =>
  !terms ? pay : Math.max(0, pay + bonusValue(p, t, terms.bonuses) - Math.max(0, terms.buyout - pay * 0.25) * 0.12 - (terms.exit ?? 0) * 0.2);

/** How likely he says yes to these terms, before how he feels about you. 1 is a fair deal. */
export function termsAppeal(world: World, p: Player, t: Team, c: ContractTerms): number {
  const ask = Math.max(1, askingPrice(world, p, t) * agentMarkup(agentOf(world, p)));
  let v = c.amount / ask;
  v -= clamp(c.buyout / Math.max(1, c.amount) - 0.25, 0, 1.5) * 0.25;
  if (c.clawback) v -= 0.05;
  v -= clamp((c.exit ?? 0) / Math.max(1, c.amount), 0, 1) * 0.22;
  if (canHaveBonuses(p)) v += bonusValue(p, t, c.bonuses) / ask;
  // A second year is security for a role player and a trap for a rising one.
  if (c.years > 1) v += p.potential - overall(p.ratings, p.position) > 10 ? -0.06 * (c.years - 1) : 0.04 * (c.years - 1);
  return v;
}

/** The clearinghouse compares an outside deal with the market (8.06). */
export function clearinghouseOdds(world: World, p: Player, t: Team, amount: number, heat: number): number {
  if (!ruleSetFor(world, t).clearinghouse || amount < 15_000) return 1;
  const ratio = amount / Math.max(5000, marketValue(world, p));
  const strict = world.life?.rules.clearinghouse === 'strict';
  const slider = opt(world, 'clearinghouse');
  if (slider === 0) return 1;
  return clamp((strict ? 0.96 : 1.02) - (Math.max(0, ratio - (strict ? 0.9 : 1)) * (strict ? 1.15 : 0.75) + heat / 400) * slider, 0.05, 0.98);
}

export function makeContract(world: World, p: Player, t: Team, terms: ContractTerms, day: string, rng: Rng, addDays: (d: string, n: number) => string): Contract {
  const c: Contract = { teamId: t.id, amount: tidy(terms.amount), years: terms.years, buyout: tidy(terms.buyout), source: terms.source };
  if (terms.clawback) c.clawback = true;
  if (terms.exit) c.exit = tidy(terms.exit);
  const bonuses = canHaveBonuses(p) ? (terms.bonuses ?? []).filter((b) => b.amount > 0) : [];
  if (bonuses.length) c.bonuses = bonuses.map((b) => ({ ...b, amount: tidy(b.amount) }));
  if (terms.source === 'collective' && ruleSetFor(world, t).clearinghouse && c.amount >= 15_000) c.review = { until: addDays(day, rng.int(1, 9)) };
  return c;
}

/** Contract an AI school would write: near market, within its means. */
export function aiPay(world: World, p: Player, t: Team, rng: Rng): number {
  const ask = askingPrice(world, p, t);
  const cap = totalBudget(world, t) * 0.24;
  return tidy(Math.min(ask * opt(world, 'rivals') * clamp(rng.normal(0.98, 0.14), 0.6, 1.5), cap));
}

/** Give a program its pay sheet: every rotation player at a paying school is on a deal. */
export function initContracts(world: World, t: Team, rng: Rng): void {
  if (t.level !== 'D1') return;
  const rules = ruleSetFor(world, t);
  const budget = totalBudget(world, t);
  const ps = t.playerIds.map((id) => world.players[id]).filter((p) => p && !p.walkOn && !p.contract);
  if (!ps.length) return;
  const wants = ps.map((p) => askingPrice(world, p, t) * rng.range(0.75, 1.1));
  const scale = Math.min(1, (budget * 0.92) / Math.max(1, wants.reduce((a, b) => a + b, 0)));
  ps.forEach((p, i) => {
    const amount = tidy(wants[i] * scale);
    if (amount < 1000) return;
    const years = p.classYear === 'SR' || p.classYear === 'GR' ? 1 : rng.chance(0.35) ? 2 : 1;
    p.contract = { teamId: t.id, amount, years, buyout: years > 1 ? tidy(amount * rng.range(0.2, 0.5)) : 0, source: rules.schoolPay && rng.chance(0.65) ? 'share' : 'collective' };
  });
}

/** Real endorsements (8.05): fame, market and production. Small for most, silly for a few. */
export function endorsements(world: World, p: Player): number {
  const t = p.teamId ? world.teams[p.teamId] : null;
  return t ? endorsementsAt(world, p, t) : 0;
}
/** What local and national companies would pay him in this town. A big fan base is worth real money. */
export function endorsementsAt(world: World, p: Player, t: Team): number {
  const s = world.schools[t.schoolId];
  const pts = world.seasonState?.playerStats[p.id];
  const ppg = pts && pts[0] ? pts[3] / pts[0] : 0;
  const fame = Math.exp((publicQuality(world, p) - 52) / 6) * (0.6 + s.fanBase * 0.15) * (1 + ppg / 20) * (p.traits.includes('showman') ? 1.5 : 1);
  return tidy(clamp(fame * 5000 * ruleSetFor(world, t).outside, 0, 900_000));
}

export function freshMoney(world: World, t: Team): ProgramState['money'] {
  return { year: world.season, share: shareBudget(world, t), collective: collectiveBudget(world, t), asked: {} };
}
