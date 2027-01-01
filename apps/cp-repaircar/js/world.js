// Builds the mountain: terrain, roads, rails, the plank bridge, the tunnel, the cave, the junkyard and the summit garage.
// Every solid thing also gets a Rapier collider, tagged with its surface so the tyres know how much grip they have.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { GRID, SURF, heightAt, fbm } from './course.js';

const texLoader = new THREE.TextureLoader();
const gltf = new GLTFLoader();
let maxAniso = 8;
const texCache = new Map();
export function tex(url, srgb = false, repeat = true) {
  const k = url + srgb;
  if (texCache.has(k)) return texCache.get(k);
  const t = texLoader.load(url);
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(k, t);
  return t;
}
const T = n => ({ d: tex(`assets/tex/${n}_diff.jpg`, true), n: tex(`assets/tex/${n}_nor.jpg`), a: tex(`assets/tex/${n}_arm.jpg`) });
export function pbr(n, o = {}) {
  let t = T(n);
  if (o.repeat) t = Object.fromEntries(Object.entries(t).map(([k, v]) => { const c = v.clone(); c.repeat.set(...o.repeat); c.needsUpdate = true; return [k, c]; }));
  return new THREE.MeshStandardMaterial({ map: t.d, normalMap: t.n, roughnessMap: t.a, aoMap: t.a, metalnessMap: o.metal ? t.a : null, metalness: o.metal ?? 0, roughness: o.rough ?? 1, color: o.color ?? 0xffffff, normalScale: new THREE.Vector2(o.ns ?? 1, o.ns ?? 1), envMapIntensity: o.env ?? 1, side: o.side ?? THREE.FrontSide });
}

const modelCache = new Map();
export function loadModel(name) {
  if (!modelCache.has(name)) modelCache.set(name, new Promise((res, rej) => gltf.load(`assets/models/${name}/${name}.gltf`, g => {
    g.scene.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; if (o.material.map) o.material.map.anisotropy = maxAniso; } });
    res(g.scene);
  }, undefined, rej)));
  return modelCache.get(name).then(s => s.clone(true));
}
export function loadCarModel() { return new Promise((res, rej) => gltf.load('assets/car/car.glb', g => res(g.scene), undefined, rej)); }
export function loadHDRI(renderer) {
  return new Promise(res => new RGBELoader().load('assets/hdri/kloofendal_48d_partly_cloudy_puresky.hdr', t => {
    t.mapping = THREE.EquirectangularReflectionMapping;
    const pm = new THREE.PMREMGenerator(renderer);
    const env = pm.fromEquirectangular(t).texture;
    res({ bg: t, env });
  }));
}

// ───────────────────────── the world ─────────────────────────
export class World {
  constructor({ scene, R, physics, renderer, road, cave, terrain }) {
    Object.assign(this, { scene, R, physics, road, cave, terrain });
    maxAniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.surfOf = new Map();         // collider handle -> surface name
    this.dark = [];                  // zones where daylight is shut out: {pts, r}
    this.dynamic = [];               // [mesh, body] pairs to sync every frame
    this.flicker = [];
    this.group = new THREE.Group(); scene.add(this.group);
  }
  collider(desc, surf, body = null) {
    const c = this.physics.createCollider(desc.setFriction(SURF[surf]?.mu ?? 0.6), body);
    this.surfOf.set(c.handle, surf);
    return c;
  }
  trimesh(pos, idx, surf) {
    return this.collider(this.R.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx)), surf);
  }
  box(cx, cy, cz, hx, hy, hz, q, surf) {
    const d = this.R.ColliderDesc.cuboid(hx, hy, hz).setTranslation(cx, cy, cz);
    if (q) d.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w });
    return this.collider(d, surf);
  }

  async build(progress = () => {}) {
    this.buildTerrain(); progress(0.35);
    this.buildRoads(); progress(0.45);
    this.buildRails();
    this.buildBridge();
    this.buildRamp();
    this.buildTunnel(); progress(0.55);
    this.buildCave();
    this.buildBounds();
    await this.buildJunkyard(); progress(0.7);
    await this.buildGarage(); progress(0.8);
    await this.buildScatter(); progress(0.9);
    this.buildSigns();
    this.buildCheckpoints();
  }
  // ── two checkpoint gates: posts, a striped banner, a lamp that turns green when you've reached it ──
  buildCheckpoints() {
    this.cps = [];
    for (const [k, label] of [['cp1', 'CHECKPOINT 1'], ['cp2', 'CHECKPOINT 2']]) {
      const p = this.road.marks[k].p, g = new THREE.Group();
      g.position.set(p.x, p.y, p.z); g.rotation.y = -Math.atan2(p.dz, p.dx) - Math.PI / 2;
      const steel = new THREE.MeshStandardMaterial({ color: 0xd9d4c8, metalness: 0.6, roughness: 0.45 });
      const half = p.w / 2 + 0.8;
      for (const x of [-half, half]) { const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 4.6, 12), steel); post.position.set(x, 2.3, 0); post.castShadow = true; g.add(post); }
      const banner = new THREE.Mesh(new THREE.BoxGeometry(half * 2, 0.8, 0.06), new THREE.MeshStandardMaterial({ map: signTexture(label, '#1a1a1a', '#f2b632', 1024, 128, 'bold 82px "Helvetica Neue", Arial'), roughness: 0.6 }));
      banner.position.y = 4.1; banner.castShadow = true; g.add(banner);
      const lampMat = new THREE.MeshStandardMaterial({ color: 0x331111, emissive: 0xff3a1c, emissiveIntensity: 1.5 });
      for (const x of [-half, half]) { const l = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), lampMat); l.position.set(x, 4.75, 0); g.add(l); }
      this.group.add(g);
      this.cps.push({ key: k, p, lampMat });
    }
  }
  setCheckpoint(n) {
    (this.cps || []).forEach((c, i) => { const on = i < n; c.lampMat.emissive.set(on ? 0x2dff6a : 0xff3a1c); c.lampMat.color.set(on ? 0x113311 : 0x331111); });
  }

  // ── terrain: one big mesh, rock on the steep bits, scree on the gentle ones, gravel along the road edges ──
  buildTerrain() {
    const { x0, z0, cell, nx, nz } = GRID, H = this.terrain;
    const pos = new Float32Array(nx * nz * 3), road = new Float32Array(nx * nz);
    for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
      const k = j * nx + i; pos[k * 3] = x0 + i * cell; pos[k * 3 + 1] = H.h[k]; pos[k * 3 + 2] = z0 + j * cell; road[k] = Math.min(30, H.nearD[k]);
    }
    const draw = [], coll = [];
    for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
      const c = j * (nx - 1) + i, a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
      if (H.hole[c]) continue;
      draw.push(a, d, b, b, d, e);
      if (!H.noCollide[c]) coll.push(a, d, b, b, d, e);
    }
    // normals once over the whole grid, then the mesh is cut into tiles so the camera and the shadow pass can cull them
    const full = new THREE.BufferGeometry();
    full.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    full.setIndex(draw); full.computeVertexNormals();
    const posA = full.attributes.position, nrmA = full.attributes.normal, roadA = new THREE.BufferAttribute(road, 1);
    const mat = terrainMaterial(), TILE = 48;
    for (let tj = 0; tj < nz - 1; tj += TILE) for (let ti = 0; ti < nx - 1; ti += TILE) {
      const idx = []; let lo = 1e9, hi = -1e9;
      for (let j = tj; j < Math.min(nz - 1, tj + TILE); j++) for (let i = ti; i < Math.min(nx - 1, ti + TILE); i++) {
        if (H.hole[j * (nx - 1) + i]) continue;
        const a = j * nx + i, b = a + 1, d = a + nx, e = d + 1;
        idx.push(a, d, b, b, d, e);
        lo = Math.min(lo, H.h[a], H.h[e]); hi = Math.max(hi, H.h[a], H.h[e]);
      }
      if (!idx.length) continue;
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', posA); g.setAttribute('normal', nrmA); g.setAttribute('aRoad', roadA);
      g.setIndex(idx);
      const cx = x0 + (ti + TILE / 2) * cell, cz = z0 + (tj + TILE / 2) * cell;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(cx, (lo + hi) / 2, cz), Math.hypot(TILE * cell * 0.75, (hi - lo) / 2 + 4));
      g.boundingBox = new THREE.Box3(new THREE.Vector3(cx - TILE * cell / 2, lo - 4, cz - TILE * cell / 2), new THREE.Vector3(cx + TILE * cell / 2, hi + 4, cz + TILE * cell / 2));
      const mesh = new THREE.Mesh(g, mat);
      mesh.receiveShadow = true; mesh.castShadow = true;
      this.group.add(mesh);
    }
    this.trimesh(pos, coll, 'terrain');
  }

  // ── road ribbons, one per stretch of the same surface ──
  buildRoads() {
    const pts = this.road.pts;
    const runs = [];
    let cur = null;
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      const skip = p.bridge || p.gap || p.ramp;
      const key = skip ? null : p.surf;
      if (!cur || cur.key !== key) { if (cur) { cur.to = i; runs.push(cur); } cur = { key, from: i }; }
    }
    cur.to = pts.length - 1; runs.push(cur);
    const mats = {
      asphalt: pbr('asphalt_02', { ns: 0.8 }), gravel: pbr('gravel_road', { ns: 1.2 }), dirt: pbr('rocky_trail', { ns: 1.2 }),
      concrete: pbr('concrete_floor_worn_001', { ns: 0.8 }),
    };
    for (const m of Object.values(mats)) m.vertexColors = true;
    this.lines = [];
    for (const r of runs) {
      if (!r.key) continue;
      const seg = pts.slice(r.from, Math.min(pts.length, r.to + 1));
      const tile = r.key === 'asphalt' || r.key === 'concrete' ? 5 : 3;
      const { geo, pos, idx } = ribbon(seg, { tile, skirt: 0.45 });
      const mesh = new THREE.Mesh(geo, mats[r.key]);
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.trimesh(pos, idx, r.key);
      if (r.key === 'asphalt' || r.key === 'concrete') this.lines.push(seg);
    }
    this.buildLines();
  }
  buildLines() {
    // worn paint: dashed yellow centre line + white edge lines, slightly sunk into the road texture with polygon offset
    const mk = (color) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, transparent: true, opacity: 0.78, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2, map: tex('assets/tex/concrete_floor_worn_001_diff.jpg', true) });
    const yellow = mk(0xd8b24a), white = mk(0xd9d6cc);
    const Y = [], W = [];
    for (const seg of this.lines) for (let i = 0; i < seg.length - 1; i++) {
      const p = seg[i], q = seg[i + 1];
      if (p.summit || p.tunnel && (i % 9 > 2)) continue;
      if (p.s % 9 < 3.2 && !p.hp && !p.summit) quad(Y, p, q, 0, 0.12);
      if (p.s % 23 < 21) { quad(W, p, q, p.w / 2 - 0.3, 0.1); quad(W, p, q, -(p.w / 2 - 0.3), 0.1); }
    }
    for (const [arr, mat] of [[Y, yellow], [W, white]]) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(arr.flatMap(v => v.p), 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(arr.flatMap(v => v.uv), 2));
      g.computeVertexNormals();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; this.group.add(m);
    }
    function quad(out, p, q, off, hw) {
      const P = (s, side) => [s.x + s.nx * (off + side * hw), s.y + 0.012, s.z + s.nz * (off + side * hw)];
      const a = P(p, -1), b = P(p, 1), c = P(q, -1), d = P(q, 1);
      const u = (x, z) => [x * 0.3, z * 0.3];
      out.push({ p: a, uv: u(a[0], a[2]) }, { p: c, uv: u(c[0], c[2]) }, { p: b, uv: u(b[0], b[2]) }, { p: b, uv: u(b[0], b[2]) }, { p: c, uv: u(c[0], c[2]) }, { p: d, uv: u(d[0], d[2]) });
    }
  }

  // ── galvanised W-beam guardrails on the downhill side ──
  buildRails() {
    const pts = this.road.pts;
    const steel = new THREE.MeshStandardMaterial({ color: 0xa9adb0, metalness: 0.85, roughness: 0.42, roughnessMap: tex('assets/tex/rusty_metal_02_arm.jpg'), envMapIntensity: 1, side: THREE.DoubleSide });
    const postMat = new THREE.MeshStandardMaterial({ color: 0x8e9295, metalness: 0.8, roughness: 0.55 });
    const posts = [], beam = [];
    let run = [];
    const flush = () => { if (run.length > 3) beam.push(run); run = []; };
    for (let i = 0; i < pts.length - 1; i++) {
      const p = pts[i];
      if (!p.rail || p.tunnel) { flush(); continue; }
      run.push(p);
    }
    flush();
    for (const r of beam) {
      const side = r[0].outer, off = r[0].w / 2 + 0.55;
      const prof = [[-0.02, 0.48], [0.07, 0.55], [0.0, 0.62], [0.07, 0.69], [-0.02, 0.76]];
      const P = [], I = [], N = r.length;
      for (const p of r) for (const [o, y] of prof) {
        const lat = side * (off + o);
        P.push(p.x + p.nx * lat, p.y + y, p.z + p.nz * lat);
      }
      for (let k = 0; k < N - 1; k++) for (let m = 0; m < prof.length - 1; m++) {
        const a = k * prof.length + m, b = a + 1, c = a + prof.length, d = c + 1;
        I.push(a, c, b, b, c, d);
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setIndex(I); g.computeVertexNormals();
      const uv = []; for (let k = 0; k < N; k++) for (let m = 0; m < prof.length; m++) uv.push(k * 0.5, m * 0.2);
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      const mesh = new THREE.Mesh(g, steel); mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh);
      for (let k = 0; k < N; k += 2) {
        const p = r[k], lat = side * (off + 0.12);
        posts.push(new THREE.Vector3(p.x + p.nx * lat, p.y, p.z + p.nz * lat));
      }
      // collider: short thin boxes following the beam
      for (let k = 0; k < N - 1; k += 2) {
        const p = r[k], q = r[Math.min(N - 1, k + 2)];
        const lat = side * (off + 0.05);
        const ax = p.x + p.nx * lat, az = p.z + p.nz * lat, bx = q.x + q.nx * lat, bz = q.z + q.nz * lat;
        const len = Math.hypot(bx - ax, bz - az), yaw = Math.atan2(bz - az, bx - ax);
        const qq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
        this.box((ax + bx) / 2, (p.y + q.y) / 2 + 0.45, (az + bz) / 2, len / 2 + 0.05, 0.45, 0.08, qq, 'metal');
      }
    }
    const pg = new THREE.BoxGeometry(0.1, 0.8, 0.15); pg.translate(0, 0.4, 0);
    const im = new THREE.InstancedMesh(pg, postMat, posts.length);
    posts.forEach((p, k) => im.setMatrixAt(k, new THREE.Matrix4().makeTranslation(p.x, p.y - 0.1, p.z)));
    im.castShadow = true; im.receiveShadow = true; this.group.add(im);
  }

  // ── the plank bridge: 3 m wide, no rails, a few planks missing ──
  buildBridge() {
    const b = this.road.pts.filter(p => p.bridge);
    if (!b.length) return;
    const a = b[0], e = b[b.length - 1];
    const dir = new THREE.Vector3(a.dx, 0, a.dz), yaw = Math.atan2(a.dz, a.dx);
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
    const len = Math.hypot(e.x - a.x, e.z - a.z) + 1.0, W = a.w;
    const wood = pbr('weathered_planks', { ns: 1.1 });
    const plankGeo = new THREE.BoxGeometry(0.24, 0.07, W + 0.3);
    const missing = new Set([31, 32, 58, 77, 78, 79, 112, 128]);    // gaps you can drop a wheel into
    const n = Math.floor(len / 0.27);
    const planks = new THREE.InstancedMesh(plankGeo, wood, n);
    let k = 0;
    for (let i = 0; i < n; i++) {
      const t = i * 0.27 + 0.13 - 0.5;
      const cx = a.x + dir.x * t, cz = a.z + dir.z * t, y = a.y - 0.035;
      const wob = (fbm(i * 0.7, 3.1) * 0.03);
      const m = new THREE.Matrix4().compose(new THREE.Vector3(cx, y + wob * 0.3, cz), q.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(wob, 0, wob * 0.5))), new THREE.Vector3(1, 1, 1 + fbm(i, 9) * 0.08));
      if (missing.has(i)) continue;
      planks.setMatrixAt(k++, m);
      this.box(cx, y, cz, 0.12, 0.035, W / 2 + 0.15, q, 'planks');
    }
    planks.count = k; planks.castShadow = true; planks.receiveShadow = true; this.group.add(planks);
    // stringers + trestles down into the ravine
    const timber = pbr('weathered_planks', { color: 0x9a8d7c });
    for (const side of [-1, 1]) {
      const g = new THREE.BoxGeometry(len, 0.3, 0.22);
      const m = new THREE.Mesh(g, timber); m.castShadow = true;
      m.position.set((a.x + e.x) / 2 + a.nx * side * (W / 2 - 0.2), a.y - 0.22, (a.z + e.z) / 2 + a.nz * side * (W / 2 - 0.2));
      m.quaternion.copy(q); this.group.add(m);
    }
    for (let t = 6; t < len - 4; t += 8) {
      const cx = a.x + dir.x * t, cz = a.z + dir.z * t;
      const ground = heightAt(this.terrain, cx, cz);
      const hgt = a.y - 0.35 - ground + 1;
      if (hgt < 1) continue;
      for (const side of [-1, 1]) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.28, hgt, 0.28), timber);
        m.position.set(cx + a.nx * side * (W / 2 - 0.1), ground - 1 + hgt / 2, cz + a.nz * side * (W / 2 - 0.1));
        m.rotation.set(side * 0.06 * a.nx, 0, side * 0.06 * a.nz); m.castShadow = true; this.group.add(m);
      }
      const x = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, W + 0.4), timber);
      x.position.set(cx, a.y - 0.55, cz); x.quaternion.copy(q); this.group.add(x);
    }
  }

  // ── the jump: a plank kicker, then nothing, then the landing ──
  buildRamp() {
    const r = this.road.pts.filter(p => p.ramp);
    if (!r.length) return;
    const a = r[0], e = this.road.pts[this.road.pts.indexOf(r[r.length - 1]) + 1];
    const len = Math.hypot(e.x - a.x, e.z - a.z), rise = e.y - a.y, W = a.w;
    const pitch = Math.atan2(rise, len), yaw = Math.atan2(a.dz, a.dx);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, -yaw, pitch, 'YXZ'));
    const g = new THREE.BoxGeometry(Math.hypot(len, rise) + 0.2, 0.25, W);
    const wood = pbr('weathered_planks', { color: 0xb0a090 });
    const m = new THREE.Mesh(g, wood); m.castShadow = m.receiveShadow = true;
    const off = new THREE.Vector3(0, -0.125, 0).applyQuaternion(q);
    m.position.set((a.x + e.x) / 2 + off.x, (a.y + e.y) / 2 + off.y, (a.z + e.z) / 2 + off.z); m.quaternion.copy(q); this.group.add(m);
    this.box(m.position.x, m.position.y, m.position.z, (Math.hypot(len, rise) + 0.2) / 2, 0.125, W / 2, q, 'planks');
    // a stack of oil drums holding the kicker up
    loadModel('barrel_03').then(b => {
      for (let i = 0; i < 4; i++) {
        const c = b.clone(); const t = 0.35 + i * 0.2;
        c.position.set(a.x + (e.x - a.x) * t + a.nx * (i % 2 ? 1 : -1) * 1.0, heightAt(this.terrain, a.x, a.z) - 0.1, a.z + (e.z - a.z) * t + a.nz * (i % 2 ? 1 : -1) * 1.0);
        c.scale.setScalar(0.9); this.group.add(c);
      }
    });
  }

  // ── tunnel: an old unlit bore through the outcrop, with a couple of dying emergency lamps ──
  buildTunnel() {
    const t = this.road.pts.filter(p => p.tunnel);
    if (!t.length) return;
    const ext = 3;
    const i0 = this.road.pts.indexOf(t[0]), i1 = this.road.pts.indexOf(t[t.length - 1]);
    const seg = this.road.pts.slice(i0 - ext, i1 + ext + 1);
    const W = 4.6, Hh = 5.6;
    const prof = archProfile(W, Hh, 16);
    const mat = pbr('rock_face', { color: 0x8a8580, side: THREE.DoubleSide, env: 0.15 });
    const { geo, pos, idx } = tube(seg, prof, 0.06, 4);
    const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.castShadow = true;
    mat.shadowSide = THREE.DoubleSide;
    this.group.add(mesh);
    this.trimesh(pos, idx, 'concrete');
    const { geo: fg, pos: fp, idx: fi } = ribbon(seg.map(p => ({ ...p, w: W * 2 - 0.1, y: p.y - 0.03 })), { tile: 4, skirt: 0 });
    const floor = new THREE.Mesh(fg, pbr('gravel_road', { color: 0x777064 })); floor.receiveShadow = true; this.group.add(floor);
    this.trimesh(fp, fi, 'gravel');
    this.dark.push({ pts: seg, r: W + 0.5, inset: 4 });
    // portals: concrete headwalls with an arch cut-out
    const conc = pbr('concrete_floor_worn_001', { color: 0xb8b2a8, repeat: [0.3, 0.3] });
    for (const [p, sgn] of [[seg[0], 1], [seg[seg.length - 1], -1]]) this.portal(p, sgn, W, Hh, conc);
    // emergency lamps: red, dim, two of them flicker
    for (const f of [0.3, 0.68]) {
      const p = seg[Math.floor(seg.length * f)];
      const side = -p.outer;
      const L = new THREE.PointLight(0xff3a1c, 6, 22, 1.6);
      L.position.set(p.x + p.nx * side * (W - 0.4), p.y + 3.6, p.z + p.nz * side * (W - 0.4));
      this.group.add(L);
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.08, 8, 6), new THREE.MeshBasicMaterial({ color: 0xff5533 }));
      bulb.position.copy(L.position); this.group.add(bulb);
      this.flicker.push({ L, bulb, base: 6, seed: f * 13 });
    }
  }
  portal(p, sgn, W, Hh, mat) {
    const shape = new THREE.Shape();
    shape.moveTo(-W - 3, -3); shape.lineTo(W + 3, -3); shape.lineTo(W + 3, Hh + 2.5); shape.lineTo(-W - 3, Hh + 2.5); shape.lineTo(-W - 3, -3);
    const hole = new THREE.Path(); const prof = archProfile(W, Hh, 20);
    hole.moveTo(prof[0][0], 0); for (const [x, y] of prof) hole.lineTo(x, y); hole.lineTo(prof[prof.length - 1][0], 0);
    shape.holes.push(hole);
    const g = new THREE.ExtrudeGeometry(shape, { depth: 1.2, bevelEnabled: false });
    const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 0.25, uv.getY(i) * 0.25);
    const m = new THREE.Mesh(g, mat); m.castShadow = m.receiveShadow = true;
    const yaw = Math.atan2(p.dz, p.dx);
    m.position.set(p.x - p.dx * sgn * 0.6, p.y - 0.05, p.z - p.dz * sgn * 0.6);
    m.rotation.y = -yaw + Math.PI / 2; m.translateZ(-0.6);
    this.group.add(m);
  }

  // ── the secret cave behind a rock wall that isn't there ──
  buildCave() {
    const c = this.cave;
    if (!c) return;
    const W = 3.3, Hh = 4.4;
    const prof = archProfile(W, Hh, 14).map(([x, y]) => [x * (1 + 0.04 * Math.sin(y * 3)), y]);
    const mat = pbr('rock_face', { color: 0x6d6862, side: THREE.DoubleSide, env: 0.08, ns: 1.6 });
    mat.shadowSide = THREE.DoubleSide;
    const { geo, pos, idx } = tube(c.pts, prof, 0.02, 3, (p, k, y) => (fbm(p.s * 0.4, k * 0.9) * 0.35) * (y > 0.3 ? 1 : 0));
    const mesh = new THREE.Mesh(geo, mat); mesh.receiveShadow = true; mesh.castShadow = true;
    this.group.add(mesh);
    this.trimesh(pos, idx, 'dirt');
    // a dirt floor inside
    const { geo: fg, pos: fp, idx: fi } = ribbon(c.pts.map(p => ({ ...p, w: W * 2 - 0.4 })), { tile: 4, skirt: 0 });
    const floor = new THREE.Mesh(fg, pbr('rocky_trail', { color: 0x8a8478 })); floor.receiveShadow = true; this.group.add(floor);
    this.trimesh(fp, fi, 'dirt');
    this.dark.push({ pts: c.pts, r: W + 0.5, inset: 0 });
    // a few loose stones at the foot of the wall where the air comes out cold
    const stone = new THREE.MeshStandardMaterial({ color: 0x7c766e, roughness: 0.95 });
    for (let i = 0; i < 7; i++) {
      const s = new THREE.Mesh(new THREE.DodecahedronGeometry(0.12 + (i % 3) * 0.07, 0), stone);
      const a = i * 2.4;
      s.position.set(c.A.x + Math.cos(a) * 1.6, c.A.y + 0.05, c.A.z + Math.sin(a) * 0.6 + 0.9);
      s.rotation.set(a, a * 2, 0); s.castShadow = true; this.group.add(s);
    }
  }

  buildBounds() {
    const { x0, z0, cell, nx, nz } = GRID, x1 = x0 + cell * (nx - 1), z1 = z0 + cell * (nz - 1);
    const t = 2;
    this.box((x0 + x1) / 2, 100, z0 + t, (x1 - x0) / 2, 200, t, null, 'terrain');
    this.box((x0 + x1) / 2, 100, z1 - t, (x1 - x0) / 2, 200, t, null, 'terrain');
    this.box(x0 + t, 100, (z0 + z1) / 2, t, 200, (z1 - z0) / 2, null, 'terrain');
    this.box(x1 - t, 100, (z0 + z1) / 2, t, 200, (z1 - z0) / 2, null, 'terrain');
    // a far skirt of terrain so the edge of the world isn't a cliff into the void
    const far = new THREE.Mesh(new THREE.RingGeometry(380, 2400, 64, 4), terrainFarMaterial());
    far.rotation.x = -Math.PI / 2; far.position.set((x0 + x1) / 2, -0.3, (z0 + z1) / 2); far.receiveShadow = true;
    this.group.add(far);
  }

  // ── the junkyard: wrecks, tyre stacks, drums, a container, a chain-link fence ──
  async buildJunkyard() {
    const sp = this.road.marks.spawn.p;
    const y0 = 0;
    const put = async (name, x, z, rot = 0, s = 1, collide = null) => {
      const m = await loadModel(name);
      m.scale.setScalar(s); m.updateMatrixWorld(true);
      const lb = new THREE.Box3().setFromObject(m);           // unrotated, at the origin
      const ground = heightAt(this.terrain, x, z);
      m.position.set(x, ground - lb.min.y - 0.03, z); m.rotation.y = rot;
      this.group.add(m);
      if (collide) {
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot);
        const c = lb.getCenter(new THREE.Vector3()).applyQuaternion(q).add(m.position), h = lb.getSize(new THREE.Vector3()).multiplyScalar(0.5);
        this.box(c.x, c.y, c.z, h.x * collide, h.y, h.z * collide, q, 'metal');
      }
      return m;
    };
    const wrecks = [[-150, 322, 0.4], [-142, 352, 1.9], [-112, 353, 2.6], [-161, 337, 1.2], [-88, 349, 0.2], [-136, 321, -0.3], [-78, 321, 1.4]];
    for (const [x, z, r] of wrecks) await put('covered_car', x, z, r, 1, 0.92);
    // tyre stacks
    const tyre = await loadModel('old_tyre');
    const stacks = [[-104, 321], [-95, 341], [-155, 330], [-122, 343], [-70, 322], [-70, 342]];
    for (const [x, z] of stacks) {
      const n = 3 + Math.floor(hash2(x, z) * 4);
      for (let i = 0; i < n; i++) { const t = tyre.clone(); t.rotation.x = Math.PI / 2; t.rotation.z = i * 0.7; t.position.set(x + (hash2(i, x) - 0.5) * 0.12, y0 + 0.08 + i * 0.16, z + (hash2(z, i) - 0.5) * 0.12); this.group.add(t); }
      this.collider(this.R.ColliderDesc.cylinder(n * 0.08 + 0.02, 0.31).setTranslation(x, y0 + n * 0.08, z), 'terrain');
    }
    // loose tyres and rims lying around
    for (let i = 0; i < 14; i++) {
      const x = -165 + hash2(i, 1) * 100, z = 319 + hash2(i, 2) * 41;
      if (Math.abs(z - sp.z) < 7) continue;
      const t = (i % 3 ? tyre : await loadModel('rusted_wheel_rim_02')).clone();
      t.rotation.set(Math.PI / 2 + (hash2(i, 3) - 0.5) * 0.3, 0, hash2(i, 4) * 6); t.position.set(x, y0 + 0.08, z); this.group.add(t);
    }
    // dynamic oil drums you can knock over
    const drum = await loadModel('barrel_03');
    const drums = [[-98, 323.8], [-97.3, 324.6], [-84, 336.5], [-128, 324.5], [-127.3, 325.3], [-66, 337]];
    for (const [x, z] of drums) {
      const m = drum.clone(); this.group.add(m);
      const body = this.physics.createRigidBody(this.R.RigidBodyDesc.dynamic().setTranslation(x, 0.47, z).setCanSleep(true).setLinearDamping(0.1).setAngularDamping(0.3));
      this.collider(this.R.ColliderDesc.cylinder(0.46, 0.31).setDensity(90), 'metal', body);
      this.dynamic.push({ mesh: m, body, off: -0.46 });
    }
    // a shipping container + crates
    const cont = new THREE.Mesh(new THREE.BoxGeometry(6.06, 2.59, 2.44), pbr('container_side', { color: 0x9a5a3a, metal: 1, rough: 1, repeat: [2, 1] }));
    cont.position.set(-150, 1.3, 344); cont.rotation.y = 0.15; cont.castShadow = cont.receiveShadow = true; this.group.add(cont);
    this.box(-150, 1.3, 344, 3.03, 1.3, 1.22, new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), 0.15), 'metal');
    const cont2 = cont.clone(); cont2.material = pbr('container_side', { color: 0x3c5f7a, metal: 1 }); cont2.position.set(-149.4, 3.9, 344.2); cont2.rotation.y = 0.11; this.group.add(cont2);
    await put('wooden_crate_01', -96, 340, 0.3, 1.6); await put('tool_cart', -101, 339.5, 2.0, 1, 0.9);
    // fence: posts + sagging chain-link (alpha-tested procedural mesh texture)
    this.fence([[-172, 317], [-60, 317]], 0.6); this.fence([[-172, 317], [-172, 362]]); this.fence([[-172, 362], [-60, 362]]);
    this.fence([[-60, 317], [-60, 324.2]]); this.fence([[-60, 335.8], [-60, 362]]);
    // yard lamps
    for (const [x, z] of [[-128, 318], [-80, 344]]) { const l = await put('street_lamp_01', x, z, 0, 1.6); void l; }
  }
  fence(line, sag = 0.4) {
    const [[ax, az], [bx, bz]] = line;
    const len = Math.hypot(bx - ax, bz - az), n = Math.ceil(len / 3);
    const post = new THREE.MeshStandardMaterial({ color: 0x8b8f92, metalness: 0.8, roughness: 0.5 });
    const meshTex = chainTexture();
    const mat = new THREE.MeshStandardMaterial({ map: meshTex, alphaTest: 0.5, metalness: 0.8, roughness: 0.5, side: THREE.DoubleSide, color: 0xb0b4b6 });
    for (let i = 0; i <= n; i++) {
      const x = ax + (bx - ax) * i / n, z = az + (bz - az) * i / n, y = heightAt(this.terrain, x, z);
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 8), post); p.position.set(x, y + 1.0, z); p.castShadow = true; this.group.add(p);
      if (i < n) {
        const x2 = ax + (bx - ax) * (i + 1) / n, z2 = az + (bz - az) * (i + 1) / n, y2 = heightAt(this.terrain, x2, z2);
        const g = new THREE.PlaneGeometry(len / n, 1.9, 4, 1);
        const pa = g.attributes.position; for (let k = 0; k < pa.count; k++) { const u = pa.getX(k) / (len / n) + 0.5; pa.setZ(k, Math.sin(u * Math.PI) * 0.08 * sag); }
        g.attributes.uv.array.forEach((v, k, arr) => { arr[k] = k % 2 ? v * 19 : v * (len / n) * 10; });
        const m = new THREE.Mesh(g, mat); m.position.set((x + x2) / 2, (y + y2) / 2 + 1.0, (z + z2) / 2); m.rotation.y = -Math.atan2(z2 - z, x2 - x); m.castShadow = true; this.group.add(m);
        const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -Math.atan2(z2 - z, x2 - x));
        this.box(m.position.x, m.position.y, m.position.z, len / n / 2, 1.0, 0.05, q, 'metal');
      }
    }
  }

  // ── the summit repair shop: block walls, corrugated roof, roller door up, a lit sign ──
  async buildGarage() {
    const s = this.road.marks.summit, p = s.p;
    const yaw = Math.atan2(p.dz, p.dx);
    const g = new THREE.Group();
    const ahead = 26;   // garage sits at the end of the summit apron, door facing the road
    g.position.set(p.x + p.dx * ahead, p.y - 0.12, p.z + p.dz * ahead);
    g.rotation.y = -yaw - Math.PI / 2;     // local +z points back down the road (door side)
    this.group.add(g);
    this.garage = { group: g, door: new THREE.Vector3(), inside: null };
    const block = pbr('concrete_floor_worn_001', { color: 0xc9c2b4, ns: 1.4, repeat: [3, 1.4] });
    const tin = pbr('rusty_corrugated_iron', { metal: 1, color: 0xb5b0a8, repeat: [4, 4] });
    const W = 9, D = 11, Hh = 4.2, doorW = 5.4, doorH = 3.4;
    const T = 0.4;   // wall thickness; walls and colliders also run 2 m into the ground so nothing gets under them
    const wall = (w, h, x, y, z, ry = 0) => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h + 2, T), block); m.position.set(x, y - 1, z); m.rotation.y = ry; m.castShadow = m.receiveShadow = true; g.add(m);
      const wp = m.getWorldPosition(new THREE.Vector3()), wq = m.getWorldQuaternion(new THREE.Quaternion());
      this.box(wp.x, wp.y, wp.z, w / 2 + T / 2, (h + 2) / 2, T / 2 + 0.25, wq, 'concrete');   // collider thicker than it looks
    };
    const solid = (x, y, z, hx, hy, hz, ry = 0) => {          // collider in garage space
      const c = new THREE.Vector3(x, y, z).applyMatrix4(g.matrixWorld);
      const q = g.quaternion.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), ry));
      this.box(c.x, c.y, c.z, hx, hy, hz, q, 'metal');
    };
    g.updateMatrixWorld(true);
    wall(W, Hh, 0, Hh / 2, -D / 2);                         // back
    wall(D, Hh, -W / 2, Hh / 2, 0, Math.PI / 2); wall(D, Hh, W / 2, Hh / 2, 0, Math.PI / 2);
    const side = (W - doorW) / 2;
    wall(side, Hh, -W / 2 + side / 2, Hh / 2, D / 2); wall(side, Hh, W / 2 - side / 2, Hh / 2, D / 2);
    this.box(...new THREE.Vector3(0, doorH + (Hh - doorH) / 2, D / 2).applyMatrix4(g.matrixWorld).toArray(), doorW / 2, (Hh - doorH) / 2, T / 2 + 0.25, g.quaternion, 'concrete');
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(doorW, Hh - doorH, T), block); lintel.position.set(0, doorH + (Hh - doorH) / 2, D / 2); g.add(lintel);
    solid(0, Hh + 0.2, 0, W / 2 + 0.4, 0.15, D / 2 + 0.5);        // roof
    solid(0, -0.4, 0, W / 2, 0.5, D / 2);                         // floor slab
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 0.8, 0.08, D + 1.0), tin); roof.position.set(0, Hh + 0.15, 0); roof.rotation.x = 0.04; roof.castShadow = true; g.add(roof);
    const floor = new THREE.Mesh(new THREE.PlaneGeometry(W, D), pbr('concrete_floor_worn_001', { color: 0x8f8a82 })); floor.rotation.x = -Math.PI / 2; floor.position.y = 0.13; floor.receiveShadow = true; g.add(floor);
    // the rolled-up door drum
    const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, doorW, 16), tin); drum.rotation.z = Math.PI / 2; drum.position.set(0, doorH + 0.3, D / 2 - 0.25); g.add(drum);
    // inside: a lift, tool chest, cart, hanging lamps
    const lamp1 = await loadModel('hanging_industrial_lamp'); lamp1.position.set(0, Hh - 0.1, -1); g.add(lamp1);
    const L = new THREE.PointLight(0xffe2b0, 30, 16, 1.5); L.position.set(0, Hh - 0.9, -1); g.add(L);
    const chest = await loadModel('metal_tool_chest'); chest.scale.setScalar(2.2); chest.position.set(-W / 2 + 0.7, 0.55, -D / 2 + 1); g.add(chest);
    const cart = await loadModel('tool_cart'); cart.position.set(W / 2 - 1, 0.12, -1.5); cart.rotation.y = -1.4; g.add(cart);
    const liftMat = new THREE.MeshStandardMaterial({ color: 0x2d5fa0, metalness: 0.6, roughness: 0.45 });
    for (const x of [-1.4, 1.4]) { const post = new THREE.Mesh(new THREE.BoxGeometry(0.35, 3.6, 0.35), liftMat); post.position.set(x * 2.2, 1.9, -1); post.castShadow = true; g.add(post); solid(x * 2.2, 1.9, -1, 0.2, 1.8, 0.2); }
    solid(-W / 2 + 0.7, 0.75, -D / 2 + 1, 0.45, 0.75, 0.4);      // tool chest
    solid(W / 2 - 1, 0.6, -1.5, 0.45, 0.6, 0.75);                 // cart
    // sign over the door
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.0), new THREE.MeshStandardMaterial({ map: signTexture('REPAIR SHOP', '#f4efe2', '#a3241b', 1024, 196, 'bold 120px "Helvetica Neue", Arial'), emissive: 0xffffff, emissiveIntensity: 0.35, emissiveMap: null, roughness: 0.5 }));
    sign.material.emissiveMap = sign.material.map;
    sign.position.set(0, Hh - 0.2, D / 2 + 0.17); g.add(sign);
    g.updateMatrixWorld(true);
    this.garage.inside = new THREE.Vector3(0, 1, -1).applyMatrix4(g.matrixWorld);
    this.garage.door = new THREE.Vector3(0, 1, D / 2).applyMatrix4(g.matrixWorld);
    this.garage.closed = this.closedSign(g, D, doorW, doorH);
  }
  closedSign(g, D, doorW, doorH) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 256;
    const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 1.1), new THREE.MeshStandardMaterial({ map: tx, roughness: 0.8 }));
    m.position.set(doorW / 2 + 1.2, 1.6, D / 2 + 0.17); g.add(m);
    return { canvas: c, tex: tx, mesh: m };
  }

  // ── scatter: boulders and shrubs on the slopes (never on the road) ──
  async buildScatter() {
    const H = this.terrain, { x0, z0, cell, nx, nz } = GRID;
    const rockSrc = await loadModel('rock_moss_set_01');
    const shrubSrc = await loadModel('shrub_03');
    const boulderSrc = await loadModel('namaqualand_boulder_04');
    const meshesOf = s => { const out = []; s.updateMatrixWorld(true); s.traverse(o => { if (o.isMesh) out.push(o); }); return out; };
    const rocks = meshesOf(rockSrc), shrubs = meshesOf(shrubSrc), boulder = meshesOf(boulderSrc);
    const place = (srcMeshes, count, test, scaleR, sink, castShadow, collide, maxDist = 220) => {
      const per = srcMeshes.map(() => []);
      let tries = 0, n = 0;
      while (n < count && tries < count * 40) {
        tries++;
        const x = x0 + 10 + hash2(tries, count) * (cell * (nx - 1) - 20), z = z0 + 10 + hash2(count, tries * 3) * (cell * (nz - 1) - 20);
        const i = Math.floor((x - x0) / cell), j = Math.floor((z - z0) / cell), k = j * nx + i;
        const d = H.nearD[k];
        const y = heightAt(H, x, z), sl = Math.abs(heightAt(H, x + 1, z) - y) + Math.abs(heightAt(H, x, z + 1) - y);
        if (!test(d, sl, y, x, z)) continue;
        const v = Math.floor(hash2(tries, 7) * srcMeshes.length);
        const s = scaleR[0] + hash2(tries, 11) * (scaleR[1] - scaleR[0]);
        const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y - sink * s, z), new THREE.Quaternion().setFromEuler(new THREE.Euler((hash2(tries, 5) - 0.5) * 0.4, hash2(tries, 9) * 6.28, (hash2(tries, 6) - 0.5) * 0.4)), new THREE.Vector3(s, s, s));
        per[v].push(m);
        if (collide) this.collider(this.R.ColliderDesc.ball(collide * s).setTranslation(x, y + collide * s * 0.3, z), 'terrain');
        n++;
      }
      srcMeshes.forEach((src, v) => {
        if (!per[v].length) return;
        const local = src.matrixWorld, C = 60, bins = new Map();
        for (const m of per[v]) { const e = m.elements, key = Math.floor(e[12] / C) + ',' + Math.floor(e[14] / C); if (!bins.has(key)) bins.set(key, []); bins.get(key).push(m); }
        for (const [key, list] of bins) {
          const im = new THREE.InstancedMesh(src.geometry, src.material, list.length);
          list.forEach((m, k) => im.setMatrixAt(k, m.clone().multiply(local)));
          const [bx, bz] = key.split(',').map(Number);
          im.computeBoundingSphere();
          im.castShadow = castShadow; im.receiveShadow = true;
          im.userData.cullDist = maxDist; im.userData.center = new THREE.Vector3((bx + 0.5) * C, im.boundingSphere.center.y, (bz + 0.5) * C);
          this.scatter.push(im); this.group.add(im);
        }
      });
    };
    this.scatter = [];
    place(rocks, 160, (d, sl) => d > 3 && sl < 2.4, [0.6, 2.2], 0.15, false, 0.45, 170);
    place(boulder, 26, (d, sl, y) => d > 9 && sl < 1.6, [0.6, 1.3], 0.25, true, 1.6, 320);
    place(shrubs, 700, (d, sl, y) => d > 1.8 && sl < 1.1 && y < 125, [0.7, 1.6], 0.05, false, 0, 140);
  }

  // ── signs: realistic roadside humour ──
  buildSigns() {
    const pts = this.road.pts;
    const signs = [
      [20, 'SUMMIT\nREPAIR SHOP\n1.8 km', '#1f5130'],
      [235, '⚠ NO\nGUARDRAIL', '#b8901a'],
      [560, 'BRIDGE\nLOAD LIMIT\n1 CAR', '#b8901a'],
      [815, 'TUNNEL\nUNLIT\nHEADLIGHTS ON', '#b8901a'],
      [1050, '35% GRADE\nENGINE\nMAY OVERHEAT', '#b8901a'],
      [1340, 'BRIDGE OUT\nJUMP AT\nOWN RISK', '#a3241b'],
      [1465, 'CROSSWINDS\nNEXT 100 m', '#b8901a'],
      [1720, 'REPAIR SHOP\n100 m', '#1f5130'],
    ];
    for (const [s, text, col] of signs) {
      const p = pts[Math.min(pts.length - 1, Math.round(s))];
      const side = -p.outer, off = p.w / 2 + 1.1;
      const g = new THREE.Group();
      g.position.set(p.x + p.nx * side * off, p.y, p.z + p.nz * side * off);
      g.rotation.y = -Math.atan2(p.dz, p.dx) - Math.PI / 2;
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 2.6, 8), new THREE.MeshStandardMaterial({ color: 0x8b8f92, metalness: 0.8, roughness: 0.4 }));
      pole.position.y = 1.3; pole.castShadow = true; g.add(pole);
      const lines = text.split('\n');
      const board = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.95, 0.03), [0, 0, 0, 0, 0, 0].map((_, i) => i === 4 ? new THREE.MeshStandardMaterial({ map: signTexture(lines, '#f4efe2', col, 512, 320, 'bold 64px "Helvetica Neue", Arial'), roughness: 0.55, roughnessMap: tex('assets/tex/rust_coarse_01_arm.jpg') }) : new THREE.MeshStandardMaterial({ color: 0x777777, metalness: 0.7, roughness: 0.5 })));
      board.position.y = 2.3; board.rotation.z = (hash2(s, 1) - 0.5) * 0.08; board.castShadow = true; g.add(board);
      this.group.add(g);
    }
  }

  cull(cam) {
    for (const im of this.scatter || []) im.visible = im.userData.center.distanceTo(cam) < im.userData.cullDist + 45;
  }
  update(dt, t) {
    for (const d of this.dynamic) {
      const p = d.body.translation(), q = d.body.rotation();
      d.mesh.position.set(p.x, p.y, p.z); d.mesh.quaternion.set(q.x, q.y, q.z, q.w);
      d.mesh.translateY(d.off || 0);
    }
    for (const f of this.flicker) {
      const n = Math.sin(t * 13 + f.seed) * Math.sin(t * 7.3 + f.seed * 2) + Math.sin(t * 31 + f.seed);
      const on = n > -0.9 ? 1 : 0.05;
      f.L.intensity = f.base * on * (0.85 + 0.15 * Math.sin(t * 50));
      f.bulb.visible = on > 0.5;
    }
  }

  /** 0 = open sky, 1 = deep inside the tunnel or cave */
  darkness(pos) {
    let best = 0;
    for (const z of this.dark) {
      const n = z.pts.length;
      for (let i = 0; i < n; i += 2) {
        const p = z.pts[i];
        const dx = pos.x - p.x, dz = pos.z - p.z;
        if (Math.abs(dx * p.nx + dz * p.nz) > z.r || Math.abs(pos.y - p.y - 2) > 4.5 || Math.abs(dx * p.dx + dz * p.dz) > 1.5) continue;
        const depth = Math.min(i, n - 1 - i) - z.inset;
        best = Math.max(best, Math.min(1, Math.max(0, depth / 14)));
      }
    }
    return best;
  }
}

// ───────────────────────── geometry helpers ─────────────────────────
function hash2(a, b) { let h = (Math.imul(a * 1000 | 0, 374761393) + Math.imul(b * 1000 | 0, 668265263)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }

/** A road ribbon: slight crown, skirts tucked under the edges. Returns geometry + flat arrays for a collider. */
export function ribbon(seg, { tile = 4, skirt = 0.4 }) {
  const across = [[-1, -skirt, -0.1], [-1, 0, 0], [-0.5, 0, 0.025], [0, 0, 0.04], [0.5, 0, 0.025], [1, 0, 0], [1, skirt, -0.1]];
  const P = [], UV = [], C = [], I = [], cols = across.length;
  for (const p of seg) {
    for (const [f, extra, dy] of across) {
      const lat = f * p.w / 2 + Math.sign(f) * extra;
      P.push(p.x + p.nx * lat, p.y + dy + 0.0, p.z + p.nz * lat);
      UV.push(lat / tile, p.s / tile);
      const edge = Math.abs(f) === 1 ? (extra ? 0.55 : 0.75) : Math.abs(f) === 0.5 ? 0.95 : 1;
      C.push(edge, edge, edge);
    }
  }
  for (let k = 0; k < seg.length - 1; k++) for (let m = 0; m < cols - 1; m++) {
    const a = k * cols + m, b = a + 1, c = a + cols, d = c + 1;
    I.push(a, b, c, b, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3));
  g.setIndex(I); g.computeVertexNormals();
  // the ribbon is wound clockwise seen from above for left→right; flip if normals point down
  const n = g.attributes.normal; if (n.getY(3) < 0) { for (let i = 0; i < I.length; i += 3) { const t = I[i + 1]; I[i + 1] = I[i + 2]; I[i + 2] = t; } g.setIndex(I); g.computeVertexNormals(); }
  return { geo: g, pos: P, idx: I };
}

function archProfile(W, H, n) {
  // half-width W at the floor, vertical walls to 55% height, then an elliptic arch. From left floor to right floor.
  const out = [], wallH = H * 0.5;
  out.push([-W, 0], [-W, wallH]);
  for (let i = 1; i < n; i++) { const a = Math.PI - i / n * Math.PI; out.push([Math.cos(a) * W, wallH + Math.sin(a) * (H - wallH)]); }
  out.push([W, wallH], [W, 0]);
  return out;
}

/** A tube along road samples with a given (x lateral, y up) profile. Faces point inward-visible with BackSide. */
function tube(seg, prof, dy = 0, tile = 4, jitter = null) {
  const P = [], UV = [], I = [], cols = prof.length;
  let perim = [0]; for (let m = 1; m < cols; m++) perim.push(perim[m - 1] + Math.hypot(prof[m][0] - prof[m - 1][0], prof[m][1] - prof[m - 1][1]));
  seg.forEach((p) => {
    prof.forEach(([lx, ly], m) => {
      const j = jitter ? jitter(p, m, ly) : 0;
      const lat = lx * (1 + j * 0.15);
      P.push(p.x + p.nx * lat, p.y + dy + ly + j, p.z + p.nz * lat);
      UV.push(perim[m] / tile, p.s / tile);
    });
  });
  for (let k = 0; k < seg.length - 1; k++) for (let m = 0; m < cols - 1; m++) {
    const a = k * cols + m, b = a + 1, c = a + cols, d = c + 1;
    I.push(a, c, b, b, c, d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
  g.setIndex(I); g.computeVertexNormals();
  return { geo: g, pos: P, idx: I };
}

export function signTexture(lines, fg, bg, w, h, font) {
  if (!Array.isArray(lines)) lines = [lines];
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.fillStyle = bg; x.fillRect(0, 0, w, h);
  x.strokeStyle = fg; x.lineWidth = Math.max(6, h * 0.04); x.strokeRect(h * 0.06, h * 0.06, w - h * 0.12, h - h * 0.12);
  x.fillStyle = fg; x.font = font; x.textAlign = 'center'; x.textBaseline = 'middle';
  const lh = h / (lines.length + 0.9);
  lines.forEach((l, i) => x.fillText(l, w / 2, lh * (i + 0.95), w * 0.88));
  // weathering: speckle + streaks
  for (let i = 0; i < w * h / 90; i++) { x.fillStyle = `rgba(${60 + Math.random() * 40},${40 + Math.random() * 30},20,${Math.random() * 0.25})`; x.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 3, 1 + Math.random() * 3); }
  for (let i = 0; i < 18; i++) { const sx = Math.random() * w; const g = x.createLinearGradient(sx, 0, sx, h); g.addColorStop(0, 'rgba(90,60,30,0.25)'); g.addColorStop(1, 'rgba(90,60,30,0)'); x.fillStyle = g; x.fillRect(sx, Math.random() * h * 0.5, 2 + Math.random() * 4, h); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = maxAniso;
  return t;
}

function chainTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const x = c.getContext('2d'); x.strokeStyle = '#fff'; x.lineWidth = 3;
  x.beginPath(); x.moveTo(0, 32); x.lineTo(32, 0); x.lineTo(64, 32); x.lineTo(32, 64); x.closePath(); x.stroke();
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; return t;
}

// ── terrain shading: triplanar rock on steep faces, scree on gentle ones, road-edge gravel, macro variation ──
function terrainMaterial() {
  const g = T('rocky_terrain_02'), r = T('rock_face'), gr = T('gravel_road');
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  m.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, { tGd: { value: g.d }, tGn: { value: g.n }, tGa: { value: g.a }, tRd: { value: r.d }, tRn: { value: r.n }, tRa: { value: r.a }, tSd: { value: gr.d }, tSn: { value: gr.n } });
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aRoad;\nvarying float vRoad;\nvarying vec3 vWP;\nvarying vec3 vWN;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad;\nvWP = (modelMatrix * vec4(position,1.0)).xyz;\nvWN = normalize(mat3(modelMatrix) * normal);');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
uniform sampler2D tGd, tGn, tGa, tRd, tRn, tRa, tSd, tSn;
varying float vRoad; varying vec3 vWP; varying vec3 vWN;
vec3 tGcol; float tGrough; float tGao; vec3 tGnorm;
float hsh(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(hsh(i),hsh(i+vec2(1,0)),f.x), mix(hsh(i+vec2(0,1)),hsh(i+vec2(1,1)),f.x), f.y); }
vec3 unpackN(vec3 c){ return c * 2.0 - 1.0; }
void terrainSample(){
  vec3 n = normalize(vWN);
  float macro = vn(vWP.xz * 0.012) * 0.6 + vn(vWP.xz * 0.05) * 0.4;
  // ground (planar xz) at two scales to hide tiling
  vec2 uvG = vWP.xz / 7.0, uvG2 = vWP.xz / 31.0 + 0.37;
  vec3 gd = mix(texture2D(tGd, uvG).rgb, texture2D(tGd, uvG2).rgb, 0.35);
  vec3 ga = texture2D(tGa, uvG).rgb;
  vec3 gn = unpackN(texture2D(tGn, uvG).rgb);
  vec3 groundN = normalize(vec3(gn.x, gn.z, -gn.y) * vec3(1.0, 1.0, 1.0) + n * 0.6);
  // rock: triplanar
  vec3 bw = pow(abs(n), vec3(4.0)); bw /= (bw.x + bw.y + bw.z);
  vec2 ux = vWP.zy / 9.0, uy = vWP.xz / 9.0, uz = vWP.xy / 9.0;
  vec3 rd = texture2D(tRd, ux).rgb * bw.x + texture2D(tRd, uy).rgb * bw.y + texture2D(tRd, uz).rgb * bw.z;
  vec3 ra = texture2D(tRa, ux).rgb * bw.x + texture2D(tRa, uy).rgb * bw.y + texture2D(tRa, uz).rgb * bw.z;
  vec3 nx = unpackN(texture2D(tRn, ux).rgb), ny = unpackN(texture2D(tRn, uy).rgb), nz = unpackN(texture2D(tRn, uz).rgb);
  vec3 rockN = normalize(vec3(0.0, nx.y, nx.x) * bw.x + vec3(ny.x, 0.0, ny.y) * bw.y + vec3(nz.x, nz.y, 0.0) * bw.z + n);
  // shoulder gravel near roads
  vec2 uvS = vWP.xz / 4.0;
  vec3 sd = texture2D(tSd, uvS).rgb; vec3 sn = unpackN(texture2D(tSn, uvS).rgb);
  vec3 shN = normalize(vec3(sn.x, 0.0, -sn.y) + n);
  float steep = smoothstep(0.80, 0.62, n.y + (macro - 0.5) * 0.12);
  float shoulder = (1.0 - smoothstep(0.5, 3.0, vRoad)) * (1.0 - steep * 0.7);
  vec3 col = gd * mix(vec3(1.05, 0.98, 0.9), vec3(0.85, 0.9, 0.8), macro);
  col = mix(col, rd * vec3(0.95, 0.92, 0.88), steep);
  col = mix(col, sd * 0.9, shoulder);
  tGcol = col;
  tGrough = mix(mix(ga.g, ra.g, steep), 0.95, shoulder);
  tGao = mix(mix(ga.r, ra.r, steep), 1.0, shoulder);
  tGnorm = normalize(mix(mix(groundN, rockN, steep), shN, shoulder));
}`)
      .replace('#include <map_fragment>', 'terrainSample();\ndiffuseColor.rgb *= tGcol;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * tGrough;')
      .replace('#include <normal_fragment_maps>', 'normal = normalize((viewMatrix * vec4(tGnorm, 0.0)).xyz);')
      .replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse *= tGao;');
  };
  return m;
}
function terrainFarMaterial() {
  const g = T('rocky_terrain_02');
  const m = new THREE.MeshStandardMaterial({ map: g.d, color: 0xb8ad98, roughness: 1 });
  m.onBeforeCompile = sh => {
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP2;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWP2 = (modelMatrix * vec4(position,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP2;').replace('#include <map_fragment>', 'diffuseColor.rgb *= mix(texture2D(map, vWP2.xz / 9.0).rgb, texture2D(map, vWP2.xz / 53.0).rgb, 0.5);');
  };
  return m;
}
