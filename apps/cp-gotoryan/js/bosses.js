// The end of each world: a big round arena and something enormous in it.
// Every boss attacks in rounds; after certain attacks it is worn out ("stunned") and that's your chance —
// with that world's tools. Three hits per bar segment.
import * as THREE from 'three';
import { Body } from './physics.js';
import { boxGeo, cylGeo, plain, surface, loadModel, propInstance } from './assets.js';
import * as PR from './props.js';
import * as E from './entities.js';
import { clamp, lerp, smooth, damp, wrapPi } from './util.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const R = 17;   // arena radius

const BOSSES = [
  { name: 'The Shop-Vac', hp: 6, kind: 'still', attacks: ['suck', 'lob', 'slam', 'suck', 'sweep'], stunAfter: ['suck'], weak: 'top', h: 6.5, r: 3.6, tip: 'When it overheats, nail its wooden side, climb up and pound the switch on top!' },
  { name: 'The Wasp Queen', hp: 6, kind: 'fly', attacks: ['dive', 'summon', 'lob', 'dive'], stunAfter: ['dive'], weak: 'sapmatch', h: 2.4, r: 2.4, tip: 'Sap her, then light her up with a match!' },
  { name: 'Gerald the Toad', hp: 6, kind: 'still', attacks: ['tongue', 'slam', 'tongue', 'lob'], stunAfter: ['slam'], weak: 'top', h: 5.4, r: 4.2, tip: 'After he belly-flops he’s winded. Water the buds, bounce up and pound his head!' },
  { name: 'The Toaster', hp: 6, kind: 'still', attacks: ['lob', 'lob', 'sweep', 'slam'], stunAfter: ['slam'], weak: 'top', h: 6, r: 4, tip: 'When it cools down, magnet up to it and pound the slots on top!' },
  { name: 'The Cuckoo', hp: 6, kind: 'fly', attacks: ['dive', 'lob', 'dive', 'summon'], stunAfter: ['dive'], weak: 'body', h: 2.6, r: 2.6, tip: 'Dodge the dive — when its beak is stuck in the floor, jump on it!' },
  { name: 'Jack', hp: 6, kind: 'still', attacks: ['punch', 'slam', 'punch', 'lob'], stunAfter: ['slam'], weak: 'heavytop', h: 6, r: 3.6, tip: 'When Jack ducks back in the box, grow big and pound the lid!' },
  { name: 'The Snow Beast', hp: 6, kind: 'still', attacks: ['lob', 'summon', 'lob', 'slam'], stunAfter: ['lob'], weak: 'snowball', h: 9, r: 3.4, tip: 'After it throws, it pants. Snowballs to the face!' },
  { name: 'The Gull', hp: 6, kind: 'fly', attacks: ['dive', 'perch', 'dive', 'perch'], stunAfter: ['perch'], weak: 'body', h: 2.6, r: 2.8, tip: 'It lands on the chimneys to rest. Grapple over and stomp it!' },
  { name: 'Kevin the Great', hp: 6, kind: 'walk', attacks: ['charge', 'sweep', 'charge', 'lob'], stunAfter: ['charge'], weak: 'top', h: 5.4, r: 4.4, tip: 'When it charges into a pillar it’s dazed. Get on its shell (rocket boots!) and pound it!' },
];

export async function buildBoss(L, F, d, r) {
  const wi = L.wi, cfg = BOSSES[wi];
  // walkway in, then the arena
  L.plat(F, 0, 6, 0, 0, 6);
  const C = F.w(6 + R, 0, 0);
  const AF = { x: C.x, y: C.y, z: C.z, yaw: F.yaw };
  const floorMat = L.kit.plat[0];
  L.plat(F, 6, 6 + 2 * R, 0, 0, 2 * R, { kind: 'cyl', h: 2.5, mat: floorMat });
  // pillars around the rim (also something to hide behind / crash into)
  const pillars = [];
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2 + 0.5;
    const p = V(C.x + Math.cos(a) * (R - 3.2), C.y, C.z + Math.sin(a) * (R - 3.2));
    if (Math.hypot(p.x - F.w(6, 0, 0).x, p.z - F.w(6, 0, 0).z) < 7) continue;
    if (Math.hypot(p.x - F.w(6 + 2 * R, 0, 0).x, p.z - F.w(6 + 2 * R, 0, 0).z) < 7) continue;
    const h = wi === 7 ? 4 : 3.2;
    L.mesh(cylGeo(1.4, h, 3, 18), L.kit.support.isMeshStandardMaterial ? L.kit.support : floorMat, V(p.x, C.y + h / 2, p.z), 0, true);
    L.body({ type: 'cyl', x: p.x, y: C.y + h / 2, z: p.z, hx: 1.4, hy: h / 2, surface: 'wood' });
    pillars.push(V(p.x, C.y + h, p.z));
  }
  const boss = new Boss(L, cfg, C, F, pillars);
  await boss.make();
  L.boss = boss; L.add(boss);
  L.add(new E.Trigger(L, F.w(10, 0, 0), 3.5, () => boss.begin()));
  // way out (opens when it's beaten)
  const exitF = 6 + 2 * R;
  const gate = L.plat(F, exitF - 0.6, exitF + 0.2, 0, 7, 8, { dynamic: true, support: false, h: 7, mat: L.kit.metal });
  boss.gate = L.add(new E.Door(L, gate.body, gate.obj));
  // the entrance closes behind you
  const back = L.plat(F, 5.4, 6.2, 0, 7, 6.4, { dynamic: true, support: false, h: 7, mat: L.kit.metal });
  boss.backGate = L.add(new E.Door(L, back.body, back.obj)); boss.backGate.open = 1; boss.backGate.want = 1; boss.backGate.update(0);
  return { f: exitF + 0.2, s: 0, u: 0 };
}

class Boss extends E.Ent {
  constructor(L, cfg, C, F, pillars) {
    super(L); this.cfg = cfg; this.C = C.clone(); this.F = F; this.pillars = pillars;
    this.hp = cfg.hp; this.st = 'wait'; this.t = 0; this.ai = 0; this.stun = 0; this.yaw = F.yaw + Math.PI; this.pos = C.clone();
    this.shots = []; this.waves = []; this.sapped = 0; this.hitCD = 0; this.minions = [];
    this.home = C.clone();
  }
  async make() {
    const L = this.L, wi = L.wi, cfg = this.cfg;
    const g = new THREE.Group(); this.obj = g; L.group.add(g);
    const M = plain;
    if (wi === 0) {      // shop vacuum: red drum, black lid, hose, a plywood side you can nail
      const drum = new THREE.Mesh(cylGeo(3.6, 5.2, 3, 40), M({ color: 0xb8211a, rough: 0.35, physical: true, clearcoat: 0.6 })); drum.position.y = 2.9; g.add(drum);
      const lid = new THREE.Mesh(cylGeo(3.75, 1.2, 3, 40, 3.2), M({ color: 0x1a1a1a, rough: 0.5 })); lid.position.y = 6.0; g.add(lid);
      const sw = new THREE.Mesh(cylGeo(0.9, 0.4, 1, 20), M({ color: 0xffb020, rough: 0.4, emissive: 0x402000, ei: 0.3 })); sw.position.y = 6.7; g.add(sw); this.glowPart = sw;
      const hose = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([V(0, 4, 3.4), V(0, 4.5, 6), V(0, 2, 8.5), V(0, 0.8, 10)]), 30, 0.75, 14), M({ color: 0x2a2a2a, rough: 0.6 })); g.add(hose);
      const mouth = new THREE.Mesh(cylGeo(1.1, 1.2, 1, 20), M({ color: 0x111111, rough: 0.5 })); mouth.rotation.x = Math.PI / 2; mouth.position.set(0, 0.9, 10.4); g.add(mouth); this.mouthLocal = V(0, 0.9, 10.4);
      const panel = new THREE.Mesh(boxGeo(4.2, 4.6, 0.4, 2), surface('plywood', { tile: 3, color: 0xe8d8c0 })); panel.position.set(0, 2.7, -3.75); g.add(panel);
      for (let i = 0; i < 4; i++) { const wh = new THREE.Mesh(cylGeo(0.6, 0.5, 1, 16), M({ color: 0x111111, rough: 0.8 })); wh.rotation.z = Math.PI / 2; const a = i / 4 * Math.PI * 2 + 0.78; wh.position.set(Math.cos(a) * 3, 0.6, Math.sin(a) * 3); g.add(wh); }
    } else if (wi === 1 || wi === 4 || wi === 7) {
      const kind = wi === 1 ? 'wasp' : 'gull';
      const m = PR.enemyModel(kind); m.scale.setScalar(wi === 1 ? 3.2 : 3.6); g.add(m); this.wings = m.userData.wings;
      if (wi === 4) m.traverse(o => { if (o.isMesh && o.material.color && o.material.color.getHex() === 0xeeeeee) { o.material = M({ color: 0x8a5a32, rough: 0.6, physical: true, sheen: 0.6 }); } });
      if (wi === 4) {   // the clock it lives in
        const house = new THREE.Group(); const box = new THREE.Mesh(boxGeo(8, 10, 5, 3), surface('dark_wood', { tile: 3 })); box.position.y = 5; house.add(box);
        const face = new THREE.Mesh(cylGeo(3, 0.3, 1, 40), PR.BRASS()); face.rotation.x = Math.PI / 2; face.position.set(0, 6, 2.6); house.add(face);
        const door = new THREE.Mesh(boxGeo(2.4, 2.4, 0.3), M({ color: 0x111111 })); door.position.set(0, 9.5, 2.55); house.add(door);
        house.position.copy(this.F.w(6 + 2 * R + 4, -10, 0)); house.rotation.y = this.F.yaw + Math.PI; L.group.add(house);
      }
    } else if (wi === 2) {   // Gerald
      const skin = M({ color: 0x5a6a2a, rough: 0.55, physical: true, clearcoat: 0.5, clearcoatRoughness: 0.4 });
      const body = new THREE.Mesh(new THREE.SphereGeometry(4.2, 36, 24), skin); body.scale.set(1.1, 0.75, 1.0); body.position.y = 2.9; g.add(body);
      const belly = new THREE.Mesh(new THREE.SphereGeometry(3.6, 28, 18), M({ color: 0xc8c08a, rough: 0.6 })); belly.scale.set(1, 0.6, 0.6); belly.position.set(0, 2.2, 1.6); g.add(belly);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(1.0, 20, 14), skin); e.position.set(s * 1.8, 5.4, 2.4); g.add(e); const pu = new THREE.Mesh(new THREE.SphereGeometry(0.75, 18, 12), M({ color: 0xd8a020, rough: 0.1, physical: true, clearcoat: 1 })); pu.position.set(s * 1.9, 5.6, 3.0); g.add(pu); const pp = new THREE.Mesh(new THREE.SphereGeometry(0.4, 12, 8), M({ color: 0x050505, rough: 0.1 })); pp.scale.set(1.6, 0.6, 1); pp.position.set(s * 1.95, 5.65, 3.6); g.add(pp); }
      const pad = new THREE.Mesh(cylGeo(6.5, 0.3, 2, 40), M({ color: 0x3f7a2a, rough: 0.45, physical: true, clearcoat: 0.4 })); pad.position.y = 0.15; g.add(pad);
      this.tongueM = new THREE.Mesh(cylGeo(0.45, 1, 1, 12), M({ color: 0xd06070, rough: 0.3, physical: true, clearcoat: 1 })); this.tongueM.visible = false; L.group.add(this.tongueM);
    } else if (wi === 3) {   // toaster
      const chrome = M({ color: 0xd8dce2, metal: 1, rough: 0.12 });
      const b = new THREE.Mesh(boxGeo(9, 6, 5.5, 3), chrome); b.position.y = 3; g.add(b);
      for (const s of [-1.6, 1.6]) { const sl = new THREE.Mesh(boxGeo(1.0, 0.2, 4.4), M({ color: 0x050505, emissive: 0xff3a00, ei: 0.8 })); sl.position.set(s, 6.02, 0); g.add(sl); this.slots = (this.slots || []).concat(sl); }
      const lever = new THREE.Mesh(boxGeo(1.4, 0.6, 1), M({ color: 0x111111, rough: 0.5 })); lever.position.set(4.9, 4, 0); g.add(lever);
      for (const s of [-1, 1]) { const ft = new THREE.Mesh(cylGeo(0.5, 0.4, 1, 12), M({ color: 0x111111 })); ft.position.set(s * 3.5, -0.1, 2); g.add(ft); }
    } else if (wi === 5) {   // jack in the box
      const box = new THREE.Mesh(boxGeo(7, 6, 7, 3), surface('plywood', { tile: 2, color: 0xc23b22 })); box.position.y = 3; g.add(box);
      const lid = new THREE.Mesh(boxGeo(7.2, 0.5, 7.2, 3), surface('plywood', { tile: 2, color: 0x2a6fb5 })); lid.position.y = 6.25; g.add(lid); this.lid = lid;
      const crank = new THREE.Mesh(cylGeo(0.25, 2, 1, 8), PR.BRASS()); crank.rotation.z = Math.PI / 2; crank.position.set(4.4, 3.5, 0); g.add(crank);
      const jack = new THREE.Group(); const head = new THREE.Mesh(new THREE.SphereGeometry(1.8, 24, 16), M({ color: 0xf2d0b0, rough: 0.5 })); head.position.y = 2.2; jack.add(head);
      const nose = new THREE.Mesh(new THREE.SphereGeometry(0.5, 14, 10), M({ color: 0xd0201a, rough: 0.3, physical: true, clearcoat: 1 })); nose.position.set(0, 2.2, 1.8); jack.add(nose);
      const hat = new THREE.Mesh(new THREE.ConeGeometry(1.6, 3, 16), M({ color: 0x7a2ab5, rough: 0.5 })); hat.position.y = 4.8; jack.add(hat);
      const spring = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({ length: 40 }, (_, i) => V(Math.cos(i * 0.9) * 0.9, -3 + i * 0.12, Math.sin(i * 0.9) * 0.9))), 120, 0.15, 6), PR.STEEL()); jack.add(spring);
      for (const s of [-1, 1]) { const e = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 8), M({ color: 0x111111 })); e.position.set(s * 0.7, 2.8, 1.55); jack.add(e); }
      jack.position.y = 6; g.add(jack); this.jack = jack; this.jackOut = 0;
      // the boxing-glove punch on a spring
      this.tongueM = new THREE.Mesh(cylGeo(0.3, 1, 1, 10), PR.STEEL()); this.tongueM.visible = false; L.group.add(this.tongueM);
      this.glove = new THREE.Mesh(new THREE.SphereGeometry(1.1, 18, 12), M({ color: 0xc0201a, rough: 0.35, physical: true, clearcoat: 0.8 })); this.glove.visible = false; this.glove.castShadow = true; L.group.add(this.glove);
    } else if (wi === 6) {
      const m = PR.enemyModel('snowman'); m.scale.setScalar(3.4); g.add(m); this.head = m.userData.head;
      const scarf = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.45, 10, 30), M({ color: 0xa02a2a, rough: 0.9 })); scarf.rotation.x = Math.PI / 2; scarf.position.y = 5.2; g.add(scarf);
    } else if (wi === 8) {
      const m = PR.enemyModel('crab'); m.scale.setScalar(5); g.add(m); this.legs = m.userData.legs;
    }
    g.traverse(o => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    g.position.copy(this.pos); g.rotation.y = this.yaw;
    // solid body (fliers have none — they're hit, not stood on)
    if (this.cfg.kind !== 'fly') {
      const cfg = this.cfg;
      this.body = L.body({ type: 'cyl', x: this.pos.x, y: this.pos.y + cfg.h / 2, z: this.pos.z, hx: cfg.r, hy: cfg.h / 2, surface: wi === 0 || wi === 3 ? 'metal' : 'wood', dynamic: true, tags: { noGrab: true } });
      this.body.owner = this;
      if (wi === 0) this.body.tags.nail = true;
    }
    // world-specific helpers in the arena
    this.extras();
  }
  extras() {
    const L = this.L, C = this.C, wi = L.wi;
    const ring = (a, rr) => V(C.x + Math.cos(a) * rr, C.y, C.z + Math.sin(a) * rr);
    if (wi === 2) for (let i = 0; i < 3; i++) { const p = ring(i / 3 * 6.28 + 0.3, 9.5); const F0 = { w: (f, s, u) => V(p.x, p.y + u, p.z), yaw: 0 }; this.seed(p); }
    if (wi === 3) for (let i = 0; i < 3; i++) { const p = ring(i / 3 * 6.28 + 1, 9); L.mesh(cylGeo(0.25, 8, 2, 10), L.kit.metal, p.clone().add(V(0, 4, 0)), 0, true); const h = PR.hookModel('magnet'); const at = p.clone().add(V(0, 8.4, 0)); h.position.copy(at); L.group.add(h); L.add(new E.Anchor(L, at, 'magnet', h)); }
    if (wi === 7) for (const p of this.pillars) { const h = PR.hookModel('ring'); const at = p.clone().add(V(0, 7, 0)); h.position.copy(at); L.group.add(h); L.add(new E.Anchor(L, at, 'ring', h)); }
    if (wi === 8) for (let i = 0; i < 8; i++) { const p = ring(i / 8 * 6.28, 7); const m = new THREE.Mesh(boxGeo(2.6, 0.5, 2.6, 2), new THREE.MeshStandardMaterial({ color: 0xbfe6ff, emissive: 0x5ab0ff, emissiveIntensity: 1, transparent: true, opacity: 0.15 })); m.position.copy(p).add(V(0, 3.2, 0)); L.group.add(m); const b = L.body({ x: m.position.x, y: m.position.y, z: m.position.z, hx: 1.3, hy: 0.25, hz: 1.3, dynamic: true }); L.add(new E.Ghost(L, b, m)); }
  }
  seed(p) {
    const L = this.L;
    const sm = PR.seedlingModel(); sm.position.copy(p); L.group.add(sm);
    const fl = PR.bigFlowerModel(1.5); fl.position.copy(p).add(V(0, 0.5, 0)); fl.scale.setScalar(0.01); L.group.add(fl);
    const b = L.body({ type: 'cyl', x: p.x, y: p.y + 0.6, z: p.z, hx: 1.5, hy: 0.2, surface: 'grass', active: false, tags: { bounce: 27 } });
    L.add(new E.Seedling(L, p, 'flower', { sprout: sm.userData.sprout, grow: () => { b.active = true; }, anim: k => fl.scale.setScalar(Math.max(0.01, k)) }));
  }
  begin() {
    if (this.st !== 'wait') return;
    this.st = 'fight'; this.t = 0; this.next = 1.5;
    this.backGate.setOpen(false);
    this.L.game.bossStart(this.cfg.name, this.cfg.tip);
  }
  get target() { return this.L.player.pos; }
  // ---- damage
  damage(n = 1) {
    if (this.hitCD > 0 || this.hp <= 0) return;
    this.hp -= n; this.hitCD = 0.8; this.stun = Math.min(this.stun, 0.8);
    this.L.sfx('bossHit', { at: this.pos }); this.L.shake(0.4, this.pos); this.L.fx.debris(this.pos.clone().add(V(0, this.cfg.h * 0.6, 0)), 20, this.L.kit.debris, 1.5);
    this.L.game.bossHP(this.hp / this.cfg.hp);
    if (this.hp > 0) { if (this.hp % 2 === 0) this.L.game.bark('boss'); }
    else this.die();
    // pop the player off
    const P = this.L.player; if (P.st.ground === this.body) { P.vel.y = 14; const a = Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z); P.vel.x = Math.sin(a) * 8; P.vel.z = Math.cos(a) * 8; P.st.grounded = false; }
  }
  die() {
    this.st = 'dead'; this.t = 0; this.L.sfx('bossDie', { at: this.pos }); this.L.fx.explosion(this.pos.clone().add(V(0, 2, 0)), 2);
    for (const m of this.minions) if (m.alive && !m.dead && m.die) m.die();
    this.L.game.bossDone();
  }
  onLand(pl, body, imp) {
    if (!this.stunned || this.cfg.weak === 'snowball' || this.cfg.weak === 'sapmatch') return;
    if (this.cfg.weak === 'heavytop' && pl.size < 1.5) { this.L.hint('The lid won’t budge — <b>grow</b> first!'); return; }
    if (imp > 11) this.damage(1); else this.L.hint('<b>Ground pound</b> it! (C in the air)');
  }
  hitAt(p, r, kind) {
    if (this.st !== 'fight') return;
    const d = Math.hypot(p.x - this.pos.x, p.z - this.pos.z) - this.cfg.r;
    if (d > r) return;
    if (this.cfg.weak === 'body' && this.stunned && (kind === 'pound' || kind === 'smash' || kind === 'stomp' || kind === 'whip')) this.damage(1);
    if (this.cfg.weak === 'top' && this.stunned && kind === 'smash' && this.L.wi === 0 && p.y > this.pos.y + this.cfg.h - 1.5) this.damage(1);
  }
  projHit(p, dir, len) {
    if (this.st !== 'fight') return false;
    const c = this.pos.clone().add(V(0, this.cfg.kind === 'fly' ? 0 : this.cfg.h * 0.7, 0));
    const oc = c.clone().sub(p.pos); const t = clamp(oc.dot(dir), 0, len);
    if (p.pos.clone().addScaledVector(dir, t).distanceTo(c) > this.cfg.r + 0.6) return false;
    const L = this.L;
    if (this.cfg.weak === 'sapmatch') {
      if (p.kind === 'sap') { this.sapped = Math.min(3, this.sapped + 1); L.sfx('splat', { at: c }); L.fx.sap(c, 10); this.slow = 4; if (this.sapped === 1) L.hint('Sapped! Now a <b>match</b>!'); }
      else if (p.kind === 'match') { if (this.sapped > 0) { this.sapped = 0; L.fx.explosion(c, 1.2); L.sfx('explode', { at: c }); this.damage(2); } else { L.sfx('fizzle', { at: c }); } }
      return true;
    }
    if (this.cfg.weak === 'snowball' && p.kind === 'snowball') { L.fx.debris(c, 12, [1, 1, 1], 1); if (this.stunned) this.damage(1); else L.sfx('snowHit', { at: c }); return true; }
    if (p.kind === 'frost' || p.kind === 'snowball') { L.fx.ice(c); return true; }
    L.sfx('clink', { at: c });
    return true;
  }
  get stunned() { return this.stun > 0; }

  // ---- the fight
  update(dt) {
    const L = this.L, P = L.player, cfg = this.cfg;
    this.t += dt; this.hitCD -= dt;
    this.updateShots(dt);
    if (this.st === 'wait') { this.idleAnim(dt); this.place(); return; }
    if (this.st === 'dead') {
      this.obj.position.y -= dt * 2; this.obj.rotation.z += dt * 0.6; this.obj.scale.multiplyScalar(Math.pow(0.6, dt));
      if (this.body) this.body.active = false;
      if (this.t > 1.2 && !this.opened) { this.opened = true; this.gate.setOpen(true); const b = PR.beacon(); b.position.copy(L.endPos); L.group.add(b); L.add(new E.Exit(L, L.endPos, b)); L.boss = null; this.obj.visible = false; }
      return;
    }
    if (P.dead) { this.place(); return; }
    // stunned: wobble, glow
    if (this.stun > 0) {
      this.stun -= dt;
      // stuck/resting fliers can be stomped
      if (cfg.weak === 'body' && this.stun > 0 && P.vel.y < -2 && Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z) < cfg.r + 0.6 && P.pos.y > this.pos.y - 0.5 && P.pos.y < this.pos.y + cfg.h + 1) { P.vel.y = 14; P.jumps = 1; P.airDash = true; this.damage(1); }
      this.obj.rotation.z = Math.sin(this.t * 14) * 0.04;
      if (Math.random() < 0.3) L.fx.sparkle(this.pos.clone().add(V(0, cfg.h + 0.8, 0)), 1, [1, 1, 0.6], 1.2);
      if (this.stun <= 0) { this.obj.rotation.z = 0; this.next = 0.8; if (cfg.kind === 'fly') this.st = 'fight'; }
      if (this.glowPart) this.glowPart.material.emissiveIntensity = 1.5 + Math.sin(this.t * 10);
      this.place(); return;
    }
    if (this.glowPart) this.glowPart.material.emissiveIntensity = 0.3;
    if (this.slow > 0) this.slow -= dt;
    // face the player
    const want = Math.atan2(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
    if (!this.atk || this.atk.turn !== false) this.yaw += wrapPi(want - this.yaw) * (1 - Math.exp(-(cfg.kind === 'fly' ? 4 : 1.6) * dt));
    // run the current attack, or pick the next
    if (this.atk) { this.atk.t += dt; const done = this[this.atk.n](dt, this.atk); if (done) { const n = this.atk.n; this.atk = null; this.next = lerp(1.6, 0.8, 1 - this.hp / cfg.hp); if (cfg.stunAfter.includes(n)) { this.stun = n === 'perch' ? 0 : 4.2; if (n !== 'perch') L.sfx('bossTired', { at: this.pos }); if (n !== 'perch' && !this.tipShown) { this.tipShown = true; L.hint(cfg.tip); } } } }
    else { this.next -= dt; this.idleAnim(dt); if (this.next <= 0) { const n = cfg.attacks[this.ai++ % cfg.attacks.length]; this.atk = { n, t: 0 }; } }
    this.place();
    // touching it hurts (unless you're on top)
    if (this.cfg.kind !== 'fly' && P.st.ground !== this.body) {
      const d = Math.hypot(P.pos.x - this.pos.x, P.pos.z - this.pos.z);
      if (d < cfg.r + P.r + 0.15 && P.pos.y < this.pos.y + cfg.h - 0.5 && !this.stunned) P.hurt(this.pos);
    }
  }
  idleAnim(dt) {
    const L = this.L, wi = L.wi;
    if (this.wings) for (const w of this.wings) w.rotation.z = (w.userData.side || 1) * Math.sin(this.t * (wi === 1 ? 70 : 14)) * 0.7;
    if (this.cfg.kind === 'fly' && !this.atk && this.stun <= 0) {
      const a = this.t * 0.4; const tgt = this.C.clone().add(V(Math.cos(a) * 8, 7 + Math.sin(this.t * 1.3), Math.sin(a) * 8));
      this.pos.lerp(tgt, 1 - Math.exp(-1.5 * dt));
    }
    if (this.jack) { this.jackOut = damp(this.jackOut, this.stun > 0 ? 0 : 1, 6, dt); this.jack.position.y = 1.5 + this.jackOut * 4.5; this.lid.position.y = 6.25 + this.jackOut * 0.4; this.lid.rotation.x = -this.jackOut * 1.6; this.lid.position.z = -this.jackOut * 3; }
    if (this.legs) for (const [i, l] of this.legs.entries()) l.rotation.x = Math.sin(this.t * 6 + i) * 0.3;
  }
  place() {
    this.obj.position.copy(this.pos); this.obj.rotation.y = this.yaw;
    if (this.jack) this.idleAnim(0);
    if (this.body) { this.body.x = this.pos.x; this.body.z = this.pos.z; this.body.y = this.pos.y + this.cfg.h / 2; }
  }
  // ---- attacks (return true when finished)
  suck(dt, a) {
    const L = this.L, P = L.player;
    const mouth = this.mouthLocal.clone().applyAxisAngle(V(0, 1, 0), this.yaw).add(this.pos);
    if (a.t < 0.1) L.sfx('vacuum', { at: this.pos, dur: 4 });
    const d = mouth.clone().sub(P.pos); d.y = 0; const dist = d.length();
    if (dist < 22) { d.normalize(); P.ext.addScaledVector(d, dt * 16 * (1 - dist / 24)); }
    if (dist < 2.2 + P.r) { P.hurt(mouth); }
    if (Math.random() < 0.8) L.fx.dust(mouth.clone().addScaledVector(d, -Math.random() * 6), 1, L.kit.dust, 0.6);
    return a.t > 4.0;
  }
  lob(dt, a) {
    const n = this.L.wi === 6 ? 5 : 3;
    const every = 0.45;
    const k = Math.floor(a.t / every);
    if (k < n && Math.floor((a.t - dt) / every) < k) {
      const P = this.L.player;
      const from = this.pos.clone().add(V(0, this.cfg.h * (this.cfg.kind === 'fly' ? 0 : 0.9), 0));
      const tgt = P.pos.clone().add(V((Math.random() - 0.5) * 3 * k, 0, (Math.random() - 0.5) * 3 * k)).addScaledVector(P.vel, 0.4);
      const T = clamp(from.distanceTo(tgt) / 15, 0.6, 1.5); const vel = tgt.sub(from).multiplyScalar(1 / T); vel.y += 0.5 * 18 * T;
      const col = { 0: 0x8a8070, 2: 0x5a6a2a, 3: 0xd8a060, 6: 0xffffff }[this.L.wi] ?? 0x6a5040;
      const geo = this.L.wi === 3 ? boxGeo(1.2, 0.25, 1.2) : new THREE.SphereGeometry(0.55, 14, 10);
      const m = new THREE.Mesh(geo, plain({ color: col, rough: 0.7 })); m.position.copy(from); m.castShadow = true; this.L.group.add(m);
      this.shots.push({ m, vel, t: 0 }); this.L.sfx('pop', { at: from });
    }
    return a.t > n * every + 0.6;
  }
  slam(dt, a) {
    const L = this.L;
    const up = a.t < 0.7 ? smooth(0, 0.7, a.t) : 1 - smooth(0.7, 0.85, a.t);
    if (this.cfg.kind !== 'fly') this.obj.position.y = this.pos.y + up * 2.5;
    if (a.t >= 0.85 && !a.hit) { a.hit = true; L.sfx('slam', { at: this.pos }); L.shake(0.6, this.pos); this.wave(this.pos, 7); }
    return a.t > 1.6;
  }
  wave(at, speed) {
    const m = new THREE.Mesh(new THREE.TorusGeometry(1, 0.35, 8, 64), plain({ color: 0xffd8a0, emissive: 0xff8020, ei: 1.5, rough: 0.5 }));
    m.rotation.x = Math.PI / 2; m.position.set(at.x, this.C.y + 0.3, at.z); this.L.group.add(m);
    this.waves.push({ m, r: this.cfg.r, speed, at: at.clone() });
  }
  sweep(dt, a) {
    const L = this.L, P = L.player;
    if (!a.arm) { a.arm = new THREE.Mesh(boxGeo(0.8, 0.8, R), L.kit.metal); a.arm.castShadow = true; L.group.add(a.arm); a.ang = this.yaw; L.sfx('whoosh', { at: this.pos }); }
    a.ang += dt * 2.2;
    const c = this.pos.clone().add(V(Math.sin(a.ang) * R / 2, 0.6, Math.cos(a.ang) * R / 2));
    a.arm.position.copy(c); a.arm.rotation.y = a.ang;
    // hit test along the arm
    const rel = P.pos.clone().sub(this.pos); const along = rel.x * Math.sin(a.ang) + rel.z * Math.cos(a.ang), across = rel.x * Math.cos(a.ang) - rel.z * Math.sin(a.ang);
    if (along > 0 && along < R && Math.abs(across) < 0.6 + P.r && P.pos.y < this.C.y + 1.3) P.hurt(c);
    if (a.t > Math.PI * 2 / 2.2) { L.group.remove(a.arm); return true; }
    return false;
  }
  tongue(dt, a) {
    const L = this.L, P = L.player;
    if (!a.dir) { a.dir = P.pos.clone().sub(this.pos).setY(0).normalize(); L.sfx('croak', { at: this.pos }); }
    const len = a.t < 0.5 ? 0 : a.t < 0.8 ? smooth(0.5, 0.8, a.t) * 15 : 15 * (1 - smooth(1.1, 1.5, a.t));
    const from = this.pos.clone().add(V(0, 3.2, 0)).addScaledVector(a.dir, 3.5);
    const to = from.clone().addScaledVector(a.dir, len); to.y = this.C.y + 1;
    const m = this.tongueM; m.visible = len > 0.1;
    if (m.visible) { const d = to.clone().sub(from); m.position.copy(from).addScaledVector(d, 0.5); m.scale.set(1, d.length(), 1); m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize()); }
    if (this.glove) { this.glove.visible = m.visible; this.glove.position.copy(to); }
    const rel = P.pos.clone().sub(from); const along = rel.dot(a.dir); const across = rel.clone().addScaledVector(a.dir, -along).setY(0).length();
    if (len > 1 && along > 0 && along < len && across < 1 + P.r && P.pos.y < this.C.y + 2) P.hurt(from);
    if (a.t > 1.5) { m.visible = false; if (this.glove) this.glove.visible = false; return true; }
    return false;
  }
  punch(dt, a) { a.turn = a.t > 0.6 ? false : true; return this.tongue(dt, a); }
  charge(dt, a) {
    const L = this.L, P = L.player;
    if (!a.dir) { a.dir = P.pos.clone().sub(this.pos).setY(0).normalize(); L.sfx('bossRoar', { at: this.pos }); a.turn = false; }
    if (a.t < 0.8) { this.obj.position.x += Math.sin(a.t * 40) * 0.05; return false; }
    const sp = 17; this.pos.addScaledVector(a.dir, sp * dt);
    if (this.legs) for (const [i, l] of this.legs.entries()) l.rotation.x = Math.sin(this.t * 20 + i) * 0.6;
    // crash into a pillar → dazed. Off the arena edge → turn back.
    const hitPillar = this.pillars.find(p => Math.hypot(p.x - this.pos.x, p.z - this.pos.z) < this.cfg.r + 1.4);
    const out = Math.hypot(this.pos.x - this.C.x, this.pos.z - this.C.z) > R - this.cfg.r - 0.5;
    if (hitPillar || out) {
      if (out) { const back = this.C.clone().sub(this.pos).setY(0).normalize(); this.pos.addScaledVector(back, 1); }
      L.sfx('slam', { at: this.pos }); L.shake(0.5, this.pos);
      if (hitPillar) return true;
      a.dir = this.C.clone().sub(this.pos).setY(0).normalize(); a.t = 0.8; a.bounces = (a.bounces || 0) + 1;
      if (a.bounces > 2) { this.stun = 0.01; return true; }
    }
    return a.t > 4.5;
  }
  dive(dt, a) {
    const L = this.L, P = L.player;
    if (!a.tgt) { a.tgt = P.pos.clone(); a.from = this.pos.clone(); L.sfx('screech', { at: this.pos }); }
    if (a.t < 0.9) { this.pos.y += dt * 3; return false; }
    const slow = this.slow > 0 ? 0.55 : 1;
    const k = clamp((a.t - 0.9) * 1.3 * slow, 0, 1);
    this.pos.lerpVectors(a.from.clone().add(V(0, 2.7, 0)), a.tgt.clone().add(V(0, 0.8, 0)), smooth(0, 1, k));
    if (this.pos.distanceTo(P.pos.clone().add(V(0, 1, 0))) < this.cfg.r * 0.7 + P.r) P.hurt(this.pos);
    if (k >= 1) { L.sfx('slam', { at: this.pos }); L.shake(0.35, this.pos); L.fx.dust(this.pos, 16, L.kit.dust, 2); return true; }
    return false;
  }
  perch(dt, a) {
    const L = this.L;
    if (!a.p) { a.p = this.pillars[Math.floor(Math.random() * this.pillars.length)].clone().add(V(0, this.cfg.h * 0.4, 0)); a.from = this.pos.clone(); }
    const k = clamp(a.t / 1.5, 0, 1); this.pos.lerpVectors(a.from, a.p, smooth(0, 1, k));
    if (k >= 1) { if (!a.landed) { a.landed = true; this.stun = 4.5; L.sfx('squawk', { at: this.pos }); if (!this.tipShown) { this.tipShown = true; L.hint(this.cfg.tip); } } return true; }
    return false;
  }
  summon(dt, a) {
    const L = this.L;
    if (!a.done) {
      a.done = true; L.sfx('summon', { at: this.pos });
      for (let i = 0; i < 2; i++) {
        const ang = Math.random() * 6.28, p = this.C.clone().add(V(Math.cos(ang) * 9, 0, Math.sin(ang) * 9));
        let e;
        if (L.wi === 1 || L.wi === 4) { const m = PR.enemyModel(L.wi === 1 ? 'wasp' : 'moth'); L.group.add(m); e = new E.Flyer(L, p.clone().add(V(0, 4, 0)), m, { kind: 'wasp' }); }
        else { const kind = L.kit.enemies.crawler; const m = PR.enemyModel(kind); L.group.add(m); const q = this.C.clone().add(V(Math.cos(ang + 1) * 9, 0, Math.sin(ang + 1) * 9)); e = new E.Crawler(L, p, q, m, { kind, speed: 3 }); }
        L.add(e); this.minions.push(e);
      }
    }
    return a.t > 1.2;
  }
  updateShots(dt) {
    const L = this.L, P = L.player;
    for (const s of this.shots) {
      s.vel.y -= 18 * dt; s.m.position.addScaledVector(s.vel, dt); s.t += dt; s.m.rotation.x += dt * 4;
      if (s.m.position.distanceTo(P.pos.clone().add(V(0, 0.9 * P.size, 0))) < 0.8 + P.r) { P.hurt(s.m.position); s.dead = true; }
      if (s.m.position.y < this.C.y + 0.3 && Math.hypot(s.m.position.x - this.C.x, s.m.position.z - this.C.z) < R) { s.dead = true; L.fx.dust(s.m.position.clone(), 6, L.kit.dust, 1); L.sfx('thud', { at: s.m.position }); }
      if (s.t > 5) s.dead = true;
      if (s.dead) L.group.remove(s.m);
    }
    this.shots = this.shots.filter(s => !s.dead);
    for (const w of this.waves) {
      w.r += w.speed * dt; w.m.scale.set(w.r, w.r, 1); w.m.material.opacity = 1;
      const d = Math.hypot(P.pos.x - w.at.x, P.pos.z - w.at.z);
      if (Math.abs(d - w.r) < 0.7 && P.pos.y < this.C.y + 0.9) P.hurt(w.at);
      if (w.r > R + 2) { L.group.remove(w.m); w.dead = true; }
    }
    this.waves = this.waves.filter(w => !w.dead);
  }
  reset() {
    // you fell or got beaten: the fight starts over from the door
    for (const s of this.shots) this.L.group.remove(s.m); this.shots = [];
    for (const w of this.waves) this.L.group.remove(w.m); this.waves = [];
    for (const m of this.minions) if (m.alive) m.remove(); this.minions = [];
    if (this.st === 'dead') return;
    this.hp = this.cfg.hp; this.st = 'wait'; this.atk = null; this.stun = 0; this.pos.copy(this.home); this.ai = 0; this.sapped = 0;
    this.backGate.setOpen(true); this.L.game.bossHide();
  }
}
