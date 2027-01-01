// You. A broken sports car: raycast suspension + a simple tyre model on a Rapier rigid body,
// six things wrong with you, and a few bugs in your own firmware that you can abuse if you find them.
import * as THREE from 'three';
import { SURF } from './course.js';
import { tex } from './world.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const tmpV = V(), tmpQ = new THREE.Quaternion();

export const CAR = {
  mass: 1350,
  wheelR: 0.36, spareR: 0.325,
  hpY: 0.62, L0: 0.37, Lmax: 0.39, Lmin: 0.08,
  k: 30000, cBump: 2600, cReb: 3600,
  gears: [3.15, 2.05, 1.48, 1.12, 0.9], rev: 3.0, final: 3.9, eff: 0.88,
  idle: 850, redline: 7200,
  torque: 470,
};
// wheel hardpoints (model space: forward is -z, left is -x)
const WHEELS = [
  { name: 'wheel_fl', x: -0.84, z: -1.16, front: 1, left: 1 },
  { name: 'wheel_fr', x: 0.83, z: -1.15, front: 1, left: 0 },
  { name: 'wheel_rl', x: -0.82, z: 1.49, front: 0, left: 1 },
  { name: 'wheel_rr', x: 0.82, z: 1.5, front: 0, left: 0 },
];
function torqueCurve(rpm) {   // fraction of peak
  const x = rpm / 1000;
  if (x < 1) return 0.5;
  if (x < 4.8) return 0.5 + (x - 1) / 3.8 * 0.5;
  if (x < 6.2) return 1.0;
  return Math.max(0.3, 1.0 - (x - 6.2) * 0.25);
}

export class Car {
  constructor({ R, physics, world, scene, model }) {
    Object.assign(this, { R, physics, world, scene });
    this.parts = new Set();           // installed fixes
    this.fullyRepaired = false;
    this.group = new THREE.Group(); scene.add(this.group);
    this.setupModel(model);
    this.setupBody();
    this.wheels = WHEELS.map(w => ({ ...w, L: CAR.L0 - 0.11, Lprev: CAR.L0 - 0.11, contact: false, spin: 0, spinV: 0, slip: 0, slide: 0, Fz: 0, surf: 'asphalt', point: V(), normal: V(0, 1, 0), node: this.model.getObjectByName(w.name), base: null }));
    for (const w of this.wheels) w.base = w.node.position.clone();
    // engine + driveline state
    Object.assign(this, {
      rpm: 0, gear: 1, shiftT: 0, engineOn: false, cranking: 0, crankLen: 0, crankOk: false,
      temp: 0.42, overheated: false, stumble: 0, stumbleT: 2 + Math.random() * 3,
      steer: 0, steerTarget: 0, steerDrift: 0, steerLagBuf: [],
      throttle: 0, brake: 0, handbrake: false, reversing: false,
      speed: 0, fwdSpeed: 0, airborne: 0, grounded: 0,
      jack: { out: 0, held: false, armed: false, used: false, airDeploy: false },
      lastE: -9, backfireCD: 0,
      gravityScale: 1,
      events: [],                   // things main.js should react to (sounds, exploits, crashes)
      prevVel: V(), impactAcc: 0, scrape: 0, smoke: 0, steam: 0, misfirePop: 0,
      lights: false, brakeLights: false,
    });
  }

  has(p) { return this.fullyRepaired || this.parts.has(p); }

  setupModel(model) {
    this.model = model;
    this.group.add(model);
    model.traverse(o => {
      if (!o.isMesh) return;
      o.castShadow = true; o.receiveShadow = true;
    });
    // the paint: faded red with rust and dirt, triplanar in car space so it needs no UVs
    const body = model.getObjectByName('body');
    const rust = { d: tex('assets/tex/rust_coarse_01_diff.jpg', true), a: tex('assets/tex/rust_coarse_01_arm.jpg') };
    const paint = new THREE.MeshPhysicalMaterial({ color: 0x8a1b14, metalness: 0.55, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1 });
    this.rust = { value: 1 };
    paint.onBeforeCompile = sh => {
      sh.uniforms.uRust = this.rust; sh.uniforms.tRd = { value: rust.d }; sh.uniforms.tRa = { value: rust.a };
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vOP; varying vec3 vON;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvOP = position; vON = normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
uniform float uRust; uniform sampler2D tRd, tRa; varying vec3 vOP; varying vec3 vON;
float rustMask; vec3 rustCol; float rustRough;
void rustSample(){
  vec3 b = pow(abs(normalize(vON)), vec3(4.0)); b /= b.x + b.y + b.z;
  vec3 p = vOP * 1.6;
  vec3 c = texture2D(tRd, p.zy).rgb * b.x + texture2D(tRd, p.xz).rgb * b.y + texture2D(tRd, p.xy).rgb * b.z;
  vec3 a = texture2D(tRa, p.zy * 0.37).rgb * b.x + texture2D(tRa, p.xz * 0.37).rgb * b.y + texture2D(tRa, p.xy * 0.37).rgb * b.z;
  float n = a.g; // use the rust roughness as a blotch pattern
  float low = smoothstep(0.55, 0.15, vOP.y);                 // dirt + rust climb up from the sills
  rustMask = clamp(smoothstep(0.62, 0.78, n + low * 0.35) * uRust, 0.0, 1.0);
  rustCol = c;
  rustRough = mix(0.5, 0.95, uRust);
}`).replace('#include <map_fragment>', '#include <map_fragment>\nrustSample();\nvec3 faded = mix(diffuseColor.rgb, vec3(0.42, 0.17, 0.13), uRust * 0.6);\nfaded = mix(faded, vec3(0.33, 0.29, 0.24), smoothstep(0.5, 0.1, vOP.y) * uRust * 0.6);\ndiffuseColor.rgb = mix(faded, rustCol * 0.8, rustMask);')
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, rustRough, max(uRust * 0.8, rustMask));')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, 0.1, max(rustMask, uRust * 0.5));')
        .replace('#include <clearcoat_normal_fragment_begin>', '#include <clearcoat_normal_fragment_begin>')
        .replace('material.clearcoat = clearcoat;', 'material.clearcoat = clearcoat * (1.0 - max(rustMask, uRust * 0.85));');
    };
    body.material = paint;
    this.paint = paint;
    const set = (name, fn) => { const o = model.getObjectByName(name); if (o) o.traverse(m => { if (m.isMesh) fn(m); }); };
    set('glass', m => { m.material = new THREE.MeshPhysicalMaterial({ color: 0x222826, metalness: 0.2, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.6, envMapIntensity: 1.5 }); });
    set('lights', m => { m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xfff2d8); m.material.emissiveIntensity = 0; this.headMat = m.material; });
    set('lights_red', m => { m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xff1408); m.material.emissiveIntensity = 0; this.tailMat = m.material; });
    set('brakes', m => { m.material = m.material.clone(); m.material.emissive = new THREE.Color(0xff1408); m.material.emissiveIntensity = 0; this.brakeMat = m.material; });
    set('yellow_trim', m => { m.material = m.material.clone(); m.material.color.set(0x6b5a2a); m.material.roughness = 0.8; });
    set('chrome', m => { m.material = m.material.clone(); m.material.roughness = 0.45; m.material.color.set(0x8c8a86); });
    // contact shadow under the car
    const ao = new THREE.Mesh(new THREE.PlaneGeometry(0.655 * 4, 1.3 * 4), new THREE.MeshBasicMaterial({ map: tex('assets/car/ferrari_ao.png', false, false), blending: THREE.MultiplyBlending, toneMapped: false, transparent: true, premultipliedAlpha: true, depthWrite: false }));
    ao.rotation.x = -Math.PI / 2; ao.position.y = 0.02; ao.renderOrder = 2; model.add(ao);
    // headlights: two spotlights, off until you have a battery
    this.heads = [-0.65, 0.65].map(x => {
      const L = new THREE.SpotLight(0xfff0d6, 0, 70, 0.42, 0.45, 1.4);
      L.position.set(x, 0.72, -2.05); L.target.position.set(x * 1.5, 0.0, -14);
      this.group.add(L); this.group.add(L.target); return L;
    });
    this.heads[0].castShadow = true; this.heads[0].shadow.mapSize.set(512, 512); this.heads[0].shadow.camera.near = 0.5;
    this.tailGlow = new THREE.PointLight(0xff2a10, 0, 6, 2); this.tailGlow.position.set(0, 0.7, 2.4); this.group.add(this.tailGlow);
  }

  setupBody() {
    const R = this.R;
    const d = R.RigidBodyDesc.dynamic().setTranslation(0, 2, 0).setCcdEnabled(true).setLinearDamping(0.02).setAngularDamping(0.25).setCanSleep(false);
    this.body = this.physics.createRigidBody(d);
    this.body.setAdditionalMassProperties(CAR.mass, { x: 0, y: 0.47, z: 0.08 }, { x: 2400, y: 2700, z: 560 }, { x: 0, y: 0, z: 0, w: 1 }, true);
    const lower = R.ColliderDesc.cuboid(0.93, 0.24, 2.18).setTranslation(0, 0.54, 0.05).setDensity(0).setFriction(0.35).setRestitution(0.05);
    const cabin = R.ColliderDesc.cuboid(0.68, 0.2, 0.95).setTranslation(0, 0.96, 0.25).setDensity(0).setFriction(0.35).setRestitution(0.05);
    const nose = R.ColliderDesc.roundCuboid(0.8, 0.1, 0.25, 0.08).setTranslation(0, 0.42, -2.0).setDensity(0).setFriction(0.3);
    this.colliders = [lower, cabin, nose].map(c => this.physics.createCollider(c, this.body));
  }

  place(x, y, z, yaw, vel = null) {
    const q = new THREE.Quaternion().setFromAxisAngle(V(0, 1, 0), yaw);
    this.body.setTranslation({ x, y, z }, true);
    this.body.setRotation({ x: q.x, y: q.y, z: q.z, w: q.w }, true);
    this.body.setLinvel(vel ? { x: vel.x, y: vel.y, z: vel.z } : { x: 0, y: 0, z: 0 }, true);
    this.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    this.prevVel.set(vel?.x || 0, vel?.y || 0, vel?.z || 0);
    for (const w of this.wheels) { w.L = w.Lprev = CAR.L0 - 0.11; }
    this.impactAcc = 0;
    this.syncVisual(0);
  }
  yaw() { const q = this.body.rotation(); const f = V(0, 0, -1).applyQuaternion(tmpQ.set(q.x, q.y, q.z, q.w)); return Math.atan2(-f.x, -f.z); }
  pos() { const t = this.body.translation(); return V(t.x, t.y, t.z); }
  quat() { const q = this.body.rotation(); return new THREE.Quaternion(q.x, q.y, q.z, q.w); }

  /** Ignition: E. Turns a running engine off; cranks a dead one. Two quick taps at high revs = backfire (a bug). */
  pressE(now) {
    const quick = now - this.lastE < 0.32;
    this.lastE = now;
    if (this.engineOn) {
      this.engineOn = false;
      this.offRpm = this.rpm;
      this.events.push({ t: 'ignitionOff' });
      return;
    }
    // the bug: if the engine is still spinning above 5500 rpm, the ECU skips the crank and dumps fuel into a hot exhaust
    if (quick && this.offRpm > 5500 && this.rpm > 4000 && this.backfireCD <= 0 && this.wantThrottle > 0.5 && !this.overheated) {
      this.engineOn = true; this.backfireCD = 3.5;
      const f = this.forward(); const m = CAR.mass * 9.5;
      this.body.applyImpulse({ x: f.x * m, y: f.y * m + 1200, z: f.z * m }, true);
      this.events.push({ t: 'backfire' }, { t: 'exploit', id: 'backfire' });
      return;
    }
    if (this.cranking > 0) return;
    this.cranking = 0.001;
    const batt = this.has('battery');
    this.crankLen = batt ? 0.35 : 0.6;      // always catches: the game is about fixing, not waiting
    this.crankOk = true;
    this.events.push({ t: 'crank', len: this.crankLen, ok: this.crankOk });
  }

  forward() { return V(0, 0, -1).applyQuaternion(this.quat()); }
  up() { return V(0, 1, 0).applyQuaternion(this.quat()); }

  /** One physics substep. inp: {throttle, brake, steer (-1 left..1 right), handbrake, jack} */
  step(dt, inp, now) {
    const body = this.body, R = this.R;
    const q = this.quat(), t = body.translation(), pos = V(t.x, t.y, t.z);
    const lv = body.linvel(), av = body.angvel();
    const vel = V(lv.x, lv.y, lv.z), angv = V(av.x, av.y, av.z);
    const com = body.worldCom(); const comV = V(com.x, com.y, com.z);
    const up = V(0, 1, 0).applyQuaternion(q), fwd = V(0, 0, -1).applyQuaternion(q), right = V(1, 0, 0).applyQuaternion(q);
    this.speed = vel.length(); this.fwdSpeed = vel.dot(fwd);
    body.resetForces(true); body.resetTorques(true);

    // ── steering: a healthy rack follows you, a broken one lags, has play and wanders ──
    const spd = Math.abs(this.fwdSpeed);
    const maxSteer = (32 - Math.min(22, spd * 0.85)) * Math.PI / 180;
    let s = inp.steer;
    if (!this.has('steering')) {
      this.steerLagBuf.push(s); if (this.steerLagBuf.length > 22) s = this.steerLagBuf.shift(); else s = 0;
      s = Math.abs(s) < 0.22 ? 0 : (s - Math.sign(s) * 0.22) / 0.78;
      this.steerDrift += (Math.random() - 0.5) * dt * 1.6 - this.steerDrift * dt * 0.5;
      this.steerDrift = Math.max(-0.09, Math.min(0.09, this.steerDrift));
    } else this.steerDrift *= 0.9;
    let target = s * maxSteer + this.steerDrift;
    if (!this.has('tire')) target -= 0.035;                 // the spare pulls you left
    const rate = this.has('steering') ? 3.2 : 1.3;
    this.steer += Math.max(-rate * dt, Math.min(rate * dt, target - this.steer));

    // ── engine ──
    this.updateEngine(dt, inp, now);
    const gearRatio = this.reversing ? -CAR.rev : CAR.gears[this.gear - 1];
    let engT = 0;
    if (this.engineOn && this.shiftT <= 0) {
      const oilF = (this.has('oil') ? 1 : 0.63) * (this.overheated ? 0.5 : 1);
      let cut = 1;
      if (this.stumble > 0) cut = 0.18 + Math.random() * 0.25;
      if (this.rpm > CAR.redline) cut = 0;
      engT = this.throttle * CAR.torque * torqueCurve(this.rpm) * oilF * cut;
    }
    let driveF = engT * gearRatio * CAR.final * CAR.eff / CAR.wheelR;   // total at the rear axle
    // engine braking opposes the way you are rolling
    if (this.engineOn) driveF -= (1 - this.throttle) * 30 * (this.rpm / 3000) * Math.abs(gearRatio) * CAR.final / CAR.wheelR * Math.max(-1, Math.min(1, this.fwdSpeed / 2));

    // brakes
    const brakeMax = this.has('brakes') ? 15500 : 3600;
    const brakeF = this.brake * brakeMax;

    // ── wheels ──
    let contacts = 0, spinAcc = 0;
    const ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: -up.x, y: -up.y, z: -up.z });
    for (const w of this.wheels) {
      const r = (w.front && w.left && !this.has('tire')) ? CAR.spareR : CAR.wheelR;
      const hp = V(w.x, CAR.hpY, w.z).applyQuaternion(q).add(pos);
      ray.origin = { x: hp.x, y: hp.y, z: hp.z };
      const hit = this.physics.castRayAndGetNormal(ray, CAR.Lmax + r, true, undefined, undefined, undefined, body);
      w.Lprev = w.L;
      if (!hit) { w.contact = false; w.L = Math.min(CAR.Lmax, w.L + dt * 3); w.Fz = 0; continue; }
      const toi = hit.timeOfImpact;
      w.L = Math.max(CAR.Lmin * 0.5, toi - r);
      w.contact = true; contacts++;
      const n = V(hit.normal.x, hit.normal.y, hit.normal.z);
      const cp = hp.clone().addScaledVector(up, -toi);
      w.point.copy(cp); w.normal.copy(n);
      w.surf = this.world.surfOf.get(hit.collider.handle) || 'terrain';
      // suspension
      const comp = CAR.L0 - w.L, rateL = (w.Lprev - w.L) / dt;
      let Fs = CAR.k * comp + (rateL > 0 ? CAR.cBump : CAR.cReb) * rateL;
      if (w.L < CAR.Lmin) Fs += (CAR.Lmin - w.L) * 400000;     // bump stop
      Fs = Math.max(0, Fs) * Math.max(0, up.dot(n));
      w.Fz = Fs;
      // tyre frame on the contact plane
      const steerA = w.front ? this.steer : 0;
      const wf = fwd.clone().applyAxisAngle(up, -steerA);
      const f = wf.addScaledVector(n, -wf.dot(n)).normalize();
      const side = V().crossVectors(n, f).normalize();          // points left
      const rel = cp.clone().sub(comV);
      const vAt = V().crossVectors(angv, rel).add(vel);
      const vLong = vAt.dot(f), vLat = vAt.dot(side);
      let mu = (SURF[w.surf]?.mu ?? 0.6);
      if (w.front && w.left && !this.has('tire')) mu *= 0.72;
      const Fmax = mu * Fs * 1.05;
      // longitudinal
      let Fx = 0;
      if (!w.front) Fx += driveF / 2;
      const rollRes = 0.012 * Fs;
      Fx -= Math.sign(vLong) * Math.min(Math.abs(vLong) * 400, rollRes);
      let bf = brakeF * (w.front ? 0.6 : 0.4);
      if (!this.engineOn && this.cranking <= 0 && !w.front) bf += 3000;      // engine off = in Park
      const lockRear = inp.handbrake && !w.front;
      if (lockRear) bf = Math.max(bf, 9000);
      if (bf > 0) Fx -= Math.max(-bf, Math.min(bf, vLong * CAR.mass * 0.25 / dt));
      // lateral: cancel sideways motion, capped by grip; sliding grip is lower than static
      const mShare = CAR.mass * 0.25;
      let Fy = -vLat * mShare / dt * 0.45;
      const sliding = Math.abs(vLat) > 1.6 || lockRear;
      const latCap = Fmax * (sliding ? 0.82 : 1) * (lockRear ? 0.55 : 1);
      // the spare wobbles
      if (w.front && w.left && !this.has('tire')) Fy += Math.sin(w.spin * 1.0) * Math.min(1, spd / 8) * 420;
      // friction circle
      let F = Math.hypot(Fx, Fy);
      w.slide = 0;
      if (F > Fmax && F > 0) {
        const k = Fmax / F;
        if (!w.front && Math.abs(driveF / 2) > Fmax * 0.95) spinAcc += Math.abs(driveF / 2) / Fmax - 0.9;
        w.slide = Math.min(1, (F - Fmax) / Fmax + Math.abs(vLat) * 0.1);
        Fx *= k; Fy *= k;
      }
      Fy = Math.max(-latCap, Math.min(latCap, Fy));
      w.slip = Math.max(Math.abs(vLat) > 1.2 ? Math.min(1, (Math.abs(vLat) - 1.2) / 5) : 0, lockRear && Math.abs(vLong) > 2 ? 0.7 : 0, w.slide * 0.6);
      // apply: suspension along the strut, tyre forces at the contact patch (lifted a bit, like a roll centre)
      const app = cp.clone().addScaledVector(up, 0.18);
      const Fv = V().addScaledVector(up, Fs).addScaledVector(f, Fx).addScaledVector(side, Fy);
      body.addForceAtPoint({ x: Fv.x, y: Fv.y, z: Fv.z }, { x: app.x, y: app.y, z: app.z }, true);
      // wheel spin for visuals
      const free = vLong / r;
      w.spinV = (!w.front && this.spinning > 0.2 && this.throttle > 0.5) ? free + Math.sign(gearRatio || 1) * 30 * this.spinning : free;
      if (lockRear || (bf > 0 && Math.abs(vLong) < 0.3)) w.spinV = 0;
    }
    this.spinning = Math.min(1, spinAcc);
    this.grounded = contacts;
    this.airborne = contacts === 0 ? this.airborne + dt : 0;

    // ── the jack (J): lifts a stopped car. Its "stopped" check only looks at horizontal speed. ──
    this.stepJack(dt, inp, pos, up, vel);

    // aero drag + gravity scale (the radio bug)
    const drag = 0.42 * this.speed;
    body.addForce({ x: -vel.x * drag, y: -vel.y * drag, z: -vel.z * drag }, true);
    if (this.gravityScale !== 1) body.addForce({ x: 0, y: (1 - this.gravityScale) * 9.81 * CAR.mass, z: 0 }, true);
    // crosswind on the ridge (set by main)
    if (this.wind) body.addForce({ x: this.wind.x, y: 0, z: this.wind.z }, true);
  }

  updateEngine(dt, inp, now) {
    this.updateTemp(dt);
    const want = inp.throttle, brk = inp.brake;
    this.wantThrottle = want;
    // forward/reverse: S brakes while rolling forward, reverses once (almost) stopped
    if (this.reversing) {
      if (want > 0 && this.fwdSpeed > -1.0) this.reversing = false;
      this.throttle = brk; this.brake = want;
    } else {
      if (brk > 0 && this.fwdSpeed < 0.8 && want === 0) this.reversing = true;
      this.throttle = want; this.brake = brk;
    }
    if (!this.engineOn) this.throttle = 0;
    // cranking
    if (this.cranking > 0) {
      this.cranking += dt;
      this.rpm = 180 + Math.sin(this.cranking * 30) * 60;
      if (this.cranking >= this.crankLen) {
        this.cranking = 0;
        if (this.crankOk) { this.engineOn = true; this.rpm = 1400; this.events.push({ t: 'start' }); }
        else this.events.push({ t: 'crankFail' });
      }
      return;
    }
    if (!this.engineOn) { this.rpm = Math.max(0, this.rpm - dt * 2600); this.backfireCD -= dt; return; }
    this.backfireCD -= dt;
    // gearbox
    const ratio = this.reversing ? CAR.rev : CAR.gears[this.gear - 1];
    const wheelRpm = Math.abs(this.fwdSpeed) / CAR.wheelR * ratio * CAR.final * 60 / (2 * Math.PI);
    let target = this.grounded >= 2
      ? Math.max(wheelRpm, CAR.idle + this.throttle * 2600 * Math.max(0, 1 - wheelRpm / 3500))   // torque converter slip at low speed
      : CAR.idle + this.throttle * 6200;                                                          // wheels in the air: free revving
    target += (this.spinning || 0) * 2400;
    this.rpm += (target - this.rpm) * Math.min(1, dt * (target > this.rpm ? 9 : 6));
    if (this.rpm > CAR.redline + 150) this.rpm = CAR.redline + 150;
    if (this.shiftT > 0) this.shiftT -= dt;
    else if (!this.reversing && this.grounded >= 2) {
      if (this.rpm > 6700 && this.gear < 5) { this.gear++; this.shiftT = 0.28; this.events.push({ t: 'shift' }); }
      else if (wheelRpm < 2600 && this.gear > 1) { this.gear--; this.shiftT = 0.18; this.events.push({ t: 'shift', down: true }); }
    }
    if (this.reversing) this.gear = 1;
    // a dirty engine stumbles, and stumbles can stall it
    if (!this.has('oil')) {
      this.stumbleT -= dt * (0.6 + this.throttle);
      if (this.stumble > 0) {
        this.stumble -= dt;
        if (Math.random() < dt * 7) this.events.push({ t: 'misfire' });
      } else if (this.stumbleT <= 0) {
        this.stumble = 0.25 + Math.random() * 0.6; this.stumbleT = 2.5 + Math.random() * 5;
      }
      if (this.throttle > 0.3 && Math.random() < dt * 0.5) this.events.push({ t: 'misfire' });
    } else this.stumble = 0;
  }
  updateTemp(dt) {
    const heat = this.engineOn ? this.throttle * (0.35 + this.rpm / 7000) * (this.has('coolant') ? 0.0 : 0.045) : 0;
    const cool = (this.has('coolant') ? 0.08 : this.overheated ? 0.09 : this.engineOn ? 0.03 : 0.05) * (1 + Math.abs(this.fwdSpeed) * 0.12) * (this.temp - 0.42);
    this.temp = Math.max(0.42, Math.min(1.02, this.temp + (heat - cool) * dt));
    if (this.has('coolant')) this.temp += (0.48 - this.temp) * dt * 0.3;
    // overheating never shuts you down: it drops into limp mode (less power) until it cools a bit
    if (this.temp >= 1 && !this.overheated) { this.overheated = true; this.events.push({ t: 'overheat' }); }
    if (this.overheated && this.temp < 0.85) this.overheated = false;
  }
  stall(why) {
    if (!this.engineOn) return;
    this.engineOn = false; this.offRpm = 0;
    this.events.push({ t: 'stall', why });
  }

  stepJack(dt, inp, pos, up, vel) {
    const J = this.jack;
    const horiz = Math.hypot(vel.x, vel.z);
    if (inp.jack && !J.held) {
      if (horiz < 0.6) { J.held = true; J.airDeploy = this.grounded === 0; J.armed = J.airDeploy; this.events.push({ t: 'jack' }); }
      else if (!J.warned || performance.now() - J.warned > 1500) { J.warned = performance.now(); this.events.push({ t: 'msg', text: 'Stop first. The jack only works when you are stationary.' }); }
    }
    if (!inp.jack && J.held) { J.held = false; J.armed = false; }
    J.out += ((J.held ? 1 : 0) - J.out) * Math.min(1, dt * 3);
    if (J.out < 0.02) return;
    // jack foot under the middle of the car
    const ext = 0.25 + J.out * 0.5;
    const hp = pos.clone().addScaledVector(up, 0.3);
    const ray = new this.R.Ray({ x: hp.x, y: hp.y, z: hp.z }, { x: -up.x, y: -up.y, z: -up.z });
    const hit = this.physics.castRayAndGetNormal(ray, ext + 0.3, true, undefined, undefined, undefined, this.body);
    if (!hit) return;
    const comp = ext + 0.3 - hit.timeOfImpact;
    if (comp <= 0) return;
    if (J.armed && vel.dot(up) < -2.0) {
      // landed on an armed, fully extended jack: the ratchet slips and the spring dumps everything back into you
      J.armed = false;
      const v = Math.min(24, 10 + -vel.dot(up) * 1.4);
      const m = CAR.mass * (v - vel.y);
      this.body.applyImpulse({ x: 0, y: m, z: 0 }, true);
      this.events.push({ t: 'jackLaunch' }, { t: 'exploit', id: 'jack' });
      return;
    }
    const rate = -vel.dot(up);
    const F = Math.max(0, comp * 90000 + rate * 9000);
    this.body.addForce({ x: up.x * F, y: up.y * F, z: up.z * F }, true);
  }

  /** after the physics step: impacts, scraping */
  afterStep(dt) {
    const lv = this.body.linvel();
    const v = V(lv.x, lv.y, lv.z);
    const dv = v.clone().sub(this.prevVel); dv.y += 9.81 * this.gravityScale * dt;
    const jolt = dv.length();
    this.impactAcc = Math.max(this.impactAcc * Math.exp(-dt * 30), 0) + (jolt > 0.25 ? jolt : 0);
    if (this.impactAcc > 2.2 && !this.impactLatch) {
      this.impactLatch = 0.25;
    }
    if (this.impactLatch) {
      this.impactPeak = Math.max(this.impactPeak || 0, this.impactAcc);
      this.impactLatch -= dt;
      if (this.impactLatch <= 0) { this.events.push({ t: 'impact', v: this.impactPeak }); this.impactLatch = 0; this.impactPeak = 0; }
    }
    this.prevVel.copy(v);
  }

  /** visuals: body transform, wheels, steering wheel, lights */
  syncVisual(dt) {
    const t = this.body.translation(), q = this.body.rotation();
    this.group.position.set(t.x, t.y, t.z); this.group.quaternion.set(q.x, q.y, q.z, q.w);
    for (const w of this.wheels) {
      const spare = w.front && w.left && !this.has('tire');
      const r = spare ? CAR.spareR : CAR.wheelR;
      const L = Math.max(CAR.Lmin * 0.6, Math.min(CAR.Lmax, w.L));
      w.node.position.set(w.base.x, CAR.hpY - L - (spare ? 0 : 0) + (spare ? (CAR.wheelR - CAR.spareR) * 0 : 0), w.base.z);
      w.spin += w.spinV * dt;
      const steer = w.front ? this.steer : 0;
      const wob = spare ? Math.sin(w.spin) * 0.05 : 0;
      w.node.rotation.set(-w.spin, -steer + wob, wob * 0.6, 'YXZ');
      const sc = spare ? r / CAR.wheelR : 1;
      w.node.scale.set(spare ? 0.72 : 1, sc, sc);
      if (spare) w.node.position.y -= (CAR.wheelR - r) * 0;
    }
    const sw = this.model.getObjectByName('steering_wheel');
    if (sw) sw.rotation.z = this.steer * 6 + (this.has('steering') ? 0 : 0.35);
    // lights
    const lit = this.has('battery') && (this.engineOn || this.cranking > 0);
    for (const L of this.heads) L.intensity = lit ? 70 : 0;
    if (this.headMat) this.headMat.emissiveIntensity = lit ? 2.5 : 0;
    const braking = this.brake > 0.1 && this.has('battery');
    if (this.tailMat) this.tailMat.emissiveIntensity = lit ? (braking ? 3 : 0.8) : 0;
    if (this.brakeMat) this.brakeMat.emissiveIntensity = braking ? 3 : 0;
    this.tailGlow.intensity = braking ? 3 : lit ? 0.6 : 0;
  }
}
