import type { World } from '../core/types';
import { clamp } from '../core/rng';
import { me, moveRep } from './state';

/** What your words do to people. Every number here stays hidden. */
export interface Fx {
  fans?: number; players?: number; chem?: number; recruits?: number; ad?: number; ads?: number; media?: number; coaches?: number; national?: number; rivals?: number; security?: number; staff?: number; boosters?: number;
}
export function applyFx(world: World, fx: Fx, k = 1): void {
  const x = me(world);
  if (!x) return;
  const c = world.coaches[x.u.coachId];
  const pr = x.t.program;
  const up = (v: number, d: number) => clamp(v + d * k, 0, 100);
  if (fx.fans) { x.t.fanMood = clamp(x.t.fanMood + fx.fans * 0.4 * k, 5, 95); moveRep(world, 'fans', fx.fans * k); }
  if (fx.players && pr) { pr.trust = up(pr.trust, fx.players * 0.6); for (const id of x.t.playerIds) { const p = world.players[id]; if (p?.morale !== undefined) p.morale = up(p.morale, fx.players * 0.5); } }
  if (fx.chem && pr) pr.chemistry = up(pr.chemistry, fx.chem);
  if (fx.recruits) moveRep(world, 'recruits', fx.recruits * k);
  if (fx.ad) x.u.ad = up(x.u.ad, fx.ad);
  if (fx.ads) moveRep(world, 'ads', fx.ads * k);
  if (fx.media) moveRep(world, 'media', fx.media * k);
  if (fx.coaches) moveRep(world, 'coaches', fx.coaches * k);
  if (fx.rivals) moveRep(world, 'rivals', fx.rivals * k);
  if (fx.national && c) c.reputation = clamp(c.reputation + fx.national * 0.3 * k, 2, 99);
  if (fx.security) x.u.security = up(x.u.security, fx.security);
  if (fx.staff) x.u.staffChemistry = up(x.u.staffChemistry, fx.staff);
  if (fx.boosters) for (const id of Object.keys(x.u.boosters)) x.u.boosters[id] = up(x.u.boosters[id], fx.boosters);
}
