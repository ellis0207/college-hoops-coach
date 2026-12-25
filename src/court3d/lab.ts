import { generateWorld } from '../gen/world';
import { runGame } from '../sim/engine';
import { prepareTeam } from '../sim/prep';
import type { LiveView } from '../sim/types';
import { loadCast } from './body';
import { CourtScene, type Shot } from './scene';
import { sceneSetup } from './setup';
import { buildScript, type Carry, type Script } from './script';

/**
 * A bench for looking at the 3D game without playing a season: npm run dev, then open
 * /lab.html?home=kansas&away=duke&cam=broadcast&q=high. It is not part of the built game.
 */
const q = new URLSearchParams(location.search);
const world = generateWorld({ seed: 'court-lab' });
const it = runGame(prepareTeam(world, q.get('home') ?? 'kansas'), prepareTeam(world, q.get('away') ?? 'duke'), { seed: q.get('seed') ?? 'lab', live: true });
const carry: Carry = { pos: {}, holder: null };
const scripts: Script[] = [];
let prev: LiveView | null = null;
let from = 0;
let first: LiveView | null = null;
for (let n = it.next(); !n.done && scripts.length < Number(q.get('n') ?? 40); n = it.next()) {
  const v = n.value!;
  first ??= structuredClone(v);
  scripts.push(buildScript(prev, v, carry, { rate: 1, seed: 'lab', from }));
  from = v.plays.length;
  prev = { ...v };
}
const canvas = document.querySelector('canvas')!;
const scene = new CourtScene(canvas, await loadCast(), sceneSetup(world, first!, null, (q.get('q') ?? 'high') as 'high'));
const size = () => scene.setSize(innerWidth, innerHeight);
size(); addEventListener('resize', size);
scene.setBoard({ name: 'Kansas', score: 41, fouls: 4 }, { name: 'Duke', score: 38, fouls: 6 }, '7:42', '2ND');
let shot: Shot = { camera: (q.get('cam') ?? 'broadcast') as Shot['camera'], mine: 'home', side: 'home' };
let i = Number(q.get('i') ?? 1), t = Number(q.get('t') ?? 0), wall = 0, playing = !q.has('still');
const draw = (dt: number) => scene.frame(scripts[i], t, dt, wall, 0.35, shot);
const lab = {
  scripts, scene,
  /** Jump to a moment and settle the smoothing, so a still matches what play would show. */
  at(script: number, time: number, camera: Shot['camera'] = shot.camera, side: 'home' | 'away' = 'home') {
    playing = false; shot = { camera, mine: 'home', side }; i = script; t = Math.max(0, time - 0.5);
    draw(1);
    for (let k = 0; k < 30; k++) { t += (time - Math.max(0, time - 0.5)) / 30; wall += 1 / 60; draw(1 / 60); }
  },
  play(on = true) { playing = on; },
  find: (act: string) => scripts.flatMap((s, k) => s.tracks.flatMap((tr) => tr.acts.filter((a) => a.act === act).map((a) => ({ i: k, t0: a.t0, t1: a.t1, id: tr.id })))),
  /** Milliseconds a frame really takes, start to finish on the graphics card, without waiting for the screen. */
  cost(frames = 90) {
    const gl = canvas.getContext('webgl2')!; const px = new Uint8Array(4); const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    draw(1); sync(); const t0 = performance.now();
    for (let n = 0; n < frames; n++) { t += 1 / 60; wall += 1 / 60; if (t > scripts[i].dur) { t = 0; i = (i + 1) % scripts.length; } draw(1 / 60); sync(); }
    return +((performance.now() - t0) / frames).toFixed(2);
  },
};
(window as unknown as { lab: typeof lab }).lab = lab;
let last = performance.now();
const loop = (now: number) => {
  requestAnimationFrame(loop);
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!playing) return;
  wall += dt; t += dt;
  if (t > scripts[i].dur) { t = 0; i = (i + 1) % scripts.length; }
  draw(dt);
};
requestAnimationFrame(loop);
document.title = 'ready';
