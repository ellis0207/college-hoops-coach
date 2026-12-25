import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import clipFile from '../court3d/people/clips.json';
import people from '../court3d/people/people.json';
import type { Cast, ClipData } from '../court3d/body';
import type { PoseIn } from '../court3d/pose';
import { Rig, shotBall } from '../court3d/rig';
import { RELEASE } from '../court3d/script';

const raw = Uint8Array.from(atob(clipFile.data), (c) => c.charCodeAt(0)).buffer;
const clips = Object.fromEntries(Object.entries(clipFile.clips as unknown as Record<string, { n: number; root: [number, number]; turns: [number, number] }>).map(([k, c]) => [k, { ...c, root: new Float32Array(raw, ...c.root), turns: new Int16Array(raw, ...c.turns) } as ClipData]));
const cast = { bones: people.bones, parents: people.parents, joints: people.joints, clips, clipBones: clipFile.bones.map((b) => people.bones.indexOf(b)), sole: clipFile.sole } as unknown as Cast;
const joints = people.joints.map((j) => new THREE.Vector3(j[0], j[1] + clipFile.sole, j[2]));
const K = 6.5 / 1.97;
const still: PoseIn = { h: 6.5, act: null, phase: 0, speed: 0, stride: 0, along: 1, guard: false, ball: null, time: 1 };

describe('3D people', () => {
  it('has a bone for every recorded joint and frames for every clip', () => {
    expect(cast.clipBones.every((i) => i >= 0)).toBe(true);
    for (const c of Object.values(clips)) { expect(c.root.length).toBe(c.n * 3); expect(c.turns.length).toBe(c.n * cast.clipBones.length * 4); expect(Math.min(...c.root.filter((_, i) => i % 3 === 1))).toBeGreaterThan(0.6); }
  });
  it('lets go of a shot above his head and a dunk above the rim', () => {
    for (const act of ['jumper', 'freethrow', 'layup'] as const) expect(shotBall(cast, act, RELEASE[act], 6.5, K, false).y).toBeGreaterThan(6.5);
    for (const h of [6, 6.5, 7]) expect(shotBall(cast, 'dunk', RELEASE.dunk, h, h / 1.97, false).y).toBeGreaterThan(10.3);
  });
  it('never breaks a body, whatever he is doing', () => {
    const acts = ['jumper', 'layup', 'dunk', 'hook', 'block', 'rebound', 'pass', 'freethrow', 'cheer', 'hands-up', 'down', 'tip', 'huddle', null] as const;
    const moods = ['stand', 'arms-crossed', 'clap', 'bark', 'pump', 'despair', 'sit', 'sit-cheer', 'whistle', undefined] as const;
    const rig = new Rig(cast, joints);
    const check = (p: PoseIn) => { rig.update(p, 1 / 60, K, 0.5); for (const q of rig.turns) expect(Math.abs(q.length() - 1)).toBeLessThan(1e-3); expect(rig.root.y).toBeGreaterThan(0.1); expect(rig.root.y).toBeLessThan(3); };
    for (const act of acts) for (let i = 0; i <= 20; i++) for (const ball of [null, { x: -0.6, y: 3, z: 1 }]) check({ ...still, act, phase: i / 20, sec: i / 15, len: 20 / 15, ball });
    for (const mood of moods) for (const speed of [0, 3, 12, 60]) for (const guard of [false, true]) for (const [along, across] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) check({ ...still, mood, speed, guard, along, across });
  });
});
