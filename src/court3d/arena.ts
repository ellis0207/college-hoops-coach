import * as THREE from 'three';
import { clamp } from '../core/rng';
import { FLOOR, DISPLAY, canvas, inkOn, paintBanner, paintFloor, shade } from './paint';
import type { Picture } from './render';
import type { SceneSetup } from './scene';
import { BENCH_Z, RIM_X, RIM_Y, benchSpot } from './script';

/** The building: floor, hoops, seating bowl, roof, lights, boards and banners (5.16, 5.20). People live elsewhere. */

export interface Site { scene: THREE.Scene; setup: SceneSetup; shadows: boolean; env: THREE.Texture; bin: { dispose: () => void }[] }
/** The tops of the chairs in an arena and the bleachers in a gym, in feet above the step. */
export const SEAT_Y = 1.36, BENCH_Y = 1.1;
export interface Seat { x: number; y: number; z: number; yaw: number; zone: 'home' | 'away' | 'student' }

export const tex = (c: HTMLCanvasElement) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
/** A color brighter than white, so it glows. */
const glow = (color: string, k: number, map?: THREE.Texture) => { const m = new THREE.MeshBasicMaterial(map ? { map } : {}); m.color.set(color).multiplyScalar(k); return m; };

/** Collects boxes that share a material into one mesh. */
class Pile {
  private pos: number[] = []; private nor: number[] = []; private uv: number[] = [];
  add(g: THREE.BufferGeometry): this {
    const f = g.index ? g.toNonIndexed() : g;
    for (const [k, a] of [['position', this.pos], ['normal', this.nor], ['uv', this.uv]] as const) { const s = f.attributes[k].array; for (let i = 0; i < s.length; i++) a.push(s[i]); }
    return this;
  }
  box(w: number, h: number, d: number, x: number, y: number, z: number, ry = 0, rz = 0): this { const b = new THREE.BoxGeometry(w, h, d); if (rz) b.rotateZ(rz); if (ry) b.rotateY(ry); return this.add(b.translate(x, y, z)); }
  /** A round bar between two points. */
  bar(a: [number, number, number], b: [number, number, number], r: number, sides = 8): this {
    const A = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(A); const len = d.length();
    const g = new THREE.CylinderGeometry(r, r, len, sides); g.translate(0, len / 2, 0);
    return this.add(g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize())).translate(A.x, A.y, A.z));
  }
  quad(a: number[], b: number[], c: number[], d: number[], n: number[]): this { for (const v of [a, b, c, a, c, d]) { this.pos.push(...v); this.nor.push(...n); this.uv.push(0, 0); } return this; }
  geometry(): THREE.BufferGeometry { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2)); return g; }
  mesh(m: THREE.Material, cast = false, receive = false): THREE.Mesh { const o = new THREE.Mesh(this.geometry(), m); o.castShadow = cast; o.receiveShadow = receive; return o; }
}

export function buildLights(s: Site): { rig: THREE.Object3D[] } {
  s.scene.environment = s.env; s.scene.environmentIntensity = 0.62;
  s.scene.add(new THREE.HemisphereLight('#C9D3EA', '#7A5B3C', s.setup.capacity < 3500 ? 0.75 : 0.28));
  const spot = (x: number, y: number, z: number, color: string, k: number, map: number) => {
    const l = new THREE.SpotLight(color, k, 0, 0.72, 0.55, 0);
    l.position.set(x, y, z); l.target.position.set(x * 0.1, 0, z * 0.02);
    if (map) { l.castShadow = true; l.shadow.mapSize.set(map, map); l.shadow.camera.near = 30; l.shadow.camera.far = 140; l.shadow.bias = -0.00012; l.shadow.normalBias = 0.05; l.shadow.radius = 3.5; }
    s.scene.add(l, l.target);
  };
  const high = s.setup.quality === 'high';
  spot(22, 84, 34, '#FFF5E4', 1.5, s.shadows ? (high ? 4096 : 2048) : 0);
  spot(-26, 84, 26, '#FFF7EA', 1.0, high ? 4096 : 0);
  spot(-6, 80, -46, '#E4ECFF', 0.9, high ? 2048 : 0);
  // The fixtures themselves, with trusses to hang from.
  const rig: THREE.Object3D[] = [];
  const lamps = new Pile(), steel = new Pile();
  const small = s.setup.capacity < 3500;
  const top = small ? 38 : 66;
  for (const z of small ? [-16, 16] : [-30, -11, 11, 30]) {
    for (let i = 0; i < (small ? 5 : 8); i++) { const x = (i - (small ? 2 : 3.5)) * (small ? 20 : 15); lamps.box(small ? 5 : 4.4, 0.25, small ? 1.6 : 2.2, x, top - 1.2, z); steel.box(small ? 5.4 : 4.9, 0.8, small ? 2 : 2.7, x, top - 0.65, z); }
    const L = small ? 60 : 90;
    for (const [y, dz] of [[top + 2.4, -1.2], [top + 2.4, 1.2], [top + 0.2, 0]]) steel.bar([-L, y, z + dz], [L, y, z + dz], 0.16, 6);
    for (let x = -L; x < L; x += 5) { steel.bar([x, top + 0.2, z], [x + 2.5, top + 2.4, z - 1.2], 0.08, 5); steel.bar([x + 2.5, top + 2.4, z + 1.2], [x + 5, top + 0.2, z], 0.08, 5); }
  }
  for (const x of small ? [-40, 0, 40] : [-75, -45, -15, 15, 45, 75]) steel.box(1.2, 1.6, small ? 90 : 190, x, top + 4.4, small ? 0 : -8);
  rig.push(lamps.mesh(glow('#FFF9EE', 7)), steel.mesh(std({ color: '#23262E', roughness: 0.7, metalness: 0.3 })));
  const roof = new THREE.Mesh(new THREE.PlaneGeometry(420, 360), std({ color: small ? '#3A3733' : '#0E1016', roughness: 1 })); roof.rotation.x = Math.PI / 2; roof.position.y = top + 6; rig.push(roof);
  s.scene.add(...rig);
  return { rig };
}

export function buildFloor(s: Site, uniforms: Picture['floorUniforms']): THREE.Object3D[] {
  const mat = std({ map: tex(paintFloor(s.setup.floor, null)), roughness: 0.36, envMap: s.env, envMapIntensity: 0.42 });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFloor;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvFloor = (modelMatrix * vec4(position, 1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
      varying vec3 vFloor; uniform sampler2D tMirror; uniform mat4 uMirrorVP; uniform float uMirrorOn;
      float plank(vec2 p) { return fract(sin(dot(floor(p), vec2(127.1, 311.7))) * 43758.5453); }`)
      .replace('#include <opaque_fragment>', `
      if (uMirrorOn > 0.5) {
        vec4 q = uMirrorVP * vec4(vFloor, 1.0); vec2 uv = q.xy / q.w * 0.5 + 0.5;
        // Every board lies a hair differently, so the picture in the lacquer breaks up along them.
        float row = floor(vFloor.z * 5.3); float b = plank(vec2(row, vFloor.x * 0.16 + row * 0.37));
        uv.x += (b - 0.5) * 0.0045;
        vec3 m = vec3(0.0); float w = 0.0;
        for (int i = 0; i < 6; i++) { float f = float(i) / 5.0; float k = 1.0 - f * 0.6; m += min(textureLod(tMirror, uv - vec2(0.0, (f - 0.3) * 0.022), 1.6 + f * 1.6).rgb, vec3(3.0)) * k; w += k; }
        float c = clamp(dot(normalize(vViewPosition), normal), 0.0, 1.0);
        float fr = 0.05 + 0.8 * pow(1.0 - c, 3.6);
        outgoingLight = outgoingLight * (1.0 - fr * 0.7) + m / w * fr * (0.85 + b * 0.3);
      }
      #include <opaque_fragment>`);
  };
  const m = new THREE.Mesh(new THREE.PlaneGeometry(FLOOR.l, FLOOR.w), mat);
  m.rotation.x = -Math.PI / 2; m.receiveShadow = s.shadows;
  if (s.setup.logo) {
    const img = new Image();
    img.onload = () => { mat.map?.dispose(); mat.map = tex(paintFloor(s.setup.floor, img)); mat.needsUpdate = true; };
    img.src = s.setup.logo;
  }
  const slab = new THREE.Mesh(new THREE.PlaneGeometry(460, 420), std({ color: '#15181F', roughness: 0.9 }));
  slab.rotation.x = -Math.PI / 2; slab.position.y = -0.06; slab.receiveShadow = s.shadows;
  s.scene.add(m, slab);
  return [m, slab];
}

export interface Hoop { net: THREE.Mesh; rest: Float32Array; clock: THREE.MeshBasicMaterial; light: THREE.MeshBasicMaterial }

export function buildHoop(s: Site, side: 1 | -1, clockFace: THREE.Texture): Hoop {
  const g = new THREE.Group();
  const home = s.setup.colors.home[0];
  const pad = std({ color: home, roughness: 0.55 });
  const steel = std({ color: '#1B1E25', roughness: 0.38, metalness: 0.7 });
  const frame = std({ color: '#E9EBEE', roughness: 0.35, metalness: 0.2 });
  const orange = std({ color: '#E2470F', roughness: 0.32, metalness: 0.25 });
  // The stanchion: a weighted, padded base, a leaning post and a pair of arms.
  g.add(new Pile().box(7.2, 1.7, 4.6, 57, 0.95, 0).box(1, 3.1, 4.9, 53.2, 1.6, 0).box(0.95, 6.4, 1.7, 52.6, 5.4, 0, 0, 0.2).mesh(pad, s.shadows));
  g.add(new Pile().box(0.7, 6.6, 1.1, 53.2, 6.2, 0, 0, 0.2)
    .bar([52.4, 9, 0.9], [43.6, 11.3, 1.5], 0.17).bar([52.4, 9, -0.9], [43.6, 11.3, -1.5], 0.17).bar([53, 7.2, 0.7], [43.6, 9.6, 1.1], 0.15).bar([53, 7.2, -0.7], [43.6, 9.6, -1.1], 0.15)
    .bar([48, 8.3, 0.9], [48, 10.2, 1.2], 0.1).bar([48, 8.3, -0.9], [48, 10.2, -1.2], 0.1).bar([59, 1.8, 0], [54, 8.4, 0], 0.18)
    .box(0.4, 2.6, 3.4, 43.55, 10.4, 0).mesh(steel, s.shadows));
  const glass = new THREE.Mesh(new THREE.BoxGeometry(0.1, 3.5, 6), std({ color: '#DCEBFA', transparent: true, opacity: 0.16, roughness: 0.03, metalness: 0, envMap: s.env, envMapIntensity: 2.4, depthWrite: false }));
  glass.position.set(43, 10.75, 0); g.add(glass);
  // Aluminum frame, then the painted square.
  g.add(new Pile().box(0.24, 0.16, 6.2, 43, 12.52, 0).box(0.24, 0.16, 6.2, 43, 8.98, 0).box(0.24, 3.6, 0.16, 43, 10.75, 3.04).box(0.24, 3.6, 0.16, 43, 10.75, -3.04).mesh(frame, s.shadows));
  g.add(new Pile().box(0.03, 0.17, 2, 42.93, 11.45, 0).box(0.03, 0.17, 2, 42.93, 10.03, 0).box(0.03, 1.5, 0.17, 42.93, 10.74, 0.92).box(0.03, 1.5, 0.17, 42.93, 10.74, -0.92).mesh(new THREE.MeshBasicMaterial({ color: '#F4F6F8' })));
  g.add(new Pile().box(0.42, 0.42, 6.34, 43, 8.82, 0).box(0.42, 1.3, 0.36, 43, 9.5, 3.08).box(0.42, 1.3, 0.36, 43, 9.5, -3.08).mesh(pad, s.shadows));
  const light = glow('#FF2010', 0.02);
  g.add(new Pile().box(0.06, 0.07, 5.8, 42.9, 12.38, 0).box(0.06, 3.3, 0.07, 42.9, 10.75, 2.9).box(0.06, 3.3, 0.07, 42.9, 10.75, -2.9).mesh(light));
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.77, 0.036, 12, 48), orange); rim.rotation.x = Math.PI / 2; rim.position.set(RIM_X, RIM_Y, 0); rim.castShadow = s.shadows; g.add(rim);
  const hooks = new Pile().box(0.42, 0.55, 0.62, 42.76, 9.83, 0).bar([42.7, 9.62, 0.22], [RIM_X + 0.5, RIM_Y - 0.03, 0.55], 0.04).bar([42.7, 9.62, -0.22], [RIM_X + 0.5, RIM_Y - 0.03, -0.55], 0.04);
  for (let i = 0; i < 12; i++) { const a = (i / 12) * Math.PI * 2; hooks.bar([RIM_X + Math.cos(a) * 0.77, RIM_Y - 0.02, Math.sin(a) * 0.77], [RIM_X + Math.cos(a) * 0.75, RIM_Y - 0.12, Math.sin(a) * 0.75], 0.02, 5); }
  g.add(hooks.mesh(orange, s.shadows));
  // Shot clock box above the glass.
  const clock = new THREE.MeshBasicMaterial({ map: clockFace }); clock.color.setScalar(1.9);
  g.add(new Pile().box(0.7, 1.55, 2.5, 43.35, 13.75, 0).bar([43.4, 12.5, 0], [43.4, 13, 0], 0.12).mesh(steel));
  const face = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.38), clock); face.position.set(42.98, 13.75, 0); face.rotation.y = -Math.PI / 2; g.add(face);
  const net = buildNet(); net.position.set(RIM_X, RIM_Y - 0.08, 0); net.castShadow = s.shadows; g.add(net);
  if (side < 0) g.rotation.y = Math.PI;
  s.scene.add(g);
  s.bin.push(clock);
  return { net, rest: (net.geometry.attributes.position.array as Float32Array).slice(), clock, light };
}

/** Real cord: a diamond mesh of twelve loops, drawn as thin tubes so it holds up close. */
function buildNet(): THREE.Mesh {
  const LOOPS = 12, ROWS = 6;
  const R = [0.75, 0.68, 0.59, 0.51, 0.455, 0.43, 0.45];
  const at = (i: number, r: number): [number, number, number] => { const a = ((i + (r % 2) / 2) / LOOPS) * Math.PI * 2; return [Math.cos(a) * R[r], -r * 0.255, Math.sin(a) * R[r]]; };
  const p = new Pile();
  for (let r = 0; r < ROWS; r++) for (let i = 0; i < LOOPS; i++) { const a = at(i, r); p.bar(a, at(i, r + 1), 0.019, 5); p.bar(a, at(r % 2 ? i + 1 : i - 1, r + 1), 0.019, 5); }
  return p.mesh(std({ color: '#F7F7F5', roughness: 0.9 }));
}

/** Swing the cord: a ball going through drags it down and in, then it flicks back up. */
export function moveNet(h: Hoop, pull: number, time: number, active: boolean): void {
  if (!active && !h.net.userData.moved) return;
  h.net.userData.moved = active;
  const p = h.net.geometry.attributes.position as THREE.BufferAttribute;
  const a = p.array as Float32Array;
  for (let i = 0; i < a.length; i += 3) {
    const d = -h.rest[i + 1] / 1.53;
    const w = pull * d;
    const k = 1 + w * (0.35 * Math.sin(time * 26 + d * 5) + 0.18);
    a[i] = h.rest[i] * k + w * 0.12 * Math.sin(time * 19); a[i + 2] = h.rest[i + 2] * k;
    a[i + 1] = h.rest[i + 1] * (1 + pull * 0.16 * Math.cos(time * 22));
  }
  p.needsUpdate = true;
}

/** A bowl of seats sized to the real building. */
export function buildStands(s: Site): Seat[] {
  const { capacity, colors, quality } = s.setup;
  const small = capacity < 3500;
  const rows = Math.round(clamp(5 + Math.sqrt(capacity) * 0.2, 6, 32));
  const concrete = new Pile(), trim = new Pile(), rail = new Pile(), wall = new Pile();
  const seats: Seat[] = [];
  const long = small ? 88 : 100, wide = 52, depth = 2.55;
  const gap = quality === 'low' ? 3.1 : 2.05;
  type P = { x: number; z: number; nx: number; nz: number };
  const runs = (out: number, r: number): P[][] => {
    const far: P[] = [{ x: -long / 2, z: -35 - out, nx: 0, nz: -1 }, { x: long / 2, z: -35 - out, nx: 0, nz: -1 }];
    const near: P[] = [{ x: long / 2, z: 33 + out, nx: 0, nz: 1 }, { x: -long / 2, z: 33 + out, nx: 0, nz: 1 }];
    if (small) return [far, ...(r < 9 ? [near] : []), ...(r < 5 ? [1, -1].map((k) => [{ x: k * (58 + out), z: -k * 26, nx: k, nz: 0 }, { x: k * (58 + out), z: k * 26, nx: k, nz: 0 }]) : [])];
    const arc = (sx: number, n: number, up: boolean): P[] => Array.from({ length: 9 }, (_, i) => { const a = ((up ? i : 8 - i) / 8) * (Math.PI / 2); return { x: sx * (50 + Math.sin(a) * (8 + out)), z: (n < 0 ? -27 : 25) + n * Math.cos(a) * (8 + out), nx: sx * Math.sin(a), nz: n * Math.cos(a) }; });
    // The near side sits below and behind the main camera, so the bowl can go all the way around.
    const c = [...arc(-1, 1, true), ...arc(-1, -1, false), ...arc(1, -1, true), ...arc(1, 1, false)];
    c.push(c[0]);
    return [c];
  };
  const strip = (to: Pile, run: P[], y: number, h: number, off: number, d: number, tread = true) => {
    for (let i = 0; i < run.length - 1; i++) {
      const a = run[i], b = run[i + 1];
      const p = (q: P, o: number, yy: number) => [q.x + q.nx * o, yy, q.z + q.nz * o];
      const n = [-(a.nx + b.nx) / 2, 0, -(a.nz + b.nz) / 2];
      const flip = (b.x - a.x) * n[2] - (b.z - a.z) * n[0] < 0;
      const q = (w: number[], x: number[], y2: number[], z: number[], nn: number[]) => (flip ? to.quad(z, y2, x, w, nn) : to.quad(w, x, y2, z, nn));
      q(p(a, off, y), p(a, off, y - h), p(b, off, y - h), p(b, off, y), n);
      if (tread) q(p(a, off + d, y), p(a, off, y), p(b, off, y), p(b, off + d, y), [0, 1, 0]);
    }
  };
  for (let r = 0; r < rows; r++) {
    const deck = r >= 14 ? 1 : 0;
    const y = 0.6 + r * 1.05 + (deck ? 5 + (r - 14) * 0.5 : 0);
    const out = r * 2.55 + deck * 5;
    const rise = r === 14 ? 4 : deck ? 1.56 : 1.06;
    for (const run of runs(out, r)) {
      strip(concrete, run, y, rise, -depth / 2, depth);
      strip(trim, run, y + 0.012, 0.09, -depth / 2 - 0.012, 0.14);
      if (r === 0 || r === 14) {
        strip(wall, run, y + 0.9, 1.6, -depth / 2 - 0.12, 0.2);
        for (let i = 0; i < run.length - 1; i++) {
          const a = run[i], b = run[i + 1]; const o = -depth / 2 - 0.02;
          rail.bar([a.x + a.nx * o, y + 2.6, a.z + a.nz * o], [b.x + b.nx * o, y + 2.6, b.z + b.nz * o], 0.07, 6);
          const len = Math.hypot(b.x - a.x, b.z - a.z);
          for (let k = 0; k < len; k += 6) { const u = k / len; const x = a.x + (b.x - a.x) * u + a.nx * o, z = a.z + (b.z - a.z) * u + a.nz * o; rail.bar([x, y + 0.9, z], [x, y + 2.6, z], 0.05, 5); }
        }
      }
    }
    // Aisle steps, with a pale edge.
    const ends = !small || r < 5;
    for (let x = -200 + 12; x < 60; x += 25) { if (Math.abs(x) > long / 2 - 2) continue; for (const [z, k] of !small || r < 9 ? [[-35 - out, 1], [33 + out, -1]] : [[-35 - out, 1]]) { concrete.box(2.7, rise / 2, depth / 2, x, y + rise / 4, z - (k * depth) / 4); trim.box(2.7, 0.05, 0.12, x, y + rise / 2 + 0.02, z + k * 0.05); } }
    if (!small) for (const sx of [-1, 1]) for (const n of [-1, 1]) {
      const rad = 8 + out;
      const count = Math.floor((rad * Math.PI) / 2 / gap);
      for (let k = 1; k < count; k++) { const a = (k / count) * (Math.PI / 2); if (Math.abs(a - Math.PI / 4) < 1.6 / rad) continue; seats.push({ x: sx * (50 + Math.sin(a) * rad), y, z: (n < 0 ? -27 : 25) + n * Math.cos(a) * rad, yaw: Math.atan2(-sx * Math.sin(a), -n * Math.cos(a)), zone: 'home' }); }
    }
    for (let x = -long / 2 + 1; x < long / 2; x += gap) {
      if (Math.abs(((x + 200) % 25) - 12) < 1.6) continue; // aisles
      seats.push({ x, y, z: -35 - out, yaw: 0, zone: x > 25 && r < 6 ? 'away' : 'home' });
      if (!small || r < 9) seats.push({ x, y, z: 33 + out, yaw: Math.PI, zone: 'home' });
    }
    if (ends) for (let z = -wide / 2 + 1; z < wide / 2; z += gap) for (const k of [-1, 1]) seats.push({ x: k * (58 + out), y, z, yaw: (-k * Math.PI) / 2, zone: k < 0 && r < 11 ? 'student' : 'home' });
  }
  const grey = std({ color: small ? '#8A6E4C' : '#3B3F48', roughness: 0.95 }); grey.envMapIntensity = 0.3;
  s.scene.add(concrete.mesh(grey), trim.mesh(std({ color: small ? '#B79A72' : '#6A6F7A', roughness: 0.9 })), rail.mesh(std({ color: '#AEB4BE', roughness: 0.3, metalness: 0.8 })), wall.mesh(std({ color: shade(colors.home[0], -0.25), roughness: 0.7 })));
  buildChairs(s, seats, small);

  if (small) {
    // A gym has walls you can see, with the school color painted across them.
    const zb = -(38 + rows * 2.55), xb = 62 + Math.min(rows, 5) * 2.55 + 10;
    const block = std({ color: '#B9B1A2', roughness: 0.95 }), paint = std({ color: colors.home[0], roughness: 0.8 });
    const w = new Pile().box(xb * 2, 46, 1, 0, 23, zb).box(1, 46, 220, -xb, 23, 0).box(1, 46, 220, xb, 23, 0);
    const p = new Pile().box(xb * 2, 4, 0.2, 0, 26, zb + 0.6).box(0.2, 4, 220, -xb + 0.6, 26, 0).box(0.2, 4, 220, xb - 0.6, 26, 0).box(xb * 2, 0.7, 0.2, 0, 29.2, zb + 0.6);
    s.scene.add(w.mesh(block), p.mesh(paint));
    const [c, g] = canvas(1024, 160); g.fillStyle = '#B9B1A2'; g.fillRect(0, 0, 1024, 160); g.fillStyle = colors.home[0]; g.font = `800 132px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(s.setup.floor.arena.toUpperCase(), 512, 86, 980);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(46, 7.2), std({ map: tex(c), roughness: 0.95 })); sign.position.set(0, 34, zb + 0.7); s.scene.add(sign);
  } else {
    const y = 0.6 + Math.min(rows, 14) * 1.05 + 3.5, out = Math.min(rows, 14) * 2.55 + 1.5;
    s.scene.add(ribbon(s, y, out));
    // The building behind the last row: a dark back wall with lit doorways to the concourse.
    const back = new Pile(), doors = new Pile(); const last = rows * 2.55 + (rows > 14 ? 5 : 0) + 2, h = 0.6 + rows * 1.55 + 26;
    const run = runs(last, 9)[0];
    for (let i = 0; i < run.length - 1; i++) { const a = run[i], b = run[i + 1]; const len = Math.hypot(b.x - a.x, b.z - a.z); back.box(len + 1, h, 0.6, (a.x + b.x) / 2, h / 2, (a.z + b.z) / 2, Math.atan2(-(b.z - a.z), b.x - a.x)); }
    const topY = 0.6 + rows * 1.05 + (rows > 14 ? 5 + (rows - 14) * 0.5 : 0);
    for (let x = -38; x <= 40; x += 25) doors.box(5, 6.5, 0.2, x - 0.5, topY + 2.2, -35 - last + 0.5).box(5, 6.5, 0.2, x - 0.5, topY + 2.2, 33 + last - 0.5);
    s.scene.add(back.mesh(std({ color: '#191C24', roughness: 1 })), doors.mesh(glow('#FFCF94', 0.28)));
  }
  return seats;
}

/** The lit band around the bowl. */
function ribbon(s: Site, y: number, out: number): THREE.Object3D {
  const { colors, floor } = s.setup;
  const [rc, g] = canvas(4096, 96);
  const gr = g.createLinearGradient(0, 0, 0, 96); gr.addColorStop(0, colors.home[0]); gr.addColorStop(1, shade(colors.home[0], -0.4));
  g.fillStyle = gr; g.fillRect(0, 0, 4096, 96); g.fillStyle = inkOn(colors.home[0], colors.home[1]); g.font = `800 70px ${DISPLAY}`; g.textBaseline = 'middle'; g.textAlign = 'center';
  for (let i = 0; i < 8; i++) g.fillText(i % 2 ? floor.baselineText : floor.arena.toUpperCase(), 256 + i * 512, 50, 460);
  // LED dots, so it reads as a screen up close.
  g.fillStyle = 'rgba(0,0,0,0.22)'; for (let x = 0; x < 4096; x += 4) g.fillRect(x, 0, 1, 96); for (let k = 0; k < 96; k += 4) g.fillRect(0, k, 4096, 1);
  const m = glow('#FFFFFF', 0.95, tex(rc));
  const o = new THREE.Group();
  const far = new THREE.Mesh(new THREE.PlaneGeometry(100, 2.35), m); far.position.set(0, y, -(35 + out)); o.add(far);
  const near = new THREE.Mesh(new THREE.PlaneGeometry(100, 2.35), m); near.position.set(0, y, 33 + out); near.rotation.y = Math.PI; o.add(near);
  const back = new Pile().box(100, 2.8, 0.5, 0, y, -(35.4 + out)).box(100, 2.8, 0.5, 0, y, 33.4 + out);
  for (const k of [-1, 1]) { const e = new THREE.Mesh(new THREE.PlaneGeometry(52, 2.35), m); e.position.set(k * (58 + out), y, -1); e.rotation.y = (-k * Math.PI) / 2; o.add(e); back.box(0.5, 2.8, 52, k * (58.4 + out), y, -1); }
  o.add(back.mesh(std({ color: '#0D0F14', roughness: 0.8 })));
  return o;
}

function buildChairs(s: Site, seats: Seat[], small: boolean): void {
  // A gym has benches: the step is the seat, so there is nothing to add but a board.
  const g = small ? new Pile().box(2.06, 0.12, 0.9, 0, BENCH_Y - 0.06, -0.35).geometry() : new Pile().box(1.75, 1.5, 0.16, 0, 1.98, -0.95).box(1.75, 0.18, 1.35, 0, SEAT_Y - 0.09, -0.2).box(0.12, 0.8, 1, 0.93, 1.4, -0.4).geometry();
  const m = std({ color: small ? '#C39A62' : shade(s.setup.colors.home[0], -0.45), roughness: 0.62 });
  const o = new THREE.InstancedMesh(g, m, seats.length);
  const mat = new THREE.Matrix4();
  seats.forEach((p, i) => o.setMatrixAt(i, mat.makeRotationY(p.yaw).setPosition(p.x, p.y, p.z)));
  o.frustumCulled = false;
  s.scene.add(o);
}

export function buildSidelines(s: Site): void {
  const { setup } = s;
  const frame = new Pile(), pads = new Pile();
  for (const side of ['home', 'away'] as const) for (let i = 0; i < 9; i++) {
    const b = benchSpot(side, i);
    pads.box(2.1, 0.3, 1.75, b.x, 1.5, b.z - 0.2).box(2.1, 1.7, 0.24, b.x, 2.75, b.z - 1.1);
    for (const x of [-0.9, 0.9]) { frame.bar([b.x + x, 0, b.z + 0.5], [b.x + x, 1.4, b.z - 0.9], 0.05, 6); frame.bar([b.x + x, 0, b.z - 1], [b.x + x, 1.4, b.z + 0.4], 0.05, 6); frame.bar([b.x + x, 1.4, b.z - 1], [b.x + x, 3.4, b.z - 1.2], 0.05, 6); }
  }
  s.scene.add(pads.mesh(std({ color: shade(setup.colors.home[0], -0.12), roughness: 0.5 }), s.shadows), frame.mesh(std({ color: '#A9AFB8', roughness: 0.3, metalness: 0.85 }), s.shadows));
  // Scorer's table: a lit board in front, monitors and people's things on top.
  const [tc, g] = canvas(2048, 256);
  const bg = setup.colors.home[0], ink = inkOn(bg, setup.colors.home[1]);
  const gr = g.createLinearGradient(0, 0, 0, 256); gr.addColorStop(0, bg); gr.addColorStop(1, shade(bg, -0.45)); g.fillStyle = gr; g.fillRect(0, 0, 2048, 256);
  g.fillStyle = ink; g.font = `800 170px ${DISPLAY}`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(setup.floor.baselineText, 1024, 138, 1100);
  g.globalAlpha = 0.85; g.font = `700 74px ${DISPLAY}`; g.fillText(setup.floor.arena.toUpperCase(), 270, 134, 480); g.fillText(setup.floor.conference || setup.floor.arena.toUpperCase(), 1778, 134, 480); g.globalAlpha = 1;
  g.fillStyle = 'rgba(0,0,0,0.2)'; for (let x = 0; x < 2048; x += 5) g.fillRect(x, 0, 1, 256); for (let y = 0; y < 256; y += 5) g.fillRect(0, y, 2048, 1);
  const front = new THREE.Mesh(new THREE.PlaneGeometry(18.6, 2.3), glow('#FFFFFF', 0.9, tex(tc))); front.position.set(0, 1.27, BENCH_Z + 1.52); s.scene.add(front);
  const table = new Pile().box(19, 0.14, 2.3, 0, 2.55, BENCH_Z + 0.4).box(19, 2.5, 0.2, 0, 1.25, BENCH_Z + 1.4).box(0.2, 2.5, 2.2, -9.4, 1.25, BENCH_Z + 0.4).box(0.2, 2.5, 2.2, 9.4, 1.25, BENCH_Z + 0.4);
  for (const x of [-6.8, -3.6, 0, 3.4, 6.9]) table.box(1.7, 1.05, 0.1, x, 3.25, BENCH_Z + 0.5).box(0.2, 0.4, 0.2, x, 2.75, BENCH_Z + 0.45);
  s.scene.add(table.mesh(std({ color: '#14161C', roughness: 0.45 }), s.shadows, s.shadows));
}

export function buildBanners(s: Site): void {
  const { titles, finalFours, colors, neutral, capacity } = s.setup;
  if (neutral) return;
  const list: string[][] = [];
  if (titles) list.push(['NATIONAL', 'CHAMPIONS', String(titles)]);
  if (finalFours) list.push(['FINAL', 'FOURS', String(finalFours)]);
  const small = capacity < 3500;
  list.forEach((l, i) => {
    const bg = i % 2 ? colors.home[1] : colors.home[0];
    const m = new THREE.Mesh(new THREE.PlaneGeometry(9, 13.5, 12, 1), std({ map: tex(paintBanner(l, bg, inkOn(bg, i % 2 ? colors.home[0] : colors.home[1]))), side: THREE.DoubleSide, roughness: 0.75 }));
    // Cloth hangs in soft folds.
    const p = m.geometry.attributes.position as THREE.BufferAttribute; for (let k = 0; k < p.count; k++) p.setZ(k, Math.sin(p.getX(k) * 1.3 + i) * 0.22); m.geometry.computeVertexNormals();
    m.position.set((i - (list.length - 1) / 2) * 12 - 34, small ? 29 : 51, small ? -40 : -36);
    s.scene.add(m);
  });
}

export function buildBoard(s: Site, face: THREE.Texture): THREE.Object3D[] {
  const lit = glow('#FFFFFF', 1.25, face);
  const dark = std({ color: '#12151C', roughness: 0.45, metalness: 0.4 });
  if (s.setup.capacity < 3500) { for (const k of [-1, 1]) { const o = new THREE.Mesh(new THREE.BoxGeometry(14, 7, 0.6), [dark, dark, dark, dark, lit, dark]); o.position.set(k * 70, 23, -10); o.rotation.y = (-k * Math.PI) / 2; s.scene.add(o); } return []; }
  const g = new THREE.Group();
  const o = new THREE.Mesh(new THREE.BoxGeometry(22, 11, 14), [lit, lit, dark, dark, lit, lit]); g.add(o);
  const frame = new Pile();
  for (const x of [-11, 11]) for (const z of [-7, 7]) { frame.box(0.6, 12.4, 0.6, x, 0, z); frame.bar([x, 6, z], [x * 0.7, 22, z * 0.7], 0.09, 5); }
  for (const y of [-6, 6]) for (const k of [-1, 1]) { frame.box(22.6, 0.7, 0.6, 0, y, k * 7); frame.box(0.6, 0.7, 14.6, k * 11, y, 0); }
  g.add(frame.mesh(dark));
  const [c, k] = canvas(2048, 64); k.fillStyle = s.setup.colors.home[0]; k.fillRect(0, 0, 2048, 64); k.fillStyle = inkOn(s.setup.colors.home[0], s.setup.colors.home[1]); k.font = `800 50px ${DISPLAY}`; k.textBaseline = 'middle'; k.textAlign = 'center'; for (let i = 0; i < 4; i++) k.fillText(s.setup.floor.baselineText, 256 + i * 512, 35, 440);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(9.6, 9.6, 1.5, 48, 1, true), glow('#FFFFFF', 1.1, tex(c))); ring.position.y = -7.4; g.add(ring);
  g.position.set(0, 45, 0);
  s.scene.add(g);
  return [g];
}
