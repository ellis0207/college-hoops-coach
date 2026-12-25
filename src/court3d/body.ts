import * as THREE from 'three';
import type { FaceParams } from '../core/types';
import { hashString } from '../core/rng';
import peopleUrl from './people/people.json?url';
import clipsUrl from './people/clips.json?url';
import skinDark from './people/skin-dark.jpg';
import skinLight from './people/skin-light.jpg';
import suitPic from './people/suit.jpg';
import casualPic from './people/casual.jpg';
import dressPic from './people/dress.jpg';
import eyesPic from './people/eyes.jpg';
import browsPic from './people/brows.png';
import hairShortPic from './people/hairShort.png';
import hairSweptPic from './people/hairSwept.png';
import hairAfroPic from './people/hairAfro.png';
import { hairOf, inkOn, lum, skinOf } from './paint';

/**
 * The people on the floor. One set of meshes (see scripts/people) is shaped into each person from his height,
 * weight, age and the same face settings the menus use, then dressed. Nothing here moves; motion.ts does that.
 *
 * Meshes are in meters with the soles at zero, facing +z, his left hand on +x.
 */

export interface Outfit {
  kind: 'player' | 'coach' | 'staff' | 'ref';
  /** The painted jersey: front on the left half, back on the right. Everyone else wears a plain color. */
  top: THREE.Texture | string;
  legs: string;
  trim: string;
  shoes: string;
  suit?: boolean;
}
type Slice = [number, number];
interface PartFile { n: number; pos: Slice; index: Slice; uv: Slice; bone: Slice; weight: Slice; weld: Slice; zone?: Slice; moves: Record<string, { scale: number; at: Slice; by: Slice }> }
interface Part { n: number; pos: Float32Array; index: Uint16Array; uv: Float32Array; bone: Uint8Array; weight: Uint8Array; weld: Uint16Array; zone?: Uint8Array; moves: Record<string, { scale: number; at: Uint16Array; by: Int16Array }> }
export interface ClipData { n: number; root: Float32Array; turns: Int16Array; stride?: number; release?: number; swing?: boolean }
export interface Cast {
  bones: string[]; parents: number[]; joints: number[][]; jointMoves: Record<string, number[][]>;
  parts: Record<string, Part>; pics: Record<string, THREE.Texture>; tone: Record<'dark' | 'light', THREE.Color>;
  clips: Record<string, ClipData>; clipBones: number[]; sole: number;
}

const bytes = (b64: string) => { const s = atob(b64); const a = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) a[i] = s.charCodeAt(i); return a.buffer; };
let loading: Promise<Cast> | null = null;
/** Fetch the bodies, clothes and motion once; every game after that shares them. */
export function loadCast(): Promise<Cast> {
  loading ??= fetchCast().catch((e) => { loading = null; throw e; });
  return loading;
}
async function fetchCast(): Promise<Cast> {
  const get = async (u: string) => { const r = await fetch(u); if (!r.ok) throw new Error(`Could not load the players (${r.status})`); return r.json(); };
  const pic = async (u: string, color = true) => { const t = await new THREE.TextureLoader().loadAsync(u); if (color) t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; };
  const names = { dark: skinDark, light: skinLight, suit: suitPic, casual: casualPic, dress: dressPic, eyes: eyesPic, brows: browsPic, hairShort: hairShortPic, hairSwept: hairSweptPic, hairAfro: hairAfroPic };
  const [people, motion, ...pics] = await Promise.all([get(peopleUrl), get(clipsUrl), ...Object.values(names).map((u) => pic(u))]);
  // Jerseys are painted once, so the lettering has to be here first.
  await document.fonts.load("800 74px 'Barlow Condensed'").catch(() => {});
  const buf = bytes(people.data);
  const parts: Cast['parts'] = {};
  for (const [name, p] of Object.entries(people.parts as Record<string, PartFile>)) {
    const moves: Part['moves'] = {};
    for (const [k, m] of Object.entries(p.moves)) moves[k] = { scale: m.scale, at: new Uint16Array(buf, ...m.at), by: new Int16Array(buf, ...m.by) };
    parts[name] = { n: p.n, pos: new Float32Array(buf, ...p.pos), index: new Uint16Array(buf, ...p.index), uv: new Float32Array(buf, ...p.uv), bone: new Uint8Array(buf, ...p.bone), weight: new Uint8Array(buf, ...p.weight), weld: new Uint16Array(buf, ...p.weld), zone: p.zone && new Uint8Array(buf, ...p.zone), moves };
  }
  const mb = bytes(motion.data);
  const clips: Cast['clips'] = {};
  for (const [k, c] of Object.entries(motion.clips as Record<string, { n: number; root: Slice; turns: Slice; stride?: number; release?: number; swing?: boolean }>)) clips[k] = { ...c, root: new Float32Array(mb, ...c.root), turns: new Int16Array(mb, ...c.turns) };
  const map = Object.fromEntries(Object.keys(names).map((k, i) => [k, pics[i] as THREE.Texture]));
  // The corner of each skin picture is filled with its average tone.
  const tone = (t: THREE.Texture) => { const c = document.createElement('canvas'); c.width = c.height = 1; const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(t.image as HTMLImageElement, 40, 40, 8, 8, 0, 0, 1, 1); const d = g.getImageData(0, 0, 1, 1).data; return new THREE.Color().setRGB(d[0] / 255, d[1] / 255, d[2] / 255, THREE.SRGBColorSpace); };
  return { bones: people.bones, parents: people.parents, joints: people.joints, jointMoves: people.jointMoves, parts, pics: map, tone: { dark: tone(map.dark), light: tone(map.light) }, clips, clipBones: (motion.bones as string[]).map((b) => people.bones.indexOf(b)), sole: motion.sole };
}

/** How much of each variation makes this person. */
function dials(f: FaceParams, bulk: number, id: string): Record<string, number> {
  const d: Record<string, number> = {};
  const two = (v: number, less: string, more: string, k = 1) => { const u = (v - 0.5) * 2 * k; if (u > 0) d[more] = u; else if (u < 0) d[less] = -u; };
  const h = (n: string) => ((hashString(`${n}:${id}`) % 1000) / 1000 - 0.5) * 0.5;
  two(Math.min(1, Math.max(0, f.skin / 6.4 + h('look') * 0.5)), 'caucasian', 'african');
  two(bulk, 'lean', 'heavy', 0.95);
  two(f.shape, 'faceLong', 'faceWide', 1.1); two(f.jaw, 'jawSmall', 'jawWide', 1.1); two(f.nose, 'noseSmall', 'noseBig'); two(f.mouth, 'mouthSmall', 'mouthBig'); two(f.eyes, 'eyesSmall', 'eyesBig', 0.8);
  d.earsBig = Math.max(0, f.ears - 0.45);
  if (f.age > 30) { d.old = Math.min(1, (f.age - 28) / 34); d.soft = Math.max(0, f.build - 0.2) * 0.8; }
  return d;
}

const nv = (x: number, y: number, z: number, a: Float32Array, i: number) => { const l = Math.hypot(x, y, z) || 1; a[i] = x / l; a[i + 1] = y / l; a[i + 2] = z / l; };
/** One mesh, shaped. keep picks the triangles worth drawing, by where their corners sit on the plain body. */
function shaped(cast: Cast, name: string, d: Record<string, number>, keep?: (x: number, y: number, z: number, i: number) => boolean): THREE.BufferGeometry {
  const p = cast.parts[name];
  const pos = p.pos.slice();
  for (const [k, w] of Object.entries(d)) { const m = p.moves[k]; if (!m) continue; const s = m.scale * w; for (let i = 0; i < m.at.length; i++) { const o = m.at[i] * 3; pos[o] += m.by[i * 3] * s; pos[o + 1] += m.by[i * 3 + 1] * s; pos[o + 2] += m.by[i * 3 + 2] * s; } }
  const sum = new Float32Array(65536 * 3 > p.n * 9 ? (Math.max(...p.weld) + 1) * 3 : p.n * 3);
  for (let t = 0; t < p.index.length; t += 3) {
    const a = p.index[t] * 3, b = p.index[t + 1] * 3, c = p.index[t + 2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const q of [a, b, c]) { const w = p.weld[q / 3] * 3; sum[w] += nx; sum[w + 1] += ny; sum[w + 2] += nz; }
  }
  const nor = new Float32Array(p.n * 3);
  for (let i = 0; i < p.n; i++) { const w = p.weld[i] * 3; nv(sum[w], sum[w + 1], sum[w + 2], nor, i * 3); pos[i * 3 + 1] += cast.sole; }
  const rest = p.pos.slice();
  for (let i = 1; i < rest.length; i += 3) rest[i] += cast.sole;
  let index: Uint16Array = p.index;
  if (keep) {
    const ok = new Uint8Array(p.n); for (let i = 0; i < p.n; i++) ok[i] = keep(rest[i * 3], rest[i * 3 + 1], rest[i * 3 + 2], i) ? 1 : 0;
    const out: number[] = []; for (let t = 0; t < index.length; t += 3) if (ok[index[t]] || ok[index[t + 1]] || ok[index[t + 2]]) out.push(index[t], index[t + 1], index[t + 2]);
    index = new Uint16Array(out);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
  g.setAttribute('rest', new THREE.BufferAttribute(rest, 3));
  g.setAttribute('skinIndex', new THREE.BufferAttribute(p.bone, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(p.weight, 4, true));
  if (p.zone) g.setAttribute('zone', new THREE.BufferAttribute(p.zone, 4, true));
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

// ---------------- what things are made of ----------------

const c3 = (c: string) => new THREE.Color(c);
/** A standard material with a few lines of paint added. Everything is placed by where it sits on the plain body, so one cut fits all. */
function painted(o: THREE.MeshStandardMaterialParameters, key: string, uniforms: Record<string, THREE.IUniform>, code: string, extra = '', zone = false): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial(o);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, uniforms);
    s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec3 rest; varying vec3 vRest;${zone ? 'attribute vec4 zone; varying vec4 vZone;' : ''}`).replace('#include <begin_vertex>', `#include <begin_vertex>\nvRest = rest;${zone ? 'vZone = zone;' : ''}`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vRest;${zone ? 'varying vec4 vZone;' : ''}\n${extra}`).replace('#include <map_fragment>', `#include <map_fragment>\n${code}`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
const NOISE = 'float h3(vec3 p) { p = fract(p * 0.3183 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }\nfloat grain(vec3 p) { vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + 1.0), f.x), f.y), f.z); }\n';

function skinMat(cast: Cast, f: FaceParams, look: { sock: string; shoe: string; sleeve: string | null; tights: string | null; dressed: boolean }): THREE.MeshStandardMaterial {
  const dark = f.skin >= 4;
  const tone = c3(skinOf(f)).multiplyScalar(dark ? 1.65 : 1.05);
  const base = cast.tone[dark ? 'dark' : 'light'];
  const tint = new THREE.Color(tone.r / base.r, tone.g / base.g, tone.b / base.b);
  const scalp = [0.0, 0.8, 0.75, 0.93, 0.93, 0.9, 0.95, 0.9, 0.75][f.hairStyle] ?? 0.8;
  const beard = [0, 0.32, 0, 0, 0.86][f.facialHair] ?? 0;
  const chin = [0, 0, 0, 0.9, 0][f.facialHair] ?? 0;
  return painted({ map: cast.pics[dark ? 'dark' : 'light'], color: tint, roughness: 0.56 }, `skin${dark}`, {
    uTone: { value: tone }, uHair: { value: c3(f.age > 52 && f.hairColor < 5 ? '#8C8986' : hairOf(f)) }, uAmt: { value: new THREE.Vector4(scalp, beard, chin, f.facialHair === 2 ? 0.9 : 0) }, uFade: { value: f.hairStyle === 3 ? 1 : f.hairStyle === 1 ? 0.25 : 0 }, uLine: { value: f.hairline },
    uSock: { value: c3(look.sock) }, uShoe: { value: c3(look.shoe) }, uSleeve: { value: c3(look.sleeve ?? '#000000') }, uTights: { value: c3(look.tights ?? '#000000') }, uWear: { value: new THREE.Vector3(look.dressed ? 0 : 0.27, look.sleeve ? 1 : 0, look.tights ? 1 : 0) },
  }, `
    float sc = smoothstep(0.3, 0.85, vZone.x + (grain(vRest * 420.0) - 0.5) * 0.35);
    // Take the hair that is baked into the picture off the scalp, then grow his own.
    diffuseColor.rgb = mix(diffuseColor.rgb, uTone * (0.92 + 0.1 * grain(vRest * 260.0)), ${dark ? 'smoothstep(0.02, 0.4, vZone.x)' : 'sc * 0.5'});
    float stub = 0.72 + 0.28 * grain(vRest * 900.0);
    float fade = mix(1.0, smoothstep(1.60, 1.76, vRest.y + vRest.z * 0.1), uFade);
    float hair = sc * uAmt.x * fade * stub;
    float bd = max(vZone.y * uAmt.y, vZone.z * max(uAmt.z, uAmt.w * step(uMouth, vRest.y)));
    hair = max(hair, smoothstep(0.15, 0.85, bd) * stub * max(uAmt.y, max(uAmt.z, uAmt.w)));
    diffuseColor.rgb = mix(diffuseColor.rgb, uHair * (0.75 + 0.5 * grain(vRest * 500.0)), clamp(hair, 0.0, 0.97));
    diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * vec3(1.12, 0.78, 0.76), vZone.w * 0.28);
    float cloth = 0.0;
    if (vRest.y < uWear.x) { diffuseColor.rgb = uSock * (0.94 + 0.06 * sin(vRest.y * 900.0)); if (vRest.y < 0.150 - vRest.z * 0.25) diffuseColor.rgb = uShoe; cloth = 1.0; }
    if (uWear.y > 0.5 && vRest.x < -0.33 && vRest.x > -0.545) { diffuseColor.rgb = uSleeve; cloth = 1.0; }
    if (uWear.z > 0.5 && vRest.x > 0.0 && vRest.y < 0.93 && vRest.y > 0.22) { diffuseColor.rgb = uTights; cloth = 1.0; }
  `, `${NOISE}uniform vec3 uShoe, uTone, uHair, uSock, uSleeve, uTights, uWear; uniform vec4 uAmt; uniform float uFade, uLine; const float uMouth = ${(0.927 + cast.sole).toFixed(3)};\n`, true);
}

/** Where the jersey stops: the neck in front and back, and a hole for each arm. Zero at the edge, positive on the cloth. */
const CUT = `
float neckEdge(vec3 p) { float bottom = p.z > 0.02 ? 1.600 : 1.665; vec2 q = vec2(p.x / 0.088, (p.y - 1.745) / (1.745 - bottom)); return (length(q) - 1.0) * 0.08; }
float armEdge(vec3 p) { float x = abs(p.x); float hole = mix(0.158, 0.212, smoothstep(1.56, 1.44, p.y)); return p.y < 1.42 ? 1.0 : hole - x + smoothstep(1.46, 1.42, p.y) * 0.3; }
`;
export const JERSEY = { x: 0.23, y0: 1.0, y1: 1.72 };
function jerseyMat(art: THREE.Texture, trim: string): THREE.MeshStandardMaterial {
  return painted({ roughness: 0.78, side: THREE.DoubleSide }, 'jersey', { uArt: { value: art }, uTrim: { value: c3(trim) }, uEdge: { value: c3(inkOn(trim, '#FFFFFF')) } }, `
    float ne = neckEdge(vRest), ae = armEdge(vRest), e = min(ne, ae);
    if (e < 0.0) discard;
    float back = step(vRest.z, 0.0);
    vec2 at = vec2(clamp(vRest.x * (1.0 - 2.0 * back) / ${JERSEY.x} * 0.25, -0.249, 0.249) + 0.25 + back * 0.5, (vRest.y - ${JERSEY.y0.toFixed(2)}) / ${(JERSEY.y1 - JERSEY.y0).toFixed(2)});
    diffuseColor.rgb = textureGrad(uArt, at, vec2(dFdx(vRest.x), dFdx(vRest.y)) * vec2(1.09, 1.39), vec2(dFdy(vRest.x), dFdy(vRest.y)) * vec2(1.09, 1.39)).rgb;
    float side = abs(vRest.z - 0.005);
    if (vRest.y < 1.46 && side < 0.034) diffuseColor.rgb = side < 0.028 ? uTrim : uEdge;
    if (e < 0.016) diffuseColor.rgb = e > 0.0125 ? uEdge : uTrim;
    diffuseColor.rgb *= 0.965 + 0.035 * sin(vRest.x * 1900.0) * sin(vRest.y * 1900.0);
  `, `${CUT}uniform sampler2D uArt; uniform vec3 uTrim, uEdge;\n`);
}
function shortsMat(color: string, trim: string): THREE.MeshStandardMaterial {
  return painted({ color, roughness: 0.74, side: THREE.DoubleSide }, 'shorts', { uTrim: { value: c3(trim) }, uEdge: { value: c3(inkOn(trim, '#FFFFFF')) } }, `
    float side = abs(vRest.z - 0.0) ; float out1 = abs(vRest.x) - 0.12;
    if (out1 > 0.0 && side < 0.030) diffuseColor.rgb = side < 0.024 ? uTrim : uEdge;
    if (vRest.y < 0.632) diffuseColor.rgb = vRest.y > 0.627 ? uEdge : uTrim;
  `, 'uniform vec3 uTrim, uEdge;\n');
}
const shoeMat = (color: string, accent: string) => painted({ color, roughness: 0.42 }, 'shoe', { uAccent: { value: c3(accent) }, uSole: { value: c3(lum(color) > 0.5 ? '#E4E4E2' : '#F4F4F2') } }, `
    float side = smoothstep(0.02, 0.0, abs(vRest.y - 0.045 - max(0.0, 0.05 - vRest.z) * 0.35));
    if (vRest.z < 0.12 && vRest.z > -0.03) diffuseColor.rgb = mix(diffuseColor.rgb, uAccent, side * 0.9);
    if (vRest.y < 0.024) diffuseColor.rgb = uSole;
  `, 'uniform vec3 uAccent, uSole;\n');
const plain = (map: THREE.Texture, color: string | THREE.Color = '#FFFFFF', roughness = 0.6) => new THREE.MeshStandardMaterial({ map, color, roughness });
const hairMat = (map: THREE.Texture | null, color: string) => new THREE.MeshStandardMaterial({ map, color, roughness: 0.72, side: map ? THREE.DoubleSide : THREE.FrontSide, alphaTest: map ? 0.42 : 0 });

/** A finished person: his meshes, his skeleton, and the measurements motion needs. */
export interface Built { meshes: THREE.SkinnedMesh[]; bones: THREE.Bone[]; joints: THREE.Vector3[]; tall: number; own: { dispose: () => void }[] }

export function buildPerson(cast: Cast, o: { face: FaceParams; bulk: number; outfit: Outfit; id: string; shadow: boolean }): Built {
  const { face: f, outfit: w } = o;
  const d = dials(f, o.bulk, o.id);
  const hash = hashString(`kit:${o.id}`);
  const joints = cast.joints.map((j, i) => { const v = new THREE.Vector3(...(j as [number, number, number])); for (const [k, u] of Object.entries(d)) { const m = cast.jointMoves[k]?.[i]; if (m) v.add(new THREE.Vector3(m[0] * u, m[1] * u, m[2] * u)); } v.y += cast.sole; return v; });
  const bones = cast.bones.map((n) => { const b = new THREE.Bone(); b.name = n; return b; });
  bones.forEach((b, i) => { const up = cast.parents[i]; if (up >= 0) { bones[up].add(b); b.position.copy(joints[i]).sub(joints[up]); } else b.position.copy(joints[i]); });
  const skeleton = new THREE.Skeleton(bones, joints.map((j) => new THREE.Matrix4().makeTranslation(-j.x, -j.y, -j.z)));
  const own: Built['own'] = [skeleton];
  const meshes: THREE.SkinnedMesh[] = [];
  const near = new THREE.Sphere(new THREE.Vector3(0, 1, 0), 1.9);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, casts = true) => { const x = new THREE.SkinnedMesh(g, m); x.bind(skeleton, new THREE.Matrix4()); x.castShadow = o.shadow && casts; x.receiveShadow = o.shadow; x.boundingSphere = near; g.boundingSphere = near; meshes.push(x); own.push(g, m); return x; };

  const player = w.kind === 'player';
  // Skin that cloth always covers is not worth drawing.
  const bare = player
    ? (x: number, y: number, z: number) => { const a = Math.abs(x); if (y < 0.075) return false; if (y > 0.70 && y < 1.40 && a < 0.27) return false; return !(y >= 1.40 && y < 1.56 && a < 0.12 && (z < 0 || y < 1.52)); }
    : w.suit ? (x: number, y: number) => y > 1.6 || Math.abs(x) > 0.5 : (x: number, y: number) => y > 1.55 || Math.abs(x) > 0.3;
  const white = lum(w.shoes) > 0.5;
  const skin = shaped(cast, 'body', d, bare);
  add(skin, skinMat(cast, f, { shoe: w.shoes, sock: white ? '#F2F2F0' : hash % 2 ? '#1B1D22' : '#F2F2F0', sleeve: player && hash % 5 === 0 ? w.trim : null, tights: player && hash % 11 === 0 ? w.trim : null, dressed: !player }));
  add(shaped(cast, 'eyes', d), plain(cast.pics.eyes, '#FFFFFF', 0.18), false);
  const hair = f.age > 52 && f.hairColor < 5 ? '#9A9794' : hairOf(f);
  const dye = c3(hair).multiplyScalar(1.5);
  add(shaped(cast, 'brows', d), new THREE.MeshStandardMaterial({ map: cast.pics.brows, color: c3(hair).multiplyScalar(0.7), roughness: 0.9, transparent: true, depthWrite: false }), false);
  const style = ({ 2: 'hairShort', 5: 'hairTwists', 6: 'hairAfro', 7: 'hairLocs', 8: 'hairSwept' } as Record<number, string>)[f.hairStyle];
  if (style) { const map = cast.pics[style] ?? null; add(shaped(cast, style, d), hairMat(map, map ? `#${dye.getHexString()}` : hair)); }
  if (player) {
    add(shaped(cast, 'jersey', d, (x, y) => Math.abs(x) < 0.235 || y < 1.4), jerseyMat(w.top as THREE.Texture, w.trim));
    add(shaped(cast, 'shorts', d), shortsMat(w.legs, w.trim));
    add(shaped(cast, 'sneakers', d), shoeMat(w.shoes, w.trim));
  } else if (w.suit) {
    add(shaped(cast, 'suit', d), painted({ map: cast.pics.suit, roughness: 0.8 }, 'suit', { uCloth: { value: c3(w.top as string) }, uTie: { value: c3(w.trim) } }, `
      vec3 t = diffuseColor.rgb; float g = dot(t, vec3(0.3, 0.59, 0.11));
      bool shoe = vMapUv.x > 0.72 && vMapUv.y > 0.25 && vMapUv.y < 0.54; bool tie = t.b > t.r * 1.25 && t.b > 0.05 && g < 0.5;
      if (!shoe) { if (tie) diffuseColor.rgb = uTie * (0.8 + g); else if (g < 0.12) diffuseColor.rgb = uCloth * clamp(0.4 + g * 26.0, 0.4, 1.5); }
    `, 'uniform vec3 uCloth, uTie;\n'));
  } else {
    const stripes = w.kind === 'ref' ? 1 : 0;
    add(shaped(cast, 'casual', d), painted({ map: cast.pics.casual, roughness: 0.82 }, 'casual', { uTop: { value: c3(w.top as string) }, uLegs: { value: c3(w.legs) }, uTrim: { value: c3(w.trim) }, uStripe: { value: stripes } }, `
      float g = dot(diffuseColor.rgb, vec3(0.3, 0.59, 0.11));
      if (vMapUv.y > 0.565) {
        diffuseColor.rgb = uTop;
        if (uStripe > 0.5) diffuseColor.rgb = abs(vRest.x) < 0.205 && fract(vRest.x / 0.052 + 0.25) < 0.5 ? vec3(0.02) : abs(vRest.x) >= 0.205 && fract((vRest.x + vRest.y) / 0.074) < 0.5 ? vec3(0.02) : vec3(0.86);
        else if (vRest.z > 0.0 && length(vRest.xy - vec2(0.085, 1.47)) < 0.022) diffuseColor.rgb = uTrim;
      } else diffuseColor.rgb = uLegs * (0.82 + 0.5 * g);
    `, 'uniform vec3 uTop, uLegs, uTrim; uniform float uStripe;\n'));
    add(shaped(cast, w.kind === 'staff' ? 'sneakers' : 'dress', d), w.kind === 'staff' ? shoeMat(w.shoes, w.legs) : plain(cast.pics.dress, '#777777', 0.4));
  }
  let tall = 0; const at = skin.attributes.position; for (let i = 0; i < at.count; i++) tall = Math.max(tall, at.getY(i));
  return { meshes, bones, joints, tall, own };
}
