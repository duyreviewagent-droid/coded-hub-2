// Procedural textures for the mansion, drawn once on canvases: parquet, marble, wallpaper, panelling,
// rugs, plaster, stone, tiles, paintings and book spines. Everything is seeded so a room always looks the same.
import * as THREE from 'three';

let seed = 1;
export const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
export const reseed = s => { seed = Math.max(1, Math.floor(s) % 2147483647); };
const R = (a, b) => a + (b - a) * rnd();
const cache = new Map();

function canvas(w, h) { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; }
function tex(c, { srgb = true, repeat = [1, 1] } = {}) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(repeat[0], repeat[1]); t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
const hsl = (h, s, l, a = 1) => `hsla(${h},${s}%,${l}%,${a})`;
function memo(key, f) { if (!cache.has(key)) cache.set(key, f()); return cache.get(key); }

// fine wood grain inside a rectangle
function grain(g, x, y, w, h, hue, light, vertical) {
  g.fillStyle = hsl(hue, 45, light); g.fillRect(x, y, w, h);
  const n = Math.floor((vertical ? w : h) / 2);
  for (let i = 0; i < n; i++) {
    const o = R(0, vertical ? w : h), l = light + R(-7, 5);
    g.strokeStyle = hsl(hue + R(-4, 4), 45, l, R(0.15, 0.45)); g.lineWidth = R(0.5, 1.6);
    g.beginPath();
    if (vertical) { g.moveTo(x + o, y); g.bezierCurveTo(x + o + R(-3, 3), y + h * 0.3, x + o + R(-3, 3), y + h * 0.7, x + o + R(-2, 2), y + h); }
    else { g.moveTo(x, y + o); g.bezierCurveTo(x + w * 0.3, y + o + R(-3, 3), x + w * 0.7, y + o + R(-3, 3), x + w, y + o + R(-2, 2)); }
    g.stroke();
  }
  if (rnd() < 0.3) { // a knot
    const kx = x + R(0.2, 0.8) * w, ky = y + R(0.2, 0.8) * h;
    for (let r = 6; r > 0; r -= 1.5) { g.strokeStyle = hsl(hue, 50, light - 10, 0.4); g.beginPath(); g.ellipse(kx, ky, r * (vertical ? 1 : 2.5), r * (vertical ? 2.5 : 1), 0, 0, 7); g.stroke(); }
  }
}

// planks laid in rows, staggered: [color map, roughness map]
export function parquet(hue = 28, light = 30) {
  return memo('parq' + hue + light, () => {
    reseed(11 + hue);
    const S = 1024, [c, g] = canvas(S, S), [r, rg] = canvas(S, S);
    rg.fillStyle = '#7a7a7a'; rg.fillRect(0, 0, S, S);
    const rows = 8, ph = S / rows;
    for (let j = 0; j < rows; j++) {
      let x = -R(0, 300);
      while (x < S) {
        const w = R(260, 520), l = light + R(-6, 6), hh = hue + R(-4, 4);
        grain(g, x, j * ph, w, ph, hh, l, false);
        if (x + w > S) grain(g, x - S, j * ph, w, ph, hh, l, false);
        g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(x, j * ph, 2, ph); g.fillRect(x - S, j * ph, 2, ph);
        rg.fillStyle = `rgb(${R(90, 140)},0,0)`; rg.fillStyle = `hsl(0,0%,${R(32, 48)}%)`; rg.fillRect(x, j * ph, w, ph);
        x += w;
      }
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(0, j * ph, S, 2);
    }
    // a satin finish: scuffs and wear catch the light
    for (let i = 0; i < 300; i++) { rg.strokeStyle = `rgba(255,255,255,${R(0.02, 0.08)})`; rg.lineWidth = R(1, 6); rg.beginPath(); const x = R(0, S), y = R(0, S); rg.moveTo(x, y); rg.lineTo(x + R(-60, 60), y + R(-20, 20)); rg.stroke(); }
    return [tex(c), tex(r, { srgb: false })];
  });
}

// black and white marble squares (hall)
export function marbleChecker() {
  return memo('marble', () => {
    reseed(5);
    const S = 1024, [c, g] = canvas(S, S), n = 4, q = S / n;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const dark = (i + j) % 2 === 1;
      g.fillStyle = dark ? '#151414' : '#d9d5cc'; g.fillRect(i * q, j * q, q, q);
      for (let k = 0; k < 14; k++) { // veins
        g.strokeStyle = dark ? `rgba(160,150,140,${R(0.05, 0.22)})` : `rgba(80,75,70,${R(0.05, 0.25)})`; g.lineWidth = R(0.5, 2.5);
        g.beginPath(); let x = i * q + R(0, q), y = j * q + R(0, q); g.moveTo(x, y);
        for (let s = 0; s < 6; s++) { x += R(-40, 40); y += R(-40, 40); g.lineTo(Math.max(i * q, Math.min(i * q + q, x)), Math.max(j * q, Math.min(j * q + q, y))); }
        g.stroke();
      }
      g.fillStyle = 'rgba(0,0,0,0.6)'; g.fillRect(i * q, j * q, q, 2); g.fillRect(i * q, j * q, 2, q);
    }
    return tex(c);
  });
}

export function tiles(colA = '#e8e6e0', colB = null, n = 8) {
  return memo('tile' + colA + colB + n, () => {
    reseed(9);
    const S = 512, [c, g] = canvas(S, S), q = S / n;
    g.fillStyle = '#8c8880'; g.fillRect(0, 0, S, S);
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      g.fillStyle = colB && (i + j) % 2 ? colB : colA; g.fillRect(i * q + 2, j * q + 2, q - 4, q - 4);
      g.fillStyle = `rgba(0,0,0,${R(0, 0.06)})`; g.fillRect(i * q + 2, j * q + 2, q - 4, q - 4);
    }
    return tex(c);
  });
}

// damask wallpaper: a fine, low-contrast repeat (several small ornaments per tile), silk-stripe sheen, age
export function wallpaper(base, ink, motif = 0) {
  return memo('wp' + base + ink + motif, () => {
    reseed(31 + motif);
    const S = 512, [c, g] = canvas(S, S);
    g.fillStyle = base; g.fillRect(0, 0, S, S);
    if (motif === 1) {   // regency stripe: broad band, two pin lines, a faint satin weave
      for (let x = 0; x < S; x += 64) {
        g.globalAlpha = 0.16; g.fillStyle = ink; g.fillRect(x, 0, 30, S);
        g.globalAlpha = 0.45; g.fillRect(x + 36, 0, 2, S); g.fillRect(x + 42, 0, 1, S);
      }
      g.globalAlpha = 1;
    } else {
      g.strokeStyle = ink; g.fillStyle = ink; g.lineWidth = 1.6; g.globalAlpha = 0.32;
      const orn = (cx, cy, k) => {
        g.save(); g.translate(cx, cy); g.scale(k, k);
        for (const sx of [1, -1]) {
          g.save(); g.scale(sx, 1);
          g.beginPath(); g.moveTo(0, -46); g.bezierCurveTo(18, -40, 26, -24, 10, -12); g.bezierCurveTo(26, -6, 30, 12, 14, 18); g.bezierCurveTo(22, 30, 12, 42, 0, 48); g.stroke();
          g.beginPath(); g.moveTo(4, -30); g.quadraticCurveTo(16, -26, 10, -18); g.stroke();
          g.beginPath(); g.moveTo(4, 6); g.quadraticCurveTo(20, 4, 16, 16); g.stroke();
          for (let i = 0; i < 3; i++) { g.beginPath(); g.ellipse(16 + i * 3, -2 + i * 9, 2.4, 4.5, 0.5, 0, 7); g.fill(); }
          g.restore();
        }
        g.beginPath(); g.moveTo(0, -38); g.lineTo(0, 40); g.stroke();
        g.beginPath(); g.ellipse(0, 0, 4, 9, 0, 0, 7); g.fill();
        g.restore();
      };
      const step = S / 4;
      for (let j = -1; j <= 4; j++) for (let i = -1; i <= 4; i++) orn(i * step + (j % 2 ? step / 2 : 0), j * step, 0.7);
      g.globalAlpha = 1;
    }
    // printed-paper texture: fine fibre noise and a little uneven fading
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,240,210'},${R(0, 0.035)})`; g.fillRect(R(0, S), R(0, S), R(1, 2), R(1, 2)); }
    const f = g.createLinearGradient(0, 0, 0, S); f.addColorStop(0, 'rgba(255,240,210,0.03)'); f.addColorStop(1, 'rgba(0,0,0,0.05)'); g.fillStyle = f; g.fillRect(0, 0, S, S);
    return tex(c);
  });
}

// dark wood wall panelling (lower wall / wardrobes / doors)
export function panel(hue = 22, light = 18) {
  return memo('pan' + hue + light, () => {
    reseed(77 + hue);
    const S = 512, [c, g] = canvas(S, S);
    grain(g, 0, 0, S, S, hue, light, true);
    for (let i = 0; i < 2; i++) {
      const x = 30 + i * S / 2, w = S / 2 - 60;
      g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 6; g.strokeRect(x, 40, w, S - 80);
      g.strokeStyle = 'rgba(255,220,180,0.12)'; g.lineWidth = 2; g.strokeRect(x + 6, 46, w - 12, S - 92);
    }
    return tex(c);
  });
}
export function woodPlain(hue = 25, light = 24) {
  return memo('wood' + hue + light, () => { reseed(3 + hue + light); const S = 512, [c, g] = canvas(S, S); grain(g, 0, 0, S, S, hue, light, true); return tex(c); });
}

// a hand-knotted style rug: guard stripes, a running border, a dense field of small motifs round a central
// medallion, corner spandrels, worn pile and a fringe
export function rug(h = 0, s = 55, l = 26, style = 0) {
  return memo('rug' + h + s + l + style, () => {
    reseed(51 + h + style);
    const W = 1024, H = 704, [c, g] = canvas(W, H);
    const col = (dh, ds, dl, a = 1) => hsl((h + dh + 360) % 360, Math.max(5, s + ds), Math.max(4, Math.min(85, l + dl)), a);
    const field = col(0, 0, 0), ivory = 'hsl(40,35%,72%)', navy = col(190, -15, -10), gold = col(30, -10, 22);
    g.fillStyle = field; g.fillRect(0, 0, W, H);
    // borders: outer guard, main border, inner guard
    const band = (o, w, c2) => { g.fillStyle = c2; g.fillRect(o, o, W - 2 * o, w); g.fillRect(o, H - o - w, W - 2 * o, w); g.fillRect(o, o, w, H - 2 * o); g.fillRect(W - o - w, o, w, H - 2 * o); };
    band(14, 10, navy); band(24, 4, gold); band(28, 56, navy); band(84, 4, gold); band(88, 10, col(0, 0, -6));
    // running border motif: little rosettes and leaves along the main band
    const ros = (x, y, r, a, b) => { for (let k = 0; k < 8; k++) { const an = k / 8 * Math.PI * 2; g.fillStyle = k % 2 ? a : b; g.beginPath(); g.ellipse(x + Math.cos(an) * r * 0.55, y + Math.sin(an) * r * 0.55, r * 0.42, r * 0.22, an, 0, 7); g.fill(); } g.fillStyle = gold; g.beginPath(); g.arc(x, y, r * 0.25, 0, 7); g.fill(); };
    for (let x = 60; x < W - 40; x += 46) { ros(x, 56, 15, col(0, 5, 6), ivory); ros(x, H - 56, 15, col(0, 5, 6), ivory); }
    for (let y = 102; y < H - 80; y += 46) { ros(56, y, 15, col(0, 5, 6), ivory); ros(W - 56, y, 15, col(0, 5, 6), ivory); }
    // field: an all-over lattice of small flowers
    for (let y = 120; y < H - 110; y += 26) for (let x = 120 + ((y / 26) % 2) * 13; x < W - 110; x += 26) {
      g.fillStyle = rnd() < 0.5 ? col(0, 0, 9) : col(20, -10, 14);
      g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 5, y); g.lineTo(x, y + 6); g.lineTo(x - 5, y); g.fill();
      if (rnd() < 0.35) { g.fillStyle = ivory; g.fillRect(x - 1, y - 1, 2, 2); }
    }
    // central medallion: layered lobed diamond
    const cx = W / 2, cy = H / 2;
    const lobe = (rx, ry, fill, n) => { g.fillStyle = fill; g.beginPath(); for (let k = 0; k <= 64; k++) { const a = k / 64 * Math.PI * 2, wob = 1 + 0.08 * Math.cos(a * n); const rr = 1 / Math.pow(Math.pow(Math.abs(Math.cos(a)), 1.2) + Math.pow(Math.abs(Math.sin(a)), 1.2), 1 / 1.2); g.lineTo(cx + Math.cos(a) * rx * rr * wob, cy + Math.sin(a) * ry * rr * wob); } g.fill(); };
    lobe(250, 175, gold, 12); lobe(238, 165, navy, 12); lobe(190, 130, ivory, 8); lobe(176, 120, col(0, 5, 4), 8); lobe(110, 76, gold, 6); lobe(100, 68, navy, 6);
    ros(cx, cy, 40, col(0, 5, 10), ivory);
    for (const [dx, dy] of [[-150, 0], [150, 0], [0, -95], [0, 95]]) ros(cx + dx, cy + dy, 20, ivory, col(30, -5, 15));
    // corner spandrels
    for (const [sx, sy] of [[1, 1], [-1, 1], [1, -1], [-1, -1]]) {
      const ox = sx > 0 ? 98 : W - 98, oy = sy > 0 ? 98 : H - 98;
      g.fillStyle = navy; g.beginPath(); g.moveTo(ox, oy); g.lineTo(ox + sx * 170, oy); g.quadraticCurveTo(ox + sx * 120, oy + sy * 60, ox, oy + sy * 120); g.fill();
      ros(ox + sx * 45, oy + sy * 35, 14, ivory, gold);
    }
    // pile: knot grain, abrash (colour banding) and wear in the middle
    for (let y = 0; y < H; y += 3) { g.fillStyle = `rgba(0,0,0,${R(0, 0.06)})`; g.fillRect(0, y, W, 1); }
    for (let i = 0; i < 5; i++) { const y0 = R(0, H); g.fillStyle = `rgba(${rnd() < 0.5 ? '255,230,200' : '0,0,0'},${R(0.02, 0.05)})`; g.fillRect(0, y0, W, R(20, 80)); }
    for (let i = 0; i < 60000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,245,225'},${R(0, 0.09)})`; g.fillRect(R(0, W), R(0, H), 1.5, 1.5); }
    const wear = g.createRadialGradient(cx, cy, 40, cx, cy, 420); wear.addColorStop(0, 'rgba(255,235,200,0.10)'); wear.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = wear; g.fillRect(0, 0, W, H);
    // fringe on the short ends
    g.clearRect(0, 0, 10, H); g.clearRect(W - 10, 0, 10, H);
    for (let y = 0; y < H; y += 4) { g.strokeStyle = 'rgba(225,212,180,0.9)'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(0, y + R(-1, 1)); g.lineTo(14, y); g.moveTo(W, y + R(-1, 1)); g.lineTo(W - 14, y); g.stroke(); }
    return tex(c);
  });
}
export function marble(base = '#e6e1d6', vein = 'rgba(90,85,80,') {
  return memo('marb' + base, () => {
    reseed(19); const S = 512, [c, g] = canvas(S, S);
    g.fillStyle = base; g.fillRect(0, 0, S, S);
    for (let k = 0; k < 40; k++) { g.strokeStyle = vein + R(0.05, 0.3) + ')'; g.lineWidth = R(0.4, 2.2); g.beginPath(); let x = R(0, S), y = R(0, S); g.moveTo(x, y); for (let i = 0; i < 9; i++) { x += R(-50, 50); y += R(-30, 50); g.lineTo(x, y); } g.stroke(); }
    for (let i = 0; i < 4000; i++) { g.fillStyle = `rgba(0,0,0,${R(0, 0.04)})`; g.fillRect(R(0, S), R(0, S), 2, 2); }
    return tex(c);
  });
}
export function plaster(tint = '#e9e3d8') {
  return memo('pl' + tint, () => {
    reseed(13); const S = 256, [c, g] = canvas(S, S);
    g.fillStyle = tint; g.fillRect(0, 0, S, S);
    for (let i = 0; i < 6000; i++) { g.fillStyle = `rgba(0,0,0,${R(0, 0.035)})`; g.fillRect(R(0, S), R(0, S), R(1, 3), R(1, 3)); }
    return tex(c);
  });
}
export function stone() {
  return memo('stone', () => {
    reseed(17); const S = 512, [c, g] = canvas(S, S);
    g.fillStyle = '#4a4540'; g.fillRect(0, 0, S, S);
    for (let y = 0, row = 0; y < S; y += 64, row++) for (let x = (row % 2) * -60; x < S; x += 120) {
      const l = R(38, 58); g.fillStyle = `hsl(30,6%,${l}%)`; g.fillRect(x + 3, y + 3, 114, 58);
      for (let i = 0; i < 80; i++) { g.fillStyle = `rgba(0,0,0,${R(0, 0.15)})`; g.fillRect(x + R(3, 117), y + R(3, 61), 2, 2); }
    }
    return tex(c);
  });
}

// oil paintings: a landscape or a dim portrait, varnished
export function painting(kind, s) {
  return memo('paint' + kind + s, () => {
    reseed(100 + s * 7);
    const W = 384, H = 480, [c, g] = canvas(W, H);
    if (kind === 'portrait') {
      const bg = g.createRadialGradient(W / 2, H * 0.4, 20, W / 2, H / 2, H * 0.7); bg.addColorStop(0, hsl(R(20, 40), 30, 22)); bg.addColorStop(1, '#0b0806');
      g.fillStyle = bg; g.fillRect(0, 0, W, H);
      g.fillStyle = hsl(R(0, 40), 20, 10); g.beginPath(); g.ellipse(W / 2, H * 0.95, 150, 170, 0, 0, 7); g.fill();     // shoulders
      g.fillStyle = hsl(25, 35, R(45, 60)); g.beginPath(); g.ellipse(W / 2, H * 0.42, 62, 82, 0, 0, 7); g.fill();       // face
      g.fillStyle = hsl(R(20, 40), 30, R(8, 30)); g.beginPath(); g.ellipse(W / 2, H * 0.33, 70, 48, 0, Math.PI, 0); g.fill(); // hair
      g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(W / 2 - 30, H * 0.4, 18, 6); g.fillRect(W / 2 + 12, H * 0.4, 18, 6);
      g.fillStyle = 'rgba(80,20,20,0.5)'; g.fillRect(W / 2 - 16, H * 0.5, 32, 5);
    } else {
      const sky = g.createLinearGradient(0, 0, 0, H * 0.6); sky.addColorStop(0, hsl(R(190, 220), 25, R(30, 45))); sky.addColorStop(1, hsl(R(30, 45), 40, R(55, 70)));
      g.fillStyle = sky; g.fillRect(0, 0, W, H);
      for (let k = 0; k < 4; k++) {
        g.fillStyle = hsl(R(80, 130), R(15, 35), 30 - k * 5);
        g.beginPath(); g.moveTo(0, H); let y = H * (0.5 + k * 0.1);
        g.lineTo(0, y); for (let x = 0; x <= W; x += 24) { y += R(-14, 14); g.lineTo(x, y); }
        g.lineTo(W, H); g.fill();
      }
    }
    for (let i = 0; i < 9000; i++) { g.fillStyle = `rgba(${rnd() < 0.5 ? '0,0,0' : '255,240,200'},${R(0, 0.05)})`; g.fillRect(R(0, W), R(0, H), R(1, 4), R(1, 2)); }
    const v = g.createRadialGradient(W / 2, H / 2, H * 0.2, W / 2, H / 2, H * 0.75); v.addColorStop(0, 'rgba(255,200,120,0.06)'); v.addColorStop(1, 'rgba(20,10,0,0.55)');
    g.fillStyle = v; g.fillRect(0, 0, W, H);
    return tex(c);
  });
}

// a strip of book spines for shelves (u wraps along the shelf)
export function books(s = 0) {
  return memo('books' + s, () => {
    reseed(200 + s);
    const W = 1024, H = 128, [c, g] = canvas(W, H);
    g.fillStyle = '#120c08'; g.fillRect(0, 0, W, H);
    let x = 0;
    while (x < W) {
      const w = R(10, 26), h = R(0.72, 1) * H, hue = [0, 10, 25, 120, 210, 35, 350][Math.floor(R(0, 7))];
      g.fillStyle = hsl(hue, R(20, 55), R(12, 32)); g.fillRect(x, H - h, w - 1, h);
      g.fillStyle = 'rgba(212,175,90,0.6)'; g.fillRect(x + 2, H - h + 10, w - 5, 2); g.fillRect(x + 2, H - h + 16, w - 5, 1);
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(x + w - 3, H - h, 2, h);
      if (rnd() < 0.08) x += R(10, 30);
      x += w;
    }
    return tex(c);
  });
}

// soft radial glow sprite for lamp shades / candle flames
export function glow() {
  return memo('glow', () => {
    const [c, g] = canvas(128, 128), gr = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    gr.addColorStop(0, 'rgba(255,240,210,1)'); gr.addColorStop(0.3, 'rgba(255,200,120,0.5)'); gr.addColorStop(1, 'rgba(255,160,60,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return tex(c);
  });
}
// rain running down a night window
export function windowRain() {
  return memo('rain', () => {
    reseed(61); const W = 256, H = 512, [c, g] = canvas(W, H);
    const bg = g.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, '#0a1220'); bg.addColorStop(1, '#05080e');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    for (let i = 0; i < 260; i++) { const x = R(0, W), y = R(0, H), l = R(4, 40); g.strokeStyle = `rgba(160,190,230,${R(0.05, 0.25)})`; g.lineWidth = R(0.6, 1.8); g.beginPath(); g.moveTo(x, y); g.lineTo(x + R(-2, 2), y + l); g.stroke(); }
    for (let i = 0; i < 120; i++) { g.fillStyle = `rgba(190,215,255,${R(0.1, 0.35)})`; g.beginPath(); g.arc(R(0, W), R(0, H), R(1, 3), 0, 7); g.fill(); }
    return tex(c);
  });
}
// paper with handwriting-ish lines for letters, notes, books
export function paper() {
  return memo('paper', () => {
    reseed(71); const W = 256, H = 340, [c, g] = canvas(W, H);
    g.fillStyle = '#e8dfc8'; g.fillRect(0, 0, W, H);
    g.strokeStyle = 'rgba(30,30,60,0.55)'; g.lineWidth = 1.2;
    for (let y = 40; y < H - 30; y += 16) { g.beginPath(); let x = 24; g.moveTo(x, y); while (x < W - 30) { x += R(4, 9); g.lineTo(x, y + R(-2, 2)); } g.stroke(); }
    return tex(c);
  });
}
