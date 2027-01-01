'use strict';
// Orb Run — web port of the SpriteKit game. Scene coordinates are y-up, 1280x720, aspect-fit.

const isTouch = (('ontouchstart' in window) || navigator.maxTouchPoints > 0) && matchMedia('(pointer: coarse)').matches;
function hint(s) { return isTouch ? s.replace(/\s{2,}\((?:[^()]|\(\w\))*\)\s*$/, '') : s; }

// ---------------- settings & storage ----------------
const Settings = {
  _h: LS.get('hitboxes', false), _s: LS.get('shakeOn', true), _a: LS.get('autoCheckpoints', true),
  get hitboxes() { return this._h; }, set hitboxes(v) { this._h = v; LS.set('hitboxes', v); },
  get shake() { return this._s; }, set shake(v) { this._s = v; LS.set('shakeOn', v); },
  get autoCheckpoints() { return this._a; }, set autoCheckpoints(v) { this._a = v; LS.set('autoCheckpoints', v); },
};

const cell = 34, rows = 16, cols = 5000;
const speedNames = ['Slow', 'Normal', 'Fast', 'Insane'];
const speedValues = [400, 500, 620, 760];
const T_BLOCK = 1, T_SPIKE = 2, T_LEGACY_SPIKE_DOWN = 3, T_SAW = 4, T_FLIP = 5, T_NORMAL = 6, T_COLOR = 7, T_SPEED = 8, T_SHAKE = 9;
function cellFromRaw(raw) {
  let k = raw & 31; if (k < 1 || k > 9) return null;
  let r = (raw >> 5) & 3;
  if (k === T_LEGACY_SPIKE_DOWN) { k = T_SPIKE; r = 2; }
  return { kind: k, rot: r, param: raw >> 8 };
}
function cellRaw(c) { return c.kind | (c.rot << 5) | (c.param << 8); }

const Store = {
  level(slot) { const l = LS.get('level' + slot, null); return l && typeof l === 'object' ? { name: l.name ?? null, cells: l.cells || {}, speed: l.speed ?? 1 } : { name: null, cells: {}, speed: 1 }; },
  save(l, slot) { LS.set('level' + slot, { name: l.name, cells: l.cells, speed: l.speed }); },
  get levelIDs() { return LS.get('levelIDs', []); },
  set levelIDs(v) { LS.set('levelIDs', v); },
  newLevel(name) {
    const ids = this.levelIDs;
    const id = Math.max((ids.length ? Math.max(...ids) : 4) + 1, LS.get('nextLevelID', 0), 5);
    LS.set('nextLevelID', id + 1);
    this.save({ name, cells: {}, speed: 1 }, id);
    ids.push(id); this.levelIDs = ids;
    return id;
  },
  deleteLevel(id) { this.levelIDs = this.levelIDs.filter(x => x !== id); LS.remove('level' + id); },
  stageBest(i) { return LS.get('stageBest' + i, 0); },
  attempts(i) { return LS.get('attempts' + i, 0); },
  bumpAttempts(i) { const n = this.attempts(i) + 1; LS.set('attempts' + i, n); return n; },
  recordStage(i, pct) { if (!(pct > this.stageBest(i))) return false; LS.set('stageBest' + i, pct); return true; },
  get skin() { const s = LS.get('skin', 0); return s >= 0 && s < SKIN_COUNT ? s : 0; },
  set skin(v) { LS.set('skin', v); },
  get custom() { const c = LS.get('customSkin', null); return c ? Object.assign({ pattern: 0, c1: 5, c2: 8, finish: 2 }, c) : { pattern: 0, c1: 5, c2: 8, finish: 2 }; },
  set custom(v) { LS.set('customSkin', v); },
};

const triggerColorNames = ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink', 'White', 'Black', 'Clear'];
const TOOLS = ['Block', 'Spike', 'Saw', 'Flip ⇅', 'Normal', 'Color', 'Speed', 'Shake', 'Select', 'Erase'];
const TOOL_TILE = [T_BLOCK, T_SPIKE, T_SAW, T_FLIP, T_NORMAL, T_COLOR, T_SPEED, T_SHAKE, null, null];
const TOOL_SELECT = 8, TOOL_ERASE = 9;

// ---------------- drawing helpers (main context is y-up scene space) ----------------
let g = null; // main 2d context
let now = 0;  // seconds, global clock for idle animations
function spr(img, cx, cy, w, h, rot, sx, sy) {
  g.save(); g.translate(cx, cy);
  if (rot) g.rotate(rot);
  g.scale(sx == null ? 1 : sx, -(sy == null ? 1 : sy));
  g.drawImage(img, -w / 2, -h / 2, w, h);
  g.restore();
}
function sprBL(img, x, y, w, h) { g.save(); g.translate(x, y + h); g.scale(1, -1); g.drawImage(img, 0, 0, w, h); g.restore(); }
function txt(s, x, y, size, weight, color, align) {
  g.save(); g.translate(x, y); g.scale(1, -1);
  g.font = fontStr(size, weight); g.textAlign = align || 'center'; g.textBaseline = 'middle';
  g.fillStyle = color || '#fff'; g.fillText(s, 0, 0); g.restore();
}
function shadowTxt(s, x, y, size, weight, align, color) {
  txt(s, x + 2, y - 3, size, weight, 'rgba(0,0,0,0.5)', align);
  txt(s, x, y, size, weight, color || '#fff', align);
}
function white(w, a) { return rgba(w, w, w, a); }
const W_FONT = { heavy: 800, demi: 600, medium: 500 };

// ---------------- particles (SKEmitterNode stand-in) ----------------
class Emitter {
  constructor(color, alpha, life, scale) {
    this.birthRate = 0; this.life = life; this.lifeRange = life * 0.5;
    this.color = color; this.alpha = alpha; this.alphaRange = alpha * 0.4; this.alphaSpeed = -alpha / life;
    this.scale = scale; this.scaleRange = scale * 0.5; this.scaleSpeed = 0;
    this.speed = 0; this.speedRange = 0; this.angle = 0; this.angleRange = 0; this.yAccel = 0;
    this.prX = 0; this.prY = 0; this.additive = false; this.x = 0; this.y = 0;
    this.toEmit = Infinity; this.acc = 0; this.parts = []; this.removeAt = null;
  }
  update(dt) {
    if (this.birthRate > 0 && this.toEmit > 0) {
      this.acc += this.birthRate * dt;
      let n = Math.floor(this.acc); this.acc -= n;
      n = Math.min(n, this.toEmit); this.toEmit -= n;
      for (let i = 0; i < n; i++) {
        const sp = this.speed + (Math.random() - 0.5) * this.speedRange;
        const an = this.angle + (Math.random() - 0.5) * this.angleRange;
        this.parts.push({
          x: this.x + (Math.random() - 0.5) * this.prX, y: this.y + (Math.random() - 0.5) * this.prY,
          vx: Math.cos(an) * sp, vy: Math.sin(an) * sp, age: 0,
          life: Math.max(0.01, this.life + (Math.random() - 0.5) * this.lifeRange),
          a: c01(this.alpha + (Math.random() - 0.5) * this.alphaRange), s: this.scale + (Math.random() - 0.5) * this.scaleRange,
          col: this.color, as: this.alphaSpeed, ss: this.scaleSpeed, ya: this.yAccel,
        });
      }
    }
    const ps = this.parts;
    let j = 0;
    for (let i = 0; i < ps.length; i++) {
      const p = ps[i];
      p.age += dt;
      if (p.age >= p.life) continue;
      p.vy += p.ya * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      p.a = c01(p.a + p.as * dt); p.s += p.ss * dt;
      ps[j++] = p;
    }
    ps.length = j;
  }
  draw() {
    if (!this.parts.length) return;
    g.save();
    if (this.additive) g.globalCompositeOperation = 'lighter';
    for (const p of this.parts) {
      if (p.a <= 0.003 || p.s <= 0) continue;
      g.globalAlpha = p.a;
      const s = 32 * p.s;
      g.drawImage(softTex(p.col), p.x - s / 2, p.y - s / 2, s, s);
    }
    g.restore();
  }
}

// ---------------- UI nodes ----------------
class Button {
  constructor(text, x, y, w, h, fs, swatch, action) {
    this.text = text; this.x = x; this.y = y; this.w = w; this.h = h; this.fs = fs || 19; this.swatch = swatch; this.action = action;
    this.selected = false; this.hovered = false; this.hidden = false; this.z = 5; this.kids = [];
    this.lx = 0; this.lalign = 'center'; this.alpha = 1;
  }
  draw() {
    g.save(); g.translate(this.x, this.y);
    if (this.swatch) {
      g.beginPath(); g.arc(0, 0, this.w / 2, 0, TAU);
      g.fillStyle = this.swatch; g.fill();
      g.strokeStyle = this.selected ? '#fff' : white(1, this.hovered ? 0.7 : 0.2); g.lineWidth = this.selected ? 3.5 : 1.5; g.stroke();
    } else {
      rrPath(g, -this.w / 2, -this.h / 2, this.w, this.h, Math.min(12, this.h / 2));
      g.fillStyle = this.selected ? rgba(0.95, 0.45, 0.15, 0.92) : white(this.hovered ? 0.24 : 0.07, 0.78); g.fill();
      g.strokeStyle = this.selected ? white(1, 0.9) : white(1, this.hovered ? 0.6 : 0.22); g.lineWidth = 1.5; g.stroke();
    }
    if (this.text) txt(this.text, this.lx, 0, this.fs, 600, '#fff', this.lalign);
    for (const k of this.kids) k();
    g.restore();
  }
  hit(p) { return !this.hidden && Math.abs(p.x - this.x) <= this.w / 2 && Math.abs(p.y - this.y) <= this.h / 2; }
}

// ---------------- the game ----------------
const Game = {
  // run state
  state: 'menu', mode: 'endless',
  clock: 0, distance: 0, startDist: 0, runSpeed: 0, speedOverride: null,
  gsign: 1, y: floorY + ballR, vy: 0, angle: 0, omega: 0,
  squash: 0, squashV: 0, squashSign: 1, shake: 0,
  keyUp: false, keyDown: false, scrollLeft: false, scrollRight: false,
  touchUp: new Set(), touchDown: new Set(), holdScroll: new Map(),
  get up() { return this.keyUp || this.touchUp.size > 0; },
  get down() { return this.keyDown || this.touchDown.size > 0; },
  contact: 0,
  blocks: [], spikes: [], saws: [], debris: [], decor: [], portals: [], trigs: [],
  nextX: 0, pathY: floorY + ballR, genBoostUntil: 0, deadTime: 0,
  best: LS.get('best', 0), practice: false, checkpoints: [], cpTimer: 0, settingsFromPause: false,
  get inPractice() { return this.practice && this.mode !== 'endless'; },
  ballHidden: false,
  // skins
  skin: Store.skin, customSkin: Store.custom, lookCache: {},
  // levels / editor
  playLevel: { name: null, cells: {}, speed: 1 }, testing: false, finishX: 0, stageIndex: 0,
  editID: -1, editLevel: { name: null, cells: {}, speed: 1 }, editNodes: new Map(), editorDecor: [], editScroll: -500,
  tool: 0, toolRot: 0, colorParam: 0, speedParam: 2,
  painting: false, paintErase: false, selecting: false, lastMouse: null,
  gridOn: false, hoverNode: null, hoverKey: '', clearArmed: false,
  undoStack: [], redoStack: [], selStart: null, selEnd: null, clipboard: [], creatorPage: 0, deleteArmed: null,
  // presentation
  ui: [], uiAlpha: 1, uiFade: null, buttons: [], timers: [],
  emitters: [], trail: null, dust: null,
  tintState: { r: 0, g: 0, b: 0, a: 0, hidden: true, anim: null },
  flashA: 0, flashFade: 0,
  scoreText: '', scoreAlpha: 0, bestText: '', bestHidden: false, progressHidden: true,
  camX: W / 2, camY: H / 2,

  get meters() { return Math.trunc((this.distance - this.startDist) / 100); },
  get progress() { return clampf(this.distance / Math.max(1, this.finishX - ballX), 0, 1); },

  init() {
    this.trail = new Emitter(rgba(1, 1, 1), 0.09, 0.3, 1.25);
    this.trail.scaleSpeed = -2.5; this.trail.angle = PI; this.trail.angleRange = 0.02;
    this.dust = new Emitter(rgba(0.78, 0.66, 0.58), 0.3, 0.9, 0.35);
    this.dust.scaleSpeed = 0.9; this.dust.angle = PI - 0.22; this.dust.angleRange = 0.35;
    this.dust.prX = 8; this.dust.prY = 2; this.dust.yAccel = 25;
    this.applySkin();
    this.showMenu();
  },

  burst(p, count, color, speed, angle, spread, life, scale, alpha, gravity, additive) {
    const e = new Emitter(color, alpha, life, scale);
    e.x = p.x; e.y = p.y; e.birthRate = 5000; e.toEmit = count;
    e.speed = speed; e.speedRange = speed * 0.9; e.angle = angle; e.angleRange = spread; e.yAccel = gravity;
    if (additive) { e.additive = true; e.scaleSpeed = -scale / life; } else e.scaleSpeed = scale;
    e.removeAt = now + life * 2 + 0.3;
    this.emitters.push(e);
  },
  after(sec, fn) { this.timers.push({ t: sec, fn }); },

  // ---- skins ----
  look(k) { if (this.lookCache[k]) return this.lookCache[k]; const l = Skins.make(k, this.customSkin); this.lookCache[k] = l; return l; },
  applySkin() { this.trail.color = this.look(this.skin).trail; },
  drawBall(l, x, y, size, rot, glowAlpha, alpha) {
    g.save(); if (alpha != null) g.globalAlpha *= alpha;
    if (l.glow && glowAlpha > 0) {
      g.save(); g.globalCompositeOperation = 'lighter'; g.globalAlpha *= glowAlpha;
      const s = size * (glowAlpha === 0.6 ? 2.4 : 2.5);
      g.drawImage(softTex(l.glow), x - s / 2, y - s / 2, s, s); g.restore();
    }
    spr(l.detail, x, y, size, size, rot);
    spr(l.light, x, y, size, size, 0);
    if (l.emissive) { g.save(); g.globalCompositeOperation = 'lighter'; spr(l.emissive, x, y, size, size, rot); g.restore(); }
    g.restore();
  },
  ballPreview(l, size, spinTime = 2.6) {
    return (x, y) => this.drawBall(l, x, y, size, -TAU * (now / spinTime), 0.6);
  },
  selectSkin(k) { this.skin = k; Store.skin = k; this.applySkin(); this.showSkins(); },
  editCustom(change) {
    change(this.customSkin); Store.custom = this.customSkin;
    delete this.lookCache[SKIN_CUSTOM];
    this.skin = SKIN_CUSTOM; Store.skin = SKIN_CUSTOM;
    this.applySkin(); this.showSkins();
  },

  // ---- UI helpers ----
  clearUI() { this.uiFade = null; this.uiAlpha = 1; this.ui = []; this.buttons = []; },
  addButton(text, x, y, w, h, fs, swatch, action) {
    const b = new Button(hint(text), x, y, w, h, fs, swatch, action);
    this.ui.push(b); this.buttons.push(b); return b;
  },
  addLabel(text, size, x, y, weight = 800, align = 'center', z = 4) {
    const l = { z, alpha: 1, text, draw() { shadowTxt(this.text, x, y, size, weight, align); } };
    this.ui.push(l); return l;
  },
  addNode(z, fn) { const n = { z, alpha: 1, draw: fn }; this.ui.push(n); return n; },
  addBackdrop() { this.addNode(0, () => { g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(-W / 2 - pad, -H / 2 - pad, W + pad * 2, H + pad * 2); }); },
  toast(s) {
    const l = this.addLabel(s, 20, 0, 250, 600, 'center', 30);
    this.after(0.9, () => { l.fadeT = 0; });
    l.tick = dt => { if (l.fadeT != null) { l.fadeT += dt; l.alpha = Math.max(0, 1 - l.fadeT / 0.4); if (l.fadeT >= 0.4) this.ui = this.ui.filter(n => n !== l); } };
  },
  setHUD(score, progress) { this.scoreAlpha = score ? 1 : 0; this.progressHidden = !progress; },
  updateBest() { this.bestText = this.best > 0 ? 'BEST  ' + Math.trunc(this.best) + ' m' : ''; },
  applyTint(c) {
    const t = this.tintState; t.anim = null;
    if (!c) { t.hidden = true; t.a = 0; return; }
    t.hidden = false; t.r = c.r; t.g = c.g; t.b = c.b; t.a = c.a;
  },
  tintTo(c, alpha) {
    const t = this.tintState; t.hidden = false;
    t.anim = { t: 0, from: { r: t.r, g: t.g, b: t.b, a: t.a }, to: c ? { r: c.r, g: c.g, b: c.b, a: alpha } : { r: t.r, g: t.g, b: t.b, a: 0 } };
  },
  resetBall() {
    this.gsign = 1; this.y = floorY + ballR; this.vy = 0; this.squash = 0; this.squashV = 0;
    this.ballHidden = false;
  },

  // ---- screens ----
  showMenu() {
    this.leaveEditor(); this.clearLevel();
    this.state = 'menu'; this.mode = 'endless'; this.testing = false;
    this.applyTint(null); this.resetBall(); this.clearUI();
    this.setHUD(false, false); this.bestHidden = false; this.updateBest();
    Snd.playMusic(0);
    this.addLabel('ORB RUN', 104, 0, 150);
    this.addLabel(isTouch ? 'Hold the right side to rise     Hold the left side to dive' : 'Hold  ↑ / W  to rise     Hold  ↓ / S  to dive', 22, 0, 75, 600);
    this.addButton('LEVELS   (Space)', 0, 0, 320, 58, 24, null, () => this.showLevels());
    this.addButton('ENDLESS   (E)', -225, -76, 210, 50, 19, null, () => this.startEndless());
    this.addButton('SKINS   (K)', 0, -76, 210, 50, 19, null, () => this.showSkins());
    this.addButton('CREATOR   (C)', 225, -76, 210, 50, 19, null, () => this.showCreator());
    this.addButton('SETTINGS   (O)', 0, -144, 210, 44, 17, null, () => this.showSettings(false));
  },
  showSettings(fromPause) {
    this.state = 'settings'; this.settingsFromPause = fromPause;
    this.clearUI(); this.addBackdrop(); this.bestHidden = true;
    this.addLabel('SETTINGS', 60, 0, 270);
    const items = [
      ['Music', Snd.musicOn, () => { Snd.musicOn = !Snd.musicOn; }],
      ['Sound effects', Snd.sfxOn, () => { Snd.sfxOn = !Snd.sfxOn; }],
      ['Show hitboxes', Settings.hitboxes, () => { Settings.hitboxes = !Settings.hitboxes; }],
      ['Screen shake', Settings.shake, () => { Settings.shake = !Settings.shake; }],
      ['Auto checkpoints in practice', Settings.autoCheckpoints, () => { Settings.autoCheckpoints = !Settings.autoCheckpoints; }],
    ];
    items.forEach((item, i) => {
      const yy = 165 - i * 70;
      this.addLabel(item[0], 24, -320, yy, 600, 'left');
      const b = this.addButton(item[1] ? 'ON' : 'OFF', 250, yy, 140, 48, 20, null, () => { item[2](); this.showSettings(fromPause); });
      b.selected = item[1];
    });
    this.addButton('BACK   (Esc)', 0, -260, 220, 46, 19, null, () => this.closeSettings());
  },
  closeSettings() { if (this.settingsFromPause) this.showPauseMenu(); else this.showMenu(); },
  showSkins() {
    this.state = 'skins';
    this.clearUI(); this.addBackdrop(); this.setHUD(false, false); this.bestHidden = true;
    this.addLabel('SKINS', 60, 0, 300);
    for (let i = 0; i < SKIN_COUNT; i++) {
      const k = i;
      const b = this.addButton('', -470 + (i % 3) * 165, 165 - Math.floor(i / 3) * 165, 150, 150, 19, null, () => this.selectSkin(k));
      b.selected = k === this.skin;
      const prev = this.ballPreview(this.look(k), 78);
      b.kids.push(() => prev(0, 14));
      b.kids.push(() => txt(SkinNames[k], 0, -54, 16, 600, '#fff'));
    }
    const px = 330;
    const big = this.ballPreview(this.look(this.skin), 160, 3.5);
    this.addNode(2, () => { g.save(); g.globalAlpha *= 0.6; spr(Tex.shadow, px, 100, 150, 26); g.restore(); });
    this.addNode(3, () => big(px, 185));
    this.addLabel(SkinNames[this.skin].toUpperCase(), 32, px, 58);
    const cs = this.customSkin;
    if (this.skin === SKIN_CUSTOM) {
      this.addLabel(SkinBlurbs[this.skin], 17, px, 24, 500);
      this.addButton('◀', px - 150, -18, 44, 40, 19, null, () => this.editCustom(c => { c.pattern = (c.pattern + patternNames.length - 1) % patternNames.length; }));
      this.addLabel('Pattern: ' + patternNames[cs.pattern], 20, px, -18, 600);
      this.addButton('▶', px + 150, -18, 44, 40, 19, null, () => this.editCustom(c => { c.pattern = (c.pattern + 1) % patternNames.length; }));
      ['Main color', 'Pattern color'].forEach((title, row) => {
        const yy = -70 - row * 72;
        this.addLabel(title, 15, px, yy, 600);
        palette.forEach((col, i) => {
          const b = this.addButton('', px - 171 + i * 38, yy - 28, 28, 28, 19, col.cg, () => this.editCustom(c => { if (row === 0) c.c1 = i; else c.c2 = i; }));
          b.selected = (row === 0 ? cs.c1 : cs.c2) === i;
        });
      });
      this.addButton('◀', px - 150, -240, 44, 40, 19, null, () => this.editCustom(c => { c.finish = (c.finish + finishNames.length - 1) % finishNames.length; }));
      this.addLabel('Finish: ' + finishNames[cs.finish], 20, px, -240, 600);
      this.addButton('▶', px + 150, -240, 44, 40, 19, null, () => this.editCustom(c => { c.finish = (c.finish + 1) % finishNames.length; }));
    } else {
      this.addLabel(SkinBlurbs[this.skin], 18, px, 22, 500);
      this.addLabel('Pick “Custom” to design your own.', 15, px, -12, 500);
    }
    this.addButton('BACK   (Esc)', -305, -310, 220, 46, 19, null, () => this.showMenu());
    this.addLabel('Saved automatically', 14, 330, -310, 500);
  },
  showLevels() {
    this.state = 'levels';
    this.applyTint(null);
    this.clearUI(); this.addBackdrop(); this.setHUD(false, false); this.bestHidden = true;
    Snd.playMusic(0);
    this.addLabel('LEVELS', 60, 0, 300);
    const done = stages.filter((_, i) => Store.stageBest(i) >= 100).length;
    this.addLabel(done + ' / ' + stages.length + (isTouch ? ' complete   ·   tap a level to play' : ' complete   ·   press 1–9, 0 or click   ·   P toggles practice'), 17, 0, 254, 500);
    stages.forEach((s, i) => {
      const b = this.addButton('', -470 + (i % 5) * 235, 105 - Math.floor(i / 5) * 270, 215, 250, 19, null, () => this.startStage(i));
      const bestPct = Store.stageBest(i);
      const face = faceTex(s.diff);
      b.kids.push(() => spr(face, 0, 55, 104, 104));
      b.kids.push(() => {
        txt(String(i + 1), -96, 108, 16, 800, white(1, 0.5), 'left');
        txt(s.name, 0, -18, 21, 800, '#fff');
        txt(diffNames[s.diff].toUpperCase(), 0, -42, 14, 800, s.diff === 5 ? rgba(0.8, 0.5, 1) : diffColors[s.diff].cg);
        txt(bestPct >= 100 ? '✓  COMPLETE' : 'Best ' + bestPct + '%', 0, -98, 14, 600, bestPct >= 100 ? rgba(0.5, 1, 0.6) : white(0.85, 1));
        g.fillStyle = 'rgba(0,0,0,0.5)'; g.fillRect(-80, -76, 160, 8);
        g.fillStyle = bestPct >= 100 ? rgba(0.4, 0.95, 0.5) : diffColors[Math.min(s.diff, 4)].cg;
        g.fillRect(-80, -76, 160 * bestPct / 100, 8);
      });
      const att = Store.attempts(i);
      if (att > 0) b.kids.push(() => txt(att + ' attempt' + (att === 1 ? '' : 's'), 0, -116, 12, 500, white(1, 0.55)));
    });
    this.addButton('BACK   (Esc)', -140, -330, 220, 40, 19, null, () => this.showMenu());
    const pb = this.addButton('PRACTICE: ' + (this.practice ? 'ON' : 'OFF') + '   (P)', 140, -330, 260, 40, 19, null, () => { this.practice = !this.practice; this.showLevels(); });
    pb.selected = this.practice;
  },
  showCreator() {
    this.leaveEditor(); this.clearLevel();
    this.state = 'creator';
    this.applyTint(null); this.resetBall();
    this.clearUI(); this.addBackdrop(); this.setHUD(false, false); this.bestHidden = true;
    Snd.playMusic(0);
    this.addLabel('CREATOR', 60, 0, 300);
    const ids = Store.levelIDs;
    this.addLabel(ids.length + ' level' + (ids.length === 1 ? '' : 's') + '   ·   make as many as you like   ·   everything saves automatically', 16, 0, 252, 500);
    this.addButton('+   NEW LEVEL   (N)', 0, 200, 320, 48, 20, null, () => this.newLevel());
    const per = 5;
    const pages = Math.max(1, Math.ceil(ids.length / per));
    this.creatorPage = Math.min(this.creatorPage, pages - 1);
    const slice = ids.slice(this.creatorPage * per, this.creatorPage * per + per);
    slice.forEach((id, row) => {
      const yy = 122 - row * 74;
      const lvl = Store.level(id);
      this.addNode(1, () => {
        rrPath(g, -480, yy - 31, 960, 62, 12);
        g.fillStyle = 'rgba(0,0,0,0.35)'; g.fill(); g.strokeStyle = white(1, 0.12); g.lineWidth = 1; g.stroke();
      });
      const n = Object.keys(lvl.cells).length;
      this.addLabel(lvl.name ?? ('Level ' + (id + 1)), 22, -460, yy + 2, 800, 'left');
      this.addLabel(n === 0 ? 'Empty' : n + ' pieces  ·  ' + speedNames[lvl.speed], 16, -215, yy, 500, 'left');
      this.addButton('EDIT', 140, yy, 110, 44, 19, null, () => this.enterEditor(id));
      if (n > 0) this.addButton('PLAY', 262, yy, 110, 44, 19, null, () => this.startCustom(Store.level(id), false, id));
      this.addButton(this.deleteArmed === id ? 'Sure?' : 'DELETE', 395, yy, 130, 44, 17, null, () => {
        if (this.deleteArmed === id) { Store.deleteLevel(id); this.deleteArmed = null; } else this.deleteArmed = id;
        this.showCreator();
      });
    });
    if (!ids.length) this.addLabel('No levels yet. Make your first one!', 22, 0, 60, 600);
    if (pages > 1) {
      this.addButton('◀', -130, -258, 50, 40, 19, null, () => { this.creatorPage = (this.creatorPage + pages - 1) % pages; this.showCreator(); });
      this.addLabel('Page ' + (this.creatorPage + 1) + ' / ' + pages, 18, 0, -258, 600);
      this.addButton('▶', 130, -258, 50, 40, 19, null, () => { this.creatorPage = (this.creatorPage + 1) % pages; this.showCreator(); });
    }
    this.addButton('BACK   (Esc)', 0, -318, 220, 44, 19, null, () => this.showMenu());
  },
  newLevel() {
    const id = Store.newLevel('Level ' + (Store.levelIDs.length + 1));
    this.creatorPage = Math.floor((Store.levelIDs.length - 1) / 5);
    this.enterEditor(id);
  },

  // ---- runs ----
  clearLevel() {
    this.blocks = []; this.spikes = []; this.saws = []; this.debris = []; this.decor = []; this.portals = []; this.trigs = [];
    this.checkpoints = [];
  },
  beginRun(m) {
    this.leaveEditor(); this.clearLevel();
    this.mode = m; this.state = 'playing';
    this.clock = 0; this.speedOverride = null; this.cpTimer = 0;
    this.genBoostUntil = 0; this.pathY = floorY + ballR;
    this.resetBall(); this.applyTint(null);
  },
  startEndless() {
    this.beginRun('endless'); this.testing = false;
    this.startDist = this.distance;
    this.nextX = this.distance + W + 150;
    this.buildRunHUD();
    Snd.playMusic(2, true); Snd.play('whoosh', 0.5);
  },
  startStage(i) {
    this.beginRun('stage');
    this.stageIndex = i; this.testing = false;
    const s = stages[i];
    this.distance = 0; this.startDist = 0; this.runSpeed = s.speed;
    levelRNG = new SplitMix(BigInt.asUintN(64, BigInt(i) * 7919n + 17n));
    this.nextX = ballX + 800;
    while (this.nextX < s.length) this.spawnPattern(s.d, s.tier, s.extra, s.gapK, s.speed);
    levelRNG = null;
    this.addFinish(this.nextX + 200);
    if (!this.practice) Store.bumpAttempts(i);
    this.applyTint(s.tint);
    this.buildRunHUD();
    Snd.playMusic(s.diff <= 1 ? 1 : s.diff <= 3 ? 2 : 3, true); Snd.play('whoosh', 0.5);
  },
  startCustom(lvl, testing, id) {
    this.beginRun('custom');
    this.playLevel = lvl; this.testing = testing; this.editID = id;
    this.distance = 0; this.startDist = 0;
    this.runSpeed = speedValues[lvl.speed];
    this.buildLevel(lvl, ballX + 400);
    this.buildRunHUD();
    Snd.playMusic([1, 1, 2, 3][lvl.speed], true); Snd.play('whoosh', 0.5);
  },
  buildRunHUD() {
    this.clearUI();
    this.setHUD(true, this.mode !== 'endless');
    this.bestHidden = this.mode !== 'endless';
    let title = '';
    if (this.mode === 'stage') title = stages[this.stageIndex].name + (this.inPractice ? '' : '   ·   Attempt ' + Store.attempts(this.stageIndex));
    else if (this.mode === 'custom') title = this.testing ? (isTouch ? 'TESTING · II to pause' : 'TESTING · Esc to pause') : (this.playLevel.name ?? 'Custom level');
    if (this.inPractice) title += isTouch ? '   ·   PRACTICE   ·   ◆ = checkpoint' : '   ·   PRACTICE   ·   Z = checkpoint, X = remove';
    this.addLabel(title, 16, 0, H / 2 - 18, 600);
    if (this.mode === 'stage') {
      const face = faceTex(stages[this.stageIndex].diff);
      this.addNode(3, () => spr(face, W / 2 - 108, H / 2 - 42, 54, 54));
    }
    this.addButton('II', W / 2 - 44, H / 2 - 42, 46, 46, 18, null, () => this.pause());
    if (isTouch && this.inPractice) {
      this.addButton('◆  SET', -80, -H / 2 + 34, 130, 46, 17, null, () => this.placeCheckpoint());
      this.addButton('✕  REMOVE', 80, -H / 2 + 34, 130, 46, 17, null, () => this.removeCheckpoint());
    }
  },
  pause() {
    if (this.state !== 'playing') return;
    Snd.pauseMusic();
    this.showPauseMenu();
  },
  showPauseMenu() {
    this.state = 'paused';
    this.clearUI(); this.addBackdrop();
    this.addLabel('PAUSED', 84, 0, 200);
    this.addButton('RESUME   (Esc)', 0, 100, 320, 54, 22, null, () => this.resume());
    this.addButton('RESTART   (R)', 0, 34, 320, 50, 19, null, () => this.retry());
    let yy = -30;
    if (this.mode !== 'endless') {
      const b = this.addButton('PRACTICE: ' + (this.practice ? 'ON' : 'OFF') + '   (P)', 0, yy, 320, 50, 19, null, () => { this.practice = !this.practice; this.retry(); });
      b.selected = this.practice;
      yy -= 64;
    }
    this.addButton('SETTINGS   (O)', 0, yy, 320, 50, 19, null, () => this.showSettings(true));
    this.addButton('QUIT   (Q)', 0, yy - 64, 320, 50, 19, null, () => this.exitRun());
  },
  resume() { this.state = 'playing'; Snd.resumeMusic(); this.buildRunHUD(); },
  retry() {
    if (this.mode === 'custom') this.startCustom(this.playLevel, this.testing, this.editID);
    else if (this.mode === 'stage') this.startStage(this.stageIndex);
    else this.startEndless();
  },
  exitRun() {
    if (this.mode === 'stage') this.showLevels();
    else if (this.mode === 'custom' && this.testing) this.enterEditor(this.editID);
    else if (this.mode === 'custom') this.showCreator();
    else this.showMenu();
  },
  addFinish(x) {
    this.finishX = x;
    this.decor.push({ z: -2, draw: () => sprBL(Tex.finish, x, floorY, 24, ceilY - floorY) });
  },
  buildLevel(lvl, origin) {
    const parsed = []; let maxC = 0;
    for (const k in lvl.cells) {
      const parts = k.split(',').map(Number);
      if (parts.length !== 2 || !Number.isInteger(parts[0]) || !Number.isInteger(parts[1])) continue;
      if (parts[0] < 0 || parts[0] >= cols || parts[1] < 0 || parts[1] >= rows) continue;
      const cl = cellFromRaw(lvl.cells[k]); if (!cl) continue;
      parsed.push([parts[0], parts[1], cl]); maxC = Math.max(maxC, parts[0]);
    }
    const solid = []; for (let r = 0; r < rows; r++) solid.push(new Uint8Array(maxC + 1));
    for (const [c, r, cl] of parsed) {
      const cx = origin + c * cell + cell / 2, cy = floorY + r * cell + cell / 2;
      switch (cl.kind) {
        case T_BLOCK: solid[r][c] = 1; break;
        case T_SPIKE: this.addSpikeCell(cx, cy, cl.rot); break;
        case T_SAW: this.addSaw(cx, cy, 0, 30); break;
        case T_FLIP: case T_NORMAL: this.addPortal(cx, cy, cl.kind === T_FLIP); break;
        default: this.trigs.push({ x: origin + c * cell, kind: cl.kind, param: cl.param, value: null, fired: false });
      }
    }
    const used = solid.map(r => new Uint8Array(r.length));
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c <= maxC; c++) {
        if (!solid[r][c] || used[r][c]) continue;
        let w = 0;
        while (c + w <= maxC && solid[r][c + w] && !used[r][c + w] && w < 40) w++;
        let h = 1;
        grow: while (r + h < rows) {
          for (let k = 0; k < w; k++) if (!solid[r + h][c + k] || used[r + h][c + k]) break grow;
          h++;
        }
        for (let rr = r; rr < r + h; rr++) for (let k = 0; k < w; k++) used[rr][c + k] = 1;
        this.addBlock(origin + c * cell, floorY + r * cell, w * cell, h * cell, false);
      }
    }
    this.trigs.sort((a, b) => a.x - b.x);
    this.addFinish(origin + (parsed.length ? maxC + 1 : 0) * cell + 260);
  },
  die(face) {
    if (this.state !== 'playing') return;
    this.state = 'dead'; this.deadTime = 0;
    this.ballHidden = true;
    this.shake = 22;
    this.flashA = 0.55; this.flashFade = 0.45;
    Snd.play('crash');
    const l = this.look(this.skin);
    const p = pt(ballX, this.y);
    this.burst(p, 90, rgba(1, 0.75, 0.4), 520, face ? PI : 0, PI * 2, 0.45, 0.18, 1, -900, true);
    this.burst(p, 40, rgba(0.6, 0.5, 0.45), 120, PI / 2, PI * 2, 1.4, 0.8, 0.35, 40, false);
    const carry = face ? -this.runSpeed * 0.25 : this.runSpeed * 0.55;
    for (let i = 0; i < 30; i++) {
      const s = rnd(0.12, 0.32);
      const size = s * ballR * 2;
      const src = l.detail;
      const piece = document.createElement('canvas');
      piece.width = piece.height = Math.max(2, Math.round(size * 3));
      const pc = piece.getContext('2d');
      pc.drawImage(src, rnd(0, 1 - s) * src.width, rnd(0, 1 - s) * src.height, s * src.width, s * src.height, 0, 0, piece.width, piece.height);
      pc.globalCompositeOperation = 'source-atop'; pc.fillStyle = 'rgba(0,0,0,' + rnd(0, 0.45) + ')'; pc.fillRect(0, 0, piece.width, piece.height);
      this.debris.push({ img: piece, x: ballX + rnd(-12, 12), y: this.y + rnd(-12, 12), rot: 0, vx: carry + rnd(-260, 260), vy: rnd(-150, 700), w: rnd(-20, 20), size });
    }
    if (this.inPractice) return;
    Snd.stopMusic(0.25);
    this.clearUI();
    if (this.mode === 'endless') {
      if (this.meters > this.best) { this.best = this.meters; LS.set('best', this.best); }
      this.updateBest();
      this.addLabel('WRECKED', 104, 0, 110);
      this.addLabel(this.meters + ' m', 30, 0, 30, 600);
      this.addButton('RETRY   (Space)', -150, -50, 270, 52, 21, null, () => this.retry());
      this.addButton('MENU   (Esc)', 150, -50, 270, 52, 21, null, () => this.exitRun());
    } else {
      const pct = Math.trunc(this.progress * 100);
      const newBest = this.mode === 'stage' && Store.recordStage(this.stageIndex, pct);
      if (newBest) this.after(0.5, () => Snd.play('best', 0.7));
      this.addLabel('WRECKED', 104, 0, 110);
      this.addLabel(newBest ? pct + '%   ·   NEW BEST!' : pct + '%', 30, 0, 30, 600);
      this.addButton('RETRY   (Space)', -150, -50, 270, 52, 21, null, () => this.retry());
      this.addButton(this.testing ? 'EDIT   (Esc)' : 'LEVELS   (Esc)', 150, -50, 270, 52, 21, null, () => this.exitRun());
    }
    this.uiAlpha = 0; this.uiFade = { delay: 0.4, dur: 0.3, t: 0 };
  },
  respawn() {
    this.debris = [];
    const cp = this.checkpoints[this.checkpoints.length - 1];
    const t = this.tintState;
    if (cp) {
      this.distance = cp.distance; this.y = cp.y; this.vy = cp.vy; this.gsign = cp.gsign; this.clock = cp.clock; this.speedOverride = cp.speed;
      t.anim = null; t.r = cp.tint.r; t.g = cp.tint.g; t.b = cp.tint.b; t.a = cp.tintAlpha; t.hidden = cp.tintAlpha <= 0;
    } else {
      this.distance = 0; this.y = floorY + ballR; this.vy = 0; this.gsign = 1; this.clock = 0; this.speedOverride = null;
      this.applyTint(this.mode === 'stage' ? stages[this.stageIndex].tint : null);
    }
    const bx = this.distance + ballX;
    for (const tr of this.trigs) tr.fired = tr.x <= bx;
    this.squash = 0; this.squashV = 0;
    this.ballHidden = false;
    this.state = 'playing';
    this.cpTimer = 0;
  },
  placeCheckpoint() {
    if (!this.inPractice || this.state !== 'playing') return;
    const x = this.distance + ballX, y = this.y, d = 12;
    const node = {
      z: 6, draw: () => {
        g.beginPath(); g.moveTo(x, y + d); g.lineTo(x + d, y); g.lineTo(x, y - d); g.lineTo(x - d, y); g.closePath();
        g.fillStyle = rgba(0.3, 1, 0.5, 0.85); g.fill(); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.stroke();
      }
    };
    this.decor.push(node);
    const t = this.tintState;
    this.checkpoints.push({
      distance: this.distance, y: this.y, vy: this.vy, gsign: this.gsign, clock: this.clock, speed: this.speedOverride,
      tint: { r: t.r, g: t.g, b: t.b }, tintAlpha: t.hidden ? 0 : t.a, node,
    });
    Snd.play('checkpoint', 0.35);
  },
  removeCheckpoint() {
    if (!this.inPractice) return;
    const cp = this.checkpoints.pop(); if (!cp) return;
    this.decor = this.decor.filter(n => n !== cp.node);
  },
  complete() {
    this.state = 'complete'; this.deadTime = 0;
    Snd.stopMusic(1.2); Snd.play('jingle', 0.8);
    for (let i = 0; i < 6; i++) {
      const col = palette[[0, 1, 2, 3, 5, 7][i]].cg;
      this.after(i * 0.12, () => this.burst(pt(rnd(200, W - 200), rnd(300, 560)), 70, col, 380, 0, PI * 2, 0.9, 0.16, 1, -500, true));
    }
    this.clearUI();
    this.addLabel(this.inPractice ? 'PRACTICE COMPLETE!' : 'LEVEL COMPLETE!', 84, 0, 110);
    if (this.mode === 'stage' && !this.inPractice) {
      Store.recordStage(this.stageIndex, 100);
      const a = Store.attempts(this.stageIndex);
      const st = stages[this.stageIndex];
      this.addLabel(st.name + '  ·  ' + diffNames[st.diff] + '  ·  ' + a + ' attempt' + (a === 1 ? '' : 's'), 22, 0, 50, 600);
    } else if (this.inPractice) {
      this.addLabel('Now try it for real: turn practice off', 22, 0, 50, 600);
    }
    this.addButton('PLAY AGAIN   (Space)', -160, -20, 290, 52, 21, null, () => this.retry());
    this.addButton(this.testing ? 'EDIT   (Esc)' : 'LEVELS   (Esc)', 160, -20, 290, 52, 21, null, () => this.exitRun());
    this.uiAlpha = 0; this.uiFade = { delay: 0, dur: 0.4, t: 0 };
  },

  // ---- editor ----
  enterEditor(id) {
    this.leaveEditor(); this.clearLevel();
    if (id !== this.editID) { this.editScroll = -500; this.undoStack = []; this.redoStack = []; this.selStart = null; this.selEnd = null; }
    this.state = 'editor'; this.editID = id;
    this.editLevel = Store.level(id);
    this.distance = this.editScroll;
    this.runSpeed = 0; this.gsign = 1;
    this.applyTint(null);
    this.ballHidden = true;
    this.setHUD(false, false); this.bestHidden = true;
    this.gridOn = true;
    this.rebuildEditNodes();
    const ghost = this.ballPreview(this.look(this.skin), ballR * 2);
    this.editorDecor = [
      { z: 5, draw: () => { g.save(); g.globalAlpha *= 0.55; ghost(-400, floorY + ballR); g.restore(); } },
      { z: 5, draw: () => { g.fillStyle = rgba(0.3, 1, 0.4, 0.6); g.fillRect(-1.5, floorY, 3, ceilY - floorY); } },
    ];
    this.buildEditorUI();
    Snd.playMusic(0);
  },
  leaveEditor() {
    if (!(this.state === 'editor' || this.editNodes.size || this.editorDecor.length)) return;
    if (this.state === 'editor') { this.saveEdit(); this.editScroll = this.distance; }
    this.editNodes = new Map(); this.editorDecor = [];
    this.hoverNode = null; this.hoverKey = '';
    this.gridOn = false;
    this.painting = false; this.selecting = false;
    this.holdScroll.clear(); this.scrollLeft = false; this.scrollRight = false;
  },
  saveEdit() { if (this.editID >= 0) Store.save(this.editLevel, this.editID); },
  rebuildEditNodes() {
    this.editNodes = new Map();
    for (const k in this.editLevel.cells) {
      const parts = k.split(',').map(Number);
      const cl = cellFromRaw(this.editLevel.cells[k]);
      if (parts.length !== 2 || !cl) continue;
      this.editNodes.set(k, this.tileNode(cl, parts[0], parts[1]));
    }
  },
  currentCell() {
    const t = TOOL_TILE[this.tool];
    if (t == null) return null;
    if (this.tool === 1) return { kind: t, rot: this.toolRot, param: 0 };
    if (this.tool === 5) return { kind: t, rot: 0, param: this.colorParam };
    if (this.tool === 6) return { kind: t, rot: 0, param: this.speedParam };
    return { kind: t, rot: 0, param: 0 };
  },
  buildEditorUI() {
    this.clearUI();
    const name = this.editLevel.name ?? 'Level';
    this.addLabel(isTouch
      ? name + '   ·   tap / drag to paint   ·   hold to erase   ·   ◀ ▶ or two fingers scroll   ·   Select tool + Copy / Paste'
      : name + '   ·   ←/→ A/D scroll   ·   right-click erase   ·   R rotate / option   ·   ⌘Z undo   ·   ⌘C ⌘X ⌘V ⌘D   ·   ⌫ delete   ·   T test',
      14, 0, 322, 600);
    for (let i = 0; i < TOOLS.length; i++) {
      const t = i;
      const b = this.addButton((isTouch ? '' : ((i + 1) % 10) + '  ') + TOOLS[i], -590 + i * 118 + 56, -288, 112, 40, 15, null, () => { this.tool = t; this.buildEditorUI(); });
      b.selected = t === this.tool;
      const icon = this.toolIcon(t);
      b.kids.push(() => icon(-34, 0));
      b.fs = 13; b.lalign = 'left'; b.lx = -14;
    }
    let option;
    if (this.tool === 1) option = 'Rotate (R): ' + ['↑', '→', '↓', '←'][this.toolRot];
    else if (this.tool === 5) option = 'Color (R): ' + triggerColorNames[this.colorParam];
    else if (this.tool === 6) option = 'Speed (R): ' + speedNames[this.speedParam];
    else option = 'Option (R): –';
    if (isTouch) option = option.replace(' (R)', '');
    const items = [
      [option, 170, () => this.cycleOption()],
      ['Undo', 82, () => this.undo()],
      ['Redo', 82, () => this.redo()],
      ['Copy', 82, () => this.copySelection()],
      ['Paste', 82, () => this.paste()],
      ['Duplicate', 100, () => this.duplicate()],
      ['Delete', 82, () => this.deleteSelection()],
      ['Level speed: ' + speedNames[this.editLevel.speed], 180, () => { this.editLevel.speed = (this.editLevel.speed + 1) % speedNames.length; this.saveEdit(); this.buildEditorUI(); }],
      [this.clearArmed ? (isTouch ? 'Sure? Tap again' : 'Sure? Click again') : 'Clear all', 130, () => this.clearAll()],
      [isTouch ? '▶ Test' : '▶ Test (T)', 110, () => this.testLevel()],
      ['Save & Exit', 116, () => this.showCreator()],
    ];
    let x = -630;
    for (const [text, w, action] of items) {
      const b = new Button(text, x + w / 2, -334, w, 40, 14, null, action);
      this.ui.push(b); this.buttons.push(b);
      x += w + 4;
    }
    if (isTouch) {
      // on-screen equivalents of ←/→ scrolling
      for (const [sym, dir, bx] of [['◀', -1, -W / 2 + 40], ['▶', 1, W / 2 - 40]]) {
        const b = this.addButton(sym, bx, 20, 64, 120, 30, null, () => { });
        b.hold = dir;
      }
      if (this.selStart) this.addButton('✕ Deselect', W / 2 - 90, 280, 150, 40, 15, null, () => { this.selStart = null; this.selEnd = null; this.buildEditorUI(); });
    }
  },
  toolIcon(t) {
    const box = (col, sym) => (x, y) => {
      rrPath(g, x - 13, y - 13, 26, 26, 5);
      g.fillStyle = col(0.75); g.fill(); g.strokeStyle = white(1, 0.85); g.lineWidth = 1.2; g.stroke();
      txt(sym, x, y, 12, 800, '#fff');
    };
    switch (t) {
      case 0: return (x, y) => spr(blockTex(cell, cell), x, y, 26, 26);
      case 1: { const rot = this.toolRot; return (x, y) => spr(Tex.spike, x, y, 24, 28, -rot * PI / 2); }
      case 2: return (x, y) => { spr(Tex.saw, x, y, 30, 30, -TAU * now / 0.8); spr(Tex.sawLight, x, y, 30, 30); };
      case 3: return (x, y) => spr(Tex.portalFlip, x, y, 13, 34);
      case 4: return (x, y) => spr(Tex.portalNormal, x, y, 13, 34);
      case 5: { const p = this.colorParam; return box(a => p < palette.length ? palette[p].a(a) : white(0.5, a), 'C'); }
      case 6: return box(a => rgba(1, 0.6, 0.15, a), ['»1', '»2', '»3', '»4'][this.speedParam]);
      case 7: return box(a => rgba(0.9, 0.25, 0.3, a), '≋');
      case 8: return (x, y) => {
        g.beginPath(); g.rect(x - 13, y - 11, 26, 22);
        g.fillStyle = rgba(0.3, 0.6, 1, 0.25); g.fill(); g.strokeStyle = rgba(0.45, 0.75, 1); g.lineWidth = 2; g.stroke();
      };
      default: return (x, y) => {
        rrPath(g, x - 12, y - 12, 24, 24, 4);
        g.fillStyle = rgba(1, 0.25, 0.25, 0.4); g.fill(); g.strokeStyle = rgba(1, 0.4, 0.4); g.lineWidth = 1; g.stroke();
        txt('✕', x, y, 15, 800, '#fff');
      };
    }
  },
  cycleOption() {
    if (this.tool === 1) this.toolRot = (this.toolRot + 1) % 4;
    else if (this.tool === 5) this.colorParam = (this.colorParam + 1) % triggerColorNames.length;
    else if (this.tool === 6) this.speedParam = (this.speedParam + 1) % speedNames.length;
    this.hoverKey = '';
    this.buildEditorUI();
  },
  clearAll() {
    if (this.clearArmed) {
      this.clearArmed = false; this.snapshot();
      this.editLevel.cells = {}; this.rebuildEditNodes(); this.saveEdit();
    } else this.clearArmed = true;
    this.buildEditorUI();
  },
  testLevel() {
    this.saveEdit();
    if (!Object.keys(this.editLevel.cells).length) { this.toast('Place something first!'); return; }
    this.editScroll = this.distance;
    this.startCustom(this.editLevel, true, this.editID);
  },
  // drawable for one editor cell (world coordinates)
  tileNode(t, c, r) {
    const cx = c * cell + cell / 2, cy = floorY + r * cell + cell / 2;
    switch (t.kind) {
      case T_BLOCK: { const img = blockTex(cell, cell); return { z: 0, draw: () => spr(img, cx, cy, cell, cell) }; }
      case T_SPIKE: case T_LEGACY_SPIKE_DOWN: {
        let off = pt(0, -cell / 2 + 20);
        for (let i = 0; i < t.rot; i++) off = pt(off.y, -off.x);
        const x = cx + off.x, y = cy + off.y, rot = -t.rot * PI / 2;
        return { z: 1, draw: () => spr(Tex.spike, x, y, cell, 40, rot) };
      }
      case T_SAW: return { z: 2, draw: () => { spr(Tex.saw, cx, cy, 64, 64, -TAU * now / 0.5); spr(Tex.sawLight, cx, cy, 64, 64); } };
      case T_FLIP: case T_NORMAL: { const img = t.kind === T_FLIP ? Tex.portalFlip : Tex.portalNormal; return { z: 3, draw: () => spr(img, cx, cy, 40, 110) }; }
      default: {
        let col, sym;
        if (t.kind === T_COLOR) { col = a => t.param < palette.length ? palette[t.param].a(a) : white(0.5, a); sym = 'C'; }
        else if (t.kind === T_SPEED) { col = a => rgba(1, 0.6, 0.15, a); sym = ['»1', '»2', '»3', '»4'][Math.min(3, t.param)]; }
        else { col = a => rgba(0.9, 0.25, 0.3, a); sym = '≋'; }
        return {
          z: 8, draw: () => {
            g.fillStyle = white(1, 0.18); g.fillRect(cx - 0.75, floorY, 1.5, ceilY - floorY);
            rrPath(g, cx - (cell - 4) / 2, cy - (cell - 4) / 2, cell - 4, cell - 4, 6);
            g.fillStyle = col(0.6); g.fill(); g.strokeStyle = white(1, 0.85); g.lineWidth = 1.5; g.stroke();
            txt(sym, cx, cy, 13, 800, '#fff');
          }
        };
      }
    }
  },
  editorCell(p) {
    const c = Math.floor((p.x + this.distance) / cell), r = Math.floor((p.y - floorY) / cell);
    if (c < 0 || c >= cols || r < 0 || r >= rows) return null;
    return [c, r];
  },
  setCell(c, r, t, save = true) {
    const key = c + ',' + r;
    const raw = t ? cellRaw(t) : undefined;
    if (this.editLevel.cells[key] === raw) return;
    this.editNodes.delete(key);
    if (t) { this.editLevel.cells[key] = raw; this.editNodes.set(key, this.tileNode(t, c, r)); }
    else delete this.editLevel.cells[key];
    if (save) { this.saveEdit(); Snd.play(t ? 'place' : 'erase', 0.35); }
  },
  snapshot() {
    this.undoStack.push(Object.assign({}, this.editLevel.cells));
    if (this.undoStack.length > 150) this.undoStack.shift();
    this.redoStack = [];
  },
  undo() {
    const prev = this.undoStack.pop();
    if (!prev) { this.toast('Nothing to undo'); return; }
    this.redoStack.push(this.editLevel.cells);
    this.editLevel.cells = prev; this.rebuildEditNodes(); this.saveEdit();
    Snd.play('erase', 0.3);
  },
  redo() {
    const next = this.redoStack.pop();
    if (!next) { this.toast('Nothing to redo'); return; }
    this.undoStack.push(this.editLevel.cells);
    this.editLevel.cells = next; this.rebuildEditNodes(); this.saveEdit();
    Snd.play('place', 0.3);
  },
  selectionRect() {
    const a = this.selStart, b = this.selEnd;
    if (!a || !b) return null;
    return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[0], b[0]), Math.max(a[1], b[1])];
  },
  copySelection() {
    const s = this.selectionRect();
    if (!s) { this.toast(isTouch ? 'Select an area first (Select tool)' : 'Select an area first (Select tool, 9)'); return false; }
    const [c0, r0, c1, r1] = s;
    this.clipboard = [];
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) { const v = this.editLevel.cells[c + ',' + r]; if (v != null) this.clipboard.push([c - c0, r - r0, v]); }
    this.toast('Copied ' + this.clipboard.length + ' piece' + (this.clipboard.length === 1 ? '' : 's'));
    return true;
  },
  paste(target) {
    if (!this.clipboard.length) { this.toast('Clipboard is empty'); return; }
    let dest = target || null;
    if (!dest && this.lastMouse) dest = this.editorCell(this.lastMouse);
    if (!dest) { const s = this.selectionRect(); if (s) dest = [s[2] + 1, s[1]]; }
    if (!dest) return;
    const [tc, tr] = dest;
    this.snapshot();
    let w = 0, h = 0;
    for (const [dc, dr, v] of this.clipboard) {
      const c = tc + dc, r = tr + dr;
      if (c < 0 || c >= cols || r < 0 || r >= rows) continue;
      this.setCell(c, r, cellFromRaw(v), false);
      w = Math.max(w, dc); h = Math.max(h, dr);
    }
    this.selStart = [tc, tr]; this.selEnd = [Math.min(cols - 1, tc + w), Math.min(rows - 1, tr + h)];
    this.saveEdit();
    Snd.play('place', 0.4);
    if (isTouch) this.buildEditorUI();
  },
  duplicate() {
    const s = this.selectionRect();
    if (!s || !this.copySelection()) { if (!s) this.copySelection(); return; }
    this.paste([s[2] + 1, s[1]]);
  },
  deleteSelection() {
    const s = this.selectionRect();
    if (!s) { this.toast(isTouch ? 'Select an area first (Select tool)' : 'Select an area first (Select tool, 9)'); return; }
    const [c0, r0, c1, r1] = s;
    this.snapshot();
    for (let c = c0; c <= c1; c++) for (let r = r0; r <= r1; r++) this.setCell(c, r, null, false);
    this.saveEdit();
    Snd.play('erase', 0.4);
  },
  cutSelection() { if (this.copySelection()) this.deleteSelection(); },
  updateHover() {
    const p = this.lastMouse;
    const ec = this.state === 'editor' && !this.selecting && p ? this.editorCell(p) : null;
    if (!ec) { if (this.hoverNode) this.hoverNode.hidden = true; return; }
    const [c, r] = ec;
    const cur = this.currentCell();
    const key = (cur ? cellRaw(cur) : -this.tool) + '@' + c + ',' + r;
    if (key !== this.hoverKey) {
      this.hoverKey = key;
      let n;
      if (cur) { n = this.tileNode(cur, c, r); n.alpha = 0.45; }
      else {
        const erase = this.tool === TOOL_ERASE;
        n = {
          draw: () => {
            g.beginPath(); g.rect(c * cell, floorY + r * cell, cell, cell);
            g.fillStyle = erase ? rgba(1, 0.2, 0.2, 0.35) : rgba(0.3, 0.6, 1, 0.25); g.fill();
            g.strokeStyle = white(1, 0.6); g.lineWidth = 1; g.stroke();
          }
        };
      }
      this.hoverNode = n;
    }
    this.hoverNode.hidden = false;
  },

  // ---- input ----
  handleKey(code, isDown, repeat) {
    switch (code) {
      case 'ArrowUp': case 'KeyW': this.keyUp = isDown; break;
      case 'ArrowDown': case 'KeyS': this.keyDown = isDown; break;
      case 'ArrowLeft': case 'KeyA': this.scrollLeft = isDown; break;
      case 'ArrowRight': case 'KeyD': this.scrollRight = isDown; break;
    }
    if (!isDown || repeat) return;
    const numberKeys = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'];
    let ni = numberKeys.indexOf(code);
    if (ni < 0 && /^Numpad\d$/.test(code)) { const d = +code.slice(6); ni = d === 0 ? 9 : d - 1; }
    switch (this.state) {
      case 'menu':
        if (code === 'Space' || code === 'Enter') this.showLevels();
        else if (code === 'KeyE') this.startEndless();
        else if (code === 'KeyK') this.showSkins();
        else if (code === 'KeyC') this.showCreator();
        else if (code === 'KeyO') this.showSettings(false);
        break;
      case 'levels':
        if (code === 'Escape') this.showMenu();
        if (code === 'KeyP') { this.practice = !this.practice; this.showLevels(); }
        if (ni >= 0 && ni < stages.length) this.startStage(ni);
        break;
      case 'playing':
        if (code === 'Escape' || code === 'KeyP') this.pause();
        if (code === 'KeyZ') this.placeCheckpoint();
        if (code === 'KeyX') this.removeCheckpoint();
        break;
      case 'paused':
        if (code === 'Escape' || code === 'Space') this.resume();
        else if (code === 'KeyR') this.retry();
        else if (code === 'KeyQ') this.exitRun();
        else if (code === 'KeyO') this.showSettings(true);
        else if (code === 'KeyP' && this.mode !== 'endless') { this.practice = !this.practice; this.retry(); }
        break;
      case 'settings':
        if (code === 'Escape') this.closeSettings();
        break;
      case 'dead': case 'complete':
        if (this.inPractice && this.state !== 'complete') return;
        if ((code === 'Space' || code === 'Enter' || code === 'KeyR') && (this.deadTime > 0.4 || this.state === 'complete')) this.retry();
        else if (code === 'Escape' || code === 'KeyE') this.exitRun();
        break;
      case 'skins':
        if (code === 'Escape' || code === 'Enter') this.showMenu();
        else if (code === 'ArrowLeft') this.selectSkin((this.skin + SKIN_COUNT - 1) % SKIN_COUNT);
        else if (code === 'ArrowRight') this.selectSkin((this.skin + 1) % SKIN_COUNT);
        break;
      case 'creator':
        if (code === 'Escape') this.showMenu();
        if (code === 'KeyN') this.newLevel();
        break;
      case 'editor':
        if (ni >= 0) { this.tool = ni; this.hoverKey = ''; this.buildEditorUI(); }
        if (code === 'KeyR') this.cycleOption();
        if (code === 'KeyT' || code === 'Enter') this.testLevel();
        if (code === 'Backspace' || code === 'Delete') this.deleteSelection();
        if (code === 'Escape') {
          if (this.selStart) { this.selStart = null; this.selEnd = null; } else this.showCreator();
        }
        break;
    }
  },
  handleCommand(key, shift) {
    if (this.state !== 'editor') return false;
    switch (key) {
      case 'c': this.copySelection(); break;
      case 'x': this.cutSelection(); break;
      case 'v': this.paste(); break;
      case 'd': this.duplicate(); break;
      case 'z': if (shift) this.redo(); else this.undo(); break;
      case 'y': this.redo(); break;
      default: return false;
    }
    return true;
  },
  uiPoint(p) { return pt(p.x - W / 2, p.y - H / 2); },
  hitButton(p) {
    const q = this.uiPoint(p);
    for (let i = this.buttons.length - 1; i >= 0; i--) if (this.buttons[i].hit(q)) return this.buttons[i];
    return null;
  },
  // phase: 0 down, 1 drag, 2 up, 3 move
  mouse(p, phase, right) {
    this.lastMouse = p;
    if (phase === 3 || phase === 1) { const q = this.uiPoint(p); for (const b of this.buttons) b.hovered = b.hit(q); }
    if (phase === 0) {
      const b = right ? null : this.hitButton(p);
      if (b) {
        if (this.state === 'editor' && this.clearArmed && !b.text.startsWith('Sure')) this.clearArmed = false;
        if (this.state === 'creator' && this.deleteArmed != null && b.text !== 'Sure?') this.deleteArmed = null;
        Snd.play('click', 0.5);
        b.action();
        return b;
      }
      const ec = this.state === 'editor' ? this.editorCell(p) : null;
      if (!ec) return null;
      const [c, r] = ec;
      if (this.clearArmed) { this.clearArmed = false; this.buildEditorUI(); }
      if (right || this.tool === TOOL_ERASE) {
        this.snapshot(); this.painting = true; this.paintErase = true;
        this.setCell(c, r, null);
      } else if (this.tool === TOOL_SELECT) {
        this.selecting = true; this.selStart = [c, r]; this.selEnd = [c, r];
      } else {
        this.snapshot(); this.painting = true; this.paintErase = false;
        this.setCell(c, r, this.currentCell());
      }
    } else if (phase === 1) {
      const ec = this.state === 'editor' ? this.editorCell(p) : null;
      if (!ec) return null;
      const [c, r] = ec;
      if (this.selecting) this.selEnd = [c, r];
      else if (this.painting) this.setCell(c, r, this.paintErase ? null : this.currentCell());
    } else if (phase === 2) {
      if (this.painting && this.undoStack.length && sameCells(this.undoStack[this.undoStack.length - 1], this.editLevel.cells)) this.undoStack.pop();
      const wasSel = this.selecting;
      this.painting = false; this.selecting = false;
      if (wasSel && isTouch && this.state === 'editor') this.buildEditorUI();
    }
    return null;
  },
  scroll(dx, dy, lines) {
    if (this.state !== 'editor') return;
    const d = Math.abs(dx) > Math.abs(dy) ? dx : dy;
    this.distance += d * (lines ? 24 : 1);
    this.clampEditorScroll();
  },
  clampEditorScroll() { this.distance = clampf(this.distance, -700, cols * cell - W + 300); },

  // ---- obstacles ----
  addBlock(x, y, w, h, snap = true, amp = 0, phase = 0) {
    if (snap) { w = Math.max(10, Math.round(w / 10) * 10); h = Math.max(10, Math.round(h / 10) * 10); }
    this.blocks.push({ rect: { x, y, w, h }, img: blockTex(w, h), baseY: y, amp, phase });
  },
  addSpike(cx, baseY, up, w = 44, h = 52) {
    const s = up ? 1 : -1;
    this.spikes.push({
      a: pt(cx - w / 2 + 2, baseY), b: pt(cx + w / 2 - 2, baseY), c: pt(cx, baseY + (h - 4) * s),
      minX: cx - w / 2, maxX: cx + w / 2,
      nx: cx, ny: baseY + (up ? h / 2 : -h / 2), nw: w, nh: h, rot: 0, sy: up ? 1 : -1,
    });
  },
  addSpikeCell(cx, cy, rot) {
    const w = cell, h = 40;
    const R = p => { let q = p; for (let i = 0; i < rot; i++) q = pt(q.y, -q.x); return pt(cx + q.x, cy + q.y); };
    const base = -cell / 2;
    const n = R(pt(0, base + h / 2));
    const a = R(pt(-w / 2 + 2, base)), b = R(pt(w / 2 - 2, base)), c = R(pt(0, base + h - 4));
    this.spikes.push({ a, b, c, minX: Math.min(a.x, b.x, c.x), maxX: Math.max(a.x, b.x, c.x), nx: n.x, ny: n.y, nw: w, nh: h, rot: -rot * PI / 2, sy: 1 });
  },
  addSaw(x, baseY, amp, r = 42) {
    this.saws.push({ x, baseY, amp, phase: grnd(0, PI * 2), r, rot: 0 });
  },
  addPortal(x, y, flip, h = 102) { this.portals.push({ x, y, h, flip }); },
  sawY(s) { return s.baseY + s.amp * Math.sin(this.clock * 1.7 + s.phase); },
  generate() {
    while (this.nextX < this.distance + W + 500) {
      const t = this.distance - this.startDist;
      this.spawnPattern(clampf(t / 30000, 0, 1), t > 9000 ? 4 : t > 4000 ? 3 : t > 1500 ? 2 : t > 500 ? 1 : 0, [], 1, this.runSpeed);
    }
  },
  reach(time) { return Math.min(400, 0.5 * 1700 * time * time * 0.75 + 40); },
  spawnPattern(d, tier, extra = [], gapK = 1, baseSpeed) {
    let options = [0, 0, 1, 2];
    if (tier >= 1) options = options.concat([3, 3, 4, 4]);
    if (tier >= 2) options = options.concat([5, 6, 7]);
    if (tier >= 4) options = options.concat([8, 9, 10, 11, 12]);
    options = options.concat(extra.filter(e => tier >= 2 || e < 5));
    const moving = tier >= 3;
    const speed = this.nextX < this.genBoostUntil ? baseSpeed * 1.3 : baseSpeed;
    const lo = floorY + ballR + 8, hi = ceilY - ballR - 8;
    const lead = Math.max(200, speed * grnd(0.45, 0.7) * gapK);
    const r = this.reach(lead / speed);
    const x = this.nextX + lead;
    let width = 0;
    const T = Math.trunc;
    switch (gpick(options)) {
      case 0: {
        const n = 1 + T(grnd(0, 2 + 3 * d));
        for (let i = 0; i < n; i++) this.addSpike(x + 22 + i * 44, floorY, true);
        width = n * 44;
        this.pathY = Math.max(this.pathY, floorY + 52 + ballR + 20);
        break;
      }
      case 1: {
        const n = 1 + T(grnd(0, 2 + 3 * d));
        for (let i = 0; i < n; i++) this.addSpike(x + 22 + i * 44, ceilY, false);
        width = n * 44;
        this.pathY = Math.min(this.pathY, ceilY - 52 - ballR - 20);
        break;
      }
      case 2: {
        const n = 2 + T(grnd(0, 2 + 2 * d));
        for (let i = 0; i < n; i++) { this.addSpike(x + 22 + i * 44, floorY, true); this.addSpike(x + 22 + i * 44, ceilY, false); }
        width = n * 44;
        this.pathY = clampf(this.pathY, floorY + 100, ceilY - 100);
        break;
      }
      case 3: {
        const gapH = Math.max(108, 240 - 135 * d);
        const glo = floorY + gapH / 2 + 30, ghi = ceilY - gapH / 2 - 30;
        let center = clampf(this.pathY + grnd(-r, r), glo, ghi);
        let gx = x;
        const count = d > 0.25 && gbool() ? (d > 0.7 && gbool() ? 3 : 2) : 1;
        for (let i = 0; i < count; i++) {
          if (i > 0) {
            const space = grnd(240, 380);
            gx += space;
            const rr = this.reach(space / speed);
            center = clampf(center + grnd(-rr, rr), glo, ghi);
          }
          const w = grnd(60, 140);
          this.addBlock(gx, floorY, w, center - gapH / 2 - floorY);
          this.addBlock(gx, center + gapH / 2, w, ceilY - (center + gapH / 2));
          gx += w;
        }
        width = gx - x;
        this.pathY = center;
        break;
      }
      case 4: {
        const w = grnd(70, 220);
        const h = clampf(grnd(110, 300), 60, this.pathY + r - floorY - ballR - 40);
        this.addBlock(x, floorY, w, h);
        if (d > 0.2 && gbool()) this.addSpike(x + (Math.round(w / 10) * 10) / 2, floorY + Math.round(h / 10) * 10, true);
        width = w;
        this.pathY = Math.max(this.pathY, floorY + h + ballR + 60);
        break;
      }
      case 5: {
        const amp = moving ? grnd(30, 130) : 0;
        this.addSaw(x + 42, grnd(floorY + 42 + amp + 40, ceilY - 42 - amp - 40), amp);
        width = 84;
        if (d > 0.35 && gbool()) {
          const amp2 = moving ? grnd(0, 120) : 0;
          const sx = x + 42 + grnd(220, 320);
          this.addSaw(sx, grnd(floorY + 42 + amp2 + 40, ceilY - 42 - amp2 - 40), amp2);
          width += 320;
        }
        break;
      }
      case 6: {
        const w = grnd(80, 240);
        const h = clampf(grnd(110, 300), 60, ceilY - (this.pathY - r) - ballR - 40);
        const hh = Math.round(h / 10) * 10;
        this.addBlock(x, ceilY - hh, w, hh);
        if (d > 0.2 && gbool()) this.addSpike(x + (Math.round(w / 10) * 10) / 2, ceilY - hh, false);
        width = w;
        this.pathY = Math.min(this.pathY, ceilY - hh - ballR - 60);
        break;
      }
      case 7: {
        const py = grnd(250, 400), pw = grnd(220, 420);
        this.addBlock(x, py, pw, 36);
        let sx = x + 40;
        while (sx < x + pw - 20) { this.addSpike(sx, floorY, true); sx += 110; }
        width = pw;
        this.pathY = clampf(this.pathY, py + 80, hi);
        break;
      }
      case 8: {
        const gapH = Math.max(120, 220 - 100 * d);
        const segs = 3 + T(grnd(0, 3 + 3 * d));
        let center = clampf(this.pathY + grnd(-r, r), floorY + gapH / 2 + 20, ceilY - gapH / 2 - 20);
        let gx = x;
        for (let i = 0; i < segs; i++) {
          const w = grnd(150, 230);
          if (i > 0) {
            const rr = this.reach(w / speed);
            const sgn = gbool() ? 1 : -1;
            center = clampf(center + sgn * grnd(rr * 0.4, rr), floorY + gapH / 2 + 20, ceilY - gapH / 2 - 20);
          }
          this.addBlock(gx, floorY, w, center - gapH / 2 - floorY, false);
          this.addBlock(gx, center + gapH / 2, w, ceilY - (center + gapH / 2), false);
          gx += w;
        }
        width = gx - x;
        this.pathY = center;
        break;
      }
      case 9: {
        const gapH = Math.max(140, 230 - 90 * d);
        const count = d > 0.5 && gbool() ? 2 : 1;
        let gx = x;
        for (let i = 0; i < count; i++) {
          if (i > 0) gx += grnd(300, 420);
          const w = grnd(70, 120);
          const center = (floorY + ceilY) / 2;
          const amp = grnd(70, 150), ph = grnd(0, PI * 2);
          const lowTop = center - gapH / 2;
          this.addBlock(gx, lowTop - 600, w, 600, false, amp, ph);
          this.addBlock(gx, center + gapH / 2, w, 600, false, amp, ph);
          gx += w;
        }
        width = gx - x;
        this.pathY = (floorY + ceilY) / 2;
        break;
      }
      case 10: {
        const ph = ceilY - floorY;
        this.addPortal(x, (floorY + ceilY) / 2, true, ph);
        let sx = x + Math.max(260, speed * 0.4);
        const cnt = 2 + T(grnd(0, 2 + 2 * d));
        for (let k = 0; k < cnt; k++) {
          if (gbool()) {
            const n = 1 + T(grnd(0, 2 + 2 * d));
            for (let i = 0; i < n; i++) this.addSpike(sx + 22 + i * 44, ceilY, false);
            sx += n * 44;
          } else {
            const w = grnd(70, 160), h = grnd(100, 220);
            this.addBlock(sx, ceilY - h, w, h);
            sx += w;
          }
          sx += Math.max(240, speed * grnd(0.45, 0.6));
        }
        this.addPortal(sx, (floorY + ceilY) / 2, false, ph);
        width = sx - x + 20;
        this.pathY = (floorY + ceilY) / 2;
        break;
      }
      case 11: {
        const n = 4;
        const span = (ceilY - floorY) / n;
        const gapIdx = T(clampf(Math.floor((clampf(this.pathY + grnd(-r, r), lo, hi) - floorY) / span), 0, n - 1));
        for (let i = 0; i < n; i++) if (i !== gapIdx) this.addSaw(x + 40, floorY + span * (i + 0.5), 0, 40);
        width = 80;
        this.pathY = floorY + span * (gapIdx + 0.5);
        break;
      }
      default: {
        const steps = 3 + T(grnd(0, 2));
        let h = clampf(this.pathY - floorY - 100, 70, 150);
        let gx = x;
        const rising = gbool();
        for (let i = 0; i < steps; i++) {
          const w = 70;
          this.addBlock(gx, floorY, w, h, false);
          this.addSpike(gx + w / 2, floorY + h, true);
          gx += w + Math.max(200, speed * 0.3);
          h = clampf(h + (rising ? 70 : -60), 60, 330);
        }
        width = gx - x;
        this.pathY = Math.max(this.pathY, floorY + h + 120);
      }
    }
    if (tier >= 4 && extra.includes(13) && x > this.genBoostUntil + 2000 && grnd(0, 1) < 0.18) {
      this.trigs.push({ x: x + width + 40, kind: T_SPEED, param: 0, value: baseSpeed * 1.3, fired: false });
      this.genBoostUntil = x + width + 2600;
      this.trigs.push({ x: this.genBoostUntil, kind: T_SPEED, param: 0, value: -1, fired: false });
      const ax = x + width + 40;
      this.decor.push({ z: -1, draw: () => txt('»»»', ax, (floorY + ceilY) / 2, 70, 800, rgba(1, 0.6, 0.15, 0.55)) });
    }
    this.pathY = clampf(this.pathY, lo, hi);
    this.nextX = x + width;
  },
  prune() {
    if (this.mode !== 'endless') return;
    const limit = this.distance - 150;
    this.blocks = this.blocks.filter(b => b.rect.x + b.rect.w >= limit);
    this.spikes = this.spikes.filter(s => s.maxX >= limit);
    this.saws = this.saws.filter(s => s.x + s.r >= limit);
    this.portals = this.portals.filter(p => p.x + 30 >= limit);
    this.trigs = this.trigs.filter(t => !(t.fired && t.x < limit));
  },

  // ---- physics ----
  land(v, below, metal = false) {
    this.contact = below ? 1 : -1;
    if (v > 110) {
      this.vy = (below ? 1 : -1) * v * 0.46;
      if (v > 170) Snd.play(metal ? 'clank' : 'thud', Math.min(1, 0.15 + (v - 170) / 1100));
      if (v > 240) {
        this.squash = Math.min(0.3, v / 2800); this.squashV = 0; this.squashSign = below ? 1 : -1;
        const p = pt(ballX, below ? this.y - ballR : this.y + ballR);
        this.burst(p, Math.trunc(Math.min(40, v / 25)), rgba(0.78, 0.66, 0.58), this.runSpeed * 0.8, below ? PI - 0.15 : PI + 0.15, 0.7, 0.8, 0.4, 0.3, below ? 20 : -20, false);
        if (v > 700) this.shake = Math.max(this.shake, v / 180);
      }
    } else this.vy = 0;
  },
  fire(t) {
    if (t.kind === T_COLOR) {
      if (t.param < palette.length) { const c = palette[t.param]; this.tintTo({ r: c.r, g: c.g, b: c.b }, 0.4); } else this.tintTo(null, 0);
    } else if (t.kind === T_SPEED) {
      if (t.value != null) this.speedOverride = t.value < 0 ? null : t.value; else this.speedOverride = speedValues[Math.min(3, t.param)];
      Snd.play('whoosh', 0.4);
    } else if (t.kind === T_SHAKE) {
      this.shake = Math.max(this.shake, 16);
      Snd.play('thud', 0.6);
    }
  },
  step(dt, collide = true) {
    if (collide) {
      if (this.mode === 'custom') this.runSpeed = this.speedOverride ?? speedValues[this.playLevel.speed];
      else if (this.mode === 'stage') this.runSpeed = this.speedOverride ?? stages[this.stageIndex].speed;
      else this.runSpeed = Math.min(1000, 470 + (this.distance - this.startDist) * 0.011);
    }
    this.distance += this.runSpeed * dt;
    const thrust = this.gsign > 0 ? this.up : this.down, dive = this.gsign > 0 ? this.down : this.up;
    let a = -1500;
    if (collide && thrust) a += 3300;
    if (collide && dive) a -= 1900;
    this.vy += a * this.gsign * dt;
    this.vy *= 1 - 0.35 * dt;
    this.y += this.vy * dt;

    this.contact = 0;
    if (this.y - ballR < floorY) { this.y = floorY + ballR; if (this.vy <= 0) this.land(-this.vy, true); }
    if (this.y + ballR > ceilY) { this.y = ceilY - ballR; if (this.vy >= 0) this.land(this.vy, false, true); }

    const bx = this.distance + ballX;
    if (collide) {
      for (const b of this.blocks) if (b.amp !== 0) b.rect.y = b.baseY + b.amp * Math.sin(this.clock * 1.6 + b.phase);
      for (const b of this.blocks) {
        const r = b.rect;
        if (!(r.x - ballR < bx && r.x + r.w + ballR > bx)) continue;
        const cx = clampf(bx, r.x, r.x + r.w), cy = clampf(this.y, r.y, r.y + r.h);
        const dx = bx - cx, dy = this.y - cy;
        const d2 = dx * dx + dy * dy;
        if (d2 >= ballR * ballR) continue;
        if (d2 < 1e-6) { this.die(true); return; }
        const dist = Math.sqrt(d2);
        if (dx / dist < -0.55) { this.die(true); return; }
        const off = Math.sqrt(Math.max(0, ballR * ballR - dx * dx));
        if (dy > 0) { this.y = cy + off; if (this.vy <= 0) this.land(-this.vy, true, true); }
        else { this.y = cy - off; if (this.vy >= 0) this.land(this.vy, false, true); }
        if (this.y - ballR < floorY - 1 || this.y + ballR > ceilY + 1) { this.die(false); return; }
      }
      const c = pt(bx, this.y);
      for (const s of this.spikes) {
        if (!(s.minX - ballR < bx && s.maxX + ballR > bx)) continue;
        if (circleHitsTriangle(c, ballR * 0.78, s.a, s.b, s.c)) { this.die(true); return; }
      }
      for (const s of this.saws) {
        if (!(Math.abs(s.x - bx) < s.r + ballR)) continue;
        if (Math.hypot(bx - s.x, this.y - this.sawY(s)) < ballR + s.r * 0.84) { this.die(false); return; }
      }
      for (const p of this.portals) {
        if (!(Math.abs(p.x - bx) < 15 + ballR && Math.abs(p.y - this.y) < p.h / 2 + ballR)) continue;
        const gg = p.flip ? -1 : 1;
        if (this.gsign !== gg) {
          this.gsign = gg;
          const col = p.flip ? rgba(0.8, 0.4, 1) : rgba(0.3, 1, 0.55);
          this.burst(pt(ballX, this.y), 40, col, 260, 0, PI * 2, 0.5, 0.2, 1, 0, true);
          Snd.play('portal', 0.7);
        }
      }
      for (const t of this.trigs) if (!t.fired && t.x <= bx) { t.fired = true; this.fire(t); }
      if (this.mode !== 'endless' && bx > this.finishX) this.complete();
    }
    if (this.contact !== 0) {
      const target = -this.contact * this.runSpeed / ballR;
      this.omega += (target - this.omega) * Math.min(1, 14 * dt);
    } else this.omega *= 1 - 0.2 * dt;
    this.angle += this.omega * dt;
  },
  updateDebris(dt) {
    for (const d of this.debris) {
      d.vy -= 1500 * this.gsign * dt;
      d.x += d.vx * dt; d.y += d.vy * dt;
      const half = d.size / 2;
      if (d.y - half < floorY) { d.y = floorY + half; if (d.vy < 0) d.vy = -d.vy * 0.35; d.vx *= Math.pow(0.02, dt); d.w *= Math.pow(0.02, dt); }
      if (d.y + half > ceilY) { d.y = ceilY - half; if (d.vy > 0) d.vy = -d.vy * 0.35; d.vx *= Math.pow(0.02, dt); d.w *= Math.pow(0.02, dt); }
      d.rot += d.w * dt;
    }
  },

  // ---- frame ----
  update(dt) {
    const menuish = ['menu', 'levels', 'skins', 'creator'].includes(this.state) || (this.state === 'settings' && !this.settingsFromPause);
    // timers / ui fades
    for (const t of this.timers) t.t -= dt;
    const due = this.timers.filter(t => t.t <= 0); this.timers = this.timers.filter(t => t.t > 0);
    for (const t of due) t.fn();
    if (this.uiFade) {
      const f = this.uiFade; f.t += dt;
      this.uiAlpha = clampf((f.t - f.delay) / f.dur, 0, 1);
      if (f.t >= f.delay + f.dur) { this.uiAlpha = 1; this.uiFade = null; }
    }
    for (const n of this.ui.slice()) if (n.tick) n.tick(dt);
    const ts = this.tintState;
    if (ts.anim) {
      const an = ts.anim; an.t += dt; const k = Math.min(1, an.t / 0.6);
      ts.r = an.from.r + (an.to.r - an.from.r) * k; ts.g = an.from.g + (an.to.g - an.from.g) * k;
      ts.b = an.from.b + (an.to.b - an.from.b) * k; ts.a = an.from.a + (an.to.a - an.from.a) * k;
      if (k >= 1) ts.anim = null;
    }
    if (this.flashA > 0) { this.flashA = Math.max(0, this.flashA - dt * 0.55 / this.flashFade); }

    switch (this.state) {
      case 'menu': case 'levels': case 'skins': case 'creator': case 'settings':
        if (menuish) {
          this.runSpeed = 380;
          this.distance += this.runSpeed * dt;
          this.y = floorY + ballR; this.vy = 0; this.contact = 1;
          this.omega = -this.runSpeed / ballR; this.angle += this.omega * dt;
        }
        break;
      case 'playing': {
        this.clock += dt;
        const n = 4;
        for (let i = 0; i < n; i++) { this.step(dt / n); if (this.state !== 'playing') break; }
        if (this.mode === 'endless') { this.generate(); this.scoreText = this.meters + ' m'; } else this.scoreText = Math.trunc(this.progress * 100) + '%';
        this.prune();
        if (this.inPractice && Settings.autoCheckpoints && this.state === 'playing') {
          this.cpTimer += dt;
          if ((this.cpTimer > 1.8 && this.contact !== 0) || this.cpTimer > 3) { this.cpTimer = 0; this.placeCheckpoint(); }
        }
        break;
      }
      case 'paused': break;
      case 'dead':
        this.deadTime += dt;
        this.runSpeed = 0;
        this.updateDebris(dt);
        if (this.inPractice && this.deadTime > 0.75) this.respawn();
        break;
      case 'complete':
        this.runSpeed *= Math.exp(-1.2 * dt);
        for (let i = 0; i < 4; i++) this.step(dt / 4, false);
        break;
      case 'editor': {
        let sl = this.scrollLeft, sr = this.scrollRight;
        for (const v of this.holdScroll.values()) { if (v < 0) sl = true; else sr = true; }
        if (sl) this.distance -= 900 * dt;
        if (sr) this.distance += 900 * dt;
        this.clampEditorScroll();
        if (this.painting && (sl || sr) && this.lastMouse) { const ec = this.editorCell(this.lastMouse); if (ec) this.setCell(ec[0], ec[1], this.paintErase ? null : this.currentCell()); }
        this.updateHover();
        break;
      }
    }

    // ball squash & stretch spring
    this.squashV += (-this.squash * 1000 - this.squashV * 16) * dt;
    this.squash += this.squashV * dt;
    if (this.state !== 'paused') for (const s of this.saws) s.rot -= 16 * dt;

    // particles
    const bnx = ballX, bny = this.y - this.squashSign * ballR * this.squash;
    const alive = !this.ballHidden && this.runSpeed > 1 && this.state !== 'paused' && !(this.state === 'settings' && this.settingsFromPause);
    const tr = this.trail;
    tr.x = bnx; tr.y = bny; tr.speed = this.runSpeed; tr.birthRate = alive ? this.runSpeed * 0.3 : 0;
    const du = this.dust;
    du.x = ballX; du.y = this.y - ballR + 2; du.speed = this.runSpeed * 0.85; du.speedRange = this.runSpeed * 0.2;
    du.birthRate = (alive && this.contact === 1 && this.y - ballR < floorY + 2) ? this.runSpeed * 0.07 : 0;
    const pdt = dt; // SpriteKit keeps simulating particles while the game is paused
    tr.update(pdt); du.update(pdt);
    for (const e of this.emitters) e.update(pdt);
    this.emitters = this.emitters.filter(e => e.removeAt == null || now < e.removeAt);

    // continuous sound: rolling, wind, nearby saws
    const live = this.state === 'playing' || this.state === 'complete';
    const speedK = Math.min(1.2, this.runSpeed / 900);
    const rollVol = live && this.contact !== 0 && !this.ballHidden ? 0.15 + 0.45 * Math.min(1, this.runSpeed / 600) : (menuish ? 0.1 : 0);
    Snd.setLoop('roll', rollVol, 0.55 + speedK * 0.9);
    const windVol = live ? 0.06 + 0.22 * speedK + (this.contact === 0 ? 0.06 : 0) : (menuish ? 0.03 : 0);
    Snd.setLoop('wind', windVol, 0.7 + speedK * 0.6);
    let sawVol = 0, sawPan = 0;
    if (this.state === 'playing') {
      for (const s of this.saws) {
        const dx = s.x - this.distance - ballX;
        if (Math.abs(dx) > 700) continue;
        const v = Math.max(0, 1 - Math.hypot(dx, this.sawY(s) - this.y) / 700);
        if (v * v * 0.5 > sawVol) { sawVol = v * v * 0.5; sawPan = clampf(dx / 700, -1, 1); }
      }
    }
    Snd.setLoop('saw', sawVol, 1, sawPan);
    Snd.tick(dt);

    this.shake *= Math.exp(-7 * dt);
    if (this.shake < 0.2) this.shake = 0;
    const s = Settings.shake ? this.shake : 0;
    this.camX = W / 2 + rnd(-1, 1) * s; this.camY = H / 2 + rnd(-1, 1) * s;
  },

  // ---- rendering ----
  render() {
    const dist = this.distance;
    g.save();
    g.translate(W / 2 - this.camX, H / 2 - this.camY);
    // backdrop layers
    sprBL(Tex.sky, -pad, -pad, W + pad * 2, H + pad * 2);
    const par = (img, f) => { const px = -posMod(dist * f, W); for (let i = 0; i <= 1; i++) sprBL(img, px + i * W - 0.5 * i, 0, W + 1, H); };
    par(Tex.clouds, 0.02); par(Tex.far, 0.06); par(Tex.mid, 0.15);
    sprBL(Tex.haze, -pad, 0, W + pad * 2, H);
    par(Tex.near, 0.35);
    const ts = this.tintState;
    if (!ts.hidden && ts.a > 0) { g.fillStyle = rgba(ts.r, ts.g, ts.b, ts.a); g.fillRect(-pad, -pad, W + pad * 2, H + pad * 2); }

    const visL = dist - 300, visR = dist + W + 300;
    // world: behind the floor
    g.save(); g.translate(-dist, 0);
    for (const n of this.decor) if (n.z < 0) n.draw();
    for (const s of this.saws) {
      if (s.x < visL || s.x > visR) continue;
      const sy = this.sawY(s);
      g.save(); g.translate(s.x, sy); g.scale(1, -1); g.drawImage(Tex.rod, -3.5, -900, 7, 900); g.restore();
    }
    for (const b of this.blocks) {
      const r = b.rect; if (r.x + r.w < visL || r.x > visR) continue;
      sprBL(b.img, r.x, r.y, r.w, r.h);
    }
    if (this.state === 'editor') this.drawEditNodes(0, 0.5);
    g.restore();
    // floor
    const gx = -posMod(dist, 256);
    for (let i = -1; i < 7; i++) sprBL(Tex.groundTile, gx + i * 256, -pad, 256, floorY + pad);
    g.save(); g.translate(-dist, 0);
    for (const s of this.spikes) {
      if (s.maxX < visL || s.minX > visR) continue;
      spr(Tex.spike, s.nx, s.ny, s.nw, s.nh, s.rot, 1, s.sy);
    }
    if (this.state === 'editor') this.drawEditNodes(0.5, 2);
    g.restore();
    // contact shadow
    if (!this.ballHidden) {
      const bx = dist + ballX;
      let surface = floorY;
      for (const b of this.blocks) { const r = b.rect; if (r.x <= bx && r.x + r.w >= bx && r.y + r.h <= this.y) surface = Math.max(surface, r.y + r.h); }
      const height = Math.max(0, this.y - ballR - surface);
      const f = clampf(1 - height / 260, 0, 1);
      const alpha = this.gsign > 0 ? 0.7 * f * f : 0;
      if (alpha > 0) {
        g.save(); g.globalAlpha = alpha;
        spr(Tex.shadow, ballX, surface + 1, 140, 30, 0, (44 + height * 0.12) / 140, 0.6 + 0.3 * (1 - f));
        g.restore();
      }
    }
    // ceiling
    for (let i = -1; i < 7; i++) sprBL(Tex.ceilTile, gx + i * 256, ceilY, 256, H - ceilY + pad);
    // world: in front
    g.save(); g.translate(-dist, 0);
    for (const s of this.saws) {
      if (s.x < visL || s.x > visR) continue;
      const sy = this.sawY(s), sz = s.r * 2 + 4;
      spr(Tex.saw, s.x, sy, sz, sz, s.rot); spr(Tex.sawLight, s.x, sy, sz, sz);
    }
    for (const p of this.portals) {
      if (p.x < visL || p.x > visR) continue;
      const ph = posMod(now, 0.8);
      g.save(); g.globalAlpha = ph < 0.4 ? 1 - 0.25 * (ph / 0.4) : 0.75 + 0.25 * ((ph - 0.4) / 0.4);
      spr(p.flip ? Tex.portalFlip : Tex.portalNormal, p.x, p.y, 40, p.h + 8);
      g.restore();
    }
    if (this.state === 'editor') {
      this.drawEditNodes(2, 99);
      for (const n of this.editorDecor) n.draw();
    }
    for (const n of this.decor) if (n.z >= 0) n.draw();
    g.restore();
    // editor grid
    if (this.gridOn) {
      g.save(); g.translate(-posMod(dist, cell), 0);
      g.beginPath();
      for (let x = 0; x <= W + cell * 2; x += cell) { g.moveTo(x, floorY); g.lineTo(x, ceilY); }
      for (let r = 0; r <= rows; r++) { g.moveTo(0, floorY + r * cell); g.lineTo(W + cell * 2, floorY + r * cell); }
      g.strokeStyle = white(1, 0.12); g.lineWidth = 1; g.stroke();
      g.restore();
    }
    // ball
    this.trail.draw();
    if (!this.ballHidden) {
      const l = this.look(this.skin);
      const bny = this.y - this.squashSign * ballR * this.squash;
      g.save(); g.translate(ballX, bny); g.scale(1 + this.squash * 0.85, 1 - this.squash);
      if (l.glow) {
        g.save(); g.globalCompositeOperation = 'lighter';
        g.globalAlpha = clampf(0.45 + 0.08 * Math.sin(now * 9) + 0.05 * Math.sin(now * 23), 0, 1);
        const s = ballR * 5; g.drawImage(softTex(l.glow), -s / 2, -s / 2, s, s); g.restore();
      }
      spr(l.detail, 0, 0, ballR * 2, ballR * 2, this.angle);
      spr(l.light, 0, 0, ballR * 2, ballR * 2);
      if (l.emissive) { g.save(); g.globalCompositeOperation = 'lighter'; spr(l.emissive, 0, 0, ballR * 2, ballR * 2, this.angle); g.restore(); }
      g.restore();
    }
    for (const d of this.debris) spr(d.img, d.x, d.y, d.size, d.size, d.rot);
    this.dust.draw();
    for (const e of this.emitters) e.draw();
    // hitboxes
    if (Settings.hitboxes) this.drawHitboxes();
    // editor hover + selection
    if (this.state === 'editor') {
      g.save(); g.translate(-dist, 0);
      if (this.hoverNode && !this.hoverNode.hidden) { g.save(); if (this.hoverNode.alpha != null) g.globalAlpha = this.hoverNode.alpha; this.hoverNode.draw(); g.restore(); }
      const sel = this.selectionRect();
      if (sel) {
        const [c0, r0, c1, r1] = sel;
        g.beginPath(); g.rect(c0 * cell, floorY + r0 * cell, (c1 - c0 + 1) * cell, (r1 - r0 + 1) * cell);
        g.fillStyle = rgba(0.3, 0.6, 1, 0.15); g.fill(); g.strokeStyle = rgba(0.45, 0.75, 1); g.lineWidth = 2; g.stroke();
      }
      g.restore();
    }
    g.restore();

    // ---- camera-attached HUD (origin at screen centre) ----
    g.save(); g.translate(W / 2, H / 2);
    sprBL(Tex.vignette, -W / 2, -H / 2, W, H);
    if (this.scoreAlpha > 0 && this.scoreText) { g.save(); g.globalAlpha = this.scoreAlpha; shadowTxt(this.scoreText, -W / 2 + 32, H / 2 - 44, 34, 800, 'left'); g.restore(); }
    if (!this.bestHidden && this.bestText) shadowTxt(this.bestText, W / 2 - 90, H / 2 - 40, 22, 600, 'right');
    if (!this.progressHidden) {
      g.fillStyle = 'rgba(0,0,0,0.45)'; g.fillRect(-210, H / 2 - 47, 420, 10);
      g.fillStyle = rgba(1, 0.6, 0.25); g.fillRect(-210, H / 2 - 47, 420 * this.progress, 10);
    }
    // touch hold zones
    if (isTouch && (this.state === 'playing' || (this.state === 'dead' && this.inPractice))) this.drawTouchPads();
    g.save(); g.globalAlpha = this.uiAlpha;
    const nodes = this.ui.map((n, i) => [n, i]).sort((a, b) => (a[0].z - b[0].z) || (a[1] - b[1]));
    for (const [n] of nodes) {
      if (n.hidden) continue;
      if (n.alpha != null && n.alpha < 1) { g.save(); g.globalAlpha *= n.alpha; n.draw(); g.restore(); } else n.draw();
    }
    g.restore();
    if (this.flashA > 0) { g.fillStyle = 'rgba(255,255,255,' + this.flashA + ')'; g.fillRect(-W / 2 - pad, -H / 2 - pad, W + pad * 2, H + pad * 2); }
    g.restore();
  },
  drawEditNodes(zlo, zhi) {
    for (const n of this.editNodes.values()) if (n.z >= zlo && n.z < zhi) n.draw();
  },
  drawTouchPads() {
    const pads = [[-W / 2 + 120, -H / 2 + 120, '▼', 'DIVE', this.touchDown.size > 0], [W / 2 - 120, -H / 2 + 120, '▲', 'RISE', this.touchUp.size > 0]];
    for (const [x, y, sym, name, on] of pads) {
      g.beginPath(); g.arc(x, y, 74, 0, TAU);
      g.fillStyle = on ? 'rgba(255,150,70,0.30)' : 'rgba(0,0,0,0.22)'; g.fill();
      g.strokeStyle = on ? 'rgba(255,255,255,0.8)' : 'rgba(255,255,255,0.32)'; g.lineWidth = 2; g.stroke();
      txt(sym, x, y + 8, 40, 800, on ? '#fff' : 'rgba(255,255,255,0.7)');
      txt(name, x, y - 30, 14, 600, 'rgba(255,255,255,0.7)');
    }
  },
  drawHitboxes() {
    const dist = this.distance;
    const hb = (path, col, fill) => { path(); g.fillStyle = fill; g.fill(); g.strokeStyle = col; g.lineWidth = 2; g.stroke(); };
    g.save(); g.translate(-dist, 0);
    for (const b of this.blocks) { const r = b.rect; hb(() => { g.beginPath(); g.rect(r.x, r.y, r.w, r.h); }, '#0ff', 'rgba(0,255,255,0.12)'); }
    for (const s of this.spikes) hb(() => { g.beginPath(); g.moveTo(s.a.x, s.a.y); g.lineTo(s.b.x, s.b.y); g.lineTo(s.c.x, s.c.y); g.closePath(); }, '#f00', 'rgba(255,0,0,0.12)');
    for (const s of this.saws) { const r = s.r * 0.84, y = this.sawY(s); hb(() => { g.beginPath(); g.arc(s.x, y, r, 0, TAU); }, '#f00', 'rgba(255,0,0,0.12)'); }
    for (const p of this.portals) hb(() => { g.beginPath(); g.rect(p.x - 15, p.y - p.h / 2, 30, p.h); }, '#0f0', 'rgba(0,255,0,0.12)');
    g.restore();
    if (!this.ballHidden) {
      hb(() => { g.beginPath(); g.arc(ballX, this.y, ballR, 0, TAU); }, '#0ff', 'rgba(0,255,255,0.1)');
      hb(() => { g.beginPath(); g.arc(ballX, this.y, ballR * 0.78, 0, TAU); }, '#f00', 'rgba(255,0,0,0.1)');
    }
  },
};

function sameCells(a, b) {
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  for (const k of ka) if (a[k] !== b[k]) return false;
  return true;
}
function circleHitsTriangle(p, r, a, b, c) {
  const cross = (o, u, v) => (u.x - o.x) * (v.y - o.y) - (u.y - o.y) * (v.x - o.x);
  const d1 = cross(a, b, p), d2 = cross(b, c, p), d3 = cross(c, a, p);
  const neg = d1 < 0 || d2 < 0 || d3 < 0, pos = d1 > 0 || d2 > 0 || d3 > 0;
  if (!(neg && pos)) return true;
  const seg = (a, b) => {
    const abx = b.x - a.x, aby = b.y - a.y;
    const t = clampf(((p.x - a.x) * abx + (p.y - a.y) * aby) / (abx * abx + aby * aby), 0, 1);
    return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t));
  };
  return seg(a, b) < r || seg(b, c) < r || seg(c, a) < r;
}

// ---------------- boot, layout, input ----------------
(function boot() {
  const canvas = document.getElementById('game');
  g = canvas.getContext('2d');
  let k = 1, offX = 0, offY = 0, dpr = 1;
  function layout() {
    const vw = window.innerWidth, vh = window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.round(vw * dpr); canvas.height = Math.round(vh * dpr);
    canvas.style.width = vw + 'px'; canvas.style.height = vh + 'px';
    k = Math.min(vw / W, vh / H);
    offY = (vh - H * k) / 2;
    const HOME = 44; // keep the host's Home button area (top centre) clear of game content
    if (offY < HOME) { k = Math.min(vw / W, (vh - HOME) / H); offY = HOME + (vh - HOME - H * k) / 2; }
    offX = (vw - W * k) / 2;
  }
  layout();
  window.addEventListener('resize', layout);
  buildTextures();
  Game.init();

  function toScene(e) {
    const r = canvas.getBoundingClientRect();
    return pt((e.clientX - r.left - offX) / k, H - (e.clientY - r.top - offY) / k);
  }

  let last = 0;
  function frame(ts) {
    const t = ts / 1000;
    if (!last) last = t;
    const dt = Math.min(t - last, 1 / 30); last = t;
    now += dt;
    Game.update(dt);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.fillStyle = '#000'; g.fillRect(0, 0, canvas.width, canvas.height);
    g.setTransform(k * dpr, 0, 0, -k * dpr, offX * dpr, (offY + H * k) * dpr);
    g.save(); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    Game.render();
    g.restore();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // audio starts on the first gesture
  const unlock = () => Snd.unlock();
  window.addEventListener('pointerdown', unlock, true);
  window.addEventListener('keydown', unlock, true);
  window.addEventListener('touchend', unlock, true);

  // keyboard
  window.addEventListener('keydown', e => {
    if (e.metaKey || e.ctrlKey) {
      if (Game.handleCommand(e.key.toLowerCase(), e.shiftKey)) e.preventDefault();
      return;
    }
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Backspace', 'Tab'].includes(e.code)) e.preventDefault();
    Game.handleKey(e.code, true, e.repeat);
  });
  window.addEventListener('keyup', e => Game.handleKey(e.code, false, false));
  const releaseAll = () => {
    Game.keyUp = false; Game.keyDown = false; Game.scrollLeft = false; Game.scrollRight = false;
    Game.touchUp.clear(); Game.touchDown.clear(); Game.holdScroll.clear();
  };
  window.addEventListener('blur', releaseAll);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { releaseAll(); if (Game.state === 'playing') Game.pause(); }
    else if (Snd.ctx && Snd.ctx.state !== 'running') Snd.ctx.resume();
  });

  // pointer input
  const touchRole = new Map(); // pointerId -> 'up' | 'down' | 'hold' | 'edit'
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    const p = toScene(e);
    if (e.pointerType === 'mouse') {
      const right = e.button === 2 || (e.button === 0 && e.ctrlKey);
      if (e.button !== 0 && e.button !== 2) return;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) { }
      Game.mouse(p, 0, right);
      return;
    }
    try { canvas.setPointerCapture(e.pointerId); } catch (_) { }
    const b = Game.hitButton(p);
    if (b && b.hold) {
      Snd.play('click', 0.5);
      Game.holdScroll.set(e.pointerId, b.hold); touchRole.set(e.pointerId, 'hold'); b.selected = true; b.holdId = e.pointerId;
      return;
    }
    if (b) { Game.lastMouse = p; Game.mouse(p, 0, false); return; }
    if (Game.state === 'playing' || (Game.state === 'dead' && Game.inPractice)) {
      const role = p.x >= W / 2 ? 'up' : 'down';
      touchRole.set(e.pointerId, role);
      (role === 'up' ? Game.touchUp : Game.touchDown).add(e.pointerId);
      return;
    }
    if (Game.state === 'editor') {
      const editId = [...touchRole.entries()].find(([, r]) => r === 'edit');
      if (editId) {
        // a second finger: two-finger drag scrolls the level (the trackpad scroll on the Mac)
        if (pan) return;
        cancelPress();
        const other = editId[0];
        Game.mouse(Game.lastMouse || p, 2, false);
        if (pressSnap && pressSnap !== 'sel') { restoreCells(pressSnap); Game.undoStack = Game.undoStack.filter(u => u !== pressSnap); pressSnap = null; }
        pressSnap = null;
        touchRole.set(other, 'pan'); touchRole.set(e.pointerId, 'pan');
        pan = { pts: new Map([[other, lastPos.get(other) || p], [e.pointerId, p]]) };
        return;
      }
      touchRole.set(e.pointerId, 'edit');
      lastPos.set(e.pointerId, p);
      Game.mouse(p, 0, false);
      // press and hold = right-click: erase instead of paint
      pressSnap = Game.painting && !Game.paintErase ? Game.undoStack[Game.undoStack.length - 1] : (Game.selecting ? 'sel' : null);
      pressStart = p;
      if (pressSnap) pressTimer = setTimeout(() => {
        pressTimer = null;
        if (touchRole.get(e.pointerId) !== 'edit' || Game.state !== 'editor') return;
        const ec = Game.editorCell(Game.lastMouse || p);
        if (pressSnap === 'sel') { Game.selecting = false; Game.selStart = null; Game.selEnd = null; Game.snapshot(); }
        else restoreCells(pressSnap);
        Game.painting = true; Game.paintErase = true;
        if (ec) Game.setCell(ec[0], ec[1], null);
        if (navigator.vibrate) navigator.vibrate(15);
        pressSnap = null;
      }, 450);
    }
  }, { passive: false });
  let pressTimer = null, pressSnap = null, pressStart = null, pan = null;
  const lastPos = new Map();
  const restoreCells = snap => { Game.editLevel.cells = Object.assign({}, snap); Game.rebuildEditNodes(); Game.saveEdit(); };
  const cancelPress = () => { if (pressTimer) clearTimeout(pressTimer); pressTimer = null; };
  canvas.addEventListener('pointermove', e => {
    const p = toScene(e);
    if (e.pointerType === 'mouse') { Game.mouse(p, e.buttons ? 1 : 3, false); return; }
    const role = touchRole.get(e.pointerId);
    if (role === 'pan' && pan) {
      const prev = pan.pts.get(e.pointerId) || p;
      pan.pts.set(e.pointerId, p);
      // average of the two fingers: drag the level along with them
      Game.distance -= (p.x - prev.x) / 2; Game.clampEditorScroll();
      return;
    }
    if (role === 'edit') {
      lastPos.set(e.pointerId, p);
      if (pressTimer && pressStart && Math.hypot(p.x - pressStart.x, p.y - pressStart.y) > 14) { cancelPress(); pressSnap = null; }
      Game.mouse(p, 1, false);
    }
    else if (role === 'up' || role === 'down') {
      // sliding a thumb across the middle switches between rise and dive
      const nr = p.x >= W / 2 ? 'up' : 'down';
      if (nr !== role) {
        (role === 'up' ? Game.touchUp : Game.touchDown).delete(e.pointerId);
        (nr === 'up' ? Game.touchUp : Game.touchDown).add(e.pointerId);
        touchRole.set(e.pointerId, nr);
      }
    }
  });
  const end = e => {
    const p = toScene(e);
    if (e.pointerType === 'mouse') { Game.mouse(p, 2, false); return; }
    const role = touchRole.get(e.pointerId);
    touchRole.delete(e.pointerId);
    Game.touchUp.delete(e.pointerId); Game.touchDown.delete(e.pointerId);
    if (role === 'hold') { Game.holdScroll.delete(e.pointerId); for (const b of Game.buttons) if (b.holdId === e.pointerId) b.selected = false; }
    if (role === 'edit') { cancelPress(); pressSnap = null; Game.mouse(p, 2, false); }
    lastPos.delete(e.pointerId);
    if (role === 'pan' && pan) { pan.pts.delete(e.pointerId); if (![...touchRole.values()].includes('pan')) pan = null; }
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);
  canvas.addEventListener('wheel', e => { e.preventDefault(); Game.scroll(e.deltaX, e.deltaY, e.deltaMode === 1); }, { passive: false });

  // hooks for automated tests
  window.__orb = Game;
})();
