import * as THREE from 'three';
import type { Cast } from './body';
import { Rig, type Stance } from './rig';
import { CHANT_BEAT, type Chant, type Feeling, type Room } from './mood';
import fansUrl from './people/fans.json?url';
import fansPic from './people/fans.jpg';

/**
 * The fans' bodies and moves (5.20). There are thousands of them, so each move is worked out once per kind of body and
 * stored as a picture of bone positions. The graphics card reads two of those moves for each fan and blends them; the
 * computer only decides who does what.
 */

type Slice = [number, number];
interface LevelFile { n: number; pos: Slice; nor: Slice; uv: Slice; bone: Slice; weight: Slice; part: Slice; index: Slice }
export interface FanBody { name: string; man: boolean; cap: boolean; tall: number; joints: THREE.Vector3[]; mouth: THREE.Vector3; eye: THREE.Vector3; levels: THREE.BufferGeometry[] }
export interface FanKit { bodies: FanBody[]; pic: THREE.Texture }

let loading: Promise<FanKit> | null = null;
export function loadFans(): Promise<FanKit> { loading ??= fetchFans().catch((e) => { loading = null; throw e; }); return loading; }
async function fetchFans(): Promise<FanKit> {
  const [file, pic] = await Promise.all([fetch(fansUrl).then((r) => { if (!r.ok) throw new Error(`Could not load the crowd (${r.status})`); return r.json(); }), new THREE.TextureLoader().loadAsync(fansPic)]);
  pic.colorSpace = THREE.SRGBColorSpace; pic.anisotropy = 4;
  const s = atob(file.data); const b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  const buf = b.buffer; const v = (a: number[]) => new THREE.Vector3(a[0], a[1], a[2]);
  type Raw = { joints: number[][]; mouth: number[]; eye: number[]; tall: number; man: boolean; levels: LevelFile[] };
  const bodies = Object.entries(file.fans as Record<string, Raw>).map(([name, f]): FanBody => {
    const levels = f.levels.map((l) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(buf, ...l.pos), 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(buf, ...l.nor), 3, true)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(buf, ...l.uv), 2));
      const bone = new Uint8Array(buf, ...l.bone), weight = new Uint8Array(buf, ...l.weight), part = new Uint8Array(buf, ...l.part);
      const info = new Float32Array(l.n * 4); for (let i = 0; i < l.n; i++) { info[i * 4] = bone[i * 2]; info[i * 4 + 1] = bone[i * 2 + 1]; info[i * 4 + 2] = weight[i * 2] / 255; info[i * 4 + 3] = part[i]; }
      g.setAttribute('aInfo', new THREE.BufferAttribute(info, 4)); g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, ...l.index), 1));
      return g;
    });
    return { name, man: f.man, cap: name === 'crew', tall: f.tall, joints: f.joints.map(v), mouth: v(f.mouth), eye: v(f.eye), levels };
  });
  return { bodies, pic };
}

// ---------------- moves ----------------

export type Move = 'sit' | 'sitTalk' | 'sitClap' | 'sitTense' | 'sitSad' | 'stand' | 'standClap' | 'armsUp' | 'fist' | 'hold' | 'boo' | 'thumbs' | 'headHands' | 'defense' | 'wave' | 'claps';
/** Seconds each move takes before it repeats. */
export const LOOP: Record<Move, number> = { sit: 7, sitTalk: 5, sitClap: 0.42, sitTense: 5, sitSad: 5, stand: 6, standClap: 0.4, armsUp: 0.62, fist: 0.6, hold: 1.6, boo: 1.8, thumbs: 1.1, headHands: 4, defense: CHANT_BEAT.defense, wave: 0.9, claps: CHANT_BEAT.claps };
export const MOVES = Object.keys(LOOP) as Move[];
const FRAMES = 24;
const ROWS = FRAMES + 1;
const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const TAU = Math.PI * 2;
/** How far apart the hands are at a moment of a clap: 0 together, 1 open. */
const apart = (u: number) => Math.min(1, Math.abs(Math.sin(u * Math.PI)) * 1.25);
/** The beats of the two chants, as parts of a loop. "DE-FENSE", then two stomps. Clap, clap, clap-clap-clap. */
export const DEFENSE_BEATS = [0, 0.25, 0.5, 0.75], CLAP_BEATS = [0, 0.25, 0.5, 0.625, 0.75];
const since = (u: number, beats: number[]) => { let best = 1; for (const b of beats) best = Math.min(best, (u - b + 1) % 1); return best; };

function stance(m: Move, u: number, b: FanBody, seatY: number): Stance {
  const k = b.tall / 1.78, hip = b.joints[0].y, w = Math.sin(u * TAU), w2 = Math.sin(u * TAU * 2);
  const sit = m.startsWith('sit');
  const s: Stance = sit
    ? { hip: V(0, seatY + 0.1 * k, -0.17), lean: 0.02 + w * 0.012, twist: 0, nod: 0.05, look: w * 0.14, footL: V(0.13, 0, 0.3 * k), footR: V(-0.13, 0, 0.27 * k), handL: V(0.13, seatY + 0.2 * k, 0.17 * k), handR: V(-0.13, seatY + 0.2 * k, 0.17 * k), palmL: V(0, -1, 0), palmR: V(0, -1, 0), elbow: V(0.9, -0.7, -0.5) }
    : { hip: V(w * 0.012, hip - 0.015, 0), lean: 0.02, twist: w * 0.03, nod: 0.06, look: w * 0.12, footL: V(0.13, 0, 0.02), footR: V(-0.13, 0, -0.02), handL: V(0.24 * k, hip * 0.88, 0.1), handR: V(-0.24 * k, hip * 0.88, 0.08) };
  const chest = s.hip.y + 0.36 * k, head = s.hip.y + 0.72 * k, z = s.hip.z;
  const clap = (y: number, o: number, reach = 0.34) => { s.handL = V(0.03 + 0.17 * o, y, z + reach * k); s.handR = V(-0.03 - 0.17 * o, y, z + reach * k); s.palmL = V(-1, 0, 0); s.palmR = V(1, 0, 0); s.elbow = V(0.9, -0.8, -0.2); };
  switch (m) {
    case 'sitTalk': s.look = 0.75 + w * 0.12; s.twist = 0.22; s.lean = 0.05; s.nod = 0.06 * w2; s.handR = V(-0.1 + 0.08 * w, chest - 0.02 + 0.05 * w2, z + 0.34 * k); s.palmR = V(0.4, 0.7, 0.3); break;
    case 'sitClap': s.lean = 0.1; clap(chest + 0.02, apart(u)); break;
    case 'sitTense': s.lean = 0.62 + w * 0.02; s.nod = -0.12; s.handL = V(0.035, seatY + 0.34 * k, z + 0.52 * k); s.handR = V(-0.035, seatY + 0.33 * k, z + 0.53 * k); s.palmL = V(-1, 0, 0); s.palmR = V(1, 0, 0); s.elbow = V(1, -0.9, 0); break;
    case 'sitSad': s.lean = 0.3; s.nod = 0.42 + w * 0.05; s.look = w * 0.2; s.handL = V(0.1, head + 0.02, z + 0.24 * k); s.handR = V(-0.1, head + 0.02, z + 0.24 * k); s.palmL = V(-0.6, -0.2, -0.8); s.palmR = V(0.6, -0.2, -0.8); s.elbow = V(0.7, -0.8, 0.5); break;
    case 'standClap': clap(chest + 0.1 * k, apart(u)); s.hip.y -= 0.01 * w; break;
    case 'armsUp': { const j = Math.max(0, w); s.hip.y += j * 0.12 - 0.03; s.footL.y = s.footR.y = j * 0.1; s.nod = -0.16; const up = head + (0.4 + 0.06 * w) * k; s.handL = V(0.3 * k, up, 0.12); s.handR = V(-0.28 * k, up + 0.03, 0.14); s.palmL = s.palmR = V(0, 0, 1); s.elbow = V(1, 0, 0.1); break; }
    case 'fist': { const p = Math.max(0, w); s.lean = 0.06 + p * 0.05; s.nod = -0.08; s.twist = 0.14 * w; s.handR = V(-0.22 * k, head - 0.08 + 0.36 * p * k, 0.24); s.palmR = V(0.4, 0, 1); s.handL = V(0.2 * k, chest - 0.06, 0.26); s.palmL = V(-1, 0, 0.2); s.elbow = V(0.8, -0.8, 0); break; }
    // Three fingers up, held there.
    case 'hold': s.nod = -0.1; s.handL = V(0.25 * k + 0.02 * w, head + 0.4 * k, 0.1); s.handR = V(-0.25 * k + 0.02 * w, head + 0.42 * k, 0.1); s.palmL = s.palmR = V(0, 0, 1); s.elbow = V(1, -0.1, 0.1); break;
    case 'boo': { const p = 0.5 + 0.5 * w; s.lean = 0.12 + 0.07 * p; s.nod = -0.06; const y = b.mouth.y - 0.03 + (s.hip.y - hip); s.handL = V(0.085, y, b.mouth.z + 0.1 + p * 0.03); s.handR = V(-0.085, y, b.mouth.z + 0.1 + p * 0.03); s.palmL = V(-1, 0, -0.2); s.palmR = V(1, 0, -0.2); s.elbow = V(1, -0.5, 0.1); break; }
    case 'thumbs': s.lean = 0.1; s.nod = 0.02; s.twist = -0.12; s.handR = V(-0.24 * k, chest + (0.13 + 0.07 * w) * k, 0.46 * k); s.palmR = V(1, -0.3, 0); s.handL = V(0.24 * k, chest + (0.1 - 0.05 * w) * k, 0.42 * k); s.palmL = V(-1, -0.3, 0); break;
    case 'headHands': s.nod = 0.12 + 0.1 * w; s.lean = -0.03; s.handL = V(0.09, b.eye.y + 0.13, b.eye.z - 0.05); s.handR = V(-0.09, b.eye.y + 0.13, b.eye.z - 0.05); s.palmL = V(-0.3, -1, -0.1); s.palmR = V(0.3, -1, -0.1); s.elbow = V(1, 0.1, 0.35); break;
    case 'defense': { const h = Math.max(0, 1 - since(u, DEFENSE_BEATS) * 7); const second = u >= 0.47 && u < 0.97; if (second) clap(chest + 0.24 * k, 1 - h); else { s.handL = V(0.2 * k, chest + 0.16 * k + 0.04 * h, 0.2 + 0.3 * h * k); s.handR = V(-0.2 * k, chest + 0.16 * k + 0.04 * h, 0.2 + 0.3 * h * k); s.palmL = s.palmR = V(0, 0.1, 1); } s.hip.y -= 0.035 * h; s.lean = 0.05 + 0.04 * h; break; }
    case 'claps': { const h = Math.max(0, 1 - since(u, CLAP_BEATS) * 11); clap(head + 0.16 * k, 1 - h, 0.24); s.elbow = V(1, -0.2, 0.2); s.hip.y -= 0.02 * h; break; }
    case 'wave': { const x = w * 0.26 * k; s.hip.x = w * 0.05; s.nod = -0.08; s.handL = V(0.22 * k + x, head + (0.38 - 0.05 * Math.abs(w)) * k, 0.18); s.handR = V(-0.22 * k + x, head + (0.38 - 0.05 * Math.abs(w)) * k, 0.18); s.palmL = s.palmR = V(0, 0, 1); s.elbow = V(1, 0, 0); break; }
    default: break;
  }
  return s;
}

/** Every move of one body, as a picture: across, three texels a bone; down, the frames of each move. */
export function moveSheet(cast: Cast, b: FanBody, seatY: number): THREE.DataTexture {
  const rig = new Rig(cast, b.joints); const nb = cast.bones.length; const row = nb * 12;
  const data = new Float32Array(row * ROWS * MOVES.length);
  MOVES.forEach((m, i) => { for (let f = 0; f < ROWS; f++) { rig.strike(stance(m, (f % FRAMES) / FRAMES, b, seatY)); for (let j = 0; j < nb; j++) rig.skin(j, data, (i * ROWS + f) * row + j * 12); } });
  const half = new Uint16Array(data.length); for (let i = 0; i < data.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
  const t = new THREE.DataTexture(half, nb * 3, ROWS * MOVES.length, THREE.RGBAFormat, THREE.HalfFloatType);
  t.magFilter = t.minFilter = THREE.LinearFilter; t.generateMipmaps = false; t.needsUpdate = true;
  return t;
}
/** Where a moment of a move sits in the sheet, in texels from the top. */
const rowOf = (m: number, u: number) => m * ROWS + 0.5 + (u - Math.floor(u)) * FRAMES;

// ---------------- who does what ----------------

export type FanZone = 'home' | 'away' | 'student';
const AT = Object.fromEntries(MOVES.map((m, i) => [m, i])) as Record<Move, number>;
const TIMES = MOVES.map((m) => LOOP[m]);
const fr = (x: number) => x - Math.floor(x);

/** What one fan does now. `own` is his nature, 0 to 1: how easily he gets out of his seat. `dice` changes with each new feeling. */
export function pickMove(zone: FanZone, own: number, dice: number, f: Feeling, chant: Chant | null): Move {
  const wild = zone === 'student' ? own * 0.35 + 0.65 : own;
  const up = zone === 'student' || f.energy + wild * 0.5 > 0.82;
  const strong = f.size + wild * 0.55;
  switch (f.feel) {
    case 'erupt': return strong < 0.86 ? (dice < 0.5 ? 'standClap' : 'sitClap') : dice < 0.44 ? 'armsUp' : dice < 0.62 ? 'fist' : dice < 0.76 ? 'hold' : 'standClap';
    case 'cheer': return strong > 1.02 ? (dice < 0.34 ? 'armsUp' : dice < 0.5 ? 'fist' : dice < 0.62 ? 'hold' : 'standClap') : strong > 0.52 ? (up ? 'standClap' : 'sitClap') : up ? 'stand' : 'sit';
    case 'clap': return strong > 0.6 ? (up ? 'standClap' : 'sitClap') : up ? 'stand' : 'sit';
    case 'groan': return strong > 0.72 ? (up ? (dice < 0.6 ? 'headHands' : 'stand') : dice < 0.55 ? 'sitSad' : 'sitTense') : up ? 'stand' : 'sit';
    case 'gasp': return strong > 0.7 ? 'headHands' : up ? 'stand' : 'sitTense';
    case 'boo': return strong > 0.95 || (up && strong > 0.7) ? (dice < 0.55 ? 'boo' : dice < 0.85 ? 'thumbs' : 'stand') : strong > 0.6 ? 'sitTense' : up ? 'stand' : 'sit';
    case 'rise': return up || strong > 0.95 ? 'stand' : 'sitTense';
    case 'wave': return zone === 'student' || strong > 1.02 ? 'wave' : up ? 'stand' : 'sit';
    case 'hush': return up ? 'stand' : dice < 0.2 ? 'sitTense' : 'sit';
    default: break;
  }
  if (chant && (chant.who === 'home') === (zone !== 'away') && wild + f.energy * 0.6 > 0.62) return chant.kind === 'defense' ? 'defense' : chant.kind === 'claps' ? (up ? 'claps' : 'sitClap') : 'boo';
  if (up) return 'stand';
  return f.energy > 0.5 && own > 0.45 ? 'sitTense' : dice > 0.9 ? 'sitTalk' : 'sit';
}
/** Moves that shout, for the open mouths. */
const LOUD: Partial<Record<Move, number>> = { armsUp: 1, fist: 1, hold: 0.8, boo: 1, thumbs: 0.7, defense: 0.8, wave: 0.8, standClap: 0.4, headHands: 0.35 };

export class FanBrain {
  readonly n: number;
  /** For the graphics card: the two rows to read, how far from the first to the second, and how open the mouth is. */
  readonly play: Float32Array;
  private a: Uint8Array; private b: Uint8Array; private next: Uint8Array;
  private mix: Float32Array; private wait: Float32Array; private dice: Float32Array; private yell: Float32Array;
  private zone: FanZone[]; private own: Float32Array;
  private last = { home: '', away: '' };
  private turnNo = 0;
  private frame = 0;
  private far: Uint8Array;
  /** `far` marks fans who are small on screen: they move on every other frame, half of them at a time. */
  constructor(zones: FanZone[], own: Float32Array, far: Uint8Array) {
    this.far = far;
    this.zone = zones; this.own = own; const n = (this.n = zones.length);
    this.play = new Float32Array(n * 4); this.a = new Uint8Array(n); this.b = new Uint8Array(n); this.next = new Uint8Array(n);
    this.mix = new Float32Array(n).fill(1); this.wait = new Float32Array(n); this.dice = new Float32Array(n); this.yell = new Float32Array(n);
    for (let i = 0; i < n; i++) { this.dice[i] = fr(own[i] * 91.7); this.a[i] = this.b[i] = this.next[i] = zones[i] === 'student' ? AT.stand : AT.sit; }
  }
  step(room: Room, t: number, passed: number, wall: number): void {
    this.frame++;
    const { play, a, b, next, mix, wait, dice, own, yell } = this;
    const fresh = { home: `${room.home.feel}`, away: `${room.away.feel}` };
    const again = fresh.home !== this.last.home || fresh.away !== this.last.away; if (again) { this.turnNo++; this.last = fresh; }
    const chantU = room.chant ? (t - room.chant.from) / CHANT_BEAT[room.chant.kind] : wall / 2.4;
    for (let i = 0; i < this.n; i++) {
      const z = this.zone[i], o = own[i], f = z === 'away' ? room.away : room.home;
      if (again) dice[i] = fr(o * 57.3 + this.turnNo * 0.618);
      const slow = this.far[i] === 1 && passed < 0.4;
      if (slow && ((i + this.frame) & 1)) continue;
      const dt = slow ? passed * 2 : passed;
      const want = AT[pickMove(z, o, f.feel || room.chant ? dice[i] : fr(o * 13.1 + Math.floor(wall / 11 + o * 5) * 0.37), f, room.chant)];
      if (want !== next[i]) { next[i] = want; const quick = f.feel === 'erupt' || f.feel === 'cheer' || f.feel === 'gasp'; wait[i] = dt > 0.4 ? 0 : (quick ? 0.05 : 0.15) + fr(o * 31.7) * (quick ? 0.45 : f.feel ? 0.7 : 1.8); }
      if (next[i] !== b[i]) { wait[i] -= dt; if (wait[i] <= 0 && (mix[i] >= 1 || dt > 0.4)) { a[i] = b[i]; b[i] = next[i]; mix[i] = dt > 0.4 ? 1 : 0; } }
      if (mix[i] < 1) mix[i] = Math.min(1, mix[i] + dt / 0.38);
      const own1 = 0.88 + fr(o * 17.9) * 0.26, off = fr(o * 43.3);
      const at = (m: number) => rowOf(m, m === AT.defense || m === AT.claps ? chantU + (off - 0.5) * 0.045 : (wall * own1) / TIMES[m] + off);
      const j = i * 4, u = mix[i];
      play[j] = at(a[i]); play[j + 1] = at(b[i]); play[j + 2] = u * u * (3 - 2 * u);
      const loud = (LOUD[MOVES[b[i]]] ?? 0) * (0.65 + 0.35 * Math.sin(wall * (5 + off * 4) + o * 60)); yell[i] += (loud - yell[i]) * Math.min(1, dt * 9); play[j + 3] = yell[i];
    }
  }
}
