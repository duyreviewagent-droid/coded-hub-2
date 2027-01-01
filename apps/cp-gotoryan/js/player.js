// Cal — a real person (motion-captured), six inches tall in a full-size world.
// Platforming moves: run, sprint, jump + double jump, dash/roll, ground pound, ledge climb, swim,
// swing (rope/vine/hammer), zip (grapple/magnet), glide (umbrella), rocket boots, ice skating, size change.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { retarget, analyse, boneMap } from './rig.js';
import { clamp, lerp, smooth, damp, wrapPi, dampAngle } from './util.js';

export const P = {
  G: 30, JUMP: 11.2, JUMP2: 10.2, RUN: 6.4, SPRINT: 9.2, AIRACC: 26, GACC: 55, GDEC: 70,
  DASH_V: 17, DASH_T: 0.2, COYOTE: 0.13, BUFFER: 0.15, R: 0.36, H: 1.72, POUND_V: 36,
};

const loader = new GLTFLoader();
const loadGLB = url => new Promise((res, rej) => loader.load(url, res, undefined, rej));
const V = () => new THREE.Vector3();
const tmpQ = new THREE.Quaternion(), tmpQ2 = new THREE.Quaternion(), UP = new THREE.Vector3(0, 1, 0);

// one model + its baked clips (shared by Cal, his Echo, and Ryan)
export async function loadPerson(file = 'models/human.glb') {
  const [body, motion, moves] = await Promise.all([loadGLB(file), loadGLB('models/motion.glb'), loadGLB('models/human-base-animations.glb')]);
  return buildPerson(body, motion, moves);
}
const ONE_SHOTS = {
  roll: 'Roll', climb: 'ClimbUp_1m_RM', hit: 'Hit_Knockback', death: 'Death_D', throw: 'OverhandThrow', shoot: 'Pistol_Shoot',
  smash: 'Sword_Regular_A', interact: 'Interact', yes: 'Yes', dance: 'Dance_Simple', wake: 'LayToIdle', push: 'Push',
  nStart: 'NinjaJump_Start', nLand: 'NinjaJump_Land', slide: 'Slide', sit: 'Sitting_Idle', sitTalk: 'Sitting_Talking', fold: 'Idle_FoldArms', shake: 'Idle_ShakeOff', pick: 'PickUp_Table',
};
function buildPerson(body, motion, moves) {
  const root = body.scene;
  const morphs = [];
  root.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
    if (o.material && o.material.map) o.material.map.anisotropy = 8;
    if (o.morphTargetDictionary) morphs.push(o);
  });
  const B = boneMap(root);
  root.updateMatrixWorld(true);
  const restFootY = B.LeftFoot.getWorldPosition(V()).y;
  const clips = retarget(motion.scene, motion.animations.filter(a => ['idle', 'walk'].includes(a.name)), root);
  const info = {};
  for (const n of ['idle', 'walk']) {
    info[n] = analyse(root, clips[n], restFootY);
    const tr = clips[n].tracks.find(t => t.name.endsWith('.position'));
    for (let i = 1; i < tr.values.length; i += 3) tr.values[i] -= info[n].floorErr;
    const x0 = tr.values[0], z0 = tr.values[2];
    for (let i = 0; i < tr.values.length; i += 3) { tr.values[i] = x0; tr.values[i + 2] = z0; }
  }
  const want = ['Idle_A', 'Jog', 'Sprint', 'Jump_Start', 'Jump_air', 'Jump_Land', 'NinjaJump_Idle', 'Swim_Fwd', 'Swim_Idle', ...Object.values(ONE_SHOTS)];
  const jc = retarget(moves.scene, moves.animations.filter(a => want.includes(a.name)), root);
  // put the library's clips on the same floor/centre as the Xbot idle
  {
    const ref = clips.idle.tracks.find(t => t.name.endsWith('.position')).values;
    const ja = analyse(root, jc.Idle_A, restFootY);
    const iv = jc.Idle_A.tracks.find(t => t.name.endsWith('.position')).values;
    const dx = ref[0] - iv[0], dy = -ja.floorErr, dz = ref[2] - iv[2];
    for (const n of want) {
      if (!jc[n]) { console.warn('missing clip', n); continue; }
      const tr = jc[n].tracks.find(t => t.name.endsWith('.position'));
      for (let i = 0; i < tr.values.length; i += 3) { tr.values[i] += dx; tr.values[i + 1] += dy; tr.values[i + 2] += dz; }
    }
    // locomotion and in-place clips: pin hips over the feet (no root drift)
    for (const n of ['Jog', 'Sprint', 'Swim_Fwd', 'Swim_Idle', 'Roll', 'Slide', 'Hit_Knockback', 'Death_D', 'ClimbUp_1m_RM', 'Push']) {
      if (!jc[n]) continue;
      const tr = jc[n].tracks.find(t => t.name.endsWith('.position')); const v = tr.values;
      const x0 = v[0], z0 = v[2], y0 = v[1];
      const keepY = n === 'ClimbUp_1m_RM';
      for (let i = 0; i < v.length; i += 3) { v[i] = x0; v[i + 2] = z0; if (keepY) v[i + 1] = y0 + (v[i + 1] - y0) * 0; }
    }
  }
  for (const n of ['Jog', 'Sprint']) {
    info[n] = analyse(root, jc[n], restFootY);
    const tr = jc[n].tracks.find(t => t.name.endsWith('.position'));
    for (let i = 1; i < tr.values.length; i += 3) tr.values[i] -= info[n].floorErr;
  }
  const height = B.Head.getWorldPosition(V()).y + 0.12;
  return { root, B, clips, jc, info, morphs, restFootY, height };
}

// A posed, animated copy of the person, driven by explicit weights (no auto-advance).
export class Body {
  constructor(person, scene, { clone = false } = {}) {
    const SU = person._su;
    this.root = clone ? cloneSkinned(person.root) : person.root;
    this.B = clone ? boneMap(this.root) : person.B;
    this.morphs = []; this.root.traverse(o => { if (o.isMesh && o.morphTargetDictionary) this.morphs.push(o); if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false; } });
    this.pivot = new THREE.Group(); this.pivot.add(this.root); scene.add(this.pivot);
    this.mixer = new THREE.AnimationMixer(this.root);
    this.info = person.info; this.height = person.height;
    const A = this.A = {};
    const add = (n, c) => { if (!c) return; const a = this.mixer.clipAction(c); a.play(); a.setEffectiveWeight(0); A[n] = a; };
    add('idle', person.clips.idle); add('walk', person.clips.walk); add('jog', person.jc.Jog); add('sprint', person.jc.Sprint);
    add('jStart', person.jc.Jump_Start); add('jAir', person.jc.Jump_air); add('jLand', person.jc.Jump_Land); add('nIdle', person.jc.NinjaJump_Idle);
    add('swimF', person.jc.Swim_Fwd); add('swimI', person.jc.Swim_Idle);
    for (const [k, c] of Object.entries(ONE_SHOTS)) add(k, person.jc[c]);
    this.dur = {}; for (const k of Object.keys(A)) this.dur[k] = A[k].getClip().duration;
    this.blinkT = 2; this.blink = 0;
  }
  // w: {name: [weight, time]} — all other actions get 0
  pose(w) {
    for (const k in this.A) { const e = w[k]; if (e && e[0] > 1e-4) { this.A[k].setEffectiveWeight(e[0]); this.A[k].time = clamp(e[1], 0, this.dur[k] - 1e-3); } else this.A[k].setEffectiveWeight(0); }
    this.mixer.update(0);
  }
  blinkStep(dt) {
    this.blinkT -= dt;
    if (this.blinkT <= 0) { this.blink = 1e-4; this.blinkT = 1.8 + Math.random() * 4.5; }
    if (this.blink > 0) { this.blink += dt; if (this.blink > 0.16) this.blink = 0; }
    const v = this.blink > 0 ? Math.sin(this.blink / 0.16 * Math.PI) : 0;
    for (const m of this.morphs) for (const n of ['eyeBlinkLeft', 'eyeBlinkRight', 'eyesClosed']) { const i = m.morphTargetDictionary[n]; if (i !== undefined) m.morphTargetInfluences[i] = v; }
  }
  addTurn(bone, axis, a) {
    if (!bone || Math.abs(a) < 1e-4) return;
    bone.parent.updateWorldMatrix(true, false);
    bone.getWorldQuaternion(tmpQ); tmpQ2.setFromAxisAngle(axis, a); tmpQ.premultiply(tmpQ2);
    bone.parent.getWorldQuaternion(tmpQ2).invert(); bone.quaternion.copy(tmpQ2.multiply(tmpQ));
  }
  // point a bone (arm) in a world direction, blended by w
  aimBone(bone, child, dirW, w) {
    if (!bone || !child || w <= 0.001) return;
    this.root.updateMatrixWorld(true);
    const a = bone.getWorldPosition(V()), b = child.getWorldPosition(V());
    const cur = b.sub(a).normalize();
    tmpQ.setFromUnitVectors(cur, dirW.clone().normalize());
    tmpQ2.identity().slerp(tmpQ, w);
    bone.getWorldQuaternion(tmpQ).premultiply(tmpQ2);
    bone.parent.getWorldQuaternion(tmpQ2).invert(); bone.quaternion.copy(tmpQ2.multiply(tmpQ));
  }
  dispose(scene) { scene.remove(this.pivot); this.mixer.stopAllAction(); }
}
function cloneSkinned(src) {
  const clone = src.clone(true);
  const srcB = new Map(), dstB = new Map();
  src.traverse(o => { if (o.isBone) srcB.set(o.name, o); });
  clone.traverse(o => { if (o.isBone) dstB.set(o.name, o); });
  clone.traverse(o => {
    if (!o.isSkinnedMesh) return;
    const sk = o.skeleton;
    const bones = sk.bones.map(b => dstB.get(b.name));
    o.bind(new THREE.Skeleton(bones, sk.boneInverses.map(m => m.clone())), o.bindMatrix);
    if (Array.isArray(o.material)) o.material = o.material.map(m => m.clone()); else o.material = o.material.clone();
  });
  return clone;
}

// ======================================================================= the controller
export class Player {
  constructor(person, scene, hooks) {
    this.person = person; this.scene = scene; this.hooks = hooks;   // hooks: sfx(name, opts), event(name, data)
    this.body = new Body(person, scene);
    this.pos = V(); this.vel = V(); this.yaw = 0;
    this.st = { grounded: false, ground: null };
    this.size = 1; this.sizeTarget = 1;
    this.reset(V(), 0);
    // hand-held tools
    this.handR = new THREE.Group(); this.handL = new THREE.Group();
    this.body.B.RightHand.add(this.handR); this.body.B.LeftHand.add(this.handL);
  }
  reset(p, yaw) {
    this.pos.copy(p); this.vel.set(0, 0, 0); this.yaw = yaw; this.mode = 'move';
    this.st.grounded = false; this.st.ground = null;
    this.coyote = 0; this.buffer = 0; this.jumps = 0; this.airDash = true; this.dashT = 0; this.dashCD = 0;
    this.pound = 0; this.hp = 3; this.inv = 0; this.dead = false; this.act = null; this.phase = 0; this.idleT = 0;
    this.land = 0; this.landW = 0; this.airT = 0; this.jumpT = 9; this.flip = 0; this.lean = 0; this.look = 0; this.speed = 0;
    this.swing = null; this.zip = null; this.climb = null; this.swimming = false; this.glide = false; this.rocket = 0; this.fuel = 1;
    this.skate = 0; this.aimW = 0; this.armsUp = 0; this.hurtT = 9; this.lastGround = null; this.cutJump = false; this.ext = V();
    this.upperAct = null; this.size = this.sizeTarget = 1; this.applySize();
  }
  get r() { return P.R * this.size; }
  get h() { return P.H * this.size; }
  applySize() { this.body.pivot.scale.setScalar(this.size); }
  setSize(s) { this.sizeTarget = s; }
  startAct(n, o = {}) { this.act = { n, t: o.from || 0, speed: o.speed || 1, dur: (o.to || this.body.dur[n]), events: (o.events || []).slice(), lock: o.lock ?? true, fadeIn: o.fadeIn ?? 0.12, fadeOut: o.fadeOut ?? 0.25 }; }
  upper(n, speed = 1) { this.upperAct = { n, t: 0, speed, dur: this.body.dur[n] }; }

  hurt(from, dmg = 1) {
    if (this.inv > 0 || this.dead) return false;
    this.hp -= dmg; this.inv = 1.3; this.hurtT = 0;
    const dx = this.pos.x - from.x, dz = this.pos.z - from.z, d = Math.hypot(dx, dz) || 1;
    this.vel.set(dx / d * 8, 7, dz / d * 8); this.st.grounded = false; this.mode = 'move'; this.swing = null; this.zip = null;
    this.hooks.sfx('hurt');
    if (this.hp <= 0) this.kill('hurt'); else this.startAct('hit', { lock: false, speed: 1.4 });
    return true;
  }
  kill(why) {
    if (this.dead) return;
    this.dead = true; this.mode = 'dead'; this.deadT = 0; this.vel.set(0, Math.min(0, this.vel.y), 0);
    this.hooks.event('dead', why);
    if (why !== 'fall') this.startAct('death', { lock: true, speed: 1.3, fadeOut: 0 });
  }

  // in = { mx, my, camYaw, jump, jumpHeld, dash, crouch, sprint }  ctx = { phys, water(x,z) → y|null, killY }
  update(dt, inp, ctx) {
    const phys = ctx.phys;
    this.inv = Math.max(0, this.inv - dt); this.hurtT += dt; this.dashCD -= dt;
    // size changes ease over a moment
    if (Math.abs(this.size - this.sizeTarget) > 1e-3) { this.size = damp(this.size, this.sizeTarget, 9, dt); if (Math.abs(this.size - this.sizeTarget) < 0.01) this.size = this.sizeTarget; this.applySize(); }
    const S = this.size, Sj = Math.sqrt(S);
    // ---- input → wish direction (camera relative)
    let wx = 0, wz = 0, wl = 0;
    if (inp && (inp.mx || inp.my) && !this.dead) {
      const fx = -Math.sin(inp.camYaw), fz = -Math.cos(inp.camYaw);     // camera forward (camera looks along -z of its yaw)
      const rx = -fz, rz = fx;
      wx = fx * inp.my + rx * inp.mx; wz = fz * inp.my + rz * inp.mx; wl = Math.min(1, Math.hypot(wx, wz)); if (wl > 0) { wx /= Math.hypot(wx, wz); wz /= Math.hypot(wx, wz) || 1; }
      const n = Math.hypot(wx, wz) || 1; wx /= n; wz /= n;
    }
    this.wish = { x: wx, z: wz, l: wl };
    if (inp && inp.jump) this.buffer = P.BUFFER; else this.buffer -= dt;

    if (this.mode === 'dead') { this.deadT += dt; this.vel.y -= P.G * dt; if (this.deadT < 0.6) { this.pos.y += this.vel.y * dt * 0.3; } this.animate(dt, ctx); return; }
    if (this.mode === 'cine') { this.animate(dt, ctx); return; }
    if (this.mode === 'climb') { this.updateClimb(dt); this.animate(dt, ctx); return; }
    if (this.mode === 'swing') { this.updateSwing(dt, inp, phys); this.animate(dt, ctx); return; }
    if (this.mode === 'zip') { this.updateZip(dt, inp, phys); this.animate(dt, ctx); return; }

    const g = this.st.ground;
    const tags = g ? g.tags : {};
    const ice = !!tags.ice;
    const water = ctx.water ? ctx.water(this.pos.x, this.pos.z) : null;
    this.swimming = water !== null && water.y - this.pos.y > 1.05 * S && !water.kill;
    if (water && water.kill && this.pos.y < water.y - 0.3) { this.kill('water'); return; }

    // ---- horizontal
    const lock = this.act && this.act.lock;
    let top = (inp && inp.sprint ? P.SPRINT : P.RUN) * (S > 1.5 ? 0.85 * S / 1.6 : S < 0.6 ? 0.85 : 1);
    if (this.swimming) top = 3.6;
    const tx = lock ? 0 : wx * top * wl, tz = lock ? 0 : wz * top * wl;
    let ax, dec;
    if (this.swimming) { ax = 14; dec = 10; }
    else if (this.st.grounded) { ax = ice ? 6 : P.GACC; dec = ice ? 1.5 : P.GDEC; }
    else { ax = P.AIRACC; dec = this.glide ? 2 : 4; }
    if (this.dashT > 0) {
      this.dashT -= dt;
      if (this.dashT <= 0 && !this.st.grounded) { const hs = Math.hypot(this.vel.x, this.vel.z); const k = Math.min(1, P.RUN * 1.15 / Math.max(hs, 1e-3)); this.vel.x *= k; this.vel.z *= k; }
    } else {
      const dvx = tx - this.vel.x, dvz = tz - this.vel.z, dl = Math.hypot(dvx, dvz);
      const rate = (wl > 0 ? ax : dec) * dt;
      // in the air, keep extra speed you already have in the direction you are pushing
      if (!this.st.grounded && wl > 0) {
        const along = this.vel.x * wx + this.vel.z * wz;
        if (along > top) { const k = rate / Math.max(dl, 1e-6); this.vel.x += dvx * Math.min(1, k) * 0.15; this.vel.z += dvz * Math.min(1, k) * 0.15; }
        else if (dl > 1e-6) { const k = Math.min(1, rate / dl); this.vel.x += dvx * k; this.vel.z += dvz * k; }
      } else if (dl > 1e-6) { const k = Math.min(1, rate / dl); this.vel.x += dvx * k; this.vel.z += dvz * k; }
    }
    // conveyor belts carry you
    let cvx = 0, cvz = 0;
    if (this.st.grounded && tags.conveyor) { cvx = tags.conveyor[0]; cvz = tags.conveyor[1]; }
    // ---- vertical
    if (this.st.grounded) { this.coyote = P.COYOTE; this.jumps = 0; this.airDash = true; this.airT = 0; this.fuel = Math.min(1, this.fuel + dt * 1.5); }
    else { this.coyote -= dt; this.airT += dt; }
    let jumped = false;
    if (this.buffer > 0 && !lock) {
      if (this.swimming) { if (water.y - this.pos.y < 1.6 * S) { this.vel.y = P.JUMP * 0.9 * Sj; this.buffer = 0; jumped = true; this.hooks.sfx('splash', { big: 0.5 }); } }
      else if (this.coyote > 0 && this.jumps === 0) { this.doJump(P.JUMP * Sj, false); jumped = true; }
      else if (this.jumps < 2 && this.mode === 'move' && !this.st.grounded) { this.doJump(P.JUMP2 * Sj, true); jumped = true; }
    }
    if (inp && !inp.jumpHeld && this.vel.y > 2 && this.jumpT < 0.35 && !this.cutJump && !this.bounced) { this.vel.y *= 0.55; this.cutJump = true; }
    this.jumpT += dt;
    // dash (roll on the ground)
    if (inp && inp.dash && this.dashCD <= 0 && !lock && !this.swimming && (this.st.grounded || this.airDash)) {
      const dx = wl > 0 ? wx : Math.sin(this.yaw), dz = wl > 0 ? wz : Math.cos(this.yaw);
      this.vel.x = dx * P.DASH_V * (this.st.grounded ? 0.85 : 1); this.vel.z = dz * P.DASH_V * (this.st.grounded ? 0.85 : 1);
      if (!this.st.grounded) { this.vel.y = Math.max(this.vel.y, 1.5); this.airDash = false; }
      this.dashT = P.DASH_T * (this.st.grounded ? 1.6 : 1); this.dashCD = 0.42; this.yaw = Math.atan2(dx, dz);
      if (this.st.grounded) this.startAct('roll', { lock: false, speed: 2.2, from: 0.15, to: 1.2 });
      this.hooks.sfx('dash', { air: !this.st.grounded });
    }
    // ground pound
    if (inp && inp.crouch && !this.st.grounded && !this.swimming && this.pound === 0 && this.airT > 0.1) { this.pound = 1; this.poundT = 0; this.vel.set(0, 2, 0); this.hooks.sfx('poundStart'); this.glide = false; }
    let grav = P.G;
    if (this.pound === 1) { this.poundT += dt; this.vel.set(0, this.poundT < 0.2 ? 0 : -P.POUND_V, 0); grav = 0; }
    if (this.swimming) {
      const depth = water.y - this.pos.y - 1.25 * S;
      this.vel.y += (depth * 14 - this.vel.y * 3) * dt; grav = 0;
      this.jumps = 0; this.airDash = true; this.pound = 0;
    }
    if (this.glide && this.vel.y < 0) { grav = P.G * 0.25; this.vel.y = Math.max(this.vel.y, -3.2); }
    if (this.rocket > 0 && this.fuel > 0) { this.vel.y = Math.min(this.vel.y + 62 * dt, 9.5); this.fuel -= dt / 1.6; grav = P.G; }
    if (ctx.updraft) { const u = ctx.updraft(this.pos, this); if (u) { this.vel.y += u * dt; grav *= this.glide ? 0.2 : 0.6; } }
    if (this.dashT > 0 && !this.st.grounded) grav = 0;
    this.vel.y -= grav * dt;
    this.vel.y = Math.max(this.vel.y, -48);

    // ---- move + collide
    const prevGround = this.st.ground;
    const v = { x: this.vel.x + cvx + this.ext.x, y: this.vel.y, z: this.vel.z + cvz + this.ext.z };
    this.ext.multiplyScalar(Math.exp(-6 * dt));
    const wasGrounded = this.st.grounded;
    const res = phys.moveCharacter(this.pos, v, dt, this.r, this.h, this.st, { filter: ctx.filter });
    this.vel.x = v.x - cvx - this.ext.x; this.vel.z = v.z - cvz - this.ext.z; this.vel.y = v.y;
    if (jumped) this.st.grounded = false;
    this.contacts = res;
    for (const w of res.walls) if (w.body.owner && w.body.owner.onTouch) w.body.owner.onTouch(this, w.body);
    if (res.hitCeil && res.ceil.owner && res.ceil.owner.onHead) res.ceil.owner.onHead(this);
    if (res.landed) {
      const imp = res.impact;
      if (this.pound === 1) { this.pound = 0; this.hooks.event('pound', { pos: this.pos.clone(), body: res.ground }); this.startAct('nLand', { lock: true, speed: 1.6, from: 0.15, to: 0.85 }); this.hooks.sfx('pound', { surface: res.ground.surface }); }
      else { this.land = 0; this.landW = clamp(0.2 + imp * 0.04, 0.3, 0.9); this.hooks.sfx('land', { impact: imp, surface: res.ground.surface }); }
      this.glide = false; this.bounced = false;
      if (res.ground.owner && res.ground.owner.onLand) res.ground.owner.onLand(this, res.ground, imp);
    }
    if (this.st.grounded) {
      const gb = this.st.ground;
      if (gb.tags.bounce && this.vel.y <= 0) { this.vel.y = gb.tags.bounce; this.st.grounded = false; this.jumps = 1; this.airDash = true; this.bounced = true; this.hooks.sfx('bounce'); this.jumpT = 0; this.cutJump = true; if (gb.owner && gb.owner.onBounce) gb.owner.onBounce(this); }
      else if (gb.tags.kill) { this.kill('hazard'); return; }
      else if (gb.tags.hazard) this.hurt({ x: this.pos.x - Math.sin(this.yaw), z: this.pos.z - Math.cos(this.yaw) });
      if (gb.owner && gb.owner.onStand) gb.owner.onStand(this, gb, dt);
      this.carry(gb, dt);
    }
    for (const w of res.walls) { if (w.body.tags.kill) { this.kill('hazard'); return; } if (w.body.tags.hazard) { this.hurt({ x: this.pos.x - w.nx, z: this.pos.z - w.nz }); break; } }
    // walked off an edge → start counting coyote time
    if (wasGrounded && !this.st.grounded && !jumped) { this.jumps = 0; }
    // ---- ledge mantle: falling/rising into a wall whose top is within reach
    if (!this.st.grounded && !this.swimming && this.pound === 0 && wl > 0.3 && this.vel.y < 4 && this.dashT <= 0 && !this.act) {
      for (const w of res.walls) {
        const top = w.top ?? (w.body.y + w.body.hy);
        const rel = top - this.pos.y;
        if (w.body.tags.noGrab || w.body.tags.hazard) continue;
        if (rel > 0.5 * S && rel < 2.1 * S && (wx * -w.nx + wz * -w.nz) > 0.5) {
          const tx2 = this.pos.x - w.nx * (this.r + 0.25), tz2 = this.pos.z - w.nz * (this.r + 0.25);
          const gnd = phys.groundBelow(tx2, tz2, this.r * 0.5, top + 0.05);
          if (gnd && Math.abs(gnd.y - top) < 0.08 && !phys.groundBelow(tx2, tz2, this.r * 0.6, top + this.h + 0.3, top + 0.2)) {
            this.climb = { t: 0, from: this.pos.clone(), to: new THREE.Vector3(tx2, top, tz2), yaw: Math.atan2(-w.nx, -w.nz), body: gnd.body };
            this.mode = 'climb'; this.vel.set(0, 0, 0); this.startAct('climb', { lock: true, speed: 1.15, from: 0.0 }); this.hooks.sfx('climb');
            this.updateClimb(0); this.animate(dt, ctx); return;
          }
        }
      }
    }
    // ---- facing
    const hs = Math.hypot(this.vel.x, this.vel.z);
    if (wl > 0.1 && !lock) this.yaw = dampAngle(this.yaw, Math.atan2(wx, wz), this.st.grounded ? (ice ? 4 : 14) : 7, dt);
    this.speed = hs;
    this.skate = damp(this.skate, ice && this.st.grounded && hs > 2 ? 1 : 0, 6, dt);
    if (this.pos.y < (ctx.killY ?? -200)) this.kill('fall');
    if (this.st.grounded) this.lastGround = this.st.ground;
    this.animate(dt, ctx);
  }
  doJump(v, second) {
    this.vel.y = v; this.st.grounded = false; this.coyote = 0; this.buffer = 0; this.jumps = second ? 2 : 1; this.jumpT = 0; this.cutJump = false; this.pound = 0;
    if (second) this.flip = 0.0001;
    this.land = 9;
    this.hooks.sfx('jump', { second });
  }
  // stand on moving things: follow their translation and rotation
  carry(b, dt) {
    if (!b.dynamic) return;
    const dyaw = b.yaw - b.pyaw;
    let rx = this.pos.x - b.px, rz = this.pos.z - b.pz;
    if (dyaw) { const c = Math.cos(dyaw), s = Math.sin(dyaw); const nx = rx * c + rz * s, nz = -rx * s + rz * c; rx = nx; rz = nz; this.yaw += dyaw; }
    this.pos.x = b.x + rx; this.pos.z = b.z + rz;
    this.pos.y += b.y - b.py;
    this.platV = { x: (b.x - b.px) / Math.max(dt, 1e-3), y: (b.y - b.py) / Math.max(dt, 1e-3), z: (b.z - b.pz) / Math.max(dt, 1e-3) };
  }
  updateClimb(dt) {
    const c = this.climb; c.t += dt;
    const T = 0.62, k = clamp(c.t / T, 0, 1);
    const up = smooth(0, 0.65, k), fw = smooth(0.35, 1, k);
    this.pos.set(lerp(c.from.x, c.to.x, fw), lerp(c.from.y, c.to.y, up), lerp(c.from.z, c.to.z, fw));
    this.yaw = dampAngle(this.yaw, c.yaw, 20, dt);
    if (k >= 1) { this.mode = 'move'; this.st.grounded = true; this.st.ground = c.body; this.climb = null; this.vel.set(0, 0, 0); }
  }
  // ---- swinging from a point (hammer on a nail, vine on a flower, rope)
  startSwing(anchor, kind = 'rope') {
    const d = this.pos.clone().add(new THREE.Vector3(0, this.h * 0.95, 0)).sub(anchor);
    const len = clamp(d.length(), 2.5, 9);
    this.swing = { a: anchor.clone(), len, kind, t: 0 };
    this.mode = 'swing'; this.pound = 0; this.dashT = 0; this.glide = false;
    this.hooks.sfx('swingGrab', { kind });
  }
  updateSwing(dt, inp, phys) {
    const s = this.swing; s.t += dt;
    const hand = this.pos.clone(); hand.y += this.h * 0.95;
    // pendulum: gravity + a push in the wish direction, then constrain to the rope
    this.vel.y -= P.G * dt;
    if (this.wish.l > 0) { this.vel.x += this.wish.x * 11 * dt; this.vel.z += this.wish.z * 11 * dt; }
    hand.addScaledVector(this.vel, dt);
    const d = hand.clone().sub(s.a); const L = d.length();
    if (L > s.len) { d.multiplyScalar(s.len / L); hand.copy(s.a).add(d); const n = d.clone().normalize(); const vn = this.vel.dot(n); if (vn > 0) this.vel.addScaledVector(n, -vn); }
    this.vel.multiplyScalar(Math.exp(-0.15 * dt));
    const np = hand.clone(); np.y -= this.h * 0.95;
    // keep out of walls while swinging
    const v = { x: (np.x - this.pos.x) / dt, y: (np.y - this.pos.y) / dt, z: (np.z - this.pos.z) / dt };
    if (dt > 0) { const st = { grounded: false, ground: null }; phys.moveCharacter(this.pos, v, dt, this.r, this.h, st); if (st.grounded) { this.mode = 'move'; this.swing = null; this.st.grounded = true; this.st.ground = st.ground; return; } }
    const hv = Math.hypot(this.vel.x, this.vel.z); if (hv > 0.5) this.yaw = dampAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 6, dt);
    if (this.buffer > 0 || (inp && inp.release)) {   // let go with a jump
      this.buffer = 0; this.mode = 'move'; this.swing = null;
      this.vel.y = Math.max(this.vel.y + 5, 8.5); this.jumps = 1; this.airDash = true; this.jumpT = 0; this.cutJump = true;
      this.hooks.sfx('jump', { second: false }); this.flip = 0.0001;
    }
  }
  // ---- zipping in a straight line to a point (grapple, magnet)
  startZip(target, kind, hold = false) {
    this.zip = { to: target.clone(), kind, hold, t: 0, from: this.pos.clone(), arrived: false };
    this.mode = 'zip'; this.pound = 0; this.glide = false; this.vel.set(0, 0, 0);
    this.hooks.sfx('zip', { kind });
  }
  updateZip(dt, inp, phys) {
    const z = this.zip; z.t += dt;
    const goal = z.to.clone(); goal.y -= this.h * 0.9;
    const d = goal.clone().sub(this.pos); const L = d.length();
    if (!z.arrived) {
      const sp = Math.min(30, 10 + z.t * 60);
      if (L < sp * dt + 0.05) { this.pos.copy(goal); z.arrived = true; this.vel.copy(d.normalize().multiplyScalar(sp * 0.45)); if (!z.hold) { this.mode = 'move'; this.zip = null; this.vel.y = Math.max(this.vel.y, 7); this.jumps = 1; this.airDash = true; } }
      else {
        d.multiplyScalar(1 / L);
        const v = { x: d.x * sp, y: d.y * sp, z: d.z * sp }; const st = { grounded: false, ground: null };
        const before = this.pos.clone();
        phys.moveCharacter(this.pos, v, dt, this.r, this.h, st);
        if (this.pos.distanceTo(before) < sp * dt * 0.3 && z.t > 0.15) { this.mode = 'move'; this.zip = null; this.vel.set(0, 2, 0); return; }   // blocked
        this.yaw = dampAngle(this.yaw, Math.atan2(d.x, d.z), 10, dt);
      }
    } else {
      this.vel.set(0, 0, 0); this.pos.copy(goal);
      if (this.buffer > 0) { this.buffer = 0; this.mode = 'move'; this.zip = null; this.doJump(P.JUMP * 1.05, false); this.airDash = true; }
      if (this.wish.l > 0.5 && z.t > 0.3) { this.mode = 'move'; this.zip = null; }
    }
  }

  // ======================================================== animation
  animate(dt, ctx) {
    const b = this.body, A = b.A, S = this.size;
    // one-shots
    let aw = 0, actN = null, actT = 0;
    if (this.act) {
      const a = this.act; a.t += dt * a.speed;
      while (a.events.length && a.t >= a.events[0][0]) a.events.shift()[1]();
      const span = a.dur;
      aw = smooth(0, a.fadeIn, a.t - (this.act.from0 || 0)) * (a.fadeOut > 0 ? 1 - smooth(span - a.fadeOut * a.speed, span, a.t) : 1);
      if (a.n === 'climb' || a.n === 'nLand' || a.n === 'death') aw = a.n === 'death' ? 1 : Math.max(aw, 0.85) * (1 - smooth(span - 0.12, span, a.t));
      actN = a.n; actT = a.t;
      if (a.t >= span && a.n !== 'death') { this.act = null; aw = 0; }
    }
    if (this.mode === 'climb' && !this.act) this.mode = 'move';
    const w = {};
    const grounded = this.st.grounded;
    const hs = Math.hypot(this.vel.x, this.vel.z) / S;
    if (this.mode === 'dead' || this.mode === 'cine') {
      // the dead/cutscene pose is whatever one-shot is running, over idle
      this.idleT += dt; w.idle = [1 - aw, this.idleT % b.dur.idle];
      if (actN) w[actN] = [aw, actT];
      b.pose(w); this.place(dt); return;
    }
    if (this.swimming) {
      this.idleT += dt;
      const f = smooth(0.3, 2.5, hs);
      this.phase = (this.phase + dt * (0.6 + f * 0.6)) % 1;
      w.swimF = [f * (1 - aw), this.phase * b.dur.swimF]; w.swimI = [(1 - f) * (1 - aw), this.idleT % b.dur.swimI];
    } else if (this.mode === 'swing' || this.mode === 'zip') {
      this.airT += dt;
      w.jAir = [0.7, (this.airT * 0.7) % b.dur.jAir]; w.jStart = [0.3, 0.7];
    } else if (grounded) {
      // locomotion: idle → walk → jog → sprint, stride synced to speed
      const I = b.info, vw = I.walk.speed, vj = I.Jog.speed, vs = I.Sprint.speed;
      let wi = 0, ww = 0, wj = 0, wsp = 0, cyc;
      const s = this.skate > 0.5 ? Math.min(hs, 1.2) : hs;
      if (s < vw) { const a = smooth(0, vw * 0.7, s); wi = 1 - a; ww = a; cyc = vw * I.walk.duration; }
      else if (s < vj) { const k = (s - vw) / (vj - vw); ww = 1 - k; wj = k; cyc = lerp(vw * I.walk.duration, vj * I.Jog.duration, k); }
      else { const k = clamp((s - vj) / (vs - vj), 0, 1); wj = 1 - k; wsp = k; cyc = lerp(vj * I.Jog.duration, vs * I.Sprint.duration, k); }
      const speedK = s > vs ? s / vs : 1;
      const rate = Math.max(s, 0.5) / cyc * (s > vs ? 1 : 1) * (s > vs ? Math.min(speedK, 1.35) / speedK * speedK : 1);
      const prev = this.phase;
      this.phase = (this.phase + (wi > 0.98 ? 0 : rate * dt)) % 1;
      this.idleT += dt;
      const lw = (1 - aw);
      // landing squash
      this.land += dt;
      const lf = this.land < 1.2 ? (1 - smooth(0.18, 0.55, this.land)) * this.landW * (1 - smooth(1, 4, s)) : 0;
      w.idle = [wi * lw * (1 - lf), this.idleT % b.dur.idle];
      w.walk = [ww * lw * (1 - lf), ((this.phase + I.walk.strike / I.walk.duration) % 1) * b.dur.walk];
      w.jog = [wj * lw * (1 - lf), ((this.phase + I.Jog.strike / I.Jog.duration) % 1) * b.dur.jog];
      w.sprint = [wsp * lw * (1 - lf), ((this.phase + I.Sprint.strike / I.Sprint.duration) % 1) * b.dur.sprint];
      if (lf > 0) w.jLand = [lf * lw, 0.05 + this.land * 0.9];
      if (this.skate > 0.05) { w.slide = [this.skate * 0.8 * lw, 0.9]; for (const k of ['idle', 'walk', 'jog', 'sprint']) w[k][0] *= 1 - this.skate * 0.8; }
      // footsteps
      const crossed = p => (prev < p && this.phase >= p) || (prev > this.phase && (this.phase >= p || p === 0));
      if (wi < 0.7 && this.skate < 0.5) for (const [p, side] of [[0.02, -1], [0.52, 1]]) if (crossed(p)) this.hooks.sfx('step', { surface: this.st.ground ? this.st.ground.surface : 'wood', speed: s, side, size: S });
    } else {
      // airborne: tuck on the way up, open out falling, flip on a double jump, crouch for a ground pound
      this.airT += 0;
      const up = this.vel.y;
      const k = smooth(4, -6, up);
      w.jStart = [(1 - k) * 0.55 * (1 - aw), 0.45 + 0.4 * (1 - k)];
      w.jAir = [(k * 0.8 + 0.45 * (1 - k)) * (1 - aw), (this.airT * 0.8) % b.dur.jAir];
      if (this.pound) { w.nIdle = [0.9, 0.5]; w.jStart[0] *= 0.1; w.jAir[0] *= 0.1; }
      if (this.dashT > 0) { w.jStart = [0.7, 0.3]; w.jAir[0] *= 0.3; }
    }
    if (actN && aw > 0) w[actN] = [aw, actT];
    if (this.flip > 0) { this.flip += dt; if (this.flip > 0.55) this.flip = 0; }
    b.pose(w);
    this.place(dt);
    // procedural layers on top of the capture
    const B = b.B;
    // upper-body gadget move (throw/shoot) laid over legs
    if (this.upperAct) {
      const u = this.upperAct; u.t += dt * u.speed;
      const uw = smooth(0, 0.08, u.t) * (1 - smooth(u.dur * 0.7, u.dur, u.t));
      if (u.t >= u.dur) this.upperAct = null;
      else this.overlayUpper(u.n, u.t, uw);
    }
    // arms up for swings and zips
    const want = this.mode === 'swing' || (this.mode === 'zip') ? 1 : 0;
    this.armsUp = damp(this.armsUp, want, 14, dt);
    if (this.armsUp > 0.01) {
      const target = this.mode === 'swing' ? this.swing.a : this.mode === 'zip' ? this.zip.to : null;
      if (target) {
        this.body.root.updateMatrixWorld(true);
        for (const side of ['Left', 'Right']) {
          const sh = B[side + 'Arm'].getWorldPosition(V());
          const dir = target.clone().sub(sh).normalize();
          b.aimBone(B[side + 'Arm'], B[side + 'ForeArm'], dir, this.armsUp);
          b.aimBone(B[side + 'ForeArm'], B[side + 'Hand'], dir, this.armsUp);
        }
      }
    }
    // aiming: head and chest turn toward what you point at
    if (this.aimAt && this.aimW > 0.01) {
      const d = this.aimAt.clone().sub(this.pos); const ang = wrapPi(Math.atan2(d.x, d.z) - this.yaw);
      const a = clamp(ang, -1.2, 1.2) * this.aimW;
      b.addTurn(B.Spine1, UP, a * 0.35); b.addTurn(B.Spine2, UP, a * 0.3); b.addTurn(B.Neck, UP, a * 0.2);
    }
    b.blinkStep(dt);
    this.body.root.updateMatrixWorld(true);
  }
  overlayUpper(n, t, w) {
    const b = this.body;
    if (!this._up) this._up = {};
    if (!this._up[n]) {
      const clip = b.A[n].getClip(), list = [];
      for (const tr of clip.tracks) {
        if (!tr.name.endsWith('.quaternion')) continue;
        const bone = b.root.getObjectByName(tr.name.split('.')[0]); if (!bone) continue;
        const key = Object.keys(b.B).find(k => b.B[k] === bone) || '';
        if (/Spine1|Spine2|Neck|Shoulder|Arm|ForeArm|Hand/.test(key)) list.push({ bone, interp: tr.createInterpolant() });
      }
      this._up[n] = list;
    }
    for (const c of this._up[n]) { const v = c.interp.evaluate(t); tmpQ.set(v[0], v[1], v[2], v[3]); c.bone.quaternion.slerp(tmpQ, w); }
  }
  place(dt) {
    const pv = this.body.pivot;
    pv.position.copy(this.pos);
    const hs = Math.hypot(this.vel.x, this.vel.z);
    this.lean = damp(this.lean, this.st.grounded ? clamp(hs * 0.008, 0, 0.08) : 0, 6, dt);
    let pitch = this.lean, roll = 0;
    if (this.flip > 0) { const k = this.flip / 0.55; pitch = Math.sin(k * Math.PI) * 0.25 + k * Math.PI * 2 * smooth(0, 1, k) * 0; pv.position.y += Math.sin(k * Math.PI) * 0.0; }
    if (this.mode === 'swing') pitch = 0.15;
    if (this.mode === 'climb') pitch = 0;
    pv.rotation.set(pitch, this.yaw, roll, 'YXZ');
    // invulnerable blink
    pv.visible = !(this.inv > 0 && this.hp > 0 && Math.floor(this.inv * 14) % 2 === 1 && !this.dead);
  }
}
