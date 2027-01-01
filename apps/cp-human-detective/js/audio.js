// Blackwood Manor sound: everything synthesised live except the recorded footsteps (Kenney, CC0).
// Rain on the windows, thunder, the grandfather clock, fires, doors, paper, a slow noir score,
// and suspects' voices through the Mac's speech synthesiser.
let voiceBus = null, voiceMeter = null, manifest = null, voiceSrc = null, voiceTok = 0;
const clipCache = new Map();
let ctx = null, master, sfxBus, musicBus, ambBus, reverb, meter;
let noiseBuf, brownBuf, stepBufs = null, lastStep = -1;
let rainG, rainF, clockG, fireG, started = false, paused = false;
const S = { music: 0.6, sfx: 1, voice: true };

function makeNoise(seconds, brown) {
  const b = ctx.createBuffer(2, ctx.sampleRate * seconds, ctx.sampleRate);
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); let last = 0; for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; if (brown) { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; } else d[i] = w; } }
  return b;
}
function makeRoom(seconds) {   // a panelled house: short early reflections, a warm 1.6 s tail
  const sr = ctx.sampleRate, len = sr * seconds, b = ctx.createBuffer(2, len, sr);
  for (let c = 0; c < 2; c++) {
    const d = b.getChannelData(c);
    for (let i = 0; i < len; i++) { const t = i / sr; d[i] = (Math.random() * 2 - 1) * Math.exp(-t * 3.2) * (t < 0.008 ? t / 0.008 : 1) * 0.5; }
    for (let k = 0; k < 10; k++) { const at = Math.floor((0.006 + Math.random() * 0.04) * sr), g = (Math.random() < 0.5 ? -1 : 1) * (0.5 - k * 0.04); for (let j = 0; j < 30; j++) d[at + j] += g * Math.exp(-j / 6); }
    let lp = 0; for (let i = 0; i < len; i++) { const a = 0.45 - 0.38 * Math.min(1, i / len * 2.5); lp += (d[i] - lp) * a; d[i] = lp; }
  }
  return b;
}
export function init() {
  if (ctx) { if (ctx.state === 'suspended') ctx.resume(); return; }
  ctx = new (window.AudioContext || window.webkitAudioContext)();
  if (ctx.state === 'suspended') ctx.resume();
  const wake = () => { if (ctx.state !== 'running') ctx.resume(); };
  addEventListener('keydown', wake); addEventListener('pointerdown', wake);
  master = ctx.createGain(); master.gain.value = 0.95;
  const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -20; comp.ratio.value = 4; comp.attack.value = 0.003; comp.release.value = 0.25;
  const makeup = ctx.createGain(); makeup.gain.value = 2.2;
  const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -2; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.08;
  master.connect(comp).connect(makeup).connect(limit).connect(ctx.destination);
  meter = ctx.createAnalyser(); meter.fftSize = 2048; limit.connect(meter);
  reverb = ctx.createConvolver(); reverb.buffer = makeRoom(2.2);
  const rv = ctx.createGain(); rv.gain.value = 0.5; reverb.connect(rv).connect(master);
  sfxBus = ctx.createGain(); sfxBus.gain.value = S.sfx; sfxBus.connect(master);
  const send = ctx.createGain(); send.gain.value = 0.28; sfxBus.connect(send).connect(reverb);
  ambBus = ctx.createGain(); ambBus.gain.value = S.sfx; ambBus.connect(master);
  musicBus = ctx.createGain(); musicBus.gain.value = S.music * 1.3; musicBus.connect(master);
  const ms = ctx.createGain(); ms.gain.value = 0.6; musicBus.connect(ms).connect(reverb);
  noiseBuf = makeNoise(4, false); brownBuf = makeNoise(4, true);
  // recorded voices: their own bus, a little of the room's reverb, and an analyser that drives lip sync
  voiceBus = ctx.createGain(); voiceBus.gain.value = 1.15;
  const vEq = ctx.createBiquadFilter(); vEq.type = 'highpass'; vEq.frequency.value = 80;
  voiceBus.connect(vEq).connect(master);
  const vSend = ctx.createGain(); vSend.gain.value = 0.16; vEq.connect(vSend).connect(reverb);
  voiceMeter = ctx.createAnalyser(); voiceMeter.fftSize = 512; vEq.connect(voiceMeter);
  fetch('voice/manifest.json').then(r => r.json()).then(m => { manifest = m; }).catch(() => { });
  Promise.all([0, 1, 2, 3, 4].map(i => fetch(`sounds/step${i}.wav`).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)))).then(bs => { stepBufs = bs; }).catch(() => { });
}
const loop = buf => { const s = ctx.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = Math.random(); return s; };
export function start() {
  if (started || !ctx) return; started = true;
  // rain: broadband hiss + droplet patter, brighter near windows
  const r = loop(noiseBuf); rainF = ctx.createBiquadFilter(); rainF.type = 'lowpass'; rainF.frequency.value = 2500;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 300;
  rainG = ctx.createGain(); rainG.gain.value = 0.05; r.connect(hp).connect(rainF).connect(rainG).connect(ambBus); r.start();
  const rb = loop(brownBuf); const rl = ctx.createBiquadFilter(); rl.type = 'lowpass'; rl.frequency.value = 160; const rbG = ctx.createGain(); rbG.gain.value = 0.12; rb.connect(rl).connect(rbG).connect(ambBus); rb.start();
  clockG = ctx.createGain(); clockG.gain.value = 0; clockG.connect(ambBus);
  fireG = ctx.createGain(); fireG.gain.value = 0; fireG.connect(ambBus);
  const fs = loop(noiseBuf); const ff = ctx.createBiquadFilter(); ff.type = 'bandpass'; ff.frequency.value = 900; ff.Q.value = 0.5; const fsg = ctx.createGain(); fsg.gain.value = 0.25; fs.connect(ff).connect(fsg).connect(fireG); fs.start();
  setInterval(tick, 1000);
  setInterval(crackle, 90);
  music();
}
export function setMusic(v) { S.music = v; if (musicBus) musicBus.gain.setTargetAtTime(v * 1.3, ctx.currentTime, 0.4); }
export function setSfx(v) { S.sfx = v; if (sfxBus) { sfxBus.gain.setTargetAtTime(v, ctx.currentTime, 0.1); ambBus.gain.setTargetAtTime(v, ctx.currentTime, 0.1); } }
export function setVoice(v) { S.voice = v; if (!v) stopSpeech(); }
export function pause(p) { paused = p; if (ctx) master.gain.setTargetAtTime(p ? 0.3 : 0.95, ctx.currentTime, 0.15); if (p) stopSpeech(); }

function burst(t, { f = 1000, q = 1, type = 'bandpass', a = 0.002, d = 0.05, g = 0.5, pan = 0, dest = sfxBus }) {
  const s = ctx.createBufferSource(); s.buffer = noiseBuf;
  const fl = ctx.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
  const e = ctx.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + a); e.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
  const p = ctx.createStereoPanner(); p.pan.value = pan;
  s.connect(fl).connect(e).connect(p).connect(dest); s.start(t, Math.random() * 3); s.stop(t + a + d + 0.05);
}
function tone(t, f0, f1, d, g, type = 'sine', dest = sfxBus) {
  const o = ctx.createOscillator(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + d);
  const e = ctx.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.004); e.gain.exponentialRampToValueAtTime(0.0001, t + d);
  o.connect(e).connect(dest); o.start(t); o.stop(t + d + 0.02);
}

// footsteps by surface: wood (warm, resonant), marble (hard, bright), tile, rug (muffled)
export function step({ speed = 1.4, run = 0, side = 0, soft = false, surface = 'wood', vol = 1, pan = null }) {
  if (!ctx || paused) return;
  const t = ctx.currentTime + 0.005, r = () => 0.88 + Math.random() * 0.24;
  const loud = vol * 1.9 * (0.35 + Math.min(speed, 5) * 0.12 + run * 0.25) * (soft ? 0.55 : 1) * r();
  const cfg = { wood: [0.85, 5200, 95], marble: [1.08, 14000, 70], tile: [1.0, 11000, 80], rug: [0.8, 1400, 80] }[surface] || [1, 9000, 80];
  if (stepBufs) {
    let i; do { i = Math.floor(Math.random() * stepBufs.length); } while (i === lastStep); lastStep = i;
    const s = ctx.createBufferSource(); s.buffer = stepBufs[i]; s.playbackRate.value = cfg[0] * (0.94 + Math.random() * 0.12) * (1 + run * 0.1);
    const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cfg[1];
    const g = ctx.createGain(); g.gain.value = loud * (surface === 'rug' ? 0.45 : 0.75);
    const p = ctx.createStereoPanner(); p.pan.value = pan ?? side * 0.12;
    s.connect(f).connect(g).connect(p).connect(sfxBus); s.start(t);
  }
  tone(t, cfg[2], 40, surface === 'wood' ? 0.12 : 0.08, loud * (surface === 'wood' ? 0.4 : 0.22));    // floorboards boom a little
  if (surface === 'wood' && Math.random() < 0.08) creak(t + 0.04, 0.12 * vol);
}
function creak(t, g) {   // a floorboard or hinge: a slowly bending squeal
  const o = ctx.createOscillator(); o.type = 'sawtooth';
  const f0 = 180 + Math.random() * 160; o.frequency.setValueAtTime(f0, t); o.frequency.linearRampToValueAtTime(f0 * (0.7 + Math.random() * 0.6), t + 0.3);
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 900; bp.Q.value = 6;
  const e = ctx.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.05); e.gain.linearRampToValueAtTime(0, t + 0.35);
  const lfo = ctx.createOscillator(); lfo.frequency.value = 30 + Math.random() * 20; const lg = ctx.createGain(); lg.gain.value = g * 0.6; lfo.connect(lg).connect(e.gain);
  o.connect(bp).connect(e).connect(sfxBus); o.start(t); o.stop(t + 0.4); lfo.start(t); lfo.stop(t + 0.4);
}
export function jump() { if (!ctx || paused) return; const t = ctx.currentTime; burst(t, { f: 2200, q: 0.9, d: 0.06, g: 0.5 }); burst(t + 0.02, { f: 700, q: 0.9, a: 0.02, d: 0.15, g: 0.22 }); }
export function land(impact = 3) { if (!ctx || paused) return; const k = Math.min(1.5, impact / 3); step({ speed: 2.5 * k, surface: 'wood' }); setTimeout(() => step({ speed: 2 * k, surface: 'wood' }), 35); }
export function door(open, vol = 1) {
  if (!ctx || paused || vol < 0.02) return; const t = ctx.currentTime;
  creak(t, 0.35 * vol); creak(t + 0.15, 0.2 * vol);
  if (!open) { tone(t + 0.45, 120, 50, 0.15, 0.9 * vol); burst(t + 0.45, { f: 1800, q: 1, d: 0.05, g: 0.6 * vol }); }
  else burst(t, { f: 3500, q: 2, d: 0.03, g: 0.3 * vol });   // latch
}
export function locked() { if (!ctx) return; const t = ctx.currentTime; for (let i = 0; i < 3; i++) { burst(t + i * 0.09, { f: 2400, q: 3, d: 0.03, g: 0.45 }); tone(t + i * 0.09, 300, 200, 0.06, 0.2); } }
export function paper() { if (!ctx || paused) return; const t = ctx.currentTime; for (let i = 0; i < 4; i++) burst(t + i * 0.05 + Math.random() * 0.03, { f: 3000 + Math.random() * 3000, q: 0.6, a: 0.01, d: 0.07, g: 0.18 }); }
export function page() { if (!ctx) return; const t = ctx.currentTime; burst(t, { f: 4200, q: 0.5, a: 0.03, d: 0.18, g: 0.2 }); }
export function click() { if (!ctx) return; burst(ctx.currentTime, { f: 3000, q: 4, d: 0.015, g: 0.15 }); }
// a low piano + string sting when an important clue turns up
export function sting(big = false) {
  if (!ctx || paused) return; const t = ctx.currentTime + 0.02;
  for (const m of big ? [38, 45, 50, 53] : [50, 57]) piano(t, m, big ? 0.22 : 0.12, sfxBus);
  pad(t, big ? [38, 41, 45] : [50, 53], 2.5, sfxBus, 0.02);
}
export function thunder(strength = 1, delay = 0.6) {
  if (!ctx || paused) return; const t = ctx.currentTime + delay;
  const s = ctx.createBufferSource(); s.buffer = brownBuf;
  const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.frequency.setValueAtTime(900, t); f.frequency.exponentialRampToValueAtTime(90, t + 4);
  const e = ctx.createGain(); e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(1.4 * strength, t + 0.08); e.gain.exponentialRampToValueAtTime(0.5 * strength, t + 0.9); e.gain.exponentialRampToValueAtTime(0.001, t + 5);
  s.connect(f).connect(e).connect(ambBus); s.start(t, Math.random() * 2); s.stop(t + 5.2);
  if (strength > 0.7) burst(t, { f: 3000, q: 0.4, a: 0.005, d: 0.4, g: 0.35 * strength, dest: ambBus });
}
// distance-driven ambience
let clockLevel = 0, fireLevel = 0;
export function ambience({ rain = 0.5, clock = 0, fire = 0 }) {
  if (!rainG) return; const t = ctx.currentTime;
  rainG.gain.setTargetAtTime(0.03 + rain * 0.12, t, 0.5); rainF.frequency.setTargetAtTime(1200 + rain * 3500, t, 0.5);
  clockLevel = clock; fireLevel = fire; fireG.gain.setTargetAtTime(fire * 0.5, t, 0.3);
}
let tickOn = 0;
function tick() { if (!ctx || paused || clockLevel < 0.02) return; const t = ctx.currentTime; tickOn ^= 1; burst(t, { f: tickOn ? 3200 : 2600, q: 8, d: 0.02, g: 0.5 * clockLevel, dest: clockG }); clockG.gain.value = 1; }
function crackle() { if (!ctx || paused || fireLevel < 0.03) return; if (Math.random() < 0.35) burst(ctx.currentTime, { f: 1500 + Math.random() * 4000, q: 2, a: 0.001, d: 0.01 + Math.random() * 0.02, g: fireLevel * (0.2 + Math.random() * 0.5), dest: ambBus }); }
export function chime(n) {   // Westminster-ish hour strikes
  if (!ctx) return; const t0 = ctx.currentTime + 0.1;
  for (let i = 0; i < n; i++) { const t = t0 + i * 2.2; for (const [h, a] of [[1, 0.5], [2.76, 0.25], [5.4, 0.1]]) tone(t, 220 * h, 219 * h, 2.5, a * 0.4 * Math.max(0.15, clockLevel * 1.4), 'sine', ambBus); }
}

// ---------- music: a slow noir piece in D minor ----------
const hz = m => 440 * Math.pow(2, (m - 69) / 12);
function piano(t, m, v, dest = musicBus) {
  const f = hz(m), out = ctx.createGain();
  out.gain.setValueAtTime(0, t); out.gain.linearRampToValueAtTime(v, t + 0.006); out.gain.exponentialRampToValueAtTime(v * 0.3, t + 0.6); out.gain.exponentialRampToValueAtTime(0.0001, t + 4 + (72 - m) * 0.05);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(Math.min(8000, f * 8), t); lp.frequency.exponentialRampToValueAtTime(f * 2, t + 2.5);
  for (const [h, a] of [[1, 1], [2, 0.4], [3, 0.15], [4.02, 0.07]]) { const o = ctx.createOscillator(); o.frequency.value = f * h; o.detune.value = (Math.random() - 0.5) * 5; const g = ctx.createGain(); g.gain.setValueAtTime(a, t); g.gain.exponentialRampToValueAtTime(a * 0.02 + 0.0001, t + 3 / h); o.connect(g).connect(lp); o.start(t); o.stop(t + 5.5); }
  lp.connect(out).connect(dest);
}
function pad(t, notes, dur, dest = musicBus, lvl = 0.01) {
  for (const m of notes) for (const det of [-7, 7]) {
    const o = ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = hz(m); o.detune.value = det;
    const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 520;
    const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lvl, t + dur * 0.4); g.gain.linearRampToValueAtTime(0, t + dur + 1.2);
    o.connect(lp).connect(g).connect(dest); o.start(t); o.stop(t + dur + 1.3);
  }
}
function bass(t, m, v) {   // plucked upright bass
  const o = ctx.createOscillator(); o.type = 'triangle'; o.frequency.value = hz(m);
  const lp = ctx.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.setValueAtTime(900, t); lp.frequency.exponentialRampToValueAtTime(200, t + 0.4);
  const g = ctx.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
  o.connect(lp).connect(g).connect(musicBus); o.start(t); o.stop(t + 1.3);
}
let tension = 0;
export function setTension(v) { tension = v; }
const PROG = [[38, 50, 53, 57, 60], [34, 46, 50, 53, 57], [31, 43, 46, 50, 53], [33, 45, 49, 52, 55]];   // Dm9, Bbmaj7, Gm7, A7
function music() {
  const BEAT = 0.75; let t = ctx.currentTime + 0.5, bar = 0;
  const tickM = () => {
    while (t < ctx.currentTime + 1.5) {
      const ch = PROG[bar % 4];
      pad(t, ch.slice(1, 4), BEAT * 4, musicBus, 0.006 + tension * 0.006);
      for (let b = 0; b < 4; b++) if (b % 2 === 0 || Math.random() < 0.3) bass(t + b * BEAT, ch[0] + (b === 2 ? 7 : 0), 0.22);
      if (Math.random() < 0.75) { let tt = t + BEAT * (0.5 + Math.floor(Math.random() * 2)); for (let i = 0; i < 2 + Math.floor(Math.random() * 3); i++) { piano(tt, ch[1 + Math.floor(Math.random() * 4)] + 12, 0.05 + Math.random() * 0.04); tt += BEAT * (Math.random() < 0.5 ? 0.5 : 1); } }
      if (tension > 0.5) for (let b = 0; b < 8; b++) burst(t + b * BEAT / 2, { f: 7000, q: 1, d: 0.03, g: 0.03 * tension, dest: musicBus });   // brushes when it gets tense
      t += BEAT * 4; bar++;
    }
  };
  tickM(); setInterval(tickM, 400);
}

// ---------- voices ----------
let voices = [];
function loadVoices() { try { voices = speechSynthesis.getVoices(); } catch { voices = []; } }
try { loadVoices(); speechSynthesis.onvoiceschanged = loadVoices; } catch { }
// play a recorded line if there is one (a real neural voice), otherwise the Mac's speech synthesiser
export function speak(text, cfg, onEnd, who) {
  const est = Math.max(1.6, text.length / 15 / speechRate);
  const file = manifest && who && manifest[who + '|' + text];
  if (file && ctx && S.voice) { playClip(file, onEnd, est); return est; }
  if (!S.voice || !('speechSynthesis' in window)) { setTimeout(onEnd, est * 1000); return est; }
  try {
    speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text.replace(/[—–]/g, ', '));
    const en = voices.filter(v => /^en/i.test(v.lang));
    // the Mac's downloadable Premium / Enhanced voices sound far more natural: use one when it's installed
    const good = en.filter(v => /Premium|Enhanced/i.test(v.name));
    u.voice = cfg.prefer.map(n => good.find(v => v.name.startsWith(n))).find(Boolean) || good[0] || cfg.prefer.map(n => en.find(v => v.name.startsWith(n))).find(Boolean) || en[(cfg.pitch * 37 | 0) % Math.max(1, en.length)] || null;
    u.pitch = cfg.pitch; u.rate = cfg.rate * 0.98 * speechRate; u.volume = Math.min(1, S.sfx * 1.0);
    let done = false; const fin = () => { if (!done) { done = true; onEnd(); } };
    u.onend = fin; u.onerror = fin;
    setTimeout(fin, est * 1000 * 1.8 + 1500);   // never hang a conversation on a lost callback
    speechSynthesis.speak(u);
  } catch { setTimeout(onEnd, est * 1000); }
  return est;
}
let speechRate = 1;
async function loadClip(file) {
  let buf = clipCache.get(file);
  if (!buf) { buf = fetch('voice/' + file).then(r => r.arrayBuffer()).then(b => ctx.decodeAudioData(b)); clipCache.set(file, buf); }
  return buf;
}
export function prefetch(who, texts) { if (!manifest || !ctx) return; for (const t of texts) { const f = manifest[who + '|' + t]; if (f) loadClip(f).catch(() => { }); } }
async function playClip(file, onEnd, est) {
  stopSpeech();
  const tok = ++voiceTok;
  let buf;
  try { buf = await loadClip(file); } catch { clipCache.delete(file); if (tok === voiceTok) setTimeout(onEnd, est * 1000); return; }
  if (tok !== voiceTok) return;
  const src = ctx.createBufferSource(); src.buffer = buf;
  src.playbackRate.value = Math.max(0.88, Math.min(1.12, speechRate));   // gentle: a buffer can't keep its pitch
  src.connect(voiceBus);
  src.onended = () => { if (tok === voiceTok) { voiceSrc = null; onEnd(); } };
  src.start(); voiceSrc = src;
}
// how loud the recorded voice is right now (-1 when none is playing): drives the speaker's jaw
const _vbuf = new Float32Array(512);
export function voiceLevel() {
  if (!voiceSrc || !voiceMeter) return -1;
  voiceMeter.getFloatTimeDomainData(_vbuf); let r = 0; for (const v of _vbuf) r += v * v;
  return Math.sqrt(r / _vbuf.length);
}
export function setSpeechRate(r) { speechRate = r; }
export function stopSpeech() { voiceTok++; if (voiceSrc) { try { voiceSrc.stop(); } catch { } voiceSrc = null; } try { speechSynthesis.cancel(); } catch { } }
export function debugInfo() {
  if (!ctx) return 'no audio'; const a = new Float32Array(meter.fftSize); meter.getFloatTimeDomainData(a);
  let r = 0, pk = 0; for (const v of a) { r += v * v; pk = Math.max(pk, Math.abs(v)); }
  return `${ctx.state} rms=${Math.sqrt(r / a.length).toFixed(3)} peak=${pk.toFixed(2)} steps=${stepBufs ? stepBufs.length : 0} voices=${voices.length}`;
}
