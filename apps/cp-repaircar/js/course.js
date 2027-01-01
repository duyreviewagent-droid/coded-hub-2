// The mountain, as pure data (runs in the page and in node tests).
// The road is a turtle path of straights and arcs zig-zagging up the south face, sampled every metre.
// The terrain is then grown around it: flat under the road, cut walls on the uphill side, drops on the downhill side.

export const SURF = {            // tyre grip and sound per surface
  asphalt:  { mu: 0.95, snd: 'asphalt' },
  gravel:   { mu: 0.72, snd: 'gravel' },
  dirt:     { mu: 0.78, snd: 'dirt' },
  planks:   { mu: 0.62, snd: 'planks' },
  concrete: { mu: 0.9,  snd: 'asphalt' },
  terrain:  { mu: 0.42, snd: 'dirt' },   // loose scree off the road: you will not climb it
  metal:    { mu: 0.5,  snd: 'metal' },
};

const M = (L, turn, grade, o = {}) => ({ L, turn, grade, ...o });
// A hairpin: quarter turn, short straight, quarter turn. Shifts the road 35 m uphill (north).
const R_HP = 11, HP_STRAIGHT = 35 - 2 * R_HP;
const hairpin = (dir, grade, o = {}) => [
  M(Math.PI / 2 * R_HP, 90 * dir, grade, { w: 7.5, hp: 1, ...o }),
  M(HP_STRAIGHT, 0, grade, { w: 7, hp: 1, ...o }),
  M(Math.PI / 2 * R_HP, 90 * dir, grade, { w: 7.5, hp: 1, ...o }),
];
const mark = (name, at = 0, side = 0) => ({ mark: name, at, side });

export const START = { x: -125, z: 330, y: 0, heading: 0 };   // heading 0 = east (+x); turning left is toward -z (north, uphill)

export const MOVES = [
  // ── Leg 0: out of the junkyard, east ──
  mark('spawn', 9), mark('tire', 32, 0.3),
  M(46, 0, 0, { w: 11, surf: 'dirt', yard: 1 }),
  M(184, 0, 0.065, { w: 6.6, surf: 'gravel' }),
  ...hairpin(1, 0.07, { surf: 'gravel' }),
  // ── Leg 1: west ──
  M(100, 0, 0.07, { w: 5.6, surf: 'gravel' }),
  mark('oil', 6, -0.45),
  M(120, 0, 0.06, { w: 5.6, surf: 'gravel' }),
  ...hairpin(-1, 0.07, { surf: 'gravel', rail: 1 }),
  // ── Leg 2: east, the plank bridge ──
  M(70, 0, 0.05, { w: 5.2, surf: 'dirt' }),
  M(38, 0, 0, { w: 3.0, surf: 'planks', bridge: 1 }),
  M(102, 0, 0.08, { w: 5.2, surf: 'dirt' }),
  ...hairpin(1, 0.07, { surf: 'dirt' }),
  // ── Leg 3: west, old asphalt with rails, the dark tunnel ──
  mark('cp1', 6),
  M(60, 0, 0.06, { w: 6.2, surf: 'asphalt', rail: 1 }),
  mark('battery', -9, -0.55),
  M(72, 0, 0.04, { w: 6.4, surf: 'asphalt', tunnel: 1 }),
  M(20, 0, 0.05, { w: 6.2, surf: 'asphalt', rail: 1 }),
  mark('caveA', -9, 1),
  M(48, 0, 0.06, { w: 6.2, surf: 'asphalt', rail: 1 }),
  ...hairpin(-1, 0.07, { surf: 'asphalt', rail: 1 }),
  // ── Leg 4: east, THE WALL ──
  M(30, 0, 0.04, { w: 5.6, surf: 'gravel' }),
  M(45, 0, 0.35, { w: 5.0, surf: 'gravel', wall: 1 }),
  mark('caveB', 6, 1), mark('coolant', 13, 0.3),
  M(15, 0, 0.02, { w: 5.6, surf: 'gravel' }),
  M(95, 0, 0.05, { w: 5.6, surf: 'gravel' }),
  ...hairpin(1, 0.07, { surf: 'gravel' }),
  // ── Leg 5: west, downhill run to the log jump, then brake or die ──
  mark('cp2', 6),
  M(30, 0, 0.03, { w: 6.0, surf: 'asphalt' }),
  mark('brakes', -14, 0.4),
  M(86, 0, -0.045, { w: 6.0, surf: 'asphalt' }),
  M(7, 0, 0.26, { w: 4.2, surf: 'planks', ramp: 1 }),
  M(11, 0, -0.1, { w: 4.2, surf: 'planks', gap: 1 }),
  M(22, 0, 0, { w: 6.0, surf: 'asphalt' }),
  ...hairpin(-1, 0.07, { surf: 'asphalt' }),
  // ── Leg 6: east, the knife ridge in the wind ──
  M(26, 0, 0.06, { w: 5.2, surf: 'dirt' }),
  mark('steering', -10, -0.35),
  M(100, 0, 0.04, { w: 3.3, surf: 'dirt', ridge: 1 }),
  M(26, 0, 0.06, { w: 5.2, surf: 'dirt' }),
  ...hairpin(1, 0.08, { surf: 'dirt' }),
  // ── Leg 7: west, the last climb to the summit garage ──
  M(112, 0, 0.12, { w: 6.0, surf: 'concrete', rail: 1 }),
  mark('summit', 18),
  M(34, 0, 0, { w: 12, surf: 'concrete', summit: 1 }),
];

export const PART_ORDER = ['tire', 'oil', 'battery', 'coolant', 'brakes', 'steering'];
export const PART_INFO = {
  tire:     { name: 'Front tyre',   fix: 'no more pulling left',          broken: 'Space-saver spare: pulls left, wobbles' },
  oil:      { name: 'Engine oil',   fix: 'engine stops misfiring',        broken: 'Misfires, stalls, blue smoke' },
  battery:  { name: 'Battery',      fix: 'headlights + reliable starter', broken: 'No lights, weak starter' },
  coolant:  { name: 'Coolant',      fix: 'engine stops overheating',      broken: 'Overheats on long climbs' },
  brakes:   { name: 'Brake pads',   fix: 'brakes actually brake',         broken: 'Metal on metal, barely stops' },
  steering: { name: 'Steering rack', fix: 'steering goes where you point', broken: 'Loose, lags, wanders' },
};

/** Samples the road every metre: {x,y,z, dx,dz (unit dir), nx,nz (left normal), s, w, surf, flags}. */
export function buildRoad() {
  const pts = [], marks = {};
  let x = START.x, z = START.z, y = START.y, th = START.heading, s = 0;
  const pending = [];
  for (const mv of MOVES) {
    if (mv.mark) { pending.push(mv); continue; }
    const n = Math.max(1, Math.round(mv.L)), ds = mv.L / n, dth = -(mv.turn * Math.PI / 180) / n;
    const startIdx = pts.length;
    for (let i = 0; i < n; i++) {
      const dx = Math.cos(th), dz = Math.sin(th);
      pts.push({ x, y, z, dx, dz, nx: dz, nz: -dx, s, w: mv.w ?? 6, surf: mv.surf ?? 'gravel', grade: mv.grade,
        bridge: !!mv.bridge, tunnel: !!mv.tunnel, ridge: !!mv.ridge, wall: !!mv.wall, gap: !!mv.gap, ramp: !!mv.ramp,
        rail: !!mv.rail, hp: !!mv.hp, yard: !!mv.yard, summit: !!mv.summit });
      th += dth / 2; x += Math.cos(th) * ds; z += Math.sin(th) * ds; th += dth / 2;
      y += mv.grade * ds; s += ds;
    }
    // marks placed before a move refer to its start (at >= 0) or the end of the previous move (at < 0)
    for (const m of pending) {
      const target = m.at >= 0 ? startIdx + Math.round(m.at) : startIdx + Math.round(m.at);
      marks[m.mark] = { i: Math.max(0, Math.min(target, pts.length - 1)), side: m.side };
    }
    pending.length = 0;
  }
  const last = pts[pts.length - 1];
  pts.push({ ...last, x, y, z, s });
  for (const k in marks) { const p = pts[marks[k].i]; marks[k] = { ...marks[k], x: p.x + p.nx * marks[k].side * p.w * 0.5, y: p.y, z: p.z + p.nz * marks[k].side * p.w * 0.5, s: p.s, p }; }
  // "outer" = downhill side = toward +z (south). side +1 = left normal.
  for (const p of pts) p.outer = p.nz > 0 ? 1 : -1;
  return { pts, marks, length: s };
}

/** The secret cave: from the inner wall of leg 3 to the top of THE WALL, climbing inside the mountain. */
export function buildCave(road) {
  const A = road.marks.caveA, B = road.marks.caveB;
  const a = A.p, b = B.p;
  // portal points sit inside the uphill wall (left of leg 3 = north, left of leg 4 = north)
  const pa = { x: a.x + (a.nz < 0 ? a.nx : -a.nx) * (a.w / 2 + 1.0), z: a.z + (a.nz < 0 ? a.nz : -a.nz) * (a.w / 2 + 1.0), y: a.y };
  const pb = { x: b.x + (b.nz < 0 ? b.nx : -b.nx) * (b.w / 2 + 1.0), z: b.z + (b.nz < 0 ? b.nz : -b.nz) * (b.w / 2 + 1.0), y: b.y };
  // control polyline (xz), then a smooth Catmull-Rom through it
  const ctrl = [
    [pa.x, pa.z], [pa.x, pa.z - 10], [pa.x + 6, pa.z - 31], [pa.x + 12, pa.z - 53], [pa.x + 19, pa.z - 69], [pa.x + 31, pa.z - 74], [pa.x + 40, pa.z - 66], [pa.x + 39, pa.z - 54], [pb.x + 4, pb.z - 13], [pb.x, pb.z - 6], [pb.x, pb.z],
  ];
  const poly = catmull(ctrl, 2);
  let len = 0; const ss = [0];
  for (let i = 1; i < poly.length; i++) { len += Math.hypot(poly[i][0] - poly[i - 1][0], poly[i][1] - poly[i - 1][1]); ss.push(len); }
  const pts = [];
  const N = Math.ceil(len);
  for (let k = 0; k <= N; k++) {
    const sv = k / N * len;
    let i = 1; while (i < ss.length - 1 && ss[i] < sv) i++;
    const t = (sv - ss[i - 1]) / Math.max(1e-6, ss[i] - ss[i - 1]);
    const x = poly[i - 1][0] + (poly[i][0] - poly[i - 1][0]) * t, z = poly[i - 1][1] + (poly[i][1] - poly[i - 1][1]) * t;
    let dx = poly[i][0] - poly[i - 1][0], dz = poly[i][1] - poly[i - 1][1]; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
    // flat for the first and last few metres, an even climb between
    const u = sv / len, e = 6 / len;
    const f = u < e ? 0 : u > 1 - e ? 1 : (u - e) / (1 - 2 * e);
    pts.push({ x, z, y: pa.y + (pb.y - pa.y) * f, dx, dz, nx: dz, nz: -dx, s: sv, w: 4.4, surf: 'dirt', cave: true });
  }
  return { pts, length: len, A: pa, B: pb };
}

function catmull(P, sub) {
  const out = [];
  for (let i = 0; i < P.length - 1; i++) {
    const p0 = P[Math.max(0, i - 1)], p1 = P[i], p2 = P[i + 1], p3 = P[Math.min(P.length - 1, i + 2)];
    const n = Math.max(2, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) * sub));
    for (let k = 0; k < n; k++) {
      const t = k / n, t2 = t * t, t3 = t2 * t;
      out.push([0, 1].map(j => 0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)));
    }
  }
  out.push(P[P.length - 1].slice());
  return out;
}

// ───────────── terrain ─────────────
export const GRID = { x0: -330, z0: -40, cell: 1.25, nx: 529, nz: 393 };   // 660 m × 490 m

/** Base mountain: a south-facing slope with falling sides and back. */
export function cone(x, z) {
  let h = z >= 52 ? 0.5 * (338 - z) : 143 - 0.6 * (52 - z);
  const side = Math.max(0, Math.abs(x) - 140);
  h -= side * 0.62;
  return Math.max(h, 0);
}

// cheap deterministic value noise
function hash(i, j) { let h = (i * 374761393 + j * 668265263) | 0; h = (h ^ (h >>> 13)) * 1274126177 | 0; return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, z) {
  const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  const a = hash(i, j), b = hash(i + 1, j), c = hash(i, j + 1), d = hash(i + 1, j + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
export function fbm(x, z) { let s = 0, a = 1, f = 1, t = 0; for (let o = 0; o < 5; o++) { s += a * (vnoise(x * f, z * f) * 2 - 1); t += a; a *= 0.5; f *= 2.03; } return s / t; }
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Builds the height grid. Returns { h: Float32Array (nx*nz), hole: Uint8Array (cells to drop from the render mesh),
 * noCollide: Uint8Array (cells dropped from the collider only — the wall-clip portals), roadDist, surfIdx }.
 */
export function buildTerrain(road, cave) {
  const { x0, z0, cell, nx, nz } = GRID;
  const h = new Float32Array(nx * nz);
  const nearD = new Float32Array(nx * nz).fill(1e9);
  // bucket road samples into a coarse grid for neighbourhood queries
  const B = 20, bx = Math.ceil(nx * cell / B), bz = Math.ceil(nz * cell / B);
  const buckets = Array.from({ length: bx * bz }, () => []);
  const all = road.pts.slice(0, -1);
  for (const p of all) {
    const i = Math.floor((p.x - x0) / B), j = Math.floor((p.z - z0) / B);
    if (i >= 0 && j >= 0 && i < bx && j < bz) buckets[j * bx + i].push(p);
  }
  const tunnelMid = all.filter(p => p.tunnel); const tm = tunnelMid[tunnelMid.length >> 1];
  const bridge = all.filter(p => p.bridge), gap = all.filter(p => p.gap);
  const feat = (list, depth, extra) => list.length ? { a: list[0], b: list[list.length - 1], depth, extra } : null;
  const ravines = [feat(bridge, 13, 3), feat(gap, 11, 1.5)].filter(Boolean);
  const summit = road.marks.summit;
  const R = 3;   // buckets around (60 m)
  for (let j = 0; j < nz; j++) {
    const z = z0 + j * cell;
    for (let i = 0; i < nx; i++) {
      const x = x0 + i * cell;
      const c = cone(x, z);
      let sw = 0, so = 0, best = 1e9, bp = null;
      const ci = Math.floor((x - x0) / B), cj = Math.floor((z - z0) / B);
      for (let v = cj - R; v <= cj + R; v++) {
        if (v < 0 || v >= bz) continue;
        for (let u = ci - R; u <= ci + R; u++) {
          if (u < 0 || u >= bx) continue;
          for (const p of buckets[v * bx + u]) {
            const dx = x - p.x, dz = z - p.z, d2 = dx * dx + dz * dz;
            if (d2 > 3600) continue;
            const w = 1 / Math.pow(d2 + 4, 1.6);
            sw += w; so += w * (p.y - cone(p.x, p.z));
            // distance to the road surface edge (perpendicular distance minus half width)
            if (d2 < best * best + 400) {
              const lat = Math.abs(dx * p.nx + dz * p.nz), lon = Math.abs(dx * p.dx + dz * p.dz);
              if (lon < 0.75) { const e = lat - p.w / 2; if (e < best) { best = e; bp = p; } }
            }
          }
        }
      }
      const w0 = 2.5e-7;
      let H = c + so / (sw + w0);
      // tunnel outcrop
      if (tm) { const dx = x - tm.x, dz = z - tm.z; H += 16 * Math.exp(-(dx * dx + dz * dz) / (2 * 30 * 30)); }
      // rocky detail away from roads
      const far = smooth(3, 14, best);
      H += far * (fbm(x * 0.045, z * 0.045) * 3.2 + fbm(x * 0.18 + 7, z * 0.18) * 0.7);
      // ravines under the bridge and the jump gap: trenches running down the face
      for (const r of ravines) {
        const mx = (r.a.x + r.b.x) / 2, mz = (r.a.z + r.b.z) / 2, half = Math.hypot(r.b.x - r.a.x, r.b.z - r.a.z) / 2;
        const along = (x - mx) * r.a.dx + (z - mz) * r.a.dz, across = (x - mx) * r.a.nx + (z - mz) * r.a.nz;
        const down = across * r.a.outer;              // + toward the valley
        const fa = 1 - smooth(half - 3, half + r.extra, Math.abs(along));
        if (fa > 0) {
          // a gully: steep wall uphill, a floor that keeps falling toward the valley so you can always drive out downhill
          const floor = r.a.y - r.depth + 1.3 * Math.max(0, -down - 7);
          const out = smooth(4, 30, down);                       // past ~30 m the gully has met the slope down to the road below
          const carved = Math.min(H, floor * (1 - out) + Math.min(H, r.a.y - r.depth + 2) * out);
          H = H * (1 - fa) + carved * fa;
        }
      }
      // junkyard + summit plateau
      if (z > 300 && x < -40) { const f = (1 - smooth(-58, -30, x)) * smooth(306, 316, z); H = H * (1 - f) + (-0.12) * f; }
      if (summit) {   // flat plateau around the apron and the whole repair shop (which sits 26 m past the summit mark)
        const sx = summit.x + summit.p.dx * 13, sz = summit.z + summit.p.dz * 13;
        const d = Math.hypot(x - sx, z - sz); const f = 1 - smooth(24, 36, d); H = H * (1 - f) + (summit.y - 0.12) * f;
      }
      // flatten under the road, blend the shoulders
      if (bp && !bp.tunnel && !bp.cave) {
        const roadY = bp.y - 0.12;
        const ramp = bp.bridge || bp.gap ? 0 : 1;
        if (ramp) {
          const sh = bp.ridge ? 0.6 : bp.yard ? 7 : 2.2;
          const f = 1 - smooth(0.4, 0.4 + sh, best);
          let target = H;
          if (bp.ridge) target = Math.min(H, roadY - Math.min(24, Math.max(0, best - 0.6) * 1.9) * (1 - smooth(16, 24, best)));   // both sides fall away
          H = H * (1 - f) + roadY * f;
          if (bp.ridge && best > 0.4) H = Math.min(H, target);
        }
      }
      // bury the tunnel under a rock spine
      if (bp && bp.tunnel) H = Math.max(H, bp.y + 9.5 - Math.max(0, best - 1.5) * 0.55);
      h[j * nx + i] = H;
      nearD[j * nx + i] = best;
    }
  }
  // holes: the tunnel (render + collider) and the wall-clip portals (collider only)
  const hole = new Uint8Array((nx - 1) * (nz - 1)), noCollide = new Uint8Array((nx - 1) * (nz - 1));
  const tun = all.filter(p => p.tunnel);
  for (let j = 0; j < nz - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const x = x0 + (i + 0.5) * cell, z = z0 + (j + 0.5) * cell;
    const hc = (h[j * nx + i] + h[j * nx + i + 1] + h[(j + 1) * nx + i] + h[(j + 1) * nx + i + 1]) / 4;
    for (const p of tun) {
      const dx = x - p.x, dz = z - p.z;
      if (Math.abs(dx * p.dx + dz * p.dz) > 1.4) continue;
      const hmin = Math.min(h[j * nx + i], h[j * nx + i + 1], h[(j + 1) * nx + i], h[(j + 1) * nx + i + 1]);
      if (Math.abs(dx * p.nx + dz * p.nz) < p.w / 2 + 2.6 && hmin < p.y + 7.2) { hole[j * (nx - 1) + i] = 1; break; }
    }
    if (cave) for (const P of [cave.A, cave.B]) {
      const d = Math.hypot(x - P.x, z - P.z);
      if (d < 4.6 && hc < P.y + 5.5) noCollide[j * (nx - 1) + i] = 1;
    }
    if (cave) for (const p of cave.pts) {   // the cave tube itself must not hit the terrain floor where the terrain dips
      const dx = x - p.x, dz = z - p.z;
      if (dx * dx + dz * dz < 9 && hc < p.y + 5) { noCollide[j * (nx - 1) + i] = 1; }
    }
  }
  return { h, hole, noCollide, nearD };
}

export function heightAt(T, x, z) {
  const { x0, z0, cell, nx, nz } = GRID;
  const fx = (x - x0) / cell, fz = (z - z0) / cell;
  const i = Math.max(0, Math.min(nx - 2, Math.floor(fx))), j = Math.max(0, Math.min(nz - 2, Math.floor(fz)));
  const u = Math.min(1, Math.max(0, fx - i)), v = Math.min(1, Math.max(0, fz - j));
  const a = T.h[j * nx + i], b = T.h[j * nx + i + 1], c = T.h[(j + 1) * nx + i], d = T.h[(j + 1) * nx + i + 1];
  return a * (1 - u) * (1 - v) + b * u * (1 - v) + c * (1 - u) * v + d * u * v;
}

/** Nearest road sample (for progress, HUD and the autosave) */
export function nearestRoad(road, x, z, hint = -1) {
  let best = 1e18, bi = 0;
  const lo = hint >= 0 ? Math.max(0, hint - 60) : 0, hi = hint >= 0 ? Math.min(road.pts.length, hint + 60) : road.pts.length;
  for (let i = lo; i < hi; i++) { const p = road.pts[i]; const d = (p.x - x) ** 2 + (p.z - z) ** 2; if (d < best) { best = d; bi = i; } }
  if (hint >= 0 && best > 144) return nearestRoad(road, x, z, -1);   // lost the thread (fell, teleported): search everything
  return { i: bi, d: Math.sqrt(best) };
}
