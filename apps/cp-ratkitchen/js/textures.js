// Every surface is painted procedurally from noise (port of Textures.swift), at iPad-friendly sizes.
import * as THREE from '../three/three.module.js';
import { Noise, smoothstep, mixf, mix3, clampf } from './util.js';

export const lin = (r, g, b) => [Math.pow(r, 2.2), Math.pow(g, 2.2), Math.pow(b, 2.2)];
export const col = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const cache = new Map();
let maxAniso = 4;
export function setAnisotropy(a) { maxAniso = a; }

function dataTex(data, size, srgb) {
  const t = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  t.flipY = false;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

// Painted sets are baked ahead of time to tex/<key>.{d,r,n}.webp (tools/bake.mjs runs this very code with ?bake),
// so the iPad loads the Mac's full-size textures instead of spending seconds painting them at start-up.
const BAKE = typeof location !== 'undefined' && new URLSearchParams(location.search).has('bake');
let baked = null;
export function setBaked(manifest) { baked = manifest; }
export const bakeOut = [];
const loader = new THREE.TextureLoader();
let pending = 0, waiters = [];
const settle = () => { if (--pending === 0) { const w = waiters; waiters = []; w.forEach(f => f()); } };
export const texturesReady = () => new Promise(r => { if (pending === 0) r(); else waiters.push(r); });
function fileTex(url, srgb) {
  pending++;
  const t = loader.load(url, settle, undefined, e => { console.error('texture failed: ' + url); settle(); });
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAniso;
  t.flipY = false;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// f(u, v) -> [r, g, b, rough, height] with linear albedo.
export function make(key, size, bump, f) {
  if (cache.has(key)) return cache.get(key);
  if (!BAKE && baked && baked[key] === size) {
    const u = `tex/${key}`;
    const set = { map: fileTex(u + '.d.webp', true), rough: fileTex(u + '.r.webp', false), normal: fileTex(u + '.n.webp', false) };
    cache.set(key, set);
    return set;
  }
  const n = size * size;
  const dif = new Uint8Array(n * 4), rgh = new Uint8Array(n * 4), nrm = new Uint8Array(n * 4);
  const h = new Float32Array(n);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const r = f((x + 0.5) / size, (y + 0.5) / size);
      const i = y * size + x, j = i * 4;
      dif[j] = Math.pow(Math.max(r[0], 0), 1 / 2.2) * 255;
      dif[j + 1] = Math.pow(Math.max(r[1], 0), 1 / 2.2) * 255;
      dif[j + 2] = Math.pow(Math.max(r[2], 0), 1 / 2.2) * 255;
      dif[j + 3] = 255;
      const rv = clampf(r[3], 0, 1) * 255;
      rgh[j] = rgh[j + 1] = rgh[j + 2] = rv; rgh[j + 3] = 255;
      h[i] = r[4];
    }
  }
  const b = bump;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const xl = (x + size - 1) % size, xr = (x + 1) % size, yu = (y + size - 1) % size, yd = (y + 1) % size;
      const dx = (h[y * size + xr] - h[y * size + xl]) * b;
      const dy = (h[yd * size + x] - h[yu * size + x]) * b;
      const l = Math.hypot(dx, dy, 1);
      const j = (y * size + x) * 4;
      nrm[j] = (-dx / l * 0.5 + 0.5) * 255; nrm[j + 1] = (dy / l * 0.5 + 0.5) * 255; nrm[j + 2] = (1 / l * 0.5 + 0.5) * 255; nrm[j + 3] = 255;
    }
  }
  const set = { map: dataTex(dif, size, true), rough: dataTex(rgh, size, false), normal: dataTex(nrm, size, false) };
  if (BAKE) bakeOut.push({ key, size, dif, rgh, nrm });
  cache.set(key, set);
  return set;
}

// ---- Surfaces ----
export const Tex = {
  // Two by two 30 cm glazed ceramic tiles in a checker, with grout and grime.
  floorTiles() {
    const cream = lin(0.84, 0.81, 0.74), slate = lin(0.25, 0.27, 0.28), grout = lin(0.42, 0.40, 0.36);
    return make('tiles', 1024, 4, (u, v) => {
      const tu = u * 2, tv = v * 2, ix = Math.floor(tu), iy = Math.floor(tv);
      const fu = tu - ix, fv = tv - iy;
      const edge = Math.min(Math.min(fu, 1 - fu), Math.min(fv, 1 - fv));
      const g = 0.011;
      const tileMask = smoothstep(g * 0.7, g * 1.4, edge), bevel = smoothstep(g, g * 2.2, edge);
      const c = (ix + iy) % 2 === 1 ? slate : cream;
      const cv = Noise.cell(ix, iy);
      let k = 0.94 + 0.1 * cv;
      const cloud = Noise.tfbm(u, v, 6, 5, 3);
      k *= 1 + cloud * 0.08;
      const speck = Noise.tfbm(u, v, 64, 2, 9);
      if (speck > 0.42) k *= 0.85;
      const grime = smoothstep(0.06, 0.0, edge) * (0.5 + 0.5 * Noise.tfbm(u, v, 16, 3, 5));
      k *= 1 - grime * 0.25;
      const gk = 0.8 + 0.3 * Noise.tfbm(u, v, 40, 3, 11);
      const out = mix3([grout[0] * gk, grout[1] * gk, grout[2] * gk], [c[0] * k, c[1] * k, c[2] * k], tileMask);
      const scuff = Math.max(0, Noise.tfbm(u, v, 12, 4, 21));
      return [out[0], out[1], out[2], mixf(0.85, 0.16 + scuff * 0.35 + cv * 0.06, tileMask), bevel * 0.9 + tileMask * 0.1 + cloud * 0.01];
    });
  },
  // Wood grain: long, nearly straight fibres along u with gentle growth-ring figure.
  wood(key, base, dark, seed, rings = 18, gloss = 0.45) {
    return make('wood' + key, 1024, 1.2, (u, v) => {
      const warp = Noise.tfbm(u, v, 2, 3, seed) * 0.012;
      const rv = (v + warp + Noise.tfbm(u * 0.5, v, 3, 2, seed + 3) * 0.02) * rings;
      const band = Math.sin(rv * 2 * Math.PI) * 0.5 + 0.5;
      const late = smoothstep(0.55, 0.95, band);
      const fibre = Noise.tperlin(u * 3, v * 180, 3, seed + 5) * 0.5 + 0.5;
      const pore = Math.max(0, Noise.tperlin(u * 24, v * 420, 24, seed + 9));
      const plank = Noise.tfbm(u, v, 2, 2, seed + 13);
      const c = mix3(base, dark, late * 0.28 + fibre * 0.14 + pore * 0.22);
      const k = 0.95 + plank * 0.08;
      return [c[0] * k, c[1] * k, c[2] * k, gloss + late * 0.06 + pore * 0.15, -late * 0.05 - pore * 0.5 + fibre * 0.08];
    });
  },
  // Oak floorboards: 6 boards across, staggered butt joints, grain along u.
  planks() {
    return make('planks', 1024, 1.4, (u, v) => {
      const rows = 6, row = Math.floor(v * rows), fv = v * rows - row;
      const off = Noise.cell(row, 0, 211);
      const fu = (u + off) % 1;
      const seam = smoothstep(0.0, 0.05, Math.min(Math.min(fv, 1 - fv) * 6, Math.min(fu, 1 - fu) * 24));
      const tone = 0.85 + Noise.cell(row, Math.floor(u + off), 213) * 0.3;
      const warp = Noise.tfbm(u, v, 4, 3, 215);
      const grain = smoothstep(0.6, 1, Math.sin((fv + warp * 0.12) * 14 + row * 1.7) * 0.5 + 0.5);
      const pore = Math.max(0, Noise.tperlin(u * 12, v * 260, 12, 217));
      let c = mix3(lin(0.58, 0.42, 0.27), lin(0.42, 0.28, 0.17), grain * 0.35 + pore * 0.3);
      c = c.map(x => x * tone);
      c = mix3(lin(0.12, 0.08, 0.05), c, seam);
      const wear = Math.max(0, Noise.tfbm(u, v, 3, 4, 219));
      return [c[0], c[1], c[2], 0.35 + grain * 0.1 + wear * 0.25 + (1 - seam) * 0.4, seam - pore * 0.2];
    });
  },
  // Sealed concrete for the laundry room.
  concrete() {
    return make('concrete', 1024, 1.5, (u, v) => {
      const n = Noise.tfbm(u, v, 4, 6, 231);
      const pits = Noise.tfbm(u, v, 96, 2, 233);
      const stain = Math.max(0, Noise.tfbm(u, v, 2, 3, 235) - 0.15);
      const crack = 1 - smoothstep(0, 0.006, Math.abs(v - 0.5 - Noise.tfbm(u, 0.3, 6, 3, 237) * 0.08));
      const k = (0.9 + n * 0.12) * (1 - stain * 0.3) * (pits > 0.45 ? 0.85 : 1) * (1 - crack * 0.5);
      const c = lin(0.52, 0.51, 0.49);
      return [c[0] * k, c[1] * k, c[2] * k, 0.6 + n * 0.1 - stain * 0.2, n * 0.3 - (pits > 0.45 ? 0.4 : 0) - crack];
    });
  },
  // Woven cloth. `pattern` returns the dye colour at (u, v).
  cloth(key, bump, pattern) {
    return make('cloth' + key, 512, bump, (u, v) => {
      const weave = Math.sin(u * 128 * 2 * Math.PI) * Math.sin(v * 128 * 2 * Math.PI) * 0.5 + 0.5;
      const fuzz = Noise.tfbm(u, v, 32, 3, 131);
      const c = pattern(u, v), k = 0.93 + weave * 0.07 + fuzz * 0.06;
      return [c[0] * k, c[1] * k, c[2] * k, 0.92, weave * 0.35 + fuzz * 0.5];
    });
  },
  upholstery(key, c0) {
    return Tex.cloth('uph' + key, 4, (u, v) => { const s = Noise.tperlin(u * 48, v * 6, 48, 241); const k = 0.92 + s * 0.1; return [c0[0] * k, c0[1] * k, c0[2] * k]; });
  },
  // Painted cabinet doors: satin paint over faint grain.
  paintedWood(key, c0) {
    return make('paint' + key, 512, 1.2, (u, v) => {
      const grain = Noise.tperlin(u * 4, v * 64, 4, 41);
      const blotch = Noise.tfbm(u, v, 4, 4, 43);
      const k = 0.97 + blotch * 0.05 + grain * 0.02;
      return [c0[0] * k, c0[1] * k, c0[2] * k, 0.42 + blotch * 0.08, grain * 0.4];
    });
  },
  // White quartz countertop with soft grey veins.
  quartz() {
    return make('quartz', 1024, 1.5, (u, v) => {
      const w = Noise.tfbm(u, v, 3, 5, 71);
      const vein = 1 - smoothstep(0.0, 0.025, Math.abs(Math.sin((u * 2 + v + w * 1.4) * Math.PI * 2) * 0.5));
      const vein2 = 1 - smoothstep(0.0, 0.012, Math.abs(Math.sin((u - v * 3 + w * 2.1) * Math.PI * 3) * 0.5));
      const speck = Noise.tfbm(u, v, 128, 1, 75);
      let c = lin(0.9, 0.89, 0.86).map(x => x * (0.97 + w * 0.04));
      c = mix3(c, lin(0.55, 0.55, 0.56), vein * 0.5 + vein2 * 0.3);
      if (speck > 0.5) c = c.map(x => x * 0.9);
      return [c[0], c[1], c[2], 0.12 + Math.max(0, Noise.tfbm(u, v, 10, 3, 77)) * 0.2, speck * 0.05];
    });
  },
  // Eggshell wall paint with orange-peel roller texture.
  plaster(key, c0) {
    return make('plaster' + key, 512, 0.5, (u, v) => {
      const peel = Noise.tfbm(u, v, 48, 3, 81), stain = Noise.tfbm(u, v, 2, 4, 83);
      const k = 0.95 + stain * 0.06 + peel * 0.02;
      return [c0[0] * k, c0[1] * k, c0[2] * k, 0.8 + peel * 0.08, peel];
    });
  },
  // White subway tile backsplash, 4 rows x 2 bricks, running bond.
  subway() {
    return make('subway', 1024, 10, (u, v) => {
      const rows = 8, cols = 4, ry = v * rows, row = Math.floor(ry);
      const rx = u * cols + (row % 2 === 0 ? 0 : 0.5), cl = Math.floor(rx);
      const fu = rx - cl, fv = ry - row;
      const edge = Math.min(Math.min(fu, 1 - fu) * 2.0 / 2, Math.min(fv, 1 - fv));
      const g = 0.03;
      const mask = smoothstep(g * 0.6, g * 1.2, edge), bevel = smoothstep(g, g * 4.0, edge);
      const cv = Noise.cell(cl, row, 5);
      const wave = Noise.tfbm(u, v, 8, 3, 91);
      const c = mix3(lin(0.62, 0.61, 0.58), lin(0.92, 0.92, 0.9).map(x => x * (0.96 + cv * 0.05)), mask);
      return [c[0], c[1], c[2], mixf(0.8, 0.06 + cv * 0.05, mask), bevel + wave * 0.04];
    });
  },
  // Brushed stainless steel: streaks along u.
  steel() {
    return make('steel', 1024, 0.25, (u, v) => {
      const streak = Noise.tperlin(u * 2, v * 70, 2, 101) * 0.6 + Noise.tperlin(u * 4, v * 300, 4, 102) * 0.4;
      const smudge = Math.max(0, Noise.tfbm(u, v, 4, 4, 103));
      const c = lin(0.73, 0.74, 0.76), k = 0.98 + streak * 0.025;
      return [c[0] * k, c[1] * k, c[2] * k, 0.24 + streak * 0.05 + smudge * 0.25, streak];
    });
  },
  // Brown rat coat mapped around the loft: u wraps the body (top at 0.25, belly at 0.75), v runs rump -> nose.
  ratCoat() {
    return make('ratcoat', 1024, 4, (u, v) => {
      const hair = Noise.tperlin(u * 220, v * 26, 220, 111);
      const hair2 = Noise.tperlin(u * 480, v * 40, 480, 113);
      const clump = Noise.tfbm(u, v, 8, 3, 115);
      const du = Math.min(Math.abs(u - 0.75), 1 - Math.abs(u - 0.75));
      const belly = 1 - smoothstep(0.1, 0.2, du), dorsal = smoothstep(0.32, 0.5, du);
      const tip = smoothstep(0.15, 0.6, hair2);
      let c = mix3(lin(0.2, 0.16, 0.13), lin(0.46, 0.38, 0.29), tip * 0.75 + clump * 0.15);
      c = mix3(c, lin(0.13, 0.11, 0.1), dorsal * 0.55);
      c = mix3(c, lin(0.62, 0.58, 0.52).map(x => x * (0.9 + hair * 0.1)), belly);
      c = mix3(c, [c[0] * 0.92, c[1] * 0.95, c[2]], smoothstep(0.75, 0.95, v));
      c = c.map(x => x * (0.86 + hair * 0.22));
      if (hair2 < -0.5 && belly < 0.5) c = lin(0.09, 0.08, 0.07);
      return [c[0], c[1], c[2], 0.6 + hair * 0.1, hair * 0.6 + hair2 * 0.4];
    });
  },
  // Overlapping scale rings, fine sparse hairs, darker on top (RatModel.swift).
  ratTail() {
    return make('rattail', 256, 3, (u, v) => {
      const ring = Math.pow(Math.sin(v * 160 * Math.PI) * 0.5 + 0.5, 3);
      const scale = Noise.tfbm(u, v, 32, 2, 7);
      const top = smoothstep(0.35, 0.0, Math.min(Math.abs(u - 0.25), 1 - Math.abs(u - 0.25)));
      const c = mix3(lin(0.62, 0.5, 0.46), lin(0.42, 0.34, 0.32), top * 0.6), k = 0.95 + scale * 0.07 - ring * 0.025;
      return [c[0] * k, c[1] * k, c[2] * k, 0.5 + ring * 0.05, ring * 0.18 + scale * 0.25];
    });
  },
  // Grey mackerel tabby mapped around a loft: u wraps (spine at 0.25, belly at 0.75), v runs tail-root -> nose.
  catCoat() {
    return make('catcoat', 1024, 3, (u, v) => {
      const hair = Noise.tperlin(u * 200, v * 30, 200, 121);
      const w = Noise.tfbm(u, v, 4, 4, 123);
      const du = Math.min(Math.abs(u - 0.75), 1 - Math.abs(u - 0.75));
      const face = smoothstep(0.74, 0.8, v);
      const stripe = Math.sin((v * 16 + w * 1.2 + (0.5 - du) * 1.5) * Math.PI * 2);
      const band = smoothstep(0.35, 0.8, stripe) * smoothstep(0.08, 0.2, du) * (1 - face * 0.6);
      const dorsal = smoothstep(0.42, 0.5, du) * mixf(0.7, 0.25, face);
      const bellyLight = 1 - smoothstep(0.05, mixf(0.16, 0.3, face), du);
      let c = mix3(lin(0.5, 0.46, 0.4), lin(0.2, 0.18, 0.16), Math.max(band * 0.55, dorsal));
      c = mix3(c, lin(0.66, 0.63, 0.57), bellyLight * 0.7);
      const muzzle = smoothstep(0.9, 0.96, v) * (1 - smoothstep(0.3, 0.45, du));
      c = mix3(c, lin(0.82, 0.8, 0.74), muzzle * 0.8);
      c = c.map(x => x * (0.86 + hair * 0.22));
      return [c[0], c[1], c[2], 0.72, hair * 0.7 + band * 0.1];
    });
  },
  catLeg() {
    return make('catleg', 512, 3, (u, v) => {
      const hair = Noise.tperlin(u * 120, v * 40, 120, 127);
      const bar = smoothstep(0.4, 0.85, Math.sin(v * 7 * Math.PI * 2 + Noise.tfbm(u, v, 3, 2, 129)) * 0.5 + 0.5);
      const inner = 1 - smoothstep(0.1, 0.3, Math.min(Math.abs(u - 0.75), 1 - Math.abs(u - 0.75)));
      let c = mix3(lin(0.5, 0.46, 0.4), lin(0.24, 0.21, 0.19), bar * 0.28 * (1 - inner));
      c = mix3(c, lin(0.64, 0.61, 0.55), inner * 0.6).map(x => x * (0.86 + hair * 0.22));
      return [c[0], c[1], c[2], 0.75, hair * 0.7];
    });
  },
  catTail() {
    return make('cattail', 512, 3, (u, v) => {
      const hair = Noise.tperlin(u * 120, v * 30, 120, 125);
      const ringBand = smoothstep(0.2, 0.7, Math.sin(v * 9 * Math.PI * 2) * 0.5 + 0.5);
      const tip = smoothstep(0.85, 0.92, v);
      const c = mix3(lin(0.5, 0.46, 0.4), lin(0.2, 0.18, 0.16), Math.max(ringBand * 0.55, tip)).map(x => x * (0.86 + hair * 0.22));
      return [c[0], c[1], c[2], 0.75, hair * 0.7];
    });
  },
  towelPlaid() {
    return Tex.cloth('towel', 3, (u, v) => {
      const a = (u * 6) % 1 < 0.3, b = (v * 6) % 1 < 0.3, r = lin(0.62, 0.1, 0.1), w = lin(0.9, 0.88, 0.84);
      if (a && b) return r.map(x => x * 0.75);
      if (a || b) return mix3(w, r, 0.55);
      return w;
    });
  },
  linen() { return Tex.cloth('linen', 4, (u, v) => { const k = 0.95 + Noise.tperlin(u * 64, v * 4, 64, 141) * 0.06; return lin(0.78, 0.72, 0.62).map(x => x * k); }); },
  pajamas() {
    return Tex.cloth('pj', 3, (u, v) => {
      const a = (u * 8) % 1 < 0.18, b = (v * 8) % 1 < 0.18, base = lin(0.2, 0.26, 0.42);
      if (a && b) return lin(0.75, 0.75, 0.8);
      if (a || b) return base.map(x => x * 1.7);
      return base;
    });
  },
  runnerRug() {
    return Tex.cloth('rug', 5, (u, v) => {
      const border = Math.min(Math.min(u, 1 - u) * 3, Math.min(v, 1 - v));
      const red = lin(0.45, 0.12, 0.1), navy = lin(0.12, 0.14, 0.26), cream = lin(0.8, 0.72, 0.58);
      if (border < 0.04) return navy;
      if (border < 0.06) return cream;
      if (border < 0.1) return red.map(x => x * 0.8);
      const cu = (u * 3) % 1 - 0.5, cv = (v * 9) % 1 - 0.5, d = Math.abs(cu) + Math.abs(cv);
      if (d < 0.14) return cream;
      if (d < 0.2) return navy;
      if (Math.abs(d - 0.34) < 0.03) return cream.map(x => x * 0.9);
      return red;
    });
  },
  plush(key, c0) {
    return make('plush' + key, 512, 5, (u, v) => {
      const f = Noise.tfbm(u, v, 64, 3, 151), clump = Noise.tfbm(u, v, 8, 3, 153), k = 0.8 + f * 0.25 + clump * 0.1;
      return [c0[0] * k, c0[1] * k, c0[2] * k, 0.95, f];
    });
  },
  // Crinkled black bin-bag plastic.
  binBag() {
    return make('binbag', 512, 14, (u, v) => {
      const a = Noise.tfbm(u, v, 5, 5, 161), crease = 1 - Math.abs(Noise.tfbm(u, v, 9, 3, 163));
      const c = lin(0.06, 0.06, 0.065);
      return [c[0], c[1], c[2], 0.22 + (1 - crease) * 0.2, a * 0.5 + Math.pow(crease, 6) * 0.5];
    });
  },
  cardboard() {
    return make('card', 512, 1.5, (u, v) => {
      const fib = Noise.tperlin(u * 128, v * 16, 128, 171), blot = Noise.tfbm(u, v, 5, 4, 173);
      const grease = Math.max(0, Noise.tfbm(u, v, 3, 3, 175) - 0.2);
      const c = lin(0.66, 0.5, 0.33), k = (0.93 + blot * 0.1 + fib * 0.03) * (1 - grease * 0.5);
      return [c[0] * k, c[1] * k, c[2] * k, 0.9 - grease * 0.4, fib * 0.3];
    });
  },
  // Generic food surface: base colour with bumpy crumb.
  food(key, c0, c1, freq, seed, rough = 0.6) {
    return make('food' + key, 256, 4, (u, v) => {
      const n = Noise.tfbm(u, v, freq, 4, seed), t = smoothstep(-0.3, 0.4, n), c = mix3(c0, c1, t);
      return [c[0], c[1], c[2], rough + n * 0.15, n];
    });
  },
  cheese() {
    return make('cheese', 256, 6, (u, v) => {
      let hole = 0;
      for (let k = 0; k < 9; k++) {
        const cx = Noise.cell(k, 1, 181), cy = Noise.cell(k, 2, 181), r = 0.03 + Noise.cell(k, 3, 181) * 0.06;
        let dx = Math.abs(u - cx), dy = Math.abs(v - cy); dx = Math.min(dx, 1 - dx); dy = Math.min(dy, 1 - dy);
        hole = Math.max(hole, smoothstep(r, r * 0.6, Math.hypot(dx, dy)));
      }
      const n = Noise.tfbm(u, v, 8, 3, 183), c = lin(0.95, 0.76, 0.3), k = (0.95 + n * 0.06) * (1 - hole * 0.35);
      return [c[0] * k, c[1] * k, c[2] * k, 0.45, -hole + n * 0.05];
    });
  },
  leaf() {
    return make('leaf', 256, 2, (u, v) => {
      const vein = 1 - smoothstep(0, 0.02, Math.abs(u - 0.5));
      const side = 1 - smoothstep(0, 0.012, Math.abs(((Math.abs(u - 0.5) * 2 + v * 0.8) % 0.12) - 0.06));
      const k = 0.9 + Noise.tfbm(u, v, 6, 3, 5) * 0.15;
      const c = mix3(lin(0.16, 0.34, 0.14), lin(0.35, 0.5, 0.25), vein * 0.6 + side * 0.15).map(x => x * k);
      return [c[0], c[1], c[2], 0.45, vein * 0.5 + side * 0.2];
    });
  },
};

// Fur shell alpha masks: hair cells 2 px across, 5 px along.
export const furMasks = [];
export function buildFurMasks(levels) {
  const size = 512;
  for (let i = 0; i < levels; i++) {
    const thr = 0.18 + i * (0.51 / Math.max(1, levels - 1));
    const d = new Uint8Array(size * size * 4);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const h = Noise.cell(x >> 1, (y / 5) | 0, 311);
      let a = 0;
      if (h > thr) { const fx = ((x % 2) + 0.5) / 2 - 0.5, fy = ((y % 5) + 0.5) / 5 - 0.5; a = Math.max(0, 1 - (fx * fx + fy * fy) * 3.2); }
      const j = (y * size + x) * 4; d[j] = d[j + 1] = d[j + 2] = d[j + 3] = a * 255;
    }
    const t = dataTex(d, size, false);
    t.magFilter = THREE.NearestFilter;
    furMasks.push(t);
  }
}

// Equirect reflection map: a dim kitchen with a cold window glow and a warm night light.
export function environmentTexture() {
  const W = 512, H = 256, d = new Uint8Array(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = x / W, v = y / H;
    let c = [0.012, 0.013, 0.018].map(k => k * (v > 0.5 ? 0.6 : 1));
    const wx = Math.min(Math.abs(u - 0.75), 1 - Math.abs(u - 0.75));
    if (wx < 0.06 && v > 0.22 && v < 0.42) c = [0.12, 0.16, 0.26];
    const nl = Math.min(Math.abs(u - 0.25), 1 - Math.abs(u - 0.25));
    const dd = Math.hypot(nl * 2, v - 0.62), g = Math.max(0, 1 - dd * 14);
    c = [c[0] + 0.35 * g, c[1] + 0.2 * g, c[2] + 0.08 * g];
    const j = (y * W + x) * 4;
    d[j] = Math.min(255, c[0] * 255); d[j + 1] = Math.min(255, c[1] * 255); d[j + 2] = Math.min(255, c[2] * 255); d[j + 3] = 255;
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat);
  t.colorSpace = THREE.SRGBColorSpace; t.mapping = THREE.EquirectangularReflectionMapping; t.needsUpdate = true;
  return t;
}

// Pixel image -> CanvasTexture helper (for one-off painted planes).
export function pixelTexture(w, h, f, srgb = true) {
  const d = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const c = f(x, y), j = (y * w + x) * 4;
    d[j] = clampf(c[0], 0, 1) * 255; d[j + 1] = clampf(c[1], 0, 1) * 255; d[j + 2] = clampf(c[2], 0, 1) * 255; d[j + 3] = clampf(c[3] ?? 1, 0, 1) * 255;
  }
  const t = new THREE.DataTexture(d, w, h, THREE.RGBAFormat);
  t.flipY = false;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}
export function canvasTexture(w, h, draw) {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  draw(c.getContext('2d'));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ---- Materials ----
export const Mat = {
  pbr(t, metal = 0, normalScale = 1, opts = {}) {
    return new THREE.MeshStandardMaterial({ map: t.map, roughnessMap: t.rough, normalMap: t.normal, normalScale: new THREE.Vector2(normalScale, normalScale), roughness: 1, metalness: metal, ...opts });
  },
  plain(c, rough = 0.6, metal = 0) {
    return new THREE.MeshStandardMaterial({ color: c, roughness: rough, metalness: metal });
  },
  glow(c, intensity = 1) {
    const m = new THREE.MeshBasicMaterial({ color: c.clone().multiplyScalar(intensity) });
    m.userData.base = c.clone(); m.userData.intensity = intensity;
    return m;
  },
  setGlow(m, intensity) { m.color.copy(m.userData.base).multiplyScalar(intensity); m.userData.intensity = intensity; },
  // a copy whose maps repeat (sx, sy)
  repeat(m, sx, sy) {
    const c = m.clone();
    for (const k of ['map', 'roughnessMap', 'normalMap']) if (c[k]) { c[k] = c[k].clone(); c[k].repeat.set(sx, sy); c[k].needsUpdate = true; }
    return c;
  },
};
