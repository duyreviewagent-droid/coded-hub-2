// Voice Studio: record your own (real) voice for every line in the story. Recording happens natively in the
// Mac app (your microphone → ~/Library/Application Support/Go to Ryan/voice). In a plain browser there's no
// recorder, and the story is text only.
import { CHAPTERS, BARKS, SPEAKERS } from './story.js';
import * as SND from './audio.js';

export const canRecord = () => !!(window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.voice);
// a stable id for a line
export function lineId(s, text) { let h = 2166136261; for (const c of s + '|' + text) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; } return s + h.toString(36); }
let have = new Set();
export async function refresh() { if (!canRecord()) return have; try { const r = await fetch('uservoice/index.json', { cache: 'no-store' }); have = new Set(await r.json()); } catch { } return have; }
export const hasLine = (s, t) => have.has(lineId(s, t));
export const clipUrl = id => `uservoice/${id}.m4a?v=${stamp[id] || 0}`;
const stamp = {};
// plays your recording of a line; resolves true when it ends, null if there is none
export function playLine(s, t) { const id = lineId(s, t); if (!have.has(id)) return Promise.resolve(null); return SND.playClip(clipUrl(id)); }

// every line in the game, in story order
export function allLines() {
  const out = [];
  CHAPTERS.forEach((c, i) => { for (const [s, t] of c[1]) out.push({ n: i + 1, when: 'start', s, t }); for (const [s, t] of c[2]) out.push({ n: i + 1, when: 'end', s, t }); });
  for (const [k, list] of Object.entries(BARKS)) for (const t of list) out.push({ n: 0, when: k, s: 'T', t });
  return out;
}

// ---- the studio screen
let who = 'C', rec = null, sel = 0, rows = [];
const $ = id => document.getElementById(id);
window.voiceEvent = (ev, id) => {
  if (ev === 'recording') { rec = id; render(); }
  if (ev === 'saved') { rec = null; have.add(id); stamp[id] = Date.now(); SND.forgetClip(`uservoice/${id}.m4a?v=${stamp[id] - 0}`); render(); }
  if (ev === 'deleted') { have.delete(id); render(); }
  if (ev === 'denied') { rec = null; alert('Go to Ryan! needs microphone access to record. Turn it on in System Settings → Privacy & Security → Microphone.'); render(); }
  if (ev === 'error') { rec = null; alert('Could not start recording.'); render(); }
};
const post = m => window.webkit.messageHandlers.voice.postMessage(m);
export async function open() {
  await refresh(); render();
}
function render() {
  const lines = allLines().filter(l => l.s === who);
  rows = lines;
  const tabs = $('vtabs'); tabs.innerHTML = '';
  for (const k of ['C', 'T', 'R', 'G']) {
    const n = allLines().filter(l => l.s === k), got = n.filter(l => have.has(lineId(l.s, l.t))).length;
    const b = document.createElement('button'); b.className = k === who ? 'on' : ''; b.textContent = `${SPEAKERS[k].name} (${got}/${n.length})`;
    b.onclick = () => { if (rec) return; who = k; sel = 0; render(); }; tabs.appendChild(b);
  }
  $('vnote').innerHTML = canRecord()
    ? 'Click <b>● Record</b>, read the line out loud, then click <b>■ Stop</b>. Keyboard: <b>R</b> record/stop the highlighted line, <b>↑ ↓</b> move, <b>Space</b> play it back. Recorded lines play in the story; lines you haven’t recorded are shown as text.'
    : 'Recording works in the Mac app (it uses your microphone). In a browser the story is text only.';
  const list = $('vlist'); list.innerHTML = '';
  lines.forEach((l, i) => {
    const id = lineId(l.s, l.t), got = have.has(id), isRec = rec === id;
    const d = document.createElement('div'); d.className = 'vrow' + (i === sel ? ' sel' : '') + (got ? ' got' : '');
    d.innerHTML = `<span class="vn">${l.n ? 'Ch ' + l.n + (l.when === 'end' ? ' · end' : '') : 'Tick · ' + l.when}</span><span class="vt">${l.t}</span>`;
    const bs = document.createElement('span'); bs.className = 'vb';
    if (canRecord()) {
      const r = document.createElement('button'); r.textContent = isRec ? '■ Stop' : got ? '● Re-record' : '● Record'; r.className = isRec ? 'recording' : ''; r.disabled = !!rec && !isRec;
      r.onclick = e => { e.stopPropagation(); sel = i; toggle(id); }; bs.appendChild(r);
      if (got) { const p = document.createElement('button'); p.textContent = '▶'; p.onclick = e => { e.stopPropagation(); SND.init(); SND.playClip(clipUrl(id)); }; bs.appendChild(p); const x = document.createElement('button'); x.textContent = '✕'; x.title = 'Delete recording'; x.onclick = e => { e.stopPropagation(); if (confirm('Delete this recording?')) post({ cmd: 'delete', id }); }; bs.appendChild(x); }
    }
    d.appendChild(bs); d.onclick = () => { sel = i; render(); };
    list.appendChild(d);
  });
  const s = list.children[sel]; if (s) s.scrollIntoView({ block: 'nearest' });
}
function toggle(id) { SND.init(); SND.stopClip(); if (rec) post({ cmd: 'stop' }); else post({ cmd: 'record', id }); }
export function key(e) {
  if (!rows.length) return false;
  if (e.code === 'ArrowDown') { if (!rec) { sel = Math.min(rows.length - 1, sel + 1); render(); } return true; }
  if (e.code === 'ArrowUp') { if (!rec) { sel = Math.max(0, sel - 1); render(); } return true; }
  const l = rows[sel], id = lineId(l.s, l.t);
  if (e.code === 'KeyR' && canRecord()) { const wasRec = rec; toggle(id); if (wasRec) setTimeout(() => { sel = Math.min(rows.length - 1, sel + 1); render(); }, 150); return true; }
  if (e.code === 'Space') { SND.init(); if (have.has(id)) SND.playClip(clipUrl(id)); return true; }
  return false;
}
export const reveal = () => canRecord() && post({ cmd: 'reveal' });
export const isRecording = () => !!rec;
