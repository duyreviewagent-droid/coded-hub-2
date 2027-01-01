// Scurry, web port: the game loop, night flow, camera, audio mix and HUD state (port of Game.swift).
import * as THREE from '../three/three.module.js';
import { clampf, mixf, wrapAngle, mergeStatic, RNG, PI } from './util.js';
import { Tex, Mat, col, buildFurMasks, environmentTexture, setAnisotropy, canvasTexture, setBaked, texturesReady, bakeOut } from './textures.js';
import { FUR_LEVELS } from './loft.js';
import { House, Surface } from './world.js';
import { Kitchen } from './kitchen.js';
import { Props, HARD_FOODS } from './props.js';
import { Post } from './post.js';
import { Rat, RAT_PROBES } from './rat.js';
import { Cat, CAT_PROBES } from './cat.js';
import { Human } from './human.js';
import { AudioSystem } from './audio.js';
import { HUD, Input, rgb, IS_TOUCH } from './hud.js';

const Q = new URLSearchParams(location.search);
const qv = k => { const s = Q.get(k); if (!s) return null; const a = s.split(',').map(Number); return a.length === 3 && a.every(isFinite) ? { x: a[0], y: a[1], z: a[2] } : null; };
const qn = k => (Q.has(k) && isFinite(parseFloat(Q.get(k)))) ? parseFloat(Q.get(k)) : null;

// Outside the moon's shadow frustum counts as shadowed: moonlight only ever comes in through windows.
THREE.ShaderChunk.shadowmap_pars_fragment = THREE.ShaderChunk.shadowmap_pars_fragment.replace(
  'float shadowRadius, vec4 shadowCoord ) {\n\t\tfloat shadow = 1.0;',
  'float shadowRadius, vec4 shadowCoord ) {\n\t\tfloat shadow = 0.0;');

const SAVE_KEY = 'scurry.save.v1';
const NOSAVE = Q.has('nosave');
function loadSave() {
  const d = { nights: 0, night: 1, totalStash: 0, bestStash: 0, streak: 0, extraTraps: 0 };
  try { const s = JSON.parse(localStorage.getItem(SAVE_KEY) || 'null'); if (s && typeof s === 'object') Object.assign(d, s); } catch (e) { /* fresh save */ }
  return d;
}
function writeSave(s) { if (NOSAVE) return; try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch (e) { /* storage full / private */ } }

// SceneKit light units -> three.js
const SKD = 2.6 / 800;      // directional / ambient
const SKP = 0.05;           // point / spot (decay 1; SceneKit auto-exposure made these read bright)

const SURF_LOUD = [0.22, 0.12, 0.18, 0.3, 0.03, 0.15, 0.35];       // indexed by Surface
const STEP_SOUND = ['step_hard', 'step_wood', 'step_hard', 'step_metal', 'step_soft', 'step_hard', 'step_card'];

function softDot(size = 64) {
  return canvasTexture(size, size, ctx => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.35, 'rgba(255,255,255,0.55)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, size, size);
  });
}

class Game {
  constructor(renderer, hudCanvas) {
    this.renderer = renderer;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0, 0, 0);
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.006, 30);
    this.hud = new HUD(hudCanvas);
    this.input = new Input(renderer.domElement.parentElement);
    this.audio = new AudioSystem(Q.has('mute'));
    this.input.onGesture = () => { try { this.audio.start(); } catch (e) { console.warn(e); } };

    this.kitchen = new Kitchen();
    this.props = new Props(this.kitchen);
    this.rat = new Rat();
    this.cat = new Cat(this.kitchen.catBed);
    this.human = new Human();
    this.cat.route = (a, b) => House.route(a, b);
    this.save = loadSave();
    this.mode = 'title';
    this.simTime = 0; this.lastSave = 0;
    Object.assign(this, { nightT: 0, minutes: 60, lives: 3, stash: 0, eatenTotal: 0, closeCalls: 0, seenByFamily: false, nextVisit: 150, dawnWarned: false, starveT: 0, respawnT: 0, nightOver: false });
    Object.assign(this, { eatT: 0, sniffT: 0, noise: 0, squeakCD: 0, lastClockMinute: -1, dripT: 0, dripFall: -1, ratSpeedSmooth: 0, inNest: false, hiddenAt: null, ratLight: 0, jumpHeld: false });
    Object.assign(this, { camYaw: PI, camPitch: 0.3, camDist: 0.55, camPos: new THREE.Vector3(-1.8, 0.2, 1.8), lookIdle: 0, firstPerson: false, titleOrbit: 0, shake: 0 });
    this.titleRatPos = new THREE.Vector3(-0.55, 0, -0.8);
    this.camTarget = new THREE.Vector3();
    this.exposure = 3.0;
    this.focus = 0.55; this.fStop = 2.2;   // SCNCamera lens: depth of field follows the rat
    this.setupScene();
    this.startNight();
    this.hud.title = true; this.hud.record = this.recordLine();
  }

  setupScene() {
    const s = this.scene, k = this.kitchen;
    s.add(k.root); s.add(this.props.root); s.add(this.rat.model.node); s.add(this.cat.model.node); s.add(this.human.model.node);
    // every animal / prop receives moon shadows (or the moon would light them through walls)
    for (const n of [this.rat.model.node, this.cat.model.node, this.human.model.node, this.props.root]) n.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
    mergeStatic(k.root, s);
    // lights to three.js units
    k.moon.shadow.camera.left = -3.6; k.moon.shadow.camera.right = 3.6; k.moon.shadow.camera.top = 3.6; k.moon.shadow.camera.bottom = -3.6;
    k.moon.shadow.camera.far = 14;
    k.moon.shadow.camera.updateProjectionMatrix();
    const pt = (l, sk) => { if (!l) return; l.decay = 1; l.intensity = sk * SKP; l.userData.base = sk * SKP; };
    pt(k.hoodLight, 90); pt(k.nightLight, 12); pt(k.tvLight, 38); pt(k.freezerLight, 12); pt(k.hallNightLight, 9);
    for (const l of [k.ceilingLight, k.hallLight, k.fridgeLight]) { l.decay = 1; l.intensity = 0; }
    // environment reflections
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromEquirectangular(environmentTexture()).texture;
    this.scene.environmentIntensity = 0.6;
    pm.dispose();
    // faint short-range fill that travels with the camera, standing in for SceneKit's HDR eye adaptation
    // so the dark-furred rat never reads as a pure silhouette
    this.fill = new THREE.PointLight(col(0.75, 0.8, 1.0), 0.1, 1.0, 1);
    this.camera.add(this.fill);
    s.add(this.camera);
    // appliance clocks
    this.clockCanvas = document.createElement('canvas'); this.clockCanvas.width = 160; this.clockCanvas.height = 64;
    this.clockTex = new THREE.CanvasTexture(this.clockCanvas); this.clockTex.colorSpace = THREE.SRGBColorSpace;
    for (const m of [k.ovenClockMat, k.microClockMat]) { m.map = this.clockTex; m.color.setScalar(1.6); m.needsUpdate = true; }
    // sniff glints
    const dot = softDot();
    this.glints = [];
    for (let i = 0; i < 14; i++) {
      const m = new THREE.SpriteMaterial({ map: dot, color: col(1, 0.85, 0.45).multiplyScalar(2), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 });
      const sp = new THREE.Sprite(m); sp.scale.setScalar(0.035); sp.visible = false; sp.renderOrder = 5;
      s.add(sp); this.glints.push(sp);
    }
    // collider overlay (B)
    this.hitboxRoot = new THREE.Group(); this.hitboxRoot.visible = false; s.add(this.hitboxRoot);
    this.ratHit = new THREE.Group(); this.catHit = new THREE.Group(); this.hitboxBuiltFor = -1;
    // dust motes drifting in the moonbeam
    const N = 260, pos = new Float32Array(N * 3);
    this.dustVel = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      pos[i * 3] = -1.0 + (Math.random() - 0.5) * 1.4; pos[i * 3 + 1] = 1.0 + (Math.random() - 0.5) * 1.6; pos[i * 3 + 2] = -1.6 + (Math.random() - 0.5) * 1.6;
      for (let a = 0; a < 3; a++) this.dustVel[i * 3 + a] = (Math.random() - 0.5) * 0.012;
    }
    const dg = new THREE.BufferGeometry(); dg.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    this.dust = new THREE.Points(dg, new THREE.PointsMaterial({ map: dot, size: 0.003, color: col(0.55, 0.6, 0.75), transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false }));
    this.dust.frustumCulled = false;
    s.add(this.dust);
  }

  // ---------------- night flow ----------------
  startNight() {
    Object.assign(this, { nightT: 0, minutes: 60, lives: 3, stash: 0, eatenTotal: 0, closeCalls: 0, seenByFamily: false, dawnWarned: false, starveT: 0, nightOver: false });
    const r = new RNG(this.save.night * 7919 + 17);
    this.nextVisit = r.range(95, 160) - Math.min(this.save.night, 6) * 6;
    this.props.reset(this.save.night, this.save.extraTraps, this.save.night * 31 + 5);
    this.props.root.traverse(o => { if (o.isMesh) o.receiveShadow = true; });
    this.cat.reset(this.kitchen.catBed, Math.min(1, 0.2 + this.save.night * 0.13));
    this.human.reset();
    this.respawnRat();
    this.rat.belly = 0.55; this.rat.stamina = 1;
    this.camDist = 0.55; this.lastClockMinute = -1;
  }
  respawnRat() {
    if (this.rat.carrying) this.dropCarried(this.rat.pos, true);
    const n = this.kitchen.nest;
    this.rat.pos.set(n.x, 0, n.z - 0.1);
    this.rat.vel.set(0, 0, 0); this.rat.yaw = PI; this.rat.climbing = null; this.rat.grounded = true;
    this.camPos.copy(this.rat.pos).add(new THREE.Vector3(-0.5, 0.2, 0.1));
    this.camYaw = 1.75; this.camPitch = 0.3;
  }
  begin() {
    if (this.mode !== 'title' && this.mode !== 'summary') return;
    if (this.mode === 'summary') this.startNight();
    this.mode = 'playing';
    this.hud.title = false; this.hud.summary = null; this.hud.help = false;
    this.audio.play('blip', 0.6);
    this.hud.showToast(`NIGHT ${this.save.night}`, '1:00 AM · the house is asleep', rgb(1, 0.9, 0.7), 3.5, this.simTime);
  }
  loseLife(why) {
    if (this.mode !== 'playing') return;
    this.lives--;
    this.audio.play('squeal', 0.8); this.audio.play('caught', 0.9);
    this.shake = 1;
    this.mode = 'respawning'; this.respawnT = 0;
    this.hud.showToast(why, this.lives > 0 ? `${this.lives} ${this.lives === 1 ? 'life' : 'lives'} left` : '', rgb(1, 0.5, 0.4), 3, this.simTime);
  }
  endNight(success, reason) {
    if (this.nightOver) return;
    this.nightOver = true;
    this.mode = 'summary';
    const s = this.save, n = s.night;
    s.totalStash += this.stash;
    s.bestStash = Math.max(s.bestStash, this.stash);
    if (success) { s.nights++; s.streak++; } else s.streak = 0;
    s.extraTraps = this.seenByFamily ? Math.min(4, s.extraTraps + 2) : Math.max(0, s.extraTraps - 1);
    s.night++;
    writeSave(s);
    this.hud.flashSaved(this.simTime);
    if (success) this.audio.play('dawn', 0.8);
    const lines = [
      reason,
      `Brought home: ${this.stash}`,
      `Belly filled: ${Math.floor(this.eatenTotal * 100)} %`,
      this.closeCalls > 0 ? `Close calls: ${this.closeCalls}` : 'Not a single close call',
      `Total stash ${s.totalStash}  ·  nights survived ${s.nights}  ·  streak ${s.streak}`,
    ];
    if (this.seenByFamily) lines.push('They saw you. Expect more traps tomorrow.');
    this.hud.summary = { title: success ? `Night ${n} — home safe` : `Night ${n} — a hard night`, lines };
    this.hud.paused = false;
  }
  recordLine() {
    const s = this.save;
    return s.nights === 0 && s.totalStash === 0 ? '' : `Night ${s.night}  ·  nights survived ${s.nights}  ·  total stash ${s.totalStash}  ·  best night ${s.bestStash}`;
  }

  // ---------------- loop ----------------
  frame(dt) {
    dt = Math.min(Math.max(dt, 0), 0.05);
    this.simTime += dt;
    this.handlePresses();
    const { mdx, mdy, scroll } = this.input.takeMouse();
    switch (this.mode) {
      case 'playing': this.simulate(dt); break;
      case 'respawning':
        this.respawnT += dt;
        this.hud.fade = this.respawnT < 0.8 ? this.respawnT / 0.8 : Math.max(0, 1 - (this.respawnT - 1.2) / 0.6);
        if (this.respawnT > 1.0 && this.respawnT - dt <= 1.0) {
          this.respawnRat();
          this.human.reset();
          this.cat.wakeAlarmed(this.kitchen.catWaypoints[0]);
          if (this.lives <= 0) this.endNight(false, 'Too many close shaves. You limp home.');
        }
        if (this.respawnT > 1.8) { this.hud.fade = 0; if (this.mode === 'respawning') this.mode = 'playing'; }
        this.ambientWorld(dt);
        break;
      case 'title': this.titleOrbit += dt * 0.05; this.ambientWorld(dt); break;
      default: break;
    }
    if (this.mode !== 'respawning') this.hud.fade = 0;
    this.updateVisuals(dt);
    this.updateHitboxes();
    this.updateCamera(dt, mdx, mdy, scroll);
    this.updateLights(dt);
    this.updateAudio(dt);
    this.updateHUD();
    if (this.simTime - this.lastSave > 30 && this.mode === 'playing') {
      this.lastSave = this.simTime;
      writeSave(this.save);
      if (!NOSAVE) this.hud.flashSaved(this.simTime);
    }
  }

  handlePresses() {
    for (const k of this.input.drainPresses()) {
      if (k === 'KeyH') { this.hud.help = !this.hud.help; continue; }
      if (k === 'KeyM') { this.audio.music.enabled = !this.audio.music.enabled; this.hud.showToast(this.audio.music.enabled ? 'MUSIC ON' : 'MUSIC OFF', '', '#fff', 1.2, this.simTime); continue; }
      switch (this.mode) {
        case 'title': case 'summary':
          if (k === 'Space' || k === 'Enter') this.begin();
          break;
        case 'playing':
          if (k === 'Escape' || k === 'KeyP') { this.mode = 'paused'; this.hud.paused = true; }
          else if (k === 'KeyF') this.toggleCarry();
          else if (k === 'KeyQ') this.squeak();
          else if (k === 'KeyR') this.sniff();
          else if (k === 'KeyB') this.toggleHitboxes();
          else if (k === 'KeyV') { this.firstPerson = !this.firstPerson; this.hud.showToast(this.firstPerson ? "RAT'S-EYE VIEW" : 'FOLLOW CAM', '', '#fff', 1.2, this.simTime); }
          break;
        case 'paused':
          if (k === 'Escape' || k === 'KeyP') { this.mode = 'playing'; this.hud.paused = false; }
          if (k === 'KeyN') { this.hud.paused = false; this.endNight(false, 'You called it a night early.'); }
          break;
      }
    }
  }
  pause() { if (this.mode === 'playing') { this.mode = 'paused'; this.hud.paused = true; } }

  control(dt) {
    const inp = this.input;
    let rx = 0, ry = 0;
    if (inp.isDown('KeyW')) ry += 1;
    if (inp.isDown('KeyS')) ry -= 1;
    if (inp.isDown('KeyA')) rx -= 1;
    if (inp.isDown('KeyD')) rx += 1;
    rx += inp.joyVec.x; ry += inp.joyVec.y;
    const l = Math.hypot(rx, ry);
    if (l > 1) { rx /= l; ry /= l; }
    const fx = Math.sin(this.camYaw), fz = Math.cos(this.camYaw), sx = -Math.cos(this.camYaw), sz = Math.sin(this.camYaw);
    let mx = fx * ry + sx * rx, mz = fz * ry + sz * rx;
    if (this.firstPerson) {
      mx = Math.sin(this.rat.yaw) * ry; mz = Math.cos(this.rat.yaw) * ry;
      this.rat.yaw += -rx * 3.2 * dt;
    }
    return { mx, mz, rx, ry, dash: inp.shift, creep: inp.isDown('KeyC') || inp.ctrl, jump: inp.isDown('Space') };
  }

  simulate(dt) {
    const rat = this.rat, k = this.kitchen, human = this.human, cat = this.cat;
    this.nightT += dt;
    this.minutes += dt * (270 / 480);
    this.squeakCD -= dt;
    const c = this.control(dt);
    if (c.jump) { if (this.jumpHeld) c.jump = false; else this.jumpHeld = true; } else this.jumpHeld = false;
    const eating = this.input.isDown('KeyE') && rat.grounded && !rat.climbing;
    if (eating) { c.mx = 0; c.mz = 0; c.jump = false; }
    if (this.sniffT > 3.2) { c.mx = 0; c.mz = 0; }
    const n = Math.max(1, Math.ceil(dt / (1 / 150))), h = dt / n;
    for (let i = 0; i < n; i++) { const ci = i > 0 ? { ...c, jump: false } : c; rat.step(h, ci, k.world); }
    this.pushRatOutOfCat();
    const hs = Math.hypot(rat.vel.x, rat.vel.z);
    this.ratSpeedSmooth += (hs - this.ratSpeedSmooth) * Math.min(1, dt * 4);
    this.handleRatEvents(c.creep);

    this.inNest = Math.hypot(rat.pos.x - k.nest.x, rat.pos.z - k.nest.z) < 0.13 && rat.pos.y < 0.02;
    this.hiddenAt = k.hideout(rat.pos);
    this.ratLight = (this.hiddenAt || this.inNest) ? 0 : k.lightLevel({ x: rat.pos.x, y: rat.pos.y + 0.03, z: rat.pos.z }, human.lightsOn, human.fridgeOpen, this.dawn);

    rat.belly = Math.max(0, rat.belly - dt * (0.0011 + (c.dash ? 0.0012 : 0)));
    if (rat.belly <= 0) this.starveT += dt; else this.starveT = 0;
    if (this.starveT > 25) { this.starveT = 0; rat.belly = 0.25; this.loseLife('Too weak from hunger.'); }
    if (this.inNest) rat.stamina = Math.min(1, rat.stamina + dt * 0.25);

    if (eating) this.eat(dt, c.creep); else this.eatT = 0;
    if (this.inNest && rat.carrying) {
      const f = rat.carrying;
      this.stash += f.kind.value;
      this.audio.play('stash', 0.7);
      this.hud.showToast(`+${f.kind.value}`, `${f.kind.name} stashed`, rgb(1, 0.85, 0.5), 2, this.simTime);
      rat.carrying = null;
      this.props.remove(f);
    }
    if (this.sniffT > 0) this.sniffT -= dt;
    this.checkTraps(c.creep);
    this.updateKnockables(dt);

    const groundIdx = k.world.ground(rat.pos.x, rat.pos.z, rat.pos.y + 0.005, 0.02, 0.01)[2];
    cat.update(dt, k.world, k, { ratPos: rat.pos, ratVel: rat.vel, ratLight: this.ratLight, ratHidden: this.hiddenAt, ratInNest: this.inNest, ratGroundSolid: groundIdx });
    this.handleCatEvents();

    if (!human.active && this.nightT > this.nextVisit && this.minutes < 318) {
      human.begin();
      const r = new RNG(Math.floor(this.nightT * 1000));
      this.nextVisit = this.nightT + r.range(120, 200) - Math.min(this.save.night, 6) * 8;
    }
    const visible = human.active && !this.hiddenAt && !this.inNest && k.world.visible(human.eye, { x: rat.pos.x, y: rat.pos.y + 0.04, z: rat.pos.z });
    human.update(dt, k, rat.pos, visible ? this.ratLight : 0, !!this.hiddenAt || this.inNest);
    this.handleHumanEvents();

    if (this.minutes >= 300 && !this.dawnWarned) {
      this.dawnWarned = true;
      this.hud.showToast('5:00 AM', 'Dawn is coming. Get home before the house wakes.', rgb(1, 0.8, 0.55), 4, this.simTime);
      this.audio.play('blip', 0.5);
    }
    if (this.minutes >= 300 && this.inNest && !rat.carrying) this.endNight(true, 'You slipped home as the sky went grey.');
    if (this.minutes >= 330 && !this.inNest) { this.seenByFamily = true; this.endNight(false, 'Morning. The family found you in the kitchen.'); }
    this.noise = Math.max(0, this.noise - dt * 1.2);
  }

  pushRatOutOfCat() {
    const rat = this.rat, cat = this.cat;
    if (rat.climbing || Math.abs(rat.pos.y - cat.pos.y) >= 0.25 || cat.state === 'leap' || cat.state === 'hop') return;
    const f = cat.forward;
    for (const off of CAT_PROBES) {
      const cx = cat.pos.x + f.x * off, cz = cat.pos.z + f.z * off;
      const dx = rat.pos.x - cx, dz = rat.pos.z - cz;
      const need = cat.radius * (off === 0 ? 1 : 0.75) + rat.radius * 0.8;
      const dist = Math.hypot(dx, dz);
      if (dist < need && dist > 1e-4) {
        const nx = dx / dist, nz = dz / dist;
        rat.pos.x = cx + nx * need; rat.pos.z = cz + nz * need;
        const into = rat.vel.x * nx + rat.vel.z * nz;
        if (into < 0) { rat.vel.x -= nx * into; rat.vel.z -= nz * into; }
      }
    }
  }
  get dawn() { return clampf((this.minutes - 290) / 40, 0, 1); }
  ambientWorld(dt) {
    this.cat.update(dt, this.kitchen.world, this.kitchen, { ratPos: new THREE.Vector3(99, 0, 99), ratVel: new THREE.Vector3(), ratLight: 0, ratHidden: 'away', ratInNest: true, ratGroundSolid: null });
    this.cat.events.length = 0;
    this.human.update(dt, this.kitchen, this.rat.pos, 0, true);
    this.human.events.length = 0;
  }
  emitNoise(loud, p) {
    if (loud <= 0.005) return;
    this.noise = Math.max(this.noise, Math.min(1, loud * 1.6));
    this.cat.hear(loud, p);
    if (loud >= 0.85 && !this.human.active && this.minutes < 318) this.nextVisit = Math.min(this.nextVisit, this.nightT + 3);
  }

  handleRatEvents(creep) {
    const rat = this.rat;
    const [vol, pan] = this.spatial(rat.pos, 0.6);
    for (const e of rat.events) {
      switch (e.t) {
        case 'step': this.audio.play(STEP_SOUND[e.s], vol * (0.18 + 0.55 * e.k), pan); this.emitNoise(SURF_LOUD[e.s] * e.k * (creep ? 0.1 : 1), rat.pos); break;
        case 'land':
          this.audio.play('land', vol * Math.min(1, 0.2 + e.v * 0.2), pan);
          this.audio.play(STEP_SOUND[e.s], vol * 0.8, pan);
          this.emitNoise(SURF_LOUD[e.s] * Math.min(1.4, 0.4 + e.v * 0.3), rat.pos);
          break;
        case 'jump': this.audio.play('jump', vol * 0.5, pan); break;
        case 'climbStart': case 'climbStep': this.audio.play('scratch', vol * 0.45, pan); this.emitNoise(0.04, rat.pos); break;
        case 'mantle': this.audio.play('scratch', vol * 0.6, pan); break;
      }
    }
    rat.events.length = 0;
  }

  nearestFood(maxDist = 1) {
    const m = this.rat.mouthWorld;
    let best = null, bd = maxDist;
    for (const f of this.props.foods) {
      if (f.gone || f.carried) continue;
      const d = Math.hypot(m.x - f.pos.x, m.z - f.pos.z);
      if (d < f.kind.reach + 0.03 && d < bd && Math.abs(f.pos.y - this.rat.pos.y) < 0.06) { best = f; bd = d; }
    }
    return best;
  }
  eat(dt, creep) {
    const rat = this.rat, f = this.nearestFood();
    if (!f) { this.eatT = 0; return; }
    const touch = this.input.touchUsed;
    if (rat.belly >= 0.995) {
      if (this.eatT === 0) this.hud.showToast("You're stuffed.", touch ? 'Carry food home instead (CARRY)' : 'Carry food home instead (F)', '#fff', 1.5, this.simTime);
      this.eatT = 0.001;
      return;
    }
    this.eatT += dt;
    if (this.eatT < 0.32) return;
    this.eatT = 0.001;
    if (f.trap && f.trap.armed && !creep) {
      this.props.spring(f.trap);
      this.audio.play('snap', 1, this.spatial(f.trap.pos, 0.6)[1]);
      this.emitNoise(0.9, f.trap.pos);
      this.loseLife('SNAP! The trap nearly got you.');
      return;
    }
    const have = f.left * f.kind.nutrition;
    const take = Math.min(0.05, have, 1 - rat.belly + 0.01);
    f.left -= take / f.kind.nutrition;
    rat.belly = Math.min(1, rat.belly + take);
    this.eatenTotal += take;
    const hard = HARD_FOODS.has(f.kind.id);
    const [vol, pan] = this.spatial(rat.pos, 0.6);
    this.audio.play(hard ? 'crunch' : 'nibble', vol * 0.7, pan);
    this.emitNoise(hard ? (creep ? 0.03 : 0.1) : 0.03, rat.pos);
    if (f.left <= 0.02) this.props.remove(f);
    else f.node.scale.setScalar(0.35 + 0.65 * Math.sqrt(f.left));
  }
  toggleCarry() {
    const rat = this.rat;
    if (rat.carrying) { this.dropCarried(rat.mouthWorld, false); return; }
    if (rat.climbing) return;
    const f = this.nearestFood();
    if (!f) return;
    if (!f.kind.carriable) { this.hud.showToast('Too big to carry', this.input.touchUsed ? 'Eat it here (hold EAT)' : 'Eat it here (hold E)', '#fff', 1.6, this.simTime); return; }
    f.carried = true;
    rat.carrying = f;
    f.node.parent && f.node.parent.remove(f.node);
    f.node.position.set(0, -0.004, 0.012);
    f.node.rotation.set(0, ['fry', 'bone', 'crust'].includes(f.kind.id) ? PI / 2 : 0, 0);
    f.node.scale.setScalar(0.35 + 0.65 * Math.sqrt(f.left));
    rat.model.mouth.add(f.node);
    this.audio.play('pickup', 0.5);
  }
  dropCarried(p, lost) {
    const rat = this.rat, f = rat.carrying;
    if (!f) return;
    rat.carrying = null;
    f.node.parent && f.node.parent.remove(f.node);
    if (lost) { this.props.remove(f); return; }
    const [g] = this.kitchen.world.ground(p.x, p.z, rat.pos.y + 0.02, 0.01, 0.03);
    f.pos.set(p.x, g, p.z);
    f.carried = false;
    f.node.position.copy(f.pos);
    f.node.rotation.set(0, rat.yaw, 0);
    this.props.root.add(f.node);
    this.audio.play('drop', 0.5);
  }
  squeak() {
    if (this.squeakCD > 0) return;
    this.squeakCD = 0.6;
    const [vol, pan] = this.spatial(this.rat.pos, 0.6);
    this.audio.play('squeak', vol * 0.9, pan);
    this.emitNoise(0.5, this.rat.pos);
  }
  sniff() {
    const rat = this.rat;
    if (!rat.grounded || rat.climbing) return;
    this.sniffT = 4;
    const foods = this.props.foods.filter(f => !f.gone && !f.carried).sort((a, b) => a.pos.distanceTo(rat.pos) - b.pos.distanceTo(rat.pos));
    let i = 0;
    for (const f of foods) {
      if (i >= this.glints.length || f.pos.distanceTo(rat.pos) >= 2.2) break;
      const g = this.glints[i++];
      g.position.set(f.pos.x, f.pos.y + 0.02, f.pos.z); g.visible = true; g.material.opacity = 0;
    }
    for (let j = i; j < this.glints.length; j++) this.glints[j].visible = false;
    this.audio.play('nibble', 0.2);
  }
  checkTraps(creep) {
    const rat = this.rat;
    if (!rat.grounded) return;
    const f = rat.forward, px = rat.pos.x + f.x * 0.045, pz = rat.pos.z + f.z * 0.045;
    for (const t of this.props.traps) {
      if (!t.armed || Math.abs(rat.pos.y - t.pos.y) > 0.03) continue;
      const d = Math.hypot(px - t.pedal.x, pz - t.pedal.z);
      if (d < 0.02) {
        this.props.spring(t);
        this.audio.play('snap', 1, this.spatial(t.pos, 0.6)[1]);
        this.emitNoise(0.9, t.pos);
        this.loseLife('SNAP! You stepped right on a trap.');
        return;
      }
      const near = Math.hypot(rat.pos.x - t.pos.x, rat.pos.z - t.pos.z);
      if (near < 0.2 && !creep && this.ratSpeedSmooth > 0.8 && d < 0.05) {
        this.props.spring(t);
        this.audio.play('snap', 1, this.spatial(t.pos, 0.6)[1]);
        this.emitNoise(0.9, t.pos);
        this.closeCalls++;
        this.hud.showToast('SNAP!', 'Missed you by a whisker.', rgb(1, 0.7, 0.5), 2, this.simTime);
      }
    }
  }
  updateKnockables(dt) {
    const rat = this.rat, w = this.kitchen.world;
    this.props.animate(dt);
    for (const k of this.props.knockables) {
      if (k.broken) continue;
      if (!k.falling) {
        const dx = k.pos.x - rat.pos.x, dz = k.pos.z - rat.pos.z, dist = Math.hypot(dx, dz);
        if (dist < k.r + rat.radius && Math.abs(rat.pos.y - k.pos.y) < 0.05 && dist > 1e-4) {
          const nx = dx / dist, nz = dz / dist;
          const push = Math.max(0.25, rat.vel.x * nx + rat.vel.z * nz);
          k.vel.x = nx * push * 0.8; k.vel.z = nz * push * 0.8;
          k.pos.x = rat.pos.x + nx * (k.r + rat.radius); k.pos.z = rat.pos.z + nz * (k.r + rat.radius);
          if (k.resting) { const [v, p] = this.spatial(k.pos, 0.6); this.audio.play('tip', v * 0.6, p); k.resting = false; }
        }
        const sp = Math.hypot(k.vel.x, k.vel.z);
        if (sp > 0) {
          const dec = Math.min(sp, 2.5 * dt);
          k.vel.x -= k.vel.x / sp * dec; k.vel.z -= k.vel.z / sp * dec;
          k.pos.x += k.vel.x * dt; k.pos.z += k.vel.z * dt;
        }
        const [g] = w.ground(k.pos.x, k.pos.z, k.pos.y + 0.005, 0.004, 0.01);
        if (g < k.pos.y - 0.01) { k.falling = true; k.spin.set(4 + Math.random() * 5, 0, -6 + Math.random() * 12); }
      } else {
        k.vel.y -= 9.81 * dt;
        k.pos.addScaledVector(k.vel, dt);
        k.node.rotation.x += k.spin.x * dt; k.node.rotation.z += k.spin.z * dt;
        const [g] = w.ground(k.pos.x, k.pos.z, k.pos.y, 0.004, 0);
        if (k.pos.y <= g) {
          k.pos.y = g; k.falling = false;
          const [vol, pan] = this.spatial(k.pos, 2.5);
          if (k.kind === 'mug') { this.audio.play('shatter', vol, pan); this.props.shatter(k); }
          else if (k.kind === 'glass') { this.audio.play('glassbreak', vol, pan); this.props.shatter(k); }
          else { this.audio.play('clatter', vol, pan); k.vel.set(0, 0, 0); k.node.rotation.set(0, k.node.rotation.y, 0); }
          this.emitNoise(k.kind === 'spoon' ? 0.7 : 1.0, k.pos);
          this.shake = Math.max(this.shake, 0.3);
        }
      }
      if (!k.broken) k.node.position.copy(k.pos);
    }
  }
  handleCatEvents() {
    const cat = this.cat;
    const [vol, pan] = this.spatial({ x: cat.pos.x, y: cat.pos.y + 0.25, z: cat.pos.z }, 2);
    for (const e of cat.events) {
      switch (e) {
        case 'meow': this.audio.play('meow', vol * 0.8, pan); break;
        case 'mrrp': this.audio.play('mrrp', vol * 0.8, pan); break;
        case 'chatter': this.audio.play('chatter', vol * 0.7, pan); break;
        case 'hiss': this.audio.play('hiss', vol * 0.7, pan); break;
        case 'pounce': this.audio.play('pounce', vol, pan); break;
        case 'land': this.audio.play('catland', vol * 0.7, pan); break;
        case 'swipe': this.audio.play('swipe', vol * 0.8, pan); break;
        case 'wake': this.audio.play('mrrp', vol * 0.5, pan); this.hud.showToast('The cat stirs…', '', '#fff', 2, this.simTime); break;
        case 'caught': this.loseLife('The cat got you.'); break;
      }
      if (e === 'land' && cat.state === 'recover') this.closeCalls++;
    }
    cat.events.length = 0;
  }
  handleHumanEvents() {
    const k = this.kitchen, rat = this.rat;
    const at = (p, near) => this.spatial(p, near);
    for (const e of this.human.events) {
      switch (e.t) {
        case 'footstep': { const [v, p] = at(e.p, 5); this.audio.play('footfall', v * (0.5 + 0.5 * e.s) * (e.p.x < -3 ? 0.55 : 1), p); this.emitNoise(0.06, e.p); break; }
        case 'lightSwitch': { const [v, p] = at({ x: -3, y: 1.2, z: 0.4 }, 4); this.audio.play('switch', v, p); break; }
        case 'lightsOn': this.hud.showToast('The lights snap on!', 'Find a shadow, or a gap.', rgb(1, 0.9, 0.6), 3, this.simTime); break;
        case 'fridgeOpen': { const [v, p] = at(k.fridgePos, 4); this.audio.play('fridgeOpen', v, p); break; }
        case 'fridgeClose': { const [v, p] = at(k.fridgePos, 4); this.audio.play('fridgeClose', v, p); this.emitNoise(0.3, k.fridgePos); break; }
        case 'bottles': { const [v, p] = at(k.fridgePos, 4); this.audio.play('bottles', v, p); break; }
        case 'yell': {
          this.seenByFamily = true;
          const lines = ['Ugh! A rat!', "Oh no. There's a rat in here!", 'Get out of here!'];
          this.audio.say(lines[Math.floor(Math.random() * lines.length)], 1.1, 0.52);
          this.cat.wakeAlarmed(rat.pos);
          this.hud.showToast('THEY SAW YOU', 'Run!', rgb(1, 0.45, 0.35), 2.5, this.simTime);
          break;
        }
        case 'stomp': {
          const [v, p] = at(e.p, 5);
          this.audio.play('stomp', v * 1.2, p);
          this.shake = 1;
          this.emitNoise(0.5, e.p);
          const d = Math.hypot(e.p.x - rat.pos.x, e.p.z - rat.pos.z);
          if (d < 0.12 && rat.pos.y < 0.05 && !this.hiddenAt) this.loseLife('Stomped!');
          else if (d < 0.3) this.closeCalls++;
          break;
        }
        case 'grumble': this.audio.say("Ugh. I'm getting traps tomorrow.", 1.0, 0.5); break;
      }
    }
    this.human.events.length = 0;
  }

  // ---------------- visuals ----------------
  updateVisuals(dt) {
    const rat = this.rat, cat = this.cat, k = this.kitchen, human = this.human;
    if (this.mode === 'title') { rat.pos.copy(this.titleRatPos); rat.yaw = PI + 0.6; }
    rat.model.node.position.copy(rat.pos);
    rat.model.node.rotation.set(0, rat.yaw, 0);
    rat.model.animate(dt, {
      speed: rat.climbing ? Math.abs(rat.vel.y) : Math.hypot(rat.vel.x, rat.vel.z),
      turn: rat.yawRate, climbing: !!rat.climbing, airborne: !rat.grounded && !rat.climbing, vy: rat.vel.y,
      eating: this.mode === 'playing' && this.input.isDown('KeyE') && this.eatT > 0,
      crouch: rat.crouch,
      rear: this.sniffT > 3 ? 1 : (this.mode === 'title' ? (Math.sin(this.simTime * 0.4) > 0.6 ? 1 : 0) : 0),
      sniffing: this.sniffT > 0,
    });
    rat.model.node.visible = !(this.firstPerson && this.mode === 'playing');

    cat.model.node.position.copy(cat.pos);
    cat.model.node.rotation.set(0, cat.yaw, 0);
    const cp = cat.pose();
    if (cat.hunting || cat.state === 'waitHide') {
      const tx = rat.pos.x - cat.pos.x, ty = rat.pos.y - cat.pos.y, tz = rat.pos.z - cat.pos.z;
      cp.headYaw = clampf(wrapAngle(Math.atan2(tx, tz) - cat.yaw), -1, 1);
      cp.headPitch = clampf(Math.atan2(ty - 0.25, Math.hypot(tx, tz)), -0.8, 0.8);
    }
    cat.model.animate(dt, cp);
    cat.model.eyeMat.emissiveIntensity = 0.1 + (1 - human.lightsOn) * 0.5;
    if (!human.active) human.model.animate(dt, { speed: 0, stompLeg: -1, stomp: 0, reach: 0, lookDown: 0 });

    // clocks
    const m = Math.floor(this.minutes);
    if (m !== this.lastClockMinute) {
      this.lastClockMinute = m;
      const ctx = this.clockCanvas.getContext('2d');
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 160, 64);
      ctx.font = '500 46px "SF Mono", Menlo, "Courier New", monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = rgb(0.3, 0.85, 1); ctx.fillText(this.clockString(m, false), 80, 34);
      this.clockTex.needsUpdate = true;
      const hr = m / 60, mn = (m % 60) / 60;
      k.clockHands[0].rotation.z = -hr / 12 * 2 * PI;
      k.clockHands[1].rotation.z = -mn * 2 * PI;
    }
    // tap drip
    const sp = k.sinkSpout;
    if (this.dripFall < 0) {
      this.dripT += dt;
      k.dripNode.scale.setScalar(0.3 + Math.min(1, this.dripT / 2.6));
      k.dripNode.position.set(sp.x, sp.y, sp.z);
      if (this.dripT > 2.6) { this.dripFall = 0; this.dripT = 0; }
    } else {
      this.dripFall += dt;
      const y = sp.y - 4.9 * this.dripFall * this.dripFall;
      k.dripNode.position.set(sp.x, y, sp.z);
      if (y <= 0.705) {
        this.dripFall = -1;
        const [v, p] = this.spatial({ x: sp.x, y: 0.7, z: sp.z }, 1.5);
        this.audio.play('drip', v * 0.8, p);
      }
    }
    // sniff glints
    for (const g of this.glints) {
      if (!g.visible) continue;
      const life = this.sniffT / 4;
      g.material.opacity = life > 0 ? Math.min(1, (1 - life) * 6) * Math.min(1, life * 3) * (0.7 + 0.3 * Math.sin(this.simTime * 9)) : 0;
      if (this.sniffT <= 0) g.visible = false;
    }
    // dust
    const pa = this.dust.geometry.attributes.position, a = pa.array, v = this.dustVel;
    for (let i = 0; i < a.length; i += 3) {
      a[i] += v[i] * dt; a[i + 1] += (v[i + 1] - 0.0006) * dt; a[i + 2] += v[i + 2] * dt;
      if (a[i + 1] < 0.2 || Math.abs(a[i] + 1.0) > 0.7 || Math.abs(a[i + 2] + 1.6) > 0.8) { a[i] = -1.0 + (Math.random() - 0.5) * 1.4; a[i + 1] = 1.8; a[i + 2] = -1.6 + (Math.random() - 0.5) * 1.6; }
    }
    pa.needsUpdate = true;
  }
  clockString(m, ampm) {
    const h = Math.floor(m / 60) % 12 === 0 ? 12 : Math.floor(m / 60) % 12;
    return `${h}:${String(m % 60).padStart(2, '0')}` + (ampm ? ' AM' : '');
  }

  updateLights(dt) {
    const k = this.kitchen, human = this.human, d = this.dawn, lo = human.lightsOn;
    k.ceilingLight.intensity = lo * 260 * SKP;
    Mat.setGlow(k.ceilingBulb, lo * 4);
    k.dawnLight.intensity = d * 700 * SKD;
    k.moon.intensity = 800 * (1 - d * 0.5) * SKD;
    k.ambient.intensity = (30 + d * 120) * SKD * 3;
    const sky = 1.2 + d * 5;
    k.skyMat.color.setRGB(sky, sky * (1 - d * 0.2), sky * (1 - d * 0.45));
    const tvF = 0.9 + 0.1 * Math.sin(this.simTime * 0.7) + (Math.random() > 0.97 ? 0.08 : 0);
    if (k.tvLight) k.tvLight.intensity = 38 * SKP * tvF;
    if (k.tvScreen) k.tvScreen.color.setScalar(1.1 * tvF);
    k.hallLight.intensity = human.hallLevel * 300 * SKP;
    Mat.setGlow(k.hallBulb, human.hallLevel * 3);
    k.fridgeDoor.rotation.y = -human.fridgeOpen * 1.75;
    k.fridgeLight.intensity = human.fridgeOpen * 90 * SKP;
    // the moon's shadow map follows what the camera looks at
    const t = this.camTarget, m = k.moon, step = 7.2 / 4096;
    const tx = Math.round(t.x / step) * step, ty = Math.round(t.y / step) * step, tz = Math.round(t.z / step) * step;
    m.target.position.set(tx, ty, tz);
    m.position.set(tx - k.moonDir.x * 6, ty - k.moonDir.y * 6, tz - k.moonDir.z * 6);
    k.dawnLight.position.copy(m.position); k.dawnLight.target.position.copy(m.target.position);
    // crude exposure adaptation: open up in the dark, close down when the lights come on
    const level = Math.max(lo * 0.9, human.fridgeOpen * 0.3, d * 0.5);
    const want = mixf(3.0, 1.0, level);
    this.exposure += (want - this.exposure) * Math.min(1, dt * (want < this.exposure ? 1.2 : 0.5));
    this.renderer.toneMappingExposure = this.exposure;
  }

  // ---------------- collider overlay ----------------
  static lineMat(c) {
    return new THREE.MeshBasicMaterial({ color: c, transparent: true, opacity: 0.32, side: THREE.DoubleSide, depthWrite: false, toneMapped: false, fog: false });
  }
  toggleHitboxes() {
    this.hitboxRoot.visible = !this.hitboxRoot.visible;
    if (this.hitboxRoot.visible) this.rebuildHitboxes();
    const shown = this.hitboxRoot.visible;
    this.hud.showToast(shown ? 'COLLIDERS SHOWN' : 'COLLIDERS HIDDEN', shown ? 'red solid · green climbable · blue round · yellow rat & cat' : '', '#fff', 2, this.simTime);
  }
  rebuildHitboxes() {
    const w = this.kitchen.world, count = w.solids.length;
    if (count === this.hitboxBuiltFor) return;
    this.hitboxBuiltFor = count;
    for (const c of [...this.hitboxRoot.children]) { this.hitboxRoot.remove(c); if (c.geometry) c.geometry.dispose(); }
    const red = Game.lineMat(col(1, 0.25, 0.2)), green = Game.lineMat(col(0.3, 1, 0.4)), blue = Game.lineMat(col(0.3, 0.6, 1)), gray = Game.lineMat(new THREE.Color().setScalar(0.6));
    for (const s of w.solids) {
      const sx = s.hi[0] - s.lo[0], sy = s.hi[1] - s.lo[1], sz = s.hi[2] - s.lo[2];
      const g = s.round ? new THREE.CylinderGeometry(s.radius, s.radius, sy, 20) : new THREE.BoxGeometry(sx, sy, sz);
      const m = new THREE.Mesh(g, s.name === 'wall' || s.name === 'gate' ? gray : s.round ? blue : s.climbable ? green : red);
      m.position.set((s.lo[0] + s.hi[0]) / 2, (s.lo[1] + s.hi[1]) / 2, (s.lo[2] + s.hi[2]) / 2);
      m.renderOrder = 50;
      this.hitboxRoot.add(m);
    }
    const yellow = Game.lineMat(col(1, 0.9, 0.2));
    for (const [node, r, h, probes] of [[this.ratHit, this.rat.radius, this.rat.height, RAT_PROBES], [this.catHit, this.cat.radius, this.cat.height, CAT_PROBES]]) {
      for (const c of [...node.children]) { node.remove(c); c.geometry.dispose(); }
      for (const off of probes) {
        const cm = new THREE.Mesh(new THREE.CylinderGeometry(off === 0 ? r : r * 0.7, off === 0 ? r : r * 0.7, h, 16), yellow);
        cm.position.set(0, h / 2, off); cm.renderOrder = 50;
        node.add(cm);
      }
      this.hitboxRoot.add(node);
    }
  }
  updateHitboxes() {
    if (!this.hitboxRoot.visible) return;
    this.rebuildHitboxes();
    this.ratHit.position.copy(this.rat.pos); this.ratHit.rotation.set(0, this.rat.yaw, 0);
    this.catHit.position.copy(this.cat.pos); this.catHit.rotation.set(0, this.cat.yaw, 0);
  }

  // ---------------- camera ----------------
  updateCamera(dt, mdx, mdy, scroll) {
    const cam = this.camera, rat = this.rat, w = this.kitchen.world, inp = this.input;
    this.camYaw -= mdx * 0.006;
    this.camPitch = clampf(this.camPitch + mdy * 0.005, -0.35, 1.2);
    if (inp.isDown('ArrowLeft')) this.camYaw += dt * 2;
    if (inp.isDown('ArrowRight')) this.camYaw -= dt * 2;
    if (inp.isDown('ArrowUp')) this.camPitch = clampf(this.camPitch + dt * 1.2, -0.35, 1.2);
    if (inp.isDown('ArrowDown')) this.camPitch = clampf(this.camPitch - dt * 1.2, -0.35, 1.2);
    this.camDist = clampf(this.camDist * (1 - scroll * 0.12), 0.22, 1.8);
    if (Math.abs(mdx) + Math.abs(mdy) > 0.01) this.lookIdle = 0; else this.lookIdle += dt;

    if (this.mode === 'title') {
      const a = this.titleOrbit, look = this.titleRatPos.clone().add(new THREE.Vector3(0, 0.05, 0));
      const pos = look.clone().add(new THREE.Vector3(0.35 + Math.sin(a) * 0.12, 0.05 + Math.sin(a * 0.7) * 0.02, 0.55));
      cam.position.copy(pos);
      cam.lookAt(look.x - 0.05, look.y + 0.1, look.z);
      this.setFov(55);
      this.focus = pos.distanceTo(look); this.fStop = 2.2;
      this.camTarget.copy(look);
      return;
    }
    if (this.firstPerson) {
      const f = rat.forward;
      const eye = new THREE.Vector3(rat.pos.x + f.x * 0.085, rat.pos.y + (rat.climbing ? 0.11 : 0.05), rat.pos.z + f.z * 0.085);
      cam.position.copy(eye);
      const pitch = this.camPitch - 0.3;
      cam.lookAt(eye.x + Math.sin(rat.yaw) * Math.cos(pitch), eye.y - Math.sin(pitch), eye.z + Math.cos(rat.yaw) * Math.cos(pitch));
      this.camYaw = rat.yaw;
      this.setFov(78);
      this.focus = 0.8; this.fStop = 5.6;
      this.camTarget.copy(eye);
      return;
    }
    this.setFov(62);
    this.fStop = 2.2;
    const spd = Math.hypot(rat.vel.x, rat.vel.z);
    if (this.lookIdle > 1.2 && spd > 0.4 && !rat.climbing) {
      const dy = wrapAngle(rat.yaw - this.camYaw);
      if (Math.abs(dy) < 2.4) this.camYaw += dy * Math.min(1, dt * 0.8);
    }
    const target = new THREE.Vector3(rat.pos.x, rat.pos.y + 0.05, rat.pos.z);
    let yaw = this.camYaw, pitch = this.camPitch;
    if (rat.climbing) {
      target.y = rat.pos.y + 0.09;
      yaw = Math.atan2(-rat.climbing.nx, -rat.climbing.nz);
      pitch = 0.15;
    }
    const skip = i => { const n = w.solids[i].name; return n === 'gate' || n === 'chair leg' || n === 'table leg'; };
    let want = target.clone();
    const ps = [pitch, Math.max(pitch, 0.75), Math.max(pitch, 1.1)];
    for (let kk = 0; kk < 3; kk++) {
      const p = ps[kk];
      const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(p), -Math.sin(p), Math.cos(yaw) * Math.cos(p));
      want = target.clone().addScaledVector(dir, -this.camDist);
      const t = w.raycast(target, want, skip);
      if (t === null) break;
      if (t > 0.55 || kk === 2) { want = target.clone().lerp(want, Math.max(0.08, t - 0.03 / this.camDist)); break; }
    }
    want.y = Math.max(want.y, 0.012);
    this.camPos.lerp(want, Math.min(1, dt * 10));
    const p = this.camPos.clone();
    if (this.shake > 0) {
      this.shake = Math.max(0, this.shake - dt * 2.5);
      p.x += (Math.random() * 2 - 1) * this.shake * 0.01; p.y += (Math.random() * 2 - 1) * this.shake * 0.01; p.z += (Math.random() * 2 - 1) * this.shake * 0.01;
    }
    const tt = this.simTime, s = 0.0025 * this.camDist;
    p.x += (Math.sin(tt * 0.9) * 0.6 + Math.sin(tt * 2.3) * 0.25) * s;
    p.y += (Math.sin(tt * 1.3) * 0.5 + Math.sin(tt * 3.1) * 0.15) * s;
    p.z += Math.cos(tt * 0.7) * 0.4 * s;
    cam.position.copy(p);
    cam.lookAt(target);
    this.focus = Math.max(0.1, p.distanceTo(target));
    this.camTarget.copy(target);
  }
  setFov(f) { if (this.camera.fov !== f) { this.camera.fov = f; this.camera.updateProjectionMatrix(); } }

  // ---------------- audio ----------------
  spatial(p, near) {
    const cam = this.camera;
    const dx = p.x - cam.position.x, dy = p.y - cam.position.y, dz = p.z - cam.position.z;
    const dist = Math.hypot(dx, dy, dz);
    const right = this._right || (this._right = new THREE.Vector3());
    right.set(1, 0, 0).applyQuaternion(cam.quaternion);
    const pan = dist > 0.01 ? (dx * right.x + dy * right.y + dz * right.z) / dist * 0.8 : 0;
    let vol = 1 / (1 + (dist / near) * (dist / near));
    const a = House.room(cam.position), b = House.room(p);
    if (a && b && a !== b) vol *= 0.35;
    return [vol, pan];
  }
  updateAudio() {
    const a = this.audio.ambient, k = this.kitchen, cat = this.cat, human = this.human;
    let [v, p] = this.spatial(k.fridgePos, 1.8); a.fridgeGain = v * 0.9; a.fridgePan = p;
    [v, p] = this.spatial(k.wallClock, 2.2); a.clockGain = v; a.clockPan = p;
    [v, p] = this.spatial({ x: -1.2, y: 1.5, z: -2.5 }, 2.5); a.windGain = v * 0.35; a.windPan = p;
    [v, p] = this.spatial({ x: cat.pos.x, y: cat.pos.y + 0.1, z: cat.pos.z }, 0.8); a.purrGain = cat.state === 'sleeping' ? v : 0; a.purrPan = p;
    a.buzz = human.lightsOn;
    if (k.tvLight) { [v, p] = this.spatial(k.tvLight.position, 1.5); a.tvGain = v; a.tvPan = p; }
    a.underStove = this.hiddenAt ? 0.8 : 0;
    a.master = this.mode === 'paused' ? 0.3 : 1;
    let danger = 0;
    if (this.mode === 'playing' || this.mode === 'respawning') {
      const catD = cat.pos.distanceTo(this.rat.pos);
      danger = cat.danger * clampf(1.6 - catD * 0.4, 0, 1);
      if (human.phase === 'stomping' || human.phase === 'alarmed') danger = 1;
      if (human.inRoom) danger = Math.max(danger, 0.4 + human.spotted * 0.6);
    }
    a.heart = danger * 0.9;
    a.heartRate = 72 + danger * 90;
    const mu = this.audio.music;
    mu.explore = this.mode === 'playing' && this.ratSpeedSmooth > 0.15 ? 1 : 0;
    mu.tension = this.mode === 'title' ? 0 : Math.max(cat.hunting ? 1 : cat.danger * 0.6, human.inRoom ? (human.phase === 'stomping' ? 1 : 0.55) : 0);
    mu.home = this.mode === 'title' ? 0.6 : (this.inNest ? 1 : 0);
    mu.volume = this.mode === 'summary' ? 0.5 : 0.75;
  }

  // ---------------- HUD ----------------
  updateHUD() {
    const rat = this.rat, human = this.human, cat = this.cat, touch = this.input.touchUsed;
    const st = {
      clock: this.clockString(Math.floor(this.minutes), true), night: this.save.night,
      room: this.mode === 'playing' ? (House.room(rat.pos) || '') : '',
      stash: this.stash, carrying: rat.carrying ? rat.carrying.kind.name : null,
      belly: rat.belly, stamina: rat.stamina, lives: this.lives, visibility: this.ratLight, noise: this.noise,
      hidden: this.inNest ? 'home' : this.hiddenAt,
      spotted: human.inRoom && !human.sawRat ? human.spotted : 0,
      threat: '', threatColor: '#fff', prompt: '',
    };
    switch (human.phase) {
      case 'approaching': st.threat = 'FOOTSTEPS IN THE HALL'; st.threatColor = rgb(1, 0.8, 0.5); break;
      case 'entering': case 'atFridge': case 'leaving': st.threat = "SOMEONE'S IN THE KITCHEN"; st.threatColor = rgb(1, 0.7, 0.4); break;
      case 'alarmed': case 'stomping': st.threat = "THEY'VE SEEN YOU!"; st.threatColor = rgb(1, 0.35, 0.3); break;
      default:
        st.threat = `CAT · ${cat.stateName}`;
        st.threatColor = cat.danger >= 1 ? rgb(1, 0.35, 0.3) : cat.danger > 0.3 ? rgb(1, 0.8, 0.4) : 'rgba(255,255,255,0.55)';
    }
    if (this.mode === 'playing') {
      if (this.inNest) st.prompt = this.minutes >= 300 ? 'HOME — the night is done' : 'HOME — safe. Bring food back here.';
      else if (rat.climbing) st.prompt = touch ? 'STICK  climb    ·    JUMP  kick off' : 'W / S  climb    ·    SPACE  kick off';
      else if (rat.carrying) st.prompt = `${touch ? 'CARRY' : 'F'}  drop ${rat.carrying.kind.name}    ·    take it home to stash it`;
      else {
        const f = this.nearestFood();
        if (f) {
          if (f.trap && f.trap.armed) st.prompt = touch ? 'EAT  nibble the bait — only while creeping (CREEP), or it snaps' : 'E  nibble the bait — only while creeping (C), or it snaps';
          else st.prompt = `${touch ? 'EAT' : 'E'}  eat ${f.kind.name}` + (f.kind.carriable ? `    ·    ${touch ? 'CARRY' : 'F'}  carry` : '');
        } else if (this.minutes >= 300) st.prompt = 'Get home!';
      }
    }
    this.hudState = st;
    this.input.mode = this.hud.help ? 'help' : this.mode;
  }
  drawHUD() { this.hud.draw(this.hudState, this.simTime, this.input); }

  // ---------------- test / dev hooks (query flags) ----------------
  devStart(pos, yaw) {
    this.begin();
    if (pos) {
      this.rat.pos.set(pos.x, pos.y, pos.z);
      this.rat.pos.y = this.kitchen.world.ground(pos.x, pos.z, pos.y + 0.01, 0.02, 0.02)[0];
      this.camPos.copy(this.rat.pos).add(new THREE.Vector3(0, 0.2, 0.4));
    }
    if (yaw !== null && yaw !== undefined) { this.rat.yaw = yaw; this.camYaw = yaw; }
  }
}

// ---------------- boot ----------------
const wrap = document.getElementById('wrap');
const loading = document.getElementById('loading');
let resScale = 1;
function fail(msg) { loading.textContent = msg; loading.style.display = 'flex'; }

function boot() {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ antialias: Q.has('nofx'), powerPreference: 'high-performance', stencil: false });
  } catch (e) { fail('WebGL is not available on this device.'); return; }
  const baseDpr = Math.min(window.devicePixelRatio || 1, 2);
  renderer.setPixelRatio(baseDpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 3.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.domElement.id = 'gl';
  wrap.insertBefore(renderer.domElement, wrap.firstChild);
  setAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  buildFurMasks(FUR_LEVELS);
  const hudCanvas = document.getElementById('hud');
  const game = new Game(renderer, hudCanvas);
  window.game = game;

  const resize = () => {
    const W = window.innerWidth, H = window.innerHeight;
    renderer.setPixelRatio(baseDpr * resScale);
    renderer.setSize(W, H);
    game.camera.aspect = W / H; game.camera.updateProjectionMatrix();
    game.hud.resize(W, H, baseDpr);
    game.input.layoutButtons(W, H);
  };
  resize();
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 200));
  document.addEventListener('visibilitychange', () => { if (document.hidden) game.pause(); });
  window.addEventListener('blur', () => game.pause());

  // dev / test flags
  if (Q.has('autostart') || qv('pos')) game.devStart(qv('pos'), qn('yaw'));
  if (qn('camyaw') !== null) game.camYaw = qn('camyaw');
  if (qn('campitch') !== null) game.camPitch = qn('campitch');
  if (qn('dist') !== null) game.camDist = qn('dist');
  if (Q.has('human')) game.human.begin();
  if (qn('time') !== null) game.minutes = qn('time');
  if (Q.has('chase')) { game.cat.wakeAlarmed(game.rat.pos); game.cat.awareness = 1.5; }
  if (qv('catpos')) { const c = qv('catpos'); game.cat.pos.set(c.x, c.y, c.z); game.cat.yaw = qn('catyaw') || 0; game.cat.wakeAlarmed(c); }
  if (Q.has('fp')) game.firstPerson = true;
  if (Q.has('summary')) { game.begin(); game.endNight(true, 'You slipped home as the sky went grey.'); }
  if (Q.has('sniff')) setTimeout(() => game.sniff(), 1000);

  if (Q.has('bake')) { window.__bakeOut = bakeOut; window.__baked = true; return; }
  texturesReady().then(() => start(renderer, game, resize));
}

function start(renderer, game, resize) {
  // first frames compile every shader: render once behind the loading screen
  renderer.compile(game.scene, game.camera);
  // SceneKit camera effects (bloom, depth of field, grain, colour fringe); ?nofx renders straight to the screen
  const post = Q.has('nofx') || !renderer.capabilities.isWebGL2 ? null : new Post(renderer, qn("msaa") ?? (renderer.getPixelRatio() >= 1.5 ? 2 : 4));
  let last = performance.now(), avg = 16, lastAdj = 0;
  const fixed = qn('step');
  function loop(now) {
    const dt = fixed !== null ? fixed : (now - last) / 1000;
    const frameMs = now - last;
    last = now;
    game.frame(dt);
    if (post) post.render(game.scene, game.camera, game.exposure, now / 1000, game.focus, game.fStop, !game.hitboxRoot.visible);
    else renderer.render(game.scene, game.camera);
    game.drawHUD();
    // dynamic resolution: keep the frame rate up on slower iPads
    avg += (frameMs - avg) * 0.05;
    if (now - lastAdj > 1500 && fixed === null) {
      if (avg > 24 && resScale > 0.55) { resScale = Math.max(0.55, resScale - 0.1); resize(); lastAdj = now; }
      else if (avg < 15 && resScale < 1) { resScale = Math.min(1, resScale + 0.1); resize(); lastAdj = now; }
    }
    requestAnimationFrame(loop);
  }
  loading.style.display = 'none';
  requestAnimationFrame(t => { last = t; loop(t); });
}

// let the loading text paint before the (synchronous) texture + mesh building
requestAnimationFrame(() => setTimeout(async () => {
  if (!Q.has('bake')) {
    try { const r = await fetch('tex/manifest.json'); if (r.ok) setBaked(await r.json()); } catch (e) { /* paint them here instead */ }
  }
  try { boot(); } catch (e) { console.error(e); fail('Something went wrong starting the game: ' + e.message); throw e; }
}, 30));
