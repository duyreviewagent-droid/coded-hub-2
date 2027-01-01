// Asks the storyteller for each line, two at a time on fast machines, and remembers finished lines so nothing is spoken twice.
import * as db from './store.js';
const mem = new Map(), want = new Map(), mobile = /iPhone|iPad|Android/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Mac/.test(navigator.userAgent)), N = !mobile && (navigator.hardwareConcurrency || 4) >= 8 ? 2 : 1, crew = []; let queue = [], n = 0; export let loading = 0;
export const keyOf = q => ['3', q.voice, q.feel || '', q.speed, q.text].join('|'), ready = q => mem.get(keyOf(q));
const pack = r => { const w = new Int16Array(r.wav.length); for (let i = 0; i < w.length; i++) w[i] = Math.max(-1, Math.min(1, r.wav[i])) * 32767; return { ...r, wav: w, ph: undefined }; }, unpack = r => ({ ...r, wav: Float32Array.from(r.wav, x => x / 32767) });
function hire() {
  const w = new Worker(new URL('./voice-worker.js', import.meta.url), { type: 'module' }), c = { w, job: null }; crew.push(c);
  const fail = m => { const j = c.job; c.job = null; if (j) { want.delete(j.k); j.no(new Error(m)); } };
  w.onmessage = e => { const m = e.data; if (m.load !== undefined) { loading = m.load; return; } const j = c.job; if (!j || m.id !== j.id) return; if (m.error) fail(m.error); else { c.job = null; want.delete(j.k); const r = { wav: m.wav, rate: m.rate, words: m.words, times: m.times }; mem.set(j.k, r); db.put('voices', j.k, pack(r)).catch(() => { }); j.ok(r); } next(); };
  w.onerror = e => { e.preventDefault?.(); fail(e.message || 'The voice could not start'); crew.splice(crew.indexOf(c), 1); w.terminate(); next(); };
  return c;
}
function next() { while (queue.length) { const c = crew.find(c => !c.job) || (crew.length < N ? hire() : null); if (!c) return; const j = queue.shift(); c.job = j; c.w.postMessage({ id: j.id, text: j.q.text, voice: j.q.voice, speed: j.q.speed, feel: j.q.feel }); } }
export function speak(q) {
  const k = keyOf(q); if (mem.has(k)) return Promise.resolve(mem.get(k)); if (want.has(k)) return want.get(k);
  const p = db.get('voices', k).catch(() => null).then(r => { if (r) { const u = unpack(r); mem.set(k, u); want.delete(k); return u; } return new Promise((ok, no) => { queue.push({ id: ++n, k, q, ok, no }); next(); }); }); want.set(k, p); return p;
}
// lines that were edited away before being spoken are skipped
export function keepOnly(qs) { const s = new Set(qs.map(keyOf)); queue = queue.filter(j => { if (s.has(j.k)) return true; want.delete(j.k); j.no(new Error('skipped')); return false; }); }
