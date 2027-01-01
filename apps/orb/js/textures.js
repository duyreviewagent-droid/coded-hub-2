'use strict';
// World constants
const W = 1280, H = 720, floorY = 96, ceilY = 640, ballR = 22, ballX = 380, pad = 40;
const PI = Math.PI, TAU = Math.PI * 2;

function rnd(a, b) { return a < b ? a + Math.random() * (b - a) : a; }
function brand() { return Math.random() < 0.5; }
function irand(a, b) { return a + Math.floor(Math.random() * (b - a + 1)); }
function clampf(v, lo, hi) { return Math.min(Math.max(v, lo), hi); }
function posMod(a, b) { return a - b * Math.floor(a / b); }
function pt(x, y) { return { x, y }; }
function c01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }
function rgba(r, g, b, a = 1) {
  return 'rgba(' + Math.round(c01(r) * 255) + ',' + Math.round(c01(g) * 255) + ',' + Math.round(c01(b) * 255) + ',' + c01(a) + ')';
}

// Level-generation randomness: seeded for built-in levels so every attempt is identical
// (bit-exact port of Swift's SplitMix + CGFloat.random(in:using:))
const M64 = (1n << 64n) - 1n;
class SplitMix {
  constructor(s) { this.state = BigInt.asUintN(64, BigInt(s)); }
  next() {
    this.state = (this.state + 0x9E3779B97F4A7C15n) & M64;
    let z = this.state;
    z = ((z ^ (z >> 30n)) * 0xBF58476D1CE4E5B9n) & M64;
    z = ((z ^ (z >> 27n)) * 0x94D049BB133111EBn) & M64;
    return z ^ (z >> 31n);
  }
}
const RUB = (1n << 53n) + 1n, RTREJ = ((1n << 64n) - RUB) % RUB;
let levelRNG = null;
function grnd(a, b) {
  if (!(a < b)) return a;
  if (levelRNG) {
    const g = levelRNG;
    let r = g.next(), m = r * RUB;
    if ((m & M64) < RUB) { while ((m & M64) < RTREJ) { r = g.next(); m = r * RUB; } }
    const hi = m >> 64n;
    if (hi === (1n << 53n)) return b;
    return (b - a) * (Number(hi) * 2 ** -53) + a;
  }
  return a + Math.random() * (b - a);
}
function gbool() { return grnd(0, 1) < 0.5; }
function gpick(a) { return a[Math.min(a.length - 1, Math.trunc(grnd(0, a.length)))]; }

// ---- canvas helpers (all texture drawing uses y-up coordinates, like CoreGraphics) ----
function makeTexture(w, h, scale, draw) {
  if (scale == null) scale = 2;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w * scale)); c.height = Math.max(1, Math.ceil(h * scale));
  const x = c.getContext('2d');
  x.translate(0, c.height); x.scale(scale, -scale);
  draw(x);
  c.lw = w; c.lh = h;
  return c;
}
function addStops(g, colors, locs) { for (let i = 0; i < colors.length; i++) g.addColorStop(c01(locs[i]), colors[i]); }
function linear(x, colors, locs, from, to) {
  if (from.x === to.x && from.y === to.y) to = { x: to.x, y: to.y + 0.001 };
  const g = x.createLinearGradient(from.x, from.y, to.x, to.y);
  addStops(g, colors, locs);
  x.fillStyle = g; x.fillRect(-5000, -5000, 10000, 10000);
}
function radial(x, colors, locs, center, radius, fillOutside) {
  if (radius <= 0) return;
  const g = x.createRadialGradient(center.x, center.y, 0, center.x, center.y, radius);
  addStops(g, colors, locs);
  x.fillStyle = g;
  if (fillOutside) x.fillRect(-5000, -5000, 10000, 10000);
  else { x.beginPath(); x.arc(center.x, center.y, radius, 0, TAU); x.fill(); }
}
function fillEllipse(x, rx, ry, w, h) { x.beginPath(); x.ellipse(rx + w / 2, ry + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, TAU); x.fill(); }
function strokeEllipse(x, rx, ry, w, h) { x.beginPath(); x.ellipse(rx + w / 2, ry + h / 2, Math.abs(w / 2), Math.abs(h / 2), 0, 0, TAU); x.stroke(); }
function clipEllipse(x, rx, ry, w, h) { x.beginPath(); x.ellipse(rx + w / 2, ry + h / 2, w / 2, h / 2, 0, 0, TAU); x.clip(); }
function clipRect(x, rx, ry, w, h) { x.beginPath(); x.rect(rx, ry, w, h); x.clip(); }
function rrPath(x, rx, ry, w, h, r) {
  r = Math.min(r, w / 2, h / 2);
  x.beginPath();
  x.moveTo(rx + r, ry); x.lineTo(rx + w - r, ry); x.arcTo(rx + w, ry, rx + w, ry + r, r);
  x.lineTo(rx + w, ry + h - r); x.arcTo(rx + w, ry + h, rx + w - r, ry + h, r);
  x.lineTo(rx + r, ry + h); x.arcTo(rx, ry + h, rx, ry + h - r, r);
  x.lineTo(rx, ry + r); x.arcTo(rx, ry, rx + r, ry, r); x.closePath();
}
function line(x, a, b) { x.beginPath(); x.moveTo(a.x, a.y); x.lineTo(b.x, b.y); x.stroke(); }
function grain(x, w, h, count, dark, light) {
  for (let i = 0; i < count; i++) {
    const bright = brand();
    x.fillStyle = bright ? rgba(1, 1, 1, rnd(0, light)) : rgba(0, 0, 0, rnd(0, dark));
    const s = rnd(0.5, 1.6);
    x.fillRect(rnd(0, w), rnd(0, h), s, s);
  }
}
// text inside a y-up context
function textUp(x, s, px, py, size, weight, color, align) {
  x.save(); x.translate(px, py); x.scale(1, -1);
  x.font = fontStr(size, weight); x.textAlign = align || 'center'; x.textBaseline = 'middle';
  x.fillStyle = color; x.fillText(s, 0, 0);
  x.restore();
}
const FONT_FAMILY = '"Avenir Next", "AvenirNext", Avenir, "Segoe UI", "Helvetica Neue", Helvetica, Arial, sans-serif';
function fontStr(size, weight) { return (weight || 800) + ' ' + size + 'px ' + FONT_FAMILY; }

// ---------------- colors ----------------
class RGB {
  constructor(r, g, b) { this.r = r; this.g = g; this.b = b; }
  get cg() { return rgba(this.r, this.g, this.b); }
  a(al) { return rgba(this.r, this.g, this.b, al); }
  scaled(k) { return new RGB(this.r * k, this.g * k, this.b * k); }
}
const palette = [
  new RGB(0.85, 0.14, 0.12), new RGB(0.95, 0.50, 0.10), new RGB(0.97, 0.82, 0.15),
  new RGB(0.20, 0.68, 0.25), new RGB(0.10, 0.65, 0.65), new RGB(0.15, 0.35, 0.85),
  new RGB(0.50, 0.25, 0.75), new RGB(0.95, 0.45, 0.65), new RGB(0.93, 0.93, 0.92),
  new RGB(0.08, 0.08, 0.09),
];

// ---------------- procedural textures ----------------
const Tex = {};
function buildTextures() {
  const d = ballR * 2, c = d / 2;
  Tex.ballDetail = makeTexture(d, d, 4, x => {
    clipEllipse(x, 0, 0, d, d);
    radial(x, [rgba(0.92, 0.43, 0.17), rgba(0.80, 0.30, 0.10)], [0, 1], pt(c, c), c);
    for (let i = 0; i < 700; i++) { x.fillStyle = rgba(0.2, 0.05, 0, rnd(0.08, 0.25)); fillEllipse(x, rnd(0, d), rnd(0, d), 0.55, 0.55); }
    x.strokeStyle = rgba(0.10, 0.04, 0.02, 0.92); x.lineWidth = 1.25;
    x.beginPath(); x.moveTo(c, 0); x.lineTo(c, d); x.moveTo(0, c); x.lineTo(d, c); x.stroke();
    x.beginPath(); x.arc(-d * 0.35, c, d * 0.68, -PI / 2, PI / 2, false); x.stroke();
    x.beginPath(); x.arc(d * 1.35, c, d * 0.68, PI / 2, 3 * PI / 2, false); x.stroke();
  });
  Tex.shadow = makeTexture(140, 30, 2, x => {
    x.scale(1, 30 / 140);
    radial(x, [rgba(0, 0, 0, 0.8), rgba(0, 0, 0, 0.4), rgba(0, 0, 0, 0)], [0, 0.35, 1], pt(70, 70), 70);
  });
  Tex.sky = makeTexture(W + pad * 2, H + pad * 2, 1, x => {
    const w = W + pad * 2, h = H + pad * 2;
    linear(x, [rgba(0.03, 0.05, 0.14), rgba(0.15, 0.15, 0.33), rgba(0.60, 0.37, 0.42), rgba(1.0, 0.66, 0.42)], [0, 0.42, 0.74, 1], pt(0, h), pt(0, h * 0.3));
    for (let i = 0; i < 220; i++) {
      const y = rnd(h * 0.55, h);
      const a = rnd(0.1, 0.8) * (y - h * 0.55) / (h * 0.45);
      x.fillStyle = rgba(1, 1, 1, a);
      const s = rnd(0.6, 1.8);
      fillEllipse(x, rnd(0, w), y, s, s);
    }
    const sun = pt(300, 340);
    radial(x, [rgba(1, 0.92, 0.75, 0.95), rgba(1, 0.72, 0.45, 0.4), rgba(1, 0.55, 0.35, 0)], [0, 0.12, 1], sun, 560);
    x.fillStyle = rgba(1, 0.98, 0.9, 1); fillEllipse(x, sun.x - 30, sun.y - 30, 60, 60);
  });
  Tex.clouds = makeTexture(W, H, 1, x => {
    for (let k = 0; k < 9; k++) {
      const cx = rnd(0, W), cy = rnd(430, 640);
      for (let j = 0; j < 14; j++) {
        const p = pt(cx + rnd(-140, 140), cy + rnd(-18, 18));
        const r = rnd(30, 80);
        for (const dx of [-W, 0, W]) radial(x, [rgba(1, 0.78, 0.72, 0.10), rgba(1, 0.7, 0.7, 0)], [0, 1], pt(p.x + dx, p.y), r);
      }
    }
  });
  function mountains(base, amp, ridged, detail, top, bottom, rim) {
    const waves = []; let a = amp;
    for (let i = 0; i < 6; i++) { waves.push([irand(1 + i * 2, 3 + i * 4), a, rnd(0, PI)]); a *= 0.5; }
    const fine = []; for (let i = 0; i < 4; i++) fine.push([irand(50, 160), rnd(0, PI)]);
    const hf = xx => {
      let y = base;
      for (const [k, a2, p] of waves) {
        if (ridged) { const v = 1 - Math.abs(Math.sin(PI * k * xx / W + p)); y += a2 * v * v; }
        else y += a2 * (Math.sin(2 * PI * k * xx / W + p) * 0.5 + 0.5);
      }
      for (const [k, p] of fine) y += detail * Math.sin(2 * PI * k * xx / W + p);
      return y;
    };
    return makeTexture(W, H, 1, x => {
      x.save();
      x.beginPath(); x.moveTo(0, 0);
      for (let xx = 0; xx <= W; xx += 2) x.lineTo(xx, hf(xx));
      x.lineTo(W, 0); x.closePath(); x.clip();
      linear(x, [top, bottom], [0, 1], pt(0, base + amp * 1.6), pt(0, floorY));
      x.restore();
      if (rim) {
        x.beginPath(); x.moveTo(0, hf(0));
        for (let xx = 0; xx <= W; xx += 2) x.lineTo(xx, hf(xx));
        x.strokeStyle = rim; x.lineWidth = 1.5; x.stroke();
      }
    });
  }
  Tex.far = mountains(300, 150, true, 1.5, rgba(0.40, 0.32, 0.46), rgba(0.78, 0.55, 0.52), rgba(1, 0.8, 0.6, 0.25));
  Tex.mid = mountains(210, 120, true, 2, rgba(0.20, 0.16, 0.27), rgba(0.48, 0.34, 0.38), rgba(1, 0.7, 0.5, 0.18));
  Tex.near = mountains(140, 55, false, 5, rgba(0.06, 0.05, 0.09), rgba(0.14, 0.10, 0.14), null);
  Tex.haze = makeTexture(W + pad * 2, H, 1, x => {
    linear(x, [rgba(1, 0.7, 0.55, 0.45), rgba(1, 0.65, 0.5, 0)], [0, 1], pt(0, floorY), pt(0, 330));
  });
  Tex.groundTile = makeTexture(256, floorY + pad, 2, x => {
    const h = floorY + pad;
    linear(x, [rgba(0.36, 0.33, 0.33), rgba(0.17, 0.15, 0.16), rgba(0.06, 0.06, 0.07)], [0, 0.3, 1], pt(0, h), pt(0, 0));
    for (let i = 0; i < 7; i++) radial(x, [rgba(0, 0, 0, rnd(0.1, 0.25)), rgba(0, 0, 0, 0)], [0, 1], pt(rnd(20, 236), rnd(10, h - 20)), rnd(10, 40));
    grain(x, 256, h, 2600, 0.35, 0.12);
    x.fillStyle = rgba(0, 0, 0, 0.55); x.fillRect(0, 0, 2, h - 6);
    x.fillStyle = rgba(1, 1, 1, 0.07); x.fillRect(2, 0, 1, h - 6);
    x.strokeStyle = rgba(0, 0, 0, 0.4); x.lineWidth = 0.7;
    let p = pt(rnd(60, 200), h - 8); x.beginPath(); x.moveTo(p.x, p.y);
    for (let i = 0; i < 8; i++) { p = pt(p.x + rnd(-8, 8), p.y - rnd(4, 9)); x.lineTo(p.x, p.y); }
    x.stroke();
    x.fillStyle = rgba(1, 0.8, 0.62, 0.6); x.fillRect(0, h - 2, 256, 2);
    x.fillStyle = rgba(0, 0, 0, 0.3); x.fillRect(0, h - 7, 256, 2);
  });
  Tex.ceilTile = makeTexture(256, H - ceilY + pad, 2, x => {
    const h = H - ceilY + pad;
    linear(x, [rgba(0.04, 0.04, 0.06), rgba(0.19, 0.18, 0.21), rgba(0.11, 0.10, 0.12)], [0, 0.78, 1], pt(0, h), pt(0, 0));
    grain(x, 256, h, 1500, 0.3, 0.06);
    x.fillStyle = rgba(0, 0, 0, 0.45); x.fillRect(0, 20, 256, 2);
    x.fillStyle = rgba(1, 1, 1, 0.06); x.fillRect(0, 19, 256, 1);
    for (let i = 0; i < 8; i++) {
      const cc = pt(i * 32 + 16, 10);
      radial(x, [rgba(0.75, 0.7, 0.68), rgba(0.3, 0.3, 0.33), rgba(0.08, 0.08, 0.09)], [0, 0.5, 1], pt(cc.x - 1, cc.y + 1), 3.5);
    }
    x.fillStyle = rgba(0, 0, 0, 0.6); x.fillRect(0, 0, 2, h);
    x.fillStyle = rgba(1, 0.75, 0.6, 0.45); x.fillRect(0, 0, 256, 1.5);
  });
  Tex.spike = makeTexture(44, 52, 3, x => {
    x.save();
    x.beginPath(); x.moveTo(0, 0); x.lineTo(22, 52); x.lineTo(44, 0); x.closePath(); x.clip();
    linear(x, [rgba(0.88, 0.84, 0.8), rgba(0.45, 0.43, 0.45)], [0, 1], pt(4, 10), pt(22, 46));
    grain(x, 44, 52, 120, 0.2, 0.2);
    x.save(); clipRect(x, 22, 0, 22, 52);
    linear(x, [rgba(0.26, 0.25, 0.28), rgba(0.07, 0.07, 0.09)], [0, 1], pt(22, 46), pt(44, 0));
    x.restore();
    x.strokeStyle = rgba(1, 0.95, 0.85, 0.7); x.lineWidth = 0.8;
    line(x, pt(22, 52), pt(22, 0));
    x.fillStyle = rgba(0, 0, 0, 0.5); x.fillRect(0, 0, 44, 2);
    x.restore();
  });
  Tex.saw = makeTexture(88, 88, 3, x => {
    const cc = pt(44, 44), teeth = 22, step = TAU / teeth;
    x.beginPath();
    for (let i = 0; i < teeth; i++) {
      const a = i * step;
      const inner = pt(cc.x + Math.cos(a) * 36, cc.y + Math.sin(a) * 36);
      const tip = pt(cc.x + Math.cos(a + step * 0.75) * 44, cc.y + Math.sin(a + step * 0.75) * 44);
      if (i === 0) x.moveTo(inner.x, inner.y); else x.lineTo(inner.x, inner.y);
      x.lineTo(tip.x, tip.y);
    }
    x.closePath(); x.clip();
    radial(x, [rgba(0.85, 0.85, 0.88), rgba(0.55, 0.55, 0.6), rgba(0.25, 0.25, 0.28)], [0, 0.6, 1], cc, 44);
    for (let r = 12; r < 36; r += 1.5) {
      x.strokeStyle = brand() ? rgba(1, 1, 1, rnd(0.02, 0.1)) : rgba(0, 0, 0, rnd(0.02, 0.1));
      x.lineWidth = 0.6; strokeEllipse(x, cc.x - r, cc.y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 4; i++) {
      const a = i * PI / 2;
      x.fillStyle = rgba(0.05, 0.05, 0.06, 0.9);
      fillEllipse(x, cc.x + Math.cos(a) * 22 - 3.5, cc.y + Math.sin(a) * 22 - 3.5, 7, 7);
    }
    radial(x, [rgba(0.5, 0.5, 0.55), rgba(0.12, 0.12, 0.14)], [0, 1], pt(cc.x - 2, cc.y + 2), 10);
    x.fillStyle = rgba(0.03, 0.03, 0.04); fillEllipse(x, cc.x - 3, cc.y - 3, 6, 6);
  });
  Tex.sawLight = makeTexture(88, 88, 2, x => {
    clipEllipse(x, 0, 0, 88, 88);
    radial(x, [rgba(1, 0.9, 0.8, 0.35), rgba(1, 0.9, 0.8, 0)], [0, 1], pt(30, 60), 40);
    radial(x, [rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.45)], [0.5, 1], pt(36, 52), 60, true);
  });
  Tex.rod = makeTexture(8, 16, 2, x => {
    linear(x, [rgba(0.45, 0.43, 0.45), rgba(0.12, 0.12, 0.14), rgba(0.03, 0.03, 0.04)], [0, 0.45, 1], pt(0, 0), pt(8, 0));
  });
  Tex.vignette = makeTexture(W, H, 0.5, x => {
    radial(x, [rgba(0, 0, 0, 0), rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.55)], [0, 0.55, 1], pt(W / 2, H / 2), W * 0.62, true);
  });
  Tex.finish = makeTexture(24, ceilY - floorY, 2, x => {
    const s = 12;
    for (let i = 0; i < 2; i++) for (let j = 0; j < Math.floor((ceilY - floorY) / s) + 1; j++) {
      x.fillStyle = (i + j) % 2 === 0 ? rgba(0.95, 0.95, 0.92) : rgba(0.06, 0.06, 0.07);
      x.fillRect(i * s, j * s, s, s);
    }
    linear(x, [rgba(1, 1, 1, 0.25), rgba(0, 0, 0, 0.35)], [0, 1], pt(0, 0), pt(24, 0));
  });
  function portalTex(flip) {
    return makeTexture(40, 110, 2, x => {
      const col = flip ? new RGB(0.78, 0.38, 1) : new RGB(0.3, 1, 0.55);
      x.save(); x.scale(1, 110 / 40);
      radial(x, [col.a(0.55), col.a(0)], [0.3, 1], pt(20, 20), 20);
      x.restore();
      x.fillStyle = col.a(0.18); fillEllipse(x, 7, 5, 26, 100);
      x.strokeStyle = col.a(1); x.lineWidth = 5; strokeEllipse(x, 7, 5, 26, 100);
      x.strokeStyle = rgba(1, 1, 1, 0.85); x.lineWidth = 1.5; strokeEllipse(x, 8, 6, 24, 98);
      x.strokeStyle = rgba(1, 1, 1, 0.95); x.lineWidth = 2.5; x.lineCap = 'round';
      const dir = flip ? 1 : -1;
      for (const oy of [-10, 10]) {
        const cy = 55 + oy;
        x.beginPath(); x.moveTo(13, cy - 5 * dir); x.lineTo(20, cy + 5 * dir); x.lineTo(27, cy - 5 * dir); x.stroke();
      }
    });
  }
  Tex.portalFlip = portalTex(true);
  Tex.portalNormal = portalTex(false);
}

// soft particle sprite, pre-tinted per colour (white soft texture * colour)
const softCache = new Map();
function softTex(color) {
  let t = softCache.get(color);
  if (t) return t;
  t = document.createElement('canvas'); t.width = t.height = 64;
  const x = t.getContext('2d');
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  const m = /rgba\((\d+),(\d+),(\d+)/.exec(color);
  const base = m ? m[1] + ',' + m[2] + ',' + m[3] : '255,255,255';
  g.addColorStop(0, 'rgba(' + base + ',1)'); g.addColorStop(0.4, 'rgba(' + base + ',0.35)'); g.addColorStop(1, 'rgba(' + base + ',0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  softCache.set(color, t);
  return t;
}

// Brushed/rusty steel blocks, cached by size (bounded so endless runs don't eat memory)
const blockCache = new Map();
function blockTex(w, h) {
  const key = Math.trunc(w) + 'x' + Math.trunc(h);
  let t = blockCache.get(key);
  if (t) { blockCache.delete(key); blockCache.set(key, t); return t; }
  const scale = w * h > 60000 ? 1.5 : 2;
  t = makeTexture(w, h, scale, x => {
    linear(x, [rgba(0.33, 0.33, 0.36), rgba(0.13, 0.13, 0.15)], [0, 1], pt(0, h), pt(w * 0.8, 0));
    for (let i = 0; i < Math.trunc(h / 2.5); i++) {
      x.fillStyle = brand() ? rgba(1, 1, 1, rnd(0.01, 0.05)) : rgba(0, 0, 0, rnd(0.02, 0.07));
      x.fillRect(rnd(-w, w * 0.5), rnd(0, h), rnd(w * 0.4, w * 1.5), 0.5);
    }
    for (let i = 0; i < Math.max(1, Math.trunc(w * h / 3500)); i++) {
      radial(x, [rgba(0.42, 0.2, 0.08, rnd(0.2, 0.4)), rgba(0.3, 0.15, 0.06, 0)], [0, 1], pt(rnd(0, w), rnd(0, h)), rnd(6, 26));
    }
    linear(x, [rgba(0, 0, 0, 0.35), rgba(0, 0, 0, 0)], [0, 1], pt(0, 0), pt(0, Math.min(30, h * 0.4)));
    grain(x, w, h, Math.trunc(w * h / 30), 0.3, 0.1);
    let px = 60;
    while (px < w - 20) {
      x.fillStyle = rgba(0, 0, 0, 0.5); x.fillRect(px, 0, 1.2, h);
      x.fillStyle = rgba(1, 1, 1, 0.08); x.fillRect(px + 1.2, 0, 0.8, h);
      px += 60;
    }
    x.fillStyle = rgba(1, 0.88, 0.75, 0.35);
    x.fillRect(0, h - 2.5, w, 2.5); x.fillRect(0, 0, 2.5, h);
    x.fillStyle = rgba(0, 0, 0, 0.5);
    x.fillRect(0, 0, w, 2.5); x.fillRect(w - 2.5, 0, 2.5, h);
    if (w > 30 && h > 30) for (const cc of [pt(9, 9), pt(w - 9, 9), pt(9, h - 9), pt(w - 9, h - 9)]) {
      radial(x, [rgba(0.8, 0.76, 0.72), rgba(0.3, 0.3, 0.32), rgba(0.06, 0.06, 0.07)], [0, 0.5, 1], pt(cc.x - 0.8, cc.y + 0.8), 3.2);
    }
    x.strokeStyle = rgba(0, 0, 0, 0.85); x.lineWidth = 1.2;
    x.strokeRect(0.6, 0.6, w - 1.2, h - 1.2);
  });
  blockCache.set(key, t);
  if (blockCache.size > 90) blockCache.delete(blockCache.keys().next().value);
  return t;
}

// ---------------- skins ----------------
const patternNames = ['Seams', 'Stripes', 'Spots', 'Two-Tone', 'Swirl', 'Checker', 'Solid'];
const finishNames = ['Matte', 'Satin', 'Glossy', 'Chrome'];
const SkinNames = ['Basketball', 'Tennis Ball', '8-Ball', 'Chrome', 'Glass Marble', 'Bowling Ball', 'Beach Ball', 'Lava Rock', 'Custom'];
const SkinBlurbs = ['Pebbled rubber, black seams.', 'Felt fuzz and a white seam.', 'Polished phenolic resin.',
  'Mirror steel. Reflects the sky.', 'Glass with a swirl inside.', 'Heavy marbled urethane.',
  'Glossy vinyl panels.', 'Molten cracks that glow.', 'Your own design.'];
const SKIN_COUNT = 9, SKIN_CUSTOM = 8;

const Skins = (() => {
  const d = ballR * 2, c = ballR;
  function ball(draw) { return makeTexture(d, d, 4, x => { clipEllipse(x, 0, 0, d, d); draw(x); }); }
  function base(x, col) { radial(x, [col.cg, col.scaled(0.85).cg], [0, 1], pt(c, c), c); }
  function seams(x, col, width, straight = true) {
    x.strokeStyle = col; x.lineWidth = width;
    if (straight) { x.beginPath(); x.moveTo(c, 0); x.lineTo(c, d); x.moveTo(0, c); x.lineTo(d, c); x.stroke(); }
    x.beginPath(); x.arc(-d * 0.35, c, d * 0.68, -PI / 2, PI / 2, false); x.stroke();
    x.beginPath(); x.arc(d * 1.35, c, d * 0.68, PI / 2, 3 * PI / 2, false); x.stroke();
  }
  function swirl(x, col, width, count) {
    x.strokeStyle = col; x.lineWidth = width; x.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const a = i / count * PI * 2;
      x.beginPath();
      x.moveTo(c + Math.cos(a) * c * 1.1, c + Math.sin(a) * c * 1.1);
      x.bezierCurveTo(c + Math.cos(a + 0.9) * c * 0.2, c + Math.sin(a + 0.9) * c * 0.2,
        c + Math.cos(a + 1.8) * c * 0.9, c + Math.sin(a + 1.8) * c * 0.9,
        c + Math.cos(a + 2.6) * c * 1.1, c + Math.sin(a + 2.6) * c * 1.1);
      x.stroke();
    }
  }
  const lightCache = {};
  function light(gloss, env, glass) {
    const key = gloss + '-' + env + '-' + glass;
    if (lightCache[key]) return lightCache[key];
    const t = makeTexture(d, d, 4, x => {
      clipEllipse(x, 0, 0, d, d);
      if (env > 0) {
        const hz = c * 0.82;
        x.save(); clipRect(x, 0, hz, d, d - hz);
        linear(x, [rgba(0.12, 0.14, 0.32, env), rgba(0.55, 0.42, 0.55, env), rgba(1, 0.75, 0.55, env)], [0, 0.6, 1], pt(0, d), pt(0, hz));
        x.restore();
        x.save(); clipRect(x, 0, 0, d, hz);
        linear(x, [rgba(0.32, 0.28, 0.28, env), rgba(0.04, 0.04, 0.05, env)], [0, 1], pt(0, hz), pt(0, 0));
        x.restore();
        x.fillStyle = rgba(1, 0.9, 0.75, 0.8); x.fillRect(0, hz - 0.4, d, 0.8);
      }
      const core = env > 0 ? 0.45 : (glass ? 0.55 : 0.78);
      radial(x, [rgba(0, 0, 0, 0), rgba(0, 0, 0, 0.12), rgba(0, 0, 0, core)], [0, 0.45, 1], pt(c * 0.75, c * 1.25), d * 0.8, true);
      x.save(); clipRect(x, c, 0, c, c);
      radial(x, [rgba(0.5, 0.6, 1, 0), rgba(0.5, 0.6, 1, 0), rgba(0.55, 0.65, 1, 0.35)], [0, 0.82, 1], pt(c, c), c);
      x.restore();
      radial(x, [rgba(1, 0.92, 0.78, 0.42 - gloss * 0.12), rgba(1, 0.9, 0.75, 0)], [0, 1], pt(c * 0.7, c * 1.35), c * 0.95);
      if (glass) {
        radial(x, [rgba(1, 0.92, 0.75, 0.6), rgba(1, 0.85, 0.6, 0)], [0, 1], pt(c * 1.32, c * 0.6), c * 0.38);
        radial(x, [rgba(0, 0, 0, 0), rgba(0, 0, 0, 0), rgba(0.6, 0.8, 1, 0.35)], [0, 0.85, 1], pt(c, c), c);
      }
      const sr = c * (0.22 + (1 - gloss) * 0.45);
      radial(x, [rgba(1, 1, 1, 0.2 + 0.78 * gloss), rgba(1, 1, 1, 0.25 * gloss + 0.05), rgba(1, 1, 1, 0)], [0, 0.35, 1], pt(c * 0.6, c * 1.48), sr);
    });
    lightCache[key] = t;
    return t;
  }
  function make(kind, custom) {
    switch (kind) {
      case 0: return { detail: Tex.ballDetail, light: light(0.6, 0, false), trail: rgba(1, 0.6, 0.4) };
      case 1: return {
        detail: ball(x => {
          base(x, new RGB(0.80, 0.90, 0.22));
          grain(x, d, d, 1800, 0.12, 0.3);
          seams(x, rgba(0.3, 0.35, 0.1, 0.5), 3.2, false);
          seams(x, rgba(0.98, 0.98, 0.92), 2.0, false);
        }), light: light(0.05, 0, false), trail: rgba(0.85, 1, 0.4)
      };
      case 2: return {
        detail: ball(x => {
          base(x, new RGB(0.07, 0.07, 0.08));
          const cc = pt(c * 1.3, c * 1.1);
          x.fillStyle = rgba(0.97, 0.96, 0.92); fillEllipse(x, cc.x - 7.5, cc.y - 7.5, 15, 15);
          textUp(x, '8', cc.x, cc.y + 0.3, 11, 700, '#000', 'center');
        }), light: light(1, 0, false), trail: rgba(0.7, 0.7, 0.7)
      };
      case 3: return {
        detail: ball(x => {
          base(x, new RGB(0.62, 0.64, 0.68));
          for (let i = 0; i < 70; i++) {
            x.strokeStyle = brand() ? rgba(1, 1, 1, 0.5) : rgba(0, 0, 0, 0.5); x.lineWidth = 0.4;
            const p = pt(rnd(0, d), rnd(0, d)), a = rnd(0, PI);
            line(x, p, pt(p.x + Math.cos(a) * rnd(2, 8), p.y + Math.sin(a) * rnd(2, 8)));
          }
        }), light: light(1, 0.88, false), trail: rgba(0.8, 0.85, 1)
      };
      case 4: return {
        detail: ball(x => {
          radial(x, [rgba(0.3, 0.6, 0.9), rgba(0.05, 0.15, 0.42)], [0, 1], pt(c, c), c);
          swirl(x, rgba(1, 1, 1, 0.65), 4.5, 1);
          swirl(x, rgba(1, 0.4, 0.15, 0.9), 3, 2);
          swirl(x, rgba(1, 0.85, 0.2, 0.85), 1.6, 3);
          for (let i = 0; i < 10; i++) {
            const r = rnd(0.4, 1.3);
            x.strokeStyle = rgba(1, 1, 1, 0.45); x.lineWidth = 0.3;
            strokeEllipse(x, rnd(6, d - 6), rnd(6, d - 6), r, r);
          }
        }), light: light(1, 0, true), trail: rgba(0.5, 0.75, 1)
      };
      case 5: return {
        detail: ball(x => {
          base(x, new RGB(0.25, 0.10, 0.45));
          x.lineCap = 'round';
          for (let i = 0; i < 45; i++) {
            x.strokeStyle = brand() ? rgba(0.55, 0.3, 0.85, rnd(0.2, 0.5)) : rgba(0.08, 0.02, 0.15, rnd(0.3, 0.5));
            x.lineWidth = rnd(0.8, 3.5);
            const p = pt(rnd(-5, d + 5), rnd(-5, d + 5));
            const to = pt(p.x + rnd(-25, 25), p.y + rnd(-25, 25));
            const c1 = pt(p.x + rnd(-15, 15), p.y + rnd(-15, 15)), c2 = pt(p.x + rnd(-15, 15), p.y + rnd(-15, 15));
            x.beginPath(); x.moveTo(p.x, p.y); x.bezierCurveTo(c1.x, c1.y, c2.x, c2.y, to.x, to.y); x.stroke();
          }
          for (const h of [pt(c + 3, c + 11), pt(c + 10, c + 6), pt(c + 5, c - 4)]) {
            radial(x, [rgba(0, 0, 0, 0.97), rgba(0.02, 0.0, 0.05, 0.9), rgba(0.3, 0.2, 0.4, 0.7)], [0, 0.75, 1], h, h.y < c ? 3.4 : 2.6);
          }
        }), light: light(0.9, 0, false), trail: rgba(0.7, 0.5, 1)
      };
      case 6: return {
        detail: ball(x => {
          const cols = [palette[0], palette[8], palette[5], palette[2], palette[8], palette[3]];
          cols.forEach((col, i) => {
            x.beginPath(); x.moveTo(c, c);
            x.arc(c, c, c + 1, i * PI / 3, (i + 1) * PI / 3, false);
            x.closePath(); x.fillStyle = col.cg; x.fill();
          });
          x.strokeStyle = rgba(0, 0, 0, 0.18); x.lineWidth = 0.5;
          for (let i = 0; i < 6; i++) { const a = i * PI / 3; line(x, pt(c, c), pt(c + Math.cos(a) * c, c + Math.sin(a) * c)); }
          x.fillStyle = rgba(0.96, 0.96, 0.94); fillEllipse(x, c - 4, c - 4, 8, 8);
          x.strokeStyle = rgba(0, 0, 0, 0.2); x.lineWidth = 1; strokeEllipse(x, c - 4, c - 4, 8, 8);
        }), light: light(0.8, 0, false), trail: rgba(1, 1, 1)
      };
      case 7: {
        const cracks = [];
        for (let i = 0; i < 7; i++) {
          const p = []; let q = pt(rnd(0, d), rnd(0, d)); p.push(q);
          let a = rnd(0, PI * 2);
          for (let j = 0; j < 7; j++) { a += rnd(-0.9, 0.9); q = pt(q.x + Math.cos(a) * rnd(2, 5), q.y + Math.sin(a) * rnd(2, 5)); p.push(q); }
          cracks.push(p);
        }
        const strokeCrack = (x, p) => { x.beginPath(); x.moveTo(p[0].x, p[0].y); for (let i = 1; i < p.length; i++) x.lineTo(p[i].x, p[i].y); x.stroke(); };
        const t = ball(x => {
          base(x, new RGB(0.16, 0.11, 0.09));
          for (let i = 0; i < 14; i++) radial(x, [rgba(0, 0, 0, 0.5), rgba(0, 0, 0, 0)], [0, 1], pt(rnd(0, d), rnd(0, d)), rnd(1.5, 5));
          grain(x, d, d, 900, 0.4, 0.12);
          for (const p of cracks) { x.strokeStyle = rgba(0.5, 0.1, 0, 1); x.lineWidth = 1.6; strokeCrack(x, p); }
        });
        const e = ball(x => {
          x.lineCap = 'round'; x.lineJoin = 'round';
          for (const [w, col] of [[4.0, rgba(1, 0.3, 0, 0.35)], [1.8, rgba(1, 0.55, 0.1, 0.95)], [0.7, rgba(1, 0.95, 0.6, 1)]]) {
            for (const p of cracks) { x.strokeStyle = col; x.lineWidth = w; strokeCrack(x, p); }
          }
        });
        return { detail: t, light: light(0.1, 0, false), emissive: e, glow: rgba(1, 0.35, 0.05), trail: rgba(1, 0.45, 0.1) };
      }
      default: {
        const c1 = palette[custom.c1], c2 = palette[custom.c2];
        const t = ball(x => {
          base(x, c1);
          switch (custom.pattern) {
            case 0: seams(x, c2.a(0.95), 1.4); break;
            case 1: x.fillStyle = c2.cg; for (const y of [0.15, 0.44, 0.73]) x.fillRect(0, d * y, d, d * 0.12); break;
            case 2:
              x.fillStyle = c2.cg;
              for (const [px, py, r] of [[0.3, 0.3, 4.5], [0.7, 0.28, 3.5], [0.5, 0.55, 5.0], [0.2, 0.7, 3.5], [0.78, 0.72, 4.5], [0.5, 0.9, 3.0], [0.92, 0.48, 2.5], [0.08, 0.45, 2.5], [0.45, 0.12, 2.5]]) {
                fillEllipse(x, d * px - r, d * py - r, r * 2, r * 2);
              }
              break;
            case 3: x.fillStyle = c2.cg; x.fillRect(0, 0, c, d); break;
            case 4: swirl(x, c2.cg, 3, 3); break;
            case 5: {
              x.fillStyle = c2.cg; const s = d / 4;
              for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) if ((i + j) % 2 === 0) x.fillRect(i * s, j * s, s, s);
              break;
            }
            default: break;
          }
          grain(x, d, d, 500, 0.12, custom.finish === 0 ? 0.15 : 0.05);
        });
        const gloss = [0.1, 0.55, 1.0, 1.0][custom.finish];
        return { detail: t, light: light(gloss, custom.finish === 3 ? 0.65 : 0, false), trail: c1.cg };
      }
    }
  }
  return { make };
})();

// ---------------- built-in levels & difficulty faces ----------------
function tint(r, g, b, a) { return { r, g, b, a }; }
const stages = [
  { name: 'First Roll', diff: 0, speed: 470, d: 0.15, tier: 1, length: 7500, extra: [], gapK: 1.05, tint: null },
  { name: 'Dusk Drift', diff: 0, speed: 510, d: 0.3, tier: 2, length: 9000, extra: [3], gapK: 0.95, tint: tint(1, 0.45, 0.25, 0.15) },
  { name: 'Steel Garden', diff: 1, speed: 570, d: 0.45, tier: 2, length: 10000, extra: [3, 4, 6], gapK: 0.9, tint: tint(0.3, 0.8, 0.55, 0.14) },
  { name: 'Saw Mill', diff: 1, speed: 610, d: 0.55, tier: 3, length: 11000, extra: [5, 5, 5, 11], gapK: 0.85, tint: tint(0.9, 0.65, 0.3, 0.16) },
  { name: 'Night Shift', diff: 2, speed: 670, d: 0.65, tier: 4, length: 12000, extra: [9, 10], gapK: 0.8, tint: tint(0.03, 0.06, 0.22, 0.55) },
  { name: 'Pressure Drop', diff: 2, speed: 710, d: 0.72, tier: 4, length: 13000, extra: [3, 8, 8, 9], gapK: 0.78, tint: tint(0.15, 0.45, 0.7, 0.28) },
  { name: 'Red Line', diff: 3, speed: 790, d: 0.82, tier: 4, length: 14500, extra: [8, 12, 13, 10], gapK: 0.74, tint: tint(0.7, 0.04, 0.04, 0.32) },
  { name: 'The Grinder', diff: 3, speed: 830, d: 0.88, tier: 4, length: 15500, extra: [5, 5, 9, 11, 11, 13], gapK: 0.72, tint: tint(0.3, 0.27, 0.27, 0.4) },
  { name: 'Eclipse', diff: 4, speed: 930, d: 0.95, tier: 4, length: 18000, extra: [8, 9, 10, 11, 12, 13], gapK: 0.68, tint: tint(0.02, 0, 0.05, 0.62) },
  { name: 'Abyss Engine', diff: 5, speed: 1060, d: 1, tier: 4, length: 22000, extra: [8, 8, 9, 9, 10, 10, 11, 11, 12, 13, 3, 3], gapK: 0.64, tint: tint(0.22, 0, 0.32, 0.5) },
];
const diffNames = ['Breeze', 'Steady', 'Tricky', 'Brutal', 'Savage', 'Nightmare'];
const diffColors = [new RGB(0.40, 0.88, 0.68), new RGB(0.35, 0.65, 1.0), new RGB(1.0, 0.80, 0.20),
  new RGB(1.0, 0.50, 0.15), new RGB(0.88, 0.14, 0.14), new RGB(0.16, 0.10, 0.22)];

const faceCache = {};
function faceTex(tier) {
  if (faceCache[tier]) return faceCache[tier];
  const t = makeTexture(128, 128, 2, x => {
    const c = pt(64, 64), R = 44;
    const col = diffColors[tier];
    const ink = rgba(0.10, 0.05, 0.06);
    x.lineCap = 'round'; x.lineJoin = 'round';
    const pathStroke = pts => { x.beginPath(); x.moveTo(pts[0].x, pts[0].y); for (let i = 1; i < pts.length; i++) x.lineTo(pts[i].x, pts[i].y); x.stroke(); };
    function glow(pts, color, w) {
      for (const [k, a] of [[4.0, 0.25], [2.0, 0.6], [0.8, 1.0]]) { x.strokeStyle = color.a(a); x.lineWidth = w * k; pathStroke(pts); }
    }
    function eyeWhites(ry = 8) {
      for (const sx of [-1, 1]) {
        const ex = c.x + sx * 16;
        x.fillStyle = rgba(0.98, 0.97, 0.95); fillEllipse(x, ex - 7, c.y + 8 - ry, 14, ry * 2);
        x.strokeStyle = ink; x.lineWidth = 1.5; strokeEllipse(x, ex - 7, c.y + 8 - ry, 14, ry * 2);
      }
    }
    function pupils(dx, dy, r = 4) {
      for (const sx of [-1, 1]) {
        const ex = c.x + sx * 16 + dx, ey = c.y + 8 + dy;
        x.fillStyle = ink; fillEllipse(x, ex - r, ey - r, r * 2, r * 2);
        x.fillStyle = rgba(1, 1, 1, 0.9); fillEllipse(x, ex - r * 0.2 - 1, ey + r * 0.2, 2, 2);
      }
    }
    if (tier === 5) radial(x, [rgba(0.75, 0.2, 1, 0.75), rgba(0.5, 0.1, 0.9, 0.25), rgba(0.4, 0, 0.8, 0)], [0, 0.6, 1], c, 64);
    if (tier === 4) radial(x, [rgba(1, 0.25, 0.1, 0.5), rgba(1, 0.2, 0.1, 0)], [0.55, 1], c, 62);
    x.fillStyle = rgba(0, 0, 0, 0.3); fillEllipse(x, c.x - R + 4, c.y - R - 5, R * 2, R * 2);

    x.save();
    clipEllipse(x, c.x - R, c.y - R, R * 2, R * 2);
    radial(x, [col.scaled(1.2).cg, col.cg, col.scaled(0.42).cg], [0, 0.45, 1], pt(c.x - R * 0.35, c.y + R * 0.4), R * 1.6, true);
    grain(x, 128, 128, 500, 0.12, 0.08);
    switch (tier) {
      case 0:
        x.strokeStyle = ink; x.lineWidth = 3;
        for (const sx of [-1, 1]) { x.beginPath(); x.arc(c.x + sx * 16, c.y + 4, 7, PI * 0.15, PI * 0.85, false); x.stroke(); }
        x.beginPath(); x.arc(c.x, c.y - 6, 13, PI * 1.2, PI * 1.8, false); x.stroke();
        x.fillStyle = rgba(1, 0.45, 0.55, 0.45);
        for (const sx of [-1, 1]) fillEllipse(x, c.x + sx * 28 - 6, c.y - 8, 12, 7);
        break;
      case 1:
        eyeWhites(); pupils(1, 1);
        x.beginPath(); x.moveTo(c.x - 14, c.y - 10);
        x.arc(c.x, c.y - 10, 14, PI, 0, false); x.closePath();
        x.fillStyle = rgba(0.25, 0.05, 0.08); x.fill();
        x.fillStyle = rgba(1, 0.5, 0.55); fillEllipse(x, c.x - 6, c.y - 24, 12, 7);
        break;
      case 2:
        eyeWhites(); pupils(3.5, -1);
        x.strokeStyle = ink; x.lineWidth = 3;
        x.beginPath(); x.moveTo(c.x - 24, c.y + 22); x.quadraticCurveTo(c.x - 17, c.y + 30, c.x - 8, c.y + 25); x.stroke();
        line(x, pt(c.x + 9, c.y + 19), pt(c.x + 24, c.y + 19));
        x.beginPath(); x.moveTo(c.x - 13, c.y - 15); x.quadraticCurveTo(c.x + 6, c.y - 21, c.x + 17, c.y - 7); x.stroke();
        break;
      case 3: {
        eyeWhites(); pupils(0, -2);
        for (const sx of [-1, 1]) {
          const ex = c.x + sx * 16;
          x.fillStyle = col.scaled(0.8).cg; x.fillRect(ex - 8, c.y + 9, 16, 9);
          x.strokeStyle = ink; x.lineWidth = 2.5; line(x, pt(ex - 8, c.y + 9), pt(ex + 8, c.y + 9));
        }
        const tx = c.x - 17, ty = c.y - 25, tw = 34, th = 13;
        rrPath(x, tx, ty, tw, th, 4); x.fillStyle = rgba(0.97, 0.96, 0.9); x.fill();
        x.strokeStyle = ink; x.lineWidth = 1.6; rrPath(x, tx, ty, tw, th, 4); x.stroke();
        x.beginPath(); x.moveTo(tx, ty + th / 2); x.lineTo(tx + tw, ty + th / 2);
        for (let i = 1; i < 5; i++) { const xx = tx + i * tw / 5; x.moveTo(xx, ty); x.lineTo(xx, ty + th); }
        x.stroke();
        break;
      }
      case 4: {
        eyeWhites(7); pupils(0, -1, 2.8);
        x.strokeStyle = ink; x.lineWidth = 4.5;
        line(x, pt(c.x - 27, c.y + 23), pt(c.x - 7, c.y + 15));
        line(x, pt(c.x + 27, c.y + 23), pt(c.x + 7, c.y + 15));
        x.beginPath(); x.moveTo(c.x - 18, c.y - 12);
        for (let i = 1; i <= 6; i++) x.lineTo(c.x - 18 + i * 6, c.y - (i % 2 === 0 ? 12 : 17));
        for (let i = 5; i >= 0; i--) x.lineTo(c.x - 18 + i * 6, c.y - (i % 2 === 0 ? 27 : 22));
        x.closePath(); x.fillStyle = rgba(0.2, 0.02, 0.02); x.fill();
        x.strokeStyle = rgba(0.25, 0.02, 0.02, 0.8); x.lineWidth = 1.4;
        for (const [sx, sy, ang] of [[c.x - 40, c.y + 10, 0.2], [c.x + 30, c.y + 34, -2.2], [c.x + 38, c.y - 20, 3.0]]) {
          let q = pt(sx, sy); const pts = [q]; let a = ang;
          for (let k = 0; k < 4; k++) { a += k % 2 === 0 ? 0.6 : -0.7; q = pt(q.x + Math.cos(a) * 6, q.y + Math.sin(a) * 6); pts.push(q); }
          pathStroke(pts);
        }
        break;
      }
      default: {
        const violet = new RGB(0.85, 0.45, 1);
        for (const [sx, sy, ang] of [[c.x - 44, c.y - 6, 0.3], [c.x + 10, c.y + 44, -1.4], [c.x + 44, c.y - 12, 2.9], [c.x - 12, c.y - 44, 1.2]]) {
          let q = pt(sx, sy); const pts = [q]; let a = ang;
          for (let k = 0; k < 5; k++) { a += k % 2 === 0 ? 0.5 : -0.6; q = pt(q.x + Math.cos(a) * 6, q.y + Math.sin(a) * 6); pts.push(q); }
          glow(pts, violet, 1.0);
        }
        for (const sx of [-1, 1]) {
          const ex = c.x + sx * 16;
          radial(x, [rgba(0.9, 0.4, 1, 0.9), rgba(0.6, 0.1, 1, 0)], [0, 1], pt(ex, c.y + 9), 14);
          glow([pt(ex - 9 * sx, c.y + 15), pt(ex + 8 * sx, c.y + 6)], new RGB(1, 0.85, 1), 1.6);
        }
        const grin = [pt(c.x - 22, c.y - 12)];
        for (let i = 1; i <= 8; i++) grin.push(pt(c.x - 22 + i * 5.5, c.y - 18 + (i % 2 === 0 ? 0 : -5) - Math.sin(i / 8 * PI) * 4));
        glow(grin, violet, 1.3);
      }
    }
    x.restore();
    x.strokeStyle = rgba(0, 0, 0, 0.55); x.lineWidth = 2.5; strokeEllipse(x, c.x - R, c.y - R, R * 2, R * 2);
    radial(x, [rgba(1, 1, 1, tier === 5 ? 0.35 : 0.75), rgba(1, 1, 1, 0)], [0, 1], pt(c.x - R * 0.42, c.y + R * 0.5), R * 0.32);
  });
  faceCache[tier] = t;
  return t;
}
