import * as THREE from 'three';
import type { Cast, ClipData } from './body';
import { pose, type Pose, type PoseIn, type V3 } from './pose';
import { RELEASE } from './script';

/**
 * Moves a skeleton. Most of what players do comes from recorded basketball (clips.json); hands are then steered
 * onto the ball, and the few things nobody recorded are solved from the targets in pose.ts.
 */

const Q = () => new THREE.Quaternion();
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const sm = (a: number, b: number, x: number) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const X = V(1, 0, 0);
const Y = V(0, 1, 0);
const tq = Q(), tq2 = Q(), ta = V(), tb = V(), tc = V();
const m1 = new THREE.Matrix4(), m2 = new THREE.Matrix4();

/** A frame of a clip, in the clip's own bones. */
class Frame { turns: THREE.Quaternion[]; root = V(); constructor(n: number) { this.turns = Array.from({ length: n }, Q); } }

export interface Stance { hip: THREE.Vector3; lean: number; twist: number; nod: number; look: number; footL: THREE.Vector3; footR: THREE.Vector3; handL: THREE.Vector3; handR: THREE.Vector3; palmL?: THREE.Vector3; palmR?: THREE.Vector3; elbow?: THREE.Vector3 }

export class Rig {
  readonly turns: THREE.Quaternion[];
  readonly root = V();
  private g: THREE.Quaternion[];
  private p: THREE.Vector3[];
  private from: { turns: THREE.Quaternion[]; root: THREE.Vector3 };
  private fade = 1;
  private key = '';
  private cycle = Math.random();
  private at: Record<string, number> = {};
  private swap: number[];
  private palm: Record<'l' | 'r', THREE.Vector3>;
  private work: Frame;
  private gaze = 0;
  private pace = 0;
  private way: 'f' | 'b' | 'l' | 'r' = 'f';
  private low = false;
  private since = 9;
  private cast: Cast;
  private joints: THREE.Vector3[];

  constructor(cast: Cast, joints: THREE.Vector3[]) {
    this.cast = cast; this.joints = joints;
    const n = cast.bones.length;
    this.turns = Array.from({ length: n }, Q); this.g = Array.from({ length: n }, Q); this.p = Array.from({ length: n }, () => V());
    this.from = { turns: Array.from({ length: n }, Q), root: V() };
    cast.bones.forEach((b, i) => { this.at[b] = i; });
    this.swap = cast.bones.map((b) => this.at[b.endsWith('_l') ? b.replace(/_l$/, '_r') : b.endsWith('_r') ? b.replace(/_r$/, '_l') : b]);
    this.work = new Frame(n);
    const palmOf = (s: 'l' | 'r') => { const h = joints[this.at[`hand_${s}`]]; return joints[this.at[`fingersA_${s}`]].clone().sub(h).cross(joints[this.at[`thumb_${s}`]].clone().sub(h)).normalize().multiplyScalar(s === 'l' ? 1 : -1); };
    this.palm = { l: palmOf('l'), r: palmOf('r') };
  }

  // ---------------- clips ----------------

  /** Add a share of a clip's frame into the work frame. */
  private sample(c: ClipData, frame: number, mirror: boolean, w: number, first: boolean): void {
    const { cast, work } = this;
    const f = Math.min(c.n - 1, Math.max(0, frame)); const i = Math.floor(f), j = Math.min(c.n - 1, i + 1), u = f - i;
    const nb = cast.clipBones.length;
    if (first) { for (const q of work.turns) q.set(0, 0, 0, 0); work.root.set(0, 0, 0); }
    const k = mirror ? -1 : 1;
    work.root.x += (c.root[i * 3] * (1 - u) + c.root[j * 3] * u) * w * k; work.root.y += (c.root[i * 3 + 1] * (1 - u) + c.root[j * 3 + 1] * u) * w; work.root.z += (c.root[i * 3 + 2] * (1 - u) + c.root[j * 3 + 2] * u) * w;
    for (let b = 0; b < nb; b++) {
      const a = (i * nb + b) * 4, z = (j * nb + b) * 4;
      tq.set(c.turns[a], c.turns[a + 1], c.turns[a + 2], c.turns[a + 3]).normalize(); tq2.set(c.turns[z], c.turns[z + 1], c.turns[z + 2], c.turns[z + 3]).normalize();
      tq.slerp(tq2, u);
      if (mirror) tq.set(tq.x, -tq.y, -tq.z, tq.w);
      const to = work.turns[mirror ? this.swap[cast.clipBones[b]] : cast.clipBones[b]];
      const s = to.x * tq.x + to.y * tq.y + to.z * tq.z + to.w * tq.w < 0 ? -w : w;
      to.set(to.x + tq.x * s, to.y + tq.y * s, to.z + tq.z * s, to.w + tq.w * s);
    }
  }
  private take(): void {
    for (let i = 0; i < this.turns.length; i++) { const q = this.work.turns[i]; if (q.lengthSq() < 0.01) q.identity(); this.turns[i].copy(q).normalize(); }
    this.root.copy(this.work.root);
  }
  private settle(): void {
    for (let i = 0; i < this.turns.length; i++) {
      const up = this.cast.parents[i];
      if (up < 0) { this.g[i].copy(this.turns[i]); this.p[i].copy(this.root); } else { this.g[i].copy(this.g[up]).multiply(this.turns[i]); this.p[i].copy(this.joints[i]).sub(this.joints[up]).applyQuaternion(this.g[up]).add(this.p[up]); }
    }
  }
  /** Give a bone a turn in the figure's own space and work out what that is relative to its parent. */
  private setTurn(i: number, q: THREE.Quaternion, w = 1): void { const up = this.cast.parents[i]; tq2.copy(this.g[up]).invert().multiply(q); this.turns[i].slerp(tq2, w); }

  // ---------------- reaching ----------------

  /** Bend a limb so its end lands on a point. bend is the way the elbow or knee points. */
  private limb(a: string, b: string, end: THREE.Vector3, target: THREE.Vector3, bend: THREE.Vector3, w: number): void {
    const ia = this.at[a], ib = this.at[b];
    const ja = this.joints[ia], jb = this.joints[ib];
    const l1 = ja.distanceTo(jb), l2 = jb.distanceTo(end);
    const dir = ta.copy(target).sub(this.p[ia]); const d = Math.min((l1 + l2) * 0.998, Math.max(Math.abs(l1 - l2) + 0.03, dir.length())); dir.normalize();
    const o = tb.copy(bend).addScaledVector(dir, -bend.dot(dir)); if (o.lengthSq() < 1e-6) o.set(0, 0, 1); o.normalize();
    const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const n = tc.copy(o).cross(dir).normalize();
    const u1 = dir.clone().multiplyScalar(along).addScaledVector(o, out).normalize(); const mid = u1.clone().multiplyScalar(l1); const u2 = dir.clone().multiplyScalar(d).sub(mid).normalize();
    const r1 = jb.clone().sub(ja).normalize(), r2 = end.clone().sub(jb).normalize();
    const rn = r1.clone().cross(r2); if (/calf/.test(b) || rn.length() < 0.05) rn.copy(X).multiplyScalar(-1).negate(); rn.addScaledVector(r1, -rn.dot(r1)).normalize();
    const turnOf = (r: THREE.Vector3, u: THREE.Vector3) => {
      const rk = rn.clone().addScaledVector(r, -rn.dot(r)).normalize(), nk = n.clone().addScaledVector(u, -n.dot(u)).normalize();
      m1.makeBasis(r, rk, r.clone().cross(rk)); m2.makeBasis(u, nk, u.clone().cross(nk));
      return Q().setFromRotationMatrix(m2.multiply(m1.transpose()));
    };
    this.setTurn(ia, turnOf(r1, u1), w); this.settle();
    this.setTurn(ib, turnOf(r2, u2), w); this.settle();
  }

  /** Put a palm on a point, facing the way it is told. */
  private hand(s: 'l' | 'r', target: THREE.Vector3, face: THREE.Vector3 | null, w: number, elbow?: THREE.Vector3): void {
    if (w <= 0.001) return;
    const k = s === 'l' ? 1 : -1; const h = this.at[`hand_${s}`], f = this.at[`fingersA_${s}`], lo = this.at[`lowerarm_${s}`];
    const reachTo = this.joints[h].clone().lerp(this.joints[f], 0.8);
    this.turns[h].slerp(tq.identity(), w); this.settle();
    this.limb(`upperarm_${s}`, `lowerarm_${s}`, reachTo, target, elbow ?? V(k * 0.75, -0.9, -0.45), w);
    if (!face) return;
    // Roll the forearm and wrist until the palm looks at it.
    const axis = reachTo.sub(this.joints[lo]).normalize().applyQuaternion(this.g[lo]);
    const now = this.palm[s].clone().applyQuaternion(this.g[h]); now.addScaledVector(axis, -now.dot(axis)).normalize();
    const want = face.clone().addScaledVector(axis, -face.dot(axis)); if (want.lengthSq() < 0.02) return; want.normalize();
    let a = Math.atan2(now.clone().cross(want).dot(axis), now.dot(want)); a = Math.min(1.9, Math.max(-1.9, a)) * w;
    this.setTurn(lo, Q().setFromAxisAngle(axis, a * 0.55).multiply(this.g[lo])); this.settle();
    this.setTurn(h, Q().setFromAxisAngle(axis, a * 0.45).multiply(this.g[h])); this.settle();
  }
  private palmAt(s: 'l' | 'r', out: THREE.Vector3): THREE.Vector3 { const h = this.at[`hand_${s}`]; return out.copy(this.joints[this.at[`fingersA_${s}`]]).sub(this.joints[h]).multiplyScalar(0.8).applyQuaternion(this.g[h]).add(this.p[h]); }

  // ---------------- one frame ----------------

  /** k turns meters into feet for this person; everything in PoseIn is in feet. */
  update(p: PoseIn, dt: number, k: number, look: number): void {
    const { clips } = this.cast;
    const act = p.act; const sec = p.sec ?? 0;
    // The script changes speed at once; people take a step or two.
    const snap = dt > 0.4 || !this.shown;
    this.pace += (Math.min(8, p.speed / k) - this.pace) * (snap ? 1 : 1 - Math.exp(-dt * 9));
    const speed = this.pace;
    let key: string, solve: Pose | null = null;
    const shot = act === 'jumper' || act === 'layup' || act === 'dunk' || act === 'freethrow';
    const leap = act === 'block' || act === 'rebound' || act === 'tip';
    const whole = act === 'down' || act === 'huddle' || act === 'hook' || p.mood === 'sit' || p.mood === 'sit-cheer';
    let hop = 0;

    if (shot) {
      const c = clipFor(this.cast, act, p.twin);
      key = act;
      const fr = c.release! + (sec - RELEASE[act]) * 30;
      this.sample(c, fr, false, 1, true); this.take();
      if (act === 'dunk') this.root.y += (hop = dunkLift(this.cast, p.h, k) * dunkHang(sec));
    } else if (leap) {
      key = act!;
      const c = clips.jump; const apex = 18;
      this.sample(c, apex + (p.phase - 0.5) * (p.len ?? 0.7) * 30, false, 1, true); this.take();
      this.root.y += hop = Math.max(0, this.root.y - 1.1) * 0.5;
    } else if (whole) {
      key = `${act ?? p.mood}`;
      solve = pose(p); this.sample(clips.idle, 5, false, 1, true); this.take(); this.plant(solve, p, k);
    } else {
      // On his feet: standing, sliding, walking or running, blended by speed.
      let way: 'f' | 'b' | 'l' | 'r' = speed < 0.4 ? this.way : p.along < -0.35 ? 'b' : Math.abs(p.across ?? 0) > 0.75 && speed < 3.6 && (p.guard || speed < 2.2) ? ((p.across ?? 0) > 0 ? 'l' : 'r') : 'f';
      let guard = p.guard;
      this.since += dt;
      if (way !== this.way || guard !== this.low) { if (snap || this.since > 0.3) { this.way = way; this.low = guard; this.since = 0; } else { way = this.way; guard = this.low; } }
      const still = guard ? clips.guard : clips.idle;
      const back = way === 'b', side = way === 'l' || way === 'r';
      key = `move${way}${guard ? 'g' : ''}${p.ball ? (p.ball.x > -0.05 * p.h ? '2' : '1') : ''}${act ?? p.mood ?? ''}`;
      const go = sm(0.15, 0.9, speed);
      const run = side || back ? 0 : sm(1.5, 3.1, speed);
      const slow = side ? clips.slide : back ? clips.back : guard ? clips.drive : clips.walk;
      const fast = clips.run; const dip = p.ball && !side && !back ? 0.4 : 0;
      const stride = slow.stride! * (1 - run) + fast.stride! * run * (1 + 0.25 * sm(4, 6.5, speed));
      this.cycle = (this.cycle + (speed * dt) / Math.max(0.6, stride)) % 1;
      const t = p.time * 11 + p.h * 40; const swing = still.n - 1; const pp = Math.abs((t % (2 * swing)) - swing);
      const mirror = way === 'l';
      let first = true;
      const mix = (c: ClipData, f: number, w: number, mir = false) => { if (w > 0.002) { this.sample(c, f, mir, w, first); first = false; } };
      if (guard) { mix(clips.idle, 5, (1 - go) * 0.35); mix(still, pp, (1 - go) * 0.65); } else mix(still, pp, 1 - go); mix(slow, this.cycle * (slow.n - 1), go * (1 - run) * (1 - dip), mirror); mix(fast, this.cycle * (fast.n - 1), go * run * (1 - dip)); mix(clips.drive, this.cycle * (clips.drive.n - 1), go * dip);
      this.take();
      if (p.ball && !p.guard) { this.turns[this.at.spine_01].multiply(tq.setFromAxisAngle(X, 0.12)); }
    }
    this.settle();
    this.arms(p, k, solve, hop, speed);

    // Eyes on the ball.
    this.gaze += (Math.max(-1.1, Math.min(1.1, look)) - this.gaze) * Math.min(1, dt * 6);
    if (p.mood !== 'despair') for (const [b, u] of [['neck_01', 0.4], ['head', 0.6]] as const) { const i = this.at[b]; this.setTurn(i, tq.setFromAxisAngle(Y, this.gaze * u * (shot ? 0 : 1)).clone().multiply(this.g[i])); this.settle(); }
    if (!shot && !leap && !whole) { const i = this.at.head; ta.set(0, 0, 1).applyQuaternion(this.g[i]); this.setTurn(i, Q().setFromAxisAngle(Y, Math.atan2(ta.x, ta.z)), 0.7); this.settle(); }
    this.fingers(!!p.ball || shot);

    if (key !== this.key) { this.key = key; this.fade = dt > 0.4 || !this.shown ? 1 : 0; for (let i = 0; i < this.turns.length; i++) this.from.turns[i].copy(this.last.turns[i]); this.from.root.copy(this.last.root); }
    this.fade = Math.min(1, this.fade + dt / 0.2);
    if (this.fade < 1) { const u = sm(0, 1, this.fade); for (let i = 0; i < this.turns.length; i++) { tq.copy(this.from.turns[i]).slerp(this.turns[i], u); this.turns[i].copy(tq); } this.root.lerp(this.from.root, 1 - u); }
    // No joint turns faster than a body can.
    if (!snap) for (let i = 0; i < this.turns.length; i++) { const a = this.last.turns[i].angleTo(this.turns[i]), top = dt * 17; if (a > top) { tq.copy(this.last.turns[i]).slerp(this.turns[i], top / a); this.turns[i].copy(tq); } }
    for (let i = 0; i < this.turns.length; i++) this.last.turns[i].copy(this.turns[i]);
    this.last.root.copy(this.root); this.shown = true;
  }
  private shown = false;
  private last = { turns: Array.from({ length: 28 }, Q), root: V() };

  /** Body and legs for a pose with no recording behind it. */
  private plant(s: Pose, p: PoseIn, k: number): void {
    const hips = this.joints[0].y;
    this.root.set(0, hips + (s.hipY - 0.525 * p.h) / k, 0);
    const lean = s.lean;
    this.turns[0].setFromAxisAngle(X, lean * 0.4);
    for (const b of ['spine_01', 'spine_02', 'spine_03']) this.turns[this.at[b]].setFromAxisAngle(X, lean * 0.2);
    this.turns[this.at.neck_01].setFromAxisAngle(X, s.head * 0.5 - lean * 0.35); this.turns[this.at.head].setFromAxisAngle(X, s.head * 0.5 - lean * 0.25);
    this.settle();
    for (const [sd, f, sg] of [['l', s.footL, 1], ['r', s.footR, -1]] as const) {
      const ankle = this.joints[this.at[`foot_${sd}`]];
      this.limb(`thigh_${sd}`, `calf_${sd}`, ankle, V(f.x / k + sg * 0.03, f.y / k + ankle.y + s.toe * 0.05, f.z / k), V(sg * 0.18, 0.1, 1), 1);
      this.setTurn(this.at[`foot_${sd}`], Q().setFromAxisAngle(X, s.toe * 0.8).multiply(tq.setFromAxisAngle(Y, sg * 0.15))); this.settle();
    }
  }

  private arms(p: PoseIn, k: number, solved: Pose | null, hop: number, speed: number): void {
    const act = p.act;
    const m = (q: V3) => V(q.x / k, q.y / k, q.z / k);
    const R = 0.39 / k;
    if (p.ball) {
      const b = m(p.ball);
      if (act || p.ball.x > -0.05 * p.h) {
        // Both hands on it, or just the one still near it.
        for (const s of ['r', 'l'] as const) {
          const at = this.palmAt(s, V()); const away = at.clone().sub(b); const d = away.length();
          const side = act ? away.normalize() : V(s === 'l' ? 0.95 : -0.95, 0.05, -0.25).normalize();
          const w = act ? (s === 'r' ? 1 : sm(0.45, 0.24, d)) : 1;
          this.hand(s, b.clone().addScaledVector(side, R * 0.98), side.clone().negate(), w);
        }
      } else {
        const top = this.joints[0].y * 0.78; const y = Math.max(b.y + R, top);
        this.hand('r', V(b.x, y, b.z - 0.03), V(0, -1, 0.15), 1, V(-0.5, -0.5, -1));
        this.hand('l', V(0.3, 1.02, 0.3), V(-0.4, -0.5, 0.6), 0.55 * sm(4, 1.5, speed) + 0.15);
      }
      return;
    }
    const shot = act === 'jumper' || act === 'layup' || act === 'dunk' || act === 'freethrow';
    if (shot) return;
    const mood = p.mood && p.mood !== 'stand';
    if (!act && !mood && !p.guard) return;
    if (p.guard && !act && !mood) { const w = 0.75 * sm(3.6, 2, speed); if (w > 0) { const j = Math.sin(p.time * 4) * 0.03; this.hand('l', V(0.46, 1.2 + j, 0.38), V(0, 0, 1), w); this.hand('r', V(-0.44, 1.02 - j, 0.42), V(0, 0.3, 1), w); } return; }
    const s = solved ?? pose(p);
    // The targets were made for a body whose hips sit where pose() put them.
    const lift = solved ? 0 : this.root.y - (this.joints[0].y + (s.hipY - 0.525 * p.h) / k);
    void hop;
    let w = 1; let fl: THREE.Vector3 | null = null, fr: THREE.Vector3 | null = null;
    if (act === 'block' || act === 'tip') { w = 1; fl = fr = V(0, 0, 1); } else if (act === 'rebound') { fl = V(-1, 0, 0); fr = V(1, 0, 0); } else if (act === 'pass') { fl = V(-0.5, -0.4, 1); fr = V(0.5, -0.4, 1); w = sm(0, 0.12, p.phase) * (1 - sm(0.75, 1, p.phase)); } else if (act === 'hands-up') { fl = fr = V(0, 0, 1); w = sm(0, 0.15, p.phase) * (1 - sm(0.8, 1, p.phase)); } else if (act === 'cheer') { fl = fr = V(0, 0.2, 1); w = sm(0, 0.12, p.phase) * (1 - sm(0.85, 1, p.phase)); }
    else if (p.mood === 'clap') { fl = V(-1, 0, 0); fr = V(1, 0, 0); } else if (p.mood === 'arms-crossed') { fl = V(0, 0, -1); fr = V(0, 0, -1); } else if (p.mood === 'sit') { fl = fr = V(0, -1, 0); } else if (p.mood === 'despair') { fl = V(-0.6, -0.8, 0); fr = V(0.6, -0.8, 0); } else fl = fr = V(0, 0, 1);
    const up = (q: V3) => { const v = m(q); v.y += lift; return v; };
    this.hand('r', up(s.handR), fr, w, p.mood === 'arms-crossed' || p.mood === 'despair' ? V(-1, -0.5, 0.1) : undefined);
    this.hand('l', up(s.handL), fl, w, p.mood === 'arms-crossed' || p.mood === 'despair' ? V(1, -0.5, 0.1) : undefined);
  }

  /** Hold a pose given outright, in meters. Used for the fans, whose moves are worked out once and stored. */
  strike(s: Stance): void {
    for (const q of this.turns) q.identity();
    this.root.copy(s.hip);
    this.turns[0].setFromAxisAngle(X, s.lean * 0.4).premultiply(tq.setFromAxisAngle(Y, s.twist * 0.3));
    for (const b of ['spine_01', 'spine_02', 'spine_03']) this.turns[this.at[b]].setFromAxisAngle(X, s.lean * 0.2).multiply(tq.setFromAxisAngle(Y, s.twist * 0.23));
    this.turns[this.at.neck_01].setFromAxisAngle(X, s.nod * 0.4 - s.lean * 0.35).multiply(tq.setFromAxisAngle(Y, s.look * 0.4));
    this.turns[this.at.head].setFromAxisAngle(X, s.nod * 0.6 - s.lean * 0.3).multiply(tq.setFromAxisAngle(Y, s.look * 0.6));
    // Shoulders ride up when the arms do.
    for (const [sd, h, k] of [['l', s.handL, 1], ['r', s.handR, -1]] as const) { const j = this.joints[this.at[`upperarm_${sd}`]]; const up = Math.max(0, Math.min(1, (h.y - s.hip.y - (j.y - this.joints[0].y) + 0.05) / 0.5)); this.turns[this.at[`clavicle_${sd}`]].setFromAxisAngle(ta.set(0, 0, 1), k * up * 0.42); }
    this.settle();
    for (const [sd, f, k] of [['l', s.footL, 1], ['r', s.footR, -1]] as const) {
      const ankle = this.joints[this.at[`foot_${sd}`]];
      this.limb(`thigh_${sd}`, `calf_${sd}`, ankle, V(f.x, f.y + ankle.y, f.z), V(k * 0.14, 0.25, 1), 1);
      this.setTurn(this.at[`foot_${sd}`], Q().setFromAxisAngle(Y, k * 0.2)); this.settle();
    }
    this.hand('r', s.handR, s.palmR ?? null, 1, s.elbow ? V(-s.elbow.x, s.elbow.y, s.elbow.z) : undefined);
    this.hand('l', s.handL, s.palmL ?? null, 1, s.elbow);
    this.fingers(false);
    this.settle();
  }
  /** The matrix that carries a bone's skin from the plain body to this pose: three rows of four. */
  skin(i: number, out: Float32Array, o: number): void {
    const j = this.joints[i]; m1.makeRotationFromQuaternion(this.g[i]); const e = m1.elements, p = this.p[i];
    for (let r = 0; r < 3; r++) { const a = e[r], b = e[4 + r], c = e[8 + r]; out[o + r * 4] = a; out[o + r * 4 + 1] = b; out[o + r * 4 + 2] = c; out[o + r * 4 + 3] = p.getComponent(r) - (a * j.x + b * j.y + c * j.z); }
  }

  private fingers(ball: boolean): void {
    for (const s of ['l', 'r'] as const) {
      const h = this.at[`hand_${s}`]; const run = this.joints[this.at[`fingersA_${s}`]].clone().sub(this.joints[h]).normalize();
      const axis = run.cross(this.palm[s]).normalize(); const c = ball ? 0.12 : 0.34;
      this.turns[this.at[`fingersA_${s}`]].setFromAxisAngle(axis, c); this.turns[this.at[`fingersB_${s}`]].setFromAxisAngle(axis, c * 1.5); this.turns[this.at[`thumb_${s}`]].identity();
    }
  }

  /** Where the hands are holding the ball in a clip frame, for a standard body. */
  carry(c: ClipData, frame: number): THREE.Vector3 {
    this.sample(c, frame, false, 1, true); this.take(); this.settle();
    const l = this.palmAt('l', V()), r = this.palmAt('r', V());
    const nr = this.palm.r.clone().applyQuaternion(this.g[this.at.hand_r]);
    const both = sm(0.42, 0.24, l.distanceTo(r));
    return r.clone().addScaledVector(nr, 0.105).lerp(l.add(r).multiplyScalar(0.5), both);
  }
}

const clipFor = (cast: Cast, act: 'jumper' | 'layup' | 'dunk' | 'freethrow', twin = false): ClipData => cast.clips[act === 'dunk' ? 'layup' : act === 'jumper' && twin ? 'jumper2' : act];
const dunkHang = (sec: number) => { const u = sec - RELEASE.dunk; return u < 0 ? sm(-0.34, 0.02, u) : 1 - sm(0.12, 0.5, u); };
const tracks = new WeakMap<ClipData, THREE.Vector3[]>();
function track(cast: Cast, c: ClipData): THREE.Vector3[] {
  let t = tracks.get(c);
  if (!t) {
    const rig = new Rig(cast, cast.joints.map((j) => V(j[0], j[1] + cast.sole, j[2])));
    const raw = Array.from({ length: c.n }, (_, i) => rig.carry(c, i));
    t = raw.map((_, i) => { const s = V(); let n = 0; for (let j = Math.max(0, i - 1); j <= Math.min(c.n - 1, i + 1); j++) { s.add(raw[j]); n++; } return s.divideScalar(n); });
    tracks.set(c, t);
  }
  return t;
}
/** How much higher than the recording he has to get to put it down. */
const dunkLift = (cast: Cast, h: number, k: number): number => { const t = track(cast, cast.clips.layup)[cast.clips.layup.release!]; void h; return Math.max(0, 10.55 / k - t.y); };

/** Where the ball is in a shooter's hands, in feet, in his own space. */
export function shotBall(cast: Cast, act: 'jumper' | 'layup' | 'dunk' | 'freethrow', sec: number, h: number, k: number, twin: boolean): V3 {
  const c = clipFor(cast, act, twin); const t = track(cast, c);
  const f = Math.min(c.release!, Math.max(0, c.release! + (sec - RELEASE[act]) * 30)); const i = Math.floor(f), j = Math.min(c.n - 1, i + 1);
  const v = t[i].clone().lerp(t[j], f - i);
  if (act === 'dunk') v.y += dunkLift(cast, h, k) * dunkHang(sec);
  return { x: v.x * k, y: v.y * k, z: v.z * k };
}
