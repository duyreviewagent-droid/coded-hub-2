// GO TO RYAN! — one night, a hundred chapters, six inches tall.
// Third-person platformer in a photo-real, full-size world: Grandpa Joe's workshop, the shed, the garden,
// the kitchen, the clock room, the toy room, a snow globe, the rooftops, the lighthouse and the pier.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { PhysWorld } from './physics.js';
import { initAssets, loadEnv, makeBackdrop, loadModel, propInstance, SCALE } from './assets.js';
import { loadPerson, Player, Body as PersonBody } from './player.js';
import { Level } from './level.js';
import { Tools } from './gadgets.js';
import { makeFX, PSCALE } from './fx.js';
import * as SND from './audio.js';
import * as VOICE from './voice.js';
import { CHAPTERS, WORLDS, GADGETS, BARKS, SPEAKERS, chapterInfo, chapterWorld } from './story.js';
import { clamp, lerp, smooth, damp, wrapPi, dampAngle, mmss } from './util.js';

const Q = new URLSearchParams(location.search);
const MANUAL = Q.has('manual'), DBG = Q.has('dbg'), FRESH = Q.has('fresh');
const $ = id => document.getElementById(id);
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// ---------------------------------------------------------------- save
const SAVE_KEY = 'gotoryan.save.v1';
const save = (() => { if (FRESH) return {}; try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || {}; } catch { return {}; } })();
for (const [k, v] of Object.entries({ unlocked: 1, chapters: {}, current: null, music: 0.6, sfx: 1, voice: 1, quality: 2, dof: 1, cam: 1, cogsAll: 0, deathsAll: 0, playTime: 0, finished: false })) save[k] ??= v;
function writeSave(flash) {
  if (FRESH) return;
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch { }
  if (flash) { const s = $('saved'); s.classList.remove('show'); void s.offsetWidth; s.classList.add('show'); }
}

// ---------------------------------------------------------------- renderer + post
const canvas = $('gl');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: MANUAL });
renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1;
renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
initAssets(renderer);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.08, 6000);
const backdrop = makeBackdrop(); scene.add(backdrop);
const sun = new THREE.DirectionalLight(0xffffff, 2.5); sun.castShadow = true; scene.add(sun); scene.add(sun.target);
sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
const fill = new THREE.HemisphereLight(0xffffff, 0x444444, 0.15); scene.add(fill);

// macro-lens depth of field: things far from the focus distance go soft, like a real close-up photo
const DofShader = {
  uniforms: { tDiffuse: { value: null }, tDepth: { value: null }, focus: { value: 8 }, near: { value: 0.08 }, far: { value: 6000 }, amount: { value: 1 }, res: { value: new THREE.Vector2(1, 1) } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `#include <packing>
    uniform sampler2D tDiffuse, tDepth; uniform float focus, near, far, amount; uniform vec2 res; varying vec2 vUv;
    float dist(vec2 uv){ float d = texture2D(tDepth, uv).x; return -perspectiveDepthToViewZ(d, near, far); }
    float coc(float z){ float k = (z - focus) / max(focus, 0.5); return clamp(k > 0.0 ? k * 0.55 : -k * 0.9, 0.0, 1.0); }
    void main(){
      float z = dist(vUv); float c = coc(z) * amount;
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      if (c < 0.02) { gl_FragColor = vec4(col, 1.0); return; }
      vec2 px = 1.0 / res; float R = c * 9.0;
      vec3 acc = col; float wsum = 1.0;
      for (int i = 0; i < 12; i++) {
        float a = float(i) * 2.39996; float r = sqrt(float(i) + 0.5) / sqrt(12.0);
        vec2 o = vec2(cos(a), sin(a)) * r * R * px;
        float zs = dist(vUv + o); float cs = coc(zs) * amount;
        float w = zs < z ? cs : 1.0;          // sharp foreground doesn't bleed into blurred background
        acc += texture2D(tDiffuse, vUv + o).rgb * w; wsum += w;
      }
      gl_FragColor = vec4(acc / wsum, 1.0);
    }`,
};
class DofPass extends Pass {
  constructor() { super(); this.mat = new THREE.ShaderMaterial({ ...DofShader, uniforms: THREE.UniformsUtils.clone(DofShader.uniforms) }); this.quad = new FullScreenQuad(this.mat); }
  render(r, write, read) { this.mat.uniforms.tDiffuse.value = read.texture; this.mat.uniforms.tDepth.value = read.depthTexture; r.setRenderTarget(this.renderToScreen ? null : write); this.quad.render(r); }
}
const FilmShader = {
  uniforms: { tDiffuse: { value: null }, time: { value: 0 }, res: { value: new THREE.Vector2(1, 1) }, hurt: { value: 0 }, flash: { value: 0 }, fade: { value: 0 }, warm: { value: 0.5 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float time, hurt, flash, fade, warm; uniform vec2 res; varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5; float r2 = dot(c,c);
      vec2 off = c * r2 * 0.006;
      vec3 col = vec3(texture2D(tDiffuse, vUv + off).r, texture2D(tDiffuse, vUv).g, texture2D(tDiffuse, vUv - off).b);
      col = mix(col, col * vec3(1.05, 1.0, 0.93), warm);
      col *= mix(1.0, 0.62, smoothstep(0.12, 0.75, r2 * 1.6));
      col = mix(col, vec3(0.5, 0.03, 0.02), smoothstep(0.1, 0.55, r2) * hurt * 0.7);
      col += flash;
      float l = dot(col, vec3(0.3,0.59,0.11));
      col += (h(vUv * res + fract(time) * 91.7) - 0.5) * 0.022 * (0.4 + 0.6 * (1.0 - l));
      gl_FragColor = vec4(col * (1.0 - fade), 1.0);
    }`,
};
let composer, film, dof, ao;
function buildComposer() {
  const q = save.quality;
  const pr = Math.min(devicePixelRatio, q >= 3 ? 2 : q >= 2 ? 1.5 : q >= 1 ? 1.25 : 1);
  G.pr = pr; renderer.setPixelRatio(pr);
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: q >= 1 && pr < 1.5 && !Q.has('nomsaa') ? 4 : 0 });
  rt.depthTexture = new THREE.DepthTexture(1, 1); rt.depthTexture.type = THREE.UnsignedIntType;
  composer = new EffectComposer(renderer, rt);
  // each ping-pong target needs its own depth texture (sharing one makes a feedback loop)
  composer.renderTarget2.depthTexture = new THREE.DepthTexture(1, 1); composer.renderTarget2.depthTexture.type = THREE.UnsignedIntType;
  composer.addPass(new RenderPass(scene, camera));
  ao = null;
  if (q >= 3 && !Q.has('noao')) { ao = new GTAOPass(scene, camera, innerWidth, innerHeight); ao.updateGtaoMaterial({ radius: 0.6, distanceExponent: 1.5, thickness: 1.5, scale: 1.1, samples: 12 }); ao.blendIntensity = 0.8; composer.addPass(ao); }
  dof = null;
  if (save.dof && q >= 1 && !Q.has('nodof')) { dof = new DofPass(); composer.addPass(dof); }
  if (!Q.has('nobloom')) composer.addPass(new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.55, 0.92));
  composer.addPass(new OutputPass());
  film = new ShaderPass(FilmShader); composer.addPass(film);
  sun.shadow.mapSize.setScalar(q >= 2 ? 2048 : 1024); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  resize();
}
function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
  if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); film.uniforms.res.value.set(w, h); if (dof) dof.mat.uniforms.res.value.set(w * G.pr, h * G.pr); }
  PSCALE.value = h * G.pr / (2 * Math.tan(camera.fov * Math.PI / 360));
  const ov = $('overlay'); ov.width = w * devicePixelRatio; ov.height = h * devicePixelRatio; ov.style.width = w + 'px'; ov.style.height = h + 'px';
}
addEventListener('resize', resize);

// ---------------------------------------------------------------- game state
const G = {
  state: 'loading', t: 0, paused: false, chapter: 1, cp: 0, chT: 0, deaths: 0, cogs: 0, photo: false,
  camYaw: Math.PI, camPitch: 0.3, camDist: 7.5, zoom: 1, camT: V(), shake: 0, mouse: { x: innerWidth / 2, y: innerHeight / 2, inside: false, L: false, R: false }, lastManual: -9,
  pr: 1, aim: null, talking: false, saveT: 0, fade: 0, fadeTo: 0, cine: null, hurt: 0, flash: 0, lightningT: 6, idleBark: 30,
};
const phys = new PhysWorld();
const fx = makeFX(scene);
const keys = new Set();
const game = {
  scene, phys, camera, fx, G, save,
  sfx: (n, o) => SND.sfx(n, o),
  shake: (a, at) => { const d = at ? at.distanceTo(player.pos) : 0; G.shake = Math.max(G.shake, a / (1 + d * 0.05)); },
  hint, toast, bark, bark2, setTools: p => tools.set(p), updateToolsHUD, readNote, updateCogs: () => updateCogHUD(), keys, actHUD, best: k => (save.games || {})[k] || 0, setBest: (k, v) => { save.games = save.games || {}; save.games[k] = v; writeSave(true); }, logFish: (n, sz) => { save.fish = save.fish || {}; save.fish[n] = Math.max(save.fish[n] || 0, sz); }, toolsCanShoot: () => tools.pair.some(t => ['nail', 'sap', 'match', 'frost', 'snowball'].includes(t)),
  onCheckpoint, onFinish, onCog, onPhoto, bossStart, bossHP, bossDone, bossHide,
  get level() { return level; }, get player() { return player; }, get paused() { return G.paused; }, person: null, snapCamera: false,
};
let player = null, level = null, tools = null, person = null, tick = null, ryan = null;

// ---------------------------------------------------------------- UI helpers
let hintT = 0;
function hint(html, dur = 6) { const h = $('hint'); h.innerHTML = html; h.classList.add('show'); hintT = dur; }
let toastT = 0;
function toast(a, b, c = '', dur = 3.5) { $('ta').textContent = a; $('tb').textContent = b; $('tc').textContent = c; $('toast').classList.add('show'); toastT = dur; }
function show(id, on = true) { $(id).classList.toggle('show', on); }
function screens(only) { for (const id of ['title', 'chapters', 'memories', 'settings', 'pause', 'done', 'credits', 'studio']) show(id, id === only); }
function updateHearts() { const h = $('hearts'); h.innerHTML = ''; for (let i = 0; i < 3; i++) { const s = document.createElement('span'); s.className = 'h' + (player && i >= player.hp ? ' off' : ''); s.textContent = '❤️'; h.appendChild(s); } }
function updateCogHUD() { $('cogs').innerHTML = `<span class="c">⚙ ${G.cogs}</span> / ${level ? level.cogTotal : 0}${G.photo ? '<br>📷 memory found' : ''}`; }
function updateToolsHUD() {
  const el = $('tools'); el.innerHTML = '';
  if (!tools) return;
  tools.pair.forEach((n, i) => {
    if (!n) return; const g = GADGETS[n];
    const d = document.createElement('div'); d.className = 'tool'; d.innerHTML = `<span class="ic">${g.icon}</span><div><div class="b">${i ? 'RIGHT CLICK / E' : 'LEFT CLICK / Q'}</div>${g.name}</div>`; el.appendChild(d);
  });
  $('fuel').style.display = tools.has('rocket') ? 'block' : 'none';
}
function fade(to, sec = 0.45) { G.fadeTo = to; G.fadeSpeed = 1 / sec; }
const wait = s => new Promise(r => setTimeout(r, s * 1000));

// ---------------------------------------------------------------- things you can use (E)
function nearUsable() {
  if (!level || G.state !== 'play') return null;
  let best = null, bd = 1e9; const p = player.pos;
  for (const u of level.usables) { if (!u.available || !u.alive) continue; const d = Math.hypot(u.pos.x - p.x, u.pos.z - p.z); if (d < u.r && Math.abs(u.pos.y - p.y) < 3 && d < bd) { bd = d; best = u; } }
  return best;
}
function actHUD(html) { const a = $('act'); if (html) { a.innerHTML = html; a.classList.add('show'); } else a.classList.remove('show'); }
function readNote(text) { SND.sfx('paper'); $('notetext').textContent = text; show('note'); G.paused = true; G.reading = true; }
function closeNote() { show('note', false); G.paused = false; G.reading = false; SND.sfx('paper'); }

// ---------------------------------------------------------------- dialogue
let talkSkip = false, talkSkipAll = false;
async function say(lines, { cine = false } = {}) {
  // text only (no voices): each line types out, then stays long enough to read. Enter skips ahead.
  G.talking = true; talkSkipAll = false;
  for (const [s, text] of lines) {
    if (talkSkipAll) break;
    talkSkip = false;
    $('twho').textContent = SPEAKERS[s].name; $('twho').className = 'who ' + s; $('ttxt').textContent = '';
    show('talk'); G.speaker = s;
    const readT = text.length * 0.055 + 1.3, t0 = performance.now();
    let shown = 0, voiceDone = true;
    const v = VOICE.playLine(s, text); voiceDone = false; v.then(r => { voiceDone = true; if (r) G.hadVoice = true; });
    let hasVoice = VOICE.hasLine(s, text);
    while (!talkSkipAll) {
      await wait(0.03);
      const el = (performance.now() - t0) / 1000;
      const n = Math.min(text.length, Math.floor(el * 42));
      if (n !== shown) { shown = n; $('ttxt').textContent = text.slice(0, n); }
      if (talkSkip) { if (shown < text.length && !hasVoice) { shown = text.length; $('ttxt').textContent = text; talkSkip = false; continue; } break; }
      if (hasVoice ? (voiceDone && el > 0.4) : el > readT + text.length / 42) break;
    }
    $('ttxt').textContent = text; SND.stopClip();
    await wait(0.12);
  }
  show('talk', false); G.talking = false; G.speaker = null;
}
let barkT = 0;
function bark(kind) { const a = BARKS[kind]; if (!a || G.talking) return; bark2('T', a[Math.floor(Math.random() * a.length)]); }
function bark2(s, text) {
  if (G.talking || barkT > 0) return; barkT = 4;
  $('twho').textContent = SPEAKERS[s].name; $('twho').className = 'who ' + s; $('ttxt').textContent = text; show('talk'); G.speaker = s;
  VOICE.playLine(s, text);
  setTimeout(() => { if (!G.talking) { show('talk', false); G.speaker = null; } }, Math.max(2500, text.length * 75));
}

// ---------------------------------------------------------------- loading
async function boot() {
  buildComposer();
  const step = (t, p) => { $('loadtext').textContent = t; $('loadbar').style.width = p + '%'; };
  step('Waking up Cal…', 10);
  person = await loadPerson('models/human.glb'); game.person = person;
  step('Teaching him to run…', 45);
  player = new Player(person, scene, { sfx: (n, o) => SND.sfx(n, o), event: playerEvent });
  tools = new Tools(game);
  // Tick: Grandpa's pocket watch, floating at Cal's shoulder
  const pw = await loadModel('pocket_watch');
  tick = new THREE.Group(); const tw = propInstance(pw, 5); tw.position.y = -0.26; tick.add(tw);
  const tl = new THREE.PointLight(0xffd090, 1.5, 3, 2); tick.add(tl); tick.userData.light = tl; scene.add(tick);
  tick.traverse(o => { if (o.isMesh) { o.castShadow = true; if (o.material.metalness > 0.5) { o.material = o.material.clone(); o.material.emissive = new THREE.Color(0x3a2400); o.material.emissiveIntensity = 0.4; } } });
  step('Building the workshop…', 60);
  level = new Level(game);
  await openChapter(save.current ? save.current.n : 1, { title: true });
  await VOICE.refresh();
  step('Ready', 100);
  $('loading').classList.remove('show');
  if (!MANUAL) requestAnimationFrame(frame);
  if (Q.has('ch')) { const n = +Q.get('ch'); save.unlocked = Math.max(save.unlocked, n); toTitle(); await startChapter(n, { cp: +(Q.get('cp') || 0), skipIntro: Q.has('nointro') }); }
  else toTitle();
}

// set up a chapter's world (used by the title screen too)
let worldLoaded = -1, building = false;
async function openChapter(n, o = {}) {
  building = true;
  tools && tools.reset();
  level.unload();
  const wi = chapterWorld(n);
  const W = WORLDS[wi];
  const envP = loadEnv(W.hdri);
  await level.build(n, p => { if (!o.title) $('loadbar').style.width = (p * 80) + '%'; });
  const env = await envP;
  const K = level.kit;
  if (env) { scene.environment = env.env; backdrop.material.uniforms.map.value = env.bg; G.sunDir = env.sunDir.clone(); if (G.sunDir.y < 0.25) { G.sunDir.y = 0.25; G.sunDir.normalize(); } }
  scene.environmentIntensity = K.light.env * 0.8;
  renderer.toneMappingExposure = K.light.exp;
  backdrop.material.uniforms.gain.value = K.light.bg; backdrop.material.uniforms.tint.value.set(K.light.bgTint ?? 0xffffff);
  backdrop.material.uniforms.fogc.value.set(K.light.fog[0]); backdrop.material.uniforms.fogk.value = K.fogBank ? 0.55 : 0.12;
  backdrop.material.uniforms.blur.value = 2.6;
  sun.color.set(K.light.sun); sun.intensity = K.light.sunI * 1.6;
  scene.fog = new THREE.FogExp2(K.light.fog[0], K.light.fog[1]);
  fx.setWeather(K.weather);
  film.uniforms.warm.value = wi === 7 || wi === 3 ? 0.1 : 0.55;
  // Ryan (normal size — a giant to you), sitting on the pier bench, in the last world
  if (ryan) { scene.remove(ryan.pivot); ryan = null; }
  if (wi === 9) await placeRyan(n);
  worldLoaded = wi; building = false;
  updateCogHUD();
}
const RYAN_OFF = +(new URLSearchParams(location.search).get("roff") ?? -2.2);
async function placeRyan(n) {
  if (!game.ryanPerson) game.ryanPerson = await loadPerson('models/coach.glb');
  const rb = new PersonBody(game.ryanPerson, scene, { clone: true });
  const E = level.endF, fin = n === 100;
  // the end of the pier: a wide plank deck on piles, with Ryan (normal size — a giant to you) on a bench
  const f0 = fin ? 8 : 230, f1 = fin ? 62 : 300, side = fin ? 0 : 30;
  const deck = level.plat(E, f0, f1, side, 0, fin ? 40 : 60, { h: 1.2, mat: level.kit.plat[0], noSkin: true, support: false });
  if (!fin) level.phys.remove(deck.body);
  const pileM = level.kit.support;
  for (let f = f0 + 4; f < f1; f += 12) for (const s of [-1, 1]) { const p = E.w(f, side + s * (fin ? 18 : 28), 0); const h = p.y - level.floorY; const m = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, h, 14), pileM); m.position.set(p.x, p.y - h / 2 - 1.2, p.z); m.castShadow = true; level.group.add(m); }
  const benchAt = E.w(fin ? 44 : 262, side, 0);
  const benchM = await loadModel('painted_wooden_bench');
  const bench = propInstance(benchM, SCALE); bench.position.copy(benchAt); bench.rotation.y = E.yaw - Math.PI / 2; level.group.add(bench);
  rb.pivot.scale.setScalar(SCALE); rb.pivot.position.copy(benchAt).addScaledVector(V(Math.cos(E.yaw), 0, -Math.sin(E.yaw)), RYAN_OFF); rb.pivot.rotation.y = E.yaw + Math.PI;
  const sm = await loadModel('vintage_suitcase'); const sc = propInstance(sm, SCALE); sc.position.copy(E.w(fin ? 36 : 254, side + 9, 0)); sc.rotation.y = E.yaw + 0.3; level.group.add(sc);
  const hm = await loadModel('fishermans_hat'); const hat = propInstance(hm, SCALE); hat.position.copy(E.w(fin ? 40 : 258, side - 8, 0)); level.group.add(hat);
  ryan = rb; ryan.sitT = 0;
  if (fin) {
    // the finish is right at his feet
    const ex = level.ents.find(e => e.constructor.name === 'Exit');
    if (ex) { const at = E.w(34, 0, 0); ex.pos.copy(at); ex.obj.position.copy(at); }
    level.endPos = E.w(34, 0, 0);
    const bs = bench.userData.size;
    level.phys.add(new (await import('./physics.js')).Body({ x: benchAt.x, y: benchAt.y + bs.y * 0.25, z: benchAt.z, hx: bs.x / 2, hy: bs.y * 0.25, hz: bs.z / 2, yaw: E.yaw }));
  }
  level.phys.rebuild();
}

// ---------------------------------------------------------------- flow
function toTitle() {
  G.state = 'title'; G.paused = false; screens('title'); show('hud', false); show('letter', false);
  $('bContinue').style.display = save.current || Object.keys(save.chapters).length ? '' : 'none';
  const done = Object.values(save.chapters).filter(c => c.done).length, photos = Object.values(save.chapters).filter(c => c.photo).length;
  $('prog').textContent = done ? `${done} of 100 chapters · ${photos} memories · ${save.cogsAll.toLocaleString()} cogs · ${mmss(save.playTime)} played` : '';
  player.reset(level.startPos.clone().add(V(0, 0, 0)), Math.PI * 0.85); player.mode = 'cine';
  tools.set(null);
  SND.playMusic('title');
  G.titleT = 0;
}
async function startChapter(n, o = {}) {
  SND.init(); SND.resume();
  screens(null); show('hud', false);
  fade(1, 0.35); await wait(0.4);
  $('loading').classList.add('show'); $('loadtext').textContent = `Chapter ${n} — ${CHAPTERS[n - 1][0]}`; $('loadbar').style.width = '5%';
  await wait(0.05);
  G.chapter = n; G.chT = o.keepTime ? G.chT : 0; G.deaths = o.keepTime ? G.deaths : 0; G.cogs = 0; G.photo = false;
  await openChapter(n);
  $('loading').classList.remove('show');
  const info = chapterInfo(n);
  // checkpoint resume
  let cpIdx = o.cp || 0; if (cpIdx >= level.checkpoints.length) cpIdx = 0;
  G.cp = cpIdx;
  for (let i = 1; i <= cpIdx; i++) if (level.checkpoints[i]) level.checkpoints[i].on = true;
  const cp = level.checkpoints[cpIdx];
  player.reset(cp.pos.clone(), cp.yaw); tools.set(level.tools); updateHearts(); updateCogHUD();
  G.camYaw = cp.yaw + Math.PI; G.camPitch = 0.3; snapCam();
  save.current = { n, cp: cpIdx }; writeSave();
  SND.playMusic(WORLDS[info.world].music); SND.setAmbience(WORLDS[info.world].id);
  G.state = 'play'; G.paused = false; show('hud'); fade(0, 0.8);
  $('chap').textContent = `${n}. ${info.title} — ${WORLDS[info.world].name}`;
  if (!o.skipIntro && cpIdx === 0) {
    toast(`Chapter ${n}`, info.title, WORLDS[info.world].sub, 4.5);
    await intro(info);
  } else toast(`Chapter ${n}`, info.title, cpIdx ? 'from the last checkpoint' : WORLDS[info.world].sub);
  if (n === 1 && cpIdx === 0) { await wait(0.5); hint('<b>WASD</b> to run · <b>Space</b> to jump (twice for a double jump) · move the mouse to the screen edge to turn the camera', 9); }
}
async function intro(info) {
  G.state = 'intro'; show('letter'); player.mode = 'cine';
  if (info.n === 1) player.startAct('wake', { lock: true, speed: 0.6, fadeIn: 0.01, fadeOut: 0.4 });
  G.cine = { t: 0, yaw: player.yaw + 2.2, dist: 5.5, h: 1.2 };
  await say(info.intro, { cine: true });
  G.cine = null; show('letter', false);
  if (G.state === 'intro') { G.state = 'play'; player.mode = 'move'; player.act = null; }
  snapCam(true);
}
// ---- events from the level
function onCheckpoint(c) {
  if (c.idx > G.cp) { G.cp = c.idx; save.current = { n: G.chapter, cp: c.idx }; writeSave(true); }
  player.hp = 3; updateHearts();
  SND.sfx('checkpoint'); toast('', 'Checkpoint', '', 1.6);
  if (Math.random() < 0.35) bark('checkpoint');
}
function onCog() { G.cogs++; SND.sfx('cog'); updateCogHUD(); }
function onPhoto() { G.photo = true; SND.sfx('photo'); toast('A memory', '📷', CHAPTERS[G.chapter - 1][3], 6); bark('photo'); updateCogHUD(); fx.sparkle(player.pos.clone().add(V(0, 1.5, 0)), 30, [1, 0.9, 0.6], 1.5); }
async function onFinish() {
  if (G.state !== 'play') return;
  G.state = 'outro'; SND.sfx('finish'); tools.reset(); actHUD(null);
  const n = G.chapter, info = chapterInfo(n);
  player.mode = 'cine'; player.vel.set(0, 0, 0);
  player.startAct(n === 100 ? 'yes' : 'yes', { lock: true });
  // record
  const rec = save.chapters[n] || {};
  rec.done = true; rec.best = Math.min(rec.best || 1e9, G.chT); rec.cogs = Math.max(rec.cogs || 0, G.cogs); rec.cogTotal = level.cogTotal; rec.photo = rec.photo || G.photo; rec.deaths = G.deaths;
  save.chapters[n] = rec; save.unlocked = Math.max(save.unlocked, Math.min(100, n + 1)); save.cogsAll += G.cogs; save.current = n < 100 ? { n: n + 1, cp: 0 } : null;
  writeSave(true);
  show('letter'); G.cine = { t: 0, yaw: player.yaw + 2.6, dist: n === 100 ? 34 : 6, h: n === 100 ? 9 : 1.4, look: n === 100 && ryan ? ryan.pivot.position.clone().add(V(0, 9, 0)) : null };
  if (n === 100) { SND.playMusic('finale'); }
  await say(info.outro);
  show('letter', false); G.cine = null;
  if (n === 100) { save.finished = true; writeSave(); return credits(); }
  // the done card
  $('dk').textContent = `Chapter ${n} complete`; $('dtitle').textContent = info.title;
  $('dtime').textContent = mmss(G.chT); $('dcogs').textContent = `${G.cogs}/${level.cogTotal}`; $('ddeaths').textContent = G.deaths; $('dmem').textContent = G.photo ? 'Found' : 'Missed';
  $('dpol').innerHTML = G.photo ? `<div class="pol"><div class="ph">📷</div><div class="cap">${info.memory}</div><div class="no">CHAPTER ${n}</div></div>` : '';
  $('dNext').textContent = (n % 10 === 0) ? `On to ${WORLDS[chapterWorld(n + 1)].name}` : 'Next chapter';
  G.state = 'done'; screens('done'); show('hud', false);
}
function credits() {
  G.state = 'credits'; screens('credits'); show('hud', false);
  $('credtext').innerHTML = `Cal and Ryan kept the house. They finished Grandpa’s clock together that winter. It needed both of them.<br><br>Thank you for playing.<br><br><span style="font-size:14px">Props, textures and photo backdrops: Poly Haven (CC0). Motion capture: Quaternius / Mesh2Motion (CC0) and Mixamo. Footsteps: Kenney (CC0).</span>`;
}
async function respawn() {
  G.deaths++; save.deathsAll++;
  fade(1, 0.35); await wait(0.45);
  const cp = level.checkpoints[G.cp] || level.checkpoints[0];
  tools.reset(); tools.set(level.curPair || level.tools);
  player.reset(cp.pos.clone(), cp.yaw); updateHearts();
  if (level.chaser) level.chaser.reset();
  if (level.boss && level.boss.reset) level.boss.reset();
  // un-crumble and re-arm things near the checkpoint
  G.camYaw = cp.yaw + Math.PI; snapCam();
  G.state = 'play'; fade(0, 0.5);
  if (Math.random() < 0.3) bark('death');
}
function playerEvent(name, data) {
  if (name === 'dead') { if (G.state === 'play') { G.state = 'dying'; SND.sfx(data === 'fall' ? 'fall' : 'dead'); setTimeout(respawn, data === 'fall' ? 500 : 1100); } }
  if (name === 'pound') { tools.pound(data.pos); G.shake = Math.max(G.shake, 0.25); }
}
// bosses
function bossStart(name, tip) { $('bossname').textContent = name; $('bossfill').style.width = '100%'; $('bossbar').style.display = 'block'; SND.playMusic('boss', 0.8); toast('', name, '', 2.5); setTimeout(() => hint(tip, 8), 2500); }
function bossHP(f) { $('bossfill').style.width = (f * 100) + '%'; }
function bossDone() { setTimeout(() => { $('bossbar').style.display = 'none'; SND.playMusic(WORLDS[chapterWorld(G.chapter)].music); }, 1500); toast('', 'Defeated!', '', 3); }
function bossHide() { $('bossbar').style.display = 'none'; SND.playMusic(WORLDS[chapterWorld(G.chapter)].music); }

// ---------------------------------------------------------------- input
const MOVE = { KeyW: [0, 1], KeyS: [0, -1], KeyA: [-1, 0], KeyD: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
const pressed = new Set();
addEventListener('keydown', e => {
  if (e.metaKey) return;
  SND.init();
  if (G.reading) { if (['Enter', 'Escape', 'KeyE', 'Space', 'KeyP'].includes(e.code)) { closeNote(); e.preventDefault(); } return; }
  if ($('studio').classList.contains('show')) { if (e.code === 'Escape' && !VOICE.isRecording()) { VOICE.refresh(); backFromMenu(); return; } if (!e.repeat && VOICE.key(e)) e.preventDefault(); return; }
  if (G.talking && (e.code === 'Enter' || e.code === 'NumpadEnter')) { talkSkip = true; e.preventDefault(); return; }
  if (G.talking && G.state === 'intro' && e.code === 'Escape') { talkSkipAll = true; SND.stopVoice(); return; }
  if (e.code === 'KeyP' || e.code === 'Escape') { if (G.state === 'play' || G.state === 'dying') { togglePause(); e.preventDefault(); return; } if (G.paused) { togglePause(); return; } if (['chapters', 'memories', 'settings'].some(id => $(id).classList.contains('show'))) { backFromMenu(); return; } }
  if (G.state === 'title' && (e.code === 'Enter' || e.code === 'Space')) { $('bContinue').style.display !== 'none' ? continueGame() : newGame(); return; }
  if (G.state === 'done' && (e.code === 'Enter' || e.code === 'Space')) { nextChapter(); return; }
  if (e.repeat) return;
  keys.add(e.code); pressed.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
  if (G.state === 'play' && !G.paused) {
    if (e.code === 'KeyQ') tools.press(0, G.aim);
    if (e.code === 'KeyE' && level && level.acts.some(a => a.useE())) { G.usedE = true; return; }
    if (e.code === 'KeyE') { const u = nearUsable(); if (u) { u.use(); SND.sfx('ui'); G.usedE = true; } else tools.press(1, G.aim); }
  }
});
addEventListener('keyup', e => { keys.delete(e.code); if (e.code === 'KeyQ') tools && tools.release(0); if (e.code === 'KeyE') { if (G.usedE) G.usedE = false; else tools && tools.release(1); } });
addEventListener('blur', () => { keys.clear(); if (G.state === 'play') togglePause(true); });
canvas.addEventListener('contextmenu', e => e.preventDefault());
addEventListener('contextmenu', e => e.preventDefault());
addEventListener('mousemove', e => { G.mouse.x = e.clientX; G.mouse.y = e.clientY; G.mouse.inside = true; });
document.addEventListener('mouseleave', () => { G.mouse.inside = false; });
addEventListener('mousedown', e => {
  SND.init();
  if (G.state !== 'play' || G.paused || e.target.closest('button,.screen.show .panel,input,select')) return;
  const i = e.button === 2 || e.ctrlKey ? 1 : e.button === 0 ? 0 : -1; if (i < 0) return;
  // turn to face what you aim at, if standing still
  if (player.st.grounded && player.speed < 1 && G.aim) player.yaw = Math.atan2(G.aim.point.x - player.pos.x, G.aim.point.z - player.pos.z);
  tools.press(i, G.aim);
  G.mouse[i ? 'R' : 'L'] = true;
});
addEventListener('mouseup', e => { const i = e.button === 2 ? 1 : 0; G.mouse[i ? 'R' : 'L'] = false; tools && tools.release(i); });
addEventListener('wheel', e => { G.zoom = clamp(G.zoom * (1 + Math.sign(e.deltaY) * 0.08), 0.55, 1.8); }, { passive: true });

function readInput() {
  let mx = 0, my = 0;
  for (const k of keys) if (MOVE[k]) { mx += MOVE[k][0]; my += MOVE[k][1]; }
  const inp = {
    mx: clamp(mx, -1, 1), my: clamp(my, -1, 1), camYaw: G.camYaw,
    jump: pressed.has('Space'), jumpHeld: keys.has('Space'),
    dash: pressed.has('KeyF') || pressed.has('ShiftRight'),
    crouch: pressed.has('KeyC') || pressed.has('ControlLeft') || pressed.has('ControlRight'),
    sprint: keys.has('ShiftLeft'),
  };
  pressed.clear();
  return inp;
}

// ---------------------------------------------------------------- camera
const camPos = V(), lookAt = V();
function snapCam(soft) { G.camT.copy(player.pos).add(V(0, 1.4 * player.size, 0)); G.camSnap = soft ? 0.5 : 1; }
function updateCamera(dt) {
  if (G.state === 'title') {
    G.titleT += dt;
    const c = player.pos.clone().add(V(0, 1.1, 0));
    const a = Math.PI * 0.85 + Math.sin(G.titleT * 0.06) * 0.5 + 0.5;
    camera.position.set(c.x + Math.sin(a) * 4.6, c.y + 0.7 + Math.sin(G.titleT * 0.1) * 0.2, c.z + Math.cos(a) * 4.6);
    // keep Cal on the right third, clear of the menu
    const side = V(Math.cos(a), 0, -Math.sin(a));
    lookAt.copy(c).addScaledVector(side, -2.0).add(V(0, 0.15, 0)); camera.lookAt(lookAt);
    G.focus = camera.position.distanceTo(c);
    return;
  }
  if (G.cine) {
    G.cine.t += dt;
    const c = G.cine.look || player.pos.clone().add(V(0, G.cine.h, 0));
    const a = G.cine.yaw + G.cine.t * 0.08;
    const d = G.cine.dist;
    const want = V(c.x + Math.sin(a) * d, c.y + 0.4 + d * 0.12, c.z + Math.cos(a) * d);
    if (!G.cine.init) { camera.position.copy(want); G.cine.init = true; } else camera.position.lerp(want, 1 - Math.exp(-3 * dt));
    camera.lookAt(c); G.focus = camera.position.distanceTo(c);
    return;
  }
  const P = player;
  // edge-steer: the cursor near the left/right edge turns the view (cursor stays visible)
  if (G.mouse.inside && G.state === 'play' && !G.paused) {
    const nx = (G.mouse.x / innerWidth) * 2 - 1, ny = (G.mouse.y / innerHeight) * 2 - 1;
    const dz = 0.42;
    if (Math.abs(nx) > dz) { G.camYaw -= Math.sign(nx) * Math.pow((Math.abs(nx) - dz) / (1 - dz), 1.6) * 2.6 * save.cam * dt; G.lastManual = G.t; }
    if (Math.abs(ny) > 0.55) { G.camPitch = clamp(G.camPitch + Math.sign(ny) * Math.pow((Math.abs(ny) - 0.55) / 0.45, 1.6) * 1.2 * save.cam * dt, -0.15, 1.05); }
  }
  if (keys.has('ArrowLeft')) { G.camYaw += 2 * save.cam * dt; G.lastManual = G.t; }
  if (keys.has('ArrowRight')) { G.camYaw -= 2 * save.cam * dt; G.lastManual = G.t; }
  // follow behind when running forward-ish
  const hs = Math.hypot(P.vel.x, P.vel.z);
  if (G.t - G.lastManual > 1.2 && hs > 2 && P.mode === 'move') {
    const behind = Math.atan2(P.vel.x, P.vel.z) + Math.PI;
    const off = Math.abs(wrapPi(behind - G.camYaw));
    G.camYaw = dampAngle(G.camYaw, behind, 0.9 * smooth(2, 7, hs) * smooth(1.9, 0.4, off), dt);
  }
  const tgt = P.pos.clone().add(V(0, 1.45 * P.size, 0));
  if (G.camSnap > 0) { G.camT.lerp(tgt, G.camSnap); G.camSnap = 0; }
  // vertical: follow lazily while jumping so the camera doesn't bob
  G.camT.x = damp(G.camT.x, tgt.x, 10, dt); G.camT.z = damp(G.camT.z, tgt.z, 10, dt);
  const ky = P.st.grounded || P.swimming || tgt.y < G.camT.y - 1.5 || tgt.y > G.camT.y + 3.5 ? 6 : 1.6;
  G.camT.y = damp(G.camT.y, tgt.y, ky, dt);
  let dist = G.camDist * G.zoom * (P.mode === 'swing' || P.mode === 'zip' ? 1.3 : 1) * (0.6 + 0.4 * P.size) * (level && level.boss && level.boss.st === 'fight' ? 1.45 : 1);
  const pitch = G.camPitch;
  const dir = V(Math.sin(G.camYaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(G.camYaw) * Math.cos(pitch));
  // don't film through walls
  const hit = phys.raycast(G.camT, dir, dist + 0.4, b => b.camBlock && b.active && b.solid && b !== P.st.ground && !b.tags.ghost);
  let free = hit ? Math.max(1.4, hit.t - 0.35) : dist;
  G.camFree = free < (G.camFree ?? dist) ? free : damp(G.camFree ?? dist, free, 3, dt);
  dist = Math.min(dist, G.camFree);
  camPos.copy(G.camT).addScaledVector(dir, dist);
  // shake
  if (G.shake > 0) { G.shake = Math.max(0, G.shake - dt * 1.4); const s = G.shake * G.shake * 0.6; camPos.add(V((Math.random() - 0.5) * s, (Math.random() - 0.5) * s, (Math.random() - 0.5) * s)); }
  camera.position.copy(camPos);
  lookAt.copy(G.camT).add(V(0, 0.1, 0));
  camera.lookAt(lookAt);
  G.focus = camera.position.distanceTo(P.pos.clone().add(V(0, 1, 0)));
}
// where the cursor points in the world
const ray = new THREE.Raycaster();
function updateAim() {
  const nx = (G.mouse.x / innerWidth) * 2 - 1, ny = -(G.mouse.y / innerHeight) * 2 + 1;
  ray.setFromCamera({ x: nx, y: ny }, camera);
  const o = ray.ray.origin, d = ray.ray.direction;
  // start the ray at Cal's distance so it can't hit things between the lens and him
  const skip = Math.max(0, camera.position.distanceTo(player.pos) - 3);
  const o2 = o.clone().addScaledVector(d, skip);
  const hit = phys.raycast(o2, d, 120, b => b.solid && b.active && b !== undefined);
  const point = hit ? V(hit.point.x, hit.point.y, hit.point.z) : o2.clone().addScaledVector(d, 40);
  G.aim = { point, hit, sx: G.mouse.x, sy: G.mouse.y, dir: d.clone() };
}

// ---------------------------------------------------------------- the loop
function step(dt) {
  G.t += dt;
  if (toastT > 0) { toastT -= dt; if (toastT <= 0) $('toast').classList.remove('show'); }
  if (hintT > 0) { hintT -= dt; if (hintT <= 0) $('hint').classList.remove('show'); }
  barkT -= dt;
  G.fade = G.fadeTo > G.fade ? Math.min(G.fadeTo, G.fade + dt * (G.fadeSpeed || 2)) : Math.max(G.fadeTo, G.fade - dt * (G.fadeSpeed || 2));
  film.uniforms.fade.value = G.fade;
  if (G.paused || building) { updateCamera(0); return; }
  const playing = G.state === 'play';
  phys.beginFrame();
  if (level) level.update(dt);
  if (playing) { G.chT += dt; save.playTime += dt; }
  const inp = playing ? readInput() : (pressed.clear(), null);
  if (inp && level && level.acts.some(a => a.kind === 'fishing' && a.st === 'run' && (a.fst === 'reel' || a.fst === 'bite'))) { inp.jump = false; inp.jumpHeld = false; inp.mx = inp.my = 0; }
  updateAim();
  player.update(dt, inp, { phys, water: (x, z) => level.water(x, z), killY: level.killY, updraft: (p, pl) => level.updraft(p, pl), filter: b => !b.tags.ghost || b.active });
  if (G.state === 'play' || G.state === 'dying') tools.update(dt, G.aim);
  if (player.hp !== G.lastHp) { if (player.hp < (G.lastHp ?? 3)) { G.hurt = 1; bark('hurt'); } G.lastHp = player.hp; updateHearts(); }
  G.hurt = Math.max(0, G.hurt - dt * 1.5); film.uniforms.hurt.value = G.hurt;
  // Tick floats beside Cal
  if (tick) {
    const P = player, side = V(Math.cos(P.yaw), 0, -Math.sin(P.yaw));
    const want = P.pos.clone().add(V(0, 1.95 * P.size + Math.sin(G.t * 2) * 0.08, 0)).addScaledVector(side, -0.7 * P.size).addScaledVector(V(Math.sin(P.yaw), 0, Math.cos(P.yaw)), -0.3);
    if (!G.tickInit || tick.position.distanceTo(want) > 12) { tick.position.copy(want); G.tickInit = true; }
    tick.position.lerp(want, 1 - Math.exp(-5 * dt));
    tick.rotation.y = P.yaw + Math.sin(G.t * 0.7) * 0.4 + (G.speaker === 'T' ? Math.sin(G.t * 9) * 0.15 : 0);
    tick.scale.setScalar(P.size < 0.9 ? 0.6 : 1);
    tick.userData.light.intensity = G.speaker === 'T' ? 3 + Math.sin(G.t * 12) : 1.2;
    tick.visible = G.state !== 'title' || true;
  }
  // Ryan breathing on his bench
  if (ryan) { ryan.sitT += dt; ryan.pose({ sit: [1, ryan.sitT % (ryan.dur.sit || 2)] }); ryan.blinkStep(dt); }
  // weather, lightning
  fx.update(dt, camera.position, level && level.kit && level.kit.wet ? V(-3, 0, 1) : null);
  if (level && level.kit.lightning && playing) { G.lightningT -= dt; if (G.lightningT <= 0) { G.lightningT = 7 + Math.random() * 12; G.flash = 0.6; setTimeout(() => SND.sfx('thunder'), 300 + Math.random() * 1200); } }
  G.flash = Math.max(0, G.flash - dt * 2.2); film.uniforms.flash.value = G.flash * (Math.random() < 0.7 ? 1 : 0.4);
  updateCamera(dt);
  // sun + shadows follow the action
  const fp = player.pos;
  const sd = G.sunDir || V(0.4, 0.8, 0.3);
  sun.position.copy(fp).addScaledVector(sd, 60); sun.target.position.copy(fp);
  const sc = sun.shadow.camera; const S = 34; if (sc.right !== S) { sc.left = -S; sc.right = S; sc.top = S; sc.bottom = -S; sc.near = 1; sc.far = 160; sc.updateProjectionMatrix(); }
  backdrop.position.copy(camera.position);
  SND.setListener(camera.position.x, camera.position.y, camera.position.z, Math.atan2(camera.position.x - player.pos.x, camera.position.z - player.pos.z) + Math.PI);
  SND.loop('rocket', player.rocket > 0); SND.loop('glide', player.glide);
  SND.tickAmbience(dt);
  { const u = nearUsable(); const pr = $('prompt'); if (u) { pr.innerHTML = `<b>E</b> ${u.label}`; pr.classList.add('show'); } else pr.classList.remove('show'); }
  if (tools && tools.has('rocket')) $('fuelfill').style.width = (player.fuel * 100) + '%';
  // idle nudges
  if (playing && !G.talking) { G.idleBark -= (player.speed < 0.2 ? dt : -dt * 3); G.idleBark = Math.min(G.idleBark, 45); if (G.idleBark <= 0) { bark('idle'); G.idleBark = 60; } }
  // autosave every 30 s
  G.saveT += dt; if (G.saveT > 30 && playing) { G.saveT = 0; writeSave(true); }
  if (dof) { dof.mat.uniforms.focus.value = G.focus || 7; dof.mat.uniforms.near.value = camera.near; dof.mat.uniforms.far.value = camera.far; dof.mat.uniforms.amount.value = G.state === 'title' || G.cine ? 1 : 0.75; }
  film.uniforms.time.value = G.t;
  if (DBG) debugText();
}
function render() { renderer.info.autoReset = false; renderer.info.reset(); composer.render(); drawOverlay(); }
// crosshair + tool reach
function drawOverlay() {
  const ov = $('overlay'), x = ov.getContext('2d'); const k = devicePixelRatio;
  x.clearRect(0, 0, ov.width, ov.height);
  if (G.state !== 'play' || G.paused || !tools || !tools.pair.some(Boolean)) return;
  const mx = G.mouse.x * k, my = G.mouse.y * k;
  x.strokeStyle = 'rgba(255,240,210,.9)'; x.lineWidth = 1.5 * k;
  x.beginPath(); x.arc(mx, my, 9 * k, 0, 7); x.stroke();
  x.fillStyle = 'rgba(255,240,210,.9)'; x.beginPath(); x.arc(mx, my, 1.8 * k, 0, 7); x.fill();
  // anchor highlights
  for (const a of level.anchors) {
    if (a.hl < 0.3) continue;
    const p = a.pos.clone().project(camera); if (p.z > 1) continue;
    const sx = (p.x * 0.5 + 0.5) * innerWidth * k, sy = (-p.y * 0.5 + 0.5) * innerHeight * k;
    x.strokeStyle = `rgba(242,196,109,${a.hl})`; x.lineWidth = 2.5 * k; x.beginPath(); x.arc(sx, sy, 16 * k, 0, 7); x.stroke();
  }
}
let last = performance.now(), perfT = 0, perfN = 0, perfSum = 0;
function frame(now) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (now - last) / 1000); last = now;
  if (DBG) $('dbg').dataset.s = `STATE ${G.state} paused ${G.paused} building ${building} fade ${G.fade.toFixed(2)} talk ${G.talking} cine ${!!G.cine} err ${G.err || ''}`;
  try {
  step(dt); render();
  } catch (e) { G.err = e.message + ' @' + (e.stack || '').split('\n')[1]; if (DBG) $('dbg').textContent = $('dbg').dataset.s; return; }
  // adaptive resolution if it struggles
  perfT += dt; perfN++; perfSum += dt;
  if (perfT > 3) { const fps = perfN / perfSum; G.fps = fps; if (fps < 50 && G.pr > 1 && !Q.has('noadapt')) { G.pr = Math.max(1, G.pr - 0.25); renderer.setPixelRatio(G.pr); resize(); } perfT = 0; perfN = 0; perfSum = 0; }
}
function debugText() {
  const P = player;
  $('dbg').textContent = `fps ${G.fps ? G.fps.toFixed(0) : '?'} pr ${G.pr} | ch ${G.chapter} cp ${G.cp} state ${G.state} | pos ${P.pos.x.toFixed(1)},${P.pos.y.toFixed(1)},${P.pos.z.toFixed(1)} v ${P.vel.y.toFixed(1)} ${P.mode} g:${P.st.grounded} | segs ${level.segs.length} ents ${level.ents.length} | calls ${renderer.info.render.calls} tris ${(renderer.info.render.triangles / 1000).toFixed(0)}k | audio ${(() => { const l = SND.level(); return l.state + ' rms ' + l.rms.toFixed(3) + ' pk ' + l.peak.toFixed(2); })()}`;
}

// ---------------------------------------------------------------- menus
function togglePause(force) {
  if (G.state !== 'play' && G.state !== 'dying' && !G.paused) return;
  G.paused = force ?? !G.paused;
  screens(G.paused ? 'pause' : null);
  $('pkeys').innerHTML = $('settings').querySelector('.keys').innerHTML;
  if (G.paused) SND.stopVoice();
}
function continueGame() { SND.init(); const c = save.current; if (c) startChapter(c.n, { cp: c.cp }); else startChapter(Math.min(save.unlocked, 100)); }
function newGame() { SND.init(); if (Object.keys(save.chapters).length && !confirm('Start the story from the beginning? (Your chapters stay unlocked.)')) return; startChapter(1); }
function nextChapter() { const n = G.chapter; startChapter(Math.min(100, n + 1)); }
let menuFrom = 'title';
function openChapters(from) {
  menuFrom = from; screens('chapters'); renderChapters(Math.min(9, chapterWorld(Math.min(save.unlocked, 100))));
}
function renderChapters(wi) {
  const tabs = $('wtabs'); tabs.innerHTML = '';
  WORLDS.forEach((w, i) => { const b = document.createElement('button'); b.textContent = `${i + 1}. ${w.name}`; b.className = i === wi ? 'on' : ''; b.disabled = i * 10 + 1 > save.unlocked; b.onclick = () => { SND.sfx('ui'); renderChapters(i); }; tabs.appendChild(b); });
  $('wname').textContent = WORLDS[wi].name; $('wsub').textContent = WORLDS[wi].sub + (WORLDS[wi].gadgets ? ` · Tools: ${GADGETS[WORLDS[wi].gadgets[0]].name} & ${GADGETS[WORLDS[wi].gadgets[1]].name}` : ' · Every tool, one last time');
  const g = $('cgrid'); g.innerHTML = '';
  for (let k = 1; k <= 10; k++) {
    const n = wi * 10 + k, c = save.chapters[n], lock = n > save.unlocked;
    const b = document.createElement('button'); b.className = 'ch' + (lock ? ' locked' : '');
    b.innerHTML = `<span class="n">CHAPTER ${n}${n % 10 === 0 && n < 100 ? ' · BOSS' : ''}</span><span class="t">${lock ? '???' : CHAPTERS[n - 1][0]}</span><span class="s">${c && c.done ? `✓ ${mmss(c.best)} · ⚙ ${c.cogs}/${c.cogTotal}${c.photo ? ' · 📷' : ''}` : lock ? 'Locked' : 'Not finished yet'}</span>`;
    b.disabled = lock; b.onclick = () => { SND.sfx('ui'); G.paused = false; startChapter(n); };
    g.appendChild(b);
  }
}
function openMemories(from) {
  menuFrom = from; screens('memories');
  const p = $('pols'); p.innerHTML = ''; let got = 0;
  for (let n = 1; n <= 100; n++) {
    const c = save.chapters[n], has = c && c.photo; if (has) got++;
    const d = document.createElement('div'); d.className = 'pol' + (has ? '' : ' missing'); d.style.setProperty('--r', ((n * 37) % 7 - 3) + 'deg');
    d.innerHTML = `<div class="ph">${has ? '📷' : '?'}</div><div class="cap">${has ? CHAPTERS[n - 1][3] : 'A memory hidden somewhere in chapter ' + n + '.'}</div><div class="no">CHAPTER ${n} · ${CHAPTERS[n - 1][0].toUpperCase()}</div>`;
    p.appendChild(d);
  }
  $('memcount').textContent = `${got} of 100 memories found`;
}
function openSettings(from) {
  menuFrom = from; screens('settings');
  $('sMusic').value = save.music; $('sSfx').value = save.sfx; $('sVoice').value = save.voice; $('sQ').value = save.quality; $('sDof').value = save.dof; $('sCam').value = save.cam;
}
function backFromMenu() { SND.sfx('ui'); if (menuFrom === 'pause') screens('pause'); else if (menuFrom === 'title') toTitle(); else screens(menuFrom); }
$('bContinue').onclick = () => continueGame();
$('bNew').onclick = () => newGame();
$('bChapters').onclick = () => { SND.init(); SND.sfx('ui'); openChapters('title'); };
$('bMemories').onclick = () => { SND.init(); SND.sfx('ui'); openMemories('title'); };
$('bSettings').onclick = () => { SND.init(); SND.sfx('ui'); openSettings('title'); };
$('bStudio').onclick = () => { SND.init(); SND.sfx('ui'); menuFrom = 'title'; screens('studio'); VOICE.open(); };
$('bStudioBack').onclick = () => { if (VOICE.isRecording()) return; VOICE.refresh(); backFromMenu(); };
$('bStudioFolder').onclick = () => VOICE.reveal();
$('bChBack').onclick = backFromMenu; $('bMemBack').onclick = backFromMenu; $('bSetBack').onclick = backFromMenu;
$('pResume').onclick = () => togglePause(false);
$('pCheck').onclick = () => { togglePause(false); player.kill('restart'); };
$('pRestart').onclick = () => { G.paused = false; startChapter(G.chapter, { skipIntro: true }); };
$('pSettings').onclick = () => openSettings('pause');
$('pChapters').onclick = () => openChapters('pause');
$('pTitle').onclick = () => { G.paused = false; writeSave(); toTitle(); };
$('dNext').onclick = () => nextChapter();
$('dChapters').onclick = () => openChapters('done');
$('bCredBack').onclick = () => toTitle();
const setv = () => { SND.setVolumes({ music: save.music, sfx: save.sfx, voice: save.voice }); writeSave(); };
$('sMusic').oninput = e => { save.music = +e.target.value; setv(); };
$('sVoice').oninput = e => { save.voice = +e.target.value; setv(); };
$('sSfx').oninput = e => { save.sfx = +e.target.value; setv(); SND.sfx('cog'); };
$('sQ').onchange = e => { save.quality = +e.target.value; writeSave(); buildComposer(); };
$('sDof').onchange = e => { save.dof = +e.target.value; writeSave(); buildComposer(); };
$('sCam').oninput = e => { save.cam = +e.target.value; writeSave(); };
addEventListener('mousedown', () => { SND.init(); SND.setVolumes({ music: save.music, sfx: save.sfx, voice: save.voice }); }, { once: true });
addEventListener('keydown', () => { SND.init(); SND.setVolumes({ music: save.music, sfx: save.sfx, voice: save.voice }); }, { once: true });

// test hooks
window.GAME = { G, game, step, render, startChapter, get level() { return level; }, get player() { return player; }, get tools() { return tools; }, phys, camera, scene, save, keys, pressed, SND, openChapter, toTitle };
boot().catch(e => { console.error(e); $('loadtext').textContent = 'Error: ' + e.message; });
