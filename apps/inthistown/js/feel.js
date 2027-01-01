// How each feeling is acted. p: higher or lower, r: how much the melody moves, n: louder or softer, sp: faster or slower,
// sh: shaky, br: breathy, st: how long the big words are held, fall: the end of the line goes up or down
export const EMO = {
  plain: { p: 1, r: 1, n: 0, sp: 1, sh: 0, br: 0, st: 1, fall: 0 }, story: { p: 1, r: 1.3, n: .2, sp: 1, sh: 0, br: .05, st: 1.22, fall: -.03 },
  happy: { p: 1.1, r: 1.5, n: .7, sp: 1.05, sh: 0, br: 0, st: 1.25, fall: .06 }, excited: { p: 1.22, r: 1.7, n: 1.3, sp: 1.1, sh: 0, br: 0, st: 1.35, fall: .05 },
  scared: { p: 1.15, r: 1.15, n: -.4, sp: 1.02, sh: .035, br: .26, st: 1.2, fall: .05 }, spooky: { p: .94, r: 1.15, n: -.6, sp: .9, sh: 0, br: .16, st: 1.3, fall: -.08 },
  whisper: { p: .97, r: .8, n: -1.3, sp: .9, sh: .01, br: .4, st: 1.2, fall: -.03 }, sad: { p: .92, r: .85, n: -.8, sp: .85, sh: .012, br: .18, st: 1.25, fall: -.1 },
  angry: { p: 1.07, r: 1.45, n: 1.6, sp: 1.06, sh: 0, br: 0, st: 1.3, fall: -.1 }, shock: { p: 1.22, r: 1.8, n: 1, sp: .98, sh: .01, br: .08, st: 1.45, fall: .1 },
};
// the numbers above are for a big theatre; people who just tell a story do less of everything, and that sounds more real
const SOFT = { story: .62, plain: 0 }; for (const k in EMO) { const e = EMO[k], f = SOFT[k] ?? .7; for (const q of ['p', 'r', 'sp', 'st']) e[q] = 1 + (e[q] - 1) * f; for (const q of ['n', 'sh', 'br', 'fall']) e[q] *= f; }
export const FEELS = { story: 'Storytelling', happy: 'Happy', excited: 'Excited', scared: 'Scared', spooky: 'Spooky', whisper: 'Whispering', sad: 'Sad', angry: 'Angry', shock: 'Shocked', plain: 'No feeling' };
const R = [
  ['whisper', /\bwhisper\w*|\bshh+|\bquiet(ly)?\b|tried not to breathe|don'?t make a sound|\btiptoe\w*|very slowly|hear my heart/i],
  ['excited', /\bmillion\b|\bi won\b|\bwe won\b|\byay\b|best day|\brich\b|party|birthday|let'?s go|taller!|finally free/i],
  ['angry', /\bget out\b|\byell(ed|ing)?\b|\bangry\b|\bfurious\b|\bi hate\b|how dare|\bstop it\b|so mad/i],
  ['sad', /\bcr(y|ied|ying)\b|\btears\b|\balone\b|\bforg(o|e)t\w*\b|\bmiss(ed)? (him|her|you|them|my)|\bgoodbye\b|never saw (him|her|them)|\bdied\b|did(n't| not) come (back|home)|never came (back|home)/i],
  ['shock', /could ?n[o']t believe|\bsuddenly\b|\bturns out\b|just like that|\bomg\b|\bwhat\?|and then i saw|\bguess what\b|its (eyes|face|mask)|no face/i],
  ['scared', /\bscream\w*|\bscared\b|\bterrified\b|\bafraid\b|\bchas(ed|ing)\b|\bhelp\b|\bran out of the door|\bi (ran|hid)\b|behind me|was open\b/i],
  ['spooky', /\bmonster\b|\bcreature\b|\bthe thing\b|\bghost\b|years? ago|\bdark(ness)?\b|\bknock\w*|\bmidnight\b|\bnever look\b|\bgo outside\b|in the voice of|breathing/i],
  ['happy', /\blaugh\w*|\bfunn(y|iest)\b|\bhappy\b|\blove\b|\bfriend(s)?\b|\bdanc\w+/i],
];
export function feelOf(text, mood, o = {}) {
  if (o.feel) return o.feel; for (const [k, re] of R) if (re.test(text)) { if (k === 'sad' && mood !== 'sad' && /years? ago|monster/i.test(text)) return 'spooky'; if (k === 'spooky' && mood !== 'scary' && !/monster|ghost|creature/i.test(text)) continue; return k; }
  if (/!["”]?$/.test(text)) return mood === 'scary' ? 'scared' : 'excited'; return { scary: 'spooky', sad: 'sad', crazy: 'happy' }[mood] || 'story';
}
