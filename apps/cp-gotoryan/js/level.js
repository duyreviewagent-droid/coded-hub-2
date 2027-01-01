// Builds a chapter: a long course of hand-designed challenge "segments" laid end to end through a world,
// seeded by the chapter number so chapter N is always the same. Platforms are made of the world's real
// surfaces and props, held up on posts, pipes, stems or piles that reach down to the floor far below.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { Body } from './physics.js';
import { boxGeo, cylGeo, rampGeo, roundBoxGeo, plain, surface, loadModel, propInstance, propInstances, chunked, SCALE } from './assets.js';
import { makeKit } from './kits.js';
import { makeRng, clamp, lerp, smooth } from './util.js';
import * as E from './entities.js';
import * as PR from './props.js';
import TRIS from './tris.js';
import { WORLD_SKINS, boxSkin, padSkin, splitParts } from './skins.js';
import { Activity, WORLD_ACTS } from './activities.js';
import { chapterWorld, chapterPair, WORLDS, NOTES } from './story.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

// a local frame: f = forward, s = sideways (right), u = up
class Frame {
  constructor(x, y, z, yaw) { this.x = x; this.y = y; this.z = z; this.yaw = yaw; this.c = Math.cos(yaw); this.sn = Math.sin(yaw); }
  w(f, s = 0, u = 0) { return V(this.x + s * this.c + f * this.sn, this.y + u, this.z - s * this.sn + f * this.c); }
}

// which tools exist in which chapter
export function toolsFor(n) {
  const w = chapterWorld(n), k = (n - 1) % 10 + 1;
  if (w === 9) return chapterPair(n) || null;
  const p = WORLDS[w].gadgets;
  const introA = 3, introB = ({ 1: 4, 4: 4, 5: 3 })[w] ?? 3;
  return [k >= introA ? p[0] : null, k >= introB ? p[1] : null];
}

export class Level {
  constructor(game) {
    this.game = game; this.scene = game.scene; this.phys = game.phys; this.player = game.player;
    this.group = new THREE.Group(); this.scene.add(this.group);
    this.reset();
  }
  reset() {
    this.ents = []; this.anchors = []; this.enemies = []; this.breakables = []; this.seedlings = []; this.crates = []; this.brokens = []; this.pools = []; this.bells = []; this.ghosts = []; this.updrafts = [];
    this.checkpoints = []; this.cogs = []; this.statics = []; this.segs = []; this.nailables = []; this.sapScales = []; this.pegs = []; this.blobs = [];
    this.usables = []; this.targets = []; this.acts = []; this.actN = 0; this.lateFloorFix = []; this.cullList = null; this.echo = null; this.lanternOn = false; this.lanternR = 9.5; this.t = 0; this.cogCount = 0; this.boss = null; this.chaser = null; this.wind = V();
  }
  sfx(n, o) { this.game.sfx(n, o); }
  get fx() { return this.game.fx; }
  shake(a, at) { this.game.shake(a, at); }
  hint(h) { this.game.hint(h); }
  add(e) { this.ents.push(e); return e; }
  reachCheckpoint(c) { this.game.onCheckpoint(c); }
  finish() { this.game.onFinish(); }
  gotCog(c) { this.cogCount++; this.game.onCog(c); }
  gotPhoto(p) { this.game.onPhoto(p); }
  onEnemyDead(e) { const i = this.enemies.indexOf(e); if (i >= 0) this.enemies.splice(i, 1); if (this.onEnemyCleared) this.onEnemyCleared(); }

  unload() {
    this.scene.remove(this.group);
    this.group.traverse(o => { if (o.isMesh && o.userData.ownGeo) o.geometry.dispose(); });
    this.phys.clear();
    this.group = new THREE.Group(); this.scene.add(this.group);
    this.reset();
  }

  // =========================================================== building blocks
  mesh(geo, mat, pos, yaw = 0, stat = true) {
    const m = new THREE.Mesh(geo, mat); m.position.copy(pos); m.rotation.y = yaw; m.castShadow = true; m.receiveShadow = true;
    m.userData.static = stat; m.userData.ownGeo = true; this.group.add(m); if (stat) this.statics.push(m); return m;
  }
  body(o) { return this.phys.add(new Body(o)); }
  // a slab: forward f0..f1, centred sideways at s, top surface at u
  plat(F, f0, f1, s, top, w, o = {}) {
    const len = Math.abs(f1 - f0), fc = (f0 + f1) / 2, h = o.h ?? 1.4;
    const mat = o.mat || this.rng.pick(this.kit.plat);
    const yaw = F.yaw + (o.yawL || 0);
    const kind = o.kind || 'box';
    let c, geo, body;
    if (kind === 'cyl') {
      c = F.w(fc, s, top - h / 2);
      geo = cylGeo(w / 2, h, mat.userData.tile, 40);
      body = this.body({ type: 'cyl', x: c.x, y: c.y, z: c.z, hx: w / 2, hy: h / 2, surface: mat.userData.surface, tags: o.tags || {}, dynamic: !!o.dynamic });
    } else if (kind === 'ramp') {
      c = F.w(fc, s, top - h / 2);
      geo = rampGeo(w, h, len, mat.userData.tile, o.lip ?? 0.3);
      body = this.body({ type: 'ramp', x: c.x, y: c.y, z: c.z, hx: w / 2, hy: h / 2, hz: len / 2, yaw, surface: mat.userData.surface, tags: { lip: o.lip ?? 0.3, ...(o.tags || {}) }, dynamic: !!o.dynamic });
    } else {
      c = F.w(fc, s, top - h / 2);
      geo = o.sharp ? boxGeo(w, h, len, mat.userData.tile) : roundBoxGeo(w, h, len, mat.userData.tile, Math.min(0.14, h * 0.2, w * 0.1));
      body = this.body({ x: c.x, y: c.y, z: c.z, hx: w / 2, hy: h / 2, hz: len / 2, yaw, surface: mat.userData.surface, tags: o.tags || {}, dynamic: !!o.dynamic });
    }
    const stat = !o.dynamic && !o.noMerge;
    // sometimes the platform is a giant everyday object instead of a plain slab
    const WS = WORLD_SKINS[this.wi];
    let parts = null;
    if (stat && !o.mat && !o.noSkin && !o.tags && this.skinRng) {
      if (kind === 'box' && WS.box.length && this.skinRng() < 0.6) parts = boxSkin(this.skinRng.pick(WS.box), w, h, len, this.skinRng);
      else if (kind === 'cyl' && WS.pad.length && this.skinRng() < 0.75) parts = padSkin(this.skinRng.pick(WS.pad), w / 2, h, this.skinRng);
    }
    let obj;
    if (parts) { for (const pt of splitParts(parts)) { const m = this.mesh(pt.geo, pt.mat, c, yaw, true); obj = obj || m; } geo.dispose(); }
    else obj = this.mesh(geo, mat, c, yaw, stat);
    if (o.support !== false && !o.dynamic) this.support(c, top - h, w, len, yaw, kind === 'cyl');
    this.minTop = Math.min(this.minTop, top);
    return { body, obj, c, top };
  }
  // a column under a platform, all the way to the floor
  support(c, bottom, w, len, yaw, round) { this.supReq.push([c.clone(), bottom, w, len, yaw, round]); }
  makeSupport(c, bottom, w, len, yaw, round) {
    const K = this.kit, st = K.supportStyle, floor = this.floorY;
    const H = bottom - floor; if (H < 0.5) return;
    const spots = [];
    if (round || len < 9) spots.push([0, 0]); else { spots.push([0, -len / 2 + 2]); spots.push([0, len / 2 - 2]); }
    const cs = Math.cos(yaw), sn = Math.sin(yaw);
    for (const [ls, lf] of spots) {
      const x = c.x + ls * cs + lf * sn, z = c.z - ls * sn + lf * cs;
      const p = V(x, floor + H / 2, z);
      // solid, so the camera and Cal don't pass through it
      const sq = st === 'chimney' || st === 'stack' || st === 'blocks';
      const rr = { post: 0.75, pipe: 0.5, rod: 0.2, stem: 0.32, ice: 0.55, pile: 0.5 }[st] ?? 1.1;
      this.body(sq ? { x, y: floor + H / 2 - 0.05, z, hx: rr, hy: H / 2 - 0.05, hz: rr, yaw, surface: K.support.userData.surface, tags: { noGrab: true } } : { type: 'cyl', x, y: floor + H / 2 - 0.05, z, hx: rr, hy: H / 2 - 0.05, surface: K.support.userData.surface, tags: { noGrab: true } });
      if (st === 'post') this.mesh(cylGeo(0.75, H, K.support.userData.tile, 16), K.support, p);
      else if (st === 'pipe') this.mesh(cylGeo(0.5, H, K.support.userData.tile, 16), K.support, p);
      else if (st === 'rod') this.mesh(cylGeo(0.2, H, 3, 12), K.support, p);
      else if (st === 'stem') { const m = this.mesh(cylGeo(0.32, H, 3, 10, 0.22), K.support, p); }
      else if (st === 'ice') this.mesh(cylGeo(0.55, H, 4, 12, 0.35), K.support, p);
      else if (st === 'pile') this.mesh(cylGeo(0.5, H, 3, 14), K.support, p);
      else if (st === 'chimney') this.mesh(boxGeo(2.2, H, 2.2, 5), K.support, p, yaw);
      else if (st === 'stack') this.mesh(boxGeo(1.4, H, 1.4, 4), K.support, p, yaw);
      else if (st === 'blocks') {
        // stacked toy blocks, painted
        let y = bottom; let i = 0;
        while (y > floor + 0.5 && i < 40) { const s = 2.0; const m = this.blockMat(i + Math.floor(x)); this.mesh(boxGeo(s, s, s, 2), m, V(x, y - s / 2, z), yaw + (i % 3) * 0.2); y -= s; i++; }
      }
    }
  }
  blockMat(i) {
    const cols = [0xc23b22, 0x2a6fb5, 0xe8b522, 0x3a8c3a, 0xe8e0d0];
    return surface('plywood', { tile: 2, color: cols[((i % 5) + 5) % 5] });
  }
  // place a prop as decoration (no collision). s = scale
  async propAt(name, pos, yaw = 0, s = SCALE) {
    const m = await loadModel(name); if (!m) return null;
    const o = propInstance(m, s); o.position.copy(pos); o.rotation.y = yaw; this.group.add(o); return o;
  }
  // place a prop as a solid platform (box or cylinder collider from its bounds). Returns top height.
  async propPlat(name, F, f, s, top, yawL = 0, o = {}) {
    const m = await loadModel(name); if (!m) return null;
    const sc = o.scale || SCALE;
    const obj = propInstance(m, sc);
    const size = obj.userData.size;
    const base = F.w(f, s, top - size.y);
    obj.position.copy(base); obj.rotation.y = F.yaw + yawL; this.group.add(obj);
    const round = o.round;
    const b = round ? this.body({ type: 'cyl', x: base.x, y: base.y + size.y / 2, z: base.z, hx: Math.min(size.x, size.z) / 2, hy: size.y / 2, surface: o.surface || 'wood' })
      : this.body({ x: base.x, y: base.y + size.y / 2, z: base.z, hx: size.x / 2, hy: size.y / 2, hz: size.z / 2, yaw: F.yaw + yawL, surface: o.surface || 'wood' });
    if (o.support !== false) this.support(V(base.x, base.y, base.z), base.y, Math.min(size.x, 3), Math.min(size.z, 3), F.yaw + yawL, true);
    this.minTop = Math.min(this.minTop, top);
    return { obj, body: b, size };
  }
  addCogLive(p) { if (this.cogs.length >= 700) return; this.addCog(p); this.cogTotal = this.cogs.length; this.cogInst.count = this.cogs.length; this.game.updateCogs && this.game.updateCogs(); }
  addCog(p) { if (this.cogs.length >= 700) return; const c = new E.Cog(this, p, this.cogs.length); this.cogs.push(c); this.add(c); }
  cogArc(a, b, n = 3, h = 1.6) { for (let i = 1; i <= n; i++) { const t = i / (n + 1); const p = a.clone().lerp(b, t); p.y += Math.sin(t * Math.PI) * h + 1; this.addCog(p); } }
  cogRow(F, f0, f1, s, u, n) { for (let i = 0; i < n; i++) this.addCog(F.w(lerp(f0, f1, (i + 0.5) / n), s, u + 1)); }

  // =========================================================== the chapter
  async build(n, onProgress = () => { }) {
    this.n = n; this.wi = chapterWorld(n); this.k = (n - 1) % 10 + 1;
    const rng = this.rng = makeRng(n * 7919 + 13); this.skinRng = makeRng(n * 31 + 7);
    const kit = this.kit = makeKit(this.wi);
    this.kit.debrisColor = kit.debris; this.kit.dustColor = kit.dust; this.kit.enemyColor = [0.25, 0.2, 0.15];
    this.floorY = kit.floorY; this.minTop = 0; this.supReq = [];
    this.tools = toolsFor(n);
    this.d = clamp((n - 1) / 99 * 0.75 + ((this.k - 1) / 9) * 0.25, 0, 1);
    // instanced collectible cogs
    this.cogInst = new THREE.InstancedMesh(PR.gearGeo(0.32, 10, 0.08, 0.32, 0.22, false), PR.cogToken().material, 700);
    this.cogInst.castShadow = true; this.cogInst.frustumCulled = false; this.cogInst.count = 700;
    for (let i = 0; i < 700; i++) this.cogInst.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    this.group.add(this.cogInst);
    // preload the world's props
    const want = [...new Set([...kit.stepProps, ...kit.cylProps, ...kit.decor, ...kit.small])];
    let done = 0;
    await Promise.all(want.map(w => loadModel(w).then(() => onProgress(++done / want.length))));
    // ---- course
    const plan = this.plan(n);
    let F = new Frame(0, 0, 0, 0);
    // start pad
    const start = this.plat(F, -8, 6, 0, 0, 9, { h: 2 });
    this.startPos = F.w(-3, 0, 0); this.startYaw = 0;
    this.checkpoints.push({ pos: this.startPos.clone(), yaw: 0, idx: 0, on: true, start: true });
    let ex = { f: 6, s: 0, u: 0 };
    let yaw = 0, cpi = 1, segi = 0;
    for (const item of plan) {
      // junction pad: round, so the course can turn here
      // keep the course near the starting height: when it has climbed, the next pad is a drop down
      const hNow = F.y + ex.u, drop = hNow > 5 ? Math.min(7, hNow - 1) : 0;
      const padC = F.w(ex.f + 3.4 + (drop ? 1.5 : 0), ex.s, ex.u - drop);
      const padF = new Frame(padC.x, padC.y, padC.z, F.yaw);
      this.plat(padF, -3.5, 3.5, 0, 0, 7, { kind: 'cyl', h: 1.6 });
      if (item.cp) {
        const lp = PR.lampPost(); const at = padF.w(0, 2.4, 0); lp.position.copy(at); this.group.add(lp);
        const cp = new E.Checkpoint(this, padF.w(0, 0, 0), F.yaw, cpi++, lp); this.add(cp); this.checkpoints.push(cp);
      }
      // turn
      const turn = item.turn ?? clamp(rng.range(-0.55, 0.55), -1.2 - yaw, 1.2 - yaw);
      yaw += turn;
      const nyaw = F.yaw + turn;
      const o = new Frame(padC.x, padC.y, padC.z, nyaw);
      const org = o.w(3.5, 0, 0);
      F = new Frame(org.x, org.y, org.z, nyaw);
      this.segs.push({ type: item.type, F, pair: item.pair, i: segi++ });
      if (item.pair) this.add(new E.Trigger(this, F.w(0, 0, 0), 5, () => this.game.setTools(item.pair), 8));
      if (item.line) this.add(new E.Trigger(this, F.w(1, 0, 0), 5, () => this.game.bark(item.line), 8));
      const absY = F.y;
      if (absY < -6 && !['boss', 'chase'].includes(item.type)) item.type = rng.pick(['stairs', 'climb', 'springs']);
      ex = await SEGMENTS[item.type](this, F, this.d * (item.dk ?? 1), rng, item);
      this.segs[this.segs.length - 1].type = item.type;
      if (item.photo) this.photoBranch(F, ex);
    }
    // exit
    const endC = F.w(ex.f + 6, ex.s, ex.u);
    const endF = new Frame(endC.x, endC.y, endC.z, F.yaw);
    this.plat(endF, -6, 8, 0, 0, 12, { h: 2 });
    if (!this.boss) { const b = PR.beacon(); b.position.copy(endF.w(2, 0, 0)); this.group.add(b); this.add(new E.Exit(this, endF.w(2, 0, 0), b)); }
    this.endPos = endF.w(2, 0, 0); this.endF = endF;
    // the floor sits a realistic distance under the lowest platform; falling to it sends you back
    this.floorY = Math.min(kit.floorY, this.minTop - 9);
    for (const r of this.supReq) this.makeSupport(...r);
    for (const f of this.lateFloorFix) f();
    this.killY = this.floorY + 0.4;
    await this.dress(rng);
    this.mergeStatics();
    this.phys.rebuild();
    this.cogTotal = this.cogs.length; this.cogInst.count = this.cogs.length; this.cogInst.castShadow = false;
  }

  // the list of segments for chapter n
  plan(n) {
    const rng = this.rng, k = this.k, w = this.wi;
    const tools = this.tools;
    const boss = k === 10 && w < 9;
    // long chapters: ~18 challenges early on, ~40 by the end (boss chapters: a run-up, then the fight)
    const len = n === 1 ? 12 : boss ? 14 : Math.round(18 + (n / 100) * 18 + rng.range(0, 4));
    const generic = ['xylophone', 'gondola', 'hop', 'hop', 'stairs', 'movers', 'rotor', 'crumble', 'crushers', 'pendulums', 'sweeper', 'springs', 'climb', 'conveyor', 'arena', 'buttonGate', 'dashGap', 'slide', 'tower'];
    const early = ['hop', 'hop', 'stairs', 'movers', 'crumble', 'springs', 'climb', 'buttonGate', 'xylophone'];
    const pool = n <= 2 ? early : generic;
    const toolSegs = [];
    const tl = tools ? tools.filter(Boolean) : [];
    for (const t of tl) toolSegs.push(...(TOOL_SEGS[t] || []));
    if (tl.length === 2) toolSegs.push(...(PAIR_SEGS[tl.join('+')] || []));
    const out = [];
    let last = '';
    const count = {}, cap = Math.max(2, Math.ceil(len / 7));
    const pickFrom = a => { let t; for (let i = 0; i < 12; i++) { t = rng.pick(a); if (t !== last && (count[t] || 0) < cap) break; } last = t; count[t] = (count[t] || 0) + 1; return t; };
    for (let i = 0; i < len; i++) {
      let type;
      if (n === 1) type = ['hop', 'stairs', 'hop', 'springs', 'hop', 'climb', 'crumble', 'hop', 'movers', 'buttonGate', 'hop', 'dashGap'][i];
      else if (toolSegs.length && rng() < (k <= 4 && w < 9 ? 0.55 : 0.45) && toolSegs.some(t => (count[t] || 0) < cap)) type = pickFrom(toolSegs);
      else type = pickFrom(pool);
      const it = { type, cp: i > 0 && (i % 2 === 0 || type === 'arena') };
      if (i % 6 === 5) { out.push({ type: 'breather', cp: true, line: 'checkpoint' }); }
      out.push(it);
    }
    // chapter 100 hands you each pair in turn
    if (n === 100) { const pairs = WORLDS.slice(0, 9).map(x => x.gadgets); out.forEach((it, i) => { it.pair = pairs[Math.floor(i / out.length * 9)]; if (!it.type.match(/hop|stairs|breather|movers|crumble|springs/)) { const ts = [...(TOOL_SEGS[it.pair[0]] || []), ...(TOOL_SEGS[it.pair[1]] || [])]; if (ts.length) it.type = rng.pick(ts); } }); }
    // set pieces
    if ([6, 8].includes(k) && w < 9 || n === 99) out.push({ type: 'chase', cp: true });
    if (n === 100) out.push({ type: 'chase', cp: true, dk: 1.1 });
    if (boss) out.push({ type: 'boss', cp: true });
    // the chapter's memory photo sits off the path somewhere in the middle
    const pi = Math.floor(out.length * rng.range(0.4, 0.75));
    if (out[pi] && out[pi].type !== 'boss') out[pi].photo = true; else out[1].photo = true;
    out[0].turn = 0;
    return out;
  }

  // toys to mess about with on a wide platform: balls to kick, a wind-up toy, sometimes a note from Grandpa
  playThings(F, r) {
    const wi = this.wi;
    const ballCols = [[0xc8201a, 0x1a5ac8], [0x3a7a3a, 0xe8b522], [0xd8d8d8, 0xe85a8a], [0xe8a020, 0xc84a20], [0x2a6fb5, 0xc9953e], [0xc8201a, 0xf2c018], [0xf4f8fc, 0xbfe0ff], [0x5a5a5e, 0xc84a20], [0xe85a2a, 0xf4f4f4], [0xe85a2a, 0x2a6fb5]][wi];
    for (let i = 0; i < 3; i++) {
      const rad = r.range(0.45, 0.9), col = r.pick(ballCols);
      const glass = r() < 0.5;
      const m = new THREE.Mesh(new THREE.SphereGeometry(rad, 24, 16), glass ? plain({ color: col, physical: true, rough: 0.05, transmission: 0.6, thickness: 1, clearcoat: 1, ior: 1.5 }) : plain({ color: col, rough: 0.35, physical: true, clearcoat: 0.6 }));
      const p = F.w(r.range(3, 11), r.range(-3.5, 3.5), rad); m.position.copy(p); m.castShadow = true; this.group.add(m);
      if (!glass) { const stripe = new THREE.Mesh(new THREE.TorusGeometry(rad * 1.0, rad * 0.12, 8, 32), plain({ color: 0xffffff, rough: 0.4 })); m.add(stripe); }
      this.add(new E.Kickable(this, p, rad, m, { sound: glass ? 'marble' : 'ball', bounce: glass ? 0.4 : 0.6 }));
    }
    if (r() < 0.7) {
      const kind = wi === 5 ? 'soldier' : wi === 4 ? 'mouse' : 'tinbeetle';
      const toy = PR.enemyModel(kind); toy.traverse(o => { if (o.isMesh && o.material && o.material.emissive) { } }); toy.scale.setScalar(0.9); this.group.add(toy);
      const p = F.w(r.range(4, 10), r.range(-3, 3), 0);
      this.add(new E.WindUp(this, p, toy, { c: F.w(7, 0, 0), r: 5 }));
    }
    if (r() < 0.6) this.addNote(F.w(r.range(2, 12), r.sign() * 4.6, 0), F.yaw);
  }
  addNote(at, yaw) {
    const k = (this.n * 7 + this.usables.length * 3) % NOTES.length;
    const m = new THREE.Mesh(boxGeo(1.3, 0.04, 1.7), plain({ color: 0xf2ead2, rough: 0.9, emissive: 0x332a10, ei: 0.25 }));
    m.position.copy(at).add(V(0, 0.03, 0)); m.rotation.y = yaw + 0.3; m.castShadow = true; this.group.add(m);
    const ink = new THREE.Mesh(boxGeo(0.9, 0.045, 0.06), plain({ color: 0x2a2a3a })); for (let i = 0; i < 4; i++) { const l = ink.clone(); l.position.set(0, 0, -0.5 + i * 0.3); m.add(l); }
    this.add(new E.Usable(this, at, 2.2, 'Read Grandpa’s note', () => { this.game.readNote(NOTES[k]); m.material = plain({ color: 0xd8d0b8, rough: 0.9 }); }));
  }
  // a small side platform, a double jump away from the path, holding the memory
  photoBranch(F, ex) {
    const side = this.rng.sign() * this.rng.range(6.5, 8);
    const f = ex.f - 3;
    const p = this.plat(F, f - 1.6, f + 1.6, side, ex.u + 1.2, 3.2, { h: 1 });
    const ph = PR.polaroid(); const at = F.w(f, side, ex.u + 2.8); ph.position.copy(at); this.group.add(ph);
    this.photo = this.add(new E.Photo(this, at, ph));
  }

  // background props, the floor, water
  async dress(rng) {
    const K = this.kit;
    if (K.floor) {
      const fl = new THREE.Mesh(new THREE.PlaneGeometry(4000, 4000).rotateX(-Math.PI / 2), K.floor);
      const uv = fl.geometry.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 4000 / K.floor.userData.tile, uv.getY(i) * 4000 / K.floor.userData.tile);
      fl.position.y = this.floorY; fl.receiveShadow = true; this.group.add(fl);
    }
    if (K.sea) this.makeSea(this.floorY + 0.5);
    // Fill the world: crowds of giant real objects on the floor all around the course (instanced),
    // ground clutter in between, and little things standing on the platforms.
    const segs = this.segs;
    this.meshCount = {}; for (const n of new Set([...K.decor, ...K.small])) { const m = await loadModel(n); let c = 0; if (m) m.root.traverse(o => { if (o.isMesh) c++; }); this.meshCount[n] = c; }
    const fy = K.sea ? this.floorY + 0.3 : this.floorY;
    const byName = new Map(); const add = (n, pos, yaw, sc, sh, cull = 230) => { const k = n + '|' + (sh ? 's' : '') + '|' + cull; if (!byName.has(k)) byName.set(k, []); byName.get(k).push({ pos, yaw, s: sc }); };
    // keep scenery cheap: heavy models only now and then, light ones for the crowds
    const MESHES = n => (this.meshCount[n] ?? 1); const light = a => a.filter(n => (TRIS[n] || 0) < 12000 && MESHES(n) <= 4), mid = a => a.filter(n => (TRIS[n] || 0) < 26000 && MESHES(n) <= 8);
    const bigPool = mid(K.decor).length ? mid(K.decor) : K.decor, heavyPool = K.decor.filter(n => (TRIS[n] || 0) >= 26000 && (TRIS[n] || 0) < 90000);
    const smallPool = light(K.small.concat(K.decor));
    const taken = [];   // keep big things from sitting inside each other
    const free = (p, r) => taken.every(t => (t.x - p.x) ** 2 + (t.z - p.z) ** 2 > (t.r + r) ** 2);
    const nearCourse = p => segs.some(sg => Math.hypot(sg.F.x - p.x, sg.F.z - p.z) < 9);
    for (const sg of segs) {
      const F = sg.F;
      // big ones: a ring of giant objects from the course out to the far distance
      for (let j = 0; j < 9; j++) {
        const name = j === 0 && heavyPool.length && rng() < 0.5 ? rng.pick(heavyPool) : rng.pick(bigPool); const m = await loadModel(name); if (!m) continue;
        const sc = SCALE * rng.range(0.9, 1.7) * (j > 9 ? 1.6 : 1);
        const r = Math.max(m.size.x, m.size.z) * sc * 0.5;
        const p = F.w(rng.range(-6, 34), rng.sign() * rng.range(r + 8, 26 + j * 7), 0); p.y = fy;
        if (!free(p, r) || nearCourse(p)) continue;
        taken.push({ x: p.x, z: p.z, r }); add(name, p, rng.range(0, 6.28), sc, Math.abs(p.distanceTo(F.w(14, 0, 0))) < 30);
      }
      // smaller clutter close by (still big next to you)
      if (smallPool.length) for (let j = 0; j < 10; j++) {
        const name = rng.pick(smallPool); const m = await loadModel(name); if (!m) continue;
        const sc = SCALE * rng.range(0.7, 1.2); const r = Math.max(m.size.x, m.size.z) * sc * 0.5;
        const p = F.w(rng.range(-8, 34), rng.sign() * rng.range(4, 30), 0); p.y = fy;
        if (!free(p, r * 0.6)) continue;
        taken.push({ x: p.x, z: p.z, r: r * 0.6 }); add(name, p, rng.range(0, 6.28), sc, false, 120);
      }
    }
    // little things standing at the edges of platforms (decoration only)
    if (K.small.length) for (const b of this.phys.bodies) {
      if (b.dynamic || b.type !== 'box' || b.hx < 2.4 || b.hz < 2.4 || b.tags.conveyor || b.tags.nail || rng() > 0.35) continue;
      if (!smallPool.length) break; const name = rng.pick(smallPool); const m = await loadModel(name); if (!m) continue;
      const sc = SCALE * 0.55; if (Math.max(m.size.x, m.size.z) * sc > Math.min(b.hx, b.hz) * 0.8) continue;
      const [x, z] = b.toWorld(rng.sign() * (b.hx - 0.7), rng.sign() * (b.hz - 0.7));
      add(name, V(x, b.y + b.hy, z), rng.range(0, 6.28), sc, true, 150);
    }
    for (const [key, list] of byName) { const [name, sh, cull] = key.split('|'); const m = await loadModel(name); this.group.add(propInstances(m, list, !!sh, +cull)); }
    this.scatterGround(rng, fy);
    if (K.grass) this.makeGrass(rng);
    if (K.pines) this.makePines(rng);
    if (K.globe) this.makeGlobe();
    if (K.gears) this.makeGears(rng);
  }
  // scattered small stuff on the ground everywhere: screws, wood chips, pebbles, leaves, crumbs, snow lumps…
  scatterGround(rng, fy) {
    const wi = this.wi;
    const kinds = [
      [['screw', 0x9a9a9e, 1, 0.3], ['chip', 0xc8a070, 0, 0.8], ['nut', 0x8a8a8a, 1, 0.35]],
      [['pebble', 0x8a8478, 0, 0.9], ['chip', 0x7a6040, 0, 0.8], ['screw', 0x7a6a5a, 1, 0.5]],
      [['pebble', 0x7a7064, 0, 0.9], ['leaf', 0x6a7a2a, 0, 0.7], ['leaf', 0x8a6a2a, 0, 0.8]],
      [['crumb', 0xc89a5a, 0, 0.7], ['pebble', 0xe8e0d0, 0, 0.5], ['chip', 0xf0e8d8, 0, 0.6]],
      [['screw', 0xc9953e, 1, 0.3], ['nut', 0xc9953e, 1, 0.35], ['chip', 0x5a3a20, 0, 0.6]],
      [['block', 0xc23b22, 0, 0.6], ['block', 0x2a6fb5, 0, 0.6], ['block', 0xe8b522, 0, 0.6]],
      [['pebble', 0xf4f8fc, 0, 0.9], ['pebble', 0xdde6ee, 0, 0.7], ['chip', 0x3a2a1a, 0, 0.5]],
      [['pebble', 0x5a5a5e, 0, 0.8], ['chip', 0x6a4a3a, 0, 0.7], ['leaf', 0x3a3a2a, 0, 0.6]],
      [['pebble', 0x8a8a80, 0, 0.8], ['shell', 0xe0d0b8, 0, 0.5], ['chip', 0x6a5a40, 0, 0.6]],
      [['pebble', 0x8a8a80, 0, 0.8], ['shell', 0xe0d0b8, 0, 0.5], ['chip', 0x6a5a40, 0, 0.6]],
    ][wi];
    const geo = { screw: new THREE.CylinderGeometry(0.12, 0.12, 1.4, 8), nut: new THREE.CylinderGeometry(0.4, 0.4, 0.3, 6), chip: new THREE.BoxGeometry(1.2, 0.06, 0.4), pebble: new THREE.IcosahedronGeometry(0.5, 0), leaf: new THREE.CircleGeometry(0.9, 7).rotateX(-Math.PI / 2), crumb: new THREE.DodecahedronGeometry(0.35, 0), block: new THREE.BoxGeometry(1, 1, 1), shell: new THREE.SphereGeometry(0.4, 8, 6, 0, Math.PI) };
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    for (const [kind, col, metal, sz] of kinds) {
      const N = Math.min(4000, this.segs.length * 120);
      const mats = []; let k = 0;
      for (const sg of this.segs) for (let j = 0; j < N / this.segs.length && k < N; j++) {
        const p = sg.F.w(rng.range(-10, 40), rng.range(-45, 45), 0); p.y = fy + (kind === 'leaf' ? 0.03 : kind === 'screw' ? 0.12 : sz * 0.15);
        e.set(kind === 'screw' ? Math.PI / 2 : rng.range(-0.3, 0.3), rng.range(0, 6.28), 0); q.setFromEuler(e);
        const s = sz * rng.range(0.6, 1.6); mats.push(new THREE.Matrix4().compose(p, q.clone(), V(s, s, s))); k++;
      }
      this.group.add(chunked(geo[kind], plain({ color: col, metal, rough: metal ? 0.4 : 0.85, side: kind === 'leaf' ? THREE.DoubleSide : THREE.FrontSide }), mats, { shadow: false, size: 60, cull: 90 }));
    }
  }
  makeSea(y) {
    const tex = waterNormals();
    const m = new THREE.MeshPhysicalMaterial({ color: this.kit.water, roughness: 0.06, metalness: 0, normalMap: tex, normalScale: new THREE.Vector2(0.6, 0.6), clearcoat: 1, clearcoatRoughness: 0.08, envMapIntensity: 1.1 });
    tex.repeat.set(220, 220);
    const sea = new THREE.Mesh(new THREE.PlaneGeometry(5000, 5000).rotateX(-Math.PI / 2), m);
    sea.position.y = y; sea.receiveShadow = true; this.group.add(sea); this.sea = sea; this.seaY = y;
    this.killY = Math.max(this.killY ?? -999, y - 0.8);
  }
  makeGrass(rng) {
    // tall blades of grass (each one taller than you) in clumps under and around the course
    const blade = new THREE.PlaneGeometry(0.5, 1, 1, 4); blade.translate(0, 0.5, 0);
    const pos = blade.attributes.position; for (let i = 0; i < pos.count; i++) { const y = pos.getY(i); pos.setX(i, pos.getX(i) * (1 - y * 0.85)); pos.setZ(i, y * y * 0.35); }
    blade.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ color: 0x5f8f3a, roughness: 0.6, side: THREE.DoubleSide });
    const N = 9000; const mats4 = [];
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color();
    let k = 0; mat.vertexColors = false;
    for (const s of this.segs) for (let j = 0; j < Math.floor(N / this.segs.length); j++) {
      const p = s.F.w(rng.range(-10, 40), rng.range(-40, 40), 0); p.y = this.floorY;
      const h = rng.range(14, 38);
      q.setFromEuler(new THREE.Euler(rng.range(-0.15, 0.15), rng.range(0, 6.28), rng.range(-0.15, 0.15)));
      mats4.push(new THREE.Matrix4().compose(p, q.clone(), V(rng.range(1.2, 2.4), h, 1))); k++;
      if (k >= N) break;
    }
    const g = chunked(blade, mat, mats4, { shadow: false, size: 60, cull: 160 });
    g.traverse(o => { if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { c.setHSL(0.24 + rng.range(-0.03, 0.04), 0.45 + rng.range(0, 0.2), 0.22 + rng.range(0, 0.14)); o.setColorAt(i, c); } });
    this.group.add(g);
  }
  makePines(rng) {
    const trunkM = surface('bark_willow', { tile: 3 });
    const needle = new THREE.MeshStandardMaterial({ color: 0x24402c, roughness: 0.85 });
    const snowM = new THREE.MeshStandardMaterial({ color: 0xf2f6fa, roughness: 0.7 });
    const geos = [], snows = [];
    for (const s of this.segs) for (let j = 0; j < 4; j++) {
      const p = s.F.w(rng.range(0, 30), rng.sign() * rng.range(14, 60), 0); p.y = this.floorY;
      const H = rng.range(30, 70);
      const t = cylGeo(H * 0.025, H * 0.3, 3, 8); t.translate(p.x, p.y + H * 0.15, p.z); geos.push(t);
      for (let i = 0; i < 5; i++) { const r = H * (0.28 - i * 0.045), y = p.y + H * (0.22 + i * 0.15); const cn = new THREE.ConeGeometry(r, H * 0.3, 10); cn.translate(p.x, y + H * 0.15, p.z); geos.push(cn); const sc = new THREE.ConeGeometry(r * 0.7, H * 0.1, 10); sc.translate(p.x, y + H * 0.27, p.z); snows.push(sc); }
    }
    const tm = new THREE.Mesh(mergeGeometries(geos.filter(g => g.index).map(g => g.toNonIndexed()).concat(geos.filter(g => !g.index))), needle);
    tm.castShadow = true; tm.receiveShadow = true; this.group.add(tm);
    const sm = new THREE.Mesh(mergeGeometries(snows.map(g => g.index ? g.toNonIndexed() : g)), snowM); sm.receiveShadow = true; this.group.add(sm);
    void trunkM;
  }
  makeGlobe() {
    // the inside of the snow globe: a huge glass dome over everything
    const c = this.segs.length ? this.segs[Math.floor(this.segs.length / 2)].F : { x: 0, y: 0, z: 0 };
    const g = new THREE.Mesh(new THREE.SphereGeometry(900, 64, 32), new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.02, metalness: 0, transparent: true, opacity: 0.12, side: THREE.BackSide, clearcoat: 1, envMapIntensity: 2, depthWrite: false }));
    g.position.set(c.x, this.floorY, c.z); this.group.add(g);
  }
  makeGears(rng) {
    // brass clockwork turning slowly in the background
    const brass = PR.BRASS();
    this.bgGears = [];
    for (const s of this.segs) {
      if (rng() < 0.5) continue;
      const r = rng.range(6, 18);
      const g = new THREE.Mesh(PR.gearGeo(r, Math.round(r * 2), 1.2, 0.2, 0.12), brass);
      g.position.copy(s.F.w(rng.range(0, 20), rng.sign() * rng.range(22, 40), rng.range(-10, 20)));
      g.rotation.y = s.F.yaw + Math.PI / 2; g.userData.spin = rng.range(0.05, 0.25) * rng.sign() * (8 / r);
      g.castShadow = true; g.receiveShadow = true; this.group.add(g); this.bgGears.push(g);
    }
  }
  // all the still geometry is merged per material, so a chapter is a few dozen draw calls
  mergeStatics() {
    const by = new Map();
    for (const m of this.statics) { if (!m.parent) continue; const k = m.material.uuid; if (!by.has(k)) by.set(k, []); by.get(k).push(m); }
    for (const [, list] of by) {
      if (list.length < 2) continue;
      const geos = list.map(m => { m.updateMatrixWorld(true); let g = m.geometry.index ? m.geometry.toNonIndexed() : m.geometry.clone(); g.applyMatrix4(m.matrixWorld); for (const a of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(a)) g.deleteAttribute(a); return g; });
      const merged = mergeGeometries(geos); if (!merged) continue;
      const mm = new THREE.Mesh(merged, list[0].material); mm.castShadow = true; mm.receiveShadow = true; mm.userData.ownGeo = true;
      for (const m of list) { m.parent.remove(m); m.geometry.dispose(); }
      this.group.add(mm);
    }
    this.statics = [];
  }

  update(dt) {
    this.t += dt;
    // skip drawing chunks of scenery far from Cal (checked a few times a second)
    this.cullT = (this.cullT || 0) - dt;
    if (this.cullT <= 0) {
      this.cullT = 0.25; const p = this.game.player.pos;
      if (!this.cullList) { this.cullList = []; this.group.traverse(o => { if (o.userData.cull) this.cullList.push(o); }); }
      for (const o of this.cullList) { const s = o.boundingSphere; if (s) o.visible = s.center.distanceTo(p) - s.radius < o.userData.cull; }
    }
    for (const e of this.ents) if (e.alive) e.update(dt);
    if (this.ents.length > 50 && this.ents.some(e => !e.alive)) this.ents = this.ents.filter(e => e.alive);
    if (this.sea) { const n = this.sea.material.normalMap; n.offset.x += dt * 0.004; n.offset.y += dt * 0.006; }
    if (this.bgGears) for (const g of this.bgGears) g.rotation.z += g.userData.spin * dt;
  }
  water(x, z) {
    for (const p of this.pools) if (p.contains(x, z)) return { y: p.y, kill: p.kill };
    if (this.sea) return { y: this.seaY, kill: true };
    return null;
  }
  updraft(p, pl) { let u = 0; for (const d of this.updrafts) u += d.lift(p, pl); return u; }
}

// a tiling normal map for water made from layered waves
let WN = null;
function waterNormals() {
  if (WN) return WN;
  const N = 256, c = document.createElement('canvas'); c.width = c.height = N; const g = c.getContext('2d'); const img = g.createImageData(N, N);
  const h = new Float32Array(N * N);
  const waves = Array.from({ length: 24 }, () => ({ kx: Math.round((Math.random() - 0.5) * 16), ky: Math.round((Math.random() - 0.5) * 16), p: Math.random() * 6.28, a: Math.random() }));
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (const w of waves) v += Math.sin((w.kx * x + w.ky * y) / N * 6.283 + w.p) * w.a / (1 + Math.hypot(w.kx, w.ky) * 0.3); h[y * N + x] = v; }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const dx = h[y * N + (x + 1) % N] - h[y * N + (x - 1 + N) % N], dy = h[((y + 1) % N) * N + x] - h[((y - 1 + N) % N) * N + x];
    const nx = -dx * 2, ny = -dy * 2, nz = 1, l = Math.hypot(nx, ny, nz);
    const i = (y * N + x) * 4; img.data[i] = (nx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (ny / l * 0.5 + 0.5) * 255; img.data[i + 2] = (nz / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  WN = new THREE.CanvasTexture(c); WN.wrapS = WN.wrapT = THREE.RepeatWrapping;
  return WN;
}
export { waterNormals, Frame };

// ===================================================================== SEGMENTS
// Each takes (L, F, d, rng) and builds forward from F's origin (fwd 0 = where you stand), returns the exit.
const gapLen = (d, r) => lerp(2.3, 4.4, d) + r() * 1.1;
const SEGMENTS = {};
const TOOL_SEGS = {}, PAIR_SEGS = {};
export { SEGMENTS };

async function maybeProp(L, F, f, s, u, r) {
  if (r() > 0.28) return null;
  const name = r.pick(L.kit.stepProps.concat(L.kit.cylProps));
  const round = L.kit.cylProps.includes(name);
  const m = await loadModel(name); if (!m) return null;
  const sx = m.size.x * SCALE, sz = m.size.z * SCALE, sy = m.size.y * SCALE;
  if (Math.min(sx, sz) < 2.2 || Math.max(sx, sz) > 14 || sy > 9) return null;
  const p = await L.propPlat(name, F, f, s, u, r.range(-0.3, 0.3), { round });
  return p;
}

SEGMENTS.hop = async (L, F, d, r) => {
  let f = 0, s = 0, u = 0; const n = 4 + Math.floor(d * 3 + r() * 2);
  let prev = F.w(0, 0, 0);
  for (let i = 0; i < n; i++) {
    const g = gapLen(d, r), w = lerp(4.6, 2.8, d) + r() * 1.2, len = lerp(5, 3, d) + r() * 1.6;
    f += g; u += r.range(-1.1, 1.4) * (0.4 + d * 0.6); s = clamp(s + r.range(-2.4, 2.4), -6, 6);
    const p = await maybeProp(L, F, f + len / 2, s, u, r);
    if (p) { f += Math.max(p.size.z, 2); }
    else { L.plat(F, f, f + len, s, u, w); f += len; }
    const here = F.w(f - len / 2, s, u); L.cogArc(prev, here, 2, 1.2); prev = here;
  }
  return { f, s, u };
};
SEGMENTS.stairs = async (L, F, d, r) => {
  let f = 0, s = 0, u = 0; const n = 5 + Math.floor(r() * 3);
  const dir = r.chance(0.3) ? -1 : 1;
  for (let i = 0; i < n; i++) {
    f += lerp(1.4, 2.8, d) + r() * 0.8; u += dir * (dir > 0 ? r.range(1.2, 1.8) : r.range(1.0, 2.2)); s += r.range(-1.5, 1.5);
    L.plat(F, f, f + 3, s, u, 3.6); L.addCog(F.w(f + 1.5, s, u + 0.5)); f += 3;
  }
  return { f, s, u };
};
SEGMENTS.movers = async (L, F, d, r) => {
  let f = 2 + gapLen(d, r) * 0.6, s = 0, u = 0; const n = 2 + Math.floor(d * 2 + r() * 1.5);
  const K = L.kit;
  for (let i = 0; i < n; i++) {
    const kind = r.pick(['side', 'side', 'up', 'fwd']);
    const w = 4, len = 4, amp = kind === 'up' ? 2.6 : lerp(3, 5, d), period = lerp(4.6, 3.0, d) + r() * 0.8, ph = r() * 6.28;
    const fc = f + len / 2 + (kind === 'fwd' ? amp : 0);
    const p = L.plat(F, -len / 2, len / 2, 0, 0, w, { dynamic: true, support: false, mat: r.pick(K.plat), h: 1 });
    const base = F.w(fc, s, u - 0.5);
    const ax = kind === 'side' ? F.w(0, 1, 0).sub(F.w(0, 0, 0)) : kind === 'fwd' ? F.w(1, 0, 0).sub(F.w(0, 0, 0)) : V(0, 1, 0);
    const path = t => { const k = Math.sin(t * Math.PI * 2 / period + ph) * amp; return { x: base.x + ax.x * k, y: base.y + ax.y * k, z: base.z + ax.z * k, yaw: F.yaw }; };
    L.add(new E.Mover(L, p.body, p.obj, path));
    L.addCog(F.w(fc, s, u + 1.2));
    f = fc + len / 2 + (kind === 'fwd' ? amp : 0) + gapLen(d, r) * 0.7;
  }
  L.plat(F, f - 0.5, f + 4.5, s, u, 5);
  return { f: f + 4.5, s, u };
};
SEGMENTS.rotor = async (L, F, d, r) => {
  const R = 6.5, g = gapLen(d, r) * 0.7, fc = g + R;
  const p = L.plat(F, -R, R, 0, 0, R * 2, { kind: 'cyl', dynamic: true, support: false, h: 1.2 });
  const c = F.w(fc, 0, -0.6); const w = lerp(0.35, 0.8, d) * r.sign();
  L.add(new E.Mover(L, p.body, p.obj, t => ({ x: c.x, y: c.y, z: c.z, yaw: t * w })));
  L.support(c, -1.2, 2, 2, 0, true);
  // a bar sweeping over the disc
  const bar = L.plat(F, -0.35, 0.35, 0, 0, R * 1.9, { dynamic: true, support: false, h: 0.6, mat: L.kit.metal });
  const bc = F.w(fc, 0, 0.55); const bw = -w * 2.2 - 0.6 * Math.sign(w);
  L.add(new E.HazardMover(L, bar.body, bar.obj, t => ({ x: bc.x, y: bc.y, z: bc.z, yaw: t * bw })));
  const hub = L.mesh(cylGeo(0.7, 1.4, 1, 20), L.kit.metal, F.w(fc, 0, 0.7), 0, false); L.add(new E.Mover(L, L.body({ type: 'cyl', x: hub.position.x, y: hub.position.y, z: hub.position.z, hx: 0.7, hy: 0.7, surface: 'metal' }), hub, t => ({ x: hub.position.x, y: hub.position.y, z: hub.position.z, yaw: t * bw })));
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; L.addCog(F.w(fc + Math.cos(a) * 4.5, Math.sin(a) * 4.5, 0.9)); }
  const f2 = fc + R + gapLen(d, r) * 0.7;
  L.plat(F, f2, f2 + 4, 0, 0, 5);
  return { f: f2 + 4, s: 0, u: 0 };
};
SEGMENTS.crumble = async (L, F, d, r) => {
  let f = 0, s = 0, u = 0; const n = 5 + Math.floor(d * 3);
  for (let i = 0; i < n; i++) {
    f += lerp(1.4, 2.6, d) + r() * 0.8; s = clamp(s + r.range(-2, 2), -5, 5); u += r.range(-0.6, 0.8);
    const p = L.plat(F, f, f + 2.8, s, u, 2.8, { dynamic: true, support: false, h: 0.8, mat: L.kit.plat[0] });
    L.add(new E.Crumble(L, p.body, p.obj)); L.addCog(F.w(f + 1.4, s, u + 0.4)); f += 2.8;
  }
  f += 2; L.plat(F, f, f + 4, s, u, 5); f += 4;
  return { f, s, u };
};
SEGMENTS.crushers = async (L, F, d, r) => {
  const n = 3 + Math.floor(d * 2), len = n * 6.5 + 4;
  L.plat(F, 0, len, 0, 0, 4.6);
  for (let i = 0; i < n; i++) {
    const fc = 4 + i * 6.5, hy = 1.6;
    const yUp = 7 + hy, yDown = hy;
    const p = L.plat(F, fc - 1.8, fc + 1.8, 0, 0, 4.4, { dynamic: true, support: false, h: hy * 2, mat: L.kit.metal });
    const c = F.w(fc, 0, yUp); p.body.x = c.x; p.body.z = c.z; p.body.y = c.y;
    // a piston rod up to nowhere: keeps it from looking like it floats
    const rod = L.mesh(cylGeo(0.35, 30, 2, 12), L.kit.metal, V(0, 15 + hy, 0), 0, false); p.obj.add(rod);
    L.add(new E.Crusher(L, p.body, p.obj, F.y + yUp, F.y + yDown, lerp(3.4, 2.4, d), i * 0.33));
    L.addCog(F.w(fc + 3.2, 0, 0.3));
  }
  return { f: len, s: 0, u: 0 };
};
class Pendulum extends E.Ent {
  constructor(L, pivot, axis, len, amp, period, ph, weight, arm) {
    super(L); Object.assign(this, { pivot, axis, len, amp, period, ph, weight, arm }); this.t = 0;
    this.body = L.body({ type: 'cyl', x: pivot.x, y: pivot.y - len, z: pivot.z, hx: 1.0, hy: 0.9, surface: 'metal', dynamic: true, tags: { hazard: true, noGrab: true } });
    this.side = new THREE.Vector3().crossVectors(axis, V(0, 1, 0)).normalize();
  }
  update(dt) {
    this.t += dt;
    const th = Math.sin(this.t * Math.PI * 2 / this.period + this.ph) * this.amp;
    const p = this.pivot.clone().addScaledVector(this.side, Math.sin(th) * this.len); p.y -= Math.cos(th) * this.len;
    this.body.x = p.x; this.body.y = p.y; this.body.z = p.z;
    this.weight.position.copy(p);
    this.arm.position.copy(this.pivot).lerp(p, 0.5); this.arm.quaternion.setFromUnitVectors(V(0, 1, 0), this.pivot.clone().sub(p).normalize());
    const pl = this.L.player;
    if (!pl.dead && Math.hypot(pl.pos.x - p.x, pl.pos.z - p.z) < 1.3 + pl.r && pl.pos.y < p.y + 0.9 && pl.pos.y + pl.h > p.y - 0.9) { pl.hurt(p); pl.vel.addScaledVector(this.side, Math.cos(th) * Math.sign(Math.cos(this.t * Math.PI * 2 / this.period + this.ph)) * 6); }
    if (Math.abs(th) < 0.08 && !this.whooshed) { this.whooshed = true; this.L.sfx('whoosh', { at: p }); } if (Math.abs(th) > 0.3) this.whooshed = false;
  }
}
SEGMENTS.pendulums = async (L, F, d, r) => {
  const n = 2 + Math.floor(d * 2), len = n * 7 + 4;
  L.plat(F, 0, len, 0, 0, lerp(2.4, 1.6, d), { h: 1 });
  const fwd = F.w(1, 0, 0).sub(F.w(0, 0, 0));
  for (let i = 0; i < n; i++) {
    const fc = 4 + i * 7;
    const pivot = F.w(fc, 0, 10);
    const weight = new THREE.Mesh(new THREE.SphereGeometry(1.1, 24, 16), L.kit.metal); weight.castShadow = true; L.group.add(weight);
    const arm = new THREE.Mesh(cylGeo(0.08, 9, 1, 6), plain({ color: 0x777777, metal: 1, rough: 0.4 })); arm.castShadow = true; L.group.add(arm);
    const beam = L.mesh(boxGeo(0.5, 0.5, 6), L.kit.support, F.w(fc, 0, 10.2), F.yaw + Math.PI / 2, false);
    L.add(new Pendulum(L, pivot, fwd, 8.6, lerp(0.9, 1.15, d), lerp(3.2, 2.4, d), i * 1.3, weight, arm));
    L.addCog(F.w(fc + 3.5, 0, 0.3));
  }
  return { f: len, s: 0, u: 0 };
};
SEGMENTS.sweeper = async (L, F, d, r) => {
  const R = 6, fc = 2 + R;
  L.plat(F, 0, fc * 2, 0, 0, R * 2);
  const bar = L.plat(F, -0.3, 0.3, 0, 0, R * 1.9, { dynamic: true, support: false, h: 0.7, mat: L.kit.metal });
  const c = F.w(fc, 0, 0.6); const w = lerp(1.3, 2.4, d) * r.sign();
  L.add(new E.HazardMover(L, bar.body, bar.obj, t => ({ x: c.x, y: c.y, z: c.z, yaw: t * w })));
  if (d > 0.45) { const b2 = L.plat(F, -0.3, 0.3, 0, 0, R * 1.9, { dynamic: true, support: false, h: 0.7, mat: L.kit.metal }); const c2 = F.w(fc, 0, 2.2); L.add(new E.HazardMover(L, b2.body, b2.obj, t => ({ x: c2.x, y: c2.y, z: c2.z, yaw: -t * w * 0.7 + 1.5 }))); }
  L.mesh(cylGeo(0.8, 2.6, 1, 20), L.kit.metal, F.w(fc, 0, 1.3), 0, true);
  for (let i = 0; i < 8; i++) { const a = i / 8 * 6.28; L.addCog(F.w(fc + Math.cos(a) * 4, Math.sin(a) * 4, 0.3)); }
  return { f: fc * 2, s: 0, u: 0 };
};
SEGMENTS.springs = async (L, F, d, r) => {
  const low = -lerp(3, 5, d), high = lerp(5, 7.5, d);
  L.plat(F, 1.5, 7.5, 0, low, 5);
  const sp = PR.springModel(1.1); sp.position.copy(F.w(4.5, 0, low)); L.group.add(sp);
  const b = L.body({ type: 'cyl', x: sp.position.x, y: sp.position.y + 0.55, z: sp.position.z, hx: 1.1, hy: 0.55, surface: 'metal', tags: { bounce: 24 } });
  L.add(new E.Spring(L, b, sp, sp.userData.top));
  L.cogRow(F, 4.5, 4.5, 0, low + 3, 1); L.cogRow(F, 4.5, 4.5, 0, low + 6, 1); L.cogRow(F, 4.5, 4.5, 0, low + 9, 1);
  // a wall in front so the spring is the way up
  L.plat(F, 7.5, 13, 0, high, 6);
  return { f: 13, s: 0, u: high };
};
SEGMENTS.climb = async (L, F, d, r) => {
  let f = 1, u = 0, s = 0; const n = 3 + Math.floor(d * 2);
  for (let i = 0; i < n; i++) {
    const rise = lerp(2.4, 3.4, d) + r() * 0.5;    // needs a double jump or a ledge grab
    u += rise; s = clamp(s + r.range(-2, 2), -4, 4);
    L.plat(F, f, f + 3.2, s, u, 4.2, { h: rise + 1.2 });
    L.addCog(F.w(f + 1.6, s, u + 0.4));
    f += 3.2 + (r() < 0.5 ? 0 : 1.6);
  }
  return { f, s, u };
};
SEGMENTS.conveyor = async (L, F, d, r) => {
  const len = lerp(18, 28, d), sp = lerp(2.5, 4.5, d);
  const back = F.w(-1, 0, 0).sub(F.w(0, 0, 0)).multiplyScalar(sp);
  const belt = L.plat(F, 0.5, len, 0, 0, 4.2, { tags: { conveyor: [back.x, back.z] }, mat: plain({ color: 0x1a1a1a, rough: 0.9, sound: 'cloth' }), noMerge: true });
  // rollers at each end
  for (const f of [0.5, len]) L.mesh(cylGeo(0.75, 4.4, 1, 18).rotateZ(Math.PI / 2), L.kit.metal, F.w(f, 0, -0.7), F.yaw, true);
  // stripes that move so you can see the belt running
  const stripes = new THREE.Group(); const sm = plain({ color: 0xe8b522, rough: 0.6 });
  const nS = Math.floor(len / 2.5); for (let i = 0; i < nS; i++) { const m = new THREE.Mesh(boxGeo(4.0, 0.03, 0.3), sm); m.position.set(0, 0.02, i * 2.5); stripes.add(m); }
  const s0 = F.w(0.5, 0, 0); stripes.position.copy(s0); stripes.rotation.y = F.yaw; L.group.add(stripes);
  L.add(new (class extends E.Ent { update(dt) { for (const m of stripes.children) { m.position.z -= sp * dt; if (m.position.z < 0) m.position.z += nS * 2.5; } } })(L));
  // obstacles to hop over
  const nO = 2 + Math.floor(d * 3);
  for (let i = 0; i < nO; i++) { const f = 4 + (i + 0.5) * (len - 6) / nO; L.plat(F, f, f + 1.2, r.range(-1, 1), 1.1, 2.4, { h: 1.1, support: false, mat: L.kit.plat[1 % L.kit.plat.length], tags: { conveyor: [back.x, back.z] } }); L.addCog(F.w(f + 0.6, 0, 3)); }
  return { f: len, s: 0, u: 0 };
};
SEGMENTS.arena = async (L, F, d, r) => {
  const S = 14;
  L.plat(F, 0, S, 0, 0, S);
  const K = L.kit; const n = 2 + Math.floor(d * 3);
  const ents = [];
  for (let i = 0; i < n; i++) {
    const s0 = r.range(-5, 5), f0 = r.range(3, S - 3), f1 = clamp(f0 + r.range(-5, 5), 2, S - 2);
    const m = PR.enemyModel(K.enemies.crawler); L.group.add(m);
    ents.push(L.add(new E.Crawler(L, F.w(f0, s0, 0), F.w(f1, -s0, 0), m, { kind: K.enemies.crawler, speed: lerp(1.8, 3.2, d) })));
  }
  if (d > 0.35) { const m = PR.enemyModel(K.enemies.flyer); L.group.add(m); ents.push(L.add(new E.Flyer(L, F.w(S / 2, 0, 4), m, { kind: K.enemies.flyer }))); }
  if (d > 0.55) { const m = PR.enemyModel(K.enemies.turret); const at = F.w(S - 1.5, r.sign() * 5, 0); m.position.copy(at); m.rotation.y = F.yaw + Math.PI; L.group.add(m); ents.push(L.add(new E.Turret(L, at, m, { kind: K.enemies.turret }))); }
  // gate at the far side until they're all beaten
  const gate = L.plat(F, S - 0.4, S + 0.4, 0, 6, S, { dynamic: true, support: false, h: 6, mat: K.metal });
  const door = L.add(new E.Door(L, gate.body, gate.obj));
  const check = () => { if (ents.every(e => e.dead || !e.alive)) door.setOpen(true); };
  const prev = L.onEnemyCleared; L.onEnemyCleared = () => { if (prev) prev(); check(); };
  L.add(new E.Trigger(L, F.w(2, 0, 0), 4, () => L.hint('Clear them out — <b>jump on them</b> or <b>ground pound</b> (C) to open the gate.')));
  for (let i = 0; i < 5; i++) L.addCog(F.w(2 + i * 2.4, -5.5, 0.3));
  return { f: S + 0.5, s: 0, u: 0 };
};
SEGMENTS.buttonGate = async (L, F, d, r) => {
  const len = 16;
  L.plat(F, 0, len, 0, 0, 5);
  const gate = L.plat(F, len - 3, len - 2.2, 0, 7, 5.2, { dynamic: true, support: false, h: 7, mat: L.kit.metal });
  const door = L.add(new E.Door(L, gate.body, gate.obj));
  // the button sits on a side platform you have to jump to
  const side = r.sign() * lerp(6.5, 8.5, d), bf = len * 0.4, bu = lerp(1, 3, d);
  L.plat(F, bf - 2, bf + 2, side, bu, 4);
  const bm = PR.buttonModel(1.1); const at = F.w(bf, side, bu); bm.position.copy(at); L.group.add(bm);
  L.add(new E.Button(L, at, bm, v => { if (v) door.setOpen(true); }));
  L.cogArc(F.w(bf, 0, 0), at, 3, 2);
  L.add(new E.Trigger(L, F.w(2, 0, 0), 4, () => L.hint('Jump onto the red button and <b>ground pound</b> it (C in the air).')));
  return { f: len, s: 0, u: 0 };
};
SEGMENTS.dashGap = async (L, F, d, r) => {
  L.plat(F, 0, 4, 0, 0, 5);
  const g = lerp(7.0, 9.4, d);
  L.cogArc(F.w(4, 0, 0), F.w(4 + g, 0, 0), 5, 2.4);
  L.plat(F, 4 + g, 9 + g, 0, 0, 5);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Long gap: <b>jump</b>, <b>jump again</b>, then <b>dash</b> (F).')));
  return { f: 9 + g, s: 0, u: 0 };
};
SEGMENTS.slide = async (L, F, d, r) => {
  // a steep chute you slide down at speed, then leap off the end
  const len = lerp(24, 34, d), drop = lerp(8, 12, d);
  const dir = F.w(1, 0, 0).sub(F.w(0, 0, 0)).multiplyScalar(9);
  const ramp = L.plat(F, 0, len, 0, 0, 4, { kind: 'ramp', yawL: Math.PI, h: drop + 1, lip: 1, tags: { ice: true, conveyor: [dir.x, dir.z] } });
  // the ramp is built rising toward its local +z; turned around, it falls away from you
  for (const s of [-2.3, 2.3]) L.mesh(boxGeo(0.4, 1.2, Math.hypot(len, drop)), L.kit.support, F.w(len / 2, s, -drop / 2 + 0.6), F.yaw, true).rotation.x = Math.atan2(drop, len);
  const nO = 1 + Math.floor(d * 3);
  for (let i = 0; i < nO; i++) { const f = len * (0.35 + 0.5 * i / Math.max(1, nO)); const u = -drop * f / len; const s = r.range(-1.2, 1.2); spikesAt(L, F, f, s, u + 0.05, 1.4, 1); }
  for (let i = 0; i < 6; i++) { const f = (i + 0.5) * len / 6; L.addCog(F.w(f, (i % 2 ? -1 : 1) * 1.2, -drop * f / len + 0.8)); }
  const g = lerp(3, 5, d);
  L.plat(F, len + g, len + g + 6, 0, -drop - 0.5, 6);
  return { f: len + g + 6, s: 0, u: -drop - 0.5 };
};
function spikesAt(L, F, f, s, u, w, l) { const p = F.w(f, s, u); return E.spikes(L, p.x, p.y, p.z, w, l, F.yaw); }
SEGMENTS.tower = async (L, F, d, r) => {
  const R = 5.5, n = 7 + Math.floor(d * 3), c = F.w(R + 3, 0, 0);
  const core = L.mesh(cylGeo(2.2, n * 1.8 + 6, 4, 24), L.kit.support, V(c.x, F.y + (n * 1.8 + 6) / 2 - 4, c.z), 0, true);
  L.body({ type: 'cyl', x: c.x, y: F.y + (n * 1.8 + 6) / 2 - 4, z: c.z, hx: 2.2, hy: (n * 1.8 + 6) / 2, surface: 'wood' });
  let a = -Math.PI / 2 - F.yaw, u = 0;
  const dirSign = r.sign();
  const C = new Frame(c.x, F.y, c.z, 0);
  for (let i = 0; i < n; i++) {
    a += dirSign * (0.75 + d * 0.25); u += lerp(1.5, 1.9, d);
    const px = Math.cos(a) * R, pz = Math.sin(a) * R;
    const P0 = new Frame(c.x + px, F.y, c.z + pz, Math.atan2(px, pz));
    L.plat(P0, -1.6, 1.6, 0, u, 3.4, { support: false, h: 0.8 });
    L.addCog(P0.w(0, 0, u + 0.5));
  }
  // leave the top heading the original way
  const topF = new Frame(c.x, F.y, c.z, F.yaw);
  L.plat(topF, -2, 6, 0, u + 1, 5);
  void C;
  return { f: R + 3 + 6, s: 0, u: u + 1 };
};
// giant xylophone keys across a gap: each plays a note of Ryan's theme; play it through for a reward
SEGMENTS.xylophone = async (L, F, d, r) => {
  L.plat(F, 0, 4, 0, 0, 6);
  const notes = [64, 67, 69, 72, 71, 69, 67, 64];
  const cols = [0xc8201a, 0xe86a1a, 0xe8b522, 0x3a9a3a, 0x2a8ab5, 0x2a4ab5, 0x7a3ab5, 0xc8201a];
  let f = 4; const keys = [];
  for (let i = 0; i < notes.length; i++) {
    f += lerp(1.3, 2.4, d); const len = 2.0, w = 3.6 + (7 - i) * 0.15, u = Math.sin(i / 7 * Math.PI) * 1.4;
    const mat = new THREE.MeshStandardMaterial({ color: cols[i], roughness: 0.35, emissive: cols[i], emissiveIntensity: 0 });
    const p = L.plat(F, f, f + len, 0, u, w, { dynamic: true, support: false, h: 0.6, mat, noSkin: true });
    L.phys.dyn.splice(L.phys.dyn.indexOf(p.body), 1); p.body.dynamic = false; L.phys.dirty = true;
    for (const s2 of [-w * 0.35, w * 0.35]) L.mesh(cylGeo(0.12, 0.8, 1, 8), PR.BRASS(), F.w(f + len / 2, s2, u - 0.7), 0, true);
    keys.push(L.add(new E.Key(L, p.body, p.obj, notes[i]))); L.addCog(F.w(f + len / 2, 0, u + 1));
    f += len;
  }
  L.mesh(boxGeo(1, 0.6, f - 4), L.kit.support, F.w((f + 4) / 2, -2.6, -1.4), F.yaw, true); L.mesh(boxGeo(1, 0.6, f - 4), L.kit.support, F.w((f + 4) / 2, 2.6, -1.4), F.yaw, true);
  // the tune: land on every key in order
  let next = 0;
  const prev = L.onKey; L.onKey = k => { if (prev) prev(k); const i = keys.indexOf(k); if (i < 0) return; if (i === next) { next++; if (next === keys.length) { L.sfx('photo'); L.game.toast('', '♪ Ryan’s theme ♪', 'Grandpa taught you that one.', 3); for (let j = 0; j < 5; j++) L.addCogLive(F.w(f + 2, -2 + j, 1.5)); } } else next = i === 0 ? 1 : 0; };
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('A giant xylophone! Land on every key in order to play the tune.')));
  L.plat(F, f + 1.4, f + 7, 0, 0, 6);
  return { f: f + 7, s: 0, u: 0 };
};
// a gondola on a cable over a big drop: pull the lever, ride across
SEGMENTS.gondola = async (L, F, d, r) => {
  L.plat(F, 0, 7, 0, 0, 8);
  const gap = lerp(26, 36, d);
  const a = F.w(9.5, 0, -0.4), b = F.w(9.5 + gap, 0, -0.4);
  const car = L.plat(F, -1.8, 1.8, 0, 0, 3.6, { dynamic: true, support: false, h: 0.6, mat: L.kit.plat[0] });
  const grp = new THREE.Group(); car.obj.add(grp);
  for (const [sx, sz] of [[-1.6, -1.6], [1.6, -1.6], [-1.6, 1.6], [1.6, 1.6]]) { const rod = new THREE.Mesh(cylGeo(0.05, 5, 1, 6), PR.STEEL()); rod.position.set(sx * 0.6, 2.6, sz * 0.6); rod.rotation.set(sz * -0.12, 0, sx * 0.12); grp.add(rod); }
  const hook = new THREE.Mesh(cylGeo(0.2, 0.6, 1, 10), PR.DARKSTEEL()); hook.position.y = 5.1; grp.add(hook);
  // the cable, high above
  const ca = a.clone().add(V(0, 5.4, 0)), cb = b.clone().add(V(0, 5.4, 0)); const cable = new THREE.Mesh(cylGeo(0.06, ca.distanceTo(cb) + 8, 1, 6), PR.STEEL());
  cable.position.copy(ca).lerp(cb, 0.5); cable.quaternion.setFromUnitVectors(V(0, 1, 0), cb.clone().sub(ca).normalize()); L.group.add(cable);
  for (const p of [ca, cb]) { L.mesh(boxGeo(0.6, 7, 0.6), L.kit.support, p.clone().add(V(0, -3.2, 0)).addScaledVector(F.w(1, 0, 0).sub(F.w(0, 0, 0)), p === ca ? -3.5 : 3.5), F.yaw, true); }
  const g = L.add(new E.Gondola(L, car.body, car.obj, a, b));
  // levers on both ends
  for (const [at, label] of [[F.w(6.6, 2.6, 0), 'Pull the lever'], [F.w(9.5 + gap + 4, 2.8, 0), 'Pull the lever']]) {
    const lv = new THREE.Group(); const base = new THREE.Mesh(boxGeo(0.8, 0.5, 0.8), PR.DARKSTEEL()); base.position.y = 0.25; lv.add(base);
    const arm = new THREE.Group(); const stick = new THREE.Mesh(cylGeo(0.08, 1.6, 1, 8), PR.STEEL()); stick.position.y = 0.8; arm.add(stick); const knob = new THREE.Mesh(new THREE.SphereGeometry(0.2, 12, 8), plain({ color: 0xc8201a, rough: 0.3 })); knob.position.y = 1.6; arm.add(knob); arm.position.y = 0.5; arm.rotation.x = 0.6; lv.add(arm);
    lv.position.copy(at); lv.rotation.y = F.yaw; lv.traverse(o => { if (o.isMesh) o.castShadow = true; }); L.group.add(lv);
    L.add(new E.Usable(L, at, 3.4, label, () => { arm.rotation.x = -arm.rotation.x; L.sfx('lever', { at }); g.go(); }));
  }
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Step into the gondola, then pull the lever (<b>E</b>) — or pull it first and jump in quick!')));
  L.cogArc(a.clone().add(V(0, 1, 0)), b.clone().add(V(0, 1, 0)), 6, -1);
  L.plat(F, 11.5 + gap, 18 + gap, 0, 0, 8);
  return { f: 18 + gap, s: 0, u: 0 };
};
SEGMENTS.breather = async (L, F, d, r) => {
  L.plat(F, 0, 14, 0, 0, 11);
  L.playThings(F, r);
  // an island to the side with one of this world's activities
  if (L.n > 1) {
    const side = (L.actN % 2 ? -1 : 1);
    const kind = WORLD_ACTS[L.wi][L.actN % 2]; L.actN++;
    L.plat(F, 6, 9, side * 7.5, 0, 4.2, { h: 0.8, noSkin: true });
    L.plat(F, -1, 15, side * 16.5, 0, 14, { h: 1.6 });
    const A = new Frame(...(() => { const c = F.w(7, side * 16.5, 0); return [c.x, c.y, c.z, F.yaw + side * Math.PI / 2]; })());
    const act = L.add(new Activity(L, A, kind, side)); L.acts.push(act);
  }
  const K = L.kit;
  for (let i = 0; i < 2; i++) { const name = r.pick(K.decor); L.propAt(name, F.w(r.range(3, 11), r.sign() * r.range(3.5, 4.5), 0), r.range(0, 6.28), SCALE * 0.35); }
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; L.addCog(F.w(7 + Math.cos(a) * 3, Math.sin(a) * 3, 0.3)); }
  return { f: 14, s: 0, u: 0 };
};
// something huge rolling after you
class Chaser extends E.Ent {
  constructor(L, F, len, speed, obj, r) { super(L); Object.assign(this, { F, len, speed, obj, R: r }); this.f = -14; this.on = false; this.t = 0; }
  update(dt) {
    const L = this.L, pl = L.player;
    if (!this.on) { this.obj.visible = false; return; }
    this.obj.visible = true; this.t += dt;
    this.f += this.speed * dt * (pl.dead ? 0 : 1);
    const p = this.F.w(this.f, 0, this.R - 1.2); this.obj.position.copy(p); this.obj.rotation.x += this.speed * dt / this.R; this.obj.rotation.y = this.F.yaw;
    if (Math.floor(this.t * 3) !== Math.floor((this.t - dt) * 3)) { L.shake(0.08, p); L.sfx('rumble', { at: p }); }
    // where is the player along the run?
    const dx = pl.pos.x - this.F.x, dz = pl.pos.z - this.F.z, pf = dx * this.F.sn + dz * this.F.c;
    if (pf < this.f + this.R * 0.8 && !pl.dead && pl.pos.y < this.F.y + this.R * 2) pl.kill('crush');
    if (this.f > this.len + 10) { this.on = false; this.obj.visible = false; L.sfx('crash', { at: p }); }
  }
  reset() { this.f = -14; this.on = false; }
}
SEGMENTS.chase = async (L, F, d, r) => {
  // a long fairly straight run of platforms
  L.plat(F, 0, 10, 0, 0, 12);
  let f = 10, u = 0; const n = 7 + Math.floor(d * 4);
  for (let i = 0; i < n; i++) { const g = lerp(2.2, 3.6, d) + r() * 0.8; f += g; u += r.range(-0.8, 0.5); const len = r.range(5, 9); L.plat(F, f, f + len, r.range(-1.5, 1.5), u, 9); L.addCog(F.w(f + len / 2, 0, u + 1)); f += len; }
  // the low run-out keeps the chaser behind you on flat ground
  L.plat(F, f, f + 8, 0, u, 12);
  const R = 6;
  const wi = L.wi;
  const mat = wi === 6 ? plain({ color: 0xf4f6fa, rough: 0.8, sound: 'snow' }) : wi === 2 || wi >= 8 ? plain({ color: 0x8fc8e0, rough: 0.05, transparent: true, opacity: 0.85, physical: true }) : L.kit.accent;
  const ball = new THREE.Mesh(wi === 1 || wi === 3 ? cylGeo(R, R * 1.6, 3, 36).rotateZ(Math.PI / 2) : new THREE.SphereGeometry(R, 36, 24), mat); ball.castShadow = true; L.group.add(ball);
  const ch = L.add(new Chaser(L, F, f, lerp(6.6, 7.6, d), ball, R)); L.chaser = ch;
  L.add(new E.Trigger(L, F.w(5, 0, 0), 6, () => { ch.on = true; L.sfx('rumbleBig', {}); L.hint('<b>RUN!</b> Hold Shift to sprint.'); L.game.bark2('T', 'Run, Cal! Do not look back!'); }));
  return { f: f + 8, s: 0, u };
};
SEGMENTS.boss = async (L, F, d, r) => {
  const mod = await import('./bosses.js');
  return mod.buildBoss(L, F, d, r);
};

// ===================================================================== TOOL SEGMENTS
// ---- Workshop: nails + hammer
TOOL_SEGS.nail = ['nailWall', 'gearJam'];
TOOL_SEGS.hammer = ['smashWall', 'heavyHammer'];
PAIR_SEGS['nail+hammer'] = ['nailSwing', 'nailSwing'];
function nailBoard(L, F, f, s, u0, u1, w, th = 1) {
  const mat = surface('plywood', { tile: 3, color: 0xe8d8c0 });
  const p = L.plat(F, f, f + th, s, u1, w, { h: u1 - u0, mat, tags: { nail: true, noGrab: true } });
  // pale target squares so you know where nails will stick
  for (let y = u0 + 1.2; y < u1 - 0.5; y += 2.2) for (let x = -w / 2 + 1; x < w / 2 - 0.5; x += 2.4) {
    const m = L.mesh(boxGeo(0.9, 0.9, 0.04), plain({ color: 0xffefc0, rough: 0.9, emissive: 0x3a2a00, ei: 0.25 }), F.w(f - 0.02, s + x, y), F.yaw, true);
  }
  return p;
}
SEGMENTS.nailWall = async (L, F, d, r) => {
  L.plat(F, 0, 6, 0, 0, 7);
  const H = lerp(6.5, 9, d);
  nailBoard(L, F, 6, 0, -1, H, 7);
  L.plat(F, 7, 13, 0, H, 7);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('<b>Left click</b> the soft wood to throw nails. Stand on them to climb.')));
  L.cogRow(F, 5.4, 5.4, 0, H * 0.5, 1); L.cogRow(F, 9, 11, 0, H, 3);
  return { f: 13, s: 0, u: H };
};
SEGMENTS.nailSwing = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const gap = lerp(13, 19, d), beamU = 8;
  // a wooden beam over the gap to throw nails into (and a fixed hook on easy chapters)
  const beam = L.plat(F, 5, 5 + gap, 0, beamU + 1, 1.2, { h: 1.2, mat: surface('plywood', { tile: 3, color: 0xe8d8c0 }), tags: { nail: true, noGrab: true }, support: false });
  for (const f of [5, 5 + gap]) L.mesh(boxGeo(0.8, beamU + 1 - 0.0, 0.8), L.kit.support, F.w(f, 0, (beamU + 1) / 2 - 0.6), F.yaw, true);
  if (d < 0.55) { const h = PR.hookModel('hook'); const at = F.w(5 + gap * 0.5, 0, beamU - 0.6); h.position.copy(at); L.group.add(h); L.add(new E.Anchor(L, at, 'hook', h)); }
  L.cogArc(F.w(5, 0, 0), F.w(5 + gap, 0, 0), 5, 3);
  L.plat(F, 5 + gap, 11 + gap, 0, 0, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Nail the beam (<b>left click</b>), jump, then <b>right click</b> near a nail to swing from it with your hammer.')));
  return { f: 11 + gap, s: 0, u: 0 };
};
SEGMENTS.gearJam = async (L, F, d, r) => {
  // a spinning arm too fast to jump; a nail in its wooden hub jams it
  const R = 6, fc = 2 + R;
  L.plat(F, 0, fc * 2, 0, 0, R * 2);
  const bar = L.plat(F, -0.4, 0.4, 0, 0, R * 1.95, { dynamic: true, support: false, h: 2.2, mat: L.kit.plat[0] });
  const c = F.w(fc, 0, 1.4); const w = lerp(3.4, 4.6, d) * r.sign();
  const sweeper = L.add(new E.HazardMover(L, bar.body, bar.obj, t => ({ x: c.x, y: c.y, z: c.z, yaw: t * w })));
  const hubM = L.mesh(cylGeo(1.1, 3, 2, 24), surface('plywood', { tile: 2, color: 0xe8d8c0 }), F.w(fc, 0, 1.5), 0, false);
  const hub = L.body({ type: 'cyl', x: hubM.position.x, y: hubM.position.y, z: hubM.position.z, hx: 1.1, hy: 1.5, surface: 'wood', tags: { nail: true, noGrab: true }, dynamic: true });
  hub.owner = { onNail: () => { sweeper.jammed = 9; L.sfx('jam', { at: hubM.position }); L.hint('Jammed! Go, quickly.'); } };
  sweeper.onUnjam = () => L.sfx('unjam', { at: hubM.position });
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Too fast to jump. <b>Nail the wooden hub</b> to jam it.')));
  for (let i = 0; i < 6; i++) { const a = i / 6 * 6.28; L.addCog(F.w(fc + Math.cos(a) * 4, Math.sin(a) * 4, 0.3)); }
  return { f: fc * 2, s: 0, u: 0 };
};
SEGMENTS.smashWall = async (L, F, d, r) => {
  L.plat(F, 0, 14, 0, 0, 7);
  // cracked crates stacked across the path
  for (let i = 0; i < 3; i++) for (let j = 0; j < 2; j++) {
    const p = L.plat(F, 6, 8, -2.3 + i * 2.3, 2.2 + j * 2.2, 2.2, { dynamic: true, support: false, h: 2.2, mat: surface('plywood', { tile: 2, color: 0xb89870 }) });
    L.add(new E.Breakable(L, p.body, p.obj));
    const crack = L.mesh(boxGeo(0.06, 1.8, 0.06), plain({ color: 0x1a1008 }), p.obj.position.clone(), F.yaw + 0.6, false); crack.rotation.z = 0.5; crack.position.copy(F.w(5.98, -2.3 + i * 2.3, 1.1 + j * 2.2));
  }
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Cracked crates: <b>right click</b> to swing the hammer, or <b>ground pound</b> them.')));
  L.cogRow(F, 9, 13, 0, 0, 3);
  return { f: 14, s: 0, u: 0 };
};
SEGMENTS.heavyHammer = async (L, F, d, r) => {
  // hit the button with the hammer to lower a drawbridge
  L.plat(F, 0, 6, 0, 0, 6);
  const gap = 12;
  const bm = PR.buttonModel(1.1, 0xd88a1a); const at = F.w(4, 2, 0); bm.position.copy(at); L.group.add(bm);
  const br = L.plat(F, -gap / 2, gap / 2, 0, 0, 4, { dynamic: true, support: false, h: 0.8, mat: L.kit.plat[0] });
  const piv = F.w(6, 0, -0.4);
  let k = 0, want = 0;
  const mv = L.add(new E.Mover(L, br.body, br.obj, t => { k += (want - k) * 0.05; const a = (1 - k) * 1.35; const fwd = F.w(1, 0, 0).sub(F.w(0, 0, 0)); return { x: piv.x + fwd.x * Math.cos(a) * gap / 2, y: piv.y + Math.sin(a) * gap / 2, z: piv.z + fwd.z * Math.cos(a) * gap / 2, yaw: F.yaw, rx: -a }; }));
  L.add(new E.Button(L, at, bm, v => { if (v) { want = 1; L.sfx('drawbridge', { at: piv }); } }));
  L.plat(F, 6 + gap, 12 + gap, 0, 0, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Swing the hammer at the button (<b>right click</b>) or ground pound it.')));
  L.cogArc(F.w(6, 0, 0), F.w(6 + gap, 0, 0), 4, 1);
  return { f: 12 + gap, s: 0, u: 0 };
};

// ---- Shed: sap + matches
TOOL_SEGS.sap = ['sapLift'];
TOOL_SEGS.match = ['candleGate'];
PAIR_SEGS['sap+match'] = ['blastBarrier', 'waspNest', 'rocketJump', 'blastBarrier'];
SEGMENTS.sapLift = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const H = lerp(6.5, 8.5, d);
  // you ride the lift; sap in the counterweight bucket pulls it up
  const lift = L.plat(F, 5.2, 9.2, 0, 0, 4, { dynamic: true, support: false, h: 0.8, mat: L.kit.metal });
  const pan = L.plat(F, 6.2, 8.2, -5.5, H, 2.6, { dynamic: true, support: false, h: 1.4, mat: surface('rusty_metal_02', { metal: 1, tile: 2 }), tags: { sap: true } });
  const sc = L.add(new E.Scale(L, pan.body, lift.body, pan.obj, lift.obj, F.y + H / 2, H / 2)); sc.base = F.y + H / 2; sc.aOff = 3;
  // initial: lift at 0 (base - travel), pan at H
  pan.body.owner = sc; L.sapScales.push(sc);
  // the chain and pulley
  const pul = L.mesh(cylGeo(0.9, 0.5, 1, 20).rotateZ(Math.PI / 2), L.kit.metal, F.w(7.2, -2.75, H + 9), F.yaw, false);
  L.mesh(boxGeo(0.4, H + 11, 0.4), L.kit.support, F.w(7.2, -2.75, (H + 9) / 2 - 1), F.yaw, true);
  L.plat(F, 9.4, 15, 0, H, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Stand on the lift and fire <b>sap</b> (left click) into the hanging bucket. Heavy bucket, up you go.')));
  L.cogRow(F, 7.2, 7.2, 0, H * 0.6, 1);
  return { f: 15, s: 0, u: H };
};
SEGMENTS.blastBarrier = async (L, F, d, r) => {
  L.plat(F, 0, 14, 0, 0, 7);
  const p = L.plat(F, 7, 9, 0, 7, 7.2, { dynamic: true, support: false, h: 7, mat: surface('rusty_corrugated_iron', { metal: 0.6, tile: 3 }), tags: { sap: true } });
  L.add(new E.Breakable(L, p.body, p.obj, { by: ['blast'], color: [0.4, 0.3, 0.25] }));
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Splat <b>sap</b> on the barrier (left click), then fire a <b>match</b> into it (right click). Stand back!')));
  L.cogRow(F, 10, 13, 0, 0, 3);
  return { f: 14, s: 0, u: 0 };
};
SEGMENTS.waspNest = async (L, F, d, r) => {
  const S = 14;
  L.plat(F, 0, S, 0, 0, S);
  const nests = [];
  const n = 1 + (d > 0.4 ? 1 : 0);
  for (let i = 0; i < n; i++) {
    const at = F.w(S * (0.35 + i * 0.35), (i ? -1 : 1) * 4, 6);
    const m = new THREE.Mesh(new THREE.SphereGeometry(1.4, 20, 14), plain({ color: 0xb8a882, rough: 0.95 })); m.scale.y = 1.3; m.position.copy(at); m.castShadow = true; L.group.add(m);
    L.mesh(cylGeo(0.12, 12, 1, 6), plain({ color: 0x5a4a3a }), at.clone().add(V(0, 7, 0)), 0, false);
    const b = L.body({ type: 'cyl', x: at.x, y: at.y, z: at.z, hx: 1.4, hy: 1.8, surface: 'cloth', tags: { sap: true, noGrab: true }, dynamic: true });
    const br = L.add(new E.Breakable(L, b, m, { by: ['blast'], color: [0.6, 0.55, 0.4] })); nests.push(br);
    for (let k = 0; k < 2; k++) { const wm = PR.enemyModel('wasp'); L.group.add(wm); L.add(new E.Flyer(L, at.clone().add(V(0, -2, 0)), wm, { kind: 'wasp' })); }
  }
  const gate = L.plat(F, S - 0.4, S + 0.4, 0, 6, S, { dynamic: true, support: false, h: 6, mat: L.kit.metal });
  const door = L.add(new E.Door(L, gate.body, gate.obj));
  L.add(new (class extends E.Ent { update() { if (nests.every(x => !x.alive) && !door.want) door.setOpen(true); } })(L));
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Destroy the <b>nests</b>: sap them, then light them.')));
  return { f: S + 0.5, s: 0, u: 0 };
};
SEGMENTS.rocketJump = async (L, F, d, r) => {
  L.plat(F, 0, 8, 0, 0, 7);
  const H = lerp(7, 8.5, d);
  L.plat(F, 8, 14, 0, H, 7, { h: H + 1.4 });
  const mark = L.mesh(cylGeo(1.4, 0.05, 1, 24), plain({ color: 0xc8901a, rough: 0.4, emissive: 0x402000, ei: 0.4 }), F.w(5.5, 0, 0.03), 0, false);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Too high to jump. Splat <b>sap</b> at your feet, stand on it, and light it with a <b>match</b>. Boom — up you go.')));
  L.cogRow(F, 5.5, 5.5, 0, 3, 1); L.cogRow(F, 5.5, 5.5, 0, 6, 1);
  return { f: 14, s: 0, u: H };
};
SEGMENTS.candleGate = async (L, F, d, r) => {
  // light both wicks with matches to open the gate
  L.plat(F, 0, 14, 0, 0, 8);
  const gate = L.plat(F, 11, 11.8, 0, 7, 8.2, { dynamic: true, support: false, h: 7, mat: L.kit.metal });
  const door = L.add(new E.Door(L, gate.body, gate.obj));
  const lit = [false, false];
  for (const [i, s] of [[0, -5.5], [1, 5.5]]) {
    const at = F.w(8, s, 0);
    L.plat(F, 6.8, 9.2, s, 2, 2.4, { h: 2 });
    const c = L.mesh(cylGeo(0.5, 2.4, 1, 16), plain({ color: 0xf3ead8, rough: 0.6 }), at.clone().add(V(0, 3.2, 0)), 0, false);
    const b = L.body({ type: 'cyl', x: at.x, y: at.y + 3.2, z: at.z, hx: 0.6, hy: 1.4, surface: 'wood', tags: { wick: true } });
    const flame = new THREE.Object3D(); flame.intensity = 0; flame.position.copy(at).add(V(0, 4.8, 0));
    b.owner = { onMatch: () => { if (lit[i]) return; lit[i] = true; flame.intensity = 12; L.sfx('ignite', { at }); L.add(new (class extends E.Ent { update() { L.fx.fire(flame.position.clone().add(V(0, -0.3, 0)), 0.5); } })(L)); if (lit[0] && lit[1]) door.setOpen(true); } };
  }
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Light <b>both candles</b> with matches (right click).')));
  L.cogRow(F, 2, 10, 0, 0, 4);
  return { f: 14, s: 0, u: 0 };
};

// ---- Garden: hose + vine
TOOL_SEGS.water = ['seedSteps', 'flowerBounce'];
TOOL_SEGS.vine = ['vineSwing'];
PAIR_SEGS['water+vine'] = ['pond', 'seedSwing'];
function seedling(L, F, f, s, u, kind, opts = {}) {
  const sm = PR.seedlingModel(); const at = F.w(f, s, u); sm.position.copy(at); L.group.add(sm);
  if (!opts.noBase) L.plat(F, f - 0.7, f + 0.7, s, u, 1.4, { h: 0.5 });
  const build = { sprout: sm.userData.sprout };
  if (kind === 'leaf') {
    const lw = 4.2, ll = 5;
    const leaf = PR.leafModel(lw, ll); leaf.position.copy(at); leaf.position.y += 0.5; leaf.rotation.y = F.yaw; leaf.scale.setScalar(0.01); L.group.add(leaf);
    const b = L.body({ x: at.x, y: at.y + 0.6, z: at.z, hx: lw * 0.42, hy: 0.15, hz: ll * 0.42, yaw: F.yaw, surface: 'grass', active: false });
    build.grow = () => { b.active = true; }; build.anim = k => leaf.scale.setScalar(Math.max(0.01, k));
  } else {
    const fl = PR.bigFlowerModel(1.5); fl.position.copy(at); fl.position.y += 0.5; fl.scale.setScalar(0.01); L.group.add(fl);
    const b = L.body({ type: 'cyl', x: at.x, y: at.y + 0.6, z: at.z, hx: 1.5, hy: 0.2, surface: 'grass', active: false, tags: { bounce: 25 } });
    b.owner = { onBounce: () => L.sfx('boing', { at }) };
    build.grow = () => { b.active = true; }; build.anim = k => fl.scale.setScalar(Math.max(0.01, k));
  }
  return L.add(new E.Seedling(L, at, kind, build));
}
SEGMENTS.seedSteps = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const n = 2 + Math.floor(d * 2); let f = 5;
  for (let i = 0; i < n; i++) { f += lerp(5.2, 6.4, d); seedling(L, F, f, r.range(-2, 2), -0.4 + i * 0.3, 'leaf', { noBase: false }); L.addCog(F.w(f, 0, 2)); }
  f += 5.5;
  L.plat(F, f, f + 5, 0, n * 0.3, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Hold <b>left click</b> to water the seedlings. They grow into leaves you can stand on.')));
  return { f: f + 5, s: 0, u: n * 0.3 };
};
SEGMENTS.flowerBounce = async (L, F, d, r) => {
  L.plat(F, 0, 9, 0, 0, 7);
  const H = lerp(7, 9, d);
  seedling(L, F, 5, 0, 0, 'flower', { noBase: true });
  L.plat(F, 9, 15, 0, H, 7, { h: H + 1.4 });
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Water the bud — it blooms into a <b>springy flower</b>.')));
  L.cogRow(F, 5, 5, 0, 4, 1); L.cogRow(F, 5, 5, 0, 8, 1);
  return { f: 15, s: 0, u: H };
};
SEGMENTS.vineSwing = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const n = 2 + Math.floor(d * 1.5); const step = lerp(8, 10, d);
  let f = 5;
  for (let i = 0; i < n; i++) { f += step; const h = PR.hookModel('flower'); const base = F.w(f - step / 2, r.range(-1, 1), 4.5); h.position.copy(base); L.group.add(h); L.add(new E.Anchor(L, base.clone().add(V(0, 3, 0)), 'flower', h)); L.addCog(base.clone().add(V(0, 1, 0))); }
  f += 4;
  L.plat(F, f, f + 6, 0, 0, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Jump, then <b>right click</b> near a flower to lash your vine and swing. Jump to let go.')));
  return { f: f + 6, s: 0, u: 0 };
};
SEGMENTS.seedSwing = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  seedling(L, F, 11, 0, -0.5, 'leaf');
  const h = PR.hookModel('flower'); const base = F.w(19, 0, 5); h.position.copy(base); L.group.add(h); L.add(new E.Anchor(L, base.clone().add(V(0, 3, 0)), 'flower', h));
  L.plat(F, 26, 32, 0, 0, 6);
  L.cogArc(F.w(11, 0, 0), F.w(26, 0, 0), 4, 3);
  return { f: 32, s: 0, u: 0 };
};
SEGMENTS.pond = async (L, F, d, r) => {
  // a pond: lily pads, some of which sink, or swim across
  const len = lerp(18, 26, d);
  L.plat(F, 0, 4, 0, 0, 8);
  const y = -1.4;
  const c0 = F.w(4, -8, 0), c1 = F.w(4 + len, 8, 0);
  const water = new THREE.Mesh(new THREE.PlaneGeometry(len, 16).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: L.kit.water, roughness: 0.05, transparent: true, opacity: 0.82, normalMap: waterNormals(), normalScale: new THREE.Vector2(0.3, 0.3), clearcoat: 1 }));
  water.position.copy(F.w(4 + len / 2, 0, y)); water.rotation.y = F.yaw; L.group.add(water);
  const bed = L.plat(F, 4, 4 + len, 0, y - 4, 16, { h: 1, mat: surface('forest_ground_04', { tile: 4 }) });
  // pool bounds (axis aligned box around the rotated rect)
  const corners = [F.w(4, -8), F.w(4, 8), F.w(4 + len, -8), F.w(4 + len, 8)];
  const xs = corners.map(c => c.x), zs = corners.map(c => c.z);
  const pool = L.add(new E.Pool(L, Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs), F.y + y, water, { kill: false }));
  pool.contains = (x, z) => { const dx = x - F.x, dz = z - F.z; const pf = dx * F.sn + dz * F.c, ps = dx * F.c - dz * F.sn; return pf > 4 && pf < 4 + len && Math.abs(ps) < 8; };
  // side walls so you can't swim out
  for (const s of [-8.4, 8.4]) L.plat(F, 4, 4 + len, s, 0.5, 0.8, { h: 6, mat: L.kit.accent });
  let f = 4;
  while (f < 4 + len - 3) { f += r.range(2.8, 4.2); const s = r.range(-4, 4); const pad = L.plat(F, -1.4, 1.4, 0, 0, 3.2, { kind: 'cyl', dynamic: true, support: false, h: 0.3, mat: plain({ color: 0x3f7a2a, rough: 0.5, physical: true, clearcoat: 0.4, sound: 'grass' }) }); const c = F.w(f, s, y + 0.15); if (r() < 0.35 + d * 0.3) { L.add(new E.Crumble(L, pad.body, pad.obj)); } pad.body.x = c.x; pad.body.y = c.y; pad.body.z = c.z; pad.obj.position.copy(c); L.addCog(F.w(f, s, y + 1.2)); }
  L.plat(F, 4 + len, 10 + len, 0, 0, 8);
  return { f: 10 + len, s: 0, u: 0 };
};

// ---- Kitchen: magnet pull + push
TOOL_SEGS.magnet = ['magnetZip', 'crateToPlate'];
TOOL_SEGS.repel = ['repelLaunch'];
PAIR_SEGS['magnet+repel'] = ['magnetMix'];
function magnetPost(L, F, f, s, u) {
  const at = F.w(f, s, u);
  L.mesh(cylGeo(0.25, 3, 2, 10), L.kit.metal, V(at.x, at.y - 0.9, at.z), 0, true);
  L.support(V(at.x, at.y, at.z), at.y - 2.4, 1, 1, 0, true);
  const h = PR.hookModel('magnet'); h.position.copy(at).add(V(0, 0.6, 0)); h.rotation.y = F.yaw; L.group.add(h);
  return L.add(new E.Anchor(L, at.clone().add(V(0, 0.6, 0)), 'magnet', h));
}
SEGMENTS.magnetZip = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const n = 2 + Math.floor(d * 1.5), step = lerp(9, 12, d); let f = 5;
  for (let i = 0; i < n; i++) { f += step; magnetPost(L, F, f, r.range(-2, 2), r.range(3, 5.5)); L.addCog(F.w(f - step / 2, 0, 3)); }
  f += step * 0.7;
  L.plat(F, f, f + 6, 0, 1, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('<b>Left click</b> a blue magnet to pull yourself to it. <b>Jump</b> to let go.')));
  return { f: f + 6, s: 0, u: 1 };
};
SEGMENTS.repelLaunch = async (L, F, d, r) => {
  L.plat(F, 0, 9, 0, 0, 7);
  const H = lerp(8, 10, d);
  const pad = L.mesh(cylGeo(1.3, 0.3, 1, 24), plain({ color: 0xd2342a, metal: 0.5, rough: 0.35, emissive: 0x500a00, ei: 0.5 }), F.w(6, 0, 0.15), 0, false);
  L.repelPads = L.repelPads || []; L.repelPads.push(pad.position.clone());
  L.plat(F, 9, 15, 0, H, 7, { h: H + 1.4 });
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Stand on the <b>red pad</b> and <b>right click</b> to push off it.')));
  L.cogRow(F, 6, 6, 0, 4, 1); L.cogRow(F, 6, 6, 0, 8, 1);
  return { f: 15, s: 0, u: H };
};
SEGMENTS.crateToPlate = async (L, F, d, r) => {
  L.plat(F, 0, 18, 0, 0, 10);
  const gate = L.plat(F, 15, 15.8, 0, 7, 10.2, { dynamic: true, support: false, h: 7, mat: L.kit.metal });
  const door = L.add(new E.Door(L, gate.body, gate.obj));
  const plateAt = F.w(10, 3.2, 0);
  const pm = PR.plateModel(1.4); pm.position.copy(plateAt); L.group.add(pm);
  L.add(new E.Plate(L, plateAt, 1.6, pm, v => door.setOpen(v)));
  const a = F.w(10, -3.6, 0), b = F.w(10, 3.2, 0);
  const cm = PR.crateModel(2.2); L.group.add(cm);
  const cb = L.body({ x: a.x, y: a.y + 1.1, z: a.z, hx: 1.1, hy: 1.1, hz: 1.1, yaw: F.yaw, surface: 'metal' });
  L.add(new E.Crate(L, cb, cm, a, b));
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('The plate opens the gate. <b>Pull</b> the metal crate onto it (left click on the crate).')));
  L.cogRow(F, 3, 9, -3, 0, 3);
  return { f: 18, s: 0, u: 0 };
};
SEGMENTS.magnetMix = async (L, F, d, r) => {
  L.plat(F, 0, 9, 0, 0, 7);
  const pad = L.mesh(cylGeo(1.3, 0.3, 1, 24), plain({ color: 0xd2342a, metal: 0.5, rough: 0.35, emissive: 0x500a00, ei: 0.5 }), F.w(6, 0, 0.15), 0, false);
  L.repelPads = L.repelPads || []; L.repelPads.push(pad.position.clone());
  magnetPost(L, F, 16, 0, 9);
  magnetPost(L, F, 27, 0, 8);
  L.plat(F, 33, 39, 0, 6, 6);
  L.cogArc(F.w(6, 0, 0), F.w(16, 0, 8), 3, 2);
  return { f: 39, s: 0, u: 6 };
};

// ---- Clock room: rewind + echo
TOOL_SEGS.rewind = ['rewindBridge', 'rewindStairs'];
TOOL_SEGS.clone = ['clonePlate'];
PAIR_SEGS['rewind+clone'] = ['cloneSwap'];
function brokenRun(L, F, pts, w = 3.4, len = 3.4) {
  const pieces = [];
  for (const [f, s, u] of pts) {
    const mat = plain({ color: 0xb8823a, metal: 0.4, rough: 0.45, emissive: 0x3060ff, ei: 0.35 });
    const p = L.plat(F, -len / 2, len / 2, 0, 0, w, { dynamic: true, support: false, h: 0.7, mat });
    p.obj.userData.glow = 0;
    const home = F.w(f, s, u - 0.35);
    const away = home.clone().add(V((Math.random() - 0.5) * 8, -6 - Math.random() * 8, (Math.random() - 0.5) * 8));
    p.body.x = home.x; p.body.y = home.y; p.body.z = home.z;
    pieces.push({ body: p.body, obj: p.obj, home: { pos: home, rot: { y: F.yaw } }, away: { pos: away, rot: { x: Math.random() * 2, y: Math.random() * 3, z: Math.random() * 2 } } });
  }
  return L.add(new E.Broken(L, pieces));
}
SEGMENTS.rewindBridge = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const gap = lerp(15, 21, d); const n = Math.round(gap / 3.4);
  const pts = []; for (let i = 0; i < n; i++) pts.push([5 + 1.7 + i * 3.4, 0, 0]);
  brokenRun(L, F, pts);
  L.plat(F, 5 + n * 3.4, 11 + n * 3.4, 0, 0, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('<b>Left click</b> the broken bridge to rewind it. It only stays whole for a few seconds!')));
  L.cogRow(F, 6, 5 + n * 3.4, 0, 0, n);
  return { f: 11 + n * 3.4, s: 0, u: 0 };
};
SEGMENTS.rewindStairs = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const n = 5 + Math.floor(d * 3); const pts = []; let f = 5, u = 0;
  for (let i = 0; i < n; i++) { f += 2.6; u += 1.3; pts.push([f, 0, u]); }
  brokenRun(L, F, pts, 3.2, 2.4);
  L.plat(F, f + 1.4, f + 7, 0, u, 6);
  L.cogRow(F, 6, f, 0, u / 2, 3);
  return { f: f + 7, s: 0, u };
};
SEGMENTS.clonePlate = async (L, F, d, r) => {
  L.plat(F, 0, 18, 0, 0, 9);
  const gate = L.plat(F, 13, 13.8, 0, 7, 9.2, { dynamic: true, support: false, h: 7, mat: L.kit.metal });
  const door = L.add(new E.Door(L, gate.body, gate.obj));
  const at = F.w(6, -3, 0); const pm = PR.plateModel(1.4); pm.position.copy(at); L.group.add(pm);
  L.add(new E.Plate(L, at, 1.6, pm, v => door.setOpen(v)));
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('The gate only opens while the plate is held. <b>Right click</b> on the plate to leave your <b>Echo</b> there.')));
  L.cogRow(F, 14, 17, 0, 0, 2);
  return { f: 18, s: 0, u: 0 };
};
SEGMENTS.cloneSwap = async (L, F, d, r) => {
  // the gate up here opens from a button down there — and there's no way back up but your Echo
  L.plat(F, 0, 16, 0, 0, 8);
  const gate = L.plat(F, 12, 12.8, 0, 7, 8.2, { dynamic: true, support: false, h: 7, mat: L.kit.metal });
  const door = L.add(new E.Door(L, gate.body, gate.obj));
  L.plat(F, 4, 12, 10, -7, 7);
  const at = F.w(8, 10, -7); const bm = PR.buttonModel(1.1); bm.position.copy(at); L.group.add(bm);
  L.add(new E.Button(L, at, bm, v => door.setOpen(v, v ? 14 : 0), { timed: 14 }));
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Leave your <b>Echo</b> by the gate (right click), drop down, pound the button, then <b>right click</b> again to swap back.')));
  L.cogRow(F, 5, 11, 10, -7, 3);
  return { f: 16, s: 0, u: 0 };
};

// ---- Toy room: shrink + grow
TOOL_SEGS.shrink = ['mouseHole', 'smallVent'];
TOOL_SEGS.grow = ['heavyButton', 'growStep'];
SEGMENTS.mouseHole = async (L, F, d, r) => {
  L.plat(F, 0, 16, 0, 0, 8);
  const W = 8.2, hole = 1.5, holeH = 1.05;
  L.plat(F, 8, 9, 0, 9, W, { h: 9 - holeH, support: false, mat: L.kit.plat[0] });          // lintel
  L.plat(F, 8, 9, -(hole / 2 + (W - hole) / 4), holeH, (W - hole) / 2, { h: holeH, support: false, mat: L.kit.plat[0] });
  L.plat(F, 8, 9, (hole / 2 + (W - hole) / 4), holeH, (W - hole) / 2, { h: holeH, support: false, mat: L.kit.plat[0] });
  L.mesh(boxGeo(hole + 0.3, holeH + 0.15, 0.1), plain({ color: 0x050403, rough: 1 }), F.w(7.96, 0, holeH / 2), F.yaw, false);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('A mouse hole. <b>Left click</b> to shrink and squeeze through. Click again to return to normal.')));
  L.cogRow(F, 7.5, 10, 0, -0.5, 3);
  return { f: 16, s: 0, u: 0 };
};
SEGMENTS.smallVent = async (L, F, d, r) => {
  L.plat(F, 0, 9, 0, 0, 7);
  const H = lerp(10, 13, d);
  const v = PR.ventModel(1.6); v.position.copy(F.w(5.5, 0, 0)); L.group.add(v);
  L.add(new E.Updraft(L, v.position.x, v.position.z, 1.7, F.y, F.y + H + 3, 52, { small: true, fan: v.userData.fan }));
  L.plat(F, 9, 15, 0, H, 7, { h: H + 1.4 });
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('The vent only lifts something tiny. <b>Shrink</b> and stand over it.')));
  for (let i = 1; i < 4; i++) L.addCog(F.w(5.5, 0, i * H / 4));
  return { f: 15, s: 0, u: H };
};
SEGMENTS.heavyButton = async (L, F, d, r) => {
  L.plat(F, 0, 8, 0, 0, 9);
  const gap = 14;
  const at = F.w(4, 0, 0); const bm = PR.buttonModel(1.8, 0x7a2ab5); bm.position.copy(at); L.group.add(bm);
  const br = L.plat(F, -gap / 2, gap / 2, 0, 0, 4.4, { dynamic: true, support: false, h: 0.8, mat: L.kit.plat[0] });
  let out = 0, want = 0; const base = F.w(8 + gap / 2, 0, -0.4), back = F.w(8 + gap / 2 - gap, 0, -0.4);
  L.add(new E.Mover(L, br.body, br.obj, () => { out += (want - out) * 0.04; return { x: back.x + (base.x - back.x) * out, y: base.y, z: back.z + (base.z - back.z) * out, yaw: F.yaw }; }));
  br.obj.visible = true;
  L.add(new E.Button(L, at, bm, v => { if (v) { want = 1; L.sfx('drawbridge', { at: base }); } }, { heavy: true }));
  L.plat(F, 8 + gap, 14 + gap, 0, 0, 7);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('A heavy button. <b>Right click</b> to grow big, then ground pound it.')));
  return { f: 14 + gap, s: 0, u: 0 };
};
SEGMENTS.growStep = async (L, F, d, r) => {
  L.plat(F, 0, 12, 0, 0, 12);
  const H = 8.2;
  L.plat(F, 12, 22, 0, H, 12, { h: H + 1.4 });
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Too tall to climb. <b>Grow</b> (right click) and jump up.')));
  L.cogRow(F, 14, 20, 0, H, 3);
  return { f: 22, s: 0, u: H };
};

// ---- Snow globe: frost + snowballs
TOOL_SEGS.frost = ['iceFloes'];
TOOL_SEGS.snowball = ['bellBridge'];
PAIR_SEGS['frost+snowball'] = ['crabIce'];
SEGMENTS.iceFloes = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 7);
  const len = lerp(15, 22, d), y = -1.6;
  const water = new THREE.Mesh(new THREE.PlaneGeometry(len, 14).rotateX(-Math.PI / 2), new THREE.MeshPhysicalMaterial({ color: 0x4a7088, roughness: 0.04, transparent: true, opacity: 0.85, normalMap: waterNormals(), normalScale: new THREE.Vector2(0.25, 0.25), clearcoat: 1 }));
  water.position.copy(F.w(5 + len / 2, 0, y)); water.rotation.y = F.yaw; L.group.add(water);
  for (const s of [-7.3, 7.3]) L.plat(F, 5, 5 + len, s, 0.6, 0.8, { h: 5, mat: L.kit.plat[0] });
  const pool = L.add(new E.Pool(L, 0, 0, 0, 0, F.y + y, water, { kill: true, freezable: true }));
  pool.contains = (x, z) => { const dx = x - F.x, dz = z - F.z; const pf = dx * F.sn + dz * F.c, ps = dx * F.c - dz * F.sn; return pf > 5 && pf < 5 + len && Math.abs(ps) < 7; };
  L.plat(F, 5 + len, 11 + len, 0, 0, 7);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Freezing water! <b>Left click</b> the water to make ice floes and hop across.')));
  L.cogRow(F, 7, 3 + len, 0, -1, 4);
  return { f: 11 + len, s: 0, u: 0 };
};
SEGMENTS.bellBridge = async (L, F, d, r) => {
  L.plat(F, 0, 6, 0, 0, 6);
  const gap = lerp(14, 18, d);
  const at = F.w(6 + gap + 4, 5, 8); const bl = PR.bellModel(); bl.position.copy(at); L.group.add(bl);
  L.mesh(boxGeo(0.4, 18, 0.4), L.kit.accent, at.clone().add(V(0, -8.4, 0)), 0, true);
  const br = L.plat(F, -gap / 2, gap / 2, 0, 0, 3.6, { dynamic: true, support: false, h: 0.8, mat: plain({ color: 0xcfe8ff, rough: 0.1, physical: true, clearcoat: 1, sound: 'ice' }), tags: { ice: true } });
  let out = 0, want = 0; const base = F.w(6 + gap / 2, 0, -0.4);
  L.add(new E.Mover(L, br.body, br.obj, () => { out += (want - out) * 0.05; br.obj.scale.set(1, 1, Math.max(0.02, out)); br.body.hz = gap / 2 * Math.max(0.02, out); return { x: base.x, y: base.y, z: base.z, yaw: F.yaw }; }));
  L.add(new E.Bell(L, at.clone().add(V(0, -0.6, 0)), bl, () => { want = 1; L.sfx('freeze', { at: base }); }));
  L.plat(F, 6 + gap, 12 + gap, 0, 0, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Ring the bell with a <b>snowball</b> (right click).')));
  return { f: 12 + gap, s: 0, u: 0 };
};
SEGMENTS.crabIce = async (L, F, d, r) => {
  const S = 14;
  L.plat(F, 0, S, 0, 0, S, { tags: { ice: true }, mat: plain({ color: 0xcfe8ff, rough: 0.08, physical: true, clearcoat: 1, sound: 'ice' }) });
  const ents = [];
  for (let i = 0; i < 3; i++) { const m = PR.enemyModel('snowcrab'); L.group.add(m); ents.push(L.add(new E.Crawler(L, F.w(3 + i * 4, -4, 0), F.w(3 + i * 4, 4, 0), m, { kind: 'snowcrab', speed: 2.4 }))); }
  const m = PR.enemyModel('snowman'); const at = F.w(S - 2, 0, 0); m.position.copy(at); m.rotation.y = F.yaw + Math.PI; L.group.add(m); ents.push(L.add(new E.Turret(L, at, m, { kind: 'snowman', color: 0xffffff })));
  const gate = L.plat(F, S - 0.4, S + 0.4, 0, 6, S, { dynamic: true, support: false, h: 6, mat: L.kit.accent });
  const door = L.add(new E.Door(L, gate.body, gate.obj));
  L.add(new (class extends E.Ent { update() { if (ents.every(e => e.dead || !e.alive) && !door.want) door.setOpen(true); } })(L));
  return { f: S + 0.5, s: 0, u: 0 };
};

// ---- Rooftops: grapple + umbrella
TOOL_SEGS.grapple = ['grappleChain'];
TOOL_SEGS.umbrella = ['glideVents'];
PAIR_SEGS['grapple+umbrella'] = ['grappleGlide'];
function ring(L, F, f, s, u) { const h = PR.hookModel('ring'); const at = F.w(f, s, u); h.position.copy(at); L.group.add(h); L.mesh(cylGeo(0.06, 8, 1, 6), PR.STEEL(), at.clone().add(V(0, 4.6, 0)), 0, false); return L.add(new E.Anchor(L, at, 'ring', h)); }
SEGMENTS.grappleChain = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const n = 2 + Math.floor(d * 1.5), step = lerp(11, 14, d); let f = 5;
  for (let i = 0; i < n; i++) { f += step; ring(L, F, f, r.range(-2, 2), 6 + r.range(0, 2)); L.addCog(F.w(f - step / 2, 0, 4)); }
  f += step * 0.6;
  L.plat(F, f, f + 6, 0, 1, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('<b>Left click</b> a golden ring to grapple to it.')));
  return { f: f + 6, s: 0, u: 1 };
};
SEGMENTS.glideVents = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 2, 6, { h: 3 });
  const gap = lerp(26, 34, d); const n = 2 + Math.floor(d * 2);
  for (let i = 0; i < n; i++) {
    const f = 5 + (i + 0.6) * gap / (n + 0.2);
    const top = -14;
    const chim = L.plat(F, f - 1.5, f + 1.5, 0, top, 3, { h: 6, mat: L.kit.support });
    const v = PR.ventModel(1.3); v.position.copy(F.w(f, 0, top)); L.group.add(v);
    L.add(new E.Updraft(L, v.position.x, v.position.z, 2.4, F.y + top, F.y + 8, 70, { glide: true, fan: v.userData.fan }));
    for (let k = 0; k < 3; k++) L.addCog(F.w(f, 0, -6 + k * 4));
    L.add(new (class extends E.Ent { update() { if (Math.random() < 0.5) L.fx.steam(v.position.clone().add(V(0, 0.6, 0)), { x: 0, y: 1, z: 0 }, 1.4); } })(L));
  }
  L.plat(F, 5 + gap, 11 + gap, 0, 0, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Jump and <b>hold right click</b> to open the umbrella. Warm air from the chimneys lifts you.')));
  return { f: 11 + gap, s: 0, u: 0 };
};
SEGMENTS.grappleGlide = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  ring(L, F, 16, 0, 9);
  L.cogArc(F.w(16, 0, 9), F.w(36, 0, 0), 5, 0);
  L.plat(F, 34, 40, 0, -2, 6);
  return { f: 40, s: 0, u: -2 };
};

// ---- Lighthouse: lantern + rocket boots
TOOL_SEGS.lantern = ['ghostBridge'];
TOOL_SEGS.rocket = ['rocketClimb'];
PAIR_SEGS['lantern+rocket'] = ['ghostRocket'];
function ghostPlat(L, F, f, s, u, w = 3.4) {
  const m = new THREE.Mesh(boxGeo(w, 0.6, w, 2), new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x5ab0ff, emissiveIntensity: 1, roughness: 0.3, transparent: true, opacity: 0.15 }));
  const c = F.w(f, s, u - 0.3); m.position.copy(c); m.rotation.y = F.yaw; m.castShadow = true; L.group.add(m);
  const b = L.body({ x: c.x, y: c.y, z: c.z, hx: w / 2, hy: 0.3, hz: w / 2, yaw: F.yaw, surface: 'wood', dynamic: true });
  return L.add(new E.Ghost(L, b, m));
}
SEGMENTS.ghostBridge = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  const n = 5 + Math.floor(d * 3); let f = 5, s = 0, u = 0;
  for (let i = 0; i < n; i++) { f += lerp(3.2, 4.2, d); s = clamp(s + r.range(-2, 2), -4, 4); u += r.range(-0.5, 0.6); ghostPlat(L, F, f, s, u); L.addCog(F.w(f, s, u + 0.5)); f += 1.7; }
  f += 3.5;
  L.plat(F, f, f + 6, 0, u, 6);
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('<b>Left click</b> to light the lantern. Its glow makes the ghostly platforms solid.')));
  return { f: f + 6, s: 0, u };
};
SEGMENTS.rocketClimb = async (L, F, d, r) => {
  L.plat(F, 0, 9, 0, 0, 7);
  const H = lerp(10, 12.5, d);
  L.plat(F, 9, 15, 0, H, 7, { h: H + 1.4 });
  L.add(new E.Trigger(L, F.w(1, 0, 0), 4, () => L.hint('Jump, then <b>hold right click</b> to fire the rocket boots.')));
  for (let i = 1; i < 4; i++) L.addCog(F.w(7, 0, i * H / 4));
  return { f: 15, s: 0, u: H };
};
SEGMENTS.ghostRocket = async (L, F, d, r) => {
  L.plat(F, 0, 5, 0, 0, 6);
  ghostPlat(L, F, 10, 0, 6); ghostPlat(L, F, 17, 2, 11); ghostPlat(L, F, 24, -1, 15);
  L.plat(F, 29, 35, 0, 15, 6, { h: 16 });
  L.cogRow(F, 10, 24, 0, 9, 4);
  return { f: 35, s: 0, u: 15 };
};
