import { useEffect, useRef, useState } from 'react';
import type { LiveView } from '../../sim/types';
import { rivalHeat } from '../../media/bonds';
import { gameById } from '../../season/tourneys';
import { sceneSetup } from '../../court3d/setup';
import { loadCast, type Cast } from '../../court3d/body';
import { CourtScene, type Shot } from '../../court3d/scene';
import { buildScript, clockAt, shownAt, type Carry, type Script } from '../../court3d/script';
import { ArenaSound } from '../../court3d/sound';
import { loadFans, type FanKit } from '../../court3d/fans';
import { planCrowd, readRoom, restingNoise, type CrowdPlan } from '../../court3d/mood';
import { usePrefs } from '../prefs';
import { useGame } from '../store';

/**
 * The 3D telecast (5.16-5.20). It acts out each new possession, then tells the page it is done so the
 * next one can be played. The page only shows what the picture has already shown.
 */

export interface Shown { n: number; clock: number }
interface Clip { s: Script; plan: CrowdPlan; from: number; to: number; label: string }

export default function Court3D({ v, rate, playing, onShown, onDone, onFail }: {
  v: LiveView; rate: number; playing: boolean;
  onShown: (s: Shown) => void; onDone: (v: LiveView) => void; onFail: (why: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const { world, live } = useGame();
  const quality = usePrefs((s) => s.quality);
  const [replaying, setReplaying] = useState<string | null>(null);
  // The draw loop reads the latest of these without restarting.
  const now = useRef({ v, rate, playing, onShown, onDone, onFail });
  useEffect(() => { now.current = { v, rate, playing, onShown, onDone, onFail }; });
  const engine = useRef<{ again: () => void } | null>(null);
  const seed = live?.seed;

  const [ready, setReady] = useState(false);

  useEffect(() => {
    const box = host.current!;
    const begin = (cast: Cast, fans: FanKit): (() => void) => {
    const w = world!;
    const first = now.current.v;
    const setup = sceneSetup(w, first, live!.gameId, quality);
    // A fresh canvas each time: a browser will not hand a used one a new 3D context.
    const el = document.createElement('canvas');
    el.setAttribute('role', 'img'); el.setAttribute('aria-label', 'The game in 3D');
    box.prepend(el);
    let scene: CourtScene;
    try { scene = new CourtScene(el, cast, fans, setup); } catch (e) { el.remove(); now.current.onFail(e instanceof Error ? e.message : String(e)); return () => {}; }
    setReady(true);
    const sound = new ArenaSound();
    const size = () => scene.setSize(box.clientWidth, box.clientHeight);
    size();
    const ro = new ResizeObserver(size); ro.observe(box);
    const hs = w.schools[first.home.id];
    const as = w.schools[first.away.id];
    const g = live!.gameId !== null ? gameById(w.seasonState!, live!.gameId) : undefined;
    const crowd = { fill: setup.fill, size: setup.capacity, rivalry: rivalHeat(w, first.home.id, first.away.id) >= 55, big: !!g && ['ncaa', 'conf-tourney', 'nit', 'level-champ'].includes(g.kind), neutral: setup.neutral };
    sound.fill = setup.fill; sound.size = crowd.size; sound.neutral = !!crowd.neutral;
    const wake = () => { const p = usePrefs.getState(); if (p.sound && now.current.playing) sound.start(p.volume); };
    window.addEventListener('pointerdown', wake); window.addEventListener('keydown', wake);
    // The click that opened the game counts, so the crowd is there from the tip.
    if (navigator.userActivation?.hasBeenActive) wake();

    const carry: Carry = { pos: {}, holder: null };
    // Coming back to the page in the middle of a game picks up from where it is.
    let from = first.plays.length < 14 ? 0 : first.plays.length;
    let prev: LiveView | null = null;
    let cur = first;
    let script = buildScript(null, first, carry, { rate: Math.max(1, now.current.rate), seed: live!.seed, from });
    /** The crowd's part in the script, from the score it starts at. */
    const planOf = (before: LiveView | null, played?: { plan: CrowdPlan; dur: number }) => { const p = from > 0 ? cur.plays[from - 1] : null; return planCrowd(script, { period: script.period, clock: script.clock[0]?.c ?? 1200, home: p?.home ?? 0, away: p?.away ?? 0, homeRun: before?.home.run ?? 0, awayRun: before?.away.run ?? 0 }, crowd, `${live!.seed}`, played); };
    let plan = planOf(null);
    let total = first.plays.length;
    let t = 0;
    let finished = false;
    let told: Shown = { n: -1, clock: -1 };
    let replay: (Clip & { t: number }) | null = null;
    let last: Clip | null = null;
    let raf = 0;
    let stamp = performance.now();
    let wall = 0;
    let hushed = true;

    const load = (next: LiveView) => {
      prev = cur;
      cur = next;
      const jump = next.plays.length - total > 18;
      from = jump ? next.plays.length : total;
      if (jump) carry.pos = {};
      const played = jump ? undefined : { plan, dur: script.dur };
      script = buildScript(jump ? null : prev, next, carry, { rate: Math.max(1, now.current.rate), seed: live!.seed, from });
      plan = planOf(jump ? null : prev, played);
      total = next.plays.length;
      t = 0; finished = false; replay = null; setReplaying(null);
    };
    const roll = (c: Clip) => { replay = { ...c, t: c.from }; setReplaying(c.label); };
    engine.current = { again: () => { if (last && !replay) roll(last); } };

    const loop = (ts: number) => {
      raf = requestAnimationFrame(loop);
      const p = usePrefs.getState();
      const n = now.current;
      const dt = Math.min(0.1, Math.max(0, (ts - stamp) / 1000));
      stamp = ts;
      wall += dt;
      if (n.v !== cur) load(n.v);
      if (replay) {
        replay.t += dt * 0.42;
        if (replay.t >= replay.to) { replay = null; setReplaying(null); if (finished) n.onDone(cur); }
      } else if (n.playing && !finished) {
        t += dt;
        if (t >= script.dur) {
          t = script.dur; finished = true;
          const c = script.replay;
          const end = script.marks.filter((m) => ['made', 'three', 'dunk', 'miss', 'block'].includes(m.kind)).pop();
          if (c) last = { s: script, plan, from: c.from, to: c.to, label: c.label };
          else if (end) last = { s: script, plan, from: Math.max(0, end.t - 2.2), to: Math.min(script.dur, end.t + 0.8), label: 'The last play' };
          if (c && last && p.replays && n.rate <= 4) roll(last); else n.onDone(cur);
        }
      }
      // What the audience knows so far.
      const clock = clockAt(script, t);
      const step = clock < 60 ? 10 : 1;
      const tell: Shown = { n: finished ? total : shownAt(script, t, from), clock: Math.ceil(clock * step) / step };
      if (tell.n !== told.n || tell.clock !== told.clock) { told = tell; n.onShown(tell); }
      const play = tell.n > 0 ? cur.plays[tell.n - 1] : null;
      const hp = play?.home ?? 0, ap = play?.away ?? 0;
      const period = play?.period ?? cur.period;
      const s = Math.ceil(clock);
      scene.setBoard({ name: hs.short, score: hp, fouls: cur.home.teamFouls }, { name: as.short, score: ap, fouls: cur.away.teamFouls }, `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`, period === 1 ? '1ST' : period === 2 ? '2ND' : 'OT');
      const base = restingNoise(crowd, { period, clock, margin: hp - ap, homeRun: prev?.home.run ?? 0, awayRun: prev?.away.run ?? 0 });

      let shot: Shot = { camera: p.camera, mine: live!.ctl?.side };
      if (replay) shot = { camera: 'replay' };
      else if (p.coachCuts && n.rate <= 4) { const m = script.marks.find((x) => (x.kind === 'bark' || x.kind === 'tech') && t >= x.t + 0.1 && t < x.t + 1.7); if (m) shot = { camera: 'cut-coach', side: m.side ?? 'home' }; }
      scene.frame(replay ? replay.s : script, replay ? replay.t : t, replay ? dt * 0.42 : dt, wall, readRoom(replay ? replay.plan : plan, replay ? replay.t : t, base, crowd.neutral), shot);

      const quiet = !p.sound || !n.playing;
      if (quiet !== hushed) { hushed = quiet; if (quiet) sound.hush(); else sound.wake(); }
      if (!quiet && !replay) { sound.setVolume(p.volume); sound.update(script, plan, t, readRoom(plan, t, base, crowd.neutral)); }
    };
    raf = requestAnimationFrame((ts) => { stamp = ts; loop(ts); });
    return () => { cancelAnimationFrame(raf); ro.disconnect(); window.removeEventListener('pointerdown', wake); window.removeEventListener('keydown', wake); sound.stop(); scene.dispose(); el.remove(); engine.current = null; };
    };
    let stop = () => {};
    let gone = false;
    Promise.all([loadCast(), loadFans()]).then(([cast, fans]) => { if (!gone) stop = begin(cast, fans); }).catch((e) => { if (!gone) now.current.onFail(e instanceof Error ? e.message : String(e)); });
    return () => { gone = true; stop(); };
    // Rebuilt only for a new game or a new quality setting; everything else is read through refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seed, quality]);

  return (
    <div className="court3d" ref={host}>
      {!ready && <p className="court3d-wait">The teams are coming out.</p>}
      {replaying ? <div className="replay-tag"><strong>Replay</strong><span>{replaying}</span></div> : <button className="replay-btn" onClick={() => engine.current?.again()}>Replay</button>}
    </div>
  );
}
