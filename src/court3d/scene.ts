import * as THREE from 'three';
import type { FaceParams } from '../core/types';
import { Rng, clamp, hashString } from '../core/rng';
import { HAIR_COLORS, SKIN_TONES } from '../gen/face';
import { Figure, merge, type Outfit } from './figure';
import { FLOOR, DISPLAY, canvas, inkOn, paintBanner, paintFloor, paintJersey, paintStripes, paintTop, shade, type FloorLook, type Kit } from './paint';
import { ballInHand, pose, type Mood, type V3 } from './pose';
import type { Camera } from '../ui/live/cameras';
import { BENCH_Z, HALF_L, RIM_X, RIM_Y, ballSeg, benchSpot, coachSpot, flight, playerAt, type Mark, type P3, type Script, type SideKey, type Track } from './script';

/** The arena: floor, stands, crowd, benches, lights, players and cameras (5.16-5.18, 5.20). */

export interface Person { face: FaceParams; h: number; bulk: number; number: number }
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
const tex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };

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
  private nets: THREE.Mesh[] = [];
  private netPull = [0, 0];
  private crowdUniforms = { uTime: { value: 0 }, uHome: { value: 0.1 }, uAway: { value: 0.05 } };
  private board: { c: HTMLCanvasElement; g: CanvasRenderingContext2D; t: THREE.CanvasTexture; last: string };
  private focus = new THREE.Vector3(0, 3, 0);
  private look = new THREE.Vector3(0, 3, 0);
  private lastCam = '';
  private noise = { home: 0.1, away: 0.05 };
  private setup: SceneSetup;
  private shadows: boolean;
  /** Things hanging over the floor, which the overhead camera looks past. */
  private hung: THREE.Object3D[] = [];
  private disposables: { dispose: () => void }[] = [];

  constructor(target: HTMLCanvasElement, setup: SceneSetup) {
    this.setup = setup;
    this.shadows = setup.quality !== 'low';
    this.renderer = new THREE.WebGLRenderer({ canvas: target, antialias: setup.quality !== 'low', powerPreference: 'high-performance', preserveDrawingBuffer: false });
    this.renderer.shadowMap.enabled = this.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.scene.background = new THREE.Color('#0B0E15');
    this.scene.fog = new THREE.Fog('#0B0E15', 120, 330);
    this.lights();
    this.floor();
    this.hoop(1); this.hoop(-1);
    this.stands();
    this.sidelines();
    this.board = this.scoreboard();
    this.banners();
    this.ball = this.makeBall();
    this.officials();
  }

  setSize(w: number, h: number): void {
    const q = this.setup.quality;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'medium' ? 1.5 : 1));
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / Math.max(1, h);
    this.camera.updateProjectionMatrix();
  }

  // ---------------- building ----------------

  private lights(): void {
    this.scene.add(new THREE.HemisphereLight('#DDE6F5', '#8A6A48', 1.25));
    const key = new THREE.DirectionalLight('#FFF6E6', 2.5);
    key.position.set(16, 78, 26);
    if (this.shadows) {
      key.castShadow = true;
      const m = this.setup.quality === 'high' ? 4096 : 2048;
      key.shadow.mapSize.set(m, m);
      Object.assign(key.shadow.camera, { left: -56, right: 56, top: 36, bottom: -36, near: 20, far: 120 });
      key.shadow.bias = -0.0008; key.shadow.normalBias = 0.05; key.shadow.radius = 3;
    }
    this.scene.add(key);
    const back = new THREE.DirectionalLight('#C9D8FF', 0.8); back.position.set(-30, 50, -50); this.scene.add(back);
    // Light rigs over the floor, seen from the low cameras.
    const lamp = new THREE.MeshBasicMaterial({ color: '#FFFDF5' });
    const g = new THREE.BoxGeometry(6, 0.5, 2.4);
    const rig = new THREE.InstancedMesh(g, lamp, 18);
    const m = new THREE.Matrix4();
    for (let i = 0; i < 18; i++) rig.setMatrixAt(i, m.makeTranslation(-50 + (i % 6) * 20, 74, -26 + Math.floor(i / 6) * 26));
    this.scene.add(rig); this.hung.push(rig);
    this.disposables.push(g, lamp);
  }

  private floor(): void {
    const mat = new THREE.MeshStandardMaterial({ map: tex(paintFloor(this.setup.floor, null)), roughness: 0.42, metalness: 0 });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR.l, FLOOR.w), mat);
    m.rotation.x = -Math.PI / 2; m.receiveShadow = this.shadows;
    this.scene.add(m);
    if (this.setup.logo) {
      const img = new Image();
      img.onload = () => { mat.map?.dispose(); mat.map = tex(paintFloor(this.setup.floor, img)); mat.needsUpdate = true; };
      img.src = this.setup.logo;
    }
    const slab = new THREE.Mesh(new THREE.PlaneGeometry(460, 420), new THREE.MeshStandardMaterial({ color: '#1A1E27', roughness: 1 }));
    slab.rotation.x = -Math.PI / 2; slab.position.y = -0.06; this.scene.add(slab);
    this.disposables.push(m.geometry, mat, slab.geometry, slab.material as THREE.Material);
  }

  private hoop(s: 1 | -1): void {
    const g = new THREE.Group();
    const pad = new THREE.MeshStandardMaterial({ color: this.setup.colors.home[0], roughness: 0.7 });
    const steel = new THREE.MeshStandardMaterial({ color: '#2A2F3A', roughness: 0.5, metalness: 0.4 });
    const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, rz = 0) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.rotation.z = rz; o.castShadow = this.shadows; g.add(o); return o; };
    box(6, 2.2, 4.4, steel, 56, 1.1, 0);
    box(0.9, 7, 1.4, pad, 52.6, 4, 0, 0.16);
    box(9.4, 0.6, 0.6, steel, 48.3, 10.2, 0, -0.28);
    box(9, 0.35, 0.35, steel, 48.6, 7.9, 0, -0.44);
    const glass = new THREE.Mesh(new THREE.BoxGeometry(0.12, 3.5, 6), new THREE.MeshStandardMaterial({ color: '#DDEBFF', transparent: true, opacity: 0.26, roughness: 0.05, metalness: 0.2 }));
    glass.position.set(43, 10.75, 0); g.add(glass);
    const white = new THREE.MeshBasicMaterial({ color: '#FFFFFF' });
    const bar = (h: number, w: number, y: number, z: number) => { const o = new THREE.Mesh(new THREE.BoxGeometry(0.05, h, w), white); o.position.set(42.92, y, z); g.add(o); };
    bar(0.16, 6, 12.45, 0); bar(0.16, 6, 9.05, 0); bar(3.5, 0.16, 10.75, 2.95); bar(3.5, 0.16, 10.75, -2.95);
    bar(0.14, 2, 11.45, 0); bar(0.14, 2, 10, 0); bar(1.5, 0.14, 10.72, 0.95); bar(1.5, 0.14, 10.72, -0.95);
    box(0.3, 0.55, 6.1, pad, 43, 8.95, 0);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.75, 0.055, 10, 36), new THREE.MeshStandardMaterial({ color: '#E8501C', roughness: 0.4, emissive: '#5A1500' }));
    rim.rotation.x = Math.PI / 2; rim.position.set(RIM_X, RIM_Y, 0); g.add(rim);
    box(0.7, 0.2, 0.5, new THREE.MeshStandardMaterial({ color: '#E8501C' }), 42.7, 9.95, 0);
    const [nc, ng] = canvas(256, 128);
    ng.strokeStyle = '#FFFFFF'; ng.lineWidth = 5;
    for (let i = -8; i <= 16; i++) { ng.beginPath(); ng.moveTo(i * 21.33, 0); ng.lineTo(i * 21.33 + 128, 128); ng.stroke(); ng.beginPath(); ng.moveTo(i * 21.33, 0); ng.lineTo(i * 21.33 - 128, 128); ng.stroke(); }
    const nt = tex(nc); nt.wrapS = THREE.RepeatWrapping;
    const net = new THREE.Mesh(new THREE.CylinderGeometry(0.74, 0.46, 1.5, 20, 4, true), new THREE.MeshBasicMaterial({ map: nt, transparent: true, side: THREE.DoubleSide, alphaTest: 0.25 }));
    net.position.set(RIM_X, RIM_Y - 0.75, 0); g.add(net);
    this.nets.push(net);
    if (s < 0) g.rotation.y = Math.PI;
    this.scene.add(g);
  }

  /** A bowl of seats sized to the real building, with as many people in it as bought tickets. */
  private stands(): void {
    const { capacity, fill, colors, seed, quality, neutral } = this.setup;
    const rng = new Rng(`crowd:${seed}`);
    const small = capacity < 3500;
    const rows = Math.round(clamp(5 + Math.sqrt(capacity) * 0.2, 6, 32));
    const seatMat = new THREE.MeshStandardMaterial({ color: shade(colors.home[0], -0.45), roughness: 0.9 });
    const step = new THREE.MeshStandardMaterial({ color: small ? '#6B5A46' : '#2B303B', roughness: 1 });
    const seats: { x: number; y: number; z: number; yaw: number; zone: 'home' | 'away' | 'student' }[] = [];
    const steps: THREE.BufferGeometry[] = [];
    const backs: THREE.BufferGeometry[] = [];
    const box = (into: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); into.push(b); };
    for (let r = 0; r < rows; r++) {
      const deck = r >= 14 ? 1 : 0;
      const y = 0.6 + r * 1.05 + (deck ? 5 + (r - 14) * 0.5 : 0);
      const out = r * 2.55 + deck * 5;
      const zFar = -(BENCH_Z * -1 + 5 + out);
      const zNear = 33 + out;
      const xEnd = 58 + out;
      const long = small ? 88 : 100;
      const wide = 52;
      box(steps, long, 1.05, 2.55, 0, y - 0.52, zFar); box(backs, long, 0.9, 0.16, 0, y + 1.4, zFar - 1.1);
      if (r < 9) { box(steps, long, 1.05, 2.55, 0, y - 0.52, zNear); box(backs, long, 0.9, 0.16, 0, y + 1.4, zNear + 1.1); }
      const ends = !small || r < 5;
      if (ends) for (const s of [-1, 1]) { box(steps, 2.55, 1.05, wide, s * xEnd, y - 0.52, small ? 0 : -1); box(backs, 0.16, 0.9, wide, s * (xEnd + 1.1), y + 1.4, 0); }
      const gap = quality === 'low' ? 3.1 : 2.05;
      // Rounded corners join the sides to the ends.
      if (!small) for (const s of [-1, 1]) for (const n of [-1, 1]) {
        if (n > 0 && r >= 9) continue;
        const rad = 8 + out;
        const parts = 6;
        const cz = n * (n < 0 ? 27 : 25);
        for (let k = 0; k < parts; k++) {
          const a = ((k + 0.5) / parts) * (Math.PI / 2);
          const w = (rad * Math.PI) / 2 / parts + 0.9;
          for (const [into, h, d, y2, push] of [[steps, 1.05, 2.55, y - 0.52, 0], [backs, 0.9, 0.16, y + 1.4, 1.1]] as [THREE.BufferGeometry[], number, number, number, number][]) { const b = new THREE.BoxGeometry(w, h, d); b.rotateY(-s * n * a); b.translate(s * (50 + Math.sin(a) * (rad + push)), y2, cz + n * Math.cos(a) * (rad + push)); into.push(b); }
        }
        const count = Math.floor((rad * Math.PI) / 2 / gap);
        for (let k = 1; k < count; k++) { const a = (k / count) * (Math.PI / 2); if (Math.abs(a - Math.PI / 4) < 1.6 / rad) continue; const x = s * (50 + Math.sin(a) * rad), z = cz + n * Math.cos(a) * rad; seats.push({ x, y, z, yaw: Math.atan2(-s * Math.sin(a), -n * Math.cos(a)), zone: 'home' }); }
      }
      for (let x = -long / 2 + 1; x < long / 2; x += gap) {
        if (Math.abs(((x + 200) % 25) - 12) < 1.6) continue; // aisles
        seats.push({ x, y, z: zFar, yaw: 0, zone: x > 25 && r < 6 ? 'away' : 'home' });
        if (r < 9) seats.push({ x, y, z: zNear, yaw: Math.PI, zone: 'home' });
      }
      if (ends) for (let z = -wide / 2 + 1; z < wide / 2; z += gap) for (const s of [-1, 1]) seats.push({ x: s * xEnd, y, z, yaw: -s * Math.PI / 2, zone: s < 0 && r < 11 ? 'student' : 'home' });
    }
    const st = new THREE.Mesh(merge(steps), step); st.receiveShadow = false; this.scene.add(st);
    this.scene.add(new THREE.Mesh(merge(backs), seatMat));

    // Fill from the floor up, students first, the way real buildings do.
    const full = seats.filter((q, i) => { const base = q.zone === 'student' ? fill + 0.28 : fill * 1.12 - (q.y / 60) * (1 - fill); return (hashString(`${seed}:${i}`) % 1000) / 1000 < base; });
    const body = merge([(() => { const b = new THREE.CylinderGeometry(0.52, 0.62, 1.75, 6, 1); b.scale(1, 1, 0.72); b.translate(0, 1.55, 0); return b; })(), (() => { const l = new THREE.BoxGeometry(0.95, 0.55, 1.2); l.translate(0, 0.62, 0.55); return l; })()]);
    const headG = merge([new THREE.IcosahedronGeometry(0.4, 1).translate(0, 2.85, 0.05)]);
    const hairG = merge([new THREE.IcosahedronGeometry(0.43, 1).translate(0, 2.96, -0.06)]);
    const cloth = new THREE.MeshLambertMaterial({ color: '#FFFFFF' });
    const skin = new THREE.MeshLambertMaterial({ color: '#FFFFFF' });
    const hop = (m: THREE.MeshLambertMaterial) => {
      m.onBeforeCompile = (s) => {
        Object.assign(s.uniforms, this.crowdUniforms);
        s.vertexShader = `uniform float uTime; uniform float uHome; uniform float uAway; attribute vec2 aFan;\n${s.vertexShader}`.replace('#include <begin_vertex>', `#include <begin_vertex>
          float amp = aFan.y > 1.5 ? uAway : uHome * (aFan.y > 0.5 ? 1.5 : 0.85);
          float up = smoothstep(0.35, 0.75, amp + fract(aFan.x * 7.13) * 0.35 - 0.12);
          transformed.y += up * (0.75 + 0.55 * abs(sin(uTime * (5.0 + fract(aFan.x) * 2.0) + aFan.x * 40.0)) * amp) + 0.03 * sin(uTime * 1.3 + aFan.x * 30.0);
          transformed.x += 0.05 * sin(uTime * 0.9 + aFan.x * 50.0);`);
      };
    };
    hop(cloth); hop(skin);
    const fans = new THREE.InstancedMesh(body, cloth, full.length);
    const heads = new THREE.InstancedMesh(headG, skin, full.length);
    const hair = new THREE.InstancedMesh(hairG, skin, full.length);
    const info = new Float32Array(full.length * 2);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    const plain = ['#E9EAEC', '#2A2E37', '#6A7280', '#A33B32', '#355C8C', '#4B6B4F', '#C9B68F', '#111418', '#8A8F99'];
    full.forEach((p, i) => {
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), p.yaw + rng.range(-0.25, 0.25));
      const s = rng.range(0.9, 1.08);
      m.compose(new THREE.Vector3(p.x + rng.range(-0.2, 0.2), p.y, p.z + rng.range(-0.15, 0.15)), q, new THREE.Vector3(s, s * rng.range(0.94, 1.05), s));
      fans.setMatrixAt(i, m); heads.setMatrixAt(i, m); hair.setMatrixAt(i, m);
      const mine = p.zone === 'away' ? colors.away : neutral && p.x > 0 ? colors.away : colors.home;
      const color = p.zone === 'student' ? (rng.chance(0.86) ? mine[0] : '#FFFFFF') : rng.chance(0.52) ? mine[rng.chance(0.75) ? 0 : 1] : rng.pick(plain);
      fans.setColorAt(i, c.set(color).multiplyScalar(rng.range(0.7, 1)));
      heads.setColorAt(i, c.set(rng.pick(SKIN_TONES)).multiplyScalar(0.92));
      hair.setColorAt(i, c.set(rng.pick(HAIR_COLORS)));
      info[i * 2] = rng.next(); info[i * 2 + 1] = p.zone === 'away' || (neutral && p.x > 0) ? 2 : p.zone === 'student' ? 1 : 0;
    });
    for (const x of [fans, heads, hair]) { x.geometry.setAttribute('aFan', new THREE.InstancedBufferAttribute(info, 2)); x.frustumCulled = false; this.scene.add(x); }
    // Walls behind a small gym; darkness behind a big one.
    if (small) { const wall = new THREE.Mesh(new THREE.BoxGeometry(150 + rows * 5, 44, 2), new THREE.MeshStandardMaterial({ color: '#8C8578', roughness: 1 })); wall.position.set(0, 22, -(38 + rows * 2.55)); this.scene.add(wall); const stripe = new THREE.Mesh(new THREE.BoxGeometry(150 + rows * 5, 5, 0.3), new THREE.MeshStandardMaterial({ color: colors.home[0] })); stripe.position.set(0, 25, -(36.8 + rows * 2.55)); this.scene.add(stripe); }
    else {
      const [rc, rg] = canvas(4096, 64);
      rg.fillStyle = shade(colors.home[0], -0.55); rg.fillRect(0, 0, 4096, 64); rg.fillStyle = inkOn('#101010', colors.home[1]); rg.font = `800 50px ${DISPLAY}`; rg.textBaseline = 'middle'; rg.textAlign = 'center';
      for (let i = 0; i < 8; i++) rg.fillText(i % 2 ? this.setup.floor.baselineText : this.setup.floor.arena.toUpperCase(), 256 + i * 512, 34, 460);
      const ribbon = new THREE.MeshBasicMaterial({ map: tex(rc) });
      const y = 0.6 + Math.min(rows, 14) * 1.05 + 3.2;
      const out = Math.min(rows, 14) * 2.55;
      const far = new THREE.Mesh(new THREE.PlaneGeometry(100, 2), ribbon); far.position.set(0, y, -(35.4 + out)); this.scene.add(far);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(52, 2), ribbon); e.position.set(s * (58.4 + out), y, 0); e.rotation.y = -s * Math.PI / 2; this.scene.add(e); }
    }
  }

  private wear(side: SideKey, id: string): Figure {
    const s = this.setup;
    const p = s.people[id];
    const k = s.kits[side];
    const top = tex(paintJersey(k, p.number));
    this.jerseys.push(top);
    const shoes = [k.trim, '#F4F4F4', '#17191E', '#F4F4F4'][hashString(`shoe:${id}`) % 4];
    const f = new Figure({ h: p.h, bulk: p.bulk, face: p.face, id, shadow: this.shadows, outfit: { kind: 'player', top, legs: k.jersey, trim: k.trim, shoes } });
    f.group.visible = false;
    this.scene.add(f.group);
    this.figures.set(id, f);
    return f;
  }

  private sidelines(): void {
    const s = this.setup;
    const chair = new THREE.MeshStandardMaterial({ color: '#1D212B', roughness: 0.8 });
    const seats: THREE.BufferGeometry[] = [];
    const pad = (w: number, h: number, d: number, x: number, y: number, z: number) => { const b = new THREE.BoxGeometry(w, h, d); b.translate(x, y, z); seats.push(b); };
    for (const side of ['home', 'away'] as const) {
      for (let i = 0; i < 9; i++) { const b = benchSpot(side, i); pad(2, 0.25, 1.7, b.x, 1.5, b.z - 0.2); pad(2, 1.8, 0.2, b.x, 2.6, b.z - 1.05); pad(1.7, 1.4, 0.2, b.x, 0.75, b.z - 0.6); }
      // Two assistants, then players.
      const c = s.colors[side];
      const suits = ['#23262E', '#3A4152', '#4A4238', '#1B2A44'];
      const face = s.coaches[side];
      const h0 = hashString(`${s.seed}:${side}`);
      if (face) {
        const polo = h0 % 3 === 0;
        const top = tex(paintTop(polo ? 'polo' : 'suit', polo ? c[0] : suits[h0 % 4], polo ? inkOn(c[0], c[1]) : c[0])); this.jerseys.push(top);
        const outfit: Outfit = { kind: 'coach', top, sleeves: polo ? c[0] : suits[h0 % 4], legs: polo ? '#2B2F38' : suits[h0 % 4], trim: c[1], shoes: '#17130F', longSleeves: !polo || h0 % 2 === 0 };
        const f = new Figure({ h: 6 + ((h0 >> 3) % 5) / 12, bulk: face.build, face, id: `coach:${side}`, shadow: this.shadows, outfit });
        this.scene.add(f.group);
        this.coaches[side] = f;
      }
      for (let i = 0; i < 2; i++) {
        const r = new Rng(`aide:${s.seed}:${side}:${i}`);
        const fp: FaceParams = { shape: r.next(), jaw: r.next(), skin: r.int(0, 7), hairStyle: r.int(1, 3), hairColor: r.int(0, 3), hairline: r.next(), facialHair: r.int(0, 4), eyebrows: 0.5, eyes: 0.5, nose: 0.5, mouth: 0.5, ears: 0.5, glasses: 0, age: 38, build: r.next() };
        const f = new Figure({ h: 6.1, bulk: 0.5, face: fp, id: `aide:${side}${i}`, shadow: this.shadows, outfit: { kind: 'staff', top: c[0], sleeves: c[0], legs: '#2B2F38', trim: c[1], shoes: '#E8E8E8', longSleeves: true } });
        const b = benchSpot(side, i);
        this.scene.add(f.group);
        this.aides.push({ f, side, x: b.x, z: b.z });
      }
      for (const id of s.bench[side]) this.wear(side, id);
    }
    const m = new THREE.Mesh(merge(seats), chair); m.castShadow = this.shadows; this.scene.add(m);
    // Scorer's table with the home colors on the front.
    const [tc, tg] = canvas(1024, 96);
    tg.fillStyle = s.colors.home[0]; tg.fillRect(0, 0, 1024, 96); tg.fillStyle = inkOn(s.colors.home[0], s.colors.home[1]); tg.font = `800 74px ${DISPLAY}`; tg.textAlign = 'center'; tg.textBaseline = 'middle'; tg.fillText(s.floor.baselineText, 512, 52, 900);
    const front = new THREE.MeshStandardMaterial({ map: tex(tc) });
    const plain = new THREE.MeshStandardMaterial({ color: '#20242E' });
    const table = new THREE.Mesh(new THREE.BoxGeometry(18, 2.5, 2), [plain, plain, plain, plain, front, plain]); table.position.set(0, 1.25, BENCH_Z + 0.4); table.castShadow = this.shadows; this.scene.add(table);
  }

  private officials(): void {
    const t = tex(paintStripes()); t.wrapS = THREE.RepeatWrapping; t.repeat.set(2, 1);
    this.jerseys.push(t);
    for (let i = 0; i < 3; i++) {
      const r = new Rng(`ref:${this.setup.seed}:${i}`);
      const face: FaceParams = { shape: r.next(), jaw: r.next(), skin: r.int(0, 7), hairStyle: r.int(0, 3), hairColor: r.pick([0, 1, 7]), hairline: r.next(), facialHair: 0, eyebrows: 0.5, eyes: 0.5, nose: 0.5, mouth: 0.5, ears: 0.5, glasses: 0, age: 46, build: 0.4 };
      const f = new Figure({ h: 5.95 + r.next() * 0.3, bulk: 0.4, face, id: `ref${i}`, shadow: this.shadows, outfit: { kind: 'ref', top: t, sleeves: '#24272E', legs: '#16181D', trim: '#FFFFFF', shoes: '#101114' } });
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
    const t = tex(c);
    const face = new THREE.MeshBasicMaterial({ map: t });
    const dark = new THREE.MeshStandardMaterial({ color: '#141821' });
    const big = this.setup.capacity >= 3500;
    if (big) {
      const o = new THREE.Mesh(new THREE.BoxGeometry(22, 11, 14), [face, face, dark, dark, face, face]); o.position.set(0, 44, 0); this.scene.add(o);
      this.hung.push(o);
      const ring = new THREE.Mesh(new THREE.BoxGeometry(23, 1.4, 15), new THREE.MeshBasicMaterial({ color: this.setup.colors.home[0] })); ring.position.set(0, 37.6, 0); this.scene.add(ring); this.hung.push(ring);
    } else for (const s of [-1, 1]) { const o = new THREE.Mesh(new THREE.BoxGeometry(12, 6, 0.6), [dark, dark, dark, dark, face, dark]); o.position.set(s * 62, 20, -6); o.rotation.y = -s * Math.PI / 2; this.scene.add(o); }
    return { c, g, t, last: '' };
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
  }

  private banners(): void {
    const { titles, finalFours, colors, neutral, capacity } = this.setup;
    if (neutral) return;
    const list: string[][] = [];
    if (titles) list.push(['NATIONAL', 'CHAMPIONS', String(titles)]);
    if (finalFours) list.push(['FINAL', 'FOURS', String(finalFours)]);
    const small = capacity < 3500;
    list.forEach((l, i) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 13.5), new THREE.MeshStandardMaterial({ map: tex(paintBanner(l, i % 2 ? colors.home[1] : colors.home[0], inkOn(i % 2 ? colors.home[1] : colors.home[0], i % 2 ? colors.home[0] : colors.home[1]))), side: THREE.DoubleSide, roughness: 1 }));
      m.position.set((i - (list.length - 1) / 2) * 12 - 34, small ? 33 : 47, small ? -44 : -36);
      this.scene.add(m);
    });
  }

  // ---------------- one frame ----------------

  private ballAt = new THREE.Vector3(0, 5, 0);

  /** Where a player's ball is in the world at a moment in the script. */
  private carried(s: Script, tr: Track, t: number, dribble: boolean, clock: number): P3 {
    const p = playerAt(tr, t);
    const h = this.setup.people[tr.id].h;
    const yaw = this.facing(s, tr, t, p);
    const b = ballInHand(p.act, p.phase, h, dribble, clock, p.speed);
    return { x: p.x + b.x * Math.cos(yaw) + b.z * Math.sin(yaw), y: b.y, z: p.z - b.x * Math.sin(yaw) + b.z * Math.cos(yaw) };
  }

  private facing(s: Script, tr: Track, t: number, p: ReturnType<typeof playerAt>): number {
    const offense = tr.side === s.offense;
    const seg = ballSeg(s, t);
    const rimX = s.attack * RIM_X;
    if (p.act && ['jumper', 'layup', 'dunk', 'hook', 'freethrow'].includes(p.act)) return yawTo((p.x > 0 ? RIM_X : -RIM_X) - p.x, -p.z);
    if (p.act === 'huddle') return yawTo((tr.side === 'home' ? -19 : 19) - p.x, -25.5 - p.z);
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
    for (const tr of s.tracks) {
      if (!this.setup.people[tr.id]) continue;
      const f = this.figures.get(tr.id) ?? this.wear(tr.side, tr.id);
      const p = playerAt(tr, t);
      seen.add(tr.id);
      const benchward = p.z < -26 && p.speed < 0.2 && !p.act;
      f.group.visible = true;
      const want = benchward ? 0 : this.facing(s, tr, t, p);
      f.yaw = dt > 0.4 || p.act === 'jumper' ? want : turn(f.yaw, want, k);
      f.stride += p.speed * dt * (Math.PI / (0.42 * f.h)) * 0.5;
      const has = seg && (seg.kind === 'hold' || seg.kind === 'dribble') && seg.id === tr.id;
      const dx = b.x - p.x, dz = b.z - p.z;
      const local: V3 | null = has ? { x: dx * Math.cos(f.yaw) - dz * Math.sin(f.yaw), y: b.y, z: dx * Math.sin(f.yaw) + dz * Math.cos(f.yaw) } : null;
      const along = p.speed > 0.5 ? (p.vx * Math.sin(f.yaw) + p.vz * Math.cos(f.yaw)) / p.speed : 1;
      const close = Math.abs(p.x - s.attack * RIM_X) < 32;
      f.set(pose({ h: f.h, act: p.act, phase: p.phase, speed: p.speed, stride: f.stride, along, guard: tr.side !== s.offense && close && p.speed < 12, ball: local, time: wall + f.stride * 0.01 }));
      f.group.position.set(p.x, 0, p.z);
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
        f.set(pose({ h: f.h, act: null, phase: 0, speed: 0, stride: 0, along: 1, guard: false, ball: null, mood: mood === 'sit-cheer' && (i + side.length) % 3 === 2 ? 'sit' : mood, time: wall + i * 0.4 }));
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
        c.stride += speed * dt * 1.2;
        const idle = ((Math.floor(wall / 7) + (side === 'home' ? 0 : 1)) % 2 === 0 ? 'arms-crossed' : 'stand') as Mood;
        c.yaw = turn(c.yaw, speed > 2.4 ? yawTo(step, 0.3) : yawTo(b.x - x, b.z - z), dt > 0.4 ? 1 : k * 0.5);
        c.set(pose({ h: c.h, act: null, phase: 0, speed, stride: c.stride, along: 1, guard: false, ball: null, mood: m.mood === 'stand' ? (speed > 1.2 ? undefined : idle) : m.mood, time: wall }));
        c.group.position.set(x, 0, z); c.group.rotation.y = c.yaw;
      }
    }
    for (const a of this.aides) { a.f.set(pose({ h: a.f.h, act: null, phase: 0, speed: 0, stride: 0, along: 1, guard: false, ball: null, mood: 'sit', time: wall + a.x })); a.f.yaw = clamp(yawTo(b.x - a.x, b.z - a.z), -1, 1) * 0.6; a.f.group.position.set(a.x, 0, a.z); a.f.group.rotation.y = a.f.yaw; }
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
      const n = this.nets[i]; const w = this.netPull[i];
      n.scale.set(1 + w * 0.12 * Math.sin(wall * 30), 1 + w * 0.22, 1 + w * 0.12); n.position.y = RIM_Y - 0.75 * n.scale.y;
    }
    const e = this.excitement(s.marks, t, base);
    const ease = 1 - Math.exp(-dt * 5);
    this.noise.home += (e.home - this.noise.home) * ease; this.noise.away += (e.away - this.noise.away) * ease;
    this.crowdUniforms.uTime.value = wall; this.crowdUniforms.uHome.value = this.noise.home; this.crowdUniforms.uAway.value = this.noise.away;
    this.aim(s, b, dt, shot, wall);
    this.renderer.render(this.scene, this.camera);
  }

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
      r.f.stride += speed * dt * 0.62;
      r.f.yaw = turn(r.f.yaw, speed > 6 ? yawTo(dx, dz) : yawTo(b.x - r.x, b.z - r.z), Math.min(1, dt * 8));
      r.f.set(pose({ h: r.f.h, act: null, phase: 0, speed, stride: r.f.stride, along: 1, guard: false, ball: null, mood: call && i === Math.floor(call.t * 7) % 3 && speed < 5 ? 'whistle' : undefined, time: t }));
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
