import * as THREE from 'three';
import type { FaceParams } from '../core/types';
import { hashString } from '../core/rng';
import { reach, type Pose, type V3 } from './pose';
import { hairOf, lum, paintFace, shade, skinOf } from './paint';

/**
 * A person built from code: no model files. The proportions come from height and build, the head from the
 * same face settings the menus use (5.17), and every joint is placed from a Pose each frame.
 */

export interface Outfit {
  kind: 'player' | 'coach' | 'staff' | 'ref';
  /** Texture around the torso, or a plain color. */
  top: THREE.Texture | string;
  sleeves?: string;
  legs: string;
  trim: string;
  shoes: string;
  longSleeves?: boolean;
}

const mat = (color: string, rough = 0.85) => new THREE.MeshStandardMaterial({ color, roughness: rough });
const cache = new Map<string, THREE.BufferGeometry>();
const geo = (key: string, make: () => THREE.BufferGeometry) => { let g = cache.get(key); if (!g) { g = make(); cache.set(key, g); } return g; };

/** A tapered limb one unit long, running from the origin up +y, wide at the start. */
const limb = (top: number, bottom: number) => geo(`limb:${top}:${bottom}`, () => {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0.001, -0.02)];
  for (let i = 0; i <= 8; i++) { const u = i / 8; const bulge = 1 + Math.sin(Math.min(1, u * 1.6) * Math.PI) * 0.13; pts.push(new THREE.Vector2((top + (bottom - top) * u) * bulge, u)); }
  pts.push(new THREE.Vector2(0.001, 1.02));
  return new THREE.LatheGeometry(pts, 12);
});

function torsoGeo(): THREE.BufferGeometry {
  return geo('torso', () => {
    const g = new THREE.CylinderGeometry(1, 1, 1, 28, 12, true, Math.PI, Math.PI * 2);
    const p = g.attributes.position as THREE.BufferAttribute;
    // Half-widths and depths from waist to neck, on a body one unit tall.
    const W = [0.255, 0.25, 0.255, 0.275, 0.3, 0.325, 0.345, 0.36, 0.365, 0.36, 0.33, 0.22, 0.1];
    const D = [0.19, 0.185, 0.185, 0.19, 0.2, 0.21, 0.218, 0.22, 0.212, 0.195, 0.165, 0.13, 0.095];
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) + 0.5;
      const k = Math.round(y * 12);
      const a = Math.atan2(p.getX(i), p.getZ(i));
      // Squarer than an oval, so there is a chest and a back.
      const sq = (v: number) => Math.sign(v) * Math.abs(v) ** 0.82;
      p.setXYZ(i, sq(Math.sin(a)) * W[k], y, sq(Math.cos(a)) * D[k]);
    }
    g.computeVertexNormals();
    return g;
  });
}

function headGeo(f: FaceParams): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, 36, 28);
  const p = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const low = Math.max(0, -y);
    const jaw = 1 - low * low * (0.42 - f.jaw * 0.24);
    x *= (0.74 + f.shape * 0.1 + f.build * 0.05) * jaw;
    z *= 0.9 * (z > 0 ? 1 - low * 0.08 : 1 - low * 0.35);
    y *= 1.08;
    // Nose and brow.
    const fx = Math.abs(x);
    if (z > 0.5) {
      const n = Math.exp(-((fx / (0.09 + f.nose * 0.04)) ** 2)) * Math.exp(-(((y + 0.2) / 0.17) ** 2));
      z += n * (0.13 + f.nose * 0.08);
      z += Math.exp(-(((y - 0.2) / 0.08) ** 2)) * 0.03 * Math.exp(-((fx / 0.5) ** 4));
      z += Math.exp(-(((y + 0.78) / 0.14) ** 2)) * Math.exp(-((fx / 0.25) ** 2)) * (0.05 + f.jaw * 0.05);
    }
    p.setXYZ(i, x, y, z);
  }
  g.computeVertexNormals();
  return g;
}

/** Hair that has some height to it. Buzz cuts and bald heads are paint only. */
function hairGeo(f: FaceParams): THREE.BufferGeometry | null {
  const s = f.hairStyle;
  if (s === 0 || s === 1) return null;
  const spec: Record<number, [number, number, number, number]> = { 2: [1.06, 0.58, -0.46, 0], 3: [1.1, 0.36, -0.12, 0.02], 4: [1.04, 0.57, -0.44, 0.01], 5: [1.1, 0.54, -0.4, 0.09], 6: [1.36, 0.66, -0.5, 0.05], 7: [1.08, 0.6, -0.48, 0.03], 8: [1.1, 0.58, -0.44, 0.02] };
  const [size, theta, tilt, bump] = spec[s] ?? spec[2];
  const cap = new THREE.SphereGeometry(size, 36, 18, 0, Math.PI * 2, 0, Math.PI * theta);
  cap.rotateX(tilt - f.hairline * 0.16);
  const p = cap.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    let x = p.getX(i) * (0.78 + f.shape * 0.1), y = p.getY(i) * 1.08, z = p.getZ(i) * 0.92;
    if (bump) { const n = 1 + bump * Math.sin(x * 13) * Math.sin(y * 13 + 1) * Math.sin(z * 13 + 2); x *= n; y *= n; z *= n; }
    if (s === 8) { y += Math.max(0, z) * 0.14; x += Math.max(0, y) * 0.06; }
    if (s === 6) y += 0.08;
    p.setXYZ(i, x, y, z);
  }
  if (s !== 7) { cap.computeVertexNormals(); return cap; }
  // Locs hang around the sides and back.
  const parts: THREE.BufferGeometry[] = [cap];
  for (let i = 0; i < 17; i++) {
    const a = Math.PI * 0.08 + (i / 16) * Math.PI * 0.84 + Math.PI;
    const lock = new THREE.CapsuleGeometry(0.1, 0.85, 3, 6);
    lock.translate(Math.cos(a) * 0.86, -0.18 - (i % 2) * 0.1, Math.sin(a) * 0.86);
    parts.push(lock);
  }
  return merge(parts);
}

/** Join simple geometries that share position, normal and uv. */
export function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const flat = parts.map((x) => (x.index ? x.toNonIndexed() : x));
  const out = new THREE.BufferGeometry();
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const arr = new Float32Array(flat.reduce((a, x) => a + x.attributes.position.count * size, 0));
    let o = 0;
    for (const x of flat) { const at = x.attributes[name]; if (at) arr.set(at.array as Float32Array, o); o += x.attributes.position.count * size; }
    out.setAttribute(name, new THREE.BufferAttribute(arr, size));
  }
  return out;
}

const UP = new THREE.Vector3(0, 1, 0);
const A = new THREE.Vector3();
const B = new THREE.Vector3();
const DIR = new THREE.Vector3();

export class Figure {
  readonly group = new THREE.Group();
  readonly h: number;
  private bits: Record<string, THREE.Mesh> = {};
  private torso: THREE.Group = new THREE.Group();
  private head: THREE.Group = new THREE.Group();
  private bulk: number;
  yaw = 0;
  stride = Math.random() * 6;

  constructor(opts: { h: number; bulk: number; face: FaceParams; outfit: Outfit; id: string; shadow: boolean }) {
    const { face, outfit, id } = opts;
    this.h = opts.h;
    this.bulk = 0.88 + opts.bulk * 0.3;
    const h = this.h;
    const skin = mat(skinOf(face), 0.62);
    const hash = hashString(`kit:${id}`);
    const player = outfit.kind === 'player';
    const cloth = typeof outfit.top === 'string' ? mat(outfit.top) : new THREE.MeshStandardMaterial({ map: outfit.top, roughness: 0.82 });
    const legs = mat(outfit.legs);
    const shoe = mat(outfit.shoes, 0.5);
    const add = (name: string, g: THREE.BufferGeometry, m: THREE.Material, parent: THREE.Object3D = this.group) => { const x = new THREE.Mesh(g, m); x.castShadow = opts.shadow; x.receiveShadow = false; this.bits[name] = x; parent.add(x); return x; };

    const body = add('torso', torsoGeo(), cloth, this.torso);
    const tall = 0.32 * h;
    body.scale.set(tall * 1.0 * this.bulk, tall, tall * 1.02 * this.bulk);
    const hips = add('hips', geo('hips', () => { const g = new THREE.SphereGeometry(1, 20, 12); return g; }), legs, this.torso);
    hips.scale.set(0.094 * h * this.bulk, 0.066 * h, 0.071 * h * this.bulk);
    hips.position.y = -0.005 * h;
    const neck = add('neck', limb(0.5, 0.46), skin, this.torso);
    neck.scale.set(0.064 * h, 0.06 * h, 0.064 * h); neck.position.y = 0.3 * h;
    this.group.add(this.torso);

    const tex = new THREE.CanvasTexture(paintFace(face)); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    const r = 0.061 * h * (0.97 + (6.4 - Math.min(7.2, h)) * 0.04);
    const skull = add('skull', headGeo(face), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }), this.head);
    skull.scale.setScalar(r * 1.09);
    for (const s of [-1, 1]) { const e = add(`ear${s}`, geo('ear', () => new THREE.SphereGeometry(1, 8, 8)), skin, this.head); e.scale.set(0.035 * r * 6, (0.16 + face.ears * 0.08) * r * 1.4, 0.12 * r * 1.2); e.position.set(s * r * (0.83 + face.shape * 0.08), -0.02 * r, -0.02 * r); }
    const hg = hairGeo(face);
    if (hg) { const hair = add('hair', hg, mat(hairOf(face), 0.95), this.head); hair.scale.setScalar(r * 1.09); }
    if (player && hash % 7 === 0) { const b = add('band', geo('band', () => new THREE.CylinderGeometry(1, 1, 0.2, 24, 1, true)), new THREE.MeshStandardMaterial({ color: outfit.trim, side: THREE.DoubleSide }), this.head); b.scale.set(r * 0.98, r * 1.05, r * 1.06); b.position.y = r * 0.5; b.rotation.x = -0.12; }
    this.head.position.y = 0.385 * h;
    this.torso.add(this.head);

    const sleeve = outfit.sleeves ? mat(outfit.sleeves) : skin;
    const armSleeve = player && hash % 5 === 0;
    const legSleeve = player && hash % 11 < 2;
    const t = this.bulk;
    for (const s of ['L', 'R']) {
      add(`upper${s}`, limb(0.5, 0.4), outfit.sleeves ? sleeve : skin).userData.w = 0.066 * h * t;
      add(`fore${s}`, limb(0.42, 0.29), outfit.longSleeves ? sleeve : armSleeve && s === 'R' ? mat(outfit.trim) : skin).userData.w = 0.062 * h * t;
      const cap = add(`cap${s}`, geo('cap', () => new THREE.SphereGeometry(1, 12, 10)), outfit.sleeves ? sleeve : skin); cap.scale.setScalar(0.036 * h * t);
      const hand = add(`hand${s}`, geo('hand', () => new THREE.SphereGeometry(1, 10, 8)), skin); hand.scale.set(0.019 * h, 0.032 * h, 0.024 * h);
      add(`thigh${s}`, limb(0.55, 0.4), outfit.kind === 'player' ? skin : legs).userData.w = 0.093 * h * t;
      add(`shin${s}`, limb(0.47, 0.26), player ? (legSleeve ? mat(outfit.trim) : skin) : legs).userData.w = 0.076 * h * t;
      if (player) {
        add(`short${s}`, limb(0.62, 0.72), legs).userData.w = 0.098 * h * t;
        add(`sock${s}`, limb(0.5, 0.46), mat(lum(outfit.shoes) > 0.5 ? '#F2F2F2' : shadeHex(outfit.trim)));
      }
      const foot = add(`foot${s}`, geo('foot', () => { const g = new THREE.SphereGeometry(1, 14, 10); const p = g.attributes.position as THREE.BufferAttribute; for (let i = 0; i < p.count; i++) { const y = p.getY(i); const z = p.getZ(i); p.setXYZ(i, p.getX(i) * (1 - Math.max(0, -z) * 0.25), y < 0 ? y * 0.7 : y * (z > 0 ? 1 - z * 0.45 : 1.15), z); } g.computeVertexNormals(); g.translate(0, 0.7, 0.32); return g; }), shoe);
      foot.scale.set(0.028 * h, 0.03 * h, 0.076 * h);
    }
  }

  private bone(name: string, a: V3, b: V3, stretch = 1): void {
    const m = this.bits[name];
    if (!m) return;
    A.set(a.x, a.y, a.z); B.set(b.x, b.y, b.z);
    DIR.subVectors(B, A);
    const len = DIR.length() || 0.001;
    m.position.copy(A);
    m.quaternion.setFromUnitVectors(UP, DIR.divideScalar(len));
    const w = m.userData.w ?? 0.06 * this.h;
    m.scale.set(w, len * stretch, w);
  }

  set(p: Pose): void {
    const h = this.h;
    this.torso.position.set(0, p.hipY, 0);
    this.torso.rotation.set(p.lean, p.sway, 0);
    this.head.rotation.x = -p.lean * 0.75 + p.head;
    this.head.rotation.y = -p.sway;
    const sy = 0.262 * h, sx = 0.106 * h * (0.9 + this.bulk * 0.1);
    const cl = Math.cos(p.lean), sl = Math.sin(p.lean), cs = Math.cos(p.sway), ss = Math.sin(p.sway);
    const shoulder = (s: number): V3 => ({ x: s * sx * cs, y: p.hipY + sy * cl, z: sy * sl - s * sx * ss });
    for (const [k, s] of [['L', 1], ['R', -1]] as const) {
      const sh = shoulder(s);
      const hand = k === 'L' ? p.handL : p.handR;
      const arm = reach(sh, hand, 0.17 * h, 0.17 * h, { x: s * 0.7, y: -0.6, z: -0.6 });
      this.bone(`upper${k}`, sh, arm.mid);
      this.bits[`cap${k}`].position.set(sh.x, sh.y, sh.z);
      this.bone(`fore${k}`, arm.mid, arm.end);
      const hd = this.bits[`hand${k}`];
      hd.position.set(arm.end.x, arm.end.y, arm.end.z);
      hd.quaternion.copy(this.bits[`fore${k}`].quaternion);
      const hip: V3 = { x: s * 0.048 * h, y: p.hipY - 0.01 * h, z: 0 };
      const foot = k === 'L' ? p.footL : p.footR;
      const ankle: V3 = { x: foot.x, y: foot.y + 0.045 * h + p.toe * 0.03 * h, z: foot.z };
      const leg = reach(hip, ankle, 0.252 * h, 0.25 * h, { x: s * 0.12, y: 0, z: 1 });
      this.bone(`thigh${k}`, hip, leg.mid);
      this.bone(`shin${k}`, leg.mid, leg.end);
      if (this.bits[`short${k}`]) {
        const u = 0.86;
        this.bone(`short${k}`, { x: hip.x, y: hip.y + 0.02 * h, z: hip.z }, { x: hip.x + (leg.mid.x - hip.x) * u, y: hip.y + (leg.mid.y - hip.y) * u, z: hip.z + (leg.mid.z - hip.z) * u });
        const so = this.bits[`sock${k}`]; so.userData.w = 0.052 * h;
        const v = 0.62;
        this.bone(`sock${k}`, { x: leg.mid.x + (leg.end.x - leg.mid.x) * v, y: leg.mid.y + (leg.end.y - leg.mid.y) * v, z: leg.mid.z + (leg.end.z - leg.mid.z) * v }, leg.end);
      }
      const f = this.bits[`foot${k}`];
      f.position.set(leg.end.x, leg.end.y - 0.04 * h, leg.end.z);
      f.rotation.set(p.toe * 0.9 + (foot.y > 0.15 && !p.toe ? 0.5 : 0), s * 0.12, 0);
    }
  }

  dispose(): void {
    this.group.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { const x = m.material as THREE.MeshStandardMaterial; if (this.bits.skull === m) x.map?.dispose(); x.dispose(); } });
    this.bits.skull.geometry.dispose(); this.bits.hair?.geometry.dispose();
  }
}
const shadeHex = (c: string) => shade(c, -0.1);
