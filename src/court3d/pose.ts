import type { Act } from './script';

/**
 * Body mechanics for the 3D players (5.17). A pose is a handful of targets (feet, hands, hips) in the
 * figure's own space: +z is the way he faces, y up, his right hand on -x. Elbows and knees are solved from
 * those, so a hand that reaches for the ball ends up on the ball.
 */

export interface V3 { x: number; y: number; z: number }
export type Mood = 'stand' | 'arms-crossed' | 'clap' | 'bark' | 'pump' | 'despair' | 'sit' | 'sit-cheer' | 'whistle';
export interface PoseIn {
  /** Height in feet. */
  h: number;
  act: Act | null;
  phase: number;
  /** Feet per second, and how far through the stride he is (radians). */
  speed: number;
  stride: number;
  /** Speed toward the way he faces, -1 to 1, so a backpedal looks like one. */
  along: number;
  guard: boolean;
  /** Ball position in his own space, when he has it. */
  ball: V3 | null;
  mood?: Mood;
  /** Speed to his left, -1 to 1. */
  across?: number;
  /** Seconds into the act, and how long it lasts. */
  sec?: number;
  len?: number;
  /** Uses the second recorded jump shot. */
  twin?: boolean;
  time: number;
}
export interface Pose { hipY: number; lean: number; sway: number; footL: V3; footR: V3; handL: V3; handR: V3; head: number; toe: number }

const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
const mix = (a: V3, b: V3, u: number): V3 => ({ x: lerp(a.x, b.x, u), y: lerp(a.y, b.y, u), z: lerp(a.z, b.z, u) });
const sm = (a: number, b: number, x: number) => { const u = Math.min(1, Math.max(0, (x - a) / (b - a))); return u * u * (3 - 2 * u); };
const v = (x: number, y: number, z: number): V3 => ({ x, y, z });

/** How high off the floor he is, in feet, during a jump. */
export function jumpAt(act: Act | null, phase: number, h: number): number {
  const hop = (a: number, b: number, top: number) => { const u = (phase - a) / (b - a); return u <= 0 || u >= 1 ? 0 : 4 * top * u * (1 - u); };
  switch (act) {
    case 'jumper': return hop(0.14, 0.82, 1.5);
    case 'hook': return hop(0.16, 0.8, 1);
    case 'layup': return hop(0.12, 0.86, 2.1);
    case 'dunk': { const need = Math.max(1.6, 10.35 - h * 1.27); return phase < 0.5 ? need * Math.sin(Math.min(1, phase / 0.42) * Math.PI / 2) : need * (1 - sm(0.68, 0.98, phase)); }
    case 'block': return hop(0.08, 0.92, 2.2);
    case 'rebound': return hop(0.05, 0.95, 1.9);
    case 'tip': return hop(0.12, 0.8, 2.3);
    case 'cheer': return hop(0.1, 0.45, 0.8) + hop(0.5, 0.85, 0.6);
    default: return 0;
  }
}

/** Where the ball sits, in his own space, while he has it. */
export function ballInHand(act: Act | null, phase: number, h: number, dribbling: boolean, time: number, speed: number): V3 {
  const up = jumpAt(act, phase, h);
  switch (act) {
    case 'jumper': case 'freethrow': { const u = sm(0.05, 0.36, phase); return mix(v(-0.02 * h, 0.62 * h, 0.13 * h), v(-0.045 * h, 1.13 * h + up, 0.1 * h), u); }
    case 'hook': { const u = sm(0.05, 0.4, phase); return mix(v(-0.06 * h, 0.62 * h, 0.1 * h), v(-0.14 * h, 1.22 * h + up, 0.02 * h), u); }
    case 'layup': { const u = sm(0.08, 0.42, phase); return mix(v(-0.05 * h, 0.55 * h, 0.12 * h), v(-0.06 * h, 1.2 * h + up, 0.13 * h), u); }
    case 'dunk': { const u = sm(0.05, 0.42, phase); return mix(v(-0.05 * h, 0.55 * h, 0.1 * h), v(-0.05 * h, 1.27 * h + up, 0.13 * h), u); }
    case 'rebound': { const u = sm(0.4, 1, phase); return mix(v(0, 1.2 * h + up, 0.08 * h), v(0, 0.68 * h, 0.15 * h), u); }
    default: break;
  }
  if (dribbling) {
    const f = speed > 8 ? 2.1 : 1.8;
    const b = Math.abs(Math.sin(time * f * Math.PI));
    return v(-0.15 * h, 0.4 + b * (0.42 * h - 0.4), (speed > 8 ? 0.26 : 0.13) * h);
  }
  return v(-0.01 * h, 0.62 * h, 0.15 * h);
}

export function pose(p: PoseIn): Pose {
  const { h, act, phase, stride, time } = p;
  const run = Math.min(1, p.speed / 16);
  const moving = p.speed > 1.2;
  const dir = p.along < -0.3 ? -1 : 1;
  const c = Math.sin(stride);
  const s = Math.cos(stride);
  const step = (0.06 + 0.2 * run) * h * dir;
  const lift = (0.03 + 0.13 * run) * h;
  const w = 0.05 * h;
  let hipY = 0.525 * h;
  let lean = 0;
  let sway = 0;
  let head = 0;
  let toe = 0;
  let footL = v(w, 0, 0.01 * h);
  let footR = v(-w, 0, -0.01 * h);
  let handL = v(0.14 * h, 0.44 * h, 0.05 * h);
  let handR = v(-0.14 * h, 0.44 * h, 0.05 * h);
  const breathe = Math.sin(time * 1.9) * 0.004 * h;

  if (moving) {
    footL = v(w * 0.7, Math.max(0, s) * lift, c * step);
    footR = v(-w * 0.7, Math.max(0, -s) * lift, -c * step);
    hipY = (0.515 - run * 0.02) * h + Math.abs(c) * 0.012 * h;
    lean = (0.06 + run * 0.2) * dir;
    const swing = (0.08 + run * 0.12) * h;
    handL = v(0.13 * h, (0.5 + run * 0.08) * h - c * 0.05 * h, 0.06 * h - c * swing);
    handR = v(-0.13 * h, (0.5 + run * 0.08) * h + c * 0.05 * h, 0.06 * h + c * swing);
    sway = c * 0.1 * run;
  } else {
    hipY += breathe;
    handL.y += breathe; handR.y += breathe;
  }
  if (p.guard && !act) {
    hipY -= 0.055 * h;
    lean = Math.max(lean, 0.22);
    if (!moving) { footL = v(0.13 * h, 0, 0.03 * h); footR = v(-0.13 * h, 0, -0.03 * h); }
    const j = Math.sin(time * 5) * 0.012 * h;
    handL = v(0.26 * h, 0.62 * h + j, 0.13 * h);
    handR = v(-0.25 * h, 0.55 * h - j, 0.16 * h);
    head = -0.12;
  }
  if (p.ball && !act) {
    hipY -= 0.02 * h;
    lean = Math.max(lean, 0.12);
    handR = v(p.ball.x, Math.max(p.ball.y + 0.35, 0.4 * h), p.ball.z);
    if (p.ball.x > -0.05 * h) { handR = v(-0.38 + p.ball.x, p.ball.y, p.ball.z); handL = v(0.38 + p.ball.x, p.ball.y, p.ball.z); }
    else handL = v(0.17 * h, 0.55 * h, 0.12 * h);
  }

  const up = jumpAt(act, phase, h);
  const air = up > 0.02;
  const tuck = air ? Math.min(1, up / 1.2) : 0;
  const b = act ? ballInHand(act, phase, h, false, time, p.speed) : null;
  if (act === 'jumper' || act === 'freethrow') {
    const dip = act === 'jumper' ? sm(0, 0.12, phase) * (1 - sm(0.12, 0.24, phase)) : sm(0, 0.18, phase) * (1 - sm(0.18, 0.4, phase));
    hipY = 0.525 * h - dip * 0.07 * h + up;
    footL = v(w, up, 0.02 * h - tuck * 0.04 * h); footR = v(-w, up, 0.05 * h - tuck * 0.04 * h);
    toe = act === 'freethrow' ? sm(0.2, 0.4, phase) * 0.5 : tuck * 0.7;
    const after = sm(0.42, 0.55, phase);
    const down = sm(0.78, 1, phase);
    handR = mix(v(b!.x - 0.12, b!.y - 0.25, b!.z - 0.2), v(-0.05 * h, 1.12 * h + up, 0.2 * h), after);
    handL = mix(v(b!.x + 0.4, b!.y - 0.05, b!.z), v(0.09 * h, 1.0 * h + up, 0.13 * h), after);
    handR = mix(handR, v(-0.13 * h, 0.6 * h, 0.12 * h), down); handL = mix(handL, v(0.13 * h, 0.6 * h, 0.12 * h), down);
    lean = 0.04 - tuck * 0.06; head = -0.18; sway = 0;
  } else if (act === 'layup' || act === 'dunk' || act === 'hook') {
    hipY = 0.525 * h + up;
    footL = v(w * 0.7, up, -0.06 * h * tuck); footR = v(-w * 0.8, up + 0.2 * h * tuck, 0.12 * h * tuck);
    toe = tuck * 0.7;
    const down = sm(0.72, 1, phase);
    const reach = act === 'hook' ? v(b!.x, b!.y - 0.3, b!.z) : v(b!.x, b!.y - 0.25, b!.z - 0.15);
    handR = mix(reach, v(-0.13 * h, 0.55 * h, 0.12 * h), down);
    const two = act === 'dunk' && h > 6.4;
    handL = two ? mix(v(b!.x + 0.55, b!.y - 0.25, b!.z - 0.15), v(0.14 * h, 0.55 * h, 0.1 * h), down) : v(0.18 * h, 0.72 * h + up, 0.1 * h);
    lean = act === 'dunk' ? 0.14 - sm(0.5, 0.7, phase) * 0.3 : 0.05; head = -0.3;
  } else if (act === 'block' || act === 'rebound' || act === 'tip') {
    hipY = 0.525 * h + up;
    footL = v(w * 1.4, up, -0.05 * h * tuck); footR = v(-w * 1.4, up, -0.02 * h * tuck);
    toe = tuck * 0.7;
    const k = sm(0, 0.25, phase) * (1 - sm(0.8, 1, phase));
    const top = 1.24 * h + up;
    if (act === 'rebound') { handR = v(b!.x - 0.4, b!.y, b!.z); handL = v(b!.x + 0.4, b!.y, b!.z); }
    else { handR = mix(v(-0.14 * h, 0.6 * h, 0.1 * h), v(-0.08 * h, top, 0.14 * h), k); handL = mix(v(0.14 * h, 0.6 * h, 0.1 * h), act === 'block' ? v(0.12 * h, 1.08 * h + up, 0.12 * h) : v(0.2 * h, 0.8 * h + up, 0.02 * h), k); }
    head = -0.3 * k; lean = 0.03;
  } else if (act === 'pass') {
    const k = sm(0.1, 0.5, phase) * (1 - sm(0.7, 1, phase));
    handR = v(-0.05 * h, 0.7 * h, (0.14 + 0.2 * k) * h); handL = v(0.05 * h, 0.7 * h, (0.14 + 0.2 * k) * h);
    lean = Math.max(lean, 0.1);
  } else if (act === 'cheer') {
    hipY = 0.525 * h + up; footL.y += up; footR.y += up;
    const k = 0.5 + 0.5 * Math.sin(time * 9);
    handR = v(-0.13 * h, (0.98 + 0.12 * k) * h + up, 0.08 * h); handL = v(0.16 * h, 0.7 * h + up, 0.12 * h);
    head = -0.15;
  } else if (act === 'hands-up') {
    const k = sm(0, 0.15, phase) * (1 - sm(0.75, 1, phase));
    handR = mix(handR, v(-0.17 * h, 1.08 * h, 0.02 * h), k); handL = mix(handL, v(0.17 * h, 1.08 * h, 0.02 * h), k);
  } else if (act === 'down') {
    const k = sm(0, 0.12, phase);
    hipY = lerp(hipY, 0.16 * h, k); lean = 0.55 * k;
    footL = v(0.09 * h, 0, 0.34 * h * k); footR = v(-0.09 * h, 0, 0.12 * h * k);
    handR = v(-0.07 * h, 0.12 * h + 0.35 * h * (1 - k), 0.26 * h); handL = v(0.07 * h, 0.12 * h + 0.35 * h * (1 - k), 0.3 * h); head = 0.3;
  } else if (act === 'huddle') {
    lean = 0.5; hipY = 0.5 * h; handR = v(-0.09 * h, 0.33 * h, 0.16 * h); handL = v(0.09 * h, 0.33 * h, 0.16 * h); head = 0.05;
  }

  switch (p.mood) {
    case 'arms-crossed': handR = v(0.07 * h, 0.67 * h + breathe, 0.12 * h); handL = v(-0.07 * h, 0.64 * h + breathe, 0.14 * h); break;
    case 'clap': { const k = Math.abs(Math.sin(time * 8)); handR = v(-(0.01 + 0.07 * k) * h, 0.72 * h, 0.19 * h); handL = v((0.01 + 0.07 * k) * h, 0.72 * h, 0.19 * h); break; }
    case 'bark': { const k = 0.5 + 0.5 * Math.sin(time * 7); lean = 0.16; handR = v(-0.12 * h, (0.82 + 0.06 * k) * h, 0.32 * h); handL = v(0.2 * h, (0.6 + 0.08 * k) * h, 0.12 * h); head = 0.05; break; }
    case 'pump': { const k = Math.abs(Math.sin(time * 6)); handR = v(-0.15 * h, (0.75 + 0.2 * k) * h, 0.12 * h); lean = 0.05; head = -0.1; break; }
    case 'despair': handR = v(-0.07 * h, 0.96 * h, 0.03 * h); handL = v(0.07 * h, 0.96 * h, 0.03 * h); lean = -0.06; head = 0.2; break;
    case 'whistle': handR = v(-0.13 * h, 1.12 * h, 0.03 * h); handL = v(0.02 * h, 0.83 * h, 0.09 * h); break;
    case 'sit': case 'sit-cheer': {
      hipY = 0.28 * h; footL = v(0.08 * h, 0, 0.27 * h); footR = v(-0.08 * h, 0, 0.25 * h); lean = 0.16;
      handL = v(0.08 * h, 0.4 * h, 0.17 * h); handR = v(-0.08 * h, 0.4 * h, 0.17 * h);
      if (p.mood === 'sit-cheer') { hipY = 0.52 * h; footL.z = 0.06 * h; footR.z = 0.03 * h; lean = 0; const k = 0.5 + 0.5 * Math.sin(time * 8); handR = v(-0.13 * h, (0.95 + 0.14 * k) * h, 0.06 * h); handL = v(0.13 * h, (0.95 + 0.14 * (1 - k)) * h, 0.06 * h); }
      break;
    }
    default: break;
  }
  return { hipY, lean, sway, footL, footR, handL, handR, head, toe };
}

/** Two-bone reach: where the elbow or knee goes so the far end lands on the target. */
export function reach(a: V3, b: V3, l1: number, l2: number, pole: V3): { mid: V3; end: V3 } {
  let dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  let d = Math.hypot(dx, dy, dz) || 1e-4;
  const max = (l1 + l2) * 0.999;
  const min = Math.abs(l1 - l2) + 0.02;
  const k = Math.min(max, Math.max(min, d));
  dx /= d; dy /= d; dz /= d; d = k;
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d);
  const out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  // Bend toward the pole, square to the limb.
  const dot = pole.x * dx + pole.y * dy + pole.z * dz;
  let px = pole.x - dot * dx, py = pole.y - dot * dy, pz = pole.z - dot * dz;
  const pl = Math.hypot(px, py, pz) || 1;
  px /= pl; py /= pl; pz /= pl;
  return { mid: { x: a.x + dx * along + px * out, y: a.y + dy * along + py * out, z: a.z + dz * along + pz * out }, end: { x: a.x + dx * d, y: a.y + dy * d, z: a.z + dz * d } };
}
