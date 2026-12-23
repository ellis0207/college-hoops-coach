import { opt } from '../core/options';
import type { RuleChange, World } from '../core/types';
import { Rng } from '../core/rng';
import { STATES } from '../gen/geo';
import { addDays } from '../season/calendar';
import { tell } from '../media/state';
import { applyLimits, ensureLife } from './state';

/**
 * Rule changes, court rulings and laws (1.20, 8.22). Nothing is scripted: most years nothing happens, and when
 * something does it is argued about for months, voted on, and starts the next season at the earliest.
 */

interface RuleIdea {
  id: string;
  kind: 'game' | 'roster' | 'legal' | 'state';
  weight: number;
  /** Chance it passes once it is on the table. */
  pass: number;
  when: (w: World) => boolean;
  title: (d: Record<string, string>) => string;
  proposal: string;
  passed: string;
  failed: string;
  text: (d: Record<string, string>) => string;
  apply: (w: World, d: Record<string, string>) => void;
}

const R = (w: World) => ensureLife(w).rules;
const allD1 = (w: World) => { for (const t of Object.values(w.teams)) if (t.level === 'D1') applyLimits(w, t); };

export const RULE_IDEAS: RuleIdea[] = [
  { id: 'shot-24', kind: 'game', weight: 3, pass: 0.55, when: (w) => R(w).shotClock === 30, title: () => 'A 24-second shot clock', proposal: 'The rules committee will vote on matching the pro shot clock. Supporters want more possessions. Coaches who like to grind are not among them.', passed: 'The shot clock drops from 30 seconds to 24. Every playbook in the country just got shorter.', failed: 'The committee kept the shot clock at 30 seconds. The idea will be back.', text: () => 'The shot clock is 24 seconds.', apply: (w) => { R(w).shotClock = 24; } },
  { id: 'shot-30', kind: 'game', weight: 1.4, pass: 0.45, when: (w) => R(w).shotClock === 24, title: () => 'A return to the 30-second shot clock', proposal: 'Scoring is up and good offense is down, according to the coaches pushing to bring back the longer clock.', passed: 'The 30-second shot clock is back.', failed: 'The 24-second clock stays.', text: () => 'The shot clock is 30 seconds.', apply: (w) => { R(w).shotClock = 30; } },
  { id: 'advance', kind: 'game', weight: 2, pass: 0.45, when: (w) => !R(w).advance, title: () => 'Moving the ball up after a late timeout', proposal: 'The women\'s game and the pros already let a team start in the frontcourt after a timeout in the last minute. The men\'s committee will vote on joining them.', passed: 'In the last minute, a timeout now moves the ball to the frontcourt. No lead is quite as safe as it was.', failed: 'Men\'s teams will keep going the length of the floor. Heaves from 70 feet live on.', text: () => 'A timeout in the last minute moves the ball to the frontcourt.', apply: (w) => { R(w).advance = true; } },
  { id: 'four-years', kind: 'roster', weight: 2, pass: 0.4, when: (w) => R(w).seasons === 5, title: () => 'Back to four seasons of eligibility', proposal: 'A group of presidents wants to end the fifth season. Players already in college would keep it.', passed: 'New Division I freshmen will get four seasons instead of five. Players already enrolled keep all five, so the change will take years to work through.', failed: 'Five seasons in five years survives.', text: () => 'Division I players who enroll now get four seasons.', apply: (w) => { R(w).seasons = 4; } },
  { id: 'five-years', kind: 'roster', weight: 2, pass: 0.6, when: (w) => R(w).seasons === 4, title: () => 'The fifth season returns', proposal: 'Players and their lawyers want the fifth year back, and the courts have been listening.', passed: 'Division I players get five seasons again, including everyone already in school.', failed: 'Four seasons it is, for now.', text: () => 'Division I players get five seasons.', apply: (w) => { R(w).seasons = 5; for (const p of Object.values(w.players)) delete p.maxSeasons; } },
  { id: 'roster-up', kind: 'roster', weight: 2, pass: 0.5, when: (w) => R(w).rosterD1 <= 15, title: () => 'Bigger Division I rosters', proposal: 'Coaches want two more roster spots. Athletic directors want to know who is paying for them.', passed: 'Division I teams can carry 17 players, all of them on scholarship.', failed: 'The roster limit stays where it is.', text: () => 'Division I rosters are capped at 17.', apply: (w) => { R(w).rosterD1 = 17; allD1(w); } },
  { id: 'roster-down', kind: 'roster', weight: 1.6, pass: 0.45, when: (w) => R(w).rosterD1 >= 15, title: () => 'Smaller Division I rosters', proposal: 'A cost-cutting plan would trim Division I rosters to 14 players.', passed: 'Division I rosters shrink to 14. Somebody at every school is about to lose a spot.', failed: 'Rosters will not shrink. Walk-ons everywhere can relax.', text: () => 'Division I rosters are capped at 14.', apply: (w) => { R(w).rosterD1 = 14; allD1(w); } },
  { id: 'cap-up', kind: 'legal', weight: 3, pass: 0.6, when: (w) => R(w).capMult < 1.5, title: () => 'A reset of the revenue-sharing cap', proposal: 'Lawyers for the players say the revenue numbers behind the cap are out of date. A judge agreed to hear them.', passed: 'The cap on what schools can pay players jumps by a fifth. The richest departments will spend all of it.', failed: 'The judge left the cap formula alone.', text: () => 'The revenue-sharing cap was reset upward.', apply: (w) => { R(w).capMult *= 1.2; } },
  { id: 'cap-down', kind: 'legal', weight: 1.3, pass: 0.35, when: (w) => R(w).capMult > 0.85, title: () => 'A lower cap on player pay', proposal: 'Athletic departments are losing money, and a group of them wants the cap on player pay cut.', passed: 'The cap on what schools can pay players drops by about an eighth.', failed: 'The cap stays. The losses will too.', text: () => 'The revenue-sharing cap was cut.', apply: (w) => { R(w).capMult *= 0.88; } },
  { id: 'house-off', kind: 'legal', weight: 2, pass: 0.4, when: (w) => R(w).clearinghouse !== 'off', title: () => 'A court challenge to the clearinghouse', proposal: 'A federal judge will decide whether anyone may review the outside deals players sign.', passed: 'The court shut the clearinghouse down. Outside deals no longer need anyone\'s approval, and boosters noticed before lunch.', failed: 'The clearinghouse survived. Outside deals still get reviewed.', text: () => 'Outside deals are no longer reviewed.', apply: (w) => { R(w).clearinghouse = 'off'; } },
  { id: 'house-strict', kind: 'legal', weight: 1.8, pass: 0.5, when: (w) => R(w).clearinghouse !== 'strict' && !R(w).federal, title: () => 'A tougher clearinghouse', proposal: 'The conferences want a stronger clearinghouse with the power to subpoena booster groups.', passed: 'The clearinghouse has real teeth now. Deals above market will have a hard time.', failed: 'The plan for a tougher clearinghouse fell apart over who would run it.', text: () => 'The clearinghouse is strict about outside deals.', apply: (w) => { R(w).clearinghouse = 'strict'; } },
  { id: 'federal', kind: 'legal', weight: 1.4, pass: 0.22, when: (w) => !R(w).federal, title: () => 'A national college sports law', proposal: 'Congress is debating a single set of rules for paying college athletes. It has been debating it for years.', passed: 'One national law now covers player pay. State laws no longer matter, and the clearinghouse is back in business.', failed: 'The bill died in committee, which surprised nobody.', text: () => 'A national law sets the rules on player pay.', apply: (w) => { R(w).federal = true; if (R(w).clearinghouse === 'off') R(w).clearinghouse = 'on'; } },
  { id: 'state', kind: 'state', weight: 4, pass: 0.65, when: (w) => !R(w).federal && Object.keys(R(w).states).length < 12, title: (d) => `${d.name} rewrites its NIL law`, proposal: 'The bill would let schools help donors arrange deals and would block outside groups from punishing them for it.', passed: 'The new state law gives its schools more room to spend on players than their neighbors have.', failed: 'The bill ran out of time in the state senate.', text: (d) => `Schools in ${d.name} have looser rules on outside money.`, apply: (w, d) => { R(w).states[d.code] = 1.22; } },
];

const inline = (c: RuleChange) => `${c.title[0].toLowerCase()}${c.title.slice(1)}`;
export const ruleIdea = (id: string) => RULE_IDEAS.find((x) => x.id === id);

/** Rules in force that differ from today's, in words. */
export const activeRules = (world: World): string[] => (world.life?.changes ?? []).filter((c) => c.status === 'active').map((c) => ruleIdea(c.rule)?.text(c.data ?? {}) ?? c.text);

export function propose(world: World, idea: RuleIdea, day: string, rng: Rng): RuleChange {
  const life = ensureLife(world);
  const st = rng.pick(STATES.filter((s) => s.talent >= 0.8 && !life.rules.states[s.code]));
  const data: Record<string, string> = idea.kind === 'state' ? { code: st.code, name: st.name } : {};
  const c: RuleChange = { id: life.nextId++, rule: idea.id, title: idea.title(data), text: idea.proposal, data, proposed: day, vote: addDays(day, rng.int(35, 120)), season: 0, status: 'proposed' };
  life.changes.push(c);
  tell(world, { scope: 'national', topic: 'league', big: idea.kind !== 'state', title: idea.kind === 'state' ? `${st.name} lawmakers take up a new NIL bill` : `On the table: ${inline(c)}`, body: idea.proposal, teamIds: [] });
  return c;
}

export function rulesDay(world: World, day: string): void {
  const life = ensureLife(world);
  const rng = new Rng(`rules:${world.seed}:${day}`);
  for (const c of life.changes) {
    if (c.status !== 'proposed' || c.vote > day) continue;
    const idea = ruleIdea(c.rule);
    const ok = !!idea && idea.when(world) && rng.chance(idea.pass);
    c.status = ok ? 'passed' : 'failed';
    // Too late in the year to change the coming season.
    c.season = world.season + (day.slice(5) > '05-20' && day.slice(5) < '07-01' ? 2 : 1);
    if (!idea) continue;
    c.text = ok ? idea.passed : idea.failed;
    tell(world, { scope: 'national', topic: 'league', big: ok, inbox: ok, title: idea.kind === 'state' ? (ok ? c.title : `${c.data?.name}'s NIL bill dies`) : ok ? `It passed: ${inline(c)}` : `${c.title}: the answer is no`, body: ok ? `${idea.passed} It starts with the ${c.season}-${String((c.season + 1) % 100).padStart(2, '0')} season.` : idea.failed, teamIds: [] });
  }
  if (Number(day.slice(8)) !== 1 || life.changes.some((c) => c.status === 'proposed')) return;
  const pace = opt(world, 'ruleChanges');
  const rate: Record<RuleIdea['kind'], number> = { game: 0.007, roster: 0.009, legal: 0.013, state: 0.018 };
  for (const kind of rng.shuffle(['game', 'roster', 'legal', 'state'] as RuleIdea['kind'][])) {
    if (!rng.chance(rate[kind] * pace)) continue;
    // Something settled in the last few years is left alone.
    const recent = new Set(life.changes.filter((c) => c.proposed > addDays(day, -1100) && c.rule !== 'state').map((c) => c.rule));
    const ideas = RULE_IDEAS.filter((x) => x.kind === kind && !recent.has(x.id) && x.when(world));
    if (ideas.length) { propose(world, rng.weighted(ideas, ideas.map((x) => x.weight)), day, rng); return; }
  }
}

/** July 1: whatever passed starts now. Call with the new season already set. */
export function rulesNewYear(world: World): void {
  const life = ensureLife(world);
  for (const c of life.changes) {
    if (c.status !== 'passed' || c.season > world.season) continue;
    const idea = ruleIdea(c.rule);
    c.status = 'active';
    idea?.apply(world, c.data ?? {});
    // A rule that replaces an older one takes it off the books.
    const undo: Record<string, string[]> = { 'shot-24': ['shot-30'], 'shot-30': ['shot-24'], 'four-years': ['five-years'], 'five-years': ['four-years'], 'roster-up': ['roster-down'], 'roster-down': ['roster-up'], 'house-off': ['house-strict'], 'house-strict': ['house-off'], federal: ['state', 'house-off'] };
    for (const o of life.changes) if (o !== c && o.status === 'active' && undo[c.rule]?.includes(o.rule)) o.status = 'replaced';
    tell(world, { scope: 'national', topic: 'league', title: c.rule === 'state' ? `${c.data?.name}'s new NIL law takes effect` : `New this season: ${inline(c)}`, body: idea?.text(c.data ?? {}) ?? '', teamIds: [], inbox: true });
  }
  if (life.changes.length > 80) life.changes = life.changes.filter((c) => c.status !== 'failed' && c.status !== 'replaced').slice(-80);
}
