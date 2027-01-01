// Repair your car — you are the car. Get to the repair shop at the top of the mountain with all six parts.
import * as THREE from 'three';
import RAPIER from '../three/rapier.js';
import { buildRoad, buildCave, buildTerrain, nearestRoad, PART_ORDER, PART_INFO } from './course.js';
import { World, loadModel, loadCarModel, loadHDRI, tex } from './world.js';
import { Car, CAR } from './car.js';
import { Audio, STATIONS, GLITCH_FREQ } from './audio.js';
import { Particles } from './particles.js';

const Q = new URLSearchParams(location.search);
const $ = id => document.getElementById(id);
const fmt = (t, plus = false) => {
  if (t == null || !isFinite(t)) return '—';
  const s = Math.abs(t), m = Math.floor(s / 60), sec = s - m * 60;
  const str = (m > 0 ? m + ':' + (sec < 10 ? '0' : '') + sec.toFixed(3) : sec.toFixed(3));
  return (plus ? (t < 0 ? '−' : '+') : '') + str;
};
const NS = Q.has('tick') ? 'ryc-test.' : 'ryc.';     // test runs never touch the player's save, PBs or found exploits
const store = {
  get(k, d) { try { const v = localStorage.getItem(NS + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem(NS + k, JSON.stringify(v)); } catch { } },
  del(k) { try { localStorage.removeItem(NS + k); } catch { } },
};
if (Q.has('fresh')) for (const k of ['save', 'pb', 'found']) store.del(k);

export const EXPLOITS = {
  jack: 'JACK LAUNCH',
  clip: 'WALL CLIP',
  radio: 'MOON RADIO',
  backfire: 'BACKFIRE BOOST',
  hover: 'BEAT HOVER',
};

// ───────────────────────── setup ─────────────────────────
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.has('lowres') ? 1 : 1.25));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.92;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.1, 7000);
addEventListener('resize', () => { renderer.setSize(innerWidth, innerHeight); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); });

const loadbar = p => { $('loadbar').style.width = (p * 100).toFixed(0) + '%'; };
const audio = new Audio();
const G = {
  state: 'loading', t: 0, timer: 0, running: false, penalty: 0, cat: 'glitchless', used: new Set(),
  splits: {}, stack: [], loose: [], stats: { crashes: 0, lost: 0, flips: 0, falls: 0 },
  maxAlt: 0, camMode: 0, lastLoss: -9, toastCD: {}, saveT: 30, finishT: 0, holdBS: 0,
  roadHint: 0, glitchHold: 0, hoverStreak: 0, cp: 0,
};
window.RYC = { G, THREE, errors: [] };
addEventListener('error', e => window.RYC.errors.push(String(e.message) + ' @' + e.lineno));

let R, physics, world, car, road, cave, terrain, sun, fx, env;
const parts = {};          // id -> { id, mesh, body, beacon, state: 'loose'|'installed' }

async function boot() {
  await RAPIER.init();
  R = RAPIER;
  loadbar(0.05);
  physics = new R.World({ x: 0, y: -9.81, z: 0 });
  physics.timestep = 1 / 120;
  road = buildRoad(); cave = buildCave(road); terrain = buildTerrain(road, cave);
  loadbar(0.15);
  env = await loadHDRI(renderer);
  scene.background = env.bg; scene.environment = env.env;
  scene.backgroundIntensity = 1; scene.environmentIntensity = 1;
  setupSun(env.bg);
  world = new World({ scene, R, physics, renderer, road, cave, terrain });
  await world.build(loadbar);
  const model = await loadCarModel();
  car = new Car({ R, physics, world, scene, model });
  fx = new Particles(scene);
  await setupParts();
  physics.step();   // build the broad phase once
  Object.assign(window.RYC, { R, physics, world, car, road, cave, terrain, parts, go, giveParts, render: () => renderer.render(scene, camera), scene, camera, renderer, audio, fx });
  loadbar(1);
  setupUI();
  spawnAtStart();
  document.body.classList.add('ready');
  if (Q.has('play')) startRun(Q.has('continue')); else showTitle();
  if (Q.has('icon')) for (const id of ['title', 'controls', 'vignette']) $(id).style.display = 'none';
  if (Q.get('go')) go(Q.get('go'));
  if (Q.get('parts')) giveParts(Q.get('parts'));
  if (Q.get('test')) import('./selftest.js').then(m => ({ undo: m.undoTest, garage: m.garageTest }[Q.get('test')] || m.run)(window.RYC));
  last = performance.now();
  nextFrame(frame);
}

function setupSun(hdr) {
  // find the sun in the HDRI: brightest texel
  const img = hdr.image, d = img.data, w = img.width, h = img.height;
  let best = 0, bi = 0;
  for (let i = 0; i < w * h; i++) { const l = d[i * 4] + d[i * 4 + 1] + d[i * 4 + 2]; if (l > best) { best = l; bi = i; } }
  const u = (bi % w) / w, v = Math.floor(bi / w) / h;
  const phi = u * Math.PI * 2, theta = v * Math.PI;
  const dir = new THREE.Vector3(-Math.cos(phi) * Math.sin(theta), Math.cos(theta), Math.sin(phi) * Math.sin(theta)).normalize();
  // equirect: u=0.5 faces -z in three's mapping; the formula above matches EquirectangularReflectionMapping
  sun = new THREE.DirectionalLight(0xfff1dc, 3.2);
  sun.userData.dir = dir;
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  const c = sun.shadow.camera; c.left = -45; c.right = 45; c.top = 45; c.bottom = -45; c.near = 1; c.far = 400;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun); scene.add(sun.target);
  scene.fog = new THREE.FogExp2(0xb9c4cf, 0.0011);
}

// ───────────────────────── parts ─────────────────────────
async function partMesh(id) {
  let m;
  if (id === 'battery') {
    m = new THREE.Group();
    const caseM = new THREE.MeshStandardMaterial({ color: 0x1b1d1f, roughness: 0.55 });
    const b = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.2, 0.18), caseM); b.position.y = 0.1; m.add(b);
    const lid = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.03, 0.19), new THREE.MeshStandardMaterial({ color: 0x2b5a9c, roughness: 0.4 })); lid.position.y = 0.21; m.add(lid);
    for (const [x, c] of [[-0.1, 0xc0392b], [0.1, 0x222222]]) { const t = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.035, 10), new THREE.MeshStandardMaterial({ color: 0xb8b0a0, metalness: 0.9, roughness: 0.3 })); t.position.set(x, 0.24, 0); m.add(t); const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 0.01, 10), new THREE.MeshStandardMaterial({ color: c })); cap.position.set(x, 0.226, 0); m.add(cap); }
    m.scale.setScalar(1.7);
  } else {
    const name = { tire: 'old_tyre', oil: 'oil_tin', coolant: 'metal_jerrycan_green', brakes: 'rusted_wheel_rim_01', steering: 'pipe_wrench' }[id];
    m = await loadModel(name);
    m.scale.setScalar({ tire: 1.1, oil: 2.6, coolant: 1.35, brakes: 1.7, steering: 2.6 }[id]);
    if (id === 'tire' || id === 'brakes') m.rotation.x = Math.PI / 2;
    const g = new THREE.Group(); g.add(m); m = g;
  }
  m.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
  const box = new THREE.Box3().setFromObject(m), c = box.getCenter(new THREE.Vector3());
  m.children.forEach(ch => ch.position.sub(c));      // centre the pivot
  m.userData.half = box.getSize(new THREE.Vector3()).multiplyScalar(0.5);
  return m;
}
const beaconTex = (() => { const c = document.createElement('canvas'); c.width = 4; c.height = 128; const x = c.getContext('2d'); const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, 'rgba(255,200,120,0)'); g.addColorStop(1, 'rgba(255,200,120,1)'); x.fillStyle = g; x.fillRect(0, 0, 4, 128); return new THREE.CanvasTexture(c); })();
async function setupParts() {
  for (const id of PART_ORDER) {
    const mesh = await partMesh(id);
    scene.add(mesh);
    const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, 9, 16, 1, true), new THREE.MeshBasicMaterial({ map: beaconTex, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false }));
    scene.add(beacon);
    parts[id] = { id, mesh, beacon, body: null, state: 'loose' };
  }
}
function spawnLoose(id, pos, vel = null, rot = null) {
  const p = parts[id];
  if (p.body) physics.removeRigidBody(p.body);
  const h = p.mesh.userData.half;
  const d = R.RigidBodyDesc.dynamic().setTranslation(pos.x, pos.y, pos.z).setCcdEnabled(true).setLinearDamping(0.15).setAngularDamping(0.4);
  if (rot) d.setRotation(rot);
  p.body = physics.createRigidBody(d);
  physics.createCollider(R.ColliderDesc.cuboid(Math.max(0.05, h.x), Math.max(0.05, h.y), Math.max(0.05, h.z)).setDensity(id === 'tire' ? 120 : 400).setFriction(0.8).setRestitution(0.2), p.body);
  if (vel) { p.body.setLinvel(vel, true); p.body.setAngvel({ x: (Math.random() - 0.5) * 8, y: (Math.random() - 0.5) * 8, z: (Math.random() - 0.5) * 8 }, true); }
  p.state = 'loose'; p.mesh.visible = true; p.beacon.visible = true;
  p.home = p.home || { x: pos.x, y: pos.y, z: pos.z };
}
function resetParts() {
  for (const id of PART_ORDER) {
    const m = road.marks[id];
    parts[id].home = { x: m.x, y: m.y + 0.6, z: m.z };
    spawnLoose(id, new THREE.Vector3(m.x, m.y + 0.5, m.z));
  }
}
function install(id, quiet = false) {
  const p = parts[id];
  if (p.body) { physics.removeRigidBody(p.body); p.body = null; }
  p.state = 'installed'; p.mesh.visible = false; p.beacon.visible = false;
  car.parts.add(id);
  G.stack = G.stack.filter(x => x !== id); G.stack.push(id);
  if (quiet) return;
  audio.impactGun(0.7);
  toast(`${PART_INFO[id].name} installed`, PART_INFO[id].fix, 'good');
  if (G.splits[id] == null && G.running) { G.splits[id] = G.timer + G.penalty; audio.ui('split'); }
  if (id === 'battery') toast('', 'Headlights work now.', 'info');
  renderSystems();
}
function loseLastPart() {
  const id = G.stack.pop();
  if (!id) return;
  car.parts.delete(id);
  const p = car.pos(), v = car.body.linvel(), up = car.up();
  const side = new THREE.Vector3(Math.random() - 0.5, 0, Math.random() - 0.5).normalize().multiplyScalar(2.5);
  spawnLoose(id, p.clone().addScaledVector(up, 1.3), { x: v.x * 0.6 + side.x, y: Math.max(v.y * 0.4, 0) + 4.5, z: v.z * 0.6 + side.z });
  G.stats.lost++;
  audio.partLost();
  toast(`${PART_INFO[id].name} fell off`, 'Go and get it.', 'bad');
  renderSystems();
}
function giveParts(list) {
  const ids = list === 'all' ? PART_ORDER : list.split(',');
  for (const id of ids) if (parts[id]) install(id, true);
  renderSystems();
}

// ───────────────────────── runs ─────────────────────────
function spawnAtStart() {
  const sp = road.marks.spawn.p;
  car.place(sp.x, sp.y + 0.35, sp.z, Math.atan2(-sp.dx, -sp.dz));
  car.parts.clear(); car.fullyRepaired = false; car.rust.value = 1;
  Object.assign(car, { engineOn: true, rpm: CAR.idle, temp: 0.42, overheated: false, gear: 1, reversing: false, gravityScale: 1, cranking: 0 });
  G.stack = [];
  resetParts();
  camSnap = true;
}
function newRunState() {
  Object.assign(G, { timer: 0, penalty: 0, running: false, cat: 'glitchless', splits: {}, stats: { crashes: 0, lost: 0, flips: 0, falls: 0 }, maxAlt: 0, lastLoss: -9, saveT: 30, finishT: 0, hoverStreak: 0, cp: 0 });
  world.setCheckpoint(0);
  history.length = 0;
  G.used = new Set();
}
function startRun(cont = false) {
  audio.init();
  const save = store.get('save', null);
  newRunState();
  spawnAtStart();
  if (cont && save) loadSave(save);
  else store.del('save');
  G.state = 'play';
  document.body.classList.add('playing');
  $('title').classList.add('gone'); $('controls').classList.add('hide');
  $('pause').classList.add('hide'); $('finish').classList.add('hide');
  renderSystems(); renderSplits(); renderCat();
}
function showTitle() {
  G.state = 'title';
  document.body.classList.remove('playing');
  $('title').classList.remove('hide', 'gone'); $('controls').classList.remove('hide');
  $('pause').classList.add('hide'); $('finish').classList.add('hide');
  $('bCont').classList.toggle('hide', !store.get('save', null));
  const pb = store.get('pb', {});
  $('pbG').textContent = pb.glitchless ? fmt(pb.glitchless.time) : '—';
  $('pbA').textContent = pb.any ? fmt(pb.any.time) : '—';
  const found = store.get('found', []);
  $('exploitList').innerHTML = Object.keys(EXPLOITS).map(k => found.includes(k) ? `<i class="found">${EXPLOITS[k]}</i>` : '<i>???</i>').join('');
  spawnAtStart();
}
function pause(on) {
  if (G.state !== 'play' && G.state !== 'pause') return;
  G.state = on ? 'pause' : 'play';
  $('pause').classList.toggle('hide', !on);
  if (audio.ctx) on ? audio.ctx.suspend() : audio.ctx.resume();
}
function finish() {
  G.state = 'finishing'; G.finishT = 0;
  const total = G.timer + G.penalty;
  G.final = total;
  G.splits.done = total;
  car.fullyRepaired = true;
  audio.ui('fanfare');
  // personal bests, per category
  const pb = store.get('pb', {});
  const key = G.cat === 'any' ? 'any' : 'glitchless';
  const old = pb[key];
  G.newPB = !old || total < old.time;
  if (G.newPB) { pb[key] = { time: total, splits: { ...G.splits } }; store.set('pb', pb); }
  store.del('save');
  $('finTime').textContent = fmt(total);
  $('finCat').textContent = G.cat === 'any' ? 'any% — exploits used: ' + [...G.used].map(k => EXPLOITS[k]).join(', ') : 'glitchless';
  $('finPB').textContent = G.newPB ? 'NEW PERSONAL BEST' + (old ? ' (' + fmt(total - old.time, true) + ')' : '') : 'PB ' + fmt(old.time) + ' (' + fmt(total - old.time, true) + ')';
  $('finStats').innerHTML = [['crashes', G.stats.crashes], ['parts lost', G.stats.lost], ['big falls', G.stats.falls], ['flips', G.stats.flips], ['penalties', fmt(G.penalty)]].map(([a, b]) => `<div>${a}<b>${b}</b></div>`).join('');
}

// ───────────────────────── save / load ─────────────────────────
function save() {
  if (G.state !== 'play') return;
  const p = car.pos(), q = car.quat(), v = car.body.linvel();
  const loose = {};
  for (const id of PART_ORDER) { const pp = parts[id]; if (pp.state === 'loose' && pp.body) { const t = pp.body.translation(); loose[id] = { x: t.x, y: t.y + 0.1, z: t.z }; } }
  store.set('save', { cp: G.cp, timer: G.timer, penalty: G.penalty, running: G.running, cat: G.cat, used: [...G.used], splits: G.splits, stats: G.stats, maxAlt: G.maxAlt, stack: G.stack, loose,
    car: { p: [p.x, p.y + 0.15, p.z], q: [q.x, q.y, q.z, q.w], v: [v.x, v.y, v.z], engineOn: car.engineOn, temp: car.temp }, freq: audio.freq, radioOn: audio.radioOn });
  const s = $('saved'); s.classList.remove('show'); void s.offsetWidth; s.classList.add('show');
}
function loadSave(s) {
  Object.assign(G, { timer: s.timer, penalty: s.penalty, running: s.running, cat: s.cat, splits: s.splits || {}, stats: s.stats || G.stats, maxAlt: s.maxAlt || 0 });
  G.used = new Set(s.used || []);
  G.cp = s.cp || 0; world.setCheckpoint(G.cp);
  car.place(s.car.p[0], s.car.p[1], s.car.p[2], 0, { x: s.car.v[0], y: s.car.v[1], z: s.car.v[2] });
  car.body.setRotation({ x: s.car.q[0], y: s.car.q[1], z: s.car.q[2], w: s.car.q[3] }, true);
  for (const id of s.stack || []) install(id, true);
  for (const id of PART_ORDER) if (s.loose?.[id]) spawnLoose(id, new THREE.Vector3(s.loose[id].x, s.loose[id].y, s.loose[id].z));
  car.engineOn = s.car.engineOn; car.temp = s.car.temp ?? 0.42; if (car.engineOn) car.rpm = CAR.idle;
  if (s.freq) audio.freq = s.freq; if (s.radioOn != null) audio.radioOn = s.radioOn;
  camSnap = true;
}

// ───────────────────────── input ─────────────────────────
const keys = new Set();
const input = { throttle: 0, brake: 0, steer: 0, handbrake: false, jack: false, horn: false };
let steerKey = 0;
addEventListener('keydown', e => {
  if (e.metaKey) return;
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' ', 'backspace'].includes(k)) e.preventDefault();
  if (e.repeat && !['.', ','].includes(k)) return;
  keys.add(k);
  if (G.state === 'title' && (k === 'enter')) { $('bNew').click(); return; }
  if (k === 'p' || k === 'escape') { if (G.state === 'play') pause(true); else if (G.state === 'pause') pause(false); return; }
  if (G.state !== 'play') return;
  if (k === 'e') { car.pressE(G.t); audio.ignition(car.engineOn); }
  if (k === 'c') G.camMode = (G.camMode + 1) % 3;
  if (k === 'm') { audio.radioOn = !audio.radioOn; showRadio(); }
  if (k === 'r') unflip();
  if (k === 't') toCheckpoint();
  if (k === 'u') undo();
  if (k === '.' || k === ',') tune(k === '.' ? 1 : -1, e.repeat);
  if (k === 'h') beatHover();
});
addEventListener('keyup', e => { const k = e.key.toLowerCase(); keys.delete(k); if (k === '.') G.glitchHold = 0; });
addEventListener('blur', () => keys.clear());
function readInput(dt) {
  const k = x => keys.has(x);
  let thr = k('w') || k('arrowup') ? 1 : 0, brk = k('s') || k('arrowdown') ? 1 : 0;
  let st = (k('d') || k('arrowright') ? 1 : 0) - (k('a') || k('arrowleft') ? 1 : 0);
  // keyboard steering ramps like a real wheel being turned
  const rate = st === 0 ? 5 : (Math.sign(st) !== Math.sign(steerKey) && steerKey !== 0 ? 7 : 3.2);
  steerKey += Math.max(-rate * dt, Math.min(rate * dt, st - steerKey));
  let steer = steerKey, hb = k(' '), jack = k('j'), horn = k('h');
  // gamepad
  const gp = navigator.getGamepads ? [...navigator.getGamepads()].find(g => g && g.connected) : null;
  if (gp) {
    const ax = gp.axes[0] || 0; if (Math.abs(ax) > 0.12) steer = Math.sign(ax) * (Math.abs(ax) - 0.12) / 0.88;
    const rt = gp.buttons[7]?.value || 0, lt = gp.buttons[6]?.value || 0;
    thr = Math.max(thr, rt); brk = Math.max(brk, lt);
    hb = hb || gp.buttons[0]?.pressed; horn = horn || gp.buttons[2]?.pressed; jack = jack || gp.buttons[4]?.pressed;
    const yb = gp.buttons[3]?.pressed; if (yb && !G.gpY) { car.pressE(G.t); audio.ignition(car.engineOn); } G.gpY = yb;
    const bb = gp.buttons[1]?.pressed; if (bb && !G.gpB) unflip(); G.gpB = bb;
    const ub = gp.buttons[8]?.pressed; if (ub && !G.gpU) undo(); G.gpU = ub;
    const st9 = gp.buttons[9]?.pressed; if (st9 && !G.gpS) pause(G.state === 'play'); G.gpS = st9;
  }
  Object.assign(input, { throttle: thr, brake: brk, steer, handbrake: hb, jack, horn });
  if (BOT) bot(dt);
}
// ── test autopilot (?bot=1): follows the road, starts the engine, backs out when stuck ──
const BOT = Q.has('bot');
const B = { stuck: 0, rev: 0, eT: 0, trace: [], traceT: 0 };
window.RYC.bot = B;
function bot(dt) {
  if (G.state !== 'play') return;
  const p = car.pos(), q = car.quat(), fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const nr = nearestRoad(road, p.x, p.z, roadIdx);
  const sp = Math.abs(car.fwdSpeed);
  const look = Math.round(5 + sp * 0.6);
  const T = road.pts[Math.min(road.pts.length - 1, nr.i + look)];
  const to = new THREE.Vector3(T.x - p.x, 0, T.z - p.z).normalize();
  const f = new THREE.Vector3(fwd.x, 0, fwd.z).normalize();
  const ang = Math.atan2(f.x * to.z - f.z * to.x, f.dot(to));
  let want = 13;
  for (let k = 0; k < 30; k++) { const r = road.pts[Math.min(road.pts.length - 1, nr.i + k)]; if (r.hp) want = Math.min(want, 5.5 + k * 0.35); if (r.bridge || r.ridge) want = Math.min(want, 6.5 + k * 0.1); }
  if (road.pts.slice(nr.i, nr.i + 90).some(r => r.ramp) && !road.pts.slice(Math.max(0, nr.i - 8), nr.i + 3).some(r => r.gap)) want = 19;
  if (road.pts[nr.i].gap || road.pts.slice(Math.max(0, nr.i - 25), nr.i).some(r => r.gap)) want = 5;
  if (road.pts[nr.i].wall) want = 9;
  input.steer = Math.max(-1, Math.min(1, ang * 2.6));
  input.throttle = sp < want ? 1 : 0; input.brake = sp > want + 1.5 ? 1 : 0; input.handbrake = false;
  if (!car.engineOn && car.cranking <= 0 && G.t > B.eT) { B.eT = G.t + 1.5; car.pressE(G.t); }
  if (car.engineOn && input.throttle && sp < 0.6) B.stuck += dt; else B.stuck = Math.max(0, B.stuck - dt);
  if (B.stuck > 3) { B.rev = 1.6; B.stuck = 0; }
  if (B.rev > 0) { B.rev -= dt; input.throttle = 0; input.brake = 1; input.steer = -input.steer; }
  if (car.up().y < 0.3 && car.speed < 2) { B.flipT = (B.flipT || 0) + dt; if (B.flipT > 2) { B.flipT = 0; unflip(); } }
  B.traceT -= dt; if (B.traceT <= 0) { B.traceT = 1; B.trace.push([G.timer.toFixed(0), nr.i, p.y.toFixed(1), sp.toFixed(1), car.engineOn ? 1 : 0, [...car.parts].length]); }
  B.idx = nr.i;
}
function unflip() {
  const v = car.body.linvel();
  if (Math.hypot(v.x, v.y, v.z) > 3) { toast('', 'Slow down first.', 'info'); return; }
  const p = car.pos(), yaw = car.yaw();
  car.place(p.x, p.y + 1.4, p.z, yaw);
  G.penalty += 5; G.stats.flips++;
  toast('+5 s', 'Flipped back over.', 'bad');
  audio.ratchet(8);
}
// ── undo: a trail of moments when the car was fine (upright, on its wheels); U jumps back ~5 s along it ──
const history = [];
let histT = 0, stuckT = 0;
function recordHistory(dt) {
  histT -= dt;
  if (histT > 0) return;
  histT = 0.1;
  const up = car.up();
  if (car.grounded < 3 || up.y < 0.7) return;           // only remember good moments
  const p = car.pos(), q = car.quat();
  history.push({ t: G.t, p: [p.x, p.y, p.z], q: [q.x, q.y, q.z, q.w], stack: [...G.stack] });
  while (history.length && G.t - history[0].t > 30) history.shift();
}
function undo() {
  if (!history.length) { toast('', 'Nothing to undo yet.', 'info'); return; }
  let snap = history[0];
  for (let i = history.length - 1; i >= 0; i--) if (G.t - history[i].t >= 5) { snap = history[i]; break; }
  history.length = history.indexOf(snap) + 1;            // undoing again goes further back
  car.place(snap.p[0], snap.p[1] + 0.15, snap.p[2], 0);
  car.body.setRotation({ x: snap.q[0], y: snap.q[1], z: snap.q[2], w: snap.q[3] }, true);
  car.engineOn = true; if (car.rpm < CAR.idle) car.rpm = CAR.idle;
  for (const id of snap.stack) if (parts[id].state === 'loose') install(id, true);   // parts that fell off since then come back too
  renderSystems();
  camSnap = true; stuckT = 0;
  toast('', 'Undid the last 5 seconds.', 'info');
  audio.ratchet(4, 0.03, 2200);
}
// back to the last checkpoint: every part you've found gets bolted back on there
function toCheckpoint() {
  const m = G.cp ? road.marks['cp' + G.cp].p : road.marks.spawn.p;
  car.place(m.x, m.y + 0.4, m.z, Math.atan2(-m.dx, -m.dz));
  car.engineOn = true; car.rpm = CAR.idle; car.temp = Math.min(car.temp, 0.6); car.overheated = false;
  for (const id of PART_ORDER) if (G.splits[id] != null && parts[id].state === 'loose') install(id, true);
  renderSystems();
  camSnap = true;
  toast('', G.cp ? `Back at checkpoint ${G.cp}.` : 'Back at the junkyard.', 'info');
  audio.ratchet(5);
}
function tune(dir, repeat) {
  if (!audio.ready) audio.init();
  const f = audio.freq;
  if (Math.abs(f - GLITCH_FREQ) < 0.05) { if (repeat) return; audio.freq = 107.9; G.glitchHold = 0; }
  else if (dir > 0 && f >= 107.85) {
    if (!repeat) audio.freq = 87.9;       // a fresh press wraps around
    // holding against the end stop: the dial slips (see update)
  } else if (dir < 0 && f <= 87.95) { if (!repeat) audio.freq = 107.9; }
  else audio.freq = Math.round((f + dir * 0.2) * 10) / 10;
  audio.ui('click');
  showRadio();
}
let radioShowT = 0;
function showRadio() { radioShowT = 4; renderRadio(); }
function renderRadio() {
  const el = $('radio');
  if (!audio.radioOn) { el.innerHTML = 'RADIO OFF'; el.classList.remove('glitch'); return; }
  const f = audio.freq;
  const glitch = Math.abs(f - GLITCH_FREQ) < 0.05;
  const st = STATIONS.find(s => Math.abs(s.f - f) < 0.05);
  el.classList.toggle('glitch', glitch);
  el.innerHTML = `<b>${f.toFixed(1)}</b> FM &nbsp; ${glitch ? '▓░▒█ ░▒▓' : st ? st.call + ' · ' + st.name : '· · · static · · ·'}`;
}
function beatHover() {
  if (car.airborne < 0.2) return;
  const off = audio.radio?.beatOffset();
  if (off == null || off > 0.075) { G.hoverStreak = 0; return; }
  const v = car.body.linvel();
  const push = Math.max(0, 3.6 - Math.max(0, v.y) * 0.5);
  car.body.setLinvel({ x: v.x * 1.02, y: Math.max(v.y, 0) + push, z: v.z * 1.02 }, true);
  G.hoverStreak++;
  audio.thump(audio.ctx.currentTime, 220, 60, 0.3, 0.5);
  fx.ring(car.pos());
  if (G.hoverStreak >= 2) useExploit('hover');
}

// ───────────────────────── exploits ─────────────────────────
function useExploit(id) {
  const found = store.get('found', []);
  const first = !found.includes(id);
  if (first) { found.push(id); store.set('found', found); }
  if (!G.used.has(id)) {
    G.used.add(id);
    if (G.state === 'play' || G.state === 'finishing') {
      G.cat = 'any'; renderCat();
      toast(first ? 'Exploit found: ' + EXPLOITS[id] : EXPLOITS[id], first ? `${found.length} of ${Object.keys(EXPLOITS).length} found. This run is now Any%.` : 'This run is now Any%.', 'exploit');
      audio.ui('exploit');
    }
  }
}

// ───────────────────────── UI ─────────────────────────
function setupUI() {
  $('bNew').onclick = () => { audio.init(); audio.ui('click'); startRun(false); };
  $('bCont').onclick = () => { audio.init(); audio.ui('click'); startRun(true); };
  $('bResume').onclick = () => pause(false);
  $('bRestart').onclick = () => { pause(false); store.del('save'); startRun(false); };
  $('bTitle').onclick = () => { if (audio.ctx) audio.ctx.resume(); showTitle(); };
  $('bAgain').onclick = () => startRun(false);
  $('bFinTitle').onclick = () => showTitle();
  addEventListener('pointerdown', () => audio.init(), { once: true });
}
function toast(title, small, cls = 'info', key = null, cd = 0) {
  if (key) { if (G.toastCD[key] > G.t) return; G.toastCD[key] = G.t + cd; }
  const d = document.createElement('div'); d.className = 'toast ' + cls;
  d.innerHTML = (title ? title : '') + (small ? `<small>${small}</small>` : '');
  $('toasts').appendChild(d);
  while ($('toasts').children.length > 3) $('toasts').firstChild.remove();
  setTimeout(() => d.remove(), 3500);
}
function renderSystems() {
  $('sysList').innerHTML = PART_ORDER.map(id => {
    const st = car.parts.has(id) ? 'fixed' : (G.splits[id] != null ? 'lost' : '');
    const label = st === 'fixed' ? 'fixed' : st === 'lost' ? 'fell off' : PART_INFO[id].broken.split(':')[0].split(',')[0].toLowerCase();
    return `<div class="s ${st}"><i></i>${PART_INFO[id].name} <em>${label}</em></div>`;
  }).join('');
}
function renderCat() { const el = $('cat'); el.textContent = G.cat === 'any' ? 'any%' : 'glitchless'; el.classList.toggle('any', G.cat === 'any'); }
function renderSplits() {
  const pb = store.get('pb', {})[G.cat === 'any' ? 'any' : 'glitchless'] || store.get('pb', {}).glitchless;
  const rows = [...PART_ORDER, 'done'];
  const next = rows.find(id => G.splits[id] == null);
  $('splits').innerHTML = rows.map(id => {
    const t = G.splits[id], ref = pb?.splits?.[id];
    let d = '';
    if (t != null && ref != null) d = `<span class="d ${t <= ref ? 'ahead' : 'behind'}">${fmt(t - ref, true)}</span>`;
    else d = '<span class="d"></span>';
    return `<div class="row ${id === next ? 'cur' : ''}"><span>${id === 'done' ? 'Repaired' : PART_INFO[id].name}</span>${d}<span class="tm">${t != null ? fmt(t) : ref != null ? fmt(ref) : '—'}</span></div>`;
  }).join('');
}

// ───────────────────────── camera ─────────────────────────
let camSnap = true;
const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camFwd = new THREE.Vector3(0, 0, -1);
let shake = 0;
function updateCamera(dt) {
  const p = car.pos(), q = car.quat();
  const fwd = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
  const flat = new THREE.Vector3(fwd.x, 0, fwd.z);
  if (flat.lengthSq() > 0.01) flat.normalize(); else flat.copy(camFwd);
  // follow the direction of travel when sliding fast, the nose otherwise
  const v = car.body.linvel(), hv = new THREE.Vector3(v.x, 0, v.z);
  if (hv.length() > 6 && car.fwdSpeed > 0) flat.lerp(hv.normalize(), 0.35).normalize();
  if (car.reversing && car.fwdSpeed < -2) flat.copy(camFwd);
  camFwd.lerp(flat, camSnap ? 1 : 1 - Math.exp(-dt * 3.2)).normalize();
  let want, look;
  if (G.state === 'title') {
    const a = Q.has('icon') ? 0.9 : G.t * 0.12, r = Q.has('icon') ? 5.6 : 8.5;
    want = p.clone().add(new THREE.Vector3(Math.cos(a) * r, Q.has('icon') ? 1.5 : 2.6, Math.sin(a) * r));
    // keep the car in the right third, clear of the title text
    look = p.clone().add(new THREE.Vector3(0, 0.8, 0)).add(new THREE.Vector3(Math.sin(a), 0, -Math.cos(a)).multiplyScalar(Q.has('icon') ? 0 : -2.8));
  } else if (G.state === 'finishing') {
    const g = world.garage, out = g.door.clone().sub(g.inside).setY(0).normalize();
    const a = Math.sin(G.finishT * 0.4) * 0.5;
    out.applyAxisAngle(new THREE.Vector3(0, 1, 0), a);
    want = g.door.clone().addScaledVector(out, 5.5).add(new THREE.Vector3(0, 1.2, 0));
    look = p.clone().add(new THREE.Vector3(0, 0.7, 0));
  } else if (G.camMode === 2) {
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
    want = p.clone().addScaledVector(up, 1.18).addScaledVector(fwd, 0.1).add(new THREE.Vector3(-0.35, 0, 0).applyQuaternion(q));
    look = want.clone().addScaledVector(fwd, 10);
    camera.position.copy(want); camera.up.copy(up); camera.lookAt(look);
    camera.fov = 72; camera.updateProjectionMatrix();
    camSnap = false; return;
  } else {
    const far = G.camMode === 1;
    const dist = far ? 11 : 6.6, hgt = far ? 4.2 : 2.3;
    want = p.clone().addScaledVector(camFwd, -dist).add(new THREE.Vector3(0, hgt, 0));
    look = p.clone().addScaledVector(camFwd, 3).add(new THREE.Vector3(0, 0.9, 0));
  }
  camera.up.set(0, 1, 0);
  // don't put the camera inside the mountain
  const from = p.clone().add(new THREE.Vector3(0, 1.4, 0));
  const dir = want.clone().sub(from), len = dir.length(); dir.normalize();
  const hit = physics.castRay(new R.Ray(from, dir), len, true, undefined, undefined, undefined, car.body, c => !c.parent() || c.parent().isFixed());
  if (hit && G.state !== 'finishing') want = from.clone().addScaledVector(dir, Math.max(0.6, hit.timeOfImpact - 0.35));
  if (camSnap) { camPos.copy(want); camLook.copy(look); camSnap = false; }
  camPos.lerp(want, 1 - Math.exp(-dt * (G.state === 'play' ? 7 : 3)));
  camLook.lerp(look, 1 - Math.exp(-dt * 10));
  camera.position.copy(camPos);
  if (shake > 0) { camera.position.add(new THREE.Vector3((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake)); shake *= Math.exp(-dt * 9); }
  camera.lookAt(camLook);
  const fovWant = 60 + Math.min(14, car.speed * 0.35);
  camera.fov += (fovWant - camera.fov) * Math.min(1, dt * 2); camera.updateProjectionMatrix();
}

// ───────────────────────── the loop ─────────────────────────
let last = 0, acc = 0, roadIdx = 0, eyeAdapt = 0;
const STEP = 1 / 120;
const nextFrame = Q.has('tick') ? f => setTimeout(() => f(performance.now()), 16) : f => requestAnimationFrame(f);
function frame(now) {
  nextFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  G.fpsAcc = (G.fpsAcc || 0) * 0.95 + 0.05 * (now - last + 0.0001); G.frameMs = (G.frameMs || 16) * 0.95 + 0.05 * Math.min(200, dt * 1000);
  if (G.state === 'pause' || G.state === 'loading') { renderer.render(scene, camera); return; }
  G.t += dt;
  // adaptive resolution: drop pixel density if we can't hold ~50 fps
  if (G.t > 6 && G.frameMs > 21 && renderer.getPixelRatio() > 0.9 && G.t > (G.resT || 0)) { G.resT = G.t + 4; renderer.setPixelRatio(renderer.getPixelRatio() - 0.15); }
  readInput(dt);
  const playing = G.state === 'play';
  const inp = playing ? input : { throttle: 0, brake: G.state === 'finishing' ? 1 : 0, steer: 0, handbrake: G.state !== 'play', jack: false, horn: false };
  // the speedrun clock starts the moment you try to go anywhere
  if (playing && !G.running && (input.throttle > 0 || input.brake > 0 || car.speed > 1.5 || car.cranking > 0)) { G.running = true; }
  if (playing && G.running) G.timer += dt;
  // physics
  acc += dt;
  let n = 0;
  while (acc >= STEP && n < 8) {
    car.step(STEP, inp, G.t);
    physics.step();
    car.afterStep(STEP);
    acc -= STEP; n++;
  }
  if (n === 8) acc = 0;
  handleEvents();
  if (playing) gameplay(dt);
  if (G.state === 'finishing') {
    G.finishT += dt;
    car.rust.value = Math.max(0, 1 - Math.max(0, G.finishT - 0.8) / 2.5);
    if (Math.floor(G.finishT * 2.2) !== Math.floor((G.finishT - dt) * 2.2) && G.finishT < 3.3) audio.impactGun(0.35);
    if (G.finishT > 4.2 && $('finish').classList.contains('hide')) { $('finish').classList.remove('hide'); document.body.classList.remove('playing'); }
  }
  // world + visuals
  world.update(dt, G.t);
  car.syncVisual(dt);
  for (const id of PART_ORDER) {
    const p = parts[id];
    if (p.state !== 'loose' || !p.body) continue;
    const t = p.body.translation(), r = p.body.rotation();
    p.mesh.position.set(t.x, t.y, t.z); p.mesh.quaternion.set(r.x, r.y, r.z, r.w);
    p.beacon.position.set(t.x, t.y + 4.5, t.z);
    p.beacon.material.opacity = 0.22 + Math.sin(G.t * 3) * 0.08;
    if (t.y < -30) spawnLoose(id, new THREE.Vector3(p.home.x, p.home.y + 1, p.home.z));
  }
  updateEffects(dt);
  updateCamera(dt);
  world.cull(camera.position);
  // light: sun follows the car so the shadow map stays sharp near you; tunnels shut out the sky
  const cp = car.pos();
  sun.target.position.copy(cp); sun.position.copy(cp).addScaledVector(sun.userData.dir, 150);
  const dark = world.darkness(camera.position), darkCar = world.darkness(cp);
  const dd = Math.max(dark, darkCar * 0.8);
  scene.environmentIntensity = 1 - dd * 0.985;
  sun.intensity = 3.2 * (1 - dd);
  eyeAdapt += (dd - eyeAdapt) * Math.min(1, dt * (dd > eyeAdapt ? 0.6 : 2.5));
  renderer.toneMappingExposure = 0.92 + eyeAdapt * 1.3;
  scene.fog.density = 0.0011 * (1 - dd);
  // audio
  if (audio.ready) {
    const w = car.wheels.find(w => w.contact) || car.wheels[0];
    audio.update(dt, {
      rpm: car.rpm, throttle: car.throttle, engineOn: car.engineOn, cranking: car.cranking, weakBattery: !car.has('battery'),
      sick: !car.has('oil'), stumble: car.stumble > 0, speed: car.speed, surf: w.surf, grounded: car.grounded,
      slip: Math.max(...car.wheels.map(w => w.contact ? w.slip : 0)), dark: dd, gust: G.gust || 0, scrape: G.scrape || 0,
      grind: !car.has('brakes') && car.brake > 0 ? Math.min(1, car.speed / 6) : 0,
      steam: car.overheated || car.temp > 0.9 ? 1 : 0, caveDraught: G.caveDraught || 0, horn: playing && input.horn,
      planks: car.wheels.some(w => w.contact && w.surf === 'planks'), title: G.state === 'title',
    });
  }
  updateHUD(dt);
  renderer.render(scene, camera);
}

function handleEvents() {
  for (const e of car.events) {
    switch (e.t) {
      case 'impact': {
        const v = e.v;
        if (v > 3.2) { audio.impact(Math.min(1, (v - 3) / 12)); shake = Math.min(0.6, v * 0.035); }
        else if (v > 2.2) audio.suspension(v / 4);
        if (v > 6) { G.stats.crashes++; fx.debris(car.pos(), Math.min(1, v / 15)); }
        if (v > 9.5 && G.state === 'play' && G.t - G.lastLoss > 1.2 && G.stack.length) { G.lastLoss = G.t; loseLastPart(); }
        break;
      }
      case 'stall': audio.misfire(); break;
      case 'overheat': audio.misfire(); toast('Overheating', 'Limp mode: half power until it cools. Coolant fixes this.', 'bad', 'heat', 8); break;
      case 'crank': break;
      case 'crankFail': audio.crankFail(); if (!e.short) toast('', car.has('battery') ? 'Didn\'t catch. Try again.' : 'Weak battery. Try again.', 'info', 'crank', 1.5); break;
      case 'start': audio.start(); break;
      case 'misfire': audio.misfire(); fx.puff(exhaustPos(), 0x222222, 0.9); break;
      case 'shift': audio.shift(); break;
      case 'backfire': audio.backfire(); fx.flame(exhaustPos()); shake = 0.35; break;
      case 'jack': audio.ratchet(6, 0.06, 2600); break;
      case 'jackLaunch': audio.ratchet(3, 0.02, 1800); audio.impact(0.5); shake = 0.5; break;
      case 'exploit': useExploit(e.id); break;
      case 'msg': toast('', e.text, 'info', e.text, 3); break;
      case 'ignitionOff': break;
    }
  }
  car.events.length = 0;
}
function exhaustPos() { return new THREE.Vector3(0.45, 0.4, 2.3).applyQuaternion(car.quat()).add(car.pos()); }

function gameplay(dt) {
  const p = car.pos();
  // pick up parts
  for (const id of PART_ORDER) {
    const pp = parts[id];
    if (pp.state !== 'loose' || !pp.body) continue;
    const t = pp.body.translation();
    if (Math.hypot(t.x - p.x, t.y - (p.y + 0.5), t.z - p.z) < 2.6) install(id);
  }
  // progress along the road
  const nr = nearestRoad(road, p.x, p.z, roadIdx); roadIdx = nr.i;
  const rp = road.pts[roadIdx];
  // falls: count big drops
  if (car.grounded) { if (G.airTop != null && G.airTop - p.y > 12) { G.stats.falls++; toast('', `Fell ${(G.airTop - p.y).toFixed(0)} m.`, 'bad', 'fall', 4); } G.airTop = null; }
  else G.airTop = Math.max(G.airTop ?? p.y, p.y);
  G.maxAlt = Math.max(G.maxAlt, p.y);
  // crosswind on the ridge
  G.gust = 0; car.wind = null;
  if (rp.ridge && nr.d < 12) {
    const t = G.t;
    const g = Math.max(0, Math.sin(t * 0.35) * 0.5 + Math.sin(t * 1.3 + 1) * 0.3 + (Math.sin(t * 0.23) > 0.55 ? 1.0 : 0));
    const dirSide = Math.sin(t * 0.11) > -0.2 ? 1 : -1;
    const F = g * 5200 * dirSide;
    car.wind = new THREE.Vector3(rp.nx * F, 0, rp.nz * F);
    G.gust = Math.min(1, g);
  }
  // scraping
  G.scrape = 0;
  for (const c of car.colliders) physics.contactPairsWith(c, o => { if (!o.parent() || o.parent().isFixed()) physics.contactPair(c, o, m => { if (m.numContacts() > 0) G.scrape = Math.max(G.scrape, Math.min(1, car.speed / 8)); }); });
  if (G.scrape > 0.2) fx.sparks(p.clone().add(new THREE.Vector3(0, 0.2, 0)), G.scrape);
  recordHistory(dt);
  // stuck detector: trying to move but going nowhere
  if ((input.throttle || input.brake) && car.speed < 0.6) stuckT += dt; else stuckT = Math.max(0, stuckT - dt * 2);
  // checkpoints
  for (let n = G.cp + 1; n <= 2; n++) {
    const c = road.marks['cp' + n].p;
    if (Math.hypot(p.x - c.x, p.z - c.z) < 6 && Math.abs(p.y - c.y) < 4) {
      G.cp = n; world.setCheckpoint(n); audio.ui('split');
      toast(`Checkpoint ${n}`, 'Fall off or lose a part? Press T to come back here with everything you\'ve found.', 'good');
      save();
    }
  }
  // the secret cave
  G.caveDraught = Math.max(0, 1 - Math.hypot(p.x - cave.A.x, p.z - cave.A.z) / 14) * (Math.abs(p.y - cave.A.y) < 6 ? 1 : 0);
  let inCave = false;
  for (let i = 8; i < cave.pts.length - 8; i += 2) { const c = cave.pts[i]; if (Math.hypot(p.x - c.x, p.z - c.z) < 3.5 && Math.abs(p.y - c.y) < 4) { inCave = true; break; } }
  if (inCave) useExploit('clip');
  // the radio end stop: hold "." at 107.9 and the dial slips
  if (keys.has('.') && audio.freq >= 107.85 && audio.freq < 108.05) { G.glitchHold += dt; if (G.glitchHold > 3) { audio.freq = GLITCH_FREQ; G.glitchHold = 0; audio.ui('click'); showRadio(); } }
  const moon = audio.radioOn && Math.abs(audio.freq - GLITCH_FREQ) < 0.05;
  car.gravityScale = moon ? 0.34 : 1;
  if (moon) useExploit('radio');
  // the garage
  const gar = world.garage;
  if (gar) {
    const dDoor = p.distanceTo(gar.door), dIn = p.distanceTo(gar.inside);
    const missing = PART_ORDER.filter(id => !car.parts.has(id));
    if (dIn < 4.2 && car.speed < 5) {
      if (!missing.length) finish();
      else if (G.t > (G.denyT || 0)) { G.denyT = G.t + 4; audio.ui('deny'); toast('Can\'t fix you yet', 'Still missing: ' + missing.map(id => PART_INFO[id].name.toLowerCase()).join(', '), 'bad'); }
    }
    if (dDoor < 30) drawClosedSign(missing);
  }
  // hints
  const up = car.up();
  let hint = '';
  if (!car.engineOn && car.cranking <= 0) hint = 'Engine off — press E';
  if (up.y < 0.25 && car.speed < 1.5) hint = 'Stuck? Press U to undo the last 5 seconds (or R to flip over)';
  else if (stuckT > 2.5) hint = 'Stuck? Press U to undo the last 5 seconds';
  const cpY = G.cp ? road.marks['cp' + G.cp].p.y : 0;
  if (p.y < cpY - 8 && car.grounded) hint = `Fell below checkpoint ${G.cp}? Press T to go back to it`;
  else if (G.stack.length < PART_ORDER.filter(id => G.splits[id] != null).length && !hint) hint = 'Lost a part — go get it, or press T to refit it at your checkpoint';
  $('hint').textContent = hint;
  // hold backspace to restart
  if (keys.has('backspace')) { G.holdBS += dt; $('hold').classList.remove('hide'); if (G.holdBS > 1) { G.holdBS = 0; keys.delete('backspace'); $('hold').classList.add('hide'); store.del('save'); startRun(false); } }
  else if (G.holdBS) { G.holdBS = 0; $('hold').classList.add('hide'); }
  // autosave
  G.saveT -= dt; if (G.saveT <= 0) { G.saveT = 30; save(); }
}
let lastSign = '';
function drawClosedSign(missing) {
  const key = missing.join(',');
  if (key === lastSign) return; lastSign = key;
  const s = world.garage.closed, x = s.canvas.getContext('2d'), w = s.canvas.width, h = s.canvas.height;
  x.fillStyle = '#f2ecdf'; x.fillRect(0, 0, w, h); x.strokeStyle = '#222'; x.lineWidth = 8; x.strokeRect(8, 8, w - 16, h - 16);
  x.fillStyle = '#222'; x.textAlign = 'center';
  if (!missing.length) { x.font = 'bold 64px Helvetica, Arial'; x.fillStyle = '#1f6d32'; x.fillText('OPEN', w / 2, 100); x.font = '28px Helvetica, Arial'; x.fillStyle = '#222'; x.fillText('drive in', w / 2, 170); }
  else {
    x.font = 'bold 40px Helvetica, Arial'; x.fillText('BRING:', w / 2, 60);
    x.font = '30px Helvetica, Arial'; missing.slice(0, 5).forEach((id, i) => x.fillText(PART_INFO[id].name, w / 2, 100 + i * 32));
  }
  s.tex.needsUpdate = true;
}

function updateEffects(dt) {
  const q = car.quat(), p = car.pos();
  // exhaust: blue smoke when sick, light vapour otherwise
  if (car.engineOn) {
    const rate = (!car.has('oil') ? 14 : 3) * (0.4 + car.throttle);
    G.exT = (G.exT || 0) + dt * rate;
    while (G.exT > 1) { G.exT--; fx.puff(exhaustPos(), !car.has('oil') ? 0x5d6470 : 0xbfc2c6, !car.has('oil') ? 0.55 : 0.18); }
  }
  // steam from the bonnet
  if (car.overheated || car.temp > 0.88) { G.stT = (G.stT || 0) + dt * 18; while (G.stT > 1) { G.stT--; fx.puff(new THREE.Vector3((Math.random() - 0.5) * 0.8, 1.0, -1.5).applyQuaternion(q).add(p), 0xf2f2f2, 0.5, 2.2); } }
  // dust from the tyres on loose surfaces
  for (const w of car.wheels) {
    if (!w.contact) continue;
    const loose = w.surf === 'gravel' || w.surf === 'dirt' || w.surf === 'terrain';
    const amt = (loose ? Math.min(1, car.speed / 14) * 0.6 : 0) + w.slip * 1.2;
    if (Math.random() < amt * dt * 18) fx.puff(w.point.clone().add(new THREE.Vector3(0, 0.15, 0)), loose ? 0xb3a58c : 0xd8d8d8, loose ? 0.45 : 0.35, 1.4);
  }
  fx.update(dt, camera);
}

function updateHUD(dt) {
  if (G.state === 'title') return;
  const tot = G.timer + G.penalty;
  const ck = $('clock'); ck.textContent = fmt(tot); ck.classList.toggle('idle', !G.running);
  $('spd').firstChild.textContent = Math.round(Math.abs(car.fwdSpeed) * 3.6);
  $('gear').textContent = !car.engineOn ? '–' : car.reversing ? 'R' : car.speed < 0.3 && car.throttle === 0 ? 'D' : String(car.gear);
  const rf = $('rpmFill'); rf.style.width = Math.min(100, car.rpm / 75) + '%'; rf.classList.toggle('red', car.rpm > 6600);
  const tf = $('tempFill'); tf.style.width = ((car.temp - 0.3) / 0.72 * 100).toFixed(0) + '%'; tf.classList.toggle('hot', car.temp > 0.8); tf.classList.toggle('boil', car.temp > 0.93);
  $('engine').textContent = car.cranking > 0 ? 'CRANKING…' : !car.engineOn ? 'ENGINE OFF' : car.overheated ? 'LIMP MODE' : car.stumble > 0 ? 'MISFIRING' : '';
  const p = car.pos();
  $('alt').textContent = Math.max(0, p.y).toFixed(0) + ' m';
  $('altBest').textContent = 'best ' + G.maxAlt.toFixed(0) + ' / ' + road.pts[road.pts.length - 1].y.toFixed(0) + ' m';
  radioShowT -= dt;
  const rEl = $('radio'); rEl.style.opacity = radioShowT > 0 ? 1 : 0.35;
  if (Math.floor(G.t * 4) !== Math.floor((G.t - dt) * 4)) { renderRadio(); renderSplits(); }
}

boot().catch(e => { console.error(e); $('loadtext').textContent = 'failed to load: ' + e.message; });

// ───────────────────────── test hooks ─────────────────────────
function go(name) {
  if (name === 'garage') { const g = world.garage, d = g.inside.clone().sub(g.door).normalize(); const p = g.door.clone().addScaledVector(d, -6); car.place(p.x, p.y, p.z, Math.atan2(-d.x, -d.z)); camSnap = true; return; }
  if (name === 'inside') { const g = world.garage, d = g.inside.clone().sub(g.door).normalize(); car.place(g.inside.x, g.inside.y - 0.6, g.inside.z, Math.atan2(-d.x, -d.z)); camSnap = true; return; }
  const m = road.marks[name] || (name.match(/^\d+$/) && { p: road.pts[+name] });
  if (!m) return;
  const p = m.p;
  car.place(p.x, p.y + 0.4, p.z, Math.atan2(-p.dx, -p.dz));
  camSnap = true;
}
