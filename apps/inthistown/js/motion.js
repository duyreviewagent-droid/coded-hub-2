// Movements recorded from real actors (Microsoft Rocketbox, MIT, and the CMU motion capture database). Every pose is a function of time.
import * as THREE from 'three';
import { track } from './real.js';
import { clamp, hash } from './kit.js';
export const PEOPLE = new URL('../people/', import.meta.url).href;
export let D = null; export const byAct = {};
track(fetch(PEOPLE + 'motion.bin').then(r => { if (!r.ok) throw new Error('motion'); return r.arrayBuffer(); }).then(b => {
  const hl = new DataView(b).getUint32(0, true), h = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, hl))), fin = h.J.length - h.main; D = { ...h, fin, size: 6 + h.main * 6 + fin * 3, v: new DataView(b, 4 + hl), i8: new Int8Array(b, 4 + hl) };
  for (const k in h.clips) { const [src, act] = k.split('|'), c = h.clips[k], o = { key: k, src, act, at: c[0], n: c[1], fps: c[2], loop: c[3], move: c[4], len: c[3] ? c[1] / c[2] : (c[1] - 1) / c[2], g: src[0] }; (byAct[act] ||= []).push(o); }
}));
const q1 = [0, 0, 0, 1];
// one moment of one recording, added with weight w to A = { p: Float32Array(3), q: Float32Array(joints * 4) }
function frame(c, f, A, w) {
  const o = (c.at + f) * D.size, v = D.v, n = D.main, J = D.J.length; for (let i = 0; i < 3; i++) A.p[i] += v.getInt16(o + i * 2, true) / 100 * w;
  for (let j = 0; j < J; j++) { let x, y, z; if (j < n) { const p = o + 6 + j * 6; x = v.getInt16(p, true) / 32767; y = v.getInt16(p + 2, true) / 32767; z = v.getInt16(p + 4, true) / 32767; } else { const p = o + 6 + n * 6 + (j - n) * 3; x = D.i8[p] / 127; y = D.i8[p + 1] / 127; z = D.i8[p + 2] / 127; } const W = Math.sqrt(Math.max(0, 1 - x * x - y * y - z * z)), k = j * 4, s = A.q[k] * x + A.q[k + 1] * y + A.q[k + 2] * z + A.q[k + 3] * W < 0 ? -w : w; A.q[k] += x * s; A.q[k + 1] += y * s; A.q[k + 2] += z * s; A.q[k + 3] += W * s; }
}
const at = (c, t, A, w) => { const x = c.loop ? ((t / c.len) % 1 + 1) % 1 * c.n : clamp(t, 0, c.len) * c.fps, f = Math.floor(x), k = x - f; frame(c, c.loop ? f % c.n : Math.min(f, c.n - 1), A, w * (1 - k)); if (k > .001) frame(c, c.loop ? (f + 1) % c.n : Math.min(f + 1, c.n - 1), A, w * k); };
export const blank = () => ({ p: new Float32Array(3), q: new Float32Array(D.J.length * 4) });
// t seconds into a recording. once: stays at the end, otherwise it goes round with a soft seam
export function sample(c, t, A, once) {
  A.p.fill(0); A.q.fill(0); if (c.loop || once) at(c, t, A, 1); else { const fade = Math.min(.7, c.len * .3), per = c.len - fade, x = ((t % per) + per) % per, k = x < fade && t >= per ? x / fade : 1, s = k * k * (3 - 2 * k); at(c, x, A, s); if (s < 1) at(c, x + per, A, 1 - s); }
  for (let j = 0; j < A.q.length; j += 4) { const l = Math.hypot(A.q[j], A.q[j + 1], A.q[j + 2], A.q[j + 3]) || 1; A.q[j] /= l; A.q[j + 1] /= l; A.q[j + 2] /= l; A.q[j + 3] /= l; } return A;
}
export function blend(A, B, k) { for (let i = 0; i < 3; i++) A.p[i] += (B.p[i] - A.p[i]) * k; for (let j = 0; j < A.q.length; j += 4) { const d = A.q[j] * B.q[j] + A.q[j + 1] * B.q[j + 1] + A.q[j + 2] * B.q[j + 2] + A.q[j + 3] * B.q[j + 3] < 0 ? -1 : 1; let l = 0; for (let i = j; i < j + 4; i++) { A.q[i] += (B.q[i] * d - A.q[i]) * k; l += A.q[i] * A.q[i]; } l = Math.sqrt(l) || 1; for (let i = j; i < j + 4; i++) A.q[i] /= l; } return A; }

// what the story asks for -> which recordings show it. [names, once, ...]
const mood = { scared: 'scared', shock: 'scared', sad: 'sad', cry: 'sad', angry: 'angry', evil: 'angry', happy: 'happy', laugh: 'happy' };
const has = (a, b) => byAct[a] ? a : b;
export function pick(act, ex, seed, male, o = {}) {
  const m = mood[ex] || '', r = hash(act + '|' + seed) % 100; let a = act, once = 0;
  switch (act) {
    case 'talk': a = o.listen ? has('listen_' + m, 'listen') : m && (m !== 'happy' || r < 65) ? has('talk_' + m, 'talk') : 'talk'; break;
    case 'idle': a = m === 'scared' ? 'idle_scared' : m === 'sad' ? 'sad' : m === 'angry' ? 'angry' : r < 62 ? 'idle' : r < 80 ? 'look' : 'wait'; break;
    case 'walk': a = o.walk ? o.walk : m === 'sad' ? 'walk_sad' : ex === 'evil' ? 'zombie' : m === 'scared' ? 'creepwalk' : m === 'angry' ? 'walk_proud' : m === 'happy' && r < 40 ? 'walk_happy' : 'walk'; break;
    case 'sneak': a = 'creep'; break; case 'stare': a = 'idle'; break; case 'kneel': a = 'crouch'; break; case 'float': a = r < 50 ? 'ghost' : 'swim'; break; case 'fly': a = 'swim'; break; case 'spin': a = 'idle'; break;
    case 'point': case 'pointyou': a = 'present'; break; case 'salute': a = 'idle'; break; case 'sleep': case 'lie': a = 'idle'; break; case 'shock': a = 'idle_scared'; break; case 'sit': a = m === 'scared' ? 'sit_scared' : 'sit'; break;
    case 'phone': a = r < 50 ? 'call' : 'phone'; break; case 'panic': a = 'panic'; break; case 'argue': a = r < 40 ? 'argue' : 'talk_angry'; break; case 'scared': a = r < 60 ? 'scared' : 'idle_scared'; break; case 'cry': a = 'cry'; break;
    case 'fall': once = 1; break; case 'jump': case 'kick': case 'throw': case 'knock': case 'getup': case 'sitdown': case 'standup': case 'turn': case 'shoot': once = act === 'jump' || act === 'shoot' || act === 'kick' ? 0 : 1; break;
  }
  let L = byAct[a] || byAct.idle; const same = L.filter(c => c.g === 'c' || c.g === (male ? 'm' : 'f')); if (same.length) L = same; const st = act === 'stare' ? L.find(c => /breathe/.test(c.src)) : null; return { c: st || L[hash(seed + act) % L.length], a, once };
}
