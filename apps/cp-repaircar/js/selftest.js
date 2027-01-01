// ?test=exploits — drives the car through every hidden exploit and records which ones fired (results in RYC.testRes).
const wait = ms => new Promise(r => setTimeout(r, ms));
const key = (k, type = 'keydown', repeat = false) => dispatchEvent(new KeyboardEvent(type, { key: k, repeat }));
export async function run(U) {
  const res = U.testRes = { log: [] };
  const log = s => res.log.push(s);
  const found = () => JSON.parse(localStorage.getItem('ryc-test.found') || '[]');
  const { car, THREE } = U;
  await wait(1500);
  // 1. MOON RADIO: tune to 107.7, press and keep holding "." past the end stop
  U.audio.freq = 107.7;
  key('.'); for (let i = 0; i < 40; i++) { await wait(100); key('.', 'keydown', true); } key('.', 'keyup');
  log('radio freq ' + U.audio.freq + ' gravity ' + car.gravityScale);
  key(','); key(',', 'keyup'); await wait(300);
  // 2. JACK LAUNCH: drop the car straight down, jack out while falling
  U.go('oil'); await wait(800);
  let p = car.pos(); car.place(p.x, p.y + 6, p.z, car.yaw()); await wait(150);
  key('j'); await wait(1600);
  log('after jack y ' + car.pos().y.toFixed(1) + ' vy ' + car.body.linvel().y.toFixed(1)); key('j', 'keyup');
  await wait(3000);
  // 3. BACKFIRE: engine running, wheels in the air (free revving), double-tap E
  car.engineOn = true; car.rpm = 900;
  p = car.pos(); car.place(p.x, p.y + 25, p.z, car.yaw());
  key('w'); await wait(700);
  log('rpm before ' + car.rpm.toFixed(0));
  key('e'); key('e', 'keyup'); await wait(120); key('e'); key('e', 'keyup');
  await wait(400); key('w', 'keyup');
  log('engine ' + car.engineOn);
  await wait(4000);
  // 4. BEAT HOVER: radio on a station, airborne, honk on the beat twice
  U.audio.freq = 88.3; U.audio.radioOn = true; await wait(1500);
  p = car.pos(); car.place(p.x, p.y + 30, p.z, car.yaw());
  let hits = 0;
  for (let i = 0; i < 400 && hits < 3; i++) { await wait(5); const o = U.audio.radio.beatOffset(); if (o != null && o < 0.02) { key('h'); key('h', 'keyup'); hits++; await wait(200); } }
  log('honks ' + hits + ' streak ' + U.G.hoverStreak);
  await wait(4000);
  // 5. WALL CLIP: face the rock where the draught comes out and drive into it
  U.giveParts('all');
  const A = U.cave.A, c0 = U.cave.pts[0], c1 = U.cave.pts[6];
  const d = new THREE.Vector3(c1.x - c0.x, 0, c1.z - c0.z).normalize();
  car.place(A.x - d.x * 4.2, A.y + 0.4, A.z - d.z * 4.2, Math.atan2(-d.x, -d.z)); car.engineOn = true; car.rpm = 900; car.gravityScale = 1;
  await wait(500);
  key('w'); await wait(5000);
  log('state ' + JSON.stringify({ on: car.engineOn, rpm: car.rpm|0, thr: car.throttle, g: car.grounded, up: car.up().y.toFixed(2), st: U.G.state, temp: car.temp.toFixed(2), jack: car.jack.out.toFixed(2) }));
  p = car.pos(); log('in cave ' + [p.x, p.y, p.z].map(v => v.toFixed(1)));
  // steer through the cave like a player would
  let held = '';
  for (let t = 0; t < 400; t++) {
    await wait(50);
    const q = car.pos(), f = car.forward();
    let bi = 0, bd = 1e9; U.cave.pts.forEach((c, i) => { const dd = (c.x - q.x) ** 2 + (c.z - q.z) ** 2; if (dd < bd) { bd = dd; bi = i; } });
    const T = bi + 7 < U.cave.pts.length ? U.cave.pts[bi + 7] : { x: q.x + f.x * 10, z: q.z + f.z * 10 };
    const cross = f.x * (T.z - q.z) - f.z * (T.x - q.x);
    const want = cross > 0.6 ? 'd' : cross < -0.6 ? 'a' : '';
    if (want !== held) { if (held) key(held, 'keyup'); if (want) key(want); held = want; }
    if (bi >= U.cave.pts.length - 2 && t > 40) break;
    if (t % 20 === 0) log(`t${t} i${bi} y${q.y.toFixed(1)} v${car.speed.toFixed(1)} rpm${car.rpm | 0} g${car.grounded} gear${car.gear} temp${car.temp.toFixed(2)} on${car.engineOn}`);
  }
  if (held) key(held, 'keyup');
  await wait(2500); key("w", "keyup");
  p = car.pos();
  log('cave pos ' + [p.x, p.y, p.z].map(v => v.toFixed(1)) + ' A ' + [A.x, A.y, A.z].map(v => v.toFixed(1)));
  res.found = found(); res.done = true;
}

// ?test=undo — drive a bit, get the car wrecked upside down somewhere, press U
export async function undoTest(U) {
  const res = U.testRes = { log: [] };
  const { car } = U;
  await wait(1500);
  U.go('oil'); key('w'); await wait(7000); key('w', 'keyup');
  const fmt = v => [v.x, v.y, v.z].map(n => n.toFixed(1)).join(',');
  const before = car.pos(); res.log.push('driving ' + fmt(before));
  car.place(before.x + 25, before.y - 15, before.z + 20, 1); car.body.setRotation({ x: 1, y: 0, z: 0, w: 0 }, true);
  await wait(2000); res.log.push('stuck ' + fmt(car.pos()) + ' up ' + car.up().y.toFixed(2));
  key('u'); key('u', 'keyup'); await wait(1500);
  res.log.push('after undo ' + fmt(car.pos()) + ' up ' + car.up().y.toFixed(2)); res.done = true;
}

// ?test=garage — ram each garage wall from outside at 90 km/h; nothing may end up inside
export async function garageTest(U) {
  const res = U.testRes = { log: [] };
  const { car, THREE } = U, g = U.world.garage.group;
  await wait(1500);
  const shots = [['back', 0, -1], ['left', -1, 0], ['right', 1, 0], ['back-left', -0.7, -0.7]];
  for (const [name, lx, lz] of shots) {
    const from = new THREE.Vector3(lx * 16, 1, lz * 16).applyMatrix4(g.matrixWorld);
    const to = new THREE.Vector3(0, 1, -1).applyMatrix4(g.matrixWorld);
    const d = to.clone().sub(from).setY(0).normalize();
    car.place(from.x, from.y, from.z, Math.atan2(-d.x, -d.z), { x: d.x * 25, y: 0, z: d.z * 25 });
    await wait(2500);
    const l = g.worldToLocal(car.pos());
    const inside = Math.abs(l.x) < 4.5 && Math.abs(l.z) < 5.5 && l.y > -1 && l.y < 4.5;
    res.log.push(`${name}: local ${l.x.toFixed(1)},${l.y.toFixed(1)},${l.z.toFixed(1)} ${inside ? 'INSIDE (bad)' : 'kept out'}`);
  }
  U.giveParts('all'); U.go('garage');
  car.engineOn = true; key('w'); await wait(2500); key('w', 'keyup'); key('s'); await wait(2500); key('s', 'keyup');
  res.log.push('door drive-in state ' + U.G.state);
  res.done = true;
}
