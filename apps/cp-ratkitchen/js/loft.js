// Smooth animal bodies: cross-sections lofted along +z, skinned to a bone chain, with alpha-masked fur shells
// (port of Loft.swift + Fur.swift).
import * as THREE from '../three/three.module.js';
import { clampf, mixf, sphereGeo } from './util.js';
import { furMasks } from './textures.js';

export const FUR_LEVELS = 4;

export function profile(keys) {
  return z => {
    let i = 0;
    while (i < keys.length - 2 && keys[i + 1][0] < z) i++;
    const a = keys[i], b = keys[i + 1];
    const k = clampf((z - a[0]) / (b[0] - a[0]), 0, 1), s = (1 - Math.cos(k * Math.PI)) / 2;
    return { z, rx: mixf(a[1], b[1], s), ry: mixf(a[2], b[2], s), cy: mixf(a[3], b[3], s) };
  };
}

export function furMaterial(base, k, tint, rep) {
  const am = furMasks[k].clone();
  am.repeat.set(rep, rep);
  am.needsUpdate = true;
  const m = new THREE.MeshStandardMaterial({ map: base.map, color: new THREE.Color(1, 1, 1).multiplyScalar(Math.min(1, tint)), roughness: 0.85, metalness: 0, alphaMap: am, alphaTest: 0.32 });
  if (base.map) { m.map = base.map; }
  else m.color.copy(base.color).multiplyScalar(Math.min(1, tint));
  return m;
}

// parts: [{from, to, rings, section(z), material, vScale, fur}]
export function buildLoft({ parts, bones, rig, seg = 22, bellyFlat = 0.9, furDepth, furTint = 0.82, furRepeat = 3, furLevels = FUR_LEVELS }) {
  rig.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().copy(rig.matrixWorld).invert();
  const boneZ = bones.map(b => new THREE.Vector3().setFromMatrixPosition(b.matrixWorld).applyMatrix4(inv).z);
  const pos = [], nrm = [], uv = [], elements = [];
  for (const part of parts) {
    const idx = [];
    const base = pos.length / 3;
    const dz = (part.to - part.from) / part.rings;
    for (let r = 0; r <= part.rings; r++) {
      const z = part.from + dz * r;
      const sc = part.section(z), sa = part.section(z - 0.002), sb = part.section(z + 0.002);
      const slopeX = (sb.rx - sa.rx) / 0.004, slopeY = (sb.ry - sa.ry) / 0.004, slopeC = (sb.cy - sa.cy) / 0.004;
      for (let s = 0; s <= seg; s++) {
        const a = s / seg * 2 * Math.PI, c = Math.cos(a), sn = Math.sin(a);
        const belly = sn < 0 ? bellyFlat : 1;
        const rx = Math.max(sc.rx, 1e-4), ry = Math.max(sc.ry * belly, 1e-4);
        pos.push(c * rx, sc.cy + sn * ry, z);
        const radx = c / rx, rady = sn / ry, rl = Math.hypot(radx, rady);
        const tilt = -(c * slopeX + sn * slopeY * belly + sn * slopeC);
        const nx = radx / rl, ny = rady / rl, nz = tilt, nl = Math.hypot(nx, ny, nz);
        nrm.push(nx / nl, ny / nl, nz / nl);
        uv.push(s / seg, (z - part.from) * part.vScale);
      }
    }
    const row = seg + 1;
    for (let r = 0; r < part.rings; r++) for (let s = 0; s < seg; s++) {
      const a = base + r * row + s, b = a + 1, c = a + row, d = c + 1;
      // the ring order runs either way along z; keep triangles facing out
      if (part.to > part.from) idx.push(a, b, c, b, d, c); else idx.push(a, c, b, b, c, d);
    }
    elements.push(idx);
  }
  const n = pos.length / 3;
  const skinI = new Uint16Array(n * 4), skinW = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) {
    const z = pos[v * 3 + 2];
    if (z <= boneZ[0]) { skinI[v * 4] = 0; skinW[v * 4] = 1; continue; }
    let i = 0;
    while (i < boneZ.length - 1 && boneZ[i + 1] < z) i++;
    if (i >= boneZ.length - 1) { skinI[v * 4] = boneZ.length - 1; skinW[v * 4] = 1; continue; }
    const k = clampf((z - boneZ[i]) / (boneZ[i + 1] - boneZ[i]), 0, 1);
    skinI[v * 4] = i; skinI[v * 4 + 1] = i + 1; skinW[v * 4] = 1 - k; skinW[v * 4 + 1] = k;
  }
  const skeleton = new THREE.Skeleton(bones);
  const make = (verts, els, mats) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinI, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinW, 4));
    const all = [];
    els.forEach((e, gi) => { g.addGroup(all.length, e.length, gi); for (const x of e) all.push(x); });
    g.setIndex(all);
    const m = new THREE.SkinnedMesh(g, mats);
    m.frustumCulled = false;
    rig.add(m);
    rig.updateMatrixWorld(true);
    m.bind(skeleton);
    return m;
  };
  const body = make(pos, elements, parts.map(p => p.material));
  body.castShadow = true; body.receiveShadow = true;
  const shells = [];
  for (let k = 0; k < furLevels; k++) {
    const d = furDepth * (k + 1) / furLevels;
    const els = [], mats = [];
    parts.forEach((part, pi) => {
      if (!part.fur) return;
      const e = elements[pi], row = seg * 6;
      els.push(e.slice(row * 2, e.length - row * 3));
      mats.push(furMaterial(part.material, k, furTint + k * 0.07, furRepeat));
    });
    if (!els.length) continue;
    const verts = pos.slice();
    for (let v = 0; v < n; v++) { verts[v * 3] += nrm[v * 3] * d; verts[v * 3 + 1] += nrm[v * 3 + 1] * d; verts[v * 3 + 2] += nrm[v * 3 + 2] * d; }
    const sm = make(verts, els, mats);
    sm.castShadow = false;
    shells.push(sm);
  }
  return { body, shells, skeleton };
}

// Shell fur over an ordinary mesh: slightly inflated alpha-masked copies.
export function growFur(meshNode, base, depth, rep, levels = FUR_LEVELS, tipTint = 1.15) {
  for (let i = 0; i < levels; i++) {
    const k = (i + 1) / levels;
    const m = furMaterial(base, Math.min(FUR_LEVELS - 1, Math.round(i * (FUR_LEVELS - 1) / Math.max(1, levels - 1))), 0.8 + k * (tipTint - 0.8), rep);
    const s = new THREE.Mesh(meshNode.geometry, m);
    s.scale.setScalar(1 + depth * k);
    s.castShadow = false;
    meshNode.add(s);
  }
}

// An ellipsoid whose texture poles run along local z (hair and stripes run nose-to-tail).
export function ellipsoid(rx, ry, rz, m, segments = 24) {
  const inner = new THREE.Mesh(sphereGeo(1, segments), m);
  inner.rotation.x = Math.PI / 2;
  inner.scale.set(rx, rz, ry);
  inner.castShadow = true;
  const outer = new THREE.Object3D();
  outer.add(inner);
  return { outer, inner };
}
