// Hand-built models for the gameplay pieces, made from physically based materials so they sit in the
// photo-scanned world: brass cogs, a lamp checkpoint, buttons, springs, crushers, tool targets and the
// creatures for each world.
import * as THREE from 'three';
import { boxGeo, cylGeo, plain, surface } from './assets.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const M = o => plain(o);
export const BRASS = () => M({ color: 0xd9a54a, metal: 1, rough: 0.28 });
export const STEEL = () => M({ color: 0xb8bcc2, metal: 1, rough: 0.32 });
export const DARKSTEEL = () => M({ color: 0x3a3c40, metal: 1, rough: 0.45 });
export const RUBBER = c => M({ color: c ?? 0x222222, rough: 0.85 });
const mesh = (g, m, shadow = true) => { const o = new THREE.Mesh(g, m); o.castShadow = shadow; o.receiveShadow = true; return o; };

// a gear shape (extruded) — used for collectible cogs, clockwork, jam targets
export function gearGeo(r, teeth, depth, hole = 0.3, toothH = 0.18, bevel = true) {
  const s = new THREE.Shape();
  const N = teeth * 4;
  for (let i = 0; i <= N; i++) {
    const a = i / N * Math.PI * 2, k = i % 4;
    const rr = k === 1 || k === 2 ? r : r * (1 - toothH);
    const x = Math.cos(a) * rr, y = Math.sin(a) * rr;
    if (i === 0) s.moveTo(x, y); else s.lineTo(x, y);
  }
  if (hole > 0) { const h = new THREE.Path(); h.absarc(0, 0, r * hole, 0, Math.PI * 2, true); s.holes.push(h); }
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel, bevelThickness: depth * 0.12, bevelSize: r * 0.03, bevelSegments: 2, curveSegments: 6 });
  g.translate(0, 0, -depth / 2);
  return g;
}
export function cogToken() { return new THREE.Mesh(gearGeo(0.32, 10, 0.08, 0.32, 0.22), M({ color: 0xffc552, metal: 1, rough: 0.22, emissive: 0x6a3a00, ei: 0.35 })); }

// checkpoint: a little brass lamp (a real light) that brightens when you reach it
export function lampPost() {
  const g = new THREE.Group();
  const base = mesh(cylGeo(0.5, 0.25, 1, 20), DARKSTEEL()); base.position.y = 0.125; g.add(base);
  const pole = mesh(cylGeo(0.07, 2.4, 1, 10), BRASS()); pole.position.y = 1.4; g.add(pole);
  const glass = mesh(new THREE.SphereGeometry(0.28, 20, 14), new THREE.MeshStandardMaterial({ color: 0xfff1cc, emissive: 0xffb357, emissiveIntensity: 0.5, roughness: 0.2 }), false); glass.position.y = 2.75; g.add(glass);
  const cap = mesh(new THREE.ConeGeometry(0.34, 0.22, 16), BRASS()); cap.position.y = 3.05; g.add(cap);
  g.userData.glow = glass;   // no real light per lamp (lots of lights = lag); the glow + bloom sells it
  return g;
}
// chapter exit: a beam of warm light with a slowly turning ring (Tick showing the way)
export function beacon() {
  const g = new THREE.Group();
  const beam = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 1.8, 40, 32, 1, true), new THREE.MeshBasicMaterial({ color: 0xffd28a, transparent: true, opacity: 0.08, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
  beam.position.y = 20; g.add(beam);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.07, 10, 60), M({ color: 0xffd28a, emissive: 0xffa040, ei: 2, metal: 1, rough: 0.3 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.15; g.add(ring);
  const ring2 = ring.clone(); ring2.scale.setScalar(0.7); ring2.position.y = 0.3; g.add(ring2);
  const light = new THREE.PointLight(0xffc070, 8, 18, 1.6); light.position.y = 2; g.add(light);
  g.userData.ring = ring; g.userData.beam = beam;
  return g;
}
// a polaroid floating in the air (the chapter's memory)
export function polaroid() {
  const g = new THREE.Group();
  const card = mesh(boxGeo(0.9, 1.05, 0.03), M({ color: 0xf3ede0, rough: 0.8 }));
  const c = document.createElement('canvas'); c.width = 128; c.height = 128; const x = c.getContext('2d');
  const gr = x.createLinearGradient(0, 0, 128, 128); gr.addColorStop(0, '#8a6c48'); gr.addColorStop(1, '#2a2018'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  x.fillStyle = 'rgba(255,230,180,.55)'; x.beginPath(); x.arc(45, 70, 16, 0, 7); x.arc(85, 66, 20, 0, 7); x.fill();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  const pic = new THREE.Mesh(new THREE.PlaneGeometry(0.76, 0.72), M({ map: t, rough: 0.4, emissive: 0x332211, ei: 0.4 }));
  pic.position.set(0, 0.08, 0.017); card.add(pic);
  const back = pic.clone(); back.rotation.y = Math.PI; back.position.z = -0.017; card.add(back);
  g.add(card);
  return g;
}
export function buttonModel(r = 1.1, color = 0xc0392b) {
  const g = new THREE.Group();
  const base = mesh(cylGeo(r * 1.25, 0.3, 1, 28), DARKSTEEL()); base.position.y = 0.15; g.add(base);
  const cap = new THREE.Group(); const c = mesh(cylGeo(r, 0.32, 1, 28), M({ color, rough: 0.35, physical: true, clearcoat: 0.7 })); c.position.y = 0.42; cap.add(c); g.add(cap);
  g.userData.cap = cap; return g;
}
export function plateModel(r = 1.3) {
  const g = new THREE.Group();
  const base = mesh(cylGeo(r * 1.15, 0.12, 1, 28), DARKSTEEL()); base.position.y = 0.06; g.add(base);
  const cap = new THREE.Group(); const c = mesh(cylGeo(r, 0.12, 1, 28), BRASS()); c.position.y = 0.16; cap.add(c); g.add(cap);
  g.userData.cap = cap; return g;
}
export function springModel(r = 1) {
  const g = new THREE.Group();
  const base = mesh(cylGeo(r, 0.2, 1, 24), DARKSTEEL()); base.position.y = 0.1; g.add(base);
  const coil = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 60 }, (_, i) => V(Math.cos(i * 0.6) * r * 0.62, 0.2 + i * 0.012, Math.sin(i * 0.6) * r * 0.62))), 120, 0.05, 6), STEEL());
  coil.castShadow = true; g.add(coil);
  const top = mesh(cylGeo(r * 0.92, 0.18, 1, 24), M({ color: 0xe8b33a, rough: 0.4, physical: true, clearcoat: 0.5 })); top.position.y = 1.0; top.userData.y0 = 1.0; g.add(top);
  g.userData.top = top; return g;
}
// hook / ring anchors
export function hookModel(kind) {
  const g = new THREE.Group();
  const col = { hook: 0x9aa0a8, flower: 0xe85a8a, ring: 0xd9a54a, magnet: 0x2e6be6 }[kind] || 0xaaaaaa;
  if (kind === 'flower') {
    const stem = mesh(cylGeo(0.07, 3, 1, 8), M({ color: 0x3f7a2a, rough: 0.7 })); stem.position.y = 1.5; g.add(stem);
    for (let i = 0; i < 6; i++) { const p = mesh(new THREE.SphereGeometry(0.4, 12, 8), M({ color: col, rough: 0.6, sheen: 1, physical: true })); p.scale.set(1, 0.35, 0.6); const a = i / 6 * Math.PI * 2; p.position.set(Math.cos(a) * 0.45, 3, Math.sin(a) * 0.45); p.rotation.y = -a; g.add(p); }
    const glow = mesh(new THREE.SphereGeometry(0.25, 14, 10), M({ color: 0xffe066, emissive: 0xffc020, ei: 0.4, rough: 0.5 })); glow.position.y = 3.05; g.add(glow); g.userData.glow = glow; g.userData.tip = V(0, 3, 0);
  } else if (kind === 'magnet') {
    const plate = mesh(cylGeo(0.75, 0.3, 1, 24), M({ color: col, metal: 0.6, rough: 0.3, emissive: 0x0a2a80, ei: 0.4 })); plate.rotation.x = Math.PI / 2; g.add(plate);
    const rim = mesh(new THREE.TorusGeometry(0.75, 0.08, 8, 30), STEEL()); g.add(rim);
    g.userData.glow = plate; g.userData.tip = V(0, 0, 0);
  } else {
    const ring = mesh(new THREE.TorusGeometry(kind === 'ring' ? 0.55 : 0.35, 0.07, 10, 28), M({ color: col, metal: 1, rough: 0.3, emissive: kind === 'ring' ? 0x553300 : 0x000000, ei: 0.4 }));
    g.add(ring);
    const stem = mesh(cylGeo(0.06, 1.2, 1, 8), STEEL()); stem.position.y = 0.9; g.add(stem);
    g.userData.glow = ring; g.userData.tip = V(0, 0, 0);
  }
  return g;
}
export function bellModel() {
  const g = new THREE.Group();
  const pts = []; for (let i = 0; i <= 12; i++) { const t = i / 12; pts.push(new THREE.Vector2(0.15 + Math.pow(t, 1.8) * 0.75, -t * 1.2)); }
  const b = mesh(new THREE.LatheGeometry(pts, 24), BRASS()); b.material.side = THREE.DoubleSide; g.add(b);
  const top = mesh(new THREE.TorusGeometry(0.15, 0.05, 8, 16), BRASS()); top.position.y = 0.12; g.add(top);
  return g;
}
export function crateModel(s = 2.4) {
  const g = new THREE.Group();
  const b = mesh(boxGeo(s, s, s, 2), surface('metal_plate', { metal: 1, tile: 2.4 })); g.add(b);
  const band = M({ color: 0x8a1f1a, metal: 0.5, rough: 0.5 });
  for (const y of [-s * 0.38, s * 0.38]) { const r = mesh(boxGeo(s * 1.02, s * 0.1, s * 1.02), band); r.position.y = y; g.add(r); }
  return g;
}
export function seedlingModel() {
  const g = new THREE.Group();
  const soil = mesh(cylGeo(0.55, 0.3, 1, 18), surface('forest_ground_04', { tile: 1 })); soil.position.y = 0.15; g.add(soil);
  const sprout = new THREE.Group();
  const stem = mesh(cylGeo(0.04, 0.5, 1, 6), M({ color: 0x5a9a2a, rough: 0.6 })); stem.position.y = 0.55; sprout.add(stem);
  for (const s of [-1, 1]) { const l = mesh(new THREE.SphereGeometry(0.16, 10, 6), M({ color: 0x6abf3a, rough: 0.5, physical: true, sheen: 0.5 })); l.scale.set(1, 0.25, 0.55); l.position.set(s * 0.14, 0.8, 0); l.rotation.z = s * 0.4; sprout.add(l); }
  g.add(sprout); g.userData.sprout = sprout;
  const ring = mesh(new THREE.TorusGeometry(0.62, 0.04, 6, 30), M({ color: 0x9fe8ff, emissive: 0x3fa0ff, ei: 0.6 }), false); ring.rotation.x = Math.PI / 2; ring.position.y = 0.32; g.add(ring);
  return g;
}
// a big leaf platform (grown by watering)
export function leafModel(w, l) {
  const s = new THREE.Shape(); s.moveTo(0, -l / 2); s.bezierCurveTo(w * 0.7, -l * 0.3, w * 0.6, l * 0.3, 0, l / 2); s.bezierCurveTo(-w * 0.6, l * 0.3, -w * 0.7, -l * 0.3, 0, -l / 2);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.04, bevelSize: 0.05, bevelSegments: 1, curveSegments: 14 });
  g.rotateX(-Math.PI / 2);
  const m = mesh(g, M({ color: 0x4f8f2c, rough: 0.55, physical: true, sheen: 0.6, clearcoat: 0.3 }));
  const vein = mesh(boxGeo(0.06, 0.03, l * 0.9), M({ color: 0x9cc96a, rough: 0.6 })); vein.position.y = 0.17; m.add(vein);
  return m;
}
export function bigFlowerModel(r = 1.4) {
  const g = new THREE.Group();
  const head = mesh(cylGeo(r * 0.45, 0.4, 1, 20), M({ color: 0xf5c518, rough: 0.8 })); head.position.y = 0.2; g.add(head);
  for (let i = 0; i < 10; i++) { const p = mesh(new THREE.SphereGeometry(r * 0.38, 12, 8), M({ color: 0xffffff, rough: 0.6, physical: true, sheen: 1 })); p.scale.set(1, 0.18, 0.45); const a = i / 10 * Math.PI * 2; p.position.set(Math.cos(a) * r * 0.75, 0.15, Math.sin(a) * r * 0.75); p.rotation.y = -a; g.add(p); }
  return g;
}
export function nailModel(len = 1.0) {
  const g = new THREE.Group();
  const shaft = mesh(cylGeo(0.035, len, 1, 8), STEEL()); shaft.rotation.x = Math.PI / 2; shaft.position.z = -len / 2; g.add(shaft);
  const head = mesh(cylGeo(0.11, 0.04, 1, 14), STEEL()); head.rotation.x = Math.PI / 2; g.add(head);
  return g;
}
export function ventModel(r = 1.6) {
  const g = new THREE.Group();
  const ring = mesh(cylGeo(r, 0.4, 1, 28), DARKSTEEL()); ring.position.y = 0.2; g.add(ring);
  const grill = M({ color: 0x55585e, metal: 1, rough: 0.5 });
  for (let i = -3; i <= 3; i++) { const b = mesh(boxGeo(r * 1.9 * Math.sqrt(Math.max(0.05, 1 - (i / 3.5) ** 2)), 0.06, 0.08), grill); b.position.set(0, 0.42, i * r * 0.27); g.add(b); }
  const fan = new THREE.Group();
  for (let i = 0; i < 4; i++) { const bl = mesh(boxGeo(r * 0.85, 0.04, 0.35), STEEL()); bl.position.x = r * 0.42; const h = new THREE.Group(); h.rotation.y = i * Math.PI / 2; bl.rotation.x = 0.4; h.add(bl); fan.add(h); }
  fan.position.y = 0.3; g.add(fan); g.userData.fan = fan;
  return g;
}

// ---------------------------------------------------------------- creatures (one family per world)
function legsOn(body, n, len, col, r) {
  const legs = [];
  const m = M({ color: col, rough: 0.5, metal: 0.2 });
  for (let i = 0; i < n; i++) {
    const side = i % 2 ? 1 : -1, row = Math.floor(i / 2);
    const piv = new THREE.Group(); piv.position.set(side * r * 0.7, 0.2, (row - (n / 4 - 0.5)) * r * 0.55);
    const l = mesh(cylGeo(0.035, len, 1, 5), m); l.position.set(side * len * 0.35, -len * 0.25, 0); l.rotation.z = side * 1.0; piv.add(l);
    body.add(piv); legs.push(piv);
  }
  return legs;
}
export function enemyModel(kind) {
  const g = new THREE.Group();
  if (kind === 'tinbeetle') {           // wind-up tin beetle with a key
    const shell = mesh(new THREE.SphereGeometry(0.75, 20, 12, 0, Math.PI * 2, 0, Math.PI / 2), M({ color: 0xb33a2a, metal: 0.8, rough: 0.35 })); shell.scale.set(1, 0.75, 1.25); shell.position.y = 0.35; g.add(shell);
    const belly = mesh(cylGeo(0.72, 0.18, 1, 20), STEEL()); belly.scale.z = 1.25; belly.position.y = 0.33; g.add(belly);
    const head = mesh(new THREE.SphereGeometry(0.35, 14, 10), DARKSTEEL()); head.position.set(0, 0.45, 0.85); g.add(head);
    for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(0.09, 10, 8), M({ color: 0xffffff, emissive: 0xffaa00, ei: 1.5 }), false); e.position.set(s * 0.15, 0.58, 1.12); g.add(e); }
    const key = new THREE.Group(); const sh = mesh(cylGeo(0.04, 0.5, 1, 6), BRASS()); sh.position.y = 0.25; key.add(sh);
    for (const s of [-1, 1]) { const w = mesh(new THREE.TorusGeometry(0.16, 0.04, 6, 16), BRASS()); w.position.set(s * 0.16, 0.55, 0); w.rotation.y = Math.PI / 2; key.add(w); }
    key.position.y = 0.85; g.add(key); g.userData.key = key;
    g.userData.legs = legsOn(g, 6, 0.6, 0x222222, 0.8);
  } else if (kind === 'beetle' || kind === 'roach' || kind === 'crab' || kind === 'snowcrab') {
    const col = { beetle: 0x1d3a1a, roach: 0x4a2a12, crab: 0xc0432a, snowcrab: 0xdfe8f0 }[kind];
    const shell = mesh(new THREE.SphereGeometry(0.7, 20, 12), M({ color: col, rough: 0.25, physical: true, clearcoat: 1, metal: kind === 'beetle' ? 0.4 : 0 })); shell.scale.set(kind.includes('crab') ? 1.4 : 1, 0.5, kind.includes('crab') ? 1 : 1.4); shell.position.y = 0.5; g.add(shell);
    for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(0.08, 8, 6), M({ color: 0x050505, rough: 0.1 })); e.position.set(s * 0.22, 0.75, kind.includes('crab') ? 0.6 : 0.9); g.add(e); }
    if (kind.includes('crab')) for (const s of [-1, 1]) { const c = mesh(new THREE.SphereGeometry(0.32, 12, 8), shell.material); c.scale.set(1, 0.6, 1.4); c.position.set(s * 0.95, 0.55, 0.65); g.add(c); }
    if (kind === 'roach') for (const s of [-1, 1]) { const a = mesh(cylGeo(0.015, 1.2, 1, 4), M({ color: 0x3a2010 })); a.position.set(s * 0.2, 0.8, 1.3); a.rotation.x = 1.1; a.rotation.z = s * 0.3; g.add(a); }
    g.userData.legs = legsOn(g, kind.includes('crab') ? 8 : 6, 0.7, kind === 'snowcrab' ? 0xaab8c8 : 0x1a1a1a, 0.9);
  } else if (kind === 'wasp' || kind === 'moth' || kind === 'gull' || kind === 'bat') {
    const body = mesh(new THREE.SphereGeometry(0.35, 14, 10), M({ color: kind === 'wasp' ? 0xe0a51a : kind === 'gull' ? 0xeeeeee : 0x5a4a3a, rough: 0.5, physical: true, sheen: 0.4 })); body.scale.set(0.8, 0.8, 1.7); g.add(body);
    if (kind === 'wasp') for (let i = 0; i < 3; i++) { const s = mesh(cylGeo(0.3, 0.08, 1, 14), M({ color: 0x111111, rough: 0.5 })); s.rotation.x = Math.PI / 2; s.position.z = -0.15 - i * 0.2; s.scale.setScalar(1 - i * 0.18); g.add(s); }
    if (kind === 'wasp') { const st = mesh(new THREE.ConeGeometry(0.06, 0.35, 6), M({ color: 0x111111 })); st.rotation.x = -Math.PI / 2; st.position.z = -0.75; g.add(st); }
    const head = mesh(new THREE.SphereGeometry(0.22, 12, 8), M({ color: kind === 'gull' ? 0xffffff : 0x222222, rough: 0.4 })); head.position.z = 0.6; g.add(head);
    if (kind === 'gull') { const beak = mesh(new THREE.ConeGeometry(0.07, 0.35, 6), M({ color: 0xf0b020 })); beak.rotation.x = Math.PI / 2; beak.position.z = 0.9; g.add(beak); }
    const wm = M({ color: kind === 'wasp' ? 0xddeeff : kind === 'gull' ? 0xf4f4f4 : 0x6a5a48, rough: 0.3, transparent: kind === 'wasp', opacity: 0.45, side: THREE.DoubleSide });
    const wings = [];
    for (const s of [-1, 1]) { const piv = new THREE.Group(); piv.position.set(s * 0.2, 0.2, 0.1); const w = new THREE.Mesh(new THREE.PlaneGeometry(kind === 'gull' ? 1.6 : 0.9, kind === 'gull' ? 0.6 : 0.4), wm); w.rotation.x = -Math.PI / 2; w.position.x = s * (kind === 'gull' ? 0.8 : 0.45); piv.add(w); piv.userData.side = s; g.add(piv); wings.push(piv); }
    g.userData.wings = wings;
  } else if (kind === 'soldier') {        // toy soldier
    const red = M({ color: 0xa8201a, rough: 0.4, physical: true, clearcoat: 0.8 }), blk = M({ color: 0x111111, rough: 0.3, physical: true, clearcoat: 0.8 }), skin = M({ color: 0xe8b890, rough: 0.5 });
    const body = mesh(cylGeo(0.3, 0.8, 1, 14), red); body.position.y = 1.0; g.add(body);
    for (const s of [-1, 1]) { const l = mesh(cylGeo(0.12, 0.7, 1, 8), blk); l.position.set(s * 0.14, 0.35, 0); g.add(l); }
    const head = mesh(new THREE.SphereGeometry(0.22, 12, 10), skin); head.position.y = 1.6; g.add(head);
    const hat = mesh(cylGeo(0.2, 0.55, 1, 12), blk); hat.position.y = 1.95; g.add(hat);
    const gun = mesh(cylGeo(0.04, 1.0, 1, 6), DARKSTEEL()); gun.position.set(0.32, 1.1, 0.2); gun.rotation.x = 0.2; g.add(gun);
    g.userData.head = g;
  } else if (kind === 'mouse') {         // clockwork mouse
    const body = mesh(new THREE.SphereGeometry(0.55, 16, 12), M({ color: 0x9a9aa0, metal: 0.9, rough: 0.3 })); body.scale.set(0.8, 0.7, 1.4); body.position.y = 0.45; g.add(body);
    for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(0.22, 12, 8), BRASS()); e.scale.z = 0.3; e.position.set(s * 0.28, 0.85, 0.5); g.add(e); }
    const tail = mesh(new THREE.TorusGeometry(0.3, 0.03, 6, 20, Math.PI * 1.4), BRASS()); tail.position.set(0, 0.5, -0.75); tail.rotation.y = Math.PI / 2; g.add(tail);
    g.userData.legs = legsOn(g, 4, 0.4, 0x777777, 0.6);
  } else if (kind === 'rat') {
    const fur = M({ color: 0x5a5048, rough: 0.9, physical: true, sheen: 1, sheenRoughness: 0.6 });
    const body = mesh(new THREE.SphereGeometry(0.6, 16, 12), fur); body.scale.set(0.8, 0.7, 1.5); body.position.y = 0.55; g.add(body);
    const head = mesh(new THREE.ConeGeometry(0.35, 0.8, 12), fur); head.rotation.x = Math.PI / 2; head.position.set(0, 0.6, 1.1); g.add(head);
    for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(0.17, 10, 8), M({ color: 0xd9a0a0, rough: 0.6 })); e.scale.z = 0.3; e.position.set(s * 0.25, 0.9, 0.85); g.add(e); }
    const tail = mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 0.4, -0.8), V(0.2, 0.2, -1.5), V(-0.2, 0.15, -2.2)]), 12, 0.05, 6), M({ color: 0xc89090, rough: 0.5 })); g.add(tail);
    g.userData.legs = legsOn(g, 4, 0.45, 0x5a5048, 0.6);
  } else if (kind === 'cannon' || kind === 'toaster' || kind === 'corkgun' || kind === 'snowman' || kind === 'pipe') {
    const head = new THREE.Group();
    if (kind === 'snowman') {
      const snow = M({ color: 0xf4f6fa, rough: 0.8 });
      const b1 = mesh(new THREE.SphereGeometry(0.9, 18, 12), snow); b1.position.y = 0.8; g.add(b1);
      const b2 = mesh(new THREE.SphereGeometry(0.62, 18, 12), snow); b2.position.y = 1.95; head.add(b2);
      const nose = mesh(new THREE.ConeGeometry(0.1, 0.5, 8), M({ color: 0xff7a1a, rough: 0.6 })); nose.rotation.x = Math.PI / 2; nose.position.set(0, 2.0, 0.75); head.add(nose);
      for (const s of [-1, 1]) { const e = mesh(new THREE.SphereGeometry(0.07, 8, 6), M({ color: 0x111111 })); e.position.set(s * 0.22, 2.15, 0.55); head.add(e); }
    } else {
      const col = kind === 'toaster' ? 0xc8ccd2 : kind === 'corkgun' ? 0x7a5230 : 0x34363a;
      const base = mesh(cylGeo(0.8, 0.5, 1, 18), DARKSTEEL()); base.position.y = 0.25; g.add(base);
      const barrel = mesh(cylGeo(0.35, 1.6, 1, 16), M({ color: col, metal: kind === 'corkgun' ? 0 : 1, rough: 0.35 })); barrel.rotation.x = Math.PI / 2 - 0.5; barrel.position.set(0, 1.1, 0.4); head.add(barrel);
      const ball = mesh(new THREE.SphereGeometry(0.55, 16, 12), M({ color: col, metal: kind === 'corkgun' ? 0 : 1, rough: 0.35 })); ball.position.y = 0.9; head.add(ball);
    }
    g.add(head); g.userData.head = head;
  }
  return g;
}
