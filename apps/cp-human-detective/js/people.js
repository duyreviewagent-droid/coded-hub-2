// People in the house: the detective you control (the HUMAN locomotion: walk/run blend with planted feet,
// captured jumps, turning steps) and the suspects (captured idles, sitting, talking; heads that follow you;
// blinking; lips that move when they speak). The victim is posed with a captured fall.
import * as THREE from 'three';
import { retarget, analyse, boneMap } from './rig.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const UP = new THREE.Vector3(0, 1, 0), tq = new THREE.Quaternion(), tq2 = new THREE.Quaternion();

export function addTurn(bone, axis, a) {
  if (!bone || Math.abs(a) < 1e-4) return;
  bone.parent.updateWorldMatrix(true, false);
  bone.getWorldQuaternion(tq);
  tq2.setFromAxisAngle(axis, a); tq.premultiply(tq2);
  bone.parent.getWorldQuaternion(tq2).invert();
  bone.quaternion.copy(tq2.multiply(tq));
}

export function prepModel(root) {
  const morphs = [];
  root.traverse(o => {
    if (o.isMesh) {
      o.castShadow = true; o.receiveShadow = true; o.frustumCulled = false;
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) if (m) { m.envMapIntensity = 0.6; if (m.map) m.map.anisotropy = 8; }
      if (o.morphTargetDictionary) morphs.push(o);
    }
  });
  return morphs;
}
function setMorph(morphs, names, v) {
  for (const m of morphs) for (const n of names) { const i = m.morphTargetDictionary[n]; if (i !== undefined) m.morphTargetInfluences[i] = v; }
}
// shift every clip's hips so the feet stand on the floor, judged from one reference standing clip
function groundClips(root, clips, refName) {
  const B = boneMap(root); root.updateMatrixWorld(true);
  const restFootY = B.LeftFoot.getWorldPosition(new THREE.Vector3()).y;
  const a = analyse(root, clips[refName], restFootY);
  for (const c of Object.values(clips)) {
    const tr = c.tracks.find(t => t.name.endsWith('.position')); if (!tr) continue;
    for (let i = 1; i < tr.values.length; i += 3) tr.values[i] -= a.floorErr;
  }
}

// ======================================================================= the detective
export class Detective {
  constructor(body, motion, moves, scene) {
    const root = this.root = body.scene;
    this.morphs = prepModel(root);
    const B = this.B = boneMap(root);
    root.updateMatrixWorld(true);
    const restFootY = B.LeftFoot.getWorldPosition(new THREE.Vector3()).y;
    const clips = retarget(motion.scene, motion.animations.filter(a => ['idle', 'walk', 'run'].includes(a.name)), root);
    const info = this.info = {};
    for (const n of ['idle', 'walk', 'run']) {
      info[n] = analyse(root, clips[n], restFootY);
      const tr = clips[n].tracks.find(t => t.name.endsWith('.position'));
      for (let i = 1; i < tr.values.length; i += 3) tr.values[i] -= info[n].floorErr;
      const x0 = tr.values[0], z0 = tr.values[2];
      for (let i = 0; i < tr.values.length; i += 3) { tr.values[i] = x0; tr.values[i + 2] = z0; }
    }
    const jw = ['Idle_A', 'Jump_Start', 'Jump_air', 'Jump_Land'];
    const jc = retarget(moves.scene, moves.animations.filter(a => jw.includes(a.name)), root);
    {
      const ref = clips.idle.tracks.find(t => t.name.endsWith('.position')).values;
      const ja = analyse(root, jc.Idle_A, restFootY);
      const iv = jc.Idle_A.tracks.find(t => t.name.endsWith('.position')).values;
      const dx = ref[0] - iv[0], dy = -ja.floorErr, dz = ref[2] - iv[2];
      for (const n of jw) { const tr = jc[n].tracks.find(t => t.name.endsWith('.position')); for (let i = 0; i < tr.values.length; i += 3) { tr.values[i] += dx; tr.values[i + 1] += dy; tr.values[i + 2] += dz; } }
    }
    this.pivot = new THREE.Group(); this.pivot.add(root); scene.add(this.pivot);
    const mixer = this.mixer = new THREE.AnimationMixer(root);
    const A = this.A = {};
    for (const [n, c] of [['idle', clips.idle], ['walk', clips.walk], ['run', clips.run], ['jStart', jc.Jump_Start], ['jAir', jc.Jump_air], ['jLand', jc.Jump_Land]]) { A[n] = mixer.clipAction(c); A[n].play(); A[n].setEffectiveWeight(n === 'idle' ? 1 : 0); }
    mixer.timeScale = 0;
    this.landDur = jc.Jump_Land.duration;
    this.vw = info.walk.speed; this.vr = info.run.speed;
    this.offW = info.walk.strike / info.walk.duration; this.offR = info.run.strike / info.run.duration;
    // state
    this.pos = new THREE.Vector3(); this.floorY = 0; this.yaw = 0; this.speed = 0; this.turnRate = 0; this.lean = 0; this.pitchLean = 0;
    this.phase = 0; this.idleT = 0; this.stamina = 1; this.winded = false; this.exertion = 0;
    this.look = 0; this.glance = 0; this.glanceT = 3; this.idle = 0; this.blink = 0; this.blinkT = 2;
    this.jump = { st: 'ground', t: 0, y: 0, vy: 0, vy0: 3, w: 0, wS: 0, wA: 0, wL: 0, clipS: 0, clipL: 0, runAt: 0 };
    this.jumpReq = false; this.lookAt = null;
    this.left = new THREE.Vector3();
  }
  // inp: null or { a: heading, run: bool }; house: movement queries; onStep(kind, info)
  update(dt, inp, house, onStep) {
    const J = this.jump, vw = this.vw, vr = this.vr;
    let target = 0;
    const wantsRun = inp && inp.run && !this.winded;
    if (inp) { target = wantsRun ? vr : vw; target *= lerp(1, 0.25, smooth(0.9, 2.6, Math.abs(wrapPi(inp.a - this.yaw)))); }
    // jump (captured clips + physics) — see HUMAN
    const runNow = smooth(vw, vr, this.speed), TAKE = 0.23;
    if (this.jumpReq) {
      this.jumpReq = false;
      if (J.st === 'ground' || (J.st === 'land' && J.clipL > 0.45)) { J.st = 'prep'; J.t = 0; J.runAt = runNow; J.dip = lerp(0.2, 0.05, runNow); J.from = lerp(0.025, 0.08, runNow); }
    }
    const airborne = J.st === 'air';
    let jw = 0;
    if (J.st === 'prep') {
      J.t += dt;
      if (J.t < J.dip) { J.clipS = J.from; jw = smooth(0, J.dip, J.t); } else { J.clipS = Math.min(TAKE, J.from + (J.t - J.dip) * (1 + J.runAt * 0.6)); jw = 1; }
      J.wS = jw; J.wA = 0; J.wL = 0;
      if (J.clipS >= TAKE) { J.st = 'air'; J.t = 0; J.vy0 = J.vy = 3.0 + 0.35 * J.runAt; this.stamina = Math.max(0, this.stamina - 0.05); onStep('jump', { run: J.runAt }); }
    } else if (J.st === 'air') {
      J.t += dt; J.vy -= 9.81 * dt; J.y += J.vy * dt;
      const flight = 2 * J.vy0 / 9.81;
      J.clipS = TAKE + clamp(J.t / flight, 0, 1) * (1.3 - TAKE);
      const tg = (J.vy + Math.sqrt(Math.max(0, J.vy * J.vy + 2 * 9.81 * Math.max(0, J.y)))) / 9.81;
      J.wL = 1 - smooth(0, 0.1, tg);
      jw = lerp(lerp(0.75, 0.6, J.runAt), 1, J.wL);
      J.wS = (jw - J.wL) * lerp(0.6, 0.45, J.runAt); J.wA = jw - J.wL - J.wS; J.clipL = 0;
      if (J.y <= 0 && J.vy < 0) {
        const impact = -J.vy; J.y = 0; J.vy = 0; J.st = 'land'; J.t = 0; J.clipL = 0.03;
        J.landW = clamp(0.15 + impact * 0.14, 0.35, 0.95) * (1 - 0.4 * J.runAt);
        this.speed *= lerp(0.55, 0.85, J.runAt); onStep('land', { impact, run: J.runAt });
      }
    } else if (J.st === 'land') {
      J.clipL += dt * lerp(1, 1.5, J.runAt) * (inp ? 1.25 : 1);
      const fade = 1 - smooth(0.4, 0.95, J.clipL);
      jw = lerp(1, J.landW, smooth(0, 0.12, J.clipL)) * fade; J.wS = J.wA = 0; J.wL = jw;
      if (fade <= 0.001) { J.st = 'ground'; jw = 0; }
    }
    J.w = jw;
    const accel = airborne ? 0 : target > this.speed ? (this.speed > vw ? 2.2 : 2.8) : 5;
    const prevSpeed = this.speed;
    this.speed += clamp(target - this.speed, -accel * dt, accel * dt);
    const fwdAcc = (this.speed - prevSpeed) / Math.max(dt, 1e-3);
    const running = smooth(vw, vr, this.speed);
    this.stamina = clamp(this.stamina + (running > 0.5 ? -dt / 14 : dt / (this.speed > 0.3 ? 9 : 6)), 0, 1);
    if (this.stamina <= 0) this.winded = true;
    if (this.winded && this.stamina > 0.35) this.winded = false;
    this.exertion = damp(this.exertion, Math.max(running, (1 - this.stamina) * 0.9), running > 0.5 ? 0.5 : 0.18, dt);
    let turn = 0;
    if (inp) { const maxRate = lerp(4.2, 2.6, smooth(0, vr, this.speed)); turn = clamp(wrapPi(inp.a - this.yaw) * 6, -maxRate, maxRate); }
    if (airborne) turn *= 0.2;
    this.turnRate = damp(this.turnRate, turn, 10, dt);
    this.yaw = wrapPi(this.yaw + this.turnRate * dt);
    // move with walls, furniture and floors
    const ox = this.pos.x, oz = this.pos.z;
    const p = { x: ox + Math.sin(this.yaw) * this.speed * dt, z: oz + Math.cos(this.yaw) * this.speed * dt };
    house.collideCircle(p, this.floorY, 0.27, 'player');
    let fy = house.floorAt(p.x, p.z, this.floorY);
    if (fy === null) { // blocked by a floor edge: slide along one axis
      const a = { x: p.x, z: oz }, b = { x: ox, z: p.z };
      const fa = house.floorAt(a.x, a.z, this.floorY), fb = house.floorAt(b.x, b.z, this.floorY);
      if (fa !== null) { p.x = a.x; p.z = a.z; fy = fa; } else if (fb !== null) { p.x = b.x; p.z = b.z; fy = fb; } else { p.x = ox; p.z = oz; fy = this.floorY; }
    }
    const moved = Math.hypot(p.x - ox, p.z - oz);
    if (dt > 0 && this.speed > 0.2 && moved < this.speed * dt * 0.3) this.speed = Math.max(0.2, this.speed * 0.9);   // walking into a wall: slow, don't moonwalk
    this.pos.x = p.x; this.pos.z = p.z;
    this.floorY = damp(this.floorY, fy, 18, dt); if (Math.abs(this.floorY - fy) < 0.002) this.floorY = fy;
    this.pos.y = this.floorY;
    this.lean = damp(this.lean, clamp(-this.turnRate * this.speed * 0.035, -0.16, 0.16), 6, dt);
    this.pitchLean = damp(this.pitchLean, (clamp(airborne ? 0 : fwdAcc * 0.018, -0.05, 0.07) + running * 0.03) * (1 - J.w), 8, dt);
    this.pivot.position.set(this.pos.x, this.floorY + J.y, this.pos.z);
    this.pivot.rotation.set(this.pitchLean, this.yaw, this.lean, 'YXZ');
    // locomotion blend
    const s = Math.max(this.speed, airborne ? 0 : Math.min(Math.abs(this.turnRate) * 0.32, 0.8));
    const Lw = vw * this.info.walk.duration, Lr = vr * this.info.run.duration;
    let wi, ww, wr, cyc;
    if (s <= vw) { const a = smooth(0, vw * 0.6, s); wi = 1 - a; ww = a; wr = 0; cyc = Lw; }
    else { const b = clamp((s - vw) / (vr - vw), 0, 1); wi = 0; ww = 1 - b; wr = b; cyc = lerp(Lw, Lr, b); }
    const rate = airborne ? 0 : (wi < 0.98 ? Math.max(s, 0.45) : s) / cyc;
    const prevPhase = this.phase;
    this.phase = (this.phase + rate * dt) % 1;
    const A = this.A;
    A.walk.time = ((this.phase + this.offW) % 1) * this.info.walk.duration;
    A.run.time = ((this.phase + this.offR) % 1) * this.info.run.duration;
    this.idleT += dt * (1 + this.exertion * 0.6); A.idle.time = this.idleT % this.info.idle.duration;
    const lw = 1 - J.w;
    A.idle.setEffectiveWeight(wi * lw); A.walk.setEffectiveWeight(ww * lw); A.run.setEffectiveWeight(wr * lw);
    A.jStart.time = Math.min(J.clipS, A.jStart.getClip().duration - 0.001); A.jStart.setEffectiveWeight(J.wS);
    A.jAir.time = (J.t * 0.8) % A.jAir.getClip().duration; A.jAir.setEffectiveWeight(J.wA);
    A.jLand.time = Math.min(J.clipL, this.landDur - 0.001); A.jLand.setEffectiveWeight(J.wL);
    this.mixer.update(0);
    // footsteps
    const crossed = q => (prevPhase < q && this.phase >= q) || (prevPhase > this.phase && (q === 0 ? true : this.phase >= q));
    if (1 - wi > 0.25 && J.w < 0.5) for (const [q, side] of [[0.02, -1], [0.52, 1]]) if (crossed(q)) onStep('step', { speed: s, run: running, side });
    if (!airborne && J.st !== 'land' && prevSpeed > 0.5 && this.speed <= 0.5 && target === 0) onStep('step', { speed: 0.6, run: 0, side: 0, soft: true });
    // head
    this.idle = inp ? 0 : this.idle + dt;
    this.glanceT -= dt;
    if (this.glanceT <= 0) { this.glance = this.idle > 3 ? (Math.random() - 0.5) * 1.3 : 0; this.glanceT = 2.5 + Math.random() * 4; }
    let lookTarget = inp ? clamp(wrapPi(inp.a - this.yaw) * 0.6, -0.7, 0.7) : this.glance;
    if (this.lookAt) lookTarget = clamp(wrapPi(Math.atan2(this.lookAt.x - this.pos.x, this.lookAt.z - this.pos.z) - this.yaw), -1.0, 1.0);
    this.look = damp(this.look, lookTarget, 3.5, dt);
    addTurn(this.B.Neck, UP, this.look * 0.4); addTurn(this.B.Head, UP, this.look * 0.6);
    this.left.set(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    addTurn(this.B.Head, this.left, ((ww * 0.06 + wr * 0.1)) * (1 - J.w));
    blinkTick(this, dt);
    return { s, running };
  }
  // stand still facing a direction (talking, examining)
  face(a, dt) { this.yaw = wrapPi(this.yaw + clamp(wrapPi(a - this.yaw), -3 * dt, 3 * dt)); }
}
function blinkTick(o, dt) {
  o.blinkT -= dt;
  if (o.blinkT <= 0) { o.blink = 0.0001; o.blinkT = 1.8 + Math.random() * 4.5; }
  if (o.blink > 0) { o.blink += dt; if (o.blink > 0.16) o.blink = 0; }
  setMorph(o.morphs, ['eyeBlinkLeft', 'eyeBlinkRight', 'eyesClosed'], o.blink > 0 ? Math.sin(o.blink / 0.16 * Math.PI) : 0);
}

// ======================================================================= suspects
const NPC_CLIPS = ['Idle_A', 'Idle_Talking', 'Idle_FoldArms', 'Sitting_Idle', 'Sitting_Talking', 'Sitting_Enter', 'Sitting_Exit', 'Walk', 'Walk_Formal', 'Interact'];
// everyone has their own pace
const PACE = { graves: 0.9, hale: 1.03, leo: 1.1, turner: 1.08, moreau: 0.97, chen: 1.0, vane: 0.92 };
const WALK_RATE = 1.42;   // the captured walk is a slow 0.81 m/s stroll; played 1.42x it's a natural indoor pace
// done once per model at load time (slow), so starting a case is instant
export function prepareSuspect(gltf, moves) {
  const root = gltf.scene;
  if (root.parent) root.parent.remove(root);
  root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.updateMatrixWorld(true);
  gltf.userData.morphs ||= prepModel(root);
  if (!gltf.userData.clips) {
    const clips = retarget(moves.scene, moves.animations.filter(a => NPC_CLIPS.includes(a.name)), root);
    groundClips(root, clips, 'Idle_A');
    for (const n of ['Walk', 'Walk_Formal']) {   // keep the walk in place: the code moves the body
      const tr = clips[n].tracks.find(t => t.name.endsWith('.position'));
      const x0 = tr.values[0], z0 = tr.values[2]; for (let i = 0; i < tr.values.length; i += 3) { tr.values[i] = x0; tr.values[i + 2] = z0; }
    }
    const B = boneMap(root); root.updateMatrixWorld(true);
    const a = analyse(root, clips.Walk_Formal, B.LeftFoot.getWorldPosition(new THREE.Vector3()).y);
    gltf.userData.walkSpeed = (a.speed || 0.8) * WALK_RATE;
    gltf.userData.clips = clips;
  }
}
const FWD = (yaw) => [Math.sin(yaw), Math.cos(yaw)];
export class Suspect {
  constructor(gltf, moves, person, spot, scene) {
    this.person = person; this.id = person.id;
    const root = this.root = gltf.scene;
    if (root.parent) root.parent.remove(root);
    root.position.set(0, 0, 0); root.rotation.set(0, 0, 0); root.updateMatrixWorld(true);
    prepareSuspect(gltf, moves);
    this.morphs = gltf.userData.morphs; this.B = boneMap(root);
    const clips = gltf.userData.clips;
    this.pace = PACE[person.id] || 1; this.walkSpeed = gltf.userData.walkSpeed * this.pace;
    this.pivot = new THREE.Group(); this.pivot.add(root); scene.add(this.pivot);
    this.mixer = new THREE.AnimationMixer(root);
    const folds = ['cold', 'formal', 'calm'].includes(person.tone);
    const A = this.A = {};
    const add = (k, n, once) => { const a = this.mixer.clipAction(clips[n]); if (once) { a.setLoop(THREE.LoopOnce, 1); a.clampWhenFinished = true; } a.play(); a.time = once ? 0 : Math.random() * a.getClip().duration; a.setEffectiveWeight(0); A[k] = a; };
    add('idleA', folds ? 'Idle_FoldArms' : 'Idle_A'); add('idleB', folds ? 'Idle_A' : 'Idle_FoldArms');
    add('talk', 'Idle_Talking'); add('sitIdle', 'Sitting_Idle'); add('sitTalk', 'Sitting_Talking');
    add('sitDown', 'Sitting_Enter', true); add('standUp', 'Sitting_Exit', true);
    add('walk', person.tone === 'brash' || person.tone === 'nervous' ? 'Walk' : 'Walk_Formal');
    add('reach', 'Interact', true);   // browsing a shelf, touching the counter
    this.w = Object.fromEntries(Object.keys(A).map(k => [k, 0]));
    this.walkDur = A.walk.getClip().duration;
    this.stance = 0; this.stanceW = 0; this.stanceT = 8 + Math.random() * 14;
    this.glance = 0; this.glanceP = 0; this.glanceT = 2 + Math.random() * 4; this.twist = 0;
    this.talkW = 0; this.look = 0; this.lookP = 0; this.blink = 0; this.blinkT = Math.random() * 3; this.speakT = 0; this.mouth = 0;
    this.headPos = new THREE.Vector3(); this.left = new THREE.Vector3();
    this.lean = 0; this.pitch = 0; this.yawRate = 0; this.prevYaw = 0; this.reachT = 4 + Math.random() * 6; this.reachW = 0;
    this.speed = 0; this.path = null; this.k = 0; this.stuckT = 0; this.lastProgress = 0; this.waitDoor = 0; this.closeAfter = null;
    this.placeAt(spot);
  }
  // put them at a spot without walking (start of a case)
  placeAt(spot) {
    if (this.spot) this.spot.taken = null;
    this.spot = spot; spot.taken = this.id;
    const n = spot.node || { x: spot.x, z: spot.z };
    this.pivot.position.set(n.x, spot.y, n.z); this.yaw = spot.ry; this.pivot.rotation.y = spot.ry;
    this.mode = spot.pose === 'sit' ? 'sit' : 'stand';
    for (const k in this.w) this.w[k] = 0;
    this.w[this.mode === 'sit' ? 'sitIdle' : 'idleA'] = 1;
    this.stayT = 6 + Math.random() * 40;
  }
  get pos() { return this.pivot.position; }
  get sit() { return this.mode === 'sit' || this.mode === 'sitDown' || this.mode === 'standUp'; }
  get walking() { return this.mode === 'walk'; }
  // where their body actually is (seated people's hips/knees are in front of the seat point)
  body(out) { this.B.Hips.getWorldPosition(out); if (this.sit) { out.x += Math.sin(this.yaw) * 0.18; out.z += Math.cos(this.yaw) * 0.18; } return out; }
  // head off to another spot in the house
  goTo(spot, house) {
    const r = house.route(this.pos, this.pos.y > 1.8 ? 1 : 0, spot.node);
    if (!r || r.length < 1) return false;
    if (this.spot) this.spot.taken = null;
    this.spot = spot; spot.taken = this.id;
    this.path = r; this.k = 0; this.stuckT = 0; this.repaths = 0;
    if (this.mode === 'sit') { this.mode = 'standUp'; this.A.standUp.reset().play(); this.A.standUp.time = 0; this.leaveSeat = { x: this.pos.x, z: this.pos.z }; }
    else this.mode = 'walk';
    return true;
  }
  setWeights(target, dt, k = 7) {
    let sum = 0;
    for (const n in this.w) { this.w[n] = damp(this.w[n], target[n] || 0, k, dt); sum += this.w[n]; }
    for (const n in this.w) this.A[n].setEffectiveWeight(sum > 0 ? this.w[n] / sum : 0);   // must add to 1
  }
  update(dt, player, talking, speaking, ctx) {
    this.talkW = damp(this.talkW, talking ? 1 : 0, 3, dt);
    const A = this.A, P = this.pivot.position;
    const dx = player.x - P.x, dz = player.z - P.z, d = Math.hypot(dx, dz), toP = Math.atan2(dx, dz);
    this.stanceT -= dt;
    if (this.stanceT <= 0) { this.stance ^= 1; this.stanceT = 10 + Math.random() * 16; }
    this.stanceW = damp(this.stanceW, this.stance, 1.2, dt);
    const T = {};
    const standMix = (k = 1) => { T.idleA = (1 - this.talkW) * (1 - this.stanceW) * k; T.idleB = (1 - this.talkW) * this.stanceW * k; T.talk = this.talkW * k; };
    let fast = 7;

    if (this.mode === 'stand' || this.mode === 'sit') {
      if (!talking) this.stayT -= dt * (d < 2.5 ? 0.3 : 1) / (ctx.stayMul || 1);   // they linger if you're right beside them; difficulty sets the pace
      if (this.stayT <= 0 && !talking && ctx.pickSpot) { const sp = ctx.pickSpot(this); if (sp && this.goTo(sp, ctx.house)) { this.stayT = 1e9; } else this.stayT = 5 + Math.random() * 10; }
    }
    if (this.mode === 'stand') {
      standMix();
      // at a bookshelf or counter they reach out now and then
      if (this.spot.act === 'reach' && !talking) {
        this.reachT -= dt;
        if (this.reachT <= 0 && this.reachW === 0) { A.reach.reset().play(); A.reach.time = 0; this.reachW = 0.001; this.reachT = 7 + Math.random() * 9; }
      }
      if (this.reachW > 0) {
        const dur = A.reach.getClip().duration, t = A.reach.time;
        this.reachW = Math.min(1, smooth(0, 0.35, t)) * (1 - smooth(dur - 0.45, dur, t));
        if (t >= dur - 0.02 || talking) this.reachW = 0;
        T.reach = this.reachW; for (const k of ['idleA', 'idleB', 'talk']) T[k] *= (1 - this.reachW);
      }
      const err = wrapPi(toP - this.yaw);
      let want = this.spot.ry;
      if (talking || (d < 2.2 && Math.abs(err) > 1.15)) want = toP;
      const e2 = wrapPi(want - this.yaw);
      if (Math.abs(e2) > 0.05) this.yaw = wrapPi(this.yaw + clamp(e2, -1.4 * dt, 1.4 * dt));
    } else if (this.mode === 'sit') {
      T.sitIdle = 1 - this.talkW; T.sitTalk = this.talkW;
    } else if (this.mode === 'sitDown') {
      T.sitDown = 1; fast = 14;
      if (A.sitDown.time >= A.sitDown.getClip().duration - 0.02) { this.mode = 'sit'; A.sitIdle.time = 0; this.stayT = 35 + Math.random() * 60; }
    } else if (this.mode === 'standUp') {
      T.standUp = 1; fast = 14;
      if (A.standUp.time >= A.standUp.getClip().duration - 0.02) this.mode = this.path ? 'walk' : 'stand';
    } else if (this.mode === 'turn') {
      const e = wrapPi(this.spot.ry - this.yaw);
      const turn = clamp(e, -2.0 * dt, 2.0 * dt);
      this.yaw = wrapPi(this.yaw + turn);
      // people step their feet round when they turn: the walk cycle runs in proportion to the turn
      const stepK = clamp(Math.abs(e) * 1.4, 0, 1);
      standMix(1 - stepK * 0.55); T.walk = stepK * 0.55;
      A.walk.timeScale = WALK_RATE * this.pace * (0.45 + stepK * 0.35);
      if (Math.abs(e) < 0.05) {
        if (this.spot.pose === 'sit') { this.mode = 'sitDown'; A.sitDown.reset().play(); A.sitDown.time = 0; }
        else { this.mode = 'stand'; this.stayT = 25 + Math.random() * 45; }
      }
    } else if (this.mode === 'walk') {
      this.walkStep(dt, talking, player, toP, ctx);
      const k = clamp(this.speed / this.walkSpeed, 0, 1);
      T.walk = k; standMix(1 - k);
      A.walk.timeScale = WALK_RATE * this.pace * Math.max(0.35, k);
    }
    if (this.mode !== 'walk' && this.mode !== 'turn') A.walk.timeScale = WALK_RATE * this.pace;
    this.setWeights(T, dt, fast);
    // body lean: into turns when walking, a touch forward when setting off, upright when stopping
    this.yawRate = damp(this.yawRate, wrapPi(this.yaw - this.prevYaw) / Math.max(dt, 1e-3), 8, dt); this.prevYaw = this.yaw;
    const walkingK = this.mode === 'walk' ? clamp(this.speed / this.walkSpeed, 0, 1) : 0;
    this.lean = damp(this.lean, clamp(-this.yawRate * this.speed * 0.05, -0.1, 0.1), 6, dt);
    this.pitch = damp(this.pitch, (this.accel || 0) * 0.03 + walkingK * 0.025, 5, dt);
    const prevWalkT = A.walk.time;
    this.mixer.update(dt);
    // footsteps (heel strikes at the start and middle of the captured cycle)
    if (this.w.walk > 0.3 && ctx.onStep) { const t0 = prevWalkT / this.walkDur, t1 = A.walk.time / this.walkDur; for (const q of [0.02, 0.52]) if ((t0 < q && t1 >= q) || (t1 < t0 && (t1 >= q || q > t0))) ctx.onStep(this); }
    this.pivot.rotation.set(this.pitch, this.yaw, this.lean, 'YXZ');

    // head, eyes and shoulders
    const rel = wrapPi(toP - this.yaw);
    const near = d < 6 && Math.abs(player.y - P.y) < 2 && Math.abs(rel) < 1.9;
    this.glanceT -= dt;
    if (this.glanceT <= 0) { this.glanceT = 2.5 + Math.random() * 5; this.glance = Math.random() < 0.35 ? 0 : (Math.random() - 0.5) * 1.4; this.glanceP = (Math.random() - 0.6) * 0.25; }
    const walkingNow = this.mode === 'walk' && this.speed > 0.2;
    const lookAim = near ? clamp(rel, walkingNow ? -0.8 : -1.25, walkingNow ? 0.8 : 1.25) : walkingNow ? 0 : this.glance;
    this.look = damp(this.look, lookAim, near ? 4 : 2, dt);
    this.B.Head.getWorldPosition(this.headPos);
    const pitch = near ? clamp(Math.atan2((player.y + 1.6) - this.headPos.y, Math.max(0.4, d)), -0.4, 0.4) : walkingNow ? -0.08 : this.glanceP;
    this.lookP = damp(this.lookP, pitch, 4, dt);
    this.twist = damp(this.twist, near && this.mode === 'stand' ? clamp(rel, -1.25, 1.25) * 0.3 : 0, 3, dt);
    addTurn(this.B.Spine1, UP, this.twist * 0.5); addTurn(this.B.Spine2, UP, this.twist * 0.5);
    addTurn(this.B.Neck, UP, (this.look - this.twist) * 0.4); addTurn(this.B.Head, UP, (this.look - this.twist) * 0.6);
    this.left.set(Math.cos(this.yaw + this.look), 0, -Math.sin(this.yaw + this.look));
    addTurn(this.B.Head, this.left, -this.lookP * 0.8);
    blinkTick(this, dt);
    if (speaking) {
      this.speakT += dt;
      const lv = ctx.voiceLevel ? ctx.voiceLevel() : -1;
      // a recorded voice drives the jaw from its loudness; the synthesiser fallback gets syllable-sized bursts
      const open = lv >= 0 ? clamp((lv - 0.012) * 7.5, 0, 0.75) : Math.max(0, Math.sin(this.speakT * 13.0) * 0.6 + Math.sin(this.speakT * 7.3) * 0.4) * 0.55;
      this.mouth = damp(this.mouth, open, 22, dt);
    }
    else this.mouth = damp(this.mouth, 0, 10, dt);
    setMorph(this.morphs, ['jawOpen', 'mouthOpen'], this.mouth);
    setMorph(this.morphs, ['viseme_aa'], this.mouth * 0.6);
    setMorph(this.morphs, ['mouthFunnel', 'viseme_O'], this.mouth > 0.25 ? (Math.sin(this.speakT * 5.1) * 0.5 + 0.5) * this.mouth * 0.35 : 0);   // rounder shapes now and then
  }
  // follow the route: open doors on the way, close them behind, walk round people, climb stairs
  walkStep(dt, talking, player, toP, ctx) {
    const P = this.pivot.position, house = ctx.house;
    if (talking) {   // stop and give the detective their attention
      this.speed = damp(this.speed, 0, 8, dt);
      this.yaw = wrapPi(this.yaw + clamp(wrapPi(toP - this.yaw), -2.5 * dt, 2.5 * dt));
      return;
    }
    if (!this.path) { this.mode = 'stand'; return; }
    const step = this.path[this.k], tgt = step.node;
    // a door on the edge we're about to cross: open it first (and remember to shut it again)
    if (step.door && !step.door.open) {
      const dd = Math.hypot(step.door.x - P.x, step.door.z - P.z);
      if (dd < 1.6) { house.toggleDoor(step.door); ctx.onDoor && ctx.onDoor(step.door, true, this); this.closeAfter = { door: step.door, k: this.k }; this.waitDoor = 0.55; }
    }
    if (this.waitDoor > 0) { this.waitDoor -= dt; this.speed = damp(this.speed, 0, 10, dt); return; }
    if (this.closeAfter && this.k > this.closeAfter.k + 0) {
      const dr = this.closeAfter.door, far = Math.hypot(dr.x - P.x, dr.z - P.z) > 1.5;
      const playerNear = Math.hypot(dr.x - player.x, dr.z - player.z) < 1.6;
      if (far && dr.open && !playerNear) { house.toggleDoor(dr); ctx.onDoor && ctx.onDoor(dr, false, this); this.closeAfter = null; }
      else if (far) this.closeAfter = null;
    }
    const last = this.k === this.path.length - 1;
    const ex = tgt.x - P.x, ez = tgt.z - P.z, dist = Math.hypot(ex, ez);
    if (dist < (last ? 0.08 : 0.35)) {
      if (last) { P.x = tgt.x; P.z = tgt.z; this.path = null; this.mode = 'turn'; this.speed = 0; return; }
      this.k++; return;
    }
    const want = Math.atan2(ex, ez);
    const err = wrapPi(want - this.yaw);
    this.yaw = wrapPi(this.yaw + clamp(err, -4 * dt, 4 * dt));
    const turnSlow = lerp(1, 0.25, smooth(0.6, 1.8, Math.abs(err)));
    const arrive = last ? smooth(0.04, 1.5, dist) : 1;
    // someone in the way ahead: ease off and drift to one side, or stop and wait for them
    let avoid = 1, steer = 0;
    for (const o of house.dynamic) {
      if (o.id === this.id || Math.abs(o.y - P.y) > 1.2) continue;
      const ox = o.x - P.x, oz = o.z - P.z, [fx0, fz0] = FWD(this.yaw);
      const along = ox * fx0 + oz * fz0, side = ox * fz0 - oz * fx0;
      if (along > 0 && along < 1.5 && Math.abs(side) < 0.75) {
        const k = 1 - along / 1.5;
        avoid = Math.min(avoid, along < 0.55 && Math.abs(side) < 0.45 ? 0 : 1 - k * 0.6);
        steer += (side > 0 ? -1 : 1) * k * 0.9;
      }
    }
    if (steer) this.yaw = wrapPi(this.yaw + clamp(steer, -1, 1) * 1.5 * dt);
    const target = this.walkSpeed * turnSlow * Math.max(0.2, arrive) * avoid;
    const before = this.speed;
    this.speed += clamp(target - this.speed, -2.2 * dt, 1.4 * dt);
    this.accel = (this.speed - before) / Math.max(dt, 1e-3);
    if (avoid === 0) this.stuckT = Math.max(0, this.stuckT - dt * 0.5);   // waiting politely isn't being stuck
    const [fx, fz] = FWD(this.yaw);
    const p = { x: P.x + fx * this.speed * dt, z: P.z + fz * this.speed * dt };
    // stepping into or out of a seat means going inside the furniture's footprint: no pushing then
    const nearSeat = (last && tgt.seat) || (this.leaveSeat && Math.hypot(P.x - this.leaveSeat.x, P.z - this.leaveSeat.z) < 0.9);
    if (!nearSeat) house.collideCircle(p, P.y, 0.25, this.id); else this.leaveSeat = this.leaveSeat && Math.hypot(P.x - this.leaveSeat.x, P.z - this.leaveSeat.z) < 0.9 ? this.leaveSeat : null;
    const fy = house.floorAt(p.x, p.z, P.y);
    if (fy !== null) { P.x = p.x; P.z = p.z; P.y = damp(P.y, fy, 18, dt); if (Math.abs(P.y - fy) < 0.003) P.y = fy; }
    // stuck (someone in a doorway, the detective in the way): wait, then find another way or another place
    this.stuckT += dt;
    if (this.stuckT > 1.5) {
      const moved = Math.hypot(P.x - (this.lastX ?? P.x), P.z - (this.lastZ ?? P.z));
      this.lastX = P.x; this.lastZ = P.z; this.stuckT = 0;
      if (moved < 0.15 && this.speed > 0.05) {
        if (++this.repaths > 3) { this.path = null; this.mode = 'stand'; this.stayT = 3; return; }
        const r = house.route(P, P.y > 1.8 ? 1 : 0, this.spot.node); if (r) { this.path = r; this.k = 0; }
      }
    }
  }
}

// ======================================================================= the victim
export function poseVictim(gltf, moves, scene, x, z, ry) {
  const root = gltf.scene;
  prepModel(root);
  // a dark evening suit so he can't be mistaken for the detective (hat and hair are one mesh on this model: keep it)
  root.traverse(o => {
    if (!o.isMesh) return;
    const n = o.name + ' ' + (o.material && o.material.name);
    if (/Outfit_(Top|Bottom)/i.test(n)) { o.material = o.material.clone(); o.material.color.setRGB(0.07, 0.07, 0.09); }
    if (/Headwear/i.test(n)) { o.material = o.material.clone(); o.material.color.setRGB(0.25, 0.25, 0.25); }
  });
  const clips = retarget(moves.scene, moves.animations.filter(a => a.name === 'Death_D' || a.name === 'Idle_A'), root);
  groundClips(root, clips, 'Idle_A');
  const pivot = new THREE.Group(); pivot.add(root); scene.add(pivot);
  pivot.position.set(x, 0, z); pivot.rotation.y = ry;
  const mixer = new THREE.AnimationMixer(root);
  const a = mixer.clipAction(clips.Death_D); a.play(); a.clampWhenFinished = true; a.loop = THREE.LoopOnce;
  mixer.setTime(clips.Death_D.duration - 0.01);
  // rest the body on the floor: the lowest bone sits a body-thickness above it
  pivot.updateMatrixWorld(true);
  let minY = 1e9; const v = new THREE.Vector3();
  root.traverse(o => { if (o.isBone && !/End|Toe|eye/i.test(o.name)) minY = Math.min(minY, o.getWorldPosition(v).y); });
  pivot.position.y += 0.085 - minY;
  return { root, pivot, B: boneMap(root) };
}
