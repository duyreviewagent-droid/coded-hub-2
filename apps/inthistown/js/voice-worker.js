// The storyteller voice (Kokoro, runs on the device). In: {id, text, voice, speed}. Out: audio + when each word is said.
import * as ort from '../lib/ort.wasm.min.mjs';
import { phonemize } from '../lib/phonemizer.js';
import { EMO } from './feel.js';
const F0 = '/encoder/Squeeze_output_0', NN = '/encoder/Squeeze_1_output_0', ASR = '/encoder/MatMul_1_output_0';
const root = new URL('../', import.meta.url).href, RATE = 24000;
ort.env.wasm.wasmPaths = root + 'lib/'; ort.env.wasm.numThreads = 1; ort.env.logLevel = 'error';
let ready = null, vocab, inv; const styles = {}, TOTAL = 92006283, had = {};
// the voice comes in two halves: "plan" decides the pitch, loudness and length of every sound, "say" speaks it. Between them the line is acted.
async function big(name, onp) {   // kept in the browser's cache on the website
  const url = root + 'voice/' + name; let cache = null; try { if (/^https?:$/.test(location.protocol)) { cache = await caches.open('itt-voice-2'); caches.delete('itt-voice-1'); const hit = await cache.match(url); if (hit) return await hit.arrayBuffer(); } } catch (e) { }
  const r = await fetch(url); if (!r.ok) throw new Error('voice file ' + r.status); if (!r.body) return r.arrayBuffer();
  const parts = []; had[name] = 0; const rd = r.body.getReader(); for (; ;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); had[name] += value.length; onp(Math.min(1, Object.values(had).reduce((x, y) => x + y, 0) / TOTAL)); }
  const blob = new Blob(parts); try { if (cache) await cache.put(url, new Response(blob)); } catch (e) { } return blob.arrayBuffer();
}
const load = () => ready ||= (async () => {
  vocab = await (await fetch(root + 'voice/vocab.json')).json(); inv = Object.fromEntries(Object.entries(vocab).map(([k, v]) => [v, k])); const p = x => postMessage({ load: x }), o = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  const [a, b] = await Promise.all([big('plan.onnx', p), big('say.onnx', p)]), S = { plan: await ort.InferenceSession.create(new Uint8Array(a), o), say: await ort.InferenceSession.create(new Uint8Array(b), o) }; postMessage({ load: 1, ready: true }); return S;
})().catch(e => { ready = null; throw e; });
const MIX = { teller: { am_fenrir: .5, am_puck: .3, bm_fable: .2 }, teller2: { af_heart: .8, af_bella: .2 }, teller3: { am_fenrir: .45, bm_fable: .2, am_puck: .2, af_heart: .15 }, young: { af_bella: .5, am_puck: .5 }, girl: { af_bella: .6, af_heart: .4 }, oldman: { bm_george: .65, am_michael: .35 }, oldlady: { bf_emma: .7, af_heart: .3 }, big: { am_onyx: .6, am_fenrir: .4 }, calm: { am_adam: .3, am_michael: .4, am_fenrir: .3 }, bright: { af_heart: .6, bf_emma: .4 }, loud: { am_fenrir: .6, am_puck: .4 } };
const dice = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619); return () => { h = Math.imul(h ^ h >>> 15, 2246822507); h = Math.imul(h ^ h >>> 13, 3266489909); return ((h ^= h >>> 16) >>> 0) / 4294967296; }; };
const file = async v => styles[v] ||= new Float32Array(await (await fetch(root + `voice/${v}.bin`)).arrayBuffer());
async function style(v, n, br) { const out = new Float32Array(256); for (const [k, w] of Object.entries(MIX[v] || { [v]: 1 })) { const f = await file(k); for (let i = 0; i < 256; i++) out[i] += w * f[n * 256 + i]; } if (br) { const f = await file('af_nicole'); for (let i = 0; i < 128; i++) out[i] = out[i] * (1 - br) + br * f[n * 256 + i]; } return out; }
const SMALL = new Set("a an the of to in on at and or but my your his her its our their i i'm it he she we you they was were is are am be been that this so as by for from with do did had has have me him them us".split(' ')), VOWEL = new Set('aeiouæɑɐɒɔəɚɛɜɪʊʌᵻAIOWY');
// the word each phrase leans on: its last important word
const leans = words => { const k = new Set(); let cur = -1; words.forEach((w, i) => { if (!SMALL.has(w.toLowerCase().replace(/[^a-z']/g, ''))) cur = i; if (/[.,!?;:…]["”]?$/.test(w) && cur >= 0) { k.add(cur); cur = -1; } }); if (cur >= 0) k.add(cur); return k; };
const ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'], TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];
const num = n => n < 20 ? ONES[n] : n < 100 ? TENS[n / 10 | 0] + (n % 10 ? '-' + ONES[n % 10] : '') : n < 1000 ? ONES[n / 100 | 0] + ' hundred' + (n % 100 ? ' ' + num(n % 100) : '') : n < 1e6 ? num(n / 1000 | 0) + ' thousand' + (n % 1000 ? ' ' + num(n % 1000) : '') : n < 1e9 ? num(n / 1e6 | 0) + ' million' + (n % 1e6 ? ' ' + num(n % 1e6) : '') : n < 1e12 ? num(n / 1e9 | 0) + ' billion' : String(n);
const spoken = w => {   // one caption word -> what is said
  let s = w.replace(/[‘’]/g, "'").replace(/[“”"()*_#~]/g, '');
  const m = s.match(/^\$([\d,]+)([^\d]*)$/); if (m) return num(+m[1].replace(/,/g, '')) + ' dollars' + m[2];
  const t = s.match(/^(\d{1,2}):(\d\d)(.*)$/); if (t) return num(+t[1]) + (t[2] === '00' ? '' : +t[2] < 10 ? ' oh ' + num(+t[2]) : ' ' + num(+t[2])) + (/^[ap]m/i.test(t[3]) ? ' ' + t[3][0] + ' m' + t[3].slice(2) : t[3]);
  const p = s.match(/^([\d,]+)%(.*)$/); if (p) return num(+p[1].replace(/,/g, '')) + ' percent' + p[2];
  return s.replace(/\d[\d,]*/g, d => ' ' + num(+d.replace(/,/g, '')) + ' ').trim();
};
const fix = s => s.replace(/ʲ/g, 'j').replace(/r/g, 'ɹ').replace(/x/g, 'k').replace(/ɬ/g, 'l').replace(/(?<=nˈaɪn)ti(?!ː)/g, 'di');
async function phon(words, lang) {
  const say = words.map(spoken), PUN = /[.,!?;:…—]+$/;
  const core = say.map(w => w.replace(PUN, '').replace(/[—–]/g, ' ').trim()), tail = say.map(w => ((w.match(PUN) || [''])[0]).replace(/\.{2,}/g, '…').slice(0, 1));
  // whole phrases sound best; if the word counts don't line up, do that phrase one word at a time so captions stay exact
  const out = []; let i = 0;
  while (i < words.length) {
    let j = i; while (j < words.length - 1 && !tail[j]) j++;
    const seg = core.slice(i, j + 1), n = seg.map(x => x ? x.split(/[\s]+/).length : 0);
    let ph = seg.join(' ').trim() ? fix((await phonemize(seg.join(' '), lang)).join(' ')).trim().split(/\s+/) : [];
    if (ph.length === n.reduce((a, b) => a + b, 0)) { let k = 0; seg.forEach((_, q) => { out.push(ph.slice(k, k + n[q]).join(' ')); k += n[q]; }); }
    else for (const w of seg) out.push(w ? fix((await phonemize(w, lang)).join(' ')).trim() : '');
    i = j + 1;
  }
  return out.map((p, k) => p + tail[k]);
}
async function speak({ text, voice, speed, feel }) {
  const E = EMO[feel] || EMO.story, ses = await load(), words = text.trim().split(/\s+/).filter(Boolean), ph = await phon(words, voice[0] === 'b' && voice[1] !== 'l' ? 'en' : 'en-us');
  // the voice takes about 500 sounds at a time
  const chunks = [[]]; let len = 0; ph.forEach((p, i) => { if (len + p.length > 380) { chunks.push([]); len = 0; } chunks.at(-1).push(i); len += p.length + 1; });
  // nobody says every part of a sentence at the same speed and height: each part gets its own small change
  const part = []; let pn = 0; words.forEach((w, i) => { part[i] = pn; if (/[.,!?;:…]/.test(w.at(-1))) pn++; }); const rd = dice(text + voice), vary = feel === 'plain' ? 0 : 1, vs = Array.from({ length: pn + 1 }, () => 1 + vary * (rd() * .16 - .09)), vp = Array.from({ length: pn + 1 }, () => vary * (rd() * .12 - .06));
  const wavs = [], times = []; let off = 0; const key = leans(words), small = words.map(w => SMALL.has(w.toLowerCase().replace(/[^a-z']/g, '')));
  for (const c of chunks) {
    const ids = [0], owner = [-1];
    c.forEach((i, k) => { if (k) { ids.push(vocab[' ']); owner.push(-1); } for (const ch of ph[i]) if (vocab[ch] !== undefined) { ids.push(vocab[ch]); owner.push(i); } });
    ids.push(0); owner.push(-1);
    const n = Math.min(Math.max(ids.length - 2, 0), 509);
    const T = ids.length, st = new ort.Tensor('float32', await style(voice, n, E.br), [1, 256]), sp = new Float32Array(T).fill(speed * E.sp); let loud = false;
    ids.forEach((id, q) => { const o = owner[q], ch = inv[id]; if (o < 0) { loud = false; return; } if (ch === 'ˈ') loud = true; sp[q] *= vs[part[o]]; if (small[o]) sp[q] *= 1.07; if (VOWEL.has(ch)) { if (loud && key.has(o)) sp[q] /= E.st; loud = false; } });
    const P = await ses.plan.run({ input_ids: new ort.Tensor('int64', BigInt64Array.from(ids.map(BigInt)), [1, T]), style: st, speed: new ort.Tensor('float32', sp, [T]) });
    const dur = Array.from(P.durations.data, d => Math.max(1, Math.round(d))), f0 = P[F0].data.slice(), nn = P[NN].data.slice(), N = f0.length, own = new Int32Array(N); { let q = 0; dur.forEach((d, i) => { for (let z = 0; z < d * 2 && q < N; z++) own[q++] = owner[i]; }); }
    const on = []; for (let i = 0; i < N; i++) if (f0[i] > 50) on.push(Math.log(f0[i])); on.sort((x, y) => x - y); const mid = on[on.length >> 1] || 5;
    const up = new Float32Array(N); { let s = 0; const at = i => own[i] >= 0 ? vp[part[own[i]]] : 0; for (let i = -12; i < N; i++) { if (i + 12 < N) s += at(i + 12); if (i - 13 >= 0) s -= at(i - 13); if (i >= 0) up[i] = s / 25; } }
    for (let i = 0; i < N; i++) { const lean = key.has(own[i]); if (f0[i] > 50) { const l = Math.log(f0[i]), v = mid + (l - mid) * E.r + Math.log(E.p) + up[i] + E.sh * Math.sin(2 * Math.PI * 6.3 * i / 80 + .7 * Math.sin(i / 23)) + (lean ? .08 * (E.r - 1) : 0) + E.fall * Math.min(1, Math.max(0, (i / N - .72) / .28)); f0[i] = Math.exp(Math.min(mid + .95, Math.max(mid - .75, v))); } nn[i] += E.n * (nn[i] > 0 ? 1 : .35) + (lean ? .5 * (E.r - 1) : 0); }
    const r = await ses.say.run({ [F0]: new ort.Tensor('float32', f0, [1, N]), [NN]: new ort.Tensor('float32', nn, [1, N]), [ASR]: P[ASR], style: st }), wav = r.waveform.data;
    const sum = dur.reduce((a, b) => a + b, 0), k = wav.length / RATE / sum; let t = off;
    dur.forEach((d, q) => { const o = owner[q]; if (o >= 0) { times[o] ||= [t, t]; times[o][1] = t + d * k; } t += d * k; });
    wavs.push(wav); off += wav.length / RATE;
  }
  const all = new Float32Array(wavs.reduce((a, w) => a + w.length, 0)); let p = 0; for (const w of wavs) { all.set(w, p); p += w.length; }
  for (let i = 0; i < words.length; i++) times[i] ||= [i ? times[i - 1][1] : 0, i ? times[i - 1][1] : 0];
  return { wav: all, rate: RATE, words, times, ph };
}
let chain = Promise.resolve();
onmessage = e => { chain = chain.then(async () => { const m = e.data; try { if (m.load) { await load(); return; } const r = await speak(m); postMessage({ id: m.id, ...r }, [r.wav.buffer]); } catch (x) { postMessage({ id: m.id, error: String(x && x.message || x) }); } }); };
