// Particles: dust, splinters, sparkles, water, sap, explosions, steam, snow and rain.
// Soft round points in three pools: light (additive), matter (smoke/dust), bits (hard chips).
import * as THREE from 'three';

const VS = `
  attribute float size; attribute vec4 col; attribute float rot; varying vec4 vCol; varying float vRot; uniform float pscale;
  void main(){ vCol = col; vRot = rot; vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_PointSize = size * pscale / -mv.z; gl_Position = projectionMatrix * mv; }`;
const FS = `
  varying vec4 vCol; varying float vRot; uniform float soft; uniform sampler2D puff; uniform float usePuff; uniform float streak;
  void main(){
    vec2 c = gl_PointCoord - 0.5;
    if (streak > 0.5) { c.x *= 6.0; }
    float d = length(c); if (d > 0.5) discard;
    float a = soft > 0.5 ? smoothstep(0.5, 0.0, d) : smoothstep(0.5, 0.38, d);
    if (usePuff > 0.5) { float cs = cos(vRot), sn = sin(vRot); vec2 r = vec2(c.x * cs - c.y * sn, c.x * sn + c.y * cs) + 0.5; a *= texture2D(puff, r).r * 1.6; }
    gl_FragColor = vec4(vCol.rgb, vCol.a * a); }`;
export const PSCALE = { value: 900 };
let PUFF = null;
function puffTex() {
  if (PUFF) return PUFF;
  const N = 128, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d');
  g.fillStyle = '#000'; g.fillRect(0, 0, N, N);
  for (let i = 0; i < 60; i++) { const x = N / 2 + (Math.random() - 0.5) * N * 0.55, y = N / 2 + (Math.random() - 0.5) * N * 0.55, r = 8 + Math.random() * 26; const gr = g.createRadialGradient(x, y, 0, x, y, r); gr.addColorStop(0, `rgba(255,255,255,${0.25 + Math.random() * 0.2})`); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, N, N); }
  PUFF = new THREE.CanvasTexture(c); return PUFF;
}
class Pool {
  constructor(scene, n, additive, soft = true, puff = false, streak = false) {
    this.n = n; this.i = 0;
    this.P = new Float32Array(n * 3); this.V = new Float32Array(n * 3); this.L = new Float32Array(n * 4);
    this.C = new Float32Array(n * 4); this.C0 = new Float32Array(n * 4); this.S = new Float32Array(n); this.G = new Float32Array(n * 2); this.R = new Float32Array(n); this.RV = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.P, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('col', new THREE.BufferAttribute(this.C, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.S, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('rot', new THREE.BufferAttribute(this.R, 1).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader: FS, uniforms: { soft: { value: soft ? 1 : 0 }, pscale: PSCALE, puff: { value: puffTex() }, usePuff: { value: puff ? 1 : 0 }, streak: { value: streak ? 1 : 0 } }, transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending });
    this.pts = new THREE.Points(g, this.mat); this.pts.frustumCulled = false; this.pts.renderOrder = 5;
    scene.add(this.pts); this.g = g; this.active = 0;
  }
  emit(x, y, z, vx, vy, vz, life, s0, s1, r, gr, b, a, grav = 0, drag = 0) {
    const i = this.i; this.i = (this.i + 1) % this.n;
    const k = i * 3, o = i * 4;
    this.P[k] = x; this.P[k + 1] = y; this.P[k + 2] = z; this.V[k] = vx; this.V[k + 1] = vy; this.V[k + 2] = vz;
    this.L[o] = life; this.L[o + 1] = life; this.L[o + 2] = s0; this.L[o + 3] = s1;
    this.C0[o] = r; this.C0[o + 1] = gr; this.C0[o + 2] = b; this.C0[o + 3] = a; this.G[i * 2] = grav; this.G[i * 2 + 1] = drag;
    this.R[i] = Math.random() * 6.28; this.RV[i] = (Math.random() - 0.5) * 1.2;
    this.active = 3;
  }
  update(dt) {
    if (this.active <= 0) return;
    const { P, V, L, C, C0, S, G, R, RV } = this;
    let any = false;
    for (let i = 0; i < this.n; i++) {
      const o = i * 4;
      if (L[o] <= 0) { if (S[i] !== 0) { S[i] = 0; C[o + 3] = 0; } continue; }
      any = true;
      L[o] -= dt;
      const t = 1 - L[o] / L[o + 1], k = i * 3;
      V[k + 1] -= G[i * 2] * dt;
      const dr = Math.exp(-G[i * 2 + 1] * dt); V[k] *= dr; V[k + 1] *= dr; V[k + 2] *= dr;
      P[k] += V[k] * dt; P[k + 1] += V[k + 1] * dt; P[k + 2] += V[k + 2] * dt;
      R[i] += RV[i] * dt;
      S[i] = L[o + 2] + (L[o + 3] - L[o + 2]) * Math.sqrt(t);
      const fade = Math.min(1, t * 10) * (1 - t * t);
      C[o] = C0[o]; C[o + 1] = C0[o + 1]; C[o + 2] = C0[o + 2]; C[o + 3] = C0[o + 3] * fade;
    }
    if (!any) this.active--;
    this.g.attributes.position.needsUpdate = true; this.g.attributes.col.needsUpdate = true; this.g.attributes.size.needsUpdate = true; this.g.attributes.rot.needsUpdate = true;
  }
}

export function makeFX(scene) {
  const glow = new Pool(scene, 2500, true), smoke = new Pool(scene, 2400, false, true, true), bits = new Pool(scene, 1600, false, false), drops = new Pool(scene, 5000, false, true, false, false);
  const rnd = (a = 1) => (Math.random() - 0.5) * 2 * a;
  const lights = [];
  for (let i = 0; i < 3; i++) { const l = new THREE.PointLight(0xffb060, 0, 14, 2); scene.add(l); lights.push({ l, t: 0, dur: 0.05, peak: 0 }); }
  let li = 0;
  const flash = (p, peak, dur, dist = 14, col = 0xffb060) => { const L = lights[li++ % lights.length]; L.l.position.copy(p); L.l.distance = dist; L.l.color.setHex(col); L.peak = peak; L.t = dur; L.dur = dur; };
  // weather: snow / rain / dust motes that live in a box around the camera
  const weather = { kind: null, n: 0, pts: null };
  const fx = {
    flash,
    dust(p, n = 8, c = [0.6, 0.55, 0.48], s = 1) {
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = (1 + Math.random() * 2) * s; smoke.emit(p.x + rnd(0.3 * s), p.y + 0.1, p.z + rnd(0.3 * s), Math.cos(a) * v, Math.random() * 1.2 * s, Math.sin(a) * v, 0.8 + Math.random() * 0.8, 0.5 * s, 2.2 * s, c[0], c[1], c[2], 0.35, -0.3, 2.5); }
    },
    debris(p, n = 12, c = [0.45, 0.33, 0.2], s = 1) {
      for (let i = 0; i < n; i++) { const k = 0.6 + Math.random() * 0.6; bits.emit(p.x + rnd(0.4 * s), p.y + rnd(0.4 * s), p.z + rnd(0.4 * s), rnd(5 * s), 3 + Math.random() * 6 * s, rnd(5 * s), 1 + Math.random(), 0.12 * s, 0.1 * s, c[0] * k, c[1] * k, c[2] * k, 1, 22, 0.5); }
      fx.dust(p, Math.ceil(n / 3), [c[0] * 1.2, c[1] * 1.2, c[2] * 1.2], s);
    },
    sparkle(p, n = 14, c = [1, 0.85, 0.4], r = 0.8) {
      for (let i = 0; i < n; i++) glow.emit(p.x + rnd(r), p.y + rnd(r), p.z + rnd(r), rnd(1.5), 0.5 + Math.random() * 2, rnd(1.5), 0.6 + Math.random() * 0.7, 0.18, 0.02, c[0], c[1], c[2], 0.9, -1, 1.5);
    },
    splash(p, n = 20, s = 1) {
      for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, v = (1.5 + Math.random() * 3) * s; drops.emit(p.x, p.y + 0.05, p.z, Math.cos(a) * v, 3 + Math.random() * 5 * s, Math.sin(a) * v, 0.7 + Math.random() * 0.4, 0.14 * s, 0.08 * s, 0.75, 0.85, 0.95, 0.75, 22, 0.3); }
      fx.dust(p, 4, [0.85, 0.9, 1], s * 0.8);
    },
    // one frame of the hose stream
    spray(from, dir, c = [0.7, 0.85, 1]) {
      for (let i = 0; i < 4; i++) drops.emit(from.x, from.y, from.z, dir.x * 14 + rnd(0.9), dir.y * 14 + rnd(0.9) + 1, dir.z * 14 + rnd(0.9), 0.9, 0.13, 0.22, c[0], c[1], c[2], 0.7, 14, 0.2);
    },
    trail(p, c = [1, 0.9, 0.7], s = 0.25) { glow.emit(p.x + rnd(0.1), p.y + rnd(0.1), p.z + rnd(0.1), 0, 0, 0, 0.35, s, 0.02, c[0], c[1], c[2], 0.6, 0, 0); },
    smokePuff(p, c = [0.4, 0.38, 0.35], s = 1, v = 1.5) { smoke.emit(p.x + rnd(0.2), p.y, p.z + rnd(0.2), rnd(0.4), v, rnd(0.4), 1.4 + Math.random(), 0.6 * s, 2.8 * s, c[0], c[1], c[2], 0.3, -0.2, 0.6); },
    steam(p, dir = { x: 0, y: 1, z: 0 }, s = 1) { smoke.emit(p.x + rnd(0.15), p.y, p.z + rnd(0.15), dir.x * 4 + rnd(0.5), dir.y * 4 + rnd(0.5), dir.z * 4 + rnd(0.5), 1.2, 0.4 * s, 2.6 * s, 0.92, 0.92, 0.95, 0.22, -0.5, 1.2); },
    fire(p, s = 1) { glow.emit(p.x + rnd(0.2 * s), p.y, p.z + rnd(0.2 * s), rnd(0.3), 1.5 + Math.random() * 1.5, rnd(0.3), 0.5 + Math.random() * 0.3, 0.6 * s, 0.1, 1, 0.55 + Math.random() * 0.2, 0.15, 0.85, -2, 1); },
    explosion(p, s = 1) {
      flash(p, 60 * s, 0.35, 20 * s);
      for (let i = 0; i < 40 * s; i++) { const a = Math.random() * 6.28, e = Math.random() * 1.5 - 0.3, v = 3 + Math.random() * 7; glow.emit(p.x, p.y, p.z, Math.cos(a) * Math.cos(e) * v * s, Math.sin(e) * v * s + 2, Math.sin(a) * Math.cos(e) * v * s, 0.35 + Math.random() * 0.3, 1.4 * s, 0.4, 1, 0.6 + Math.random() * 0.3, 0.2, 0.9, 0, 3); }
      for (let i = 0; i < 26 * s; i++) { const a = Math.random() * 6.28, v = 1 + Math.random() * 4; smoke.emit(p.x, p.y, p.z, Math.cos(a) * v, 1 + Math.random() * 3, Math.sin(a) * v, 1.6 + Math.random() * 1.4, 1.2 * s, 4.5 * s, 0.22, 0.2, 0.19, 0.55, -0.6, 1.5); }
      fx.debris(p, 18, [0.3, 0.22, 0.14], s);
    },
    sap(p, n = 10) { for (let i = 0; i < n; i++) bits.emit(p.x, p.y, p.z, rnd(3), 1 + Math.random() * 3, rnd(3), 0.6, 0.18, 0.12, 0.75, 0.42, 0.08, 1, 18, 0.5); },
    ice(p, n = 14) { for (let i = 0; i < n; i++) glow.emit(p.x + rnd(0.5), p.y + rnd(0.3), p.z + rnd(0.5), rnd(2), 1 + Math.random() * 2, rnd(2), 0.6, 0.16, 0.03, 0.6, 0.8, 1, 0.8, 6, 1); },
    shockwave(p, c = [0.7, 0.62, 0.5], s = 1) { for (let i = 0; i < 28; i++) { const a = i / 28 * 6.28; smoke.emit(p.x + Math.cos(a) * 0.4, p.y + 0.1, p.z + Math.sin(a) * 0.4, Math.cos(a) * 7 * s, 0.4, Math.sin(a) * 7 * s, 0.5, 0.5 * s, 1.6 * s, c[0], c[1], c[2], 0.4, 0, 4); } },
    setWeather(kind, n) {
      if (weather.pts) { scene.remove(weather.pts); weather.pts.geometry.dispose(); weather.pts = null; }
      weather.kind = kind; if (!kind) return;
      const N = n || (kind === 'rain' ? 3500 : kind === 'snow' ? 2500 : 600);
      const pos = new Float32Array(N * 3), seed = new Float32Array(N);
      for (let i = 0; i < N; i++) { pos[i * 3] = Math.random(); pos[i * 3 + 1] = Math.random(); pos[i * 3 + 2] = Math.random(); seed[i] = Math.random(); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
      const mat = new THREE.ShaderMaterial({
        uniforms: { t: { value: 0 }, c: { value: new THREE.Vector3() }, box: { value: kind === 'motes' ? 30 : 40 }, kind: { value: kind === 'rain' ? 0 : kind === 'snow' ? 1 : 2 }, pscale: PSCALE, col: { value: new THREE.Color(kind === 'rain' ? 0xb8c4d0 : kind === 'snow' ? 0xffffff : 0xffe2b0) }, wind: { value: new THREE.Vector2(0, 0) } },
        vertexShader: `attribute float seed; uniform float t, box, kind, pscale; uniform vec3 c; uniform vec2 wind; varying float vA;
          void main(){
            vec3 p = position * box;
            float sp = kind < 0.5 ? 26.0 : kind < 1.5 ? 2.2 + seed : 0.25;
            p.y -= t * sp; p.x += t * wind.x + (kind > 0.5 ? sin(t * 0.7 + seed * 40.0) * 0.8 : t * wind.x * 0.3); p.z += t * wind.y;
            if (kind > 1.5) { p.y += sin(t * 0.3 + seed * 30.0) * 3.0; }
            p = mod(p - c + box * 0.5, box) + c - box * 0.5;
            vec4 mv = modelViewMatrix * vec4(p, 1.0);
            float sz = kind < 0.5 ? 0.06 : kind < 1.5 ? 0.11 + seed * 0.08 : 0.05 + seed * 0.05;
            gl_PointSize = sz * pscale / -mv.z;
            vA = kind < 0.5 ? 0.35 : kind < 1.5 ? 0.85 : 0.5 * (0.5 + 0.5 * sin(t * 1.3 + seed * 20.0));
            gl_Position = projectionMatrix * mv; }`,
        fragmentShader: `uniform vec3 col; uniform float kind; varying float vA; void main(){ vec2 q = gl_PointCoord - 0.5; if (kind < 0.5) q.x *= 7.0; float d = length(q); if (d > 0.5) discard; gl_FragColor = vec4(col, vA * smoothstep(0.5, 0.1, d)); }`,
        transparent: true, depthWrite: false, blending: kind === 'motes' ? THREE.AdditiveBlending : THREE.NormalBlending,
      });
      weather.pts = new THREE.Points(g, mat); weather.pts.frustumCulled = false; weather.mat = mat; scene.add(weather.pts);
    },
    update(dt, cam, wind) {
      glow.update(dt); smoke.update(dt); bits.update(dt); drops.update(dt);
      for (const L of lights) { if (L.t > 0) { L.t -= dt; L.l.intensity = L.peak * Math.max(0, L.t / L.dur); } else L.l.intensity = 0; }
      if (weather.pts) { weather.mat.uniforms.t.value += dt; weather.mat.uniforms.c.value.copy(cam); if (wind) weather.mat.uniforms.wind.value.set(wind.x, wind.z); }
    },
  };
  return fx;
}
