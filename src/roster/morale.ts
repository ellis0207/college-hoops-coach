import type { Player, Team, World } from '../core/types';
import { clamp } from '../core/rng';
import { overall } from '../gen/player';
import { recordNow } from '../season/standings';
import { askingPrice, endorsements, hash01 } from './market';
import { moraleExtra } from '../career/effects';

/** Morale and chemistry (9.12, 9.13). Hidden 0-100 values; screens use the words at the bottom. */

const EXPECTED_MPG = [32, 31, 29, 27, 25, 20, 16, 12, 8, 5, 3, 2, 1, 0, 0, 0, 0, 0];

export interface MoraleRead { value: number; reasons: { text: string; weight: number }[] }

/** Where his mood is heading, and why. Works for any team; yours adds trust and promises on top. */
export function moraleTarget(world: World, p: Player): MoraleRead {
  const reasons: MoraleRead['reasons'] = [];
  const t = p.teamId ? world.teams[p.teamId] : null;
  if (!t) return { value: 55, reasons };
  const st = world.seasonState;
  let v = 58;
  const push = (w: number, good: string, bad: string) => { v += w; if (Math.abs(w) >= 4) reasons.push({ text: w > 0 ? good : bad, weight: w }); };
  const rec = recordNow(world, t.id);
  const gp = rec.w + rec.l;
  if (gp >= 4 && !p.walkOn) {
    const line = st!.playerStats[p.id];
    const mpg = line ? line[2] / 60 / gp : 0;
    const mine = overall(p.ratings, p.position) + (p.personality.ego - 10) * 0.25;
    const better = t.playerIds.reduce((a, id) => { const q = world.players[id]; return a + (q && q.id !== p.id && overall(q.ratings, q.position) > mine ? 1 : 0); }, 0);
    const want = EXPECTED_MPG[Math.min(better, EXPECTED_MPG.length - 1)];
    if (!p.injury && !p.redshirting) push(clamp((mpg - want) * 1.1, -24, 12) * (p.motivations.playingTime / 6), 'He loves his role.', 'He thinks he should be playing more.');
    push((rec.w / gp - 0.5) * 34 * (p.motivations.winning / 6), 'Winning has him in a good mood.', 'The losing is wearing on him.');
  }
  const ask = askingPrice(world, p, t);
  if (ask > 15_000 && !p.walkOn) {
    const pay = p.contract?.teamId === t.id && !p.contract.rejected ? p.contract.amount : 0;
    // Endorsement money spends the same (8.05), though he does not thank the school for all of it.
    const income = pay + endorsements(world, p) * 0.5;
    push(clamp(Math.log2(Math.max(0.12, (income + ask * 0.02) / ask)) * 7, -16, 7) * (p.motivations.money / 6), 'He feels well paid.', 'He knows what players like him make, and it is more than this.');
    const top = t.playerIds.map((id) => world.players[id]).filter((q) => q && q.id !== p.id && overall(q.ratings, q.position) < overall(p.ratings, p.position) - 2 && (q.contract?.amount ?? 0) > pay * 1.3 && (q.contract?.amount ?? 0) > 20_000);
    if (top.length) push(-3 - p.personality.ego * 0.35, '', 'A teammate he outplays is making more.');
  }
  const pr = t.program;
  if (pr) {
    push(((pr.rel[p.id] ?? 50) - 50) * 0.28, 'He trusts you.', 'You two are not on the same page.');
    push((pr.trust - 70) * 0.18, 'Players here know your word is good.', 'Word is you do not keep promises.');
    if (pr.captains.includes(p.id)) push(5, 'Being captain means a lot to him.', '');
  }
  v += (hash01(`mood:${p.id}`) - 0.5) * 8 + moraleExtra(world, t);
  return { value: clamp(v, 2, 98), reasons: reasons.sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight)) };
}

export function moraleOf(world: World, p: Player): number {
  return p.morale ?? moraleTarget(world, p).value;
}

export function moraleWords(v: number): string {
  if (v >= 80) return 'Loves it here';
  if (v >= 64) return 'Happy';
  if (v >= 48) return 'Fine';
  if (v >= 34) return 'Frustrated';
  if (v >= 18) return 'Unhappy';
  return 'Wants out';
}

/** Hidden 0-100 chemistry target for your team: moods, leaders, egos, captains, time together. */
export function chemistryTarget(world: World, t: Team): number {
  const ps = t.playerIds.map((id) => world.players[id]).filter(Boolean);
  if (!ps.length) return 50;
  const mood = ps.reduce((a, p) => a + moraleOf(world, p), 0) / ps.length;
  const back = ps.filter((p) => p.classYear !== 'FR' && !p.transferredFrom.length).length / ps.length;
  const leaders = Math.min(3, ps.filter((p) => p.personality.leadership >= 15).length);
  const egos = ps.filter((p) => p.personality.ego >= 16).length;
  const heads = ps.filter((p) => p.personality.temperament <= 5).length;
  const caps = (t.program?.captains ?? []).map((id) => world.players[id]).filter(Boolean);
  const cap = caps.reduce((a, p) => a + (p.personality.leadership - 11) * 0.9, 0);
  return clamp(20 + mood * 0.45 + back * 18 + leaders * 4 - egos * 3.5 - heads * 2 + clamp(cap, -10, 12), 2, 98);
}

export function chemistryWords(v: number): string {
  if (v >= 78) return 'This is a tight group. They finish each other\'s sentences.';
  if (v >= 62) return 'They like each other, and it shows on the floor.';
  if (v >= 46) return 'A normal locker room. Nobody is fighting.';
  if (v >= 30) return 'There are cliques, and some eye rolling at practice.';
  return 'The room is fractured. Something has to change.';
}
