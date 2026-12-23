import type { Player, Team, World } from '../core/types';
import { Rng, clamp } from '../core/rng';
import { addDays, dayKey, daysBetween, type DayKey } from '../season/calendar';
import { notify } from '../season/inbox';
import { ensureProgram, spend, type ActionResult } from './program';
import { isInternational, nm } from './recruiting';

/**
 * Paperwork that decides who can play: student visas (7.19) and transfer waivers (8.14).
 *
 * Division I dropped its extra-year and medical waivers when it went to five seasons in five years, so the only
 * waivers here are for transfers whose credits came up short. Injuries never buy a player more time.
 */

const WHY: { id: string; text: string; odds: number }[] = [
  { id: 'major', text: 'his old major does not exist here, and a semester of credits went with it', odds: 0.62 },
  { id: 'lab', text: 'two of his classes did not transfer', odds: 0.45 },
  { id: 'family', text: 'he left school early last spring to be with his family', odds: 0.7 },
  { id: 'load', text: 'he dropped classes last spring and fell behind on his degree', odds: 0.22 },
];
export const waiverWhy = (p: Player) => WHY.find((x) => x.id === p.waiver?.why)?.text ?? 'his credits came up short';
/** How the compliance office sees the case. Words, never odds. */
export function waiverWords(p: Player): string {
  const o = WHY.find((x) => x.id === p.waiver?.why)?.odds ?? 0.4;
  return o >= 0.6 ? 'The compliance office likes the case.' : o >= 0.4 ? 'The compliance office says it could go either way.' : 'The compliance office does not think much of the case.';
}

/** Canadians don't need a visa stamp. Everybody else waits for an appointment. */
export const needsVisa = (p: Player) => isInternational(p) && p.hometown.country !== 'Canada';
const officeLevel = (t: Team) => t.dept?.compliance ?? 1;

/** July 1: new arrivals from abroad wait on visas, and some transfers find out their credits did not come with them. */
export function clearances(world: World, transfers: Player[], freshmen: Player[]): void {
  const y = world.season;
  const mine = world.seasonState!.followTeamId;
  const st = world.seasonState!;
  for (const p of freshmen) {
    if (p.status !== 'college' || !p.teamId || !needsVisa(p)) continue;
    const rng = new Rng(`visa:${world.seed}:${y}:${p.id}`);
    const t = world.teams[p.teamId];
    if (!rng.chance([0.5, 0.38, 0.26][officeLevel(t)])) continue;
    // Most make it by the start of classes. A few miss games.
    const until = addDays(`${y}-08-05`, Math.round(Math.max(0, rng.normal(38, 45))));
    p.visa = { until };
    if (t.id === mine) notify(st, world.date, { kind: 'recruiting', teamId: t.id, title: `${nm(p)} is waiting on his visa`, body: `The embassy in ${p.hometown.country} is backed up, and nobody will give your staff a date. He can't practice or play until he is in the country. You can put the school's immigration lawyer on it from his page.` });
  }
  for (const p of transfers) {
    if (p.status !== 'college' || !p.teamId || p.ineligibleUntil) continue;
    const t = world.teams[p.teamId];
    if (t.level !== 'D1') continue;
    const rng = new Rng(`credits:${world.seed}:${y}:${p.id}`);
    const odds = clamp(0.015 + Math.max(0, p.academicRisk - 9) * 0.016 + (p.transferredFrom.length - 1) * 0.045, 0.01, 0.35);
    if (!rng.chance(odds)) continue;
    const why = rng.weighted(WHY, WHY.map((x) => (x.id === 'load' ? 1.4 : 1)));
    p.ineligibleUntil = `${y}-12-18`;
    if (t.id !== mine || t.program?.delegate.locker) {
      // Other staffs file right away.
      if (rng.chance(why.odds)) { delete p.ineligibleUntil; continue; }
      if (t.id !== mine) continue;
      p.waiver = { why: why.id, status: 'denied' };
      notify(st, world.date, { kind: 'locker', teamId: t.id, title: `${nm(p)} is out until December`, body: `He is not eligible because ${why.text}. Your staff asked for a waiver, and the NCAA said no.` });
      continue;
    }
    p.waiver = { why: why.id, status: 'open' };
    notify(st, world.date, { kind: 'locker', teamId: t.id, title: `${nm(p)} is short on credits`, body: `As things stand he sits until the fall grades post in December, because ${why.text}. The school can ask the NCAA for a waiver from his page. ${waiverWords(p)}` });
  }
}

/** Ask for the waiver. The NCAA takes its time. */
export function fileWaiver(world: World, teamId: string, playerId: string): ActionResult {
  const t = world.teams[teamId];
  const p = world.players[playerId];
  ensureProgram(world, teamId);
  if (p?.teamId !== teamId || !p.waiver || p.waiver.status !== 'open') return { ok: false, text: 'There is nothing to file.' };
  if (!spend(world, t, 3)) return { ok: false, text: 'Not enough hours left this week. The paperwork takes about three.' };
  const day = dayKey(world.date);
  const rng = new Rng(`waiver:${world.seed}:${playerId}:${day}`);
  p.waiver.status = 'filed';
  p.waiver.ruling = addDays(day, rng.int(18, 50) - officeLevel(t) * 5);
  return { ok: true, text: `Filed. ${waiverWords(p)} The NCAA usually takes a month or so.` };
}

/** Put the school's lawyer on a stuck visa. It helps, and it can be done again after a couple of weeks. */
export function pushVisa(world: World, teamId: string, playerId: string): ActionResult {
  const t = world.teams[teamId];
  const p = world.players[playerId];
  const day = dayKey(world.date);
  ensureProgram(world, teamId);
  if (p?.teamId !== teamId || !p.visa || p.visa.until <= day) return { ok: false, text: 'His visa is fine.' };
  if (p.visa.pushed && daysBetween(p.visa.pushed, day) < 14) return { ok: false, text: 'The lawyer says to give it two weeks before calling again.' };
  if (!spend(world, t, 2)) return { ok: false, text: 'Not enough hours left this week.' };
  const rng = new Rng(`push-visa:${world.seed}:${playerId}:${day}`);
  p.visa.pushed = day;
  if (!rng.chance(0.55 + officeLevel(t) * 0.12)) return { ok: true, text: 'The lawyer left three messages and got a form letter back.' };
  const until = addDays(p.visa.until, -rng.int(7, 21));
  p.visa.until = until > day ? until : addDays(day, 1);
  return { ok: true, text: rng.pick(['A senator\'s office made a call. He has an earlier appointment.', 'The lawyer found an opening at another consulate. He moved up in line.']) };
}

/** Visas come through and rulings come back. */
export function clearanceDay(world: World, day: DayKey): void {
  const st = world.seasonState!;
  // Outside your own team there is nothing to announce, so once a week is enough to tidy up.
  const all = day.slice(8) === '01' ? Object.values(world.teams) : st.followTeamId ? [world.teams[st.followTeamId]] : [];
  for (const t of all) for (const id of t.playerIds) {
    const p = world.players[id];
    if (!p) continue;
    const mine = t.id === st.followTeamId;
    if (p.visa && p.visa.until <= day) {
      delete p.visa;
      if (mine) notify(st, world.date, { kind: 'locker', teamId: t.id, title: `${nm(p)} has his visa`, body: `He landed last night with two suitcases and a basketball. He can practice today.` });
    }
    const w = p.waiver;
    if (!w) continue;
    if (!p.ineligibleUntil || p.ineligibleUntil <= day) { delete p.waiver; delete p.ineligibleUntil; continue; }
    if (w.status !== 'filed' || !w.ruling || w.ruling > day) continue;
    const base = WHY.find((x) => x.id === w.why)?.odds ?? 0.4;
    if (new Rng(`ruling:${world.seed}:${p.id}:${world.season}`).chance(clamp(base + (officeLevel(t) - 1) * 0.1, 0.05, 0.9))) {
      delete p.waiver; delete p.ineligibleUntil;
      if (p.morale !== undefined) p.morale = clamp(p.morale + 7, 0, 100);
      notify(st, world.date, { kind: 'locker', teamId: t.id, title: `The NCAA clears ${nm(p)}`, body: 'The waiver was approved. He can play right away.' });
    } else {
      w.status = 'denied';
      if (p.morale !== undefined) p.morale = clamp(p.morale - 5, 0, 100);
      notify(st, world.date, { kind: 'locker', teamId: t.id, title: `The NCAA turns down ${nm(p)}`, body: 'The waiver was denied. He can practice, but he will not play until the fall grades post in December.' });
    }
  }
}
