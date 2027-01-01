// SceneKit's camera effects, as far as a phone-class GPU allows (Game.swift setupScene): HDR render, bloom
// (intensity 0.55, threshold 0.9), depth of field from a physical lens (24 mm sensor, f/2.2 focused on the rat),
// film grain (0.12), colour fringing at the edges (0.4 / 0.6), then ACES + sRGB. SSAO and motion blur are left out.
import * as THREE from '../three/three.module.js';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';

const BLUR = `uniform sampler2D tSrc; uniform vec2 dir; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * 0.2270270270;
  c += (texture2D(tSrc, vUv + dir * 1.3846153846).rgb + texture2D(tSrc, vUv - dir * 1.3846153846).rgb) * 0.3162162162;
  c += (texture2D(tSrc, vUv + dir * 3.2307692308).rgb + texture2D(tSrc, vUv - dir * 3.2307692308).rgb) * 0.0702702703;
  gl_FragColor = vec4(c, 1.0);
}`;

const DOWN = `uniform sampler2D tSrc; uniform vec2 texel; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv + texel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + texel * vec2(0.5, -0.5)).rgb
         + texture2D(tSrc, vUv + texel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + texel * vec2(0.5, 0.5)).rgb;
  gl_FragColor = vec4(c * 0.25, 1.0);
}`;

const BRIGHT = `uniform sampler2D tSrc; uniform float exposure; uniform float threshold; varying vec2 vUv;
void main() {
  vec3 c = texture2D(tSrc, vUv).rgb * exposure;
  float l = max(c.r, max(c.g, c.b));
  float k = max(0.0, l - threshold) / max(l, 1e-4);
  gl_FragColor = vec4(c * k, 1.0);
}`;

const COMPOSITE = `uniform sampler2D tScene; uniform sampler2D tDepth; uniform sampler2D tBlur; uniform sampler2D tBloom;
uniform float exposure, near, far, focus, cocK, cocPx, dof, bloom, grain, fringe, contrast, time;
uniform vec2 res;
varying vec2 vUv;
vec3 RRTAndODTFit(vec3 v) { vec3 a = v * (v + 0.0245786) - 0.000090537; vec3 b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
vec3 aces(vec3 color) {
  const mat3 I = mat3(vec3(0.59719, 0.07600, 0.02840), vec3(0.35458, 0.90834, 0.13383), vec3(0.04823, 0.01566, 0.83777));
  const mat3 O = mat3(vec3(1.60475, -0.10208, -0.00327), vec3(-0.53108, 1.10813, -0.07276), vec3(-0.07367, -0.00605, 1.07602));
  color = I * (color / 0.6); color = RRTAndODTFit(color); color = O * color; return clamp(color, 0.0, 1.0);
}
vec3 toSRGB(vec3 c) { return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), c)); }
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float blurAmt(vec2 uv) {
  float z = texture2D(tDepth, uv).x;
  float d = near * far / (far - z * (far - near));
  return clamp(cocK * abs(d - focus) / d / cocPx, 0.0, 1.0) * dof;
}
vec3 sceneAt(vec2 uv) {
  float b = blurAmt(uv);
  return mix(texture2D(tScene, uv).rgb, texture2D(tBlur, uv).rgb, smoothstep(0.0, 1.0, b));
}
void main() {
  vec2 d = vUv - 0.5;
  vec2 off = d * dot(d, d) * fringe * 0.012;
  vec3 c;
  c.g = sceneAt(vUv).g;
  c.r = sceneAt(vUv + off).r;
  c.b = sceneAt(vUv - off).b;
  c = c * exposure + texture2D(tBloom, vUv).rgb * bloom;
  c = aces(c);
  c = 0.18 * pow(c / 0.18, vec3(1.0 + contrast));   // gentle contrast around mid-grey
  c = toSRGB(clamp(c, 0.0, 1.0));
  float n = hash(floor(vUv * res / 1.2) + fract(time * 13.7) * 91.0) - 0.5;
  c += n * grain * 0.35;
  gl_FragColor = vec4(c, 1.0);
}`;

export class Post {
  constructor(renderer, samples) {
    this.r = renderer;
    this.enabled = true;
    this.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene(); this.scene.add(this.quad);
    const rt = (w, h, o = {}) => new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, depthBuffer: false, ...o });
    this.main = rt(4, 4, { depthBuffer: true, samples, depthTexture: new THREE.DepthTexture(4, 4) });
    this.halfA = rt(2, 2); this.halfB = rt(2, 2); this.qA = rt(1, 1); this.qB = rt(1, 1);
    const mat = (fs, uniforms) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: fs, uniforms, depthTest: false, depthWrite: false, toneMapped: false });
    this.mDown = mat(DOWN, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
    this.mBlur = mat(BLUR, { tSrc: { value: null }, dir: { value: new THREE.Vector2() } });
    this.mBright = mat(BRIGHT, { tSrc: { value: null }, exposure: { value: 1 }, threshold: { value: 0.9 } });
    this.mComp = mat(COMPOSITE, {
      tScene: { value: this.main.texture }, tDepth: { value: this.main.depthTexture }, tBlur: { value: this.halfA.texture }, tBloom: { value: this.qA.texture },
      exposure: { value: 1 }, near: { value: 0.01 }, far: { value: 30 }, focus: { value: 0.55 }, cocK: { value: 0 }, cocPx: { value: 6 },
      dof: { value: 1 }, bloom: { value: 0.55 }, grain: { value: 0.12 }, fringe: { value: 0.4 * 0.6 }, contrast: { value: 0.08 }, time: { value: 0 }, res: { value: new THREE.Vector2() },
    });
    this.size = new THREE.Vector2();
    // camera lens, like SCNCamera
    this.focus = 0.55; this.fStop = 2.2; this.dof = true;
  }
  setSize() {
    this.r.getDrawingBufferSize(this.size);
    const w = Math.max(4, this.size.x | 0), h = Math.max(4, this.size.y | 0);
    this.main.setSize(w, h);
    this.halfA.setSize(w >> 1, h >> 1); this.halfB.setSize(w >> 1, h >> 1);
    this.qA.setSize(w >> 2, h >> 2); this.qB.setSize(w >> 2, h >> 2);
    this.mComp.uniforms.res.value.set(w, h);
  }
  pass(mat, target) { this.quad.material = mat; this.r.setRenderTarget(target); this.r.render(this.scene, this.cam); }
  blur(src, tmp, w, h, spread) {
    const u = this.mBlur.uniforms;
    u.tSrc.value = src.texture; u.dir.value.set(spread / w, 0); this.pass(this.mBlur, tmp);
    u.tSrc.value = tmp.texture; u.dir.value.set(0, spread / h); this.pass(this.mBlur, src);
  }
  render(scene, camera, exposure, time, focus, fStop, dof) {
    this.focus = focus; this.fStop = fStop; this.dof = dof;
    const r = this.r;
    r.getDrawingBufferSize(this.size);
    if (this.main.width !== Math.max(4, this.size.x | 0) || this.main.height !== Math.max(4, this.size.y | 0)) this.setSize();
    r.setRenderTarget(this.main);
    r.render(scene, camera);
    const W = this.main.width, H = this.main.height;
    // half res: downsample + blur (depth-of-field source)
    this.mDown.uniforms.tSrc.value = this.main.texture; this.mDown.uniforms.texel.value.set(1 / W, 1 / H);
    this.pass(this.mDown, this.halfA);
    this.blur(this.halfA, this.halfB, W >> 1, H >> 1, 1.0);
    // quarter res: bright pass + wide blur (bloom)
    this.mBright.uniforms.tSrc.value = this.halfA.texture; this.mBright.uniforms.exposure.value = exposure;
    this.pass(this.mBright, this.qA);
    this.blur(this.qA, this.qB, W >> 2, H >> 2, 1.0);
    this.blur(this.qA, this.qB, W >> 2, H >> 2, 2.0);
    // composite
    const u = this.mComp.uniforms;
    const f = 0.012 / Math.tan(camera.fov * Math.PI / 360);         // focal length (m) for a 24 mm-tall sensor
    const s = Math.max(this.focus, f * 1.5);
    u.cocK.value = f * f / (this.fStop * (s - f)) / 0.024 * H;   // circle of confusion in pixels at infinity
    u.cocPx.value = 7 * H / 820;
    u.focus.value = this.focus; u.near.value = camera.near; u.far.value = camera.far;
    u.dof.value = this.dof ? 1 : 0;
    u.exposure.value = exposure; u.time.value = time;
    this.pass(this.mComp, null);
  }
}
