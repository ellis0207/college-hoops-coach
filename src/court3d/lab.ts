import { generateWorld } from '../gen/world';
import { runGame } from '../sim/engine';
import { prepareTeam } from '../sim/prep';
import type { LiveView } from '../sim/types';
import { loadCast } from './body';
import { loadFans } from './fans';
import { planCrowd, readRoom, restingNoise, type Chant, type CrowdPlan, type Feel, type GameState, type Room } from './mood';
import { CourtScene, type Shot } from './scene';
import { sceneSetup } from './setup';
import { ArenaSound } from './sound';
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
const plans: CrowdPlan[] = [];
const bases: number[] = [];
let prev: LiveView | null = null;
let from = 0;
let first: LiveView | null = null;
for (let n = it.next(); !n.done && scripts.length < Number(q.get('n') ?? 40); n = it.next()) {
  const v = n.value!;
  first ??= structuredClone(v);
  const s = buildScript(prev, v, carry, { rate: 1, seed: 'lab', from }); scripts.push(s);
  const last = prev?.plays[prev.plays.length - 1];
  const g: GameState = { period: s.period, clock: s.clock[0]?.c ?? 1200, home: last?.home ?? 0, away: last?.away ?? 0, homeRun: prev?.home.run ?? 0, awayRun: prev?.away.run ?? 0 };
  plans.push(planCrowd(s, g, { fill: 0.95, size: 16000, rivalry: false, big: false, neutral: false }, 'lab', plans.length ? { plan: plans[plans.length - 1], dur: scripts[scripts.length - 2].dur } : undefined)); bases.push(restingNoise({ fill: 0.95, size: 16000, rivalry: false, big: false }, { ...g, margin: g.home - g.away }));
  from = v.plays.length;
  prev = { ...v };
}
const canvas = document.querySelector('canvas')!;
const scene = new CourtScene(canvas, await loadCast(), await loadFans(), sceneSetup(world, first!, null, (q.get('q') ?? 'high') as 'high'));
const size = () => scene.setSize(innerWidth, innerHeight);
size(); addEventListener('resize', size);
scene.setBoard({ name: 'Kansas', score: 41, fouls: 4 }, { name: 'Duke', score: 38, fouls: 6 }, '7:42', '2ND');
let shot: Shot = { camera: (q.get('cam') ?? 'broadcast') as Shot['camera'], mine: 'home', side: 'home' };
let i = Number(q.get('i') ?? 1), t = Number(q.get('t') ?? 0), wall = 0, playing = !q.has('still');
/** Set this to hold the crowd in one mood. */
let mood: Room | null = null;
const draw = (dt: number) => scene.frame(scripts[i], t, dt, wall, mood ?? readRoom(plans[i], t, bases[i]), shot);
const lab = {
  scripts, scene, plans, bases,
  feel(feel: Feel | null, size = 0.9, energy = 0.7, chant: Chant['kind'] | null = null) { const f = { feel, size, energy, age: 0 }; mood = { home: f, away: f, chant: chant && { kind: chant, from: 0, to: 1e9, who: 'home' } }; },
  /** What the home crowd goes through, for checking against the plays. */
  story: (k: number) => ({ marks: scripts[k].marks.map((m) => `${m.t.toFixed(1)} ${m.side ?? ''} ${m.kind}`), cues: plans[k].cues.map((c) => `${c.t.toFixed(1)} ${c.who} ${c.feel} ${c.size.toFixed(2)}`), chants: plans[k].chants }),
  /** Jump to a moment and settle the smoothing, so a still matches what play would show. */
  at(script: number, time: number, camera: Shot['camera'] = shot.camera, side: 'home' | 'away' = 'home') {
    playing = false; shot = { camera, mine: 'home', side }; i = script; t = Math.max(0, time - 0.5);
    draw(1);
    for (let k = 0; k < 30; k++) { t += (time - Math.max(0, time - 0.5)) / 30; wall += 1 / 60; draw(1 / 60); }
  },
  play(on = true) { playing = on; },
  find: (act: string) => scripts.flatMap((s, k) => s.tracks.flatMap((tr) => tr.acts.filter((a) => a.act === act).map((a) => ({ i: k, t0: a.t0, t1: a.t1, id: tr.id })))),
  /** Play some possessions into memory instead of the speakers, for measuring. Gives loudness ten times a second and what happened when. */
  async listen(a: number, b: number, volume = 0.6) {
    const list = scripts.slice(a, b), secs = list.reduce((n, s) => n + s.dur, 0) + 0.5, R = 44100;
    const c = new OfflineAudioContext(2, Math.ceil(secs * R), R); const snd = new ArenaSound(); snd.fill = 0.95; snd.size = 16000; await snd.open(c, volume);
    const said: string[] = []; let start = 0, k = 0; const step = 1024 / R;
    for (let n = 0; n * step < secs - 0.1; n++) void c.suspend(n * step).then(() => {
      let at = c.currentTime - start;
      if (k < list.length && at > list[k].dur) { start += list[k].dur; at = c.currentTime - start; k++; }
      if (k < list.length) snd.update(list[k], plans[a + k], at, readRoom(plans[a + k], at, bases[a + k]));
      void c.resume();
    });
    const out = await c.startRendering(); let off = 0;
    list.forEach((s, j) => { for (const m of s.marks) said.push(`${(off + m.t).toFixed(1)} * ${m.side ?? ''} ${m.kind}${m.shot === 'ft' ? ' ft' : ''}`); for (const q of plans[a + j].cues) said.push(`${(off + q.t).toFixed(1)}   ${q.who} ${q.feel} ${q.size.toFixed(2)}`); for (const q of plans[a + j].chants) said.push(`${(off + q.from).toFixed(1)}   CHANT ${q.kind} to ${(off + q.to).toFixed(1)}`); off += s.dur; });
    const L = out.getChannelData(0), Q = out.getChannelData(1); const db: number[] = []; let peak = 0;
    for (let n = 0; n + 4410 <= L.length; n += 4410) { let e = 0; for (let x = n; x < n + 4410; x++) { e += L[x] * L[x] + Q[x] * Q[x]; peak = Math.max(peak, Math.abs(L[x]), Math.abs(Q[x])); } db.push(Math.round(10 * Math.log10(e / 8820 + 1e-9))); }
    const pcm = new Int16Array(L.length * 2); for (let x = 0; x < L.length; x++) { pcm[x * 2] = Math.max(-1, Math.min(1, L[x])) * 32767; pcm[x * 2 + 1] = Math.max(-1, Math.min(1, Q[x])) * 32767; }
    return { db, peak, said: said.sort((x, y) => parseFloat(x) - parseFloat(y)), pcm };
  },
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
