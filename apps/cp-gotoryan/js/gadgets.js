// The tools Cal carries: one in each hand (left click / right click). Each world gives a new pair.
import * as THREE from 'three';
import { Body } from './physics.js';
import { cylGeo, boxGeo, plain, loadModel, propInstance } from './assets.js';
import * as PR from './props.js';
import * as E from './entities.js';
import { clamp, lerp, damp, smooth } from './util.js';
import { Body as PersonBody } from './player.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export class Tools {
  constructor(game) {
    this.g = game; this.pair = [null, null]; this.projs = []; this.held = [false, false]; this.cool = [0, 0];
    this.beam = new THREE.Mesh(cylGeo(0.04, 1, 1, 6), new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.8, depthWrite: false }));
    this.beam.visible = false; game.scene.add(this.beam); this.beamT = 0;
    this.rope = new THREE.Mesh(cylGeo(0.035, 1, 1, 6), plain({ color: 0x8a6a40, rough: 0.8 })); this.rope.visible = false; game.scene.add(this.rope);
    this.lanternLight = new THREE.PointLight(0xffc070, 0, 14, 1.4); game.scene.add(this.lanternLight);
    this.models = {};
    this.umb = this.makeUmbrella(); game.scene.add(this.umb); this.umb.visible = false; this.umbK = 0;
    this.flames = [];
  }
  get L() { return this.g.level; }
  get P() { return this.g.player; }
  set(pair) {
    this.pair = pair ? [pair[0] || null, pair[1] || null] : [null, null];
    // leaving a world's tools behind undoes their lasting effects
    const P = this.P;
    if (!this.has('shrink') && !this.has('grow') && P.sizeTarget !== 1) P.setSize(1);
    if (!this.has('lantern') && this.L) this.L.lanternOn = false;
    if (!this.has('clone')) this.clearEcho();
    this.attachHand();
    this.g.updateToolsHUD();
  }
  has(n) { return this.pair[0] === n || this.pair[1] === n; }
  reset() {
    for (const p of this.projs) this.g.scene.remove(p.mesh);
    this.projs = []; this.held = [false, false];
    this.clearEcho();
    if (this.L) this.L.lanternOn = false;
    this.P.glide = false; this.P.rocket = 0;
  }
  // what's in Cal's hands
  async attachHand() {
    const P = this.P; P.handR.clear(); P.handL.clear();
    const put = async (hand, name) => {
      let o = null;
      if (name === 'hammer') { const m = await loadModel('cross_pein_hammer'); o = propInstance(m, 1.15); o.rotation.set(0, 0, Math.PI); o.position.set(0, 0.1, 0.02); }
      else if (name === 'nail') { o = PR.nailModel(0.25); o.rotation.x = -Math.PI / 2; o.position.set(0.02, 0.08, 0.03); }
      else if (name === 'sap') { const m = await loadModel('lubricant_spray'); o = propInstance(m, 1.0); o.position.set(0, 0.04, 0.04); }
      else if (name === 'match') { o = new THREE.Group(); const st = new THREE.Mesh(cylGeo(0.01, 0.22, 1, 6), plain({ color: 0xe8d0a0 })); st.position.y = 0.1; const hd = new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), plain({ color: 0xa02010 })); hd.position.y = 0.22; o.add(st, hd); o.position.set(0, 0.03, 0.03); }
      else if (name === 'lantern') { const m = await loadModel('Lantern_01'); o = propInstance(m, 1.2); o.position.set(0, -0.35, 0.05); }
      else if (name === 'magnet' || name === 'repel') { o = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.025, 8, 16, Math.PI), plain({ color: name === 'magnet' ? 0x2e6be6 : 0xd2342a, metal: 0.6, rough: 0.35 })); o.position.set(0, 0.08, 0.05); }
      else if (name === 'water') { o = new THREE.Mesh(cylGeo(0.035, 0.22, 1, 8), plain({ color: 0x3a8a3a, rough: 0.5 })); o.rotation.x = Math.PI / 2; o.position.set(0, 0.06, 0.08); }
      else if (name === 'grapple') { o = new THREE.Mesh(cylGeo(0.03, 0.2, 1, 8), PR.DARKSTEEL()); o.position.set(0, 0.08, 0.03); }
      else if (name === 'snowball') { o = new THREE.Mesh(new THREE.SphereGeometry(0.07, 12, 8), plain({ color: 0xffffff, rough: 0.8 })); o.position.set(0, 0.07, 0.05); }
      else if (name === 'frost') { o = new THREE.Mesh(new THREE.OctahedronGeometry(0.06), plain({ color: 0xbfe6ff, emissive: 0x3a9aff, ei: 1.2, rough: 0.1 })); o.position.set(0, 0.08, 0.05); }
      else if (name === 'rewind' || name === 'clone') { const m = await loadModel('pocket_watch'); o = propInstance(m, 1.4); o.position.set(0, 0.05, 0.03); }
      if (o) { o.traverse(x => { if (x.isMesh) x.castShadow = true; }); hand.add(o); }
    };
    // the bones are scaled by the model (centimetres); keep tools world-sized
    await put(P.handL, this.pair[0]); await put(P.handR, this.pair[1]);
    P.body.root.updateMatrixWorld(true); const ws = P.body.B.RightHand.getWorldScale(V()).x; for (const h of [P.handL, P.handR]) h.scale.setScalar((P.size || 1) / ws);
  }

  handPos(i) { const b = i === 0 ? this.P.body.B.LeftHand : this.P.body.B.RightHand; return b.getWorldPosition(V()); }
  // ---- aiming helpers
  pickAnchor(kinds, range, aim) {
    const P = this.P, cam = this.g.camera; let best = null, bs = 1e9;
    const head = P.pos.clone(); head.y += P.h * 0.8;
    for (const a of this.L.anchors) {
      if (!kinds.includes(a.kind)) continue;
      const d = a.pos.distanceTo(head); if (d > range) continue;
      const sp = a.pos.clone().project(cam); if (sp.z > 1) continue;
      const sx = (sp.x * 0.5 + 0.5) * innerWidth, sy = (-sp.y * 0.5 + 0.5) * innerHeight;
      const ds = Math.hypot(sx - aim.sx, sy - aim.sy);
      // prefer what you point at; otherwise the closest one ahead
      const score = ds < 140 ? ds : 400 + d * 20 - (a.pos.clone().sub(head).normalize().dot(V(Math.sin(P.yaw), 0, Math.cos(P.yaw))) * 200);
      if (score < bs) { bs = score; best = a; }
    }
    return best;
  }
  // nearest of a list of {pos} near the cursor on screen
  pickNear(list, range, aim, px = 120, posOf = x => x.pos) {
    const cam = this.g.camera, P = this.P; let best = null, bs = px;
    for (const x of list) {
      const p = posOf(x); if (!p || p.distanceTo(P.pos) > range) continue;
      const sp = p.clone().project(cam); if (sp.z > 1) continue;
      const ds = Math.hypot((sp.x * 0.5 + 0.5) * innerWidth - aim.sx, (-sp.y * 0.5 + 0.5) * innerHeight - aim.sy);
      if (ds < bs) { bs = ds; best = x; }
    }
    return best;
  }
  aimHighlight(aim) {
    // light up whatever the current tools would use
    const kinds = [];
    if (this.has('hammer')) kinds.push('hook', 'peg'); if (this.has('vine')) kinds.push('flower'); if (this.has('magnet')) kinds.push('magnet'); if (this.has('grapple')) kinds.push('ring');
    if (kinds.length) { const a = this.pickAnchor(kinds, kinds.includes('ring') ? 28 : kinds.includes('magnet') ? 26 : 11, aim); if (a) a.hl = 1; }
  }

  // ---- input
  press(i, aim) {
    const n = this.pair[i]; if (!n || this.P.dead || this.g.paused) return;
    if (this.cool[i] > 0) return;
    const P = this.P, L = this.L, from = this.handPos(i);
    const dirTo = p => p.clone().sub(from).normalize();
    switch (n) {
      case 'nail': this.fire('nail', from, aim.point, 46, 3, i); P.upper('throw', 2.2); this.cool[i] = 0.28; this.g.sfx('throw'); break;
      case 'hammer': {
        const a = !P.st.grounded ? this.pickAnchor(['hook', 'peg'], 9, aim) : null;
        if (a) { P.startSwing(a.pos, 'hammer'); this.swingAnchor = a; this.g.sfx('hammerHook'); }
        else { P.upper('smash', 1.6); this.cool[i] = 0.5; setTimeout(() => this.smash(2.4, 'smash'), 140); this.g.sfx('whoosh'); }
        break;
      }
      case 'sap': this.fire('sap', from, aim.point, 26, 14, i); P.upper('shoot', 1.6); this.cool[i] = 0.22; this.g.sfx('sapShot'); break;
      case 'match': this.fire('match', from, aim.point, 34, 5, i); P.upper('throw', 2.2); this.cool[i] = 0.45; this.g.sfx('matchStrike'); break;
      case 'water': this.held[i] = true; this.g.sfx('hoseOn'); break;
      case 'vine': {
        const a = this.pickAnchor(['flower'], 12, aim);
        if (a && !P.st.grounded) { P.startSwing(a.pos, 'vine'); this.swingAnchor = a; this.g.sfx('whip'); }
        else if (a && P.st.grounded) { P.vel.y = 9; P.st.grounded = false; P.jumps = 1; setTimeout(() => { if (P.mode === 'move') P.startSwing(a.pos, 'vine'); }, 180); this.swingAnchor = a; this.g.sfx('whip'); }
        else { P.upper('throw', 2); this.smash(2.6, 'whip'); this.g.sfx('whip'); this.cool[i] = 0.4; }
        break;
      }
      case 'magnet': {
        const a = this.pickAnchor(['magnet'], 26, aim);
        const c = this.pickNear(L.crates, 22, aim, 140);
        if (c && (!a || c.pos.distanceTo(P.pos) < a.pos.distanceTo(P.pos))) { c.push(P.pos, 1); this.showBeam(from, c.pos.clone().add(V(0, 1, 0)), 0x5aa0ff); this.g.sfx('magnetPull'); }
        else if (a) { P.startZip(a.pos, 'magnet', true); this.zipAnchor = a; this.g.sfx('magnetPull'); }
        else { this.showBeam(from, aim.point, 0x5aa0ff); this.g.sfx('magnetFail'); }
        P.upper('shoot', 1.4); this.cool[i] = 0.3; break;
      }
      case 'repel': {
        const pads = L.repelPads || [];
        const near = pads.find(p => Math.hypot(p.x - P.pos.x, p.z - P.pos.z) < 2.8 && Math.abs(p.y - P.pos.y) < 2);
        const c = this.pickNear(L.crates, 22, aim, 140);
        if (near) { P.vel.y = 24; P.st.grounded = false; P.jumps = 1; P.airDash = true; P.bounced = true; P.cutJump = true; this.g.fx.shockwave(near.clone(), [1, 0.4, 0.3]); this.g.sfx('repel'); }
        else if (c) { c.push(P.pos, -1); this.showBeam(from, c.pos.clone().add(V(0, 1, 0)), 0xff5a4a); this.g.sfx('repel'); }
        else { this.showBeam(from, aim.point, 0xff5a4a); this.g.sfx('magnetFail'); }
        P.upper('shoot', 1.4); this.cool[i] = 0.35; break;
      }
      case 'rewind': {
        const b = aim.hit && aim.hit.body.owner && aim.hit.body.owner.isBroken ? aim.hit.body.owner : this.pickNear(L.brokens, 40, aim, 200, x => x.pieces[Math.floor(x.pieces.length / 2)].obj.position);
        if (b) { b.rewind(); this.showBeam(from, b.pieces[Math.floor(b.pieces.length / 2)].obj.position, 0x6ab0ff); }
        else { this.showBeam(from, aim.point, 0x6ab0ff); this.g.sfx('magnetFail'); }
        P.upper('shoot', 1.4); this.cool[i] = 0.5; break;
      }
      case 'clone': this.echoAction(); this.cool[i] = 0.4; break;
      case 'shrink': this.setSize(P.sizeTarget < 0.9 ? 1 : 0.4); this.cool[i] = 0.35; break;
      case 'grow': this.setSize(P.sizeTarget > 1.1 ? 1 : 2.2); this.cool[i] = 0.35; break;
      case 'frost': this.fire('frost', from, aim.point, 34, 4, i); P.upper('shoot', 1.6); this.cool[i] = 0.3; this.g.sfx('frostShot'); break;
      case 'snowball': this.fire('snowball', from, aim.point, 30, 12, i); P.upper('throw', 2.2); this.cool[i] = 0.35; this.g.sfx('throw'); break;
      case 'grapple': {
        const a = this.pickAnchor(['ring'], 30, aim);
        if (a) { P.startZip(a.pos, 'grapple', false); this.zipAnchor = a; this.g.sfx('grapple'); }
        else { this.showBeam(from, aim.point, 0xc8a060); this.g.sfx('magnetFail'); }
        P.upper('throw', 2); this.cool[i] = 0.35; break;
      }
      case 'umbrella': this.held[i] = true; this.g.sfx('umbrella'); break;
      case 'lantern': L.lanternOn = !L.lanternOn; this.g.sfx(L.lanternOn ? 'lanternOn' : 'lanternOff'); this.cool[i] = 0.2; break;
      case 'rocket': this.held[i] = true; if (P.fuel > 0.05) this.g.sfx('rocketStart'); break;
    }
  }
  release(i) {
    const n = this.pair[i]; this.held[i] = false;
    if (n === 'water') this.g.sfx('hoseOff');
    if (n === 'umbrella') this.P.glide = false;
    if (n === 'rocket') this.P.rocket = 0;
  }
  setSize(s) {
    const P = this.P;
    if (s > P.size) {   // room to grow?
      const r = 0.36 * s, h = 1.72 * s;
      for (const b of this.g.phys.near(P.pos.x, P.pos.z, r + 0.2)) {
        if (!b.solid || b.tags.ghost) continue;
        if (b.y + b.hy <= P.pos.y + 0.3 || b.y - b.hy >= P.pos.y + h) continue;
        if (this.g.phys.footOverlap(b, P.pos.x, P.pos.z, r * 0.9) && b !== P.st.ground) { this.g.hint('No room to grow here.'); this.g.sfx('magnetFail'); return; }
      }
    }
    P.setSize(s); this.g.sfx(s > P.size ? 'grow' : 'shrink');
    this.g.fx.sparkle(P.pos.clone().add(V(0, 1, 0)), 20, s > 1 ? [1, 0.5, 0.9] : [0.5, 0.9, 1], 1);
  }
  echoAction() {
    const P = this.P, L = this.L;
    if (!L.echo) {
      if (!P.st.grounded) { this.g.hint('Leave your Echo on solid ground.'); return; }
      if (!this.echoBody) {
        this.echoBody = new PersonBody(this.g.person, this.g.scene, { clone: true });
        this.echoBody.root.traverse(o => { if (o.isMesh) { const m = o.material; m.transparent = true; m.opacity = 0.55; m.emissive = new THREE.Color(0x3a7aff); m.emissiveIntensity = 0.7; m.depthWrite = true; } });
      }
      this.echoBody.pivot.visible = true;
      this.echoBody.pose({ idle: [1, 0.5] });
      L.echo = L.add(new E.Echo(L, P.pos, P.yaw, this.echoBody.pivot));
      this.g.sfx('echo'); this.g.fx.sparkle(P.pos.clone().add(V(0, 1, 0)), 20, [0.5, 0.7, 1]);
    } else {
      const to = L.echo.pos.clone();
      this.g.fx.sparkle(P.pos.clone().add(V(0, 1, 0)), 16, [0.5, 0.7, 1]);
      P.pos.copy(to); P.vel.set(0, 0, 0); P.yaw = L.echo.yaw; P.mode = 'move'; P.st.grounded = false;
      this.clearEcho();
      this.g.sfx('swap'); this.g.fx.sparkle(to.clone().add(V(0, 1, 0)), 20, [0.5, 0.7, 1]);
      this.g.snapCamera = true;
    }
  }
  clearEcho() { if (this.L && this.L.echo) { this.L.echo.alive = false; this.L.echo = null; } if (this.echoBody) this.echoBody.pivot.visible = false; }

  // hit things around Cal (hammer swing, vine whip, ground pound)
  smash(r, kind) {
    const P = this.P, L = this.L;
    const c = P.pos.clone().add(V(Math.sin(P.yaw) * 1.2 * P.size, 1 * P.size, Math.cos(P.yaw) * 1.2 * P.size));
    let any = false;
    for (const b of L.breakables.slice()) if (distToBody(c, b.body) < r) any = b.hit(kind) || any;
    for (const e of L.enemies.slice()) if (e.pos && e.pos.distanceTo(c) < r + (e.r || 1)) { e.hit(kind, P.pos); any = true; }
    for (const e of L.ents) if (e instanceof E.Button && e.pos.distanceTo(c) < r + 1.4) { e.hit(kind, P); any = true; }
    if (L.boss && L.boss.hitAt) L.boss.hitAt(c, r, kind);
    if (any) { this.g.sfx('thud'); this.g.shake(0.12); }
  }
  // ground pound landed
  pound(at) {
    const L = this.L, P = this.P, r = 2.8 * Math.max(1, P.size);
    this.g.fx.shockwave(at, L.kit.dust, P.size);
    for (const b of L.breakables.slice()) if (distToBody(at, b.body) < r) b.hit('pound');
    for (const e of L.enemies.slice()) if (e.pos && e.pos.distanceTo(at) < r + 0.5) e.hit('pound', at);
    for (const e of L.ents) if (e instanceof E.Button && Math.hypot(e.pos.x - at.x, e.pos.z - at.z) < 1.8 * Math.max(1, P.size) && Math.abs(e.pos.y - at.y) < 1.5) e.hit('pound', P);
    if (L.boss && L.boss.hitAt) L.boss.hitAt(at, r, 'pound');
  }

  // ---- projectiles
  fire(kind, from, to, speed, grav, hand) {
    const d = to.clone().sub(from); const dist = d.length(); d.normalize();
    // aim a little high so arcs land where you point
    const T = dist / speed; const vel = d.multiplyScalar(speed); vel.y += 0.5 * grav * Math.min(T, 1.5);
    let mesh;
    if (kind === 'nail') mesh = PR.nailModel(0.9);
    else if (kind === 'sap') mesh = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 8), SAPMAT());
    else if (kind === 'match') { mesh = new THREE.Group(); const st = new THREE.Mesh(cylGeo(0.05, 1.1, 1, 6), plain({ color: 0xe8d0a0, rough: 0.7 })); st.rotation.x = Math.PI / 2; mesh.add(st); const hd = new THREE.Mesh(new THREE.SphereGeometry(0.1, 8, 6), plain({ color: 0xa02010, emissive: 0xff6010, ei: 2 })); hd.position.z = 0.55; mesh.add(hd); }
    else if (kind === 'frost') mesh = new THREE.Mesh(new THREE.OctahedronGeometry(0.3), plain({ color: 0xbfe6ff, emissive: 0x3a9aff, ei: 2, rough: 0.1 }));
    else mesh = new THREE.Mesh(new THREE.SphereGeometry(0.32, 14, 10), plain({ color: 0xf8fbff, rough: 0.85 }));
    mesh.position.copy(from); mesh.castShadow = true; this.g.scene.add(mesh);
    this.projs.push({ kind, mesh, pos: from.clone(), vel, grav, t: 0 });
  }
  updateProjs(dt) {
    const L = this.L, phys = this.g.phys;
    for (const p of this.projs) {
      if (p.dead) continue;
      p.t += dt; p.vel.y -= p.grav * dt;
      const step = p.vel.clone().multiplyScalar(dt), len = step.length();
      const dir = step.clone().normalize();
      // enemies and bells first (they're not in the collision world)
      let hitE = null;
      for (const e of L.enemies) if (e.pos && !e.dead && segSphere(p.pos, dir, len, e.pos.clone().add(V(0, (e.r || 0.8) * 0.8, 0)), (e.r || 0.8) + 0.3)) { hitE = e; break; }
      if (!hitE && L.boss && L.boss.projHit && L.boss.projHit(p, dir, len)) { p.dead = true; continue; }
      if (hitE) { this.projHitEnemy(p, hitE); p.dead = true; continue; }
      const tg = (L.targets || []).find(t => t.want && segSphere(p.pos, dir, len, t.pos, 1.3)); if (tg) { tg.hit(); this.g.fx.debris(p.pos, 6, [0.9, 0.85, 0.7], 0.4); p.dead = true; continue; }
      if (p.kind === 'snowball') { const b = L.bells.find(b => segSphere(p.pos, dir, len, b.pos, 1.3)); if (b) { b.hit(); this.g.fx.debris(p.pos, 10, [1, 1, 1], 0.6); p.dead = true; continue; } }
      if (p.kind === 'frost') { const pl = L.pools.find(q => q.freezable && p.pos.y >= q.y - 0.2 && p.pos.y + step.y < q.y + 0.2 && (q.contains(p.pos.x + step.x, p.pos.z + step.z) || q.contains(p.pos.x, p.pos.z))); if (pl) { const at = p.pos.clone().add(step); at.y = pl.y; pl.freeze(at); this.g.fx.ice(at); p.dead = true; continue; } }
      const filt = b => b.solid && b.active && !(b.tags.ghost && !b.active);
      let hit = phys.raycast(p.pos, dir, len + 0.05, filt);
      // projectiles have some size: a second ray a little lower catches rims and edges
      if (!hit && p.kind !== 'nail' && p.kind !== 'frost' && Math.abs(dir.y) < 0.35) { const lo = p.pos.clone(); lo.y -= 0.3; const h2 = phys.raycast(lo, dir, len + 0.05, filt); if (h2) { hit = h2; hit.point.y += 0.3; } }
      if (hit) { this.projHit(p, hit); p.dead = true; continue; }
      p.pos.add(step); p.mesh.position.copy(p.pos);
      if (p.kind === 'nail' || p.kind === 'match') p.mesh.lookAt(p.pos.clone().add(p.vel));
      if (p.kind === 'match') this.g.fx.fire(p.pos, 0.35);
      if (p.kind === 'frost') { p.mesh.rotation.x += dt * 8; this.g.fx.trail(p.pos, [0.6, 0.85, 1], 0.3); }
      if (p.t > 3) p.dead = true;
    }
    for (const p of this.projs) if (p.dead) this.g.scene.remove(p.mesh);
    this.projs = this.projs.filter(p => !p.dead);
  }
  projHitEnemy(p, e) {
    this.g.fx.debris(p.pos, 6, [0.8, 0.8, 0.8], 0.5);
    if (p.kind === 'sap') { this.makeBlob(p.pos.clone(), null, e); e.hit('sap'); }
    else if (p.kind === 'match') { this.ignite(p.pos) || e.hit('match'); }
    else if (p.kind === 'frost') { e.stun = Math.max(e.stun || 0, 3.5); this.g.fx.ice(p.pos); this.g.sfx('freeze', { at: p.pos }); }
    else e.hit(p.kind);
  }
  projHit(p, hit) {
    const L = this.L, b = hit.body, pt = V(hit.point.x, hit.point.y, hit.point.z), n = V(hit.normal.x, hit.normal.y, hit.normal.z);
    if (p.kind === 'nail') {
      if (b.tags.nail) {
        if (b.owner && b.owner.onNail) { b.owner.onNail(); this.g.sfx('nailIn', { at: pt }); this.stickNail(pt, n, b, false); return; }
        this.stickNail(pt, n, b, true); this.g.sfx('nailIn', { at: pt });
      } else { this.g.sfx('clink', { at: pt }); this.g.fx.sparkle(pt, 5, [1, 0.9, 0.6], 0.2); }
    } else if (p.kind === 'sap') {
      this.makeBlob(pt, b); this.g.sfx('splat', { at: pt });
      if (b.owner && b.owner.isScale) b.owner.addWeight();
    } else if (p.kind === 'match') {
      if (b.owner && b.owner.onMatch) { b.owner.onMatch(); return; }
      if (!this.ignite(pt)) { this.g.sfx('fizzle', { at: pt }); this.g.fx.smokePuff(pt, [0.5, 0.5, 0.5], 0.4); }
    } else if (p.kind === 'frost') {
      // landed on the edge of a freezable pool? freeze the water right there
      const pool = L.pools.find(q => q.freezable && q.contains(pt.x, pt.z) && Math.abs(pt.y - q.y) < 2.5);
      if (pool) pool.freeze(V(pt.x, pool.y, pt.z));
      this.g.fx.ice(pt); this.g.sfx('iceHit', { at: pt });
    }
    else if (p.kind === 'snowball') { this.g.fx.debris(pt, 10, [1, 1, 1], 0.6); this.g.sfx('snowHit', { at: pt }); }
  }
  // a nail in soft wood becomes a peg: stand on it or swing from it
  stickNail(pt, n, body, peg) {
    const L = this.L;
    const yaw = Math.atan2(n.x, n.z);
    const mesh = PR.nailModel(1.2); mesh.scale.setScalar(1.3);
    mesh.position.copy(pt).addScaledVector(n, 0.75); mesh.lookAt(pt.clone().sub(n).add(V(0, 0, 0)).addScaledVector(n, -0.5)); this.g.scene.add(mesh);
    mesh.lookAt(mesh.position.clone().sub(n));
    if (!peg) { setTimeout(() => this.g.scene.remove(mesh), 9000); return; }
    const c = pt.clone().addScaledVector(n, 0.55);
    const pb = this.g.phys.add(new Body({ x: c.x, y: c.y - 0.12, z: c.z, hx: 0.42, hy: 0.12, hz: 0.55, yaw, surface: 'metal', tags: {} }));
    this.g.phys.rebuild();
    const anchor = new E.Anchor(L, pt.clone().addScaledVector(n, 0.9).add(V(0, -0.05, 0)), 'peg', null); L.add(anchor);
    L.pegs.push({ mesh, body: pb, anchor });
    if (L.pegs.length > 4) { const o = L.pegs.shift(); this.g.scene.remove(o.mesh); this.g.phys.remove(o.body); o.anchor.remove(); this.g.phys.rebuild(); }
  }
  makeBlob(pt, body, enemy) {
    const L = this.L;
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.42, 14, 10), SAPMAT()); m.scale.set(1, 0.7, 1); m.position.copy(pt); m.castShadow = true; this.g.scene.add(m);
    const blob = { mesh: m, pos: pt.clone(), body, enemy, off: null };
    if (body && body.dynamic) { const [lx, lz] = body.toLocal(pt.x, pt.z); blob.off = { lx, lz, dy: pt.y - body.y, yaw: body.yaw }; }
    L.blobs.push(blob); this.g.fx.sap(pt, 8);
    if (L.blobs.length > 8) { const o = L.blobs.shift(); this.g.scene.remove(o.mesh); }
  }
  // light the sap near a point: chain reaction of explosions
  ignite(pt) {
    const L = this.L;
    const first = L.blobs.filter(b => b.pos.distanceTo(pt) < 1.6);
    if (!first.length) return false;
    const queue = [...first], done = new Set();
    while (queue.length) { const b = queue.shift(); if (done.has(b)) continue; done.add(b); for (const o of L.blobs) if (!done.has(o) && o.pos.distanceTo(b.pos) < 3) queue.push(o); }
    let delay = 0;
    for (const b of done) { setTimeout(() => this.explode(b.pos.clone()), delay); delay += 70; this.g.scene.remove(b.mesh); }
    L.blobs = L.blobs.filter(b => !done.has(b));
    return true;
  }
  explode(at) {
    const L = this.L, P = this.P, R = 3.8;
    this.g.fx.explosion(at, 1); this.g.sfx('explode', { at }); this.g.shake(0.5, at);
    for (const b of L.breakables.slice()) if (distToBody(at, b.body) < R) b.hit('blast');
    for (const e of L.enemies.slice()) if (e.pos && e.pos.distanceTo(at) < R + 0.5) { e.hit('blast'); e.hit && !e.dead && e.hit('blast'); }
    if (L.boss && L.boss.hitAt) L.boss.hitAt(at, R, 'blast');
    const pc = P.pos.clone().add(V(0, 0.6, 0)); const d = pc.distanceTo(at);
    if (d < R) {   // blast jump
      const k = 1 - d / R; const away = pc.sub(at); away.y = 0; const h = away.length() || 1;
      P.vel.y = Math.max(P.vel.y, 15 + 8 * k); P.vel.x += away.x / h * 5 * k; P.vel.z += away.z / h * 5 * k; P.st.grounded = false; P.jumps = 1; P.airDash = true; P.cutJump = true; P.bounced = true; P.mode = 'move';
    }
  }
  showBeam(a, b, col) { this.beamA = a.clone(); this.beamB = b.clone(); this.beamT = 0.25; this.beam.material.color.setHex(col); }

  update(dt, aim) {
    const P = this.P, L = this.L;
    this.cool[0] -= dt; this.cool[1] -= dt;
    this.updateProjs(dt);
    // sap blobs ride their platforms / creatures
    for (const b of L.blobs) {
      if (b.enemy) { if (b.enemy.dead || !b.enemy.alive) { b.enemy = null; } else { b.pos.copy(b.enemy.pos).add(V(0, 0.9, 0)); } }
      else if (b.off && b.body) { const [x, z] = b.body.toWorld(b.off.lx, b.off.lz); b.pos.set(x, b.body.y + b.off.dy, z); }
      if (b.body && b.body.active === false && !b.body.dynamic) { /* gone */ }
      b.mesh.position.copy(b.pos);
    }
    L.blobs = L.blobs.filter(b => { if (b.body && !this.g.phys.bodies.includes(b.body)) { this.g.scene.remove(b.mesh); return false; } return true; });
    // held tools
    for (let i = 0; i < 2; i++) {
      const n = this.pair[i]; if (!n || !this.held[i]) continue;
      if (n === 'water') {
        const from = this.handPos(i); const dir = aim.point.clone().sub(from).normalize();
        this.g.fx.spray(from, dir); P.aimW = 1;
        for (const s of L.seedlings) { if (s.grown) continue; const d = distRayPoint(from, dir, s.pos.clone().add(V(0, 0.6, 0))); if (d.t > 0 && d.t < 18 && d.d < 1.6) s.wet(dt); }
        for (const e of L.enemies) if (e.pos && distRayPoint(from, dir, e.pos).d < 1.2 && distRayPoint(from, dir, e.pos).t < 14) e.stun = Math.max(e.stun || 0, 0.3);
      }
      if (n === 'umbrella') P.glide = !P.st.grounded && P.mode === 'move';
      if (n === 'rocket') { P.rocket = P.fuel > 0 && P.mode === 'move' ? 1 : 0; if (P.rocket) { for (const f of ['LeftFoot', 'RightFoot']) { const fp = P.body.B[f].getWorldPosition(V()); this.g.fx.fire(fp, 0.6); this.g.fx.smokePuff(fp.clone().add(V(0, -0.3, 0)), [0.5, 0.48, 0.45], 0.4, -2); } } }
    }
    if (!this.held[0] && !this.held[1]) { P.rocket = 0; }
    if (!(this.held[1] && this.pair[1] === 'umbrella') && !(this.held[0] && this.pair[0] === 'umbrella')) P.glide = false;
    P.aimW = damp(P.aimW, (this.held[0] || this.held[1]) && (this.has('water')) ? 1 : 0, 8, dt);
    P.aimAt = aim.point;
    // umbrella over Cal's head
    this.umbK = damp(this.umbK, P.glide ? 1 : 0, 10, dt);
    this.umb.visible = this.umbK > 0.02;
    if (this.umb.visible) { const hp = this.handPos(1); this.umb.position.copy(hp).add(V(0, 0.9 * P.size, 0)); this.umb.scale.set(this.umbK * P.size, P.size, this.umbK * P.size); this.umb.rotation.y = P.yaw; }
    // lantern light
    const lantern = L.lanternOn && this.has('lantern');
    this.lanternLight.intensity = damp(this.lanternLight.intensity, lantern ? 26 : 0, 6, dt);
    if (lantern || this.lanternLight.intensity > 0.1) { this.lanternLight.position.copy(this.handPos(0)).add(V(0, 0.3, 0)); }
    // rope for swings and grapples
    let ropeTo = null;
    if (P.mode === 'swing') ropeTo = P.swing.a; else if (P.mode === 'zip' && P.zip.kind === 'grapple') ropeTo = P.zip.to;
    if (ropeTo) {
      const from = this.handPos(1); this.placeCyl(this.rope, from, ropeTo);
      this.rope.material.color.setHex(P.mode === 'swing' && P.swing.kind === 'vine' ? 0x3f7a2a : 0x8a6a40); this.rope.visible = !(P.mode === 'swing' && P.swing.kind === 'hammer');
    } else this.rope.visible = false;
    // magnet / rewind beams
    if (this.beamT > 0) { this.beamT -= dt; this.placeCyl(this.beam, this.beamA, this.beamB); this.beam.material.opacity = this.beamT * 3; this.beam.visible = true; }
    else if (P.mode === 'zip' && P.zip.kind === 'magnet' && !P.zip.arrived) { this.placeCyl(this.beam, this.handPos(0), P.zip.to); this.beam.visible = true; this.beam.material.color.setHex(0x5aa0ff); this.beam.material.opacity = 0.6; }
    else this.beam.visible = false;
    this.aimHighlight(aim);
  }
  placeCyl(m, a, b) { const d = b.clone().sub(a); const L = d.length(); m.position.copy(a).addScaledVector(d, 0.5); m.scale.set(1, L, 1); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); }
  makeUmbrella() {
    const g = new THREE.Group();
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.6), plain({ color: 0x1f2a44, rough: 0.6, side: THREE.DoubleSide, physical: true, sheen: 0.5 }));
    canopy.scale.set(1, 0.55, 1); g.add(canopy);
    const shaft = new THREE.Mesh(cylGeo(0.02, 1.0, 1, 6), PR.DARKSTEEL()); shaft.position.y = -0.4; g.add(shaft);
    g.traverse(o => { if (o.isMesh) o.castShadow = true; });
    return g;
  }
}
let _sap = null; const SAPMAT = () => _sap || (_sap = plain({ color: 0xb8680e, rough: 0.12, physical: true, clearcoat: 1, transmission: 0.3, thickness: 0.4 }));
function segSphere(o, d, len, c, r) { const oc = c.clone().sub(o); const t = clamp(oc.dot(d), 0, len); return o.clone().addScaledVector(d, t).distanceTo(c) < r; }
function distRayPoint(o, d, p) { const t = p.clone().sub(o).dot(d); return { t, d: o.clone().addScaledVector(d, t).distanceTo(p) }; }
function distToBody(p, b) {
  if (b.type === 'cyl') { const h = Math.max(0, Math.hypot(p.x - b.x, p.z - b.z) - b.hx), v = Math.max(0, Math.abs(p.y - b.y) - b.hy); return Math.hypot(h, v); }
  const [lx, lz] = b.toLocal(p.x, p.z);
  const dx = Math.max(0, Math.abs(lx) - b.hx), dz = Math.max(0, Math.abs(lz) - b.hz), dy = Math.max(0, Math.abs(p.y - b.y) - b.hy);
  return Math.hypot(dx, dy, dz);
}
