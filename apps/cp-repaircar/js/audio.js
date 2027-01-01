// All the sound, synthesised live: a V8 that sounds as sick as it is, tyres, gravel, wind, crashes,
// a horn, a starter motor, and a car radio with four stations of generated music (and one that shouldn't exist).
export class Audio {
  constructor() {
    this.ctx = null; this.ready = false;
    this.radioOn = true; this.freq = 88.3; this.volume = 0.8; this.musicVol = 0.7;
  }
  init() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const C = this.ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
    this.master = C.createGain(); this.master.gain.value = this.volume;
    const comp = C.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
    this.master.connect(comp); comp.connect(C.destination);
    this.sfx = C.createGain(); this.sfx.connect(this.master);
    // a little room/air reverb for impacts and the tunnel
    this.verb = C.createConvolver(); this.verb.buffer = this.impulse(2.2, 2.8);
    this.verbIn = C.createGain(); this.verbIn.gain.value = 0.18; this.verbIn.connect(this.verb); this.verb.connect(this.master);
    this.noiseBuf = this.makeNoise(4, 'white'); this.brownBuf = this.makeNoise(4, 'brown'); this.pinkBuf = this.makeNoise(4, 'pink');
    this.buildEngine(); this.buildLoops(); this.radio = new Radio(this); this.ready = true;
  }
  makeNoise(sec, kind) {
    const C = this.ctx, n = C.sampleRate * sec, b = C.createBuffer(1, n, C.sampleRate), d = b.getChannelData(0);
    let last = 0, b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < n; i++) {
      const w = Math.random() * 2 - 1;
      if (kind === 'brown') { last = (last + 0.02 * w) / 1.02; d[i] = last * 3.5; }
      else if (kind === 'pink') { b0 = 0.99765 * b0 + w * 0.099; b1 = 0.963 * b1 + w * 0.2965; b2 = 0.57 * b2 + w * 1.0526; d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.2; }
      else d[i] = w;
    }
    return b;
  }
  impulse(sec, decay) {
    const C = this.ctx, n = C.sampleRate * sec, b = C.createBuffer(2, n, C.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }
  src(buf, loop = true) { const s = this.ctx.createBufferSource(); s.buffer = buf; s.loop = loop; if (loop) s.loopStart = Math.random() * 2; return s; }
  filt(type, f, Q = 0.7, g = 0) { const x = this.ctx.createBiquadFilter(); x.type = type; x.frequency.value = f; x.Q.value = Q; x.gain.value = g; return x; }
  gain(v = 0) { const g = this.ctx.createGain(); g.gain.value = v; return g; }
  chain(...n) { for (let i = 0; i < n.length - 1; i++) n[i].connect(n[i + 1]); return n[n.length - 1]; }
  set(param, v, tc = 0.05) { param.setTargetAtTime(v, this.ctx.currentTime, tc); }

  // ── the engine: firing-frequency harmonics + crossplane burble + exhaust rasp, through a load-driven filter ──
  buildEngine() {
    const C = this.ctx;
    const harm = [0, 1, 0.75, 0.5, 0.42, 0.3, 0.26, 0.17, 0.14, 0.1, 0.08, 0.06, 0.05];
    const ph = harm.map(() => Math.random() * Math.PI * 2);
    const wave = C.createPeriodicWave(new Float32Array(harm.map((h, i) => h * Math.sin(ph[i]))), new Float32Array(harm.map((h, i) => h * Math.cos(ph[i]))));
    const E = this.eng = {};
    E.osc = C.createOscillator(); E.osc.setPeriodicWave(wave);
    E.sub = C.createOscillator(); E.sub.type = 'sawtooth';
    E.sub2 = C.createOscillator(); E.sub2.type = 'triangle';
    E.subG = this.gain(0.5); E.sub2G = this.gain(0.35); E.oscG = this.gain(0.5);
    E.rasp = this.src(this.noiseBuf); E.raspF = this.filt('bandpass', 400, 1.5); E.raspG = this.gain(0);
    E.shaper = C.createWaveShaper(); E.shaper.curve = this.curve(2.2); E.shaper.oversample = '2x';
    E.lp = this.filt('lowpass', 800, 0.9);
    E.body = this.filt('peaking', 140, 1.2, 6);
    E.out = this.gain(0);
    E.osc.connect(E.oscG); E.sub.connect(E.subG); E.sub2.connect(E.sub2G);
    E.oscG.connect(E.shaper); E.subG.connect(E.shaper); E.sub2G.connect(E.shaper);
    this.chain(E.rasp, E.raspF, E.raspG, E.shaper);
    this.chain(E.shaper, E.lp, E.body, E.out, this.sfx);
    // intake howl at high revs
    E.intake = C.createOscillator(); E.intake.type = 'sawtooth'; E.intakeF = this.filt('bandpass', 1200, 4); E.intakeG = this.gain(0);
    this.chain(E.intake, E.intakeF, E.intakeG, this.sfx);
    // starter motor
    E.starter = C.createOscillator(); E.starter.type = 'sawtooth'; E.starter.frequency.value = 170;
    E.starterF = this.filt('bandpass', 900, 1.2); E.starterG = this.gain(0); E.chug = this.gain(0);
    this.chain(E.starter, E.starterF, E.starterG, this.sfx);
    E.chugSrc = this.src(this.brownBuf); this.chain(E.chugSrc, this.filt('lowpass', 260), E.chug, this.sfx);
    for (const o of [E.osc, E.sub, E.sub2, E.rasp, E.intake, E.starter, E.chugSrc]) o.start();
    E.rough = 0;
  }
  curve(k) { const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i / (n - 1) * 2 - 1; c[i] = Math.tanh(x * k) / Math.tanh(k); } return c; }

  // ── continuous loops: tyres, gravel, road, wind, scrape, brake grind, steam, cave draught ──
  buildLoops() {
    const L = this.loops = {};
    const mk = (buf, filters, out = this.sfx) => { const s = this.src(buf); const g = this.gain(0); this.chain(s, ...filters, g, out); s.start(); return { s, g, f: filters }; };
    L.skid = mk(this.noiseBuf, [this.filt('bandpass', 760, 2.2), this.filt('peaking', 1450, 3, 8)]);
    L.gravel = mk(this.noiseBuf, [this.filt('highpass', 1400, 0.7), this.filt('peaking', 3200, 1, 4)]);
    L.dirt = mk(this.pinkBuf, [this.filt('bandpass', 500, 0.8)]);
    L.road = mk(this.brownBuf, [this.filt('lowpass', 220, 0.8)]);
    L.tyreHum = mk(this.pinkBuf, [this.filt('bandpass', 140, 1.5)]);
    L.wind = mk(this.pinkBuf, [this.filt('bandpass', 500, 0.6)]);
    L.gust = mk(this.pinkBuf, [this.filt('bandpass', 300, 1.4)]);
    L.scrape = mk(this.noiseBuf, [this.filt('bandpass', 2600, 6), this.filt('peaking', 1300, 5, 10)]);
    L.grind = mk(this.noiseBuf, [this.filt('bandpass', 3400, 12), this.filt('peaking', 5200, 9, 12)]);
    L.steam = mk(this.noiseBuf, [this.filt('highpass', 3800, 0.8)]);
    L.cave = mk(this.pinkBuf, [this.filt('bandpass', 880, 28), this.filt('peaking', 1320, 20, 10)]);
    L.ambient = mk(this.pinkBuf, [this.filt('lowpass', 900, 0.5), this.filt('highpass', 80)]);
    L.ambient.g.gain.value = 0.02;
  }

  /** called every frame with the car state */
  update(dt, s) {
    if (!this.ready) return;
    const E = this.eng, L = this.loops, t = this.ctx.currentTime;
    // engine
    const rpm = Math.max(1, s.rpm), f = rpm / 60 * 4;
    E.osc.frequency.setTargetAtTime(f, t, 0.012);
    E.sub.frequency.setTargetAtTime(f / 2, t, 0.012);
    E.sub2.frequency.setTargetAtTime(f / 4, t, 0.012);
    E.intake.frequency.setTargetAtTime(f * 2, t, 0.02);
    E.raspF.frequency.setTargetAtTime(220 + f * 2.2, t, 0.02);
    const load = s.engineOn ? 0.25 + s.throttle * 0.75 : 0;
    const running = s.engineOn ? 1 : Math.min(1, rpm / 900) * 0.4;
    E.lp.frequency.setTargetAtTime(260 + rpm * 0.32 + load * 2600, t, 0.03);
    // a sick engine: lumpy, uneven amplitude (no oil) — healthy: smooth
    E.rough = s.sick ? 0.35 + (s.stumble ? 0.5 : 0) : 0.06;
    const jitter = 1 - E.rough * Math.random();
    const vol = running * (0.18 + load * 0.32) * jitter * (s.stumble ? 0.45 : 1);
    E.out.gain.setTargetAtTime(vol, t, 0.015);
    E.raspG.gain.setTargetAtTime(s.engineOn ? 0.06 + s.throttle * 0.32 : 0, t, 0.03);
    E.intakeG.gain.setTargetAtTime(s.engineOn ? Math.max(0, (rpm - 3500) / 4000) * s.throttle * 0.05 : 0, t, 0.05);
    // starter
    const cr = s.cranking > 0;
    E.starterG.gain.setTargetAtTime(cr ? (s.weakBattery ? 0.045 : 0.07) : 0, t, 0.02);
    E.starter.frequency.setTargetAtTime(cr ? (s.weakBattery ? 120 + Math.sin(t * 9) * 25 : 175) : 100, t, 0.05);
    E.chug.gain.setTargetAtTime(cr ? 0.5 * Math.max(0, Math.sin(t * (s.weakBattery ? 22 : 30))) : 0, t, 0.01);
    // surfaces
    const v = s.speed, surf = s.surf;
    const onGround = s.grounded > 0;
    const gravelish = onGround && (surf === 'gravel' || surf === 'terrain') ? 1 : 0;
    L.gravel.g.gain.setTargetAtTime(gravelish * Math.min(1, v / 14) * 0.16 * (0.6 + Math.random() * 0.8), t, 0.02);
    L.dirt.g.gain.setTargetAtTime(onGround && surf === 'dirt' ? Math.min(1, v / 12) * 0.14 : 0, t, 0.05);
    L.road.g.gain.setTargetAtTime(onGround ? Math.min(1, v / 25) * 0.32 : 0, t, 0.05);
    L.tyreHum.g.gain.setTargetAtTime(onGround && (surf === 'asphalt' || surf === 'concrete') ? Math.min(1, v / 30) * 0.12 : 0, t, 0.05);
    L.skid.g.gain.setTargetAtTime(onGround ? Math.min(1, s.slip) * Math.min(1, v / 6) * (surf === 'asphalt' || surf === 'concrete' ? 0.22 : 0.06) : 0, t, 0.03);
    L.skid.f[0].frequency.setTargetAtTime(620 + v * 9, t, 0.1);
    const windV = Math.min(1, v / 35) ** 2 * 0.25;
    L.wind.g.gain.setTargetAtTime(windV + 0.015 * (1 - s.dark), t, 0.1);
    L.wind.f[0].frequency.setTargetAtTime(300 + v * 25, t, 0.2);
    L.gust.g.gain.setTargetAtTime(s.gust * 0.3, t, 0.15);
    L.scrape.g.gain.setTargetAtTime(Math.min(1, s.scrape) * 0.22, t, 0.03);
    L.grind.g.gain.setTargetAtTime(s.grind * 0.09, t, 0.04);
    L.steam.g.gain.setTargetAtTime(s.steam * 0.06, t, 0.2);
    L.cave.g.gain.setTargetAtTime(s.caveDraught * 0.07, t, 0.3);
    L.cave.f[0].frequency.setTargetAtTime(860 + Math.sin(t * 0.7) * 60, t, 0.3);
    L.ambient.g.gain.setTargetAtTime(0.025 * (1 - s.dark), t, 0.3);
    this.verbIn.gain.setTargetAtTime(0.12 + s.dark * 0.6, t, 0.3);
    if (s.planks && v > 1.5 && onGround) { this.plankT = (this.plankT || 0) - dt; if (this.plankT <= 0) { this.plankT = 0.27 / v; this.knock(0.25 + Math.random() * 0.2); } }
    if (Math.random() < dt * 0.08 * (1 - s.dark) && !s.title) this.bird();
    if (this.radio) this.radio.update(dt);
    // horn
    if (this.hornNode) { const on = s.horn; this.hornNode.g.gain.setTargetAtTime(on ? (s.weakBattery ? 0.05 : 0.11) : 0, t, on ? 0.005 : 0.02); if (s.weakBattery) this.hornNode.o1.frequency.setTargetAtTime(330 + Math.random() * 40, t, 0.01); else this.hornNode.o1.frequency.setTargetAtTime(415, t, 0.01); }
    else if (s.horn) this.buildHorn();
  }
  buildHorn() {
    const C = this.ctx;
    const o1 = C.createOscillator(), o2 = C.createOscillator(); o1.type = o2.type = 'square'; o1.frequency.value = 415; o2.frequency.value = 520;
    const f = this.filt('bandpass', 1500, 0.8), g = this.gain(0), sh = C.createWaveShaper(); sh.curve = this.curve(3);
    o1.connect(sh); o2.connect(sh); this.chain(sh, f, this.filt('peaking', 2500, 2, 6), g, this.sfx);
    o1.start(); o2.start();
    this.hornNode = { o1, o2, g };
  }

  // ── one-shots ──
  burst(t, dur, filters, gainPeak, out = this.sfx, buf = this.noiseBuf) {
    const s = this.src(buf, false); s.loop = false;
    const g = this.gain(0);
    this.chain(s, ...filters, g, out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gainPeak, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.start(t, Math.random() * 3, dur + 0.05);
    return g;
  }
  thump(t, f0, f1, dur, peak, out = this.sfx) {
    const o = this.ctx.createOscillator(); o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = this.gain(0); o.connect(g); g.connect(out);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.start(t); o.stop(t + dur + 0.05);
  }
  ring(t, f, dur, peak, out = this.sfx) {   // a metallic partial
    const o = this.ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
    const g = this.gain(0); o.connect(g); g.connect(out); g.connect(this.verbIn);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.002); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.start(t); o.stop(t + dur + 0.05);
  }
  impact(strength) {     // 0..1
    if (!this.ready) return;
    const t = this.ctx.currentTime, k = Math.min(1, strength);
    this.thump(t, 90 + k * 40, 32, 0.25 + k * 0.4, 0.5 + k * 0.6);
    this.burst(t, 0.08 + k * 0.25, [this.filt('lowpass', 1800 + k * 2000)], 0.4 + k * 0.5);
    // crumpling sheet metal: a few resonant bursts in a row
    const n = 2 + Math.floor(k * 6);
    for (let i = 0; i < n; i++) {
      const tt = t + i * (0.018 + Math.random() * 0.04);
      const g = this.burst(tt, 0.06 + Math.random() * 0.12, [this.filt('bandpass', 700 + Math.random() * 3000, 6 + Math.random() * 10)], (0.2 + k * 0.5) * (1 - i / n * 0.5));
      g.connect(this.verbIn);
    }
    for (let i = 0; i < 3 + k * 4; i++) this.ring(t + Math.random() * 0.03, 300 + Math.random() * 2600, 0.3 + Math.random() * 0.8 * k, 0.03 + k * 0.04);
    if (k > 0.7) this.glass(t + 0.02, k);
  }
  glass(t, k) {
    for (let i = 0; i < 14; i++) {
      const tt = t + Math.random() * 0.35 * k;
      this.ring(tt, 3000 + Math.random() * 6000, 0.08 + Math.random() * 0.3, 0.02 + Math.random() * 0.03);
      this.burst(tt, 0.03, [this.filt('highpass', 5000)], 0.12);
    }
  }
  knock(v = 0.4) {     // a wooden plank under a tyre
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.thump(t, 180 + Math.random() * 40, 90, 0.09, v * 0.5);
    this.burst(t, 0.05, [this.filt('bandpass', 600 + Math.random() * 300, 3)], v * 0.4);
  }
  suspension(k) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.thump(t, 70, 40, 0.18, Math.min(0.6, k * 0.5));
    this.burst(t, 0.07, [this.filt('bandpass', 1200, 4)], Math.min(0.15, k * 0.1));
    if (k > 0.5) this.ring(t + 0.01, 900 + Math.random() * 600, 0.25, 0.02);
  }
  misfire() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.burst(t, 0.07, [this.filt('lowpass', 1400)], 0.35);
    this.thump(t, 120, 50, 0.08, 0.3);
  }
  backfire() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) { const tt = t + i * 0.07; this.burst(tt, 0.18, [this.filt('lowpass', 2500)], 1.0).connect(this.verbIn); this.thump(tt, 160, 40, 0.25, 0.9); }
  }
  crankFail() { if (!this.ready) return; const t = this.ctx.currentTime; this.burst(t, 0.12, [this.filt('bandpass', 2400, 6)], 0.08); this.ring(t, 1800, 0.08, 0.02); }
  ignition(on) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    this.burst(t, 0.03, [this.filt('bandpass', 4000, 4)], 0.1);
    if (!on) this.ring(t + 0.05, 2600, 0.05, 0.015);
  }
  start() { if (!this.ready) return; const t = this.ctx.currentTime; this.thump(t, 90, 50, 0.3, 0.5); this.burst(t, 0.25, [this.filt('lowpass', 900)], 0.3); }
  shift() { if (!this.ready) return; const t = this.ctx.currentTime; this.thump(t, 60, 40, 0.07, 0.15); }
  ratchet(n = 6, rate = 0.045, f = 3500) {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < n; i++) { this.burst(t + i * rate, 0.02, [this.filt('bandpass', f + Math.random() * 600, 8)], 0.18); this.ring(t + i * rate, f * 0.6, 0.03, 0.015); }
  }
  impactGun(dur = 0.6) {     // installing a part
    if (!this.ready) return;
    const t = this.ctx.currentTime, C = this.ctx;
    const o = C.createOscillator(); o.type = 'sawtooth'; o.frequency.setValueAtTime(320, t); o.frequency.linearRampToValueAtTime(260, t + dur);
    const am = C.createOscillator(); am.frequency.value = 38; const amg = this.gain(0.5); am.connect(amg);
    const g = this.gain(0); amg.connect(g.gain);
    this.chain(o, this.filt('bandpass', 1800, 2), g, this.sfx);
    g.gain.setValueAtTime(0.0, t); g.gain.linearRampToValueAtTime(0.12, t + 0.03); g.gain.setValueAtTime(0.12, t + dur - 0.05); g.gain.linearRampToValueAtTime(0, t + dur);
    o.start(t); am.start(t); o.stop(t + dur + 0.05); am.stop(t + dur + 0.05);
    this.burst(t, dur, [this.filt('highpass', 3000)], 0.05);
    this.ring(t + dur, 1200, 0.4, 0.04); this.thump(t + dur, 150, 70, 0.12, 0.3);
  }
  partLost() {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    for (let i = 0; i < 5; i++) { const tt = t + 0.15 + i * (0.22 - i * 0.03); this.ring(tt, 500 + Math.random() * 900, 0.4, 0.05 / (i + 1)); this.burst(tt, 0.05, [this.filt('bandpass', 1500, 4)], 0.15 / (i + 1)); }
  }
  bird() {
    const t = this.ctx.currentTime + Math.random() * 0.3, C = this.ctx;
    const n = 2 + Math.floor(Math.random() * 4), base = 2800 + Math.random() * 1800;
    for (let i = 0; i < n; i++) {
      const o = C.createOscillator(); o.type = 'sine'; const tt = t + i * (0.09 + Math.random() * 0.06);
      o.frequency.setValueAtTime(base, tt); o.frequency.exponentialRampToValueAtTime(base * (0.7 + Math.random() * 0.6), tt + 0.07);
      const g = this.gain(0); o.connect(g); g.connect(this.sfx); g.connect(this.verbIn);
      g.gain.setValueAtTime(0, tt); g.gain.linearRampToValueAtTime(0.012, tt + 0.01); g.gain.exponentialRampToValueAtTime(0.0003, tt + 0.08);
      o.start(tt); o.stop(tt + 0.1);
    }
  }
  ui(kind = 'click') {
    if (!this.ready) return;
    const t = this.ctx.currentTime;
    if (kind === 'click') { this.burst(t, 0.02, [this.filt('bandpass', 3000, 3)], 0.12); }
    else if (kind === 'split') { this.ring(t, 1320, 0.25, 0.05); this.ring(t + 0.08, 1760, 0.35, 0.05); }
    else if (kind === 'exploit') { [523, 659, 784, 1046].forEach((f, i) => this.ring(t + i * 0.06, f, 0.5, 0.05)); this.burst(t, 0.3, [this.filt('bandpass', 6000, 2)], 0.05); }
    else if (kind === 'fanfare') { [392, 523, 659, 784, 1046, 1318].forEach((f, i) => this.ring(t + i * 0.09, f, 1.2, 0.06)); }
    else if (kind === 'deny') { this.ring(t, 220, 0.2, 0.05); this.ring(t + 0.12, 185, 0.3, 0.05); }
  }
}

// ───────────────────────── the radio ─────────────────────────
const NOTE = n => 440 * Math.pow(2, (n - 69) / 12);
function rng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; }; }

export const STATIONS = [
  { f: 88.3, call: 'KRST', name: 'RUST RADIO', genre: 'rock', bpm: 124 },
  { f: 93.9, call: 'KLOT', name: 'THE LOT', genre: 'lofi', bpm: 78 },
  { f: 99.5, call: 'KHWY', name: 'HIGHWAY COUNTRY', genre: 'country', bpm: 104 },
  { f: 104.1, call: 'KALM', name: 'CALM FM', genre: 'calm', bpm: 68 },
];
export const GLITCH_FREQ = 108.1;
const GLITCH_ST = { f: GLITCH_FREQ, call: '????', name: '█▓▒░ ▒▓█', genre: 'glitch', bpm: 50 };

class Radio {
  constructor(A) {
    this.A = A; const C = A.ctx;
    // car-speaker voicing: no deep bass, a bit of honk, a bit of crunch
    this.bus = C.createGain();
    const hp = A.filt('highpass', 110, 0.7), pk = A.filt('peaking', 2600, 1.2, 3), lp = A.filt('lowpass', 7800, 0.6);
    const sh = C.createWaveShaper(); sh.curve = A.curve(1.3);
    this.out = A.gain(0);
    A.chain(this.bus, hp, pk, sh, lp, this.out, A.master);
    // static between stations
    this.staticSrc = A.src(A.noiseBuf); this.staticG = A.gain(0);
    A.chain(this.staticSrc, A.filt('bandpass', 2600, 0.6), this.staticG, this.out);
    this.staticSrc.start();
    this.musicG = A.gain(1); this.musicG.connect(this.bus);
    this.station = null; this.next = 0; this.step = 0; this.t0 = C.currentTime;
    this.crackle = A.src(A.makeNoise(2, 'white')); this.crackleG = A.gain(0); A.chain(this.crackle, A.filt('highpass', 2000), this.crackleG, this.bus); this.crackle.start();
  }
  tuned() {
    const f = this.A.freq;
    if (Math.abs(f - GLITCH_FREQ) < 0.05) return { st: GLITCH_ST, q: 1 };
    let best = null, d = 9;
    for (const s of STATIONS) { const dd = Math.abs(s.f - f); if (dd < d) { d = dd; best = s; } }
    return { st: d < 0.45 ? best : null, q: Math.max(0, 1 - d / 0.45) };
  }
  /** seconds from now to the nearest beat of what's playing (null if nothing with a beat) */
  beatOffset() {
    if (!this.station || this.station.genre === 'glitch' || !this.A.radioOn || this.quality < 0.6) return null;
    const spb = 60 / this.station.bpm, ph = ((this.A.ctx.currentTime - this.t0 - (this.A.outputLatency || 0)) / spb) % 1;
    return Math.min(ph, 1 - ph) * spb;
  }
  update() {
    const A = this.A, C = A.ctx, t = C.currentTime;
    const { st, q } = this.tuned();
    this.quality = q;
    const on = A.radioOn ? A.musicVol : 0;
    A.set(this.out.gain, on * 0.9, 0.05);
    A.set(this.staticG.gain, (1 - q) * 0.09 + (st && q < 0.9 ? (1 - q) * 0.1 : 0), 0.05);
    A.set(this.musicG.gain, st ? Math.min(1, q * 1.4) : 0, 0.05);
    A.set(this.crackleG.gain, st && st.genre === 'lofi' ? 0.012 : 0, 0.2);
    if (st !== this.station) {
      this.station = st;
      if (st) { this.t0 = t - ((t * st.bpm / 60) % 1) * 60 / st.bpm; this.step = 0; this.next = this.t0 + 60 / st.bpm; this.r = rng(Math.round(st.f * 10)); this.bar = 0; }
    }
    if (!st || !A.radioOn) return;
    const s16 = 60 / st.bpm / 4;
    while (this.next < t + 0.15) {
      if (this.next > t - 0.05) this.play(st, this.step, this.next, s16);
      this.step++; this.next += s16 * (st.genre === 'lofi' && this.step % 2 ? 1.18 : st.genre === 'lofi' ? 0.82 : 1);
    }
  }

  // ── instruments (all routed into this.musicG) ──
  env(g, t, a, peak, d, sus = 0.0001) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.exponentialRampToValueAtTime(Math.max(0.0001, sus), t + a + d); }
  kick(t, v = 1) { const A = this.A; const o = A.ctx.createOscillator(); o.frequency.setValueAtTime(130, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.13); const g = A.gain(0); o.connect(g); g.connect(this.musicG); this.env(g, t, 0.003, 0.9 * v, 0.32); o.start(t); o.stop(t + 0.4); }
  snare(t, v = 1, brush = false) {
    const A = this.A;
    const g = A.burst(t, brush ? 0.22 : 0.16, [A.filt('highpass', brush ? 1800 : 900), A.filt('peaking', 2200, 1, 4)], (brush ? 0.12 : 0.45) * v, this.musicG);
    void g;
    if (!brush) { const o = A.ctx.createOscillator(); o.type = 'triangle'; o.frequency.setValueAtTime(200, t); o.frequency.exponentialRampToValueAtTime(150, t + 0.06); const og = A.gain(0); o.connect(og); og.connect(this.musicG); this.env(og, t, 0.002, 0.35 * v, 0.08); o.start(t); o.stop(t + 0.15); }
  }
  hat(t, v = 1, open = false) { const A = this.A; A.burst(t, open ? 0.25 : 0.045, [A.filt('highpass', 7000), A.filt('peaking', 10000, 1, 6)], 0.13 * v, this.musicG); }
  saw(t, f, dur, peak, cutoff, type = 'sawtooth', detune = 0, out = this.musicG, a = 0.005, rel = 0.08) {
    const A = this.A; const o = A.ctx.createOscillator(); o.type = type; o.frequency.value = f; o.detune.value = detune;
    const lp = A.filt('lowpass', cutoff, 0.9); const g = A.gain(0);
    A.chain(o, lp, g, out);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(peak, t + a); g.gain.setValueAtTime(peak, t + Math.max(a, dur - rel)); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + rel);
    o.start(t); o.stop(t + dur + rel + 0.05);
    return { o, lp, g };
  }
  guitar(t, root, dur, mute, v = 1) {     // distorted power chord
    const A = this.A;
    if (!this.dist) { this.dist = A.ctx.createWaveShaper(); this.dist.curve = A.curve(14); this.distOut = A.gain(0.12); A.chain(this.dist, A.filt('lowpass', 3200, 0.8), A.filt('peaking', 1400, 1, 5), A.filt('highpass', 120), this.distOut, this.musicG); }
    for (const [iv, dt] of [[0, -6], [7, 5], [12, 3]]) {
      const n = this.saw(t, NOTE(root + iv), mute ? 0.09 : dur, 0.33 * v, mute ? 1400 : 5000, 'sawtooth', dt, this.dist, 0.003, mute ? 0.04 : 0.15);
      void n;
    }
  }
  epiano(t, notes, dur, v = 1) {
    const A = this.A, C = A.ctx;
    for (const n of notes) {
      const car = C.createOscillator(), mod = C.createOscillator(); car.frequency.value = NOTE(n); mod.frequency.value = NOTE(n) * 1.0;
      const mg = A.gain(0); mod.connect(mg); mg.connect(car.frequency);
      mg.gain.setValueAtTime(NOTE(n) * 1.6, t); mg.gain.exponentialRampToValueAtTime(NOTE(n) * 0.08, t + 0.6);
      const g = A.gain(0); car.connect(g); g.connect(this.musicG);
      this.env(g, t, 0.006, 0.07 * v, dur + 0.6, 0.0001);
      car.start(t); mod.start(t); car.stop(t + dur + 0.8); mod.stop(t + dur + 0.8);
    }
  }
  pluck(t, f, v = 1, bright = 2600) { const n = this.saw(t, f, 0.25, 0.12 * v, bright, 'sawtooth', 0, this.musicG, 0.002, 0.35); n.lp.frequency.setValueAtTime(bright, t); n.lp.frequency.exponentialRampToValueAtTime(380, t + 0.3); }
  pad(t, notes, dur, v = 1) { for (const n of notes) for (const d of [-9, 8]) this.saw(t, NOTE(n), dur, 0.022 * v, 1500, 'sawtooth', d, this.musicG, 0.5, 0.9); }
  lead(t, f, dur, v = 1, type = 'triangle', glide = 0) {
    const A = this.A; const o = A.ctx.createOscillator(); o.type = type;
    if (glide) { o.frequency.setValueAtTime(f * Math.pow(2, -glide / 12), t); o.frequency.exponentialRampToValueAtTime(f, t + 0.12); } else o.frequency.value = f;
    const vib = A.ctx.createOscillator(); vib.frequency.value = 5.2; const vg = A.gain(f * 0.008); vib.connect(vg); vg.connect(o.frequency);
    const g = A.gain(0); A.chain(o, A.filt('lowpass', 2600), g, this.musicG);
    g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(0.09 * v, t + 0.04); g.gain.setValueAtTime(0.09 * v, t + dur * 0.8); g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.2);
    o.start(t); vib.start(t); o.stop(t + dur + 0.3); vib.stop(t + dur + 0.3);
  }

  play(st, step, t, s16) {
    const bar = Math.floor(step / 16), pos = step % 16, r = this.r;
    if (st.genre === 'rock') {
      const prog = [40, 40, 43, 45, 48, 50, 40, 40];   // E E G A C D E E (E2 = 40)
      const chorus = (bar % 16) >= 8, root = prog[bar % 8];
      const fill = bar % 8 === 7 && pos >= 12;
      if (fill) { this.snare(t, 0.6 + (pos - 12) * 0.12); if (pos === 15) this.kick(t); }
      else {
        if (pos === 0 || pos === 8 || pos === 6 && chorus || pos === 10 && r() < 0.4) this.kick(t);
        if (pos === 4 || pos === 12) this.snare(t);
        if (pos % 2 === 0) this.hat(t, pos % 4 === 0 ? 1 : 0.6, chorus && pos === 14);
      }
      if (pos % 2 === 0) this.saw(t, NOTE(root - 12 + 12), s16 * 1.6, 0.16, 520, 'sawtooth', 0, this.musicG, 0.005, 0.05);
      if (chorus) { if (pos === 0 || pos === 8) this.guitar(t, root + 12, s16 * 7.5, false); }
      else if (pos % 2 === 0) this.guitar(t, root + 12, s16, true, 0.9);
      if (chorus && pos % 4 === 2 && r() < 0.55) { const pent = [0, 3, 5, 7, 10, 12, 15]; this.lead(t, NOTE(64 + pent[Math.floor(r() * pent.length)]), s16 * 2, 0.8, 'sawtooth', 1); }
    } else if (st.genre === 'lofi') {
      const chords = [[50, 53, 57, 60, 64], [43, 53, 57, 59, 64], [48, 52, 55, 59, 62], [45, 49, 55, 58, 61]];   // Dm9 G13 Cmaj9 A7b9
      const c = chords[bar % 4];
      if (pos === 0 || pos === 10) this.kick(t, 0.7);
      if (pos === 4 || pos === 12) this.snare(t, 0.9, true);
      if (pos % 2 === 0) this.hat(t, 0.35 + (pos % 4 ? 0.1 : 0.25));
      if (pos === 0) this.epiano(t, c.slice(1), s16 * 6, 1);
      if (pos === 7 && r() < 0.6) this.epiano(t, c.slice(2), s16 * 3, 0.6);
      if (pos % 4 === 0) { const walk = [c[0], c[0] + 7, c[0] + 12, c[0] + 10][pos / 4]; this.saw(t, NOTE(walk - 12 + 12), s16 * 3.5, 0.13, 420, 'triangle', 0, this.musicG, 0.01, 0.1); }
      if (pos === 8 && bar % 2 === 1 && r() < 0.7) { const sc = [62, 64, 65, 67, 69, 72]; this.lead(t, NOTE(sc[Math.floor(r() * sc.length)] + 12), s16 * 3, 0.5, 'sine'); }
    } else if (st.genre === 'country') {
      const prog = [43, 43, 48, 48, 50, 50, 43, 43];   // G G C C D D G G
      const root = prog[bar % 8];
      const third = root === 50 ? 4 : 4;
      if (pos === 0 || pos === 8) { this.kick(t, 0.6); this.saw(t, NOTE(pos === 0 ? root : root + 7), s16 * 3, 0.17, 600, 'triangle', 0, this.musicG, 0.004, 0.08); }
      if (pos === 4 || pos === 12) { this.snare(t, 0.55); for (const iv of [12, 12 + third, 19, 24]) this.pluck(t + Math.random() * 0.012, NOTE(root + iv), 0.9, 3200); }
      if (pos % 2 === 0) this.hat(t, 0.25);
      if (pos === 0 && bar % 2 === 0) { const mel = [71, 74, 76, 79, 81, 83]; this.lead(t + s16 * 2, NOTE(mel[Math.floor(r() * mel.length)]), s16 * 10, 0.7, 'sine', 2); }
    } else if (st.genre === 'calm') {
      const prog = [[50, 57, 62, 66], [47, 54, 59, 62], [43, 55, 59, 62], [45, 52, 57, 61]];   // D Bm G A
      const c = prog[bar % 4];
      if (pos === 0) { this.pad(t, c, s16 * 15, 1); this.saw(t, NOTE(c[0] - 12), s16 * 15, 0.1, 300, 'sine', 0, this.musicG, 0.3, 0.6); }
      if (pos % 4 === 0) { const mel = [74, 76, 78, 81, 83, 86]; if (r() < 0.6) this.lead(t, NOTE(mel[Math.floor(r() * mel.length)]), s16 * 3.6, 0.55, 'sine'); }
    } else if (st.genre === 'glitch') {
      if (pos === 0) { this.saw(t, 36.7 * (1 + r() * 0.03), s16 * 16, 0.07, 240, 'sawtooth', -30, this.musicG, 1.5, 1.5); this.saw(t, 55.1, s16 * 16, 0.05, 300, 'square', 22, this.musicG, 2, 1.5); }
      if (r() < 0.2) this.lead(t, 200 + r() * 3000, s16 * 0.4, 0.4, 'square');
      if (pos === 8 && r() < 0.5) this.A.burst(t, 0.6, [this.A.filt('bandpass', 300 + r() * 900, 12)], 0.2, this.musicG);
    }
  }
}
