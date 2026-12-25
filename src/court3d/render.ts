import * as THREE from 'three';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

/**
 * How a frame gets from the scene to the screen: a mirrored picture for the polished floor, the scene itself in
 * high dynamic range, contact shading where things touch, glow around the lights, then lens and color.
 */

export type Quality = 'low' | 'medium' | 'high';

const QUAD = `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const DEPTH = `
  uniform sampler2D tDepth; uniform vec2 uClip; uniform vec2 uTan;
  float viewZ(vec2 uv) { float d = texture2D(tDepth, uv).x; return uClip.x * uClip.y / (uClip.y - d * (uClip.y - uClip.x)); }
  vec3 viewPos(vec2 uv) { float z = viewZ(uv); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }`;

export class Picture {
  private quad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private stage = new THREE.Scene();
  private main: THREE.WebGLRenderTarget;
  private ao: THREE.WebGLRenderTarget;
  private aoSoft: THREE.WebGLRenderTarget;
  private mirror: THREE.WebGLRenderTarget;
  private mirrorCam = new THREE.PerspectiveCamera();
  private bloom: UnrealBloomPass | null;
  private shade: THREE.ShaderMaterial;
  private soften: THREE.ShaderMaterial;
  private finish: THREE.ShaderMaterial;
  private renderer: THREE.WebGLRenderer;
  private quality: Quality;
  /** Read by the floor's material. */
  readonly floorUniforms = { tMirror: { value: null as THREE.Texture | null }, uMirrorVP: { value: new THREE.Matrix4() }, uMirrorOn: { value: 0 } };

  constructor(renderer: THREE.WebGLRenderer, quality: Quality) {
    this.renderer = renderer;
    this.quality = quality;
    const depth = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: quality === 'low' ? 0 : 4, depthTexture: depth });
    const small = { type: THREE.UnsignedByteType, depthBuffer: false };
    this.ao = new THREE.WebGLRenderTarget(4, 4, small);
    this.aoSoft = new THREE.WebGLRenderTarget(4, 4, small);
    this.mirror = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.floorUniforms.tMirror.value = this.mirror.texture;
    this.bloom = quality === 'low' ? null : new UnrealBloomPass(new THREE.Vector2(4, 4), 0.2, 0.5, 1.7);
    const clip = { value: new THREE.Vector2() };
    const tan = { value: new THREE.Vector2() };
    const px = { value: new THREE.Vector2() };
    const time = { value: 0 };
    const mk = (uniforms: Record<string, THREE.IUniform>, fragmentShader: string) => new THREE.ShaderMaterial({ uniforms: { tDepth: { value: depth }, uClip: clip, uTan: tan, uPx: px, uTime: time, ...uniforms }, vertexShader: QUAD, fragmentShader, depthTest: false, depthWrite: false });
    this.shade = mk({}, `varying vec2 vUv; uniform vec2 uPx; ${DEPTH}
      void main() {
        float z = viewZ(vUv);
        if (z > 170.0) { gl_FragColor = vec4(1.0); return; }
        vec3 p = viewPos(vUv);
        // The nearer neighbor on each axis gives a clean normal at an edge.
        vec3 l = p - viewPos(vUv - vec2(uPx.x, 0.0)), r = viewPos(vUv + vec2(uPx.x, 0.0)) - p;
        vec3 d = p - viewPos(vUv - vec2(0.0, uPx.y)), u = viewPos(vUv + vec2(0.0, uPx.y)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(d.z) < abs(u.z) ? d : u));
        float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
        float occ = 0.0;
        for (int i = 0; i < 16; i++) {
          float k = (float(i) + 0.5) / 16.0;
          float a = a0 + float(i) * 2.39996;
          vec2 o = vec2(cos(a), sin(a)) * k * 1.5 / (uTan * z) * 0.5;
          vec3 v = viewPos(vUv + o) - p;
          float d2 = dot(v, v);
          occ += max(0.0, dot(v, n) - 0.012 * z * 0.1 - 0.02) / (d2 + 0.12) * smoothstep(5.0, 0.6, d2);
        }
        gl_FragColor = vec4(vec3(clamp(1.0 - occ * 0.115, 0.0, 1.0)), 1.0);
      }`);
    this.soften = mk({ tAo: { value: this.ao.texture } }, `varying vec2 vUv; uniform vec2 uPx; uniform sampler2D tAo; ${DEPTH}
      void main() {
        float z = viewZ(vUv); float s = 0.0, w = 0.0;
        for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
          vec2 uv = vUv + vec2(float(x), float(y)) * uPx;
          float k = exp(-abs(viewZ(uv) - z) * 2.2);
          s += texture2D(tAo, uv).r * k; w += k;
        }
        gl_FragColor = vec4(vec3(s / w), 1.0);
      }`);
    this.finish = mk({ tScene: { value: this.main.texture }, tAo: { value: this.aoSoft.texture }, uAo: { value: quality === 'low' ? 0 : 1 }, uFocus: { value: 0 }, uBlur: { value: 0 } }, `varying vec2 vUv; uniform vec2 uPx; uniform float uTime, uAo, uFocus, uBlur; uniform sampler2D tScene, tAo; ${DEPTH}
      float coc(float z) { return clamp(abs(z - uFocus) / z * uBlur - uBlur * 0.08, 0.0, 1.0) * 0.0085; }
      void main() {
        vec3 c = texture2D(tScene, vUv).rgb;
        if (uBlur > 0.0) {
          // A long lens: whatever is well behind or in front of the subject goes soft.
          float z = viewZ(vUv); float r = coc(z); float w = 1.0; float aspect = uTan.x / uTan.y;
          float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
          for (int i = 0; i < 28; i++) {
            float k = sqrt((float(i) + 0.5) / 28.0); float a = a0 + float(i) * 2.39996;
            vec2 uv = vUv + vec2(cos(a), sin(a) * aspect) * k * r;
            float z2 = viewZ(uv); float keep = z2 > z - 1.0 ? smoothstep(0.0, 0.0015, max(coc(z2), 0.0)) : 1.0;
            c += min(texture2D(tScene, uv).rgb, vec3(4.0)) * keep; w += keep;
          }
          c /= w;
        }
        if (uAo > 0.0) c *= mix(vec3(1.0), vec3(0.03, 0.02, 0.03) + texture2D(tAo, vUv).r * vec3(0.97, 0.98, 0.97), uAo);
        vec2 q = vUv - 0.5;
        c *= 1.0 - dot(q, q) * 0.42;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        // Broadcast color: a little contrast, a little richer.
        float l = dot(gl_FragColor.rgb, vec3(0.2126, 0.7152, 0.0722));
        gl_FragColor.rgb = max(vec3(0.0), mix(vec3(l), gl_FragColor.rgb, 1.06));
        #include <colorspace_fragment>
        gl_FragColor.rgb = mix(gl_FragColor.rgb, smoothstep(0.0, 1.0, gl_FragColor.rgb), 0.16);
        gl_FragColor.rgb += (fract(sin(dot(gl_FragCoord.xy + uTime, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) * 0.012;
      }`);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.finish);
    this.quad.frustumCulled = false;
    this.stage.add(this.quad);
  }

  setSize(w: number, h: number): void {
    const r = this.renderer.getPixelRatio();
    const x = Math.max(2, Math.floor(w * r)), y = Math.max(2, Math.floor(h * r));
    this.main.setSize(x, y);
    const hx = Math.ceil(x / 2), hy = Math.ceil(y / 2);
    this.ao.setSize(hx, hy); this.aoSoft.setSize(hx, hy);
    this.mirror.setSize(hx, hy);
    this.bloom?.setSize(x, y);
    (this.shade.uniforms.uPx.value as THREE.Vector2).set(1 / hx, 1 / hy);
  }

  private pass(m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void {
    this.quad.material = m;
    this.renderer.setRenderTarget(to);
    this.renderer.render(this.stage, this.flat);
  }

  /** hide: things the floor must not reflect (the floor itself, and what lies under it). */
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, o: { hide: THREE.Object3D[]; skip: THREE.Object3D[]; focus: number; blur: number; time: number }): void {
    const r = this.renderer;
    cam.updateMatrixWorld();
    const reflect = this.quality !== 'low' && cam.position.y < 60;
    this.floorUniforms.uMirrorOn.value = 0;
    if (reflect) {
      const m = this.mirrorCam;
      m.fov = cam.fov; m.aspect = cam.aspect; m.near = cam.near; m.far = cam.far; m.updateProjectionMatrix();
      const dir = cam.getWorldDirection(new THREE.Vector3());
      m.position.set(cam.position.x, -cam.position.y, cam.position.z);
      m.up.set(0, 1, 0);
      m.lookAt(m.position.x + dir.x, m.position.y - dir.y, m.position.z + dir.z);
      m.updateMatrixWorld();
      this.floorUniforms.uMirrorVP.value.multiplyMatrices(m.projectionMatrix, m.matrixWorldInverse);
      const was = [...o.hide, ...o.skip].map((x) => [x, x.visible] as const);
      for (const [x] of was) x.visible = false;
      r.setRenderTarget(this.mirror);
      r.render(scene, m);
      for (const [x, v] of was) x.visible = v;
      this.floorUniforms.uMirrorOn.value = 1;
      r.shadowMap.autoUpdate = false; // the same shadows serve the main picture
    }
    r.setRenderTarget(this.main);
    r.render(scene, cam);
    r.shadowMap.autoUpdate = true;
    const t = Math.tan((cam.fov * Math.PI) / 360);
    (this.finish.uniforms.uClip.value as THREE.Vector2).set(cam.near, cam.far);
    (this.finish.uniforms.uTan.value as THREE.Vector2).set(t * cam.aspect, t);
    if (this.quality !== 'low') { this.pass(this.shade, this.ao); this.pass(this.soften, this.aoSoft); }
    this.bloom?.render(r, this.main, this.main, 0, false);
    this.finish.uniforms.uFocus.value = o.focus; this.finish.uniforms.uBlur.value = this.quality === 'low' ? 0 : o.blur;
    this.finish.uniforms.uTime.value = o.time % 61;
    this.pass(this.finish, null);
  }

  dispose(): void {
    for (const t of [this.main, this.ao, this.aoSoft, this.mirror]) t.dispose();
    this.main.depthTexture?.dispose();
    this.bloom?.dispose();
    for (const m of [this.shade, this.soften, this.finish]) m.dispose();
    this.quad.geometry.dispose();
  }
}

/** The light a shiny thing sees: rows of lamps overhead, a dim bowl of people, a bright floor below. */
export function arenaLight(renderer: THREE.WebGLRenderer, wood: string, tint: string): THREE.Texture {
  const s = new THREE.Scene();
  const flat = (color: string, k: number) => { const m = new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide }); m.color.multiplyScalar(k); return m; };
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, flatDown = false) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); if (flatDown) o.rotation.x = Math.PI / 2; s.add(o); };
  add(new THREE.SphereGeometry(90, 24, 16), flat('#1A1D26', 0.8), 0, 0, 0);
  add(new THREE.CylinderGeometry(60, 42, 26, 32, 1, true), flat(tint, 0.35), 0, 9, 0);
  add(new THREE.PlaneGeometry(110, 74), flat(wood, 0.5), 0, -5, 0, true);
  const lamp = flat('#FFF8EC', 26);
  for (let x = -2; x <= 2; x++) for (const z of [-28, -10, 10, 28]) add(new THREE.PlaneGeometry(7, 3), lamp, x * 18, 50, z, true);
  const p = new THREE.PMREMGenerator(renderer);
  const t = p.fromScene(s, 0.02, 0.5, 200).texture;
  p.dispose();
  s.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  return t;
}
