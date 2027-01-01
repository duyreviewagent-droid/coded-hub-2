// HUD overlay (port of HUD.swift, drawn on a 2D canvas) plus keyboard / mouse / touch input.
// Touch: left half = floating joystick, right half = drag to look (pinch to zoom), on-screen buttons.

const SANS = '600 {s}px "Avenir Next", "AvenirNext-DemiBold", "Helvetica Neue", system-ui, sans-serif';
const SANSR = '400 {s}px "Avenir Next", "AvenirNext-Regular", "Helvetica Neue", system-ui, sans-serif';
const SERIF = '400 {s}px Didot, "Bodoni 72", "Times New Roman", serif';
const F = (f, s) => f.replace('{s}', s);
export const rgb = (r, g, b, a = 1) => `rgba(${Math.round(r * 255)},${Math.round(g * 255)},${Math.round(b * 255)},${a})`;
const W_ = a => `rgba(255,255,255,${a})`;

export const IS_TOUCH = ('ontouchstart' in window) || navigator.maxTouchPoints > 0;

export class Input {
  constructor(el) {
    this.el = el;
    this.keys = new Set(); this.virt = new Set();
    this.presses = [];
    this.mdx = 0; this.mdy = 0; this.scroll = 0;
    this.touchUsed = IS_TOUCH;
    this.joy = null; this.joyVec = { x: 0, y: 0 };
    this.looks = new Map();
    this.pinchD = 0;
    this.buttons = [];
    this.btnTouch = new Map();
    this.creepToggle = false;
    this.mode = 'title';
    this.panelButtons = [];
    this.onGesture = null;
    window.addEventListener('keydown', e => {
      if (e.metaKey) return;
      if (!e.repeat) this.presses.push(e.code);
      this.keys.add(e.code);
      if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
      this.onGesture && this.onGesture();
    });
    window.addEventListener('keyup', e => this.keys.delete(e.code));
    window.addEventListener('blur', () => { this.keys.clear(); this.virt.clear(); this.joy = null; this.looks.clear(); this.btnTouch.clear(); this.creepToggle = false; });
    // mouse: drag to look, wheel to zoom, click on menus
    let drag = null;
    el.addEventListener('mousedown', e => {
      this.onGesture && this.onGesture();
      if (this.handleTap(e.clientX, e.clientY, true)) return;
      drag = { x: e.clientX, y: e.clientY };
    });
    window.addEventListener('mousemove', e => {
      if (!drag) return;
      this.mdx += e.clientX - drag.x; this.mdy += e.clientY - drag.y;
      drag.x = e.clientX; drag.y = e.clientY;
    });
    window.addEventListener('mouseup', () => { drag = null; });
    el.addEventListener('wheel', e => { this.scroll += -e.deltaY / 100; e.preventDefault(); }, { passive: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
    // touch
    const opt = { passive: false };
    el.addEventListener('touchstart', e => { e.preventDefault(); this.touchUsed = true; this.onGesture && this.onGesture(); for (const t of e.changedTouches) this.tStart(t); }, opt);
    el.addEventListener('touchmove', e => { e.preventDefault(); for (const t of e.changedTouches) this.tMove(t); this.pinch(); }, opt);
    const end = e => { e.preventDefault(); for (const t of e.changedTouches) this.tEnd(t); };
    el.addEventListener('touchend', end, opt);
    el.addEventListener('touchcancel', end, opt);
  }
  isDown(code) { return this.keys.has(code) || this.virt.has(code); }
  get shift() { return this.isDown('ShiftLeft') || this.isDown('ShiftRight'); }
  get ctrl() { return this.isDown('ControlLeft') || this.isDown('ControlRight'); }
  takeMouse() { const r = { mdx: this.mdx, mdy: this.mdy, scroll: this.scroll }; this.mdx = 0; this.mdy = 0; this.scroll = 0; return r; }
  drainPresses() { const p = this.presses; this.presses = []; return p; }
  press(code) { this.presses.push(code); }

  // Menus (title, summary, pause, help) are tapped/clicked anywhere or on their buttons.
  handleTap(x, y, mouse) {
    for (const b of this.panelButtons) if (Math.abs(x - b.x) < b.w / 2 && Math.abs(y - b.y) < b.h / 2) { this.press(b.key); return true; }
    if (this.mode === 'help') { this.press('KeyH'); return true; }
    if (this.mode === 'title' || this.mode === 'summary') {
      if (!mouse) { for (const b of this.buttons) if (b.menu && Math.hypot(x - b.x, y - b.y) < b.r + 8) { this.press(b.key); return true; } }
      this.press('Space'); return true;
    }
    if (this.mode === 'paused') return true;
    return false;
  }
  tStart(t) {
    const x = t.clientX, y = t.clientY;
    if (this.mode !== 'playing' && this.mode !== 'respawning') { this.handleTap(x, y, false); return; }
    for (const b of this.buttons) {
      if (Math.hypot(x - b.x, y - b.y) < b.r + 10) {
        this.btnTouch.set(t.identifier, b);
        b.down = true;
        if (b.kind === 'hold') this.virt.add(b.key);
        else if (b.kind === 'tap') this.press(b.key);
        else if (b.kind === 'toggle') { this.creepToggle = !this.creepToggle; if (this.creepToggle) this.virt.add(b.key); else this.virt.delete(b.key); }
        return;
      }
    }
    const W = window.innerWidth;
    if (x < W * 0.45 && !this.joy && y > 150) {
      this.joy = { id: t.identifier, ox: x, oy: y, x, y };
      this.joyVec = { x: 0, y: 0 };
      return;
    }
    this.looks.set(t.identifier, { x, y });
    if (this.looks.size === 2) { const [a, b] = [...this.looks.values()]; this.pinchD = Math.hypot(a.x - b.x, a.y - b.y); }
  }
  tMove(t) {
    const x = t.clientX, y = t.clientY;
    if (this.joy && t.identifier === this.joy.id) {
      let dx = x - this.joy.ox, dy = y - this.joy.oy;
      const R = 62, d = Math.hypot(dx, dy);
      if (d > R) { this.joy.ox += dx / d * (d - R); this.joy.oy += dy / d * (d - R); dx = x - this.joy.ox; dy = y - this.joy.oy; }
      this.joy.x = x; this.joy.y = y;
      const k = Math.min(1, Math.hypot(dx, dy) / R);
      const dead = 0.12;
      const m = k < dead ? 0 : (k - dead) / (1 - dead);
      const dl = Math.max(1e-6, Math.hypot(dx, dy));
      this.joyVec = { x: dx / dl * m, y: -dy / dl * m };
      return;
    }
    const l = this.looks.get(t.identifier);
    if (l) {
      if (this.looks.size === 1) { this.mdx += (x - l.x) * 1.6; this.mdy += (y - l.y) * 1.6; }
      l.x = x; l.y = y;
    }
  }
  pinch() {
    if (this.looks.size !== 2) return;
    const [a, b] = [...this.looks.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (this.pinchD > 0) this.scroll += (d - this.pinchD) / 40;
    this.pinchD = d;
  }
  tEnd(t) {
    if (this.joy && t.identifier === this.joy.id) { this.joy = null; this.joyVec = { x: 0, y: 0 }; return; }
    const b = this.btnTouch.get(t.identifier);
    if (b) {
      this.btnTouch.delete(t.identifier);
      b.down = false;
      if (b.kind === 'hold') this.virt.delete(b.key);
      return;
    }
    this.looks.delete(t.identifier);
    this.pinchD = 0;
  }
  layoutButtons(W, H) {
    const B = (id, label, x, y, r, kind, key, menu = false) => ({ id, label, x, y, r, kind, key, menu, down: false });
    const old = new Map(this.buttons.map(b => [b.id, b]));
    this.buttons = [
      B('jump', 'JUMP', W - 88, H - 98, 48, 'hold', 'Space'),
      B('eat', 'EAT', W - 204, H - 66, 37, 'hold', 'KeyE'),
      B('carry', 'CARRY', W - 92, H - 218, 35, 'tap', 'KeyF'),
      B('dash', 'DASH', W - 212, H - 170, 35, 'hold', 'ShiftLeft'),
      B('creep', 'CREEP', W - 306, H - 58, 31, 'toggle', 'KeyC'),
      B('sniff', 'SNIFF', W - 312, H - 140, 27, 'tap', 'KeyR'),
      B('squeak', 'SQUEAK', W - 186, H - 266, 27, 'tap', 'KeyQ'),
      B('pause', 'II', W - 36, 92, 19, 'tap', 'Escape'),
      B('help', '?', W - 82, 92, 19, 'tap', 'KeyH', true),
      B('view', 'EYE', W - 128, 92, 19, 'tap', 'KeyV'),
      B('music', '♪', W - 174, 92, 19, 'tap', 'KeyM', true),
      B('boxes', '▣', W - 220, 92, 19, 'tap', 'KeyB'),
    ];
    for (const b of this.buttons) { const o = old.get(b.id); if (o) b.down = o.down; }
  }
}

export class HUD {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.W = 0; this.H = 0; this.dpr = 1;
    this.toast = { text: '', sub: '', color: '#fff', until: 0, alpha: 0, subAlpha: 0 };
    this.savedUntil = 0; this.savedAlpha = 0;
    this.title = true; this.record = '';
    this.help = false; this.paused = false;
    this.summary = null;
    this.fade = 0;
  }
  resize(W, H, dpr) {
    this.W = W; this.H = H; this.dpr = dpr;
    this.cv.width = Math.round(W * dpr); this.cv.height = Math.round(H * dpr);
    this.cv.style.width = W + 'px'; this.cv.style.height = H + 'px';
  }
  showToast(text, sub = '', color = '#fff', duration = 3, now) {
    Object.assign(this.toast, { text, sub, color, until: now + duration, alpha: 1, subAlpha: sub ? 1 : 0 });
  }
  flashSaved(now) { this.savedUntil = now + 1.4; }

  text(s, x, y, font, color, align = 'left', shadow = false) {
    const c = this.ctx;
    c.font = font; c.textAlign = align; c.textBaseline = 'middle';
    if (shadow) { c.fillStyle = 'rgba(0,0,0,0.6)'; c.fillText(s, x + 1.5, y + 1.5); }
    c.fillStyle = color; c.fillText(s, x, y);
  }
  rr(x, y, w, h, r) { const c = this.ctx; c.beginPath(); c.roundRect ? c.roundRect(x, y, w, h, r) : c.rect(x, y, w, h); }
  panel(w, h) {
    const c = this.ctx, x = this.W / 2 - w / 2, y = this.H / 2 - h / 2;
    this.rr(x, y, w, h, 16);
    c.fillStyle = 'rgba(5,5,5,0.93)'; c.fill();
    c.strokeStyle = W_(0.12); c.lineWidth = 1; c.stroke();
  }

  draw(st, now, input) {
    const c = this.ctx, W = this.W, H = this.H;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.clearRect(0, 0, W, H);
    const touch = input.touchUsed;
    input.panelButtons = [];
    const cx = W / 2, cy = H / 2;
    // scale big panels down on small screens
    const k = Math.min(1, W / 1000, H / 700);

    if (this.title) {
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, 0, W, H);
      c.save(); c.translate(cx, cy); c.scale(k, k);
      this.text('SCURRY', 0, -150, F(SERIF, 96), rgb(0.97, 0.94, 0.88), 'center', true);
      this.text('one night in the kitchen, as a rat', 0, -88, F(SANSR, 20), rgb(0.9, 0.85, 0.75), 'center');
      const lines = [
        'Kitchen, hallway, living room, pantry. Eat to keep your belly full; carry food home to your hole.',
        'The cat sleeps in the corner. Traps line the walls. Someone might come down for a snack.',
        'Get home before 5:30 AM.',
      ];
      lines.forEach((s, i) => this.text(s, 0, -30 + i * 24, F(SANSR, 15), W_(0.75), 'center'));
      if (this.record) this.text(this.record, 0, 60, F(SANS, 13), rgb(1, 0.85, 0.55), 'center');
      const a = 0.35 + 0.65 * (0.5 + 0.5 * Math.cos(now * Math.PI / 0.9));
      this.text(touch ? 'TAP  TO  BEGIN' : 'PRESS  SPACE  TO  BEGIN', 0, 120, F(SANS, 18), W_(a), 'center');
      this.text(touch ? '?  controls     ♪  music on/off' : 'H  controls     M  music on/off', 0, 160, F(SANSR, 12), W_(0.5), 'center');
      c.restore();
      if (touch) this.drawButtons(input, b => b.menu);
    } else if (!this.summary) {
      this.drawGame(st, now, input, touch);
    }

    if (this.summary) {
      c.save(); c.translate(cx, cy); c.scale(k, k); c.translate(-cx, -cy);
      this.panel(520, 330);
      this.text(this.summary.title, cx, cy - 120, F(SERIF, 30), '#fff', 'center');
      this.summary.lines.forEach((s, i) => this.text(s, cx, cy - 60 + i * 28, F(SANSR, 16), W_(0.85), 'center'));
      this.text(touch ? 'TAP  next night' : 'SPACE  next night', cx, cy + 135, F(SANS, 14), rgb(1, 0.85, 0.55), 'center');
      c.restore();
    }
    if (this.paused) {
      c.save(); c.translate(cx, cy); c.scale(k, k); c.translate(-cx, -cy);
      this.panel(360, touch ? 210 : 150);
      this.text('PAUSED', cx, cy - (touch ? 55 : 25), F(SANS, 28), '#fff', 'center');
      if (touch) {
        const btn = (label, x, key) => {
          this.rr(x - 75, cy + 5, 150, 48, 12); c.fillStyle = W_(0.1); c.fill(); c.strokeStyle = W_(0.25); c.stroke();
          this.text(label, x, cy + 29, F(SANS, 16), '#fff', 'center');
          input.panelButtons.push({ x: cx + (x - cx) * k, y: cy + 29 * k, w: 150 * k, h: 48 * k, key });
        };
        btn('RESUME', cx - 80, 'Escape');
        btn('NEW NIGHT', cx + 80, 'KeyN');
      } else this.text('ESC resume   ·   N new night', cx, cy + 25, F(SANSR, 13), W_(0.7), 'center');
      c.restore();
    }
    if (this.help) this.drawHelp(touch, k);

    // toast
    const t = this.toast;
    if (now > t.until) { t.alpha = Math.max(0, t.alpha - 0.04); t.subAlpha = Math.max(0, t.subAlpha - 0.04); }
    if (t.alpha > 0 && !this.title && !this.summary) {
      c.globalAlpha = t.alpha;
      this.text(t.text, cx, H * 0.32, F(SANS, Math.round(34 * Math.max(0.75, k))), t.color, 'center', true);
      c.globalAlpha = t.subAlpha;
      this.text(t.sub, cx, H * 0.32 + 34, F(SANSR, 17), '#fff', 'center', true);
      c.globalAlpha = 1;
    }
    this.savedAlpha = now < this.savedUntil ? 1 : Math.max(0, this.savedAlpha - 0.05);
    if (this.savedAlpha > 0) { c.globalAlpha = this.savedAlpha; this.text('SAVED', W - 24, touch ? 146 : H - 40, F(SANS, 13), rgb(0.7, 1, 0.75), 'right'); c.globalAlpha = 1; }
    if (this.fade > 0) { c.fillStyle = `rgba(0,0,0,${this.fade})`; c.fillRect(0, 0, W, H); }
  }

  drawGame(st, now, input, touch) {
    const c = this.ctx, W = this.W, H = this.H;
    // top-left: clock, night · room
    const lx = touch ? 62 : 26;
    this.text(st.clock, lx, 34, F(SANS, 26), '#fff', 'left', true);
    this.text(st.room ? `NIGHT ${st.night}  ·  ${st.room}` : `NIGHT ${st.night}`, lx + 1, 58, F(SANS, 12), W_(0.6));
    // top-right: stash, carrying
    this.text(`STASH ${st.stash}`, W - 26, 34, F(SANS, 22), '#fff', 'right', true);
    if (st.carrying) this.text(`carrying ${st.carrying}`, W - 26, touch ? 120 : 58, F(SANSR, 13), rgb(1, 0.85, 0.55), 'right');
    this.text(st.threat, W / 2, 34, F(SANS, 15), st.threatColor, 'center', true);
    if (st.spotted > 0.01) {
      const w = st.spotted * 220;
      this.rr(W / 2 - w / 2, 49, w, 6, 3); c.fillStyle = rgb(1, 0.35, 0.25); c.fill();
    }
    // status cluster: bottom-left on Mac, under the clock on touch (the joystick lives bottom-left)
    const bx = lx, by = touch ? 84 : H - 116;
    const bar = (name, y, v, col) => {
      this.text(name, bx, y, F(SANS, 11), W_(0.65));
      this.rr(bx, y + 9, 180, 8, 4); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fill(); c.strokeStyle = W_(0.15); c.lineWidth = 1; c.stroke();
      if (v > 0.002) { this.rr(bx, y + 9, 180 * v, 8, 4); c.fillStyle = col; c.fill(); }
    };
    // lives
    for (let i = 0; i < 3; i++) {
      c.globalAlpha = i < st.lives ? 1 : 0.15;
      c.beginPath(); c.ellipse(bx + 8 + i * 22, by, 8, 5.5, 0, 0, Math.PI * 2);
      c.fillStyle = rgb(0.85, 0.7, 0.65); c.fill(); c.strokeStyle = 'rgba(0,0,0,0.4)'; c.stroke();
    }
    c.globalAlpha = 1;
    if (st.hidden) {
      if (touch) this.text(`HIDDEN · ${st.hidden}`, bx + 80, by, F(SANS, 13), rgb(0.6, 1, 0.7));
      else this.text(`HIDDEN · ${st.hidden}`, bx, by - 32, F(SANS, 13), rgb(0.6, 1, 0.7));
    }
    bar('BELLY', by + 23, st.belly, st.belly < 0.15 ? rgb(1, 0.35, 0.25) : rgb(0.95, 0.72, 0.3));
    bar('STAMINA', by + 57, st.stamina, rgb(0.55, 0.85, 0.95));
    // visibility eye + noise ring (the pupil is a child of the eye, so it squashes with it)
    const ex = bx + 220, ey = by + 36, v = st.visibility, ys = 0.25 + v * 0.75;
    c.beginPath(); c.ellipse(ex, ey, 17, 9 * ys, 0, 0, Math.PI * 2);
    const g = 0.3 + v * 0.7; c.fillStyle = `rgba(${Math.round(g * 255)},${Math.round(g * 255)},${Math.round(g * 255)},0.85)`; c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.5)'; c.stroke();
    const pr = 5 * (0.6 + v * 0.8);
    c.beginPath(); c.ellipse(ex, ey, pr, pr * ys, 0, 0, Math.PI * 2); c.fillStyle = '#000'; c.fill();
    this.text('SEEN', ex, ey + 20, F(SANS, 10), W_(0.6), 'center');
    const nx = bx + 270;
    c.beginPath(); c.arc(nx, ey, 10 * (0.4 + st.noise * 1.6), 0, Math.PI * 2);
    c.strokeStyle = rgb(1, 0.9, 0.6, 0.25 + st.noise * 0.75); c.lineWidth = 2; c.stroke(); c.lineWidth = 1;
    this.text('NOISE', nx, ey + 20, F(SANS, 10), W_(0.6), 'center');
    // prompt
    if (st.prompt) {
      const pw = touch ? Math.min(W - 420, 640) : W;
      const font = F(SANS, 17);
      c.font = font;
      let s = st.prompt;
      if (touch && c.measureText(s).width > pw) { c.font = F(SANS, 14); }
      this.text(s, touch ? W / 2 - 20 : W / 2, H - (touch ? 34 : 70), c.font, '#fff', 'center', true);
    }
    if (!touch) this.text('H  help    ESC  pause', W - 24, H - 20, F(SANSR, 11), W_(0.4), 'right');
    if (touch) {
      this.drawButtons(input, () => true);
      const j = input.joy;
      if (j) {
        c.beginPath(); c.arc(j.ox, j.oy, 62, 0, Math.PI * 2); c.fillStyle = W_(0.08); c.fill(); c.strokeStyle = W_(0.3); c.lineWidth = 2; c.stroke();
        const dx = j.x - j.ox, dy = j.y - j.oy, d = Math.hypot(dx, dy), m = Math.min(d, 62) / Math.max(d, 1e-6);
        c.beginPath(); c.arc(j.ox + dx * m, j.oy + dy * m, 26, 0, Math.PI * 2); c.fillStyle = W_(0.35); c.fill();
        c.lineWidth = 1;
      } else {
        // ghost stick so players know where to put their thumb
        const gx = 120, gy = H - 120;
        c.beginPath(); c.arc(gx, gy, 62, 0, Math.PI * 2); c.strokeStyle = W_(0.12); c.lineWidth = 2; c.stroke();
        c.beginPath(); c.arc(gx, gy, 24, 0, Math.PI * 2); c.fillStyle = W_(0.1); c.fill();
        c.lineWidth = 1;
        this.text('MOVE', gx, gy, F(SANS, 11), W_(0.35), 'center');
      }
    }
  }

  drawButtons(input, filter) {
    const c = this.ctx;
    for (const b of input.buttons) {
      if (!filter(b)) continue;
      const active = b.down || (b.kind === 'toggle' && input.creepToggle);
      c.beginPath(); c.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      c.fillStyle = active ? 'rgba(255,220,150,0.38)' : 'rgba(10,10,14,0.38)'; c.fill();
      c.strokeStyle = active ? 'rgba(255,225,160,0.9)' : W_(0.35); c.lineWidth = 1.5; c.stroke(); c.lineWidth = 1;
      const fs = b.r >= 40 ? 15 : b.r >= 30 ? 12 : b.r >= 24 ? 10 : 12;
      this.text(b.label, b.x, b.y + 1, F(SANS, fs), active ? '#fff' : W_(0.85), 'center');
    }
  }

  drawHelp(touch, k) {
    const c = this.ctx, cx = this.W / 2, cy = this.H / 2;
    c.save(); c.translate(cx, cy); c.scale(k, k); c.translate(-cx, -cy);
    this.panel(620, 470);
    this.text('CONTROLS', cx, cy - 200, F(SANS, 20), '#fff', 'center');
    const rows = touch ? [
      ['LEFT STICK', 'scurry (relative to the camera)'],
      ['DASH  (hold)', 'dash — burns stamina, loud on tiles'],
      ['CREEP', 'toggle creep — slow, silent; the safe way to take trap bait'],
      ['JUMP', 'hop (about 55 cm)  ·  on a wall: kick off'],
      ['walk into', 'table & chair legs, the dish towel, bin bag: climb'],
      ['EAT  (hold)', 'eat'],
      ['CARRY', 'pick up / drop food  ·  bring it to your hole'],
      ['SNIFF', 'rear up and sniff — nearby food glints'],
      ['SQUEAK', 'squeak (the cat will hear)'],
      ['DRAG RIGHT SIDE', 'look around  ·  PINCH  zoom'],
      ['EYE', "rat's-eye view"],
      ['♪   ▣   II   ?', 'music  ·  show colliders  ·  pause  ·  help'],
    ] : [
      ['W A S D', 'scurry (relative to the camera)'],
      ['SHIFT', 'dash — burns stamina, loud on tiles'],
      ['C  /  CTRL', 'creep — slow, silent; the safe way to take trap bait'],
      ['SPACE', 'hop (about 55 cm)  ·  on a wall: kick off'],
      ['walk into', 'table & chair legs, the dish towel, bin bag: climb'],
      ['E  (hold)', 'eat'],
      ['F', 'pick up / drop food  ·  bring it to your hole'],
      ['R', 'rear up and sniff — nearby food glints'],
      ['Q', 'squeak (the cat will hear)'],
      ['MOUSE DRAG / ARROWS', 'look around  ·  SCROLL  zoom'],
      ['V', "rat's-eye view"],
      ['M', 'music  ·  B show colliders  ·  ESC pause  ·  H help'],
    ];
    rows.forEach(([a, b], i) => {
      const y = cy - 150 + i * 29;
      this.text(a, cx - 110, y, F(SANS, 14), rgb(1, 0.85, 0.55), 'right');
      this.text(b, cx - 90, y, F(SANSR, 14), W_(0.85), 'left');
    });
    this.text('Hide under the stove, fridge, sofa, washer or dryer — the cat can’t follow.', cx, cy + 210, F(SANSR, 13), rgb(0.6, 1, 0.7), 'center');
    if (touch) this.text('tap to close', cx, cy + 226, F(SANSR, 11), W_(0.45), 'center');
    c.restore();
  }
}
