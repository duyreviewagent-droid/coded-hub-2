// Collision world for a platformer. Everything solid is a Body: a box turned only about the vertical axis,
// an upright cylinder, or a ramp (a box whose top slopes up along its local +z). The player is an upright
// cylinder that can stand on tops, bump into sides and get carried by moving bodies.
import { clamp } from './util.js';

let nextId = 1;
export class Body {
  constructor(o) {
    this.id = nextId++;
    this.type = o.type || 'box';           // 'box' | 'cyl' | 'ramp'
    this.x = o.x || 0; this.y = o.y || 0; this.z = o.z || 0;
    this.hx = o.hx ?? 1; this.hy = o.hy ?? 1; this.hz = o.hz ?? (o.hx ?? 1);
    this.yaw = o.yaw || 0;
    this.surface = o.surface || 'wood';
    this.dynamic = !!o.dynamic;
    this.active = o.active ?? true;        // inactive bodies are ignored entirely
    this.solid = o.solid ?? true;          // false: a trigger volume (still found by queries)
    this.owner = o.owner || null;          // the game object this belongs to
    this.tags = o.tags || {};              // ice, conveyor:[vx,vz], bounce:v, hazard, kill, nail, sap, ghost …
    this.camBlock = o.camBlock ?? true;
    this.px = this.x; this.py = this.y; this.pz = this.z; this.pyaw = this.yaw;   // previous transform (carry)
    this.update = null;
    this._c = Math.cos(this.yaw); this._s = Math.sin(this.yaw);
  }
  setYaw(a) { this.yaw = a; this._c = Math.cos(a); this._s = Math.sin(a); }
  // horizontal radius that bounds the body
  get rad() { return this.type === 'cyl' ? this.hx : Math.hypot(this.hx, this.hz); }
  // world → local (x,z)
  toLocal(x, z) { const dx = x - this.x, dz = z - this.z; return [dx * this._c - dz * this._s, dx * this._s + dz * this._c]; }
  toWorld(lx, lz) { return [this.x + lx * this._c + lz * this._s, this.z - lx * this._s + lz * this._c]; }
  // the height of the top surface at a local point (ramps slope, everything else is flat)
  topAtLocal(lz) { if (this.type !== 'ramp') return this.y + this.hy; return this.y - this.hy + (this.tags.lip || 0.05) + (2 * this.hy - (this.tags.lip || 0.05)) * clamp((lz + this.hz) / (2 * this.hz), 0, 1); }
  top() { return this.y + this.hy; }
  bottom() { return this.y - this.hy; }
}

export class PhysWorld {
  constructor() { this.bodies = []; this.grid = new Map(); this.cell = 12; this.dyn = []; this.stamp = 0; this.dirty = true; }
  add(b) { this.bodies.push(b); if (b.dynamic) this.dyn.push(b); else this.dirty = true; return b; }
  remove(b) { let i = this.bodies.indexOf(b); if (i >= 0) this.bodies.splice(i, 1); i = this.dyn.indexOf(b); if (i >= 0) this.dyn.splice(i, 1); else this.dirty = true; }
  clear() { this.bodies.length = 0; this.dyn.length = 0; this.grid.clear(); this.dirty = true; }
  makeDynamic(b) { if (b.dynamic) return; b.dynamic = true; this.dyn.push(b); this.dirty = true; }
  rebuild() {
    this.grid.clear();
    const C = this.cell;
    for (const b of this.bodies) {
      if (b.dynamic) continue;
      const r = b.rad;
      const x0 = Math.floor((b.x - r) / C), x1 = Math.floor((b.x + r) / C), z0 = Math.floor((b.z - r) / C), z1 = Math.floor((b.z + r) / C);
      for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
        const k = i * 100003 + j; let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(b);
      }
    }
    this.dirty = false;
  }
  // bodies whose bounds may touch the horizontal circle (x,z,r)
  near(x, z, r, out = []) {
    if (this.dirty) this.rebuild();
    out.length = 0; this.stamp++;
    const C = this.cell;
    const x0 = Math.floor((x - r) / C), x1 = Math.floor((x + r) / C), z0 = Math.floor((z - r) / C), z1 = Math.floor((z + r) / C);
    for (let i = x0; i <= x1; i++) for (let j = z0; j <= z1; j++) {
      const a = this.grid.get(i * 100003 + j); if (!a) continue;
      for (const b of a) if (b._st !== this.stamp && b.active) { b._st = this.stamp; if (Math.abs(b.x - x) < b.rad + r && Math.abs(b.z - z) < b.rad + r) out.push(b); }
    }
    for (const b of this.dyn) if (b.active && Math.abs(b.x - x) < b.rad + r && Math.abs(b.z - z) < b.rad + r) out.push(b);
    return out;
  }
  // remember transforms so carried objects can follow; call before moving dynamic bodies each frame
  beginFrame() { for (const b of this.dyn) { b.px = b.x; b.py = b.y; b.pz = b.z; b.pyaw = b.yaw; } }

  // Does the horizontal circle (x,z,r) overlap the body's footprint? Returns the local point for ramps.
  footOverlap(b, x, z, r) {
    if (b.type === 'cyl') return Math.hypot(x - b.x, z - b.z) < b.hx + r;
    const [lx, lz] = b.toLocal(x, z);
    const cx = clamp(lx, -b.hx, b.hx), cz = clamp(lz, -b.hz, b.hz);
    return (lx - cx) ** 2 + (lz - cz) ** 2 < r * r;
  }
  topAt(b, x, z) { if (b.type !== 'ramp') return b.y + b.hy; const [, lz] = b.toLocal(x, z); return b.topAtLocal(lz); }

  // The highest top surface under (x,z) within radius r that is at or below maxY. (null when nothing)
  groundBelow(x, z, r, maxY, minY = -1e9, filter) {
    let best = null, by = minY;
    for (const b of this.near(x, z, r + 0.1, this._tmp || (this._tmp = []))) {
      if (!b.solid || (filter && !filter(b))) continue;
      if (!this.footOverlap(b, x, z, r)) continue;
      const t = this.topAt(b, x, z);
      if (t <= maxY + 1e-4 && t > by && b.bottom() < maxY) { by = t; best = b; }
    }
    return best ? { body: best, y: by } : null;
  }

  // Moves a standing cylinder (feet at p.y, radius r, height h) to v*dt, resolving collisions.
  // state: { ground: Body|null, grounded:boolean } is updated. Returns contact info.
  moveCharacter(p, v, dt, r, h, state, opts = {}) {
    const res = { walls: [], hitCeil: false, landed: false, ground: null, impact: 0, pushed: [] };
    const filt = opts.filter;
    const stepUp = state.grounded ? (opts.stepUp ?? 0.45) : 0.12;
    const prevY = p.y;
    // ---- horizontal ----
    const sub = Math.max(1, Math.ceil(Math.hypot(v.x, v.z) * dt / (r * 0.8)));
    for (let s = 0; s < sub; s++) {
      p.x += v.x * dt / sub; p.z += v.z * dt / sub;
      for (let it = 0; it < 2; it++) {
        for (const b of this.near(p.x, p.z, r + 0.5, this._tmp2 || (this._tmp2 = []))) {
          if (!b.solid || (filt && !filt(b))) continue;
          const feet = p.y + stepUp, head = p.y + h;
          if (b.type === 'cyl') {
            if (b.y + b.hy <= feet || b.y - b.hy >= head) continue;
            const dx = p.x - b.x, dz = p.z - b.z, d = Math.hypot(dx, dz), m = b.hx + r;
            if (d < m) {
              const nx = d > 1e-5 ? dx / d : 1, nz = d > 1e-5 ? dz / d : 0;
              p.x = b.x + nx * m; p.z = b.z + nz * m;
              const vn = v.x * nx + v.z * nz; if (vn < 0) { v.x -= vn * nx; v.z -= vn * nz; }
              res.walls.push({ body: b, nx, nz });
            }
            continue;
          }
          const [lx, lz] = b.toLocal(p.x, p.z);
          const cx = clamp(lx, -b.hx, b.hx), cz = clamp(lz, -b.hz, b.hz);
          const top = b.type === 'ramp' ? b.topAtLocal(cz) : b.y + b.hy;
          if (top <= feet || b.y - b.hy >= head) continue;
          let dx = lx - cx, dz = lz - cz, d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          let nlx, nlz, push;
          if (d2 > 1e-10) { const d = Math.sqrt(d2); nlx = dx / d; nlz = dz / d; push = r - d; }
          else {   // centre inside the box: leave by the nearest side
            const ex = b.hx - Math.abs(lx), ez = b.hz - Math.abs(lz);
            if (ex < ez) { nlx = Math.sign(lx) || 1; nlz = 0; push = ex + r; } else { nlx = 0; nlz = Math.sign(lz) || 1; push = ez + r; }
          }
          // a low ramp edge you could step onto is not a wall
          if (b.type === 'ramp' && top <= p.y + stepUp + 0.05) continue;
          const nx = nlx * b._c + nlz * b._s, nz = -nlx * b._s + nlz * b._c;
          p.x += nx * push; p.z += nz * push;
          const vn = v.x * nx + v.z * nz; if (vn < 0) { v.x -= vn * nx; v.z -= vn * nz; }
          res.walls.push({ body: b, nx, nz, top });
        }
      }
    }
    // ---- vertical ----
    p.y += v.y * dt;
    if (v.y > 0) {   // heads hitting undersides
      let low = Infinity, hb = null;
      for (const b of this.near(p.x, p.z, r, this._tmp2)) {
        if (!b.solid || (filt && !filt(b)) || b.tags.oneWay) continue;
        if (!this.footOverlap(b, p.x, p.z, r * 0.7)) continue;
        const bot = b.y - b.hy;
        if (bot >= prevY + h - 0.05 && bot < p.y + h && bot < low) { low = bot; hb = b; }
      }
      if (hb) { p.y = low - h; v.y = 0; res.hitCeil = true; res.ceil = hb; }
    }
    // ground: the highest top we are standing over, if our feet reached it this frame
    const g = this.groundBelow(p.x, p.z, r * 0.62, Math.max(prevY, p.y) + (state.grounded ? stepUp : 0.08), -1e9, filt);
    let grounded = false;
    if (g && v.y <= 0.01) {
      const snap = state.grounded ? stepUp + 0.12 : 0.02;
      if (p.y <= g.y + 0.001 || (p.y - g.y) < snap) {
        res.impact = state.grounded ? 0 : -v.y;
        p.y = g.y; if (v.y < 0) v.y = 0; grounded = true; res.ground = g.body;
        if (!state.grounded) res.landed = true;
      }
    }
    state.grounded = grounded; state.ground = grounded ? res.ground : null;
    return res;
  }

  // ray vs all bodies: returns { t, body, point, normal } of the nearest hit within maxT, or null
  raycast(o, d, maxT, filter) {
    let best = null;
    const steps = Math.ceil(maxT / this.cell) + 1;
    const seen = new Set();
    for (let i = 0; i <= steps; i++) {
      const t = Math.min(maxT, i * this.cell);
      const cx = o.x + d.x * t, cz = o.z + d.z * t;
      for (const b of this.near(cx, cz, this.cell, this._tmp3 || (this._tmp3 = []))) {
        if (seen.has(b)) continue; seen.add(b);
        if (filter && !filter(b)) continue;
        const h = rayBody(o, d, b);
        if (h && h.t >= 0 && h.t <= maxT && (!best || h.t < best.t)) { best = h; best.body = b; }
      }
      if (best && best.t < t - this.cell) break;
    }
    if (best) best.point = { x: o.x + d.x * best.t, y: o.y + d.y * best.t, z: o.z + d.z * best.t };
    return best;
  }
}

// ray (origin o, unit dir d) against one body
export function rayBody(o, d, b) {
  if (b.type === 'cyl') {
    const ox = o.x - b.x, oz = o.z - b.z;
    let best = null;
    const a = d.x * d.x + d.z * d.z;
    if (a > 1e-9) {
      const bb = ox * d.x + oz * d.z, c = ox * ox + oz * oz - b.hx * b.hx, disc = bb * bb - a * c;
      if (disc >= 0) {
        const t = (-bb - Math.sqrt(disc)) / a, y = o.y + d.y * t;
        if (t >= 0 && y >= b.y - b.hy && y <= b.y + b.hy) { const nx = (ox + d.x * t) / b.hx, nz = (oz + d.z * t) / b.hx; best = { t, normal: { x: nx, y: 0, z: nz } }; }
      }
    }
    for (const s of [1, -1]) {   // caps
      if (Math.abs(d.y) < 1e-9) continue;
      const t = (b.y + s * b.hy - o.y) / d.y;
      if (t < 0 || (best && t > best.t)) continue;
      const x = ox + d.x * t, z = oz + d.z * t;
      if (x * x + z * z <= b.hx * b.hx) best = { t, normal: { x: 0, y: s, z: 0 } };
    }
    return best;
  }
  // box / ramp (ramp treated as its box, then the slope plane)
  const [lx, lz] = b.toLocal(o.x, o.z);
  const ldx = d.x * b._c - d.z * b._s, ldz = d.x * b._s + d.z * b._c;
  const lo = [lx, o.y - b.y, lz], ld = [ldx, d.y, ldz], h = [b.hx, b.hy, b.hz];
  let tmin = -Infinity, tmax = Infinity, axis = -1, sgn = 0;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(ld[i]) < 1e-9) { if (lo[i] < -h[i] || lo[i] > h[i]) return null; continue; }
    let t1 = (-h[i] - lo[i]) / ld[i], t2 = (h[i] - lo[i]) / ld[i], s = -1;
    if (t1 > t2) { [t1, t2] = [t2, t1]; s = 1; }
    if (t1 > tmin) { tmin = t1; axis = i; sgn = s; }
    if (t2 < tmax) tmax = t2;
    if (tmin > tmax) return null;
  }
  if (tmax < 0) return null;
  let t = tmin >= 0 ? tmin : 0;
  const n = [0, 0, 0]; if (axis >= 0) n[axis] = sgn;
  if (b.type === 'ramp') {
    // walk to the slope plane if the box hit is above it
    const py = lo[1] + ld[1] * t, pz = lo[2] + ld[2] * t;
    const topY = b.topAtLocal(pz) - b.y;
    if (py > topY + 1e-3) {
      const k = (2 * b.hy) / (2 * b.hz);    // slope dy/dz
      // plane: y = topY0 + k*(z+hz) - hy  → solve along ray
      const y0 = -b.hy + (b.tags.lip || 0.05);
      const denom = ld[1] - k * ld[2];
      if (Math.abs(denom) < 1e-9) return null;
      const tt = (y0 + k * (lo[2] + b.hz) - lo[1]) / denom;
      if (tt < t || tt > tmax) return null;
      t = tt; const len = Math.hypot(k, 1); n[0] = 0; n[1] = 1 / len; n[2] = -k / len;
    }
  }
  // local normal → world
  const nx = n[0] * b._c + n[2] * b._s, nz = -n[0] * b._s + n[2] * b._c;
  return { t, normal: { x: nx, y: n[1], z: nz } };
}
