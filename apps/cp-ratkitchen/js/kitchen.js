// The kitchen at 1:1 metric scale, plus hallway, living room and pantry (port of Kitchen.swift + Rooms.swift).
import * as THREE from '../three/three.module.js';
import { RNG, Noise, PI, smoothstep, mix3, clampf, boxGeo, cylGeo, coneGeo, torusGeo, sphereGeo, tubeGeo, shapeGeo, mesh, node, lookAlongY } from './util.js';
import { Tex, Mat, lin, col, pixelTexture, canvasTexture } from './textures.js';
import { furMaterial, ellipsoid } from './loft.js';
import { CollisionWorld, Solid, Surface, House, Room } from './world.js';

const S = Surface;

// NSColor(hue:saturation:brightness:) -> sRGB
const hsb = (h, s, v) => { const f = n => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); }; return col(f(5), f(3), f(1)); };

export class Kitchen {
  constructor() {
    this.root = new THREE.Group();
    this.dyn = new THREE.Group();          // moving / animated parts kept out of the static merge
    this.dyn.userData.dynamic = true;
    this.root.add(this.dyn);
    this.moonDir = new THREE.Vector3(0.3, -0.62, 0.72).normalize();
    this.window = { lo: [-1.7, 1.05, -2.5], hi: [-0.7, 2.0, -2.5] };
    this.glowZones = [];
    this.nest = { x: -1.8, y: 0, z: 2.47 };
    this.catBed = { x: 2.42, y: 0.1, z: 1.95 };
    this.fridgeFront = { x: 1.65, y: 0, z: -1.25 };
    this.sinkSpout = { x: -1.2, y: 1.16, z: -2.2 };
    this.wallClock = { x: 0.8, y: 1.9, z: 2.48 };
    this.fridgePos = { x: 1.65, y: 0.4, z: -2.15 };
    this.hideouts = [
      { lo: [-0.1, -2.5], hi: [0.66, -1.9], name: 'under the stove' },
      { lo: [1.2, -2.5], hi: [2.1, -1.8], name: 'under the fridge' },
      { lo: [-1.38, -1.62], hi: [-1.02, -1.44], name: 'under the step stool' },
    ];
    this.trapSpots = [
      [[-2.9, 0, 0.1], PI / 2], [[2.9, 0, -0.2], PI / 2], [[0.3, 0, 2.43], 0],
      [[-0.55, 0, -1.84], 0], [[2.25, 0, -1.72], 0], [[-2.35, 0, 2.43], 0],
      [[1.6, 0, 2.43], 0], [[-2.92, 0, -0.9], PI / 2], [[2.9, 0, 0.35], PI / 2],
    ];
    this.catWaypoints = [
      [2.3, 0, 1.5], [1.8, 0, 0.3], [-0.6, 0, 0.2], [-1.9, 0, 0.8], [-2.2, 0, -1.3],
      [-0.9, 0, -1.2], [0.4, 0, -1.4], [1.65, 0, -1.3], [2.6, 0, -0.6], [-1.0, 0, 1.9],
      [0.6, 0, 2.0], [2.55, 0, 0.8],
    ].map(a => ({ x: a[0], y: a[1], z: a[2] }));

    const L = lin;
    this.mTile = Mat.pbr(Tex.floorTiles());
    this.mCab = Mat.pbr(Tex.paintedWood('cab', L(0.42, 0.5, 0.44)));
    this.mQuartz = Mat.pbr(Tex.quartz());
    this.mWall = Mat.pbr(Tex.plaster('wall', L(0.78, 0.74, 0.66)), 0, 0.2);
    this.mSubway = Mat.pbr(Tex.subway());
    this.mSteel = Mat.pbr(Tex.steel(), 0.85);
    this.mWalnut = Mat.pbr(Tex.wood('walnut', L(0.36, 0.23, 0.14), L(0.18, 0.1, 0.06), 11, 9, 0.38));
    this.mOak = Mat.pbr(Tex.wood('oak', L(0.62, 0.46, 0.3), L(0.42, 0.28, 0.16), 17, 7, 0.5));
    this.mTrim = Mat.pbr(Tex.paintedWood('trim', L(0.88, 0.87, 0.83)));
    this.mCeiling = Mat.pbr(Tex.plaster('ceil', L(0.86, 0.85, 0.82)), 0, 0.2);
    this.mChrome = Mat.plain(col(0.9, 0.9, 0.92), 0.08, 1);
    this.mBlackGlass = Mat.plain(col(0.02, 0.02, 0.025), 0.06, 0);
    this.mCast = Mat.plain(col(0.05, 0.05, 0.05), 0.55, 0.6);
    this.mTowel = Mat.pbr(Tex.towelPlaid());
    this.mLinen = Mat.pbr(Tex.linen());
    this.mRug = Mat.pbr(Tex.runnerRug());
    this.mPlush = Mat.repeat(Mat.pbr(Tex.plush('bed', L(0.55, 0.52, 0.48)), 0, 0.3), 10, 3);
    this.mBag = Mat.pbr(Tex.binBag());
    this.mCard = Mat.pbr(Tex.cardboard());
    this.mWhitePlastic = Mat.plain(col(0.9, 0.9, 0.88), 0.35);
    this.mDark = Mat.plain(col(0.01, 0.01, 0.012), 1);

    this.world = new CollisionWorld((x, z) => House.floor(x, z));
    this.world.bounds = { lo: House.bounds.lo, hi: House.bounds.hi };

    this.buildRoom();
    this.buildCounters();
    this.buildStove();
    this.buildFridge();
    this.buildTable();
    this.buildClutter();
    this.buildLights();
    this.buildRooms();
  }

  // ---- helpers ----
  box(lo, hi, m, span = 1, vertical = false, parent = null) {
    const w = hi[0] - lo[0], h = hi[1] - lo[1], l = hi[2] - lo[2];
    const g = boxGeo(w, h, l, span, vertical);
    const n = mesh(g, m, parent || this.root, [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2]);
    n.castShadow = true; n.receiveShadow = true;
    return n;
  }
  solid(lo, hi, m, o = {}) {
    this.world.add(new Solid(lo, hi, o));
    if (!m) return null;
    return this.box(lo, hi, m, o.span ?? 1, o.vertical ?? false);
  }
  cyl(r, h, m, at, seg = 32, parent = null) {
    const n = mesh(cylGeo(r, h, seg), m, parent || this.root, at);
    n.castShadow = true; n.receiveShadow = true;
    return n;
  }
  add(geo, m, at, rot, scale, parent = null) {
    const n = mesh(geo, m, parent || this.root, at, rot, scale);
    n.castShadow = true; n.receiveShadow = true;
    return n;
  }

  // ---- room shell ----
  buildRoom() {
    const fl = this.box([-3.1, -0.1, -2.6], [3.1, 0, 2.6], this.mTile, 0.6);
    fl.castShadow = false;
    this.box([-3.1, 2.6, -2.6], [3.1, 2.7, 2.6], this.mCeiling, 2);
    const t = 0.12, W = this.window, wall = { span: 1.5, name: 'wall' };
    this.solid([-3.1, 0, -2.5 - t], [W.lo[0], 2.6, -2.5], this.mWall, wall);
    this.solid([W.hi[0], 0, -2.5 - t], [3.1, 2.6, -2.5], this.mWall, wall);
    this.solid([W.lo[0], 0, -2.5 - t], [W.hi[0], W.lo[1], -2.5], this.mWall, wall);
    this.solid([W.lo[0], W.hi[1], -2.5 - t], [W.hi[0], 2.6, -2.5], this.mWall, wall);
    this.solid([-3.1, 0, 2.5], [3.1, 2.6, 2.5 + t], this.mWall, wall);
    const pd = House.pantryDoor;
    this.solid([3.0, 0, -2.6], [3.0 + t, 2.6, pd.lo], this.mWall, wall);
    this.solid([3.0, 0, pd.hi], [3.0 + t, 2.6, 2.6], this.mWall, wall);
    this.box([3.0, 2.1, pd.lo], [3.0 + t, 2.6, pd.hi], this.mWall, 1.5);
    this.box([2.98, 0, pd.lo - 0.08], [3.02, 2.18, pd.lo], this.mTrim);
    this.box([2.98, 0, pd.hi], [3.02, 2.18, pd.hi + 0.08], this.mTrim);
    this.box([2.98, 2.1, pd.lo - 0.08], [3.02, 2.18, pd.hi + 0.08], this.mTrim);
    this.solid([-3.0 - t, 0, -2.6], [-3.0, 2.6, 0.6], this.mWall, wall);
    this.solid([-3.0 - t, 0, 1.5], [-3.0, 2.6, 2.6], this.mWall, wall);
    this.box([-3.0 - t, 2.1, 0.6], [-3.0, 2.6, 1.5], this.mWall, 1.5);
    this.box([-3.02, 0, 0.52], [-2.98, 2.18, 0.6], this.mTrim);
    this.box([-3.02, 0, 1.5], [-2.98, 2.18, 1.58], this.mTrim);
    this.box([-3.02, 2.1, 0.52], [-2.98, 2.18, 1.58], this.mTrim);
    const bh = 0.1, bt = 0.014, nx = this.nest.x;
    this.box([-3, 0, -2.5], [3, bh, -2.5 + bt], this.mTrim);
    this.box([-3, 0, 2.5 - bt], [nx - 0.07, bh, 2.5], this.mTrim);
    this.box([nx + 0.07, 0, 2.5 - bt], [3, bh, 2.5], this.mTrim);
    this.box([3 - bt, 0, -2.5], [3, bh, pd.lo], this.mTrim);
    this.box([3 - bt, 0, pd.hi], [3, bh, 2.5], this.mTrim);
    this.box([-3, 0, -2.5], [-3 + bt, bh, 0.52], this.mTrim);
    this.box([-3, 0, 1.58], [-3 + bt, bh, 2.5], this.mTrim);
    this.buildNestHole();

    // window: frame, sill, mullions, glass, the night outside
    const wf = Mat.pbr(Tex.paintedWood('wf', lin(0.9, 0.9, 0.87)));
    const wl = W.lo, wh = W.hi;
    this.box([wl[0] - 0.06, wl[1] - 0.03, -2.52], [wh[0] + 0.06, wl[1] + 0.03, -2.38], this.mQuartz);
    this.world.add(new Solid([wl[0] - 0.06, wl[1] - 0.03, -2.52], [wh[0] + 0.06, wl[1] + 0.03, -2.38], { surface: S.stone, name: 'sill' }));
    this.box([wl[0] - 0.06, wh[1], -2.54], [wh[0] + 0.06, wh[1] + 0.06, -2.46], wf);
    this.box([wl[0] - 0.06, wl[1], -2.54], [wl[0], wh[1], -2.46], wf);
    this.box([wh[0], wl[1], -2.54], [wh[0] + 0.06, wh[1], -2.46], wf);
    this.box([wl[0], wl[1], -2.56], [wh[0], wl[1] + 0.04, -2.53], wf);
    this.box([(wl[0] + wh[0]) / 2 - 0.02, wl[1], -2.56], [(wl[0] + wh[0]) / 2 + 0.02, wh[1], -2.53], wf);
    this.box([wl[0], (wl[1] + wh[1]) / 2 - 0.02, -2.56], [wh[0], (wl[1] + wh[1]) / 2 + 0.02, -2.53], wf);
    this.glassMat = new THREE.MeshStandardMaterial({ color: col(0.02, 0.02, 0.02), roughness: 0.03, metalness: 0, transparent: true, opacity: 0.12, depthWrite: false });
    const gn = mesh(new THREE.PlaneGeometry(wh[0] - wl[0], wh[1] - wl[1]), this.glassMat, this.root, [(wl[0] + wh[0]) / 2, (wl[1] + wh[1]) / 2, -2.545]);
    gn.userData.dynamic = true;
    for (const side of [-1, 1]) {
      const cx = side < 0 ? wl[0] - 0.14 : wh[0] + 0.14;
      this.add(boxGeo(0.18, 1.2, 0.05, 0.5, true), this.mLinen, [cx, 1.5, -2.42]);
    }
    this.cyl(0.012, 1.5, this.mChrome, [(wl[0] + wh[0]) / 2, 2.12, -2.42]).rotation.z = PI / 2;
    this.buildOutside();

    // light switch, wall clock, framed print
    this.box([-2.995, 1.15, 0.36], [-2.985, 1.27, 0.44], this.mWhitePlastic);
    this.buildWallClock();
    const pm = new THREE.MeshStandardMaterial({ map: this.printTexture(), roughness: 0.85 });
    const pp = mesh(new THREE.PlaneGeometry(0.5, 0.65), pm, this.root, [2.965, 1.55, 0.4], [0, -PI / 2, 0]); pp.receiveShadow = true; flipV(pp.geometry);
    this.box([2.97, 1.2, 0.12], [2.995, 1.9, 0.68], Mat.plain(col(0.08, 0.06, 0.05), 0.5));

    // ceiling fixture
    this.ceilingBulb = Mat.glow(col(1, 0.97, 0.9), 0);
    const dome = mesh(sphereGeo(0.2, 24), this.ceilingBulb, this.dyn, [0.3, 2.6, 0], null, [1, 0.3, 1]);
    dome.castShadow = false;
  }

  buildNestHole() {
    const w = 0.1, h = 0.06;
    const arch = (r) => {
      const s = new THREE.Shape();
      s.moveTo(-r, 0); s.lineTo(-r, h); s.absarc(0, h, r, PI, 0, true); s.lineTo(r, 0); s.closePath();
      return s;
    };
    const hole = mesh(shapeGeo(arch(w / 2), 0.004), new THREE.MeshBasicMaterial({ color: 0x000000 }), this.root, [this.nest.x, 0, 2.497], [0, PI, 0]);
    hole.receiveShadow = false;
    this.add(shapeGeo(arch(w / 2 + 0.012), 0.003), Mat.plain(col(0.28, 0.2, 0.13), 0.9), [this.nest.x, 0, 2.4985], [0, PI, 0]);
    const rng = new RNG(404);
    for (let i = 0; i < 14; i++) {
      const b = boxGeo(rng.range(0.01, 0.03), 0.002, rng.range(0.004, 0.01));
      const paper = Mat.plain(col(rng.range(0.7, 0.9), rng.range(0.65, 0.85), rng.range(0.55, 0.75)), 0.9);
      this.add(b, paper, [this.nest.x + rng.range(-0.05, 0.05), 0.002, 2.49 - rng.range(0, 0.03)], [0, rng.range(0, 3), 0]);
    }
  }

  buildOutside() {
    const tex = pixelTexture(1024, 640, (x, y) => {
      const u = x / 1024, v = y / 640;
      let c = mix3([0.004, 0.007, 0.02], [0.03, 0.04, 0.08], v);
      if (Noise.cell(x, y, 3) > 0.9985 && v < 0.6) { const k = Noise.cell(x, y, 4); c = [c[0] + 0.5 * k, c[1] + 0.5 * k, c[2] + 0.55 * k]; }
      const md = Math.sqrt((u - 0.22) * (u - 0.22) * 2.56 + (v - 0.2) * (v - 0.2));
      const halo = Math.max(0, 1 - md * 4) * 0.25;
      c = [c[0] + 0.35 * halo, c[1] + 0.38 * halo, c[2] + 0.45 * halo];
      if (md < 0.045) { const m = Noise.fbm(u * 60, v * 60, 3, 5); c = [0.95, 0.95, 0.88].map(k => k * (0.85 + m * 0.2)); }
      const roof = 0.62 + Noise.fbm(u * 6, 0.5, 2, 9) * 0.05 + ((u * 7) % 1 < 0.5 ? 0.02 : -0.03);
      if (v > roof) {
        c = [0.006, 0.006, 0.01];
        const wx = Math.floor(u * 90), wy = Math.floor(v * 60);
        if (Noise.cell(wx, wy, 13) > 0.93 && (u * 90) % 1 < 0.6 && (v * 60) % 1 < 0.55 && v > roof + 0.03) c = [0.6, 0.42, 0.18].map(k => k * (0.5 + Noise.cell(wx, wy, 14)));
      }
      const tx = u - 0.8, ty = v - 0.35;
      const canopy = Math.sqrt(tx * tx * 3 + ty * ty) < 0.22 + Noise.fbm(u * 30, v * 30, 3, 17) * 0.06;
      const trunk = Math.abs(tx + (v - 0.6) * 0.1) < 0.012 && v > 0.45;
      if (canopy || trunk) c = [0.002, 0.003, 0.004];
      return [c[0], c[1], c[2], 1];
    });
    tex.flipY = false;
    this.skyMat = new THREE.MeshBasicMaterial({ map: tex });
    this.skyMat.color.setScalar(1.2);
    const n = mesh(new THREE.PlaneGeometry(6, 3.75), this.skyMat, this.root, [-1.2, 1.6, -4.4]);
    n.userData.dynamic = true;
    // the image rows run top-down: flip the plane's v
    flipV(n.geometry);
  }

  buildWallClock() {
    const face = canvasTexture(256, 256, ctx => {
      ctx.fillStyle = 'rgb(242,237,224)'; ctx.beginPath(); ctx.arc(128, 128, 128, 0, 2 * PI); ctx.fill();
      ctx.fillStyle = 'rgb(25,25,25)';
      for (let i = 0; i < 12; i++) {
        const r1 = i % 3 === 0 ? 96 : 104;
        ctx.save(); ctx.translate(128, 128); ctx.rotate(i / 12 * 2 * PI); ctx.fillRect(-3, r1, 6, 116 - r1); ctx.restore();
      }
    });
    const faceMat = new THREE.MeshStandardMaterial({ map: face, roughness: 0.3 });
    const rim = Mat.plain(col(0.1, 0.1, 0.1), 0.3);
    const c = this.add(new THREE.CylinderGeometry(0.15, 0.15, 0.03, 40), [rim, faceMat, faceMat], [this.wallClock.x, this.wallClock.y, this.wallClock.z], [PI / 2, 0, 0]);
    c.userData.dynamic = true;
    this.clockHands = [];
    const handMat = Mat.plain(col(0.05, 0.05, 0.05), 0.4);
    [[0, 0.08], [1, 0.12]].forEach(([i, len]) => {
      const g = boxGeo(0.008, len, 0.003); g.translate(0, len / 2, 0);
      const hn = mesh(g, handMat, this.dyn, [this.wallClock.x, this.wallClock.y, this.wallClock.z - 0.02 - i * 0.003]);
      this.clockHands.push(hn);
    });
  }

  printTexture() {
    return pixelTexture(256, 332, (x, y) => {
      const u = x / 256, v = y / 332;
      if (u < 0.08 || u > 0.92 || v < 0.06 || v > 0.94) return [0.92, 0.9, 0.85, 1];
      let c = [0.86, 0.83, 0.74];
      if (Noise.fbm(u * 5, v * 5, 4, 51) > 0.12) c = mix3(c, [0.35, 0.48, 0.3], 0.7);
      for (const [cx, cy] of [[0.4, 0.45], [0.62, 0.58], [0.45, 0.7]]) {
        const d = Math.sqrt((u - cx) * (u - cx) * 1.6 + (v - cy) * (v - cy));
        if (d < 0.09) c = [0.92, 0.78, 0.25].map(k => k * (0.9 + (0.09 - d) * 1.5));
      }
      return [c[0], c[1], c[2], 1];
    });
  }

  // ---- counter run ----
  buildCounters() {
    const front = -1.92, top = 0.86, slab = 0.9, over = -1.88;
    this.solid([-3, 0, -2.5], [-1.55, top, front], null, { name: 'cabinet' });
    this.solid([-1.55, 0, -2.5], [-0.85, 0.7, front], null, { surface: S.metal, name: 'sink' });
    this.solid([-0.85, 0, -2.5], [-0.1, top, front], null, { name: 'cabinet' });
    this.solid([0.66, 0, -2.5], [1.1, top, front], null, { name: 'cabinet' });
    const kick = Mat.plain(col(0.06, 0.06, 0.06), 0.8);
    for (const [x0, x1] of [[-3, -0.1], [0.66, 1.1]]) {
      this.box([x0, 0, -2.5], [x1, 0.1, front - 0.03], kick);
      this.box([x0, 0.1, -2.5], [x1, top, front - 0.02], this.mCab);
      let x = x0 + 0.003;
      const width = x1 - x0, n = Math.max(1, Math.round(width / 0.5)), dw = width / n;
      for (let i = 0; i < n; i++) {
        this.box([x, 0.11, front - 0.02], [x + dw - 0.006, top - 0.17, front], this.mCab, 1, true);
        this.box([x, top - 0.165, front - 0.02], [x + dw - 0.006, top - 0.005, front], this.mCab);
        this.cyl(0.006, 0.14, this.mSteel, [x + dw / 2, top - 0.085, front + 0.022], 8).rotation.z = PI / 2;
        this.cyl(0.006, 0.14, this.mSteel, [x + dw / 2, top - 0.23, front + 0.022], 8).rotation.z = PI / 2;
        x += dw;
      }
    }
    for (const [x0, x1, z0, z1] of [[-3, -1.55, -2.5, over], [-0.85, -0.1, -2.5, over], [-1.55, -0.85, -2.5, -2.38], [-1.55, -0.85, -1.98, over], [0.66, 1.14, -2.5, over]]) {
      this.solid([x0, top, z0], [x1, slab, z1], this.mQuartz, { span: 1.2, surface: S.stone, name: 'counter' });
    }
    // sink basin, faucet
    const bl = [-1.55, 0.7, -2.38], bhh = [-0.85, slab, -1.98];
    this.box([bl[0], bl[1] - 0.01, bl[2]], [bhh[0], bl[1], bhh[2]], this.mSteel, 0.5);
    this.box([bl[0], bl[1], bl[2]], [bl[0] + 0.01, slab - 0.005, bhh[2]], this.mSteel, 0.5);
    this.box([bhh[0] - 0.01, bl[1], bl[2]], [bhh[0], slab - 0.005, bhh[2]], this.mSteel, 0.5);
    this.box([bl[0], bl[1], bl[2]], [bhh[0], slab - 0.005, bl[2] + 0.01], this.mSteel, 0.5);
    this.box([bl[0], bl[1], bhh[2] - 0.01], [bhh[0], slab - 0.005, bhh[2]], this.mSteel, 0.5);
    this.cyl(0.03, 0.002, this.mCast, [-1.2, 0.701, -2.18], 20);
    this.cyl(0.025, 0.04, this.mChrome, [-1.2, 0.92, -2.44], 16);
    this.cyl(0.013, 0.3, this.mChrome, [-1.2, 1.07, -2.44], 12);
    this.cyl(0.012, 0.25, this.mChrome, [-1.2, 1.21, -2.315], 12).rotation.x = PI / 2;
    this.cyl(0.014, 0.06, this.mChrome, [-1.2, 1.19, -2.2], 12);
    for (const s of [-1, 1]) this.cyl(0.006, 0.07, this.mChrome, [-1.2 + s * 0.07, 0.95, -2.44], 8).rotation.z = s * 1.2;
    this.dripNode = mesh(sphereGeo(0.0035, 10), Mat.plain(col(0.8, 0.85, 0.9), 0.02, 0), this.dyn, [this.sinkSpout.x, this.sinkSpout.y, this.sinkSpout.z]);

    // backsplash and upper cabinets
    const W = this.window;
    this.box([-3, slab, -2.5], [W.lo[0] - 0.06, 1.45, -2.49], this.mSubway, 0.6);
    this.box([W.hi[0] + 0.06, slab, -2.5], [1.14, 1.45, -2.49], this.mSubway, 0.6);
    this.box([W.lo[0] - 0.06, slab, -2.5], [W.hi[0] + 0.06, W.lo[1] - 0.03, -2.49], this.mSubway, 0.6);
    for (const [x0, x1] of [[-3, -1.84], [-0.56, -0.14], [0.7, 1.14]]) {
      this.solid([x0, 1.45, -2.5], [x1, 2.2, -2.16], this.mCab, { name: 'upper' });
      const n = Math.max(1, Math.round((x1 - x0) / 0.45)), dw = (x1 - x0) / n;
      for (let i = 0; i < n; i++) {
        const dx = x0 + i * dw;
        this.box([dx + 0.003, 1.455, -2.16], [dx + dw - 0.003, 2.195, -2.145], this.mCab, 1, true);
        this.cyl(0.005, 0.12, this.mSteel, [dx + (i % 2 === 0 ? dw - 0.04 : 0.04), 1.52, -2.125], 8);
      }
    }
    // range hood + its night light
    this.solid([-0.14, 1.55, -2.5], [0.7, 1.72, -1.98], this.mSteel, { span: 0.6, surface: S.metal, name: 'hood' });
    this.box([0.06, 1.72, -2.5], [0.5, 2.6, -2.2], this.mSteel, 0.6);
    mesh(boxGeo(0.08, 0.004, 0.05), Mat.glow(col(1, 0.8, 0.55), 2.5), this.root, [0.28, 1.548, -2.1]);
  }

  buildStove() {
    const x0 = -0.1, x1 = 0.66, z0 = -2.5, z1 = -1.9;
    this.solid([x0, 0.075, z0], [x1, 0.92, z1], null, { surface: S.metal, name: 'stove' });
    this.box([x0 + 0.005, 0.075, z0], [x1 - 0.005, 0.9, z1], this.mSteel, 0.8);
    for (const fx of [x0 + 0.04, x1 - 0.04]) for (const fz of [z0 + 0.05, z1 - 0.05]) this.cyl(0.012, 0.075, this.mCast, [fx, 0.0375, fz], 10);
    this.box([x0 + 0.01, 0.1, z1], [x1 - 0.01, 0.74, z1 + 0.025], this.mSteel, 0.8);
    this.world.add(new Solid([x0 + 0.01, 0.1, z1], [x1 - 0.01, 0.9, z1 + 0.026], { surface: S.metal, perch: false, name: 'oven door' }));
    this.world.add(new Solid([x0 + 0.02, 0.785, z1 + 0.03], [x1 - 0.02, 0.815, z1 + 0.075], { surface: S.metal, name: 'oven handle' }));
    this.box([x0 + 0.08, 0.3, z1 + 0.025], [x1 - 0.08, 0.62, z1 + 0.027], this.mBlackGlass);
    this.cyl(0.012, 0.64, this.mSteel, [(x0 + x1) / 2, 0.8, z1 + 0.06], 16).rotation.z = PI / 2;
    for (const s of [-0.29, 0.29]) this.cyl(0.007, 0.06, this.mSteel, [(x0 + x1) / 2 + s, 0.8, z1 + 0.03], 8).rotation.x = PI / 2;
    this.box([x0 + 0.005, 0.76, z1], [x1 - 0.005, 0.9, z1 + 0.012], this.mCast);
    for (let i = 0; i < 4; i++) this.cyl(0.018, 0.022, this.mCast, [x0 + 0.12 + i * 0.14 + (i >= 2 ? 0.08 : 0), 0.83, z1 + 0.022], 20).rotation.x = PI / 2;
    // oven clock (redrawn by the game)
    this.ovenClockMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    mesh(new THREE.PlaneGeometry(0.07, 0.028), this.ovenClockMat, this.dyn, [(x0 + x1) / 2 + 0.04, 0.83, z1 + 0.0135]);
    // cooktop + grates
    this.box([x0, 0.9, z0], [x1, 0.915, z1], this.mCast);
    for (const gx of [x0 + 0.19, x1 - 0.19]) for (const gz of [z0 + 0.16, z1 - 0.15]) {
      const r = gz > -2.2 ? 0.08 : 0.065;
      this.add(torusGeo(r, 0.005, 24, 6), this.mCast, [gx, 0.925, gz]);
      for (let a = 0; a < 4; a++) this.add(boxGeo(r * 2.3, 0.008, 0.008), this.mCast, [gx, 0.925, gz], [0, a * PI / 4, 0]);
      this.cyl(0.03, 0.012, this.mCast, [gx, 0.92, gz], 20);
    }
    this.solid([x0, 0.915, z0], [x1, 1.06, z0 + 0.06], this.mSteel, { span: 0.6, surface: S.metal, name: 'stove back' });
    // dish towel over the oven handle: climbable
    const tx0 = 0.1, tx1 = 0.36;
    this.solid([tx0, 0.42, z1 + 0.066], [tx1, 0.815, z1 + 0.084], this.mTowel, { span: 0.3, climb: true, surface: S.fabric, perch: false, name: 'dish towel', vertical: true });
    this.box([tx0, 0.52, z1 + 0.038], [tx1, 0.815, z1 + 0.05], this.mTowel, 0.3, true);
    this.cyl(0.022, tx1 - tx0, this.mTowel, [(tx0 + tx1) / 2, 0.81, z1 + 0.06], 16).rotation.z = PI / 2;
  }

  buildFridge() {
    const x0 = 1.2, x1 = 2.1, z0 = -2.5, z1 = -1.8;
    this.solid([x0, 0.08, z0], [x1, 1.85, z1], null, { surface: S.metal, name: 'fridge' });
    this.box([x0, 0.08, z0], [x0 + 0.03, 1.85, z1 - 0.02], this.mSteel);
    this.box([x1 - 0.03, 0.08, z0], [x1, 1.85, z1 - 0.02], this.mSteel);
    this.box([x0, 1.82, z0], [x1, 1.85, z1 - 0.02], this.mSteel);
    this.box([x0, 0.08, z0], [x1, 0.14, z1 - 0.02], this.mSteel);
    this.box([x0, 1.28, z0], [x1, 1.32, z1 - 0.02], this.mSteel);
    const inner = Mat.plain(col(0.92, 0.93, 0.95), 0.3);
    this.box([x0 + 0.03, 0.14, z0], [x1 - 0.03, 1.28, z0 + 0.03], inner);
    const shelf = new THREE.MeshStandardMaterial({ color: col(0.85, 0.9, 0.92), roughness: 0.05, transparent: true, opacity: 0.4, depthWrite: false });
    for (const sy of [0.45, 0.75, 1.02]) { const s = this.box([x0 + 0.03, sy, z0 + 0.03], [x1 - 0.03, sy + 0.006, z1 - 0.06], shelf); s.userData.dynamic = true; s.castShadow = false; }
    this.add(boxGeo(0.09, 0.24, 0.09), Mat.plain(col(0.95, 0.95, 0.97), 0.5), [1.35, 0.57, -2.2]);
    this.add(boxGeo(0.09, 0.22, 0.09), Mat.plain(col(0.95, 0.62, 0.15), 0.5), [1.5, 0.56, -2.25]);
    for (let i = 0; i < 3; i++) this.cyl(0.035, 0.1, Mat.plain(col(0.6, 0.15 + i * 0.15, 0.1), 0.1), [1.7 + i * 0.1, 0.81, -2.25], 16);
    this.cyl(0.07, 0.07, Mat.plain(col(0.92, 0.9, 0.8), 0.4), [1.8, 1.06, -2.2], 20);
    this.fridgeLight = new THREE.PointLight(col(1, 0.97, 0.9), 0, 2.4, 2);
    this.fridgeLight.position.set(1.65, 1.2, -2.1);
    this.root.add(this.fridgeLight);

    const doorW = x1 - x0;
    this.add(boxGeo(doorW, 0.52, 0.06), this.mSteel, [(x0 + x1) / 2, 1.585, z1 + 0.01]);
    this.fridgeDoor = node(this.dyn, [x1, 0, z1 - 0.02]);
    const md = mesh(boxGeo(doorW, 1.16, 0.06), this.mSteel, this.fridgeDoor, [-doorW / 2, 0.72, 0.03]); md.castShadow = md.receiveShadow = true;
    for (const by of [0.4, 0.8]) mesh(boxGeo(doorW - 0.1, 0.08, 0.06), Mat.plain(col(0.9, 0.92, 0.95), 0.1), this.fridgeDoor, [-doorW / 2, by, -0.03]);
    mesh(cylGeo(0.012, 0.5, 14), this.mSteel, this.fridgeDoor, [-doorW + 0.07, 0.95, 0.1]);
    this.cyl(0.012, 0.25, this.mSteel, [x0 + 0.07, 1.5, z1 + 0.08], 14);
    const drawing = pixelTexture(128, 160, (x, y) => {
      const u = x / 128, v = y / 160;
      let c = [0.97, 0.96, 0.92];
      if (Math.abs(v - 0.75 - Math.sin(u * 9) * 0.02) < 0.012) c = [0.2, 0.6, 0.2];
      if (Math.hypot(u - 0.75, v - 0.2) < 0.1) c = [1, 0.8, 0.1];
      if (Math.abs(u - 0.35) < 0.1 && v > 0.45 && v < 0.72) c = [0.8, 0.2, 0.15];
      if (Math.abs(v - 0.45 + Math.abs(u - 0.35) * 0.9) < 0.015 && Math.abs(u - 0.35) < 0.14) c = [0.3, 0.2, 0.6];
      return [c[0], c[1], c[2], 1];
    });
    const dp = mesh(new THREE.PlaneGeometry(0.21, 0.27), new THREE.MeshStandardMaterial({ map: drawing, roughness: 0.9 }), this.fridgeDoor, [-doorW / 2 + 0.05, 0.95, 0.062], [0, 0, 0.05]);
    flipV(dp.geometry);
    const rng = new RNG(77);
    for (let i = 0; i < 6; i++) {
      const c = hsb(rng.float(), 0.7, 0.8);
      mesh(cylGeo(0.012, 0.008, 12), Mat.plain(c, 0.3), this.fridgeDoor, [-doorW / 2 + rng.range(-0.3, 0.3), rng.range(0.6, 1.2), 0.064], [PI / 2, 0, 0]);
    }
    [col(0.85, 0.2, 0.15), col(0.95, 0.75, 0.2)].forEach((c, i) => this.add(boxGeo(0.2, 0.3, 0.07), Mat.plain(c, 0.6), [1.4 + i * 0.25, 2.0, -2.3]));
    this.box([x0 + 0.25, 0.02, z1 - 0.03], [x1 - 0.25, 0.075, z1 - 0.02], Mat.plain(col(0.03, 0.03, 0.03), 0.7));
  }

  // ---- table and chairs ----
  buildTable() {
    const tl = [-0.1, 0.72, 0.05], th = [1.3, 0.76, 1.05];
    this.solid(tl, th, this.mWalnut, { span: 1.4, surface: S.wood, name: 'table' });
    const aprons = [
      [[tl[0] + 0.06, 0.64, tl[2] + 0.06], [th[0] - 0.06, 0.72, tl[2] + 0.08]],
      [[tl[0] + 0.06, 0.64, th[2] - 0.08], [th[0] - 0.06, 0.72, th[2] - 0.06]],
      [[tl[0] + 0.06, 0.64, tl[2] + 0.06], [tl[0] + 0.08, 0.72, th[2] - 0.06]],
      [[th[0] - 0.08, 0.64, tl[2] + 0.06], [th[0] - 0.06, 0.72, th[2] - 0.06]],
    ];
    for (const [lo, hi] of aprons) { this.world.add(new Solid(lo, hi, { perch: false, name: 'apron' })); this.box(lo, hi, this.mWalnut, 1.4); }
    for (const lx of [tl[0] + 0.06, th[0] - 0.11]) for (const lz of [tl[2] + 0.06, th[2] - 0.11]) {
      this.solid([lx, 0, lz], [lx + 0.05, 0.72, lz + 0.05], this.mWalnut, { span: 0.8, climb: true, perch: false, name: 'table leg', vertical: true });
    }
    this.chair(0.25, -0.22, true);
    this.chair(0.95, -0.2, true);
    this.chair(0.25, 1.32, false);
    this.chair(1.02, 1.36, false);
  }
  chair(x, z, backNorth) {
    const s = 0.42, seatY = 0.46, oak = this.mOak;
    this.solid([x - s / 2, seatY - 0.03, z - s / 2], [x + s / 2, seatY, z + s / 2], oak, { span: 0.8, name: 'chair seat' });
    for (const lx of [x - s / 2 + 0.01, x + s / 2 - 0.045]) for (const lz of [z - s / 2 + 0.01, z + s / 2 - 0.045]) {
      this.solid([lx, 0, lz], [lx + 0.035, seatY - 0.03, lz + 0.035], oak, { span: 0.8, climb: true, perch: false, name: 'chair leg', vertical: true });
    }
    this.box([x - s / 2 + 0.02, 0.15, z - 0.01], [x + s / 2 - 0.02, 0.17, z + 0.01], oak, 0.8);
    const bz = backNorth ? z - s / 2 + 0.01 : z + s / 2 - 0.04;
    for (const px of [x - s / 2 + 0.01, x + s / 2 - 0.045]) this.solid([px, seatY, bz], [px + 0.035, 0.95, bz + 0.03], oak, { span: 0.8, climb: true, perch: false, name: 'chair back', vertical: true });
    for (const sy of [0.62, 0.74, 0.88]) this.solid([x - s / 2 + 0.04, sy, bz + 0.005], [x + s / 2 - 0.04, sy + 0.05, bz + 0.025], oak, { span: 0.8, climb: true, name: 'chair slat' });
  }

  // ---- floor and counter clutter ----
  buildClutter() {
    this.add(boxGeo(1.9, 0.008, 0.7, 0), this.mRug, [-1.25, 0.004, -1.5]).castShadow = false;
    // two-step stool (the easy way up)
    const stoolM = Mat.plain(col(0.93, 0.93, 0.9), 0.4);
    this.solid([-1.4, 0.22, -1.62], [-1.0, 0.25, -1.42], null, { surface: S.plastic, name: 'stool step' });
    this.solid([-1.4, 0.47, -1.88], [-1.0, 0.5, -1.62], null, { surface: S.plastic, name: 'stool top' });
    this.solid([-1.4, 0.0, -1.645], [-1.0, 0.47, -1.62], stoolM, { surface: S.plastic, perch: false, name: 'stool riser' });
    for (const sx of [-1.4, -1.02]) {
      this.solid([sx, 0, -1.62], [sx + 0.02, 0.22, -1.44], null, { surface: S.plastic, perch: false, name: 'stool side' });
      this.solid([sx, 0, -1.87], [sx + 0.02, 0.47, -1.63], null, { surface: S.plastic, perch: false, name: 'stool side' });
    }
    this.box([-1.4, 0.22, -1.62], [-1.0, 0.25, -1.42], stoolM);
    this.box([-1.4, 0.47, -1.88], [-1.0, 0.5, -1.62], stoolM);
    const grip = Mat.plain(col(0.3, 0.3, 0.32), 0.9);
    for (const gz of [-1.58, -1.5]) this.box([-1.36, 0.25, gz], [-1.04, 0.252, gz + 0.03], grip);
    for (const sx of [-1.39, -1.03]) { this.box([sx, 0, -1.62], [sx + 0.02, 0.22, -1.44], stoolM); this.box([sx, 0, -1.87], [sx + 0.02, 0.47, -1.63], stoolM); }

    // pedal bin and split bin bag
    this.cyl(0.16, 0.55, this.mSteel, [-2.72, 0.275, -1.62], 32);
    this.world.add(Solid.c(-2.72, -1.62, 0.33, 0.33, 0, 0.57, { surface: S.metal, name: 'bin', round: true }));
    this.cyl(0.162, 0.02, this.mSteel, [-2.72, 0.56, -1.62], 32);
    this.add(sphereGeo(0.2, 24), this.mBag, [-2.62, 0.1, -1.1], [0, 0.4, 0.1], [1.1, 0.55, 0.85]);
    this.world.add(Solid.c(-2.62, -1.1, 0.4, 0.3, 0, 0.2, { climb: true, surface: S.plastic, name: 'bin bag' }));
    this.add(coneGeo(0, 0.05, 0.1, 12), this.mBag, [-2.84, 0.14, -1.2], [0, 0, 1.2]);

    // recycling crate, pizza box, broom
    this.solid([2.25, 0, -2.45], [2.7, 0.42, -2.05], Mat.plain(col(0.1, 0.3, 0.62), 0.5), { surface: S.plastic, name: 'recycling' });
    this.solid([2.22, 0.42, -2.47], [2.74, 0.46, -2.0], this.mCard, { span: 0.6, surface: S.cardboard, name: 'pizza box' });
    this.cyl(0.012, 1.3, this.mOak, [2.88, 0.72, -2.38], 10).rotation.set(0.12, 0, -0.08);
    this.add(boxGeo(0.28, 0.14, 0.06), Mat.plain(col(0.7, 0.55, 0.3), 0.95), [2.83, 0.07, -2.43]);
    this.world.add(Solid.c(2.83, -2.43, 0.28, 0.06, 0, 0.14, { surface: S.wood, name: 'broom' }));

    // cat corner: bed, bowls on a mat
    const cb = this.catBed;
    this.add(torusGeo(0.24, 0.07, 36, 12), this.mPlush, [cb.x, 0.07, cb.z], null, [1, 0.9, 1]);
    this.cyl(0.25, 0.05, this.mPlush, [cb.x, 0.025, cb.z], 36);
    this.world.add(Solid.c(cb.x, cb.z, 0.62, 0.62, 0, 0.07, { surface: S.fabric, name: 'cat bed', round: true }));
    this.add(boxGeo(0.34, 0.004, 0.52), Mat.plain(col(0.2, 0.22, 0.25), 0.9), [2.72, 0.002, 0.78]);
    for (const [bz, water] of [[0.9, false], [0.64, true]]) {
      this.add(tubeGeo(0.075, 0.085, 0.05, 32), this.mSteel, [2.72, 0.025, bz]);
      this.cyl(0.077, 0.004, this.mSteel, [2.72, 0.004, bz], 32);
      if (water) { const w = this.cyl(0.075, 0.002, new THREE.MeshStandardMaterial({ color: col(0.1, 0.12, 0.13), roughness: 0.02, transparent: true, opacity: 0.7 }), [2.72, 0.035, bz], 32); w.userData.dynamic = true; }
      this.world.add(Solid.c(2.72, bz, 0.17, 0.17, 0, water ? 0.05 : 0.02, { surface: S.metal, name: water ? 'water bowl' : 'food bowl', round: true }));
    }

    // counter clutter
    const red = Mat.plain(col(0.6, 0.08, 0.06), 0.25, 0.3);
    this.solid([-2.85, 0.9, -2.42], [-2.55, 1.08, -2.26], red, { surface: S.metal, name: 'toaster' });
    this.box([-2.8, 1.075, -2.37], [-2.6, 1.082, -2.35], this.mCast);
    this.box([-2.8, 1.075, -2.33], [-2.6, 1.082, -2.31], this.mCast);
    this.cyl(0.08, 0.2, this.mChrome, [-2.3, 1.0, -2.36], 24);
    this.world.add(Solid.c(-2.3, -2.36, 0.16, 0.16, 0.9, 1.1, { surface: S.metal, name: 'kettle', round: true }));
    this.solid([-2.25, 0.9, -2.2], [-1.8, 0.92, -1.95], this.mOak, { span: 0.5, surface: S.wood, name: 'cutting board' });
    this.solid([-0.62, 0.9, -2.45], [-0.5, 1.12, -2.3], this.mWalnut, { span: 0.5, name: 'knife block' });
    for (let i = 0; i < 4; i++) this.add(boxGeo(0.02, 0.06, 0.006), this.mCast, [-0.6 + i * 0.025, 1.14, -2.38], [-0.3, 0, 0]);
    this.add(sphereGeo(0.13, 24), Mat.plain(col(0.85, 0.82, 0.75), 0.3), [-0.35, 0.93, -2.3], null, [1, 0.35, 1]);
    this.world.add(Solid.c(-0.35, -2.3, 0.26, 0.26, 0.9, 1.02, { surface: S.stone, name: 'fruit bowl', round: true }));
    [col(0.85, 0.1, 0.08), col(0.95, 0.55, 0.1), col(0.4, 0.6, 0.15)].forEach((c, i) => this.add(sphereGeo(0.038, 16), Mat.plain(c, 0.3), [-0.4 + i * 0.05, 0.99, -2.3 + (i === 1 ? 0.04 : -0.02)]));
    this.solid([0.72, 0.9, -2.46], [1.1, 1.13, -2.14], Mat.plain(col(0.1, 0.1, 0.1), 0.3), { surface: S.metal, name: 'microwave' });
    this.box([0.74, 0.93, -2.14], [0.98, 1.1, -2.135], this.mBlackGlass);
    this.microClockMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    mesh(new THREE.PlaneGeometry(0.05, 0.02), this.microClockMat, this.dyn, [1.04, 1.08, -2.134]);
    this.cyl(0.055, 0.26, Mat.plain(col(0.96, 0.96, 0.94), 0.9), [-1.95, 1.03, -2.42], 20);
    this.world.add(Solid.c(-1.95, -2.42, 0.11, 0.11, 0.9, 1.16, { surface: S.fabric, name: 'paper towel', round: true }));
    this.world.add(Solid.c(-1.2, -2.44, 0.05, 0.05, 0.9, 1.22, { surface: S.metal, name: 'faucet', round: true }));
    this.add(tubeGeo(0.115, 0.12, 0.04, 32), this.mCast, [0.09, 0.95, -2.05]);
    this.cyl(0.118, 0.006, this.mCast, [0.09, 0.933, -2.05], 32);
    this.cyl(0.012, 0.2, this.mCast, [0.09, 0.955, -1.85], 10).rotation.x = PI / 2 - 0.1;
    this.world.add(Solid.c(0.09, -2.05, 0.24, 0.24, 0.92, 0.975, { surface: S.metal, name: 'pan', round: true }));
  }

  // ---- lights ----
  buildLights() {
    const target = new THREE.Vector3(-0.7, 0.4, -0.9);
    this.moonTarget = target;
    const m = new THREE.DirectionalLight(col(0.62, 0.72, 1.0), 2.6);
    m.position.copy(target).addScaledVector(this.moonDir, -6);
    m.target.position.copy(target);
    m.castShadow = true;
    m.shadow.mapSize.set(4096, 4096);
    const sc = m.shadow.camera; sc.left = -3.2; sc.right = 3.2; sc.top = 3.2; sc.bottom = -3.2; sc.near = 0.1; sc.far = 16;
    m.shadow.bias = -0.0004; m.shadow.normalBias = 0.01; m.shadow.radius = 2;
    this.moon = m; this.moonBase = 2.6;
    this.root.add(m); this.root.add(m.target);

    this.ambient = new THREE.AmbientLight(col(0.35, 0.4, 0.55), 0.18);
    this.root.add(this.ambient);

    const h = new THREE.SpotLight(col(1, 0.76, 0.5), 1.6, 3.2, (115 / 2) * PI / 180, 0.5, 2);
    h.position.set(0.28, 1.54, -2.1);
    h.target.position.set(0.28, 0, -2.1 + 1.54 * Math.tan(0.25));
    h.castShadow = true; h.shadow.mapSize.set(512, 512); h.shadow.camera.near = 0.02; h.shadow.bias = -0.001;
    this.hoodLight = h; this.root.add(h); this.root.add(h.target);

    this.nightLight = new THREE.PointLight(col(1, 0.62, 0.32), 0.35, 1.8, 2);
    this.nightLight.position.set(-0.7, 0.3, 2.44);
    this.root.add(this.nightLight);
    this.box([-0.73, 0.26, 2.485], [-0.67, 0.34, 2.5], this.mWhitePlastic);
    mesh(boxGeo(0.045, 0.06, 0.012), Mat.glow(col(1, 0.65, 0.35), 1.4), this.root, [-0.7, 0.3, 2.476]);

    this.ceilingLight = new THREE.PointLight(col(1, 0.95, 0.86), 0, 7, 2);
    this.ceilingLight.position.set(0.3, 2.45, 0);
    this.root.add(this.ceilingLight);

    this.hallLight = new THREE.PointLight(col(1, 0.85, 0.65), 0, 5.5, 2);
    this.hallLight.position.set(-3.7, 2.35, 1.4);
    this.root.add(this.hallLight);
    this.hallBulb = Mat.glow(col(1, 0.9, 0.7), 0);
    mesh(sphereGeo(0.08, 16), this.hallBulb, this.dyn, [-3.7, 2.57, 1.4]);

    const d = new THREE.DirectionalLight(col(1, 0.72, 0.5), 0);
    d.position.copy(m.position); d.target.position.copy(target);
    this.dawnLight = d; this.root.add(d); this.root.add(d.target);
  }

  // ---- queries ----
  hideout(p) {
    if (p.y >= 0.04) return null;
    for (const h of this.hideouts) if (p.x > h.lo[0] + 0.02 && p.x < h.hi[0] - 0.02 && p.z > h.lo[1] && p.z < h.hi[1] - 0.03) return h.name;
    return null;
  }
  moonlit(p) {
    const bx = -this.moonDir.x, by = -this.moonDir.y, bz = -this.moonDir.z;
    if (bz >= 0) return false;
    const t = (-2.5 - p.z) / bz;
    if (t <= 0) return false;
    const hx = p.x + bx * t, hy = p.y + by * t, hz = p.z + bz * t;
    for (const w of [[this.window.lo, this.window.hi], ...House.northWindows]) {
      if (!(hx > w[0][0] + 0.03 && hx < w[1][0] - 0.03 && hy > w[0][1] + 0.03 && hy < w[1][1] - 0.03)) continue;
      return this.world.visible({ x: p.x, y: p.y + 0.02, z: p.z }, { x: hx + this.moonDir.x * 0.05, y: hy + this.moonDir.y * 0.05, z: hz + this.moonDir.z * 0.05 });
    }
    return false;
  }
  lightLevel(p, lightsOn, fridgeOpen, dawn) {
    let l = 0.06;
    if (this.moonlit(p)) l += 0.5;
    const room = House.room(p), inKitchen = room === Room.kitchen;
    const dh = Math.hypot(p.x - 0.28, p.y - 1.54, p.z + 2.1);
    if ((p.z < -1.6 || p.y > 0.8) && inKitchen) l += 0.5 * Math.max(0, 1 - dh / 1.6);
    const np = this.nightLight.position;
    if (inKitchen) l += 0.45 * Math.max(0, 1 - Math.hypot(p.x - np.x, p.y - np.y, p.z - np.z) / 1.6);
    l += fridgeOpen * 0.7 * Math.max(0, 1 - Math.hypot(p.x - this.fridgeFront.x, p.y, p.z - this.fridgeFront.z) / 2.2);
    l += lightsOn * 0.9 * (inKitchen ? 1 : 0.2);
    l += dawn * 0.35;
    for (const z of this.glowZones) l += z.strength * Math.max(0, 1 - Math.hypot(p.x - z.pos[0], p.y - z.pos[1], p.z - z.pos[2]) / z.radius);
    if (this.hallLight.intensity > 0.01 && room === Room.hall) l += 0.6;
    return Math.min(l, 1);
  }

  // =================== other rooms (Rooms.swift) ===================
  wall(lo, hi, holes, inner, mat) {
    const alongX = (hi[0] - lo[0]) > (hi[2] - lo[2]);
    const a0 = alongX ? lo[0] : lo[2], a1 = alongX ? hi[0] : hi[2];
    const m = mat || this.mWall;
    const piece = (s, e, y0, y1) => {
      if (e - s <= 0.001 || y1 - y0 <= 0.001) return;
      const pl = alongX ? [s, y0, lo[2]] : [lo[0], y0, s];
      const ph = alongX ? [e, y1, hi[2]] : [hi[0], y1, e];
      this.solid(pl, ph, m, { span: 1.5, name: 'wall' });
      if (y0 < 0.01) {
        const bt = 0.014, bl = pl.slice(), bh = [ph[0], 0.1, ph[2]];
        if (alongX) { if (inner[2] > 0) { bl[2] = hi[2]; bh[2] = hi[2] + bt; } else { bh[2] = lo[2]; bl[2] = lo[2] - bt; } }
        else { if (inner[0] > 0) { bl[0] = hi[0]; bh[0] = hi[0] + bt; } else { bh[0] = lo[0]; bl[0] = lo[0] - bt; } }
        this.box(bl, bh, this.mTrim);
      }
    };
    let cursor = a0;
    for (const h of (holes || []).slice().sort((a, b) => a[0] - b[0])) {
      piece(cursor, h[0], 0, 2.6); piece(h[0], h[1], 0, h[2]); piece(h[0], h[1], h[3], 2.6); cursor = h[1];
    }
    piece(cursor, a1, 0, 2.6);
  }
  windowFrame(w, curtains) {
    const wl = w[0], wh = w[1], wf = this.mTrim;
    this.box([wl[0] - 0.05, wl[1] - 0.03, -2.53], [wh[0] + 0.05, wl[1] + 0.02, -2.42], wf);
    this.world.add(new Solid([wl[0] - 0.05, wl[1] - 0.03, -2.53], [wh[0] + 0.05, wl[1] + 0.02, -2.42], { surface: S.wood, name: 'sill' }));
    this.box([wl[0] - 0.05, wh[1], -2.54], [wh[0] + 0.05, wh[1] + 0.05, -2.47], wf);
    this.box([wl[0] - 0.05, wl[1], -2.54], [wl[0], wh[1], -2.47], wf);
    this.box([wh[0], wl[1], -2.54], [wh[0] + 0.05, wh[1], -2.47], wf);
    this.box([(wl[0] + wh[0]) / 2 - 0.018, wl[1], -2.56], [(wl[0] + wh[0]) / 2 + 0.018, wh[1], -2.53], wf);
    mesh(new THREE.PlaneGeometry(wh[0] - wl[0], wh[1] - wl[1]), this.glassMat, this.root, [(wl[0] + wh[0]) / 2, (wl[1] + wh[1]) / 2, -2.545]).userData.dynamic = true;
    const sky = mesh(new THREE.PlaneGeometry((wh[0] - wl[0]) * 4, (wh[1] - wl[1]) * 3.2), this.skyMat, this.root, [(wl[0] + wh[0]) / 2, (wl[1] + wh[1]) / 2 + 0.1, -4.0]);
    sky.userData.dynamic = true; flipV(sky.geometry);
    if (curtains) {
      for (const cx of [wl[0] - 0.13, wh[0] + 0.13]) this.add(boxGeo(0.18, 1.9, 0.05, 0.5, true), this.mLinen, [cx, 1.15, -2.43]);
      this.cyl(0.01, wh[0] - wl[0] + 0.6, this.mChrome, [(wl[0] + wh[0]) / 2, wh[1] + 0.12, -2.43], 10).rotation.z = PI / 2;
    }
  }
  canLabel(k) {
    const cols = [[0.7, 0.15, 0.12], [0.15, 0.35, 0.2], [0.85, 0.65, 0.2], [0.2, 0.25, 0.5]];
    const bg = cols[k % 4];
    const tex = pixelTexture(256, 96, (x, y) => {
      const u = x / 256, v = y / 96, fu = (u * 2) % 1;
      let c = bg;
      if (v > 0.25 && v < 0.75 && fu > 0.2 && fu < 0.8) c = [0.92, 0.9, 0.84];
      if (Math.sqrt((fu - 0.5) ** 2 * 4 + (v - 0.5) ** 2 * 6) < 0.35) c = mix3(bg, [0.9, 0.5, 0.2], 0.5);
      if (v < 0.06 || v > 0.94) c = [0.6, 0.6, 0.62];
      return [c[0] * 0.85, c[1] * 0.85, c[2] * 0.85, 1];
    });
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.4 });
  }
  boxArt(k) {
    const pal = [[[0.62, 0.18, 0.14], [0.95, 0.8, 0.35]], [[0.2, 0.32, 0.55], [0.92, 0.9, 0.85]], [[0.85, 0.6, 0.2], [0.45, 0.2, 0.1]], [[0.3, 0.45, 0.25], [0.95, 0.93, 0.85]]];
    const [bg, fg] = pal[k % 4];
    const tex = pixelTexture(128, 192, (x, y) => {
      const u = x / 128, v = y / 192;
      let c = bg.map(q => q * (0.92 + Noise.cell(x >> 3, y >> 3, 31) * 0.06));
      if (v > 0.08 && v < 0.24 && u > 0.1 && u < 0.9) c = fg;
      const d = Math.sqrt((u - 0.5) ** 2 + (v - 0.55) ** 2 * 0.7);
      if (d < 0.22) c = mix3(fg, [0.85, 0.65, 0.35], 0.6).map(q => q * (0.9 + (0.22 - d)));
      if (v > 0.84 && v < 0.9 && (u * 12) % 1 < 0.7) c = c.map((q, i) => q * 0.6 + fg[i] * 0.4);
      return [c[0] * 0.85, c[1] * 0.85, c[2] * 0.85, 1];
    });
    return new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55 });
  }
  leafMesh(length, width, arch, mat) {
    const p = [], n = [], t = [], idx = [];
    const segs = 12;
    for (let i = 0; i <= segs; i++) {
      const k = i / segs, ang = 1.35 - k * 2.2;
      const x = length * (0.1 + 0.9 * k) * 0.8;
      const y = Math.sin(ang) * length * 0.55 * k + arch * k * (1 - k) * 2;
      const w = width * Math.sin(PI * Math.min(1, k * 1.15 + 0.08)) * 0.5, fold = w * 0.25;
      p.push(x, y, -w, x, y + fold, 0, x, y, w);
      n.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
      t.push(0, k, 0.5, k, 1, k);
    }
    for (let i = 0; i < segs; i++) { const a = i * 3; idx.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(t, 2));
    g.setIndex(idx);
    return new THREE.Mesh(g, mat);
  }
  floorAndCeiling(lo, hi, m, span) {
    const f = this.add(boxGeo(hi[0] - lo[0], 0.1, hi[1] - lo[1], span), m, [(lo[0] + hi[0]) / 2, -0.05, (lo[1] + hi[1]) / 2]);
    f.castShadow = false;
    this.box([lo[0], 2.6, lo[1]], [hi[0], 2.7, hi[1]], this.mCeiling, 2);
  }

  buildRooms() {
    const planks = Mat.pbr(Tex.planks());
    this.buildHall(planks);
    this.buildLiving(planks);
    this.buildPantry();
    this.buildGrime();
  }

  buildGrime() {
    const rng = new RNG(2468);
    const dust = Mat.plain(col(0.42, 0.4, 0.38), 1);
    const spots = [[0.1, 0, -2.4], [0.5, 0, -2.35], [1.4, 0, -2.4], [1.9, 0, -2.3], [2.9, 0, 2.4], [-2.9, 0, 2.4], [-2.9, 0, -1.9], [-7.8, 0, 2.3], [-7.0, 0, 2.0], [-9.5, 0, -2.4], [3.4, 0, -2.4], [4.2, 0, -2.35], [-4.3, 0, 3.1], [-4.3, 0, -2.4], [2.95, 0, -2.0]];
    // fuzzy dust bunnies: an ellipsoid with four fur shells (Fur.grow, depth 0.6, repeat 1.5)
    const dg = sphereGeo(1, 12);
    const shellMats = [0, 1, 2, 3].map(i => furMaterial(dust, i, 0.8 + (i + 1) / 4 * (1.15 - 0.8), 1.5));
    for (const p of spots) {
      const r = rng.range(0.012, 0.03);
      const e = ellipsoid(r * 1.4, r * 0.5, r, dust, 12);
      e.inner.castShadow = false;
      e.outer.position.set(p[0] + rng.range(-0.05, 0.05), r * 0.35, p[2] + rng.range(-0.05, 0.05));
      e.outer.rotation.y = rng.range(0, 6.28);
      shellMats.forEach((m, i) => { const sh = new THREE.Mesh(e.inner.geometry, m); sh.scale.setScalar(1 + 0.6 * (i + 1) / 4); sh.castShadow = false; e.inner.add(sh); });
      this.root.add(e.outer);
    }
    const speck = [Mat.plain(col(0.18, 0.15, 0.12), 1), Mat.plain(col(0.6, 0.5, 0.35), 1), Mat.plain(col(0.3, 0.3, 0.3), 1)];
    for (let i = 0; i < 260; i++) {
      let x = rng.range(House.bounds.lo[0], House.bounds.hi[0]), z = rng.range(House.bounds.lo[1], House.bounds.hi[1]);
      if (rng.chance(0.6)) {
        if (rng.chance(0.5)) z = rng.chance(0.5) ? -2.48 + rng.range(0, 0.06) : 2.48 - rng.range(0, 0.06);
        else x = rng.range(-3, 3);
      }
      if (!House.room({ x, y: 0, z }) || this.world.ground(x, z, 0.01, 0.002, 0.005)[0] >= 0.01) continue;
      const hair = rng.chance(0.08);
      const g = hair ? boxGeo(0.0004, 0.0004, rng.range(0.02, 0.05)) : boxGeo(rng.range(0.0015, 0.004), 0.001, rng.range(0.0015, 0.004));
      const m = this.add(g, speck[rng.int(3)], [x, 0.0006, z], [0, rng.range(0, 6.28), 0]);
      m.castShadow = false;
    }
  }

  buildHall(planks) {
    const x0 = -4.4, x1 = -3.0, z0 = -2.5, z1 = 4.4, t = 0.12;
    this.floorAndCeiling([x0 - t, z0 - t], [x1, z1 + t], planks, 1.2);
    this.wall([x0 - t, 0, z0 - t], [x0, 2.6, z1 + t], [[House.livingDoor.lo, House.livingDoor.hi, 0, 2.1]], [1, 0, 0]);
    this.wall([x0, 0, z0 - t], [-3.1, 2.6, z0], null, [0, 0, 1]);
    this.wall([x1, 0, 2.62], [x1 + t, 2.6, z1 + t], null, [-1, 0, 0]);
    this.wall([x0, 0, z1], [x1, 2.6, z1 + t], [[x0 + 0.05, x1 - 0.05, 1.0, 2.35]], [0, 0, -1]);
    this.box([x0, 1.0, z1 + t], [x1, 2.6, z1 + 1.2], this.mDark);
    this.world.add(new Solid([x0, 1.0, z1], [x1, 2.6, z1 + 0.3], { name: 'wall' }));
    const ld = House.livingDoor;
    this.box([x0 - 0.02, 0, ld.lo - 0.08], [x0 + 0.02, 2.18, ld.lo], this.mTrim);
    this.box([x0 - 0.02, 0, ld.hi], [x0 + 0.02, 2.18, ld.hi + 0.08], this.mTrim);
    this.box([x0 - 0.02, 2.1, ld.lo - 0.08], [x0 + 0.02, 2.18, ld.hi + 0.08], this.mTrim);
    const carpet = Mat.pbr(Tex.upholstery('carpet', lin(0.35, 0.12, 0.1)));
    for (let i = 0; i < 5; i++) {
      const zs = House.stairsZ + i * 0.24, top = (i + 1) * 0.2;
      this.solid([x0, 0, zs], [x1, top, z1], this.mWalnut, { surface: S.fabric, name: 'stair' });
      this.box([x0 + 0.25, top, zs], [x1 - 0.25, top + 0.006, zs + 0.24], carpet, 0.6);
    }
    this.add(boxGeo(0.8, 0.006, 5.1, 0), this.mRug, [-3.7, 0.003, 0.55]).castShadow = false;
    const bx0 = -4.37, bx1 = -3.97, bz0 = -2.3, bz1 = -1.3;
    this.solid([bx0, 0.42, bz0], [bx1, 0.46, bz1], this.mOak, { span: 0.8, name: 'bench' });
    for (const lx of [bx0 + 0.01, bx1 - 0.045]) for (const lz of [bz0 + 0.01, bz1 - 0.045]) this.solid([lx, 0, lz], [lx + 0.035, 0.42, lz + 0.035], this.mOak, { span: 0.8, climb: true, perch: false, name: 'bench leg', vertical: true });
    const shoe = Mat.plain(col(0.12, 0.1, 0.09), 0.45), sneaker = Mat.plain(col(0.85, 0.85, 0.82), 0.6);
    [-2.15, -1.95, -1.65, -1.45].forEach((z, i) => this.solid([-4.3, 0, z - 0.05], [-4.02, 0.1, z + 0.05], i % 2 === 0 ? shoe : sneaker, { surface: S.fabric, name: 'shoe' }));
    [[0.25, 0.3, 0.2], [0.5, 0.2, 0.15], [0.15, 0.15, 0.2]].forEach((c, i) => {
      this.add(boxGeo(0.1, 0.8, 0.35, 0.5), Mat.pbr(Tex.upholstery('coat' + i, lin(c[0] * 0.6, c[1] * 0.6, c[2] * 0.6))), [-4.33, 1.35, -2.1 + i * 0.36]);
    });
    for (const z of [0.9, 1.9]) this.box([-3.02, 1.4, z], [-3.0, 1.75, z + 0.28], Mat.plain(col(0.08, 0.06, 0.05), 0.4));
    this.hallNightLight = new THREE.PointLight(col(1, 0.7, 0.4), 0.25, 1.6, 2);
    this.hallNightLight.position.set(x0 + 0.05, 0.3, 2.6);
    this.root.add(this.hallNightLight);
    mesh(boxGeo(0.012, 0.06, 0.045), Mat.glow(col(1, 0.7, 0.4), 3), this.root, [x0 + 0.006, 0.3, 2.6]);
    this.glowZones.push({ pos: [x0 + 0.1, 0.1, 2.6], radius: 1.3, strength: 0.35 });
    this.catWaypoints.push({ x: -3.7, y: 0, z: -1.2 }, { x: -3.7, y: 0, z: 2.4 }, { x: -3.7, y: 0, z: 0.3 });
    this.trapSpots.push([[-4.32, 0, -1.9], PI / 2], [[-3.08, 0, 2.95], PI / 2]);
  }

  buildLiving(planks) {
    const x0 = -9.6, x1 = -4.4, z0 = -2.5, z1 = 2.5, t = 0.12;
    this.floorAndCeiling([x0 - t, z0 - t], [x1 - t, z1 + t], planks, 1.2);
    const w = House.northWindows;
    this.wall([x0 - t, 0, z0 - t], [x1 - t, 2.6, z0], [[w[0][0][0], w[0][1][0], w[0][0][1], w[0][1][1]], [w[1][0][0], w[1][1][0], w[1][0][1], w[1][1][1]]], [0, 0, 1]);
    this.wall([x0 - t, 0, z0], [x0, 2.6, z1], null, [1, 0, 0]);
    this.wall([x0 - t, 0, z1], [x1 - t, 2.6, z1 + t], null, [0, 0, -1]);
    this.windowFrame(w[0], true);
    this.windowFrame(w[1], true);

    const sofaM = Mat.pbr(Tex.upholstery('sofa', lin(0.2, 0.26, 0.36))), cushionM = Mat.pbr(Tex.upholstery('cush', lin(0.24, 0.3, 0.4)));
    const sx0 = -8.6, sx1 = -6.4, sz0 = 1.55, sz1 = 2.45, fab = { span: 0.6, climb: true, surface: S.fabric };
    this.solid([sx0 + 0.18, 0.09, sz0], [sx1 - 0.18, 0.3, 2.2], sofaM, { ...fab, name: 'sofa base' });
    for (let i = 0; i < 3; i++) {
      const cw = (sx1 - sx0 - 0.36) / 3, cx = sx0 + 0.18 + i * cw;
      this.solid([cx + 0.005, 0.3, sz0 + 0.02], [cx + cw - 0.005, 0.45, 2.2], cushionM, { ...fab, name: 'sofa cushion' });
    }
    this.solid([sx0, 0.09, 2.2], [sx1, 0.85, sz1], sofaM, { ...fab, name: 'sofa back' });
    for (const ax of [sx0, sx1 - 0.18]) this.solid([ax, 0.09, sz0], [ax + 0.18, 0.62, 2.2], sofaM, { ...fab, name: 'sofa arm' });
    for (const lx of [sx0 + 0.05, sx1 - 0.05]) for (const lz of [sz0 + 0.05, sz1 - 0.05]) this.cyl(0.02, 0.09, this.mWalnut, [lx, 0.045, lz], 10);
    [[0.75, 0.55, 0.25], [0.55, 0.2, 0.18]].forEach((c, i) => {
      this.add(boxGeo(0.4, 0.38, 0.12, 0.4), Mat.pbr(Tex.plush('pillow' + i, lin(c[0], c[1], c[2]))), [sx0 + 0.45 + i * 1.25, 0.62, 2.12], [-0.25, i * 0.3 - 0.15, i * 0.1]);
    });
    this.hideouts.push({ lo: [sx0 + 0.05, sz0], hi: [sx1 - 0.05, sz1], name: 'under the sofa' });

    const ct = { lo: [-8.0, 0.39, 0.3], hi: [-7.0, 0.42, 0.9] };
    this.solid(ct.lo, ct.hi, this.mOak, { name: 'coffee table' });
    for (const lx of [ct.lo[0] + 0.03, ct.hi[0] - 0.07]) for (const lz of [ct.lo[2] + 0.03, ct.hi[2] - 0.07]) this.solid([lx, 0, lz], [lx + 0.04, 0.39, lz + 0.04], this.mOak, { span: 0.8, climb: true, perch: false, name: 'coffee table leg', vertical: true });
    this.add(sphereGeo(0.1, 20), Mat.plain(col(0.8, 0.3, 0.2), 0.25), [-7.7, 0.44, 0.55], null, [1, 0.35, 1]);
    this.world.add(Solid.c(-7.7, 0.55, 0.2, 0.2, 0.42, 0.46, { surface: S.stone, name: 'popcorn bowl', round: true }));
    this.add(boxGeo(0.21, 0.008, 0.28, 0.3), this.mCard, [-7.25, 0.424, 0.6], [0, 0.3, 0]);

    // TV left on a paused film
    this.solid([x0, 0, -0.9], [x0 + 0.45, 0.5, 0.9], this.mWalnut, { name: 'tv stand' });
    this.box([x0 + 0.45, 0.05, -0.85], [x0 + 0.452, 0.45, -0.02], this.mWalnut);
    this.box([x0 + 0.45, 0.05, 0.02], [x0 + 0.452, 0.45, 0.85], this.mWalnut);
    this.solid([x0 + 0.12, 0.5, -0.12], [x0 + 0.26, 0.53, 0.12], this.mCast, { surface: S.metal, name: 'tv foot' });
    this.solid([x0 + 0.17, 0.53, -0.65], [x0 + 0.22, 1.25, 0.65], this.mCast, { surface: S.metal, perch: false, name: 'tv' });
    const screenTex = pixelTexture(512, 288, (px, py) => {
      const u = px / 512, v = py / 288;
      let c = mix3([0.05, 0.08, 0.16], [0.12, 0.16, 0.24], 1 - v);
      if (v > 0.7) c = [0.04, 0.05, 0.07];
      if (Math.abs(u - 0.62) < 0.07 && v > 0.3 && v < 0.5) c = [0.7, 0.55, 0.3];
      if (Math.abs(u - 0.35) < 0.03 && v > 0.45 && v < 0.75) c = [0.02, 0.02, 0.03];
      if (Math.sqrt((u - 0.35) ** 2 * 3 + (v - 0.42) ** 2) < 0.04) c = [0.02, 0.02, 0.03];
      if ((Math.abs(u - 0.47) < 0.008 || Math.abs(u - 0.53) < 0.008) && Math.abs(v - 0.5) < 0.05) c = [0.9, 0.9, 0.9];
      if (v > 0.88 && v < 0.9 && u > 0.05 && u < 0.95) c = u < 0.4 ? [0.8, 0.2, 0.2] : [0.4, 0.4, 0.4];
      return [c[0], c[1], c[2], 1];
    });
    this.tvScreen = new THREE.MeshBasicMaterial({ map: screenTex });
    this.tvScreen.color.setScalar(1.1);
    const sp = mesh(new THREE.PlaneGeometry(1.26, 0.71), this.tvScreen, this.root, [x0 + 0.222, 0.89, 0], [0, PI / 2, 0]);
    sp.userData.dynamic = true; flipV(sp.geometry);
    this.tvLight = new THREE.PointLight(col(0.55, 0.65, 1), 0.9, 4, 2);
    this.tvLight.position.set(x0 + 0.5, 0.9, 0);
    this.root.add(this.tvLight);
    this.glowZones.push({ pos: [x0 + 0.8, 0.2, 0], radius: 2.6, strength: 0.35 });

    const ax0 = -5.55, ax1 = -4.75, az0 = 1.5, az1 = 2.35;
    const chairM = Mat.pbr(Tex.upholstery('arm', lin(0.5, 0.36, 0.22)));
    this.solid([ax0 + 0.14, 0, az0], [ax1 - 0.14, 0.44, az1 - 0.2], chairM, { ...fab, name: 'armchair seat' });
    this.solid([ax0, 0, az1 - 0.2], [ax1, 0.95, az1], chairM, { ...fab, name: 'armchair back' });
    for (const ax of [ax0, ax1 - 0.14]) this.solid([ax, 0, az0], [ax + 0.14, 0.62, az1 - 0.2], chairM, { ...fab, name: 'armchair arm' });

    // bookshelf between the windows
    const bx0 = -7.2, bx1 = -6.4, bz0 = -2.49, bz1 = -2.16;
    this.solid([bx0, 0, bz0], [bx0 + 0.022, 1.8, bz1], this.mWalnut, { perch: false, name: 'shelf side', vertical: true });
    this.solid([bx1 - 0.022, 0, bz0], [bx1, 1.8, bz1], this.mWalnut, { perch: false, name: 'shelf side', vertical: true });
    this.box([bx0, 0, bz0], [bx1, 1.8, bz0 + 0.01], this.mWalnut);
    const rng = new RNG(9090);
    [0.0, 0.4, 0.8, 1.2, 1.6, 1.78].forEach((y, i) => {
      this.solid([bx0 + 0.022, y, bz0], [bx1 - 0.022, y + 0.025, bz1], this.mWalnut, { name: 'shelf' });
      if (i >= 5) return;
      let x = bx0 + 0.03;
      const end = bx0 + 0.3 + rng.range(0, 0.2);
      while (x < end) {
        const bw = rng.range(0.02, 0.045), bh = rng.range(0.2, 0.3);
        const bookC = hsb(rng.float(), 0.45, rng.range(0.25, 0.6));
        this.solid([x, y + 0.025, bz0 + 0.03], [x + bw, y + 0.025 + bh, bz1 - 0.02], Mat.plain(bookC, 0.7), { perch: false, name: 'book' });
        x += bw + 0.002;
      }
    });

    // floor lamp (off) and a potted plant
    this.cyl(0.14, 0.03, this.mCast, [-9.2, 0.015, 2.1], 24);
    this.world.add(Solid.c(-9.2, 2.1, 0.28, 0.28, 0, 0.03, { surface: S.metal, name: 'lamp base', round: true }));
    this.cyl(0.012, 1.55, this.mCast, [-9.2, 0.8, 2.1], 10);
    this.world.add(Solid.c(-9.2, 2.1, 0.03, 0.03, 0.03, 1.6, { surface: S.metal, perch: false, name: 'lamp pole', round: true }));
    this.add(coneGeo(0.13, 0.22, 0.28, 24), this.mLinen, [-9.2, 1.62, 2.1]);
    const pot = Mat.plain(col(0.62, 0.32, 0.2), 0.8);
    this.cyl(0.16, 0.3, pot, [-9.25, 0.15, -2.15], 24);
    this.world.add(Solid.c(-9.25, -2.15, 0.32, 0.32, 0, 0.3, { surface: S.stone, name: 'plant pot', round: true }));
    this.cyl(0.145, 0.01, Mat.plain(col(0.12, 0.08, 0.05), 1), [-9.25, 0.29, -2.15], 24);
    const leaf = Mat.pbr(Tex.leaf(), 0, 1, { side: THREE.DoubleSide });
    const lr = new RNG(77);
    for (let i = 0; i < 14; i++) {
      const a = i / 14 * 2 * PI + lr.range(-0.2, 0.2);
      const n = this.leafMesh(lr.range(0.32, 0.5), lr.range(0.07, 0.1), lr.range(0.12, 0.22), leaf);
      n.position.set(-9.25, 0.3, -2.15); n.rotation.y = a; n.castShadow = true; n.receiveShadow = true;
      this.root.add(n);
    }
    this.add(boxGeo(2.8, 0.008, 1.8, 0), this.mRug, [-7.5, 0.004, 0.4]).castShadow = false;
    this.catWaypoints.push({ x: -7.5, y: 0, z: -0.9 }, { x: -5.4, y: 0, z: 0.9 }, { x: -8.9, y: 0, z: 1.0 }, { x: -6.2, y: 0, z: -1.6 });
    this.trapSpots.push([[-9.52, 0, 1.4], PI / 2], [[-6.0, 0, 2.42], 0], [[-4.95, 0, -2.42], 0]);
  }

  buildPantry() {
    const x0 = 3.0, x1 = 5.4, z0 = -2.5, z1 = 0.4, t = 0.12;
    this.floorAndCeiling([x0 + t, z0 - t], [x1 + t, z1 + t], Mat.pbr(Tex.concrete()), 1.6);
    const w = House.northWindows[2];
    this.wall([3.1, 0, z0 - t], [x1 + t, 2.6, z0], [[w[0][0], w[1][0], w[0][1], w[1][1]]], [0, 0, 1]);
    this.wall([x1, 0, z0], [x1 + t, 2.6, z1 + t], null, [-1, 0, 0]);
    this.wall([x0 + t, 0, z1], [x1, 2.6, z1 + t], null, [0, 0, -1]);
    this.windowFrame(w, false);

    const white = Mat.plain(col(0.9, 0.9, 0.9), 0.25);
    [[3.15, 3.8], [3.85, 4.5]].forEach(([wx0, wx1], i) => {
      this.solid([wx0, 0.08, -2.45], [wx1, 0.85, -1.82], white, { surface: S.metal, name: i === 0 ? 'washer' : 'dryer' });
      for (const fx of [wx0 + 0.05, wx1 - 0.05]) for (const fz of [-2.4, -1.87]) this.cyl(0.02, 0.08, this.mCast, [fx, 0.04, fz], 10);
      const cx = (wx0 + wx1) / 2;
      this.add(torusGeo(0.19, 0.025, 32, 8), this.mChrome, [cx, 0.45, -1.815], [PI / 2, 0, 0]);
      this.cyl(0.18, 0.01, this.mBlackGlass, [cx, 0.45, -1.815], 32).rotation.x = PI / 2;
      this.box([wx0 + 0.02, 0.75, -1.83], [wx1 - 0.02, 0.83, -1.815], Mat.plain(col(0.75, 0.76, 0.78), 0.3));
      mesh(sphereGeo(0.004, 8), Mat.glow(i === 0 ? col(0.3, 1, 0.4) : col(1, 0.4, 0.2), 3), this.root, [wx1 - 0.06, 0.79, -1.812]);
      this.hideouts.push({ lo: [wx0, -2.45], hi: [wx1, -1.82], name: i === 0 ? 'under the washer' : 'under the dryer' });
    });
    const wicker = Mat.pbr(Tex.cloth('wicker', 6, (u, v) => mix3(lin(0.6, 0.45, 0.28), lin(0.45, 0.32, 0.18), Math.sin(u * 400) * Math.sin(v * 200) * 0.5 + 0.5), 128));
    this.add(tubeGeo(0.2, 0.22, 0.42, 32), wicker, [3.55, 0.21, -1.45]);
    this.world.add(Solid.c(3.55, -1.45, 0.44, 0.44, 0, 0.4, { surface: S.fabric, name: 'laundry basket', round: true }));
    this.add(sphereGeo(0.2, 20), Mat.pbr(Tex.plush('clothes', lin(0.6, 0.62, 0.7))), [3.55, 0.36, -1.45], null, [1, 0.4, 1]);
    const yellow = Mat.plain(col(0.72, 0.58, 0.16), 0.55);
    this.add(tubeGeo(0.14, 0.155, 0.3, 28), yellow, [4.65, 0.15, 0.1]);
    this.world.add(Solid.c(4.65, 0.1, 0.31, 0.31, 0, 0.3, { surface: S.plastic, name: 'mop bucket', round: true }));
    this.cyl(0.012, 1.3, this.mOak, [4.67, 0.75, 0.2], 10).rotation.set(-0.18, 0, 0.1);

    // wire shelving
    const sx0 = 4.98, sx1 = 5.38, sz0 = -2.4, sz1 = 0.3;
    for (const [px, pz] of [[sx0, sz0], [sx0, sz1 - 0.024], [sx0, (sz0 + sz1) / 2]]) this.solid([px, 0, pz], [px + 0.024, 1.8, pz + 0.024], this.mChrome, { climb: true, surface: S.metal, perch: false, name: 'shelf post', vertical: true });
    const wire = Mat.plain(col(0.8, 0.8, 0.82), 0.3, 1);
    const rng = new RNG(4242);
    const arts = [0, 1, 2, 3].map(k => this.boxArt(k)), labels = [0, 1, 2, 3].map(k => this.canLabel(k));
    const lid = Mat.plain(col(0.75, 0.75, 0.77), 0.2, 1);
    const glassM = new THREE.MeshStandardMaterial({ color: col(0.85, 0.9, 0.92), roughness: 0.03, transparent: true, opacity: 0.22, depthWrite: false });
    const contents = [col(0.92, 0.9, 0.84), col(0.85, 0.7, 0.4), col(0.45, 0.25, 0.12)].map(c => Mat.plain(c, 0.9));
    const jarLid = Mat.plain(col(0.6, 0.55, 0.45), 0.35, 1);
    for (const sy of [0.35, 0.75, 1.15, 1.55]) {
      this.solid([sx0, sy - 0.02, sz0], [sx1, sy, sz1], wire, { surface: S.metal, name: 'wire shelf' });
      let z = sz0 + 0.05;
      while (z < sz1 - 0.15) {
        const kind = rng.int(3), ww = rng.range(0.07, 0.2);
        if (kind === 0) {
          const h = rng.range(0.2, 0.3);
          this.solid([5.2, sy, z], [5.36, sy + h, z + ww * 0.4], arts[rng.int(4)], { surface: S.cardboard, perch: false, name: 'cereal box' });
        } else if (kind === 1) {
          const h = rng.range(0.1, 0.13);
          this.add(new THREE.CylinderGeometry(0.037, 0.037, h, 20), [labels[rng.int(4)], lid, lid], [5.25, sy + h / 2, z + 0.04]);
          this.world.add(Solid.c(5.25, z + 0.04, 0.075, 0.075, sy, sy + h, { surface: S.metal, perch: false, name: 'can', round: true }));
        } else {
          const cm = contents[rng.int(3)], fill = rng.range(0.05, 0.11);
          this.cyl(0.041, fill, cm, [5.24, sy + fill / 2 + 0.003, z + 0.05], 16);
          const gj = this.cyl(0.045, 0.13, glassM, [5.24, sy + 0.065, z + 0.05], 20); gj.castShadow = false; gj.userData.dynamic = true;
          this.cyl(0.043, 0.014, jarLid, [5.24, sy + 0.137, z + 0.05], 20);
          this.world.add(Solid.c(5.24, z + 0.05, 0.09, 0.09, sy, sy + 0.14, { surface: S.stone, perch: false, name: 'jar', round: true }));
        }
        z += ww + 0.03;
      }
    }
    this.add(sphereGeo(0.14, 20), Mat.pbr(Tex.cloth('sack', 5, () => lin(0.82, 0.75, 0.6), 64)), [5.18, 0.08, -0.6], null, [1, 0.6, 1.3]);
    this.world.add(Solid.c(5.18, -0.6, 0.26, 0.34, 0, 0.15, { climb: true, surface: S.fabric, name: 'rice sack' }));
    const freezer = Mat.plain(col(0.92, 0.93, 0.95), 0.3);
    this.solid([3.2, 0, -0.35], [4.1, 0.82, 0.32], freezer, { surface: S.metal, name: 'freezer' });
    this.box([3.2, 0.82, -0.35], [4.1, 0.86, 0.32], freezer);
    this.world.add(new Solid([3.2, 0.82, -0.35], [4.1, 0.86, 0.32], { surface: S.metal, name: 'freezer lid' }));
    mesh(boxGeo(0.9, 0.006, 0.004), Mat.glow(col(0.7, 0.85, 1), 2), this.root, [3.65, 0.82, -0.352]);
    this.freezerLight = new THREE.PointLight(col(0.7, 0.82, 1), 0.3, 2.4, 2);
    this.freezerLight.position.set(3.65, 0.9, -0.5);
    this.root.add(this.freezerLight);
    this.glowZones.push({ pos: [3.65, 0.3, -0.6], radius: 1.2, strength: 0.2 });
    this.catWaypoints.push({ x: 4.5, y: 0, z: -0.9 }, { x: 4.5, y: 0, z: -1.5 });
    this.trapSpots.push([[4.8, 0, -1.72], 0], [[4.3, 0, 0.32], 0]);
  }
}

// Flip the v coordinate of a geometry (for images whose rows run top-down with flipY off).
export function flipV(g) {
  const uv = g.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
  uv.needsUpdate = true;
}
