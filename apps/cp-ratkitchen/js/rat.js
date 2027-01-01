// A brown rat at life size: lofted skinned body + tail on a bone spine with shell fur, and its physics
// (port of RatModel.swift + Rat.swift). Units: metres, seconds.
import * as THREE from '../three/three.module.js';
import { clampf, mixf, smoothstep, wrapAngle, sphereGeo, capsuleGeo, boxGeo, mesh, node, PI } from './util.js';
import { Tex, Mat, col } from './textures.js';
import { buildLoft, profile } from './loft.js';

const RAT_PROFILE = [
  [-0.090, 0.004, 0.004, 0.034], [-0.084, 0.017, 0.016, 0.034], [-0.074, 0.028, 0.026, 0.036],
  [-0.058, 0.035, 0.032, 0.038], [-0.036, 0.037, 0.034, 0.039], [-0.012, 0.034, 0.033, 0.040],
  [0.012, 0.030, 0.031, 0.041], [0.034, 0.026, 0.028, 0.041], [0.052, 0.020, 0.023, 0.043],
  [0.066, 0.018, 0.020, 0.046], [0.080, 0.0185, 0.019, 0.048], [0.096, 0.016, 0.0155, 0.046],
  [0.112, 0.012, 0.0115, 0.043], [0.126, 0.0085, 0.0085, 0.040], [0.138, 0.005, 0.0055, 0.038],
  [0.146, 0.002, 0.0025, 0.037], [0.149, 0.0003, 0.0003, 0.037],
];
const TAIL_START = -0.086, TAIL_END = -0.27;

export class RatModel {
  constructor() {
    this.node = new THREE.Group();
    this.pitch = node(this.node, [0, 0, -0.03]);
    this.body = node(this.pitch, [0, 0, 0.03]);
    this.rig = node(this.body);
    this.t = 0; this.gait = 0;
    const coat = Mat.pbr(Tex.ratCoat());
    const tailMat = Mat.pbr(Tex.ratTail());
    const pink = Mat.plain(col(0.78, 0.55, 0.52), 0.55);
    const skin = Mat.plain(col(0.45, 0.35, 0.33), 0.6);
    const eye = Mat.plain(col(0.01, 0.005, 0.005), 0.02);
    const whisker = new THREE.LineBasicMaterial({ color: col(0.1, 0.095, 0.09) });
    const tooth = Mat.plain(col(0.85, 0.6, 0.25), 0.3);
    const bone = (parent, at) => { const b = new THREE.Bone(); b.position.set(at[0], at[1], at[2]); parent.add(b); return b; };
    this.hips = bone(this.rig, [0, 0.038, -0.045]);
    this.mid = bone(this.hips, [0, 0.002, 0.04]);
    this.chest = bone(this.mid, [0, 0.001, 0.04]);
    this.neck = bone(this.chest, [0, 0.004, 0.035]);
    this.head = bone(this.neck, [0, 0.004, 0.028]);
    this.tail = [];
    let prev = bone(this.hips, [0, -0.005, -0.04]);
    this.tail.push(prev);
    let tz = -0.085;
    while (tz > TAIL_END + 0.01) { prev = bone(prev, [0, -0.0003, -0.015]); this.tail.push(prev); tz -= 0.015; }
    this.tailYaw = this.tail.map(() => 0);
    const ordered = [...this.tail].reverse().concat([this.hips, this.mid, this.chest, this.neck, this.head]);
    const tailSection = z => {
      const k = (TAIL_START - z) / (TAIL_START - TAIL_END);
      const r = mixf(0.0062, 0.0011, Math.pow(Math.max(0, k), 0.8));
      return { z, rx: r, ry: r, cy: mixf(0.033, 0.031, k) };
    };
    const loft = buildLoft({
      parts: [
        { from: -0.090, to: 0.149, rings: 44, section: profile(RAT_PROFILE), material: coat, vScale: 4, fur: true },
        { from: TAIL_START, to: TAIL_END, rings: 34, section: tailSection, material: tailMat, vScale: 6, fur: false },
      ], bones: ordered, rig: this.rig, seg: 22, bellyFlat: 0.86, furDepth: 0.0034,
    });
    this.skinned = [loft.body, ...loft.shells];

    const cast = m => { m.castShadow = true; return m; };
    cast(mesh(sphereGeo(0.0036, 12), pink, this.head, [0, -0.0085, 0.053]));
    this.earL = new THREE.Object3D(); this.earR = new THREE.Object3D();
    this.whiskersL = new THREE.Object3D(); this.whiskersR = new THREE.Object3D();
    for (const sx of [-1, 1]) {
      mesh(sphereGeo(0.0042, 12), eye, this.head, [sx * 0.0128, 0.004, 0.012]);
      const ear = sx < 0 ? this.earL : this.earR;
      cast(mesh(sphereGeo(1, 12), skin, ear, [0, 0.007, 0], null, [0.0082, 0.0095, 0.0018]));
      ear.position.set(sx * 0.0125, 0.012, -0.004);
      ear.rotation.set(-0.25, sx * 0.55, sx * 0.5);
      this.head.add(ear);
      const w = sx < 0 ? this.whiskersL : this.whiskersR;
      w.position.set(sx * 0.006, -0.008, 0.042);
      this.head.add(w);
      const pts = [];
      for (let i = 0; i < 8; i++) {
        const len = 0.028 + (i % 4) * 0.008, up = (i - 3.5) * 0.1;
        const e = new THREE.Euler(0.35 + up, 0, sx * -1.3);
        const v = new THREE.Vector3(0, len, 0).applyEuler(e);
        pts.push(0, 0, 0, v.x, v.y, v.z);
      }
      const lg = new THREE.BufferGeometry(); lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
      w.add(new THREE.LineSegments(lg, whisker));
    }
    for (const sx of [-0.0012, 0.0012]) mesh(boxGeo(0.0018, 0.004, 0.0012), tooth, this.head, [sx, -0.013, 0.047]);
    this.mouth = node(this.head, [0, -0.014, 0.046]);

    this.legs = []; this.knees = [];
    [[0, -1], [1, 1], [2, -1], [3, 1]].forEach(([i, sx]) => {
      const hind = i >= 2;
      const hip = new THREE.Object3D();
      if (hind) { hip.position.set(sx * 0.021, -0.012, 0.0); this.hips.add(hip); }
      else { hip.position.set(sx * 0.015, -0.016, 0.004); this.chest.add(hip); }
      const knee = node(hip, [0, hind ? -0.016 : -0.008, hind ? 0.006 : 0]);
      const shankLen = hind ? 0.014 : 0.016;
      cast(mesh(capsuleGeo(hind ? 0.004 : 0.0035, shankLen, 8), coat, knee, [0, -shankLen / 2, hind ? -0.004 : 0], [hind ? -0.5 : 0, 0, 0]));
      cast(mesh(sphereGeo(1, 10), pink, knee, [0, -shankLen + 0.002, hind ? 0.006 : 0.003], null, hind ? [0.0048, 0.0018, 0.016] : [0.0036, 0.0016, 0.0055]));
      const toes = hind ? 5 : 4;
      for (let k = 0; k < toes; k++) {
        const spread = (k - (hind ? 2 : 1.5)) * 0.0022;
        mesh(sphereGeo(0.0011, 6), pink, knee, [spread, -shankLen + 0.0015, (hind ? 0.021 : 0.008) - Math.abs(spread) * 0.8]);
      }
      this.legs.push(hip); this.knees.push(knee);
    });
    this.s = { rear: 0, climb: 0, crouch: 0, eat: 0, air: 0, turn: 0 };
  }

  animate(dt, p) {
    this.t += dt;
    const s = this.s, k = Math.min(1, dt * 10);
    s.rear += (p.rear - s.rear) * k;
    s.climb += ((p.climbing ? 1 : 0) - s.climb) * Math.min(1, dt * 14);
    s.crouch += (p.crouch - s.crouch) * k;
    s.eat += ((p.eating ? 1 : 0) - s.eat) * k;
    s.air += ((p.airborne ? 1 : 0) - s.air) * Math.min(1, dt * 12);
    s.turn += (clampf(p.turn, -8, 8) - s.turn) * Math.min(1, dt * 8);
    const freq = 3 + p.speed * 7.5;
    this.gait += dt * freq * (p.speed > 0.02 || (p.climbing && p.speed > 0.01) ? 1 : 0);
    const ph = this.gait * 2 * PI;
    const amp = Math.min(0.9, p.speed * 1.4) + (p.climbing && p.speed > 0.01 ? 0.5 : 0);
    const bound = smoothstep(1.1, 1.8, p.speed);
    this.legs.forEach((leg, i) => {
      const front = i < 2, left = i % 2 === 0;
      const trotOff = (front === left) ? 0 : PI;
      const boundOff = front ? 0 : PI + (left ? 0 : 0.35);
      let swing = Math.sin(ph + mixf(trotOff, boundOff, bound)) * amp;
      if (s.air > 0.5) swing = front ? -0.8 : 0.9;
      if (front && s.eat > 0.1) swing = mixf(swing, -1.5, s.eat);
      if (front && s.rear > 0.1) swing = mixf(swing, -1.1, s.rear);
      if (!front && s.rear > 0.1) swing = mixf(swing, 0.6, s.rear);
      leg.rotation.set(swing, 0, 0);
      const lift = Math.max(0, -Math.sin(ph + mixf(trotOff, boundOff, bound) + 1.2)) * amp;
      this.knees[i].rotation.set(front ? -lift * 0.9 : lift * 0.9, 0, 0);
    });
    this.body.position.set(0, Math.abs(Math.sin(ph)) * 0.0025 * Math.min(1, p.speed * 2) + bound * Math.sin(ph) * 0.004 - s.crouch * 0.01, 0.03);
    this.body.scale.set(1, 1 - s.crouch * 0.18, 1 + s.crouch * 0.05);
    const flight = s.air * clampf(-p.vy * 0.12, -0.35, 0.35) * (1 - s.climb);
    this.pitch.rotation.set(-s.climb * (PI / 2) + flight - s.rear * 0.45 * (1 - s.climb), 0, -s.turn * 0.03);
    this.pitch.position.set(0, s.climb * 0.035, -0.03 * (1 - s.climb));
    const bend = clampf(-s.turn * 0.05, -0.35, 0.35) * (1 - s.climb);
    const flex = bound * Math.sin(ph) * 0.14;
    this.mid.rotation.set(flex - s.rear * 0.2 - s.eat * 0.12, bend * 0.5, 0);
    this.chest.rotation.set(-flex * 0.6 - s.rear * 0.3 - s.eat * 0.3, bend * 0.6, 0);
    const twitch = Math.sin(this.t * 38) * 0.03 + Math.sin(this.t * 17) * 0.02;
    const idle = p.speed < 0.05 ? 1 : 0.3;
    const look = Math.sin(this.t * 0.9) * 0.3 * (p.speed < 0.05 && !p.eating ? 1 : 0);
    this.neck.rotation.set(-s.rear * 0.1 + s.eat * 0.35 + flex * 0.3, bend * 0.7 + look * 0.5, 0);
    const chew = s.eat * Math.sin(this.t * 28) * 0.07;
    this.head.rotation.set(twitch * idle + chew + s.eat * 0.25 + s.rear * 0.75 - (p.sniffing ? 0.25 : 0), bend * 0.8 + look * 0.5, 0);
    this.hips.rotation.set(s.rear * 0.1, -bend * 0.3, 0);
    const whisk = Math.sin(this.t * (p.sniffing ? 55 : 48)) * (p.sniffing ? 0.35 : 0.18) * idle;
    this.whiskersL.rotation.set(0, -whisk, 0);
    this.whiskersR.rotation.set(0, whisk, 0);
    this.earL.rotation.x = -0.25 + Math.sin(this.t * 3.1) * 0.05;
    this.earR.rotation.x = -0.25 + Math.sin(this.t * 2.7 + 1) * 0.05;
    const lift = p.speed > 1.2 ? 0.5 : 0.0;
    this.tail.forEach((sg, i) => {
      const k2 = i / this.tail.length;
      const target = Math.sin(this.t * (2 + p.speed * 4) - i * 0.45) * (0.06 + 0.1 * k2) + s.turn * 0.04 * (0.5 + k2);
      this.tailYaw[i] += (target - this.tailYaw[i]) * Math.min(1, dt * 8);
      let droop;
      if (s.climb > 0.5) droop = i === 0 ? 0.2 : -0.06;
      else if (i === 0) droop = -mixf(0.42, 0.12, lift) - s.rear * 0.9;
      else if (i < 3) droop = mixf(0.14, 0.02, lift) + (i === 1 ? s.rear * 0.5 : 0);
      else droop = 0.01;
      sg.rotation.set(droop, this.tailYaw[i] + (i === 0 ? bend * 0.6 : 0), 0);
    });
  }
}

export const RAT_PROBES = [0, 0.07, 0.12, -0.05];
const PROBE_SCALE = [1, 0.65, 0.35, 0.8];

export class Rat {
  constructor() {
    this.model = new RatModel();
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.grounded = true;
    this.surface = 0;
    this.climbing = null;           // {index, nx, nz}
    this.stamina = 1; this.belly = 0.6;
    this.carrying = null;
    this.yawRate = 0; this.crouch = 0; this.lastLandSpeed = 0; this.stepDist = 0;
    this.radius = 0.034; this.height = 0.058; this.stepUp = 0.022;
    this.events = [];
    this._q = { x: 0, y: 0, z: 0 };
  }
  static get jumpSpeed() { return 3.3; }
  get forward() { return { x: Math.sin(this.yaw), y: 0, z: Math.cos(this.yaw) }; }
  get mouthWorld() {
    if (this.climbing) return { x: this.pos.x, y: this.pos.y + 0.12, z: this.pos.z };
    return { x: this.pos.x + Math.sin(this.yaw) * 0.125, y: this.pos.y + 0.02, z: this.pos.z + Math.cos(this.yaw) * 0.125 };
  }

  step(dt, c, world) {
    const prevYaw = this.yaw;
    if (this.climbing) this.climb(dt, c, world, this.climbing); else this.walk(dt, c, world);
    const d = wrapAngle(this.yaw - prevYaw);
    this.yawRate += (d / Math.max(dt, 1e-4) - this.yawRate) * Math.min(1, dt * 10);
  }

  walk(dt, c, world) {
    const slow = this.carrying ? 0.82 : 1;
    const moving = c.mx !== 0 || c.mz !== 0;
    const dashing = c.dash && this.stamina > 0.02 && moving && !c.creep;
    const top = (c.creep ? 0.3 : dashing ? 2.3 : 1.05) * slow;
    const wx = c.mx * top, wz = c.mz * top;
    const accel = this.grounded ? (dashing ? 11 : 13) : 3;
    let hx = this.vel.x, hz = this.vel.z;
    const dvx = wx - hx, dvz = wz - hz, dl = Math.hypot(dvx, dvz), maxDv = accel * dt;
    if (dl > maxDv) { hx += dvx / dl * maxDv; hz += dvz / dl * maxDv; } else { hx = wx; hz = wz; }
    this.vel.x = hx; this.vel.z = hz;
    if (dashing) this.stamina = Math.max(0, this.stamina - dt * 0.2); else this.stamina = Math.min(1, this.stamina + dt * (this.belly > 0.02 ? 0.14 : 0.03));
    const spd = Math.hypot(hx, hz);
    if (spd > 0.05) this.yaw += wrapAngle(Math.atan2(hx, hz) - this.yaw) * Math.min(1, dt * 14);
    if (c.jump && this.grounded) {
      this.vel.y = Rat.jumpSpeed * (c.creep ? 0.7 : 1);
      this.grounded = false;
      this.events.push({ t: 'jump' });
    }
    if (!this.grounded) this.vel.y -= 9.81 * dt;
    this.pos.addScaledVector(this.vel, dt);
    const p = this.pos;

    const ceil = world.ceiling(p.x, p.z, p.y + 0.005, this.radius * 0.6);
    this.crouch = clampf((p.y + this.height + 0.02 - ceil) / 0.03, 0, 1);
    if (p.y + this.height * (1 - 0.3 * this.crouch) > ceil) {
      if (!this.grounded && this.vel.y > 0) {
        const i = world.ceilingSolid(p.x, p.z, p.y + 0.005, this.radius * 0.6);
        if (i !== null && this.grabLip(world.solids[i], world)) return;
      }
      p.y = ceil - this.height * 0.7;
      if (this.vel.y > 0) this.vel.y = 0;
    }

    const contacts = world.resolve(p, this.radius, this.height * 0.8, this.stepUp);
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const q = this._q;
    for (let k = 1; k < RAT_PROBES.length; k++) {
      const off = RAT_PROBES[k];
      q.x = p.x + fx * off; q.y = p.y; q.z = p.z + fz * off;
      const bx = q.x, bz = q.z;
      const more = world.resolve(q, this.radius * PROBE_SCALE[k], this.height * 0.7, this.stepUp);
      p.x += q.x - bx; p.z += q.z - bz;
      for (const m of more) if (!contacts.some(c2 => c2.index === m.index)) contacts.push(m);
    }
    for (const ct of contacts) {
      const into = this.vel.x * ct.nx + this.vel.z * ct.nz;
      if (into < 0) { this.vel.x -= ct.nx * into; this.vel.z -= ct.nz * into; }
      const s = world.solids[ct.index];
      const pushing = (c.mx * -ct.nx + c.mz * -ct.nz) > 0.55;
      if (s.climbable && !s.round && pushing && p.y < s.hi[1] - 0.04 && (this.grounded || this.vel.y < 1.5)) {
        this.climbing = { index: ct.index, nx: ct.nx, nz: ct.nz };
        this.yaw = Math.atan2(-ct.nx, -ct.nz);
        this.vel.set(0, 0, 0);
        this.grounded = false;
        this.events.push({ t: 'climbStart', s: s.surface });
        return;
      }
    }

    const [g, surf] = world.ground(p.x, p.z, p.y, this.radius * 0.55, this.stepUp + (this.grounded ? 0.02 : 0));
    if (this.grounded) {
      if (g < p.y - 0.03) this.grounded = false;
      else { p.y = g; this.vel.y = 0; this.surface = surf; }
    } else if (p.y <= g && this.vel.y <= 0) {
      this.lastLandSpeed = -this.vel.y;
      p.y = g; this.vel.y = 0; this.grounded = true; this.surface = surf;
      this.events.push({ t: 'land', s: surf, v: this.lastLandSpeed });
    }
    if (this.grounded) {
      this.stepDist += spd * dt;
      const stride = dashing ? 0.07 : 0.045;
      if (this.stepDist > stride) { this.stepDist = 0; this.events.push({ t: 'step', s: surf, k: c.creep ? 0.15 : dashing ? 1 : 0.5 }); }
    }
  }

  climb(dt, c, world, cl) {
    const s = world.solids[cl.index];
    const nx = cl.nx, nz = cl.nz;
    const sx = nz, sz = -nx;
    const tired = this.stamina < 0.02;
    const speed = (c.dash && !tired ? 0.75 : 0.42) * (tired ? 0.4 : 1);
    let up = c.ry * speed;
    if (tired && c.ry <= 0) up = -0.15;
    const lateral = c.rx * speed * 0.6;
    this.stamina = Math.max(0, this.stamina - dt * (c.dash ? 0.14 : 0.05));
    const p = this.pos;
    p.y += up * dt;
    p.x += sx * lateral * dt; p.z += sz * lateral * dt;
    if (Math.abs(nx) > 0.5) { p.x = nx > 0 ? s.hi[0] + 0.012 : s.lo[0] - 0.012; p.z = clampf(p.z, s.lo[2] + 0.004, s.hi[2] - 0.004); }
    else { p.z = nz > 0 ? s.hi[2] + 0.012 : s.lo[2] - 0.012; p.x = clampf(p.x, s.lo[0] + 0.004, s.hi[0] - 0.004); }
    this.yaw = Math.atan2(-nx, -nz);
    this.vel.set(0, up, 0);
    if (Math.abs(up) > 0.05 || Math.abs(lateral) > 0.05) {
      this.stepDist += dt * Math.max(Math.abs(up), Math.abs(lateral));
      if (this.stepDist > 0.04) { this.stepDist = 0; this.events.push({ t: 'climbStep', s: s.surface }); }
    }
    if (p.y >= s.hi[1] - 0.015) {
      let best = null;
      const tryAt = (qx, qz) => {
        const [g] = world.ground(qx, qz, s.hi[1] + 0.01, 0.015, 0.16);
        if (g >= s.hi[1] - 0.02 && !world.blocked({ x: qx, y: g, z: qz }, this.radius * 0.8, this.height * 0.8)) return { x: qx, y: g, z: qz };
        return null;
      };
      for (const off of [0.03, 0.05, 0.07, 0.09, 0.11, 0.13, 0.15]) {
        const r = tryAt(p.x - nx * (off + 0.012), p.z - nz * (off + 0.012));
        if (r && (!best || r.y > best.y + 0.01)) best = r;
      }
      if (!best) {
        outer: for (const side2 of [0.05, -0.05, 0.09, -0.09]) for (const off of [0.05, 0.09]) {
          const r = tryAt(p.x - nx * (off + 0.012) + sx * side2, p.z - nz * (off + 0.012) + sz * side2);
          if (r) { best = r; break outer; }
        }
      }
      if (best) {
        p.set(best.x, best.y, best.z);
        this.climbing = null; this.grounded = true; this.vel.set(0, 0, 0);
        this.events.push({ t: 'mantle' });
        return;
      }
      p.y = s.hi[1] - 0.015;
    }
    const [g, surf] = world.ground(p.x + nx * 0.03, p.z + nz * 0.03, p.y, this.radius * 0.5, 0.01);
    if (p.y <= g + 0.002 && up <= 0) {
      p.x += nx * 0.03; p.z += nz * 0.03; p.y = g;
      this.climbing = null; this.grounded = true; this.surface = surf;
      return;
    }
    if (c.jump) {
      this.climbing = null;
      this.vel.set(nx * 1.3, 1.6, nz * 1.3);
      p.x += nx * 0.02; p.z += nz * 0.02;
      this.yaw = Math.atan2(nx, nz);
      this.grounded = false;
      this.events.push({ t: 'jump' });
    }
  }

  grabLip(s, world) {
    const p = this.pos;
    if (!s.perch || s.hi[1] - p.y >= 0.2) return false;
    const inset = [[p.x - s.lo[0], 1, 0], [s.hi[0] - p.x, -1, 0], [p.z - s.lo[2], 0, 1], [s.hi[2] - p.z, 0, -1]];
    let m = inset[0]; for (const e of inset) if (e[0] < m[0]) m = e;
    const [d, ix, iz] = m;
    if (d >= 0.07) return false;
    const qx = p.x + ix * (0.05 - d + 0.02), qz = p.z + iz * (0.05 - d + 0.02);
    const [g, surf] = world.ground(qx, qz, s.hi[1] + 0.01, 0.015, 0.05);
    if (g < s.hi[1] - 0.01) return false;
    p.set(qx, g, qz);
    this.vel.set(0, 0, 0); this.grounded = true; this.surface = surf;
    this.events.push({ t: 'mantle' });
    return true;
  }
}
