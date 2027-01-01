// Platforms dressed as real everyday things, giant next to you: books, rulers, matchboxes, LEGO-style bricks,
// dominoes, playing cards, toast, cheese, plates, coins, watch faces, presents, paint-tin lids, tree rings…
// Each skin returns [{ geo, mat }] parts centred on the platform (size w × h × l) so they merge like any slab.
import * as THREE from 'three';

const texCache = new Map();
function canvasTex(key, w, h, draw) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); draw(g, w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache.set(key, t); return t;
}
const matCache = new Map();
function mat(key, o) { if (matCache.has(key)) return matCache.get(key); const m = new THREE.MeshStandardMaterial(o); m.userData.surface = o.surface || 'wood'; matCache.set(key, m); return m; }
const rnd = (s => () => (s = (s * 16807) % 2147483647) / 2147483647)(12345);
const noise = (g, w, h, a, col = '0,0,0') => { for (let i = 0; i < w * h / 40; i++) { g.fillStyle = `rgba(${col},${Math.random() * a})`; g.fillRect(Math.random() * w, Math.random() * h, 1 + Math.random() * 2, 1 + Math.random() * 2); } };
const box = (w, h, d, x = 0, y = 0, z = 0) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cyl = (r, h, y = 0, seg = 40) => new THREE.CylinderGeometry(r, r, h, seg).translate(0, y, 0);

// ---------- textures
const BOOK_COLS = ['#6b1f1a', '#1f3a5a', '#2f4a2a', '#5a3a1a', '#3a2a4a', '#7a5a1a', '#1a1a1a'];
const bookCover = i => canvasTex('book' + i, 256, 256, (g, w, h) => {
  g.fillStyle = BOOK_COLS[i % BOOK_COLS.length]; g.fillRect(0, 0, w, h); noise(g, w, h, 0.25);
  g.strokeStyle = 'rgba(220,180,90,.8)'; g.lineWidth = 4; g.strokeRect(18, 18, w - 36, h - 36);
  g.fillStyle = 'rgba(230,190,100,.9)'; g.font = 'bold 22px Georgia'; g.textAlign = 'center';
  const titles = ['CLOCKS & TIME', 'THE BOOK OF KNOTS', 'TWO BROTHERS', 'TIDES', 'JOINERY', 'THE LIGHTHOUSE', 'GEARS'];
  g.fillText(titles[i % titles.length], w / 2, h / 2); g.font = 'italic 14px Georgia'; g.fillText('J. Hartley', w / 2, h / 2 + 30);
});
const pages = canvasTex('pages', 64, 256, (g, w, h) => { g.fillStyle = '#efe6d0'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 2) { g.fillStyle = `rgba(120,100,70,${0.1 + Math.random() * 0.2})`; g.fillRect(x, 0, 1, h); } });
const ruler = canvasTex('ruler', 1024, 128, (g, w, h) => {
  g.fillStyle = '#e8c547'; g.fillRect(0, 0, w, h); noise(g, w, h, 0.15);
  g.fillStyle = '#1a1a1a'; g.font = 'bold 20px Helvetica'; g.textAlign = 'center';
  for (let i = 0; i <= 100; i++) { const x = 12 + i * (w - 24) / 100; const L = i % 10 === 0 ? 46 : i % 5 === 0 ? 32 : 20; g.fillRect(x - 1, 0, 2, L); if (i % 10 === 0) g.fillText(String(i / 10), x, 74); }
});
const matchbox = canvasTex('matchbox', 256, 160, (g, w, h) => {
  g.fillStyle = '#c9302c'; g.fillRect(0, 0, w, h); g.fillStyle = '#f2e3c0'; g.fillRect(14, 14, w - 28, h - 28);
  g.fillStyle = '#c9302c'; g.font = 'bold 30px Georgia'; g.textAlign = 'center'; g.fillText('SAFETY', w / 2, 62); g.fillText('MATCHES', w / 2, 98);
  g.fillStyle = '#1a3a6a'; g.font = '16px Georgia'; g.fillText('★ Lighthouse Brand ★', w / 2, 128);
});
const domino = n => canvasTex('dom' + n, 128, 256, (g, w, h) => {
  g.fillStyle = '#111'; g.fillRect(0, 0, w, h); g.fillStyle = '#ddd'; g.fillRect(8, h / 2 - 2, w - 16, 4);
  const pip = (cx, cy) => { g.beginPath(); g.arc(cx, cy, 10, 0, 7); g.fill(); };
  const P = { 1: [[.5, .5]], 2: [[.25, .25], [.75, .75]], 3: [[.25, .25], [.5, .5], [.75, .75]], 4: [[.25, .25], [.75, .25], [.25, .75], [.75, .75]], 5: [[.25, .25], [.75, .25], [.5, .5], [.25, .75], [.75, .75]], 6: [[.25, .2], [.75, .2], [.25, .5], [.75, .5], [.25, .8], [.75, .8]] };
  g.fillStyle = '#f4f4f4';
  for (const [half, k] of [[0, (n % 6) + 1], [1, ((n * 3) % 6) + 1]]) for (const [px, py] of P[k]) pip(px * w, half * h / 2 + py * h / 2);
});
const card = n => canvasTex('card' + n, 180, 256, (g, w, h) => {
  g.fillStyle = '#fbfaf5'; g.fillRect(0, 0, w, h); const suit = ['♥', '♠', '♦', '♣'][n % 4], red = n % 2 === 0;
  g.fillStyle = red ? '#c0201a' : '#111'; g.font = 'bold 30px Georgia'; g.fillText(['A', 'K', 'Q', 'J', '7', '9'][n % 6], 12, 36); g.font = '28px serif'; g.fillText(suit, 14, 64);
  g.font = '110px serif'; g.textAlign = 'center'; g.fillText(suit, w / 2, h / 2 + 38);
});
const toast = canvasTex('toast', 256, 256, (g, w, h) => {
  g.fillStyle = '#7a4a1e'; g.fillRect(0, 0, w, h); const gr = g.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w * 0.55); gr.addColorStop(0, '#e9b86a'); gr.addColorStop(0.75, '#c88a3e'); gr.addColorStop(1, 'rgba(120,70,30,1)');
  g.fillStyle = gr; g.fillRect(14, 14, w - 28, h - 28); for (let i = 0; i < 500; i++) { g.fillStyle = `rgba(90,50,20,${Math.random() * 0.4})`; g.beginPath(); g.arc(20 + Math.random() * (w - 40), 20 + Math.random() * (h - 40), Math.random() * 3, 0, 7); g.fill(); }
});
const cheese = canvasTex('cheese', 256, 256, (g, w, h) => { g.fillStyle = '#f2c24a'; g.fillRect(0, 0, w, h); noise(g, w, h, 0.1); for (let i = 0; i < 18; i++) { const r = 6 + Math.random() * 16; g.fillStyle = '#d9a12e'; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, r, 0, 7); g.fill(); g.fillStyle = 'rgba(255,240,180,.5)'; g.beginPath(); g.arc(Math.random() * w, Math.random() * h, r * 0.3, 0, 7); g.fill(); } });
const wrap = i => canvasTex('wrap' + i, 256, 256, (g, w, h) => {
  const cols = [['#b3201a', '#f3e6c8'], ['#1f5a3a', '#e8d27a'], ['#1f3a6a', '#f4f4f4']][i % 3]; g.fillStyle = cols[0]; g.fillRect(0, 0, w, h); g.fillStyle = cols[1];
  for (let y = 0; y < h; y += 42) for (let x = (y / 42 % 2) * 21; x < w; x += 42) { g.font = '20px serif'; g.fillText(i % 2 ? '★' : '❄', x, y + 24); }
});
const plateTop = canvasTex('plate', 512, 512, (g, w, h) => {
  g.fillStyle = '#f4f2ec'; g.fillRect(0, 0, w, h); g.strokeStyle = '#2a5a9a'; g.lineWidth = 10; g.beginPath(); g.arc(w / 2, h / 2, w * 0.43, 0, 7); g.stroke();
  g.lineWidth = 3; g.beginPath(); g.arc(w / 2, h / 2, w * 0.38, 0, 7); g.stroke();
  for (let i = 0; i < 24; i++) { const a = i / 24 * 6.283; g.save(); g.translate(w / 2 + Math.cos(a) * w * 0.405, h / 2 + Math.sin(a) * h * 0.405); g.rotate(a); g.fillStyle = '#2a5a9a'; g.fillRect(-6, -3, 12, 6); g.restore(); }
});
const coinTop = canvasTex('coin', 512, 512, (g, w, h) => {
  const gr = g.createRadialGradient(w / 2, h / 2, 0, w / 2, h / 2, w / 2); gr.addColorStop(0, '#e8c068'); gr.addColorStop(1, '#a8782a'); g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.strokeStyle = 'rgba(80,50,10,.7)'; g.lineWidth = 6; g.beginPath(); g.arc(w / 2, h / 2, w * 0.44, 0, 7); g.stroke();
  g.fillStyle = 'rgba(90,60,15,.8)'; g.font = 'bold 140px Georgia'; g.textAlign = 'center'; g.fillText('1', w / 2, h / 2 + 50); g.font = 'bold 30px Georgia';
  const txt = 'ONE PENNY · 1952 · '; for (let i = 0; i < txt.length; i++) { const a = -Math.PI / 2 + (i - txt.length / 2) * 0.19; g.save(); g.translate(w / 2 + Math.cos(a) * w * 0.36, h / 2 + Math.sin(a) * h * 0.36); g.rotate(a + Math.PI / 2); g.fillText(txt[i], 0, 0); g.restore(); }
  noise(g, w, h, 0.2);
});
const watchTop = canvasTex('watch', 512, 512, (g, w, h) => {
  g.fillStyle = '#f6f1e4'; g.fillRect(0, 0, w, h); g.fillStyle = '#1a1a1a'; g.font = 'bold 44px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
  const R = ['XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI'];
  for (let i = 0; i < 12; i++) { const a = i / 12 * 6.283 - Math.PI / 2; g.fillText(R[i], w / 2 + Math.cos(a) * w * 0.38, h / 2 + Math.sin(a) * h * 0.38); }
  for (let i = 0; i < 60; i++) { const a = i / 60 * 6.283; g.fillRect(w / 2 + Math.cos(a) * w * 0.46 - 2, h / 2 + Math.sin(a) * h * 0.46 - 2, 4, i % 5 ? 4 : 10); }
  g.save(); g.translate(w / 2, h / 2); g.rotate(-0.5); g.fillRect(-5, -w * 0.25, 10, w * 0.25); g.rotate(2.6); g.fillRect(-3, -w * 0.36, 6, w * 0.36); g.restore();
});
const rings = canvasTex('rings', 512, 512, (g, w, h) => {
  g.fillStyle = '#c8a070'; g.fillRect(0, 0, w, h);
  for (let r = 6; r < w / 2; r += 4 + Math.random() * 7) { g.strokeStyle = `rgba(110,70,35,${0.2 + Math.random() * 0.4})`; g.lineWidth = 1 + Math.random() * 2; g.beginPath(); g.arc(w / 2 + Math.random() * 3, h / 2 + Math.random() * 3, r, 0, 7); g.stroke(); }
  for (let i = 0; i < 6; i++) { g.strokeStyle = 'rgba(70,40,20,.5)'; g.beginPath(); g.moveTo(w / 2, h / 2); const a = Math.random() * 6.28; g.lineTo(w / 2 + Math.cos(a) * w * 0.45, h / 2 + Math.sin(a) * h * 0.45); g.stroke(); }
});
const tinLid = i => canvasTex('tin' + i, 512, 512, (g, w, h) => {
  const c = ['#2a6a9a', '#c0392b', '#e8b522', '#3a7a3a'][i % 4]; g.fillStyle = '#9aa0a6'; g.fillRect(0, 0, w, h);
  g.fillStyle = c; g.beginPath(); g.arc(w / 2, h / 2, w * 0.4, 0, 7); g.fill(); g.strokeStyle = 'rgba(40,40,40,.6)'; g.lineWidth = 8; g.beginPath(); g.arc(w / 2, h / 2, w * 0.46, 0, 7); g.stroke();
  for (let k = 0; k < 6; k++) { g.fillStyle = c; g.beginPath(); g.ellipse(w * (0.2 + Math.random() * 0.6), h * (0.85 + Math.random() * 0.1), 10, 30, 0, 0, 7); g.fill(); }
  g.fillStyle = 'rgba(255,255,255,.85)'; g.font = 'bold 40px Helvetica'; g.textAlign = 'center'; g.fillText('PAINT', w / 2, h / 2 + 14);
});
const barrelTop = canvasTex('barrel', 512, 512, (g, w, h) => { g.fillStyle = '#7a5a3a'; g.fillRect(0, 0, w, h); for (let x = 0; x < w; x += 64) { g.fillStyle = `rgba(40,25,10,${0.3 + Math.random() * 0.3})`; g.fillRect(x, 0, 3, h); } noise(g, w, h, 0.3); g.strokeStyle = '#3a3a3a'; g.lineWidth = 20; g.beginPath(); g.arc(w / 2, h / 2, w * 0.47, 0, 7); g.stroke(); });
const capTop = i => canvasTex('cap' + i, 512, 512, (g, w, h) => { const c = ['#c0201a', '#1a5aa8', '#e8b522'][i % 3]; g.fillStyle = c; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.font = 'bold 70px Georgia'; g.textAlign = 'center'; g.fillText(['COLA', 'FIZZ', 'POP'][i % 3], w / 2, h / 2 + 24); g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 8; g.beginPath(); g.arc(w / 2, h / 2, w * 0.38, 0, 7); g.stroke(); });

// ---------- materials
const M = {
  pages: () => mat('pages', { map: pages, roughness: 0.9, surface: 'cloth' }),
  cover: i => mat('cover' + i, { map: bookCover(i), roughness: 0.6, surface: 'cloth' }),
  coverPlain: i => mat('coverP' + i, { color: new THREE.Color(BOOK_COLS[i % BOOK_COLS.length]), roughness: 0.65, surface: 'cloth' }),
  ruler: () => mat('ruler', { map: ruler, roughness: 0.45, surface: 'wood' }),
  rulerSide: () => mat('rulerS', { color: 0xd8b53a, roughness: 0.5 }),
  matchbox: () => mat('mbox', { map: matchbox, roughness: 0.8, surface: 'cloth' }),
  strike: () => mat('strike', { color: 0x5a3a2a, roughness: 1 }),
  domino: n => mat('dom' + n, { map: domino(n), roughness: 0.25, metalness: 0, surface: 'wood' }),
  black: () => mat('blk', { color: 0x111111, roughness: 0.3 }),
  card: n => mat('card' + n, { map: card(n), roughness: 0.5, surface: 'cloth' }),
  white: () => mat('white', { color: 0xf8f6f0, roughness: 0.5 }),
  toast: () => mat('toast', { map: toast, roughness: 0.95, surface: 'cloth' }),
  crust: () => mat('crust', { color: 0x7a4a1e, roughness: 0.9 }),
  cheese: () => mat('cheese', { map: cheese, roughness: 0.6, surface: 'cloth' }),
  wrap: i => mat('wrap' + i, { map: wrap(i), roughness: 0.4, surface: 'cloth' }),
  ribbon: () => mat('ribbon', { color: 0xe8c040, roughness: 0.3, metalness: 0.3 }),
  lego: c => mat('lego' + c, { color: c, roughness: 0.25, surface: 'wood' }),
  plateTop: () => mat('plateT', { map: plateTop, roughness: 0.15, surface: 'stone' }),
  coinTop: () => mat('coinT', { map: coinTop, roughness: 0.35, metalness: 1, surface: 'metal' }),
  brass: () => mat('brassE', { color: 0xc9953e, roughness: 0.3, metalness: 1, surface: 'metal' }),
  watchTop: () => mat('watchT', { map: watchTop, roughness: 0.2, surface: 'metal' }),
  rings: () => mat('ringsT', { map: rings, roughness: 0.85, surface: 'wood' }),
  bark: () => mat('barkS', { color: 0x4a3420, roughness: 1 }),
  tinLid: i => mat('tin' + i, { map: tinLid(i), roughness: 0.35, metalness: 0.7, surface: 'metal' }),
  tinSide: () => mat('tinS', { color: 0x9aa0a6, roughness: 0.35, metalness: 0.9, surface: 'metal' }),
  barrelTop: () => mat('barrelT', { map: barrelTop, roughness: 0.8, surface: 'wood' }),
  capTop: i => mat('cap' + i, { map: capTop(i), roughness: 0.3, metalness: 0.6, surface: 'metal' }),
};
// top-face-only material arrays for boxes: [px, nx, py, ny, pz, nz]
const boxWith = (w, h, l, top, side, x = 0, y = 0, z = 0) => ({ geo: box(w, h, l, x, y, z), mat: [side, side, top, side, side, side] });

// ---------- skins per world (box platforms) — returns array of parts, or null to use the plain slab
const BOX_SKINS = {
  book(w, h, l, r) { const i = Math.floor(r() * 7); const c = M.cover(i), p = M.coverPlain(i), pg = M.pages(); const t = 0.12;
    return [boxWith(w, t, l, c, p, 0, h / 2 - t / 2), boxWith(w, t, l, p, p, 0, -h / 2 + t / 2), { geo: box(w - 0.25, h - 2 * t, l - 0.12, 0.12, 0, 0), mat: pg }, { geo: box(0.2, h, l, -w / 2 + 0.1, 0, 0), mat: p }]; },
  ruler(w, h, l) { const g = box(w, h, l); if (l > w) { const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) { const u = uv.getX(i); uv.setX(i, uv.getY(i)); uv.setY(i, u); } } return [{ geo: g, mat: [M.rulerSide(), M.rulerSide(), M.ruler(), M.rulerSide(), M.rulerSide(), M.rulerSide()] }]; },
  matchbox(w, h, l) { return [boxWith(w, h, l, M.matchbox(), M.strike())]; },
  domino(w, h, l, r) { return [boxWith(w, h, l, M.domino(Math.floor(r() * 9)), M.black())]; },
  card(w, h, l, r) { const t = Math.min(h, 0.25); return [boxWith(w, t, l, M.card(Math.floor(r() * 12)), M.white(), 0, h / 2 - t / 2), { geo: box(w * 0.9, h - t, l * 0.9, 0, -t / 2, 0), mat: M.white() }]; },
  toast(w, h, l) { return [boxWith(w, h, l, M.toast(), M.crust())]; },
  cheese(w, h, l) { return [{ geo: box(w, h, l), mat: M.cheese() }]; },
  present(w, h, l, r) { const m = M.wrap(Math.floor(r() * 3)), rb = M.ribbon(); return [{ geo: box(w, h, l), mat: m }, { geo: box(0.4, h + 0.04, l + 0.04), mat: rb }, { geo: box(w + 0.04, h + 0.04, 0.4), mat: rb }]; },
  lego(w, h, l, r) {
    const col = [0xc8201a, 0x1a5ac8, 0xf2c018, 0x2a8a3a, 0xf4f4f4][Math.floor(r() * 5)]; const m = M.lego(col); const parts = [{ geo: box(w, h, l), mat: m }];
    const p = 1.3, nx = Math.max(1, Math.floor(w / p)), nz = Math.max(1, Math.floor(l / p)); const studs = [];
    for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) studs.push(new THREE.CylinderGeometry(0.4, 0.4, 0.22, 16).translate(-w / 2 + (a + 0.5) * w / nx, h / 2 + 0.11, -l / 2 + (b + 0.5) * l / nz));
    for (const s of studs) parts.push({ geo: s, mat: m });
    return parts;
  },
};
const PAD_SKINS = {
  plate(r, h) { return [{ geo: cyl(r, h), mat: [M.white(), M.plateTop(), M.white()] }, { geo: new THREE.TorusGeometry(r - 0.15, 0.15, 8, 48).rotateX(Math.PI / 2).translate(0, h / 2, 0), mat: M.white() }]; },
  coin(r, h) { return [{ geo: cyl(r, h), mat: [M.brass(), M.coinTop(), M.brass()] }]; },
  watch(r, h) { return [{ geo: cyl(r, h), mat: [M.brass(), M.watchTop(), M.brass()] }, { geo: new THREE.TorusGeometry(r, 0.2, 8, 48).rotateX(Math.PI / 2).translate(0, h / 2, 0), mat: M.brass() }]; },
  rings(r, h) { return [{ geo: cyl(r, h), mat: [M.bark(), M.rings(), M.bark()] }]; },
  tin(r, h, rr) { return [{ geo: cyl(r, h), mat: [M.tinSide(), M.tinLid(Math.floor(rr() * 4)), M.tinSide()] }, { geo: new THREE.TorusGeometry(r - 0.1, 0.12, 8, 48).rotateX(Math.PI / 2).translate(0, h / 2, 0), mat: M.tinSide() }]; },
  barrel(r, h) { return [{ geo: cyl(r, h), mat: [M.bark(), M.barrelTop(), M.bark()] }]; },
  cap(r, h, rr) { return [{ geo: cyl(r, h), mat: [M.tinSide(), M.capTop(Math.floor(rr() * 3)), M.tinSide()] }]; },
};
// which skins each world uses (box platforms, round pads)
export const WORLD_SKINS = [
  { box: ['book', 'ruler', 'matchbox'], pad: ['rings', 'coin'] },
  { box: ['matchbox', 'book'], pad: ['tin'] },
  { box: [], pad: ['rings'] },
  { box: ['toast', 'cheese', 'book'], pad: ['plate'] },
  { box: ['book', 'domino', 'card'], pad: ['watch', 'coin'] },
  { box: ['lego', 'domino', 'card', 'book'], pad: ['cap', 'coin'] },
  { box: ['present'], pad: [] },
  { box: [], pad: ['tin'] },
  { box: [], pad: ['barrel'] },
  { box: ['book'], pad: ['barrel'] },
];
export function boxSkin(name, w, h, l, rng) { const f = BOX_SKINS[name]; return f ? f(w, h, l, rng) : null; }
export function padSkin(name, r, h, rng) { const f = PAD_SKINS[name]; return f ? f(r, h, rng) : null; }

// split a multi-material geometry into one geometry per material (so it can be merged with everything else)
export function splitParts(parts) {
  const out = [];
  for (const p of parts) {
    if (!Array.isArray(p.mat)) { out.push(p); continue; }
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    const groups = p.geo.groups.length ? p.geo.groups : [{ start: 0, count: g.attributes.position.count, materialIndex: 0 }];
    for (const gr of groups) {
      const sub = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv']) { const a = g.attributes[name]; if (!a) continue; sub.setAttribute(name, new THREE.BufferAttribute(a.array.slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize), a.itemSize)); }
      out.push({ geo: sub, mat: p.mat[gr.materialIndex] });
    }
  }
  return out;
}
