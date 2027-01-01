// A grey mackerel tabby at real size and its brain: sleeps, wanders, hears, stalks, pounces, waits at gaps
// (port of Cat.swift).
import * as THREE from '../three/three.module.js';
import { clampf, mixf, smoothstep, wrapAngle, sphereGeo, coneGeo, mesh, node, PI, RNG } from './util.js';
import { Tex, Mat, col, pixelTexture } from './textures.js';
import { buildLoft, profile, growFur, ellipsoid } from './loft.js';

const CAT_PROFILE = [
  [-0.24, 0.012, 0.012, 0.215], [-0.225, 0.045, 0.05, 0.212], [-0.19, 0.064, 0.075, 0.205], [-0.13, 0.066, 0.082, 0.195],
  [-0.05, 0.058, 0.086, 0.185], [0.03, 0.057, 0.086, 0.19], [0.09, 0.063, 0.08, 0.2], [0.13, 0.056, 0.07, 0.215], [0.165, 0.043, 0.051, 0.24],
  [0.2, 0.038, 0.043, 0.268], [0.232, 0.05, 0.046, 0.288], [0.265, 0.058, 0.045, 0.291], [0.292, 0.052, 0.04, 0.285],
  [0.312, 0.036, 0.03, 0.278], [0.326, 0.026, 0.023, 0.274], [0.338, 0.018, 0.017, 0.272], [0.346, 0.008, 0.009, 0.272], [0.349, 0.001, 0.001, 0.272],
];

export class CatModel {
  constructor() {
    this.node = new THREE.Group();
    this.rig = node(this.node);
    this.t = 0; this.gait = 0;
    const coat = Mat.pbr(Tex.catCoat());
    const tailCoat = Mat.pbr(Tex.catTail());
    const legCoat = Mat.pbr(Tex.catLeg());
    const pink = Mat.plain(col(0.75, 0.5, 0.5), 0.5);
    const eyeTex = pixelTexture(128, 128, (x, y) => {
      const u = x / 128, v = y / 128, du = (u - 0.75) * 2.2, dv = (v - 0.5) * 1.1, r = Math.hypot(du, dv);
      if (Math.abs(du) < 0.035 * (1 - Math.abs(dv) * 2.5) + 0.004 && Math.abs(dv) < 0.3) return [0.01, 0.01, 0.01, 1];
      const a = Math.atan2(dv, du), fib = 0.9 + 0.1 * Math.sin(a * 40) * Math.sin(a * 17 + r * 30);
      if (r < 0.78) { const g = (0.75 + (0.78 - r) * 0.5) * fib; return [0.6 * g, 0.62 * g, 0.16 * g, 1]; }
      if (r < 0.9) return [0.12, 0.12, 0.05, 1];
      return [0.35, 0.3, 0.22, 1];
    });
    eyeTex.wrapS = THREE.RepeatWrapping;
    this.eyeMat = new THREE.MeshStandardMaterial({ map: eyeTex, roughness: 0.05, emissive: col(0.25, 0.35, 0.08), emissiveIntensity: 0.15 });
    const bone = (parent, at) => { const b = new THREE.Bone(); b.position.set(at[0], at[1], at[2]); parent.add(b); return b; };
    this.hips = bone(this.rig, [0, 0.2, -0.13]);
    this.lumbar = bone(this.hips, [0, 0.004, 0.09]);
    this.thorax = bone(this.lumbar, [0, 0.006, 0.1]);
    this.shoulders = bone(this.thorax, [0, 0.006, 0.07]);
    this.neck = bone(this.shoulders, [0, 0.05, 0.07]);
    this.head = bone(this.neck, [0, 0.024, 0.07]);
    this.tail = [];
    let prev = bone(this.hips, [0, 0.005, -0.09]);
    this.tail.push(prev);
    for (let i = 0; i < 11; i++) { prev = bone(prev, [0, 0, -0.026]); this.tail.push(prev); }
    const ordered = [...this.tail].reverse().concat([this.hips, this.lumbar, this.thorax, this.shoulders, this.neck, this.head]);
    const tailSection = z => {
      const k = clampf((-0.22 - z) / 0.29, 0, 1);
      const r = mixf(0.019, 0.011, k) * (k > 0.93 ? (1 - (k - 0.93) / 0.07 * 0.9) : 1);
      return { z, rx: r, ry: r, cy: 0.205 };
    };
    const loft = buildLoft({
      parts: [
        { from: -0.24, to: 0.352, rings: 60, section: profile(CAT_PROFILE), material: coat, vScale: 1.69, fur: true },
        { from: -0.225, to: -0.51, rings: 30, section: tailSection, material: tailCoat, vScale: 3.5, fur: true },
      ], bones: ordered, rig: this.rig, seg: 26, bellyFlat: 0.95, furDepth: 0.009, furTint: 0.8, furRepeat: 6,
    });
    this.skinned = [loft.body, ...loft.shells];

    mesh(sphereGeo(0.0065, 12), pink, this.head, [0, -0.017, 0.08], null, [1.2, 0.7, 0.8]);
    this.lids = [];
    this.earL = new THREE.Object3D(); this.earR = new THREE.Object3D();
    const whiskerMat = new THREE.LineBasicMaterial({ color: col(0.28, 0.28, 0.27) });
    for (const s of [-1, 1]) {
      const en = mesh(sphereGeo(0.0085, 20), this.eyeMat, this.head, [s * 0.02, 0.009, 0.036], [0, s * 0.28, s * 0.15], [1, 0.78, 1]);
      const ln = mesh(sphereGeo(0.0093, 16), coat, this.head, [en.position.x, en.position.y + 0.002, en.position.z], [0, s * 0.28, s * 0.15], [1, 0.05, 1]);
      this.lids.push(ln);
      const pad = ellipsoid(0.014, 0.011, 0.014, coat, 14);
      pad.outer.position.set(s * 0.011, -0.022, 0.058);
      this.head.add(pad.outer);
      growFur(pad.inner, coat, 0.2, 2);
      const ear = s < 0 ? this.earL : this.earR;
      mesh(coneGeo(0.003, 0.022, 0.042, 12), coat, ear, [0, 0.02, 0], null, [1, 1, 0.45]).castShadow = true;
      mesh(coneGeo(0.002, 0.014, 0.032, 12), pink, ear, [0, 0.018, 0.005], null, [1, 1, 0.2]);
      ear.position.set(s * 0.034, 0.032, -0.012);
      ear.rotation.set(-0.15, s * 0.25, -s * 0.45);
      this.head.add(ear);
      const pts = [];
      for (let i = 0; i < 6; i++) {
        const len = 0.06 + (i % 3) * 0.012;
        const v = new THREE.Vector3(0, len, 0).applyEuler(new THREE.Euler(0.2 + (i - 2) * 0.09, 0, s * -1.35));
        pts.push(s * 0.016, -0.02, 0.066, s * 0.016 + v.x, -0.02 + v.y, 0.066 + v.z);
      }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      this.head.add(new THREE.LineSegments(lg, whiskerMat));
    }
    const hipsAt = [[this.shoulders, [-0.038, -0.03, 0]], [this.shoulders, [0.038, -0.03, 0]], [this.hips, [-0.045, -0.02, -0.01]], [this.hips, [0.045, -0.02, -0.01]]];
    this.upper = []; this.lower = [];
    hipsAt.forEach(([p, at], i) => {
      const hind = i >= 2;
      const hip = node(p, at);
      const ul = hind ? 0.09 : 0.085;
      if (hind) {
        const th = ellipsoid(0.03, 0.052, 0.046, legCoat, 18);
        th.outer.position.set(0, -0.018, 0.005); hip.add(th.outer);
        growFur(th.inner, legCoat, 0.12, 4);
      }
      const un = ellipsoid(hind ? 0.024 : 0.022, (ul + 0.03) / 2, hind ? 0.03 : 0.026, legCoat, 16);
      un.outer.position.set(0, -ul / 2 + 0.008, 0); hip.add(un.outer);
      growFur(un.inner, legCoat, 0.12, 3);
      const knee = node(hip, [0, -ul, 0]);
      const ll = hind ? 0.095 : 0.085;
      const lo = mesh(coneGeo(hind ? 0.016 : 0.015, 0.011, ll, 14), legCoat, knee, [0, -ll / 2, 0]);
      lo.castShadow = true;
      growFur(lo, legCoat, 0.2, 3);
      mesh(sphereGeo(1, 14), legCoat, knee, [0, -ll + 0.007, 0.009], null, [0.017, 0.011, 0.022]).castShadow = true;
      for (let t = 0; t < 4; t++) mesh(sphereGeo(0.0065, 8), legCoat, knee, [(t - 1.5) * 0.0085, -ll + 0.005, 0.024 - Math.abs(t - 1.5) * 0.004]);
      this.upper.push(hip); this.lower.push(knee);
    });
    this.s = { crouch: 0, sit: 0, lie: 0, leap: 0, headYaw: 0, headPitch: 0, alert: 0, eyesClosed: 0, reach: 0, turn: 0 };
  }

  animate(dt, p) {
    this.t += dt;
    const s = this.s, k = Math.min(1, dt * 6), t = this.t;
    s.crouch += (p.crouch - s.crouch) * Math.min(1, dt * 8);
    s.sit += (p.sit - s.sit) * k;
    s.lie += (p.lie - s.lie) * Math.min(1, dt * 2.5);
    s.leap += (p.leap - s.leap) * Math.min(1, dt * 16);
    s.headYaw += (p.headYaw - s.headYaw) * Math.min(1, dt * 7);
    s.headPitch += (p.headPitch - s.headPitch) * Math.min(1, dt * 7);
    s.alert += (p.alert - s.alert) * k;
    s.eyesClosed += (p.eyesClosed - s.eyesClosed) * Math.min(1, dt * 4);
    s.reach += (p.reach - s.reach) * Math.min(1, dt * 10);
    s.turn += (clampf(p.turn, -6, 6) - s.turn) * Math.min(1, dt * 6);
    const freq = 1.2 + p.speed * 1.6;
    this.gait += dt * freq * (p.speed > 0.03 ? 1 : 0);
    const ph = this.gait * 2 * PI;
    const amp = Math.min(0.55, p.speed * 0.5);
    const gallop = smoothstep(1.4, 2.4, p.speed);
    const breathe = Math.sin(t * (s.lie > 0.5 ? 1.6 : 2.4)) * 0.01;
    const wig = p.wiggle * Math.sin(t * 22) * 0.06;
    const drop = s.crouch * 0.085 + s.lie * 0.125 + s.sit * 0.02;
    this.rig.position.set(0, -drop + Math.abs(Math.sin(ph)) * 0.006 * Math.min(1, p.speed), 0);
    this.rig.rotation.set(0, 0, s.turn * 0.04);
    const bend = clampf(-s.turn * 0.04, -0.3, 0.3);
    const flex = gallop * Math.sin(ph) * 0.1;
    this.hips.rotation.set(-s.sit * 0.5 - s.leap * 0.05, wig - s.lie * 0.35 - bend * 0.3, s.lie * 0.15);
    this.lumbar.rotation.set(flex - s.sit * 0.1 + s.crouch * 0.04, s.lie * 0.45 + bend * 0.5, 0);
    this.thorax.rotation.set(-flex * 0.7 + s.crouch * 0.03, s.lie * 0.4 + bend * 0.5, 0);
    this.shoulders.rotation.set(s.sit * 0.35 + s.crouch * 0.06, s.lie * 0.35 + bend * 0.4, 0);
    this.neck.rotation.set(-0.12 - s.headPitch * 0.5 + s.lie * 0.9 + s.crouch * 0.35 + s.sit * 0.55, s.headYaw * 0.4 + s.lie * 0.6, 0);
    this.head.rotation.set(-s.headPitch * 0.5 - s.lie * 0.3 + breathe - s.crouch * 0.3 - s.sit * 0.4, s.headYaw * 0.6, s.lie * 0.45);
    this.thorax.scale.set(1 + breathe * 2, 1 + breathe * 2, 1);
    this.upper.forEach((hip, i) => {
      const fr = i < 2, left = i % 2 === 0;
      const off = mixf((left ? 0 : PI) + (fr ? 0 : PI / 2), (fr ? 0 : PI) + (left ? 0 : 0.3), gallop);
      let a = Math.sin(ph + off) * amp * (1 + gallop * 0.6);
      let b = Math.max(0, Math.sin(ph + off - 1.2)) * amp * 1.6 * (fr ? 1 : -1);
      a += s.crouch * (fr ? -0.7 : 0.9);
      b += s.crouch * (fr ? 1.3 : -1.6);
      if (!fr) { a += s.sit * 1.2; b += s.sit * -2.3; } else a += s.sit * 0.28;
      a = mixf(a, fr ? -1.35 : 1.4, s.lie); b = mixf(b, fr ? 2.5 : -2.6, s.lie);
      a = mixf(a, fr ? -1.0 : 0.9, s.leap); b = mixf(b, 0.1, s.leap);
      if (fr && !left && s.reach > 0.01) { a = mixf(a, -1.4, s.reach); b = mixf(b, 0.2, s.reach); }
      hip.rotation.set(a, 0, 0);
      this.lower[i].rotation.set(b, 0, 0);
      hip.scale.setScalar(1 - s.lie * 0.6);
      hip.position.y = (i < 2 ? -0.03 : -0.02) + s.lie * 0.035;
    });
    const earTwitch = Math.sin(t * 0.7) > 0.97 ? Math.sin(t * 40) * 0.3 : 0;
    this.earL.rotation.set(-0.1 - s.alert * 0.2, s.alert * 0.2 + earTwitch, 0.35 + s.lie * 0.3);
    this.earR.rotation.set(-0.1 - s.alert * 0.2, -s.alert * 0.2, -0.35 - s.lie * 0.3);
    for (const l of this.lids) l.scale.set(1, 0.16 + s.eyesClosed * 0.74, 1);
    this.tail.forEach((seg, i) => {
      const k2 = i / this.tail.length;
      const lash = Math.sin(t * (2 + s.alert * 5) - i * 0.5) * (0.06 + s.alert * 0.12);
      const yawT = lash * (1 - s.lie * 0.8) - s.lie * 0.32 + (i === 0 ? bend * 0.5 : 0);
      const happyUp = p.speed > 0.3 && s.alert < 0.3 ? (i < 3 ? 0.45 : -0.06) : 0;
      const rest = i === 0 ? 0.35 : -0.05 * k2, curl = i === 0 ? -0.9 : -0.02, sitDrop = i === 0 ? -0.8 : 0.02;
      let upT = mixf(rest, -0.12, s.alert) * (1 - s.lie);
      upT += s.lie * curl + happyUp * (1 - s.lie) + s.sit * sitDrop;
      seg.rotation.set(upT, yawT, 0);
    });
  }
}

export const CAT_PROBES = [0, 0.15, -0.14];

export class Cat {
  constructor(bed) {
    this.model = new CatModel();
    this.pos = new THREE.Vector3(bed.x, bed.y, bed.z);
    this.yaw = 2.4; this.speed = 0;
    this.state = 'sleeping'; this.stateT = 0;
    this.awareness = 0;
    this.target = new THREE.Vector3();
    this.lastSeen = null; this.seenT = 99;
    this.wanderGoal = new THREE.Vector3();
    this.awakeFor = 0; this.stuckT = 0; this.sidestep = 0;
    this.leapFrom = new THREE.Vector3(); this.leapTo = new THREE.Vector3(); this.leapDur = 0.3; this.leapH = 0.1;
    this.rng = new RNG(0xCA7);
    this.elevatedT = 0; this.restless = 0.3; this.yawRate = 0; this.reachT = 0; this.investigateDist = 0;
    this.radius = 0.1; this.height = 0.3;
    this.events = [];
    this.route = null;
    this._q = { x: 0, y: 0, z: 0 };
  }
  get stateName() {
    switch (this.state) {
      case 'sleeping': return 'ASLEEP';
      case 'waking': case 'groom': case 'sit': return 'AWAKE';
      case 'wander': return 'PROWLING';
      case 'investigate': return 'CURIOUS';
      case 'stalk': return 'STALKING';
      case 'waitHide': return 'WAITING';
      default: return 'HUNTING';
    }
  }
  get hunting() { return ['chase', 'windup', 'leap', 'hop', 'stalk'].includes(this.state); }
  get danger() {
    switch (this.state) {
      case 'chase': case 'windup': case 'leap': case 'hop': return 1;
      case 'stalk': case 'waitHide': return 0.65;
      case 'investigate': return 0.35;
      default: return 0;
    }
  }
  get forward() { return { x: Math.sin(this.yaw), y: 0, z: Math.cos(this.yaw) }; }
  get eye() { return { x: this.pos.x + Math.sin(this.yaw) * 0.3, y: this.pos.y + (this.state === 'sleeping' ? 0.1 : 0.3), z: this.pos.z + Math.cos(this.yaw) * 0.3 }; }

  reset(bed, restless) {
    this.pos.set(bed.x, bed.y, bed.z); this.yaw = 2.4; this.state = 'sleeping'; this.stateT = 0; this.awareness = 0; this.lastSeen = null; this.speed = 0;
    this.restless = restless; this.awakeFor = 0;
  }
  go(s) {
    this.state = s; this.stateT = 0;
    if (s === 'investigate') this.investigateDist = Math.hypot(this.pos.x - this.target.x, this.pos.z - this.target.z);
  }
  hear(loud, p) {
    const d = Math.hypot(p.x - this.pos.x, p.y - this.pos.y, p.z - this.pos.z);
    const perceived = loud / (1 + d * d * 0.35);
    switch (this.state) {
      case 'sleeping':
        if (perceived > 0.2 - this.restless * 0.06) { this.go('waking'); this.events.push('wake'); this.target.set(p.x, p.y, p.z); }
        break;
      case 'wander': case 'sit': case 'groom': case 'waking': case 'investigate':
        if (perceived > 0.045) { this.target.set(p.x, p.y, p.z); if (this.state !== 'waking') this.go('investigate'); }
        if (perceived > 0.3 && d < 2.5) this.awareness += 0.35;
        break;
      case 'waitHide': case 'stalk':
        if (perceived > 0.1) this.target.set(p.x, p.y, p.z);
        break;
    }
  }
  wakeAlarmed(p) {
    if (this.state === 'sleeping') this.events.push('wake');
    this.target.set(p.x, p.y, p.z);
    this.go('investigate');
    this.awakeFor = 0;
  }

  update(dt, world, kitchen, r) {
    this.stateT += dt;
    const tx = r.ratPos.x - this.pos.x, tz = r.ratPos.z - this.pos.z;
    const dRat = Math.hypot(tx, tz);
    let sees = false;
    if (this.state !== 'sleeping' && !r.ratHidden && !r.ratInNest && dRat < 6.5) {
      const e = this.eye;
      const dx = r.ratPos.x - e.x, dz = r.ratPos.z - e.z, hl = Math.max(0.001, Math.hypot(dx, dz));
      const f = this.forward;
      const fov = (dx * f.x + dz * f.z) / hl;
      if (fov > 0.3 || dRat < 0.45) {
        if (world.visible(e, { x: r.ratPos.x, y: r.ratPos.y + 0.035, z: r.ratPos.z })) {
          const motion = Math.min(1, Math.hypot(r.ratVel.x, r.ratVel.y, r.ratVel.z) / 0.8);
          const vis = r.ratLight * (0.3 + 0.7 * motion) + (dRat < 0.6 ? 0.4 : 0);
          this.awareness += dt * vis * 2.4 / (0.35 + dRat * 0.55);
          if (this.awareness > 0.3) sees = true;
        }
      }
    }
    if (sees) { this.lastSeen = r.ratPos.clone(); this.seenT = 0; } else { this.seenT += dt; this.awareness = Math.max(0, this.awareness - dt * 0.18); }
    this.awareness = Math.min(this.awareness, 1.6);

    switch (this.state) {
      case 'sleeping': this.speed = 0; break;
      case 'waking':
        this.speed = 0;
        if (this.stateT > 1.8) this.go(this.target.lengthSq() === 0 ? 'wander' : 'investigate');
        break;
      case 'wander': case 'sit': case 'groom':
        this.awakeFor += dt;
        if (this.awareness > 1) { this.go('chase'); this.events.push('mrrp'); }
        else if (this.awareness > 0.4) { this.go('stalk'); this.events.push('chatter'); }
        else if (this.state === 'wander') {
          if (Math.hypot(this.pos.x - this.wanderGoal.x, this.pos.z - this.wanderGoal.z) < 0.25 || this.stateT > 14 || this.wanderGoal.lengthSq() === 0) {
            if (this.rng.chance(0.35)) this.go(this.rng.chance(0.5) ? 'sit' : 'groom');
            else { const w = kitchen.catWaypoints[this.rng.int(kitchen.catWaypoints.length)]; this.wanderGoal.set(w.x, w.y, w.z); this.stateT = 0; }
            if (this.rng.chance(0.12)) this.events.push('meow');
          }
          this.move(this.wanderGoal, 0.45, dt, world);
        } else {
          this.speed = 0;
          if (this.stateT > this.rng.range(4, 9)) this.go('wander');
          if (this.awakeFor > 70 + this.restless * 120 && this.rng.chance(dt * 0.1)) { this.wanderGoal.set(kitchen.catBed.x, kitchen.catBed.y, kitchen.catBed.z); this.go('wander'); this.awakeFor = -1000; }
        }
        if (this.awakeFor < -900 && Math.hypot(this.pos.x - kitchen.catBed.x, this.pos.z - kitchen.catBed.z) < 0.2) { this.go('sleeping'); this.awakeFor = 0; this.events.push('purrStart'); }
        break;
      case 'investigate': {
        if (this.awareness > 1) { this.go('chase'); this.events.push('mrrp'); break; }
        if (this.awareness > 0.4) { this.go('stalk'); this.events.push('chatter'); break; }
        const d = Math.hypot(this.pos.x - this.target.x, this.pos.z - this.target.z);
        if (this.target.y > this.pos.y + 0.12 && d < 0.9) {
          const si = world.ground(this.target.x, this.target.z, this.target.y + 0.01, 0.02, 0.02)[2];
          if (si !== null && this.canPerch(world.solids[si], this.pos)) { this.beginHopOnto(world.solids[si], this.target); break; }
        }
        if (d > 0.3) this.move(this.target, 0.9, dt, world); else this.speed = 0;
        if (this.stateT > 8 + Math.min(12, this.investigateDist * 2) || (d <= 0.3 && this.stateT > 3)) this.go('sit');
        break;
      }
      case 'stalk': {
        const goal = this.lastSeen || this.target;
        this.move(goal, 0.35, dt, world);
        if (this.awareness > 1 || (sees && dRat < 0.9)) { this.go('chase'); this.events.push('mrrp'); }
        if (this.seenT > 3) { this.go('investigate'); this.target.copy(goal); }
        break;
      }
      case 'chase': {
        const goal = sees ? r.ratPos : (this.lastSeen || this.target);
        const elevated = goal.y > this.pos.y + 0.12;
        if (elevated) this.elevatedT += dt; else this.elevatedT = 0;
        if (elevated && this.elevatedT > 1.2 && r.ratGroundSolid !== null && sees && dRat < 0.9 && this.canPerch(world.solids[r.ratGroundSolid], this.pos)) {
          this.beginHopOnto(world.solids[r.ratGroundSolid], r.ratPos); break;
        }
        if (!elevated && goal.y < this.pos.y - 0.2 && this.pos.y > 0.1) { this.beginHopDown(goal, world); break; }
        this.move(goal, 2.7, dt, world);
        if (sees && dRat < 0.5 && Math.abs(r.ratPos.y - this.pos.y) < 0.12) this.go('windup');
        if (r.ratHidden && this.lastSeen && this.lastSeen.distanceTo(this.pos) < 1.0) { this.go('waitHide'); this.target.copy(this.lastSeen); }
        if (this.seenT > 4) { this.go('investigate'); this.target.copy(this.lastSeen || this.target); this.awareness = 0.3; }
        break;
      }
      case 'windup':
        this.speed = 0;
        this.face(r.ratPos, dt, 8);
        if (this.stateT > 0.45) {
          this.leapFrom.copy(this.pos);
          const lx = r.ratPos.x + r.ratVel.x * 0.22 - this.pos.x, lz = r.ratPos.z + r.ratVel.z * 0.22 - this.pos.z;
          const full = Math.hypot(lx, lz), len = Math.min(Math.max(0, full - 0.2), 0.7);
          if (full > 0.001) this.yaw = Math.atan2(lx, lz);
          this.leapTo.set(this.pos.x + (full > 0.001 ? lx / full * len : 0), this.pos.y, this.pos.z + (full > 0.001 ? lz / full * len : 0));
          this.leapDur = 0.28; this.leapH = 0.1;
          this.go('leap'); this.events.push('pounce');
        }
        break;
      case 'leap': {
        const k = Math.min(1, this.stateT / this.leapDur);
        this.pos.lerpVectors(this.leapFrom, this.leapTo, k);
        this.pos.y += Math.sin(k * PI) * this.leapH;
        world.resolve(this.pos, this.radius * 0.7, this.height * 0.6, 0.05);
        if (k >= 1) {
          this.events.push('land');
          const f = this.forward, px = this.pos.x + f.x * 0.22, pz = this.pos.z + f.z * 0.22;
          const d = Math.hypot(px - r.ratPos.x, pz - r.ratPos.z);
          if (d < 0.12 && Math.abs(r.ratPos.y - this.pos.y) < 0.1 && !r.ratHidden && !r.ratInNest) this.events.push('caught');
          this.go('recover');
        }
        break;
      }
      case 'recover':
        this.speed = 0;
        if (this.stateT > 0.9) this.go(this.awareness > 0.5 ? 'chase' : 'investigate');
        break;
      case 'hop': {
        const k = Math.min(1, this.stateT / this.leapDur);
        this.pos.lerpVectors(this.leapFrom, this.leapTo, k);
        this.pos.y = mixf(this.leapFrom.y, this.leapTo.y, k) + Math.sin(k * PI) * this.leapH;
        if (k >= 1) { this.pos.copy(this.leapTo); this.events.push('land'); this.go(this.awareness > 0.5 ? 'chase' : 'investigate'); }
        break;
      }
      case 'waitHide': {
        this.face(this.target, dt, 4);
        const d = Math.hypot(this.pos.x - this.target.x, this.pos.z - this.target.z);
        if (d > 0.35) this.move(this.target, 0.6, dt, world); else this.speed = 0;
        this.reachT -= dt;
        if (this.reachT < 0 && d < 0.5) { this.reachT = this.rng.range(2.5, 5); this.events.push('swipe'); }
        if (this.stateT > 6 && this.rng.chance(dt * 0.1)) this.events.push('hiss');
        if (!r.ratHidden && sees) this.go('chase');
        if (this.stateT > 9 + this.restless * 6) {
          this.go('wander'); this.awareness = 0.2;
          const w = kitchen.catWaypoints[this.rng.int(kitchen.catWaypoints.length)]; this.wanderGoal.set(w.x, w.y, w.z);
        }
        break;
      }
    }
    if (this.state !== 'leap' && this.state !== 'hop') {
      const [g] = world.ground(this.pos.x, this.pos.z, this.pos.y, 0.06, 0.08);
      if (g >= this.pos.y - 0.08) this.pos.y = g;
    }
  }

  canPerch(s, p) {
    if (!s.perch || s.hi[1] >= 1.0 || s.hi[1] <= p.y + 0.1) return false;
    return (s.hi[0] - s.lo[0]) > 0.25 && (s.hi[2] - s.lo[2]) > 0.25;
  }
  beginHopOnto(s, near) {
    this.leapFrom.copy(this.pos);
    const to = new THREE.Vector3(clampf(near.x, s.lo[0] + 0.12, s.hi[0] - 0.12), 0, clampf(near.z, s.lo[2] + 0.12, s.hi[2] - 0.12));
    const dx = to.x - this.pos.x, dz = to.z - this.pos.z, dl = Math.hypot(dx, dz);
    if (dl > 0.3) { to.x -= dx / dl * 0.18; to.z -= dz / dl * 0.18; }
    to.y = s.hi[1];
    this.leapTo.copy(to);
    this.leapDur = 0.45; this.leapH = 0.2;
    this.yaw = Math.atan2(dx, dz);
    this.go('hop'); this.events.push('mrrp');
  }
  beginHopDown(goal, world) {
    this.leapFrom.copy(this.pos);
    const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, len = Math.hypot(dx, dz);
    const f = this.forward;
    const q = len > 0.01 ? { x: this.pos.x + dx / len * Math.min(len, 0.6), y: 0, z: this.pos.z + dz / len * Math.min(len, 0.6) } : { x: this.pos.x + f.x * 0.5, y: 0, z: this.pos.z + f.z * 0.5 };
    world.resolve(q, this.radius, this.height, 0.06);
    this.leapTo.set(q.x, 0, q.z);
    this.leapDur = 0.4; this.leapH = 0.08;
    this.yaw = Math.atan2(dx, dz);
    this.go('hop');
  }
  face(p, dt, rate) {
    const step = wrapAngle(Math.atan2(p.x - this.pos.x, p.z - this.pos.z) - this.yaw) * Math.min(1, dt * rate);
    this.yaw += step; this.yawRate = step / Math.max(dt, 1e-4);
  }
  move(finalGoal, want, dt, world) {
    const goal = this.pos.y < 0.1 && this.route ? this.route(this.pos, finalGoal) : finalGoal;
    const dx = goal.x - this.pos.x, dz = goal.z - this.pos.z, dist = Math.hypot(dx, dz);
    if (dist < 0.05) { this.speed *= 0.8; return; }
    let ux = dx / dist, uz = dz / dist;
    if (this.sidestep > 0) {
      this.sidestep -= dt;
      const ax = ux - uz * 1.6, az = uz + ux * 1.6, al = Math.hypot(ax, az);
      ux = ax / al; uz = az / al;
    }
    const dy = wrapAngle(Math.atan2(ux, uz) - this.yaw);
    const step = dy * Math.min(1, dt * (want > 1.5 ? 7 : 4));
    this.yaw += step; this.yawRate = step / Math.max(dt, 1e-4);
    const align = Math.max(0.2, Math.cos(dy));
    this.speed += (want * align - this.speed) * Math.min(1, dt * (want > 1.5 ? 5 : 3));
    const bx = this.pos.x, bz = this.pos.z;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const p = { x: this.pos.x + fx * this.speed * dt, y: this.pos.y, z: this.pos.z + fz * this.speed * dt };
    if (this.pos.y > 0.1) {
      const [g] = world.ground(p.x, p.z, this.pos.y, 0.05, 0.05);
      if (g < this.pos.y - 0.1) { this.speed = 0; return; }
    }
    world.resolve(p, this.radius, this.height, 0.07);
    const q = this._q;
    for (let k = 1; k < CAT_PROBES.length; k++) {
      const off = CAT_PROBES[k];
      q.x = p.x + fx * off; q.y = p.y; q.z = p.z + fz * off;
      const qx = q.x, qz = q.z;
      world.resolve(q, this.radius * 0.75, this.height, 0.07);
      p.x += q.x - qx; p.z += q.z - qz;
    }
    this.pos.x = p.x; this.pos.z = p.z;
    const moved = Math.hypot(this.pos.x - bx, this.pos.z - bz);
    if (this.speed > 0.2 && moved < this.speed * dt * 0.3) this.stuckT += dt; else this.stuckT = Math.max(0, this.stuckT - dt);
    if (this.stuckT > 0.5) { this.sidestep = 0.8; this.stuckT = 0; }
  }

  pose() {
    const p = { speed: this.speed, turn: this.yawRate, crouch: 0, sit: 0, lie: 0, leap: 0, headYaw: 0, headPitch: 0, alert: 0, eyesClosed: 0, wiggle: 0, reach: 0 };
    switch (this.state) {
      case 'sleeping': p.lie = 1; p.eyesClosed = 1; break;
      case 'waking': p.lie = Math.max(0, 1 - this.stateT); p.eyesClosed = 0.5; p.alert = 0.3; break;
      case 'sit': case 'groom': p.sit = 1; p.headPitch = this.state === 'groom' ? -0.8 : 0.1; break;
      case 'stalk': p.crouch = 0.75; p.alert = 1; break;
      case 'windup': p.crouch = 1; p.alert = 1; p.wiggle = 1; break;
      case 'leap': case 'hop': p.leap = 1; p.alert = 1; break;
      case 'chase': p.alert = 1; p.crouch = 0.15; break;
      case 'waitHide': p.crouch = 0.8; p.alert = 0.8; p.reach = this.reachT > 2.1 ? 1 : 0; break;
      case 'investigate': p.alert = 0.5; break;
    }
    return p;
  }
}
