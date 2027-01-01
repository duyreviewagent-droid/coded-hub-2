'use strict';
// WebAudio engine: mirrors the Mac AVAudioEngine graph (sfx mixer + room reverb, music mixer + hall reverb,
// three varispeed loops, two crossfading music players).
const LS = {
  get(k, d) { try { const v = localStorage.getItem('orbrun.' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem('orbrun.' + k, JSON.stringify(v)); } catch (e) { } },
  remove(k) { try { localStorage.removeItem('orbrun.' + k); } catch (e) { } },
};

const Snd = {
  ctx: null, ok: false,
  lib: null,
  buffers: {}, loops: {}, loopVol: {},
  players: [], active: null, fadeRate: 1.5,
  trackBuffers: {}, currentTrack: -1, pendingTrack: null, musicPlaying: false,
  _musicOn: LS.get('musicOn', true), _sfxOn: LS.get('sfxOn', true),
  get musicOn() { return this._musicOn; },
  set musicOn(v) { this._musicOn = v; LS.set('musicOn', v); if (this.musicMix) this.musicMix.gain.value = v ? 0.6 : 0; },
  get sfxOn() { return this._sfxOn; },
  set sfxOn(v) { this._sfxOn = v; LS.set('sfxOn', v); if (this.sfxMix) this.sfxMix.gain.value = v ? 1 : 0; },

  impulse(seconds, decay) {
    const ctx = this.ctx, n = Math.floor(seconds * ctx.sampleRate);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay);
    }
    return b;
  },
  mono(a) { const b = this.ctx.createBuffer(1, a.length, this.lib.SR); b.copyToChannel(a, 0); return b; },

  // called on the first user gesture
  unlock() {
    if (this.ctx) { if (this.ctx.state !== 'running') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try { if (navigator.audioSession) navigator.audioSession.type = 'playback'; } catch (e) { }
    const ctx = this.ctx = new AC();
    if (ctx.state !== 'running') ctx.resume();
    this.lib = synthLib();
    const S = this.lib.Sfx;
    const mkBus = (wet, ir) => {
      const input = ctx.createGain(), dry = ctx.createGain(), w = ctx.createGain(), conv = ctx.createConvolver();
      conv.buffer = ir; dry.gain.value = 1 - wet; w.gain.value = wet * 1.6;
      input.connect(dry); input.connect(conv); conv.connect(w);
      dry.connect(ctx.destination); w.connect(ctx.destination);
      return input;
    };
    this.sfxMix = mkBus(0.12, this.impulse(0.9, 3));
    this.musicMix = mkBus(0.24, this.impulse(2.8, 2.5));
    this.sfxMix.gain.value = this.sfxOn ? 1 : 0;
    this.musicMix.gain.value = this.musicOn ? 0.6 : 0;
    this.buffers = {
      thud: [0.85, 1, 1.15].map(k => this.mono(S.thud(k))),
      clank: [0.9, 1, 1.12].map(k => this.mono(S.clank(k))),
      crash: [this.mono(S.crash())],
      click: [this.mono(S.click())],
      place: [this.mono(S.place())],
      erase: [this.mono(S.erase())],
      whoosh: [this.mono(S.whoosh())],
      jingle: [this.mono(S.jingle())],
      best: [this.mono(S.best())],
      checkpoint: [this.mono(S.checkpoint())],
      portal: [this.mono(S.portal())],
    };
    const loopData = { roll: S.roll(), wind: S.wind(), saw: S.sawWhine() };
    for (const name in loopData) {
      const src = ctx.createBufferSource(); src.buffer = this.mono(loopData[name]); src.loop = true;
      const g = ctx.createGain(); g.gain.value = 0;
      const p = ctx.createStereoPanner ? ctx.createStereoPanner() : null;
      src.connect(g); if (p) { g.connect(p); p.connect(this.sfxMix); } else g.connect(this.sfxMix);
      src.start();
      this.loops[name] = { src, g, p, vol: 0 };
      this.loopVol[name] = 0;
    }
    for (let i = 0; i < 2; i++) {
      const g = ctx.createGain(); g.gain.value = 0; g.connect(this.musicMix);
      this.players.push({ g, vol: 0, target: 0, src: null, buf: null, startAt: 0, pausedAt: null });
    }
    this.ok = true;
    this.renderMusic();
  },

  renderMusic() {
    const done = (i, L, R) => {
      const b = this.ctx.createBuffer(2, L.length, this.lib.SR);
      b.copyToChannel(L, 0); b.copyToChannel(R, 1);
      this.trackBuffers[i] = b;
      if (this.pendingTrack === i) this.startTrack(i);
    };
    // render the most-wanted track first
    const order = [0, 1, 2, 3];
    if (this.currentTrack > 0) { order.splice(order.indexOf(this.currentTrack), 1); order.unshift(this.currentTrack); }
    let worker = null;
    try {
      const src = synthLib.toString() + '\nconst L_=synthLib();\nonmessage=e=>{const i=e.data;const [l,r]=L_.render(L_.tracks[i]);postMessage({i,l,r},[l.buffer,r.buffer]);};';
      worker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    } catch (e) { worker = null; }
    if (worker) {
      let failed = false;
      worker.onmessage = e => done(e.data.i, e.data.l, e.data.r);
      worker.onerror = () => { if (!failed) { failed = true; this.renderOnMain(order.filter(i => !this.trackBuffers[i]), done); } };
      for (const i of order) worker.postMessage(i);
    } else this.renderOnMain(order, done);
  },
  renderOnMain(order, done) {
    let k = 0;
    const next = () => {
      if (k >= order.length) return;
      const i = order[k++];
      const [L, R] = this.lib.render(this.lib.tracks[i]);
      done(i, L, R);
      setTimeout(next, 60);
    };
    setTimeout(next, 30);
  },

  play(name, volume = 1, pan = 0) {
    if (!this.ok || !this.sfxOn) return;
    const list = this.buffers[name]; if (!list) return;
    const ctx = this.ctx;
    const src = ctx.createBufferSource(); src.buffer = list[Math.floor(Math.random() * list.length)];
    const g = ctx.createGain(); g.gain.value = volume;
    src.connect(g);
    if (pan && ctx.createStereoPanner) { const p = ctx.createStereoPanner(); p.pan.value = pan; g.connect(p); p.connect(this.sfxMix); }
    else g.connect(this.sfxMix);
    src.start();
  },

  setLoop(name, volume, rate = 1, pan = 0) {
    const l = this.loops[name];
    this.loopVol[name] = volume;
    if (!l) return;
    const r = Math.max(0.25, Math.min(4, rate));
    if (Math.abs(l.src.playbackRate.value - r) > 0.002) l.src.playbackRate.value = r;
    if (l.p && Math.abs(l.p.pan.value - pan) > 0.005) l.p.pan.value = pan;
  },

  playMusic(i, restart = false) {
    if (i === this.currentTrack && this.musicPlaying && !restart) return;
    this.currentTrack = i;
    this.musicPlaying = true;
    this.fadeRate = 1.5;
    if (this.ok && this.trackBuffers[i]) this.startTrack(i); else this.pendingTrack = i;
  },

  startPlayer(p, offset) {
    const src = this.ctx.createBufferSource(); src.buffer = p.buf; src.loop = true;
    src.connect(p.g);
    src.start(0, offset % p.buf.duration);
    p.src = src; p.startAt = this.ctx.currentTime - offset; p.pausedAt = null;
  },
  stopPlayer(p) { if (p.src) { try { p.src.stop(); } catch (e) { } p.src.disconnect(); p.src = null; } p.pausedAt = null; },

  startTrack(i) {
    const buf = this.trackBuffers[i];
    if (!buf || !this.ok) return;
    this.pendingTrack = null;
    const next = this.active === this.players[0] ? this.players[1] : this.players[0];
    if (this.active) this.active.target = 0;
    this.stopPlayer(next);
    next.vol = 0; next.g.gain.value = 0;
    next.buf = buf;
    this.startPlayer(next, 0);
    next.target = 1;
    this.active = next;
  },

  pauseMusic() {
    const a = this.active;
    if (!a || !a.src) return;
    a.pausedAt = (this.ctx.currentTime - a.startAt) % a.buf.duration;
    try { a.src.stop(); } catch (e) { }
    a.src.disconnect(); a.src = null;
  },
  resumeMusic() {
    const a = this.active;
    if (this.musicPlaying && a && !a.src && a.pausedAt != null && a.buf) this.startPlayer(a, a.pausedAt);
  },

  stopMusic(fadeTime = 0.3) {
    this.musicPlaying = false;
    this.pendingTrack = null;
    this.fadeRate = 1 / Math.max(0.05, fadeTime);
    if (this.active) this.active.target = 0;
  },

  tick(dt) {
    if (!this.ok) return;
    for (const p of this.players) {
      const step = this.fadeRate * dt;
      if (p.vol < p.target) p.vol = Math.min(p.target, p.vol + step);
      else if (p.vol > p.target) {
        p.vol = Math.max(p.target, p.vol - step);
        if (p.vol === 0) this.stopPlayer(p);
      }
      p.g.gain.value = p.vol;
    }
    for (const name in this.loops) {
      const l = this.loops[name];
      const target = this.loopVol[name] || 0;
      l.vol += (target - l.vol) * Math.min(1, dt * 12);
      l.g.gain.value = l.vol;
    }
  },
};
