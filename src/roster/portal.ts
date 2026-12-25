import { opt } from '../core/options';
import type { Contract, Player, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { overall } from '../gen/player';
import { addDays, dayKey, seasonCalendar } from '../season/calendar';
import { notify } from '../season/inbox';
import { addHeat } from '../league/ncaa';
import { agentOf, askingPrice, commitsOf, endorsements, makeContract, marketValue, publicQuality, teamQuality, termsAppeal, tidy, totalBudget, type ContractTerms } from './market';
import { moraleOf } from './morale';
import { ensureProgram, pushTalk, type ActionResult } from './program';
import { isLeaving, nm, openFile, rumor, type Market } from './recruiting';
import { eligibilityDone, ruleSetFor } from './rules';
import { stayOdds } from '../career/effects';

/** The transfer portal, retention and disputes (8.08-8.13, 8.15, 8.18, 8.24). */

/** Chance a player leaves when the window opens. Hidden. */
export function entryOdds(world: World, p: Player, t: Team): number {
  if (eligibilityDone(p, t.level) || p.draft?.staying) return 0;
  const base = { D1: 0.22, D2: 0.1, NAIA: 0.11, D3: 0.05, JUCO: 0.08 }[t.level];
  let v = base + (52 - moraleOf(world, p)) * 0.0085;
  // Players who have outgrown their level hear from bigger programs (8.24).
  const outgrown = publicQuality(world, p) + 3 - teamQuality(t);
  if (outgrown > 4) v += (outgrown - 4) * 0.028;
  const ask = askingPrice(world, p, t);
  const deal = p.nextContract ?? (p.contract && p.contract.years > 1 ? p.contract : undefined);
  if (marketValue(world, p) > 60_000) {
    const pay = (deal && !deal.rejected ? deal.amount : 0) + (endorsements(world, p) - 8_000) * 0.5;
    v += clamp(0.2 - (pay / Math.max(1, Math.max(ask, marketValue(world, p) * 0.6))) * 0.25, -0.08, 0.2) * (p.motivations.money / 6);
  }
  if (deal) v -= 0.12 + clamp(deal.buyout / Math.max(1, deal.amount), 0, 1) * 0.12 * opt(world, 'buyouts');
  // Money he would leave on the table just for putting his name in (8.04).
  const held = p.nextContract ?? p.contract;
  if (held?.exit) v -= clamp(held.exit / Math.max(1, held.amount), 0, 1) * 0.16 * opt(world, 'buyouts');
  if (p.classYear === 'SR') v += 0.08;
  v -= (p.personality.loyalty - 10) * 0.012;
  if (p.walkOn) v *= 0.5;
  if (t.program) v += ((t.program.rel[p.id] ?? 50) - 50) * -0.003 + stayOdds(world, t);
  // A new coach means a new look at everything (8.08).
  if (t.coachLeft && t.coachLeft >= addDays(dayKey(world.date), -45)) v += 0.12;
  return clamp(v, 0.01, 0.92);
}

/** Senior year is up: will he use his fifth season (8.14, 9.09)? AI teams settle this after the title game. */
export function settleSeniors(world: World, rng: Rng): void {
  for (const t of Object.values(world.teams)) {
    if (t.level !== 'D1') continue;
    const avg = t.playerIds.reduce((a, id) => { const p = world.players[id]; return a + (p ? overall(p.ratings, p.position) : 0); }, 0) / Math.max(1, t.playerIds.length);
    for (const id of t.playerIds) {
      const p = world.players[id];
      if (!p || p.classYear !== 'SR' || p.returning !== undefined) continue;
      const odds = clamp(0.62 + (overall(p.ratings, p.position) - avg) * 0.03 + (moraleOf(world, p) - 55) * 0.004 - (p.walkOn ? 0.45 : 0), 0.05, 0.93);
      p.returning = rng.chance(odds);
    }
  }
}

export function enterPortal(m: Market, p: Player): void {
  const { world, day, rng } = m;
  const t = world.teams[p.teamId!];
  const held = p.contract?.exit ?? 0;
  delete p.nextContract;
  const q = publicQuality(world, p);
  openFile(m, p, 'portal', q + (t.level === 'D1' || q > 42 ? 2.2 : -0.5), addDays(day, rng.int(4, p.stars >= 4 || q > 58 ? 16 : 32)));
  p.recruit!.entered = day;
  if (t.level === 'D1' || q > 46) world.roster!.portal.moves.push({ id: p.id, name: nm(p), position: p.position, from: t.id, day, value: marketValue(world, p), stars: p.stars });
  if (t.program) {
    const deal = p.contract && p.contract.years > 1 ? p.contract : null;
    notify(world.seasonState!, world.date, { kind: 'portal', teamId: t.id, title: `${nm(p)} enters the transfer portal`, body: `${reasonForLeaving(world, p, t)}${deal ? ' He has time left on his contract, so there is a buyout to deal with.' : ''}${held ? ` The portal penalty in his deal keeps $${held.toLocaleString()} in the program.` : ''}` });
    if (held) { t.program.money.collective += held; delete p.contract!.exit; }
    if (deal && deal.buyout > 0) pushTalk(t.program, { topic: 'buyout', playerId: p.id, day, data: { buyout: deal.buyout } });
  }
}

function reasonForLeaving(world: World, p: Player, t: Team): string {
  const line = world.seasonState?.playerStats[p.id];
  const mpg = line && line[0] ? line[2] / 60 / line[0] : 0;
  if (publicQuality(world, p) > teamQuality(t) + 2) return 'Bigger programs have been circling, and he wants to see what is out there.';
  if (mpg < 12) return 'He wants a bigger role than he had here.';
  if (p.motivations.money >= 7) return 'His camp thinks there is more money on the market.';
  if (p.motivations.closeToHome >= 8) return 'He wants to be closer to home.';
  return '"I am thankful for my time here," he wrote, over a picture of the arena.';
}

/** Opening day and the two weeks after: most entries come early. */
export function portalDay(m: Market, first: boolean): void {
  const { world, rng, day } = m;
  const cal = seasonCalendar(world.season);
  const left = Math.max(1, (Date.parse(cal.portalCloses) - Date.parse(day)) / 86_400_000 + 1);
  for (const t of m.ladder) {
    for (const id of t.playerIds) {
      const p = world.players[id];
      if (!p || isLeaving(p, t) || (p.recruit && p.recruit.kind !== 'portal') || p.recruit?.withdrew) continue;
      // The full window adds up to the entry odds: half on day one, the rest trickling in.
      const odds = entryOdds(world, p, t);
      if (rng.chance(first ? odds * 0.5 : (odds * 0.55) / Math.max(4, left))) enterPortal(m, p);
    }
  }
}

/** Recruiting over the end of your own bench: the weakest returning player is told to look around (8.10). */
export function clearSpot(m: Market, teamId: string, incoming: Player): boolean {
  const { world } = m;
  const t = world.teams[teamId];
  if (t.program || incoming.recruit?.kind === 'hs') return false;
  const last = t.playerIds.map((id) => world.players[id]).filter((p) => p && !p.recruit && !isLeaving(p, t)).sort((a, b) => overall(a.ratings, a.position) - overall(b.ratings, b.position))[0];
  if (!last || overall(incoming.ratings, incoming.position) < overall(last.ratings, last.position) + 7) return false;
  enterPortal(m, last);
  m.views.delete(teamId);
  return true;
}

/** Some who find nothing better pull their name out and come back (8.09). */
export function portalWithdrawals(m: Market): void {
  for (const t of m.ladder) for (const id of t.playerIds) {
    const p = m.world.players[id];
    const f = p?.recruit;
    if (!f || f.kind !== 'portal' || f.to || f.withdrew || (f.tries ?? 0) < 2 || !m.rng.chance(0.05)) continue;
    const back = t.playerIds.filter((x) => m.world.players[x] && !isLeaving(m.world.players[x], t)).length + (m.commits.get(t.id) ?? 0);
    if (back >= t.rosterLimit || t.program) continue;
    f.withdrew = true;
  }
}

/** Take back one of your own from the portal. */
export function welcomeBack(world: World, teamId: string, playerId: string): ActionResult {
  const t = world.teams[teamId];
  const p = world.players[playerId];
  const f = p?.recruit;
  if (!f || f.kind !== 'portal' || f.to || p.teamId !== teamId) return { ok: false, text: 'He is not available.' };
  const pr = ensureProgram(world, teamId);
  const rng = new Rng(`back:${world.seed}:${playerId}:${dayKey(world.date)}`);
  if (!rng.chance(clamp(((pr.rel[playerId] ?? 50) - 30) / 80 + (f.tries ?? 0) * 0.15, 0.03, 0.85))) {
    pr.rel[playerId] = Math.max(0, (pr.rel[playerId] ?? 50) - 4);
    return { ok: false, text: 'He appreciates it, but he wants to see this through.' };
  }
  void t;
  f.withdrew = true;
  p.morale = Math.max(p.morale ?? 50, 55);
  world.roster!.portal.moves = world.roster!.portal.moves.filter((x) => x.id !== playerId || x.to);
  return { ok: true, text: 'He is pulling his name out. He is staying.' };
}

// ---------------- retention (8.12) ----------------

/** What a returning player wants to hear before the portal opens. */
export function wantsLine(world: World, p: Player, t: Team): string {
  const a = agentOf(world, p);
  const ask = askingPrice(world, p, t);
  const top = (Object.entries(p.motivations) as [keyof Player['motivations'], number][]).sort((x, y) => y[1] - x[1])[0][0];
  const care: Record<string, string> = {
    playingTime: 'He wants to know his role.', winning: 'He wants to know you can win.', money: 'This is mostly about money.', closeToHome: 'Being near home matters to him.',
    development: 'He wants a plan for his game.', academics: 'He wants to finish his degree here.', prestige: 'He likes the name on the jersey.', coachRelationship: 'It comes down to whether he trusts you.', exposure: 'He wants to be seen.',
  };
  const money = ask >= 3000 ? ` ${a ? `His agent, ${a.name}, has floated` : 'The going rate is'} about ${rumor(ask * (a ? 1.08 : 1), `ask:${p.id}`)} a year.` : '';
  return care[top] + money;
}

/** Put a new deal in front of one of your players (8.04, 8.12). */
export function offerExtension(world: World, teamId: string, playerId: string, terms: ContractTerms): ActionResult {
  const t = world.teams[teamId];
  const p = world.players[playerId];
  const pr = ensureProgram(world, teamId);
  const day = dayKey(world.date);
  if (eligibilityDone(p, t.level)) return { ok: false, text: 'He is out of eligibility.' };
  if (p.recruit?.kind === 'portal' && !p.recruit.withdrew) return { ok: false, text: 'He is in the portal. Try to talk him into coming back first.' };
  if (pr.talks[`deal:${playerId}`] === day) return { ok: false, text: 'You already made him an offer today. Let him think.' };
  pr.talks[`deal:${playerId}`] = day;
  const rng = new Rng(`extend:${world.seed}:${playerId}:${day}`);
  const agent = agentOf(world, p);
  const need = 0.92 - (moraleOf(world, p) - 55) * 0.006 - ((pr.rel[playerId] ?? 50) - 50) * 0.003 - (p.personality.loyalty - 10) * 0.01 + rng.normal(0, 0.05);
  const appeal = termsAppeal(world, p, t, terms);
  const who = agent ? agent.name : p.firstName;
  if (appeal < need) {
    p.morale = clamp(moraleOf(world, p) - (appeal < need - 0.3 ? 7 : 2), 0, 100);
    const gap = need - appeal;
    return { ok: false, text: gap > 0.45 ? `${who} laughed at that number.` : gap > 0.18 ? `${who} says it needs to be a good deal more.` : `${who} says you are close, but not there.` };
  }
  p.nextContract = makeContract(world, p, t, terms, day, rng, addDays);
  if (p.classYear === 'SR') p.returning = true;
  p.morale = clamp(moraleOf(world, p) + 8 + Math.min(12, Math.max(0, appeal - need) * 20), 0, 100);
  pr.rel[playerId] = clamp((pr.rel[playerId] ?? 50) + 4, 0, 100);
  return { ok: true, text: `${p.firstName} signed. ${terms.source === 'collective' && p.nextContract.review ? 'The collective deal now goes to the clearinghouse.' : 'It takes effect July 1.'}` };
}

/** Staff do the same job when you leave it to them, for you and for every AI program. */
export function staffExtensions(world: World, t: Team, rng: Rng): void {
  const mine = !!t.program;
  const budget = totalBudget(world, t);
  // AI programs keep some money back for the portal.
  let left = budget * (mine ? 0.96 : 0.78) - commitsOfPay(world, t);
  const back = t.playerIds.map((id) => world.players[id]).filter((p) => p && !isLeaving(p, t)).sort((a, b) => overall(b.ratings, b.position) - overall(a.ratings, a.position));
  const kept: string[] = [];
  for (const p of back) {
    const deal = p.nextContract ?? (p.contract && p.contract.years > 1 ? p.contract : undefined);
    if (deal) { left -= deal.amount; continue; }
    const ask = askingPrice(world, p, t);
    if (ask < 1000 || p.walkOn) continue;
    const amount = tidy(Math.min(ask * rng.range(0.8, 1.08), left * 0.45));
    if (amount < ask * 0.5 || amount < 1000) continue;
    left -= amount;
    const school = ruleSetFor(world, t).schoolPay;
    const c: Contract = { teamId: t.id, amount, years: rng.chance(0.3) ? 2 : 1, buyout: rng.chance(0.35) ? tidy(amount * 0.3) : 0, source: school && rng.chance(0.65) ? 'share' : 'collective' };
    p.nextContract = c;
    if (mine) { kept.push(nm(p)); p.morale = clamp(moraleOf(world, p) + 5, 0, 100); }
  }
  if (mine && kept.length) notify(world.seasonState!, world.date, { kind: 'money', teamId: t.id, title: `The staff re-signed ${kept.length} ${kept.length === 1 ? 'player' : 'players'}`, body: `New deals for next season: ${kept.join(', ')}.` });
}

const commitsOfPay = (world: World, t: Team) => (t.program ? commitsOf(world, t.id).reduce((a, p) => a + (p.nextContract?.amount ?? 0), 0) : 0);

// ---------------- tampering (8.13, 8.24) ----------------

/** Reach out to a player on someone else's roster. Against the rules, and common. */
export function tamper(world: World, teamId: string, playerId: string): ActionResult {
  const pr = ensureProgram(world, teamId);
  const p = world.players[playerId];
  const from = p.teamId ? world.teams[p.teamId] : null;
  if (!from || from.id === teamId || p.recruit) return { ok: false, text: 'There is nothing to tamper with here.' };
  const day = dayKey(world.date);
  if ((pr.talks[`tamper:${playerId}`] ?? '') > addDays(day, -14)) return { ok: false, text: 'You already sent word this month. Any more and people will talk.' };
  pr.talks[`tamper:${playerId}`] = day;
  const rng = new Rng(`tamper:${world.seed}:${playerId}:${day}`);
  addHeat(world.teams[teamId], 9);
  pr.rel[playerId] = clamp((pr.rel[playerId] ?? 5) + 14, 0, 100);
  if (rng.chance(0.07 + p.personality.loyalty * 0.008)) {
    addHeat(world.teams[teamId], 12); pr.trust = Math.max(0, pr.trust - 3);
    return { ok: false, text: `He told his coach. ${world.schools[from.id].short} is furious and has called your athletic director.` };
  }
  p.morale = clamp(moraleOf(world, p) - rng.range(8, 20), 0, 100);
  return { ok: true, text: 'A friend of a friend passed the message along. "He is listening," they said.' };
}

/** Rivals do it to you (8.13): once a week in late winter and the retention window. */
export function rivalsTamper(world: World, t: Team, m: Market): void {
  for (const id of t.playerIds) {
    const p = world.players[id];
    if (!p || isLeaving(p, t) || p.nextContract) continue;
    const pull = publicQuality(world, p) + 3 - teamQuality(t);
    if (!m.rng.chance(clamp(0.008 + pull * 0.006, 0, 0.06))) continue;
    p.morale = clamp(moraleOf(world, p) - m.rng.range(4, 11), 0, 100);
    notify(world.seasonState!, world.date, { kind: 'portal', teamId: t.id, title: `Someone is in ${nm(p)}'s ear`, body: `Your staff hears that a bigger program has let him know there is a spot and ${rumor(marketValue(world, p) * 1.15, `tmp:${p.id}:${m.day}`)} waiting for him. It might be time to sit down with him about next season.` });
  }
}

// ---------------- buyout disputes (8.18) ----------------

export type DisputeChoice = 'waive' | 'settle' | 'sue';

export function resolveDispute(world: World, t: Team, p: Player, buyout: number, how: DisputeChoice): string {
  const pr = t.program!;
  const rng = new Rng(`dispute:${world.seed}:${p.id}`);
  const name = nm(p);
  if (how === 'waive') {
    pr.trust = clamp(pr.trust + 4, 0, 100);
    return `You let ${name} go without a fight. Agents noticed, and so did recruits.`;
  }
  if (how === 'settle') {
    const got = tidy(buyout * Math.min(1, rng.range(0.35, 0.7) * opt(world, 'buyouts')));
    if (!got) return 'They offered nothing, and no court would make them. The program let it go.';
    pr.money.collective += got;
    return `Both sides settled. The program gets back $${got.toLocaleString()} to spend, and nobody ends up in court.`;
  }
  pr.trust = clamp(pr.trust - 9, 0, 100);
  if (rng.chance(0.5 * opt(world, 'buyouts'))) { pr.money.collective += buyout; return `A judge sided with the school, and the full $${buyout.toLocaleString()} came back. The headlines were ugly, and other players' agents are asking questions.`; }
  return `The case fell apart. You recovered nothing, and "School sues its own player" ran for a week.`;
}

/** Winners and losers (8.15). */
export function portalLedger(world: World): { teamId: string; in: number; out: number; net: number }[] {
  const by = new Map<string, { in: number; out: number; net: number }>();
  const get = (id: string) => by.get(id) ?? by.set(id, { in: 0, out: 0, net: 0 }).get(id)!;
  for (const x of world.roster?.portal.moves ?? []) {
    const v = Math.log(1 + x.value / 5000);
    const o = get(x.from); o.out++; o.net -= v;
    if (x.to) { const i = get(x.to); i.in++; i.net += v; }
  }
  return [...by].map(([teamId, r]) => ({ teamId, ...r })).sort((a, b) => b.net - a.net);
}



