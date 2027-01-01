// Blackwood Manor: two floors built from room rectangles. Every room makes its own inward-facing walls
// (wallpaper above a wood wainscot), floor and ceiling; doors and windows are holes in those walls.
// The house also answers the movement questions: which floor is under me, what can't I walk through,
// which room am I in, and which lamps are near.
import * as THREE from 'three';
import * as T from './tex.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const FLOOR_H = 3.6, CEIL = 3.35, WALL_T = 0.2;
const HALF = WALL_T / 2;

// ---------- plan ----------
// sides: n (z0), s (z1), w (x0), e (x1); holes: [side, centre along side (world coord), width, kind]
export const ROOMS = [
  // ground floor
  { id: 'hall', name: 'Grand Hall', L: 0, x0: -4, x1: 4, z0: -1, z1: 8, floor: 'marble', wall: ['#1f3a2e', '#a88c4c', 0] },
  { id: 'kitchen', name: 'Kitchen', L: 0, x0: -4, x1: 4, z0: -8, z1: -1, floor: 'tile', wall: ['#cfc6b0', '#9a8f78', 1] },
  { id: 'study', name: 'Study', L: 0, x0: -12, x1: -4, z0: 0, z1: 8, floor: 'parquet', wall: ['#4a1a1c', '#8a5a3a', 0] },
  { id: 'library', name: 'Library', L: 0, x0: -12, x1: -4, z0: -8, z1: 0, floor: 'parquetDark', wall: ['#2a2a3a', '#7a6a4a', 1] },
  { id: 'lounge', name: 'Lounge', L: 0, x0: 4, x1: 12, z0: 0, z1: 8, floor: 'parquet', wall: ['#3b2f4a', '#b49a5a', 0] },
  { id: 'dining', name: 'Dining Room', L: 0, x0: 4, x1: 12, z0: -8, z1: 0, floor: 'parquetDark', wall: ['#5a2a1a', '#c09a5a', 0] },
  // upper floor
  { id: 'corridor', name: 'Upstairs Landing', L: 1, x0: -4, x1: 4, z0: -8, z1: 8, floor: 'parquet', wall: ['#1f3a2e', '#a88c4c', 0], hole: { x0: -1.1, x1: 1.1, z0: -1, z1: 6 } },
  { id: 'master', name: "Lord Blackwood's Bedroom", L: 1, x0: -12, x1: -4, z0: 4, z1: 8, floor: 'parquetDark', wall: ['#2c2440', '#a08a50', 0] },
  { id: 'roomW2', name: 'Guest Room', L: 1, x0: -12, x1: -4, z0: 0, z1: 4, floor: 'parquet', wall: ['#30443a', '#c8b88a', 1] },
  { id: 'roomW3', name: 'Guest Room', L: 1, x0: -12, x1: -4, z0: -4, z1: 0, floor: 'parquet', wall: ['#4a3a2a', '#c0a070', 0] },
  { id: 'bath', name: 'Bathroom', L: 1, x0: -12, x1: -4, z0: -8, z1: -4, floor: 'bathTile', wall: ['#d8d4cc', '#b0aca4', 1] },
  { id: 'roomE1', name: 'Guest Room', L: 1, x0: 4, x1: 12, z0: 4, z1: 8, floor: 'parquet', wall: ['#3a2440', '#b8a0c0', 0] },
  { id: 'roomE2', name: 'Guest Room', L: 1, x0: 4, x1: 12, z0: 0, z1: 4, floor: 'parquetDark', wall: ['#24384a', '#a0b4c8', 1] },
  { id: 'roomE3', name: 'Guest Room', L: 1, x0: 4, x1: 12, z0: -4, z1: 0, floor: 'parquet', wall: ['#4a2430', '#c09098', 0] },
  { id: 'roomE4', name: 'Guest Room', L: 1, x0: 4, x1: 12, z0: -8, z1: -4, floor: 'parquetDark', wall: ['#3a3a24', '#b8b080', 1] },
];
const DOORS = [   // [roomA, roomB, x, z, width, hasPanel]
  ['hall', 'study', -4, 4, 1.3, true], ['hall', 'lounge', 4, 4, 1.6, false], ['hall', 'kitchen', -2.7, -1, 1.2, true],
  ['study', 'library', -8.1, 0, 1.1, true], ['lounge', 'dining', 8, 0, 1.6, false], ['kitchen', 'dining', 4, -5.5, 1.2, true],
  ['corridor', 'master', -4, 6, 1.1, true], ['corridor', 'roomW2', -4, 2, 1.1, true], ['corridor', 'roomW3', -4, -2, 1.1, true], ['corridor', 'bath', -4, -6, 1.1, true],
  ['corridor', 'roomE1', 4, 6, 1.1, true], ['corridor', 'roomE2', 4, 2, 1.1, true], ['corridor', 'roomE3', 4, -2, 1.1, true], ['corridor', 'roomE4', 4, -6, 1.1, true],
];
export const STAIRS = { x0: -1.1, x1: 1.1, zBottom: 6, zTop: -1 };   // rises toward -z
const EXTERIOR = { x0: -12, x1: 12, z0: -8, z1: 8 };

// ---------- materials ----------
const M = {};
function mats() {
  const std = (o) => new THREE.MeshStandardMaterial(o);
  const [pq, pqr] = T.parquet(28, 32), [pqd, pqdr] = T.parquet(18, 20);
  M.parquet = std({ map: pq, roughnessMap: pqr, roughness: 1, metalness: 0 });
  M.parquetDark = std({ map: pqd, roughnessMap: pqdr, roughness: 1 });
  M.marble = std({ map: T.marbleChecker(), roughness: 0.18, metalness: 0 });
  M.tile = std({ map: T.tiles('#e4e0d4', '#2a2a2a', 8), roughness: 0.35 });
  M.bathTile = std({ map: T.tiles('#e8e8e4', null, 10), roughness: 0.25 });
  M.panel = std({ map: T.panel(22, 17), roughness: 0.55 });
  M.wood = std({ map: T.woodPlain(25, 22), roughness: 0.5 });
  M.woodLight = std({ map: T.woodPlain(30, 38), roughness: 0.55 });
  M.woodDark = std({ map: T.woodPlain(18, 12), roughness: 0.45 });
  M.trim = std({ color: 0x2a1a10, roughness: 0.5 });
  M.ceiling = std({ map: T.plaster(), roughness: 0.95 });
  M.molding = std({ color: 0xe8e2d4, roughness: 0.8 });
  M.stone = std({ map: T.stone(), roughness: 0.9 });
  M.brass = std({ color: 0xb08d4a, roughness: 0.32, metalness: 1 });
  M.iron = std({ color: 0x1c1c1e, roughness: 0.55, metalness: 0.8 });
  M.chrome = std({ color: 0xd8d8d8, roughness: 0.12, metalness: 1 });
  M.porcelain = std({ color: 0xf4f2ec, roughness: 0.15 });
  M.whiteLinen = std({ color: 0xe8e4da, roughness: 0.9 });
  M.black = std({ color: 0x0c0c0c, roughness: 0.35 });
  M.glass = std({ map: T.windowRain(), emissive: 0x0a1424, emissiveIntensity: 0.6, roughness: 0.05, metalness: 0.2 });
  M.mirror = std({ color: 0x8a96a0, roughness: 0.04, metalness: 1 });
  M.paper = std({ map: T.paper(), roughness: 0.9 });
  M.fire = new THREE.MeshBasicMaterial({ map: T.glow(), color: 0xff8a3a, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false });
  M.bulb = new THREE.MeshStandardMaterial({ color: 0xfff1d6, emissive: 0xffd9a0, emissiveIntensity: 2.2 });
  M.shade = new THREE.MeshStandardMaterial({ color: 0xe8d8b8, emissive: 0xffb860, emissiveIntensity: 0.55, roughness: 0.9, side: THREE.DoubleSide });
  M.fabric = c => std({ color: c, roughness: 0.92 });
  M.velvet = c => std({ color: c, roughness: 0.8, sheen: 1 });
}

// ---------- builders ----------
let group, colliders, anchors, lamps, npcSpots, animated, doorList, interactables;
const geoBox = new THREE.BoxGeometry(1, 1, 1);
function mesh(geo, mat, x, y, z, sx = 1, sy = 1, sz = 1, ry = 0, shadow = true) {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z); m.scale.set(sx, sy, sz); m.rotation.y = ry;
  m.castShadow = shadow; m.receiveShadow = true;
  group.add(m); return m;
}
// a box whose texture keeps its real-world size (1 texture tile per metre) instead of stretching per face
function sizedBox(w, h, d, tile = 1) {
  const g = new THREE.BoxGeometry(w, h, d), uv = g.attributes.uv;
  const dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];   // +x -x +y -y +z -z
  for (let f = 0; f < 6; f++) for (let k = 0; k < 4; k++) { const i = f * 4 + k; uv.setXY(i, uv.getX(i) * dims[f][0] / tile, uv.getY(i) * dims[f][1] / tile); }
  return g;
}
// a box sitting on y (bottom), any rotation about y; optionally solid
function box(mat, x, y, z, w, h, d, ry = 0, solid = false) {
  const m = mesh(sizedBox(w, h, d), mat, x, y + h / 2, z, 1, 1, 1, ry);
  if (solid) collide(x, z, w, d, ry, y, y + h);
  return m;
}
// soft, rounded box (upholstery, mattresses, cushions)
function rbox(mat, x, y, z, w, h, d, ry = 0, r = 0.05) {
  const m = mesh(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2 - 0.001, h / 2 - 0.001, d / 2 - 0.001)), mat, x, y + h / 2, z, 1, 1, 1, ry);
  return m;
}
// solid footprint: axis-aligned when the rotation is a right angle, otherwise an oriented box
function collide(x, z, w, d, ry, y0, y1) {
  const c = Math.cos(ry), sn = Math.sin(ry);
  const right = Math.abs(c) < 1e-3 || Math.abs(sn) < 1e-3;
  const hw = (w * Math.abs(c) + d * Math.abs(sn)) / 2, hd = (w * Math.abs(sn) + d * Math.abs(c)) / 2;
  const b = { x0: x - hw, x1: x + hw, z0: z - hd, z1: z + hd, y0, y1 };
  if (!right) b.obb = { cx: x, cz: z, c, s: sn, hw: w / 2, hd: d / 2 };
  colliders.push(b);
}
function cyl(mat, x, y, z, r0, r1, h, seg = 16, solid = false) {
  const m = mesh(new THREE.CylinderGeometry(r1, r0, h, seg), mat, x, y + h / 2, z);
  if (solid) colliders.push({ x0: x - r0, x1: x + r0, z0: z - r0, z1: z + r0, y0: y, y1: y + h });
  return m;
}
// rotate a local offset (lx, lz) by ry around (x, z)
const rot = (x, z, ry, lx, lz) => [x + lx * Math.cos(ry) + lz * Math.sin(ry), z - lx * Math.sin(ry) + lz * Math.cos(ry)];
const yOf = L => L * FLOOR_H;

function plane(mat, w, h, uvW, uvH) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.attributes.uv; for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * w / uvW, uv.getY(i) * h / uvH);
  return new THREE.Mesh(g, mat);
}

// wall faces of one room side, minus holes; lower 1 m panelled, upper wallpapered
function roomSide(room, side, holes, wpMat) {
  const y0 = yOf(room.L), H = CEIL;
  const horiz = side === 'n' || side === 's';
  const a0 = horiz ? room.x0 : room.z0, a1 = horiz ? room.x1 : room.z1;
  const fixed = side === 'n' ? room.z0 + HALF : side === 's' ? room.z1 - HALF : side === 'w' ? room.x0 + HALF : room.x1 - HALF;
  const ry = side === 'n' ? 0 : side === 's' ? Math.PI : side === 'w' ? Math.PI / 2 : -Math.PI / 2;
  // pieces in (u along side, v up)
  const hs = holes.map(h => ({ u0: h.c - h.w / 2, u1: h.c + h.w / 2, v0: h.b, v1: h.t })).sort((p, q) => p.u0 - q.u0);
  const rects = [];
  let u = a0 + HALF;
  const uEnd = a1 - HALF;
  for (const h of hs) {
    if (h.u0 > u) rects.push([u, h.u0, 0, H]);
    if (h.v0 > 0) rects.push([h.u0, h.u1, 0, h.v0]);
    if (h.v1 < H) rects.push([h.u0, h.u1, h.v1, H]);
    u = Math.max(u, h.u1);
  }
  if (u < uEnd) rects.push([u, uEnd, 0, H]);
  const WAIN = 1.0;
  for (const [u0, u1, v0, v1] of rects) {
    const w = u1 - u0; if (w < 0.01) continue;
    const parts = [];
    if (v0 < WAIN) parts.push([v0, Math.min(v1, WAIN), M.panel, 1.2, 1.0]);
    if (v1 > WAIN) parts.push([Math.max(v0, WAIN), v1, wpMat, 0.9, 0.9]);
    for (const [pv0, pv1, mat, uw, uh] of parts) {
      const h = pv1 - pv0; if (h < 0.01) continue;
      const p = plane(mat, w, h, uw, uh);
      const uc = (u0 + u1) / 2, vc = y0 + (pv0 + pv1) / 2;
      if (horiz) p.position.set(uc, vc, fixed); else p.position.set(fixed, vc, uc);
      p.rotation.y = ry; p.receiveShadow = true; group.add(p);
    }
    // chair rail + skirting where the piece reaches them
    const inset = 0.02;
    const place = (yy, hh, dd) => {
      const uc = (u0 + u1) / 2, off = side === 'n' || side === 'w' ? inset + dd / 2 : -inset - dd / 2;
      const m = horiz ? mesh(geoBox, M.trim, uc, y0 + yy, fixed + off, w, hh, dd) : mesh(geoBox, M.trim, fixed + off, y0 + yy, uc, dd, hh, w);
      m.castShadow = false;
    };
    if (v0 <= WAIN && v1 >= WAIN) place(WAIN, 0.05, 0.04);
    if (v0 === 0) place(0.07, 0.14, 0.025);
    if (v1 >= H - 0.01) { const uc = (u0 + u1) / 2, off = side === 'n' || side === 'w' ? 0.06 : -0.06; const m = horiz ? mesh(geoBox, M.molding, uc, y0 + H - 0.06, fixed + off, w, 0.12, 0.12) : mesh(geoBox, M.molding, fixed + off, y0 + H - 0.06, uc, 0.12, 0.12, w); m.castShadow = false; }
  }
}

function floorRects(room) {
  if (!room.hole) return [[room.x0, room.x1, room.z0, room.z1]];
  const h = room.hole;
  return [[room.x0, h.x0, room.z0, room.z1], [h.x1, room.x1, room.z0, room.z1], [h.x0, h.x1, room.z0, h.z0], [h.x0, h.x1, h.z1, room.z1]];
}

function buildRoom(room) {
  const y0 = yOf(room.L);
  const wp = new THREE.MeshStandardMaterial({ map: T.wallpaper(...room.wall), roughness: 0.85 });
  const fm = M[room.floor];
  const uv = room.floor.startsWith('parquet') ? 3.2 : room.floor === 'marble' ? 4 : 2.4;
  for (const [x0, x1, z0, z1] of floorRects(room)) {
    const f = plane(fm, x1 - x0, z1 - z0, uv, uv); f.rotation.x = -Math.PI / 2; f.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2); f.receiveShadow = true; group.add(f);
    // the ceiling (for the hall, minus the stairwell above)
    const cr = room.id === 'hall' || room.hole ? null : 1;   // the landing's ceiling is whole; only its floor has the stairwell
    if (cr) { const c = plane(M.ceiling, x1 - x0, z1 - z0, 2, 2); c.rotation.x = Math.PI / 2; c.position.set((x0 + x1) / 2, y0 + CEIL, (z0 + z1) / 2); group.add(c); }
  }
  if (room.hole) { const c = plane(M.ceiling, room.x1 - room.x0, room.z1 - room.z0, 2, 2); c.rotation.x = Math.PI / 2; c.position.set((room.x0 + room.x1) / 2, y0 + CEIL, (room.z0 + room.z1) / 2); group.add(c); }
  if (room.id === 'hall') { // ceiling with the stairwell open above
    for (const [x0, x1, z0, z1] of [[-4, STAIRS.x0, -1, 8], [STAIRS.x1, 4, -1, 8], [STAIRS.x0, STAIRS.x1, 6, 8]]) { const c = plane(M.ceiling, x1 - x0, z1 - z0, 2, 2); c.rotation.x = Math.PI / 2; c.position.set((x0 + x1) / 2, CEIL, (z0 + z1) / 2); group.add(c); }
    // edge of the slab seen from below
    box(M.molding, 0, CEIL, -1 + 3.5, 0.02, 0.01, 0.01);
  }
  // holes per side
  const holes = { n: [], s: [], w: [], e: [] };
  for (const d of DOORS) {
    if (d[0] !== room.id && d[1] !== room.id) continue;
    const [, , x, z, w] = d;
    if (Math.abs(z - room.z0) < 0.01 && x > room.x0 && x < room.x1) holes.n.push({ c: x, w, b: 0, t: 2.25 });
    else if (Math.abs(z - room.z1) < 0.01 && x > room.x0 && x < room.x1) holes.s.push({ c: x, w, b: 0, t: 2.25 });
    else if (Math.abs(x - room.x0) < 0.01) holes.w.push({ c: z, w, b: 0, t: 2.25 });
    else if (Math.abs(x - room.x1) < 0.01) holes.e.push({ c: z, w, b: 0, t: 2.25 });
  }
  for (const wdw of room.windows || []) holes[wdw[0]].push({ c: wdw[1], w: wdw[2] || 1.2, b: 0.85, t: 2.55 });
  for (const door of room.extDoors || []) holes[door[0]].push({ c: door[1], w: door[2], b: 0, t: 2.5, locked: true });
  for (const s of ['n', 's', 'w', 'e']) roomSide(room, s, holes[s], wp);
  // collision for this room's walls (solid except door holes)
  for (const s of ['n', 's', 'w', 'e']) {
    const horiz = s === 'n' || s === 's';
    const a0 = horiz ? room.x0 : room.z0, a1 = horiz ? room.x1 : room.z1;
    const line = s === 'n' ? room.z0 : s === 's' ? room.z1 : s === 'w' ? room.x0 : room.x1;
    const gaps = holes[s].filter(h => h.b === 0 && !h.locked).map(h => [h.c - h.w / 2, h.c + h.w / 2]).sort((p, q) => p[0] - q[0]);
    let u = a0;
    const seg = (p, q) => { if (q - p < 0.01) return; if (horiz) colliders.push({ x0: p, x1: q, z0: line - HALF, z1: line + HALF, y0, y1: y0 + CEIL }); else colliders.push({ x0: line - HALF, x1: line + HALF, z0: p, z1: q, y0, y1: y0 + CEIL }); };
    for (const [g0, g1] of gaps) { seg(u, g0); u = g1; }
    seg(u, a1);
  }
  // windows: frame, sill, rain-streaked glass
  for (const wdw of room.windows || []) {
    const [s, c, w = 1.2] = wdw;
    const horiz = s === 'n' || s === 's';
    const line = s === 'n' ? room.z0 : s === 's' ? room.z1 : s === 'w' ? room.x0 : room.x1;
    const ry = horiz ? 0 : Math.PI / 2;
    const px = horiz ? c : line, pz = horiz ? line : c;
    const g = plane(M.glass, w, 1.7, w, 1.7); g.position.set(px, y0 + 1.7, pz); g.rotation.y = ry + (s === 's' || s === 'e' ? Math.PI : 0); group.add(g);
    windows.push(g);
    const inward = s === 'n' ? [0, 1] : s === 's' ? [0, -1] : s === 'w' ? [1, 0] : [-1, 0];
    const fx = px + inward[0] * 0.06, fz = pz + inward[1] * 0.06;
    box(M.molding, fx + inward[0] * 0.08, y0 + 0.8, fz + inward[1] * 0.08, horiz ? w + 0.2 : 0.22, 0.06, horiz ? 0.22 : w + 0.2);   // sill
    for (const sgn of [-1, 1]) box(M.molding, horiz ? fx + sgn * (w / 2 + 0.04) : fx, y0 + 0.85, horiz ? fz : fz + sgn * (w / 2 + 0.04), horiz ? 0.08 : 0.24, 1.72, horiz ? 0.24 : 0.08);
    box(M.molding, fx, y0 + 2.55, fz, horiz ? w + 0.16 : 0.24, 0.08, horiz ? 0.24 : w + 0.16);
    box(M.molding, fx, y0 + 1.68, fz, horiz ? w : 0.06, 0.04, horiz ? 0.06 : w);                                                      // transom bar
    box(M.molding, fx, y0 + 0.85, fz, horiz ? 0.04 : 0.06, 1.7, horiz ? 0.06 : 0.04);                                                 // mullion
    // heavy curtains either side
    const cur = M.velvet(room.curtain || 0x5a1a1a);
    for (const sgn of [-1, 1]) box(cur, horiz ? fx + sgn * (w / 2 + 0.3) + inward[0] * 0.1 : fx + inward[0] * 0.12, y0 + 0.02, horiz ? fz + inward[1] * 0.12 : fz + sgn * (w / 2 + 0.3), horiz ? 0.45 : 0.1, 2.9, horiz ? 0.1 : 0.45);
  }
}

// door frames (both faces) + an optional swinging leaf
function buildDoor(d) {
  const [a, b, x, z, w, hasPanel] = d;
  const ra = ROOMS.find(r => r.id === a);
  const y0 = yOf(ra.L);
  const alongX = (Math.abs(z - ra.z0) < 0.01 || Math.abs(z - ra.z1) < 0.01) && x > ra.x0 + 0.01 && x < ra.x1 - 0.01;   // wall runs along x
  const t = WALL_T + 0.06;
  for (const s of [-1, 1]) box(M.trim, alongX ? x + s * (w / 2 + 0.05) : x, y0, alongX ? z : z + s * (w / 2 + 0.05), alongX ? 0.1 : t, 2.32, alongX ? t : 0.1);
  box(M.trim, x, y0 + 2.25, z, alongX ? w + 0.2 : t, 0.12, alongX ? t : w + 0.2);
  if (!hasPanel) return;
  const pivot = new THREE.Group();
  const hx = alongX ? x - w / 2 : x, hz = alongX ? z : z - w / 2;
  pivot.position.set(hx, y0, hz);
  const leafMat = M.panelDoor || (M.panelDoor = new THREE.MeshStandardMaterial({ map: T.panel(20, 16), roughness: 0.5 }));
  const leaf = new THREE.Mesh(geoBox, leafMat);
  leaf.scale.set(alongX ? w - 0.04 : 0.05, 2.22, alongX ? 0.05 : w - 0.04);
  leaf.position.set(alongX ? (w - 0.04) / 2 : 0, 1.11, alongX ? 0 : (w - 0.04) / 2);
  leaf.castShadow = true; leaf.receiveShadow = true;
  const knob = new THREE.Mesh(new THREE.SphereGeometry(0.035, 12, 8), M.brass);
  knob.position.set(alongX ? w - 0.14 : 0.05, 1.0, alongX ? 0.05 : w - 0.14);
  const knob2 = knob.clone(); knob2.position.set(alongX ? w - 0.14 : -0.05, 1.0, alongX ? -0.05 : w - 0.14);
  pivot.add(leaf, knob, knob2); group.add(pivot); pivot.userData.dynamic = true;
  const col = { x0: alongX ? x - w / 2 : x - 0.04, x1: alongX ? x + w / 2 : x + 0.04, z0: alongX ? z - 0.04 : z - w / 2, z1: alongX ? z + 0.04 : z + w / 2, y0, y1: y0 + 2.2, off: false, door: true };
  colliders.push(col);
  // swing into the private room (never out into the hall or landing)
  const tgtId = ['corridor', 'hall'].includes(a) ? b : ['corridor', 'hall'].includes(b) ? a : b;
  const tr = ROOMS.find(r => r.id === tgtId);
  const sign = alongX ? Math.sign((tr.z0 + tr.z1) / 2 - z) : Math.sign((tr.x0 + tr.x1) / 2 - x);
  const door = { pivot, col, open: false, angle: 0, target: 0, x, z, L: ra.L, alongX, rooms: [a, b], w, sign };
  doorList.push(door);
  interactables.push({ kind: 'door', door, pos: new THREE.Vector3(x, y0 + 1.1, z), L: ra.L, label: () => door.open ? 'Close door' : 'Open door' });
}

// ---------- furniture ----------
function rug(x, y, z, w, d, t, ry = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), new THREE.MeshStandardMaterial({ map: t, roughness: 1, alphaTest: 0.4 }));
  m.rotation.x = -Math.PI / 2; m.rotation.z = ry; m.position.set(x, y + 0.006, z); m.receiveShadow = true; group.add(m);
}
function lampPoint(x, y, z, L, intensity = 9, color = 0xffc98a, dist = 9, flicker = 0, room = null) {
  lamps.push({ pos: new THREE.Vector3(x, y, z), L, intensity, color, dist, flicker, room });
}
function chandelier(x, z, L, room, drop = 0.7) {
  const y0 = yOf(L), top = y0 + CEIL;
  cyl(M.brass, x, top - drop, z, 0.012, 0.012, drop, 6);
  cyl(M.brass, x, top - drop - 0.25, z, 0.06, 0.12, 0.25, 12);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.45, 0.02, 8, 32), M.brass); ring.rotation.x = Math.PI / 2; ring.position.set(x, top - drop - 0.22, z); group.add(ring);
  for (let i = 0; i < 6; i++) {
    const a = i / 6 * Math.PI * 2, cx = x + Math.cos(a) * 0.45, cz = z + Math.sin(a) * 0.45;
    cyl(M.porcelain, cx, top - drop - 0.22, cz, 0.018, 0.018, 0.12, 8, false);
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), M.bulb); b.position.set(cx, top - drop - 0.06, cz); group.add(b);
  }
  lampPoint(x, top - drop - 0.15, z, L, 22, 0xffd2a0, 12, 0, room);
}
function tableLamp(x, y, z, L, room) {
  cyl(M.brass, x, y, z, 0.07, 0.05, 0.03, 12); cyl(M.brass, x, y + 0.03, z, 0.015, 0.015, 0.32, 8);
  const s = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.16, 0.2, 18, 1, true), M.shade); s.position.set(x, y + 0.42, z); group.add(s);
  lampPoint(x, y + 0.42, z, L, 3.2, 0xffbf7a, 4.5, 0, room);
}
function sconce(x, y, z, L, room) {
  const b = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), M.bulb); b.position.set(x, y, z); group.add(b);
  const s = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.1, 0.13, 14, 1, true), M.shade); s.position.set(x, y + 0.02, z); group.add(s);
  lampPoint(x, y, z, L, 2.6, 0xffc080, 4, 0, room);
}
function chair(x, y, z, ry, mat = M.wood, seat = 0x5a2020) {
  const sm = M.fabric(seat);
  box(mat, x, y + 0.42, z, 0.46, 0.06, 0.46, ry);
  const [sx, sz] = rot(x, z, ry, 0, 0); box(sm, sx, y + 0.47, sz, 0.42, 0.05, 0.42, ry);
  for (const [lx, lz] of [[-0.2, -0.2], [0.2, -0.2], [-0.2, 0.2], [0.2, 0.2]]) { const [px, pz] = rot(x, z, ry, lx, lz); box(mat, px, y, pz, 0.04, 0.42, 0.04, ry); }
  const [bx, bz] = rot(x, z, ry, 0, -0.21); box(mat, bx, y + 0.45, bz, 0.44, 0.55, 0.04, ry);
  collide(x, z, 0.46, 0.46, ry, y, y + 1);
}
function table(x, y, z, w, d, h, ry = 0, mat = M.wood, cloth = null) {
  box(mat, x, y + h - 0.05, z, w, 0.05, d, ry);
  for (const [lx, lz] of [[-w / 2 + 0.08, -d / 2 + 0.08], [w / 2 - 0.08, -d / 2 + 0.08], [-w / 2 + 0.08, d / 2 - 0.08], [w / 2 - 0.08, d / 2 - 0.08]]) { const [px, pz] = rot(x, z, ry, lx, lz); box(mat, px, y, pz, 0.07, h - 0.05, 0.07, ry); }
  if (cloth) box(M.fabric(cloth), x, y + h, z, w + 0.05, 0.005, d + 0.05, ry);
  collide(x, z, w, d, ry, y, y + h);
}
function desk(x, y, z, ry) {
  box(M.woodDark, x, y + 0.72, z, 1.6, 0.06, 0.8, ry, true);
  for (const lx of [-0.62, 0.62]) { const [px, pz] = rot(x, z, ry, lx, 0); box(M.woodDark, px, y, pz, 0.36, 0.72, 0.76, ry); }
  const [lx, lz] = rot(x, z, ry, 0, 0.0); box(M.fabric(0x1e3a22), lx, y + 0.78, lz, 1.0, 0.004, 0.5, ry); // leather inlay
}
function shelf(x, y, z, ry, w = 2, h = 2.4, s = 0) {
  const d = 0.38;
  const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; group.add(g);
  const add = (geoMat, px, py, pz, sx, sy, sz) => { const m = new THREE.Mesh(sizedBox(sx, sy, sz), geoMat); m.position.set(px, py, pz); m.castShadow = true; m.receiveShadow = true; g.add(m); };
  add(M.woodDark, 0, h / 2, -d / 2 + 0.01, w, h, 0.02);
  for (const sx of [-1, 1]) add(M.woodDark, sx * (w / 2 - 0.02), h / 2, 0, 0.04, h, d);
  const n = 5;
  for (let i = 0; i <= n; i++) add(M.woodDark, 0, 0.05 + i * (h - 0.1) / n, 0, w, 0.035, d);
  for (let i = 0; i < n; i++) {
    const t = T.books(s * 10 + i).clone(); t.needsUpdate = true; t.repeat.set(w / 2.4, 1); t.offset.x = i * 0.37;
    const bm = new THREE.MeshStandardMaterial({ map: t, roughness: 0.8 });
    const bh = (h - 0.1) / n - 0.06;
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.08, bh), bm); p.position.set(0, 0.07 + i * (h - 0.1) / n + bh / 2, d / 2 - 0.08); g.add(p);
    const top = new THREE.Mesh(geoBox, M.woodDark); // book block depth so shelves aren't hollow
    top.position.set(0, 0.07 + i * (h - 0.1) / n + bh / 2, -0.02); top.scale.set(w - 0.08, bh, d - 0.14); top.material = bm; g.add(top);
  }
  collide(x, z, w, d, ry, y, y + h);
}
function bed(x, y, z, ry, blanket, double = true) {
  const w = double ? 1.6 : 1.1, l = 2.1;
  const [cx, cz] = rot(x, z, ry, 0, l / 2);
  box(M.woodDark, cx, y + 0.18, cz, w + 0.08, 0.22, l, ry);
  rbox(M.whiteLinen, cx, y + 0.29, cz, w, 0.26, l - 0.06, ry, 0.08);
  const [bx, bz] = rot(x, z, ry, 0, l / 2 + 0.22);
  rbox(M.fabric(blanket), bx, y + 0.5, bz, w + 0.1, 0.1, l - 0.42, ry, 0.045);                              // duvet, draped over the sides
  const [fx2, fz2] = rot(x, z, ry, 0, 0.58); rbox(M.whiteLinen, fx2, y + 0.53, fz2, w + 0.04, 0.08, 0.32, ry, 0.04);   // folded sheet edge
  for (const lx of double ? [-0.38, 0.38] : [0]) { const [px, pz] = rot(x, z, ry, lx, 0.3); rbox(M.whiteLinen, px, y + 0.54, pz, 0.62, 0.16, 0.38, ry, 0.07); }
  const [hx, hz] = rot(x, z, ry, 0, 0.03); box(M.woodDark, hx, y, hz, w + 0.14, 1.25, 0.08, ry);
  const [fx, fz] = rot(x, z, ry, 0, l); box(M.woodDark, fx, y, fz, w + 0.14, 0.6, 0.06, ry);
  for (const s of [-1, 1]) for (const e of [0.03, l]) { const [px, pz] = rot(x, z, ry, s * (w / 2 + 0.05), e); cyl(M.woodDark, px, y, pz, 0.04, 0.035, e < 1 ? 1.35 : 0.7, 10); }
  collide(cx, cz, w + 0.14, l + 0.1, ry, y, y + 1.2);
}
function nightstand(x, y, z, ry, L, room) {
  box(M.wood, x, y, z, 0.48, 0.58, 0.42, ry, true);
  box(M.brass, ...rot(x, z, ry, 0, 0.215).slice(0, 1), y + 0.4, rot(x, z, ry, 0, 0.215)[1], 0.06, 0.02, 0.015, ry);
  tableLamp(x, y + 0.58, z, L, room);
}
function wardrobe(x, y, z, ry) {
  box(M.woodDark, x, y, z, 1.3, 2.15, 0.6, ry, true);
  const [fx, fz] = rot(x, z, ry, 0, 0.301);
  box(M.panel, fx, y + 0.08, fz, 1.24, 1.95, 0.005, ry);
  for (const s of [-0.06, 0.06]) { const [kx, kz] = rot(x, z, ry, s, 0.32); box(M.brass, kx, y + 1.05, kz, 0.02, 0.12, 0.02, ry); }
  box(M.woodDark, x, y + 2.15, z, 1.38, 0.08, 0.66, ry);
}
function sofa(x, y, z, ry, color, w = 2.0) {
  const m = M.velvet(color);
  rbox(m, x, y + 0.12, z, w, 0.3, 0.85, ry, 0.05);
  const [bx, bz] = rot(x, z, ry, 0, -0.33); rbox(m, bx, y + 0.12, bz, w, 0.8, 0.22, ry, 0.08);
  for (const s of [-1, 1]) { const [ax, az] = rot(x, z, ry, s * (w / 2 - 0.1), 0.02); rbox(m, ax, y + 0.12, az, 0.22, 0.56, 0.85, ry, 0.09); }
  const nC = Math.max(1, Math.round(w / 0.7));
  for (let i = 0; i < nC; i++) { const cw = (w - 0.44) / nC; const lx = -w / 2 + 0.22 + (i + 0.5) * cw; const [cx, cz] = rot(x, z, ry, lx, 0.06); rbox(m, cx, y + 0.41, cz, cw - 0.02, 0.15, 0.64, ry, 0.06);
    const [kx, kz] = rot(x, z, ry, lx, -0.19); const back = rbox(m, kx, y + 0.5, kz, cw - 0.04, 0.42, 0.14, ry, 0.06); back.rotation.x = 0; }
  for (const [lx, lz] of [[-w / 2 + 0.1, -0.35], [w / 2 - 0.1, -0.35], [-w / 2 + 0.1, 0.35], [w / 2 - 0.1, 0.35]]) { const [px, pz] = rot(x, z, ry, lx, lz); cyl(M.woodDark, px, y, pz, 0.025, 0.03, 0.12, 8); }
  collide(x, z, w, 0.85, ry, y, y + 0.9);
}
function armchair(x, y, z, ry, color) { sofa(x, y, z, ry, color, 0.95); }
function fireplace(x, y, z, ry, L, room) {
  const marble = M.marbleF || (M.marbleF = new THREE.MeshStandardMaterial({ map: T.marble(), roughness: 0.22 }));
  const wp = new THREE.MeshStandardMaterial({ map: T.wallpaper(...ROOMS.find(r => r.id === room).wall), roughness: 0.85 });
  box(wp, x, y, z, 1.9, CEIL, 0.4, ry);                                               // chimney breast, papered like the room
  const [hx, hz] = rot(x, z, ry, 0, 0.45); box(marble, hx, y, hz, 2.1, 0.06, 0.6, ry);  // hearth slab
  for (const s of [-1, 1]) { const [px, pz] = rot(x, z, ry, s * 0.72, 0.27); box(marble, px, y, pz, 0.26, 1.1, 0.16, ry, true); }   // pilasters
  const [lx, lz] = rot(x, z, ry, 0, 0.27); box(marble, lx, y + 0.85, lz, 1.2, 0.25, 0.16, ry);                                           // lintel
  const [mx, mz] = rot(x, z, ry, 0, 0.33); box(marble, mx, y + 1.1, mz, 1.85, 0.07, 0.34, ry);                                           // mantel shelf
  const [ix, iz] = rot(x, z, ry, 0, 0.26); box(M.black, ix, y + 0.06, iz, 1.18, 0.8, 0.1, ry);                                           // firebox
  collide(x, z, 2.1, 1.3, ry, y, y + 1.2);
  const [cx1, cz1] = rot(x, z, ry, -0.55, 0.36), [cx2, cz2] = rot(x, z, ry, 0.55, 0.36); candles(cx1, y + 1.14, cz1); candles(cx2, y + 1.14, cz2);
  const [kx, kz] = rot(x, z, ry, 0, 0.3); clockSmall(kx, y + 1.14, kz, ry);
  // fire: a couple of crossed glowing sprites + embers and logs
  const [fx, fz] = rot(x, z, ry, 0, 0.42);
  for (const lx of [-0.18, 0.18]) { const [lx2, lz2] = rot(fx, fz, ry, lx, 0); const log = cyl(M.woodDark, lx2, y + 0.1, lz2, 0.06, 0.06, 0.55, 8); log.rotation.z = Math.PI / 2; log.rotation.y = ry + 0.3 * lx; }
  const flames = [];
  for (let i = 0; i < 3; i++) {
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.55, 0.6), M.fire);
    f.position.set(fx, y + 0.42, fz); f.rotation.y = ry + i * Math.PI / 3; f.userData.dynamic = true; group.add(f); flames.push(f);
  }
  animated.push(t => { flames.forEach((f, i) => { const k = 0.8 + 0.25 * Math.sin(t * (9 + i * 3) + i) + 0.12 * Math.sin(t * 23 + i * 2); f.scale.set(1, k, 1); f.position.y = y + 0.38 + 0.25 * k * 0.5; }); });
  lampPoint(fx, y + 0.5, fz, L, 6, 0xff7a2a, 7, 1, room);
  fireplaces.push(new THREE.Vector3(fx, y + 0.4, fz));
}
const ART = { 1: ['rembrandt', 1.296], 2: ['haywain', 0.69], 3: ['napoleon', 1.668], 5: ['bierstadt', 0.598], 7: ['andrews', 0.579], 8: ['pearl', 1.184], 11: ['washington', 1.215], 12: ['wanderer', 1.28] };
const texLoader = new THREE.TextureLoader();
function clockSmall(x, y, z, ry) {   // a carriage clock on the mantel
  box(M.brass, x, y, z, 0.16, 0.2, 0.09, ry);
  const [fx, fz] = rot(x, z, ry, 0, 0.047); const f = new THREE.Mesh(new THREE.CircleGeometry(0.05, 20), M.porcelain); f.position.set(fx, y + 0.11, fz); f.rotation.y = ry; group.add(f);
}
function painting(x, y, z, ry, w, h, kind, s) {
  const art = ART[s];
  let map;
  if (art) { h = w * art[1]; map = texLoader.load(`art/${art[0]}.jpg`); map.colorSpace = THREE.SRGBColorSpace; map.anisotropy = 8; }
  else map = T.painting(kind, s);
  const gold = M.gilt || (M.gilt = new THREE.MeshStandardMaterial({ color: 0xb8913f, roughness: 0.35, metalness: 0.9 }));
  const F = 0.09;   // moulded gilt frame: four bevelled rails and a dark liner
  for (const [lx, ly, fw, fh] of [[0, h / 2 + F / 2, w + 2 * F, F], [0, -h / 2 - F / 2, w + 2 * F, F], [-w / 2 - F / 2, 0, F, h], [w / 2 + F / 2, 0, F, h]]) {
    const [px, pz] = rot(x, z, ry, lx, 0.045);
    const m = mesh(new RoundedBoxGeometry(fw, fh, 0.07, 2, 0.025), gold, px, y + ly, pz, 1, 1, 1, ry);
  }
  const [lx2, lz2] = rot(x, z, ry, 0, 0.02); mesh(sizedBox(w + 0.04, h + 0.04, 0.03), M.black, lx2, y, lz2, 1, 1, 1, ry, false);
  const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map, roughness: 0.42 }));
  const [px, pz] = rot(x, z, ry, 0, 0.04); p.position.set(px, y, pz); p.rotation.y = ry; p.receiveShadow = true; group.add(p);
  // brass picture light above
  const [bx, bz] = rot(x, z, ry, 0, 0.12); mesh(new THREE.CylinderGeometry(0.025, 0.025, Math.min(0.5, w * 0.6), 12).rotateZ(Math.PI / 2), M.brass, bx, y + h / 2 + F + 0.06, bz, 1, 1, 1, ry, false);
  const [gx, gz] = rot(x, z, ry, 0, 0.13); const g = new THREE.Mesh(new THREE.PlaneGeometry(Math.min(0.45, w * 0.55), 0.012), M.bulb); g.position.set(gx, y + h / 2 + F + 0.035, gz); g.rotation.y = ry; group.add(g);
}
function clock(x, y, z, ry) {
  box(M.woodDark, x, y, z, 0.55, 2.1, 0.35, ry, true);
  box(M.woodDark, x, y + 2.1, z, 0.62, 0.12, 0.4, ry);
  const [fx, fz] = rot(x, z, ry, 0, 0.18);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.19, 32), M.porcelain); face.position.set(fx, y + 1.72, fz); face.rotation.y = ry; group.add(face);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.2, 0.012, 8, 32), M.brass); ring.position.copy(face.position); ring.rotation.y = ry; group.add(ring);
  const hands = [];
  for (const [len, wdt] of [[0.11, 0.012], [0.16, 0.008]]) { const hnd = new THREE.Mesh(geoBox, M.black); hnd.scale.set(wdt, len, 0.004); hnd.geometry = geoBox; const p = new THREE.Group(); p.position.copy(face.position); p.rotation.y = ry; const [ox, oz] = [0, 0]; hnd.position.set(ox, len / 2, 0.005 + oz); p.add(hnd); p.userData.dynamic = true; group.add(p); hands.push(p); }
  const [gx, gz] = rot(x, z, ry, 0, 0.176);
  const glass = new THREE.Mesh(new THREE.PlaneGeometry(0.34, 0.9), new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.05, metalness: 0.5, transparent: true, opacity: 0.35 }));
  glass.position.set(gx, y + 0.95, gz); glass.rotation.y = ry; group.add(glass);
  const pend = new THREE.Group(); const [px, pz] = rot(x, z, ry, 0, 0.1); pend.position.set(px, y + 1.4, pz); pend.rotation.y = ry; pend.userData.dynamic = true; group.add(pend);
  const rodM = new THREE.Mesh(geoBox, M.brass); rodM.scale.set(0.012, 0.75, 0.012); rodM.position.y = -0.37; pend.add(rodM);
  const bob = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.015, 24), M.brass); bob.rotation.x = Math.PI / 2; bob.position.y = -0.76; pend.add(bob);
  animated.push((t, clockTime) => {
    pend.rotation.z = Math.sin(t * Math.PI) * 0.12;
    const mins = clockTime;                                       // minutes after midnight
    hands[0].rotation.z = -((mins / 60) % 12) / 12 * Math.PI * 2;
    hands[1].rotation.z = -(mins % 60) / 60 * Math.PI * 2;
  });
  clocks.push(new THREE.Vector3(x, y + 1.2, z));
}
function plant(x, y, z) {
  cyl(M.fabric(0x5a3020), x, y, z, 0.16, 0.2, 0.35, 14, true);
  for (let i = 0; i < 9; i++) {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), M.fabric(i % 2 ? 0x1e3a1a : 0x2a4a22));
    const a = i * 2.4; leaf.position.set(x + Math.cos(a) * 0.12, y + 0.5 + (i % 3) * 0.18, z + Math.sin(a) * 0.12); leaf.scale.set(1, 1.6, 0.5); leaf.rotation.y = a; leaf.castShadow = true; group.add(leaf);
  }
}
function candles(x, y, z) {
  cyl(M.brass, x, y, z, 0.07, 0.05, 0.03, 12); cyl(M.brass, x, y + 0.03, z, 0.015, 0.02, 0.24, 8);
  cyl(M.porcelain, x, y + 0.27, z, 0.02, 0.02, 0.12, 8);
  const f = new THREE.Mesh(new THREE.PlaneGeometry(0.05, 0.08), M.fire); f.position.set(x, y + 0.43, z); f.userData.dynamic = true; group.add(f);
  animated.push(t => { f.scale.y = 0.8 + 0.25 * Math.sin(t * 13 + x * 7); f.lookAt(camRef.position.x, f.position.y, camRef.position.z); });
}
function counter(x, y, z, w, ry) {
  box(M.woodLight, x, y, z, w, 0.88, 0.62, ry, true);
  const [tx, tz] = rot(x, z, ry, 0, 0); box(M.fabric(0x2a2a2a), tx, y + 0.88, tz, w + 0.02, 0.04, 0.64, ry);
  const n = Math.max(1, Math.round(w / 0.6));
  for (let i = 0; i < n; i++) { const lx = -w / 2 + (i + 0.5) * w / n; const [fx, fz] = rot(x, z, ry, lx, 0.312); box(M.panel, fx, y + 0.08, fz, w / n - 0.04, 0.72, 0.005, ry); const [kx, kz] = rot(x, z, ry, lx, 0.33); box(M.brass, kx, y + 0.7, kz, 0.1, 0.015, 0.015, ry); }
}
function stove(x, y, z, ry) {
  box(M.iron, x, y, z, 1.3, 0.9, 0.7, ry, true);
  const [tx, tz] = rot(x, z, ry, 0, 0); box(M.black, tx, y + 0.9, tz, 1.32, 0.03, 0.72, ry);
  for (const [lx, lz] of [[-0.35, -0.15], [0.35, -0.15], [-0.35, 0.18], [0.35, 0.18]]) { const [px, pz] = rot(x, z, ry, lx, lz); cyl(M.iron, px, y + 0.93, pz, 0.12, 0.12, 0.02, 20); }
  const [ox, oz] = rot(x, z, ry, 0, 0.36); box(M.chrome, ox, y + 0.55, oz, 0.9, 0.03, 0.03, ry);
  cyl(M.iron, ...rot(x, z, ry, 0.3, -0.25).slice(0, 1), y + 0.9, rot(x, z, ry, 0.3, -0.25)[1], 0.07, 0.07, CEIL - 0.9, 12);
  const [kx, kz] = rot(x, z, ry, -0.35, 0.18); const kettle = cyl(M.chrome, kx, y + 0.95, kz, 0.11, 0.08, 0.2, 18);
}
function bathtub(x, y, z, ry) {
  box(M.porcelain, x, y + 0.12, z, 1.7, 0.5, 0.75, ry, true);
  const [ix, iz] = rot(x, z, ry, 0, 0); box(new THREE.MeshStandardMaterial({ color: 0xb0c4cc, roughness: 0.05 }), ix, y + 0.5, iz, 1.5, 0.02, 0.58, ry);
  for (const [lx, lz] of [[-0.75, -0.3], [0.75, -0.3], [-0.75, 0.3], [0.75, 0.3]]) { const [px, pz] = rot(x, z, ry, lx, lz); cyl(M.brass, px, y, pz, 0.04, 0.06, 0.12, 8); }
}

// ---------- the house ----------
let windows, fireplaces, clocks, camRef;
export function build(scene, camera) {
  mats();
  group = new THREE.Group(); scene.add(group);
  colliders = []; anchors = {}; lamps = []; npcSpots = {}; animated = []; doorList = []; interactables = []; windows = []; fireplaces = []; clocks = [];
  camRef = camera;
  const R = id => ROOMS.find(r => r.id === id);
  // windows (exterior walls only) and the locked front / garden doors
  R('hall').windows = [['s', -2.6, 1.0], ['s', 2.6, 1.0]]; R('hall').extDoors = [['s', 0, 1.8]];
  R('study').windows = [['w', 1.8], ['w', 6.2], ['s', -8, 1.4]]; R('study').curtain = 0x4a1414;
  R('library').windows = [['w', -4]]; R('library').curtain = 0x1e2a3a;
  R('lounge').windows = [['e', 2], ['s', 8, 1.6]]; R('lounge').curtain = 0x3a2048;
  R('dining').windows = [['e', -2], ['e', -6]];
  R('kitchen').windows = [['n', -1.5, 1.0]]; R('kitchen').extDoors = [['n', 2.4, 1.0]];
  R('corridor').windows = [['s', 0, 1.2], ['n', 0, 1.2]];
  for (const id of ['master', 'roomW2', 'roomW3', 'bath']) R(id).windows = [['w', (R(id).z0 + R(id).z1) / 2, 1.1]];
  for (const id of ['roomE1', 'roomE2', 'roomE3', 'roomE4']) R(id).windows = [['e', (R(id).z0 + R(id).z1) / 2, 1.1]];
  R('master').windows.push(['s', -8, 1.2]);

  for (const r of ROOMS) buildRoom(r);
  for (const d of DOORS) buildDoor(d);
  // exterior doors: heavy, locked
  for (const [x, z, w, L, label] of [[0, 8, 1.8, 0, 'front'], [2.4, -8, 1.0, 0, 'garden']]) {
    const m = new THREE.MeshStandardMaterial({ map: T.panel(16, 12), roughness: 0.5 });
    box(m, x, 0, z + (z > 0 ? -0.04 : 0.04), w, 2.48, 0.08);
    box(M.brass, x + w / 2 - 0.15, 1.05, z + (z > 0 ? -0.1 : 0.1), 0.04, 0.2, 0.04);
    for (const s of [-1, 1]) box(M.trim, x + s * (w / 2 + 0.06), 0, z, 0.12, 2.6, 0.3);
    box(M.trim, x, 2.5, z, w + 0.24, 0.14, 0.3);
    interactables.push({ kind: 'locked', id: label, pos: new THREE.Vector3(x, 1.1, z + (z > 0 ? -0.3 : 0.3)), L, label: () => label === 'front' ? 'Front door' : 'Garden door' });
  }

  // ----- stairs: 20 steps with a red runner, balustrades both sides -----
  const S = STAIRS, n = 20, run = (S.zBottom - S.zTop) / n, rise = FLOOR_H / n;
  const runner = M.fabric(0x5a1414);
  for (let i = 0; i < n; i++) {
    const zc = S.zBottom - (i + 0.5) * run;
    box(M.woodDark, 0, 0, zc, S.x1 - S.x0, rise * (i + 1), run, 0);
    box(runner, 0, rise * (i + 1), zc, 1.3, 0.008, run - 0.02, 0);
  }
  for (const sx of [S.x0 - 0.06, S.x1 + 0.06]) {
    const len = Math.hypot(S.zBottom - S.zTop, FLOOR_H), ang = Math.atan2(FLOOR_H, S.zBottom - S.zTop);
    const rail = new THREE.Mesh(geoBox, M.woodDark); rail.scale.set(0.07, 0.07, len + 0.3);
    rail.position.set(sx, FLOOR_H / 2 + 0.95, (S.zBottom + S.zTop) / 2); rail.rotation.x = ang; rail.castShadow = true; group.add(rail);
    const str = new THREE.Mesh(geoBox, M.woodDark); str.scale.set(0.08, 0.35, len); str.position.set(sx, FLOOR_H / 2 + 0.08, (S.zBottom + S.zTop) / 2); str.rotation.x = ang; group.add(str);
    for (let i = 0; i <= n; i += 1) { const zc = S.zBottom - i * run, yb = rise * i; cyl(M.woodDark, sx, yb, zc, 0.018, 0.018, 0.95, 6); }
    cyl(M.woodDark, sx, 0, S.zBottom + 0.05, 0.07, 0.07, 1.15, 10);
  }
  // under the stairs: panelled side walls (on the ground floor the stairs are solid from the side)
  for (const sx of [S.x0 - 0.02, S.x1 + 0.02]) {
    const g = new THREE.BufferGeometry();
    const v = new Float32Array([sx, 0, S.zBottom, sx, 0, S.zTop, sx, FLOOR_H, S.zTop]);
    g.setAttribute('position', new THREE.BufferAttribute(v, 3)); g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array([0, 0, 4, 0, 4, 2.4]), 2)); g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: T.panel(22, 17), roughness: 0.55, side: THREE.DoubleSide })); m.receiveShadow = true; group.add(m);
  }
  // the solid mass of the staircase blocks the camera (not the walker, who uses the ramp)
  colliders.push({ x0: S.x0 - 0.1, x1: S.x1 + 0.1, z0: S.zTop, z1: S.zBottom, y0: 0, y1: FLOOR_H - 0.3, camOnly: true });
  // upstairs: railings round the stairwell
  for (const [x0, x1, z0, z1] of [[S.x0 - 0.05, S.x0 + 0.05, S.zTop, S.zBottom], [S.x1 - 0.05, S.x1 + 0.05, S.zTop, S.zBottom], [S.x0, S.x1, S.zBottom - 0.05, S.zBottom + 0.05]]) {
    const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
    box(M.woodDark, cx, FLOOR_H + 0.95, cz, w + 0.02, 0.07, d + 0.02);
    box(M.woodDark, cx, FLOOR_H, cz, w, 0.1, d);
    const len = Math.max(w, d), cnt = Math.round(len / 0.14);
    for (let i = 0; i <= cnt; i++) { const t = i / cnt; cyl(M.woodDark, w > d ? x0 + t * w : cx, FLOOR_H + 0.1, w > d ? cz : z0 + t * d, 0.016, 0.016, 0.85, 6); }
    colliders.push({ x0, x1, z0, z1, y0: FLOOR_H, y1: FLOOR_H + 1.1 });
  }
  // slab edge round the stairwell (seen from the hall)
  box(M.molding, S.x0 - 0.03, FLOOR_H - 0.25, (S.zTop + S.zBottom) / 2, 0.06, 0.25, S.zBottom - S.zTop);
  box(M.molding, S.x1 + 0.03, FLOOR_H - 0.25, (S.zTop + S.zBottom) / 2, 0.06, 0.25, S.zBottom - S.zTop);
  box(M.molding, 0, FLOOR_H - 0.25, S.zBottom + 0.03, S.x1 - S.x0 + 0.12, 0.25, 0.06);

  furnish();
  mergeStatic();
  buildNav();
  return api;
}

// Thousands of little boxes cost a draw call each: bake everything that never moves into one mesh per material.
const _mp = new THREE.Vector3();
export const roomMeshes = {};
function mergeStatic() {
  group.updateMatrixWorld(true);
  const buckets = new Map(), victims = [];
  group.traverse(o => {
    if (!o.isMesh) return;
    for (let p = o; p && p !== group; p = p.parent) if (p.userData.dynamic) return;
    if (o.material.transparent || !o.geometry.index) return;
    // bucket per room as well as per material, so rooms out of view (or on the other floor) can be skipped
    o.getWorldPosition(_mp);
    // which floor by storey height (a ground-floor ceiling or painting is high up but still downstairs)
    const lvl = _mp.y < FLOOR_H - 0.05 ? 0 : 1;
    const rm = roomAt(_mp.x, _mp.z, lvl * FLOOR_H + 0.5);
    const key = rm.id + '|' + o.material.uuid + (o.castShadow ? 's' : 'n');
    if (!buckets.has(key)) buckets.set(key, { mat: o.material, cast: o.castShadow, geos: [], room: rm.id });
    const g = o.geometry.clone().applyMatrix4(o.matrixWorld);
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    if (!g.attributes.uv) return;
    buckets.get(key).geos.push(g); victims.push(o);
  });
  for (const o of victims) o.parent.remove(o);
  for (const { mat, cast, geos, room } of buckets.values()) {
    const merged = mergeGeometries(geos, false); if (!merged) continue;
    merged.computeBoundingSphere();
    const m = new THREE.Mesh(merged, mat); m.castShadow = cast; m.receiveShadow = true; m.matrixAutoUpdate = false;
    group.add(m); (roomMeshes[room] ||= []).push(m);
  }
  // shelves are groups of children; drop the empty husks
  const empty = []; group.traverse(o => { if (o.isGroup && o !== group && o.children.length === 0) empty.push(o); }); for (const e of empty) e.parent.remove(e);
}

// ---------- contents of every room ----------
function A(id, room, x, y, z, label, extra = {}) { anchors[id] = { id, room, pos: new THREE.Vector3(x, y, z), label, ...extra }; }
function spot(room, x, z, ry, pose = 'stand', L = 0) { (npcSpots[room] ||= []).push({ x, z, ry, pose, y: yOf(L) }); }
function furnish() {
  const U = FLOOR_H;
  // ===== Grand Hall =====
  rug(0, 0, 7.2, 2.4, 1.4, T.rug(0, 55, 22));
  rug(-2.6, 0, 3, 1.8, 4.5, T.rug(355, 45, 18, 1), 0);
  rug(2.6, 0, 3, 1.8, 4.5, T.rug(355, 45, 18, 1), 0);
  clock(-3.68, 0, 1.0, Math.PI / 2); A('clock', 'hall', -3.5, 1.4, 1.0, 'Grandfather clock');
  table(3.65, 0, 6.2, 1.2, 0.45, 0.85, -Math.PI / 2, M.woodDark); A('guestbook', 'hall', 3.55, 0.92, 6.2, 'Guest book');
  { const g = box(M.paper, 3.6, 0.85, 6.2, 0.28, 0.03, 0.36, 0); g.castShadow = false; }
  candles(3.65, 0.85, 5.75);
  cyl(M.brass, -3.4, 0, 7.4, 0.02, 0.02, 1.8, 8); for (let i = 0; i < 4; i++) { const a = i * Math.PI / 2; cyl(M.brass, -3.4 + Math.cos(a) * 0.12, 1.65, 7.4 + Math.sin(a) * 0.12, 0.012, 0.012, 0.12, 6); } A('coats', 'hall', -3.4, 1.2, 7.4, 'Coat stand'); collide(-3.4, 7.4, 0.4, 0.4, 0, 0, 1.9);
  cyl(M.brass, 3.3, 0, 7.5, 0.13, 0.15, 0.55, 18, true); A('umbrella', 'hall', 3.3, 0.6, 7.5, 'Umbrella stand');
  plant(-3.5, 0, -0.6); plant(3.5, 0, -0.6);
  painting(-3.9, 2.2, 4.8, Math.PI / 2, 0.9, 1.15, 'portrait', 1); painting(3.9, 2.3, 3.0, -Math.PI / 2, 1.2, 0.9, 'landscape', 2);
  for (const z of [2.5, 6.6]) { sconce(-3.85, 2.1, z, 0, 'hall'); sconce(3.85, 2.1, z, 0, 'hall'); }
  // a great chandelier hanging through the stairwell
  { const y = FLOOR_H + CEIL; cyl(M.brass, 0, y - 1.6, 2.5, 0.012, 0.012, 1.6, 6); for (const r of [0.55, 0.35]) { const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.022, 8, 40), M.brass); ring.rotation.x = Math.PI / 2; ring.position.set(0, y - 1.8 - (0.55 - r), 2.5); group.add(ring); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; const b = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), M.bulb); b.position.set(Math.cos(a) * r, y - 1.68 - (0.55 - r), 2.5 + Math.sin(a) * r); group.add(b); } } lampPoint(0, y - 1.8, 2.5, 1, 30, 0xffd2a0, 14, 0, 'hall'); lampPoint(0, 2.6, 4.5, 0, 14, 0xffd2a0, 10, 0, 'hall'); }
  spot('hall', -2.4, 5.5, Math.PI * 0.8); spot('hall', 2.3, 1.6, -Math.PI * 0.6); spot('hall', -3.0, 1.0, -Math.PI / 2); spot('hall', 2.6, 7.35, 0);

  // ===== Study (crime scene) =====
  rug(-8.3, 0, 4, 4.2, 3.0, T.rug(5, 60, 22));
  desk(-8.6, 0, 3.2, 0); A('desk', 'study', -8.6, 0.85, 3.2, 'Desk');
  chair(-8.6, 0, 2.55, 0, M.woodDark, 0x3a1a10);
  { const ch = chair; } // the visitor chair lies tipped over near the body — see main.js scene dressing
  tableLamp(-9.25, 0.75, 3.15, 0, 'study');
  shelf(-6, 0, 0.3, 0, 3.0, 2.6, 1); shelf(-10.2, 0, 0.3, 0, 3.0, 2.6, 2);
  fireplace(-11.8, 0, 4, Math.PI / 2, 0, 'study'); A('fireplace', 'study', -11.2, 0.5, 4, 'Fireplace');
  armchair(-10.4, 0, 5.8, Math.PI * 0.75, 0x3a1a14); armchair(-10.4, 0, 2.2, Math.PI * 0.25, 0x3a1a14);
  painting(-4.1, 2.1, 6.2, -Math.PI / 2, 0.8, 1.0, 'portrait', 3);
  A('safe', 'study', -4.25, 1.6, 1.5, 'Wall safe'); box(M.iron, -4.13, 1.35, 1.5, 0.06, 0.5, 0.5);
  cyl(M.brass, -4.08, 1.6, 1.5, 0.04, 0.04, 0.02, 16);
  A('window_study', 'study', -11.7, 1.4, 6.2, 'Window');
  A('door_thread', 'study', -4.25, 1.0, 4.75, 'Study door hinge');
  A('drinks', 'study', -5.0, 0.95, 7.5, 'Drinks trolley'); table(-5.0, 0, 7.5, 0.8, 0.45, 0.8, 0, M.brass);
  for (let i = 0; i < 3; i++) cyl(new THREE.MeshStandardMaterial({ color: [0x5a2a10, 0x2a3a10, 0x6a5a20][i], roughness: 0.05, transparent: true, opacity: 0.8 }), -5.25 + i * 0.25, 0.8, 7.5, 0.05, 0.04, 0.28, 12);
  chandelier(-8, 4.5, 0, 'study', 0.6);
  spot('study', -6.2, 5.6, -Math.PI * 0.7);

  // ===== Library =====
  for (const [x, z, ry, w] of [[-6.2, -7.75, 0, 3.4], [-10, -7.75, 0, 3.6], [-11.75, -5.5, Math.PI / 2, 3.0], [-11.75, -1.8, Math.PI / 2, 2.6], [-4.3, -5, -Math.PI / 2, 3.6]]) shelf(x, 0, z, ry, w, 2.8, Math.round(x * z));
  rug(-8, 0, -3.8, 3.6, 2.6, T.rug(210, 35, 20, 1));
  armchair(-9, 0, -3.0, Math.PI * 0.85, 0x1e2a3a); armchair(-7, 0, -3.0, -Math.PI * 0.85, 0x1e2a3a);
  table(-8, 0, -4.2, 0.9, 0.6, 0.55, 0, M.woodDark); tableLamp(-8.2, 0.55, -4.2, 0, 'library');
  A('library_table', 'library', -8, 0.6, -4.2, 'Reading table');
  { const gl = new THREE.Mesh(new THREE.SphereGeometry(0.28, 24, 16), new THREE.MeshStandardMaterial({ map: T.painting('landscape', 9), roughness: 0.4 })); gl.position.set(-5.4, 1.05, -1.2); group.add(gl); cyl(M.woodDark, -5.4, 0, -1.2, 0.2, 0.05, 0.75, 12, true); }
  A('globe', 'library', -5.4, 1.0, -1.2, 'Globe');
  A('bookshelf', 'library', -11.4, 1.2, -5.5, 'Bookshelf');
  chandelier(-8, -4, 0, 'library', 0.6);
  spot('library', -8.9, -2.8, Math.PI * 0.85, 'sit'); spot('library', -6.0, -5.8, Math.PI * 0.3); spot('library', -11.0, -5.2, -Math.PI / 2); npcSpots.library[npcSpots.library.length - 1].act = 'reach'; spot('library', -7.2, -7.0, Math.PI); npcSpots.library[npcSpots.library.length - 1].act = 'reach';

  // ===== Lounge =====
  rug(8, 0, 4.4, 4.4, 3.2, T.rug(280, 30, 22));
  sofa(8, 0, 2.6, 0, 0x4a2a5a, 2.3); sofa(8, 0, 6.4, Math.PI, 0x4a2a5a, 2.3); armchair(5.8, 0, 4.4, Math.PI / 2, 0x6a3a2a);
  table(8, 0, 4.5, 1.3, 0.7, 0.45, 0, M.woodDark); A('coffee_table', 'lounge', 8, 0.5, 4.5, 'Coffee table');
  fireplace(11.8, 0, 4.4, -Math.PI / 2, 0, 'lounge');
  // grand piano (simplified): body, lid, legs, bench
  { const px = 10.4, pz = 1.3; box(M.black, px, 0.62, pz, 1.5, 0.3, 1.4, 0, true); const lid = box(M.black, px - 0.2, 0.92, pz - 0.15, 1.4, 0.02, 1.3, 0); lid.rotation.x = -0.5; lid.position.y = 1.25; for (const [lx, lz] of [[-0.6, -0.55], [0.6, -0.55], [0, 0.6]]) cyl(M.black, px + lx, 0, pz + lz, 0.05, 0.04, 0.62, 10); box(M.porcelain, px, 0.78, pz + 0.72, 1.2, 0.03, 0.16); box(M.black, px, 0, pz + 1.25, 0.8, 0.5, 0.35, 0, true); }
  A('piano', 'lounge', 10.4, 1.0, 2.0, 'Piano');
  { cyl(M.woodDark, 5.0, 0, 7.4, 0.25, 0.25, 0.8, 4, true); cyl(M.black, 5.0, 0.8, 7.4, 0.18, 0.18, 0.02, 24); const horn = new THREE.Mesh(new THREE.ConeGeometry(0.25, 0.5, 20, 1, true), M.brass); horn.position.set(5.0, 1.1, 7.2); horn.rotation.x = -1.0; group.add(horn); }
  A('gramophone', 'lounge', 5.0, 1.0, 7.4, 'Gramophone');
  box(M.woodDark, 11.6, 0, 7.3, 0.6, 1.2, 1.0, 0, true); A('cabinet', 'lounge', 11.4, 1.2, 7.3, 'Drinks cabinet');
  for (let i = 0; i < 4; i++) cyl(new THREE.MeshStandardMaterial({ color: [0x6a3a10, 0x1a3a1a, 0x7a6a30, 0x3a1010][i], roughness: 0.05 }), 11.55, 1.2, 6.95 + i * 0.22, 0.045, 0.035, 0.3, 12);
  painting(4.1, 2.2, 1.6, Math.PI / 2, 1.1, 0.8, 'landscape', 5);
  chandelier(8, 4.4, 0, 'lounge', 0.6);
  spot('lounge', 7.4, 2.6, 0, 'sit'); spot('lounge', 8.7, 6.4, Math.PI, 'sit'); spot('lounge', 9.9, 3.75, Math.PI * 0.85); spot('lounge', 5.8, 4.4, Math.PI / 2, 'sit'); spot('lounge', 8.0, 7.4, 0); spot('lounge', 10.5, 4.4, Math.PI / 2);

  // ===== Dining room =====
  rug(8, 0, -4, 5.4, 2.8, T.rug(15, 50, 20));
  table(8, 0, -4, 4.2, 1.2, 0.78, 0, M.woodDark, 0xb9b1a0);
  for (let i = 0; i < 4; i++) { chair(6.45 + i * 1.03, 0, -4.95, 0, M.woodDark, 0x6a2020); chair(6.45 + i * 1.03, 0, -3.05, Math.PI, M.woodDark, 0x6a2020); }
  chair(5.55, 0, -4, Math.PI / 2, M.woodDark, 0x6a2020); chair(10.45, 0, -4, -Math.PI / 2, M.woodDark, 0x6a2020);
  for (const x of [7, 9]) candles(x, 0.78, -4);
  for (let i = 0; i < 8; i++) { const x = 6.45 + (i % 4) * 1.03, z = i < 4 ? -4.4 : -3.6; cyl(M.porcelain, x, 0.785, z, 0.12, 0.12, 0.012, 20); cyl(new THREE.MeshStandardMaterial({ color: 0xdde8ee, roughness: 0.02, transparent: true, opacity: 0.35 }), x + 0.18, 0.785, z + (i < 4 ? -0.12 : 0.12), 0.03, 0.035, 0.16, 10); }
  A('table_settings', 'dining', 8, 0.9, -4, 'Dinner table');
  box(M.woodDark, 8, 0, -7.65, 2.4, 0.95, 0.5, 0, true); A('sideboard', 'dining', 8, 1.0, -7.4, 'Sideboard');
  candles(7.2, 0.95, -7.65); candles(8.8, 0.95, -7.65);
  painting(8, 2.2, -7.92, 0, 1.6, 1.0, 'landscape', 7); painting(4.1, 2.2, -2, Math.PI / 2, 0.8, 1.0, 'portrait', 8);
  chandelier(8, -4, 0, 'dining', 0.55);
  spot('dining', 6.45, -4.95, 0, 'sit'); spot('dining', 9.5, -3.05, Math.PI, 'sit'); spot('dining', 11.2, -1.2, -Math.PI * 0.7); spot('dining', 11.3, -5.8, Math.PI / 2);

  // ===== Kitchen =====
  counter(-1.3, 0, -7.65, 3.2, 0); stove(2.2, 0, -7.5, 0);
  counter(-3.65, 0, -4.6, 3.6, Math.PI / 2);
  box(M.porcelain, -3.62, 0.88, -3.6, 0.5, 0.12, 0.7, 0); A('sink', 'kitchen', -3.4, 1.0, -3.6, 'Sink');
  table(0.6, 0, -4.2, 1.8, 0.9, 0.86, 0, M.woodLight); A('knife_block', 'kitchen', 1.2, 0.95, -4.2, 'Knife block'); box(M.woodDark, 1.25, 0.86, -4.3, 0.18, 0.22, 0.12, 0);
  for (let i = 0; i < 4; i++) box(M.chrome, 1.2 + i * 0.04, 1.06, -4.3, 0.012, 0.1, 0.03, 0);
  box(M.porcelain, 3.55, 0, -2.0, 0.75, 1.75, 0.7, 0, true); A('icebox', 'kitchen', 3.2, 1.2, -2.0, 'Icebox');
  // butler's pantry corner: little desk with the household log
  // butler's desk against the hall wall, clear of the kitchen doorway
  table(-0.4, 0, -1.4, 1.0, 0.55, 0.76, 0, M.wood); chair(-0.4, 0, -2.0, 0, M.wood, 0x3a3a3a); A('butler_log', 'kitchen', -0.4, 0.85, -1.45, "Butler's household log");
  { const g = box(M.paper, -0.4, 0.76, -1.4, 0.3, 0.025, 0.4, 0); g.castShadow = false; }
  A('butler_corner', 'kitchen', -3.4, 1.0, -1.6, "Butler's pantry shelf"); box(M.wood, -3.75, 1.2, -1.6, 0.35, 0.03, 0.9, 0);
  for (const x of [-2.4, 0, 2.4]) { cyl(M.brass, x, CEIL - 0.6, -4.5, 0.01, 0.01, 0.6, 6); const sh = new THREE.Mesh(new THREE.ConeGeometry(0.22, 0.2, 20, 1, true), M.shade); sh.position.set(x, CEIL - 0.68, -4.5); group.add(sh); }
  lampPoint(0, CEIL - 0.8, -4.5, 0, 16, 0xffe0b8, 9, 0, 'kitchen');
  spot('kitchen', -1.6, -5.6, Math.PI * 0.9); spot('kitchen', 1.2, -3.2, Math.PI); spot('kitchen', -1.0, -6.9, Math.PI); npcSpots.kitchen[npcSpots.kitchen.length - 1].act = 'reach';

  // ===== Upstairs landing =====
  rug(-2.6, U, 0, 1.3, 12, T.rug(355, 45, 18, 1)); rug(2.6, U, 0, 1.3, 12, T.rug(355, 45, 18, 1)); rug(0, U, 7, 6, 1.6, T.rug(355, 45, 18, 1));
  table(0, U, -7.6, 1.3, 0.45, 0.85, 0, M.woodDark); candles(-0.3, U + 0.85, -7.6); plant(3.4, U, 7.4); plant(-3.4, U, 7.4);
  painting(-3.9, U + 2.1, -6.9, Math.PI / 2, 0.8, 1.0, 'portrait', 11); painting(3.9, U + 2.1, -7.0, -Math.PI / 2, 0.8, 1.0, 'portrait', 12);
  for (const z of [-4, 0, 4]) { sconce(-3.85, U + 2.1, z, 1, 'corridor'); sconce(3.85, U + 2.1, z, 1, 'corridor'); }
  lampPoint(0, U + 3, 6.8, 1, 8, 0xffd2a0, 8, 0, 'corridor'); lampPoint(0, U + 3, -4.5, 1, 9, 0xffd2a0, 9, 0, 'corridor');
  A('landing_table', 'corridor', 0, U + 0.9, -7.6, 'Hall table'); A('laundry', 'corridor', 3.5, U + 0.6, -7.5, 'Laundry chute'); box(M.woodDark, 3.6, U, -7.55, 0.6, 0.9, 0.6, 0, true);
  spot('corridor', -2.6, 3, -Math.PI / 2, 'stand', 1); spot('corridor', 0, 7.4, 0, 'stand', 1); spot('corridor', 0.4, -6.9, Math.PI, 'stand', 1);

  // ===== Bedrooms =====
  const bedroom = (id, blanket, west) => {
    const r = ROOMS.find(q => q.id === id), y = U, cz = (r.z0 + r.z1) / 2;
    const bx = west ? -8.6 : 8.6;
    bed(bx, y, r.z0 + 0.05, 0, blanket);                                // head against the north wall
    nightstand(bx - 1.15, y, r.z0 + 0.3, 0, 1, id); nightstand(bx + 1.15, y, r.z0 + 0.3, 0, 1, id);
    wardrobe(west ? -5.0 : 5.0, y, r.z0 + 0.35, 0);
    table(west ? -11.35 : 11.35, y, cz + 0.9, 0.6, 1.1, 0.76, 0, M.wood); chair(west ? -10.8 : 10.8, y, cz + 0.9, west ? -Math.PI / 2 : Math.PI / 2, M.wood, 0x3a3020);
    box(M.woodDark, bx, y, r.z1 - 0.55, 0.9, 0.48, 0.5, 0, true);       // luggage trunk at the foot of the bed... placed by the south wall
    rug(bx, y, cz + 0.6, 2.6, 1.8, T.rug((blanket >> 16) % 360, 40, 22));
    lampPoint(bx, y + 3.0, cz, 1, 7, 0xffd2a0, 7, 0, id);
    A(id + '_nightstand', id, bx - 1.15, y + 0.65, r.z0 + 0.3, 'Nightstand');
    A(id + '_desk', id, west ? -11.35 : 11.35, y + 0.8, cz + 0.9, 'Writing desk');
    A(id + '_wardrobe', id, west ? -5.0 : 5.0, y + 1.2, r.z0 + 0.7, 'Wardrobe');
    A(id + '_trunk', id, bx, y + 0.5, r.z1 - 0.55, 'Luggage');
    A(id + '_bed', id, bx + 0.9, y + 0.6, r.z0 + 1.2, 'Bed');
    spot(id, west ? -6.3 : 6.3, cz + 0.8, west ? -Math.PI / 2 : Math.PI / 2, 'stand', 1);
    spot(id, west ? -11.2 : 11.2, cz - 0.6, west ? -Math.PI / 2 : Math.PI / 2, 'stand', 1);   // looking out at the storm
  };
  bedroom('master', 0x3a1a2a, true); bedroom('roomW2', 0x2a4a3a, true); bedroom('roomW3', 0x6a4a2a, true);
  bedroom('roomE1', 0x5a3a6a, false); bedroom('roomE2', 0x2a3a5a, false); bedroom('roomE3', 0x6a2a3a, false); bedroom('roomE4', 0x4a4a2a, false);
  // master: a safe-box and a diary
  A('diary', 'master', -10.0, U + 0.65, 4.35, 'Diary');
  // ===== Bathroom =====
  bathtub(-10.9, U, -6, Math.PI / 2);
  box(M.porcelain, -6.0, U + 0.7, -7.7, 0.6, 0.18, 0.4, 0); cyl(M.porcelain, -6.0, U, -7.7, 0.1, 0.14, 0.7, 12, true);
  box(M.mirror, -6.0, U + 1.2, -7.88, 0.6, 0.8, 0.02, 0); A('bath_cabinet', 'bath', -6.0, U + 1.4, -7.6, 'Medicine cabinet');
  box(M.porcelain, -7.6, U, -7.6, 0.42, 0.45, 0.6, 0, true); box(M.porcelain, -7.6, U + 0.45, -7.82, 0.45, 0.5, 0.18, 0);
  lampPoint(-8, U + 3, -6, 1, 8, 0xfff0e0, 7, 0, 'bath');
}

// ---------- queries ----------
const inRect = (x, z, r, m = 0) => x > r.x0 + m && x < r.x1 - m && z > r.z0 + m && z < r.z1 - m;
function rampY(z) { return FLOOR_H * (STAIRS.zBottom - z) / (STAIRS.zBottom - STAIRS.zTop); }
export function floorAt(x, z, prevY) {
  const c = [];
  if (inRect(x, z, EXTERIOR)) {
    const onStairs = x > STAIRS.x0 && x < STAIRS.x1 && z > STAIRS.zTop - 0.02 && z < STAIRS.zBottom + 0.02;
    if (onStairs) c.push(Math.max(0, Math.min(FLOOR_H, rampY(z))));
    else c.push(0);
    const hole = ROOMS[6].hole;
    if (!(x > hole.x0 && x < hole.x1 && z > hole.z0 && z < hole.z1)) c.push(FLOOR_H);
  }
  let best = null, bd = 0.5;
  for (const y of c) { const d = Math.abs(y - prevY); if (d < bd) { bd = d; best = y; } }
  return best;
}
export function roomAt(x, z, y) {
  const L = y > FLOOR_H * 0.55 ? 1 : 0;
  return ROOMS.find(r => r.L === L && inRect(x, z, r)) || (L === 1 ? ROOMS.find(r => r.id === 'corridor') : ROOMS.find(r => r.id === 'hall'));
}
// circle-vs-box push out (y range must overlap the body)
export const dynamic = [];   // moving bodies (the suspects): { x, z, r, y }
export function collideCircle(p, y, rad, skip) {
  for (let it = 0; it < 3; it++) {
  for (const c of dynamic) {   // people are solid: slide round them
    if (c.id === skip || Math.abs(c.y - y) > 1.2) continue;
    const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz), m = rad + c.r;
    if (d < m && d > 1e-6) { p.x = c.x + dx / d * m; p.z = c.z + dz / d * m; }
  }
  for (const b of colliders) {
    if (b.off || b.camOnly || y + 1.6 < b.y0 || y + 0.3 > b.y1) continue;
    if (p.x < b.x0 - rad || p.x > b.x1 + rad || p.z < b.z0 - rad || p.z > b.z1 + rad) continue;
    if (b.obb) {   // rotated furniture: solve in the box's own frame
      const o = b.obb, dx = p.x - o.cx, dz = p.z - o.cz;
      const lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c;
      const qx = Math.max(-o.hw, Math.min(lx, o.hw)), qz = Math.max(-o.hd, Math.min(lz, o.hd));
      let ex = lx - qx, ez = lz - qz, d2 = ex * ex + ez * ez;
      if (d2 >= rad * rad) continue;
      let nx, nz;
      if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (rad - d) / d; nx = lx + ex * k; nz = lz + ez * k; }
      else { const l = lx + o.hw, r = o.hw - lx, n = lz + o.hd, sF = o.hd - lz, m = Math.min(l, r, n, sF); nx = m === l ? -o.hw - rad : m === r ? o.hw + rad : lx; nz = m === n ? -o.hd - rad : m === sF ? o.hd + rad : lz; }
      p.x = o.cx + nx * o.c + nz * o.s; p.z = o.cz - nx * o.s + nz * o.c;
      continue;
    }
    const cx = Math.max(b.x0, Math.min(p.x, b.x1)), cz = Math.max(b.z0, Math.min(p.z, b.z1));
    const dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz;
    if (d2 >= rad * rad) continue;
    if (d2 > 1e-9) { const d = Math.sqrt(d2), k = (rad - d) / d; p.x += dx * k; p.z += dz * k; }
    else { // centre inside the box: leave by the nearest side
      const l = p.x - b.x0, r = b.x1 - p.x, n = p.z - b.z0, s = b.z1 - p.z, m = Math.min(l, r, n, s);
      if (m === l) p.x = b.x0 - rad; else if (m === r) p.x = b.x1 + rad; else if (m === n) p.z = b.z0 - rad; else p.z = b.z1 + rad;
    }
  }
  }
}
// how far the camera can pull back from `from` toward `dir` before hitting a wall/floor/ceiling
const _inv = new THREE.Vector3();
export function rayDistance(from, dir, maxD, y) {
  let best = maxD;
  for (const b of colliders) {
    if (b.off || b.y1 - b.y0 < 1.5) continue;                       // only walls / tall furniture block the lens
    if (from.y < b.y0 - 0.5 || from.y > b.y1 + 2.5) continue;
    let t0 = 0, t1 = best;
    for (const [o, d, lo, hi] of [[from.x, dir.x, b.x0 - 0.12, b.x1 + 0.12], [from.y, dir.y, b.y0, b.y1], [from.z, dir.z, b.z0 - 0.12, b.z1 + 0.12]]) {
      if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) { t0 = 1; t1 = 0; break; } continue; }
      let a = (lo - o) / d, c = (hi - o) / d; if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, c); if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 > 0.05) best = Math.min(best, t0);
  }
  return best;
}

let flash = 0;
export function update(t, dt, clockMinutes, lightning) {
  for (const f of animated) f(t, clockMinutes);
  for (const d of doorList) {
    d.angle += (d.target - d.angle) * Math.min(1, dt * 5);
    d.pivot.rotation.y = d.alongX ? -d.sign * d.angle : d.sign * d.angle;
    const L = d.w - 0.04, hx = d.pivot.position.x, hz = d.pivot.position.z;
    const ex = d.alongX ? hx + L * Math.cos(d.angle) : hx + d.sign * L * Math.sin(d.angle);
    const ez = d.alongX ? hz + d.sign * L * Math.sin(d.angle) : hz + L * Math.cos(d.angle);
    const t = 0.05;
    d.col.x0 = Math.min(hx, ex) - t; d.col.x1 = Math.max(hx, ex) + t; d.col.z0 = Math.min(hz, ez) - t; d.col.z1 = Math.max(hz, ez) + t;
    d.col.off = d.angle > 0.2 && d.angle < 1.45;   // mid-swing it doesn't shove you around
  }
  flash = lightning;
  M.glass.emissiveIntensity = 0.6 + lightning * 6;
}
// draw only what can be seen: this floor, plus the hall/landing of the other floor through the stairwell
let lastVisKey = '';
export function setVisibleFloor(L, inOpenStairwell) {
  const key = L + (inOpenStairwell ? 'o' : 'c');
  if (key === lastVisKey) return; lastVisKey = key;
  for (const r of ROOMS) {
    const vis = r.L === L || (inOpenStairwell && (r.id === 'hall' || r.id === 'corridor'));
    for (const m of roomMeshes[r.id] || []) m.visible = vis;
  }
}
export function toggleDoor(d) { d.open = !d.open; d.target = d.open ? 1.7 : 0; return d.open; }

// ---------- walking routes for the guests ----------
// A walkable grid is laid over every room (points clear of furniture), joined to its neighbours where a
// person-wide line is clear. Doors, the stairs and every place a guest can stand or sit join the grid.
// Routes are shortest paths, then pulled taut so people walk in straight, natural lines.
export const nav = { nodes: [] };
function blockedAt(x, z, y, r) {
  if (y < 1.0 && x > STAIRS.x0 - r && x < STAIRS.x1 + r && z > STAIRS.zTop - r && z < STAIRS.zBottom - 0.05) return true;              // under the stairs
  if (y > 2.0 && y < FLOOR_H + 1 && x > STAIRS.x0 - r - 0.05 && x < STAIRS.x1 + r + 0.05 && z > STAIRS.zTop + 0.05 && z < STAIRS.zBottom + r + 0.05) return true;   // the stairwell
  for (const b of colliders) {
    if (b.camOnly || b.door || y + 1.6 < b.y0 || y + 0.3 > b.y1) continue;
    if (x < b.x0 - r || x > b.x1 + r || z < b.z0 - r || z > b.z1 + r) continue;
    if (b.obb) { const o = b.obb, dx = x - o.cx, dz = z - o.cz, lx = dx * o.c - dz * o.s, lz = dx * o.s + dz * o.c; if (Math.abs(lx) < o.hw + r && Math.abs(lz) < o.hd + r) return true; continue; }
    const cx = Math.max(b.x0, Math.min(x, b.x1)), cz = Math.max(b.z0, Math.min(z, b.z1));
    if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return true;
  }
  return false;
}
export function clearLine(a, b, r = 0.24) {
  if (Math.abs(a.y - b.y) > 0.5) return false;
  const d = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.ceil(d / 0.12));
  for (let i = 0; i <= n; i++) { const t = i / n; if (blockedAt(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t, a.y, r)) return false; }
  return true;
}
function addNode(x, z, L, room, kind, extra = {}) { const n = { i: nav.nodes.length, x, z, y: L * FLOOR_H, L, room, kind, links: [], ...extra }; nav.nodes.push(n); return n; }
function link(a, b, door = null) { const w = Math.hypot(a.x - b.x, a.z - b.z) + Math.abs(a.y - b.y); a.links.push({ to: b.i, w, door }); b.links.push({ to: a.i, w, door }); }
function joinToGrid(n, range = 1.7) {
  let k = 0;
  for (const g of nav.nodes) if (g.kind === 'grid' && g.room === n.room && g.L === n.L) { const d = Math.hypot(g.x - n.x, g.z - n.z); if (d < range && clearLine(n, g)) { link(n, g); k++; } }
  return k;
}
function buildNav() {
  nav.nodes.length = 0;
  const STEP = 0.7;
  for (const r of ROOMS) {
    const y = r.L * FLOOR_H, grid = [];
    for (let gx = r.x0 + 0.45; gx <= r.x1 - 0.44; gx += STEP) for (let gz = r.z0 + 0.45; gz <= r.z1 - 0.44; gz += STEP) {
      if (!blockedAt(gx, gz, y, 0.3)) grid.push(addNode(gx, gz, r.L, r.id, 'grid'));
    }
    for (let i = 0; i < grid.length; i++) for (let j = i + 1; j < grid.length; j++) {
      const a = grid[i], b = grid[j];
      if (Math.abs(a.x - b.x) < STEP * 1.5 && Math.abs(a.z - b.z) < STEP * 1.5 && clearLine(a, b)) link(a, b);
    }
  }
  // doors: a node either side, joined through the doorway
  const doorNodes = (x, z, alongX, L, door) => {
    const off = 0.6, p1 = alongX ? [x, z - off] : [x - off, z], p2 = alongX ? [x, z + off] : [x + off, z];
    const inR = p => ROOMS.find(r => r.L === L && p[0] > r.x0 && p[0] < r.x1 && p[1] > r.z0 && p[1] < r.z1);
    const a = addNode(p1[0], p1[1], L, inR(p1).id, 'door'), b = addNode(p2[0], p2[1], L, inR(p2).id, 'door');
    link(a, b, door); joinToGrid(a); joinToGrid(b);
  };
  for (const d of doorList) doorNodes(d.x, d.z, d.alongX, d.L, d);
  for (const dd of DOORS.filter(q => !q[5])) {
    const [a0, , x, z] = dd, ra = ROOMS.find(r => r.id === a0);
    doorNodes(x, z, (Math.abs(z - ra.z0) < 0.01 || Math.abs(z - ra.z1) < 0.01) && x > ra.x0 + 0.01 && x < ra.x1 - 0.01, ra.L, null);
  }
  // the staircase
  const foot = addNode(0, STAIRS.zBottom + 0.55, 0, 'hall', 'stairs'), head = addNode(0, STAIRS.zTop - 0.6, 1, 'corridor', 'stairs');
  link(foot, head); joinToGrid(foot); joinToGrid(head);
  // places to be: standing spots join the grid; a seat is reached from a clear point in front of it
  const markReach = () => {
    const st = nav.nodes.find(q => q.kind === 'stairs'), seen = new Set([st.i]), stack = [st.i];
    while (stack.length) { const u = stack.pop(); for (const l of nav.nodes[u].links) if (!seen.has(l.to)) { seen.add(l.to); stack.push(l.to); } }
    for (const list of Object.values(npcSpots)) for (const sp of list) sp.reachable = !!sp.node && seen.has(sp.node.i);
  };

  for (const [room, list] of Object.entries(npcSpots)) for (const sp of list) {
    const L = sp.y > 1 ? 1 : 0;
    if (sp.pose === 'sit') {
      sp.node = addNode(sp.x + Math.sin(sp.ry) * 0.32, sp.z + Math.cos(sp.ry) * 0.32, L, room, 'spot', { spot: sp, seat: true });
      let ap = null;
      for (const dd of [0.55, 0.7, 0.85]) { const x = sp.x + Math.sin(sp.ry) * (0.32 + dd), z = sp.z + Math.cos(sp.ry) * (0.32 + dd); if (!blockedAt(x, z, L * FLOOR_H, 0.26)) { ap = addNode(x, z, L, room, 'approach'); break; } }
      if (ap) { link(ap, sp.node); joinToGrid(ap); }
    } else {
      sp.node = addNode(sp.x, sp.z, L, room, 'spot', { spot: sp });
      if (!joinToGrid(sp.node, 1.7)) joinToGrid(sp.node, 2.6);
    }
  }
  markReach();
}
// shortest route from a world position to a node, pulled taut: [{ node, door }...]
export function route(from, L, goal) {
  const N = nav.nodes, n = N.length, dist = new Float64Array(n).fill(Infinity), prev = new Int32Array(n).fill(-1), via = new Array(n).fill(null);
  const start = { x: from.x, z: from.z, y: L * FLOOR_H };
  const room = roomAt(from.x, from.z, L * FLOOR_H + 0.5);
  let any = false;
  for (const q of N) if (q.L === L && q.room === room.id) { const d = Math.hypot(q.x - from.x, q.z - from.z); if (d < 2.2 && (d < 0.6 || clearLine(start, q, 0.2))) { dist[q.i] = d; any = true; } }
  if (!any) { let best = null, bd = 1e9; for (const q of N) if (q.L === L) { const d = Math.hypot(q.x - from.x, q.z - from.z); if (d < bd) { bd = d; best = q; } } if (!best) return null; dist[best.i] = bd; }
  const done = new Uint8Array(n);
  for (; ;) {
    let u = -1, ud = Infinity; for (let i = 0; i < n; i++) if (!done[i] && dist[i] < ud) { ud = dist[i]; u = i; }
    if (u < 0 || u === goal.i) break;
    done[u] = 1;
    for (const l of N[u].links) { const nd = ud + l.w; if (nd < dist[l.to]) { dist[l.to] = nd; prev[l.to] = u; via[l.to] = l.door; } }
  }
  if (!isFinite(dist[goal.i])) return null;
  const raw = []; for (let v = goal.i; v >= 0; v = prev[v]) raw.unshift({ node: N[v], door: via[v] });
  // string-pull: skip grid points we can walk past in a straight line (never skip doors, stairs or seats)
  const out = []; let cur = start;
  for (let i = 0; i < raw.length; i++) {
    const keep = raw[i].node.kind !== 'grid' || i === raw.length - 1;
    if (!keep) {
      const nx = raw[i + 1];
      if (nx && !nx.door && nx.node.kind !== 'stairs' && clearLine(cur, nx.node)) continue;
    }
    out.push(raw[i]); cur = raw[i].node;
  }
  return out;
}

export const api = {
  get colliders() { return colliders; }, get anchors() { return anchors; }, get lamps() { return lamps; }, get npcSpots() { return npcSpots; },
  get doors() { return doorList; }, get interactables() { return interactables; }, get windows() { return windows; }, get fireplaces() { return fireplaces; }, get clocks() { return clocks; },
  floorAt, roomAt, collideCircle, rayDistance, update, toggleDoor, rooms: ROOMS, dynamic, nav, route, clearLine, setVisibleFloor,
  addBox: (...a) => box(...a), mats: () => M,
};
