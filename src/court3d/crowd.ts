import * as THREE from 'three';
import { Rng, hashString } from '../core/rng';
import { HAIR_COLORS, SKIN_TONES } from '../gen/face';
import type { Seat, Site } from './arena';

/**
 * The people in the seats (5.20). Every fan is one instance of a small body that knows two poses, sitting and up
 * cheering, and the graphics card blends between them, so thousands can move at once.
 */

export interface CrowdUniforms { uTime: { value: number }; uHome: { value: number }; uAway: { value: number } }

type V = [number, number, number];
/** Which color a part wears: 0 shirt, 1 skin, 2 hair, 3 trousers, 4 shoes. */
type Part = 0 | 1 | 2 | 3 | 4;

class Body {
  sit: number[] = []; stand: number[] = []; sitN: number[] = []; standN: number[] = []; info: number[] = []; index: number[] = [];
  private sides: number;
  constructor(sides: number) { this.sides = sides; }
  private ring(c: V, axis: THREE.Vector3, rx: number, rz: number): { p: V[]; n: V[] } {
    const up = Math.abs(axis.y) > 0.9 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(0, 1, 0);
    const x = new THREE.Vector3().crossVectors(up, axis).normalize(); if (x.x < 0) x.negate();
    const z = new THREE.Vector3().crossVectors(axis, x).normalize();
    const p: V[] = [], n: V[] = [];
    for (let i = 0; i < this.sides; i++) { const a = (i / this.sides) * Math.PI * 2; const u = Math.cos(a), w = Math.sin(a); p.push([c[0] + x.x * u * rx + z.x * w * rz, c[1] + x.y * u * rx + z.y * w * rz, c[2] + x.z * u * rx + z.z * w * rz]); const q = new THREE.Vector3().addScaledVector(x, u / rx).addScaledVector(z, w / rz).normalize(); n.push([q.x, q.y, q.z]); }
    return { p, n };
  }
  /** A tube through matching points in both poses. radius: [across, front to back] at each. hand: how much it joins a clap. */
  tube(part: Part, sit: V[], stand: V[], radius: [number, number][], hand: number[] = []): this {
    const base = this.sit.length / 3;
    const axis = (c: V[], i: number) => new THREE.Vector3(...c[Math.min(c.length - 1, i + 1)]).sub(new THREE.Vector3(...c[Math.max(0, i - 1)])).normalize();
    sit.forEach((c, i) => {
      const a = this.ring(c, axis(sit, i), ...radius[i]), b = this.ring(stand[i], axis(stand, i), ...radius[i]);
      for (let k = 0; k < this.sides; k++) { this.sit.push(...a.p[k]); this.stand.push(...b.p[k]); this.sitN.push(...a.n[k]); this.standN.push(...b.n[k]); this.info.push(part, hand[i] ?? 0); }
    });
    const S = this.sides;
    const A = new THREE.Vector3(), B = new THREE.Vector3(), C = new THREE.Vector3(), N = new THREE.Vector3();
    for (let i = 0; i < sit.length - 1; i++) for (let k = 0; k < S; k++) {
      const q = [base + i * S + k, base + i * S + ((k + 1) % S), base + (i + 1) * S + ((k + 1) % S), base + (i + 1) * S + k];
      A.fromArray(this.sit, q[0] * 3); B.fromArray(this.sit, q[1] * 3); C.fromArray(this.sit, q[2] * 3); N.fromArray(this.sitN, q[0] * 3);
      const out = B.sub(A).cross(C.sub(A)).dot(N) > 0;
      if (out) this.index.push(q[0], q[1], q[2], q[0], q[2], q[3]); else this.index.push(q[2], q[1], q[0], q[3], q[2], q[0]);
    }
    return this;
  }
  geometry(): THREE.InstancedBufferGeometry {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.sit, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.sitN, 3));
    g.setAttribute('aStand', new THREE.Float32BufferAttribute(this.stand, 3)); g.setAttribute('aStandN', new THREE.Float32BufferAttribute(this.standN, 3));
    g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.info, 2)); g.setIndex(this.index);
    return g;
  }
}

function fan(sides: number, fine: boolean, long: boolean): THREE.InstancedBufferGeometry {
  const b = new Body(sides);
  // Torso, from the lap to the collar.
  const T: [number, number][] = [[0.48, 0.4], [0.5, 0.4], [0.53, 0.4], [0.62, 0.4], [0.5, 0.3], [0.2, 0.18]];
  b.tube(0, [[0, 1.05, -0.45], [0, 1.45, -0.48], [0, 1.95, -0.5], [0, 2.5, -0.48], [0, 2.85, -0.46], [0, 2.98, -0.42]], [[0, 2.85, 0.05], [0, 3.25, 0.05], [0, 3.75, 0.05], [0, 4.3, 0.03], [0, 4.65, 0.03], [0, 4.78, 0.05]], T);
  // Neck, face and hair.
  const head = (y: number, z: number): V[] => ([[0, -0.52, -0.04], [0, -0.36, 0.03], [0, -0.24, 0.06], [0, 0, 0.03], [0, 0.24, 0], [0, 0.4, -0.02]] as V[]).map((p) => [p[0], p[1] + y, p[2] + z]);
  const HR: [number, number][] = [[0.17, 0.18], [0.19, 0.24], [0.27, 0.33], [0.31, 0.38], [0.27, 0.33], [0.04, 0.05]];
  b.tube(1, head(3.45, -0.36), head(5.25, 0.1), HR);
  if (fine) b.tube(1, [[0, 3.47, 0.02], [0, 3.36, 0.08], [0, 3.32, 0.02]], [[0, 5.27, 0.48], [0, 5.16, 0.54], [0, 5.12, 0.48]], [[0.03, 0.03], [0.06, 0.06], [0.03, 0.03]]);
  const hair = (y: number, z: number): V[] => ([[0, long ? -0.62 : -0.18, -0.2], [0, 0.02, -0.13], [0, 0.2, -0.05], [0, 0.36, -0.03], [0, 0.48, -0.04]] as V[]).map((p) => [p[0], p[1] + y, p[2] + z]);
  b.tube(2, hair(3.45, -0.36), hair(5.25, 0.1), [[long ? 0.3 : 0.24, long ? 0.16 : 0.2], [0.34, 0.31], [0.345, 0.385], [0.25, 0.3], [0.03, 0.03]]);
  for (const s of [-1, 1]) {
    const L: [number, number][] = [[0.23, 0.23], [0.2, 0.2], [0.17, 0.17], [0.13, 0.13]];
    b.tube(3, [[s * 0.24, 1.2, -0.4], [s * 0.3, 1.34, 0.3], [s * 0.33, 1.3, 0.78], [s * 0.32, 0.25, 0.72]], [[s * 0.24, 2.95, 0.05], [s * 0.26, 2.2, 0.08], [s * 0.27, 1.55, 0.1], [s * 0.28, 0.25, 0]], L);
    b.tube(4, [[s * 0.32, 0.16, 0.6], [s * 0.33, 0.12, 0.95], [s * 0.34, 0.1, 1.15]], [[s * 0.28, 0.16, -0.12], [s * 0.29, 0.12, 0.25], [s * 0.3, 0.1, 0.45]], [[0.12, 0.14], [0.15, 0.11], [0.08, 0.06]]);
    // Sleeve, forearm, hand.
    b.tube(0, [[s * 0.52, 2.7, -0.47], [s * 0.68, 2.45, -0.45], [s * 0.76, 2.0, -0.32]], [[s * 0.52, 4.5, 0.03], [s * 0.74, 4.72, 0.1], [s * 0.9, 5.12, 0.18]], [[0.16, 0.17], [0.17, 0.17], [0.14, 0.14]], [0, 0, 0.3]);
    b.tube(1, [[s * 0.76, 2.02, -0.33], [s * 0.75, 1.78, -0.2], [s * 0.5, 1.68, 0.25], [s * 0.34, 1.66, 0.45], [s * 0.26, 1.65, 0.56]], [[s * 0.9, 5.1, 0.18], [s * 0.96, 5.3, 0.22], [s * 0.84, 5.95, 0.3], [s * 0.8, 6.2, 0.32], [s * 0.79, 6.36, 0.33]], [[0.12, 0.12], [0.115, 0.115], [0.08, 0.08], [0.11, 0.07], [0.04, 0.03]], [0.3, 0.4, 0.9, 1, 1]);
  }
  return b.geometry();
}

const HEAD = `
  uniform float uTime, uHome, uAway; attribute vec3 aStand, aStandN; attribute vec2 aPart; attribute vec3 aFan; attribute vec3 aShirt, aSkin, aHair, aLegs; varying vec3 vWear;
  float fanUp() {
    float amp = aFan.y > 1.5 ? uAway : uHome * (aFan.y > 0.5 ? 1.5 : 0.85);
    float own = fract(aFan.x * 7.13);
    // The student section stands all night.
    return max(aFan.y > 0.5 && aFan.y < 1.5 ? 0.78 : 0.0, smoothstep(0.42, 0.8, amp + own * 0.42 - 0.14));
  }`;

export function buildCrowd(s: Site, seats: Seat[], uniforms: CrowdUniforms): void {
  const { fill, colors, seed, quality, neutral } = s.setup;
  const rng = new Rng(`crowd:${seed}`);
  // Fill from the floor up, students first, the way real buildings do.
  const full = seats.filter((q, i) => { const base = q.zone === 'student' ? fill + 0.28 : fill * 1.12 - (q.y / 60) * (1 - fill); return (hashString(`${seed}:${i}`) % 1000) / 1000 < base; });
  const mat = new THREE.MeshLambertMaterial({ color: '#FFFFFF' });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = `${HEAD}\n${sh.vertexShader}`
      .replace('#include <beginnormal_vertex>', 'float up = fanUp(); vec3 objectNormal = normalize(mix(normal, aStandN, up));')
      .replace('#include <begin_vertex>', `
        float amp2 = aFan.y > 1.5 ? uAway : uHome;
        vec3 transformed = mix(position, aStand, up);
        float beat = uTime * (5.0 + fract(aFan.x * 3.7) * 2.5) + aFan.x * 40.0;
        // Arms: up and pumping for some, clapping for the rest, still when it is quiet.
        float claps = step(0.45, fract(aFan.x * 11.3));
        float stir = smoothstep(0.16, 0.5, amp2 + fract(aFan.x * 5.1) * 0.12);
        transformed.y -= up * claps * aPart.y * 1.5; transformed.z += up * claps * aPart.y * 0.55;
        transformed.x *= 1.0 - claps * aPart.y * up * (0.55 + 0.4 * sin(beat * 2.0)) - (1.0 - up) * stir * aPart.y * (0.45 + 0.45 * sin(beat * 2.0));
        transformed.y += (1.0 - up) * stir * aPart.y * 0.45 + (1.0 - claps) * up * aPart.y * 0.22 * sin(beat);
        transformed.y += up * 0.4 * amp2 * abs(sin(beat)) * step(0.5, fract(aFan.x * 17.0));
        transformed.x += 0.05 * sin(uTime * 0.9 + aFan.x * 50.0) * smoothstep(1.0, 3.0, transformed.y);
        transformed.z += 0.04 * sin(uTime * 0.7 + aFan.x * 90.0) * smoothstep(1.0, 3.0, transformed.y);
        vWear = aPart.x < 0.5 ? aShirt : aPart.x < 1.5 ? aSkin : aPart.x < 2.5 ? aHair : aPart.x < 3.5 ? aLegs : vec3(0.05);
        // The body shades itself: laps and feet get less of the light from above.
        vWear *= mix(0.42, 1.0, smoothstep(0.2, 2.6, transformed.y));`);
    sh.fragmentShader = `varying vec3 vWear;\n${sh.fragmentShader}`.replace('#include <color_fragment>', 'diffuseColor.rgb *= vWear;');
  };
  s.bin.push(mat);
  const plain = ['#DADCE0', '#23262E', '#59606C', '#7E3029', '#2F4A6E', '#40573F', '#B3A27F', '#101216', '#7B808A', '#4A3A30'];
  const trousers = ['#1C2431', '#2C3E58', '#15171C', '#4B4337', '#6B6252', '#26303F'];
  const c = new THREE.Color(), q = new THREE.Quaternion(), m = new THREE.Matrix4(), up = new THREE.Vector3(0, 1, 0);
  const people = full.map((p) => {
    const away = p.zone === 'away' || (neutral && p.x > 0);
    const mine = away ? colors.away : colors.home;
    const shirt = p.zone === 'student' ? (rng.chance(0.88) ? mine[0] : '#FFFFFF') : rng.chance(0.5) ? mine[rng.chance(0.78) ? 0 : 1] : rng.pick(plain);
    const skin = rng.pick(SKIN_TONES);
    const old = p.zone !== 'student' && rng.chance(0.3);
    const size = rng.range(0.9, 1.04);
    m.compose(new THREE.Vector3(p.x + rng.range(-0.12, 0.12), p.y, p.z), q.setFromAxisAngle(up, p.yaw + rng.range(-0.22, 0.22)), new THREE.Vector3(size * rng.range(0.92, 1.14), size, size));
    return { near: Math.abs(p.x) < 62 && p.z > -52 && p.z < 45, long: rng.chance(0.36), mat: m.clone(), fan: [rng.next(), away ? 2 : p.zone === 'student' ? 1 : 0, 0], shirt: c.set(shirt).multiplyScalar(rng.range(0.45, 0.8)).toArray(), skin: c.set(skin).multiplyScalar(0.8).toArray(), hair: c.set(old ? rng.pick(['#9A9A9A', '#D0D0D0', '#6E6A66']) : rng.pick(HAIR_COLORS.slice(0, 6))).multiplyScalar(0.8).toArray(), legs: c.set(rng.pick(trousers)).toArray() };
  });
  for (const near of [true, false]) for (const long of [true, false]) {
    const some = people.filter((p) => p.near === near && p.long === long);
    if (!some.length) continue;
    const g = fan(quality === 'low' ? 5 : near ? 9 : 6, near, long);
    for (const [name, key] of [['aFan', 'fan'], ['aShirt', 'shirt'], ['aSkin', 'skin'], ['aHair', 'hair'], ['aLegs', 'legs']] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(some.flatMap((p) => p[key])), 3));
    const o = new THREE.InstancedMesh(g, mat, some.length);
    some.forEach((p, i) => o.setMatrixAt(i, p.mat));
    o.frustumCulled = false;
    s.scene.add(o);
  }
}
