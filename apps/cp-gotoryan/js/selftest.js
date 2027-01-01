// Self-test (only used by test/tools.sh): drops Cal at each tool puzzle, uses the tool, and checks the puzzle reacts.
import * as THREE from 'three';
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);

export async function run(U, only) {
  const out = [];
  const cases = [
    [10, 'nailWall', nailWall], [10, 'nailSwing', nailSwing], [10, 'gearJam', gearJam], [91, 'smashWall', smashWall], [91, 'heavyHammer', heavyHammer],
    [13, 'sapLift', sapLift], [20, 'blastBarrier', blastBarrier], [20, 'rocketJump', rocketJump], [14, 'candleGate', candleGate],
    [23, 'seedSteps', seedSteps], [23, 'vineSwing', vineSwing], [23, 'flowerBounce', flowerBounce], [23, 'pond', pond],
    [33, 'magnetZip', magnetZip], [33, 'repelLaunch', repelLaunch], [33, 'crateToPlate', crateToPlate],
    [43, 'rewindBridge', rewindBridge], [50, 'clonePlate', clonePlate], [50, 'cloneSwap', cloneSwap],
    [53, 'mouseHole', mouseHole], [53, 'smallVent', smallVent], [53, 'heavyButton', heavyButton], [53, 'growStep', growStep],
    [63, 'iceFloes', iceFloes], [63, 'bellBridge', bellBridge], [73, 'grappleChain', grappleChain], [73, 'glideVents', glideVents],
    [83, 'ghostBridge', ghostBridge], [83, 'rocketClimb', rocketClimb],
    [5, 'gondola', gondola], [5, 'xylophone', xylophone], [1, 'breather', breather],
    [1, 'buttonGate', buttonGate], [1, 'springs', springs], [1, 'climb', climb],
  ];
  for (const [ch, type, fn] of cases) {
    if (only && !only.includes(type)) continue;
    let res;
    try {
      // find a chapter (near ch) that has this segment
      let seg = null, n = ch;
      for (const c of [ch, ch + 1, ch + 2, ch + 3, ch + 4, ch + 5, ch + 6]) {
        if (U.G.chapter !== c || !U.level.segs.length) await U.openChapter(c);
        U.G.chapter = c;
        seg = U.level.segs.find(s => s.type === type); if (seg) { n = c; break; }
      }
      if (!seg) { out.push(`${type}: (not found near ch ${ch})`); continue; }
      U.G.state = 'play'; U.G.paused = false;
      U.tools.reset(); U.player.setSize(1); U.player.size = 1; U.player.applySize(); U.tools.set(seg.pair || U.level.tools);
      place(U, seg.F, -1.6);
      for (let i = 0; i < 20; i++) U.step(1 / 60);
      res = await fn(U, seg.F, n);
    } catch (e) { res = 'ERR ' + e.stack.split('\n').slice(0, 2).join(' | '); }
    out.push(`${type} (ch ${U.G.chapter}): ${res}`);
  }
  return out.join('\n');
}
function place(U, F, f, s = 0, u = 0.05) { const p = F.w(f, s, u); U.player.reset(p, F.yaw); U.G.camYaw = F.yaw + Math.PI; U.G.camPitch = 0.3; U.G.lastManual = -99; U.G.state = 'play'; }
const steps = (U, n, keys = [], press = []) => { for (let i = 0; i < n; i++) { U.keys.clear(); for (const k of keys) U.keys.add(k); if (i === 0) for (const k of press) U.pressed.add(k); U.step(1 / 60); } U.keys.clear(); };
function aimAt(U, p) { U.camera.updateMatrixWorld(); const s = p.clone().project(U.camera); return { point: p.clone(), hit: null, sx: (s.x * 0.5 + 0.5) * innerWidth, sy: (-s.y * 0.5 + 0.5) * innerHeight }; }
function fire(U, i, p, frames = 40) { U.tools.press(i, aimAt(U, p)); U.tools.release(i); steps(U, frames); }
const near = (U, cls) => U.level.ents.filter(e => e.constructor.name === cls);
const P = U => U.player;

async function nailWall(U, F) {
  // board face is at f=6; throw nails at increasing heights, then try to climb
  place(U, F, 3); steps(U, 10);
  for (const h of [1.6, 3.4, 5.0]) fire(U, 0, F.w(6, 0, h), 25);
  const pegs = U.level.pegs.length;
  return pegs >= 3 ? `ok ${pegs} pegs stuck` : `FAIL only ${pegs} pegs`;
}
async function nailSwing(U, F) {
  place(U, F, 3); steps(U, 10);
  fire(U, 0, F.w(9, -0.6, 8.4), 30);
  const pegs = U.level.pegs.length;
  // jump toward the nail and swing
  steps(U, 20, ['KeyW']); steps(U, 6, ['KeyW', 'Space'], ['Space']); steps(U, 10, ['KeyW', 'Space']);
  U.tools.press(1, aimAt(U, F.w(9, 0, 8))); steps(U, 2);
  const m = P(U).mode;
  return pegs >= 1 && m === 'swing' ? `ok peg + swinging` : `FAIL pegs=${pegs} mode=${m} anchors=${U.level.anchors.map(a => a.kind).join(',')}`;
}
async function gearJam(U, F) {
  const sw = near(U, 'HazardMover').find(h => h.body.hx > 5); place(U, F, 1); steps(U, 5);
  fire(U, 0, F.w(8, 0, 1.6), 30);
  return sw && sw.jammed > 0 ? 'ok jammed' : `FAIL jammed=${sw && sw.jammed}`;
}
async function smashWall(U, F) {
  const before = U.level.breakables.length; place(U, F, 4.6); steps(U, 5);
  U.tools.press(1, aimAt(U, F.w(7, 0, 1))); steps(U, 30); await new Promise(r => setTimeout(r, 300)); steps(U, 5);
  return U.level.breakables.length < before ? `ok broke ${before - U.level.breakables.length}` : 'FAIL nothing broke';
}
async function heavyHammer(U, F) {
  const b = near(U, 'Button').find(x => x.pos.distanceTo(F.w(4, 2, 0)) < 0.5); place(U, F, 3.2, 1.0); P(U).yaw = F.yaw + Math.PI / 2 * -1; steps(U, 5);
  P(U).yaw = Math.atan2(b.pos.x - P(U).pos.x, b.pos.z - P(U).pos.z);
  U.tools.press(1, aimAt(U, b.pos)); steps(U, 20); await new Promise(r => setTimeout(r, 300)); steps(U, 5);
  return b.pressed ? 'ok button hit' : 'FAIL button not pressed';
}
async function sapLift(U, F) {
  const sc = U.level.sapScales.find(s => s.objA.position.distanceTo(F.w(7.2, -5, 0)) < 12);
  place(U, F, 7.2); steps(U, 10);
  const H = sc.travel * 2;
  U._hits = []; const oh = U.tools.projHit.bind(U.tools); U.tools.projHit = (p, h) => { U._hits.push(`${h.body.type} hx${h.body.hx.toFixed(1)} y${(h.point.y - F.y).toFixed(1)} owner:${h.body.owner ? h.body.owner.constructor.name : '-'}`); oh(p, h); };
  for (let i = 0; i < 3; i++) { steps(U, 30); const tgt = sc.objA.position.clone().add(V(0, sc.a.hy + 0.1, 0)); U.tools.press(0, aimAt(U, tgt)); const pr = U.tools.projs[U.tools.projs.length - 1]; U._hits.push('fired ' + (pr ? 'yes from y' + (pr.pos.y - F.y).toFixed(1) + ' to y' + (tgt.y - F.y).toFixed(1) + ' dist ' + pr.pos.distanceTo(tgt).toFixed(1) : 'NO cool=' + U.tools.cool[0].toFixed(2) + ' dead=' + P(U).dead)); steps(U, 40); if (pr) U._hits.push('end ' + (pr.pos.y - F.y).toFixed(1) + ' dead ' + pr.dead + ' t ' + pr.t.toFixed(2)); }
  steps(U, 200);
  if (sc.blobs < 3) return `FAIL blobs=${sc.blobs} hits=${(U._hits||[]).join(' / ')}`;
  return sc.blobs >= 3 && P(U).pos.y - F.y > H * 0.8 ? `ok lifted to ${(P(U).pos.y - F.y).toFixed(1)}` : `FAIL blobs=${sc.blobs} y=${(P(U).pos.y - F.y).toFixed(1)} want ${H}`;
}
async function blastBarrier(U, F) {
  const b = U.level.breakables.find(x => x.by.includes('blast') && x.obj.position.distanceTo(F.w(8, 0, 3.5)) < 2);
  place(U, F, 2); steps(U, 5);
  fire(U, 0, F.w(7, 0, 2), 40); fire(U, 1, F.w(7, 0, 2), 50); await new Promise(r => setTimeout(r, 300)); steps(U, 10);
  return b && !b.alive ? 'ok barrier blown up' : `FAIL alive=${b && b.alive} blobs=${U.level.blobs.length}`;
}
async function rocketJump(U, F) {
  place(U, F, 5.5); steps(U, 10);
  fire(U, 0, F.w(5.9, 0, 0), 30);
  fire(U, 1, F.w(5.9, 0, 0.1), 2); await new Promise(r => setTimeout(r, 150));
  let maxY = 0; for (let i = 0; i < 90; i++) { U.keys.clear(); U.keys.add('KeyW'); U.step(1 / 60); maxY = Math.max(maxY, P(U).pos.y - F.y); }
  return maxY > 6 ? `ok blasted to ${maxY.toFixed(1)} m` : `FAIL max ${maxY.toFixed(1)}`;
}
async function candleGate(U, F) {
  const d = near(U, 'Door').find(x => x.obj.position.distanceTo(F.w(11.4, 0, 3.5)) < 2);
  place(U, F, 3); steps(U, 5);
  fire(U, 1, F.w(8, -5.5, 3.2), 40); fire(U, 1, F.w(8, 5.5, 3.2), 60);
  return d && d.want ? 'ok both lit, gate open' : `FAIL want=${d && d.want}`;
}
async function seedSteps(U, F) {
  place(U, F, 3); steps(U, 5);
  const s = U.level.seedlings.filter(x => x.pos.distanceTo(F.w(10, 0, 0)) < 16 && !x.grown);
  const t = s[0]; if (!t) return 'FAIL no seedling';
  U.tools.press(0, aimAt(U, t.pos.clone().add(V(0, 0.6, 0))));
  for (let i = 0; i < 70; i++) { U.G.aim = aimAt(U, t.pos.clone().add(V(0, 0.6, 0))); U.tools.update(1 / 60, U.G.aim); U.step(1 / 60); }
  U.tools.release(0);
  return t.grown ? 'ok seedling grew' : `FAIL water=${t.water.toFixed(2)}`;
}
async function vineSwing(U, F) {
  place(U, F, 3); steps(U, 10, ['KeyW']); steps(U, 1, ['KeyW', 'Space'], ['Space']); steps(U, 12, ['KeyW', 'Space']);
  const a = U.level.anchors.filter(x => x.kind === 'flower').sort((p, q) => p.pos.distanceTo(P(U).pos) - q.pos.distanceTo(P(U).pos))[0];
  U.tools.press(1, aimAt(U, a.pos)); steps(U, 3);
  return P(U).mode === 'swing' ? 'ok swinging on vine' : `FAIL mode=${P(U).mode} d=${a.pos.distanceTo(P(U).pos).toFixed(1)}`;
}
async function flowerBounce(U, F) {
  place(U, F, 2); steps(U, 5);
  const t = U.level.seedlings.find(x => x.kind === 'flower' && x.pos.distanceTo(F.w(5, 0, 0)) < 1);
  U.tools.press(0, aimAt(U, t.pos)); for (let i = 0; i < 70; i++) { U.G.aim = aimAt(U, t.pos.clone().add(V(0, 0.5, 0))); U.step(1 / 60); } U.tools.release(0);
  place(U, F, 5, 0, 3); let maxY = 0; for (let i = 0; i < 80; i++) { U.step(1 / 60); maxY = Math.max(maxY, P(U).pos.y - F.y); }
  return t.grown && maxY > 7 ? `ok bounced to ${maxY.toFixed(1)} m` : `FAIL grown=${t.grown} max=${maxY.toFixed(1)}`;
}
async function pond(U, F) {
  place(U, F, 8, 6, -1.0); steps(U, 60);
  return P(U).swimming && !P(U).dead ? 'ok swimming' : `FAIL swim=${P(U).swimming} dead=${P(U).dead} y=${(P(U).pos.y - F.y).toFixed(1)}`;
}
async function magnetZip(U, F) {
  place(U, F, 3); steps(U, 5);
  const a = U.level.anchors.filter(x => x.kind === 'magnet').sort((p, q) => p.pos.distanceTo(P(U).pos) - q.pos.distanceTo(P(U).pos))[0];
  U.tools.press(0, aimAt(U, a.pos)); steps(U, 90);
  return P(U).mode === 'zip' && P(U).zip.arrived ? 'ok zipped and hanging' : `FAIL mode=${P(U).mode} d=${a.pos.distanceTo(P(U).pos).toFixed(1)}`;
}
async function repelLaunch(U, F) {
  place(U, F, 6); steps(U, 5);
  U.tools.press(1, aimAt(U, F.w(9, 0, 3))); let maxY = 0; for (let i = 0; i < 80; i++) { U.keys.clear(); U.keys.add('KeyW'); U.step(1 / 60); maxY = Math.max(maxY, P(U).pos.y - F.y); }
  return maxY > 8 ? `ok launched to ${maxY.toFixed(1)}` : `FAIL max=${maxY.toFixed(1)}`;
}
async function crateToPlate(U, F) {
  const d = near(U, 'Door').find(x => x.obj.position.distanceTo(F.w(15.4, 0, 3.5)) < 2);
  place(U, F, 10, 6.5); P(U).yaw = F.yaw - Math.PI / 2; steps(U, 5);
  const c = U.level.crates.find(x => x.pos.distanceTo(F.w(10, -3.6, 0)) < 1);
  U.tools.press(0, aimAt(U, c.pos.clone().add(V(0, 1, 0)))); steps(U, 120);
  return d && d.want ? `ok crate on plate, gate open` : `FAIL t=${c.t.toFixed(2)} want=${d && d.want}`;
}
async function rewindBridge(U, F) {
  const b = U.level.brokens.find(x => x.pieces[0].home.pos.distanceTo(F.w(6.7, 0, -0.35)) < 1);
  place(U, F, 3); steps(U, 5);
  U.tools.press(0, aimAt(U, b.pieces[Math.floor(b.pieces.length / 2)].obj.position)); steps(U, 60);
  return b.k > 0.97 && b.pieces[0].body.active ? 'ok bridge mended' : `FAIL k=${b.k.toFixed(2)}`;
}
async function clonePlate(U, F) {
  const d = near(U, 'Door').find(x => x.obj.position.distanceTo(F.w(13.4, 0, 3.5)) < 2);
  place(U, F, 6, -3); steps(U, 10);
  U.tools.press(1, aimAt(U, F.w(8, 0, 0))); place(U, F, 10, 0); steps(U, 30);
  return d && d.want ? 'ok echo holds the plate' : `FAIL echo=${!!U.level.echo} want=${d && d.want}`;
}
async function cloneSwap(U, F) {
  place(U, F, 8, 0); steps(U, 10);
  U.tools.press(1, aimAt(U, F.w(10, 0, 0))); const e = U.level.echo && U.level.echo.pos.clone();
  place(U, F, 8, 10, -6.95); steps(U, 40);
  U.tools.press(1, aimAt(U, F.w(10, 0, 0))); steps(U, 5);
  return e && P(U).pos.distanceTo(e) < 1 ? 'ok swapped back to echo' : `FAIL echo=${!!e}`;
}
async function mouseHole(U, F) {
  place(U, F, 5); steps(U, 5);
  U.tools.press(0, aimAt(U, F.w(8, 0, 0))); steps(U, 60);
  steps(U, 120, ['KeyW']);
  const f = (P(U).pos.clone().sub(F.w(0, 0, 0))).dot(V(Math.sin(F.yaw), 0, Math.cos(F.yaw)));
  return f > 9.5 ? `ok squeezed through (size ${P(U).size.toFixed(2)})` : `FAIL f=${f.toFixed(1)} size=${P(U).size.toFixed(2)}`;
}
async function smallVent(U, F) {
  place(U, F, 3); U.tools.press(0, aimAt(U, F.w(8))); steps(U, 40); place(U, F, 5.5); P(U).setSize(0.4); P(U).size = 0.4; P(U).applySize();
  let maxY = 0; for (let i = 0; i < 240; i++) { U.step(1 / 60); maxY = Math.max(maxY, P(U).pos.y - F.y); }
  return maxY > 9 ? `ok lifted to ${maxY.toFixed(1)}` : `FAIL max=${maxY.toFixed(1)}`;
}
async function heavyButton(U, F) {
  const b = near(U, 'Button').find(x => x.heavy && x.pos.distanceTo(F.w(4, 0, 0)) < 0.5);
  place(U, F, 2); steps(U, 10); U.tools.press(1, aimAt(U, F.w(8))); steps(U, 60); if (P(U).size < 1.5) { const pp = P(U).pos; const bl = U.phys.near(pp.x, pp.z, 1.2).filter(b => b.y + b.hy > pp.y + 0.3 && b.y - b.hy < pp.y + 3.8 && U.phys.footOverlap(b, pp.x, pp.z, 0.71) && b !== P(U).st.ground).map(b => b.type + ' y' + b.y.toFixed(1) + ' hy' + b.hy.toFixed(1) + ' dyn' + b.dynamic + ' hx' + b.hx.toFixed(1)); return 'FAIL no room: ' + bl.join(';') + ' ground=' + (P(U).st.ground && P(U).st.ground.y.toFixed(2)); }
  P(U).pos.copy(F.w(4, 0, 4)); P(U).vel.set(0, 0, 0); steps(U, 10); steps(U, 5, [], ['KeyC']); steps(U, 60);
  return b.pressed ? `ok big pound pressed it (size ${P(U).size.toFixed(1)})` : `FAIL size=${P(U).size.toFixed(1)}`;
}
async function growStep(U, F) {
  place(U, F, 6); U.tools.press(1, aimAt(U, F.w(9))); steps(U, 60);
  steps(U, 20, ['KeyW']); steps(U, 1, ['KeyW', 'Space'], ['Space']); steps(U, 25, ['KeyW', 'Space']); steps(U, 1, ['KeyW', 'Space'], ['Space']); steps(U, 80, ['KeyW', 'Space']);
  const y = P(U).pos.y - F.y;
  return y > 8 ? `ok climbed to ${y.toFixed(1)}` : `FAIL y=${y.toFixed(1)} size=${P(U).size.toFixed(2)} mode=${P(U).mode}`;
}
async function iceFloes(U, F) {
  const pool = U.level.pools.find(p => p.freezable && p.contains(F.w(8).x, F.w(8).z));
  place(U, F, 3); steps(U, 5);
  U._h = []; const oh = U.tools.projHit.bind(U.tools); U.tools.projHit = (p, h) => { U._h.push(`${h.body.type} y${(h.point.y - F.y).toFixed(1)} hx${h.body.hx.toFixed(1)}`); oh(p, h); };
  fire(U, 0, F.w(10, 0, -1.6), 40); U.tools.projHit = oh;
  return pool && pool.floes.length ? 'ok floe made' : `FAIL floes=${pool && pool.floes.length} pool=${!!pool} hits=${U._h.join(';')}`;
}
async function bellBridge(U, F) {
  const b = U.level.bells.find(x => x.pos.distanceTo(F.w(30, 5, 7)) < 12);
  place(U, F, 3); steps(U, 5);
  fire(U, 1, b.pos, 90);
  return b.rung ? 'ok bell rung' : 'FAIL not rung';
}
async function grappleChain(U, F) {
  place(U, F, 3); steps(U, 5);
  const a = U.level.anchors.filter(x => x.kind === 'ring').sort((p, q) => p.pos.distanceTo(P(U).pos) - q.pos.distanceTo(P(U).pos))[0];
  U.tools.press(0, aimAt(U, a.pos)); let close = 99; for (let i = 0; i < 90; i++) { U.step(1 / 60); close = Math.min(close, P(U).pos.clone().add(V(0, P(U).h * 0.9, 0)).distanceTo(a.pos)); }
  return close < 1.5 ? 'ok grappled to the ring' : `FAIL closest ${close.toFixed(1)}`;
}
async function glideVents(U, F) {
  place(U, F, 4, 0, 2.05); steps(U, 3);
  steps(U, 15, ['KeyW']); steps(U, 1, ['KeyW', 'Space'], ['Space']); steps(U, 20, ['KeyW']);
  U.tools.press(1, aimAt(U, F.w(20))); let minVy = 0; for (let i = 0; i < 240; i++) { U.keys.clear(); U.keys.add('KeyW'); U.tools.held[1] = true; U.step(1 / 60); if (P(U).glide && i > 10) minVy = Math.min(minVy, P(U).vel.y); }
  U.tools.release(1);
  return minVy > -3.5 ? `ok gliding (slowest fall ${minVy.toFixed(1)} m/s)` : `FAIL fall ${minVy.toFixed(1)}`;
}
async function ghostBridge(U, F) {
  const g = U.level.ghosts.find(x => Math.hypot(x.body.x - F.w(8).x, x.body.z - F.w(8).z) < 10);
  place(U, F, 3); steps(U, 5);
  const before = g.body.active;
  U.tools.press(0, aimAt(U, F.w(8))); steps(U, 40);
  return !before && g.body.active ? 'ok lantern made the ghost platform solid' : `FAIL before=${before} after=${g.body.active}`;
}
async function rocketClimb(U, F) {
  place(U, F, 6); steps(U, 5);
  steps(U, 1, ['Space'], ['Space']); steps(U, 10, ['Space']);
  U.tools.press(1, aimAt(U, F.w(10, 0, 10))); let maxY = 0; for (let i = 0; i < 120; i++) { U.tools.held[1] = true; U.step(1 / 60); maxY = Math.max(maxY, P(U).pos.y - F.y); }
  U.tools.release(1);
  return maxY > 10 ? `ok rocketed to ${maxY.toFixed(1)}` : `FAIL max=${maxY.toFixed(1)} fuel=${P(U).fuel.toFixed(2)}`;
}
async function buttonGate(U, F) {
  const b = near(U, 'Button').find(x => x.pos.distanceTo(F.w(6.4, 0, 0)) < 10 && !x.heavy);
  const d = near(U, 'Door').find(x => x.obj.position.distanceTo(F.w(13.4, 0, 3.5)) < 3);
  const q = b.pos.clone(); U.player.reset(q.clone().add(V(0, 3, 0)), F.yaw); steps(U, 10); steps(U, 5, [], ['KeyC']); steps(U, 60);
  return b.pressed && d && d.want ? 'ok pounded button, gate opening' : `FAIL pressed=${b.pressed} door=${d && d.want}`;
}
async function springs(U, F) {
  const sp = U.level.ents.find(e => e.constructor.name === 'Spring' && e.obj.position.distanceTo(F.w(4.5, 0, -4)) < 3); const sy = sp.obj.position.y - F.y;
  place(U, F, 4.5, 0, sy + 2.5); let maxY = -99; for (let i = 0; i < 120; i++) { U.step(1 / 60); maxY = Math.max(maxY, P(U).pos.y - F.y); }
  return maxY > 5 ? `ok sprung to ${maxY.toFixed(1)}` : `FAIL max=${maxY.toFixed(1)}`;
}
async function climb(U, F) {
  // walk into the first tier while jumping: should ledge-climb
  place(U, F, 0); steps(U, 10, ['KeyW']); steps(U, 1, ['KeyW', 'Space'], ['Space']); let saw = false; for (let i = 0; i < 90; i++) { U.keys.clear(); U.keys.add('KeyW'); U.keys.add('Space'); if (i === 18) U.pressed.add('Space'); U.step(1 / 60); if (P(U).mode === 'climb') saw = true; }
  const y = P(U).pos.y - F.y;
  return y > 2 ? `ok up to ${y.toFixed(1)}${saw ? ' (ledge climb)' : ''}` : `FAIL y=${y.toFixed(1)}`;
}

// every boss: let it attack for a while (checks all attack code), then beat it the intended way
export async function bosses(U, list) {
  const out = [];
  for (const n of list || [10, 20, 30, 40, 50, 60, 70, 80, 90]) {
    try {
      await U.openChapter(n); U.G.chapter = n; U.G.state = 'play';
      const L = U.level, B = L.boss; U.tools.reset(); U.tools.set(L.tools);
      const seg = L.segs.find(s => s.type === 'boss'); const F = seg.F;
      place(U, F, 12); steps(U, 5);
      B.begin();
      // dodge-free stress: run attacks with an invulnerable Cal for 25 s
      let atks = new Set(); for (let i = 0; i < 25 * 60; i++) { P(U).inv = 9; P(U).hp = 3; if (P(U).dead) { P(U).dead = false; P(U).mode = 'move'; place(U, F, 12); } U.step(1 / 60); if (B.atk) atks.add(B.atk.n); }
      // now hit it until it's beaten
      let hits = 0, guard = 0;
      while (B.hp > 0 && guard++ < 20) {
        B.atk = null; B.stun = 3; B.hitCD = 0; const hp0 = B.hp;
        const top = B.pos.clone().add(V(0, B.cfg.kind === 'fly' ? 0 : B.cfg.h, 0));
        const w = B.cfg.weak;
        if (w === 'top' || w === 'heavytop') { if (w === 'heavytop') { P(U).setSize(2.2); P(U).size = 2.2; P(U).applySize(); } P(U).pos.copy(top).add(V(0, 3, 0)); P(U).vel.set(0, 0, 0); P(U).mode = 'move'; P(U).st.grounded = false; steps(U, 8); steps(U, 2, [], ['KeyC']); steps(U, 50); }
        else if (w === 'body') { P(U).pos.copy(B.pos).add(V(0, B.cfg.h + 1.5, 0)); P(U).vel.set(0, -6, 0); P(U).mode = 'move'; P(U).st.grounded = false; steps(U, 20); }
        else if (w === 'sapmatch') { place(U, F, 12); B.pos.copy(F.w(20, 0, 3)); steps(U, 3); U.tools.cool = [0, 0]; U.tools.press(0, aimAt(U, B.pos)); steps(U, 40); U.tools.cool = [0, 0]; B.stun = 3; U.tools.press(1, aimAt(U, B.pos)); steps(U, 40); }
        else if (w === 'snowball') { place(U, F, 12); steps(U, 3); U.tools.cool = [0, 0]; B.stun = 3; U.tools.press(1, aimAt(U, B.pos.clone().add(V(0, B.cfg.h * 0.7, 0)))); steps(U, 60); }
        if (B.hp < hp0) hits++; else { out.push(`  ${B.cfg.name}: a hit did nothing (weak=${w}, stun=${B.stun.toFixed(1)}, p=${P(U).pos.y.toFixed(1)} top=${top.y.toFixed(1)})`); break; }
        steps(U, 60);
      }
      steps(U, 120);
      out.push(`${n} ${B.cfg.name}: attacks ${[...atks].join('/')}; ${hits} hits; ${B.hp <= 0 ? 'BEATEN' : 'hp ' + B.hp}${L.boss ? '' : ', exit open'}`);
    } catch (e) { out.push(n + ' ERR ' + e.stack.split('\n').slice(0, 3).join(' | ')); }
  }
  return out.join('\n');
}

async function gondola(U, F) {
  const g = U.level.ents.find(e => e.constructor.name === 'Gondola' && e.a.distanceTo(F.w(9.5, 0, -0.4)) < 1);
  place(U, F, 9.5, 0, 0.5); steps(U, 20);
  const u = U.level.usables.find(x => x.pos.distanceTo(F.w(6.6, 2.6, 0)) < 1);
  const d = Math.hypot(u.pos.x - P(U).pos.x, u.pos.z - P(U).pos.z);
  u.use(); steps(U, 60 * 7);
  const f = P(U).pos.clone().sub(F.w(0)).dot(V(Math.sin(F.yaw), 0, Math.cos(F.yaw)));
  return g.t >= 1 && f > 30 ? `ok rode across (lever ${d.toFixed(1)} m away, now at f=${f.toFixed(0)})` : `FAIL t=${g.t.toFixed(2)} f=${f.toFixed(1)} grounded=${P(U).st.grounded}`;
}
async function xylophone(U, F) {
  const keys = U.level.ents.filter(e => e.constructor.name === 'Key' && e.obj.position.distanceTo(F.w(10, 0, 0)) < 25);
  const c0 = U.level.cogs.length;
  let lands = 0; for (const k of keys) { const o = k.onLand.bind(k); k.onLand = (...a) => { lands++; o(...a); }; }
  const gnd = []; for (const k of keys) { P(U).reset(V(k.body.x, k.body.y + k.body.hy + 1.5, k.body.z), F.yaw); steps(U, 40); gnd.push(P(U).st.ground === k.body ? 'K' : P(U).st.ground ? 'o' : '-'); }
  if (U.level.cogs.length === c0) return `FAIL lands=${lands} ground=${gnd.join('')} onKey=${!!U.level.onKey}`;
  return keys.length === 8 && U.level.cogs.length > c0 ? `ok played the tune (+${U.level.cogs.length - c0} cogs)` : `FAIL keys=${keys.length} newcogs=${U.level.cogs.length - c0}`;
}
async function breather(U, F) {
  const out = [];
  const k = U.level.ents.find(e => e.constructor.name === 'Kickable' && e.home.distanceTo(F.w(7)) < 9);
  if (k) { const from = k.pos.clone(); place(U, F, 1, 0); P(U).yaw = Math.atan2(k.pos.x - P(U).pos.x, k.pos.z - P(U).pos.z); U.G.camYaw = P(U).yaw + Math.PI; for (let i = 0; i < 90; i++) { U.keys.clear(); U.keys.add('KeyW'); U.G.camYaw = Math.atan2(k.pos.x - P(U).pos.x, k.pos.z - P(U).pos.z) + Math.PI; U.step(1 / 60); } U.keys.clear(); out.push('ball moved ' + k.pos.distanceTo(from).toFixed(1) + 'm'); }
  const w = U.level.ents.find(e => e.constructor.name === 'WindUp' && e.pos.distanceTo(F.w(7)) < 9);
  if (w) { const from = w.pos.clone(); w.use.use(); steps(U, 120); out.push('toy walked ' + w.pos.distanceTo(from).toFixed(1) + 'm'); }
  const n = U.level.usables.find(u => u.label.includes('note') && u.pos.distanceTo(F.w(7)) < 9);
  if (n) { n.use(); out.push('note: "' + document.getElementById('notetext').textContent.slice(0, 30) + '…"'); U.G.paused = false; U.G.reading = false; }
  return out.length ? 'ok ' + out.join(', ') : 'FAIL nothing to play with';
}

// every side activity: start it and play it (roughly) to the end
export async function acts(U) {
  const out = [];
  const want = { whack: 3, gallery: 3, fishing: 23, collect: 23, toast: 33, bowling: 33, simon: 43, rings: 73 };
  for (const [kind, ch] of Object.entries(want)) {
    try {
      let A = null;
      for (const c of [ch, ch + 1, ch + 2, ch + 3, ch + 4, ch + 5]) { await U.openChapter(c); U.G.chapter = c; A = U.level.acts.find(a => a.kind === kind); if (A) break; }
      if (!A) { out.push(kind + ': not found'); continue; }
      U.G.state = 'play'; U.tools.reset(); U.tools.set(U.level.tools);
      const P = U.player; P.reset(A.signPos.clone().add(V(0, 0.1, 0)), A.F.yaw); steps(U, 10);
      const c0 = U.level.cogs.length;
      A.begin();
      const res = await PLAY[kind](U, A, P);
      steps(U, 30);
      out.push(`${kind} (ch ${U.G.chapter}, ${A.name}): ${res} · state ${A.st} · score ${A.score} · +${U.level.cogs.length - c0} cogs`);
    } catch (e) { out.push(kind + ' ERR ' + e.stack.split('\n').slice(0, 3).join(' | ')); }
  }
  return out.join('\n');
}
const PLAY = {
  async whack(U, A, P) { for (let i = 0; i < 30 * 60 + 30; i++) { const h = A.heads.find(x => x.want && x.up > 0.6); if (h && i % 10 === 0) { P.pos.copy(h.at).add(V(0, 0.6, 0)); P.vel.set(0, -3, 0); P.st.grounded = false; } U.step(1 / 60); if (A.st === 'done') break; } return 'played'; },
  async gallery(U, A, P) { for (let i = 0; i < 35 * 60 + 30; i++) { const t = A.targets.find(x => x.want && x.up > 0.7); if (t && U.tools.cool[0] <= 0) { U.tools.press(0, aimAt(U, t.pos)); } U.step(1 / 60); if (A.st === 'done') break; } return 'played'; },
  async collect(U, A, P) { for (let i = 0; i < 40 * 60 + 30; i++) { const g = A.gems.find(x => !x.got); if (g && i % 20 === 0) { P.pos.copy(g.m.position).add(V(0, -0.9, 0)); P.vel.set(0, 0, 0); } U.step(1 / 60); if (A.st === 'done') break; } return 'played'; },
  async toast(U, A, P) { for (let i = 0; i < 30 * 60 + 30; i++) { const t = A.toasts.find(x => !x.done && x.vel.y < 0); if (t) { P.pos.copy(t.m.position).add(V(0, -1, 0)); P.vel.set(0, 0, 0); } U.step(1 / 60); if (A.st === 'done') break; } return 'played'; },
  async simon(U, A, P) { for (let i = 0; i < 60 * 60; i++) { if (A.mode === 'input' && i % 30 === 0) { const p = A.pads[A.seq[A.inputI]]; P.pos.copy(p.at).add(V(0, 0.4, 0)); P.vel.set(0, 0, 0); } else if (A.mode === 'input' && i % 30 === 15) { P.pos.copy(A.c).add(V(0, 0.3, 0)); } U.step(1 / 60); if (A.st === 'done' || A.seq.length > 6) break; } return 'remembered ' + (A.seq.length - 1); },
  async bowling(U, A, P) { const b = A.ball; const tgt = A.pins[0].home; const d = tgt.clone().sub(b.pos).setY(0).normalize(); b.vel.copy(d.multiplyScalar(16)); for (let i = 0; i < 9 * 60; i++) { U.step(1 / 60); if (A.st === 'done') break; } return 'rolled'; },
  async rings(U, A, P) { for (const r of A.rings) { P.pos.copy(r.at).add(V(0, -0.9, 0)); P.vel.set(0, 0, 0); steps(U, 3); } steps(U, 30); return 'flew'; },
  async fishing(U, A, P) {
    let caught = 0, snaps = 0;
    for (let i = 0; i < 90 * 60 && caught < 2; i++) {
      if (A.fst === 'bite') A.useE();
      U.keys.clear(); if (A.fst === 'reel' && A.tension < 0.7) U.keys.add('Space');
      const wasShow = A.fst === 'show'; U.step(1 / 60); if (!wasShow && A.fst === 'show') caught++;
    }
    U.keys.clear();
    return `caught ${caught} (best ${U.game.best(A.key)} cm)`;
  },
};
