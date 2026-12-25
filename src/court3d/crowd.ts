import * as THREE from 'three';
import { Rng, hashString } from '../core/rng';
import { HAIR_COLORS, SKIN_TONES } from '../gen/face';
import { BENCH_Y, SEAT_Y, type Seat, type Site } from './arena';
import type { Cast } from './body';
import { FanBrain, moveSheet, type FanKit } from './fans';
import type { Room } from './mood';
import { inkOn } from './paint';

/**
 * Fills the seats (5.20). Every fan is one instance of a body from fans.ts with his own size, skin, hair and clothes.
 * Rows near the floor get the detailed bodies and the upper deck gets simple ones.
 */

const M = 3.2808;
/** How often each body turns up: tee, crew, button, slim, ponytail, long. */
const STUDENTS = [3, 1, 0.01, 3, 3, 2], ADULTS = [2, 2.4, 2, 1.6, 1.8, 2.4];
const VERT = `
  uniform sampler2D uMoves; uniform float uRows; uniform vec3 uMouth, uEye;
  attribute vec4 aInfo, aPlay, aFan; attribute vec3 aShirt, aSkin, aHair, aLegs;
  varying vec3 vWear, vRest; varying vec2 vUvF; varying vec4 vKind;
  mat4 boneAt(float b, float row) {
    float y = row / uRows; float x = b * 3.0; const float W = 1.0 / 84.0;
    vec4 r0 = texture2D(uMoves, vec2((x + 0.5) * W, y)), r1 = texture2D(uMoves, vec2((x + 1.5) * W, y)), r2 = texture2D(uMoves, vec2((x + 2.5) * W, y));
    return mat4(r0.x, r1.x, r2.x, 0.0, r0.y, r1.y, r2.y, 0.0, r0.z, r1.z, r2.z, 0.0, r0.w, r1.w, r2.w, 1.0);
  }
  mat4 fanPose() {
    mat4 a = boneAt(aInfo.x, aPlay.y) * aInfo.z; if (aInfo.z < 0.99) a += boneAt(aInfo.y, aPlay.y) * (1.0 - aInfo.z);
    if (aPlay.z < 0.99) { mat4 b = boneAt(aInfo.x, aPlay.x) * aInfo.z; if (aInfo.z < 0.99) b += boneAt(aInfo.y, aPlay.x) * (1.0 - aInfo.z); a = b * (1.0 - aPlay.z) + a * aPlay.z; }
    return a;
  }`;
const FRAG = `
  uniform sampler2D uPic, uPrint; uniform vec3 uMouth, uEye, uInkHome, uInkAway;
  varying vec3 vWear, vRest; varying vec2 vUvF; varying vec4 vKind;`;

/** The word on the front of a fan's shirt: home on the left, visitors on the right. */
function print(words: [string, string]): THREE.CanvasTexture {
  const c = document.createElement('canvas'); c.width = 512; c.height = 128; const g = c.getContext('2d')!;
  g.fillStyle = '#000'; g.fillRect(0, 0, 512, 128); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = "800 74px 'Barlow Condensed', sans-serif";
  words.forEach((w, i) => { g.fillText(w, 128 + i * 256, 66, 236); });
  return new THREE.CanvasTexture(c);
}

/** The average skin in each of the four skin pictures, so a fan can be tinted to any tone. */
function skinBase(pic: THREE.Texture): THREE.Color[] {
  const c = document.createElement('canvas'); c.width = 4; c.height = 1; const g = c.getContext('2d', { willReadFrequently: true })!; const im = pic.image as HTMLImageElement; const q = im.width / 4;
  return [0, 1, 2, 3].map((i) => { g.drawImage(im, (i + 0.25) * q, im.height - q * 0.5, 8, 8, i, 0, 1, 1); const d = g.getImageData(i, 0, 1, 1).data; return new THREE.Color().setRGB(d[0] / 255, d[1] / 255, d[2] / 255, THREE.SRGBColorSpace); });
}

export class Crowd {
  readonly count: number;
  private brain: FanBrain;
  private groups: { at: Uint32Array; play: THREE.InstancedBufferAttribute }[] = [];

  constructor(s: Site, seats: Seat[], cast: Cast, kit: FanKit) {
    const { fill, colors, kits, seed, quality, neutral, capacity } = s.setup;
    const rng = new Rng(`crowd:${seed}`);
    // Fill from the floor up, students first, the way real buildings do.
    const full = seats.filter((q, i) => { const base = q.zone === 'student' ? fill + 0.28 : fill * 1.12 - (q.y / 60) * (1 - fill); return (hashString(`${seed}:${i}`) % 1000) / 1000 < base; });
    this.count = full.length;
    const prints = print([kits.home.word, kits.away.word]); s.bin.push(prints);
    const bases = skinBase(kit.pic);
    const ink = { home: new THREE.Color(inkOn(colors.home[0], colors.home[1])), away: new THREE.Color(inkOn(colors.away[0], colors.away[1])) };
    const seatY = (capacity < 3500 ? BENCH_Y : SEAT_Y) / M;
    const plain = ['#C9CCD2', '#23262E', '#59606C', '#7E3029', '#2F4A6E', '#40573F', '#A8977A', '#15171C', '#7B808A', '#4A3A30', '#D8D2C4', '#6B4A66'];
    const trousers = ['#24344F', '#35496B', '#1B1D22', '#5A5140', '#7A705E', '#2B3546', '#1E2A40'];
    const hues = HAIR_COLORS.slice(0, 6);
    const c = new THREE.Color(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    const names = kit.bodies.map((b) => b.name);
    const people = full.map((p) => {
      const away = p.zone === 'away' || (neutral && p.x > 0);
      const student = p.zone === 'student';
      const mine = away ? colors.away : colors.home;
      const body = names.indexOf(rng.weighted(names, student ? STUDENTS : ADULTS));
      const b = kit.bodies[body];
      const team = student ? rng.chance(0.93) : rng.chance(b.name === 'button' ? 0.25 : 0.62);
      const second = team && !student && rng.chance(0.2);
      const shirt = team ? mine[second ? 1 : 0] : rng.pick(plain);
      const tone = rng.int(0, SKIN_TONES.length - 1), dark = tone >= 4;
      const base = bases[(b.man ? 0 : 2) + (dark ? 1 : 0)];
      const old = !student && rng.chance(b.name === 'button' ? 0.7 : b.man ? 0.22 : 0.08);
      const size = rng.range(0.95, 1.05) * M;
      const m = new THREE.Matrix4().compose(new THREE.Vector3(p.x + rng.range(-0.1, 0.1), p.y, p.z), q.setFromAxisAngle(up, p.yaw + rng.range(-0.16, 0.16)), new THREE.Vector3(size * rng.range(0.96, 1.08), size, size));
      c.set(SKIN_TONES[tone]); const skin = [c.r / base.r, c.g / base.g, c.b / base.b].map((v) => Math.min(1.6, v * (dark ? 1.25 : 0.74)));
      const near = Math.abs(p.x) < 66 && p.z < 45 && p.y < 5.5, mid = p.y < 17;
      const level = quality === 'low' ? (near ? 1 : 2) : near && quality === 'high' ? 0 : near || mid ? 1 : 2;
      const wall = p.z < -34 ? 0 : p.z > 32 ? 1 : p.x < 0 ? 2 : 3;
      return {
        body, level, wall, m, zone: away ? ('away' as const) : p.zone, own: rng.next(),
        fan: [team && !second ? (away ? 2 : 1) : 0, dark ? 1 : 0, b.cap && team ? 1 : 0, 0],
        shirt: c.set(shirt).multiplyScalar(1.18).toArray(), skin, hair: c.set(old ? rng.pick(['#9A9A9A', '#C4C4C4', '#6E6A66']) : dark ? '#17120F' : rng.pick(hues)).multiplyScalar(1.7).toArray(), legs: c.set(rng.pick(trousers)).multiplyScalar(1.5).toArray(),
      };
    });
    this.brain = new FanBrain(people.map((p) => p.zone), Float32Array.from(people, (p) => p.own), Uint8Array.from(people, (p) => (p.level === 2 ? 1 : 0)));

    kit.bodies.forEach((body, bi) => {
      const mine = people.map((p, i) => [p, i] as const).filter(([p]) => p.body === bi);
      if (!mine.length) return;
      const sheet = moveSheet(cast, body, seatY); s.bin.push(sheet);
      const mat = new THREE.MeshLambertMaterial({ color: '#FFFFFF', side: THREE.DoubleSide });
      const uniforms = { uMoves: { value: sheet }, uRows: { value: sheet.image.height }, uMouth: { value: body.mouth }, uEye: { value: body.eye }, uPic: { value: kit.pic }, uPrint: { value: prints }, uInkHome: { value: ink.home }, uInkAway: { value: ink.away } };
      mat.onBeforeCompile = (sh) => {
        Object.assign(sh.uniforms, uniforms);
        sh.vertexShader = `${VERT}\n${sh.vertexShader}`
          .replace('#include <beginnormal_vertex>', 'mat4 fp = fanPose(); vec3 objectNormal = normalize(mat3(fp) * normal);')
          .replace('#include <begin_vertex>', `
            vec3 transformed = (fp * vec4(position, 1.0)).xyz;
            float part = aInfo.w; vRest = position; vUvF = uv; vKind = vec4(part, aFan.x, aPlay.w, aFan.z);
            if (part > 0.5 && part < 1.5) vUvF.x += aFan.y * 0.25;
            vWear = part < 0.5 ? aShirt : part < 1.5 ? aSkin : part < 2.5 ? aHair : part < 3.5 ? aLegs : part < 4.5 ? vec3(0.32) : part < 5.5 ? vec3(0.05) : aFan.z > 0.5 ? aShirt * 0.8 : aLegs;
            // The body shades itself: laps and feet get less of the light from above.
            vWear *= mix(0.4, 1.0, smoothstep(0.1, 0.85, transformed.y));`);
        sh.fragmentShader = `${FRAG}\n${sh.fragmentShader}`.replace('#include <color_fragment>', `
          float part = vKind.x;
          vec3 wear = vWear;
          if (part < 3.5) {
            vec3 pic = texture2D(uPic, vUvF).rgb;
            if (part > 1.5 && part < 2.5 && texture2D(uPic, vUvF + vec2(0.0, 0.25)).r < 0.4) discard;
            wear *= pic;
          }
          if (part < 0.5 && vKind.y > 0.5 && vRest.z > 0.0) {
            vec2 at = vec2(vRest.x / 0.30 + 0.5, (vRest.y - (uMouth.y - 0.365)) / 0.105);
            if (at.x > 0.0 && at.x < 1.0 && at.y > 0.0 && at.y < 1.0) wear = mix(wear, (vKind.y > 1.5 ? uInkAway : uInkHome) * 0.75, textureLod(uPrint, vec2((at.x + (vKind.y > 1.5 ? 1.0 : 0.0)) * 0.5, at.y), 0.0).r);
          }
          if (part > 0.5 && part < 1.5 && vRest.z > uMouth.z - 0.05) {
            // Eyebrows, and a mouth that opens to yell.
            vec2 e = vec2(abs(vRest.x) - uEye.x, vRest.y - uEye.y - 0.021 + abs(abs(vRest.x) - uEye.x) * 0.14);
            wear *= 1.0 - 0.6 * smoothstep(1.0, 0.6, length(e / vec2(0.021, 0.0045)));
            vec2 q = vec2(vRest.x, vRest.y - uMouth.y + 0.008 * vKind.z) / vec2(0.021, 0.003 + 0.017 * vKind.z);
            wear = mix(wear, vec3(0.05, 0.012, 0.012), smoothstep(1.1, 0.85, length(q)) * smoothstep(0.1, 0.35, vKind.z));
          }
          diffuseColor.rgb *= wear;`);
      };
      s.bin.push(mat);
      for (const level of [0, 1, 2]) for (const wall of [0, 1, 2, 3]) {
        const some = mine.filter(([p]) => p.level === level && p.wall === wall);
        if (!some.length) continue;
        const from = body.levels[level]; const g = new THREE.InstancedBufferGeometry(); g.index = from.index; for (const k of Object.keys(from.attributes)) g.setAttribute(k, from.attributes[k]);
        for (const [name, key, n] of [['aFan', 'fan', 4], ['aShirt', 'shirt', 3], ['aSkin', 'skin', 3], ['aHair', 'hair', 3], ['aLegs', 'legs', 3]] as const) g.setAttribute(name, new THREE.InstancedBufferAttribute(new Float32Array(some.flatMap(([p]) => p[key])), n));
        const play = new THREE.InstancedBufferAttribute(new Float32Array(some.length * 4), 4); play.setUsage(THREE.DynamicDrawUsage); g.setAttribute('aPlay', play);
        const o = new THREE.InstancedMesh(g, mat, some.length);
        const box = new THREE.Box3(); const v = new THREE.Vector3();
        some.forEach(([p], i) => { o.setMatrixAt(i, p.m); box.expandByPoint(v.setFromMatrixPosition(p.m)); });
        o.boundingSphere = box.expandByScalar(7).getBoundingSphere(new THREE.Sphere());
        s.scene.add(o); s.bin.push(g);
        this.groups.push({ at: Uint32Array.from(some, ([, i]) => i), play });
      }
    });
  }

  /** Move everyone. t is script time, wall is real time. */
  step(room: Room, t: number, dt: number, wall: number): void {
    this.brain.step(room, t, dt, wall);
    const from = this.brain.play;
    for (const g of this.groups) { const to = g.play.array as Float32Array; for (let i = 0; i < g.at.length; i++) { const a = g.at[i] * 4; to[i * 4] = from[a]; to[i * 4 + 1] = from[a + 1]; to[i * 4 + 2] = from[a + 2]; to[i * 4 + 3] = from[a + 3]; } g.play.needsUpdate = true; }
  }
}
