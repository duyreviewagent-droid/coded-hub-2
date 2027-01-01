// Scalar helpers, deterministic RNG, gradient noise, and small three.js geometry helpers.
import * as THREE from '../three/three.module.js';

export const PI = Math.PI;
export function smoothstep(e0, e1, x) { const t = Math.min(Math.max((x - e0) / (e1 - e0), 0), 1); return t * t * (3 - 2 * t); }
export const mixf = (a, b, t) => a + (b - a) * t;
export const clampf = (x, a, b) => Math.min(Math.max(x, a), b);
export const mix3 = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const mul3 = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export function wrapAngle(d) { while (d > PI) d -= 2 * PI; while (d < -PI) d += 2 * PI; return d; }
export const v3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
export const dist2 = (ax, az, bx, bz) => Math.hypot(ax - bx, az - bz);

// Deterministic RNG: SplitMix64, bit-exact with Util.swift's RNG so every seeded layout matches the Mac.
const M64 = (1n << 64n) - 1n;
export class RNG {
  constructor(seed) { this.s = BigInt.asUintN(64, BigInt(Math.trunc(Number(seed)))); }
  next() {
    this.s = (this.s + 0x9E3779B97F4A7C15n) & M64;
    let z = this.s;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M64;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M64;
    return z ^ (z >> 31n);
  }
  float() { return Number(this.next() >> 40n) / 16777216; }
  range(a, b) { return a + (b - a) * this.float(); }
  chance(p) { return this.float() < p; }
  int(n) { return Number(this.next() % BigInt(n)); }
}

// ---- Gradient noise (ported from Util.swift) ----
function hash(x, y, seed) {
  let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(seed, 1442695041)) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return (h ^ (h >>> 16)) >>> 0;
}
function grad(h, x, y) {
  switch (h & 7) {
    case 0: return x + y; case 1: return -x + y; case 2: return x - y; case 3: return -x - y;
    case 4: return x * 1.4; case 5: return -x * 1.4; case 6: return y * 1.4; default: return -y * 1.4;
  }
}
const fade = t => t * t * t * (t * (t * 6 - 15) + 10);
const wrapI = (a, p) => { const m = a % p; return m < 0 ? m + p : m; };

export const Noise = {
  perlin(x, y, seed = 1) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const u = fade(xf), v = fade(yf);
    const a = grad(hash(xi, yi, seed), xf, yf), b = grad(hash(xi + 1, yi, seed), xf - 1, yf);
    const c = grad(hash(xi, yi + 1, seed), xf, yf - 1), d = grad(hash(xi + 1, yi + 1, seed), xf - 1, yf - 1);
    return mixf(mixf(a, b, u), mixf(c, d, u), v) * 0.75;
  },
  fbm(x, y, octaves, seed = 1) {
    let sum = 0, amp = 1, f = 1, norm = 0;
    for (let i = 0; i < octaves; i++) { sum += amp * Noise.perlin(x * f, y * f, seed + i * 17); norm += amp; amp *= 0.5; f *= 2.03; }
    return sum / norm;
  },
  tperlin(x, y, period, seed = 1) {
    const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
    const ix = wrapI(xi, period), iy = wrapI(yi, period), ix1 = wrapI(ix + 1, period), iy1 = wrapI(iy + 1, period);
    const u = fade(xf), v = fade(yf);
    const a = grad(hash(ix, iy, seed), xf, yf), b = grad(hash(ix1, iy, seed), xf - 1, yf);
    const c = grad(hash(ix, iy1, seed), xf, yf - 1), d = grad(hash(ix1, iy1, seed), xf - 1, yf - 1);
    return mixf(mixf(a, b, u), mixf(c, d, u), v) * 0.75;
  },
  tfbm(u, v, freq, octaves, seed = 1, gain = 0.5) {
    let sum = 0, amp = 1, norm = 0, f = freq;
    for (let i = 0; i < octaves; i++) { sum += amp * Noise.tperlin(u * f, v * f, f, seed + i * 17); norm += amp; amp *= gain; f *= 2; }
    return sum / norm;
  },
  cell(x, y, seed = 7) { return (hash(x | 0, y | 0, seed) & 0xFFFF) / 65535; },
};

// ---- Geometry helpers mirroring SceneKit primitives ----
// SCNBox(w,h,l) == BoxGeometry(w,h,l). Faces get UVs scaled to keep `span` metres per texture repeat.
export function boxGeo(w, h, l, span = 1, vertical = false) {
  const g = new THREE.BoxGeometry(w, h, l);
  const uv = g.attributes.uv;
  // three face order: +x, -x, +y, -y, +z, -z (4 verts each)
  const dims = [[l, h], [l, h], [w, l], [w, l], [w, h], [w, h]];
  if (!span) return g;
  for (let f = 0; f < 6; f++) {
    const [fw, fh] = dims[f];
    const side = f < 2 || f > 3;
    for (let k = 0; k < 4; k++) {
      const i = f * 4 + k;
      let u = uv.getX(i), v = uv.getY(i);
      if (vertical && side) { const t = u; u = v * fh / span; v = t * fw / span; }
      else { u *= fw / span; v *= fh / span; }
      uv.setXY(i, u, v);
    }
  }
  return g;
}
// SCNCylinder along Y.
export const cylGeo = (r, h, seg = 32) => new THREE.CylinderGeometry(r, r, h, seg);
// SCNCone(topRadius, bottomRadius, height)
export const coneGeo = (rt, rb, h, seg = 24) => new THREE.CylinderGeometry(Math.max(rt, 0.0001), rb, h, seg);
// SCNTorus lies flat in XZ.
export function torusGeo(ring, pipe, rs = 32, ps = 12) { const g = new THREE.TorusGeometry(ring, pipe, ps, rs); g.rotateX(PI / 2); return g; }
// SCNCapsule height includes the caps.
export const capsuleGeo = (r, h, seg = 12) => new THREE.CapsuleGeometry(r, Math.max(0.0001, h - 2 * r), 4, seg);
// SCNSphere
export const sphereGeo = (r, seg = 24) => new THREE.SphereGeometry(r, seg, Math.max(6, seg >> 1));
// SCNTube: open cylinder with thickness, along Y.
export function tubeGeo(inner, outer, h, seg = 32) {
  const pts = [new THREE.Vector2(inner, -h / 2), new THREE.Vector2(outer, -h / 2), new THREE.Vector2(outer, h / 2), new THREE.Vector2(inner, h / 2), new THREE.Vector2(inner, -h / 2)];
  const g = new THREE.LatheGeometry(pts, seg);
  g.computeVertexNormals();
  return g;
}
// SCNShape: path in XY extruded along Z, centred on z = 0.
export function shapeGeo(shape, depth, bevel = 0) {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 1, curveSegments: 16 });
  g.translate(0, 0, -depth / 2);
  return g;
}
export function mesh(geo, mat, parent, pos, rot, scale) {
  const m = new THREE.Mesh(geo, mat);
  if (pos) m.position.set(pos[0], pos[1], pos[2]);
  if (rot) m.rotation.set(rot[0], rot[1], rot[2]);
  if (scale) { if (typeof scale === 'number') m.scale.setScalar(scale); else m.scale.set(scale[0], scale[1], scale[2]); }
  if (parent) parent.add(m);
  return m;
}
export function node(parent, pos) { const n = new THREE.Object3D(); if (pos) n.position.set(pos[0], pos[1], pos[2]); if (parent) parent.add(n); return n; }

// Rotate an object so its local `front` axis points at a world target (SceneKit simdLook).
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion();
export function lookAlongY(obj, a, b) {
  // orient a Y-aligned cylinder from a to b (both local to parent)
  const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  const len = d.length();
  obj.position.set((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2);
  obj.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  return len;
}

// Merge static meshes (world-space) by material to keep draw calls low.
export function mergeStatic(root, scene) {
  root.updateMatrixWorld(true);
  const groups = new Map();
  const keep = [];
  root.traverse(o => {
    if (!o.isMesh || o.userData.dynamic || Array.isArray(o.material) || o.isSkinnedMesh) return;
    let p = o.parent, dyn = false;
    while (p && p !== root) { if (p.userData.dynamic) { dyn = true; break; } p = p.parent; }
    if (dyn) return;
    const key = o.material.uuid + (o.castShadow ? 's' : 'n') + (o.receiveShadow ? 'r' : 'x');
    if (!groups.has(key)) groups.set(key, { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, list: [] });
    groups.get(key).list.push(o);
  });
  const out = new THREE.Group();
  for (const g of groups.values()) {
    const geos = [];
    for (const o of g.list) {
      let geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
      if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(geo.attributes.position.count * 2), 2));
      if (!geo.attributes.normal) geo.computeVertexNormals();
      for (const k of Object.keys(geo.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') geo.deleteAttribute(k);
      geo.applyMatrix4(o.matrixWorld);
      geos.push(geo);
      keep.push(o);
    }
    let count = 0;
    for (const geo of geos) count += geo.attributes.position.count;
    const pos = new Float32Array(count * 3), nrm = new Float32Array(count * 3), uv = new Float32Array(count * 2);
    let off = 0;
    for (const geo of geos) {
      pos.set(geo.attributes.position.array, off * 3);
      nrm.set(geo.attributes.normal.array, off * 3);
      uv.set(geo.attributes.uv.array, off * 2);
      off += geo.attributes.position.count;
      geo.dispose();
    }
    const merged = new THREE.BufferGeometry();
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
    merged.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, g.mat);
    m.castShadow = g.cast; m.receiveShadow = g.recv;
    out.add(m);
  }
  for (const o of keep) o.parent && o.parent.remove(o);
  scene.add(out);
  return out;
}
