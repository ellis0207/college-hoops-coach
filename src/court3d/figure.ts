import * as THREE from 'three';
import type { FaceParams } from '../core/types';
import { hashString } from '../core/rng';
import { buildPerson, type Cast, type Outfit } from './body';
import type { PoseIn } from './pose';
import { Rig } from './rig';

/** One person in the arena: a body from body.ts moved by a rig from rig.ts, sized in feet. */
export class Figure {
  readonly group = new THREE.Group();
  readonly h: number;
  /** Feet per meter of his model. */
  readonly k: number;
  /** Which of the two recorded jump shots is his. */
  readonly twin: boolean;
  yaw = 0;
  private rig: Rig;
  private bones: THREE.Bone[];
  private own: { dispose: () => void }[];

  constructor(cast: Cast, o: { h: number; bulk: number; face: FaceParams; outfit: Outfit; id: string; shadow: boolean }) {
    this.h = o.h;
    this.twin = twinOf(o.id);
    const b = buildPerson(cast, o);
    this.k = o.h / b.tall;
    this.bones = b.bones; this.own = b.own;
    this.group.add(b.bones[0], ...b.meshes);
    this.group.scale.setScalar(this.k);
    // Big men do not have bigger heads to match.
    b.bones[cast.bones.indexOf('head')].scale.setScalar(Math.min(1.05, Math.max(0.92, 1 - (o.h - 6.2) * 0.07)));
    this.rig = new Rig(cast, b.joints);
  }

  /** look: which way the ball is from where he faces, in radians. */
  set(p: PoseIn, dt: number, look = 0): void {
    this.rig.update({ ...p, twin: this.twin }, dt, this.k, look);
    this.bones.forEach((b, i) => b.quaternion.copy(this.rig.turns[i]));
    this.bones[0].position.copy(this.rig.root);
  }

  dispose(): void { for (const x of this.own) x.dispose(); }
}
export const twinOf = (id: string) => hashString(`shot:${id}`) % 3 === 0;
