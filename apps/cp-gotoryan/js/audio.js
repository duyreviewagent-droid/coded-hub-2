// All sound: synthesized effects (with recorded footsteps), procedural music for every world built around
// one melody ("Ryan's theme"), world ambience, and the voice lines you record yourself.
let analyser = null, abuf = null, peakHold = 0;
let ctx = null, master, comp, sfxBus, musicBus, voiceBus, ambBus, reverb, revSend, musicRev;
let vol = { music: 0.6, sfx: 1, voice: 1 };
const steps = [];
let listener = { x: 0, y: 0, z: 0, yaw: 0 };
export const state = { ok: false };

export function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  comp = ctx.createDynamicsCompressor(); comp.threshold.value = -16; comp.knee.value = 10; comp.ratio.value = 3.5; comp.attack.value = 0.004; comp.release.value = 0.2;
  const makeup = ctx.createGain(); makeup.gain.value = 1.9;
  const lim = ctx.createDynamicsCompressor(); lim.threshold.value = -2; lim.knee.value = 0; lim.ratio.value = 20; lim.attack.value = 0.001; lim.release.value = 0.08;
  master = ctx.createGain(); master.gain.value = 1;
  master.connect(comp); comp.connect(makeup); makeup.connect(lim); lim.connect(ctx.destination);
  analyser = ctx.createAnalyser(); analyser.fftSize = 2048; lim.connect(analyser);
  sfxBus = ctx.createGain(); musicBus = ctx.createGain(); voiceBus = ctx.createGain(); ambBus = ctx.createGain();
  sfxBus.connect(master); musicBus.connect(master); voiceBus.connect(master); ambBus.connect(sfxBus);
  reverb = ctx.createConvolver(); reverb.buffer = makeIR(2.2, 2.6); revSend = ctx.createGain(); revSend.gain.value = 0.25; revSend.connect(reverb); reverb.connect(master);
  musicRev = ctx.createConvolver(); musicRev.buffer = makeIR(3.2, 2.2); const mr = ctx.createGain(); mr.gain.value = 0.55; musicRev.connect(mr); mr.connect(musicBus);
  setVolumes(vol);
  for (let i = 0; i < 5; i++) fetch(`sounds/step${i}.wav`).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)).then(b => { steps[i] = b; }).catch(() => { });
  state.ok = true;
}
export function setVolumes(v) { Object.assign(vol, v); if (!ctx) return; musicBus.gain.value = vol.music * 0.55; sfxBus.gain.value = vol.sfx; voiceBus.gain.value = vol.voice * 1.1; }
export function resume() { if (ctx && ctx.state === 'suspended') ctx.resume(); }
export function setListener(x, y, z, yaw) { listener = { x, y, z, yaw }; }
export function level() { if (!analyser) return { rms: 0, peak: 0 }; abuf = abuf || new Float32Array(analyser.fftSize); analyser.getFloatTimeDomainData(abuf); let s = 0, p = 0; for (const v of abuf) { s += v * v; p = Math.max(p, Math.abs(v)); } peakHold = Math.max(p, peakHold * 0.97); return { rms: Math.sqrt(s / abuf.length), peak: peakHold, state: ctx.state }; }
function makeIR(sec, decay) {
  const n = Math.floor(ctx.sampleRate * sec), b = ctx.createBuffer(2, n, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
  return b;
}
let noiseBuf = null;
function noise() { if (noiseBuf) return noiseBuf; const n = ctx.sampleRate * 2; noiseBuf = ctx.createBuffer(1, n, ctx.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < n; i++) d[i] = Math.random() * 2 - 1; return noiseBuf; }

// ------------------------------------------------------------ building blocks
// where a sound sits: returns {out, gain} routed to the sfx bus with pan + distance
function spot(at, g = 1, rev = 0.2) {
  const gn = ctx.createGain(); let level = g;
  const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
  if (at) {
    const dx = at.x - listener.x, dz = at.z - listener.z, dy = (at.y || 0) - listener.y, d = Math.hypot(dx, dy, dz);
    level *= 1 / (1 + Math.max(0, d - 6) * 0.06);
    const a = Math.atan2(dx, dz) - listener.yaw; if (pan) pan.pan.value = Math.max(-0.8, Math.min(0.8, -Math.sin(a) * Math.min(1, d / 8)));
  }
  gn.gain.value = level;
  if (pan) { gn.connect(pan); pan.connect(sfxBus); if (rev > 0) { const r = ctx.createGain(); r.gain.value = rev; pan.connect(r); r.connect(revSend); } }
  else gn.connect(sfxBus);
  return gn;
}
function env(g, t, a, peak, d, end = 0.0001) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(end, t + a + d); }
function osc(type, f, t, dur, out, peak = 0.3, a = 0.005, f2 = null) {
  const o = ctx.createOscillator(), g = ctx.createGain(); o.type = type; o.frequency.setValueAtTime(f, t); if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
  env(g, t, a, peak, dur); o.connect(g); g.connect(out); o.start(t); o.stop(t + a + dur + 0.05);
}
function nz(t, dur, out, peak = 0.3, type = 'bandpass', f = 1000, q = 1, f2 = null, a = 0.003) {
  const s = ctx.createBufferSource(); s.buffer = noise(); s.playbackRate.value = 0.8 + Math.random() * 0.4;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.setValueAtTime(f, t); if (f2) fl.frequency.exponentialRampToValueAtTime(f2, t + dur); fl.Q.value = q;
  const g = ctx.createGain(); env(g, t, a, peak, dur);
  s.connect(fl); fl.connect(g); g.connect(out); s.start(t, Math.random() * 1.5); s.stop(t + a + dur + 0.05);
}
function sample(buf, t, out, rate = 1, gain = 1, filt = null) {
  if (!buf) return;
  const s = ctx.createBufferSource(); s.buffer = buf; s.playbackRate.value = rate;
  const g = ctx.createGain(); g.gain.value = gain;
  if (filt) { const f = ctx.createBiquadFilter(); f.type = filt[0]; f.frequency.value = filt[1]; f.Q.value = filt[2] || 0.7; s.connect(f); f.connect(g); } else s.connect(g);
  g.connect(out); s.start(t);
}

// ------------------------------------------------------------ effects
export function sfx(name, o = {}) {
  if (!ctx) return;
  const t = ctx.currentTime + 0.005, at = o.at || null;
  const S = SFX[name]; if (S) S(t, at, o); else SFX.click(t, at, o);
}
const SFX = {
  click(t, at) { const out = spot(at, 0.3); osc('triangle', 900, t, 0.05, out, 0.3); },
  note(t, at, o) { const out = spot(at, 0.75, 0.5); const f = 440 * Math.pow(2, ((o.midi || 60) - 69) / 12); for (const [r, a, d] of [[1, 0.5, 1.2], [4, 0.12, 0.25], [10, 0.04, 0.08]]) osc('sine', f * r, t, d, out, a, 0.002); nz(t, 0.02, out, 0.15, 'bandpass', f * 3, 2); },
  kick(t, at, o) { const out = spot(at, o.soft ? 0.3 : 0.55, 0.2); if (o.kind === 'marble') { osc('sine', 2400, t, 0.06, out, 0.15); osc('sine', 3700, t, 0.05, out, 0.08); } else { osc('sine', 160, t, 0.12, out, 0.4, 0.002, 90); nz(t, 0.05, out, 0.2, 'bandpass', 700, 1); } },
  windup(t, at) { const out = spot(at, 0.5, 0.2); for (let i = 0; i < 9; i++) osc('square', 2600 + (i % 2) * 300, t + i * 0.06, 0.012, out, 0.08); },
  lever(t, at) { const out = spot(at, 0.6, 0.25); osc('square', 300, t, 0.05, out, 0.12); nz(t, 0.25, out, 0.25, 'bandpass', 1200, 3, 600); SFX.thunk(t + 0.2, at); },
  gondola(t, at) { const out = spot(at, 0.6, 0.3); nz(t, 1.5, out, 0.15, 'bandpass', 500, 4, 900, 0.2); osc('sawtooth', 70, t, 1.5, out, 0.05, 0.3); },
  paper(t) { const out = spot(null, 0.5, 0.1); nz(t, 0.25, out, 0.3, 'highpass', 3000, 0.7, 6000); },
  type(t) { const out = spot(null, 0.08, 0.05); osc('square', 1800 + Math.random() * 300, t, 0.012, out, 0.06); },
  ui(t) { const out = spot(null, 0.35, 0.1); osc('sine', 660, t, 0.08, out, 0.3); osc('sine', 990, t + 0.04, 0.1, out, 0.2); },
  step(t, at, o) {
    const s = o.surface || 'wood', sz = o.size || 1, run = Math.min(1, (o.speed || 3) / 7);
    const out = spot(null, (0.35 + run * 0.35) * (sz < 0.6 ? 0.5 : sz > 1.5 ? 1.5 : 1), 0.12);
    const rate = (sz < 0.6 ? 1.6 : sz > 1.5 ? 0.6 : 1.1) * (0.92 + Math.random() * 0.16);
    const b = steps[Math.floor(Math.random() * 5)];
    if (s === 'wood') { sample(b, t, out, rate * 1.1, 0.8, ['lowpass', 2200, 1]); osc('sine', 140 * rate, t, 0.06, out, 0.25); }
    else if (s === 'metal') { sample(b, t, out, rate * 1.2, 0.6, ['highpass', 800]); osc('triangle', 1800 * rate, t, 0.08, out, 0.05); osc('sine', 2600 * rate, t, 0.12, out, 0.03); }
    else if (s === 'grass') { nz(t, 0.09, out, 0.25, 'highpass', 2500, 0.7); nz(t + 0.02, 0.06, out, 0.12, 'bandpass', 900, 1); }
    else if (s === 'snow') { nz(t, 0.14, out, 0.35, 'bandpass', 1800, 0.8, 900); nz(t + 0.03, 0.1, out, 0.15, 'lowpass', 600, 1); }
    else if (s === 'ice') { sample(b, t, out, rate * 1.4, 0.5, ['highpass', 1500]); osc('sine', 3200, t, 0.05, out, 0.03); }
    else if (s === 'cloth') { nz(t, 0.07, out, 0.18, 'lowpass', 900, 0.7); }
    else if (s === 'sand') { nz(t, 0.12, out, 0.25, 'bandpass', 2400, 0.6, 1200); }
    else { sample(b, t, out, rate, 0.9); }
  },
  jump(t, at, o) { const out = spot(null, 0.3, 0.1); nz(t, 0.18, out, 0.25, 'bandpass', o.second ? 1400 : 900, 1.2, o.second ? 2600 : 1600); if (o.second) nz(t + 0.05, 0.25, out, 0.2, 'bandpass', 600, 2, 1800); },
  land(t, at, o) { const k = Math.min(1, (o.impact || 5) / 25); const out = spot(null, 0.3 + k * 0.5, 0.15); SFX.step(t, null, { surface: o.surface, speed: 6 }); osc('sine', 110, t, 0.12 + k * 0.1, out, 0.25 + k * 0.4, 0.003, 50); nz(t, 0.1, out, 0.15 * k, 'lowpass', 500, 1); },
  dash(t, at, o) { const out = spot(null, 0.45, 0.1); nz(t, 0.28, out, 0.5, 'bandpass', 700, 0.8, 3200); },
  poundStart(t) { const out = spot(null, 0.35, 0.1); nz(t, 0.25, out, 0.3, 'bandpass', 2400, 1, 500); },
  pound(t, at, o) { const out = spot(null, 0.9, 0.4); osc('sine', 120, t, 0.35, out, 0.9, 0.002, 38); nz(t, 0.3, out, 0.5, 'lowpass', 900, 0.8, 200); SFX.step(t, null, { surface: o.surface, speed: 8 }); },
  climb(t) { const out = spot(null, 0.3, 0.1); nz(t, 0.12, out, 0.2, 'bandpass', 1200, 1); nz(t + 0.25, 0.1, out, 0.18, 'bandpass', 1000, 1); },
  swingGrab(t, at, o) { const out = spot(null, 0.5, 0.2); if (o.kind === 'vine') nz(t, 0.15, out, 0.35, 'bandpass', 1500, 2, 600); else { osc('triangle', 1200, t, 0.25, out, 0.15); osc('triangle', 1795, t, 0.3, out, 0.08); } },
  zip(t, at, o) { const out = spot(null, 0.45, 0.15); nz(t, 0.4, out, 0.3, 'bandpass', 800, 2, 3000); if (o.kind === 'magnet') osc('sawtooth', 110, t, 0.5, out, 0.06, 0.02, 220); },
  hurt(t) { const out = spot(null, 0.6, 0.15); osc('sawtooth', 220, t, 0.18, out, 0.15, 0.003, 120); nz(t, 0.15, out, 0.3, 'bandpass', 600, 1); },
  dead(t) { const out = spot(null, 0.6, 0.4); osc('sine', 440, t, 0.8, out, 0.2, 0.01, 110); },
  splash(t, at, o) { const out = spot(at, 0.6 * (o.big || 1), 0.25); nz(t, 0.45, out, 0.6, 'lowpass', 2500, 0.7, 500); nz(t + 0.05, 0.3, out, 0.25, 'highpass', 3000, 0.7); },
  bounce(t) { const out = spot(null, 0.5, 0.2); osc('sine', 180, t, 0.25, out, 0.4, 0.005, 520); },
  spring(t, at) { const out = spot(at, 0.6, 0.2); osc('triangle', 300, t, 0.35, out, 0.25, 0.003, 900); osc('sine', 1400, t, 0.4, out, 0.05, 0.003, 700); },
  boing(t, at) { SFX.spring(t, at); },
  creak(t, at) { const out = spot(at, 0.45, 0.3); osc('sawtooth', 90, t, 0.5, out, 0.05, 0.05, 70); nz(t, 0.5, out, 0.12, 'bandpass', 500, 8, 300); },
  crumble(t, at) { const out = spot(at, 0.6, 0.3); for (let i = 0; i < 6; i++) nz(t + i * 0.04, 0.12, out, 0.25, 'bandpass', 600 + Math.random() * 1500, 1.5); osc('sine', 80, t, 0.3, out, 0.3); },
  slam(t, at) { const out = spot(at, 1.0, 0.45); osc('sine', 90, t, 0.5, out, 0.9, 0.002, 30); nz(t, 0.4, out, 0.6, 'lowpass', 1500, 0.7, 150); nz(t, 0.08, out, 0.4, 'highpass', 3000, 1); },
  door(t, at) { const out = spot(at, 0.6, 0.3); nz(t, 1.1, out, 0.18, 'bandpass', 300, 3, 600, 0.1); osc('sawtooth', 60, t, 1, out, 0.04, 0.1); },
  drawbridge(t, at) { SFX.door(t, at); const out = spot(at, 0.6, 0.3); for (let i = 0; i < 10; i++) osc('square', 1800, t + i * 0.09, 0.02, out, 0.03); },
  button(t, at) { const out = spot(at, 0.7, 0.2); osc('square', 220, t, 0.06, out, 0.15); osc('sine', 880, t + 0.06, 0.25, out, 0.25); osc('sine', 1320, t + 0.12, 0.3, out, 0.2); },
  thunk(t, at) { const out = spot(at, 0.6, 0.2); osc('sine', 150, t, 0.15, out, 0.5, 0.002, 70); nz(t, 0.08, out, 0.25, 'lowpass', 800, 1); },
  thud(t, at) { SFX.thunk(t, at); },
  tick(t, at) { const out = spot(at, 0.35, 0.1); osc('square', 2400, t, 0.015, out, 0.12); },
  plateDown(t, at) { const out = spot(at, 0.5, 0.2); osc('sine', 200, t, 0.12, out, 0.4, 0.002, 120); osc('sine', 600, t + 0.05, 0.3, out, 0.15); },
  plateUp(t, at) { const out = spot(at, 0.4, 0.2); osc('sine', 300, t, 0.12, out, 0.25, 0.002, 500); },
  enemyHit(t, at) { const out = spot(at, 0.6, 0.2); osc('square', 300, t, 0.08, out, 0.12, 0.002, 150); nz(t, 0.1, out, 0.3, 'bandpass', 1600, 1); },
  enemyDie(t, at, o) { const out = spot(at, 0.7, 0.25); osc('square', 600, t, 0.3, out, 0.12, 0.002, 80); nz(t, 0.25, out, 0.3, 'bandpass', 1200, 1, 300); if (o.kind === 'tinbeetle' || o.kind === 'mouse') for (let i = 0; i < 5; i++) osc('triangle', 2000 + Math.random() * 2000, t + i * 0.05, 0.08, out, 0.05); },
  stomp(t, at) { const out = spot(at, 0.6, 0.2); osc('sine', 200, t, 0.12, out, 0.5, 0.002, 80); nz(t, 0.06, out, 0.3, 'bandpass', 900, 1); },
  squelch(t, at) { const out = spot(at, 0.6, 0.2); nz(t, 0.25, out, 0.4, 'lowpass', 900, 4, 300); osc('sine', 300, t, 0.2, out, 0.15, 0.003, 120); },
  splat(t, at) { SFX.squelch(t, at); },
  buzzUp(t, at, o) { const out = spot(at, 0.5, 0.2); osc('sawtooth', o.kind === 'wasp' ? 180 : 120, t, 0.6, out, 0.1, 0.05, o.kind === 'wasp' ? 320 : 200); },
  pop(t, at) { const out = spot(at, 0.6, 0.2); osc('sine', 500, t, 0.08, out, 0.4, 0.002, 150); nz(t, 0.06, out, 0.3, 'highpass', 1500, 1); },
  break(t, at, o) { const out = spot(at, 0.9, 0.35); for (let i = 0; i < 8; i++) nz(t + i * 0.025, 0.15, out, 0.3, 'bandpass', o.kind === 'metal' ? 3000 : 800 + Math.random() * 1200, 2); osc('sine', 100, t, 0.25, out, 0.5, 0.002, 50); },
  grow(t) { const out = spot(null, 0.5, 0.3); osc('sine', 200, t, 0.6, out, 0.25, 0.02, 600); osc('sine', 300, t + 0.05, 0.6, out, 0.12, 0.02, 900); nz(t, 0.5, out, 0.1, 'bandpass', 2000, 2, 6000); },
  shrink(t) { const out = spot(null, 0.5, 0.3); osc('sine', 900, t, 0.5, out, 0.25, 0.02, 300); nz(t, 0.4, out, 0.1, 'bandpass', 6000, 2, 1500); },
  scrape(t, at) { const out = spot(at, 0.5, 0.2); nz(t, 0.6, out, 0.2, 'bandpass', 2200, 6, 1400); },
  rewind(t, at) { const out = spot(at, 0.7, 0.4); for (let i = 0; i < 12; i++) osc('triangle', 1500 - i * 60, t + i * 0.06, 0.06, out, 0.08); osc('sine', 220, t, 1, out, 0.15, 0.3, 440); nz(t, 0.9, out, 0.12, 'bandpass', 3000, 2, 600); },
  freeze(t, at) { const out = spot(at, 0.6, 0.35); nz(t, 0.4, out, 0.3, 'highpass', 4000, 1); for (let i = 0; i < 5; i++) osc('sine', 2500 + i * 400, t + i * 0.03, 0.2, out, 0.05); },
  bell(t, at) { const out = spot(at, 0.8, 0.5); for (const [r, a] of [[1, 0.4], [2.76, 0.2], [5.4, 0.1], [8.93, 0.05]]) osc('sine', 520 * r, t, 2.5 / r, out, a, 0.002); },
  whoosh(t, at) { const out = spot(at, 0.5, 0.15); nz(t, 0.3, out, 0.35, 'bandpass', 500, 1, 2000); },
  jam(t, at) { const out = spot(at, 0.8, 0.3); osc('square', 140, t, 0.3, out, 0.15, 0.002, 60); nz(t, 0.2, out, 0.4, 'bandpass', 2500, 2); },
  unjam(t, at) { const out = spot(at, 0.5, 0.3); osc('sawtooth', 60, t, 0.4, out, 0.1, 0.05, 140); },
  ignite(t, at) { const out = spot(at, 0.6, 0.3); nz(t, 0.6, out, 0.35, 'bandpass', 1200, 0.7, 400, 0.05); },
  rumble(t, at) { const out = spot(at, 0.6, 0.3); osc('sine', 45, t, 0.35, out, 0.5, 0.05); nz(t, 0.3, out, 0.2, 'lowpass', 200, 1); },
  rumbleBig(t) { const out = spot(null, 0.9, 0.5); osc('sine', 40, t, 1.6, out, 0.7, 0.2); nz(t, 1.5, out, 0.4, 'lowpass', 300, 1, 120, 0.2); },
  crash(t, at) { SFX.slam(t, at); SFX.break(t + 0.05, at, {}); },
  throw(t) { const out = spot(null, 0.4, 0.1); nz(t, 0.16, out, 0.3, 'bandpass', 900, 1, 2600); },
  hammerHook(t) { const out = spot(null, 0.6, 0.25); osc('triangle', 1600, t, 0.3, out, 0.2); osc('triangle', 2390, t, 0.4, out, 0.1); },
  sapShot(t) { const out = spot(null, 0.5, 0.15); nz(t, 0.18, out, 0.4, 'lowpass', 700, 5, 1400); },
  matchStrike(t) { const out = spot(null, 0.6, 0.15); nz(t, 0.12, out, 0.4, 'highpass', 2500, 1); nz(t + 0.08, 0.4, out, 0.25, 'bandpass', 900, 0.6, 500); },
  hoseOn(t) { const out = spot(null, 0.3, 0.1); nz(t, 0.15, out, 0.2, 'highpass', 2000, 1); loop('hose', true); },
  hoseOff() { loop('hose', false); },
  whip(t) { const out = spot(null, 0.6, 0.2); nz(t, 0.12, out, 0.5, 'bandpass', 1200, 2, 4000); osc('triangle', 2000, t + 0.1, 0.05, out, 0.2); },
  magnetPull(t) { const out = spot(null, 0.5, 0.2); osc('sawtooth', 80, t, 0.5, out, 0.12, 0.02, 160); osc('sine', 600, t, 0.4, out, 0.1, 0.02, 900); },
  magnetFail(t) { const out = spot(null, 0.3, 0.1); osc('square', 180, t, 0.12, out, 0.08); },
  repel(t) { const out = spot(null, 0.7, 0.3); osc('sawtooth', 200, t, 0.4, out, 0.18, 0.003, 60); osc('sine', 120, t, 0.5, out, 0.5, 0.003, 300); nz(t, 0.3, out, 0.3, 'bandpass', 800, 1, 3000); },
  frostShot(t) { const out = spot(null, 0.5, 0.25); nz(t, 0.3, out, 0.3, 'highpass', 5000, 1); osc('sine', 3000, t, 0.3, out, 0.08, 0.003, 1800); },
  iceHit(t, at) { const out = spot(at, 0.5, 0.25); osc('sine', 3600, t, 0.2, out, 0.08); nz(t, 0.15, out, 0.25, 'highpass', 4000, 1); },
  snowHit(t, at) { const out = spot(at, 0.6, 0.2); nz(t, 0.2, out, 0.45, 'lowpass', 1200, 0.7); },
  grapple(t) { const out = spot(null, 0.6, 0.2); nz(t, 0.25, out, 0.4, 'bandpass', 1500, 2, 600); osc('triangle', 1700, t + 0.25, 0.15, out, 0.15); },
  umbrella(t) { const out = spot(null, 0.5, 0.15); nz(t, 0.2, out, 0.4, 'lowpass', 1500, 2, 400); },
  lanternOn(t) { const out = spot(null, 0.4, 0.2); nz(t, 0.25, out, 0.2, 'bandpass', 1500, 0.8, 600, 0.02); osc('sine', 300, t, 0.6, out, 0.05, 0.1); },
  lanternOff(t) { const out = spot(null, 0.3, 0.1); nz(t, 0.15, out, 0.2, 'lowpass', 900, 1); },
  rocketStart(t) { const out = spot(null, 0.6, 0.2); nz(t, 0.3, out, 0.4, 'lowpass', 2000, 0.7, 600); },
  nailIn(t, at) { const out = spot(at, 0.7, 0.25); osc('triangle', 1100, t, 0.08, out, 0.3); nz(t, 0.05, out, 0.3, 'bandpass', 2500, 1.5); osc('sine', 180, t, 0.1, out, 0.3, 0.002, 90); },
  clink(t, at) { const out = spot(at, 0.5, 0.25); osc('triangle', 2800, t, 0.12, out, 0.12); osc('triangle', 4100, t + 0.03, 0.1, out, 0.06); },
  fizzle(t, at) { const out = spot(at, 0.4, 0.15); nz(t, 0.3, out, 0.2, 'highpass', 3000, 1, 1500); },
  explode(t, at) { const out = spot(at, 1.4, 0.6); osc('sine', 70, t, 0.9, out, 1.0, 0.002, 25); nz(t, 1.0, out, 0.9, 'lowpass', 2500, 0.5, 120); nz(t, 0.12, out, 0.6, 'highpass', 2000, 0.7); },
  echo(t) { const out = spot(null, 0.5, 0.6); for (let i = 0; i < 4; i++) osc('sine', 660 * (1 + i * 0.5), t + i * 0.05, 0.6, out, 0.08); },
  swap(t) { const out = spot(null, 0.6, 0.5); osc('sine', 1320, t, 0.3, out, 0.2, 0.003, 330); osc('sine', 330, t + 0.1, 0.3, out, 0.2, 0.003, 1320); },
  vacuum(t, at, o) { const out = spot(at, 0.9, 0.3); nz(t, o.dur || 4, out, 0.4, 'bandpass', 900, 0.8, 1200, 0.3); osc('sawtooth', 110, t, o.dur || 4, out, 0.05, 0.3); },
  bossHit(t, at) { const out = spot(at, 1.1, 0.5); osc('square', 160, t, 0.4, out, 0.3, 0.002, 60); nz(t, 0.35, out, 0.6, 'lowpass', 2000, 0.7, 200); },
  bossDie(t, at) { const out = spot(at, 1.2, 0.7); for (let i = 0; i < 5; i++) { osc('sine', 80, t + i * 0.25, 0.6, out, 0.8, 0.002, 30); nz(t + i * 0.25, 0.5, out, 0.5, 'lowpass', 2000, 0.5, 150); } },
  bossTired(t, at) { const out = spot(at, 0.6, 0.4); osc('sawtooth', 300, t, 1.2, out, 0.08, 0.1, 80); },
  croak(t, at) { const out = spot(at, 1.0, 0.4); for (let i = 0; i < 3; i++) osc('sawtooth', 70, t + i * 0.12, 0.1, out, 0.4, 0.01, 55); },
  bossRoar(t, at) { const out = spot(at, 1.0, 0.5); osc('sawtooth', 90, t, 0.8, out, 0.3, 0.05, 60); nz(t, 0.8, out, 0.4, 'bandpass', 500, 1, 300, 0.05); },
  screech(t, at) { const out = spot(at, 0.9, 0.4); osc('sawtooth', 1500, t, 0.5, out, 0.12, 0.02, 900); osc('square', 2100, t, 0.4, out, 0.05, 0.02, 1300); },
  squawk(t, at) { const out = spot(at, 0.9, 0.4); for (let i = 0; i < 2; i++) osc('sawtooth', 900, t + i * 0.2, 0.15, out, 0.15, 0.01, 600); },
  summon(t, at) { const out = spot(at, 0.7, 0.4); osc('sine', 200, t, 0.6, out, 0.2, 0.05, 400); nz(t, 0.6, out, 0.15, 'bandpass', 1500, 3, 400); },
  cog(t) { const out = spot(null, 0.32, 0.2); const f = 1760 * Math.pow(2, (cogN++ % 5) / 12); osc('sine', f, t, 0.18, out, 0.25); osc('sine', f * 2, t, 0.1, out, 0.08); },
  photo(t) { const out = spot(null, 0.6, 0.6); [0, 4, 7, 12, 16].forEach((s, i) => osc('sine', 523 * Math.pow(2, s / 12), t + i * 0.08, 0.8, out, 0.18)); },
  checkpoint(t) { const out = spot(null, 0.55, 0.5); [0, 7, 12].forEach((s, i) => osc('triangle', 440 * Math.pow(2, s / 12), t + i * 0.1, 0.7, out, 0.2)); },
  finish(t) { const out = spot(null, 0.7, 0.7); [0, 4, 7, 11, 12, 16, 19, 24].forEach((s, i) => osc('sine', 392 * Math.pow(2, s / 12), t + i * 0.09, 1.4, out, 0.16)); },
  thunder(t) { const out = spot(null, 1.3, 0.8); nz(t, 0.15, out, 0.8, 'highpass', 1500, 0.7); nz(t + 0.05, 3.5, out, 0.9, 'lowpass', 400, 0.7, 60, 0.05); osc('sine', 40, t + 0.1, 3, out, 0.6, 0.2); },
  fall(t) { const out = spot(null, 0.5, 0.3); nz(t, 0.9, out, 0.25, 'bandpass', 500, 1, 2500, 0.2); },
};
let cogN = 0;

// ------------------------------------------------------------ continuous loops (hose, rocket, ambience)
const loops = {};
function makeLoop(name) {
  const g = ctx.createGain(); g.gain.value = 0; g.connect(name.startsWith('amb') ? ambBus : sfxBus);
  const src = ctx.createBufferSource(); src.buffer = noise(); src.loop = true;
  const f = ctx.createBiquadFilter();
  const L = { g, src, f, on: false, target: 0 };
  if (name === 'hose') { f.type = 'bandpass'; f.frequency.value = 3200; f.Q.value = 0.6; L.vol = 0.18; }
  else if (name === 'rocket') { f.type = 'lowpass'; f.frequency.value = 900; L.vol = 0.45; }
  else if (name === 'glide') { f.type = 'bandpass'; f.frequency.value = 600; f.Q.value = 0.5; L.vol = 0.12; }
  else if (name === 'ambRain') { f.type = 'highpass'; f.frequency.value = 1800; L.vol = 0.16; }
  else if (name === 'ambWind') { f.type = 'bandpass'; f.frequency.value = 400; f.Q.value = 0.7; L.vol = 0.08; }
  else if (name === 'ambSea') { f.type = 'lowpass'; f.frequency.value = 700; L.vol = 0.14; }
  else if (name === 'ambRoom') { f.type = 'lowpass'; f.frequency.value = 220; L.vol = 0.05; }
  src.connect(f); f.connect(g); src.start();
  loops[name] = L; return L;
}
export function loop(name, on, k = 1) {
  if (!ctx) return;
  const L = loops[name] || makeLoop(name);
  L.target = on ? L.vol * k : 0;
  L.g.gain.setTargetAtTime(L.target, ctx.currentTime, on ? 0.08 : 0.15);
}
// per-frame: things that wobble (sea swell, wind gusts), crickets, clock ticking
let ambT = 0, ambKind = null, nextBit = 0;
export function setAmbience(kind) { if (!ctx) return; ambKind = kind; for (const n of ['ambRain', 'ambWind', 'ambSea', 'ambRoom']) loop(n, false); const m = { workshop: ['ambRoom'], shed: ['ambRoom', 'ambWind'], garden: ['ambWind'], kitchen: ['ambRoom'], clocks: ['ambRoom'], toys: ['ambRoom'], snow: ['ambWind'], roofs: ['ambRain', 'ambWind'], lighthouse: ['ambSea', 'ambWind'], pier: ['ambSea'] }[kind] || []; for (const n of m) loop(n, true); }
export function tickAmbience(dt) {
  if (!ctx || !ambKind) return;
  ambT += dt;
  if (loops.ambSea && loops.ambSea.target > 0) loops.ambSea.g.gain.value = loops.ambSea.vol * (0.6 + 0.4 * Math.sin(ambT * 0.7) ** 2);
  if (loops.ambWind && loops.ambWind.target > 0) loops.ambWind.f.frequency.value = 300 + 250 * (0.5 + 0.5 * Math.sin(ambT * 0.23) * Math.sin(ambT * 0.61));
  nextBit -= dt;
  if (nextBit > 0) return;
  const t = ctx.currentTime;
  const out = spot(null, 0.12, 0.6);
  if (ambKind === 'garden') { for (let i = 0; i < 3; i++) osc('sine', 4400 + Math.random() * 300, t + i * 0.07, 0.04, out, 0.06); nextBit = 0.4 + Math.random() * 0.8; }
  else if (ambKind === 'clocks') { osc('square', 2600, t, 0.012, out, 0.1); osc('square', 1900, t + 0.5, 0.012, out, 0.08); nextBit = 1.0; }
  else if (ambKind === 'workshop' || ambKind === 'toys') { if (Math.random() < 0.3) osc('square', 3000, t, 0.01, out, 0.05); nextBit = 1 + Math.random() * 2; }
  else if (ambKind === 'kitchen') { osc('sine', 50, t, 2, out, 0.15, 0.5); nextBit = 2; }
  else if (ambKind === 'lighthouse' || ambKind === 'pier') { if (Math.random() < 0.25) { osc('sawtooth', 1100, t, 0.18, out, 0.05, 0.02, 800); osc('sawtooth', 1150, t + 0.25, 0.15, out, 0.04, 0.02, 850); } if (ambKind === 'lighthouse' && Math.random() < 0.08) { const fo = spot(null, 0.4, 0.8); osc('sawtooth', 98, t, 3, fo, 0.25, 0.4); osc('sawtooth', 99.5, t, 3, fo, 0.2, 0.4); } nextBit = 2 + Math.random() * 3; }
  else nextBit = 2;
}

// ------------------------------------------------------------ music
// Ryan's theme in scale degrees: [degree, beats]
const THEME = [[2, 1], [4, .5], [5, .5], [7, 1.5], [6, .5], [5, 1], [4, 1], [2, 2], [3, 1], [5, .5], [7, .5], [8, 1.5], [7, .5], [6, 1], [5, 1], [4, 2],
  [2, 1], [4, .5], [5, .5], [7, 1.5], [6, .5], [9, 1], [8, .5], [7, .5], [5, 2], [3, 1], [5, 1], [4, 1], [2, .5], [1, .5], [0, 4]];
const THEME_CHORDS = [0, 5, 3, 4, 0, 5, [3, 4], 0];
const B_CHORDS = { major: [5, 3, 0, 4, 5, 3, 1, 4], minor: [0, 5, 2, 6, 0, 3, 4, 4] };
const MODES = { major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10], dorian: [0, 2, 3, 5, 7, 9, 10], lydian: [0, 2, 4, 6, 7, 9, 11] };
// per world: key (midi of tonic), mode, tempo, meter, instruments
const STYLES = {
  title: { root: 60, mode: 'major', bpm: 72, lead: 'piano', acc: 'pianoArp', pad: 'strings', bass: 'cello', drums: null },
  workshop: { root: 60, mode: 'major', bpm: 84, lead: 'piano', acc: 'pianoArp', pad: 'strings', bass: 'cello', drums: 'brush' },
  shed: { root: 62, mode: 'dorian', bpm: 92, lead: 'guitar', acc: 'guitarPick', pad: 'strings', bass: 'pluckBass', drums: 'brush' },
  garden: { root: 67, mode: 'major', bpm: 100, lead: 'flute', acc: 'guitarPick', pad: 'strings', bass: 'pluckBass', drums: 'shaker' },
  kitchen: { root: 57, mode: 'minor', bpm: 104, lead: 'clarinet', acc: 'pizz', pad: 'strings', bass: 'pizzBass', drums: 'brush' },
  clocks: { root: 65, mode: 'lydian', bpm: 120, meter: 3, lead: 'musicbox', acc: 'pianoWaltz', pad: 'strings', bass: 'cello', drums: 'ticks' },
  toys: { root: 64, mode: 'major', bpm: 112, lead: 'celesta', acc: 'xylo', pad: 'strings', bass: 'pluckBass', drums: 'march' },
  snow: { root: 62, mode: 'major', bpm: 76, lead: 'celesta', acc: 'pianoArp', pad: 'strings', bass: 'cello', drums: 'sleigh' },
  roofs: { root: 55, mode: 'minor', bpm: 124, lead: 'strings', acc: 'ostinato', pad: 'strings', bass: 'cello', drums: 'toms' },
  lighthouse: { root: 58, mode: 'dorian', bpm: 70, lead: 'piano', acc: 'pianoArp', pad: 'strings', bass: 'cello', drums: null },
  pier: { root: 62, mode: 'major', bpm: 90, lead: 'strings', acc: 'pianoArp', pad: 'strings', bass: 'cello', drums: 'brush', big: true },
  boss: { root: 57, mode: 'minor', bpm: 140, lead: 'strings', acc: 'ostinato', pad: 'strings', bass: 'cello', drums: 'toms' },
  finale: { root: 62, mode: 'major', bpm: 76, lead: 'piano', acc: 'pianoArp', pad: 'strings', bass: 'cello', drums: null, big: true },
};
const M = { style: null, name: '', nextT: 0, bar: 0, beat: 0, part: 0, timer: null, intensity: 0, seed: 1, gain: null };
const mtof = m => 440 * Math.pow(2, (m - 69) / 12);
export function playMusic(name, intensity = 0) {
  if (!ctx) return;
  if (M.name === name) { M.intensity = intensity; return; }
  const old = M.gain;
  if (old) { old.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.6); setTimeout(() => old.disconnect(), 4000); }
  M.name = name; M.style = STYLES[name] || STYLES.workshop; M.intensity = intensity;
  M.gain = ctx.createGain(); M.gain.gain.value = 0.0001; M.gain.gain.setTargetAtTime(1, ctx.currentTime + 0.3, 0.8);
  M.gain.connect(musicBus); const rs = ctx.createGain(); rs.gain.value = 0.35; M.gain.connect(rs); rs.connect(musicRev);
  M.nextT = ctx.currentTime + 0.4; M.bar = 0; M.part = 0; M.seed = name.length * 977 + 3;
  if (!M.timer) M.timer = setInterval(schedule, 60);
}
export function setIntensity(k) { M.intensity = k; }
export function stopMusic() { if (M.gain) M.gain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.5); M.name = ''; }
function rnd() { M.seed = (M.seed * 16807) % 2147483647; return M.seed / 2147483647; }
function schedule() {
  if (!ctx || !M.name) return;
  while (M.nextT < ctx.currentTime + 0.25) { playBar(M.nextT); const st = M.style; const meter = st.meter || 4; M.nextT += meter * 60 / (st.bpm * (1 + M.intensity * 0.12)); M.bar++; }
}
function degToMidi(st, d, oct = 0) { const sc = MODES[st.mode]; const o = Math.floor(d / 7); const i = ((d % 7) + 7) % 7; return st.root + sc[i] + 12 * (o + oct); }
function chordOf(st, d) { return [0, 2, 4].map(k => degToMidi(st, d + k)); }
function playBar(t) {
  const st = M.style, out = M.gain, meter = st.meter || 4;
  const spb = 60 / (st.bpm * (1 + M.intensity * 0.12));
  // song form: A (theme) 8 bars, B 8 bars, A' (theme up high), B', repeat
  const part = Math.floor(M.bar / 8) % 4, bi = M.bar % 8;
  let ch = (part % 2 === 0 ? THEME_CHORDS : B_CHORDS[st.mode === 'major' || st.mode === 'lydian' ? 'major' : 'minor'])[bi];
  const chords = Array.isArray(ch) ? ch : [ch];
  chords.forEach((c, k) => {
    const ct = t + k * meter / chords.length * spb, dur = meter / chords.length * spb;
    const notes = chordOf(st, c);
    // pad
    if (st.pad) for (const n of notes) INST.strings(ct, mtof(n - 12), dur * 1.05, out, 0.035 + (st.big ? 0.02 : 0));
    // bass
    INST[st.bass](ct, mtof(degToMidi(st, c) - 24), dur, out, 0.16);
    // accompaniment
    accomp(st, ct, dur, notes, spb, out);
  });
  // melody
  if (part % 2 === 0) {
    let beatPos = 0, start = 0, k = 0;
    // theme bars: find the notes that fall in this bar (theme is 32 beats in 4/4; in 3/4 we stretch)
    const beatsPerBar = 4, bar0 = bi * beatsPerBar;
    for (const [d, b] of THEME) {
      if (beatPos >= bar0 && beatPos < bar0 + beatsPerBar) {
        const nt = t + (beatPos - bar0) * spb * meter / 4;
        INST[st.lead](nt, mtof(degToMidi(st, d, part === 2 ? 1 : 0)), b * spb * meter / 4 * 0.95, out, 0.16);
      }
      beatPos += b; k++;
    }
    void start;
  } else if (M.intensity > 0.3 || rnd() < 0.55) {
    // B section: a wandering counter-melody on chord tones
    const notes = chordOf(st, chords[0]).map(n => n + 12);
    const n = meter * 2;
    for (let i = 0; i < n; i++) if (rnd() < 0.55) INST[st.lead === 'strings' ? 'strings' : st.lead](t + i * spb / 2, mtof(notes[Math.floor(rnd() * 3)] + (rnd() < 0.2 ? 12 : 0)), spb * (rnd() < 0.5 ? 0.5 : 1), out, 0.09);
  }
  drums(st, t, spb, meter, out);
}
function accomp(st, t, dur, notes, spb, out) {
  const a = st.acc, n = Math.round(dur / spb);
  if (a === 'pianoArp') { const seq = [0, 1, 2, 1, 0 + 3, 1, 2, 1]; for (let i = 0; i < n * 2; i++) { const k = seq[i % seq.length]; INST.piano(t + i * spb / 2, mtof(k >= 3 ? notes[0] + 12 : notes[k]), spb, out, 0.06); } }
  else if (a === 'pianoWaltz') { INST.piano(t, mtof(notes[0] - 12), spb, out, 0.08); for (let i = 1; i < n; i++) for (const q of notes) INST.piano(t + i * spb, mtof(q), spb * 0.6, out, 0.035); }
  else if (a === 'guitarPick') { const seq = [0, 2, 1, 2]; for (let i = 0; i < n * 2; i++) INST.guitar(t + i * spb / 2, mtof(notes[seq[i % 4]]), spb, out, 0.08); }
  else if (a === 'pizz') { for (let i = 0; i < n; i++) INST.pizz(t + i * spb, mtof(notes[i % 3]), spb * 0.5, out, 0.1); }
  else if (a === 'xylo') { for (let i = 0; i < n * 2; i++) if (i % 2 === 0 || rnd() < 0.4) INST.xylo(t + i * spb / 2, mtof(notes[i % 3] + 12), spb / 2, out, 0.06); }
  else if (a === 'ostinato') { for (let i = 0; i < n * 2; i++) INST.pizz(t + i * spb / 2, mtof(notes[0] + (i % 4 === 3 ? 7 : i % 2 ? 12 : 0)), spb * 0.4, out, 0.07 + M.intensity * 0.04); }
}
function drums(st, t, spb, meter, out) {
  const d = st.drums; const I = M.intensity;
  if (!d && I < 0.4) return;
  for (let b = 0; b < meter; b++) {
    const bt = t + b * spb;
    if (d === 'brush' || (!d && I >= 0.4)) { nzm(bt, 0.12, out, 0.04, 'bandpass', 4000, 0.6); if (b % 2 === 1) nzm(bt, 0.2, out, 0.06, 'bandpass', 2500, 0.5); if (b === 0) kick(bt, out, 0.18); }
    if (d === 'shaker') { nzm(bt, 0.06, out, 0.04, 'highpass', 6000, 1); nzm(bt + spb / 2, 0.06, out, 0.025, 'highpass', 6000, 1); }
    if (d === 'ticks') { oscm('square', b === 0 ? 2200 : 1700, bt, 0.012, out, 0.05); }
    if (d === 'march') { if (b % 2 === 1) snare(bt, out, 0.08); if (b === 0) kick(bt, out, 0.15); }
    if (d === 'sleigh') { for (let k = 0; k < 2; k++) for (let j = 0; j < 3; j++) oscm('sine', 5200 + j * 700, bt + k * spb / 2 + j * 0.008, 0.05, out, 0.012); }
    if (d === 'toms') { if (b === 0 || b === 2) kick(bt, out, 0.25 + I * 0.1); if (b % 2 === 1) snare(bt, out, 0.08 + I * 0.05); if (I > 0.5) oscm('sine', 140, bt + spb / 2, 0.2, out, 0.15, 0.002, 70); }
  }
}
function oscm(type, f, t, dur, out, peak, a = 0.005, f2 = null) { osc(type, f, t, dur, out, peak, a, f2); }
function nzm(t, dur, out, peak, type, f, q) { nz(t, dur, out, peak, type, f, q); }
function kick(t, out, p) { osc('sine', 120, t, 0.25, out, p * 2, 0.002, 40); }
function snare(t, out, p) { nz(t, 0.18, out, p * 1.5, 'bandpass', 2000, 0.7); osc('triangle', 190, t, 0.08, out, p); }
// ---- instruments
const INST = {
  // additive piano: inharmonic partials with their own decays, plus a felt-hammer knock
  piano(t, f, dur, out, v) {
    const g = ctx.createGain(); g.gain.value = v; const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(Math.min(9000, f * 9), t); lp.frequency.exponentialRampToValueAtTime(Math.max(400, f * 2), t + 1.5); g.connect(lp); lp.connect(out);
    const len = Math.max(dur * 1.6, 1.2);
    for (let k = 1; k <= 6; k++) { const fk = f * k * Math.sqrt(1 + 0.0004 * k * k); if (fk > 12000) break; osc('sine', fk, t, len / (0.6 + k * 0.4), g, 0.5 / (k * k * 0.6 + 0.4), 0.002); }
    nz(t, 0.03, g, 0.08, 'bandpass', f * 3, 1);
  },
  strings(t, f, dur, out, v) {
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v, t + Math.min(0.35, dur * 0.4)); g.gain.setValueAtTime(v, t + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.4);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = Math.min(5000, f * 5); lp.Q.value = 0.5; g.connect(lp); lp.connect(out);
    const vib = ctx.createOscillator(); vib.frequency.value = 5.2; const vg = ctx.createGain(); vg.gain.value = f * 0.004; vib.connect(vg);
    for (const det of [-6, 0, 7]) { const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.detune.value = det; vg.connect(o.frequency); const og = ctx.createGain(); og.gain.value = 0.33; o.connect(og); og.connect(g); o.start(t); o.stop(t + dur + 0.5); }
    vib.start(t); vib.stop(t + dur + 0.5);
  },
  cello(t, f, dur, out, v) { INST.strings(t, f, dur, out, v * 0.5); osc('sine', f, t, dur, out, v * 0.6, 0.08); },
  // plucked string (Karplus–Strong), cached per pitch
  guitar(t, f, dur, out, v) { ksPlay(t, f, out, v, 0.996, 0.5); },
  pluckBass(t, f, dur, out, v) { ksPlay(t, f, out, v * 1.4, 0.994, 0.3); },
  pizz(t, f, dur, out, v) { ksPlay(t, f, out, v, 0.985, 0.6); },
  pizzBass(t, f, dur, out, v) { ksPlay(t, f, out, v * 1.4, 0.985, 0.4); },
  flute(t, f, dur, out, v) {
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v * 0.7, t + 0.06); g.gain.setValueAtTime(v * 0.6, t + dur * 0.8); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.1); g.connect(out);
    const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f; const vib = ctx.createOscillator(); vib.frequency.value = 5; const vg = ctx.createGain(); vg.gain.value = f * 0.006; vib.connect(vg); vg.connect(o.frequency);
    o.connect(g); o.start(t); o.stop(t + dur + 0.2); vib.start(t); vib.stop(t + dur + 0.2);
    osc('sine', f * 2, t, dur, g, 0.12, 0.08); nz(t, Math.min(dur, 0.3), g, 0.05, 'bandpass', f * 2, 2);
  },
  clarinet(t, f, dur, out, v) {
    const g = ctx.createGain(); g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(v * 0.5, t + 0.05); g.gain.setValueAtTime(v * 0.45, t + dur * 0.85); g.gain.linearRampToValueAtTime(0.0001, t + dur + 0.08);
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = f * 4; g.connect(lp); lp.connect(out);
    const o = ctx.createOscillator(); o.type = 'square'; o.frequency.value = f; o.connect(g); o.start(t); o.stop(t + dur + 0.15);
  },
  musicbox(t, f, dur, out, v) { for (const [r, a, d] of [[1, 0.5, 1.4], [3, 0.12, 0.5], [5.2, 0.05, 0.25]]) osc('sine', f * r * 2, t, d, out, v * a * 1.6, 0.001); },
  celesta(t, f, dur, out, v) { for (const [r, a, d] of [[1, 0.6, 1.6], [2, 0.18, 0.8], [4.1, 0.06, 0.3]]) osc('sine', f * r * 2, t, d, out, v * a * 1.4, 0.002); },
  xylo(t, f, dur, out, v) { for (const [r, a, d] of [[1, 0.6, 0.35], [3.9, 0.2, 0.12], [9.2, 0.05, 0.05]]) osc('sine', f * r, t, d, out, v * a * 2, 0.001); },
};
const ksCache = new Map();
function ksPlay(t, f, out, v, decay, bright) {
  const key = Math.round(f * 10) + '|' + decay;
  let buf = ksCache.get(key);
  if (!buf) {
    const sr = ctx.sampleRate, N = Math.floor(sr * 2.2), P = Math.max(2, Math.round(sr / f));
    buf = ctx.createBuffer(1, N, sr); const d = buf.getChannelData(0); const ring = new Float32Array(P);
    let lp = 0; for (let i = 0; i < P; i++) { lp += (Math.random() * 2 - 1 - lp) * (0.25 + bright * 0.75); ring[i] = lp; }
    for (let i = 0; i < N; i++) { const k = i % P; const s = ring[k]; ring[k] = decay * 0.5 * (s + ring[(k + 1) % P]); d[i] = s; }
    let pk = 0; for (let i = 0; i < N; i++) pk = Math.max(pk, Math.abs(d[i])); for (let i = 0; i < N; i++) d[i] /= pk || 1;
    ksCache.set(key, buf);
  }
  const s = ctx.createBufferSource(); s.buffer = buf; const g = ctx.createGain(); g.gain.value = v; s.connect(g); g.connect(out); s.start(t);
}

// ------------------------------------------------------------ recorded voices (Voice Studio)
// Lines you recorded yourself are played through the voice bus; music dips under them.
let clip = null; const clipCache = new Map();
export function loadClip(url) {
  if (!clipCache.has(url)) clipCache.set(url, fetch(url, { cache: 'no-store' }).then(r => { if (!r.ok) throw 0; return r.arrayBuffer(); }).then(b => ctx.decodeAudioData(b)).catch(() => null));
  return clipCache.get(url);
}
export function forgetClip(url) { clipCache.delete(url); }
export async function playClip(url) {
  if (!ctx) return null;
  stopClip();
  const buf = await loadClip(url); if (!buf) return null;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const g = ctx.createGain(); g.gain.value = 1.2; src.connect(g); g.connect(voiceBus);
  const r = ctx.createGain(); r.gain.value = 0.06; g.connect(r); r.connect(revSend);
  src.start(); clip = src; duck(true);
  return new Promise(res => { src.onended = () => { if (clip === src) { clip = null; duck(false); } res(true); }; });
}
export function stopClip() { if (clip) { try { clip.onended = null; clip.stop(); } catch { } clip = null; duck(false); } }
function duck(on) { if (ctx) musicBus.gain.setTargetAtTime(vol.music * 0.55 * (on ? 0.4 : 1), ctx.currentTime, 0.2); }
