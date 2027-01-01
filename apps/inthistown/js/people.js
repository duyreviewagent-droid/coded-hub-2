// The blocky people: flat box body, one-piece arms and legs, drawn-on face that talks and blinks. Every pose is a function of time,
// so the preview and the saved video are always exactly the same.
import * as THREE from 'three';
import { hairOn } from './animals.js';
import { surface } from './surface.js';
import { rbox, Build, rng, hash, clamp, lerp, ease } from './kit.js';
const PI = Math.PI, sin = Math.sin, cos = Math.cos, abs = Math.abs;
export const SKINS = ['#f7d3a9', '#eebb8b', '#cf9160', '#a56a42', '#74462c', '#f5cd30', '#7ec8ff', '#8fd66a'];
export const COLORS = ['#e2423b', '#f28a2b', '#f6c531', '#4cb34a', '#2aa7a0', '#3b7fe0', '#6b4fd0', '#e46fb4', '#f2f2f2', '#8a8f98', '#2a2d34', '#7a4a2a'];
export const HAIRS = ['none', 'short', 'messy', 'spiky', 'long', 'bun', 'curly', 'cap', 'beanie', 'tophat', 'crown', 'headphones', 'hood'];
const HC = ['#2b1a10', '#4a2c18', '#7a5230', '#b5935c', '#17161a', '#7d3a22'];
// bright paint colours become the colours of real dyed cloth
const dye = c => { const q = new THREE.Color(c), h = {}; q.getHSL(h); return '#' + q.setHSL(h.h, h.s * (h.s > .45 ? .62 : .9), Math.min(h.l, .84) * .9).getHexString(); };

const faces = new Map();
function face(ex, mouth, blink, look) {   // ex: expression, mouth 0..3 open, blink 0/1
  const k = [ex, mouth, blink, look].join(); if (faces.has(k)) return faces.get(k);
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); x.scale(2, 2); x.lineCap = x.lineJoin = 'round'; const ink = '#17130f';
  const eyeY = 104, R = { happy: 1, sad: .95, scared: 1.35, angry: .95, cry: .9, evil: 1, shock: 1.45, smug: .8, sleep: 1, dead: 1, normal: 1 }[ex] || 1;
  for (const s of [-1, 1]) {
    const cx = 128 + s * 36; x.save(); x.translate(cx, eyeY); x.fillStyle = x.strokeStyle = ink; x.lineWidth = 8;
    if (ex === 'dead') { x.beginPath(); x.moveTo(-13, -13); x.lineTo(13, 13); x.moveTo(13, -13); x.lineTo(-13, 13); x.stroke(); }
    else if (blink || ex === 'sleep') { x.beginPath(); x.moveTo(-14, 2); x.quadraticCurveTo(0, 9, 14, 2); x.stroke(); }
    else if (ex === 'laugh') { x.beginPath(); x.moveTo(-15, 7); x.quadraticCurveTo(0, -18, 15, 7); x.stroke(); }
    else {
      if (R > 1.2) { x.fillStyle = '#fff'; x.beginPath(); x.ellipse(0, 0, 21, 27, 0, 0, 7); x.fill(); x.lineWidth = 5; x.stroke(); x.fillStyle = ink; x.beginPath(); x.ellipse(look * 5, 0, 8, 10, 0, 0, 7); x.fill(); }
      else { x.beginPath(); x.ellipse(look * 4, 0, 12.5, 20 * R, 0, 0, 7); x.fill(); x.fillStyle = ex === 'evil' ? '#ff3b2f' : '#fff'; x.beginPath(); x.ellipse(look * 4 - 3, -7, 4.6, 6.5, 0, 0, 7); x.fill(); }
      if (ex === 'smug') { x.fillStyle = ink; x.fillRect(-19, -19, 38, 9); }
    }
    // eyebrows
    const B = { angry: [-6, 12], evil: [-6, 13], sad: [8, -10], cry: [8, -12], scared: [4, -12], shock: [-4, -4], smug: [s > 0 ? -10 : 4, 0], happy: [-2, -2], normal: [0, 0], laugh: [-2, -2], sleep: [6, 4], dead: [0, 0] }[ex] || [0, 0];
    x.strokeStyle = '#2a1c12'; x.lineWidth = 9; x.beginPath(); x.moveTo(s * 17, -40 + B[0] - (R > 1.2 ? 6 : 0)); x.lineTo(-s * 15, -40 + B[1] - (R > 1.2 ? 6 : 0)); x.stroke();
    if (ex === 'cry') { x.fillStyle = '#5cc3ff'; x.beginPath(); x.ellipse(s * 6, 44, 8, 22, 0, 0, 7); x.fill(); }
    x.restore();
  }
  if (ex === 'happy' || ex === 'laugh') { x.fillStyle = 'rgba(240,90,90,.28)'; for (const s of [-1, 1]) { x.beginPath(); x.ellipse(128 + s * 68, 146, 17, 11, 0, 0, 7); x.fill(); } }
  x.strokeStyle = x.fillStyle = ink; x.lineWidth = 8; const my = 172;
  if (mouth > 0 || ex === 'laugh' || ex === 'shock') {
    const o = mouth || (ex === 'laugh' ? 3 : 2), w = ex === 'shock' ? 15 + o * 3 : 22 + o * 6, h = 7 + o * 9, down = ex === 'sad' || ex === 'cry' || ex === 'scared';
    x.fillStyle = '#4a1216'; x.beginPath(); if (ex === 'shock') x.ellipse(128, my, w, h + 4, 0, 0, 7); else if (down) { x.moveTo(128 - w, my + h * .6); x.quadraticCurveTo(128, my - h * 1.5, 128 + w, my + h * .6); x.closePath(); } else { x.moveTo(128 - w, my - h * .5); x.quadraticCurveTo(128, my + h * 1.7, 128 + w, my - h * .5); x.closePath(); }
    x.fill(); x.lineWidth = 6; x.stroke(); if (o > 1 && !down && ex !== 'shock') { x.save(); x.clip(); x.fillStyle = '#fff'; x.fillRect(128 - w, my - h * .5, w * 2, 7); x.fillStyle = '#e0606a'; x.beginPath(); x.ellipse(128, my + h * .75, w * .5, h * .35, 0, 0, 7); x.fill(); x.restore(); }
  } else {
    x.beginPath();
    if (ex === 'happy') x.arc(128, my - 26, 36, .5, PI - .5); else if (ex === 'sad' || ex === 'cry') x.arc(128, my + 28, 28, PI + .55, -.55); else if (ex === 'scared') { x.moveTo(100, my); for (let i = 1; i <= 6; i++) x.lineTo(100 + i * 9.4, my + (i % 2 ? -7 : 5)); } else if (ex === 'angry') { x.moveTo(104, my + 4); x.lineTo(152, my + 4); } else if (ex === 'evil' || ex === 'smug') { x.moveTo(102, my + 2); x.quadraticCurveTo(140, my + 16, 160, my - 12); } else { x.moveTo(106, my - 2); x.quadraticCurveTo(128, my + 8, 150, my - 2); }
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; faces.set(k, t); return t;
}

function shirtTex(L) {   // flat printed shirt front
  const c = document.createElement('canvas'); c.width = c.height = 512; const x = c.getContext('2d'); x.scale(2, 2); x.fillStyle = L.shirt; x.fillRect(0, 0, 256, 256);
  const lite = new THREE.Color(L.shirt).lerp(new THREE.Color('#fff'), .72).getStyle(), dark = new THREE.Color(L.shirt).lerp(new THREE.Color('#000'), .28).getStyle();
  x.fillStyle = dark; x.fillRect(0, 238, 256, 18);
  if (L.style === 'stripes') { x.fillStyle = lite; for (let y = 34; y < 230; y += 52) x.fillRect(0, y, 256, 24); }
  else if (L.style === 'hoodie') { x.fillStyle = dark; x.fillRect(48, 150, 160, 66); x.fillRect(84, 0, 88, 26); x.strokeStyle = lite; x.lineWidth = 6; x.beginPath(); x.moveTo(106, 20); x.lineTo(102, 82); x.moveTo(150, 20); x.lineTo(154, 82); x.stroke(); }
  else if (L.style === 'suit') { x.fillStyle = '#fff'; x.beginPath(); x.moveTo(84, 0); x.lineTo(172, 0); x.lineTo(128, 150); x.fill(); x.fillStyle = L.tie || '#c22b2b'; x.beginPath(); x.moveTo(117, 4); x.lineTo(139, 4); x.lineTo(144, 104); x.lineTo(128, 128); x.lineTo(112, 104); x.fill(); x.strokeStyle = dark; x.lineWidth = 6; x.beginPath(); x.moveTo(84, 0); x.lineTo(128, 152); x.lineTo(172, 0); x.moveTo(128, 152); x.lineTo(128, 240); x.stroke(); }
  else if (L.style === 'number') { x.fillStyle = lite; x.font = '900 150px "Arial Black",Arial'; x.textAlign = 'center'; x.fillText(L.num || '7', 128, 178); }
  else if (L.style === 'star') { x.fillStyle = lite; x.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 30 : 72, a = -PI / 2 + i * PI / 5; x.lineTo(128 + cos(a) * r, 128 + sin(a) * r); } x.fill(); }
  else if (L.style === 'badge') { x.fillStyle = '#f2c640'; x.beginPath(); x.arc(182, 80, 24, 0, 7); x.fill(); x.fillStyle = '#14181f'; x.fillRect(0, 214, 256, 24); x.fillStyle = '#f2c640'; x.fillRect(112, 212, 32, 28); x.fillStyle = dark; x.fillRect(122, 0, 10, 214); }
  else if (L.style === 'coat') { x.fillStyle = '#7fb7e8'; x.beginPath(); x.moveTo(84, 0); x.lineTo(172, 0); x.lineTo(128, 110); x.fill(); x.strokeStyle = '#c9d2da'; x.lineWidth = 5; x.beginPath(); x.moveTo(128, 110); x.lineTo(128, 240); x.stroke(); x.fillStyle = '#e03a3a'; x.fillRect(182, 72, 34, 11); x.fillRect(193, 61, 11, 34); }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
}
const G = { torso: rbox(2, 2, 1, .12, 3), limb: rbox(.95, 1.02, .95, .1, 3), joint: new THREE.CylinderGeometry(.468, .468, .93, 26), sleeve: rbox(1.03, 1.02, 1.03, .1, 3), sleeveJ: new THREE.CylinderGeometry(.51, .51, 1.01, 26), cuff: rbox(1.05, .12, 1.05, .05), shoe: rbox(1.02, .36, 1.2, .13, 3), sole: rbox(1.05, .1, 1.24, .04), hip: rbox(1.98, .3, .97, .08), collar: rbox(1.05, .16, .92, .07) };
G.limb.translate(0, -.5, 0); G.joint.rotateZ(PI / 2); G.sleeveJ.rotateZ(PI / 2); G.sleeve.translate(0, -.5, 0); G.shoe.translate(0, -.83, .1); G.sole.translate(0, -.967, .1);
G.head = (() => { const p = [new THREE.Vector2(0, -.6)], R = .64, b = .16; for (let i = 0; i <= 6; i++) { const a = -PI / 2 + i / 6 * PI / 2; p.push(new THREE.Vector2(R - b + cos(a) * b, -.6 + b + sin(a) * b)); } for (let i = 0; i <= 6; i++) { const a = i / 6 * PI / 2; p.push(new THREE.Vector2(R - b + cos(a) * b, .6 - b + sin(a) * b)); } p.push(new THREE.Vector2(0, .6)); return new THREE.LatheGeometry(p, 40); })();
G.face = new THREE.CylinderGeometry(.648, .648, 1.06, 24, 1, true, -.92, 1.84);

// everything of the hair colour gets thousands of fine strands
function strands(g, c) { const C = new THREE.Color(c); for (const m of [...g.children, g]) { const a = m.isMesh && !m.isInstancedMesh && m.geometry.attributes.color; if (!a) continue; const src = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry, P = src.attributes.position, N = src.attributes.normal, K = src.attributes.color, p = [], n = [], k = []; for (let i = 0; i < P.count; i += 3) { if (Math.abs(K.getX(i) - C.r) + Math.abs(K.getY(i) - C.g) + Math.abs(K.getZ(i) - C.b) > .02) continue; for (let j = i; j < i + 3; j++) { p.push(P.getX(j), P.getY(j), P.getZ(j)); n.push(N.getX(j), N.getY(j), N.getZ(j)); k.push(K.getX(j), K.getY(j), K.getZ(j)); } } if (!p.length) continue; const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3)); G.setAttribute('color', new THREE.Float32BufferAttribute(k, 3)); g.add(hairOn(G)); } }
function hairMesh(L) {
  const c = L.hairColor || HC[0], h = L.hat || '#d8362f', y = .6, b = new Build('plain', { [L.shirt]: 'cloth', [h]: 'cloth', '#17171b': 'cloth', '#f4c530': 'metal', '#8fd0ff': 'glass', [c]: 'hair' });
  switch (L.hair) {
    case 'short': b.box(0, y - .1, -.04, 1.38, .3, 1.36, c, { r: .12 }).box(0, y - .55, -.36, 1.38, .6, .72, c, { r: .12 }).box(0, y - .12, .58, 1.2, .2, .22, c, { r: .06 }); break;
    case 'messy': { const r = rng(5); b.box(0, y - .14, -.04, 1.4, .34, 1.38, c, { r: .12 }).box(0, y - .6, -.38, 1.4, .7, .7, c, { r: .12 }); for (let i = 0; i < 12; i++) b.box((r() - .5) * 1.25, y + .02, (r() - .5) * 1.25, .42, .32, .42, c, { r: .08, ry: r() * 3, rx: (r() - .5) * .9, rz: (r() - .5) * .9 }); for (let i = 0; i < 4; i++) b.box(-.45 + i * .3, y - .3, .62, .3, .34, .16, c, { r: .05, rz: (i - 1.5) * .15 }); break; }
    case 'spiky': b.box(0, y - .14, -.04, 1.38, .28, 1.36, c, { r: .1 }).box(0, y - .5, -.4, 1.38, .55, .66, c, { r: .1 }); for (let i = 0; i < 11; i++) { const a = i * 2.4, q = i ? .22 + (i % 3) * .17 : 0; b.cyl(cos(a) * q, y + .05, sin(a) * q, .24, .62, c, { r2: .01, seg: 5, rx: sin(a) * q, rz: -cos(a) * q }); } break;
    case 'long': b.box(0, y - .1, -.04, 1.42, .32, 1.4, c, { r: .13 }).box(0, y - 2, -.5, 1.46, 2.1, .5, c, { r: .14 }).box(-.67, y - 1.5, -.1, .2, 1.6, .9, c, { r: .08 }).box(.67, y - 1.5, -.1, .2, 1.6, .9, c, { r: .08 }).box(-.25, y - .2, .6, .85, .24, .2, c, { r: .06, rz: .12 }); break;
    case 'bun': b.box(0, y - .1, -.04, 1.4, .3, 1.38, c, { r: .13 }).box(0, y - .7, -.42, 1.4, .8, .6, c, { r: .13 }).ball(0, y + .4, -.25, .42, c).box(.2, y - .18, .6, .9, .22, .18, c, { r: .06, rz: -.12 }); break;
    case 'curly': { const r = rng(9); for (let i = 0; i < 34; i++) { const a = r() * 6.28, q = Math.sqrt(r()) * .72, z = sin(a) * q; b.ball(cos(a) * q * 1.08, y + .02 + (1 - q) * .3 - (z < -.2 ? r() * .75 : 0), z - .06, .3, c, { low: 1 }); } break; }
    case 'cap': b.cyl(0, y - .22, 0, .7, .46, h, { r2: .6, seg: 28 }).box(0, y - .2, .78, 1.05, .1, .75, h, { r: .05 }).ball(0, y + .25, 0, .09, h); break;
    case 'beanie': b.cyl(0, y - .3, 0, .71, .3, new THREE.Color(h).multiplyScalar(.7).getStyle(), { seg: 28 }).ball(0, y - .02, 0, .67, h).ball(0, y + .7, 0, .2, '#fff', { low: 1 }); break;
    case 'tophat': b.cyl(0, y - .08, 0, 1.05, .12, '#17171b', { seg: 28 }).cyl(0, y, 0, .66, 1.15, '#17171b', { seg: 28 }).cyl(0, y + .05, 0, .675, .25, '#c22b2b', { seg: 28 }); break;
    case 'crown': b.cyl(0, y - .1, 0, .62, .4, '#f4c530', { seg: 20 }); for (let i = 0; i < 8; i++) b.cyl(cos(i * .785) * .53, y + .28, sin(i * .785) * .53, .13, .36, '#f4c530', { r2: .01, seg: 4 }); break;
    case 'headphones': b.box(0, y - .1, -.04, 1.38, .3, 1.36, c, { r: .12 }).box(0, y - .55, -.36, 1.38, .6, .72, c, { r: .12 }).box(0, y + .16, 0, 1.5, .14, .3, '#1c1d22', { r: .05 }); for (const s of [-1, 1]) b.box(s * .74, y - .55, 0, .14, .8, .3, '#1c1d22').cyl(s * .82, y - 1, 0, .34, .24, h, { rz: PI / 2 }); break;
    case 'hood': b.box(0, y - 1.15, -.42, 1.62, 1.4, .8, L.shirt, { r: .2 }).box(0, y - .05, -.02, 1.62, .3, 1.5, L.shirt, { r: .14 }).box(-.74, y - 1.1, .1, .18, 1.2, 1.1, L.shirt, { r: .08 }).box(.74, y - 1.1, .1, .18, 1.2, 1.1, L.shirt, { r: .08 }); break;
  }
  if (L.glasses) for (const s of [-1, 1]) b.box(s * .27, .0, .66, .4, .3, .06, '#15161a').box(s * .27, .04, .7, .3, .2, .02, '#8fd0ff');
  if (L.beard) b.box(0, -.72, .52, .95, .42, .3, c, { r: .1 });
  if (L.helmet) b.cyl(0, y - .25, 0, .72, .3, L.helmet, { seg: 28 }).box(0, y, 0, 1.15, .28, 1.15, L.helmet, { r: .12 }).box(0, y - .2, .72, .9, .08, .5, '#14161c', { r: .03 });
  return b.done();
}
// who's who: steady looks for the usual townsfolk; everybody else gets a look from their name
export const ROLES = {
  mom: { hair: 'long', hairColor: '#5a3418', shirt: '#e46fb4', pants: '#3a4668', style: 'plain', voice: 'af_bella' }, dad: { hair: 'short', hairColor: '#2b1a10', shirt: '#3f6fb5', pants: '#4a4036', style: 'suit', beard: 1, voice: 'calm' },
  teacher: { hair: 'bun', hairColor: '#7a4a2a', shirt: '#4c8f6a', pants: '#2f3440', style: 'suit', glasses: 1, voice: 'bright' }, mayor: { hair: 'tophat', shirt: '#22262f', pants: '#22262f', style: 'suit', beard: 1, hairColor: '#dedede', voice: 'oldman' },
  police: { hair: 'none', helmet: '#1c2b4a', shirt: '#22406e', pants: '#1a2540', style: 'badge', voice: 'loud' }, doctor: { hair: 'short', hairColor: '#1b1b1f', shirt: '#f4f7fa', pants: '#5b7fa3', style: 'coat', glasses: 1, voice: 'bf_emma' },
  grandma: { hair: 'bun', hairColor: '#e4e4e8', shirt: '#9a76c0', pants: '#5a4a70', style: 'stripes', glasses: 1, voice: 'oldlady' }, grandpa: { hair: 'cap', hat: '#7a6a4a', hairColor: '#e4e4e8', shirt: '#a8794a', pants: '#4a4a4a', style: 'plain', beard: 1, voice: 'oldman' },
  baby: { hair: 'none', shirt: '#a9dcff', pants: '#f4f4f4', style: 'plain', size: .5, voice: 'am_puck' }, king: { hair: 'crown', shirt: '#7a2f9e', pants: '#3a1f52', style: 'star', beard: 1, voice: 'bm_george' },
  monster: { skin: '#121216', hair: 'none', shirt: '#0c0c10', pants: '#0c0c10', style: 'plain', size: 1.45, eyes: 1, voice: 'big' }, principal: { hair: 'short', hairColor: '#8a8a90', shirt: '#5a3030', pants: '#2c2c34', style: 'suit', voice: 'am_michael' },
  nurse: { hair: 'bun', hairColor: '#5a3418', shirt: '#7fb8c4', pants: '#7fb8c4', style: 'plain', voice: 'bright' }, queen: { hair: 'crown', shirt: '#7a2f5e', pants: '#3a1f52', style: 'star', voice: 'bright' }, brother: { hair: 'messy', hairColor: '#5a3418', shirt: '#3f6fb5', pants: '#33405a', style: 'number', size: .85, voice: 'young' }, sister: { hair: 'long', hairColor: '#a5682a', shirt: '#b96a92', pants: '#33405a', style: 'plain', size: .85, voice: 'girl' },
  man: { hair: 'short', hairColor: '#2b1a10', shirt: '#7d828b', pants: '#2a2d34', style: 'plain', voice: 'calm' }, woman: { hair: 'long', hairColor: '#2b1a10', shirt: '#a33a34', pants: '#2a2d34', style: 'plain', voice: 'af_heart' }, chef: { hair: 'none', shirt: '#f4f4f4', pants: '#2a2d34', style: 'coat', voice: 'af_bella' }, firefighter: { hair: 'none', helmet: '#b8402a', shirt: '#3a3222', pants: '#3a3222', style: 'badge', voice: 'loud' },
  builder: { hair: 'none', helmet: '#e8b83a', shirt: '#d9772b', pants: '#33405a', style: 'plain', voice: 'am_fenrir' }, farmer: { hair: 'cap', hat: '#a5823a', shirt: '#4f7d49', pants: '#33405a', style: 'stripes', voice: 'calm' }, pilot: { hair: 'cap', hat: '#1b2436', shirt: '#1b2436', pants: '#1b2436', style: 'suit', voice: 'am_michael' }, delivery: { hair: 'cap', hat: '#6b4a35', shirt: '#6b4a35', pants: '#6b4a35', style: 'plain', voice: 'am_puck' }, guard: { hair: 'cap', hat: '#26282e', shirt: '#26282e', pants: '#26282e', style: 'badge', voice: 'big' },
  athlete: { hair: 'short', hairColor: '#1b1b1f', shirt: '#a33a34', pants: '#f2f2f2', style: 'number', voice: 'loud' }, boss: { hair: 'short', hairColor: '#4a4a50', shirt: '#26282e', pants: '#26282e', style: 'suit', voice: 'am_onyx' }, scientist: { hair: 'messy', hairColor: '#dedede', shirt: '#f4f7fa', pants: '#5a5a60', style: 'coat', glasses: 1, voice: 'bm_fable' }, singer: { hair: 'curly', hairColor: '#1b1b1f', shirt: '#5b4a8c', pants: '#1b1b1f', style: 'star', glasses: 1, voice: 'af_bella' },
  witch: { hair: 'tophat', shirt: '#2c2533', pants: '#1d1a22', style: 'plain', skin: '#9fb08a', voice: 'bf_emma' }, wizard: { hair: 'hood', hat: '#33427a', shirt: '#33427a', pants: '#33427a', style: 'star', beard: 1, hairColor: '#dedede', voice: 'bm_george' }, pirate: { hair: 'beanie', hat: '#a33a34', shirt: '#e9e6df', pants: '#26282e', style: 'stripes', beard: 1, voice: 'bm_fable' }, santa: { hair: 'beanie', hat: '#a32622', shirt: '#a32622', pants: '#a32622', style: 'plain', beard: 1, hairColor: '#f2f2f2', voice: 'am_santa' }, cowboy: { hair: 'cap', hat: '#6b4a35', shirt: '#a9614c', pants: '#33405a', style: 'plain', voice: 'am_adam' },
  zombie: { hair: 'messy', hairColor: '#2b2a20', skin: '#8fa37a', shirt: '#5a5a50', pants: '#3a3a34', style: 'plain', voice: 'am_onyx' }, clown: { hair: 'curly', hairColor: '#b8402a', skin: '#f2eee8', shirt: '#cfa83c', pants: '#a33a34', style: 'star', voice: 'am_puck' }, alien: { hair: 'none', skin: '#8fb58a', shirt: '#8d98a6', pants: '#8d98a6', style: 'plain', eyes: '#0a0a0a', voice: 'af_nicole' }, giant: { hair: 'messy', hairColor: '#3a2a1a', shirt: '#6b4a35', pants: '#3a3a34', style: 'plain', size: 1.9, beard: 1, voice: 'big' },
  kid: { hair: 'messy', hairColor: '#5a3418', shirt: '#f28a2b', pants: '#33405a', style: 'stripes', size: .85, voice: 'young' },
  friend: { hair: 'cap', hat: '#f28a2b', shirt: '#4cb34a', pants: '#33405a', style: 'number', voice: 'young' }, neighbor: { hair: 'curly', hairColor: '#a5682a', shirt: '#f6c531', pants: '#5a4a3a', style: 'stripes', voice: 'af_nicole' },
};
export function townLook(seed) {
  const r = rng(hash('look' + seed)), p = a => a[r() * a.length | 0], kid = r() < .25;
  return { skin: p(SKINS.slice(0, 5)), hair: p(['short', 'messy', 'spiky', 'long', 'bun', 'curly', 'cap', 'beanie', 'long', 'short']), hairColor: p(HC), hat: p(COLORS), shirt: p(COLORS.slice(0, 10)), pants: p(['#33405a', '#2a2d34', '#5a4a3a', '#6a6a72', '#24506a']), style: p(['plain', 'stripes', 'hoodie', 'number', 'star', 'plain']), num: String(1 + (r() * 98 | 0)), glasses: r() < .15, size: kid ? .8 : 1 };
}
const beast = s => { const r = rng(hash('beast' + s)), p = a => a[r() * a.length | 0], c = p(['#17171c', '#17171c', '#d8d4cc', '#2a1512', '#1b2a20', '#23202e']); return { ...ROLES.monster, skin: c, shirt: c, pants: c, hair: p(['none', 'none', 'long', 'spiky', 'tophat', 'curly']), hairColor: '#0b0b0d', size: 1.25 + r() * .75, eyes: p(['#ffffff', '#ffffff', '#ff3a22', '#ffd23a', '#7dff8a']) }; };
export const lookFor = (who, proj) => who === 'hero' ? { size: 1, ...proj.hero } : ROLES[who] ? who === 'monster' ? beast(proj.seed || 0) : { skin: SKINS[hash(who + (proj.seed || 0)) % 5], ...ROLES[who] } : who === 'monster0' ? ROLES.monster : townLook(who + (proj.seed || 0));

export class Person {
  constructor(L0) {
    const L = { ...L0, shirt: dye(L0.shirt), pants: dye(L0.pants), hat: L0.hat && dye(L0.hat) };
    this.L = L; const root = this.root = new THREE.Group(), b = this.b = new THREE.Group(); root.add(b); const mk = (g, m, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = o.receiveShadow = true; return o; }, P = (c, k) => surface(new THREE.MeshStandardMaterial({ color: c }), k);
    this.tex = shirtTex(L); const skin = P(L.skin || SKINS[0], 'skin'), shirt = P(L.shirt, 'cloth'), pants = P(L.pants, 'cloth'), shoe = P(L.shoes || '#26282e', 'plain'), sole = P('#e9e6df', 'plain'), front = surface(new THREE.MeshStandardMaterial({ map: this.tex }), 'cloth'); this.mats = [skin, shirt, pants, shoe, front, sole]; root.userData.person = 1;
    this.torso = new THREE.Group(); this.torso.position.y = 2; b.add(this.torso); this.torso.add(mk(G.torso, shirt, 0, 1, 0), mk(G.collar, shirt, 0, 2.02, 0)); b.add(mk(G.hip, pants, 0, 1.98, 0)); const pr = new THREE.Mesh(new THREE.PlaneGeometry(1.78, 1.8), front); pr.position.set(0, 1, .503); pr.receiveShadow = true; this.torso.add(pr); this.print = pr;
    const arm = s => { const g = new THREE.Group(); g.position.set(s * 1.5, 2, 0); const h = new THREE.Group(); h.position.set(0, -.5, 0); g.add(h); const long = ['hoodie', 'suit', 'coat', 'badge'].includes(L.style), e = new THREE.Group(); e.position.y = -.5; h.add(mk(G.limb, skin, 0, .5, 0), mk(G.sleeve, shirt, 0, .52, 0), e); e.add(mk(G.limb, skin), mk(long ? G.sleeveJ : G.joint, long ? shirt : skin)); if (long) { const sl = mk(G.sleeve, shirt); sl.scale.y = .72; e.add(sl, mk(G.cuff, shirt, 0, -.7, 0)); } else h.add(mk(G.cuff, shirt, 0, -.42, 0)); const hand = new THREE.Group(); hand.position.set(0, -1.05, .1); e.add(hand); h.userData.hand = hand; h.userData.low = e; this.torso.add(g); return h; };
    this.aL = arm(1); this.aR = arm(-1);
    const leg = s => { const h = new THREE.Group(); h.position.set(s * .5, 2, 0); const e = new THREE.Group(); e.position.y = -1; h.add(mk(G.limb, pants), mk(G.joint, pants), e); e.add(mk(G.limb, pants), mk(G.joint, pants), mk(G.shoe, shoe), mk(G.sole, sole)); b.add(h); h.userData.low = e; return h; }; this.lL = leg(1); this.lR = leg(-1);
    this.head = new THREE.Group(); this.head.position.y = 2; this.torso.add(this.head); const hd = this.hd = new THREE.Group(); hd.position.y = .6; this.head.add(hd); hd.add(mk(G.head, skin)); this.fm = new THREE.MeshStandardMaterial({ transparent: true, roughness: .45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 }); this.faceM = new THREE.Mesh(G.face, this.fm); hd.add(this.faceM);
    this.hairM = hairMesh(L); hd.add(this.hairM); strands(this.hairM, L.hairColor || HC[0]);
    if (L.eyes) { const e = new Build(); for (const s of [-1, 1]) e.box(s * .27, .02, .64, .24, .2, .08, L.eyes === 1 ? '#fff' : L.eyes, { glow: 1 }); hd.add(e.done()); this.faceM.visible = false; }
    this.size = L.size || 1; this.seed = hash(JSON.stringify(L)) % 1000 / 100; this.held = null;
  }
  // the hand goes to a point in the world: k 0..1
  reach(side, to, k = 1) {
    if (k <= .001) return; const h = side === 'L' ? this.aL : this.aR, low = h.userData.low; this.root.updateMatrixWorld(true); const v = h.parent.worldToLocal(to.clone()).sub(h.position), d = clamp(v.length(), .62, 1.545), a = .5, b = 1.05, bend = PI - Math.acos(clamp((a * a + b * b - d * d) / (2 * a * b), -1, 1)), dir = new THREE.Vector3(0, -a - b * cos(bend), b * sin(bend)).normalize(), q = new THREE.Quaternion().setFromUnitVectors(dir, v.normalize()); h.quaternion.slerp(q, k); low.rotation.x = lerp(low.rotation.x, -bend, k);
  }
  // the head turns to look at a point
  gaze(to, k = 1) { if (k <= .001) return; this.root.updateMatrixWorld(true); const v = this.torso.worldToLocal(to.clone()).sub(new THREE.Vector3(0, 2.6, 0)); this.head.rotation.y = lerp(this.head.rotation.y, clamp(Math.atan2(v.x, v.z), -1.25, 1.25), k); this.head.rotation.x = lerp(this.head.rotation.x, clamp(-Math.atan2(v.y, Math.hypot(v.x, v.z)), -.75, .6), k); }
  // moves smoothly from one pose to another
  mix(t, a, b, k, tb = t) {
    if (k <= 0) return this.pose(t, a); if (k >= 1) return this.pose(tb, b); this.pose(t, a); const J = this.J ||= [this.b, this.torso, this.head, this.aL, this.aR, this.lL, this.lR, this.aL.userData.low, this.aR.userData.low, this.lL.userData.low, this.lR.userData.low], s = J.map(o => o.quaternion.clone()), p = this.b.position.clone(); this.pose(tb, b); J.forEach((o, i) => o.quaternion.copy(s[i].slerp(o.quaternion, k))); this.b.position.lerpVectors(p, this.b.position, k); return this;
  }
  hold(o) { if (this.held) this.held.parent.remove(this.held); this.held = o; if (o) this.aR.userData.hand.add(o); }
  tint(c) { this.mats.forEach(m => { m.emissive.set(c || '#000'); m.emissiveIntensity = c ? .45 : 0; }); }
  dispose() { this.tex.dispose(); this.mats.forEach(m => m.dispose()); this.fm.dispose(); this.print.geometry.dispose(); this.hairM.children.forEach(m => m.geometry.dispose()); }
  // t: seconds into the shot; o: {act, ex, mouth 0..3, look}
  pose(t, o) { const same = { yes: 'talk', no: 'shrug', argue: 'angry', clap: 'cheer', read: 'hold', photo: 'hold', drink: 'eat', drunk: 'walk', throw: 'punch', kick: 'jump', swim: 'fly', listendoor: 'think', knock: 'point', zombie: 'walk' }[o.act]; if (same) o = { ...o, act: same };
    const { act = 'talk', ex = 'normal', mouth = 0 } = o, T = t + this.seed, S = this; let aLx = 0, aLz = .06, aRx = 0, aRz = -.06, lL = 0, lR = 0, hx = 0, hy = 0, hz = 0, tx = 0, ty = 0, tz = 0, y = 0, rx = 0, rz = 0, ry = 0, sq = 1, lz = 0, dx = 0, eL = .22, eR = .22, kL = 0, kR = 0;
    const br = sin(T * 2.1) * .02; hy = sin(T * .7) * .06; const talk = mouth ? 1 : .35;
    switch (act) {
      case 'idle': aLx = br * 2; aRx = -br * 2; hx = br; break;
      case 'talk': { const g = sin(T * 5.2) * sin(T * 1.3); aRx = -.75 * talk - g * .45 * talk; aRz = -.12 - .22 * talk * abs(sin(T * 2.3)); aLx = -.3 * talk * (1 + sin(T * 3.1)); aLz = .1; hz = sin(T * 2.7) * .07 * talk; hx = sin(T * 5.7) * .05 * talk; ty = sin(T * 1.7) * .08; break; }
      case 'walk': case 'sneak': { const f = act === 'walk' ? 7.5 : 4, p = sin(T * f), k = act === 'walk' ? .75 : .5; lL = p * k; lR = -p * k; aLx = -p * k * .9; aRx = p * k * .9; y = abs(cos(T * f)) * .1; tz = cos(T * f) * .04; if (act === 'sneak') { tx = .4; hx = -.3; aLx = -1.1 + p * .2; aRx = -1.1 - p * .2; } break; }
      case 'run': { const p = sin(T * 14); lL = p * 1.15; lR = -p * 1.15; aLx = -p * 1.3; aRx = p * 1.3; y = abs(cos(T * 14)) * .32; tx = .22; hx = -.12; tz = cos(T * 14) * .07; break; }
      case 'panic': { const p = sin(T * 15); lL = p * 1.1; lR = -p * 1.1; aLx = -2.9 + sin(T * 22) * .3; aRx = -2.9 - sin(T * 22) * .3; aLz = .35; aRz = -.35; y = abs(cos(T * 15)) * .3; hy = sin(T * 7) * .4; break; }
      case 'jump': { const c = (T * 1.6) % 1; y = Math.max(0, 4 * c * (1 - c)) * 2.1; const u = y / 2.1; aLx = aRx = -2.8 * u; aLz = .3 * u; aRz = -.3 * u; lL = -.35 * u; lR = .25 * u; sq = c < .08 || c > .92 ? .92 : 1; break; }
      case 'cheer': { const c = abs(sin(T * 6)); y = c * .55; aLx = aRx = -2.9; aLz = .3 + sin(T * 12) * .15; aRz = -aLz; hx = -.15; break; }
      case 'dance': { const p = T * 7.6, q = Math.floor(T / 1.1) % 3; y = abs(sin(p)) * .28; if (q === 0) { aLx = -1.6 + sin(p) * .9; aRx = -1.6 - sin(p) * .9; tz = sin(p) * .14; lL = sin(p) * .35; lR = -lL; } else if (q === 1) { aLz = 1.5 + sin(p) * .5; aRz = -1.5 + sin(p) * .5; ty = sin(p) * .45; hy = -ty; dx = sin(p) * .4; } else { aRx = -2.8; aRz = -.4 + sin(p) * .35; aLx = -.4; aLz = .5; tz = sin(p) * .16; lz = .12; ry = sin(p * .5) * .7; } break; }
      case 'wave': aRz = -2.55 + sin(T * 11) * .38; aRx = -.1; hz = .09; aLx = br * 2; break;
      case 'point': aRx = -1.5 + sin(T * 9) * .05; aRz = -.1; hx = .02; ty = .22; hy = -.15; break;
      case 'pointyou': aRx = -1.55; aRz = .1; tx = .08; break;
      case 'think': aRx = -2.05; aRz = .55; hz = .18; hx = -.16; hy = .25 + sin(T) * .1; aLx = -.75; aLz = -.5; break;
      case 'shrug': { const k = ease((sin(T * 2.4) + 1)); aLz = .55 + .35 * k; aRz = -.55 - .35 * k; aLx = aRx = -.75; hz = .2 * sin(T * 1.2); break; }
      case 'scared': { const s = sin(T * 46) * .035; tx = -.12; aLx = aRx = -2.35; aLz = -.38; aRz = .38; hx = .12; dx = s; tz = s; lL = .08; lR = -.05; break; }
      case 'shake': { dx = sin(T * 52) * .07; aLx = aRx = -.5; hz = sin(T * 40) * .06; break; }
      case 'cry': tx = .22; hx = .35 + sin(T * 9) * .06; aLx = aRx = -2.2; aLz = -.42; aRz = .42; y = sin(T * 9) * .03; break;
      case 'laugh': tx = -.12 + sin(T * 15) * .06; hx = -.25 + sin(T * 15) * .09; aLx = aRx = -.95; aLz = -.45; aRz = .45; y = abs(sin(T * 15)) * .07; break;
      case 'angry': aLz = .5; aRz = -.5; aLx = sin(T * 24) * .06; aRx = -aLx; tx = .14; hx = -.05; dx = sin(T * 34) * .02; break;
      case 'shock': { const k = ease(t * 6); aLx = aRx = -2.2 * k; aLz = .5 * k; aRz = -.5 * k; tx = -.18 * k; hx = -.1 * k; y = Math.max(0, sin(Math.min(t * 9, PI))) * .7; break; }
      case 'fall': { const k = clamp(t * 1.7), e = k * k; rx = -PI / 2 * e; y = e * .45 + (k >= 1 ? abs(sin(Math.min((t - .6) * 9, PI))) * .22 : 0); aLz = 1.2 * e; aRz = -1.2 * e; aLx = -.6 * (1 - e); break; }
      case 'sleep': case 'lie': rx = -PI / 2; y = .5 + br * 2; aLx = br; break;
      case 'sit': lL = lR = -PI / 2; y = -.75; aLx = -.9; aRx = -.9; hx = br * 3; if (mouth) { aRx = -1.2 + sin(T * 5) * .3; hx = sin(T * 5.7) * .05; } break;
      case 'eat': { const k = (sin(T * 5) + 1) / 2; aRx = -1.2 - k * 1.15; aRz = .3 * k; hx = .08 * k; aLx = -.6; break; }
      case 'phone': aRx = -1.45; aRz = .32; aLx = -1.25; aLz = -.3; hx = .28 + br * 2; break;
      case 'hold': aRx = -1.35 + br * 2; aRz = .12; aLx = -.15; hx = .02; break;
      case 'punch': { const c = (T * 3.1) % 2, p = Math.max(0, sin(c * PI)); aRx = -1.5; aLx = -1.5; if (c < 1) { aRx = -1.55; ty = .5 * p; } else { ty = -.5 * Math.max(0, sin((c - 1) * PI)); } dx = 0; tx = .12; lL = .25; lR = -.25; aRz = .15; aLz = -.15; y = abs(sin(T * 9.7)) * .08; break; }
      case 'dribble': { const p = sin(T * 13); aRx = -.75 + p * .38; aRz = -.12; aLx = -.35; tx = .32; lL = .28; lR = -.28; hx = -.25; y = -.1 + abs(p) * .06; break; }
      case 'shoot': { const c = (T * .9) % 1, k = c < .35 ? ease(c / .35) : 1; aLx = aRx = -1.2 - 1.6 * k; aLz = -.12; aRz = .12; y = c > .25 && c < .65 ? sin((c - .25) / .4 * PI) * 1.4 : 0; hx = -.25; break; }
      case 'float': y = 2.2 + sin(T * 1.6) * .35; aLz = 1.05 + sin(T * 2) * .14; aRz = -aLz; lL = .22 + sin(T * 1.7) * .1; lR = -.12; rz = sin(T * 1.1) * .15; tx = -.1; break;
      case 'fly': y = 3; rx = 1.2; aLx = aRx = -3; hx = -.9; lL = sin(T * 6) * .08; lR = -lL; break;
      case 'spin': ry = T * 13; aLz = 1.4; aRz = -1.4; break;
      case 'kneel': y = -.98; lL = lR = 0; kL = kR = 1.5; tx = .12; hx = .25; aLx = aRx = -1.3; aLz = -.35; aRz = .35; break;
      case 'stare': hx = .06; aLx = aRx = 0; hy = 0; aLz = .03; aRz = -.03; break;
      case 'type': aLx = -1.25 + sin(T * 17) * .1; aRx = -1.25 - sin(T * 15) * .1; aLz = -.15; aRz = .15; hx = .15; break;
      case 'salute': aRx = -2.35; aRz = .62; hx = -.05; break;
    }
    // elbows and knees: the upper part turns less and the lower part folds, so the hand still ends up in the same place
    const step = f => { const c = cos(T * f); kL = Math.max(0, -c); kR = Math.max(0, c); };
    switch (act) {
      case 'idle': eL = eR = .16 + br * 2; kL = kR = .02; break;
      case 'talk': eR = .55 + .5 * talk + sin(T * 5.2) * .3 * talk; eL = .35 + .4 * talk; aRx += .3 * talk; aLx += .12 * talk; ty += sin(T * 1.1) * .04; break;
      case 'walk': step(7.5); kL *= .85; kR *= .85; eL = .35 + Math.max(0, -aLx) * .5; eR = .35 + Math.max(0, -aRx) * .5; break; case 'sneak': step(4); kL = kL * .9 + .35; kR = kR * .9 + .35; lL -= .18; lR -= .18; y -= .07; eL = eR = .9; aLx += .5; aRx += .5; break;
      case 'run': step(14); kL = kL * 1.5 + .15; kR = kR * 1.5 + .15; eL = eR = 1.5; aLx *= .8; aRx *= .8; break; case 'panic': step(15); kL *= 1.4; kR *= 1.4; eL = .5 + sin(T * 19) * .4; eR = .5 - sin(T * 19) * .4; break;
      case 'jump': kL = kR = .7 * clamp(y / 2.1); eL = eR = .3; break; case 'cheer': eL = eR = .35 + .25 * sin(T * 12); kL = kR = .1; break;
      case 'dance': eL = .9 + sin(T * 7.6) * .5; eR = .9 - sin(T * 7.6) * .5; kL = Math.max(0, sin(T * 7.6)) * .6; kR = Math.max(0, -sin(T * 7.6)) * .6; lL -= kL * .5; lR -= kR * .5; break;
      case 'point': case 'pointyou': eR = .1; eL = .3; break; case 'think': aRx = -.95; aRz = .32; eR = 2; aLx = -.55; eL = 1.35; break; case 'shrug': aLx = aRx = -.25; eL = eR = 1.15; break;
      case 'scared': aLx = aRx = -1.15; aLz = -.12; aRz = .12; eL = eR = 1.75 + sin(T * 23) * .05; kL = kR = .22; lL = lR = -.12; break; case 'shake': aLx = aRx = -.35; aLz = -.35; aRz = .35; eL = eR = 1.7; break;
      case 'cry': aLx = aRx = -1.2; aLz = -.2; aRz = .2; eL = eR = 1.7; break; case 'laugh': aLx = aRx = -.3; aLz = -.12; aRz = .12; eL = eR = 1.45; break; case 'angry': aLz = .32; aRz = -.32; eL = eR = .55; break;
      case 'shock': { const k = ease(t * 6); eL = eR = .2 + 1.1 * k; aLx += .7 * k; aRx += .7 * k; break; } case 'fall': eL = eR = .5; kL = kR = .4 * clamp(t * 1.7); break; case 'sit': kL = kR = .1; break;
      case 'eat': { const k = (sin(T * 5) + 1) / 2; aRx = -.75 - k * .35; eR = .9 + k * 1; eL = .8; break; } case 'phone': aRx = -.55; aLx = -.5; eR = 1.15; eL = 1.05; break; case 'hold': aRx = -.45 + br * 2; eR = 1; break;
      case 'punch': { const c = (T * 3.1) % 2, p = Math.max(0, sin(Math.min(c, 1) * PI)), q = c < 1 ? 0 : Math.max(0, sin((c - 1) * PI)); aRx = -.7 - .85 * p; eR = 2 * (1 - p); aLx = -.7 - .85 * q; eL = 2 * (1 - q); kL = kR = .25; break; }
      case 'dribble': aRx += .45; eR = .55; eL = .8; kL = kR = .4; lL -= .25; lR -= .1; y -= .06; break; case 'shoot': { const c = (T * .9) % 1; eL = eR = c < .35 ? 1.5 - 1.3 * ease(c / .35) : .15; kL = kR = c < .25 ? .5 * sin(c * 4 * PI) : .15; break; }
      case 'float': eL = eR = .45; kL = .4 + sin(T * 1.9) * .15; kR = .7; break; case 'fly': eL = eR = .05; break; case 'kneel': aLx = aRx = -.7; eL = eR = 1.3; break; case 'type': aLx += .85; aRx += .85; eL = eR = .95; break; case 'salute': aRx = -1.25; aRz = -.1; eR = 2; break; case 'stare': eL = eR = .06; break;
    }
    S.aL.userData.low.rotation.x = -eL; S.aR.userData.low.rotation.x = -eR; S.lL.userData.low.rotation.x = kL; S.lR.userData.low.rotation.x = kR;
    S.b.position.set(dx, y, 0); S.b.rotation.set(rx, ry, rz); S.b.scale.set(1 / Math.sqrt(sq), sq, 1); S.torso.rotation.set(tx, ty, tz); S.head.rotation.set(hx, hy, hz); S.aL.rotation.set(aLx, 0, aLz); S.aR.rotation.set(aRx, 0, aRz); S.lL.rotation.set(lL, 0, lz); S.lR.rotation.set(lR, 0, -lz);
    const bl = ((T * .31) % 1) < .035 ? 1 : 0; S.fm.map = face(ex, Math.round(mouth), bl, o.look || 0); S.fm.needsUpdate = S._hadMap ? false : (S._hadMap = true);
    return this;
  }
}
