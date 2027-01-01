// Real-looking surfaces: brick, wood, asphalt, cloth... all drawn by code into one texture stack. Every block says what it is made of.
import * as THREE from 'three';
import { track, PHOTO } from './real.js';
//            size of one tile, bump, colour change, roughness, metal, layer
const T = {
  plain: [7, .12, .14, .5, 0, 2], brick: [4.2, 1, 1, .85, 0, 0], siding: [5.6, .8, .55, .6, 0, 1], plaster: [9, .5, .55, .9, 0, 2], asphalt: [11, .9, .9, .9, 0, 3], concrete: [10, .8, .6, .85, 0, 4],
  wood: [4, .6, 1, .5, 0, 5], planks: [6, .8, 1, .4, 0, 6], shingle: [8, 1, 1, .8, 0, 7], grass: [9, 1, 1, 1, 0, 8], metal: [8, .1, .25, .36, .8, 13], paint: [9, 0, .03, .18, .3, 2], glass: [30, .02, .05, .05, .85, 2],
  cloth: [3.8, .5, .4, .92, 0, 9], skin: [3, .2, .16, .5, 0, 2], hair: [2.2, .3, .32, .5, 0, 14], water: [52, .5, .15, .07, .2, 15], sand: [9, .8, .9, 1, 0, 11], carpet: [4.8, .8, .6, 1, 0, 10], tile: [8, .06, .25, .16, 0, 2], bark: [4, 1.2, 1, .95, 0, 12],
  gold: [5, .06, .2, .2, 1, 2], gloss: [6, .05, .08, .2, 0, 2], food: [1.7, 1, .7, .62, 0, 11], crust: [2.6, .9, 1, .75, 0, 11], rubber: [3, .2, .12, .75, 0, 2]
};
export const KIND = Object.fromEntries(Object.keys(T).map((k, i) => [k, i]));
const S = 512, M = S - 1, Z = navigator.maxTouchPoints > 1 ? 512 : 1024, NL = 16, PH = [0, 1, 2, 3, 4, 5, 6, 7, 8, 11, 12];   // PH: layers made from photos
function stack() {
  let a = 1234567; const rnd = () => { a = Math.imul(a ^ (a >>> 15), 1 | a); a = (a + Math.imul(a ^ (a >>> 7), 61 | a)) ^ a; return ((a ^ (a >>> 14)) >>> 0) / 4294967296; };
  const W = new Float32Array(S * S).map(rnd), N = new Float32Array(S * S);                                       // white noise, soft noise (both repeat)
  for (let o = 0, p = 64, amp = .5; o < 6; o++, p >>= 1, amp *= .5) { const g = S / p; for (let y = 0; y < S; y++) { const j = y / p | 0, fy = (y % p) / p, v = fy * fy * (3 - 2 * fy), r0 = (j + o * 37) % S * S, r1 = ((j + 1) % g + o * 37) % S * S; for (let x = 0; x < S; x++) { const i = x / p | 0, fx = (x % p) / p, u = fx * fx * (3 - 2 * fx), i1 = (i + 1) % g; N[y * S + x] += amp * ((W[r0 + i] * (1 - u) + W[r0 + i1] * u) * (1 - v) + (W[r1 + i] * (1 - u) + W[r1 + i1] * u) * v); } } }
  const n = (x, y) => N[(y & M) * S + (x & M)], w = (x, y) => W[(y & M) * S + (x & M)], ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); }, edge = (p, s, g) => ss(0, g, Math.min(p, s - p));
  // each gives [height, colour (.5 = same), roughness change (.5 = same)]
  const L = {
    9: (x, y) => { const a = Math.sin(x * Math.PI / 4) * .5 + .5, b = Math.sin(y * Math.PI / 4) * .5 + .5; return [((x >> 3) + (y >> 3) & 1 ? a : b) * .12 + n(x + n(y, x) * 90, y >> 1) * 1.8, .36 + n(x, y) * .22 + w(x, y) * .06, .5]; },
    10: (x, y) => { const f = w(x, y), g = w(x >> 1, y >> 1); return [f * .5 + g * .6, .3 + f * .16 + g * .16 + n(x, y) * .12, .5]; },
    13: (x, y) => { const g = w(x >> 5, y), f = n(x, y); return [g * .1, .44 + g * .06 + f * .06, .3 + g * .1 + f * .3]; },
    14: (x, y) => { const g = n(x * 9 + n(x >> 1, y >> 1) * 70, y >> 3), f = n(x * 23, y >> 2); return [g * .5 + f * .8, .16 + g * .3 + f * .42, .3 + f * .4]; },
    15: (x, y) => { const a = 1 - Math.abs(n(x, y) * 2.1 - 1), b = 1 - Math.abs(n(y * 2 + 70, x * 2) * 2.1 - 1); return [a * 2.2 + b * .9, .46 + a * .08, .5]; }
  };
  const C = new Uint8Array(Z * Z * 4 * NL).fill(128), D = new Uint8Array(Z * Z * 2 * NL).fill(128), H = new Float32Array(S * S), cl = v => Math.max(0, Math.min(255, v));   // C: colour next to its average (128 = the same) + roughness, D: which way the surface leans
  for (const [l, f] of Object.entries(L)) { const Q = new Float32Array(S * S * 2); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const i = y * S + x, r = f(x, y); H[i] = r[0]; Q[i * 2] = 255 * Math.sqrt(Math.max(0, r[1] * 2) / 4); Q[i * 2 + 1] = r[2] * 255; }
    for (let y = 0; y < Z; y++) for (let x = 0; x < Z; x++) { const X = x & M, Y = y & M, i = Y * S + X, o = l * Z * Z + y * Z + x; C[o * 4] = C[o * 4 + 1] = C[o * 4 + 2] = cl(Q[i * 2]); C[o * 4 + 3] = cl(Q[i * 2 + 1]); D[o * 2] = cl(127.5 - 190 * (H[Y * S + ((X + 1) & M)] - H[Y * S + ((X - 1) & M)])); D[o * 2 + 1] = cl(127.5 - 190 * (H[((Y + 1) & M) * S + X] - H[((Y - 1) & M) * S + X])); } }
  const mk = (d, fm) => { const t = new THREE.DataArrayTexture(d, Z, Z, NL); t.format = fm; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t; }, tA = mk(C, THREE.RGBAFormat), tB = mk(D, THREE.RGFormat);
  const px = async f => { const r = await fetch(PHOTO + f); if (!r.ok) throw new Error(f); const im = await createImageBitmap(await r.blob()), c = document.createElement('canvas'); c.width = c.height = Z; const x = c.getContext('2d', { willReadFrequently: true }); x.translate(0, Z); x.scale(1, -1); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, Z, Z); return x.getImageData(0, 0, Z, Z).data; };
  track(Promise.all(PH.map(async l => { const [c, n] = await Promise.all([px(`c${l}.webp`), px(`n${l}.webp`)]), o = l * Z * Z; for (let i = 0; i < Z * Z; i++) { C[(o + i) * 4] = c[i * 4]; C[(o + i) * 4 + 1] = c[i * 4 + 1]; C[(o + i) * 4 + 2] = c[i * 4 + 2]; C[(o + i) * 4 + 3] = n[i * 4 + 2]; D[(o + i) * 2] = n[i * 4]; D[(o + i) * 2 + 1] = n[i * 4 + 1]; } })).then(() => { tA.needsUpdate = tB.needsUpdate = true; })); return [tA, tB];
}
let tex = null; export const clock = { value: 0 };
const v4 = Object.values(T).map(t => `vec4(${t.slice(0, 4).map(x => x.toFixed(3)).join()})`).join(), v2 = Object.values(T).map(t => `vec2(${t[4].toFixed(3)},${t[5].toFixed(1)})`).join(), NK = Object.keys(T).length;
// kind: a name for the whole material, or nothing when the shape itself says what every block is made of
export function surface(mat, kind) {
  mat.defines = { ...mat.defines, ...(kind ? { ONEKIND: KIND[kind].toFixed(1) } : {}) };
  mat.onBeforeCompile = s => {
    tex ||= stack(); s.uniforms.uStack = { value: tex[0] }; s.uniforms.uLean = { value: tex[1] }; s.uniforms.uClock = clock;
    s.vertexShader = 'varying vec3 vOP, vON; varying float vKind;\n#ifndef ONEKIND\nattribute float kind;\n#endif\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;\n#ifdef ONEKIND\nvKind = ONEKIND;\n#else\nvKind = kind;\n#endif');
    s.fragmentShader = `varying vec3 vOP, vON; varying float vKind; uniform sampler2DArray uStack, uLean; uniform float uClock; uniform mat3 normalMatrix;
      const vec4 KA[${NK}] = vec4[${NK}](${v4}); const vec2 KB[${NK}] = vec2[${NK}](${v2});\n` + s.fragmentShader
      .replace('#include <color_fragment>', `#include <color_fragment>
        int kd = int(vKind + .5); vec4 ka = KA[kd]; vec2 kb = KB[kd]; vec3 on = normalize(vON), an = abs(on), U = vec3(1.,0.,0.), Vv = vec3(0.,1.,0.);
        if (an.y > an.x && an.y > an.z) { Vv = vec3(0.,0.,1.); if (kd == ${KIND.shingle} && an.x > .25) { U = vec3(0.,0.,1.); Vv = vec3(-sign(on.x),0.,0.); } } else if (an.x > an.z) U = vec3(0.,0.,1.);
        vec2 kuv = vec2(dot(vOP, U), dot(vOP, Vv)) / ka.x; if (kd == ${KIND.water}) kuv += vec2(uClock * .012, uClock * .02);
        vec4 kt = texture(uStack, vec3(kuv, kb.y)); vec2 kn = texture(uLean, vec3(kuv, kb.y)).rg; if (kd == ${KIND.water}) kn = mix(kn, texture(uLean, vec3(kuv.yx * 1.7 - uClock * .015, kb.y)).rg, .5);
        float big = texture(uStack, vec3(kuv * .11 + .3, 2.)).g; vec2 kg = (kn - .5) * -2. * ka.y; vec3 kc = kt.rgb * kt.rgb * 4.;
        diffuseColor.rgb *= mix(vec3(1.), kc, ka.z) * (1. + (big - .5) * ka.z * .8);
        if (kd == ${KIND.glass}) diffuseColor.rgb *= .55; float skinK = kd == ${KIND.skin} ? 1. : 0.;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(ka.w + (kt.a - .5) * .5 * (1. - step(.9, ka.w)), .04, 1.);')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = kb.x;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n normal = normalize(normalMatrix * normalize(on - kg.x * U - kg.y * Vv)) * (gl_FrontFacing ? 1. : -1.);');
  };
  mat.customProgramCacheKey = () => 'surface'; return mat;
}
