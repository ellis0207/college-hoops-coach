import { readFileSync } from 'node:fs';
import * as THREE from 'three';

/** Reads a recording: every joint's turn and place, in meters, at a steady rate. */
export function readBvh(file, fps = 30) {
  const tok = readFileSync(file, 'utf8').split(/\s+/).filter(Boolean);
  let i = 0; const joints = []; let n = 0;
  const node = (parent) => {
    const kind = tok[i++]; const name = kind === 'End' ? `${joints[parent].name}End` : tok[i]; i++;
    const j = { name, parent, off: null, ch: [], end: kind === 'End' }; const at = joints.push(j) - 1; i++; // {
    while (tok[i] !== '}') {
      if (tok[i] === 'OFFSET') { j.off = new THREE.Vector3(+tok[i + 1], +tok[i + 2], +tok[i + 3]).multiplyScalar(0.05644); i += 4; }
      else if (tok[i] === 'CHANNELS') { const c = +tok[i + 1]; j.ch = tok.slice(i + 2, i + 2 + c).map((t) => [t, n++]); i += 2 + c; }
      else node(at);
    }
    i++;
  };
  i = 1; node(-1);
  i += 2; const frames = +tok[i++]; i += 2; const step = +tok[i++];
  const raw = Float64Array.from(tok.slice(i, i + frames * n), Number);
  const X = new THREE.Vector3(1, 0, 0), Y = new THREE.Vector3(0, 1, 0), Z = new THREE.Vector3(0, 0, 1);
  const total = Math.floor((frames - 1) * step * fps);
  const out = [];
  for (let f = 0; f < total; f++) {
    // The first frame is the reference stance, not motion.
    const src = Math.min(frames - 1, 1 + Math.round(f / fps / step)); const o = src * n;
    const g = [], p = [];
    joints.forEach((j, k) => {
      const q = new THREE.Quaternion(); const t = j.off.clone();
      for (const [name, c] of j.ch) { const v = raw[o + c]; if (name.endsWith('position')) t[name[0].toLowerCase()] += v * 0.05644; else q.multiply(new THREE.Quaternion().setFromAxisAngle(name[0] === 'X' ? X : name[0] === 'Y' ? Y : Z, (v * Math.PI) / 180)); }
      if (j.parent < 0) { g[k] = q; p[k] = t; } else { g[k] = g[j.parent].clone().multiply(q); p[k] = t.applyQuaternion(g[j.parent]).add(p[j.parent]); }
    });
    out.push({ g, p });
  }
  const at = Object.fromEntries(joints.map((j, k) => [j.name, k]));
  return { joints, at, frames: out, fps };
}
