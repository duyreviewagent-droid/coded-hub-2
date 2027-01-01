// Leaves and grass: leafy trees, bushes, and thousands of grass blades that move in the wind.
import * as THREE from 'three';
import { rng } from './kit.js';
import { surface, clock, KIND } from './surface.js';
function leafTex() {
  const c = document.createElement('canvas'); c.width = c.height = 256; const x = c.getContext('2d'), r = rng(4); x.clearRect(0, 0, 256, 256);
  for (let i = 0; i < 74; i++) { const a = r() * 6.28, q = Math.sqrt(r()) * 98; x.save(); x.translate(128 + Math.cos(a) * q, 128 + Math.sin(a) * q); x.rotate(r() * 6.28); const s = 13 + r() * 12, v = 150 + r() * 105 | 0; x.fillStyle = `rgb(${v},${v},${v * .92 | 0})`; x.beginPath(); x.moveTo(0, -s); x.quadraticCurveTo(s * .8, -s * .2, 0, s); x.quadraticCurveTo(-s * .8, -s * .2, 0, -s); x.fill(); x.strokeStyle = 'rgba(60,60,50,.4)'; x.lineWidth = 1.3; x.beginPath(); x.moveTo(0, -s); x.lineTo(0, s); x.stroke(); x.restore(); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const wind = (m, amt, near) => { m.onBeforeCompile = s => { s.uniforms.uClock = clock; s.vertexShader = 'uniform float uClock;\n' + s.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
  { vec4 wp = vec4(0.,0.,0.,1.);\n#ifdef USE_INSTANCING\n wp = instanceMatrix * wp;\n#endif\n wp = modelMatrix * wp; float w = sin(uClock * 1.7 + wp.x * .35 + wp.z * .27 + position.x) + .5 * sin(uClock * 3.9 + wp.x * .9 + position.y); transformed.x += w * ${amt}; transformed.z += w * ${amt} * .5; ${near ? 'transformed *= smoothstep(4., 9., distance(wp.xyz, cameraPosition));' : ''} }`); }; m.customProgramCacheKey = () => 'wind' + amt; return m; };
let LM = null; const leafMat = () => LM ||= wind(new THREE.MeshStandardMaterial({ map: leafTex(), vertexColors: true, alphaTest: .42, side: THREE.DoubleSide, roughness: .8 }), '.03 * smoothstep(1., 7., position.y)');
const geos = new Map();
function crown(key, blobs, per, size) {   // cards of leaves around a few round shapes, lit as if each shape was one soft ball
  if (geos.has(key)) return geos.get(key); const r = rng('leaf' + key), P = [], N = [], C = [], T = [], c = new THREE.Vector3(), d = new THREE.Vector3(), u = new THREE.Vector3(), v = new THREE.Vector3(), n = new THREE.Vector3();
  for (const [bx, by, bz, R] of blobs) for (let i = 0; i < per * R * R; i++) {
    const a = r() * 6.283, h = r() * 2 - 1, q = Math.sqrt(1 - h * h); d.set(Math.cos(a) * q, h, Math.sin(a) * q); const k = R * (.55 + .5 * Math.cbrt(r())); c.set(bx, by, bz).addScaledVector(d, k); n.copy(d).add(v.set(r() - .5, r() - .5, r() - .5).multiplyScalar(1.3)).normalize(); u.set(-n.z, 0, n.x); if (u.lengthSq() < .01) u.set(1, 0, 0); u.normalize(); v.crossVectors(n, u); const s = size * (.75 + r() * .5), t = r() * 6.28, cs = Math.cos(t) * s, sn = Math.sin(t) * s, dark = (.42 + .58 * Math.min(1, k / R)) * (.8 + r() * .3) * (.78 + .22 * (h + 1) / 2), w = r();
    for (const [i2, j] of [[-1, -1], [1, -1], [1, 1], [-1, -1], [1, 1], [-1, 1]]) { const x = i2 * cs - j * sn, y = i2 * sn + j * cs; P.push(c.x + u.x * x + v.x * y, c.y + u.y * x + v.y * y, c.z + u.z * x + v.z * y); N.push(d.x, d.y * .8 + .3, d.z); T.push(i2 * .5 + .5, j * .5 + .5); C.push(dark * (.9 + w * .35), dark, dark * (.75 + w * .2)); }
  }
  const g = new THREE.BufferGeometry(); for (const [k, a, s] of [['position', P, 3], ['normal', N, 3], ['color', C, 3], ['uv', T, 2]]) g.setAttribute(k, new THREE.Float32BufferAttribute(a, s)); geos.set(key, g); return g;
}
const mats = new Map(), tinted = c => { if (!mats.has(c)) { const m = leafMat().clone(); m.color.set(c); wind(m, '.03 * smoothstep(1., 7., position.y)'); mats.set(c, m); } return mats.get(c); };
let bark = null; const barkMat = () => bark ||= surface(new THREE.MeshStandardMaterial({ color: '#6d5440' }), 'bark');
const GREEN = ['#86b84a', '#97c44f', '#74ab4c', '#a5c452', '#7db257'];
function trunk(k) { const key = 'trunk' + k; if (geos.has(key)) return geos.get(key); const g = new THREE.CylinderGeometry(.3, .62, 5.6, 10, 5); g.translate(0, 2.8, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const y = p.getY(i), f = y < .6 ? 1 + (.6 - y) * .7 : 1; p.setXYZ(i, p.getX(i) * f + Math.sin(y * .9 + k) * .16, y, p.getZ(i) * f + Math.cos(y * .7 + k * 2) * .14); } g.computeVertexNormals(); geos.set(key, g); return g; }
function limb(k) { const key = 'limb' + k; if (geos.has(key)) return geos.get(key); const g = new THREE.CylinderGeometry(.1, .24, 3.4, 7); g.translate(0, 1.7, 0); geos.set(key, g); return g; }
export function tree(s = 1, seed = 0, color) {
  const r = rng('tree' + seed), k = seed % 5, g = new THREE.Group(), add = (geo, mat) => { const m = new THREE.Mesh(geo, mat); m.castShadow = m.receiveShadow = true; g.add(m); return m; }; add(trunk(k), barkMat()); for (let i = 0; i < 3; i++) { const b = add(limb(0), barkMat()); b.position.set(0, 3.3 + i * .6, 0); b.rotation.set(0, i * 2.2 + k, .75, 'YXZ'); }
  const q = rng('crown' + k), bl = [[0, 7.2, 0, 2.5]]; for (let i = 0; i < 5; i++) { const a = i * 1.26 + q(); bl.push([Math.cos(a) * 1.9, 5.7 + q() * 1.7, Math.sin(a) * 1.9, 1.5 + q() * .6]); } add(crown('tree' + k, bl, 15, .85), tinted(color || GREEN[seed % 5])); g.scale.setScalar(s * (.9 + r() * .25)); g.rotation.y = r() * 6; return g;
}
export function bush(x, y, z, R, c, seed = 0) { const k = seed % 3, m = new THREE.Mesh(crown('bush' + k, [[0, .5, 0, .9], [.6, .35, .1, .6], [-.5, .3, .3, .6]], 60, .34), tinted(c || GREEN[seed % 5])); m.position.set(x, y, z); m.scale.setScalar(R); m.rotation.y = seed; m.castShadow = m.receiveShadow = true; return m; }
let blade = null, gm = null; const small = navigator.maxTouchPoints > 1;
// ok(x,z) says where grass may grow
export function grass(ok, o = {}) {
  if (!blade) { const P = [], N = [], C = [], r = rng(8); for (let i = 0; i < 7; i++) { const a = r() * 6.28, d = r() * .26, x = Math.cos(a) * d, z = Math.sin(a) * d, f = r() * 6.28, w = .035 + r() * .025, h = .42 + r() * .5, l = (r() - .3) * .4, cx = Math.cos(f), sz = Math.sin(f); const p = [[x - cx * w, 0, z - sz * w, .3], [x + cx * w, 0, z + sz * w, .3], [x - cx * w * .7 - sz * l * .3, h * .55, z - sz * w * .7 + cx * l * .3, .8], [x + cx * w * .7 - sz * l * .3, h * .55, z + sz * w * .7 + cx * l * .3, .8], [x - sz * l, h, z + cx * l, 1.25]]; for (const q of [0, 1, 2, 2, 1, 3, 2, 3, 4]) { P.push(p[q][0], p[q][1], p[q][2]); N.push(sz * .15, 1, -cx * .15); const v = p[q][3]; C.push(v, v, v * .9); } } blade = new THREE.BufferGeometry(); blade.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); blade.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); blade.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); gm = wind(new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: .75 }), '.09 * position.y * position.y', 1); }
  const n = (o.n || 26000) * (small ? .35 : 1) | 0, m = new THREE.InstancedMesh(blade, gm, n), M = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color(), r = rng('grass'); let i = 0;
  for (let t = 0; t < n * 4 && i < n; t++) { const f = Math.pow(r(), 1.5), x = (r() - .5) * (40 + f * 90), z = 24 - Math.pow(r(), .8) * 78; if (!ok(x, z)) continue; const k = (.75 + r() * .8) * (o.tall || 1) * (small ? 1.35 : 1); M.compose(p.set(x, -.08, z), q.setFromAxisAngle(up, r() * 6.28), s.set(k * 1.25, k, k * 1.25)); m.setMatrixAt(i, M); c.set(o.color || '#6f9a3c').offsetHSL((r() - .5) * .05, (r() - .5) * .14, (r() - .5) * .1); m.setColorAt(i++, c); }
  m.count = i; m.receiveShadow = true; m.frustumCulled = false; return m;
}
