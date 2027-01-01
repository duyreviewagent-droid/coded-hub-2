// Axis-aligned collision world and the house floor plan (port of Collision.swift + House in Rooms.swift).
import { clampf } from './util.js';

export const Surface = { tile: 0, wood: 1, stone: 2, metal: 3, fabric: 4, plastic: 5, cardboard: 6 };

export class Solid {
  // lo/hi: [x, y, z]
  constructor(lo, hi, o = {}) {
    this.lo = lo; this.hi = hi;
    this.climbable = !!o.climb;
    this.surface = o.surface ?? Surface.wood;
    this.perch = o.perch ?? true;
    this.name = o.name ?? '';
    this.round = !!o.round;
    this.cx = (lo[0] + hi[0]) / 2; this.cz = (lo[2] + hi[2]) / 2;
    this.radius = Math.min(hi[0] - lo[0], hi[2] - lo[2]) / 2;
  }
  static c(x, z, w, d, y0, y1, o = {}) { return new Solid([x - w / 2, y0, z - d / 2], [x + w / 2, y1, z + d / 2], o); }
  overlaps(x, z, r) {
    if (x + r < this.lo[0] || x - r > this.hi[0] || z + r < this.lo[2] || z - r > this.hi[2]) return false;
    if (this.round) { const dx = x - this.cx, dz = z - this.cz, rr = this.radius + r; return dx * dx + dz * dz < rr * rr; }
    return true;
  }
}

export class CollisionWorld {
  constructor(floor) {
    this.solids = [];
    this.floorSurface = floor;
    this.bounds = { lo: [-2.98, -2.48], hi: [2.98, 2.48] };
  }
  add(s) { this.solids.push(s); return this.solids.length - 1; }
  removeAll(n) { this.solids = this.solids.filter(s => s.name !== n); }

  // Highest walkable top under a disc of r at (x, z) at or below y + step. Returns [y, surface, index|null].
  ground(x, z, y, r, step) {
    let best = 0, surf = this.floorSurface(x, z), idx = null;
    const S = this.solids, lim = y + step;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (s.hi[1] > lim || s.hi[1] <= best) continue;
      if (!s.overlaps(x, z, r)) continue;
      best = s.hi[1]; surf = s.surface; idx = i;
    }
    return [best, surf, idx];
  }
  ceiling(x, z, y, r) {
    let c = 10;
    for (const s of this.solids) {
      if (!(s.lo[1] > y + 0.001 && s.lo[1] < c)) continue;
      if (!s.overlaps(x, z, r)) continue;
      c = s.lo[1];
    }
    return c;
  }
  ceilingSolid(x, z, y, r) {
    let c = 10, idx = null;
    const S = this.solids;
    for (let i = 0; i < S.length; i++) {
      const s = S[i];
      if (!(s.lo[1] > y + 0.001 && s.lo[1] < c)) continue;
      if (!s.overlaps(x, z, r)) continue;
      c = s.lo[1]; idx = i;
    }
    return idx;
  }
  blocked(p, r, h) {
    for (const s of this.solids) {
      if (!(s.hi[1] > p.y + 0.02 && s.lo[1] < p.y + h)) continue;
      if (s.overlaps(p.x, p.z, r)) return true;
    }
    return false;
  }
  // Push a vertical cylinder (feet at p.y) out of solids it can't step onto. Mutates p; returns contacts [{index, nx, nz}].
  resolve(p, r, h, step) {
    const contacts = [];
    const S = this.solids;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < S.length; i++) {
        const s = S[i];
        if (s.hi[1] <= p.y + step || s.lo[1] >= p.y + h) continue;
        if (p.x + r < s.lo[0] || p.x - r > s.hi[0] || p.z + r < s.lo[2] || p.z - r > s.hi[2]) continue;
        let nx, nz;
        if (s.round) {
          const dx = p.x - s.cx, dz = p.z - s.cz, dist = Math.hypot(dx, dz), need = s.radius + r;
          if (dist >= need) continue;
          nx = dist > 1e-5 ? dx / dist : 1; nz = dist > 1e-5 ? dz / dist : 0;
          p.x = s.cx + nx * need; p.z = s.cz + nz * need;
        } else {
          const cx = clampf(p.x, s.lo[0], s.hi[0]), cz = clampf(p.z, s.lo[2], s.hi[2]);
          const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
          if (d2 >= r * r) continue;
          if (d2 > 1e-10) {
            const d = Math.sqrt(d2); nx = dx / d; nz = dz / d;
            p.x = cx + nx * r; p.z = cz + nz * r;
          } else {
            const pens = [p.x - s.lo[0], s.hi[0] - p.x, p.z - s.lo[2], s.hi[2] - p.z];
            let k = 0; for (let j = 1; j < 4; j++) if (pens[j] < pens[k]) k = j;
            if (k === 0) { nx = -1; nz = 0; p.x = s.lo[0] - r; }
            else if (k === 1) { nx = 1; nz = 0; p.x = s.hi[0] + r; }
            else if (k === 2) { nx = 0; nz = -1; p.z = s.lo[2] - r; }
            else { nx = 0; nz = 1; p.z = s.hi[2] + r; }
          }
        }
        if (!contacts.some(c => c.index === i)) contacts.push({ index: i, nx, nz });
      }
    }
    p.x = clampf(p.x, this.bounds.lo[0], this.bounds.hi[0]);
    p.z = clampf(p.z, this.bounds.lo[1], this.bounds.hi[1]);
    return contacts;
  }
  // Segment test a->b ({x,y,z}); returns hit fraction or null.
  raycast(a, b, skip) {
    const d = [b.x - a.x, b.y - a.y, b.z - a.z], A = [a.x, a.y, a.z];
    let best = null;
    const S = this.solids;
    for (let i = 0; i < S.length; i++) {
      if (skip && skip(i)) continue;
      const s = S[i];
      let t0 = 0, t1 = best ?? 1, hit = true;
      for (let k = 0; k < 3; k++) {
        if (Math.abs(d[k]) < 1e-8) { if (A[k] < s.lo[k] || A[k] > s.hi[k]) { hit = false; break; } }
        else {
          let ta = (s.lo[k] - A[k]) / d[k], tb = (s.hi[k] - A[k]) / d[k];
          if (ta > tb) { const t = ta; ta = tb; tb = t; }
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) { hit = false; break; }
        }
      }
      if (hit) best = t0;
    }
    if (d[1] < 0 && a.y > 0) { const t = a.y / -d[1]; if (t < (best ?? 1)) best = t; }
    return best;
  }
  visible(a, b) { const t = this.raycast(a, b); return t === null || t > 0.97; }
}

// ---- Floor plan (north is -z) ----
export const Room = { kitchen: 'KITCHEN', hall: 'HALLWAY', living: 'LIVING ROOM', pantry: 'LAUNDRY & PANTRY' };

export const House = {
  bounds: { lo: [-9.58, -2.48], hi: [5.38, 4.38] },
  kitchenDoor: { lo: 0.6, hi: 1.5 },
  livingDoor: { lo: -0.9, hi: 0.1 },
  pantryDoor: { lo: -1.5, hi: -0.7 },
  stairsZ: 3.2,
  northWindows: [
    [[-8.6, 0.85, -2.5], [-7.4, 2.05, -2.5]],
    [[-6.2, 0.85, -2.5], [-5.0, 2.05, -2.5]],
    [[4.0, 1.55, -2.5], [4.8, 2.1, -2.5]],
  ],
  room(p) {
    if (p.x > 3.0) return p.z < 0.4 ? Room.pantry : null;
    if (p.x >= -3.0) return Room.kitchen;
    if (p.x >= -4.4) return Room.hall;
    return Room.living;
  },
  floor(x, z) {
    switch (House.room({ x, y: 0, z })) {
      case Room.kitchen: return (x > -2.2 && x < -0.3 && z > -1.85 && z < -1.15) ? Surface.fabric : Surface.tile;
      case Room.hall: return (x > -4.1 && x < -3.3 && z > -2.0 && z < 3.1) ? Surface.fabric : Surface.wood;
      case Room.living: return (x > -8.9 && x < -6.1 && z > -0.5 && z < 1.3) ? Surface.fabric : Surface.wood;
      case Room.pantry: return Surface.stone;
      default: return Surface.wood;
    }
  },
  stairY(p) {
    if (House.room(p) !== Room.hall || p.z <= House.stairsZ) return 0;
    return clampf((p.z - House.stairsZ) / 0.24 * 0.2 + 0.1, 0, 1.0);
  },
  doors: [
    { a: Room.kitchen, b: Room.hall, aSide: [-2.55, 0, 1.05], bSide: [-3.6, 0, 1.05] },
    { a: Room.hall, b: Room.living, aSide: [-3.75, 0, -0.4], bSide: [-5.0, 0, -0.4] },
    { a: Room.kitchen, b: Room.pantry, aSide: [2.5, 0, -1.1], bSide: [3.5, 0, -1.1] },
  ],
  // Next point to walk to on the way from `from` to `to`, via doorways. Returns {x,y,z}.
  route(from, to) {
    const ra = House.room(from), rb = House.room(to);
    if (!ra || !rb || ra === rb) return to;
    const prev = new Map([[ra, ra]]);
    const queue = [ra];
    while (queue.length) {
      const r = queue.shift();
      if (r === rb) break;
      for (const d of House.doors) {
        const n = d.a === r ? d.b : d.b === r ? d.a : null;
        if (n && !prev.has(n)) { prev.set(n, r); queue.push(n); }
      }
    }
    if (!prev.has(rb)) return to;
    let next = rb;
    while (prev.get(next) !== ra) next = prev.get(next);
    const d = House.doors.find(d => (d.a === ra && d.b === next) || (d.b === ra && d.a === next));
    if (!d) return to;
    const near = d.a === ra ? d.aSide : d.bSide, far = d.a === ra ? d.bSide : d.aSide;
    const ax = far[0] - near[0], az = far[2] - near[2];
    const fx = from.x - near[0], fz = from.z - near[2];
    const t = (fx * ax + fz * az) / (ax * ax + az * az);
    const tc = clampf(t, 0, 1);
    const lateral = Math.hypot(fx - ax * tc, fz - az * tc);
    const pt = a => ({ x: a[0], y: a[1], z: a[2] });
    if (Math.hypot(fx, fz) < 0.3 || (t > 0 && t < 1.2 && lateral < 0.35)) return pt(far);
    return pt(near);
  },
};
