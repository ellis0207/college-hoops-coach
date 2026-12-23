import type { Contract, ContractBonus, Player, Team, World } from '../core/types';
import { clamp } from '../core/rng';
import { gpaOf } from './locker';
import { nm } from './recruiting';
import { notify } from '../season/inbox';
import { listText } from './recruiting';

/** Contract incentives (8.04): what they are paid for, and settling up after the season. */

/** Did he earn it? */
export function bonusHit(world: World, p: Player, t: Team, b: ContractBonus): boolean {
  const st = world.seasonState!;
  const l = st.playerStats[p.id];
  const g = l?.[0] ?? 0;
  if (b.kind === 'starts') return (l?.[1] ?? 0) >= 20;
  if (b.kind === 'points') return g >= 15 && l![3] / g >= 12;
  if (b.kind === 'grades') return gpaOf(p) >= 3;
  if (b.kind === 'league') return (world.press?.awards ?? []).some((a) => a.season === world.season && a.scope === t.conferenceId && /team All-/.test(a.award) && a.winners.some((w) => w.id === p.id));
  return Object.values(st.tourneys).some((x) => (x.kind === 'ncaa' || x.kind === 'level-champ') && x.seeds.some((s) => s.teamId === t.id));
}

/** The day after the title game. Pays what was earned out of the program's money, and he remembers it. */
export function settleBonuses(world: World, t: Team): void {
  const pr = t.program;
  if (!pr) return;
  const paid: string[] = [];
  let sum = 0;
  for (const id of t.playerIds) {
    const p = world.players[id];
    const c: Contract | undefined = p?.contract;
    if (!p || !c?.bonuses?.length || c.rejected || c.teamId !== t.id || c.paid !== undefined) continue;
    c.paid = c.bonuses.filter((b) => bonusHit(world, p, t, b)).reduce((a, b) => a + b.amount, 0);
    if (!c.paid) continue;
    sum += c.paid;
    paid.push(nm(p));
    if (p.morale !== undefined) p.morale = clamp(p.morale + 5, 0, 100);
  }
  if (paid.length) notify(world.seasonState!, world.date, { kind: 'money', teamId: t.id, title: `Bonuses come due: $${sum.toLocaleString()}`, body: `${listText(paid)} hit the incentives in ${paid.length === 1 ? 'his contract' : 'their contracts'}. The money counts against this year's budget.` });
}
