// BLACKWOOD MANOR — a murder mystery. You are the detective (the HUMAN man in the hat): search a two-floor
// mansion, examine clues, interview seven suspects, and accuse the killer. Every case is generated from a seed.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import * as House from './house.js';
import { CAST, VICTIM, generate, clueTexts, answer, solution, who, MOTIVES, DIFFICULTY, GREET, CONFESS, LINES } from './case.js';
import { Detective, Suspect, poseVictim, prepareSuspect } from './people.js';
import * as SND from './audio.js';

const Q = new URLSearchParams(location.search);
const MANUAL = Q.has('manual');
const $ = id => document.getElementById(id);
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt));
const wrapPi = a => { while (a > Math.PI) a -= 2 * Math.PI; while (a < -Math.PI) a += 2 * Math.PI; return a; };
const dampAngle = (a, b, k, dt) => a + wrapPi(b - a) * (1 - Math.exp(-k * dt));

// ---------------------------------------------------------------- save
const SAVE_KEY = 'blackwood.save.v1', SET_KEY = 'blackwood.settings.v1';
const settings = (() => { try { return JSON.parse(localStorage.getItem(SET_KEY)) || {}; } catch { return {}; } })();
settings.music ??= 0.6; settings.sfx ??= 1; settings.voice ??= true; settings.quality ??= 2;
settings.difficulty ??= 'intermediate'; settings.objectives ??= true;
// accessibility
settings.textSize ??= 1; settings.contrast ??= false; settings.dyslexia ??= false; settings.readClues ??= false; settings.speechRate ??= 1;
settings.flashes ??= true; settings.brightness ??= 1; settings.grain ??= true; settings.glintsAlways ??= false;
settings.sens ??= 1; settings.invertY ??= false; settings.toggleRun ??= false;
// what each difficulty changes in play (the case generator handles decoys / lies / thread clue)
const DIFFS = {
  easy: { name: 'Easy', hints: Infinity, obj: true, acc: 3, glint: 'bright', fits: true, facts: true, limit: 0, wander: 2.0, desc: 'Three accusations. Bright glints on clues. Your notebook checks who fits the evidence. The killer tells an easy lie to catch.' },
  intermediate: { name: 'Intermediate', hints: Infinity, obj: true, acc: 2, glint: 'normal', fits: false, facts: true, limit: 0, wander: 1.0, desc: 'Two accusations. Glints on clues. The occasional innocent guest who seems to fit.' },
  hard: { name: 'Hard', hints: 3, obj: true, acc: 1, glint: 'faint', fits: false, facts: true, limit: 0, wander: 1.0, desc: 'One accusation. Faint glints, only up close. Always an innocent who fits the clues: check every alibi.' },
  master: { name: 'Master', hints: 1, obj: false, acc: 1, glint: 'none', fits: false, facts: true, limit: 2 * 60 + 30, wander: 1.0, desc: 'One accusation. No glints. The killer never slips up in conversation. The police arrive at 2:30 am.' },
  hardcore: { name: 'Hardcore', hints: 0, obj: false, acc: 1, glint: 'none', fits: false, facts: false, limit: 1 * 60 + 30, wander: 0.6, desc: 'One accusation, no glints, no notebook summaries, no thread clue, two innocents who fit. Police arrive at 1:30 am. Guests move about a lot.' },
};
const DIFF_ORDER = ['easy', 'intermediate', 'hard', 'master', 'hardcore'];
const diff = () => DIFFS[G.diff || settings.difficulty] || DIFFS.intermediate;
const saveSettings = () => { try { localStorage.setItem(SET_KEY, JSON.stringify(settings)); } catch { } };
function readSave() { try { const s = JSON.parse(localStorage.getItem(SAVE_KEY)); return s && !s.done ? s : null; } catch { return null; } }

// ---------------------------------------------------------------- renderer
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: MANUAL });   // tests screenshot a frame long after it was drawn
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.15;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
const scene = new THREE.Scene(); scene.background = new THREE.Color(0x020203);
const camera = new THREE.PerspectiveCamera(50, 1, 0.05, 80);
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture; scene.environmentIntensity = 0.12;
scene.add(new THREE.HemisphereLight(0x6a7488, 0x1a120a, 0.12));
const lightning = new THREE.DirectionalLight(0xbfd4ff, 0); lightning.position.set(-10, 8, 6); scene.add(lightning);

let composer, film;
const FilmShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, grain: { value: 0.03 }, vig: { value: 1 }, res: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, grain, vig; uniform vec2 res; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){ vec2 c = vUv - 0.5; float r2 = dot(c,c); vec2 off = c * r2 * 0.005;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col *= mix(1.0, mix(1.0, 0.5, vig), smoothstep(0.08, 0.6, r2 * 1.5));
      col += (h(vUv * res + fract(time) * 91.7) - 0.5) * grain * (0.4 + 0.6 * (1.0 - dot(col, vec3(0.333))));
      gl_FragColor = vec4(col, 1.0); }`,
};
function buildComposer() {
  const q = settings.quality;
  // High keeps Retina sharpness but caps the pixel count (a full-screen 4K panel at 2x is 8 million pixels a frame)
  const budget = q >= 3 ? 1e9 : q >= 2 ? 5.2e6 : 3e6;
  const pr = Math.max(1, Math.min(devicePixelRatio, q >= 2 ? 2 : q >= 1 ? 1.25 : 1, Math.sqrt(budget / (innerWidth * innerHeight))));
  renderer.setPixelRatio(pr);
  composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q >= 1 && pr < 1.5 ? 4 : 0 }));
  composer.addPass(new RenderPass(scene, camera));
  if (q >= 3) { const ao = new GTAOPass(scene, camera, innerWidth, innerHeight); ao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 12 }); ao.blendIntensity = 0.85; composer.addPass(ao); }
  composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.5, 0.88));
  composer.addPass(new OutputPass());
  film = new ShaderPass(FilmShader); composer.addPass(film);
  resize();
}
function resize() {
  renderer.setSize(innerWidth, innerHeight, false); camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix();
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(innerWidth, innerHeight); film.uniforms.res.value.set(innerWidth, innerHeight); }
}
addEventListener('resize', () => { if (composer) buildComposer(); else resize(); });

// ---------------------------------------------------------------- the house and its lights
const house = House.build(scene, camera);
const POOL = 5, pool = [];
for (let i = 0; i < POOL; i++) { const l = new THREE.PointLight(0xffc98a, 0, 8, 2); scene.add(l); pool.push({ l, lamp: null, k: 0 }); }
const keyLight = new THREE.SpotLight(0xffd8a8, 0, 12, 1.1, 0.7, 1.4);
keyLight.castShadow = true; keyLight.shadow.mapSize.set(1024, 1024); keyLight.shadow.bias = -0.0002; keyLight.shadow.normalBias = 0.03; keyLight.shadow.camera.near = 0.3;
scene.add(keyLight, keyLight.target);
const keyPos = new THREE.Vector3(0, 3, 5);
let lampTimer = 0;
function updateLights(dt, t, room, playerPos) {
  lampTimer -= dt;
  if (lampTimer <= 0) {
    lampTimer = 0.2;
    const L = room.L;
    const scored = house.lamps.map((lm, i) => ({ i, s: lm.pos.distanceTo(playerPos) + (lm.L !== L && !(room.id === 'hall' || room.id === 'corridor') ? 9 : lm.L !== L ? 3 : 0) - (lm.room === room.id ? 4 : 0) - lm.intensity * 0.08 }));
    scored.sort((a, b) => a.s - b.s);
    const want = new Set(scored.slice(0, POOL).map(s => s.i));
    for (const p of pool) if (p.lamp !== null && !want.has(p.lamp)) p.leaving = true; else p.leaving = false;
    const have = new Set(pool.filter(p => p.lamp !== null && !p.leaving).map(p => p.lamp));
    for (const i of want) if (!have.has(i)) { const free = pool.find(p => p.lamp === null); if (free) { free.lamp = i; free.k = 0; free.leaving = false; const lm = house.lamps[i]; free.l.color.set(lm.color); free.l.distance = lm.dist; free.l.position.copy(lm.pos); } }
    // the shadow-casting key: the brightest ceiling lamp in this room
    const main = house.lamps.filter(lm => lm.room === room.id && lm.L === room.L).sort((a, b) => b.intensity - a.intensity)[0];
    if (main) keyPos.copy(main.pos);
  }
  for (const p of pool) {
    if (p.lamp === null) continue;
    p.k = clamp(p.k + (p.leaving ? -dt * 4 : dt * 3), 0, 1);
    const lm = house.lamps[p.lamp];
    const fl = lm.flicker ? 0.75 + 0.2 * Math.sin(t * 11 + p.lamp) + 0.12 * Math.sin(t * 27 + p.lamp * 3) : 1;
    p.l.intensity = lm.intensity * p.k * fl * 1.0;
    if (p.leaving && p.k <= 0) { p.lamp = null; p.leaving = false; p.l.intensity = 0; }
  }
  keyLight.position.lerp(keyPos, 1 - Math.exp(-dt * 4));
  keyLight.target.position.set(playerPos.x, playerPos.y + 0.5, playerPos.z);
  keyLight.intensity = 9;
}

// ---------------------------------------------------------------- state
const G = {
  state: 'loading', t: 0, caseT: 0, clockMin: 23 * 60 + 52, chimed: false,
  camYaw: Math.PI, camPitch: 0.2, camDist: 2.5, camTarget: new THREE.Vector3(), lastDrag: -99, camInit: false,
  room: null, roomShownT: 0, saveT: 0, flashT: 25, flash: 0, flashQ: [],
  target: null, talk: null, dlg: null, found: {}, asked: {}, cleared: {}, statements: {}, visited: {},
};
let C = null, texts = null, player = null, suspects = [], victim = null, markers = [];
const keys = new Set();
const loader = new GLTFLoader();
let loadDone = 0, loadTotal = 1;
const loadGLB = url => new Promise((res, rej) => loader.load(url, g => { loadDone++; $('loadbar').style.width = (loadDone / loadTotal * 100) + '%'; $('loadtext').textContent = `Blackwood Manor · ${loadDone}/${loadTotal}`; res(g); }, undefined, e => rej(new Error(url + ': ' + (e.message || e)))));

// ---------------------------------------------------------------- load everything
const models = {};
async function loadAll() {
  $('loadtext').textContent = 'Blackwood Manor · opening the house';
  const urls = ['human', 'human', 'motion', 'human-base-animations', ...CAST.map(c => c.model)];
  loadTotal = urls.length;
  const res = await Promise.all(urls.map(u => loadGLB(`models/${u}.glb`)));
  models.player = res[0]; models.victimBody = res[1]; models.motion = res[2]; models.moves = res[3];
  CAST.forEach((c, i) => models[c.id] = res[4 + i]);
  const stage = t => { $('loadtext').textContent = 'Blackwood Manor · ' + t; return new Promise(r => setTimeout(r, 30)); };
  await stage('the detective');
  player = new Detective(models.player, models.motion, models.moves, scene);
  await stage('the victim');
  victim = poseVictim(models.victimBody, models.moves, scene, -7.55, 4.85, -2.3);
  { const h = victim.B.Hips.getWorldPosition(new THREE.Vector3()), hd = victim.B.Head.getWorldPosition(new THREE.Vector3());   // don't walk over him
    for (const p of [h, hd, h.clone().lerp(hd, 0.5)]) house.colliders.push({ x0: p.x - 0.35, x1: p.x + 0.35, z0: p.z - 0.35, z1: p.z + 0.35, y0: 0, y1: 0.4 }); }
  for (const c of CAST) { await stage(c.name); prepareSuspect(models[c.id], models.moves); }
}

// ---------------------------------------------------------------- start / restore a case
function startCase(seed, restore) {
  G.diff = restore?.diff || settings.difficulty;
  C = generate(seed, G.diff);
  G.accLeft = restore?.accLeft ?? diff().acc; G.hintsLeft = restore?.hintsLeft ?? diff().hints;
  G.lastObj = ''; G.warned = false; G.runToggle = false;
  texts = clueTexts(C);
  G.found = restore?.found || {}; G.asked = restore?.asked || {}; G.cleared = restore?.cleared || {}; G.statements = restore?.statements || {}; G.visited = restore?.visited || {};
  G.caseT = restore?.caseT || 0; G.clockMin = restore?.clockMin || 23 * 60 + 52; G.chimed = G.clockMin >= 24 * 60;
  // suspects: everyone waits downstairs, in a place that suits them
  for (const s of suspects) { s.mixer.stopAllAction(); s.mixer.uncacheRoot(s.root); scene.remove(s.pivot); }
  suspects = [];
  for (const list of Object.values(house.npcSpots)) for (const sp of list) sp.taken = null;
  const spots = [];
  for (const room of ['lounge', 'dining', 'library', 'hall', 'kitchen']) for (const sp of house.npcSpots[room] || []) { sp.room = room; if (sp.reachable !== false) spots.push(sp); }
  let r = seed;
  const rnd = () => (r = (r * 16807 + 11) % 2147483647) / 2147483647;
  const taken = new Set();
  for (const c of CAST) {
    let options = spots.filter((s, i) => !taken.has(i));
    if (c.id === 'graves') options = options.filter(s => s.room === 'kitchen').concat(options.filter(s => s.room !== 'kitchen'));
    const pickI = c.id === 'graves' ? spots.indexOf(options[0]) : spots.indexOf(options[Math.floor(rnd() * options.length)]);
    taken.add(pickI);
    suspects.push(new Suspect(models[c.id], models.moves, c, spots[pickI], scene));
  }
  // anchors near the body
  house.anchors.body = { id: 'body', room: 'study', pos: new THREE.Vector3(-7.6, 0.35, 4.7), label: 'The body' };
  house.anchors.rug = { id: 'rug', room: 'study', pos: new THREE.Vector3(-6.75, 0.05, 5.45), label: 'Something on the rug' };
  buildMarkers();
  // the detective
  if (restore?.pos) { player.pos.set(restore.pos[0], restore.pos[1], restore.pos[2]); player.floorY = restore.pos[1]; player.yaw = restore.yaw; }
  else { player.pos.set(-2.2, 0, 6.4); player.floorY = 0; player.yaw = -2.45; }   // inside the front door, facing the study
  player.pivot.position.copy(player.pos);
  G.camYaw = player.yaw + Math.PI; G.camInit = false;
  G.room = null;
  G.lastSeen = restore?.lastSeen || {};
}
// where a guest wanders next: somewhere free, usually another room; their own room now and then
const WANDER = ['hall', 'kitchen', 'library', 'lounge', 'dining', 'corridor'];
function pickSpot(s) {
  const own = s.person.room, cur = s.spot && s.spot.room;
  const opts = [];
  for (const room of [...WANDER, ...(own ? [own] : [])]) for (const sp of house.npcSpots[room] || []) {
    if (sp.taken || sp === s.spot || !sp.node || !sp.reachable) continue;
    let w = room === cur ? 0.35 : 1;
    if (room === own) w = 2.2;
    if (s.id === 'graves' && room === 'kitchen') w = 2.5;
    if (room === 'corridor') w *= 0.6;
    opts.push([sp, w]);
  }
  let sum = opts.reduce((a, o) => a + o[1], 0), r = Math.random() * sum;
  for (const [sp, w] of opts) if ((r -= w) <= 0) { sp.room ||= roomOfSpot(sp); return sp; }
  return null;
}
function roomOfSpot(sp) { for (const [room, list] of Object.entries(house.npcSpots)) if (list.includes(sp)) return room; return null; }
function hearAt(pos, y) {   // loudness and stereo position of a sound for the detective's ears
  const dx = pos.x - camera.position.x, dz = pos.z - camera.position.z, d = Math.hypot(dx, dz);
  const sameFloor = Math.abs(y - player.floorY) < 1.8;
  const vol = clamp(1 / (1 + d * d * 0.09), 0, 1) * (sameFloor ? 1 : 0.22);
  const right = new THREE.Vector3(1, 0, 0).applyQuaternion(camera.quaternion);
  const pan = d > 0.1 ? clamp((dx * right.x + dz * right.z) / d, -1, 1) * 0.8 : 0;
  return { vol, pan };
}
const npcCtx = {
  house, pickSpot, get stayMul() { return diff().wander; }, voiceLevel: () => SND.voiceLevel(),
  onStep: s => { const { vol, pan } = hearAt(s.pos, s.pos.y); if (vol < 0.03) return; const room = house.roomAt(s.pos.x, s.pos.z, s.pos.y + 0.5); const onStairs = s.pos.y > 0.05 && s.pos.y < House.FLOOR_H - 0.05; SND.step({ speed: 1.1, vol: vol * 0.75, pan, surface: onStairs ? 'rug' : room.floor === 'marble' ? 'marble' : (room.floor === 'tile' || room.floor === 'bathTile') ? 'tile' : 'wood' }); },
  onDoor: (d, open) => { const { vol } = hearAt({ x: d.x, z: d.z }, d.L * House.FLOOR_H); SND.door(open, vol); },
};
function writeSave(flash) {
  if (!C) return;
  const s = { seed: C.seed, diff: G.diff, accLeft: G.accLeft, hintsLeft: G.hintsLeft === Infinity ? null : G.hintsLeft, lastSeen: G.lastSeen, found: G.found, asked: G.asked, cleared: G.cleared, statements: G.statements, visited: G.visited, caseT: G.caseT, clockMin: G.clockMin, pos: [player.pos.x, player.floorY, player.pos.z], yaw: player.yaw, done: false };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(s)); } catch { }
  if (flash) { const e = $('saved'); e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }
}

// ---------------------------------------------------------------- contact shadows under people
const blobTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const g = c.getContext('2d'); const gr = g.createRadialGradient(64, 64, 0, 64, 64, 64); gr.addColorStop(0, 'rgba(0,0,0,0.75)'); gr.addColorStop(0.45, 'rgba(0,0,0,0.38)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); return new THREE.CanvasTexture(c); })();
function makeBlob(w, d) { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 })); m.renderOrder = 2; scene.add(m); return m; }
const blobs = new Map();
const _v = new THREE.Vector3();
function updateBlobs() {
  const set = (key, x, y, z, w, d, ry, op) => { let b = blobs.get(key); if (!b) { b = makeBlob(1, 1); blobs.set(key, b); } b.position.set(x, y + 0.012, z); b.scale.set(w, 1, d); b.rotation.y = ry; b.material.opacity = op; b.visible = true; };
  for (const b of blobs.values()) b.visible = false;
  if (player) { const h = player.B.Hips.getWorldPosition(_v); set('player', h.x, player.floorY, h.z, 0.9 + player.jump.y, 0.75 + player.jump.y, player.yaw, clamp(1 - player.jump.y * 1.4, 0.3, 1)); }
  for (const s of suspects) { s.body(_v); set(s.id, _v.x, s.pos.y, _v.z, s.sit ? 1.0 : 0.85, s.sit ? 1.15 : 0.7, s.yaw, s.sit ? 0.7 : 1); }
  if (victim) { const h = victim.B.Hips.getWorldPosition(_v), hd = victim.B.Head.getWorldPosition(new THREE.Vector3()); set('victim', (h.x + hd.x) / 2, 0, (h.z + hd.z) / 2, 1.0, 2.1, Math.atan2(hd.x - h.x, hd.z - h.z), 0.85); }
}

// ---------------------------------------------------------------- glints: faint marks on things worth examining
const glintTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,245,220,1)'); gr.addColorStop(0.25, 'rgba(255,225,160,0.5)'); gr.addColorStop(1, 'rgba(255,200,120,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
function buildMarkers() {
  for (const m of markers) scene.remove(m.sprite);
  markers = [];
  for (const a of Object.values(house.anchors)) {
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glintTex, transparent: true, depthWrite: false, depthTest: true, opacity: 0 }));
    sp.position.copy(a.pos); sp.scale.setScalar(0.16); scene.add(sp);
    markers.push({ a, sprite: sp });
  }
}
function updateMarkers(t) {
  for (const m of markers) {
    const d = m.a.pos.distanceTo(player.pos.clone().setY(player.floorY + 1));
    const seen = G.visited[m.a.id];
    const mode = settings.glintsAlways && ['faint', 'none'].includes(diff().glint) ? 'normal' : diff().glint;
    const vis = mode === 'none' ? 0 : mode === 'faint' ? smooth(2.2, 1.2, d) * (seen ? 0.12 : 0.45) : mode === 'bright' ? smooth(7, 3, d) * (seen ? 0.35 : 1) : smooth(4.5, 2.0, d) * (seen ? 0.25 : 0.85);
    m.sprite.material.opacity = vis * (0.75 + 0.25 * Math.sin(t * 3 + m.a.pos.x));
    m.sprite.visible = vis > 0.01;
  }
}

// ---------------------------------------------------------------- input
const MOVE = { KeyW: [0, 1], ArrowUp: [0, 1], KeyS: [0, -1], ArrowDown: [0, -1], KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0] };
addEventListener('keydown', e => {
  if (e.metaKey) return;
  if (e.code === 'Tab') e.preventDefault();
  const st = G.state;
  if (st === 'title') { titleKey(e); return; }
  if (st === 'intro') { if (['Space', 'Enter', 'KeyE'].includes(e.code)) introNext(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') {
    if (st === 'notebook') { closeNotebook(); return; }
    if (st === 'clue') { closeClue(); return; }
    if (st === 'confirm') { closeConfirm(); return; }
    if (st === 'play' || st === 'pause') { togglePause(); e.preventDefault(); return; }
    if (st === 'dialogue' && e.code === 'Escape') { endTalk(); return; }
  }
  if (st === 'clue') { if (['KeyE', 'Space', 'Enter'].includes(e.code)) closeClue(); return; }
  if (st === 'notebook') { if (e.code === 'Tab' || e.code === 'KeyE') closeNotebook(); return; }
  if (st === 'dialogue') { dialogueKey(e); return; }
  if (st !== 'play') return;
  keys.add(e.code);
  if (e.code === 'KeyE' && !e.repeat) interact();
  if (e.code === 'KeyH' && !e.repeat) giveHint();
  if (e.code === 'Tab') openNotebook();
  if (e.code === 'Space' && !e.repeat) { player.jumpReq = true; e.preventDefault(); }
  if ((e.code === 'ShiftLeft' || e.code === 'ShiftRight') && !e.repeat && settings.toggleRun) { G.runToggle = !G.runToggle; toast(G.runToggle ? 'Running' : 'Walking'); }
  if (MOVE[e.code]) e.preventDefault();
});
addEventListener('keyup', e => keys.delete(e.code));
addEventListener('blur', () => keys.clear());
let dragging = false, lx = 0, ly = 0;
canvas.addEventListener('pointerdown', e => { dragging = true; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(e.pointerId); });
canvas.addEventListener('pointerup', e => { dragging = false; try { canvas.releasePointerCapture(e.pointerId); } catch { } });
canvas.addEventListener('pointermove', e => {
  if (!dragging || !(G.state === 'play')) return;
  G.camYaw -= (e.clientX - lx) * 0.006 * settings.sens; G.camPitch = clamp(G.camPitch + (e.clientY - ly) * 0.004 * settings.sens * (settings.invertY ? -1 : 1), -0.2, 1.1);
  lx = e.clientX; ly = e.clientY; G.lastDrag = G.t;
});
canvas.addEventListener('wheel', e => { G.camDist = clamp(G.camDist * Math.exp(e.deltaY * 0.0012), 1.2, 4.5); e.preventDefault(); }, { passive: false });
function inputDir() {
  let x = 0, y = 0;
  for (const k of keys) if (MOVE[k]) { x += MOVE[k][0]; y += MOVE[k][1]; }
  if (!x && !y) return null;
  return { a: G.camYaw + Math.PI + Math.atan2(-x, y), run: settings.toggleRun ? !!G.runToggle : (keys.has('ShiftLeft') || keys.has('ShiftRight')) };
}

// ---------------------------------------------------------------- interaction
function findTarget() {
  const P = player.pos, fy = player.floorY, fw = new THREE.Vector2(Math.sin(player.yaw), Math.cos(player.yaw));
  let best = null, bs = 1e9;
  const consider = (obj, pos, range) => {
    const dx = pos.x - P.x, dz = pos.z - P.z, d = Math.hypot(dx, dz);
    if (d > range || Math.abs(pos.y - (fy + 1)) > 1.7) return;
    const dot = d > 0.01 ? (dx * fw.x + dz * fw.y) / d : 1;
    if (dot < -0.1) return;
    const s = d - dot * 0.7;
    if (s < bs) { bs = s; best = obj; }
  };
  for (const s of suspects) consider({ kind: 'suspect', s }, new THREE.Vector3(s.pos.x, s.pos.y + 1, s.pos.z), 1.9);
  for (const a of Object.values(house.anchors)) consider({ kind: 'anchor', a }, a.pos, 1.55);
  for (const it of house.interactables) consider(it, it.pos, 1.5);
  return best;
}
function targetLabel(t) {
  if (!t) return '';
  if (t.kind === 'suspect') return `<kbd>E</kbd> Talk to ${t.s.person.name}`;
  if (t.kind === 'anchor') return `<kbd>E</kbd> Examine: ${t.a.label}`;
  if (t.kind === 'door') return `<kbd>E</kbd> ${t.label()}`;
  if (t.kind === 'locked') return `<kbd>E</kbd> ${t.label()}`;
  return '';
}
function interact() {
  const t = G.target; if (!t) return;
  if (t.kind === 'suspect') return startTalk(t.s);
  if (t.kind === 'anchor') return examine(t.a);
  if (t.kind === 'door') { const open = house.toggleDoor(t.door); SND.door(open); return; }
  if (t.kind === 'locked') { SND.locked(); toast(t.id === 'front' ? 'Locked and bolted. The storm has flooded the drive: nobody leaves tonight.' : 'Locked. Rain hammers on the glass.'); }
}
const FLAVOR = ['Nothing out of place.', 'You look carefully. Nothing here that matters.', 'Dusty, but undisturbed.', 'Just what you\'d expect to find. No help.'];
function examine(a) {
  G.visited[a.id] = true;
  const items = (texts[a.id] || []);
  SND.paper();
  if (!items.length) { const room = house.rooms.find(r => r.id === a.room); showClue(a.label, room ? room.name : '', [{ text: FLAVOR[(a.id.length + a.pos.x * 7 | 0) % FLAVOR.length] }], false); return; }
  let fresh = false, important = false;
  for (const it of items) { if (!G.found[it.id]) { G.found[it.id] = true; fresh = true; if (it.important) important = true; } }
  const room = house.rooms.find(r => r.id === a.room);
  showClue(items[0].title, `${a.label} · ${room ? room.name : ''}`, items, fresh);
  if (fresh) SND.sting(important && ['body', 'guestbook', 'cigarette', 'fibre', 'weapon'].some(k => items.some(i => i.id === k)));
  checkGoals();
}

// ---------------------------------------------------------------- clue card
function showClue(title, where, items, fresh) {
  G.state = 'clue'; keys.clear();
  $('cTitle').textContent = title; $('cWhere').textContent = where;
  $('cBody').innerHTML = items.map(it => `<div class="body">${it.title && items.length > 1 ? `<b>${esc(it.title)}.</b> ` : ''}${esc(it.text)}</div>`).join('');
  $('cAdded').textContent = fresh ? 'Added to your notebook' : '';
  $('clue').classList.add('show');
  if (settings.readClues) SND.speak(`${title}. ${items.map(it => it.text).join(' ')}`, NARRATOR, () => { });
}
function closeClue() { $('clue').classList.remove('show'); G.state = 'play'; if (settings.readClues) SND.stopSpeech(); }
$('clue').addEventListener('click', () => closeClue());
const esc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
function toast(msg) { const e = $('toast'); e.textContent = msg; e.classList.remove('show'); void e.offsetWidth; e.classList.add('show'); }

// ---------------------------------------------------------------- dialogue
const QUESTIONS = [
  { q: 'alibi', text: 'Where were you at twenty to eleven?' },
  { q: 'seen', text: 'Did you see or hear anything tonight?' },
  { q: 'smoke', text: 'Do you smoke?' },
  { q: 'victim', text: 'What was Lord Blackwood to you?' },
];
function startTalk(s) {
  G.state = 'dialogue'; keys.clear(); G.talk = s; player.speed = 0;
  G.dlg = { speaking: false, line: '', opts: [], sel: 0 };
  $('dialogue').classList.add('show');
  $('dName').innerHTML = `${esc(s.person.name)}<small>${esc(s.person.role)}</small>`;
  G.statements[s.id] ||= {};
  SND.prefetch(s.id, [LINES.again, ...['alibi', 'seen', 'smoke', 'victim', 'motive', 'lie'].map(q => answer(C, s.id, q))]);
  if (!G.asked[s.id]) { G.asked[s.id] = []; say(s, greet(s.person)); }
  else say(s, LINES.again);
  checkGoals();
}
function greet(p) { return GREET[p.id]; }
function say(s, line, after) {
  const d = G.dlg; d.speaking = true; d.line = line;
  $('dText').textContent = line; $('dOpts').innerHTML = ''; $('dSkip').textContent = 'space to skip';
  SND.stopSpeech();
  d.token = Math.random();
  const tok = d.token;
  SND.speak(line, s.person.voice, () => { if (G.dlg && G.dlg.token === tok) finishLine(after); }, s.id);
}
function finishLine(after) {
  const d = G.dlg; if (!d) return;
  d.speaking = false; $('dSkip').textContent = '';
  if (after) after(); else showOptions();
}
function showOptions() {
  const s = G.talk, asked = G.asked[s.id] || [];
  const opts = QUESTIONS.map(o => ({ ...o, asked: asked.includes(o.q) }));
  if (G.found['motive_' + s.id]) opts.push({ q: 'motive', text: `About this — "${MOTIVES[s.id].title}"…`, asked: asked.includes('motive') });
  if (asked.includes('alibi') && asked.includes('smoke')) opts.push({ q: 'lie', text: 'Your story doesn\'t add up.', asked: asked.includes('lie') });
  opts.push({ q: 'accuse', text: `${s.person.he ? 'He' : 'She'} did it: accuse ${s.person.short}`, accuse: true });
  opts.push({ q: 'bye', text: 'That\'s all for now.' });
  G.dlg.opts = opts; G.dlg.sel = 0;
  $('dOpts').innerHTML = opts.map((o, i) => `<button data-i="${i}" class="${o.asked ? 'asked' : ''} ${o.accuse ? 'accuse' : ''}"><span class="n">${i + 1}</span>${esc(o.text)}</button>`).join('');
  $('dOpts').querySelectorAll('button').forEach(b => b.addEventListener('click', () => choose(+b.dataset.i)));
}
function choose(i) {
  const d = G.dlg, s = G.talk; if (!d || d.speaking) return;
  const o = d.opts[i]; if (!o) return;
  SND.click();
  if (o.q === 'bye') return endTalk();
  if (o.q === 'accuse') return askConfirm(s);
  const a = answer(C, s.id, o.q);
  if (!G.asked[s.id].includes(o.q)) G.asked[s.id].push(o.q);
  G.statements[s.id][o.q] = a;
  say(s, a);
  checkGoals();
}
function dialogueKey(e) {
  const d = G.dlg; if (!d) return;
  if (d.speaking) { if (['Space', 'Enter', 'KeyE'].includes(e.code)) { SND.stopSpeech(); d.token = -1; finishLine(); } return; }
  const n = parseInt(e.key, 10);
  if (n >= 1 && n <= d.opts.length) return choose(n - 1);
  if (e.code === 'ArrowDown' || e.code === 'KeyS') { d.sel = (d.sel + 1) % d.opts.length; markSel(); }
  if (e.code === 'ArrowUp' || e.code === 'KeyW') { d.sel = (d.sel + d.opts.length - 1) % d.opts.length; markSel(); }
  if (e.code === 'Enter' || e.code === 'Space' || e.code === 'KeyE') choose(d.sel);
}
function markSel() { $('dOpts').querySelectorAll('button').forEach((b, i) => b.classList.toggle('sel', i === G.dlg.sel)); }
function endTalk() { G.dlgFor = null; SND.stopSpeech(); $('dialogue').classList.remove('show'); G.state = 'play'; G.talk = null; G.dlg = null; writeSave(); }

// ---------------------------------------------------------------- accusation
let accused = null;
function askConfirm(s) {
  accused = s; G.state = 'confirm';
  const n = CAST.filter(c => (G.asked[c.id] || []).length).length;
  $('cfTitle').textContent = `Accuse ${s.person.name}?`;
  $('cfText').textContent = `${G.accLeft > 1 ? `You have ${G.accLeft} accusations left.` : 'This ends the case. You only get one chance.'}${n < 7 ? ` You've spoken to ${n} of the 7 guests.` : ''}`;
  $('confirm').classList.add('show');
}
const NARRATOR = { pitch: 1, rate: 1, prefer: ['Daniel', 'Karen', 'Samantha', 'Alex'] };
function closeConfirm() { $('confirm').classList.remove('show'); G.state = 'dialogue'; showOptions(); }
$('cfNo').addEventListener('click', closeConfirm);
$('cfYes').addEventListener('click', () => { $('confirm').classList.remove('show'); accuse(accused); });
function accuse(s) {
  SND.stopSpeech(); $('dialogue').classList.remove('show');
  const right = s.id === C.killer;
  if (!right && G.accLeft > 1) {   // a wrong guess with tries to spare: they're cleared and the case goes on
    G.accLeft--; G.cleared[s.id] = true; G.state = 'ending';
    say2(s, LINES.wrongTry, () => {
      G.state = 'play'; G.talk = null; toast(`Wrong. ${s.person.name} is innocent. ${G.accLeft} accusation${G.accLeft > 1 ? 's' : ''} left.`); writeSave();
    });
    return;
  }
  G.state = 'ending'; SND.setTension(1);
  const K = who(C.killer);
  const line = right ? { tone: 'confess' } : null;
  const reply = right ? LINES.caught(K.id) : LINES.wrongFinal;
  say2(s, reply, () => {
    $('fade').classList.add('on');
    setTimeout(() => {
      $('fade').classList.remove('on');
      $('enTitle').textContent = right ? 'Case closed' : 'The wrong person';
      $('enVerdict').innerHTML = right ? `<span style="color:var(--gold)">${esc(K.name)} is taken away in the morning</span>` : `<span style="color:#e08a70">You accused ${esc(s.person.name)}. The real killer was ${esc(K.name)}.</span>`;
      const lines = solution(C);
      $('enStory').innerHTML = lines.map(l => `<p>${esc(l)}</p>`).join('');
      const imp = ['body', 'cigarette', 'guestbook', 'window', 'weapon', ...(C.useFibre ? ['fibre'] : []), 'habit_' + C.killer, 'motive_' + C.killer];
      const got = imp.filter(k => G.found[k]).length;
      const mins = Math.floor(G.caseT / 60), secs = Math.floor(G.caseT % 60);
      const rank = !right ? 'Constable (demoted)' : got >= imp.length - 1 && G.caseT < 1500 ? 'Chief Inspector' : got >= imp.length - 2 ? 'Inspector' : 'Detective Sergeant';
      $('enStats').innerHTML = `Difficulty: ${diff().name}<br>Key evidence found: ${got} of ${imp.length}<br>Time on the case: ${mins}m ${String(secs).padStart(2, '0')}s<br>Rank: ${rank}`;
      $('ending').classList.add('show');
      $('enStory').querySelectorAll('p').forEach((p, i) => setTimeout(() => p.classList.add('on'), 600 + i * 1400));
      try { localStorage.setItem(SAVE_KEY, JSON.stringify({ done: true })); } catch { }
    }, 900);
  });
}
function outOfTime() {
  G.state = 'ending'; SND.stopSpeech(); ['dialogue', 'clue', 'notebook', 'confirm'].forEach(id => $(id).classList.remove('show'));
  const K = who(C.killer);
  $('fade').classList.add('on');
  setTimeout(() => {
    $('fade').classList.remove('on');
    $('enTitle').textContent = 'Out of time';
    $('enVerdict').innerHTML = `<span style="color:#e08a70">The police arrived before you named anyone. ${esc(K.name)} slipped away in the confusion.</span>`;
    $('enStory').innerHTML = solution(C).map(l => `<p>${esc(l)}</p>`).join('');
    $('enStats').innerHTML = `Difficulty: ${diff().name}<br>Rank: none: the case went cold`;
    $('ending').classList.add('show');
    $('enStory').querySelectorAll('p').forEach((p, i) => setTimeout(() => p.classList.add('on'), 600 + i * 1400));
    try { localStorage.setItem(SAVE_KEY, JSON.stringify({ done: true })); } catch { }
  }, 900);
}
function say2(s, line, then) {
  G.talk = s; $('dialogue').classList.add('show'); $('dName').innerHTML = esc(s.person.name); $('dText').textContent = line; $('dOpts').innerHTML = ''; $('dSkip').textContent = '';
  G.dlg = { speaking: true, opts: [] };
  SND.speak(line, s.person.voice, () => { setTimeout(() => { $('dialogue').classList.remove('show'); G.dlg = null; then(); }, 500); }, s.id);
}
$('enNew').addEventListener('click', () => { $('ending').classList.remove('show'); newCase(); });
$('enTitleBtn').addEventListener('click', () => { $('ending').classList.remove('show'); toTitle(); });

// ---------------------------------------------------------------- notebook
let nbTab = 'suspects';
function openNotebook() { G.state = 'notebook'; keys.clear(); SND.page(); renderNotebook(); $('notebook').classList.add('show'); }
function closeNotebook() { $('notebook').classList.remove('show'); G.state = 'play'; SND.page(); }
$('nbClose').addEventListener('click', closeNotebook);
document.querySelectorAll('.tabs button[data-t]').forEach(b => b.addEventListener('click', () => { nbTab = b.dataset.t; document.querySelectorAll('.tabs button[data-t]').forEach(x => x.classList.toggle('on', x === b)); SND.page(); renderNotebook(); }));
function renderNotebook() {
  const P = $('nbPage');
  if (nbTab === 'suspects') {
    P.innerHTML = '<div class="sgrid">' + CAST.map(c => {
      const st = G.statements[c.id] || {};
      const unk = '<span class="unk">unknown</span>';
      const lefty = G.found.guestbook ? (C.left.includes(c.id) ? 'Left-handed (guest book)' : 'Right-handed (guest book)') : unk;
      const habit = G.found['habit_' + c.id] ? { gold: 'Gold-tipped black cigarettes', cigar: 'Cigars', pipe: 'A pipe', menthol: 'Menthol cigarettes', none: 'Doesn\'t smoke' }[C.habit[c.id]] + ' (room)' : unk;
      const motive = G.found['motive_' + c.id] ? esc(MOTIVES[c.id].title) : unk;
      const met = (G.asked[c.id] || []).length > 0;
      const lines = Object.entries(st).map(([k, v]) => `<div class="stmt"><i>${{ alibi: 'At 10:40', seen: 'Saw', smoke: 'Smoking', victim: 'On him', motive: 'Motive', lie: 'Pressed' }[k] || k}:</i> “${esc(v)}”</div>`).join('');
      return `<div class="scard ${G.cleared[c.id] ? 'cleared' : ''}"><button class="clr sans" data-c="${c.id}">${G.cleared[c.id] ? 'suspect again' : 'cross out'}</button><h4>${esc(c.name)}</h4><div class="role">${esc(c.role)}</div>
        ${diff().facts ? `<div class="row"><b>Wearing</b><span>${met ? esc(c.clothDesc) : unk}</span></div>` : ''}
        ${diff().facts ? `<div class="row"><b>Writes</b><span>${lefty}</span></div>
        <div class="row"><b>Smokes</b><span>${habit}</span></div>
        <div class="row"><b>Motive</b><span>${motive}</span></div>` : ''}
        ${diff().fits ? fitsRow(c) : ''}
        <div class="row"><b>Last seen</b><span>${G.lastSeen[c.id] ? `${esc(G.lastSeen[c.id].room)}, ${agoText(G.caseT - G.lastSeen[c.id].t)}` : unk}</span></div>
        ${lines || '<div class="stmt empty">Not interviewed yet.</div>'}</div>`;
    }).join('') + '</div>';
    P.querySelectorAll('.clr').forEach(b => b.addEventListener('click', () => { G.cleared[b.dataset.c] = !G.cleared[b.dataset.c]; SND.click(); renderNotebook(); }));
  } else if (nbTab === 'evidence') {
    const all = [];
    for (const [anchor, items] of Object.entries(texts)) for (const it of items) if (G.found[it.id] && !all.some(x => x.id === it.id)) all.push({ ...it, where: house.anchors[anchor] ? (house.rooms.find(r => r.id === house.anchors[anchor].room) || {}).name : '' });
    P.innerHTML = all.length ? all.map(e => `<div class="ev"><div class="w sans">${esc(e.where || '')}</div><h5>${esc(e.title)}</h5><p>${esc(e.text)}</p></div>`).join('') : '<p class="empty">Nothing yet. Start with the body in the study.</p>';
  } else {
    const g = goals();
    P.innerHTML = `<p style="font-size:17px;line-height:1.6">${VICTIM} was found dead in his study at 11:10 pm by the butler. The telephone line is cut and the storm has flooded the drive. Seven guests remain in the house. One of them is the killer.</p>
      <ul class="goals">${g.map(x => `<li class="${x.done ? 'done' : ''}">${esc(x.text)}</li>`).join('')}</ul>
      <p style="font-size:15px;color:#6e5f43;margin-top:24px">When you are certain, talk to the killer and accuse them. ${G.accLeft > 1 ? `You have ${G.accLeft} accusations left.` : 'You only get one chance.'}${diff().limit ? ` The police arrive at ${Math.floor(diff().limit / 60)}:${String(diff().limit % 60).padStart(2, '0')} am.` : ''}</p>`;
  }
}
// easy mode: does what you've found so far point at this person?
function fitsRow(c) {
  const checks = [];
  if (G.found.body && G.found.guestbook) checks.push(C.left.includes(c.id) ? '✓ left-handed' : '✗ right-handed');
  if (G.found.cigarette && G.found['habit_' + c.id]) checks.push(C.habit[c.id] === 'gold' ? '✓ smokes the brand' : '✗ different tobacco');
  if (C.useFibre && G.found.fibre && (G.asked[c.id] || []).length) checks.push(c.cloth === C.fibre ? '✓ clothes match the thread' : '✗ clothes don\'t match');
  const st = G.statements[c.id] || {};
  return `<div class="row"><b>Fits?</b><span>${checks.length ? checks.join(' · ') : '<span class="unk">find more evidence</span>'}</span></div>`;
}
// ---------------------------------------------------------------- objectives and hints
// What a sensible detective would do next, judged from what you've found and asked. Never names the killer.
const ROOM_OF = { hale: "Victoria Hale's", leo: "Leo's", turner: "Max Turner's", moreau: "Celeste Moreau's", chen: "Dr. Chen's", vane: "Ruby Vane's" };
function caseState() {
  const asked = id => (G.asked[id] || []);
  const alibiMissing = CAST.filter(c => !asked(c.id).includes('alibi'));
  const smokeMissing = CAST.filter(c => !G.found['habit_' + c.id]);
  // the killer's lie, if they named a companion: has the detective heard the companion's side?
  // innocents that alibis rule out: partners who were asked
  const fitsKnown = c => (!G.found.guestbook || C.left.includes(c.id)) && (!G.found['habit_' + c.id] || C.habit[c.id] === 'gold') && (!(C.useFibre && G.found.fibre) || c.cloth === C.fibre);
  const confirmed = c => C.with[c.id] && c.id !== C.killer && asked(c.id).includes('alibi') && asked(C.with[c.id]).includes('alibi');
  const remaining = CAST.filter(c => fitsKnown(c) && !confirmed(c));
  return { alibiMissing, smokeMissing, remaining };
}
function objective() {
  const st = caseState();
  if (!G.found.body) return ['Examine the body', 'Lord Blackwood lies in the study: the door on the left side of the hall.'];
  if (!G.found.cigarette || !G.found.window) return ['Search the study', 'Look closely around the body, the rug and the window before you leave.'];
  if (!G.found.guestbook) return ['Who writes left-handed?', 'He was struck by a left-handed attacker. Something in the hall shows how each guest writes.'];
  if (st.alibiMissing.length) return ['Ask about 10:40', `Ask ${st.alibiMissing.length === 7 ? 'every guest' : st.alibiMissing.map(c => c.short).join(', ')} where they were at twenty to eleven.`];
  if (st.smokeMissing.length) return ['Who smokes gold-tipped cigarettes?', `Search ${st.smokeMissing.map(c => c.id === 'graves' ? "Graves's shelf in the kitchen" : ROOM_OF[c.id] + ' room').slice(0, 3).join(', ')}${st.smokeMissing.length > 3 ? '…' : ''}.`];
  if (st.remaining.length > 1) return ['Narrow it down', 'Open your notebook (Tab). Cross out anyone right-handed, anyone with other tobacco, and anyone whose alibi someone else confirms.'];
  return ['Make your accusation', 'Only one guest still fits everything. Talk to them and accuse them.'];
}
function hintText() {
  const st = caseState(), [title, text] = objective();
  // more specific than the objective line
  if (!G.found.body) return 'Go through the door on the left of the hall. Walk up to Lord Blackwood and press E.';
  if (!G.found.cigarette) return 'There is something on the rug near the body. Stand over it and press E.';
  if (!G.found.window) return 'Check the study window: was anyone able to get in from outside?';
  if (!G.found.guestbook) return 'The guest book is on the little table by the front door, on the right as you face the stairs.';
  // anyone (guilty or not, so this never singles out the killer) who named a companion the detective hasn't checked with
  const vouch = CAST.map(c => [c, c.id === C.killer ? C.claim.with : C.with[c.id]]).filter(([c, w]) => w && (G.asked[c.id] || []).includes('alibi') && !(G.asked[w] || []).includes('seen'));
  if (vouch.length === 1) return 'When a guest says they were with someone at 10:40, check the story with that someone. Ask them what they saw.';
  if (vouch.length > 1) { const [c, w] = vouch[(Math.floor(G.caseT / 20)) % vouch.length]; return `${c.short} says ${c.he ? 'he' : 'she'} was with ${who(w).short} at 10:40. Check it: ask ${who(w).short}, "Did you see or hear anything tonight?"`; }
  if (st.alibiMissing.length) { const g = st.alibiMissing[0], s = suspects.find(x => x.id === g.id), last = G.lastSeen[g.id]; return `You haven't asked ${g.name} about 10:40 yet.${last ? ` You last saw ${g.he ? 'him' : 'her'} in ${last.room}.` : ''}`; }
  if (st.smokeMissing.length) { const g = st.smokeMissing[0]; return g.id === 'graves' ? "The butler keeps his things on a shelf in the kitchen, by the door to the hall. Check it for tobacco." : `Look on the nightstand in ${ROOM_OF[g.id]} room upstairs for an ashtray.`; }
  if (C.useFibre && !G.found.fibre) return 'Check the study door hinge closely. The killer left in a hurry.';
  if (st.remaining.length > 1) return `${st.remaining.length} guests still fit what you know. An alibi only counts if the other person backs it up. Ask their companions.`;
  return 'Only one guest fits every clue and has no alibi anyone backs up. When you are sure, talk to them and accuse them.';
}
function giveHint() {
  if (G.state !== 'play' || !C) return;
  const card = $('hintCard');
  if (G.hintsLeft !== Infinity && G.hintsLeft <= 0) { card.innerHTML = diff().hints === 0 ? `No hints on ${diff().name}. You're on your own, detective.` : `You've used all your hints. Trust your notebook.`; }
  else {
    if (G.hintsLeft !== Infinity) G.hintsLeft--;
    card.innerHTML = `${esc(hintText())}${G.hintsLeft !== Infinity ? `<small>${G.hintsLeft} hint${G.hintsLeft === 1 ? '' : 's'} left</small>` : ''}`;
    SND.page(); writeSave();
  }
  card.classList.remove('show'); void card.offsetWidth; card.classList.add('show');
  clearTimeout(G.hintTimer); G.hintTimer = setTimeout(() => card.classList.remove('show'), 7500);
}
function updateObjective() {
  const el = $('objective');
  const on = settings.objectives && diff().obj && G.state === 'play';
  el.classList.toggle('off', !on);
  if (!on) return;
  const [t, d] = objective(), key = t + d;
  if (key !== G.lastObj) { G.lastObj = key; el.innerHTML = `<small>${esc(t)}</small>${esc(d)}`; }
}
const agoText = s => s < 20 ? 'just now' : s < 90 ? 'a minute ago' : `${Math.round(s / 60)} minutes ago`;
function goals() {
  const talked = CAST.filter(c => (G.asked[c.id] || []).includes('alibi')).length;
  const rooms = CAST.filter(c => G.found['habit_' + c.id]).length;
  return [
    { text: 'Examine the body', done: !!G.found.body },
    { text: 'Search the study for anything the killer left behind', done: !!G.found.cigarette && !!G.found.window },
    { text: 'Read the guest book in the hall', done: !!G.found.guestbook },
    { text: `Ask every guest where they were at 10:40 (${talked}/7)`, done: talked === 7 },
    { text: `Search each guest's room or quarters (${rooms}/7)`, done: rooms === 7 },
    { text: 'Find the murder weapon (optional)', done: !!G.found.weapon },
    { text: 'Accuse the killer', done: false },
  ];
}
let lastGoalDone = 0;
function checkGoals() { const n = goals().filter(g => g.done).length; if (n > lastGoalDone && G.state !== 'loading') { if (lastGoalDone) toast('Notebook updated'); } lastGoalDone = n; }

// ---------------------------------------------------------------- title, intro, pause
let titleSel = 0;
function titleButtons() { return ['mContinue', 'mNew', 'mDiff', 'mHow', 'mSettings'].map($).filter(b => !b.disabled); }
function toTitle() {
  G.state = 'title'; document.body.classList.remove('playing');
  $('mContinue').disabled = !readSave();
  $('title').classList.add('show'); titleSel = 0; markTitle();
  ['dialogue', 'clue', 'notebook', 'pause', 'ending', 'intro', 'confirm'].forEach(id => $(id).classList.remove('show'));
  SND.setTension(0);
}
function markTitle() { titleButtons().forEach((b, i) => b.classList.toggle('sel', i === titleSel)); }
function showDiff() { const d = DIFFS[settings.difficulty]; $('mDiffName').textContent = d.name; $('diffDesc').textContent = d.desc; $('vDiff').value = settings.difficulty; }
function cycleDiff(dir) { const i = DIFF_ORDER.indexOf(settings.difficulty); settings.difficulty = DIFF_ORDER[(i + dir + DIFF_ORDER.length) % DIFF_ORDER.length]; saveSettings(); showDiff(); SND.click(); }
$('mDiff').addEventListener('click', () => cycleDiff(1));
function titleKey(e) {
  const bs = titleButtons();
  if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight' || e.code === 'KeyA' || e.code === 'KeyD') && bs[titleSel] === $('mDiff')) { cycleDiff(e.code === 'ArrowLeft' || e.code === 'KeyA' ? -1 : 1); return; }
  if (e.code === 'ArrowDown' || e.code === 'KeyS') { titleSel = (titleSel + 1) % bs.length; markTitle(); }
  if (e.code === 'ArrowUp' || e.code === 'KeyW') { titleSel = (titleSel + bs.length - 1) % bs.length; markTitle(); }
  if (e.code === 'Enter' || e.code === 'Space') bs[titleSel].click();
}
function audioOn() { SND.init(); SND.setMusic(settings.music); SND.setSfx(settings.sfx); SND.setVoice(settings.voice); SND.start(); }
$('mNew').addEventListener('click', () => { audioOn(); newCase(); });
$('mContinue').addEventListener('click', () => { audioOn(); const s = readSave(); if (!s) return; startCase(s.seed, s); $('title').classList.remove('show'); beginPlay(); });
$('mHow').addEventListener('click', () => { $('howto').classList.add('show'); });
$('howClose').addEventListener('click', () => $('howto').classList.remove('show'));
$('mSettings').addEventListener('click', () => { audioOn(); $('pause').classList.add('show'); G.prev = 'title'; G.state = 'pause'; });
function newCase() {
  // a truly random case, and never the same killer as last time
  let seed = Q.get('seed') ? +Q.get('seed') : null;
  if (!seed) {
    const r = () => { try { return crypto.getRandomValues(new Uint32Array(1))[0] % 2000000000 + 1; } catch { return Math.floor(Math.random() * 2e9) + 1; } };
    seed = r();
    for (let i = 0; i < 30 && generate(seed, settings.difficulty).killer === settings.lastKiller; i++) seed = r();
  }
  startCase(seed, null);
  settings.lastKiller = C.killer; saveSettings();
  writeSave();
  $('title').classList.remove('show');
  showIntro();
}
const INTRO = [
  'November, 1937. Blackwood Manor.',
  'A storm has cut the house off from the world. The drive is flooded and the telephone line has been cut.',
  `At ten past eleven, the butler found <span class="k">${VICTIM}</span> dead on the floor of his study.`,
  'You were the nearest detective. Seven guests are still in the house.',
  'One of them is a murderer.',
];
let introI = 0, introTimer = null;
function showIntro() {
  G.state = 'intro'; introI = 0;
  $('introText').innerHTML = INTRO.map(t => `<p>${t}</p>`).join('');
  $('introCont').classList.remove('on');
  $('intro').classList.add('show');
  const ps = $('introText').querySelectorAll('p');
  clearInterval(introTimer);
  introTimer = setInterval(() => { if (introI < ps.length) ps[introI++].classList.add('on'); else { clearInterval(introTimer); $('introCont').classList.add('on'); } }, 1500);
}
function introNext() {
  const ps = $('introText').querySelectorAll('p');
  if (introI < ps.length) { clearInterval(introTimer); ps.forEach(p => p.classList.add('on')); introI = ps.length; $('introCont').classList.add('on'); return; }
  $('intro').classList.remove('show'); beginPlay();
}
$('intro').addEventListener('click', introNext);
function beginPlay() {
  G.state = 'play'; document.body.classList.add('playing');
  lastGoalDone = goals().filter(g => g.done).length;
  setTimeout(() => toast(G.caseT < 5 ? 'The study is through the door on your left. Press Tab for your notebook.' : 'Welcome back, detective.'), 900);
}
function togglePause() {
  if (G.state === 'play') { G.state = 'pause'; G.prev = 'play'; keys.clear(); $('pause').classList.add('show'); SND.pause(true); writeSave(); }
  else if (G.state === 'pause') { $('pause').classList.remove('show'); SND.pause(false); if (G.prev === 'title') { G.state = 'title'; } else G.state = 'play'; }
}
$('pResume').addEventListener('click', togglePause);
$('pNotebook').addEventListener('click', () => { if (G.prev !== 'play') return; $('pause').classList.remove('show'); SND.pause(false); G.state = 'play'; openNotebook(); });
$('pTitle').addEventListener('click', () => { if (G.prev === 'play') writeSave(); $('pause').classList.remove('show'); SND.pause(false); toTitle(); });
function syncSettings() {
  $('vObj').checked = settings.objectives;
  $('vMusic').value = settings.music; $('vSfx').value = settings.sfx; $('vVoice').checked = settings.voice; $('vQ').value = settings.quality;
  $('vDiff').value = settings.difficulty; $('diffNote').textContent = C && G.diff && G.diff !== settings.difficulty ? `This case is ${DIFFS[G.diff].name}. New cases will be ${DIFFS[settings.difficulty].name}.` : '';
  $('aText').value = settings.textSize; $('aContrast').checked = settings.contrast; $('aDys').checked = settings.dyslexia; $('aRead').checked = settings.readClues; $('aRate').value = settings.speechRate;
  $('aFlash').checked = settings.flashes; $('aBright').value = settings.brightness; $('aGrain').checked = settings.grain; $('aGlint').checked = settings.glintsAlways;
  $('aSens').value = settings.sens; $('aInvert').checked = settings.invertY; $('aToggleRun').checked = settings.toggleRun;
  showDiff(); applyAccess();
}
function applyAccess() {
  document.documentElement.style.setProperty('--ts', settings.textSize);
  document.body.classList.toggle('hc', settings.contrast);
  document.body.classList.toggle('dys', settings.dyslexia);
  renderer.toneMappingExposure = 1.15 * settings.brightness;
  if (film) { film.uniforms.grain.value = settings.grain ? 0.03 : 0; film.uniforms.vig.value = settings.grain ? 1 : 0; }
  SND.setSpeechRate(settings.speechRate);
}
$('vObj').addEventListener('change', e => { settings.objectives = e.target.checked; saveSettings(); G.lastObj = ''; });
$('vDiff').addEventListener('change', e => { settings.difficulty = e.target.value; saveSettings(); syncSettings(); });
$('pAccess').addEventListener('click', () => { $('access').classList.add('show'); });
$('aBack').addEventListener('click', () => { $('access').classList.remove('show'); });
for (const [id, key, kind] of [['aText', 'textSize', 'num'], ['aContrast', 'contrast', 'bool'], ['aDys', 'dyslexia', 'bool'], ['aRead', 'readClues', 'bool'], ['aRate', 'speechRate', 'num'], ['aFlash', 'flashes', 'bool'], ['aBright', 'brightness', 'num'], ['aGrain', 'grain', 'bool'], ['aGlint', 'glintsAlways', 'bool'], ['aSens', 'sens', 'num'], ['aInvert', 'invertY', 'bool'], ['aToggleRun', 'toggleRun', 'bool']]) {
  $(id).addEventListener(kind === 'bool' ? 'change' : 'input', e => { settings[key] = kind === 'bool' ? e.target.checked : +e.target.value; saveSettings(); applyAccess(); });
}
$('vMusic').addEventListener('input', e => { settings.music = +e.target.value; SND.setMusic(settings.music); saveSettings(); });
$('vSfx').addEventListener('input', e => { settings.sfx = +e.target.value; SND.setSfx(settings.sfx); saveSettings(); });
$('vVoice').addEventListener('change', e => { settings.voice = e.target.checked; SND.setVoice(settings.voice); saveSettings(); });
$('vQ').addEventListener('change', e => { settings.quality = +e.target.value; buildComposer(); applyAccess(); saveSettings(); });

// ---------------------------------------------------------------- camera
const camPos = new THREE.Vector3(), lookP = new THREE.Vector3(), dir = new THREE.Vector3();
function updateCamera(dt) {
  const P = player.pos, fy = player.floorY;
  let tgt = new THREE.Vector3(P.x, fy + player.jump.y * 0.5 + 1.5, P.z);
  let yaw = G.camYaw, pitch = G.camPitch, dist = G.camDist, side = 0.35;
  if (G.state === 'dialogue' || G.state === 'confirm' || G.state === 'ending') {
    // over the detective's shoulder onto whoever is speaking
    const s = G.talk || accused;
    if (s) {
      const sp = s.pos, toS = Math.atan2(sp.x - P.x, sp.z - P.z);
      // camera beside and behind the detective, aimed at the speaker's face, which sits in the upper middle of the frame
      pitch = 0.02; dist = 2.0; side = 0;
      tgt = new THREE.Vector3(lerp(P.x, sp.x, 0.72), Math.max(fy, sp.y) + (s.sit ? 1.05 : 1.45), lerp(P.z, sp.z, 0.72));
      // pick the over-the-shoulder angle with the most room behind it (walls are everywhere in this house)
      if (G.dlgYaw === undefined || G.dlgFor !== s) {
        let bestY = toS + Math.PI + 0.62, bestD = -1;
        for (const off of [0.62, -0.62, 0.95, -0.95, 0.35, -0.35, 1.3, -1.3]) {
          const y = toS + Math.PI + off;
          const dv = new THREE.Vector3(Math.sin(y), 0.02, Math.cos(y));
          const free = house.rayDistance(tgt, dv, 2.4, fy);
          if (free > bestD + 0.25) { bestD = free; bestY = y; }
          if (free >= 2.3) break;
        }
        G.dlgYaw = bestY; G.dlgFor = s;
      }
      yaw = G.dlgYaw;
      player.face(toS, dt);
    }
  } else if (G.state === 'title') {
    yaw = G.t * 0.03 + 0.4; pitch = 0.05; dist = 0.01;
    tgt = new THREE.Vector3(0, 1.7, 7.3);
  }
  if (!G.camInit) { G.camTarget.copy(tgt); G.camInit = true; G.cyaw = yaw; G.cpitch = pitch; G.cdist = dist; }
  G.camTarget.x = damp(G.camTarget.x, tgt.x, 6, dt); G.camTarget.z = damp(G.camTarget.z, tgt.z, 6, dt); G.camTarget.y = damp(G.camTarget.y, tgt.y, 5, dt);
  if (G.state === 'play' && G.t - G.lastDrag > 1.6 && player.speed > 0.3) {
    const away = Math.abs(wrapPi(player.yaw - (G.camYaw + Math.PI)));
    G.camYaw = dampAngle(G.camYaw, player.yaw + Math.PI, 0.9 * smooth(0.3, 2, player.speed) * smooth(0.8, 0.25, away), dt);
  }
  G.cyaw = dampAngle(G.cyaw, yaw, 5, dt); G.cpitch = damp(G.cpitch, pitch, 5, dt); G.cdist = damp(G.cdist, dist, 5, dt);
  // over-the-shoulder offset so the detective doesn't block the view
  const sx = Math.cos(G.cyaw) * side, sz = -Math.sin(G.cyaw) * side;
  const base = new THREE.Vector3(G.camTarget.x + sx, G.camTarget.y, G.camTarget.z + sz);
  dir.set(Math.sin(G.cyaw) * Math.cos(G.cpitch), Math.sin(G.cpitch), Math.cos(G.cyaw) * Math.cos(G.cpitch));
  let d = G.cdist;
  if (G.state !== 'title') d = Math.min(d, house.rayDistance(base, dir, d, fy) - 0.18);
  d = Math.max(0.25, d);
  camPos.copy(base).addScaledVector(dir, d);
  const room = house.roomAt(P.x, P.z, fy + 0.5);
  const top = room.id === 'hall' || (P.x > -1.3 && P.x < 1.3 && P.z > -1.2 && P.z < 6.2) ? 6.7 : room.L * House.FLOOR_H + House.CEIL - 0.15;
  camPos.y = clamp(camPos.y, fy + 0.25, top);
  camera.position.copy(camPos);
  lookP.copy(base); lookP.y -= 0.1;
  camera.lookAt(lookP);
}

// ---------------------------------------------------------------- per frame
function onStep(kind, info) {
  if (kind === 'jump') return SND.jump();
  if (kind === 'land') return SND.land(info.impact);
  const room = house.roomAt(player.pos.x, player.pos.z, player.floorY + 0.5);
  const onStairs = player.floorY > 0.05 && player.floorY < House.FLOOR_H - 0.05;
  const surface = onStairs ? 'rug' : room.floor === 'marble' ? 'marble' : (room.floor === 'tile' || room.floor === 'bathTile') ? 'tile' : 'wood';
  SND.step({ ...info, surface });
}
function step(dt) {
  if (G.state === 'pause' || G.state === 'loading') return;
  G.t += dt;
  const playing = G.state === 'play';
  if (playing) { G.caseT += dt; G.saveT += dt; if (G.saveT > 30) { G.saveT = 0; writeSave(true); } }
  if (G.state !== 'title') {
    G.clockMin += dt / 6;                                       // a game minute every 6 seconds
    if (!G.chimed && G.clockMin >= 24 * 60) { G.chimed = true; SND.chime(12); toast('The clock strikes midnight.'); }
    const lim = diff().limit;
    if (lim && playing) {
      const left = 24 * 60 + lim - G.clockMin;
      if (left <= 15 && !G.warned) { G.warned = true; toast('Headlights on the drive. The police will be here in fifteen minutes.'); }
      if (left <= 0) outOfTime();
    }
  }
  // the detective
  const inp = playing ? inputDir() : null;
  player.lookAt = G.state === 'dialogue' && G.talk ? G.talk.pos : null;
  if (C) player.update(dt, inp, house, onStep);
  // the suspects
  house.dynamic.length = 0;
  for (const s of suspects) { s.body(_v); house.dynamic.push({ id: s.id, x: _v.x, z: _v.z, r: s.sit ? 0.42 : 0.3, y: s.pos.y }); }
  house.dynamic.push({ id: 'player', x: player.pos.x, z: player.pos.z, r: 0.27, y: player.floorY });
  updateBlobs();
  // who the detective can see: kept for the notebook's "last seen"
  if (G.state === 'play') for (const s of suspects) { const r = house.roomAt(s.pos.x, s.pos.z, s.pos.y + 0.5); if (r.id === house.roomAt(player.pos.x, player.pos.z, player.floorY + 0.5).id && Math.abs(s.pos.y - player.floorY) < 1.8) G.lastSeen[s.id] = { room: r.id.startsWith('room') ? `${(CAST.find(c => c.room === r.id) || {}).short || 'a guest'}'s room` : r.name, t: G.caseT }; }
  for (const s of suspects) s.update(dt, player.pos, G.talk === s && (G.state === 'dialogue' || G.state === 'confirm' || G.state === 'ending'), G.talk === s && G.dlg && G.dlg.speaking, npcCtx);
  const room = house.roomAt(player.pos.x, player.pos.z, player.floorY + 0.5);
  if (room !== G.room) {
    G.room = room;
    if (G.state === 'play') { const label = room.id.startsWith('room') ? `${who(CAST.find(c => c.room === room.id)?.id || 'graves').name}'s room` : room.name; $('roomName').innerHTML = `${esc(label)}<small>${room.L ? 'first floor' : 'ground floor'}</small>`; $('roomName').style.opacity = 1; G.roomShownT = 4; }
  }
  if (G.roomShownT > 0) { G.roomShownT -= dt; if (G.roomShownT <= 0) $('roomName').style.opacity = 0; }
  // lightning
  G.flashT -= dt;
  if (G.flashT <= 0) { G.flashT = 18 + Math.random() * 35; const st = 0.5 + Math.random() * 0.5; G.flashQ = [[0, st], [0.09, 0], [0.16, st * 0.7], [0.3, 0]]; G.flashStart = G.t; SND.thunder(st, 0.5 + Math.random() * 2); }
  let fl = 0;
  if (G.flashQ.length) { const e = G.t - G.flashStart; for (const [at, v] of G.flashQ) if (e >= at) fl = v; if (e > 0.5) G.flashQ = []; }
  G.flash = damp(G.flash, fl, 30, dt);
  const fl2 = settings.flashes ? G.flash : 0;   // accessibility: thunder still rolls, the light doesn't flash
  lightning.intensity = fl2 * 2.2; $('flashW').style.opacity = fl2 * 0.05;
  house.update(G.t, dt, G.clockMin, fl2);
  updateLights(dt, G.t, room, player.pos);
  updateMarkers(G.t);
  updateCamera(dt);
  // interaction prompt
  if (playing) { G.target = findTarget(); const p = $('prompt'); const lbl = targetLabel(G.target); if (lbl !== G.lastLbl) { p.innerHTML = lbl; G.lastLbl = lbl; } p.classList.toggle('on', !!lbl); }
  else $('prompt').classList.remove('on');
  // ambience by distance
  let rain = 0; for (const w of house.windows) rain = Math.max(rain, smooth(6, 1, w.position.distanceTo(camera.position)));
  const clockD = house.clocks.length ? house.clocks[0].distanceTo(player.pos.clone().setY(player.floorY + 1)) : 99;
  let fire = 0; for (const f of house.fireplaces) fire = Math.max(fire, smooth(7, 1.5, f.distanceTo(player.pos.clone().setY(player.floorY + 0.5))));
  SND.ambience({ rain: 0.3 + rain * 0.7, clock: clamp(1.4 / (1 + clockD * clockD * 0.25), 0, 1) * (player.floorY < 1 ? 1 : 0.3), fire });
  // HUD clock
  const m = Math.floor(G.clockMin) % (24 * 60), hh = Math.floor(m / 60), mm = m % 60;
  const txt = `${((hh + 11) % 12) + 1}:${String(mm).padStart(2, '0')} ${hh >= 12 ? 'pm' : 'am'}`;
  const lim = diff().limit, sub = `${diff().name}${G.accLeft > 1 ? ` · ${G.accLeft} accusations` : ''}${lim ? ` · police at ${Math.floor(lim / 60)}:${String(lim % 60).padStart(2, '0')} am` : ''}`;
  if (txt + sub !== G.clockTxt) { G.clockTxt = txt + sub; $('clockHud').innerHTML = `${txt}<small>${sub}</small>`; }
  film.uniforms.time.value = G.t;
  if ((G.objT = (G.objT || 0) + dt) > 0.5) { G.objT = 0; updateObjective(); }
}
const _frustum = new THREE.Frustum(), _pm = new THREE.Matrix4(), _sph = new THREE.Sphere();
function cull() {
  const fy = player.floorY, L = fy > House.FLOOR_H * 0.55 ? 1 : 0;
  const room = house.roomAt(player.pos.x, player.pos.z, fy + 0.5);
  const open = room.id === 'hall' || room.id === 'corridor' || (fy > 0.05 && fy < House.FLOOR_H - 0.05);
  house.setVisibleFloor(L, open);
  camera.updateMatrixWorld(); _pm.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); _frustum.setFromProjectionMatrix(_pm);
  for (const s of suspects) {
    const sL = s.pos.y > House.FLOOR_H * 0.55 ? 1 : 0;
    const sRoom = house.roomAt(s.pos.x, s.pos.z, s.pos.y + 0.5);
    const floorOk = sL === L || (open && (sRoom.id === 'hall' || sRoom.id === 'corridor' || (s.pos.y > 0.05 && s.pos.y < House.FLOOR_H - 0.05)));
    s.body(_v); _sph.center.set(_v.x, s.pos.y + 0.9, _v.z); _sph.radius = 1.2;
    const vis = floorOk && _frustum.intersectsSphere(_sph);
    const near = Math.hypot(_v.x - player.pos.x, _v.z - player.pos.z) < 7;
    s.pivot.visible = vis || (floorOk && near);   // nearby people still throw shadows into view
    if (s.castNear !== near) { s.castNear = near; s.root.traverse(m => { if (m.isMesh) m.castShadow = near; }); }
  }
  if (victim) victim.pivot.visible = L === 0;
}
function render() { if (player) cull(); composer.render(); }
// anti-stutter: if frames keep running slow, render fewer pixels (never below 1x)
let perfT = 0, perfN = 0, perfSum = 0;
function perf(dt) {
  if (G.state === 'pause' || dt > 0.09) return;
  perfSum += dt; perfN++; perfT += dt;
  if (perfT < 2.5) return;
  const avg = perfSum / perfN; perfT = perfSum = perfN = 0;
  const pr = renderer.getPixelRatio();
  if (avg > 1 / 40 && pr > 1) { renderer.setPixelRatio(Math.max(1, pr - 0.25)); resize(); }
}
let last = performance.now(), dtS = 1 / 60;
let lastFrameAt = 0;
function frame(now) {
  if (now === undefined) now = performance.now();
  lastFrameAt = performance.now();
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 0.1); last = now;
  dtS = lerp(dtS, dt, 0.2);
  if (!MANUAL && G.state !== 'loading') { step(Math.min(dtS, 1 / 30)); render(); perf(dt); }
  if (Q.has('dbg')) { let d = $('dbg'); if (!d) { d = document.createElement('div'); d.id = 'dbg'; d.style.cssText = 'position:fixed;top:4px;left:50%;transform:translateX(-50%);color:#0f0;font:12px monospace;z-index:99'; document.body.appendChild(d); } d.textContent = `${(1 / dtS).toFixed(0)} fps pr ${renderer.getPixelRatio()} | ${SND.debugInfo()} | ${G.state} | killer ${C && C.killer}`; }
}
window.CASE = { G, get C() { return C; }, get player() { return player; }, get suspects() { return suspects; }, house, step, render, camera, renderer, scene, startCase, examine, startTalk, choose, accuse, openNotebook, closeNotebook, closeClue, endTalk, SND, settings, beginPlay };

buildComposer(); syncSettings();
loadAll().then(async () => {
  $('loadtext').textContent = 'Blackwood Manor · the guests'; await new Promise(r => setTimeout(r, 30));
  startCase(Q.get('seed') ? +Q.get('seed') : 1, null);
  document.body.classList.add('ready');
  toTitle();
  if (Q.has('start')) {   // test hook: straight into a case, optionally placed with ?at=x,y,z,yaw
    $('mNew').click(); introNext(); introNext();
    if (Q.get('at')) { const [x, y, z, yw] = Q.get('at').split(',').map(Number); player.pos.set(x, y, z); player.floorY = y; player.yaw = yw; G.camYaw = yw + Math.PI; G.camInit = false; }
  }
  requestAnimationFrame(t => { last = t; frame(t); });
  // ?timerloop: macOS stops animation frames while the screen is locked; tests then drive the loop with a timer
  if (Q.has('timerloop')) { document.body.classList.add('notrans'); setInterval(() => { if (performance.now() - lastFrameAt > 300) frame(performance.now()); }, 16); }
}).catch(e => { console.error(e); $('loadtext').textContent = 'Could not load: ' + e.message; });
