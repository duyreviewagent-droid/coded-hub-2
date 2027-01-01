// Funny Video Maker: one button, a brand new funny video. The people, places, voices and film come from the In This Town engine next door.
import { write, clean } from './jokes.js';
const E = n => import(new URL('../../inthistown/js/' + n + '.js', import.meta.url));
const [{ Film }, { timeline, voiceLine, isReady }, { mix }, { saveVideo }, { newHero }, voice] = await Promise.all(['film', 'timeline', 'sound', 'export', 'cast', 'voice'].map(E));
const $ = id => document.getElementById(id), Q = new URLSearchParams(location.search), TEST = Q.has('selftest'), native = window.webkit?.messageHandlers?.inthistown, OC = new (window.OfflineAudioContext || window.webkitOfflineAudioContext)(2, 1, 48000), touch = navigator.maxTouchPoints > 1;
const VOICES = ['teller', 'teller', 'teller2', 'teller3', 'young', 'loud', 'girl'], any = a => a[Math.random() * a.length | 0], W = 1080, H = 1920;
let film, P = null, tl = null, mixed = null, pos = 0, playing = null, busy = false, token = 0, stopIt = false, dirty = true, next = null, auto = false, exporting = false, old = [];
try { film = new Film($('gl')); film.fresh = () => dirty = true; } catch (e) { document.body.textContent = 'This device cannot show 3D pictures, so the videos cannot be made here.'; throw e; }
$('view').width = 720; $('view').height = 1280; film.setSize(720, 1280);

// a whole new video: story, people, voice, song, caption color
const fresh = (topic, kind) => { const s = write(topic, kind); return { ...s, topic, tight: 1, t0: .02, tail: .45, looks: /^(news|weather|infomercial|xnews|xad|xboss|elevator|court|xcourt)$/.test(s.kind) ? { man: { body: any(['Business_Male_01', 'Business_Male_02', 'Business_Male_05', 'Business_Male_07']) }, woman: { body: any(['Business_Female_01', 'Business_Female_02', 'Business_Female_03']) } } : {}, rule: s.title, shape: 'tall', style: 'real', mood: 'funny', hero: { size: 1, real: { ...newHero(), hat: undefined } }, voice: { id: any(VOICES), speed: 1.24, pitch: 1 }, music: { id: any(['goofy1', 'goofy2', 'goofy1', 'goofy2', 'happy1', 'happy2', 'phonk2']), start: 0 }, vol: { voice: 1, sfx: 1, music: .8 }, caps: { on: true, style: 'group', color: any(['yellow', 'yellow', 'green', 'pink', 'blue', 'white']), pos: 'low', size: 1 }, time: 'auto', length: 'normal', tag: '' }; };
// the last 30 videos, so "Last one" can bring them back, also tomorrow
const KEEP = 'fv-old'; try { old = JSON.parse(localStorage.getItem(KEEP)) || []; } catch (e) { } const remember = () => { if (TEST) return; old = old.slice(-30); try { localStorage.setItem(KEEP, JSON.stringify(old)); } catch (e) { } };

function status(t, k = 0, can = false) { const b = $('busy'); b.hidden = !t; if (!t) return; b.children[0].textContent = t; b.querySelector('u').style.width = k * 100 + '%'; b.querySelector('button').hidden = !can; }
const el = (t, p = {}, ...k) => { const e = Object.assign(document.createElement(t), p); e.append(...k); return e; }, dialog = (h, ...k) => { const d = $('dlg'); d.replaceChildren(el('h2', { textContent: h }), ...k); if (!d.open) d.showModal(); }, shut = t => el('button', { className: 'b', textContent: t, onclick: () => $('dlg').close() }), oops = e => { console.error(e); dialog('That did not work', el('p', { textContent: e.message || String(e) }), el('div', { className: 'row' }, shut('OK'))); };
const buttons = () => { $('make').disabled = exporting; $('back').disabled = exporting || old.length < 2; $('save').disabled = exporting || !P; $('big').hidden = busy || !!playing || !P; $('make').textContent = P ? 'Make another one' : 'Make a funny video'; $('title').textContent = P ? P.title : 'Press the red button. You get a new funny video every time.'; };

const say = (p, tell) => { let n = 0; return Promise.all(p.lines.map(l => l.still ? (tell?.(++n), { words: [], times: [], silent: true }) : voiceLine(OC, l, p, {}).then(v => { tell?.(++n); return v; }))); };
// everything that must be ready before it plays
async function build(p, my) {
  const tot = p.lines.length; let n = 0; const tell = () => status(voice.loading < 1 && !n && !p.lines.some(l => !l.still && isReady(l, p)) ? 'Waking up the actors…' : `Actors are talking, ${Math.min(n + 1, tot)} of ${tot}`, n / tot); tell(); const tick = setInterval(tell, 400);
  let vs; try { vs = await say(p, k => { n = k; }); } finally { clearInterval(tick); } if (my !== token) return false;
  tl = timeline(p, vs); film.setFilm(p, tl, {}); film.preload(); status('Building the scenes…', 1); await Promise.race([film.warm(), new Promise(k => setTimeout(k, 45000))]); if (my !== token) return false; status('Mixing the sound…', 1); mixed = await mix(p, tl, vs, {}); return my === token;
}
let AC = null; const ctx = () => { AC ||= new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' }); if (AC.state !== 'running') AC.resume(); return AC; };
function stop() { if (playing) { playing.s.onended = null; try { playing.s.stop(); } catch (e) { } playing = null; } buttons(); }
function start() { if (!mixed || busy) return; const c = ctx(); stop(); if (pos > tl.dur - .15) pos = 0; const s = c.createBufferSource(); s.buffer = mixed; s.connect(c.destination); s.start(0, pos); playing = { s, at: c.currentTime - pos }; buttons(); }
async function show(p, go = true) {
  const my = ++token; stop(); ctx(); P = p; tl = mixed = null; pos = 0; busy = true; buttons();
  try { if (!await build(p, my)) return false; busy = false; status(); dirty = true; if (go) start(); else buttons(); ahead(); return true; } catch (e) { if (my !== token) return false; busy = false; status(); buttons(); oops(e); return false; }
}
// while you watch, the actors already learn the next one, so it starts fast
function ahead() { if (next || touch || Q.has('noahead')) return; const p = next = fresh(clean($('topic').value)); say(p).catch(() => { }); }
function make(kind) { if (exporting) return; const t = clean($('topic').value), p = !kind && next && next.topic === t ? next : fresh(t, kind); next = null; old.push(p); remember(); return show(p); }
function back() { if (exporting || old.length < 2) return; old.pop(); remember(); show(old.at(-1)); }

function frame() {
  requestAnimationFrame(frame); if (!tl || exporting || !mixed) return;
  if (playing) { const n = performance.now(), d = n - (frame.t || n); frame.t = n; if (d < 400) { frame.a = (frame.a || 20) * .92 + d * .08; if (frame.a > 48 && film.lens.q) { film.lens.q = 0; frame.a = 20; } } pos = Math.max(0, AC.currentTime - playing.at - (AC.outputLatency || 0)); dirty = true; if (pos >= tl.dur) { stop(); pos = tl.dur; if (auto) { make(); return; } } }
  if (!dirty) return; dirty = false; const v = $('view'); film.compose(v.getContext('2d'), Math.min(pos, tl.dur - .001), v.width, v.height); $('seek').value = pos / tl.dur * 1000;
}

async function save() {
  if (busy || exporting || !mixed) return null; stop(); exporting = true; stopIt = false; buttons(); const v = $('view'), x = v.getContext('2d'), a = performance.now();
  try {
    film.lens.q = 1; film.setFilm(P, tl, {}); film.setSize(W, H); const blob = await saveVideo({ film, audio: mixed, w: W, h: H, fps: 30, dur: tl.dur, stop: () => stopIt, onp: (k, c) => { const left = Math.ceil((performance.now() - a) / k * (1 - k) / 1000); status(`Saving, ${Math.round(k * 100)}%` + (k > .04 && k < 1 ? ` (${left} s left)` : ''), k, true); x.drawImage(c, 0, 0, v.width, v.height); } });
    status(); if (blob) await deliver(blob, P.title.replace(/[\/:\\?*"<>|]/g, '').trim().slice(0, 70) + '.mp4'); return blob;
  } catch (e) { status(); oops(e); return null; } finally { exporting = false; film.setSize(720, 1280); film.setFilm(P, tl, {}); status(); dirty = true; buttons(); }
}
async function deliver(blob, name) {
  if (native) { const done = new Promise(r => window.__saved = r); native.postMessage({ start: name }); const S = 3 << 18; for (let i = 0; i < blob.size; i += S) { const u = await new Promise((ok, no) => { const f = new FileReader(); f.onload = () => ok(f.result); f.onerror = no; f.readAsDataURL(blob.slice(i, i + S)); }); native.postMessage({ data: u.slice(u.indexOf(',') + 1) }); } native.postMessage({ end: true }); const path = await done; if (!path) throw new Error('The video could not be written to your Movies folder.'); dialog('Your video is saved', el('p', { textContent: `It is in Movies, in the folder ${path.split('/').at(-2)}.` }), el('div', { className: 'row' }, el('button', { className: 'b go', textContent: 'Show in Finder', onclick: () => native.postMessage({ reveal: path }) }), shut('Done'))); return; }
  const file = new File([blob], name, { type: 'video/mp4' }), url = URL.createObjectURL(blob), share = touch && navigator.canShare?.({ files: [file] }), down = () => { const a = el('a', { href: url, download: name }); $('dlg').append(a); a.click(); a.remove(); };
  dialog('Your video is ready', el('p', { textContent: share ? 'Press Share, then "Save Video" to put it in Photos.' : 'Press Download to keep it.' }), el('div', { className: 'row' }, ...(share ? [el('button', { className: 'b go', textContent: 'Share', onclick: () => navigator.share({ files: [file] }).catch(() => { }) })] : []), el('button', { className: 'b' + (share ? '' : ' go'), textContent: 'Download', onclick: down }), shut('Done')));
}
async function credits() { const L = await fetch(new URL('../../inthistown/sfx/credits.json', import.meta.url)).then(r => r.json()).catch(() => []); dialog('Credits', el('p', { textContent: 'If you post a video that uses a recording marked CC BY, write its maker\'s name in your post.' }), ...L.map(c => el('p', { textContent: `${c.title} by ${c.author}. ${c.license}` })), shut('Close')); }

$('make').onclick = () => make(); $('back').onclick = back; $('save').onclick = save; $('cred').onclick = credits; $('big').onclick = start; $('busy').querySelector('button').onclick = () => stopIt = true;
$('view').onclick = () => playing ? stop() : start(); $('auto').onclick = () => { auto = !auto; $('auto').setAttribute('aria-pressed', auto); }; $('seek').oninput = e => { if (!tl) return; const was = playing; stop(); pos = e.target.value / 1000 * tl.dur; dirty = true; if (was) start(); };
$('topic').onkeydown = e => { if (e.key === 'Enter') { e.target.blur(); make(); } }; $('topic').oninput = () => next = null; addEventListener('keydown', e => { if (e.code === 'Space' && !/INPUT|BUTTON/.test(document.activeElement.tagName) && !$('dlg').open) { e.preventDefault(); playing ? stop() : start(); } });
window.fv = { make, back, save, show, fresh, stop, film, get P() { return P; }, get tl() { return tl; }, get mixed() { return mixed; }, get busy() { return busy; }, get playing() { return !!playing; }, get old() { return old; }, timeline, set pos(v) { pos = v; dirty = true; } };
buttons(); frame();
// ?selftest: makes and saves a tiny video, used to check the Mac app
if (TEST) { const p = fresh(''); p.title = 'app test'; p.lines = p.lines.slice(0, 2); await show(p, false); const b = await save(); console.log('SELFTEST', b ? 'ok' : 'FAILED', b?.size, $('dlg').textContent); }
