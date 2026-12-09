import { Rng } from '../core/rng';
import { defenseById, isZone } from '../sim/systems';
import type { LivePlayer, LiveSide, LiveView } from '../sim/types';

/* Words for live game info (5.11) and what the assistants say (5.12). Hidden numbers stay hidden. */

export function energyWords(e: number): string {
  if (e >= 88) return 'fresh';
  if (e >= 74) return 'fine';
  if (e >= 60) return 'winded';
  return 'gassed';
}

export function formWords(p: LivePlayer): string | null {
  const l = p.line;
  const hotHand = l.fga >= 4 && l.fgm / l.fga >= 0.62;
  const cold = l.fga >= 5 && l.fgm / l.fga <= 0.2;
  if (hotHand || (p.form > 0.025 && l.fgm >= 2)) return 'feeling it';
  if (cold || (p.form < -0.025 && l.fga >= 3)) return 'ice cold';
  return null;
}

export function foulWords(f: number, period: number): string | null {
  if (f >= 5) return 'fouled out';
  if (f === 4) return 'four fouls';
  if (f === 3 && period === 1) return 'three fouls';
  if (f === 2 && period === 1) return 'two fouls';
  return null;
}

/**
 * Suggestions from the bench. A sharp assistant (skill near 20) notices the right things; a weak
 * one misses them or offers the wrong fix.
 */
export function benchAdvice(v: LiveView, mine: 'home' | 'away', skill: number, seed: string): string[] {
  const me = v[mine];
  const opp = v[mine === 'home' ? 'away' : 'home'];
  const rng = new Rng(`advice:${seed}:${v.period}:${Math.round(v.clock / 30)}`);
  const sharp = Math.max(0.15, Math.min(0.95, skill / 20));
  const out: string[] = [];
  const notice = () => rng.chance(sharp);

  // Our defense against their shooting.
  if (me.oppThreeA >= 8 && me.oppThreeM / me.oppThreeA >= 0.42 && notice()) {
    out.push(isZone(me.defense) ? 'They\'re carving up the zone from three. Think about going man.' : 'We\'re losing shooters in rotation. Tighten up on the perimeter, maybe switch everything.');
  }
  if (me.oppRimA >= 10 && me.oppRimM / me.oppRimA >= 0.65 && notice()) {
    out.push(isZone(me.defense) ? 'They\'re still getting to the rim. Sink the zone or bring a bigger lineup.' : 'They\'re living in the paint. A pack line or a 2-3 would wall it off.');
  }
  if (opp.run >= 8 && notice()) out.push(`That's a ${opp.run}-0 run. A timeout would settle us down.`);
  // Tired or in foul trouble.
  for (const i of me.on) {
    const p = me.players[i];
    if (p.energy < 62 && notice()) out.push(`${p.short} is out of gas. Get him a blow.`);
    if (v.period === 1 && p.fouls >= 2 && v.clock > 240 && notice()) out.push(`${p.short} has ${p.fouls} fouls. Sit him until the half?`);
    if (v.period >= 2 && p.fouls === 4 && v.clock > 300 && notice()) out.push(`${p.short} is one foul from done.`);
  }
  // Their hot hand.
  const hot = opp.on.map((i) => opp.players[i]).find((p) => p.line.pts >= 12 && p.line.fga > 0 && p.line.fgm / p.line.fga >= 0.55);
  if (hot && notice()) out.push(`${hot.short} has ${hot.line.pts}. Put our best defender on him or deny him the ball.`);
  // Who is going for us.
  const ours = me.on.map((i) => me.players[i]).find((p) => formWords(p) === 'feeling it');
  if (ours && notice()) out.push(`${ours.short} is rolling. Run something for him.`);
  // Their team fouls.
  if (opp.teamFouls >= 6 && v.clock > 120 && notice()) out.push('They\'re close to the bonus. Attack the basket.');
  // A weak assistant sometimes says something unhelpful.
  if (!out.length && !rng.chance(sharp) && rng.chance(0.4)) out.push(rng.pick(['We need more energy out there.', 'Let\'s just keep doing what we\'re doing.', 'Maybe try the press?']));
  if (!out.length && rng.chance(sharp * 0.5)) out.push(`Their ${defenseById(opp.defense).name.toLowerCase()} is holding. Be patient and move the ball.`);
  return [...new Set(out)].slice(0, 3);
}

export function sideFor(v: LiveView, id: string): LiveSide | null {
  return v.home.id === id ? v.home : v.away.id === id ? v.away : null;
}
