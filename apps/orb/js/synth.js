'use strict';
// Everything you hear is synthesized at launch: no audio files ship with the game.
// This whole function is also stringified into a Web Worker to render the music off the main thread.
function synthLib() {
  const SR = 44100;
  class Noise {
    constructor(s) { this.s = (s >>> 0) || 1; }
    next() { let s = this.s; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; this.s = s; return (s | 0) / 2147483647; }
  }
  class OnePole {
    constructor(fc) { this.y = 0; this.a = 1 - Math.exp(-2 * Math.PI * fc / SR); }
    lp(x) { this.y += this.a * (x - this.y); return this.y; }
  }
  class SVF {
    constructor(fc, Q) { this.low = 0; this.band = 0; this.q = 1 / Q; this.set(fc); }
    set(fc) { this.f = 2 * Math.sin(Math.PI * Math.min(fc, SR / 6) / SR); }
    run(x) { this.low += this.f * this.band; const high = x - this.low - this.q * this.band; this.band += this.f * high; this.hp = high; return this; }
  }
  const exp = Math.exp, sin = Math.sin, TWO_PI = 2 * Math.PI;
  function normalize(a, peak) {
    let m = 0; for (let i = 0; i < a.length; i++) { const v = Math.abs(a[i]); if (v > m) m = v; }
    if (m > 0) { const k = peak / m; for (let i = 0; i < a.length; i++) a[i] *= k; }
  }
  function loopify(a, fade) {
    const n = a.length - fade, out = a.slice(0, n);
    for (let i = 0; i < fade; i++) { const t = i / fade; out[i] = a[i] * t + a[n + i] * (1 - t); }
    return out;
  }
  const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
  const frnd = (a, b) => a + Math.random() * (b - a);
  const samples = s => Math.floor(s * SR);

  const Sfx = {
    thud(k) {
      const out = new Float32Array(samples(0.35));
      const nz = new Noise(1 + Math.floor(Math.random() * 4294967294)), lp = new OnePole(2200);
      let ph = 0;
      for (let i = 0; i < out.length; i++) {
        const t = i / SR;
        ph += TWO_PI * (55 + 120 * exp(-t * 28)) * k / SR;
        let v = sin(ph) * exp(-t * 13);
        v += sin(TWO_PI * 230 * k * t) * exp(-t * 35) * 0.22;
        v += lp.lp(nz.next()) * exp(-t * 110) * 0.9;
        out[i] = v;
      }
      normalize(out, 0.9); return out;
    },
    clank(k) {
      const body = Sfx.thud(k);
      const out = new Float32Array(samples(0.7));
      const modes = [[410, 9, 0.35], [1077, 12, 0.22], [1832, 16, 0.14], [2745, 22, 0.09], [3910, 30, 0.05]];
      for (let i = 0; i < out.length; i++) {
        const t = i / SR;
        let v = i < body.length ? body[i] * 0.8 : 0;
        for (const [f, d, a] of modes) v += sin(TWO_PI * f * k * t) * exp(-t * d) * a;
        out[i] = v;
      }
      normalize(out, 0.85); return out;
    },
    crash() {
      const out = new Float32Array(samples(1.9));
      const nz = new Noise(0xBEEF), blast = new SVF(6000, 0.8);
      let ph = 0;
      const ring = [[523, 4, 0.22], [1371, 6, 0.15], [2240, 8, 0.1], [3170, 11, 0.07], [4410, 14, 0.05]];
      for (let i = 0; i < out.length; i++) {
        const t = i / SR;
        ph += TWO_PI * (38 + 75 * exp(-t * 8)) / SR;
        let v = sin(ph) * exp(-t * 4.5);
        blast.set(250 + 7000 * exp(-t * 7));
        v += blast.run(nz.next()).low * exp(-t * 5) * 0.9;
        for (const [f, d, a] of ring) v += sin(TWO_PI * f * t) * exp(-t * d) * a;
        out[i] = v;
      }
      for (let n = 0; n < 80; n++) {
        const r = Math.random();
        const t0 = 0.05 + 1.4 * Math.pow(r, 1.8);
        const dur = frnd(0.01, 0.03);
        const bp = new SVF(frnd(1400, 5500), 4);
        const amp = 0.22 * (1 - t0 / 1.6) * frnd(0.3, 1);
        const start = Math.floor(t0 * SR), len = Math.floor(dur * SR);
        for (let j = 0; j < len; j++) if (start + j < out.length) out[start + j] += bp.run(nz.next()).band * amp * exp(-j / len * 4);
      }
      normalize(out, 0.95); return out;
    },
    click() {
      const out = new Float32Array(samples(0.06)); const nz = new Noise(77);
      for (let i = 0; i < out.length; i++) { const t = i / SR; out[i] = sin(TWO_PI * 1700 * t) * exp(-t * 110) * 0.6 + nz.next() * exp(-t * 400) * 0.35; }
      normalize(out, 0.7); return out;
    },
    place() {
      const out = new Float32Array(samples(0.14)); const nz = new Noise(99), lp = new OnePole(3000); let ph = 0;
      for (let i = 0; i < out.length; i++) {
        const t = i / SR;
        ph += TWO_PI * (150 + 200 * exp(-t * 40)) / SR;
        out[i] = sin(ph) * exp(-t * 35) + lp.lp(nz.next()) * exp(-t * 250) * 0.5;
      }
      normalize(out, 0.8); return out;
    },
    erase() {
      const out = new Float32Array(samples(0.14)); const nz = new Noise(5), bp = new SVF(2600, 2);
      for (let i = 0; i < out.length; i++) { const t = i / SR; out[i] = bp.run(nz.next()).band * exp(-t * 40) * Math.min(1, t * 400); }
      normalize(out, 0.6); return out;
    },
    whoosh() {
      const T = 0.8; const out = new Float32Array(samples(T)); const nz = new Noise(12), bp = new SVF(300, 1.2);
      for (let i = 0; i < out.length; i++) {
        const t = i / SR;
        bp.set(250 * Math.pow(14, t / T));
        const e = sin(Math.PI * t / T);
        out[i] = bp.run(nz.next()).band * e * e;
      }
      normalize(out, 0.7); return out;
    },
    bells(notes, length) {
      const out = new Float32Array(samples(length));
      for (const [start, m] of notes) {
        const f = midiHz(m), s0 = Math.floor(start * SR);
        for (let i = 0; i < out.length - s0; i++) {
          const t = i / SR;
          const idx = 2.5 * exp(-t * 6);
          const v = sin(TWO_PI * f * t + idx * sin(TWO_PI * 3.5 * f * t)) * exp(-t * 2.6) * Math.min(1, t * 500);
          out[s0 + i] += v * 0.3;
        }
      }
      normalize(out, 0.8); return out;
    },
    jingle() { return Sfx.bells([[0, 72], [0.11, 76], [0.22, 79], [0.33, 84], [0.55, 88], [0.55, 84], [0.55, 79], [0.56, 72]], 3); },
    checkpoint() { return Sfx.bells([[0, 91]], 0.6); },
    best() { return Sfx.bells([[0, 79], [0.1, 84], [0.1, 88]], 1.8); },
    portal() {
      const out = new Float32Array(samples(0.7)); const nz = new Noise(55), bp = new SVF(800, 3); let ph = 0;
      for (let i = 0; i < out.length; i++) {
        const t = i / SR;
        const f = 260 * Math.pow(5, t / 0.7);
        ph += TWO_PI * f / SR;
        bp.set(f * 3);
        const env = sin(Math.PI * Math.min(1, t / 0.7)) * exp(-t * 2);
        out[i] = (sin(ph + 1.5 * sin(ph * 2.01)) * 0.6 + bp.run(nz.next()).band * 0.4) * env;
      }
      normalize(out, 0.75); return out;
    },
    roll() {
      const fade = samples(0.2); const a = new Float32Array(samples(2.2) + fade);
      const nz = new Noise(4242), l1 = new OnePole(170), l2 = new OnePole(170), grit = new SVF(1800, 1.2);
      let grain = 0;
      for (let i = 0; i < a.length; i++) {
        const w = nz.next();
        const rumble = l2.lp(l1.lp(w)) * 7;
        if (nz.next() > 0.993) grain = 0.5 + 0.5 * Math.abs(nz.next());
        grain *= 0.995;
        a[i] = rumble + grit.run(w).band * grain * 0.35;
      }
      const out = loopify(a, fade); normalize(out, 0.8); return out;
    },
    wind() {
      const fade = samples(0.3), n = samples(3.2); const a = new Float32Array(n + fade);
      const nz = new Noise(777), bp = new SVF(500, 0.6), lp = new OnePole(400);
      for (let i = 0; i < a.length; i++) {
        const t = i / SR;
        bp.set(500 + 280 * sin(TWO_PI * t / 3.2) + 120 * sin(TWO_PI * t * 3 / 3.2));
        const w = nz.next();
        a[i] = bp.run(w).band * 0.6 + lp.lp(w) * 0.5;
      }
      const out = loopify(a, fade); normalize(out, 0.8); return out;
    },
    sawWhine() {
      const fade = samples(0.1); const a = new Float32Array(samples(1) + fade);
      const nz = new Noise(31), grit = new SVF(3500, 3);
      for (let i = 0; i < a.length; i++) {
        const t = i / SR;
        let v = 0.25 * sin(TWO_PI * 880 * t + 0.8 * sin(TWO_PI * 7 * t));
        v += 0.12 * sin(TWO_PI * 1760 * t) + 0.07 * sin(TWO_PI * 2640 * t + 0.5);
        v += grit.run(nz.next()).band * (0.6 + 0.4 * sin(TWO_PI * 240 * t)) * 0.1;
        a[i] = v;
      }
      const out = loopify(a, fade); normalize(out, 0.7); return out;
    },
  };

  // ---- music ----
  const tracks = [
    { bpm: 76, chords: [[57, 60, 64, 67], [53, 57, 60, 64], [48, 52, 55, 59], [55, 59, 62, 66]], drums: 0, arp: 0, keys: true, pad: 0.6 },
    { bpm: 108, chords: [[50, 54, 57, 62], [47, 50, 54, 59], [43, 47, 50, 55], [45, 49, 52, 57]], drums: 1, arp: 1, keys: false, pad: 0.45 },
    { bpm: 126, chords: [[52, 55, 59, 64], [48, 52, 55, 60], [43, 47, 50, 55], [50, 54, 57, 62]], drums: 2, arp: 2, keys: false, pad: 0.4 },
    { bpm: 148, chords: [[48, 51, 55, 60], [49, 53, 56, 61], [46, 50, 53, 58], [43, 47, 50, 55]], drums: 3, arp: 2, keys: false, pad: 0.5 },
  ];
  function pluck(f, dur, bright, decay, seed) {
    const N = Math.max(2, Math.trunc(SR / f - 0.5));
    const nz = new Noise(seed), lp = new OnePole(bright);
    const buf = new Float32Array(N); for (let i = 0; i < N; i++) buf[i] = lp.lp(nz.next());
    const n = Math.floor(dur * SR); const out = new Float32Array(n);
    let idx = 0;
    for (let i = 0; i < n; i++) {
      const j = idx + 1 === N ? 0 : idx + 1;
      out[i] = buf[idx];
      buf[idx] = (buf[idx] + buf[j]) * 0.5 * decay;
      idx = j;
    }
    const rel = Math.min(n, Math.floor(0.03 * SR));
    for (let i = 0; i < rel; i++) out[n - 1 - i] *= i / rel;
    return out;
  }
  function epiano(f, dur) {
    const out = new Float32Array(Math.floor(dur * SR));
    for (let i = 0; i < out.length; i++) {
      const t = i / SR;
      const idx = 1.8 * exp(-t * 4) + 0.2;
      let v = sin(TWO_PI * f * t + idx * sin(TWO_PI * f * t));
      v += 0.15 * sin(TWO_PI * f * 7 * t) * exp(-t * 12);
      out[i] = v * exp(-t * 1.6) * Math.min(1, t * 400);
    }
    const rel = Math.min(out.length, Math.floor(0.05 * SR));
    for (let i = 0; i < rel; i++) out[out.length - 1 - i] *= i / rel;
    return out;
  }
  function pad(notes, dur, cutoff) {
    const n = Math.floor(dur * SR); const out = new Float32Array(n);
    const l1 = new OnePole(cutoff), l2 = new OnePole(cutoff);
    const incs = [];
    for (const m of notes) for (const dt of [-0.12, 0, 0.11]) incs.push(midiHz(m) * Math.pow(2, dt / 12) / SR);
    const phases = incs.map(() => Math.random());
    const K = phases.length;
    for (let i = 0; i < n; i++) {
      const t = i / SR;
      const vib = 1 + 0.002 * sin(TWO_PI * 5 * t);
      let v = 0;
      for (let k = 0; k < K; k++) {
        let p = phases[k] + incs[k] * vib; if (p >= 1) p -= 1; phases[k] = p;
        v += 2 * p - 1;
      }
      const env = Math.min(1, t / 0.6, (dur - t) / 0.8);
      out[i] = l2.lp(l1.lp(v)) * 0.08 * Math.max(0, env);
    }
    return out;
  }
  function kick() {
    const out = new Float32Array(Math.floor(0.45 * SR)); const nz = new Noise(3); let ph = 0;
    for (let i = 0; i < out.length; i++) { const t = i / SR; ph += TWO_PI * (45 + 110 * exp(-t * 30)) / SR; out[i] = sin(ph) * exp(-t * 7) + nz.next() * exp(-t * 250) * 0.25; }
    return out;
  }
  function snare() {
    const out = new Float32Array(Math.floor(0.35 * SR)); const nz = new Noise(8), lp = new OnePole(1500);
    for (let i = 0; i < out.length; i++) {
      const t = i / SR; const w = nz.next();
      out[i] = (w - lp.lp(w)) * exp(-t * 16) * 0.6 + sin(TWO_PI * 190 * t) * exp(-t * 22) * 0.5 + sin(TWO_PI * 330 * t) * exp(-t * 30) * 0.2;
    }
    return out;
  }
  function hat(open) {
    const out = new Float32Array(Math.floor((open ? 0.3 : 0.06) * SR)); const nz = new Noise(21), lp = new OnePole(6500);
    for (let i = 0; i < out.length; i++) { const t = i / SR; const w = nz.next(); out[i] = (w - lp.lp(w)) * exp(-t * (open ? 10 : 55)) * 0.35; }
    return out;
  }
  function render(tr) {
    const beat = 60 / tr.bpm, barLen = beat * 4, bars = 8;
    const n = Math.floor(barLen * bars * SR);
    const L = new Float32Array(n), R = new Float32Array(n);
    function add(s, time, gain, pan = 0) {
      const a = (pan + 1) * Math.PI / 4;
      const gl = Math.cos(a) * gain, gr = Math.sin(a) * gain;
      let idx = Math.floor(time * SR) % n;
      for (let i = 0; i < s.length; i++) { L[idx] += s[i] * gl; R[idx] += s[i] * gr; idx++; if (idx === n) idx = 0; }
    }
    const k = kick(), sn = snare(), ch = hat(false), oh = hat(true);
    let seed = 1;
    const nextSeed = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return (seed | 1) >>> 0; };
    for (let b = 0; b < bars; b++) {
      const chord = tr.chords[b % tr.chords.length];
      const t0 = b * barLen, root = chord[0];
      if (tr.pad > 0) add(pad(chord.map(m => m + 12), barLen + 0.7, tr.drums >= 3 ? 1600 : 1000), t0, tr.pad, 0);
      if (tr.keys) {
        for (const [bt, ni] of [[0, 0], [1.5, 1], [2, 2], [3, 3], [3.5, 2]]) add(epiano(midiHz(chord[ni] + 12), 2.2), t0 + bt * beat, 0.22, ni % 2 === 0 ? -0.25 : 0.25);
        add(epiano(midiHz(chord[0]), 3.5), t0, 0.2);
      }
      const bassHz = midiHz(root - 12);
      if (tr.drums === 0) {
        for (const bt of [0, 2]) add(pluck(bassHz, 1.8, 400, 0.997, nextSeed()), t0 + bt * beat, 0.5);
      } else if (tr.drums <= 2) {
        for (let e = 0; e < 8; e++) {
          const oct = tr.drums === 2 && e % 4 === 3;
          add(pluck(oct ? bassHz * 2 : bassHz, 0.45, 700, 0.995, nextSeed()), t0 + e * beat / 2, 0.45);
        }
      } else {
        for (let s = 0; s < 16; s++) add(pluck(s % 2 === 1 ? bassHz * 2 : bassHz, 0.22, 900, 0.993, nextSeed()), t0 + s * beat / 4, 0.42);
      }
      if (tr.drums >= 1) {
        const last = b === bars - 1;
        const kicks = tr.drums === 1 ? [0, 2] : tr.drums === 2 ? [0, 2, 2.5] : [0, 1, 2, 3, 3.75];
        if (tr.drums === 2 && b % 2 === 1) kicks.push(1.75);
        for (const bt of kicks) add(k, t0 + bt * beat, 0.85);
        for (const bt of [1, 3]) add(sn, t0 + bt * beat, 0.55, 0.05);
        if (last && tr.drums >= 2) for (let s = 0; s < 4; s++) add(sn, t0 + (3 + s / 4) * beat, 0.25 + s * 0.08);
        const step = tr.drums === 1 ? 0.5 : 0.25;
        for (let bt = 0; bt < 4; bt += step) { const accent = bt % 1 === 0 ? 1 : 0.6; add(ch, t0 + bt * beat, 0.45 * accent, 0.3); }
        if (tr.drums >= 2) add(oh, t0 + 3.5 * beat, 0.35, 0.3);
      }
      if (tr.arp > 0) {
        const notes = chord.concat([chord[1] + 12, chord[2] + 12]);
        const order = [0, 1, 2, 3, 4, 3, 2, 1];
        const step = tr.arp === 1 ? 0.5 : 0.25;
        const up = b >= bars / 2 ? 12 : 0;
        let i = 0;
        for (let bt = 0; bt < 4; bt += step) {
          const m = notes[order[i % order.length]] + 12 + up;
          add(pluck(midiHz(m), 0.7, 2500, 0.997, nextSeed()), t0 + bt * beat, 0.28, i % 2 === 0 ? -0.4 : 0.4);
          i++;
        }
      }
    }
    let peak = 0;
    for (let i = 0; i < n; i++) { L[i] = Math.tanh(L[i] * 1.1); R[i] = Math.tanh(R[i] * 1.1); peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i])); }
    if (peak > 0) { const g = 0.85 / peak; for (let i = 0; i < n; i++) { L[i] *= g; R[i] *= g; } }
    return [L, R];
  }
  return { SR, Sfx, tracks, render };
}
