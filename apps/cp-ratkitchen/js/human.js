// A person in pyjamas and slippers who comes down for a midnight snack (port of Human.swift).
import * as THREE from '../three/three.module.js';
import { mixf, wrapAngle, sphereGeo, capsuleGeo, boxGeo, mesh, node, PI } from './util.js';
import { Tex, Mat, col, lin } from './textures.js';
import { House } from './world.js';

export class HumanModel {
  constructor() {
    this.node = new THREE.Group();
    this.t = 0; this.gait = 0;
    const pj = Mat.repeat(Mat.pbr(Tex.pajamas()), 3, 3);
    const tee = Mat.pbr(Tex.cloth('tee', 3, () => lin(0.45, 0.46, 0.48), 64));
    const skin = Mat.plain(col(0.78, 0.6, 0.5), 0.55);
    const hair = Mat.plain(col(0.12, 0.08, 0.06), 0.6);
    const slipper = Mat.pbr(Tex.plush('slipper', lin(0.35, 0.22, 0.16)));
    this.hips = node(this.node, [0, 0.92, 0]);
    const cap = (r, h, m, at, parent) => { const c = mesh(capsuleGeo(r, h, 16), m, parent, at); c.castShadow = true; c.receiveShadow = true; return c; };
    const pelvis = cap(0.15, 0.36, pj, [0, 0.02, 0], this.hips);
    pelvis.rotation.z = PI / 2; pelvis.scale.set(1, 1, 0.75);
    this.legs = [];
    for (const s of [-1, 1]) {
      const hip = node(this.hips, [s * 0.1, 0, 0]);
      cap(0.085, 0.46, pj, [0, -0.22, 0], hip);
      const knee = node(hip, [0, -0.44, 0]);
      cap(0.068, 0.46, pj, [0, -0.22, 0], knee);
      cap(0.04, 0.1, skin, [0, -0.42, 0], knee);
      const sl = mesh(boxGeo(0.11, 0.07, 0.28, 0.3), slipper, knee, [0, -0.45, 0.06]); sl.castShadow = true;
      this.legs.push({ hip, knee });
    }
    this.torso = node(this.hips, [0, 0.08, 0]);
    cap(0.17, 0.62, tee, [0, 0.3, 0], this.torso).scale.set(1.05, 1, 0.68);
    cap(0.05, 0.12, skin, [0, 0.64, 0], this.torso);
    this.head = node(this.torso, [0, 0.8, 0.01]);
    mesh(sphereGeo(0.105, 20), skin, this.head, null, null, [0.9, 1.1, 1]).castShadow = true;
    mesh(sphereGeo(0.112, 20), hair, this.head, [0, 0.03, -0.012], null, [0.93, 1.02, 1.03]).castShadow = true;
    this.arms = [];
    for (const s of [-1, 1]) {
      const sh = node(this.torso, [s * 0.2, 0.52, 0]);
      cap(0.055, 0.3, tee, [0, -0.12, 0], sh);
      const el = node(sh, [0, -0.28, 0]);
      cap(0.042, 0.28, skin, [0, -0.13, 0], el);
      mesh(sphereGeo(0.045, 12), skin, el, [0, -0.3, 0], null, [0.7, 1.1, 0.9]);
      this.arms.push({ sh, el });
    }
    this.node.visible = false;
  }
  animate(dt, p) {
    this.t += dt;
    this.gait += dt * (p.speed > 0.05 ? 0.9 + p.speed * 0.6 : 0);
    const ph = this.gait * 2 * PI, amp = Math.min(0.45, p.speed * 0.4);
    this.legs.forEach((l, i) => {
      const off = i === 0 ? 0 : PI;
      let a = Math.sin(ph + off) * amp, b = Math.max(0, Math.sin(ph + off - 1.3)) * amp * 1.5;
      if (i === p.stompLeg) { a = -p.stomp * 1.1; b = p.stomp * 1.3; }
      l.hip.rotation.set(a, 0, 0); l.knee.rotation.set(b, 0, 0);
    });
    this.hips.position.set(0, 0.92 + Math.abs(Math.sin(ph)) * 0.02 * Math.min(1, p.speed), 0);
    this.torso.rotation.set(p.lookDown * 0.35, 0, 0);
    this.head.rotation.set(p.lookDown * 0.5, 0, 0);
    this.arms.forEach((a, i) => {
      const off = i === 0 ? PI : 0;
      let s = Math.sin(ph + off) * amp * 0.8, e = -0.15;
      if (i === 1 && p.reach > 0) { s = mixf(s, -1.3, p.reach); e = mixf(e, -0.3, p.reach); }
      a.sh.rotation.set(s, 0, (i === 0 ? -1 : 1) * 0.06);
      a.el.rotation.set(e, 0, 0);
    });
  }
}

const P = (x, y, z) => new THREE.Vector3(x, y, z);

export class Human {
  constructor() {
    this.model = new HumanModel();
    this.phase = 'away'; this.phaseT = 0;
    this.pos = P(-3.7, 1.0, 4.3); this.yaw = PI; this.speed = 0;
    this.spotted = 0; this.lightsOn = 0; this.fridgeOpen = 0; this.stompCount = 0; this.sawRat = false;
    this.path = []; this.stompLeg = 0; this.stompT = -1; this.stompAt = P(0, 0, 0); this.stepAcc = 0;
    this.events = [];
    this.hallLevel = 0;
  }
  get active() { return this.phase !== 'away' && this.phase !== 'gone'; }
  get inRoom() { return ['entering', 'atFridge', 'leaving', 'alarmed', 'stomping'].includes(this.phase); }
  get eye() { return { x: this.pos.x + Math.sin(this.yaw) * 0.1, y: this.pos.y + 1.62, z: this.pos.z + Math.cos(this.yaw) * 0.1 }; }
  begin() {
    if (this.phase !== 'away' && this.phase !== 'gone') return;
    this.phase = 'approaching'; this.phaseT = 0;
    this.pos.set(-3.7, 1.0, 4.3); this.yaw = PI;
    this.path = [P(-3.7, 0, 3.0), P(-3.7, 0, 1.5), P(-3.4, 0, 1.05)];
    this.spotted = 0; this.stompCount = 0; this.sawRat = false;
    this.model.node.visible = true;
  }
  go(p) { this.phase = p; this.phaseT = 0; }
  update(dt, kitchen, rat, ratSeen, ratHidden) {
    this.phaseT += dt;
    const pose = { speed: 0, stompLeg: -1, stomp: 0, reach: 0, lookDown: 0 };
    switch (this.phase) {
      case 'away': case 'gone':
        this.lightsOn = Math.max(0, this.lightsOn - dt * 2);
        return;
      case 'approaching':
        this.hallLevel = Math.min(1, this.phaseT / 0.3);
        if (this.phaseT > 0.8 && this.followPath(dt, 0.9)) {
          this.events.push({ t: 'lightSwitch' });
          this.go('entering');
          this.path = [P(-2.2, 0, 0.6), P(-0.9, 0, -0.55), P(kitchen.fridgeFront.x - 0.25, 0, kitchen.fridgeFront.z + 0.1)];
        }
        break;
      case 'entering': {
        const t = this.phaseT;
        this.lightsOn = t < 0.08 ? 1 : t < 0.16 ? 0.1 : t < 0.22 ? 1 : t < 0.3 ? 0.3 : 1;
        if (t > 0.3 && t - dt <= 0.3) this.events.push({ t: 'lightsOn' });
        if (t > 0.6 && this.followPath(dt, 1.0)) { this.go('atFridge'); this.yaw = PI; this.events.push({ t: 'fridgeOpen' }); }
        break;
      }
      case 'atFridge':
        this.speed = 0;
        this.yaw += (PI - this.yaw) * Math.min(1, dt * 4);
        this.fridgeOpen = Math.min(1, this.phaseT / 0.8);
        if (this.phaseT > 4.2) this.fridgeOpen = Math.max(0, 1 - (this.phaseT - 4.2) / 0.6);
        if (this.phaseT > 1.2 && this.phaseT - dt <= 1.2) this.events.push({ t: 'bottles' });
        pose.reach = this.phaseT > 0.8 && this.phaseT < 4 ? 1 : 0;
        if (this.phaseT > 4.8) {
          this.fridgeOpen = 0;
          this.events.push({ t: 'fridgeClose' });
          this.go('leaving');
          this.path = [P(-0.9, 0, -0.55), P(-2.2, 0, 0.6), P(-3.4, 0, 1.05), P(-3.7, 0, 1.5), P(-3.7, 0, 3.0), P(-3.7, 0, 4.3)];
        }
        break;
      case 'leaving':
        if (this.pos.x < -3.2 && this.pos.z > 1.2 && this.lightsOn > 0) {
          if (this.lightsOn >= 1) { this.events.push({ t: 'lightSwitch' }); this.events.push({ t: 'lightsOff' }); }
          this.lightsOn = 0;
        }
        if (this.followPath(dt, 1.0)) {
          this.model.node.visible = false;
          this.hallLevel = 0;
          this.go('gone');
          this.events.push({ t: 'gone' });
        }
        break;
      case 'alarmed':
        this.speed = 0; this.face(rat, dt); pose.lookDown = 1;
        if (this.phaseT > 0.9) { this.go('stomping'); this.stompT = -1; }
        break;
      case 'stomping': {
        pose.lookDown = 1;
        const elevated = rat.y > 0.3;
        if (ratHidden || elevated || this.stompCount >= 3 || this.phaseT > 12) {
          if (this.phaseT > 1) {
            this.events.push({ t: 'grumble' });
            this.fridgeOpen = 0;
            this.go('leaving');
            this.path = [P(-2.2, 0, 0.6), P(-3.4, 0, 1.05), P(-3.7, 0, 1.5), P(-3.7, 0, 3.0), P(-3.7, 0, 4.3)];
          }
          break;
        }
        if (this.stompT < 0) {
          const d = Math.hypot(this.pos.x - rat.x, this.pos.z - rat.z);
          if (d > 0.32) this.walk(rat, 1.3, dt);
          else { this.speed = 0; this.stompT = 0; this.stompLeg = this.stompCount % 2; this.face(rat, dt); }
        } else {
          this.stompT += dt; this.speed = 0;
          if (this.stompT < 0.5) {
            pose.stomp = this.stompT / 0.5;
            this.stompAt.set(rat.x, rat.y, rat.z);
            const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw), sx = Math.cos(this.yaw), sz = -Math.sin(this.yaw);
            const side = this.stompLeg === 0 ? -0.1 : 0.1;
            const wx = this.stompAt.x - fx * 0.06 - sx * side, wz = this.stompAt.z - fz * 0.06 - sz * side;
            const k = Math.min(1, dt * 6);
            this.pos.x += (wx - this.pos.x) * k; this.pos.z += (wz - this.pos.z) * k; this.pos.y += (0 - this.pos.y) * k;
          } else if (this.stompT < 0.6) pose.stomp = 1 - (this.stompT - 0.5) / 0.1;
          else {
            pose.stomp = 0;
            if (this.stompT - dt < 0.6) { this.events.push({ t: 'stomp', p: this.stompAt.clone() }); this.stompCount++; }
            if (this.stompT > 1.1) this.stompT = -1;
          }
          pose.stompLeg = this.stompLeg;
        }
        break;
      }
    }
    if (this.active && this.phase !== 'alarmed' && this.phase !== 'stomping') {
      if (ratSeen > 0.2 && !ratHidden) {
        const d = Math.hypot(this.pos.x - rat.x, this.pos.y - rat.y, this.pos.z - rat.z);
        this.spotted += dt * (0.9 / (0.6 + d * 0.6)) * ratSeen;
      } else this.spotted = Math.max(0, this.spotted - dt * 0.3);
      if (this.spotted >= 1 && !this.sawRat) { this.sawRat = true; this.events.push({ t: 'yell' }); this.go('alarmed'); }
    }
    pose.speed = this.speed;
    this.model.node.position.copy(this.pos);
    this.model.node.rotation.set(0, this.yaw, 0);
    this.model.animate(dt, pose);
  }
  face(p, dt) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z;
    if (dx * dx + dz * dz <= 1e-6) return;
    this.yaw += wrapAngle(Math.atan2(dx, dz) - this.yaw) * Math.min(1, dt * 5);
  }
  walk(p, want, dt) {
    const dx = p.x - this.pos.x, dz = p.z - this.pos.z, len = Math.hypot(dx, dz);
    if (len <= 0.02) { this.speed = 0; return; }
    this.face(p, dt);
    this.speed += (want - this.speed) * Math.min(1, dt * 4);
    const st = Math.min(len, this.speed * dt);
    this.pos.x += dx / len * st; this.pos.z += dz / len * st;
    this.pos.y = House.stairY(this.pos);
    this.stepAcc += this.speed * dt;
    if (this.stepAcc > 0.62) { this.stepAcc = 0; this.events.push({ t: 'footstep', p: this.pos.clone(), s: Math.min(1, this.speed) }); }
  }
  followPath(dt, speed) {
    const next = this.path[0];
    if (!next) return true;
    this.walk(next, speed, dt);
    if (Math.hypot(this.pos.x - next.x, this.pos.z - next.z) < 0.12) this.path.shift();
    return this.path.length === 0;
  }
  reset() { this.phase = 'away'; this.model.node.visible = false; this.lightsOn = 0; this.fridgeOpen = 0; this.spotted = 0; this.hallLevel = 0; }
}
