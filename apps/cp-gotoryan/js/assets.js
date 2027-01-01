// Loads and caches the photo-scanned CC0 assets (Poly Haven): surface textures, props, HDRI light + backdrops.
// Surfaces are built with UVs in metres so a plank looks the same size on every platform.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const SCALE = 10;      // props are real-world size × 10: you are about 18 cm tall
const texLoader = new THREE.TextureLoader();
const gltfLoader = new GLTFLoader();
const rgbe = new RGBELoader().setDataType(THREE.FloatType);
let renderer = null, maxAniso = 8;
export function initAssets(r) { renderer = r; maxAniso = Math.min(8, r.capabilities.getMaxAnisotropy()); }

const texCache = new Map();
function loadTex(url, srgb) {
  if (texCache.has(url)) return texCache.get(url);
  const t = texLoader.load(url, undefined, undefined, () => console.warn('missing texture', url));
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  texCache.set(url, t);
  return t;
}
export function preloadTexture(url) { return new Promise(res => { if (texCache.has(url) && texCache.get(url).image) return res(); const t = texLoader.load(url, () => res(), undefined, () => res()); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = maxAniso; if (!/_nor|_arm/.test(url)) t.colorSpace = THREE.SRGBColorSpace; texCache.set(url, t); }); }

// A PBR surface from a Poly Haven texture set. size = metres one tile covers (in game units).
const matCache = new Map();
export function surface(name, o = {}) {
  const key = name + JSON.stringify(o);
  if (matCache.has(key)) return matCache.get(key);
  const base = `assets/tex/${name}`;
  const m = new THREE.MeshStandardMaterial({
    map: loadTex(base + '_diff.jpg', true),
    normalMap: loadTex(base + '_nor.jpg'),
    roughnessMap: loadTex(base + '_arm.jpg'),
    metalnessMap: o.metal ? loadTex(base + '_arm.jpg') : null,
    aoMap: loadTex(base + '_arm.jpg'),
    color: o.color !== undefined ? new THREE.Color(o.color) : new THREE.Color(1, 1, 1),
    roughness: o.rough ?? 1, metalness: o.metal ?? 0,
    normalScale: new THREE.Vector2(o.ns ?? 1, -(o.ns ?? 1)),
    aoMapIntensity: o.ao ?? 0.8,
    envMapIntensity: o.env ?? 1,
  });
  if (o.emissive) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.ei ?? 1; }
  m.userData.tile = o.tile ?? 4;    // world units per texture repeat
  m.userData.surface = o.sound || guessSound(name);
  matCache.set(key, m);
  return m;
}
function guessSound(n) {
  if (/metal|rust|iron|shutter/.test(n)) return 'metal';
  if (/snow/.test(n)) return 'snow';
  if (/grass|ground|leaf|moss|mud/.test(n)) return 'grass';
  if (/sand/.test(n)) return 'sand';
  if (/marble|tile|concrete|plaster|brick|stone|rock|asphalt/.test(n)) return 'stone';
  if (/fabric|carpet|denim|leather/.test(n)) return 'cloth';
  return 'wood';
}
// plain physically based materials for things with no scan (brass, glass, painted toy wood, ice …)
export function plain(o) {
  const key = 'plain' + JSON.stringify(o);
  if (matCache.has(key)) return matCache.get(key);
  const P = o.physical ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
  const m = new P({ color: new THREE.Color(o.color ?? 0xffffff), roughness: o.rough ?? 0.5, metalness: o.metal ?? 0 });
  if (o.physical) Object.assign(m, { clearcoat: o.clearcoat ?? 0, clearcoatRoughness: o.ccr ?? 0.1, transmission: o.transmission ?? 0, thickness: o.thickness ?? 0, ior: o.ior ?? 1.5, transparent: !!o.transparent, opacity: o.opacity ?? 1, sheen: o.sheen ?? 0 });
  else if (o.transparent) { m.transparent = true; m.opacity = o.opacity ?? 1; m.depthWrite = o.depthWrite ?? false; }
  if (o.emissive !== undefined) { m.emissive = new THREE.Color(o.emissive); m.emissiveIntensity = o.ei ?? 1; }
  if (o.map) { m.map = o.map; }
  if (o.normalMap) { m.normalMap = o.normalMap; }
  if (o.side) m.side = o.side;
  m.envMapIntensity = o.env ?? 1;
  m.userData.tile = o.tile ?? 4;
  m.userData.surface = o.sound || (o.metal > 0.5 ? 'metal' : 'wood');
  matCache.set(key, m);
  return m;
}

// ---- geometry with UVs in world units ----
// Box: every face gets UVs = its real size / tile, so textures keep their scale.
export function boxGeo(w, h, d, tile = 4, bevel = 0) {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv, n = g.attributes.normal, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    let u, v;
    if (ny > 0.5) { u = x; v = z; } else if (nx > 0.5) { u = z; v = y; } else { u = x; v = y; }
    uv.setXY(i, u / tile, v / tile);
  }
  return g;
}
// box with softly rounded edges (catches the light like real cut wood/stone); UVs projected by face direction
export function roundBoxGeo(w, h, d, tile = 4, r = 0.1) {
  const g = new RoundedBoxGeometry(w, h, d, 2, Math.max(0.01, r));
  const uv = g.attributes.uv, n = g.attributes.normal, p = g.attributes.position;
  for (let i = 0; i < uv.count; i++) {
    const nx = Math.abs(n.getX(i)), ny = Math.abs(n.getY(i)), nz = Math.abs(n.getZ(i));
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    if (ny >= nx && ny >= nz) uv.setXY(i, x / tile, z / tile); else if (nx >= nz) uv.setXY(i, z / tile, y / tile); else uv.setXY(i, x / tile, y / tile);
  }
  return g;
}
export function cylGeo(r, h, tile = 4, seg = 32, rTop) {
  const g = new THREE.CylinderGeometry(rTop ?? r, r, h, seg, 1);
  const uv = g.attributes.uv, p = g.attributes.position, n = g.attributes.normal;
  for (let i = 0; i < uv.count; i++) {
    if (Math.abs(n.getY(i)) > 0.5) uv.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
    else uv.setXY(i, uv.getX(i) * 2 * Math.PI * r / tile, p.getY(i) / tile);
  }
  return g;
}
// wedge for ramps: rises along +z from (lip) to full height
export function rampGeo(w, h, d, tile = 4, lip = 0.05) {
  const hw = w / 2, hd = d / 2;
  const P = [
    [-hw, 0, -hd], [hw, 0, -hd], [hw, 0, hd], [-hw, 0, hd],         // bottom
    [-hw, lip, -hd], [hw, lip, -hd], [hw, h, hd], [-hw, h, hd],      // top
  ];
  const faces = [[4, 7, 6, 5], [0, 1, 2, 3], [0, 4, 5, 1], [3, 2, 6, 7], [0, 3, 7, 4], [1, 5, 6, 2]];
  const pos = [], uvs = [];
  for (const f of faces) {
    const q = f.map(i => P[i]);
    const e1 = new THREE.Vector3().subVectors(new THREE.Vector3(...q[1]), new THREE.Vector3(...q[0]));
    const e2 = new THREE.Vector3().subVectors(new THREE.Vector3(...q[2]), new THREE.Vector3(...q[0]));
    const nrm = new THREE.Vector3().crossVectors(e1, e2).normalize();
    const uvOf = v => Math.abs(nrm.y) > 0.5 ? [v[0] / tile, v[2] / tile] : Math.abs(nrm.x) > 0.5 ? [v[2] / tile, v[1] / tile] : [v[0] / tile, v[1] / tile];
    for (const tri of [[0, 1, 2], [0, 2, 3]]) for (const k of tri) { pos.push(...q[k]); uvs.push(...uvOf(q[k])); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.computeVertexNormals();
  g.translate(0, -h / 2, 0);
  return g;
}

// ---- props ----
const modelCache = new Map();
export function loadModel(name) {
  if (modelCache.has(name)) return modelCache.get(name);
  const p = new Promise(res => {
    gltfLoader.load(`assets/models/${name}/${name}.gltf`, g => {
      const root = g.scene;
      root.traverse(o => {
        if (o.isMesh) {
          o.castShadow = true; o.receiveShadow = true;
          const ms = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of ms) { for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap']) if (m[k]) m[k].anisotropy = maxAniso; if (m.transparent && m.alphaTest === 0 && m.map) { m.alphaTest = 0.4; m.transparent = false; } }
        }
      });
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      res({ name, root, box, size: box.getSize(new THREE.Vector3()), anims: g.animations });
    }, undefined, e => { console.warn('missing model', name, e && e.message); res(null); });
  });
  modelCache.set(name, p);
  return p;
}
// A placed copy of a prop. Origin = centre of its footprint on the ground, scaled to world size × s.
export function propInstance(m, s = SCALE) {
  if (!m) return new THREE.Group();
  const inner = m.root.clone(true);
  const c = m.box.getCenter(new THREE.Vector3());
  inner.position.set(-c.x * s, -m.box.min.y * s, -c.z * s);
  inner.scale.setScalar(s);
  const g = new THREE.Group(); g.add(inner);
  g.userData.size = m.size.clone().multiplyScalar(s);
  return g;
}

// ---- lighting + backdrop ----
const envCache = new Map();
export function loadEnv(name) {
  if (envCache.has(name)) return envCache.get(name);
  const p = new Promise(res => {
    rgbe.load(`assets/hdri/${name}.hdr`, hdr => {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      // a direct sun in the photo can be brighter than half-float buffers hold (→ Inf → black frame): clamp it
      { const d = hdr.image.data; for (let i = 0; i < d.length; i++) { const v = d[i]; if (!(v < 1200)) d[i] = v > 0 ? 1200 : 0; } hdr.needsUpdate = true; }
      const pm = new THREE.PMREMGenerator(renderer);
      const env = pm.fromEquirectangular(hdr).texture;
      // brightest direction in the HDR = where the key light comes from
      const { width: W, height: H, data } = hdr.image;
      let best = -1, bi = 0;
      for (let y = 0; y < H * 0.6; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4; const v = (data[i] + data[i + 1] + data[i + 2]);
        if (v > best) { best = v; bi = y * W + x; }
      }
      const u = (bi % W) / W, vv = Math.floor(bi / W) / H;
      const phi = u * Math.PI * 2, theta = vv * Math.PI;
      const sunDir = new THREE.Vector3(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), -Math.sin(phi) * Math.sin(theta)).normalize();
      hdr.dispose(); pm.dispose();
      const bg = texLoader.load(`assets/hdri/${name}.jpg`);
      bg.colorSpace = THREE.SRGBColorSpace; bg.mapping = THREE.EquirectangularReflectionMapping;
      bg.generateMipmaps = true; bg.minFilter = THREE.LinearMipmapLinearFilter; bg.anisotropy = 4;
      res({ env, bg, sunDir });
    }, undefined, () => res(null));
  });
  envCache.set(name, p);
  return p;
}

// A huge sphere showing the photo backdrop, softly out of focus like a macro lens would see it.
export function makeBackdrop() {
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: null }, blur: { value: 2.2 }, tint: { value: new THREE.Color(1, 1, 1) }, gain: { value: 1 }, rot: { value: 0 }, fogc: { value: new THREE.Color(0, 0, 0) }, fogk: { value: 0 } },
    vertexShader: 'varying vec3 vDir; void main(){ vDir = normalize(position); vec4 p = projectionMatrix * modelViewMatrix * vec4(position,1.0); gl_Position = p.xyww; }',
    fragmentShader: `uniform sampler2D map; uniform float blur, gain, rot, fogk; uniform vec3 tint, fogc; varying vec3 vDir;
      void main(){
        vec3 d = normalize(vDir);
        float u = atan(d.z, d.x) / 6.2831853 + 0.5 + rot; float v = acos(clamp(d.y, -1.0, 1.0)) / 3.14159265;
        vec3 c = textureLod(map, vec2(u, 1.0 - v), blur).rgb;
        c = mix(c, fogc, fogk * (1.0 - smoothstep(-0.1, 0.5, d.y) * 0.5));
        gl_FragColor = vec4(c * tint * gain, 1.0);
        #include <colorspace_fragment>
      }`,
    side: THREE.BackSide, depthWrite: false, depthTest: true,
  });
  const m = new THREE.Mesh(new THREE.SphereGeometry(5000, 64, 32), mat);
  m.frustumCulled = false; m.renderOrder = -10;
  return m;
}

// Many copies of something as instanced meshes, split into ~80 m chunks so that off-screen and far-away
// chunks are skipped (frustum culling + the level's distance culling). items: Matrix4[]
export function chunked(geo, mat, mats, { shadow = true, size = 80, cull = 200 } = {}) {
  const g = new THREE.Group(); const buckets = new Map(); const p = new THREE.Vector3();
  for (const m of mats) { p.setFromMatrixPosition(m); const k = Math.floor(p.x / size) + ':' + Math.floor(p.z / size); if (!buckets.has(k)) buckets.set(k, []); buckets.get(k).push(m); }
  for (const [, list] of buckets) {
    const inst = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((m, i) => inst.setMatrixAt(i, m));
    inst.computeBoundingSphere(); inst.castShadow = shadow; inst.receiveShadow = true; inst.userData.cull = cull;
    g.add(inst);
  }
  return g;
}
// many copies of a prop. list: [{ pos, yaw, s }] (s = scale; SCALE = real size × 10)
export function propInstances(m, list, shadow = true, cull = 200) {
  const g = new THREE.Group();
  if (!m || !list.length) return g;
  m.root.updateMatrixWorld(true);
  const c = m.box.getCenter(new THREE.Vector3());
  const T = new THREE.Matrix4(), B = new THREE.Matrix4(), S = new THREE.Matrix4(), q = new THREE.Quaternion(), one = new THREE.Vector3(1, 1, 1), up = new THREE.Vector3(0, 1, 0);
  m.root.traverse(o => {
    if (!o.isMesh) return;
    let geo = o.geometry; if (geo.morphAttributes && Object.keys(geo.morphAttributes).length) { geo = geo.clone(); geo.morphAttributes = {}; }
    const mats = list.map(it => { q.setFromAxisAngle(up, it.yaw || 0); T.compose(it.pos, q, one); B.makeTranslation(-c.x * it.s, -m.box.min.y * it.s, -c.z * it.s); S.makeScale(it.s, it.s, it.s); return T.clone().multiply(B).multiply(S).multiply(o.matrixWorld); });
    g.add(chunked(geo, o.material, mats, { shadow, size: 120, cull }));
  });
  return g;
}
