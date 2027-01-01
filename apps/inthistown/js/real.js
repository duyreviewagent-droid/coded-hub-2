// Real things: objects, surfaces and skies made from photos (Poly Haven, CC0). They load in the background; settle() waits until everything is here.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
export const PHOTO = new URL('../photo/', import.meta.url).href;
const jobs = new Set(), got = new Map(), GL = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder); let tell = null, tm;
export const onArrive = f => { tell = f; };
export function track(p) { const q = p.catch(e => console.warn('photo part missing', e?.message || e)).finally(() => { jobs.delete(q); clearTimeout(tm); tm = setTimeout(() => tell?.(), 40); }); jobs.add(q); return q; }
export async function settle() { while (jobs.size) await Promise.all([...jobs]); clearTimeout(tm); }
const dark = new THREE.MeshStandardMaterial({ color: '#10161c', roughness: .06, metalness: .7 });
function load(id) {
  let e = got.get(id); if (e) return e; e = { s: null, wait: [] }; got.set(id, e);
  track(GL.loadAsync(PHOTO + 'obj/' + id + '.glb').then(g => { const s = g.scene; s.updateMatrixWorld(true); s.traverse(m => { if (!m.isMesh) return; m.castShadow = m.receiveShadow = true; m.userData.real = 1; if (m.material.transmission > 0 || /glass/i.test(m.material.name) && id === 'CAR') m.material = dark; for (const k of ['map', 'normalMap']) if (m.material[k]) m.material[k].anisotropy = 8; });
    const b = new THREE.Box3().setFromObject(s, true); e.c = b.getCenter(new THREE.Vector3()); e.lo = b.min.y; e.d = b.getSize(new THREE.Vector3()); e.s = s; for (const f of e.wait) f(); e.wait = []; }).catch(x => { got.delete(id); throw x; })); return e;
}
// size: a number = the longest side; or { h }, { w }, { k } (units for one metre). flat: turned to stand up. The thing stands on y = 0, middle at 0,0
export function real(id, size = { k: 3 }, o = {}) {
  const g = new THREE.Group(), e = load(id), fill = () => { const c = e.s.clone(), d = e.d, k = typeof size === 'number' ? size / Math.max(d.x, d.y, d.z) : size.h ? size.h / d.y : size.w ? size.w / d.x : size.k, w = new THREE.Group(); c.position.set(-e.c.x, -e.lo, -e.c.z); w.add(c); w.scale.setScalar(k); if (o.ry) w.rotation.y = o.ry; if (o.rx) { w.rotation.x = o.rx; const b = new THREE.Box3().setFromObject(w); w.position.y = -b.min.y; } g.add(w);
    if (o.paint) c.traverse(m => { if (m.isMesh && /paint/i.test(m.material.name)) { m.material = m.material.clone(); m.material.color.set(/2/.test(m.material.name) && o.paint2 ? o.paint2 : o.paint); } }); if (o.tint) c.traverse(m => { if (m.isMesh) { m.material = m.material.clone(); m.material.color.set(o.tint); } }); };
  if (e.s) fill(); else e.wait.push(fill); return g;
}
// your own .glb object, made a good size: { model }
export async function ownModel(buf) { const s = (await GL.parseAsync(buf.slice(0), '')).scene; s.updateMatrixWorld(true); const b = new THREE.Box3().setFromObject(s, true), d = b.getSize(new THREE.Vector3()), c = b.getCenter(new THREE.Vector3()), k = 4 / Math.max(d.x, d.y, d.z), g = new THREE.Group(); if (!(k > 0 && k < 1e9)) throw new Error('empty'); s.traverse(m => { if (m.isMesh) { m.castShadow = m.receiveShadow = true; m.userData.real = 1; } }); s.position.sub(new THREE.Vector3(c.x, b.min.y, c.z)); g.add(s); g.scale.setScalar(k); const o = new THREE.Group(); o.add(g); return { model: o }; }
export function photo(file) { const t = new THREE.Texture(); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; t.anisotropy = 4; track(new THREE.ImageLoader().loadAsync(PHOTO + file).then(i => { t.image = i; t.needsUpdate = true; t.userData.ok = 1; })); return t; }

// the same thing many times (goods on a shelf), drawn in one go. P: [x, y, z, turn]
export function rows(id, size, P) {
  const g = new THREE.Group(), e = load(id), fill = () => { const d = e.d, k = size.h ? size.h / d.y : size / Math.max(d.x, d.y, d.z), M = new THREE.Matrix4(), T = new THREE.Matrix4(); e.s.traverse(m => { if (!m.isMesh) return; const I = new THREE.InstancedMesh(m.geometry, m.material, P.length); P.forEach(([x, y, z, r], i) => { M.makeRotationY(r).setPosition(x, y, z).multiply(T.makeScale(k, k, k)).multiply(T.makeTranslation(-e.c.x, -e.lo, -e.c.z)).multiply(m.matrixWorld); I.setMatrixAt(i, M); }); I.receiveShadow = true; I.userData.real = 1; I.computeBoundingSphere(); g.add(I); }); };
  if (e.s) fill(); else e.wait.push(fill); return g;
}
