import { describe, expect, it } from 'vitest';
import { generateWorld } from '../gen/world';
import { newControl, runGame, simulatePrepared } from '../sim/engine';
import { prepareTeam } from '../sim/prep';

describe('live game engine', () => {
  const world = generateWorld({ seed: 'live-test' });
  const h = 'kansas';
  const a = 'duke';

  it('a watched game with no input matches the instant sim', () => {
    const quick = simulatePrepared(prepareTeam(world, h), prepareTeam(world, a), { seed: 'x1' });
    const it = runGame(prepareTeam(world, h), prepareTeam(world, a), { seed: 'x1', live: true });
    let n = it.next();
    let views = 0;
    while (!n.done) { views++; n = it.next(); }
    expect(views).toBeGreaterThan(100);
    expect(n.value.home.score).toBe(quick.home.score);
    expect(n.value.away.score).toBe(quick.away.score);
  });

  it('takes coaching input between possessions and finishes', () => {
    const ctl = newControl('home');
    ctl.autoSubs = false;
    const it = runGame(prepareTeam(world, h), prepareTeam(world, a), { seed: 'x2' }, ctl);
    let n = it.next();
    let halftime = false;
    let steps = 0;
    while (!n.done) {
      const v = n.value!;
      if (v.stage === 'halftime') { halftime = true; ctl.halftimeTalk = 'fire'; }
      if (steps === 5) { ctl.defense = '2-3 zone'; ctl.play = 'three'; ctl.timeout = true; ctl.tempo = 18; }
      if (steps === 6) {
        expect(v.home.defense).toBe('2-3 zone');
        expect(v.home.timeouts).toBe(3);
        const bench = v.home.players.findIndex((_, i) => !v.home.on.includes(i));
        ctl.pendingSubs.push({ out: v.home.players[v.home.on[0]].id, in: v.home.players[bench].id });
      }
      if (steps === 7) expect(v.home.on.some((i) => !v.home.players[i].line.starter)).toBe(true);
      steps++;
      n = it.next();
    }
    expect(halftime).toBe(true);
    const r = n.value;
    expect(r.home.score).not.toBe(r.away.score);
    const mins = r.home.players.reduce((s, l) => s + l.seconds, 0) / 60;
    expect(Math.abs(mins - 5 * (40 + 5 * r.overtimes))).toBeLessThan(3);
  });
});
