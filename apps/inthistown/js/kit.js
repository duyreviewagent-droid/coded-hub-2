// Shared bits: seeded random, a box builder that merges everything into one mesh, and blocky 3D props made from tiny pictures.
import * as THREE from 'three';
import { surface, KIND } from './surface.js';
import { tree } from './nature.js';
import { real } from './real.js';
import { thing, madeOf } from './things.js';
import { animal, isAnimal } from './animals.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
export const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
export const rng = s => { let a = typeof s === 'number' ? s >>> 0 : hash(s); return () => { a = (a + 0x6D2B79F5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
export const clamp = (v, a = 0, b = 1) => v < a ? a : v > b ? b : v;
export const lerp = (a, b, k) => a + (b - a) * k;
export const ease = k => { k = clamp(k); return k * k * (3 - 2 * k); };
export const outBack = k => { k = clamp(k); const c = 1.9; return 1 + (c + 1) * (k - 1) ** 3 + c * (k - 1) ** 2; };
export const rbox = (w, h, d, r = .06, seg = 2) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));

// one material for every coloured block in a place
export const blockMat = surface(new THREE.MeshStandardMaterial({ vertexColors: true }));
export const plainMat = surface(new THREE.MeshStandardMaterial({ vertexColors: true }), 'plain');
export const glowMat = new THREE.MeshBasicMaterial({ vertexColors: true, color: new THREE.Color(1.5, 1.5, 1.5) });
export class Build {
  constructor(kind = 'plain', byColor = {}) { this.b = []; this.g = []; this.kind = kind; this.by = byColor; }   // byColor: this colour is made of that
  k(c, o) { return KIND[o.k || this.by[c] || this.kind]; }
  // centre x,z; y is the bottom; ry turns it
  box(x, y, z, w, h, d, c, o = {}) { (o.glow ? this.g : this.b).push([o.r ? rbox(w, h, d, o.r) : new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, o.ry || 0, c, o.rx || 0, o.rz || 0, this.k(c, o)]); return this; }
  cyl(x, y, z, r, h, c, o = {}) { (o.glow ? this.g : this.b).push([new THREE.CylinderGeometry(o.r2 ?? r, r, h, o.seg || 14), x, y + h / 2, z, o.ry || 0, c, o.rx || 0, o.rz || 0, this.k(c, o)]); return this; }
  ball(x, y, z, r, c, o = {}) { const g = o.low ? new THREE.IcosahedronGeometry(r, 1) : new THREE.SphereGeometry(r, 26, 18); if (o.sy) g.scale(1, o.sy, 1); (o.glow ? this.g : this.b).push([g, x, y, z, o.ry || 0, c, 0, 0, this.k(c, o)]); return this; }
  roof(x, y, z, w, h, d, c, ry = 0) { const s = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(0, h)]); const g = new THREE.ExtrudeGeometry(s, { depth: d, bevelEnabled: false }); g.translate(0, 0, -d / 2); this.b.push([g, x, y, z, ry, c, 0, 0, KIND.shingle]); return this; }
  static merge(list) {
    let n = 0; const gs = list.map(l => { const g = l[0].index ? l[0].toNonIndexed() : l[0]; n += g.attributes.position.count; return g; });
    const P = new Float32Array(n * 3), N = new Float32Array(n * 3), C = new Float32Array(n * 3), K = new Float32Array(n); let o = 0; const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), col = new THREE.Color();
    gs.forEach((g, i) => { const [, x, y, z, ry, c, rx, rz, kd = 0] = list[i]; K.fill(kd, o, o + g.attributes.position.count); q.setFromEuler(e.set(rx, ry, rz, 'YXZ')); m.compose(v.set(x, y, z), q, new THREE.Vector3(1, 1, 1)); g.applyMatrix4(m); col.set(c); P.set(g.attributes.position.array, o * 3); N.set(g.attributes.normal.array, o * 3); for (let k = 0; k < g.attributes.position.count; k++) col.toArray(C, (o + k) * 3); o += g.attributes.position.count; g.dispose(); });
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.BufferAttribute(P, 3)); G.setAttribute('normal', new THREE.BufferAttribute(N, 3)); G.setAttribute('color', new THREE.BufferAttribute(C, 3)); G.setAttribute('kind', new THREE.BufferAttribute(K, 1)); G.userData.built = 1; return G;
  }
  done() { const r = new THREE.Group(); if (this.b.length) { const m = new THREE.Mesh(Build.merge(this.b), blockMat); m.castShadow = m.receiveShadow = true; r.add(m); } if (this.g.length) r.add(new THREE.Mesh(Build.merge(this.g), glowMat)); return r; }
}

// ---------- props: every thing is a scanned object (real.js), a made one (things.js) or an animal (animals.js) ----------
// id: [file, longest side on screen, options]
const SCAN = { '⚽': ['football', 1.15], '🎂': ['strawberry_chocolate_cake', 1.7], '🥔': ['sweet_potato', 1.1, { rx: 1.2, tint: '#d9b98c' }], '🍌': ['bananas', 1.4], '🍎': ['food_apple_01', 1], '🍋': ['lemon', 1], '🥛': ['long_life_food', 1.5], '🦆2': ['rubber_duck_toy', 1.2], '🐀': ['street_rat', 1.6], '🐁': ['street_rat', 1.3, { tint: '#d8d2c8' }], '🐟': ['FISH', 1.9], '📄': ['office_notepads', 1.5, { rx: 1.3 }], '🚨': ['fire_alarm', 1.5], '⚔️': ['antique_katana_01', 3.2], '🛡️': ['kite_shield', 2.6], '🔨': ['wooden_hammer_01', 1.8], '👟': ['rubber_boots', 1.9], '🕶️': ['round_spectacles', 1.2], '💻': ['classic_laptop', 2], '🎮': ['gamepad', 1.7, { rx: .9 }], '📷': ['Camera_01', 1.5], '🎸': ['Ukulele_01', 2.6], '🪞': ['ornate_mirror_01', 3.6], '🕯️': ['wooden_candlestick', 1.7], '🔦': ['small_plastic_torch', 1.5], '⏰': ['alarm_clock_01', 1.4], '⌚': ['digital_wrist_watch', 1.4, { rx: 1.1 }], '🧹': ['wooden_broom', 4], '🪣': ['wooden_bucket_01', 1.6], '💊': ['medical_box', 1.9, { rx: .5 }], '🔭': ['binoculars', 1.5], chair: ['SchoolChair_01', 3.2], trash: ['metal_trash_can', 3], box: ['cardboard_box_01', 2.6] }, SAME = { '👀': '👁️', '🌙': 0 };
const SIZE = { '🐔': 1.6, '🐦': 1, '🦆': 1.6, '🐕': 3, '🐈': 2.4, '🐄': 6.4, '🐖': 4, '🐎': 7.4, '🐒': 2.8, '🦝': 2.7, '🐻': 6, '🦁': 6, '🦄': 7.4, '🐸': 1.3, '🦈': 7.5, '🐍': 2.6, '🕷️': 1.8, '🐝': 1.1, '🦖': 11, '🐉': 12, '🧸': 1.8, '🚽': 2.6, '🚿': 6, '🎹': 5, '🥁': 2, '🌵': 4, '⛄': 5, '✈️': 13, '🚀': 9, '🛸': 9, '⛵': 7, '🚂': 11, '🚲': 5, '🛹': 2.6, '🤖': 5.6, '👻': 5, '👽': 4.6, '🚩': 6, '☂️': 3.4, '🎈': 4, '🏆': 2, '👑': 1.4, '🎒': 1.8, '💰': 1.7 };
export const standsAlone = id => (SIZE[id] || SCAN[id]?.[1] || 1.3) > 2.5 || isAnimal(id);   // big things and animals stand on the ground, small ones are held or lie on a table
export const known = id => id === 'sign' || id === 'tree' || !!M[id] || !!SCAN[id] || madeOf(id) || isAnimal(id) || !!SAME[id];
function item(id, size) {
  id = SAME[id] || id; const s = size || SIZE[id] || SCAN[id]?.[1] || 1.3;
  if (SCAN[id]) return real(SCAN[id][0], s, SCAN[id][2]); if (isAnimal(id)) return animal(id, s); if (madeOf(id)) return thing(id, s); return new THREE.Group();
}
export const emojiProp = (id, size) => item(id, size && SCAN[id]?.[1] > 2 ? undefined : size);
// real models for the things that matter most
const M = {
car(c = '#a81c22', c2) { return real('CAR', 13, { paint: c, paint2: c2 || c }); },
  policecar() { const g = M.car('#eef0f2', '#15181d'), b = new Build(); b.box(0, 3.3, -.3, 1.2, .35, .6, '#e02020', { glow: 1 }).box(-.9, 3.3, -.3, 1, .35, .6, '#2050ff', { glow: 1 }); g.add(b.done()); return g; },
  bus() { const b = new Build(); b.box(0, .9, 0, 5, 5.2, 15, '#f2b01c', { r: .4, k: 'paint' }).box(0, 3.4, 0, 5.1, 1.7, 13, '#27313d', { k: 'glass' }).box(0, 2.3, 0, 5.12, .3, 14, '#1b1b1b').box(0, 3, 7.45, 4.2, 2.2, .2, '#27313d'); for (const x of [-2.4, 2.4]) for (const z of [-4.8, 4.8]) b.cyl(x, .1, z, 1.1, .6, '#17181b', { rz: Math.PI / 2 }); return b.done(); },
  basketball() { const b = new Build(); b.ball(0, .62, 0, .62, '#e8772b').cyl(0, .6, 0, .635, .05, '#2a1a12').cyl(0, .6, 0, .635, .05, '#2a1a12', { rx: Math.PI / 2 }); return b.done(); },
phone() { const b = new Build(); b.box(0, 0, 0, .75, 1.42, .1, '#1b1d21', { r: .05, k: 'metal' }).box(.2, 1.12, -.06, .26, .26, .05, '#0c0d10', { r: .04, k: 'gloss' }); const g = b.done(); if (!M.scr) { const c = document.createElement('canvas'); c.width = 256; c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#f4f5f7'; x.fillRect(0, 0, 256, 512); x.fillStyle = '#fff'; x.fillRect(0, 0, 256, 64); x.fillStyle = '#222'; x.font = '600 15px Helvetica'; x.fillText('9:41', 18, 22); x.textAlign = 'center'; x.fillText('Unknown', 128, 50); x.fillStyle = '#ddd'; x.fillRect(0, 64, 256, 1); [[14, 90, 150, '#e3e4e8'], [92, 136, 150, '#2f7cf6'], [14, 182, 120, '#e3e4e8'], [14, 216, 178, '#e3e4e8'], [122, 262, 120, '#2f7cf6'], [14, 308, 160, '#e3e4e8'], [72, 354, 170, '#2f7cf6']].forEach(([a, y, w, k]) => { x.fillStyle = k; x.beginPath(); x.roundRect(a, y, w, 32, 15); x.fill(); x.fillStyle = k === '#2f7cf6' ? 'rgba(255,255,255,.85)' : 'rgba(40,40,50,.75)'; for (let q = a + 14; q < a + w - 22; q += 26) x.fillRect(q, y + 14, 20, 4); }); x.strokeStyle = '#c8c9ce'; x.beginPath(); x.roundRect(16, 462, 224, 34, 17); x.stroke(); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; M.scr = new THREE.MeshBasicMaterial({ map: t }); } const s = new THREE.Mesh(new THREE.PlaneGeometry(.68, 1.34), M.scr); s.position.set(0, .71, .053); g.add(s); return g; },
  bed() { const b = new Build('cloth', { '#7a4a2a': 'wood', '#6a3d20': 'wood' }); b.box(0, 0, 0, 5, 1.1, 8, '#7a4a2a', { r: .1 }).box(0, 1.1, 0, 4.7, .7, 7.6, '#f4f4f4', { r: .25 }).box(0, 1.25, 1.2, 4.9, .75, 5.2, '#5b6f86', { r: .3 }).box(0, 1.8, -2.9, 3, .5, 1.5, '#fff', { r: .2 }).box(0, 0, -4.1, 5, 3.6, .4, '#6a3d20', { r: .1 }); return b.done(); },
  tv() { const g = new THREE.Group(), a = real('modern_wooden_cabinet', { w: 6 }), b = real('television_02', { h: 3 }); b.position.y = 1.75; g.add(a, b); return g; },
  chair() { const b = new Build('wood', { '#3c3f45': 'metal' }); b.box(0, 1.5, 0, 2, .3, 2, '#c98a4b').box(0, 1.8, -.9, 2, 2.4, .25, '#c98a4b'); for (const x of [-.8, .8]) for (const z of [-.8, .8]) b.box(x, 0, z, .25, 1.5, .25, '#3c3f45'); return b.done(); },
  tree(s = 1, i = 0) { return tree(s, i); },
  trash() { const b = new Build('metal'); b.cyl(0, 0, 0, 1, 2.6, '#6f7a83', { r2: 1.15 }).cyl(0, 2.6, 0, 1.25, .25, '#8f9aa3'); return b.done(); },
  box() { const b = new Build('sand'); b.box(0, 0, 0, 2.2, 2, 2.2, '#c99a62', { r: .06 }).box(0, .01, 0, .5, 2.02, 2.24, '#e8d2ab'); return b.done(); },
  door() { const b = new Build('wood', { '#e9c14a': 'metal' }); b.box(0, 0, 0, 4, 7.4, .4, '#efe9dc').box(0, 0, .1, 3.3, 7, .4, '#8a3b2c').box(1.2, 3.2, .4, .3, .3, .3, '#e9c14a').box(0, 4, .28, 2.2, 2.2, .1, '#793023').box(0, 1, .28, 2.2, 2.2, .1, '#793023'); return b.done(); },
  ice() { const m = new THREE.Mesh(rbox(5, 6.4, 3, .3), new THREE.MeshPhysicalMaterial({ color: '#a9e4ff', transparent: true, opacity: .42, roughness: .08, metalness: 0, clearcoat: 1 })); m.position.y = 3.2; const g = new THREE.Group(); g.add(m); return g; }
};
export function signProp(text, img) {
  const c = document.createElement('canvas'); c.width = 768; c.height = 512; const x = c.getContext('2d'); x.fillStyle = '#fffdf5'; x.fillRect(0, 0, 768, 512); x.strokeStyle = '#d8342c'; x.lineWidth = 26; x.strokeRect(20, 20, 728, 472);
  if (img) { const k = Math.max(768 / img.width, 512 / img.height); x.drawImage(img, 384 - img.width * k / 2, 256 - img.height * k / 2, img.width * k, img.height * k); }
  else { x.fillStyle = '#191919'; x.textAlign = 'center'; x.textBaseline = 'middle'; let s = 110, L; do { x.font = `900 ${s}px "Arial Black",Arial,sans-serif`; L = wrap(x, String(text || 'TOWN RULE').toUpperCase(), 660); s -= 6; } while ((L.length * s * 1.12 > 430 || L.some(l => x.measureText(l).width > 670)) && s > 26); L.forEach((l, i) => x.fillText(l, 384, 260 + (i - (L.length - 1) / 2) * s * 1.14)); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  const b = new Build('wood'); b.box(-2.6, 0, -.1, .35, 7, .35, '#8a5a34').box(2.6, 0, -.1, .35, 7, .35, '#8a5a34').box(0, 3.2, 0, 7.2, 4.9, .3, '#8a5a34', { r: .06 }); const g = b.done();
  const f = new THREE.Mesh(new THREE.PlaneGeometry(6.8, 4.5), new THREE.MeshStandardMaterial({ map: t, roughness: .7, emissive: '#ffffff', emissiveMap: t, emissiveIntensity: .12 })); f.position.set(0, 5.65, .17); g.add(f); g.userData.own = [t, f.material, f.geometry]; return g;
}
export function wrap(x, s, w) { const o = []; let l = ''; for (const k of s.split(/\s+/)) { const t = l ? l + ' ' + k : k; if (l && x.measureText(t).width > w) { o.push(l); l = k; } else l = t; } if (l) o.push(l); return o; }
export function makeProp(id, opt = {}) {
  if (id === 'sign') return signProp(opt.text, opt.img);
  if (id === 'tree') return M.tree(1, opt.seed || 0); if (SCAN[id]) return item(id, opt.size); if (M[id]) return M[id](opt.color);
  return item(id, opt.size);
}
export const modelNames = Object.keys(M);
