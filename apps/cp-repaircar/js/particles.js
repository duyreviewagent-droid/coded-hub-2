// Smoke, steam, dust, sparks, flames and debris: two point clouds (soft alpha + additive glow) and a few expanding rings.
import * as THREE from 'three';

function smokeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d');
  for (let i = 0; i < 26; i++) {
    const r = 18 + Math.random() * 30, px = 64 + (Math.random() - 0.5) * 46, py = 64 + (Math.random() - 0.5) * 46;
    const g = x.createRadialGradient(px, py, 0, px, py, r);
    g.addColorStop(0, 'rgba(255,255,255,0.22)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, 128, 128);
  }
  const t = new THREE.CanvasTexture(c); return t;
}

class Cloud {
  constructor(scene, max, additive, tex) {
    this.max = max; this.n = 0;
    this.p = new Float32Array(max * 3); this.v = new Float32Array(max * 3); this.c = new Float32Array(max * 3);
    this.life = new Float32Array(max); this.age = new Float32Array(max); this.size = new Float32Array(max); this.grow = new Float32Array(max);
    this.alpha = new Float32Array(max); this.a0 = new Float32Array(max); this.grav = new Float32Array(max); this.drag = new Float32Array(max);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.p, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.c, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('size', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    const m = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: 600 }, fogColor: { value: new THREE.Color(0xb9c4cf) } },
      vertexShader: `attribute float size; attribute float alpha; attribute vec3 color; varying float vA; varying vec3 vC; uniform float scale;
        void main(){ vA = alpha; vC = color; vec4 mv = modelViewMatrix * vec4(position,1.0); gl_PointSize = size * scale / max(0.1, -mv.z); gl_Position = projectionMatrix * mv; }`,
      fragmentShader: additive
        ? `varying float vA; varying vec3 vC; void main(){ vec2 d = gl_PointCoord - 0.5; float r = length(d); float a = smoothstep(0.5, 0.0, r); gl_FragColor = vec4(vC * a * vA, 1.0); }`
        : `uniform sampler2D map; varying float vA; varying vec3 vC; void main(){ vec4 t = texture2D(map, gl_PointCoord); gl_FragColor = vec4(vC, t.a * vA * 3.0); }`,
      transparent: true, depthWrite: false, blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    this.points = new THREE.Points(g, m); this.points.frustumCulled = false;
    this.points.renderOrder = additive ? 4 : 3;
    scene.add(this.points);
  }
  emit(pos, vel, color, size, grow, life, alpha, grav = 0, drag = 1) {
    let i = this.n < this.max ? this.n++ : Math.floor(Math.random() * this.max);
    this.p.set([pos.x, pos.y, pos.z], i * 3); this.v.set([vel.x, vel.y, vel.z], i * 3);
    const c = new THREE.Color(color); this.c.set([c.r, c.g, c.b], i * 3);
    this.size[i] = size; this.grow[i] = grow; this.life[i] = life; this.age[i] = 0; this.a0[i] = alpha; this.alpha[i] = alpha; this.grav[i] = grav; this.drag[i] = drag;
  }
  update(dt) {
    for (let i = 0; i < this.n; i++) {
      this.age[i] += dt;
      if (this.age[i] >= this.life[i]) {      // swap-remove
        const j = --this.n;
        if (i !== j) {
          for (const arr of [this.p, this.v, this.c]) { arr[i * 3] = arr[j * 3]; arr[i * 3 + 1] = arr[j * 3 + 1]; arr[i * 3 + 2] = arr[j * 3 + 2]; }
          for (const arr of [this.life, this.age, this.size, this.grow, this.alpha, this.a0, this.grav, this.drag]) arr[i] = arr[j];
          i--;
        }
        continue;
      }
      const k = Math.exp(-this.drag[i] * dt);
      this.v[i * 3] *= k; this.v[i * 3 + 1] = this.v[i * 3 + 1] * k - this.grav[i] * dt; this.v[i * 3 + 2] *= k;
      this.p[i * 3] += this.v[i * 3] * dt; this.p[i * 3 + 1] += this.v[i * 3 + 1] * dt; this.p[i * 3 + 2] += this.v[i * 3 + 2] * dt;
      this.size[i] += this.grow[i] * dt;
      const u = this.age[i] / this.life[i];
      this.alpha[i] = this.a0[i] * Math.min(1, u * 8) * (1 - u) * (1 - u);
    }
    const g = this.points.geometry;
    g.setDrawRange(0, this.n);
    for (const k of ['position', 'color', 'size', 'alpha']) g.attributes[k].needsUpdate = true;
  }
}

export class Particles {
  constructor(scene) {
    this.scene = scene;
    this.smoke = new Cloud(scene, 1400, false, smokeTexture());
    this.glow = new Cloud(scene, 600, true, null);
    this.rings = [];
  }
  puff(pos, color, alpha = 0.5, size = 0.9) {
    const r = () => (Math.random() - 0.5);
    this.smoke.emit(pos, { x: r() * 0.6, y: 0.5 + Math.random() * 0.5, z: r() * 0.6 }, color, size * (0.6 + Math.random() * 0.5), size * 1.6, 1.6 + Math.random() * 1.4, alpha, -0.15, 0.8);
  }
  flame(pos) {
    for (let i = 0; i < 26; i++) this.glow.emit(pos, { x: (Math.random() - 0.5) * 2, y: Math.random() * 1.2, z: (Math.random() - 0.5) * 2 }, i % 3 ? 0xff7a20 : 0xffd27a, 0.5 + Math.random() * 0.6, -0.6, 0.18 + Math.random() * 0.18, 2.2, 0, 3);
    for (let i = 0; i < 8; i++) this.puff(pos, 0x2a2a2a, 0.7, 1.2);
  }
  sparks(pos, k) {
    if (Math.random() > k * 0.9) return;
    for (let i = 0; i < 3; i++) this.glow.emit(pos, { x: (Math.random() - 0.5) * 7, y: Math.random() * 3, z: (Math.random() - 0.5) * 7 }, 0xffb050, 0.07, -0.05, 0.25 + Math.random() * 0.35, 3.0, 9.8, 0.5);
  }
  debris(pos, k) {
    for (let i = 0; i < 10 + k * 30; i++) this.smoke.emit(pos, { x: (Math.random() - 0.5) * 9 * k, y: 1 + Math.random() * 6 * k, z: (Math.random() - 0.5) * 9 * k }, Math.random() < 0.5 ? 0x5a4a3a : 0x8a7a64, 0.08 + Math.random() * 0.12, 0, 0.8 + Math.random() * 0.7, 1.2, 9.8, 0.3);
    for (let i = 0; i < 6 + k * 10; i++) this.puff(pos, 0x9c8e78, 0.4, 1.4);
  }
  ring(pos) {
    const m = new THREE.Mesh(new THREE.RingGeometry(0.8, 1.0, 48), new THREE.MeshBasicMaterial({ color: 0xc9a6ff, transparent: true, opacity: 0.6, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    m.rotation.x = -Math.PI / 2; m.position.copy(pos); this.scene.add(m); this.rings.push({ m, t: 0 });
  }
  update(dt, camera) {
    this.smoke.points.material.uniforms.scale.value = window.innerHeight * 0.9;
    this.glow.points.material.uniforms.scale.value = window.innerHeight * 0.9;
    this.smoke.update(dt); this.glow.update(dt);
    for (const r of this.rings) { r.t += dt; r.m.scale.setScalar(1 + r.t * 9); r.m.material.opacity = Math.max(0, 0.6 - r.t * 1.2); }
    this.rings = this.rings.filter(r => { if (r.t > 0.5) { this.scene.remove(r.m); return false; } return true; });
    void camera;
  }
}
