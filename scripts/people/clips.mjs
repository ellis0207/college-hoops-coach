/**
 * Turns recorded basketball motion into clips for the 3D players. Run by hand when the clips need to change:
 *
 *   node scripts/people/clips.mjs <folder of .bvh files> src/court3d/people
 *
 * The recordings are from the CMU motion capture database (mocap.cs.cmu.edu), which is free to use. Each clip is
 * fitted to the skeleton in people.json: every joint's turn, plus where the hips are, 30 times a second.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import * as THREE from 'three';
import { readBvh } from './bvh.mjs';

const [dir, out] = process.argv.slice(2);
const rig = JSON.parse(readFileSync(`${out}/people.json`, 'utf8'));
const V = (a) => new THREE.Vector3(...a);
const J = rig.joints.map(V); const B = rig.bones; const at = (n) => B.indexOf(n);
// Which recorded joint drives each bone, and the two points that say which way the bone runs.
const MAP = { pelvis: ['Hips'], spine_01: ['LowerBack'], spine_02: ['Spine'], spine_03: ['Spine1'], neck_01: ['Neck'], head: ['Head'] };
for (const [s, S] of [['l', 'Left'], ['r', 'Right']]) Object.assign(MAP, {
  [`clavicle_${s}`]: [`${S}Shoulder`], [`upperarm_${s}`]: [`${S}Arm`, `${S}ForeArm`, `lowerarm_${s}`], [`lowerarm_${s}`]: [`${S}ForeArm`, `${S}Hand`, `hand_${s}`], [`hand_${s}`]: [`${S}Hand`, `${S}HandIndex1`, `fingersA_${s}`],
  [`thigh_${s}`]: [`${S}UpLeg`, `${S}Leg`, `calf_${s}`], [`calf_${s}`]: [`${S}Leg`, `${S}Foot`, `foot_${s}`], [`foot_${s}`]: [`${S}Foot`, `${S}ToeBase`, `ball_${s}`],
});
const USED = Object.keys(MAP);
const sole = -Math.min(...(() => { const p = rig.parts.sneakers.pos; const f = new Float32Array(Buffer.from(rig.data, 'base64').buffer.slice(0), 0); void f; const b = Buffer.from(rig.data, 'base64'); const r = []; for (let i = 1; i < p[1]; i += 3) r.push(b.readFloatLE(p[0] + i * 4)); return [r.reduce((a, x) => Math.min(a, x), 9)]; })());

/** name: file, first and last frame, and how to treat it. */
const CLIPS = {
  idle: { f: '124_11', a: 2, b: 28, face: 'all', root: 'drop', loop: 'pingpong' },
  walk: { f: '06_04', cycle: [26, 40], face: 'move', root: 'line' },
  back: { f: '06_07', cycle: [26, 40], face: 'all', root: 'line' },
  slide: { f: '102_27', cycle: [14, 26], face: 'all', root: 'line' },
  run: { f: ['102_05', '102_06', '102_07', '102_08', '102_10', '102_14'], cycle: [18, 25], fast: 3.6, face: 'move', root: 'line' },
  drive: { f: '102_30', cycle: [17, 26], face: 'move', root: 'line' },
  guard: { f: '102_24', a: 58, b: 74, face: 'all', root: 'drop', loop: 'pingpong' },
  jumper: { f: '124_05', a: 72, b: 130, face: 'release', root: 'keep' },
  jumper2: { f: '06_15', a: 54, b: 106, face: 'release', root: 'keep' },
  freethrow: { f: '124_04', a: 92, b: 160, face: 'release', root: 'keep' },
  layup: { f: '124_06', a: 72, b: 128, face: 'release', root: 'smooth' },
  jump: { f: '124_11', a: 108, b: 150, face: 'all', root: 'smooth' },
};
const cache = {}; const blob = []; const made = {}; let size = 0;
const put = (a) => { const o = size; blob.push(Buffer.from(a.buffer)); size += a.byteLength; return [o, a.length]; };
const Y = new THREE.Vector3(0, 1, 0);
for (const [name, c] of Object.entries(CLIPS)) {
  const files = [c.f].flat(); const open = (f) => (cache[f] ??= readBvh(`${dir}/${f}.bvh`)); let bvh = open(files[0]);
  const fix = {};
  for (const n of USED) {
    const [j, next, mine] = MAP[n]; if (!next) { fix[n] = new THREE.Quaternion(); continue; }
    fix[n] = new THREE.Quaternion().setFromUnitVectors(J[at(mine)].clone().sub(J[at(n)]).normalize(), bvh.joints[bvh.at[next]].off.clone().normalize()); void j;
  }
  const turnOf = (f, from = bvh) => USED.map((n) => from.frames[f].g[from.at[MAP[n][0]]].clone().multiply(fix[n]));
  let { a, b } = c;
  if (c.cycle) {
    // The stretch that joins up best with itself.
    let best = 1e9; for (const file of files) { const m = open(file); const N = m.frames.length; const T = m.frames.map((_, f) => turnOf(f, m));
    for (let s = 3; s < N - c.cycle[0] - 3; s++) for (let L = c.cycle[0]; L <= c.cycle[1] && s + L < N - 3; L++) {
      if (c.fast && m.frames[s].p[0].distanceTo(m.frames[s + L].p[0]) / L * 30 < c.fast) continue;
      let d = 0; for (const o of [-2, 0, 2]) for (let k = 0; k < USED.length; k++) d += T[s + o][k].angleTo(T[s + L + o][k]) ** 2;
      if (d < best) { best = d; a = s; b = s + L; bvh = m; }
    } }
    console.log(name, 'cycle', a, b, 'gap', best.toFixed(2));
  }
  const n = b - a + 1; const rows = []; for (let f = a; f <= b; f++) rows.push(turnOf(f));
  const hips = rows.map((_, i) => bvh.frames[a + i].p[bvh.at.Hips].clone());
  const lowAt = (f) => Math.min(...['LeftToeBase', 'RightToeBase', 'LeftToeBaseEnd', 'RightToeBaseEnd', 'LeftFoot', 'RightFoot'].map((q) => bvh.frames[f].p[bvh.at[q]].y - (/Foot$/.test(q) ? 0.05 : 0)));
  const ground = Math.min(...Array.from({ length: n }, (_, i) => lowAt(a + i)));
  // Which way he faces becomes +z.
  const release = c.face === 'release' ? rows.map((_, i) => bvh.frames[a + i].p[bvh.at.RightHand].y).reduce((m, y, i, l) => (y > l[m] ? i : m), 0) : 0;
  const faceOf = (i) => { const q = new THREE.Vector3(0, 0, 1).applyQuaternion(rows[i][0]); return new THREE.Vector2(q.x, q.z).normalize(); };
  const face = new THREE.Vector2();
  if (c.face === 'move') face.set(hips[n - 1].x - hips[0].x, hips[n - 1].z - hips[0].z); else for (let i = 0; i < n; i++) if (c.face === 'all' || Math.abs(i - release) < 6) face.add(faceOf(i));
  const un = new THREE.Quaternion().setFromAxisAngle(Y, -Math.atan2(face.x, face.y));
  for (const r of rows) for (const q of r) q.premultiply(un);
  for (const h of hips) h.applyQuaternion(un);
  if (c.cycle) for (let k = 0; k < USED.length; k++) { const gap = rows[n - 1][k].clone().invert().multiply(rows[0][k]); for (let i = 0; i < n; i++) rows[i][k].multiply(new THREE.Quaternion().slerp(gap, i / (n - 1))); }
  // Fit the hips to this skeleton: as high as it takes for the lowest shoe to be where it was.
  const root = new Float32Array(n * 3); const turns = new Int16Array(n * USED.length * 4);
  const scale = 0.93; const line = (i) => hips[0].clone().lerp(hips[n - 1], i / (n - 1));
  const soft = (i) => { const s = new THREE.Vector3(); let w = 0; for (let k = -14; k <= 14; k++) { const j = Math.min(n - 1, Math.max(0, i + k)); const u = Math.exp(-k * k / 60); s.addScaledVector(hips[j], u); w += u; } return s.divideScalar(w); };
  for (let i = 0; i < n; i++) {
    const g = {}, p = {}; USED.forEach((q, k) => { g[q] = rows[i][k]; });
    B.forEach((bone, k) => { const up = rig.parents[k]; if (up < 0) { p[bone] = new THREE.Vector3(); return; } const pr = B[up]; g[bone] ??= g[pr]; p[bone] = J[k].clone().sub(J[up]).applyQuaternion(g[pr]).add(p[pr]); });
    let low = 9; for (const s of 'lr') for (const [bone, pts] of [[`foot_${s}`, [[0, -sole - 0.0, -0.06], [0, -sole, 0.02]]], [`ball_${s}`, [[0, -sole, 0.02], [0, -sole, 0.1]]]]) for (const q of pts) { const o = V(q); const jt = J[at(bone)]; o.y = o.y - jt.y; low = Math.min(low, o.applyQuaternion(g[bone]).add(p[bone]).y); }
    const air = Math.max(0, lowAt(a + i) - ground - 0.025);
    const o = c.root === 'drop' ? new THREE.Vector3() : hips[i].clone().sub(c.root === 'line' ? line(i) : c.root === 'keep' ? hips[release] : soft(i)).multiplyScalar(scale);
    root.set([o.x, air - low, o.z], i * 3);
    USED.forEach((q, k) => { const up = rig.parents[at(q)]; const l = up < 0 ? g[q].clone() : g[B[up]].clone().invert().multiply(g[q]); if (l.w < 0) l.set(-l.x, -l.y, -l.z, -l.w); turns.set([l.x, l.y, l.z, l.w].map((x) => Math.round(x * 32767)), (i * USED.length + k) * 4); });
  }
  if (c.cycle) {
    // Every stride starts with the left foot out in front, so walking can turn into running mid-step.
    const m = n - 1; let k0 = 0, reach = -9; for (let i = 0; i < m; i++) { const d = bvh.frames[a + i].p[bvh.at.LeftFoot].clone().sub(bvh.frames[a + i].p[bvh.at.RightFoot]).applyQuaternion(un).z; if (d > reach) { reach = d; k0 = i; } }
    const rot = (arr, w) => { const o = arr.slice(); for (let i = 0; i <= m; i++) arr.set(o.subarray(((i + k0) % m) * w, ((i + k0) % m) * w + w), i * w); }; rot(root, 3); rot(turns, USED.length * 4);
  }
  const far = hips[n - 1].clone().sub(hips[0]); far.y = 0;
  made[name] = { n, root: put(root), turns: put(turns), ...(c.cycle ? { stride: +(far.length() * scale).toFixed(3) } : {}), ...(c.face === 'release' ? { release } : {}), ...(c.loop ? { swing: true } : {}) };
  console.log(name, n, made[name].stride ?? '', c.face === 'release' ? `release ${release}` : '', 'hip', root[1].toFixed(2), 'top', Math.max(...root.filter((_, i) => i % 3 === 1)).toFixed(2));
}
writeFileSync(`${out}/clips.json`, JSON.stringify({ fps: 30, bones: USED, sole: +sole.toFixed(4), clips: made, data: Buffer.concat(blob).toString('base64') }));
console.log((size / 1024).toFixed(0), 'KB');
