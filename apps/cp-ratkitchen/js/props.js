// Food, traps and knockables for a night (port of Props.swift).
import * as THREE from '../three/three.module.js';
import { RNG, PI, mixf, boxGeo, cylGeo, torusGeo, sphereGeo, capsuleGeo, tubeGeo, shapeGeo, mesh, node, lookAlongY } from './util.js';
import { Tex, Mat, col, lin } from './textures.js';
import { Solid, Surface } from './world.js';

const K = ['crumb', 'cheerio', 'fry', 'kibble', 'cheese', 'bread', 'grape', 'crust', 'cookie', 'peel', 'bone', 'core', 'popcorn', 'peanut', 'bacon', 'bait', 'chip', 'candy', 'pasta', 'rice'];
const NAMES = ['bread crumb', 'cereal loop', 'french fry', 'cat kibble', 'cheese', 'bread crust', 'grape', 'pizza crust', 'cookie', 'banana peel', 'chicken bone', 'apple core', 'popcorn', 'peanut', 'bacon bit', 'trap bait', 'potato chip', 'chocolate bar', 'dry pasta', 'rice grains'];
const NUTRITION = [0.04, 0.05, 0.12, 0.06, 0.4, 0.35, 0.1, 0.3, 0.25, 0.08, 0.2, 0.15, 0.04, 0.12, 0.1, 0.15, 0.06, 0.3, 0.07, 0.03];
const VALUE = [1, 1, 3, 1, 12, 9, 3, 8, 6, 2, 5, 4, 1, 4, 3, 5, 2, 10, 2, 1];
const REACH = [0.04, 0.04, 0.06, 0.04, 0.08, 0.08, 0.045, 0.08, 0.06, 0.07, 0.07, 0.06, 0.04, 0.045, 0.045, 0.05, 0.05, 0.07, 0.045, 0.04];
export const FoodKind = {};
K.forEach((k, i) => { FoodKind[k] = { id: k, i, name: NAMES[i], nutrition: NUTRITION[i], value: VALUE[i], reach: REACH[i], carriable: !['cheese', 'bread', 'bait'].includes(k) }; });
export const HARD_FOODS = new Set(['crumb', 'cheerio', 'kibble', 'cookie', 'peanut', 'popcorn', 'bone', 'crust', 'chip', 'pasta', 'rice']);

export class Props {
  constructor(kitchen) {
    this.root = new THREE.Group();
    this.kitchen = kitchen;
    this.foods = []; this.traps = []; this.knockables = []; this.shards = [];
    this.trapWood = Mat.pbr(Tex.wood('trap', lin(0.78, 0.64, 0.45), lin(0.6, 0.46, 0.3), 91, 30, 0.7));
    this.wire = Mat.plain(col(0.75, 0.75, 0.72), 0.25, 1);
    this.ceramic = Mat.plain(col(0.93, 0.92, 0.9), 0.12);
    this.glassMat = new THREE.MeshStandardMaterial({ color: col(0.8, 0.85, 0.9), roughness: 0.02, transparent: true, opacity: 0.35, depthWrite: false });
    this.glaze = Mat.plain(col(0.18, 0.32, 0.5), 0.12);
    const L = lin, F = (k, a, b, f, s, r) => Mat.pbr(Tex.food(k, a, b, f, s, r));
    const m = this.mats = {};
    m.crumb = F('crumb', L(0.82, 0.68, 0.45), L(0.55, 0.36, 0.18), 8, 1, 0.8);
    m.cheerio = F('cheerio', L(0.85, 0.62, 0.28), L(0.7, 0.45, 0.18), 16, 2, 0.7);
    m.fry = F('fry', L(0.95, 0.78, 0.35), L(0.8, 0.55, 0.2), 6, 3, 0.35);
    m.kibble = F('kibble', L(0.45, 0.28, 0.14), L(0.3, 0.18, 0.08), 12, 4, 0.6);
    m.cheese = Mat.pbr(Tex.cheese());
    m.bread = F('bread', L(0.62, 0.38, 0.16), L(0.9, 0.8, 0.6), 10, 5, 0.8);
    m.grape = Mat.plain(col(0.35, 0.12, 0.3), 0.18);
    m.crust = F('crust', L(0.78, 0.5, 0.22), L(0.55, 0.3, 0.12), 8, 6, 0.6);
    m.cookie = F('cookie', L(0.78, 0.56, 0.3), L(0.25, 0.14, 0.08), 10, 7, 0.7);
    m.peel = F('peel', L(0.95, 0.82, 0.25), L(0.35, 0.25, 0.1), 12, 8, 0.4);
    m.bone = F('bone', L(0.88, 0.8, 0.66), L(0.6, 0.42, 0.28), 6, 9, 0.5);
    m.core = F('core', L(0.95, 0.9, 0.7), L(0.6, 0.45, 0.2), 6, 10, 0.5);
    m.popcorn = F('popcorn', L(0.97, 0.95, 0.85), L(0.95, 0.8, 0.4), 5, 11, 0.8);
    m.peanut = F('peanut', L(0.75, 0.55, 0.32), L(0.6, 0.4, 0.22), 8, 12, 0.7);
    m.bacon = F('bacon', L(0.55, 0.15, 0.1), L(0.9, 0.7, 0.55), 6, 13, 0.3);
    m.bait = m.cheese;
    m.chip = F('chip', L(0.95, 0.8, 0.38), L(0.8, 0.55, 0.2), 10, 14, 0.35);
    m.candy = Mat.plain(col(0.7, 0.1, 0.12), 0.2, 0.4);
    m.pasta = F('pasta', L(0.95, 0.82, 0.5), L(0.85, 0.7, 0.4), 12, 15, 0.6);
    m.rice = Mat.plain(col(0.95, 0.94, 0.9), 0.5);
    this.breadCrumb = F('breadcrumb', L(0.92, 0.84, 0.66), L(0.82, 0.7, 0.5), 24, 21, 0.9);
    this.choc = Mat.plain(col(0.16, 0.08, 0.04), 0.4);
    this.choc2 = Mat.plain(col(0.25, 0.12, 0.06), 0.4);
    this.appleSkin = Mat.plain(col(0.7, 0.12, 0.1), 0.3);
    this.coffee = Mat.plain(col(0.1, 0.05, 0.02), 0.05);
    this.water = new THREE.MeshStandardMaterial({ color: col(0.7, 0.8, 0.85), roughness: 0.02, transparent: true, opacity: 0.25, depthWrite: false });
    this.band = Mat.plain(col(0.35, 0.2, 0.1), 0.8);
    this.spill = Mat.plain(col(0.08, 0.04, 0.02), 0.02);
    this.buildStatic();
  }

  buildStatic() {
    const pn = mesh(cylGeo(0.12, 0.012, 40), this.ceramic, this.kitchen.root, [0.45, 0.766, 0.42]);
    pn.castShadow = pn.receiveShadow = true;
    this.kitchen.world.add(Solid.c(0.45, 0.42, 0.24, 0.24, 0.76, 0.772, { surface: Surface.stone, name: 'plate', round: true }));
    const nk = mesh(boxGeo(0.16, 0.003, 0.16, 0.3), this.kitchen.mLinen, this.kitchen.root, [0.75, 0.7615, 0.6], [0, 0.3, 0]);
    nk.receiveShadow = true;
  }

  reset(night, extraTraps, seed) {
    for (const f of this.foods) f.node.parent && f.node.parent.remove(f.node);
    for (const t of this.traps) this.root.remove(t.node);
    for (const k of this.knockables) k.node.parent && k.node.parent.remove(k.node);
    this.foods = []; this.traps = []; this.knockables = [];
    for (const s of this.shards) this.root.remove(s);
    this.shards = [];
    this.kitchen.world.removeAll('trap');
    const rng = new RNG(Number(seed));
    const scatter = (kind, c, n, spread, chance = 1) => {
      for (let i = 0; i < n; i++) if (rng.chance(chance)) this.add(kind, [c[0] + rng.range(-spread, spread), c[1], c[2] + rng.range(-spread, spread)], rng.range(0, 6.28), rng);
    };
    scatter('crumb', [0.6, 0, 0.5], 6, 0.45);
    scatter('cheerio', [-0.75, 0, -1.25], 6, 0.18);
    this.add('bone', [-2.33, 0, -0.86], 0.6, rng);
    this.add('peel', [-2.5, 0, -0.68], 1.2, rng);
    this.add('core', [-2.18, 0, -1.02], 0, rng);
    scatter('popcorn', [-2.3, 0, -0.72], 3, 0.12);
    scatter('fry', [1.3, 0, -1.45], 2, 0.12);
    scatter('kibble', [2.72, 0.02, 0.9], 5, 0.04);
    scatter('kibble', [2.55, 0, 0.95], 3, 0.1);
    this.add('peanut', [1.35, 0, 1.75], 0.3, rng);
    this.add('bread', [-2.0, 0.92, -2.08], 0.4, rng);
    this.add('cheese', [-2.16, 0.92, -2.12], -0.3, rng);
    scatter('crumb', [-2.62, 0.9, -2.16], 3, 0.06);
    scatter('grape', [-0.22, 0.9, -2.12], 2, 0.05);
    scatter('bacon', [0.09, 0.936, -2.05], 3, 0.05);
    scatter('cheerio', [-1.3, 0.7, -2.12], 3, 0.06);
    this.add('crust', [0.45, 0.772, 0.42], 0.8, rng);
    this.add('cookie', [1.0, 0.76, 0.7], 0, rng);
    scatter('crumb', [0.7, 0.76, 0.55], 4, 0.18);
    this.add('peanut', [0.95, 0.46, -0.2], 1, rng);
    this.add('crust', [2.45, 0.46, -2.25], 2.2, rng);
    scatter('crumb', [-3.7, 0, 0.0], 2, 0.25);
    this.add('chip', [-3.5, 0, 2.7], 0.4, rng);
    this.add('peanut', [-3.6, 0.6, 3.75], 0.2, rng);
    scatter('popcorn', [-7.7, 0.46, 0.55], 5, 0.04);
    scatter('popcorn', [-7.4, 0.42, 0.7], 2, 0.08);
    scatter('popcorn', [-7.6, 0, 1.1], 3, 0.25);
    scatter('chip', [-7.0, 0, 1.35], 4, 0.25);
    this.add('candy', [-6.55, 0.825, -2.3], 1.5, rng);
    this.add('cookie', [-5.15, 0.44, 1.8], 0, rng);
    scatter('crumb', [-7.5, 0, 1.9], 3, 0.3);
    this.add('grape', [-9.3, 0.5, 0.5], 0, rng);
    scatter('rice', [5.0, 0, -0.55], 7, 0.15);
    scatter('pasta', [5.08, 0.75, -1.2], 4, 0.1);
    scatter('cheerio', [5.08, 1.15, -0.4], 5, 0.1);
    this.add('bread', [5.12, 1.55, -1.8], 1.57, rng);
    scatter('peanut', [4.2, 0, -0.8], 2, 0.2);
    this.add('crust', [4.15, 0.85, -2.1], 0.5, rng);

    const spotsAll = this.kitchen.trapSpots;
    const count = Math.min(spotsAll.length, 2 + night + extraTraps);
    const spots = spotsAll.map((_, i) => i);
    for (let i = spots.length - 1; i > 0; i--) { const j = rng.int(i + 1); [spots[i], spots[j]] = [spots[j], spots[i]]; }
    for (let i = 0; i < count; i++) { const [p, yaw] = spotsAll[spots[i]]; this.addTrap(p, yaw, rng); }
    this.addKnockable('mug', [-0.24, 0.9, -1.93]);
    this.addKnockable('glass', [1.2, 0.76, 0.96]);
    this.addKnockable('spoon', [-0.03, 0.76, 0.62]);
    this.addKnockable('glass', [-7.1, 0.42, 0.82]);
  }

  add(kindId, p, yaw, rng) {
    const n = this.model(kindId, rng);
    n.position.set(p[0], p[1], p[2]);
    n.rotation.y = yaw;
    this.root.add(n);
    const f = { kind: FoodKind[kindId], node: n, pos: new THREE.Vector3(p[0], p[1], p[2]), left: 1, carried: false, gone: false, trap: null };
    this.foods.push(f);
    return f;
  }

  model(kind, rng) {
    const m = this.mats[kind], n = new THREE.Group();
    const part = (g, mat, at, rot, sc) => { const c = mesh(g, mat || m, n, at, rot, sc); c.castShadow = true; c.receiveShadow = true; return c; };
    const sph = (r, s, at, mat) => part(sphereGeo(r, 12), mat, at, null, s);
    switch (kind) {
      case 'crumb': {
        const s = rng.range(0.004, 0.009);
        part(boxGeo(s * rng.range(0.8, 1.5), s * 0.7, s), m, [0, s * 0.35, 0], [rng.range(-0.4, 0.4), 0, rng.range(-0.4, 0.4)]);
        break;
      }
      case 'cheerio': part(torusGeo(0.0055, 0.0027, 16, 8), m, [0, 0.0027, 0], [rng.range(-0.3, 0.3), 0, 0]); break;
      case 'fry': part(boxGeo(0.009, 0.009, 0.075), m, [0, 0.0045, 0]); break;
      case 'kibble': part(cylGeo(0.0055, 0.006, 10), m, [0, 0.003, 0], [rng.range(-0.5, 0.5), 0, 0]); break;
      case 'cheese': case 'bait': {
        const big = kind === 'cheese', Lw = big ? 0.11 : 0.016, W = big ? 0.07 : 0.014;
        const s = new THREE.Shape(); s.moveTo(0, 0); s.lineTo(Lw, -W / 2); s.lineTo(Lw, W / 2); s.closePath();
        part(shapeGeo(s, big ? 0.045 : 0.01), m, [-Lw / 2, big ? 0.0225 : 0.005, 0], [-PI / 2, 0, 0]);
        break;
      }
      case 'bread': part(boxGeo(0.1, 0.075, 0.035), [m, m, m, m, this.breadCrumb, this.breadCrumb], [0, 0.0375, 0]); break;
      case 'grape': sph(0.0105, [1, 1.15, 1], [0, 0.011, 0]); break;
      case 'crust': {
        const s = new THREE.Shape();
        s.absarc(0, 0, 0.06, 200 * PI / 180, 340 * PI / 180, false);
        s.absarc(0, 0, 0.045, 340 * PI / 180, 200 * PI / 180, true);
        s.closePath();
        part(shapeGeo(s, 0.014), m, [0, 0.007, -0.05], [-PI / 2, 0, 0]);
        break;
      }
      case 'cookie':
        part(cylGeo(0.032, 0.009, 20), m, [0, 0.0045, 0]);
        for (let i = 0; i < 6; i++) { const a = rng.range(0, 6.28), r = rng.range(0, 0.024); sph(0.004, [1, 0.6, 1], [Math.cos(a) * r, 0.009, Math.sin(a) * r], this.choc); }
        break;
      case 'peel':
        for (let i = 0; i < 4; i++) { const a = i / 4 * 2 * PI + 0.3; part(boxGeo(0.02, 0.004, 0.07), m, [Math.sin(a) * 0.035, 0.003, Math.cos(a) * 0.035], [0.1, a, 0]); }
        sph(0.012, [1, 1, 1.4], [0, 0.01, 0]);
        break;
      case 'bone':
        part(capsuleGeo(0.006, 0.07, 8), m, [0, 0.008, 0], [PI / 2, 0, 0]);
        sph(0.011, [1, 0.8, 1], [0, 0.009, 0.036]); sph(0.009, [1, 0.8, 1], [0, 0.008, -0.036]);
        break;
      case 'core':
        part(cylGeo(0.012, 0.05, 12), m, [0, 0.014, 0], [0, 0, PI / 2]);
        sph(0.022, [0.5, 1, 1], [0.026, 0.02, 0], this.appleSkin); sph(0.022, [0.5, 1, 1], [-0.026, 0.02, 0], this.appleSkin);
        break;
      case 'popcorn': for (let i = 0; i < 4; i++) sph(0.0055, [1, 1, 1], [rng.range(-0.005, 0.005), rng.range(0.005, 0.01), rng.range(-0.005, 0.005)]); break;
      case 'peanut': sph(0.007, [1, 1, 1], [0, 0.007, 0.006]); sph(0.0065, [1, 1, 1], [0, 0.0065, -0.006]); break;
      case 'chip': part(cylGeo(0.02, 0.0015, 16), m, [0, 0.004, 0], [rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3)], [1, 1, 0.8]); break;
      case 'candy':
        part(boxGeo(0.1, 0.012, 0.04), [m, m, m, this.choc2, m, m], [0, 0.006, 0]);
        part(boxGeo(0.03, 0.011, 0.036), this.choc2, [0.062, 0.006, 0]);
        break;
      case 'pasta': part(tubeGeo(0.0025, 0.004, 0.035, 10), m, [0, 0.004, 0], [PI / 2, 0, 0.3]); break;
      case 'rice': for (let i = 0; i < 7; i++) part(capsuleGeo(0.0012, 0.006, 4), m, [rng.range(-0.008, 0.008), 0.0012, rng.range(-0.008, 0.008)], [PI / 2, rng.range(0, 3), 0]); break;
      case 'bacon': part(boxGeo(0.012, 0.004, 0.02), m, [0, 0.003, 0], [rng.range(-0.3, 0.3), 0, rng.range(-0.3, 0.3)]); break;
    }
    return n;
  }

  addTrap(p, yaw, rng) {
    const t = { node: new THREE.Group(), bail: new THREE.Group(), pos: new THREE.Vector3(p[0], p[1], p[2]), yaw, armed: true, springT: 0, bait: null };
    t.pedal = { x: p[0] + Math.sin(yaw) * 0.022, y: p[1], z: p[2] + Math.cos(yaw) * 0.022 };
    t.node.position.set(p[0], p[1], p[2]);
    t.node.rotation.y = yaw;
    const ex = Math.abs(Math.sin(yaw) * 0.05) + Math.abs(Math.cos(yaw) * 0.023), ez = Math.abs(Math.cos(yaw) * 0.05) + Math.abs(-Math.sin(yaw) * 0.023);
    this.kitchen.world.add(new Solid([p[0] - ex, 0, p[2] - ez], [p[0] + ex, 0.011, p[2] + ez], { surface: Surface.wood, name: 'trap' }));
    const add = (g, m, at, rot, parent = t.node) => { const c = mesh(g, m, parent, at, rot); c.castShadow = true; c.receiveShadow = true; return c; };
    add(boxGeo(0.046, 0.011, 0.1, 0.15), this.trapWood, [0, 0.0055, 0]);
    add(boxGeo(0.03, 0.0005, 0.02), this.band, [0, 0.0112, -0.03]);
    for (const s of [-0.012, 0.012]) add(tubeGeo(0.0035, 0.0048, 0.008, 10), this.wire, [s, 0.015, 0], [0, 0, PI / 2]);
    t.bail.position.set(0, 0.013, 0);
    t.node.add(t.bail);
    const wireSeg = (a, b, parent) => {
      const c = new THREE.Mesh(cylGeo(0.0008, 1, 6), this.wire);
      const len = lookAlongY(c, a, b); c.scale.y = len; c.castShadow = true;
      parent.add(c);
    };
    wireSeg([-0.019, 0, 0], [-0.019, 0, 0.042], t.bail);
    wireSeg([0.019, 0, 0], [0.019, 0, 0.042], t.bail);
    wireSeg([-0.019, 0, 0.042], [0.019, 0, 0.042], t.bail);
    add(boxGeo(0.018, 0.0015, 0.022), this.wire, [0, 0.0118, 0.024]);
    wireSeg([0.004, 0.012, -0.045], [0.004, 0.0135, 0.0], t.node);
    t.bail.rotation.x = -PI + 0.08;
    this.root.add(t.node);
    const bait = this.add('bait', [t.pedal.x, t.pedal.y + 0.012, t.pedal.z], yaw, rng);
    bait.trap = t; t.bait = bait;
    this.traps.push(t);
  }

  addKnockable(kind, p) {
    const n = new THREE.Group();
    let r = 0.04;
    const add = (g, m, at, rot) => { const c = mesh(g, m, n, at, rot); c.castShadow = true; c.receiveShadow = true; return c; };
    if (kind === 'mug') {
      add(tubeGeo(0.037, 0.041, 0.095, 28), this.glaze, [0, 0.0475, 0]);
      add(cylGeo(0.038, 0.006, 28), this.glaze, [0, 0.003, 0]);
      add(cylGeo(0.037, 0.002, 28), this.coffee, [0, 0.035, 0]);
      add(torusGeo(0.022, 0.005, 20, 8), this.glaze, [0.045, 0.05, 0], [PI / 2, 0, 0]);
      r = 0.045;
    } else if (kind === 'glass') {
      add(tubeGeo(0.03, 0.033, 0.12, 28), this.glassMat, [0, 0.06, 0]).castShadow = false;
      add(cylGeo(0.03, 0.05, 24), this.water, [0, 0.028, 0]).castShadow = false;
      r = 0.035;
    } else {
      add(boxGeo(0.008, 0.002, 0.11), this.wire, [0, 0.003, -0.02]);
      const b = add(sphereGeo(0.018, 12), this.wire, [0, 0.004, 0.05]); b.scale.set(0.8, 0.2, 1.2);
      r = 0.03;
    }
    n.position.set(p[0], p[1], p[2]);
    this.root.add(n);
    this.knockables.push({ kind, node: n, pos: new THREE.Vector3(p[0], p[1], p[2]), vel: new THREE.Vector3(), spin: new THREE.Vector3(), r, falling: false, broken: false, resting: true });
  }

  spring(t) { t.armed = false; t.springT = 0; }
  animate(dt) {
    for (const t of this.traps) if (!t.armed && t.springT < 1) {
      t.springT = Math.min(1, t.springT + dt * 18);
      t.bail.rotation.x = mixf(-PI + 0.08, -0.04, t.springT * t.springT);
    }
  }
  shatter(k) {
    k.broken = true;
    const at = k.node.position.clone();
    this.root.remove(k.node);
    const n = new THREE.Group();
    const rng = new RNG(Math.trunc(Math.abs(Math.fround(Math.fround(at.x * 1000) + Math.fround(at.z * 77)))) + 5);
    const mat = k.kind === 'mug' ? this.glaze : this.glassMat;
    for (let i = 0; i < (k.kind === 'mug' ? 9 : 12); i++) {
      const s = rng.range(0.006, 0.02);
      const a = rng.range(0, 6.28), d = rng.range(0, 0.14) * rng.range(0.3, 1);
      mesh(boxGeo(s, 0.003, s * rng.range(0.4, 1)), mat, n, [Math.cos(a) * d, 0.0015, Math.sin(a) * d], [0, rng.range(0, 6.28), 0]);
    }
    if (k.kind === 'mug') mesh(cylGeo(0.08, 0.0008, 24), this.spill, n, [0, 0.0004, 0], null, [1.4, 1, 1]);
    n.position.set(at.x, at.y, at.z);
    this.root.add(n);
    this.shards.push(n);
  }
  remove(f) { f.gone = true; f.node.parent && f.node.parent.remove(f.node); }
}
