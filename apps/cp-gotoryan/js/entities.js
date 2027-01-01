// Things in a chapter: platforms that move, crumble, bounce; hazards; enemies; checkpoints; collectibles;
// and everything your tools act on (nail boards, hooks, sap scales, seedlings, magnets, broken bridges…).
import * as THREE from 'three';
import { Body } from './physics.js';
import { boxGeo, cylGeo, plain, surface } from './assets.js';
import { clamp, lerp, smooth, damp, wrapPi } from './util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Ent {
  constructor(L) { this.L = L; this.alive = true; }
  update(dt) { }
  remove() { this.alive = false; if (this.obj) this.obj.parent && this.obj.parent.remove(this.obj); if (this.body) this.L.phys.remove(this.body); }
}

// ---------------------------------------------------------------- moving platforms
// path(t) → {x,y,z,yaw}. The mesh follows the body.
export class Mover extends Ent {
  constructor(L, body, obj, path, o = {}) {
    super(L); this.body = body; this.obj = obj; this.path = path; this.t0 = o.phase || 0; this.speed = o.speed || 1; this.t = this.t0;
    L.phys.makeDynamic(body); this.paused = 0;
    this.apply();
  }
  apply() {
    const p = this.path(this.t);
    this.body.x = p.x; this.body.y = p.y; this.body.z = p.z; if (p.yaw !== undefined) this.body.setYaw(p.yaw);
    this.obj.position.set(p.x, p.y, p.z); if (p.yaw !== undefined) this.obj.rotation.y = p.yaw;
    if (p.rx !== undefined) this.obj.rotation.x = p.rx; if (p.rz !== undefined) this.obj.rotation.z = p.rz;
  }
  update(dt) {
    if (this.jammed > 0) { this.jammed -= dt; if (this.jammed <= 0 && this.onUnjam) this.onUnjam(); return; }
    this.t += dt * this.speed; this.apply();
  }
}

// platforms that give way a moment after you land on them
export class Crumble extends Ent {
  constructor(L, body, obj) { super(L); this.body = body; this.obj = obj; body.owner = this; this.home = obj.position.clone(); this.st = 'idle'; this.t = 0; L.phys.makeDynamic(body); }
  onStand() { if (this.st === 'idle') { this.st = 'shake'; this.t = 0; this.L.sfx('creak', { at: this.home }); } }
  update(dt) {
    this.t += dt;
    if (this.st === 'shake') {
      this.obj.position.set(this.home.x + Math.sin(this.t * 70) * 0.04, this.home.y, this.home.z + Math.cos(this.t * 63) * 0.04);
      if (this.t > 0.65) { this.st = 'fall'; this.t = 0; this.body.active = false; this.vy = 0; this.L.sfx('crumble', { at: this.home }); this.L.fx.debris(this.home, 10, this.L.kit.debrisColor); }
    } else if (this.st === 'fall') {
      this.vy -= 30 * dt; this.obj.position.y += this.vy * dt; this.obj.rotation.x += dt * 0.6;
      if (this.t > 3.2) { this.st = 'back'; this.t = 0; this.obj.rotation.set(0, this.obj.rotation.y, 0); this.obj.position.copy(this.home); this.obj.scale.setScalar(0.01); }
    } else if (this.st === 'back') {
      const k = smooth(0, 0.5, this.t); this.obj.scale.setScalar(Math.max(0.01, k));
      if (k >= 1) { this.st = 'idle'; this.body.active = true; }
    }
  }
}

// a spring pad: tagged bounce, squashes when used
export class Spring extends Ent {
  constructor(L, body, obj, top) { super(L); this.body = body; this.obj = obj; this.top = top; body.owner = this; this.k = 0; }
  onBounce() { this.k = 1; this.L.sfx('spring', { at: this.obj.position }); }
  update(dt) { this.k = damp(this.k, 0, 9, dt); if (this.top) this.top.position.y = this.top.userData.y0 - this.k * 0.35 + Math.sin(this.k * 12) * 0.05 * this.k; }
}

// an air column that lifts you (fans, vents, warm chimneys)
export class Updraft extends Ent {
  constructor(L, x, z, r, y0, y1, power, o = {}) { super(L); Object.assign(this, { x, z, r, y0, y1, power, small: !!o.small, glide: !!o.glide, fan: o.fan }); L.updrafts.push(this); }
  lift(p, pl) {
    if (Math.hypot(p.x - this.x, p.z - this.z) > this.r || p.y < this.y0 - 0.5 || p.y > this.y1) return 0;
    if (this.small && pl.size > 0.6) return 0;
    if (this.glide && !pl.glide) return 0;
    const k = 1 - smooth(this.y1 - 6, this.y1, p.y);
    return this.power * k;
  }
  update(dt) { if (this.fan) this.fan.rotation.y += dt * 14; }
}

// ---------------------------------------------------------------- triggers / goals
export class Checkpoint extends Ent {
  constructor(L, pos, yaw, idx, obj) { super(L); this.pos = pos.clone(); this.yaw = yaw; this.idx = idx; this.obj = obj; this.on = false; this.glow = obj && obj.userData.glow; }
  update(dt) {
    const p = this.L.player.pos;
    if (!this.on && !this.L.player.dead && Math.abs(p.x - this.pos.x) < 2.6 && Math.abs(p.z - this.pos.z) < 2.6 && Math.abs(p.y - this.pos.y) < 3) { this.on = true; this.L.reachCheckpoint(this); }
    if (this.glow) { this.glow.material.emissiveIntensity = damp(this.glow.material.emissiveIntensity, this.on ? 3.2 : 0.5, 3, dt); }
    if (this.obj && this.obj.userData.light) this.obj.userData.light.intensity = damp(this.obj.userData.light.intensity, this.on ? 18 : 3, 3, dt);
  }
}
export class Exit extends Ent {
  constructor(L, pos, obj) { super(L); this.pos = pos.clone(); this.obj = obj; this.done = false; this.t = 0; }
  update(dt) {
    this.t += dt;
    if (this.obj) { this.obj.userData.ring.rotation.z += dt * 0.8; this.obj.userData.beam.material.opacity = 0.08 + Math.sin(this.t * 2) * 0.025; }
    const p = this.L.player.pos;
    if (!this.done && !this.L.player.dead && Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 2.4 && Math.abs(p.y - this.pos.y) < 3) { this.done = true; this.L.finish(); }
  }
}
// a trigger volume that runs fn once (story lines, set pieces)
export class Trigger extends Ent {
  constructor(L, pos, r, fn, h = 6) { super(L); this.pos = pos.clone(); this.r = r; this.fn = fn; this.h = h; }
  update() { const p = this.L.player.pos; if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < this.r && Math.abs(p.y - this.pos.y) < this.h) { this.alive = false; this.fn(); } }
}

export class Cog extends Ent {
  constructor(L, pos, idx) { super(L); this.pos = pos.clone(); this.idx = idx; this.got = false; this.phase = Math.random() * 6; L.cogInst.setMatrixAt(idx, new THREE.Matrix4().setPosition(pos)); }
  update(dt) {
    if (this.got) return;
    this.phase += dt;
    const m = new THREE.Matrix4().compose(V(this.pos.x, this.pos.y + Math.sin(this.phase * 2) * 0.12, this.pos.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, this.phase * 1.6)), V(1, 1, 1));
    this.L.cogInst.setMatrixAt(this.idx, m); this.L.cogInst.instanceMatrix.needsUpdate = true;
    const p = this.L.player.pos;
    const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z), dy = this.pos.y - (p.y + 0.9 * this.L.player.size);
    if (d < 1.0 + this.L.player.r && Math.abs(dy) < 1.2) {
      this.got = true; this.L.gotCog(this);
      this.L.cogInst.setMatrixAt(this.idx, new THREE.Matrix4().makeScale(0, 0, 0)); this.L.cogInst.instanceMatrix.needsUpdate = true;
    }
  }
}
export class Photo extends Ent {
  constructor(L, pos, obj) { super(L); this.pos = pos.clone(); this.obj = obj; this.t = 0; }
  update(dt) {
    this.t += dt; this.obj.rotation.y += dt * 1.2; this.obj.position.y = this.pos.y + Math.sin(this.t * 1.7) * 0.18;
    const p = this.L.player.pos;
    if (Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < 1.4 && Math.abs(p.y + 0.9 - this.pos.y) < 1.8) { this.remove(); this.L.gotPhoto(this); }
  }
}

// ---------------------------------------------------------------- hazards
// box that hurts on touch and moves on a path (sweepers, pendulums, crushers)
export class HazardMover extends Mover {
  constructor(L, body, obj, path, o = {}) { super(L, body, obj, path, o); body.tags.hazard = true; body.tags.noGrab = true; body.owner = this; this.kill = !!o.kill; }
  onTouch(pl) { if (this.kill) pl.kill('crush'); }
}
// slams down on a timer; anything under it is flattened
export class Crusher extends Ent {
  constructor(L, body, obj, yUp, yDown, period, phase) {
    super(L); Object.assign(this, { body, obj, yUp, yDown, period, t: phase * period }); L.phys.makeDynamic(body); body.tags.noGrab = true; body.owner = this; this.prevK = 0;
  }
  update(dt) {
    this.t += dt;
    const ph = (this.t % this.period) / this.period;
    // rest up, warn (shake), slam, hold, lift
    let k; if (ph < 0.45) k = 0; else if (ph < 0.55) k = 0; else if (ph < 0.6) k = smooth(0.55, 0.6, ph); else if (ph < 0.75) k = 1; else k = 1 - smooth(0.75, 1, ph);
    const shake = ph > 0.45 && ph < 0.55 ? Math.sin(this.t * 80) * 0.05 : 0;
    const y = lerp(this.yUp, this.yDown, k);
    this.body.y = y; this.obj.position.set(this.body.x + shake, y, this.body.z);
    if (k >= 1 && this.prevK < 1) { this.L.sfx('slam', { at: this.obj.position }); this.L.shake(0.25, this.obj.position); this.L.fx.dust(V(this.body.x, this.yDown - this.body.hy, this.body.z), 14, this.L.kit.dustColor, 2.2); }
    // flattened if under it as it comes down
    const p = this.L.player.pos;
    if (k > 0.2 && k < 1 && this.L.player.st.grounded) {
      const [lx, lz] = this.body.toLocal(p.x, p.z);
      if (Math.abs(lx) < this.body.hx && Math.abs(lz) < this.body.hz && p.y < this.body.y - this.body.hy + 0.5 && p.y > this.yDown - this.body.hy - 2) this.L.player.kill('crush');
    }
    this.prevK = k;
  }
}
// static spikes: kill on contact
export function spikes(L, x, y, z, w, d, yaw = 0) {
  const g = new THREE.Group();
  const mat = plain({ color: 0x9a9a9e, metal: 1, rough: 0.35 });
  const cone = new THREE.ConeGeometry(0.16, 0.9, 8);
  const nx = Math.max(1, Math.round(w / 0.55)), nz = Math.max(1, Math.round(d / 0.55));
  const inst = new THREE.InstancedMesh(cone, mat, nx * nz);
  let i = 0; const m = new THREE.Matrix4();
  for (let a = 0; a < nx; a++) for (let b = 0; b < nz; b++) { m.makeRotationY(Math.random()); m.setPosition(-w / 2 + (a + 0.5) * w / nx, 0.45, -d / 2 + (b + 0.5) * d / nz); inst.setMatrixAt(i++, m); }
  inst.castShadow = true; g.add(inst); g.position.set(x, y, z); g.rotation.y = yaw; L.group.add(g);
  const body = L.phys.add(new Body({ x, y: y + 0.35, z, hx: w / 2, hy: 0.35, hz: d / 2, yaw, surface: 'metal', tags: { kill: true, noGrab: true } }));
  return { obj: g, body };
}

// ---------------------------------------------------------------- doors, buttons, plates
export class Door extends Ent {
  constructor(L, body, obj, o = {}) { super(L); this.body = body; this.obj = obj; this.open = 0; this.want = 0; this.y0 = obj.position.y; this.lift = o.lift ?? (body.hy * 2 + 0.2); L.phys.makeDynamic(body); body.tags.noGrab = true; this.timer = 0; }
  setOpen(v, hold = 0) { if (v && !this.want) this.L.sfx('door', { at: this.obj.position }); this.want = v ? 1 : 0; this.timer = hold; }
  update(dt) {
    if (this.timer > 0) { this.timer -= dt; if (this.timer <= 0) this.setOpen(false); }
    this.open = damp(this.open, this.want, 4, dt);
    const y = this.y0 + this.open * this.lift;
    this.obj.position.y = y; this.body.y = y; this.body.active = this.open < 0.85;
  }
}
// a big round button: ground-pound or hammer it
export class Button extends Ent {
  constructor(L, pos, obj, onPress, o = {}) { super(L); this.pos = pos.clone(); this.obj = obj; this.onPress = onPress; this.pressed = false; this.heavy = !!o.heavy; this.cap = obj.userData.cap; this.timed = o.timed || 0; this.t = 0; this.need = o.need || 'pound'; }
  hit(kind, pl) {
    if (this.pressed) return false;
    if (this.heavy && (!pl || pl.size < 1.5)) { this.L.hint('Too heavy — you need to be <b>bigger</b>.'); this.L.sfx('thunk', { at: this.pos }); return false; }
    this.pressed = true; this.t = 0; this.L.sfx('button', { at: this.pos }); this.onPress(true); return true;
  }
  update(dt) {
    this.t += dt;
    if (this.cap) this.cap.position.y = damp(this.cap.position.y, this.pressed ? -0.18 : 0, 12, dt);
    if (this.timed && this.pressed && this.t > this.timed) { this.pressed = false; this.onPress(false); this.L.sfx('tick', { at: this.pos }); }
    if (this.timed && this.pressed && this.t > this.timed - 3 && Math.floor(this.t * 4) !== Math.floor((this.t - dt) * 4)) this.L.sfx('tick', { at: this.pos });
  }
}
// pressure plate: held down by you, your Echo, or a crate
export class Plate extends Ent {
  constructor(L, pos, r, obj, onChange, o = {}) { super(L); this.pos = pos.clone(); this.r = r; this.obj = obj; this.onChange = onChange; this.down = false; this.heavy = !!o.heavy; this.cap = obj.userData.cap; }
  update(dt) {
    const L = this.L, p = L.player.pos;
    const on = (q, h = 1.2) => Math.hypot(q.x - this.pos.x, q.z - this.pos.z) < this.r && Math.abs(q.y - this.pos.y) < h;
    let d = on(p) && L.player.st.grounded && (!this.heavy || L.player.size > 1.5);
    if (!this.heavy) { if (L.echo && on(L.echo.pos)) d = true; for (const c of L.crates) if (on(c.pos, 2.5)) d = true; }
    if (d !== this.down) { this.down = d; L.sfx(d ? 'plateDown' : 'plateUp', { at: this.pos }); this.onChange(d); }
    if (this.cap) this.cap.position.y = damp(this.cap.position.y, this.down ? -0.12 : 0, 12, dt);
  }
}

// ---------------------------------------------------------------- enemies
// walks back and forth on a platform. Stomp it, pound it, or hit it with a tool.
export class Crawler extends Ent {
  constructor(L, a, b, obj, o = {}) {
    super(L); this.a = a.clone(); this.b = b.clone(); this.obj = obj; this.t = Math.random(); this.speed = o.speed || 2.2; this.hp = o.hp || 1; this.r = o.r || 0.8; this.dir = 1; this.stun = 0; this.dead = false; this.anim = 0; this.kind = o.kind || 'beetle';
    this.pos = a.clone(); L.enemies.push(this);
  }
  hit(kind, from) {
    if (this.dead) return;
    if (kind === 'sap') { this.stun = Math.max(this.stun, 3); this.L.sfx('squelch', { at: this.pos }); return; }
    if (kind === 'snowball' || kind === 'nail') { this.stun = Math.max(this.stun, 1.2); }
    this.hp--; this.L.sfx('enemyHit', { at: this.pos, kind: this.kind });
    if (this.hp <= 0) this.die();
  }
  die() { this.dead = true; this.dieT = 0; this.L.sfx('enemyDie', { at: this.pos, kind: this.kind }); this.L.fx.debris(this.pos.clone().add(V(0, 0.4, 0)), 10, this.L.kit.enemyColor || [0.2, 0.15, 0.1]); this.L.onEnemyDead(this); }
  update(dt) {
    if (this.dead) { this.dieT += dt; this.obj.scale.y = Math.max(0.05, 1 - this.dieT * 4); this.obj.position.y -= dt * 0.3; if (this.dieT > 0.6) this.remove(); return; }
    const L = this.L, pl = L.player;
    if (this.stun > 0) this.stun -= dt;
    else {
      const len = this.a.distanceTo(this.b) || 1;
      this.t += this.dir * dt * this.speed / len;
      if (this.t > 1) { this.t = 1; this.dir = -1; } if (this.t < 0) { this.t = 0; this.dir = 1; }
      this.anim += dt * this.speed * 3;
    }
    this.pos.lerpVectors(this.a, this.b, this.t);
    const yaw = Math.atan2((this.b.x - this.a.x) * this.dir, (this.b.z - this.a.z) * this.dir);
    this.obj.position.copy(this.pos); this.obj.position.y += Math.abs(Math.sin(this.anim)) * 0.05;
    this.obj.rotation.y = yaw + (this.stun > 0 ? Math.sin(L.t * 20) * 0.2 : 0);
    if (this.obj.userData.legs) for (const [i, l] of this.obj.userData.legs.entries()) l.rotation.x = Math.sin(this.anim * 2 + i * 1.7) * 0.5;
    // player contact
    if (pl.dead) return;
    const dx = pl.pos.x - this.pos.x, dz = pl.pos.z - this.pos.z, d = Math.hypot(dx, dz);
    const dy = pl.pos.y - this.pos.y;
    if (d < this.r + pl.r && dy > -0.8 && dy < this.r * 1.6 + 0.4) {
      if (pl.vel.y < -1 && dy > this.r * 0.6) { pl.vel.y = 13; pl.jumps = 1; pl.airDash = true; pl.pound = 0; this.hit('stomp'); L.sfx('stomp', { at: this.pos }); }
      else if (this.stun <= 0) pl.hurt(this.pos);
    }
  }
}
// hovers around its home and dives at you
export class Flyer extends Ent {
  constructor(L, home, obj, o = {}) { super(L); this.home = home.clone(); this.pos = home.clone(); this.obj = obj; this.t = Math.random() * 10; this.st = 'hover'; this.hp = o.hp || 1; this.r = 0.8; this.dead = false; this.cd = 2 + Math.random() * 2; this.kind = o.kind || 'wasp'; this.stun = 0; this.vel = V(); L.enemies.push(this); this.buzz = 0; }
  hit(kind) { if (this.dead) return; if (kind === 'sap') { this.stun = 4; this.L.sfx('squelch', { at: this.pos }); return; } this.hp--; this.L.sfx('enemyHit', { at: this.pos, kind: this.kind }); if (this.hp <= 0) this.die(); else this.stun = 1; }
  die() { this.dead = true; this.dieT = 0; this.L.sfx('enemyDie', { at: this.pos, kind: this.kind }); this.L.onEnemyDead(this); }
  update(dt) {
    const L = this.L, pl = L.player;
    this.t += dt;
    if (this.dead) { this.dieT += dt; this.vel.y -= 20 * dt; this.pos.addScaledVector(this.vel, dt); this.obj.position.copy(this.pos); this.obj.rotation.z += dt * 8; if (this.dieT > 1.5) this.remove(); return; }
    if (this.obj.userData.wings) for (const w of this.obj.userData.wings) w.rotation.z = (w.userData.side || 1) * Math.sin(this.t * 90) * 0.6;
    if (this.stun > 0) { this.stun -= dt; this.pos.y -= dt * 1.5 * (this.stun > 1.5 ? 1 : 0); this.obj.position.copy(this.pos); return; }
    const tp = pl.pos.clone(); tp.y += 1;
    const dist = this.pos.distanceTo(tp);
    if (this.st === 'hover') {
      const target = this.home.clone().add(V(Math.sin(this.t * 0.9) * 2.5, Math.sin(this.t * 1.7) * 0.6, Math.cos(this.t * 0.7) * 2.5));
      this.pos.lerp(target, 1 - Math.exp(-2 * dt));
      this.cd -= dt;
      if (dist < 14 && this.cd <= 0 && !pl.dead) { this.st = 'aim'; this.aimT = 0; L.sfx('buzzUp', { at: this.pos, kind: this.kind }); }
    } else if (this.st === 'aim') {
      this.aimT += dt; this.pos.y += Math.sin(this.t * 30) * 0.01;
      if (this.aimT > 0.6) { this.st = 'dive'; this.vel.copy(tp).sub(this.pos).normalize().multiplyScalar(14); this.diveT = 0; }
    } else if (this.st === 'dive') {
      this.diveT += dt; this.pos.addScaledVector(this.vel, dt);
      if (this.diveT > 1.1) { this.st = 'hover'; this.cd = 2.5 + Math.random() * 2; }
    }
    this.obj.position.copy(this.pos);
    const face = this.st === 'dive' ? this.vel : tp.clone().sub(this.pos);
    this.obj.rotation.y = Math.atan2(face.x, face.z);
    if (!pl.dead && this.pos.distanceTo(tp) < 1.2 * pl.size + 0.4) {
      if (pl.vel.y < -1 && pl.pos.y + 0.3 > this.pos.y) { pl.vel.y = 12; pl.jumps = 1; pl.airDash = true; this.hit('stomp'); L.sfx('stomp', { at: this.pos }); }
      else if (pl.hurt(this.pos)) { this.st = 'hover'; this.cd = 3; }
    }
  }
}
// sits still and lobs things at you
export class Turret extends Ent {
  constructor(L, pos, obj, o = {}) { super(L); this.pos = pos.clone(); this.obj = obj; this.cd = 1 + Math.random() * 2; this.hp = o.hp || 2; this.r = o.r || 1; this.dead = false; this.range = o.range || 26; this.kind = o.kind || 'cannon'; this.shots = []; this.rate = o.rate || 2.4; this.ammoColor = o.color || 0x8a6a40; L.enemies.push(this); }
  hit(kind) { if (this.dead) return; if (kind === 'sap') { this.cd = 4; this.L.sfx('squelch', { at: this.pos }); return; } this.hp--; this.L.sfx('enemyHit', { at: this.pos, kind: this.kind }); this.cd = Math.max(this.cd, 1.2); if (this.hp <= 0) { this.dead = true; this.L.sfx('enemyDie', { at: this.pos, kind: this.kind }); this.L.fx.debris(this.pos.clone().add(V(0, 0.8, 0)), 16, [0.3, 0.25, 0.2]); this.L.onEnemyDead(this); this.obj.visible = false; } }
  update(dt) {
    const L = this.L, pl = L.player;
    for (const s of this.shots) {
      if (s.dead) continue;
      s.vel.y -= 18 * dt; s.mesh.position.addScaledVector(s.vel, dt); s.t += dt;
      const q = pl.pos.clone(); q.y += 0.9 * pl.size;
      if (s.mesh.position.distanceTo(q) < 0.7 + pl.r) { pl.hurt(s.mesh.position); s.dead = true; }
      if (s.t > 4 || L.phys.groundBelow(s.mesh.position.x, s.mesh.position.z, 0.1, s.mesh.position.y + 0.05, s.mesh.position.y - 0.3)) { s.dead = true; L.fx.dust(s.mesh.position.clone(), 6, [0.5, 0.45, 0.4], 0.8); }
      if (s.dead) L.group.remove(s.mesh);
    }
    this.shots = this.shots.filter(s => !s.dead);
    if (this.dead) return;
    const tp = pl.pos.clone(); tp.y += 0.9;
    const d = this.pos.distanceTo(tp);
    const head = this.obj.userData.head || this.obj;
    if (d < this.range) head.rotation.y = damp(head.rotation.y, Math.atan2(tp.x - this.pos.x, tp.z - this.pos.z) - this.obj.rotation.y, 4, dt);
    this.cd -= dt;
    if (this.cd <= 0 && d < this.range && !pl.dead) {
      this.cd = this.rate;
      // lob to where you will be
      const from = this.pos.clone().add(V(0, 1.4, 0));
      const lead = tp.clone().addScaledVector(pl.vel, 0.5);
      const T = clamp(d / 14, 0.5, 1.4);
      const vel = lead.sub(from).multiplyScalar(1 / T); vel.y += 0.5 * 18 * T;
      const mesh = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), plain({ color: this.ammoColor, rough: 0.7 }));
      mesh.position.copy(from); mesh.castShadow = true; L.group.add(mesh);
      this.shots.push({ mesh, vel, t: 0 });
      L.sfx('pop', { at: from });
    }
  }
}

// ---------------------------------------------------------------- tool targets
// anchor points for swinging / zipping (kind: hook, peg, flower, ring, magnet)
export class Anchor extends Ent {
  constructor(L, pos, kind, obj) { super(L); this.pos = pos.clone(); this.kind = kind; this.obj = obj; L.anchors.push(this); this.hl = 0; }
  update(dt) { if (this.obj && this.obj.userData.glow) this.obj.userData.glow.material.emissiveIntensity = 0.4 + this.hl * 2.5; this.hl = damp(this.hl, 0, 8, dt); }
  remove() { super.remove(); const i = this.L.anchors.indexOf(this); if (i >= 0) this.L.anchors.splice(i, 1); }
}
// smashable: cracked crates/boards. hammer, pound, explosions, big stomps break them
export class Breakable extends Ent {
  constructor(L, body, obj, o = {}) { super(L); this.body = body; this.obj = obj; body.owner = this; this.by = o.by || ['smash', 'pound', 'blast']; this.onBreak = o.onBreak; L.breakables.push(this); this.color = o.color || [0.45, 0.33, 0.2]; }
  hit(kind) {
    if (!this.alive || !this.by.includes(kind)) return false;
    this.L.sfx('break', { at: this.obj.position, kind: this.body.surface }); this.L.fx.debris(this.obj.position.clone(), 26, this.color, 1.5); this.L.shake(0.2, this.obj.position);
    this.remove(); const i = this.L.breakables.indexOf(this); if (i >= 0) this.L.breakables.splice(i, 1);
    if (this.onBreak) this.onBreak(); return true;
  }
}
// a seesaw-style lift: sap on one end weighs it down, raising the other
export class Scale extends Ent {
  constructor(L, a, b, objA, objB, base, travel) { super(L); Object.assign(this, { a, b, objA, objB, base, travel }); this.k = 0; this.blobs = 0; L.phys.makeDynamic(a); L.phys.makeDynamic(b); a.owner = this; this.isScale = true; }
  addWeight() { this.blobs = Math.min(3, this.blobs + 1); this.L.sfx('creak', { at: this.objA.position }); }
  update(dt) {
    const want = this.blobs / 3;
    this.k = damp(this.k, want, 2.5, dt);
    // the bucket starts high and sinks as it fills; the lift starts low and rises
    const ya = this.base + this.travel * (1 - 2 * this.k) + (this.aOff || 0), yb = this.base - this.travel * (1 - 2 * this.k);
    this.a.y = ya - this.a.hy; this.objA.position.y = this.a.y; this.b.y = yb - this.b.hy; this.objB.position.y = this.b.y;
  }
}
// seedlings grow into leaf platforms (or bounce flowers) when watered
export class Seedling extends Ent {
  constructor(L, pos, kind, build) { super(L); this.pos = pos.clone(); this.kind = kind; this.build = build; this.water = 0; this.grown = false; L.seedlings.push(this); this.sprout = build.sprout; this.k = 0; }
  wet(dt) { if (this.grown) return; this.water += dt; this.sprout.scale.setScalar(1 + this.water * 0.6); if (this.water > 0.7) this.grow(); }
  grow() { this.grown = true; this.L.sfx('grow', { at: this.pos }); this.build.grow(); this.L.fx.sparkle(this.pos.clone().add(V(0, 1, 0)), 18, [0.5, 1, 0.4]); }
  update(dt) { if (this.grown && this.k < 1) { this.k = Math.min(1, this.k + dt * 1.6); this.build.anim(smooth(0, 1, this.k)); } }
}
// a metal crate the magnet can drag along a track (local axis), onto plates
export class Crate extends Ent {
  constructor(L, body, obj, a, b) { super(L); this.body = body; this.obj = obj; this.a = a.clone(); this.b = b.clone(); this.t = 0; this.v = 0; L.phys.makeDynamic(body); L.crates.push(this); this.pos = a.clone(); body.owner = this; this.isCrate = true; this.apply(); }
  push(towards, power) {   // towards: world point; power >0 pulls toward, <0 pushes away
    const ax = this.b.clone().sub(this.a); const len = ax.length(); ax.normalize();
    const d = towards.clone().sub(this.pos); const s = Math.sign(d.dot(ax)) * Math.sign(power);
    this.v = s * 6 / len; this.slide = true; this.L.sfx('scrape', { at: this.pos });
  }
  apply() { this.pos.lerpVectors(this.a, this.b, this.t); this.body.x = this.pos.x; this.body.z = this.pos.z; this.body.y = this.pos.y + this.body.hy; this.obj.position.set(this.pos.x, this.pos.y + this.body.hy, this.pos.z); }
  // a pull or push slides it all the way to the end of its track
  update(dt) { if (Math.abs(this.v) > 1e-3) { this.t = clamp(this.t + this.v * dt, 0, 1); if (this.t <= 0 || this.t >= 1) { this.L.sfx('thunk', { at: this.pos }); this.L.shake(0.1, this.pos); this.v = 0; } this.apply(); } }
}
// a bridge in pieces. Rewind mends it for a while.
export class Broken extends Ent {
  constructor(L, pieces) {
    // pieces: [{ body, obj, home:{pos, rot}, away:{pos, rot} }]
    super(L); this.pieces = pieces; this.k = 0; this.want = 0; this.timer = 0; this.isBroken = true;
    for (const p of pieces) { L.phys.makeDynamic(p.body); p.body.active = false; p.body.owner = this; }
    L.brokens.push(this); this.apply(); this.t = Math.random() * 5;
  }
  rewind() { this.want = 1; this.timer = 7.5; this.L.sfx('rewind', { at: this.pieces[0].home.pos }); }
  apply() {
    for (const p of this.pieces) {
      const k = smooth(0, 1, this.k);
      p.obj.position.lerpVectors(p.away.pos, p.home.pos, k);
      p.obj.position.y += Math.sin(this.t * 1.3 + p.away.pos.x) * 0.15 * (1 - k);
      p.obj.rotation.set(lerp(p.away.rot.x, 0, k), lerp(p.away.rot.y, p.home.rot.y, k), lerp(p.away.rot.z, 0, k));
      p.body.active = this.k > 0.97;
    }
  }
  update(dt) {
    this.t += dt;
    if (this.timer > 0) { this.timer -= dt; if (this.timer <= 0) { this.want = 0; this.L.sfx('crumble', { at: this.pieces[0].home.pos }); } }
    const flick = this.timer > 0 && this.timer < 1.5 && Math.floor(this.timer * 8) % 2 === 0;
    this.k = this.want ? Math.min(1, this.k + dt * 1.6) : Math.max(0, this.k - dt * 1.2);
    this.apply();
    for (const p of this.pieces) if (p.obj.material && p.obj.userData.glow !== undefined) p.obj.material.emissiveIntensity = flick ? 0.6 : this.want ? 0.15 : 0.35;
  }
}
// water you can freeze into ice floes (Frost)
export class Pool extends Ent {
  constructor(L, x0, x1, z0, z1, y, obj, o = {}) { super(L); Object.assign(this, { x0, x1, z0, z1, y, obj }); this.kill = o.kill ?? true; this.floes = []; this.freezable = o.freezable ?? false; L.pools.push(this); }
  contains(x, z) { return x > this.x0 && x < this.x1 && z > this.z0 && z < this.z1; }
  freeze(at) {
    if (!this.freezable) return false;
    if (this.floes.length >= 6) { const f = this.floes.shift(); this.L.group.remove(f.obj); this.L.phys.remove(f.body); }
    const r = 1.9;
    const obj = new THREE.Mesh(cylGeo(r, 0.6, 3, 10), plain({ color: 0xcfe8ff, rough: 0.15, physical: true, clearcoat: 1, transmission: 0.2, thickness: 0.5, sound: 'ice' }));
    obj.position.set(at.x, this.y - 0.1, at.z); obj.castShadow = true; obj.receiveShadow = true; obj.rotation.y = Math.random() * 3; obj.scale.setScalar(0.1);
    this.L.group.add(obj);
    const body = this.L.phys.add(new Body({ type: 'cyl', x: at.x, y: this.y - 0.1, z: at.z, hx: r, hy: 0.3, surface: 'ice', tags: { ice: true }, dynamic: true }));
    this.floes.push({ obj, body, t: 0 });
    this.L.sfx('freeze', { at }); return true;
  }
  update(dt) { for (const f of this.floes) { f.t += dt; f.obj.scale.setScalar(Math.min(1, 0.1 + f.t * 4)); f.obj.position.y = this.y - 0.1 + Math.sin(f.t * 1.4) * 0.05; f.body.y = f.obj.position.y; } }
}
// rings when hit by a snowball; triggers something
export class Bell extends Ent {
  constructor(L, pos, obj, fn) { super(L); this.pos = pos.clone(); this.obj = obj; this.fn = fn; this.rung = false; this.sw = 0; L.bells.push(this); }
  hit() { this.sw = 1; this.L.sfx('bell', { at: this.pos }); if (!this.rung) { this.rung = true; this.fn(); } }
  update(dt) { this.sw = damp(this.sw, 0, 1.5, dt); this.obj.rotation.z = Math.sin(this.L.t * 9) * 0.5 * this.sw; }
}
// lantern-revealed platform: only solid in the lantern's light
export class Ghost extends Ent {
  constructor(L, body, obj) { super(L); this.body = body; this.obj = obj; body.tags.ghost = true; this.k = 0; L.ghosts.push(this); }
  update(dt) {
    const L = this.L, pl = L.player;
    const lit = L.lanternOn && Math.hypot(pl.pos.x - this.body.x, pl.pos.z - this.body.z) < L.lanternR + this.body.rad * 0.5 && Math.abs(pl.pos.y - this.body.y) < 14;
    this.k = damp(this.k, lit ? 1 : 0, 6, dt);
    const m = this.obj.material; m.opacity = 0.12 + this.k * 0.88; m.emissiveIntensity = (1 - this.k) * 1.2 + 0.1; m.depthWrite = this.k > 0.6;
    this.body.active = this.k > 0.55;
  }
}
// The Echo: a still copy of you that holds plates down. Swap places with it.
export class Echo extends Ent {
  constructor(L, pos, yaw, mesh) { super(L); this.pos = pos.clone(); this.yaw = yaw; this.obj = mesh; mesh.position.copy(pos); mesh.rotation.y = yaw; this.t = 0; }
  update(dt) { this.t += dt; this.obj.position.copy(this.pos); this.obj.rotation.y = this.yaw; }
}

// ---------------------------------------------------------------- things to play with
// something you can use with E when you're close (read a note, pull a lever, wind a toy…)
export class Usable extends Ent {
  constructor(L, pos, r, label, onUse, o = {}) { super(L); this.pos = pos.clone(); this.r = r; this.label = label; this.onUse = onUse; this.once = !!o.once; this.used = false; L.usables.push(this); }
  use() { if (this.once && this.used) return; this.used = true; this.onUse(this); }
  get available() { return !(this.once && this.used); }
}
// a ball/marble that rolls when you run into it, bounces off things and falls off edges
export class Kickable extends Ent {
  constructor(L, pos, r, obj, o = {}) { super(L); this.pos = pos.clone(); this.home = pos.clone(); this.r = r; this.obj = obj; this.vel = V(); this.bounce = o.bounce ?? 0.55; this.sound = o.sound || 'ball'; this.spin = new THREE.Quaternion(); this.hitT = 0; }
  update(dt) {
    const L = this.L, P = L.player;
    this.hitT -= dt;
    // pushed by Cal
    const d = V(this.pos.x - P.pos.x, 0, this.pos.z - P.pos.z); const dist = d.length();
    const yOk = P.pos.y < this.pos.y + this.r && P.pos.y + P.h > this.pos.y - this.r;
    if (dist < this.r + P.r && yOk && dist > 1e-4) {
      d.multiplyScalar(1 / dist);
      const sp = Math.max(3, Math.hypot(P.vel.x, P.vel.z) * 1.35);
      this.vel.x = d.x * sp; this.vel.z = d.z * sp; this.vel.y = Math.max(this.vel.y, sp * 0.25);
      this.pos.addScaledVector(d, this.r + P.r - dist);
      if (this.hitT <= 0) { this.hitT = 0.25; L.sfx('kick', { at: this.pos, kind: this.sound }); }
    }
    // gravity + ground
    this.vel.y -= 30 * dt;
    const next = this.pos.clone().addScaledVector(this.vel, dt);
    const g = L.phys.groundBelow(next.x, next.z, this.r * 0.3, this.pos.y - this.r + 0.3);
    if (g && next.y - this.r <= g.y) {
      next.y = g.y + this.r;
      if (this.vel.y < -3) { L.sfx('kick', { at: next, kind: this.sound, soft: true }); }
      this.vel.y = this.vel.y < -2 ? -this.vel.y * this.bounce : 0;
      this.vel.x *= Math.pow(0.55, dt); this.vel.z *= Math.pow(0.55, dt);
    }
    // walls
    for (const b of L.phys.near(next.x, next.z, this.r + 0.5)) {
      if (!b.solid || b.type === 'ramp') continue;
      if (b.y + b.hy <= next.y - this.r + 0.15 || b.y - b.hy >= next.y + this.r) continue;
      if (L.phys.footOverlap(b, next.x, next.z, this.r * 0.9)) { this.vel.x *= -this.bounce; this.vel.z *= -this.bounce; next.x = this.pos.x; next.z = this.pos.z; if (this.hitT <= 0) { this.hitT = 0.2; L.sfx('kick', { at: next, kind: this.sound, soft: true }); } break; }
    }
    const moved = next.clone().sub(this.pos); this.pos.copy(next);
    if (moved.lengthSq() > 1e-8) { const ax = V(moved.z, 0, -moved.x).normalize(); const q = new THREE.Quaternion().setFromAxisAngle(ax, moved.length() / this.r); this.obj.quaternion.premultiply(q); }
    this.obj.position.copy(this.pos);
    if (this.pos.y < L.killY - 5) { this.pos.copy(this.home); this.vel.set(0, 0, 0); }
  }
}
// a wind-up toy: E winds it, it marches about, bumps you gently and coughs up a cog
export class WindUp extends Ent {
  constructor(L, pos, obj, area) { super(L); this.pos = pos.clone(); this.obj = obj; this.area = area; this.wind = 0; this.yaw = Math.random() * 6; this.t = 0; this.given = 0;
    this.use = L.add(new Usable(L, pos, 2.6, 'Wind it up', () => { this.wind = 9; L.sfx('windup', { at: this.pos }); })); }
  update(dt) {
    this.t += dt; this.use.pos.copy(this.pos);
    if (this.wind <= 0) { this.obj.position.copy(this.pos); return; }
    this.wind -= dt;
    this.yaw += Math.sin(this.t * 1.3) * dt * 1.5;
    const step = V(Math.sin(this.yaw), 0, Math.cos(this.yaw)).multiplyScalar(2.2 * dt);
    const np = this.pos.clone().add(step);
    const g = this.L.phys.groundBelow(np.x, np.z, 0.4, this.pos.y + 0.3, this.pos.y - 0.3);
    if (g && np.distanceTo(this.area.c) < this.area.r) this.pos.copy(np); else this.yaw += Math.PI * 0.7;
    this.obj.position.copy(this.pos); this.obj.position.y += Math.abs(Math.sin(this.t * 14)) * 0.08; this.obj.rotation.y = this.yaw;
    if (this.obj.userData.key) this.obj.userData.key.rotation.y += dt * 8;
    if (this.obj.userData.legs) for (const [i, l] of this.obj.userData.legs.entries()) l.rotation.x = Math.sin(this.t * 16 + i * 1.7) * 0.5;
    if (Math.floor(this.t * 6) !== Math.floor((this.t - dt) * 6)) this.L.sfx('tick', { at: this.pos });
    if (this.wind <= 0 && this.given < 3) { this.given++; this.L.addCogLive(this.pos.clone().add(V(0, 1.2, 0))); this.L.sfx('pop', { at: this.pos }); }
  }
}
// a musical key: plays its note when you land on it (lights up)
export class Key extends Ent {
  constructor(L, body, obj, midi) { super(L); this.body = body; this.obj = obj; this.midi = midi; body.owner = this; this.k = 0; this.y0 = obj.position.y; }
  onLand() { this.k = 1; this.L.sfx('note', { midi: this.midi, at: this.obj.position }); this.L.onKey && this.L.onKey(this); }
  update(dt) { this.k = damp(this.k, 0, 4, dt); this.obj.position.y = this.y0 - this.k * 0.15; if (this.obj.material.emissiveIntensity !== undefined) this.obj.material.emissiveIntensity = this.k * 1.2; }
}
// a gondola on a cable: pull the lever and ride it across
export class Gondola extends Ent {
  constructor(L, body, obj, a, b, rope) { super(L); this.body = body; this.obj = obj; this.a = a.clone(); this.b = b.clone(); this.t = 0; this.dir = 0; L.phys.makeDynamic(body); this.rope = rope; this.apply(); }
  go() { if (this.dir) return; this.dir = this.t < 0.5 ? 1 : -1; this.L.sfx('gondola', { at: this.obj.position }); }
  apply() { const p = this.a.clone().lerp(this.b, smooth(0, 1, this.t)); p.y += Math.sin(this.t * Math.PI) * -1.2; this.body.x = p.x; this.body.y = p.y; this.body.z = p.z; this.obj.position.copy(p); }
  update(dt) {
    if (this.dir) { this.t = clamp(this.t + this.dir * dt / 6, 0, 1); this.obj.rotation.z = Math.sin(this.L.t * 2) * 0.03; if (this.t <= 0 || this.t >= 1) { this.dir = 0; this.L.sfx('thunk', { at: this.obj.position }); } }
    this.apply();
  }
}
