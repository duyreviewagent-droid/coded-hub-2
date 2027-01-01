// Side activities: little games on an island beside the rest stops of every chapter.
// Walk up to the sign and press E. Each has a best score (saved) and pays out cogs.
//   fishing · bowling · whack · gallery · collect · toast · simon · rings
import * as THREE from 'three';
import * as E from './entities.js';
import * as PR from './props.js';
import { boxGeo, cylGeo, plain, loadModel, propInstance, SCALE } from './assets.js';
import { clamp, lerp, smooth, damp } from './util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// which two activities each world has
export const WORLD_ACTS = [
  ['whack', 'gallery'], ['gallery', 'bowling'], ['fishing', 'collect'], ['toast', 'bowling'], ['simon', 'whack'],
  ['bowling', 'collect'], ['collect', 'gallery'], ['rings', 'collect'], ['fishing', 'simon'], ['fishing', 'gallery'],
];
const NAMES = {
  fishing: ['Fishing', 'Cast with E. When the float dips, press E — then hold Space to reel. Don’t snap the line!'],
  bowling: ['Bowling', 'Run into the big ball to roll it at the pins. One roll — make it count.'],
  whack: [null, 'Jump on the heads as they pop up. 30 seconds!'],
  gallery: ['Shooting Gallery', 'Hit the targets as they flip up — with any tool that throws or shoots.'],
  collect: [null, 'Grab as many as you can before time runs out.'],
  toast: ['Toast Catch', 'Catch the toast before it hits the counter!'],
  simon: [null, 'Watch the pads light up, then step on them in the same order.'],
  rings: ['Glide Rings', 'Fly through the rings — glide, grapple and ride the warm air.'],
};
const WORLD_FLAVOUR = {
  whack: ['Nail Whack', 'Nail Whack', 'Mole Bop', 'Pea Pop', 'Gear Whack', 'Pop-Up Pop', 'Snow Bop', 'Rat Bop', 'Crab Bop', 'Crab Bop'],
  collect: ['Sawdust Sparks', 'Dust Motes', 'Firefly Chase', 'Sugar Sparkles', 'Spare Springs', 'Star Chase', 'Snowflake Skate', 'Raindrop Chase', 'Glow-Worms', 'Sea Sparkles'],
  simon: ['Bell Memory', 'Bell Memory', 'Bell Memory', 'Bell Memory', 'Bell Memory', 'Music Box Memory', 'Bell Memory', 'Bell Memory', 'Lamp Memory', 'Lamp Memory'],
};
export const actName = (kind, wi) => NAMES[kind][0] || WORLD_FLAVOUR[kind][wi];

// fish you can catch (sea ones near the harbour)
const FISH = {
  pond: [['Roach', 14, 28, 0.25, 0x9aa6a0], ['Perch', 18, 38, 0.35, 0x6a8a3a], ['Rudd', 16, 30, 0.3, 0xb0a070], ['Carp', 30, 70, 0.6, 0x8a7a40], ['Tench', 25, 55, 0.5, 0x4a6a2a], ['Pike', 50, 110, 0.85, 0x5a6a3a], ['Golden Carp', 40, 80, 0.7, 0xe8a020, 0.04], ['An Old Boot', 28, 30, 0.2, 0x3a2a1a, 0.06]],
  sea: [['Mackerel', 25, 42, 0.4, 0x3a6a8a], ['Pollock', 30, 70, 0.55, 0x6a6a50], ['Sea Bass', 35, 80, 0.7, 0x8a9aa0], ['Cod', 40, 100, 0.75, 0x7a7050], ['Wrasse', 20, 45, 0.45, 0xb05a3a], ['Conger Eel', 80, 180, 0.95, 0x3a3a3a, 0.05], ['Kevin (a crab)', 15, 20, 0.3, 0xc0432a, 0.07], ['Grandpa’s lost spectacles', 15, 15, 0.1, 0xc9953e, 0.03]],
};

export class Activity extends E.Ent {
  constructor(L, F, kind, side) {
    super(L); this.F = F; this.kind = kind; this.side = side; this.st = 'idle'; this.t = 0; this.score = 0; this.parts = [];
    this.key = kind + '_' + L.wi; this.name = actName(kind, L.wi);
    this.c = F.w(0, 0, 0);            // centre of the island
    this.out = V(Math.sin(F.yaw), 0, Math.cos(F.yaw));   // "forward" across the island
    this.build();
    const best = L.game.best(this.key);
    this.sign = L.add(new E.Usable(L, this.signPos, 2.8, `Play: ${this.name}${best ? ` (best ${this.fmt(best)})` : ''}`, () => this.begin()));
  }
  fmt(v) { return this.kind === 'fishing' ? `${v} cm` : String(v); }
  get G() { return this.L.game; }
  addObj(o) { this.L.group.add(o); this.parts.push(o); return o; }
  // ------------------------------------------------------------- set-up
  build() {
    const L = this.L, F = this.F, K = L.kit;
    // the sign board
    const sp = F.w(-6, 4.2, 0); this.signPos = sp;
    const post = new THREE.Mesh(cylGeo(0.12, 2.6, 1, 8), plain({ color: 0x5a3a20, rough: 0.8 })); post.position.copy(sp).add(V(0, 1.3, 0)); this.addObj(post);
    const board = new THREE.Mesh(boxGeo(2.4, 1.2, 0.12), plain({ color: 0xe8d8b0, rough: 0.8, map: signTex(this.name) })); board.position.copy(sp).add(V(0, 2.5, 0)); board.rotation.y = F.yaw + Math.PI; this.addObj(board);
    if (this.kind === 'fishing') this.buildFishing();
    if (this.kind === 'bowling') this.buildBowling();
    if (this.kind === 'whack') this.buildWhack();
    if (this.kind === 'gallery') this.buildGallery();
    if (this.kind === 'collect') this.buildCollect();
    if (this.kind === 'toast') this.buildToast();
    if (this.kind === 'simon') this.buildSimon();
    if (this.kind === 'rings') this.buildRings();
  }
  begin() {
    if (this.st !== 'idle' && this.st !== 'done') return;
    this.L.sfx('ui');
    this.G.hint(NAMES[this.kind][1], 5);
    this.st = 'run'; this.t = 0; this.score = 0;
    this.sign.label = `Playing: ${this.name}`;
    this['start_' + this.kind] && this['start_' + this.kind]();
  }
  end(msg) {
    this.st = 'done'; this.G.actHUD(null);
    const best = this.G.best(this.key), isBest = this.score > (best || 0);
    if (isBest) this.G.setBest(this.key, this.score);
    const cogs = Math.min(8, Math.ceil(this.score / (this.kind === 'fishing' ? 15 : this.kind === 'simon' ? 1 : 3)));
    for (let i = 0; i < cogs; i++) this.L.addCogLive(this.signPos.clone().add(V(Math.cos(i) * 1.5, 1.2 + i * 0.25, Math.sin(i) * 1.5)));
    this.L.sfx(isBest ? 'photo' : 'checkpoint');
    this.G.toast(this.name, msg || `Score: ${this.fmt(this.score)}`, isBest ? 'New best!' : `Best: ${this.fmt(Math.max(best || 0, this.score))}`, 4);
    this.sign.label = `Play again: ${this.name} (best ${this.fmt(Math.max(best || 0, this.score))})`;
    this['end_' + this.kind] && this['end_' + this.kind]();
  }
  timer(dt, limit) { this.t += dt; const left = Math.max(0, limit - this.t); return left; }
  update(dt) {
    const f = this['tick_' + this.kind]; if (f) f.call(this, dt);
    // walking away cancels (except fishing, which you leave by moving)
    if (this.st === 'run' && this.kind !== 'rings' && this.L.player.pos.distanceTo(this.c) > 26) { this.st = 'idle'; this.G.actHUD(null); this.sign.label = `Play: ${this.name}`; this['end_' + this.kind] && this['end_' + this.kind](); }
  }

  // ============================================================= FISHING
  buildFishing() {
    const L = this.L, F = this.F;
    // a little jetty off the island, with water underneath (the sea, or a pond on the ground below)
    const jet = L.plat(F, 6, 12, 0, 0, 3, { h: 0.5, mat: L.kit.plat[0], noSkin: true });
    this.spot = F.w(11, 0, 0);
    this.waterY = null;
    if (L.kit.sea) { L.lateFloorFix.push(() => { this.waterY = this.L.floorY + 0.5; }); }
    else {
      const fy = L.kit.floorY, wy = fy + 0.15;
      const pond = new THREE.Mesh(new THREE.CircleGeometry(16, 48).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x2f4a3a, roughness: 0.05, clearcoat: 1, transparent: true, opacity: 0.88 }));
      const pc = F.w(20, 0, 0); pond.position.set(pc.x, wy, pc.z); this.addObj(pond); this.pondAt = pc; this.waterY = wy; this.pondY = wy;
      this.L.lateFloorFix.push(() => { const y = this.L.floorY + 0.15; pond.position.y = y; this.waterY = y; });
    }
    this.fishType = L.kit.sea ? 'sea' : 'pond';
    const rodM = plain({ color: 0x3a2a1a, rough: 0.6 });
    this.rod = new THREE.Group(); const pole = new THREE.Mesh(cylGeo(0.035, 2.6, 1, 6, 0.012), rodM); pole.position.y = 1.3; this.rod.add(pole); this.rod.visible = false; L.group.add(this.rod);
    this.bob = new THREE.Group(); const b1 = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), plain({ color: 0xd8201a, rough: 0.3 })); const b2 = new THREE.Mesh(new THREE.SphereGeometry(0.16, 12, 8), plain({ color: 0xffffff, rough: 0.3 })); b2.position.y = 0.18; this.bob.add(b1, b2); this.bob.visible = false; L.group.add(this.bob);
    this.line = new THREE.Mesh(cylGeo(0.012, 1, 1, 4), plain({ color: 0xdddddd })); this.line.visible = false; L.group.add(this.line);
    this.signPos = F.w(4, 2.2, 0);
  }
  start_fishing() {
    const P = this.L.player;
    if (P.pos.distanceTo(this.spot) > 4) { P.pos.copy(this.spot); P.vel.set(0, 0, 0); }
    P.yaw = this.F.yaw; this.fishCast();
  }
  fishCast() {
    const L = this.L, P = L.player;
    this.fst = 'cast'; this.ft = 0; this.rod.visible = true; this.bob.visible = true; this.line.visible = true;
    P.startAct('throw', { lock: true, speed: 1.5 }); L.sfx('throw');
    this.bobAt = this.spot.clone().addScaledVector(this.out, 6 + Math.random() * 4); this.bobAt.y = this.waterY;
    this.bite = 2.5 + Math.random() * 5; this.nibbles = Math.floor(Math.random() * 3);
    this.G.actHUD(`<b>${this.name}</b> — waiting for a bite…`);
  }
  tick_fishing(dt) {
    if (this.st !== 'run') return;
    const L = this.L, P = L.player, keys = this.G.keys;
    this.ft += dt;
    // walking away puts the rod down
    if (P.wish && P.wish.l > 0.3 && this.fst !== 'reel') { this.st = 'idle'; this.rod.visible = this.bob.visible = this.line.visible = false; this.G.actHUD(null); this.sign.label = `Play: ${this.name}`; return; }
    const hand = P.body.B.RightHand.getWorldPosition(V());
    this.rod.position.copy(hand); this.rod.rotation.set(-0.9 + (this.fst === 'reel' ? Math.sin(this.ft * 9) * 0.15 : 0), P.yaw, 0, 'YXZ');
    const tip = V(0, 2.6, 0).applyEuler(this.rod.rotation).add(this.rod.position);
    let bob = this.bobAt.clone();
    if (this.fst === 'cast') { const k = Math.min(1, this.ft / 0.8); bob = tip.clone().lerp(this.bobAt, k); bob.y += Math.sin(k * Math.PI) * 3; if (k >= 1) { this.fst = 'wait'; this.ft = 0; L.sfx('splash', { at: this.bobAt, big: 0.3 }); L.fx.splash(this.bobAt, 6, 0.4); } }
    else if (this.fst === 'wait') {
      bob.y += Math.sin(this.ft * 2) * 0.05;
      if (this.nibbles > 0 && this.ft > this.bite * 0.5 * (3 - this.nibbles) / 2) { this.nibbles--; L.sfx('plateUp', { at: this.bobAt }); bob.y -= 0.1; }
      if (this.ft > this.bite) { this.fst = 'bite'; this.ft = 0; L.sfx('splash', { at: this.bobAt, big: 0.5 }); L.fx.splash(this.bobAt, 10, 0.5); this.G.actHUD(`<b>BITE!</b> Press <b>E</b>!`); this.G.shake(0.1); }
    } else if (this.fst === 'bite') {
      bob.y -= 0.35 + Math.sin(this.ft * 30) * 0.08;
      if (this.ft > 0.95) { this.G.actHUD('It got away… casting again'); this.fst = 'gone'; this.ft = 0; }
    } else if (this.fst === 'gone') { if (this.ft > 1.2) this.fishCast(); }
    else if (this.fst === 'reel') {
      const f = this.fish; const pull = (0.5 + 0.5 * Math.sin(this.ft * (1.5 + f.str * 3)) * Math.sin(this.ft * 0.7 + 1)) * f.str;
      const reel = keys.has('Space');
      this.prog = clamp(this.prog + (reel ? 0.18 - pull * 0.1 : -0.04 * f.str) * dt * 1.4, 0, 1);
      this.tension = clamp(this.tension + (reel ? pull * 1.1 + 0.15 : -0.9) * dt, 0, 1.05);
      bob = this.bobAt.clone().lerp(this.spot.clone().setY(this.waterY), this.prog * 0.85); bob.y -= 0.2; bob.x += Math.sin(this.ft * 5) * 0.3 * f.str;
      if (Math.random() < 0.2) L.fx.splash(bob, 2, 0.3);
      const tc = this.tension > 0.8 ? '#e0452a' : this.tension > 0.55 ? '#e8b522' : '#5ac85a';
      this.G.actHUD(`<b>Reel!</b> hold <b>Space</b><div class="meter"><i style="width:${this.prog * 100}%;background:#6ab0ff"></i></div><div class="meter"><i style="width:${Math.min(100, this.tension * 100)}%;background:${tc}"></i></div><small>line tension</small>`);
      if (this.tension >= 1.0) { L.sfx('break', { at: bob }); this.G.toast(this.name, 'SNAP!', 'The line broke. Easy on the tension.', 3); this.fst = 'gone'; this.ft = 0; this.G.actHUD('Snap! casting again…'); }
      if (this.prog >= 1) this.catchFish();
    } else if (this.fst === 'show') { bob = tip.clone(); if (this.ft > 3) { this.fishObj && L.group.remove(this.fishObj); this.fishCast(); } }
    this.bob.position.copy(bob);
    if (this.fst !== 'show') { const d = bob.clone().sub(tip); this.line.position.copy(tip).addScaledVector(d, 0.5); this.line.scale.set(1, d.length(), 1); this.line.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); }
  }
  useE() {   // E while fishing: strike
    if (this.kind !== 'fishing' || this.st !== 'run') return false;
    if (this.fst === 'bite') {
      const pool = FISH[this.fishType]; let pick = pool[0];
      for (const f of pool) { const rare = f[5] || 0; if (rare ? Math.random() < rare : Math.random() < 0.3) { pick = f; if (rare) break; } }
      const [name, mn, mx, str, col] = pick; const size = Math.round(lerp(mn, mx, Math.pow(Math.random(), 1.6)));
      this.fish = { name, size, str, col }; this.fst = 'reel'; this.ft = 0; this.prog = 0.05; this.tension = 0.2; this.L.sfx('whip'); return true;
    }
    if (this.fst === 'wait') { this.G.actHUD('Too early! Wait for the float to dip.'); this.L.sfx('magnetFail'); return true; }
    return this.fst === 'reel' || this.fst === 'cast';
  }
  catchFish() {
    const L = this.L, P = L.player, f = this.fish;
    this.fst = 'show'; this.ft = 0;
    this.score = Math.max(this.score, f.size);
    const isBest = f.size > (this.G.best(this.key) || 0);
    if (isBest) this.G.setBest(this.key, f.size);
    this.G.logFish(f.name, f.size);
    for (let i = 0; i < Math.min(6, Math.ceil(f.size / 20)); i++) L.addCogLive(this.spot.clone().add(V(Math.cos(i * 1.3) * 1.6, 1.4, Math.sin(i * 1.3) * 1.6)));
    L.sfx(isBest ? 'photo' : 'checkpoint');
    this.G.toast(isBest ? 'New record!' : 'Caught!', f.name, `${f.size} cm — Grandpa never caught one this big`, 4);
    this.G.actHUD(`${f.name}, ${f.size} cm! Casting again in a moment… (walk away to stop)`);
    this.fishObj = fishModel(f); this.fishObj.position.copy(P.pos).add(V(0, 2.6, 0)); this.fishObj.rotation.y = P.yaw + Math.PI / 2; L.group.add(this.fishObj);
    P.startAct('yes', { lock: true });
    this.sign.label = `Play again: ${this.name} (best ${this.fmt(this.G.best(this.key))})`;
  }

  // ============================================================= BOWLING
  buildBowling() {
    const L = this.L, F = this.F;
    // the lane runs across the island and out onto a long plank
    L.plat(F, 6, 28, 0, 0, 5, { h: 0.6, mat: plain({ color: 0xd9b07a, rough: 0.35, physical: true, clearcoat: 0.6, sound: 'wood' }), noSkin: true });
    for (const s of [-2.8, 2.8]) L.plat(F, 6, 28, s, 0.5, 0.6, { h: 1.1, mat: L.kit.support, noSkin: true, support: false });
    this.pinsHome = [];
    const rows = [[0], [-0.6, 0.6], [-1.2, 0, 1.2], [-1.8, -0.6, 0.6, 1.8]];
    rows.forEach((r, i) => r.forEach(s => this.pinsHome.push(F.w(22 + i * 1.1, s, 0))));
    this.pins = this.pinsHome.map(p => { const m = pinModel(); m.position.copy(p); this.addObj(m); return { m, home: p.clone(), vel: V(), tip: 0, down: false }; });
    const ballM = new THREE.Mesh(new THREE.SphereGeometry(1.0, 32, 20), plain({ color: 0x1a2a6a, rough: 0.1, physical: true, clearcoat: 1 }));
    for (const [x, y] of [[0.3, 0.6], [-0.2, 0.7], [0.05, 0.4]]) { const h = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), plain({ color: 0x050505 })); h.position.set(x, y, 0.75); ballM.add(h); }
    ballM.castShadow = true; this.L.group.add(ballM);
    this.ballHome = F.w(8.5, 0, 1.0);
    this.ball = L.add(new E.Kickable(L, this.ballHome, 1.0, ballM, { sound: 'ball', bounce: 0.3 }));
    this.signPos = F.w(4, 3.4, 0);
  }
  start_bowling() {
    this.ball.pos.copy(this.ballHome); this.ball.vel.set(0, 0, 0);
    for (const p of this.pins) { p.m.position.copy(p.home); p.m.rotation.set(0, 0, 0); p.vel.set(0, 0, 0); p.tip = 0; p.down = false; }
    this.rolled = false; this.G.actHUD(`<b>Bowling</b> — run into the ball!`);
  }
  tick_bowling(dt) {
    if (!this.pins) return;
    const L = this.L, b = this.ball;
    for (const p of this.pins) {
      // hit by the ball, by Cal, or by another falling pin
      const hitters = [{ pos: b.pos, r: 1.0, vel: b.vel }, { pos: L.player.pos.clone().add(V(0, 0.8, 0)), r: 0.5, vel: L.player.vel }];
      for (const q of this.pins) if (q !== p && q.down && q.vel.lengthSq() > 1) hitters.push({ pos: q.m.position, r: 0.4, vel: q.vel });
      for (const h of hitters) {
        const d = V(p.m.position.x - h.pos.x, 0, p.m.position.z - h.pos.z); const dist = d.length();
        if (dist < h.r + 0.45 && h.vel.lengthSq() > 2) {
          if (!p.down) { p.down = true; L.sfx('pin', { at: p.m.position }); p.tipAxis = V(d.z, 0, -d.x).normalize(); }
          p.vel.copy(d.normalize().multiplyScalar(Math.max(3, h.vel.length() * 0.6))).add(V((Math.random() - 0.5) * 2, 0, (Math.random() - 0.5) * 2));
        }
      }
      if (p.down) {
        p.tip = Math.min(Math.PI / 2, p.tip + dt * 6);
        p.m.position.addScaledVector(p.vel, dt); p.vel.multiplyScalar(Math.pow(0.15, dt));
        if (p.tipAxis) p.m.quaternion.setFromAxisAngle(p.tipAxis, p.tip);
        p.m.position.y = p.home.y + 0.45 * Math.sin(p.tip) * 0.5;
      }
    }
    if (this.st !== 'run') return;
    if (!this.rolled && b.vel.lengthSq() > 4) { this.rolled = true; this.rollT = 0; }
    if (this.rolled) {
      this.rollT += dt;
      const n = this.pins.filter(p => p.down).length;
      this.G.actHUD(`<b>Bowling</b> — pins down: ${n}/10`);
      if (this.rollT > 6 || (b.vel.lengthSq() < 0.05 && this.rollT > 2)) { this.score = n; this.end(n === 10 ? 'STRIKE!' : `${n} pin${n === 1 ? '' : 's'}`); }
    }
  }

  // ============================================================= WHACK
  buildWhack() {
    const L = this.L, F = this.F;
    this.heads = [];
    const wi = L.wi;
    for (let i = 0; i < 9; i++) {
      const at = F.w(-2 + (i % 3) * 3.6, -3.6 + Math.floor(i / 3) * 3.6, 0);
      const ring = new THREE.Mesh(cylGeo(0.9, 0.1, 1, 24), PR.DARKSTEEL()); ring.position.copy(at).add(V(0, 0.05, 0)); this.addObj(ring);
      const head = wi === 4 ? new THREE.Mesh(PR.gearGeo(0.8, 10, 0.4, 0.2, 0.2), PR.BRASS()) : new THREE.Mesh(cylGeo(0.75, 0.35, 1, 24), wi === 0 ? PR.STEEL() : plain({ color: [0x9a9a9e, 0x7a5030, 0x6a4a3a, 0x7ac83a, 0xc9953e, 0xc8201a, 0xf4f8fc, 0x5a5048, 0xc0432a, 0xc0432a][wi], rough: 0.45, metal: wi === 0 ? 1 : 0 }));
      if (wi === 4) head.rotation.x = Math.PI / 2;
      head.position.copy(at).add(V(0, -0.6, 0)); head.castShadow = true; this.addObj(head);
      this.heads.push({ at, head, up: 0, want: 0, t: 0 });
    }
  }
  start_whack() { for (const h of this.heads) { h.want = 0; h.t = 0; } this.nextPop = 0.6; }
  tick_whack(dt) {
    if (!this.heads) return;
    const P = this.L.player;
    for (const h of this.heads) { h.up = damp(h.up, h.want, 14, dt); h.head.position.y = h.at.y - 0.6 + h.up * 1.0; h.head.rotation.y += h.want ? dt * 3 : 0; }
    if (this.st !== 'run') return;
    const left = this.timer(dt, 30);
    this.nextPop -= dt;
    if (this.nextPop <= 0) { this.nextPop = lerp(0.9, 0.45, this.t / 30); const h = this.heads[Math.floor(Math.random() * 9)]; if (!h.want) { h.want = 1; h.t = lerp(1.4, 0.8, this.t / 30); this.L.sfx('pop', { at: h.at }); } }
    for (const h of this.heads) {
      if (!h.want) continue; h.t -= dt; if (h.t <= 0) h.want = 0;
      const d = Math.hypot(P.pos.x - h.at.x, P.pos.z - h.at.z);
      if (d < 1.3 && P.pos.y < h.at.y + 1.0 && P.vel.y <= 0.5 && h.up > 0.5 && (P.land < 0.15 || P.pound)) { h.want = 0; this.score++; this.L.sfx('stomp', { at: h.at }); this.L.fx.sparkle(h.at.clone().add(V(0, 1, 0)), 8); }
    }
    this.G.actHUD(`<b>${this.name}</b> — ${this.score} · ${left.toFixed(0)} s`);
    if (left <= 0) { for (const h of this.heads) h.want = 0; this.end(); }
  }

  // ============================================================= GALLERY
  buildGallery() {
    const L = this.L, F = this.F;
    this.targets = [];
    for (let i = 0; i < 6; i++) {
      const at = F.w(16 + (i % 2) * 5, -7.5 + i * 3, 2 + (i % 3) * 1.6);
      const post = new THREE.Mesh(cylGeo(0.1, at.y - L.kit.floorY + 4, 1, 6), PR.DARKSTEEL()); post.position.set(at.x, (at.y + L.kit.floorY - 4) / 2, at.z); this.addObj(post);
      const t = new THREE.Group(); const disc = new THREE.Mesh(cylGeo(1, 0.15, 1, 32), plain({ map: targetTex(), rough: 0.6 })); disc.rotation.x = Math.PI / 2; t.add(disc);
      t.position.copy(at); t.rotation.y = this.F.yaw + Math.PI; this.addObj(t);
      const tg = { pos: at, obj: t, up: 0, want: 0, t: 0, hit: () => { if (tg.want) { tg.want = 0; this.score++; L.sfx('bell', { at }); L.fx.sparkle(at, 10); } } };
      this.targets.push(tg);
    }
    L.targets = (L.targets || []).concat(this.targets);
  }
  start_gallery() { this.nextPop = 0.5; if (!this.L.game.toolsCanShoot()) this.G.hint('You need a tool that throws or shoots (nails, sap, matches, frost, snowballs…). Try in a later chapter of this world!', 5); }
  tick_gallery(dt) {
    if (!this.targets) return;
    for (const tg of this.targets) { tg.up = damp(tg.up, tg.want, 10, dt); tg.obj.rotation.x = (1 - tg.up) * -Math.PI / 2; }
    if (this.st !== 'run') return;
    const left = this.timer(dt, 35);
    this.nextPop -= dt;
    if (this.nextPop <= 0) { this.nextPop = lerp(1.3, 0.7, this.t / 35); const tg = this.targets[Math.floor(Math.random() * 6)]; if (!tg.want) { tg.want = 1; tg.t = 2.4; this.L.sfx('tick', { at: tg.pos }); } }
    for (const tg of this.targets) if (tg.want) { tg.t -= dt; if (tg.t <= 0) tg.want = 0; }
    this.G.actHUD(`<b>${this.name}</b> — ${this.score} hits · ${left.toFixed(0)} s`);
    if (left <= 0) { for (const tg of this.targets) tg.want = 0; this.end(); }
  }

  // ============================================================= COLLECT
  buildCollect() {
    const L = this.L, F = this.F;
    // stepping stones around the island so the chase goes up as well as round
    for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2; L.plat(F, 4 + Math.cos(a) * 9 - 1.5, 4 + Math.cos(a) * 9 + 1.5, Math.sin(a) * 9, 1.8 + (i % 3) * 1.4, 3, { h: 0.6, support: false }); }
    if (L.wi === 6) L.plat(F, -6, 8, 0, 0.05, 13, { h: 0.1, mat: plain({ color: 0xcfe8ff, rough: 0.05, physical: true, clearcoat: 1, sound: 'ice' }), tags: { ice: true }, support: false });
    const col = [0xffc060, 0xfff0d0, 0xc8ff60, 0xffffff, 0xffd060, 0xffe060, 0xffffff, 0x9fd0ff, 0x80ffd0, 0xa0e0ff][L.wi];
    this.gemMat = new THREE.MeshStandardMaterial({ color: col, emissive: col, emissiveIntensity: 2, roughness: 0.3 });
    this.gems = [];
  }
  start_collect() {
    for (const g of this.gems) this.L.group.remove(g.m);
    this.gems = [];
    for (let i = 0; i < 18; i++) {
      const a = Math.random() * Math.PI * 2, r = 2 + Math.random() * 10;
      const p = this.F.w(4 + Math.cos(a) * r, Math.sin(a) * r, 1 + Math.random() * 4.5);
      const m = new THREE.Mesh(this.L.wi === 6 ? new THREE.OctahedronGeometry(0.35) : new THREE.IcosahedronGeometry(0.28, 1), this.gemMat); m.position.copy(p); this.L.group.add(m);
      this.gems.push({ m, p, ph: Math.random() * 6, got: false });
    }
  }
  tick_collect(dt) {
    if (this.st !== 'run' || !this.gems.length) return;
    const P = this.L.player, left = this.timer(dt, 40);
    for (const g of this.gems) {
      if (g.got) continue;
      g.ph += dt; g.m.position.set(g.p.x + Math.sin(g.ph * 1.3) * 0.4, g.p.y + Math.sin(g.ph * 2) * 0.3, g.p.z + Math.cos(g.ph) * 0.4); g.m.rotation.y += dt * 3;
      if (g.m.position.distanceTo(P.pos.clone().add(V(0, 0.9 * P.size, 0))) < 1.2) { g.got = true; this.score++; this.L.group.remove(g.m); this.L.sfx('cog'); this.L.fx.sparkle(g.m.position, 6); }
    }
    this.G.actHUD(`<b>${this.name}</b> — ${this.score}/18 · ${left.toFixed(0)} s`);
    if (left <= 0 || this.score >= 18) { for (const g of this.gems) if (!g.got) this.L.group.remove(g.m); this.gems = []; this.end(this.score >= 18 ? 'All of them!' : null); }
  }

  // ============================================================= TOAST
  buildToast() {
    const L = this.L, F = this.F;
    this.toaster = new THREE.Group(); const b = new THREE.Mesh(boxGeo(3, 2, 1.8), plain({ color: 0xd8dce2, metal: 1, rough: 0.12 })); b.position.y = 1; this.toaster.add(b);
    for (const s of [-0.6, 0.6]) { const sl = new THREE.Mesh(boxGeo(0.35, 0.05, 1.4), plain({ color: 0x050505, emissive: 0xff3a00, ei: 0.8 })); sl.position.set(s, 2.02, 0); this.toaster.add(sl); }
    this.toaster.position.copy(this.F.w(4, 0, 0)); this.toaster.rotation.y = F.yaw; this.addObj(this.toaster);
    L.body({ x: this.toaster.position.x, y: this.toaster.position.y + 1, z: this.toaster.position.z, hx: 1.5, hy: 1, hz: 0.9, yaw: F.yaw, surface: 'metal' });
    this.toasts = [];
  }
  start_toast() { this.nextPop = 1; this.missed = 0; }
  tick_toast(dt) {
    const L = this.L, P = L.player;
    for (const t of this.toasts) {
      if (t.done) continue;
      t.vel.y -= 14 * dt; t.m.position.addScaledVector(t.vel, dt); t.m.rotation.x += dt * 5; t.m.rotation.z += dt * 3;
      if (t.m.position.distanceTo(P.pos.clone().add(V(0, 1, 0))) < 1.5) { t.done = true; L.group.remove(t.m); this.score++; L.sfx('cog'); L.fx.sparkle(t.m.position, 8, [1, 0.8, 0.4]); }
      else if (t.m.position.y < this.c.y + 0.1) { t.done = true; this.missed++; L.sfx('thunk', { at: t.m.position }); L.fx.debris(t.m.position, 8, [0.8, 0.55, 0.25], 0.5); setTimeout(() => L.group.remove(t.m), 600); }
    }
    this.toasts = this.toasts.filter(t => !t.done || t.m.parent);
    if (this.st !== 'run') return;
    const left = this.timer(dt, 30);
    this.nextPop -= dt;
    if (this.nextPop <= 0) {
      this.nextPop = lerp(1.6, 0.8, this.t / 30);
      const m = new THREE.Mesh(boxGeo(1.1, 0.2, 1.2), plain({ color: 0xd99a4a, rough: 0.9 })); m.castShadow = true; m.position.copy(this.toaster.position).add(V(0, 2.2, 0)); L.group.add(m);
      const a = Math.random() * Math.PI * 2, sp = 2 + Math.random() * 3.5;
      this.toasts.push({ m, vel: V(Math.cos(a) * sp, 9 + Math.random() * 3, Math.sin(a) * sp) }); L.sfx('pop', { at: m.position });
    }
    this.G.actHUD(`<b>Toast Catch</b> — caught ${this.score} · dropped ${this.missed} · ${left.toFixed(0)} s`);
    if (left <= 0) this.end();
  }

  // ============================================================= SIMON
  buildSimon() {
    const L = this.L, F = this.F;
    const cols = [0xc8201a, 0x2a8a3a, 0x1a5ac8, 0xe8b522], notes = [60, 64, 67, 72];
    this.pads = cols.map((c, i) => {
      const at = F.w(4 + (i % 2) * 5 - 2.5, (i < 2 ? -1 : 1) * 2.6, 0);
      const m = new THREE.Mesh(cylGeo(1.8, 0.3, 1, 36), new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.05, roughness: 0.3 })); m.position.copy(at).add(V(0, 0.15, 0)); m.receiveShadow = true; this.addObj(m);
      return { at, m, note: notes[i], glow: 0, on: false };
    });
  }
  start_simon() { this.seq = []; this.round(); }
  round() { this.seq.push(Math.floor(Math.random() * 4)); this.showI = 0; this.showT = 0.9; this.mode = 'show'; this.inputI = 0; this.G.actHUD(`<b>${this.name}</b> — watch… (round ${this.seq.length})`); }
  flash(i) { const p = this.pads[i]; p.glow = 1; this.L.sfx('note', { midi: p.note, at: p.at }); }
  tick_simon(dt) {
    if (!this.pads) return;
    for (const p of this.pads) { p.glow = damp(p.glow, 0, 4, dt); p.m.material.emissiveIntensity = 0.05 + p.glow * 2; }
    if (this.st !== 'run') return;
    const P = this.L.player;
    if (this.mode === 'show') {
      this.showT -= dt;
      if (this.showT <= 0) { if (this.showI < this.seq.length) { this.flash(this.seq[this.showI++]); this.showT = Math.max(0.35, 0.75 - this.seq.length * 0.03); } else { this.mode = 'input'; this.G.actHUD(`<b>${this.name}</b> — your turn! (${this.seq.length} to remember)`); } }
      return;
    }
    // stepping onto a pad (once per visit)
    for (const [i, p] of this.pads.entries()) {
      const onIt = Math.hypot(P.pos.x - p.at.x, P.pos.z - p.at.z) < 1.8 && Math.abs(P.pos.y - p.at.y) < 0.8 && P.st.grounded;
      if (onIt && !p.on) {
        p.on = true; this.flash(i);
        if (i === this.seq[this.inputI]) { this.inputI++; if (this.inputI === this.seq.length) { this.score = this.seq.length; this.mode = 'pause'; this.showT = 1.2; this.L.sfx('checkpoint'); } }
        else { this.L.sfx('magnetFail'); this.score = this.seq.length - 1; this.end(`You remembered ${this.score}`); return; }
      }
      if (!onIt) p.on = false;
    }
    if (this.mode === 'pause') { this.showT -= dt; if (this.showT <= 0) this.round(); }
  }

  // ============================================================= RINGS
  buildRings() {
    const L = this.L, F = this.F;
    this.rings = [];
    // warm vents and grapple rings out over the drop, golden hoops to fly through
    const path = [[14, 0, 3], [22, -4, 5], [30, 2, 7], [38, -2, 4], [46, 3, 6], [54, 0, 3]];
    for (const [f, s, u] of path) {
      const at = F.w(f, s, u);
      const hoop = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.14, 10, 48), new THREE.MeshStandardMaterial({ color: 0xffd060, emissive: 0xffa020, emissiveIntensity: 1, metalness: 1, roughness: 0.3 }));
      hoop.position.copy(at); hoop.rotation.y = F.yaw; this.addObj(hoop); this.rings.push({ at, hoop, got: false });
    }
    for (const f of [18, 34, 50]) { const v = PR.ventModel(1.3); const p = F.w(f, 0, -8); L.plat(F, f - 1.5, f + 1.5, 0, -8, 3, { h: 4 }); v.position.copy(p); this.addObj(v); L.add(new E.Updraft(L, p.x, p.z, 2.6, p.y, p.y + 18, 70, { glide: true, fan: v.userData.fan })); }
    for (const f of [26, 42]) { const h = PR.hookModel('ring'); const at = F.w(f, 0, 10); h.position.copy(at); this.addObj(h); L.add(new E.Anchor(L, at, 'ring', h)); }
    L.plat(F, 58, 64, 0, 0, 6);   // somewhere to land
    L.plat(F, 6, 10, 0, 0, 4, { h: 0.6 });
  }
  start_rings() { for (const r of this.rings) { r.got = false; r.hoop.material.emissiveIntensity = 1; } }
  tick_rings(dt) {
    if (!this.rings) return;
    for (const r of this.rings) r.hoop.rotation.z += dt * (r.got ? 0 : 0.8);
    if (this.st !== 'run') return;
    const P = this.L.player, left = this.timer(dt, 40);
    for (const r of this.rings) if (!r.got && P.pos.clone().add(V(0, 0.9, 0)).distanceTo(r.at) < 2.0) { r.got = true; r.hoop.material = new THREE.MeshStandardMaterial({ color: 0x8a8a8a, metalness: 1, roughness: 0.5 }); this.score++; this.L.sfx('cog'); }
    this.G.actHUD(`<b>Glide Rings</b> — ${this.score}/6 · ${left.toFixed(0)} s`);
    if (left <= 0 || this.score >= 6) this.end(this.score >= 6 ? 'All six!' : null);
  }
}

// --------------------------------------------------------------- little models / textures
function fishModel(f) {
  const g = new THREE.Group(); const L = f.size / 25;     // world metres (a big fish is huge to you)
  const pts = []; for (let i = 0; i <= 14; i++) { const t = i / 14; pts.push(new THREE.Vector2(Math.sin(t * Math.PI) * 0.22 * (1 - t * 0.3), (t - 0.5) * 1)); }
  const body = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), plain({ color: f.col, rough: 0.25, physical: true, clearcoat: 1, metal: 0.3 }));
  body.rotation.z = Math.PI / 2; body.scale.set(1, 1, 0.55); g.add(body);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.3, 4), body.material); tail.rotation.z = -Math.PI / 2; tail.position.x = -0.6; tail.scale.z = 0.2; g.add(tail);
  const eye = new THREE.Mesh(new THREE.SphereGeometry(0.04, 8, 6), plain({ color: 0x111111, rough: 0.1 })); eye.position.set(0.38, 0.05, 0.1); g.add(eye);
  g.scale.setScalar(L * 1.4); g.traverse(o => { if (o.isMesh) o.castShadow = true; });
  return g;
}
function pinModel() {
  const pts = [[0, 0], [0.32, 0], [0.42, 0.4], [0.38, 0.9], [0.2, 1.3], [0.17, 1.55], [0.26, 1.9], [0.2, 2.2], [0, 2.3]].map(([x, y]) => new THREE.Vector2(x, y));
  const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), plain({ color: 0xf8f6f0, rough: 0.2, physical: true, clearcoat: 1 }));
  const s = new THREE.Mesh(cylGeo(0.185, 0.1, 1, 20), plain({ color: 0xc8201a, rough: 0.3 })); s.position.y = 1.45; m.add(s);
  m.castShadow = true; return m;
}
const tcache = {};
function targetTex() {
  if (tcache.t) return tcache.t;
  const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
  ['#c8201a', '#f4f0e0', '#c8201a', '#f4f0e0', '#c8201a'].forEach((col, i) => { g.fillStyle = col; g.beginPath(); g.arc(128, 128, 128 - i * 25, 0, 7); g.fill(); });
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return (tcache.t = t);
}
function signTex(text) {
  const c = document.createElement('canvas'); c.width = 512; c.height = 256; const g = c.getContext('2d');
  g.fillStyle = '#e8d8b0'; g.fillRect(0, 0, 512, 256); g.strokeStyle = '#5a3a20'; g.lineWidth = 12; g.strokeRect(10, 10, 492, 236);
  g.fillStyle = '#3a2410'; g.font = 'bold 54px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, 256, 110);
  g.font = 'italic 28px Georgia'; g.fillText('press E to play', 256, 180);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
}
