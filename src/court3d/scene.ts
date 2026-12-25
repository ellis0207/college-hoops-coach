import * as THREE from 'three';
import type { FaceParams } from '../core/types';
import { Rng, clamp, hashString } from '../core/rng';
import { buildBanners, buildBoard, buildFloor, buildHoop, buildLights, buildSidelines, buildStands, moveNet, tex, type Hoop, type Site } from './arena';
import { buildCrowd } from './crowd';
import type { Cast } from './body';
import { Figure, twinOf } from './figure';
import { Picture, arenaLight } from './render';
import { DISPLAY, canvas, inkOn, paintJersey, type FloorLook, type Kit } from './paint';
import { shotBall } from './rig';
import { ballInHand, type Mood, type V3 } from './pose';
import type { Camera } from '../ui/live/cameras';
import { HALF_L, RIM_X, ballSeg, benchSpot, coachSpot, flight, playerAt, type Mark, type P3, type Script, type SideKey, type Track } from './script';

/** The arena: floor, stands, crowd, benches, lights, players and cameras (5.16-5.18, 5.20). */

export interface Person { face: FaceParams; h: number; bulk: number; number: number; name: string }
export interface SceneSetup {
  floor: FloorLook;
  logo: string | null;
  kits: Record<SideKey, Kit>;
  colors: Record<SideKey, [string, string]>;
  people: Record<string, Person>;
  coaches: Record<SideKey, FaceParams | null>;
  bench: Record<SideKey, string[]>;
  capacity: number;
  /** Share of seats filled, 0 to 1. */
  fill: number;
  neutral: boolean;
  titles: number;
  finalFours: number;
  seed: string;
  quality: 'low' | 'medium' | 'high';
}
export interface Shot { camera: Camera | 'replay' | 'cut-coach'; side?: SideKey; mine?: SideKey }

const BALL_R = 0.39;
const yawTo = (dx: number, dz: number) => Math.atan2(dx, dz);
const turn = (a: number, b: number, k: number) => { let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI; if (d < -Math.PI) d += Math.PI * 2; return a + d * k; };

export class CourtScene {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(28, 16 / 9, 1, 420);
  private renderer: THREE.WebGLRenderer;
  private figures = new Map<string, Figure>();
  private jerseys: THREE.Texture[] = [];
  private coaches: Record<SideKey, Figure | null> = { home: null, away: null };
  private aides: { f: Figure; side: SideKey; x: number; z: number }[] = [];
  private refs: { f: Figure; x: number; z: number }[] = [];
  private ball: THREE.Mesh;
  private ballSpin = new THREE.Vector3(1, 0, 0);
  private hoops: Hoop[] = [];
  private picture: Picture;
  /** What the polished floor cannot mirror: itself. */
  private ground: THREE.Object3D[];
  private netPull = [0, 0];
  private crowdUniforms = { uTime: { value: 0 }, uHome: { value: 0.1 }, uAway: { value: 0.05 } };
  private board: { c: HTMLCanvasElement; g: CanvasRenderingContext2D; t: THREE.CanvasTexture; cg: CanvasRenderingContext2D; ct: THREE.CanvasTexture; last: string };
  private focus = new THREE.Vector3(0, 3, 0);
  private look = new THREE.Vector3(0, 3, 0);
  private lastCam = '';
  private lens = { focus: 60, blur: 0 };
  private noise = { home: 0.1, away: 0.05 };
  private setup: SceneSetup;
  private shadows: boolean;
  /** Things hanging over the floor, which the overhead camera looks past. */
  private hung: THREE.Object3D[] = [];
  private disposables: { dispose: () => void }[] = [];

  private cast: Cast;

  constructor(target: HTMLCanvasElement, cast: Cast, setup: SceneSetup) {
    this.cast = cast;
    this.setup = setup;
    this.shadows = setup.quality !== 'low';
    this.renderer = new THREE.WebGLRenderer({ canvas: target, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.shadowMap.enabled = this.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1;
    this.scene.background = new THREE.Color('#07090D');
    this.scene.fog = new THREE.Fog('#0A0D14', 110, 420);
    this.picture = new Picture(this.renderer, setup.quality);
    const env = arenaLight(this.renderer, setup.floor.woodColor, setup.colors.home[0]);
    this.disposables.push(env, this.picture);
    const site: Site = { scene: this.scene, setup, shadows: this.shadows, env, bin: this.disposables };
    this.hung.push(...buildLights(site).rig);
    this.ground = buildFloor(site, this.picture.floorUniforms);
    this.board = this.scoreboard();
    this.hoops = [buildHoop(site, 1, this.board.ct), buildHoop(site, -1, this.board.ct)];
    buildCrowd(site, buildStands(site), this.crowdUniforms);
    buildSidelines(site);
    this.sidelines();
    this.hung.push(...buildBoard(site, this.board.t));
    buildBanners(site);
    this.ball = this.makeBall();
    this.officials();
  }

  setSize(w: number, h: number): void {
    const q = this.setup.quality;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1));
    this.renderer.setSize(w, h, false);
    this.picture.setSize(w, h);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  // ---------------- building ----------------

  private wear(side: SideKey, id: string): Figure {
    const s = this.setup;
    const p = s.people[id];
    const k = s.kits[side];
    const top = tex(paintJersey(k, p.number, p.name));
    this.jerseys.push(top);
    const shoes = [k.trim, '#F4F4F4', '#17191E', '#F4F4F4'][hashString(`shoe:${id}`) % 4];
    const f = new Figure(this.cast, { h: p.h, bulk: p.bulk, face: p.face, id, shadow: this.shadows, outfit: { kind: 'player', top, legs: k.jersey, trim: k.trim, shoes } });
    f.group.visible = false;
    this.scene.add(f.group);
    this.figures.set(id, f);
    return f;
  }

  private sidelines(): void {
    const s = this.setup;
    for (const side of ['home', 'away'] as const) {
      // Two assistants, then players.
      const c = s.colors[side];
      const suits = ['#23262E', '#3A4152', '#4A4238', '#1B2A44'];
      const face = s.coaches[side];
      const h0 = hashString(`${s.seed}:${side}`);
      if (face) {
        const polo = h0 % 3 === 0;
        
        const f = new Figure(this.cast, { h: 6 + ((h0 >> 3) % 5) / 12, bulk: face.build, face, id: `coach:${side}`, shadow: this.shadows, outfit: { kind: 'coach', suit: !polo, top: polo ? c[0] : suits[h0 % 4], legs: '#2B2F38', trim: polo ? inkOn(c[0], c[1]) : c[0], shoes: '#17130F' } });
        this.scene.add(f.group);
        this.coaches[side] = f;
      }
      for (let i = 0; i < 2; i++) {
        const r = new Rng(`aide:${s.seed}:${side}:${i}`);
        const fp: FaceParams = { shape: r.next(), jaw: r.next(), skin: r.int(0, 7), hairStyle: r.int(1, 3), hairColor: r.int(0, 3), hairline: r.next(), facialHair: r.int(0, 4), eyebrows: 0.5, eyes: 0.5, nose: 0.5, mouth: 0.5, ears: 0.5, glasses: 0, age: 38, build: r.next() };
        const f = new Figure(this.cast, { h: 6.1, bulk: 0.5, face: fp, id: `aide:${side}${i}`, shadow: this.shadows, outfit: { kind: 'staff', top: c[0], legs: '#2B2F38', trim: inkOn(c[0], c[1]), shoes: '#E8E8E8' } });
        const b = benchSpot(side, i);
        this.scene.add(f.group);
        this.aides.push({ f, side, x: b.x, z: b.z });
      }
      for (const id of s.bench[side]) this.wear(side, id);
    }
  }

  private officials(): void {
    for (let i = 0; i < 3; i++) {
      const r = new Rng(`ref:${this.setup.seed}:${i}`);
      const face: FaceParams = { shape: r.next(), jaw: r.next(), skin: r.int(0, 7), hairStyle: r.int(0, 3), hairColor: r.pick([0, 1, 7]), hairline: r.next(), facialHair: 0, eyebrows: 0.5, eyes: 0.5, nose: 0.5, mouth: 0.5, ears: 0.5, glasses: 0, age: 46, build: 0.4 };
      const f = new Figure(this.cast, { h: 5.95 + r.next() * 0.3, bulk: 0.4, face, id: `ref${i}`, shadow: this.shadows, outfit: { kind: 'ref', top: '#FFFFFF', legs: '#16181D', trim: '#FFFFFF', shoes: '#101114' } });
      this.scene.add(f.group);
      this.refs.push({ f, x: i * 10 - 10, z: 22 });
    }
  }

  private makeBall(): THREE.Mesh {
    const [c, g] = canvas(512, 256);
    g.fillStyle = '#D9692B'; g.fillRect(0, 0, 512, 256);
    let h = 7; for (let i = 0; i < 6000; i++) { h = (Math.imul(h, 1664525) + 1013904223) >>> 0; g.fillStyle = i % 2 ? 'rgba(255,200,150,0.16)' : 'rgba(80,25,5,0.2)'; g.fillRect(h % 512, (h >>> 9) % 256, 2, 2); }
    g.strokeStyle = '#1C120C'; g.lineWidth = 6;
    g.beginPath(); g.moveTo(0, 128); g.lineTo(512, 128); g.stroke();
    for (const x of [0, 256, 512]) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, 256); g.stroke(); }
    for (const x of [128, 384]) { g.beginPath(); g.ellipse(x, 128, 62, 96, 0, 0, 7); g.stroke(); }
    const b = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 24, 18), new THREE.MeshStandardMaterial({ map: tex(c), roughness: 0.75 }));
    b.castShadow = this.shadows;
    this.scene.add(b);
    return b;
  }

  private scoreboard() {
    const [c, g] = canvas(1024, 512);
    const [cc, cg] = canvas(256, 154);
    return { c, g, t: tex(c), cg, ct: tex(cc), last: '' };
  }

  /** What the arena scoreboard says. */
  setBoard(home: { name: string; score: number; fouls: number }, away: { name: string; score: number; fouls: number }, clock: string, period: string): void {
    const key = JSON.stringify([home, away, clock, period]);
    const b = this.board;
    if (key === b.last) return;
    b.last = key;
    const { g } = b;
    g.fillStyle = '#080A0F'; g.fillRect(0, 0, 1024, 512);
    const put = (t: string, x: number, y: number, size: number, color: string, max = 420) => { g.fillStyle = color; g.font = `700 ${size}px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y, max); };
    [[away, 256, 'away'], [home, 768, 'home']].forEach(([s, x, k]) => {
      const t = s as typeof home; const [bg, second] = this.setup.colors[k as SideKey];
      g.fillStyle = bg; g.fillRect((x as number) - 236, 20, 472, 110); put(t.name.toUpperCase(), x as number, 78, 84, inkOn(bg, second), 440);
      put(String(t.score), x as number, 268, 230, '#FFD98A'); put(`FOULS ${t.fouls}`, x as number, 430, 60, '#FF7A5C');
    });
    put(clock, 512, 470, 96, '#FFFFFF', 300); put(period, 512, 200, 54, '#9FB4D9', 120);
    b.t.needsUpdate = true;
    // The clock over each backboard.
    const k = b.cg; k.fillStyle = '#050608'; k.fillRect(0, 0, 256, 154); k.fillStyle = '#FF3B22'; k.font = `700 118px ${DISPLAY}`; k.textAlign = 'center'; k.textBaseline = 'middle'; k.fillText(clock, 128, 84, 236);
    b.ct.needsUpdate = true;
  }

  // ---------------- one frame ----------------

  private ballAt = new THREE.Vector3(0, 5, 0);

  /** Where a player's ball is in the world at a moment in the script. */
  private carried(s: Script, tr: Track, t: number, dribble: boolean, clock: number): P3 {
    const p = playerAt(tr, t);
    const h = this.setup.people[tr.id].h;
    const yaw = this.facing(s, tr, t, p);
    const shot = p.act === 'jumper' || p.act === 'layup' || p.act === 'dunk' || p.act === 'freethrow' ? p.act : null;
    const b = shot ? shotBall(this.cast, shot, p.sec, h, this.figureOf(tr).k, twinOf(tr.id)) : ballInHand(p.act, p.phase, h, dribble, clock, p.speed);
    const o = this.nudge.get(tr.id) ?? { x: 0, z: 0 };
    return { x: p.x + o.x + b.x * Math.cos(yaw) + b.z * Math.sin(yaw), y: b.y, z: p.z + o.z - b.x * Math.sin(yaw) + b.z * Math.cos(yaw) };
  }

  private facing(s: Script, tr: Track, t: number, p: ReturnType<typeof playerAt>): number {
    const offense = tr.side === s.offense;
    const seg = ballSeg(s, t);
    const rimX = s.attack * RIM_X;
    if (p.act && ['jumper', 'layup', 'dunk', 'hook', 'freethrow'].includes(p.act)) return yawTo((p.x > 0 ? RIM_X : -RIM_X) - p.x, -p.z);
    if (p.act === 'huddle') return yawTo((tr.side === 'home' ? -19 : 19) - p.x, -25.5 - p.z);
    if (p.act === 'block' || p.act === 'rebound') return yawTo(this.ballAt.x - p.x, this.ballAt.z - p.z);
    if (p.act === 'cheer') return yawTo(-p.x * 0.2, 60 - p.z);
    const guard = !offense && p.speed < 15 && Math.abs(p.x - rimX) < 34;
    if (p.speed > 4 && !guard) return yawTo(p.vx, p.vz);
    const b = seg && (seg.kind === 'hold' || seg.kind === 'dribble') ? s.tracks.find((x) => x.id === seg.id) : null;
    if (b && b !== tr) { const q = playerAt(b, t); if (Math.hypot(q.x - p.x, q.z - p.z) > 0.8) return yawTo(q.x - p.x, q.z - p.z); }
    return yawTo(rimX - p.x, -p.z);
  }

  private ballPoint(s: Script, t: number, clock: number): P3 {
    const seg = ballSeg(s, t);
    if (!seg) return { x: this.ballAt.x, y: this.ballAt.y, z: this.ballAt.z };
    const tr = (id: string) => s.tracks.find((x) => x.id === id);
    if (seg.kind !== 'fly' && seg.kind !== 'drop') { const k = tr(seg.id); return k ? this.carried(s, k, t, seg.kind === 'dribble', clock) : { x: 0, y: BALL_R, z: 0 }; }
    const u = clamp((t - seg.t0) / Math.max(0.01, seg.t1 - seg.t0), 0, 1);
    if (seg.kind === 'drop') { const y = seg.from.y - (seg.from.y - seg.to.y) * u * u; return { x: seg.from.x + (seg.to.x - seg.from.x) * u, y, z: seg.from.z + (seg.to.z - seg.from.z) * u }; }
    const end = (p: string | P3, when: number): P3 => { if (typeof p !== 'string') return p; const k = tr(p); return k ? this.carried(s, k, when, false, clock) : { x: 0, y: 4, z: 0 }; };
    const p = flight(end(seg.from, seg.t0), end(seg.to, seg.t1), u, seg.arc);
    // After a live ball lands, let it roll out instead of hanging in the air.
    if (t > seg.t1 && typeof seg.to !== 'string') p.y = Math.max(BALL_R, p.y - (t - seg.t1) ** 2 * 16);
    return p;
  }

  private moodOf(marks: Mark[], t: number, side: SideKey, player: boolean): { mood: Mood; age: number } {
    let mood: Mood = player ? 'sit' : 'stand';
    let age = 99;
    for (const m of marks) {
      const a = t - m.t;
      if (a < 0 || a > 3 || a > age) continue;
      const ours = m.side === side;
      let next: Mood | null = null;
      if (m.kind === 'dunk' || m.kind === 'final' || (m.kind === 'three' && a < 2) || (m.kind === 'made' && m.big) || (m.kind === 'block' && ours)) next = ours ? (player ? 'sit-cheer' : 'pump') : m.big && !player ? 'despair' : null;
      else if (m.kind === 'made' && ours && a < 1.7 && !player) next = 'clap';
      else if (m.kind === 'steal' && ours && a < 1.8) next = player ? null : 'clap';
      else if (m.kind === 'turnover' && ours && !player) next = 'despair';
      else if ((m.kind === 'bark' || m.kind === 'tech') && ours && !player) next = 'bark';
      if (next) { mood = next; age = a; }
    }
    return { mood, age };
  }

  /** How loud the building is, 0 to 1, for each set of fans. The sound uses the same number. */
  excitement(marks: Mark[], t: number, base: number): { home: number; away: number } {
    const lift = { home: base, away: base * 0.5 };
    for (const m of marks) {
      const a = t - m.t;
      if (a < 0 || a > 4 || !m.side) continue;
      const size = m.kind === 'dunk' || m.kind === 'final' ? 1 : m.kind === 'three' || m.kind === 'block' ? 0.7 : m.kind === 'made' ? 0.35 : m.kind === 'steal' ? 0.45 : m.kind === 'turnover' ? 0.3 : 0;
      const who = m.kind === 'turnover' ? (m.side === 'home' ? 'away' : 'home') : m.side;
      const v = (size + (m.big ? 0.2 : 0)) * Math.exp(-a * 0.9);
      lift[who] = Math.max(lift[who], Math.min(1, base * 0.6 + v));
    }
    return lift;
  }

  /** Draw the script at time t. dt is how much time passed since the last frame, for smoothing. */
  frame(s: Script, t: number, dt: number, wall: number, base: number, shot: Shot): void {
    const b = this.ballPoint(s, t, t);
    const seg = ballSeg(s, t);
    const seen = new Set<string>();
    const k = 1 - Math.exp(-dt * 11);
    const room = this.spread(s, t, dt, seg && 'id' in seg ? seg.id : null);
    for (const tr of s.tracks) {
      if (!this.setup.people[tr.id]) continue;
      const f = this.figureOf(tr);
      const p = playerAt(tr, t);
      seen.add(tr.id);
      const benchward = p.z < -26 && p.speed < 0.2 && !p.act;
      f.group.visible = true;
      const want = benchward ? 0 : this.facing(s, tr, t, p);
      f.yaw = dt > 0.4 || p.act === 'jumper' ? want : turn(f.yaw, want, k);
      const has = seg && (seg.kind === 'hold' || seg.kind === 'dribble') && seg.id === tr.id;
      const shift = room.get(tr.id)!; const dx = b.x - p.x - shift.x, dz = b.z - p.z - shift.z;
      const local: V3 | null = has ? { x: dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw), y: b.y, z: dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw) } : null;
      const along = p.speed > 0.5 ? (p.vx * Math.sin(f.yaw) + p.vz * Math.cos(f.yaw)) / p.speed : 1;
      const across = p.speed > 0.5 ? (p.vx * Math.cos(f.yaw) - p.vz * Math.sin(f.yaw)) / p.speed : 0;
      const close = Math.abs(p.x - s.attack * RIM_X) < 32;
      f.set({ h: f.h, act: p.act, phase: p.phase, sec: p.sec, len: p.len, speed: p.speed, stride: 0, along, across, guard: tr.side !== s.offense && close && p.speed < 12, ball: local, time: wall }, dt, this.glance(p.x, p.z, f.yaw, b));
      const o = room.get(tr.id)!;
      f.group.position.set(p.x + o.x, 0, p.z + o.z);
      f.group.rotation.y = f.yaw;
    }
    // The bench, coaches and staff.
    for (const side of ['home', 'away'] as const) {
      let n = 2;
      const list = [...this.figures.keys()].filter((id) => !seen.has(id) && this.sideOf(id) === side);
      const { mood } = this.moodOf(s.marks, t, side, true);
      list.forEach((id, i) => {
        const f = this.figures.get(id)!;
        f.group.visible = n < 9;
        const spot = benchSpot(side, n++);
        f.yaw = turn(f.yaw, clamp(yawTo(b.x - spot.x, b.z - spot.z), -1.1, 1.1) * 0.5, dt > 0.4 ? 1 : k * 0.3);
        f.set({ h: f.h, act: null, phase: 0, speed: 0, stride: 0, along: 1, guard: false, ball: null, mood: mood === 'sit-cheer' && (i + side.length) % 3 === 2 ? 'sit' : mood, time: wall + i * 0.4 }, dt, this.glance(spot.x, spot.z, f.yaw, b));
        f.group.position.set(spot.x, 0, spot.z + (mood === 'sit-cheer' ? 0.5 : 0)); f.group.rotation.y = f.yaw;
      });
      const c = this.coaches[side];
      if (c) {
        const home = coachSpot(side);
        const m = this.moodOf(s.marks, t, side, false);
        // He drifts along his box with the play.
        const tx = clamp(home.x + (b.x - home.x) * 0.16, side === 'home' ? -27 : 10, side === 'home' ? -10 : 27);
        const z = m.mood === 'bark' ? -25.6 : home.z;
        const step = clamp(tx - (c.group.position.x || tx), -5 * dt, 5 * dt);
        const x = dt > 0.4 ? tx : (c.group.position.x || tx) + step;
        const speed = dt > 0 && dt <= 0.4 ? Math.abs(step) / dt : 0;
        const idle = ((Math.floor(wall / 7) + (side === 'home' ? 0 : 1)) % 2 === 0 ? 'arms-crossed' : 'stand') as Mood;
        c.yaw = turn(c.yaw, speed > 2.4 ? yawTo(step, 0.3) : yawTo(b.x - x, b.z - z), dt > 0.4 ? 1 : k * 0.5);
        c.set({ h: c.h, act: null, phase: 0, speed, stride: 0, along: 1, guard: false, ball: null, mood: m.mood === 'stand' ? (speed > 1.2 ? undefined : idle) : m.mood, time: wall }, dt, this.glance(x, z, c.yaw, b));
        c.group.position.set(x, 0, z); c.group.rotation.y = c.yaw;
      }
    }
    for (const a of this.aides) { a.f.set({ h: a.f.h, act: null, phase: 0, speed: 0, stride: 0, along: 1, guard: false, ball: null, mood: 'sit', time: wall + a.x }, dt, this.glance(a.x, a.z, a.f.yaw, b)); a.f.yaw = clamp(yawTo(b.x - a.x, b.z - a.z), -1, 1) * 0.6; a.f.group.position.set(a.x, 0, a.z); a.f.group.rotation.y = a.f.yaw; }
    this.moveRefs(s, t, dt, b);

    // The ball, spinning backward in the air.
    const old = this.ballAt.clone();
    this.ballAt.set(b.x, Math.max(BALL_R, b.y), b.z);
    this.ball.position.copy(this.ballAt);
    const move = this.ballAt.clone().sub(old);
    if (move.length() > 0.01 && move.length() < 6) { this.ballSpin.set(-move.z, 0, move.x).normalize(); if (this.ballSpin.lengthSq() > 0.5) this.ball.rotateOnWorldAxis(this.ballSpin, seg?.kind === 'fly' ? dt * 9 : dt * 5); }
    for (let i = 0; i < 2; i++) {
      const rx = i ? -RIM_X : RIM_X;
      const hit = s.marks.some((m) => (m.kind === 'made' || m.kind === 'three' || m.kind === 'dunk') && t >= m.t && t - m.t < 0.35 && Math.sign(b.x) === Math.sign(rx));
      this.netPull[i] += ((hit ? 1 : 0) - this.netPull[i]) * Math.min(1, dt * 14);
      moveNet(this.hoops[i], this.netPull[i], wall, this.netPull[i] > 0.004);
      const over = s.marks.some((m) => (m.kind === 'buzzer' || m.kind === 'final') && t >= m.t && t - m.t < 3);
      this.hoops[i].light.color.set('#FF2010').multiplyScalar(over ? 6 : 0.02);
    }
    const e = this.excitement(s.marks, t, base);
    const ease = 1 - Math.exp(-dt * 5);
    this.noise.home += (e.home - this.noise.home) * ease; this.noise.away += (e.away - this.noise.away) * ease;
    this.crowdUniforms.uTime.value = wall; this.crowdUniforms.uHome.value = this.noise.home; this.crowdUniforms.uAway.value = this.noise.away;
    this.aim(s, b, dt, shot, wall);
    this.picture.render(this.scene, this.camera, { hide: this.ground, skip: [], focus: this.lens.focus, blur: this.lens.blur, time: wall });
  }

  private nudge = new Map<string, { x: number; z: number }>();
  /** The script lets people stand in the same spot. Shoulders do not, so whoever is not playing the ball gives way. */
  private spread(s: Script, t: number, dt: number, holder: string | null): Map<string, { x: number; z: number }> {
    const here = s.tracks.filter((tr) => this.setup.people[tr.id]).map((tr) => { const p = playerAt(tr, t); const firm = tr.id === holder || (p.act && ['jumper', 'layup', 'dunk', 'hook', 'freethrow', 'rebound'].includes(p.act)); return { id: tr.id, x: p.x, z: p.z, ox: p.x, oz: p.z, firm }; });
    const GAP = 2.7;
    for (let n = 0; n < 4; n++) for (let i = 0; i < here.length; i++) for (let j = i + 1; j < here.length; j++) {
      const a = here[i], b = here[j]; let dx = b.x - a.x, dz = b.z - a.z; let d = Math.hypot(dx, dz);
      if (d >= GAP || (a.firm && b.firm)) continue;
      if (d < 0.05) { dx = 0.7; dz = i % 2 ? 0.7 : -0.7; d = 1; }
      const push = (GAP - Math.min(GAP, d)) / d; const wa = a.firm ? 0 : b.firm ? 1 : 0.5;
      a.x -= dx * push * wa; a.z -= dz * push * wa; b.x += dx * push * (1 - wa); b.z += dz * push * (1 - wa);
    }
    const k = dt > 0.4 ? 1 : 1 - Math.exp(-dt * 7);
    for (const h of here) { const o = this.nudge.get(h.id) ?? { x: h.x - h.ox, z: h.z - h.oz }; o.x += (h.x - h.ox - o.x) * k; o.z += (h.z - h.oz - o.z) * k; this.nudge.set(h.id, o); }
    return this.nudge;
  }

  private figureOf(tr: Track): Figure { return this.figures.get(tr.id) ?? this.wear(tr.side, tr.id); }
  /** How far his head has to turn to watch the ball. */
  private glance(x: number, z: number, yaw: number, b: P3): number { const d = yawTo(b.x - x, b.z - z) - yaw; return Math.atan2(Math.sin(d), Math.cos(d)); }

  private sides = new Map<string, SideKey>();
  private sideOf(id: string): SideKey {
    let s = this.sides.get(id);
    if (!s) { s = this.setup.bench.home.includes(id) ? 'home' : 'away'; this.sides.set(id, s); }
    return s;
  }

  private moveRefs(s: Script, t: number, dt: number, b: P3): void {
    const dir = Math.abs(b.x) > 6 ? Math.sign(b.x) : s.attack;
    const marks: [number, number][] = [[dir * (HALF_L + 1.5), b.z > 0 ? -8 : 8], [dir * 20, 26.2], [dir * 9 + b.x * 0.15, -24]];
    const call = s.marks.find((m) => m.kind === 'whistle' && t >= m.t && t - m.t < 1.4);
    this.refs.forEach((r, i) => {
      const dx = marks[i][0] - r.x, dz = marks[i][1] - r.z;
      const d = Math.hypot(dx, dz);
      const v = dt > 0.4 ? d / dt : Math.min(d * 2.2, 17);
      if (d > 0.4) { r.x += (dx / d) * v * dt; r.z += (dz / d) * v * dt; }
      const speed = dt > 0.4 || d <= 0.4 ? 0 : v;
      r.f.yaw = turn(r.f.yaw, speed > 6 ? yawTo(dx, dz) : yawTo(b.x - r.x, b.z - r.z), Math.min(1, dt * 8));
      r.f.set({ h: r.f.h, act: null, phase: 0, speed, stride: 0, along: 1, guard: false, ball: null, mood: call && i === Math.floor(call.t * 7) % 3 && speed < 5 ? 'whistle' : undefined, time: t + i }, dt, this.glance(r.x, r.z, r.f.yaw, b));
      r.f.group.position.set(r.x, 0, r.z); r.f.group.rotation.y = r.f.yaw;
    });
  }

  /** Cameras (5.18): the main one sits high at midcourt and pans, like a telecast. */
  private aim(s: Script, b: P3, dt: number, shot: Shot, wall: number): void {
    const cam = this.camera;
    const key = `${shot.camera}:${shot.side ?? ''}`;
    const cut = key !== this.lastCam || dt > 0.4;
    this.lastCam = key;
    const ease = cut ? 1 : 1 - Math.exp(-dt * 2.6);
    this.focus.x += (b.x - this.focus.x) * ease; this.focus.y += (Math.min(b.y, 9) - this.focus.y) * ease; this.focus.z += (b.z - this.focus.z) * ease;
    const f = this.focus;
    for (const o of this.hung) o.visible = shot.camera !== 'above';
    const pos = new THREE.Vector3();
    const at = new THREE.Vector3();
    let fov = 28;
    const side = Math.sign(s.attack);
    switch (shot.camera) {
      case 'sideline': pos.set(clamp(f.x, -34, 34) * 0.86, 5.2, 30.5); at.set(f.x * 0.98, 4 + f.y * 0.18, -6); fov = 46; break;
      case 'baseline': pos.set(side * 55, 8.4, 11); at.set(side * 22 + f.x * 0.25, 4.5, f.z * 0.25 - 2); fov = 52; break;
      case 'coach': { const m = shot.mine ?? 'home'; const c = coachSpot(m); pos.set(c.x + (m === 'home' ? -5 : 5), 8.6, -31.5); at.set(f.x, 3.5, f.z * 0.6 + 2); fov = 58; break; }
      case 'above': pos.set(f.x * 0.25, 70, 0.5); at.set(f.x * 0.25, 0, 0); fov = 46; break;
      case 'replay': pos.set(side * 30, 5.6, 21); at.set(side * (RIM_X - 5) * 0.8 + f.x * 0.2, 5.2 + f.y * 0.25, f.z * 0.4); fov = 40; break;
      case 'cut-coach': { const g = this.coaches[shot.side ?? 'home']; const x = g ? g.group.position.x : coachSpot(shot.side ?? 'home').x; pos.set(x + 5 + Math.sin(wall * 0.2), 5.9, -13.5); at.set(x, 4.7, -26.6); fov = 26; break; }
      default: pos.set(clamp(f.x, -32, 32) * 0.6, 25, 68); at.set(clamp(f.x, -33, 33) * 0.93, 3.4, -2.2); fov = 25.5;
    }
    // Narrow screens need a wider lens to see as much floor.
    fov *= clamp(1.72 / cam.aspect, 0.85, 1.7);
    if (cut) { cam.position.copy(pos); this.look.copy(at); } else { const e2 = 1 - Math.exp(-dt * 5); cam.position.lerp(pos, e2); this.look.lerp(at, e2); }
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov = fov; cam.updateProjectionMatrix(); }
    cam.lookAt(this.look);
    const soft: Partial<Record<Shot['camera'], number>> = { 'cut-coach': 1, replay: 0.35, sideline: 0.12, baseline: 0.1 };
    this.lens.blur = soft[shot.camera] ?? 0;
    this.lens.focus = shot.camera === 'cut-coach' ? cam.position.distanceTo(this.look) : Math.max(8, cam.position.distanceTo(new THREE.Vector3(b.x, 4, b.z)));
  }

  /** Look from anywhere, for checking the art (lab.ts). who: follow this person. */
  peek(from: [number, number, number], at: [number, number, number], fov: number, who?: string): void {
    const g = who === 'coach' ? this.coaches.home?.group : who === 'ref' ? this.refs[0].f.group : who ? this.figures.get(who)?.group : undefined;
    const cam = this.camera; cam.fov = fov; cam.updateProjectionMatrix();
    const o = g ? g.position : new THREE.Vector3(); const y = g ? g.rotation.y : 0;
    const turnBy = (v: [number, number, number]) => new THREE.Vector3(...v).applyAxisAngle(new THREE.Vector3(0, 1, 0), y).add(o);
    cam.position.copy(turnBy(from)); cam.lookAt(turnBy(at));
    this.picture.render(this.scene, cam, { hide: this.ground, skip: [], focus: 10, blur: 0, time: 1 });
  }

  dispose(): void {
    for (const f of this.figures.values()) f.dispose();
    for (const f of [this.coaches.home, this.coaches.away, ...this.aides.map((a) => a.f), ...this.refs.map((r) => r.f)]) f?.dispose();
    for (const t of this.jerseys) t.dispose();
    this.scene.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); for (const x of Array.isArray(m.material) ? m.material : [m.material]) { (x as THREE.MeshStandardMaterial).map?.dispose(); x.dispose(); } } });
    for (const d of this.disposables) d.dispose();
    this.renderer.dispose();
  }
}
