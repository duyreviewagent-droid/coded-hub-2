// WebAudio port of Audio.swift + Synths.swift: every sound is synthesised at start-up.
// One-shots are AudioBuffers through a small-room reverb; ambience and the adaptive score run in ScriptProcessors.
import { smoothstep, mixf } from './util.js';

const TAU = Math.PI * 2;
const softClip = x => { const c = Math.max(-3, Math.min(3, x)); return c * (27 + c * c) / (27 + 9 * c * c); };
const midiHz = m => 440 * Math.pow(2, (m - 69) / 12);
class Noise32 { constructor(s) { this.s = s >>> 0 || 1; } next() { let s = this.s; s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; this.s = s; return s / 2147483648 - 1; } }
class Reso {
  constructor() { this.y1 = 0; this.y2 = 0; }
  run(x, f, q, sr) { const w = TAU * f / sr, r = 1 - w / (2 * q); const y = x * (1 - r) * 2 + 2 * r * Math.cos(w) * this.y1 - r * r * this.y2; this.y2 = this.y1; this.y1 = y; return y; }
}
const equalPan = p => { const a = (Math.max(-1, Math.min(1, p)) + 1) * Math.PI / 4; return [Math.cos(a) * 1.414, Math.sin(a) * 1.414]; };

// ---------------- ambience ----------------
class AmbientSynth {
  constructor(sr) {
    this.sr = sr;
    Object.assign(this, { fridgeGain: 0, fridgePan: 0, clockGain: 0, clockPan: 0, windGain: 0, windPan: 0, purrGain: 0, purrPan: 0, heart: 0, heartRate: 80, buzz: 0, tvGain: 0, tvPan: 0, master: 1, underStove: 0 });
    Object.assign(this, { sF: 0, sFP: 0, sC: 0, sCP: 0, sW: 0, sWP: 0, sP: 0, sPP: 0, sH: 0, sB: 0, sM: 0, sU: 0 });
    this.n = new Noise32(0xA11CE); this.n2 = new Noise32(0xB0B);
    Object.assign(this, { ph60: 0, whine: 0, fLP: 0, compOn: true, compT: 0, compLevel: 1, clunk: 0, clockT: 0, tick: 0, tickF: 2600, tickPh: 0, tickCount: 0,
      w1: 0, w2: 0, gust: 0, purrPh: 0, breathPh: 0, pLP: 0, pLP2: 0, hbT: 0, hbPh: 0, bPh: 0, sTV: 0, sTVP: 0, tvPh: 0, tvLP: 0, brown: 0, muffL: 0, muffR: 0 });
  }
  render(L, R) {
    const frames = L.length, inv = 1 / this.sr, n = this.n, n2 = this.n2;
    const hr = Math.max(40, this.heartRate);
    for (let i = 0; i < frames; i++) {
      const a = 0.0004;
      this.sF += (this.fridgeGain - this.sF) * a; this.sFP += (this.fridgePan - this.sFP) * a;
      this.sC += (this.clockGain - this.sC) * a; this.sCP += (this.clockPan - this.sCP) * a;
      this.sW += (this.windGain - this.sW) * a; this.sWP += (this.windPan - this.sWP) * a;
      this.sP += (this.purrGain - this.sP) * a; this.sPP += (this.purrPan - this.sPP) * a;
      this.sH += (this.heart - this.sH) * 0.0003; this.sB += (this.buzz - this.sB) * 0.002; this.sM += (this.master - this.sM) * 0.0002; this.sU += (this.underStove - this.sU) * 0.0005;
      this.compT += inv;
      if (this.compOn && this.compT > 45) { this.compOn = false; this.compT = 0; this.clunk = 1; }
      if (!this.compOn && this.compT > 25) { this.compOn = true; this.compT = 0; this.clunk = 1; }
      this.compLevel += ((this.compOn ? 1 : 0.12) - this.compLevel) * 0.00003;
      this.ph60 += 60 * inv; if (this.ph60 >= 1) this.ph60 -= 1;
      this.whine += 1290 * inv; if (this.whine >= 1) this.whine -= 1;
      this.fLP += (n.next() - this.fLP) * 0.02;
      const p60 = this.ph60 * TAU;
      const hum = (Math.sin(p60) * 0.5 + Math.sin(p60 * 2) * 0.35 + Math.sin(p60 * 3 + 0.5) * 0.15) * 0.12 * this.compLevel + this.fLP * 0.25 * this.compLevel + Math.sin(this.whine * TAU) * 0.004 * this.compLevel;
      this.clunk *= 0.9993;
      const cl = this.clunk * (Math.sin(i * 0.05) * 0.4 + n.next() * 0.2) * this.clunk;
      const fridge = (hum + cl) * this.sF;
      const [fl, fr] = equalPan(this.sFP);
      this.clockT += inv;
      if (this.clockT >= 1) { this.clockT -= 1; this.tick = 1; this.tickCount++; this.tickF = this.tickCount % 2 === 0 ? 2900 : 2300; this.tickPh = 0; }
      this.tick *= 0.9965; this.tickPh += this.tickF * inv;
      const clock = (Math.sin(this.tickPh * TAU) * 0.5 + n.next() * 0.3) * this.tick * this.tick * 0.25 * this.sC;
      const [cl2, cr2] = equalPan(this.sCP);
      this.gust += inv * 0.07; if (this.gust > 1) this.gust -= 1;
      const g = 0.55 + 0.45 * Math.sin(this.gust * TAU) * Math.sin(this.gust * TAU * 2.7 + 1);
      const k = 0.01 + 0.02 * g;
      this.w1 += (n2.next() - this.w1) * k; this.w2 += (this.w1 - this.w2) * k;
      const wind = this.w2 * 2.2 * g * this.sW;
      const [wl, wr] = equalPan(this.sWP);
      this.breathPh += inv / 2.3; if (this.breathPh > 1) this.breathPh -= 1;
      const outB = this.breathPh < 0.55;
      this.purrPh += (outB ? 26 : 22) * inv; if (this.purrPh >= 1) this.purrPh -= 1;
      const pulse = Math.pow(Math.max(0, Math.sin(this.purrPh * TAU)), 6);
      this.pLP += (n.next() - this.pLP) * 0.06; this.pLP2 += (this.pLP - this.pLP2) * 0.06;
      const bEnv = outB ? Math.sin(this.breathPh / 0.55 * Math.PI) : Math.sin((this.breathPh - 0.55) / 0.45 * Math.PI) * 0.45;
      const purr = (this.pLP2 * 6 + Math.sin(this.purrPh * TAU) * 0.2) * pulse * bEnv * this.sP * 0.6;
      const [pl, pr] = equalPan(this.sPP);
      this.hbT += inv * hr / 60; if (this.hbT >= 1) this.hbT -= 1;
      const lub = this.hbT < 0.08 ? Math.sin(this.hbT / 0.08 * Math.PI) : 0;
      const dub = this.hbT > 0.2 && this.hbT < 0.27 ? Math.sin((this.hbT - 0.2) / 0.07 * Math.PI) * 0.7 : 0;
      this.hbPh += (this.hbT < 0.1 ? 58 : 48) * inv; if (this.hbPh >= 1) this.hbPh -= 1;
      const heartS = Math.sin(this.hbPh * TAU) * (lub + dub) * 0.5 * this.sH;
      this.bPh += 120 * inv; if (this.bPh >= 1) this.bPh -= 1;
      const bp = this.bPh * TAU;
      const bz = (Math.sin(bp) + 0.3 * Math.sin(bp * 3) + 0.15 * Math.sin(bp * 5)) * 0.012 * this.sB;
      this.sTV += (this.tvGain - this.sTV) * 0.0004; this.sTVP += (this.tvPan - this.sTVP) * 0.0004;
      this.tvPh += 7800 * inv; if (this.tvPh >= 1) this.tvPh -= 1;
      const nz = n.next();
      this.tvLP += (nz - this.tvLP) * 0.3;
      const tvS = (Math.sin(this.tvPh * TAU) * 0.004 + (nz - this.tvLP) * 0.02 + Math.sin(p60) * 0.03) * this.sTV;
      const [tvl, tvr] = equalPan(this.sTVP);
      this.brown = this.brown * 0.998 + n2.next() * 0.02;
      let l = fridge * fl + clock * cl2 + wind * wl + purr * pl + heartS + bz + this.brown * 0.08 + tvS * tvl;
      let r = fridge * fr + clock * cr2 + wind * wr + purr * pr + heartS + bz + this.brown * 0.08 + tvS * tvr;
      this.muffL += (l - this.muffL) * 0.08; this.muffR += (r - this.muffR) * 0.08;
      l = mixf(l, this.muffL * 1.4, this.sU); r = mixf(r, this.muffR * 1.4, this.sU);
      L[i] = softClip(l) * this.sM; R[i] = softClip(r) * this.sM;
    }
  }
}

// ---------------- adaptive score: a sneaky nocturne in D minor at 76 BPM ----------------
class MusicSynth {
  constructor(sr) {
    this.sr = sr; this.enabled = true; this.volume = 0.8; this.explore = 0; this.tension = 0; this.home = 0;
    this.gain = 0; this.sExp = 0; this.sTen = 0; this.sHome = 0;
    this.stepLen = Math.floor(sr * 60 / 76 / 4); this.sampleInStep = 0; this.step = -1;
    this.rng = new Noise32(0x5CA77);
    this.prog = [[38, 50, 53, 57, 62], [34, 50, 53, 58, 62], [41, 53, 57, 60, 65], [36, 52, 55, 60, 64], [38, 50, 53, 57, 62], [43, 50, 55, 58, 62], [34, 50, 53, 58, 65], [33, 49, 52, 57, 61]];
    this.motif = [0, -1, 2, 3, -1, 7, 6, 7, -1, -1, 10, -1, 7, -1, 3, 2];
    const z = n => new Float32Array(n);
    this.pnF = z(10); this.pnP = z(10); this.pnE = z(10); this.pnV = z(10); this.pnPan = z(10); this.pnHam = z(10); this.pnNext = 0;
    this.ksBuf = [0, 1, 2, 3, 4, 5].map(() => z(2400)); this.ksLen = [100, 100, 100, 100, 100, 100]; this.ksIdx = [0, 0, 0, 0, 0, 0]; this.ksAmp = z(6); this.ksNext = 0;
    Object.assign(this, { drF: 73.4, drCur: 73.4, drP1: 0, drP2: 0, drP3: 0, drLP: 0, drLP2: 0, stF: [440, 466], stP: [0, 0], stLP: 0, stTrem: 0, tomP: 0, tomEnv: 0, tomPE: 0, shEnv: 0, shLP: 0, shVel: 0, mbF: 880, mbP: 0, mbM: 0, mbE: 0 });
    this.chord = [38, 50, 53, 57, 62];
  }
  rand() { return this.rng.next() * 0.5 + 0.5; }
  piano(note, vel, pan) { const v = this.pnNext; this.pnNext = (this.pnNext + 1) % 10; this.pnF[v] = midiHz(note); this.pnP[v] = 0; this.pnE[v] = 1; this.pnV[v] = vel; this.pnPan[v] = pan; this.pnHam[v] = 1; }
  pluck(note, vel) {
    const v = this.ksNext; this.ksNext = (this.ksNext + 1) % 6;
    const len = Math.min(2399, Math.max(20, Math.floor(this.sr / midiHz(note))));
    this.ksLen[v] = len; this.ksIdx[v] = 0; this.ksAmp[v] = vel;
    let lp = 0; const b = this.ksBuf[v];
    for (let j = 0; j < len; j++) { lp += (this.rng.next() - lp) * 0.45; b[j] = lp; }
  }
  onStep(s) {
    const bar = Math.floor(s / 16), st = s % 16;
    this.chord = this.prog[Math.floor(bar / 2) % this.prog.length];
    const ch = this.chord, root = ch[0];
    if (st === 0) this.drF = midiHz(root + 12);
    if (st === 0 && bar % 2 === 0) ch.slice(1).forEach((n, j) => { if (this.rand() > 0.25) this.piano(n + (j === 3 && this.rand() > 0.6 ? 12 : 0), 0.22 + this.rand() * 0.1, j * 0.3 - 0.45); });
    const phraseOn = (bar % 4 === 1 || bar % 4 === 3) || this.sExp > 0.5;
    if (phraseOn && bar % 2 === 1) { const m = this.motif[st]; if (m >= 0 && this.rand() > 0.18) this.piano(root + 24 + m, 0.32 + this.rand() * 0.15, 0.2); }
    else if (st % 4 === 2 && this.rand() > 0.75) this.piano(ch[1 + Math.floor(this.rand() * 3.99)] + 12, 0.2, -0.2);
    if (this.sExp > 0.1 || this.sTen > 0.3) {
      const pat = [0, 7, 12, 7];
      if (st % 4 === 0) this.pluck(root + 12 + pat[(st / 4) % 4], 0.9);
      else if (st % 4 === 2 && this.sTen > 0.4) this.pluck(root + 12 + (st === 6 ? 10 : 3), 0.6);
    }
    if (st % 2 === 0 && (this.sExp > 0.15 || this.sTen > 0.3)) { this.shEnv = 1; this.shVel = st % 4 === 0 ? 0.5 : 1; }
    if (this.sTen > 0.25 && (st === 0 || st === 6 || st === 8 || (st === 14 && this.rand() > 0.5))) { this.tomEnv = 1; this.tomPE = 1; this.tomP = 0; }
    if (st === 0) { const top = ch[3] + 12; this.stF = [midiHz(top), midiHz(top + 1)]; }
    if (this.sHome > 0.1 && st % 4 === 0 && this.rand() > 0.3) {
      const scale = [74, 77, 81, 79, 76, 74, 72, 69];
      this.mbF = midiHz(scale[Math.floor(s / 4) % 8] + (this.rand() > 0.8 ? 12 : 0)); this.mbE = 1; this.mbP = 0; this.mbM = 0;
    }
  }
  render(L, R) {
    const frames = L.length, sr = this.sr, inv = 1 / sr;
    const target = this.enabled ? this.volume : 0;
    const pnDecay = Math.exp(-1 / (sr * 1.6)), tomDecay = Math.exp(-1 / (sr * 0.35)), tomPD = Math.exp(-1 / (sr * 0.05)), shDecay = Math.exp(-1 / (sr * 0.03)), mbDecay = Math.exp(-1 / (sr * 0.9));
    const rng = this.rng;
    for (let i = 0; i < frames; i++) {
      this.gain += (target - this.gain) * 0.00006;
      this.sExp += (this.explore - this.sExp) * 0.00002;
      this.sTen += (this.tension - this.sTen) * (this.tension > this.sTen ? 0.0002 : 0.00003);
      this.sHome += (this.home - this.sHome) * 0.00004;
      if (this.sampleInStep === 0) { this.step++; this.onStep(this.step); }
      if (++this.sampleInStep >= this.stepLen) this.sampleInStep = 0;
      let l = 0, r = 0;
      this.drCur += (this.drF - this.drCur) * 0.0003;
      this.drP1 += this.drCur * inv; if (this.drP1 >= 1) this.drP1 -= 1;
      this.drP2 += this.drCur * 1.004 * inv; if (this.drP2 >= 1) this.drP2 -= 1;
      this.drP3 += this.drCur * 0.5 * inv; if (this.drP3 >= 1) this.drP3 -= 1;
      const saw = (this.drP1 * 2 - 1) + (this.drP2 * 2 - 1) + Math.sin(this.drP3 * TAU) * 1.2;
      this.drLP += (saw - this.drLP) * 0.012; this.drLP2 += (this.drLP - this.drLP2) * 0.012;
      const drone = this.drLP2 * 0.09 * (0.8 + 0.2 * Math.sin(this.step * 0.05));
      l += drone; r += drone;
      for (let v = 0; v < 10; v++) {
        const e = this.pnE[v];
        if (e <= 0.0004) continue;
        this.pnP[v] += this.pnF[v] * inv; if (this.pnP[v] >= 1) this.pnP[v] -= 1;
        const p = this.pnP[v] * TAU;
        const partials = Math.sin(p) + Math.sin(2 * p) * 0.38 * e + Math.sin(3 * p) * 0.16 * e * e + Math.sin(4.02 * p) * 0.06 * e;
        this.pnHam[v] *= 0.992;
        const s = (partials * e + rng.next() * this.pnHam[v] * 0.08) * this.pnV[v] * 0.2;
        this.pnE[v] = e * pnDecay;
        const a = (this.pnPan[v] + 1) * Math.PI / 4;
        l += s * Math.cos(a) * 1.414; r += s * Math.sin(a) * 1.414;
      }
      const ksMix = Math.max(this.sExp, this.sTen);
      for (let v = 0; v < 6; v++) {
        if (this.ksAmp[v] <= 0.001) continue;
        const len = this.ksLen[v], b = this.ksBuf[v], j = this.ksIdx[v], j2 = (j + 1) % len;
        const out = b[j];
        b[j] = (out + b[j2]) * 0.5 * 0.994;
        this.ksIdx[v] = j2;
        const s = out * this.ksAmp[v] * 0.5 * ksMix;
        this.ksAmp[v] *= 0.99997;
        l += s * 0.9; r += s * 1.1;
      }
      const nz = rng.next();
      if (this.shEnv > 0.001) {
        this.shEnv *= shDecay; this.shLP += (nz - this.shLP) * 0.5;
        const h = (nz - this.shLP) * this.shEnv * this.shVel * 0.035 * ksMix;
        l += h * 1.2; r += h * 0.8;
      }
      if (this.tomEnv > 0.001) {
        this.tomEnv *= tomDecay; this.tomPE *= tomPD;
        this.tomP += (52 + 70 * this.tomPE) * inv; if (this.tomP >= 1) this.tomP -= 1;
        const t = (Math.sin(this.tomP * TAU) + nz * 0.15 * this.tomPE) * this.tomEnv * 0.45 * this.sTen;
        l += t; r += t;
      }
      if (this.sTen > 0.01) {
        this.stTrem += 11 * inv; if (this.stTrem >= 1) this.stTrem -= 1;
        let sw = 0;
        for (let k = 0; k < 2; k++) { this.stP[k] += this.stF[k] * inv; if (this.stP[k] >= 1) this.stP[k] -= 1; sw += this.stP[k] * 2 - 1; }
        this.stLP += (sw - this.stLP) * 0.08;
        const s = this.stLP * (0.55 + 0.45 * Math.sin(this.stTrem * TAU)) * 0.05 * this.sTen * this.sTen;
        l += s * 0.8; r += s * 1.2;
      }
      if (this.mbE > 0.001) {
        this.mbE *= mbDecay;
        this.mbP += this.mbF * inv; if (this.mbP >= 1) this.mbP -= 1;
        this.mbM += this.mbF * 5.02 * inv; if (this.mbM >= 1) this.mbM -= 1;
        const s = Math.sin(this.mbP * TAU + Math.sin(this.mbM * TAU) * this.mbE * 0.8) * this.mbE * 0.06 * this.sHome;
        l += s * 1.1; r += s * 0.9;
      }
      L[i] = softClip(l * 1.3) * this.gain; R[i] = softClip(r * 1.3) * this.gain;
    }
  }
}

// ---------------- one-shot synthesis ----------------
function buildBuffers(ctx) {
  const sr = ctx.sampleRate;
  const buffers = {}, variants = {};
  const n = new Noise32(12345);
  const make = (dur, gen) => {
    const frames = Math.floor(dur * sr);
    const b = ctx.createBuffer(2, frames, sr);
    const L = b.getChannelData(0), R = b.getChannelData(1);
    for (let i = 0; i < frames; i++) { const o = gen(i / sr); L[i] = o[0]; R[i] = o[1]; }
    let peak = 0;
    for (let i = 0; i < frames; i++) peak = Math.max(peak, Math.abs(L[i]), Math.abs(R[i]));
    if (peak > 0.9) { const g = 0.9 / peak; for (let i = 0; i < frames; i++) { L[i] *= g; R[i] *= g; } }
    const fade = Math.min(frames, Math.floor(0.006 * sr));
    for (let k = 0; k < fade; k++) { const g = k / fade; L[frames - 1 - k] *= g; R[frames - 1 - k] *= g; }
    return b;
  };
  const set = (name, count, gen) => { variants[name] = count; for (let i = 0; i < count; i++) buffers[name + '_' + i] = gen(i); };
  const mono = s => [s, s];

  const clawTicks = (seed, count, bright, ring) => {
    const r = new Noise32(seed * 7919 + 13), times = [], freqs = [];
    for (let k = 0; k < count; k++) { const u1 = r.next() * 0.5 + 0.5, u2 = r.next() * 0.5 + 0.5; times.push(k * (0.006 + u1 * 0.008)); freqs.push(bright * (0.8 + u2 * 0.5)); }
    let hp = 0;
    return make(0.06, t => {
      let s = 0;
      times.forEach((t0, k) => { if (t >= t0) { const dt = t - t0; s += Math.sin(TAU * freqs[k] * dt) * Math.exp(-dt * 900) * 0.5 + Math.sin(TAU * freqs[k] * 1.7 * dt) * Math.exp(-dt * 300) * ring; } });
      const x = n.next() * Math.exp(-t * 400) * 0.25; hp += (x - hp) * 0.3; s += x - hp;
      return mono(s * 0.6);
    });
  };
  set('step_hard', 5, i => clawTicks(i, 2 + i % 2, 4200, 0.05));
  set('step_metal', 4, i => clawTicks(i + 20, 2 + i % 2, 3100, 0.25));
  set('step_wood', 4, i => clawTicks(i + 40, 2, 1900, 0.02));
  set('step_soft', 4, i => { let lp = 0; const r = new Noise32(900 + i); return make(0.05, t => { lp += (r.next() - lp) * 0.08; return mono(lp * Math.exp(-t * 90) * 0.5); }); });
  set('step_card', 3, i => { const r = new Noise32(700 + i); let hp = 0; return make(0.09, t => { const x = r.next(); hp += (x - hp) * 0.2; const cr = r.next() > 0.8 ? 1 : 0.2; return mono((x - hp) * cr * Math.exp(-t * 50) * 0.4); }); });
  set('squeak', 3, i => {
    const base = 4200 + i * 500; let ph = 0;
    return make(0.26, t => {
      const c1 = t < 0.09 ? Math.sin(t / 0.09 * Math.PI) : 0, t2 = t - 0.12, c2 = t2 > 0 && t2 < 0.11 ? Math.sin(t2 / 0.11 * Math.PI) : 0;
      const f = base * (1 + 0.25 * Math.sin(t * 70)) * (t < 0.1 ? 1 + t * 3 : 1.2 - t2 * 1.5);
      ph += f / sr;
      return mono(Math.sin(ph * TAU) * (c1 + c2 * 0.8) * 0.28);
    });
  });
  { let ph = 0; buffers.squeal = make(0.5, t => { const f = 3800 + 1400 * Math.sin(t * 30) + 800 * t; ph += f / sr; const env = smoothstep(0, 0.02, t) * (1 - smoothstep(0.35, 0.5, t)); return mono((Math.sin(ph * TAU) + 0.3 * Math.sin(ph * TAU * 2)) * env * 0.35); }); }
  set('crunch', 4, i => { const r = new Noise32(300 + i); let hp = 0, grain = 0; return make(0.2, t => { if (r.next() > 0.985) grain = 1; grain *= 0.994; const x = r.next(); hp += (x - hp) * 0.25; return mono((x - hp) * grain * 0.5 * (1 - smoothstep(0.12, 0.2, t))); }); });
  set('nibble', 4, i => { const r = new Noise32(500 + i); let lp = 0; return make(0.16, t => { lp += (r.next() - lp) * 0.15; const pulse = Math.max(0, Math.sin(t * 45 + i)); return mono(lp * pulse * 0.5 * (1 - smoothstep(0.1, 0.16, t))); }); });
  buffers.pickup = make(0.18, t => mono(n.next() * Math.exp(-t * 30) * 0.15 + Math.sin(TAU * 1800 * t) * Math.exp(-t * 60) * 0.1));
  buffers.drop = make(0.12, t => mono(Math.sin(TAU * 320 * t) * Math.exp(-t * 40) * 0.2 + n.next() * Math.exp(-t * 70) * 0.1));
  const bell = (t, f) => t <= 0 ? 0 : (Math.sin(TAU * f * t) * Math.exp(-t * 3) + Math.sin(TAU * f * 2.76 * t) * 0.3 * Math.exp(-t * 6) + Math.sin(TAU * f * 5.4 * t) * 0.1 * Math.exp(-t * 10)) * 0.2;
  buffers.stash = make(1.4, t => { const a = bell(t, 1174.7), b = bell(t - 0.09, 1568); return [a + b * 0.7, a * 0.7 + b]; });
  buffers.dawn = make(4.0, t => {
    let l = 0, r = 0;
    [587.3, 698.5, 880, 1046.5, 1174.7, 1396.9].forEach((f, i) => { const v = bell(t - i * 0.22, f); l += v * (i % 2 === 0 ? 1 : 0.6); r += v * (i % 2 === 0 ? 0.6 : 1); });
    return [l * 0.7, r * 0.7];
  });
  buffers.blip = make(0.12, t => mono(Math.sin(TAU * (t < 0.05 ? 880 : 1320) * t) * Math.exp(-t * 18) * 0.2));
  { let w = 0; buffers.jump = make(0.14, t => { w += (n.next() - w) * (0.05 + t * 2); return mono(w * smoothstep(0, 0.03, t) * (1 - smoothstep(0.06, 0.14, t)) * 0.5); }); }
  buffers.land = make(0.12, t => mono(Math.sin(TAU * 180 * t) * Math.exp(-t * 60) * 0.25 + n.next() * Math.exp(-t * 120) * 0.12));
  set('scratch', 4, i => { const r = new Noise32(1100 + i); let hp = 0; return make(0.09, t => { const x = r.next(); hp += (x - hp) * 0.35; const bursts = Math.max(0, Math.sin(t * 180 + i)) * Math.exp(-t * 25); return mono((x - hp) * bursts * 0.4); }); });
  const catVoice = (dur, f0, f1, f2, amp, breath) => {
    let ph = 0; const r1 = new Reso(), r2 = new Reso(), r3 = new Reso(), rr = new Noise32(4242);
    return make(dur, t => {
      const k = t / dur;
      ph += f0(k) / sr; if (ph >= 1) ph -= 1;
      const glot = Math.pow(Math.max(0, Math.sin(ph * Math.PI)), 3) * 2 - 0.5 + rr.next() * breath;
      const a = r1.run(glot, f1(k), 5, sr) + r2.run(glot, f2(k), 7, sr) * 0.7 + r3.run(glot, 3400, 9, sr) * 0.2;
      const env = smoothstep(0, 0.08, k) * (1 - smoothstep(0.75, 1, k));
      const s = a * env * amp;
      return [s, s * 0.95];
    });
  };
  set('meow', 2, i => { const hi = i === 0 ? 1 : 1.15; return catVoice(0.85, k => (480 + 320 * Math.sin(Math.min(1, k * 1.4) * Math.PI) - 60 * k) * hi, k => 550 + 600 * Math.sin(Math.min(1, k * 1.2) * Math.PI), k => 1800 - 500 * k, 0.16, 0.15); });
  {
    const v = catVoice(0.32, k => 380 + 260 * k, () => 650, k => 1500 + 400 * k, 0.15, 0.2);
    for (let c = 0; c < 2; c++) { const d = v.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] *= 0.5 + 0.5 * Math.sin(i / sr * TAU * 28); }
    buffers.mrrp = v;
  }
  buffers.chatter = make(0.7, t => {
    const clicks = (t * 16) % 1, tone = Math.sin(TAU * (900 + 200 * Math.sin(t * 9)) * t) * 0.08;
    const c = clicks < 0.1 ? n.next() * 0.35 : 0, env = smoothstep(0, 0.05, t) * (1 - smoothstep(0.55, 0.7, t));
    return mono((c + tone * (clicks < 0.5 ? 1 : 0.3)) * env);
  });
  { let lp = 0; const hr = new Reso(); buffers.hiss = make(1.0, t => { const x = n.next(); lp += (x - lp) * 0.4; const hp = x - lp; const res = hr.run(hp, 4800, 2, sr) * 0.6; const env = smoothstep(0, 0.04, t) * (1 - smoothstep(0.6, 1.0, t)) * (0.85 + 0.15 * Math.sin(t * 60)); return mono((hp * 0.35 + res) * env * 0.7); }); }
  { let lp = 0; buffers.pounce = make(0.4, t => { lp += (n.next() - lp) * (0.03 + t * 0.3); const wh = lp * smoothstep(0, 0.1, t) * (1 - smoothstep(0.2, 0.3, t)) * 1.4; const tt = t - 0.28; const th = tt > 0 ? Math.sin(TAU * 70 * tt) * Math.exp(-tt * 25) * 0.7 : 0; return [wh + th, wh * 0.9 + th]; }); }
  buffers.catland = make(0.25, t => mono(Math.sin(TAU * 65 * t) * Math.exp(-t * 22) * 0.5 + n.next() * Math.exp(-t * 60) * 0.1));
  { let lp = 0; buffers.swipe = make(0.3, t => { lp += (n.next() - lp) * 0.25; const scr = (n.next() - lp) * (t > 0.08 && t < 0.2 ? 1 : 0) * 0.4; const wh = lp * smoothstep(0, 0.05, t) * (1 - smoothstep(0.08, 0.15, t)); const ring = Math.sin(TAU * 2700 * t) * (t > 0.1 ? Math.exp(-(t - 0.1) * 30) : 0) * 0.06; return [scr + wh + ring, scr + wh * 0.9 + ring]; }); }
  buffers.snap = make(0.7, t => {
    const crack = n.next() * Math.exp(-t * 250) * 1.2;
    const wood = Math.sin(TAU * 820 * t) * Math.exp(-t * 40) * 0.5 + Math.sin(TAU * 1930 * t) * Math.exp(-t * 60) * 0.3;
    const spring = Math.sin(TAU * 3150 * t + Math.sin(TAU * 7 * t)) * Math.exp(-t * 7) * 0.12;
    const s = crack + wood + spring; return [s, s * 0.95];
  });
  const breakage = (seed, bright, dur) => {
    const r = new Noise32(seed), pings = [];
    for (let i = 0; i < 40; i++) pings.push([(r.next() * 0.5 + 0.5) * 0.6, bright * (0.6 + (r.next() * 0.5 + 0.5)), 0.2 + (r.next() * 0.5 + 0.5) * 0.5]);
    let hp = 0;
    return make(dur, t => {
      const x = r.next(); hp += (x - hp) * 0.2;
      let s = (x - hp) * Math.exp(-t * 18) * 0.8 + Math.sin(TAU * 90 * t) * Math.exp(-t * 30) * 0.6;
      for (const [t0, f, a] of pings) if (t > t0) { const dt = t - t0; s += Math.sin(TAU * f * dt) * Math.exp(-dt * 35) * a * 0.18; }
      return [s, s * 0.9];
    });
  };
  buffers.shatter = breakage(77, 2800, 1.2);
  buffers.glassbreak = breakage(99, 5200, 1.4);
  buffers.clatter = make(1.0, t => {
    let s = 0;
    [0.0, 0.14, 0.24, 0.31, 0.36].forEach((t0, i) => { if (t > t0) { const dt = t - t0, a = 0.5 / (i + 1); s += (Math.sin(TAU * 2350 * dt) + Math.sin(TAU * 3920 * dt) * 0.6 + Math.sin(TAU * 6100 * dt) * 0.3) * Math.exp(-dt * 18) * a * 0.3; } });
    return mono(s);
  });
  buffers.tip = make(0.18, t => mono(Math.sin(TAU * 500 * t) * Math.exp(-t * 40) * 0.2 + n.next() * Math.exp(-t * 80) * 0.08));
  set('footfall', 3, i => {
    let lp = 0; const r = new Noise32(1300 + i);
    return make(0.5, t => {
      lp += (r.next() - lp) * 0.03;
      const thud = Math.sin(TAU * (55 + i * 6) * t) * Math.exp(-t * 14) * 0.9;
      const creak = i === 1 ? Math.sin(TAU * (300 + 120 * t) * t) * 0.05 * smoothstep(0.05, 0.1, t) * (1 - smoothstep(0.2, 0.4, t)) : 0;
      return mono(thud + lp * Math.exp(-t * 10) * 1.5 + creak);
    });
  });
  buffers.switch = make(0.08, t => mono((n.next() * 0.5 + Math.sin(TAU * 1600 * t)) * Math.exp(-t * 160) * 0.5));
  buffers.fridgeOpen = make(1.2, t => {
    let s = (t < 0.06 ? n.next() * (1 - t / 0.06) * 0.4 : 0) + Math.sin(TAU * 120 * t) * Math.exp(-t * 20) * 0.3;
    for (const t0 of [0.35, 0.42, 0.6]) if (t > t0) { const dt = t - t0; s += (Math.sin(TAU * 2100 * dt) + Math.sin(TAU * 3300 * dt) * 0.5) * Math.exp(-dt * 30) * 0.08; }
    return mono(s);
  });
  buffers.fridgeClose = make(0.6, t => mono(Math.sin(TAU * 70 * t) * Math.exp(-t * 18) * 0.8 + n.next() * Math.exp(-t * 40) * 0.3));
  buffers.bottles = make(0.9, t => {
    let s = 0; const fs = [2200, 2750, 1900, 3100, 2400];
    [0.0, 0.07, 0.2, 0.26, 0.45].forEach((t0, i) => { if (t > t0) { const dt = t - t0; s += Math.sin(TAU * fs[i] * dt) * Math.exp(-dt * 25) * 0.1; } });
    return mono(s);
  });
  { let lp = 0; buffers.stomp = make(1.2, t => { lp += (n.next() - lp) * 0.05; const boom = Math.sin(TAU * (48 - 10 * Math.min(t, 1)) * t) * Math.exp(-t * 6) * 1.2; return mono(boom + lp * Math.exp(-t * 8) * 2); }); }
  buffers.caught = make(2.5, t => { let s = 0; for (const f of [55, 58.3, 82.4, 87.3, 116.5]) s += Math.sin(TAU * f * t) * 0.14; s *= Math.exp(-t * 1.4); s += n.next() * Math.exp(-t * 12) * 0.3; return mono(s); });
  buffers.drip = make(0.25, t => { const f = 1100 + 1400 * Math.min(1, t * 22); return mono(Math.sin(TAU * f * t) * Math.exp(-t * 45) * 0.25 + n.next() * Math.exp(-t * 200) * 0.06); });
  return { buffers, variants };
}

function impulse(ctx, dur, decay) {
  const len = Math.floor(ctx.sampleRate * dur), b = ctx.createBuffer(2, len, ctx.sampleRate), r = new Noise32(777);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < len; i++) d[i] = r.next() * Math.pow(1 - i / len, decay); }
  return b;
}

export class AudioSystem {
  constructor(muted) {
    this.muted = muted;
    this.ctx = null; this.running = false;
    // parameter targets live here before the context exists
    this.ambient = new AmbientSynth(48000);
    this.music = new MusicSynth(48000);
  }
  // Must be called from a user gesture (iOS autoplay rule).
  start() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const ctx = this.ctx = new AC();
    const sr = ctx.sampleRate;
    const amb = new AmbientSynth(sr), mus = new MusicSynth(sr);
    for (const k of ['fridgeGain', 'fridgePan', 'clockGain', 'clockPan', 'windGain', 'windPan', 'purrGain', 'purrPan', 'heart', 'heartRate', 'buzz', 'tvGain', 'tvPan', 'master', 'underStove']) amb[k] = this.ambient[k];
    mus.enabled = this.music.enabled;
    this.ambient = amb; this.music = mus;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.9;
    this.master.connect(ctx.destination);
    // sfx -> small room
    this.sfx = ctx.createGain();
    const room = ctx.createConvolver(); room.buffer = impulse(ctx, 0.35, 3);
    const roomWet = ctx.createGain(); roomWet.gain.value = 0.14;
    this.sfx.connect(this.master); this.sfx.connect(room); room.connect(roomWet); roomWet.connect(this.master);
    // music -> delay -> hall
    const musicIn = ctx.createGain();
    const delay = ctx.createDelay(2); delay.delayTime.value = 60 / 76 * 0.75;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 2600;
    const dWet = ctx.createGain(); dWet.gain.value = 0.14;
    musicIn.connect(delay); delay.connect(lp); lp.connect(fb); fb.connect(delay); lp.connect(dWet);
    const hall = ctx.createConvolver(); hall.buffer = impulse(ctx, 2.6, 2.2);
    const hWet = ctx.createGain(); hWet.gain.value = 0.34;
    const dry = ctx.createGain(); dry.gain.value = 0.85;
    musicIn.connect(dry); dWet.connect(dry); dry.connect(this.master);
    musicIn.connect(hall); dWet.connect(hall); hall.connect(hWet); hWet.connect(this.master);
    const sp = (fn, dest) => {
      const node = ctx.createScriptProcessor(4096, 0, 2);
      node.onaudioprocess = e => fn(e.outputBuffer.getChannelData(0), e.outputBuffer.getChannelData(1));
      node.connect(dest);
      return node;
    };
    this.ambNode = sp((L, R) => amb.render(L, R), this.master);
    this.musNode = sp((L, R) => mus.render(L, R), musicIn);
    const built = buildBuffers(ctx);
    this.buffers = built.buffers; this.variants = built.variants;
    // iOS: play a silent buffer inside the gesture to unlock
    const s = ctx.createBufferSource(); s.buffer = ctx.createBuffer(1, 1, sr); s.connect(ctx.destination); s.start(0);
    if (ctx.state !== 'running') ctx.resume();
    this.running = true;
  }
  setMuted(m) { this.muted = m; if (this.master) this.master.gain.value = m ? 0 : 0.9; }
  play(name, volume = 1, pan = 0) {
    if (!this.running || this.muted) return;
    let key = name;
    if (this.variants[name]) key = name + '_' + Math.floor(Math.random() * this.variants[name]);
    const buf = this.buffers[key];
    if (!buf) return;
    const v = Math.max(0, Math.min(1.5, volume));
    if (v <= 0.003) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = buf;
    const g = ctx.createGain(); g.gain.value = v;
    src.connect(g);
    if (ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = Math.max(-1, Math.min(1, pan)); g.connect(p); p.connect(this.sfx); }
    else g.connect(this.sfx);
    src.start();
  }
  say(text, pitch = 1, rate = 0.55) {
    if (this.muted || !this.running || !window.speechSynthesis) return;
    try {
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'en-US'; u.rate = rate / 0.5; u.pitch = pitch; u.volume = 0.9;
      speechSynthesis.speak(u);
    } catch (e) { /* speech unavailable */ }
  }
}
