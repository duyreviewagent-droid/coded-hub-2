// The case: who did it, and the trail of facts that proves it. Generated from a seed so every new case
// is different, and checked so exactly one suspect fits all the evidence.
//
// How it is solved (the player is never told this list):
//   1. the body: struck from behind on the RIGHT side of the head  -> a LEFT-handed attacker
//   2. the guest book: smudged signatures show who writes left-handed
//   3. a gold-tipped cigarette crushed into the study rug        -> who smokes that brand (ashtrays in rooms)
//   4. a thread caught on the study door                          -> the colour of the killer's clothes (sometimes)
//   5. alibis at 10:40: the innocent tell the truth and back each other up; the killer lies
//   6. motives: everybody had one; documents in their rooms explain them
// A suspect can only be guilty if they fit 1–4 and have no alibi that someone else confirms.

export const CAST = [
  { id: 'graves', name: 'Arthur Graves', short: 'Graves', role: 'the butler', model: 'butler', he: true, cloth: 'black', clothDesc: 'black tailcoat', room: null, voice: { pitch: 0.8, rate: 0.9, prefer: ['Daniel', 'Arthur', 'Oliver', 'Fred'] }, tone: 'formal' },
  { id: 'hale', name: 'Victoria Hale', short: 'Hale', role: "Lord Blackwood's business partner", model: 'partner', he: false, cloth: 'grey', clothDesc: 'grey trouser suit', room: 'roomW2', voice: { pitch: 1.0, rate: 1.0, prefer: ['Serena', 'Kate', 'Martha', 'Samantha'] }, tone: 'cold' },
  { id: 'leo', name: 'Leo Blackwood', short: 'Leo', role: 'the nephew and heir', model: 'nephew', he: true, cloth: 'blue', clothDesc: 'teal shirt and jeans', room: 'roomW3', voice: { pitch: 1.05, rate: 1.08, prefer: ['Alex', 'Tom', 'Aaron', 'Evan'] }, tone: 'nervous' },
  { id: 'turner', name: 'Max Turner', short: 'Turner', role: 'the family tennis coach', model: 'coach', he: true, cloth: 'blue', clothDesc: 'navy polo shirt', room: 'roomE4', voice: { pitch: 0.95, rate: 1.05, prefer: ['Fred', 'Rishi', 'Lee', 'Reed'] }, tone: 'brash' },
  { id: 'moreau', name: 'Celeste Moreau', short: 'Moreau', role: 'a film actress', model: 'actress', he: false, cloth: 'black', clothDesc: 'black leather coat', room: 'roomE1', voice: { pitch: 1.1, rate: 0.95, prefer: ['Amelie', 'Audrey', 'Thomas', 'Marie'] }, tone: 'dramatic' },
  { id: 'chen', name: 'Dr. Iris Chen', short: 'Dr. Chen', role: 'the family physician', model: 'doctor', he: false, cloth: 'purple', clothDesc: 'plum and grey outfit', room: 'roomE2', voice: { pitch: 1.0, rate: 1.0, prefer: ['Tingting', 'Moira', 'Karen', 'Tessa'] }, tone: 'calm' },
  { id: 'vane', name: 'Ruby Vane', short: 'Ruby', role: 'a jazz singer', model: 'singer', he: false, cloth: 'black', clothDesc: 'black satin dress', room: 'roomE3', voice: { pitch: 1.15, rate: 1.0, prefer: ['Zoe', 'Ava', 'Allison', 'Susan'] }, tone: 'sultry' },
];
export const VICTIM = 'Lord Edmund Blackwood';

const MOTIVES = {
  graves: { doc: 'butler_corner', title: 'Letter of dismissal', text: '"Graves — after thirty-one years your services will no longer be required. You will leave at the end of the month. There will be no pension. — E.B."', short: 'was being dismissed after 31 years, with no pension' },
  hale: { doc: 'roomW2_desk', title: "Solicitor's letter", text: '"Dear Ms Hale, Lord Blackwood has instructed us to dissolve Blackwood & Hale and to pass the company accounts to the police for examination. We advise you to seek counsel."', short: 'faced ruin: he was handing her accounts to the police' },
  leo: { doc: 'roomW3_trunk', title: 'Draft of a new will', text: 'A draft will in Lord Blackwood\'s hand. The line "...my entire estate to my nephew Leo" has been struck out. Beside it: "Leo gets nothing. Not one penny."', short: 'was about to be cut out of the will' },
  turner: { doc: 'roomE4_trunk', title: 'IOU', text: '"I, Max Turner, owe Lord E. Blackwood the sum of £40,000, to be repaid by the first of the month." Underneath, in red ink: "Or I go to the newspapers. — E.B."', short: 'owed him £40,000 he could not pay' },
  moreau: { doc: 'roomE1_desk', title: 'A threatening note', text: '"Celeste — I still have your letters. Every one. The studio would be fascinated. Perhaps the press, too. Let us discuss terms. — E."', short: 'was being blackmailed with old love letters' },
  chen: { doc: 'roomE2_desk', title: 'Letter from the medical board', text: '"Dr Chen, following a complaint from Lord E. Blackwood regarding your prescriptions, a hearing will be held on the 14th. You may lose your licence to practise."', short: 'could lose her medical licence over his complaint' },
  vane: { doc: 'roomE3_trunk', title: 'A photograph', text: 'An old photograph of a young woman holding a baby. On the back: "Margaret and little Ruby, 1932." Underneath, newer ink: "He never acknowledged her. He never will."', short: 'is his daughter, and he refused to acknowledge her' },
};

// rooms people say they were in, with where they sit/stand in that room
const PLACES = ['library', 'lounge', 'dining', 'kitchen', 'hall', 'corridor', 'own'];
const PLACE_NAME = { library: 'the library', lounge: 'the lounge', dining: 'the dining room', kitchen: 'the kitchen', hall: 'the grand hall', corridor: 'the upstairs corridor', own: 'my room' };
const HABITS = {
  gold: { label: 'gold-tipped black cigarettes', room: 'An ashtray full of black cigarette ends, each with a gold band. An expensive Russian brand.', yes: 'Yes. Black Russians, gold tip. A vulgar habit, I know.' },
  cigar: { label: 'cigars', room: 'A cedar box of Havana cigars, two missing. Cigar ash in a tray. No cigarettes.', yes: 'Cigars, now and then. Never cigarettes.' },
  pipe: { label: 'a pipe', room: 'A briar pipe and a tin of cherry tobacco. No cigarette ends anywhere.', yes: 'A pipe, in the evenings. That is all.' },
  menthol: { label: 'menthol cigarettes', room: 'A crumpled pack of menthol cigarettes. White filters, no gold.', yes: 'Menthols. Only menthols, they\'re easier on the voice.' },
  none: { label: 'nothing', room: 'No ashtray, no tobacco. The room smells only of soap and old wood.', yes: 'No, I don\'t smoke. Never have.' },
};

function rng(seed) {
  let s = (Math.imul(seed ^ 0x9e3779b9, 2654435761) >>> 0) % 2147483647; if (s <= 0) s += 2147483646;
  const f = () => (s = (s * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 8; i++) f();          // small seeds start with tiny values; let it run in
  return f;
}

// How hard the deduction is. decoys: innocents who fit every clue (and so must be ruled out by an alibi).
// fibre: chance the thread clue appears (when the killer's clothing colour isn't unique). claimWith: chance
// the killer's lie names another guest, who will then deny it (an easy giveaway).
export const DIFFICULTY = {
  easy: { decoys: [0, 0], fibre: 1, fibreUnique: true, claimWith: 1 },
  intermediate: { decoys: [0, 1], fibre: 1, claimWith: 0.45 },
  hard: { decoys: [1, 1], fibre: 0.6, claimWith: 0.25 },
  master: { decoys: [1, 2], fibre: 0.5, claimWith: 0 },
  hardcore: { decoys: [2, 2], fibre: 0, claimWith: 0 },
};
export function generate(seed, difficulty = 'intermediate') {
  const D = DIFFICULTY[difficulty] || DIFFICULTY.intermediate;
  try { return build(seed, D, D.decoys[0]); } catch { return build(seed, D, Math.max(0, D.decoys[0] - 1)); }   // 2 decoys is rare: settle for 1
}
function build(seed, D, minDecoys) {
  const R = rng(seed);
  const pick = a => a[Math.floor(R() * a.length)];
  const shuffle = a => { const b = a.slice(); for (let i = b.length - 1; i > 0; i--) { const j = Math.floor(R() * (i + 1)); [b[i], b[j]] = [b[j], b[i]]; } return b; };
  for (let attempt = 0; attempt < 6000; attempt++) {
    const ids = CAST.map(c => c.id);
    const killer = pick(ids);
    const K = CAST.find(c => c.id === killer);
    const others = shuffle(ids.filter(i => i !== killer));
    // ---- traits ----
    const left = new Set([killer, ...others.slice(0, 2 + Math.floor(R() * 2))]);
    const goldN = 1 + Math.floor(R() * 2);
    const habit = {};
    const pool = shuffle(ids.filter(i => i !== killer));
    habit[killer] = 'gold';
    pool.forEach((id, i) => { habit[id] = i < goldN ? 'gold' : pick(['cigar', 'pipe', 'menthol', 'none', 'none']); });
    const shared = CAST.filter(c => c.cloth === K.cloth).length >= 2;
    const useFibre = (shared || D.fibreUnique) && R() < D.fibre;
    const fits = id => left.has(id) && habit[id] === 'gold' && (!useFibre || CAST.find(c => c.id === id).cloth === K.cloth);
    const decoys = ids.filter(id => id !== killer && fits(id));
    if (decoys.length < minDecoys || decoys.length > D.decoys[1]) continue;
    // ---- alibis: where everyone really was at 10:40 ----
    const where = {}, with_ = {};
    const innocents = shuffle(ids.filter(i => i !== killer));
    // decoys must be paired with someone (so their alibi is confirmed); then pair a few more
    const unpaired = innocents.slice();
    const pairs = [];
    const takePartner = a => { const i = unpaired.findIndex(x => x !== a); if (i < 0) return null; return unpaired.splice(i, 1)[0]; };
    for (const d of decoys) { const di = unpaired.indexOf(d); if (di < 0) continue; unpaired.splice(di, 1); const p = takePartner(d); if (!p) break; pairs.push([d, p]); }
    while (unpaired.length >= 2 && R() < 0.6 && pairs.length < 3) pairs.push([unpaired.shift(), unpaired.shift()]);
    if (decoys.some(d => !pairs.some(p => p.includes(d)))) continue;
    const places = shuffle(['library', 'lounge', 'dining', 'kitchen', 'hall', 'corridor']);
    let pi = 0;
    for (const [a, b] of pairs) { const pl = places[pi++ % places.length]; where[a] = where[b] = pl; with_[a] = b; with_[b] = a; }
    for (const a of unpaired) { where[a] = R() < 0.55 || !CAST.find(c => c.id === a).room ? places[pi++ % places.length] : 'own'; with_[a] = null; }
    if (killer === 'graves' || !K.room) where[killer] = 'study'; else where[killer] = 'study';
    // the killer's story: alone somewhere quiet, or "with" someone who will say otherwise
    let claim = { place: pick(['library', 'own', 'kitchen', 'corridor']), with: null };
    if (!K.room && claim.place === 'own') claim.place = 'kitchen';
    const loners = unpaired.filter(a => where[a] !== 'own');
    if (R() < D.claimWith && loners.length) { const v = pick(loners); claim = { place: where[v], with: v }; }
    else if (D.claimWith >= 1) continue;   // easy: always a checkable lie
    // the butler's log confirms one innocent pairing or loner time (never the killer)
    const logged = innocents.filter(i => i !== 'graves' && where[i] !== 'own');
    const logFor = logged.length ? pick(logged) : null;
    // witnesses: an innocent near the hall or landing heard something
    const witness = innocents.find(i => where[i] === 'hall' || where[i] === 'corridor') || null;
    // weapon and where it was hidden
    const weapon = pick([
      { id: 'candlestick', name: 'a heavy brass candlestick', from: 'one of the pair from the dining-room sideboard' },
      { id: 'poker', name: 'an iron fireplace poker', from: 'the poker from the lounge fireplace set' },
      { id: 'bust', name: 'a small bronze bust of Napoleon', from: 'the bust that usually sits in the library' },
    ]);
    const hideAt = pick(['umbrella', 'laundry', 'icebox', 'cabinet', 'coats', 'sideboard', 'piano', 'bath_cabinet', 'globe']);
    return { seed, killer, left: [...left], habit, useFibre, fibre: K.cloth, where, with: with_, claim, logFor, witness, weapon, hideAt, decoys, pairs };
  }
  throw new Error('could not build a fair case');
}

// ------------------------------------------------------------------- what things say
const cap = s => s[0].toUpperCase() + s.slice(1);
export function who(id) { return CAST.find(c => c.id === id); }
const placeName = (id, pl) => pl === 'own' ? (who(id).room ? 'my room upstairs' : 'my pantry') : PLACE_NAME[pl];
const placeOther = (id, pl) => pl === 'own' ? `${who(id).he ? 'his' : 'her'} room` : PLACE_NAME[pl];

// Every examinable spot gets a list of findings (title + text); clue ids feed the notebook.
export function clueTexts(C) {
  const K = who(C.killer);
  const out = {};
  const add = (anchor, id, title, text, important = true) => { (out[anchor] ||= []).push({ id, title, text, important }); };
  // the body (anchor placed by main.js next to the corpse)
  add('body', 'body', VICTIM, `Lord Blackwood lies on his back where he fell beside the desk. His wristwatch cracked against the floor: it stopped at 10:40. One heavy blow to the back of the head, on the RIGHT side. He was struck from behind, by someone swinging with their LEFT hand.`);
  add('rug', 'cigarette', 'Cigarette end', 'Crushed into the rug near the body: a black cigarette with a gold band. An expensive Russian brand. Lord Blackwood only ever smoked cigars.');
  add('door_thread', 'fibre', 'Thread on the door hinge', C.useFibre
    ? `Caught on the hinge of the study door: a few ${C.fibre} threads, torn from someone's clothes as they hurried out.`
    : 'The study door hinge has been oiled recently. It doesn\'t make a sound. Someone wanted to come and go quietly.', C.useFibre);
  add('window_study', 'window', 'Study window', 'Latched from the inside, and the sill is dry despite the storm. Nobody came in from outside. The killer is still in this house.');
  add('desk', 'desk', 'The desk', 'Papers scattered as if he was searching for something. A brandy glass, half full. The telephone line has been cut at the wall.', false);
  add('fireplace', 'fireplace', 'Study fireplace', 'Cold ashes and the corner of a burnt photograph. Too little is left to tell who was in it.', false);
  add('safe', 'safe', 'Wall safe', 'Locked and untouched. Whatever the killer wanted, it wasn\'t money.', false);
  add('drinks', 'drinks', 'Drinks trolley', 'Two glasses were poured. One was drunk; the other, on the desk, barely touched. He had a visitor he knew.', false);
  // the hall
  const lefties = C.left.map(i => who(i).name);
  add('guestbook', 'guestbook', 'Guest book', `Everyone signed in on arrival this evening. Fountain pen. Most signatures are clean, but in ${lefties.length} of them the ink is smeared to the right, dragged by the writer's hand: ${listAnd(lefties)}. They write with their left hand.`);
  add('clock', 'clock', 'Grandfather clock', 'It keeps perfect time; Graves winds it every Sunday. The time on Lord Blackwood\'s broken watch can be trusted.', false);
  add('coats', 'coats', 'Coat stand', 'Damp coats and hats. Everybody arrived before the storm broke at nine.', false);
  // the butler's log
  const logLines = ['9:00 pm — Guests arrive. Storm breaking.', '10:15 pm — His Lordship retires to the study. Asks not to be disturbed.'];
  if (C.logFor) {
    const L = who(C.logFor), p = C.where[C.logFor], partner = C.with[C.logFor];
    logLines.push(`10:35 pm — Took a tray of cocoa to ${PLACE_NAME[p]}: ${L.name}${partner ? ` and ${who(partner).name}` : ''}. Stayed until 10:50 mending the fire.`);
  }
  logLines.push('11:10 pm — Took brandy to the study. Found His Lordship. Telephoned nobody: the line was dead.');
  add('butler_log', 'butlerlog', "Butler's log", logLines.join('\n'));
  // the diary
  add('diary', 'diary', "Lord Blackwood's diary", 'The last entry, written this afternoon: "Every one of them has a reason to hate me, and every one of them is coming to dinner. Good. Let them squirm. After tonight, things change for all of them."');
  // ashtrays / tobacco in everyone's room
  for (const c of CAST) {
    const anchor = c.room ? c.room + '_nightstand' : 'butler_corner';
    const text = HABITS[C.habit[c.id]].room;
    if (c.id === 'graves') add('butler_corner', 'habit_' + c.id, "Graves's shelf", `${text} His silver polish and brushes are lined up beside it.`);
    else add(anchor, 'habit_' + c.id, `${c.name}'s nightstand`, text);
  }
  // motives
  for (const c of CAST) { const m = MOTIVES[c.id]; add(m.doc, 'motive_' + c.id, m.title, m.text); }
  // the weapon
  add(C.hideAt, 'weapon', 'The murder weapon', `Hidden here: ${C.weapon.name} — ${C.weapon.from}. It has been wiped, but there is still blood in the grooves.`);
  return out;
}

const listAnd = a => a.length <= 1 ? (a[0] || '') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1];

// answers for an interview
export function answer(C, id, q) {
  const c = who(id), K = id === C.killer;
  const tone = c.tone;
  const flavor = {
    formal: ['If I may say so, sir,', 'Very good, sir.', 'I could not say, sir.'],
    cold: ['Let\'s be quick about this.', 'I don\'t have time for games, detective.', 'Obviously.'],
    nervous: ['Look, I — okay.', 'I didn\'t do anything, alright?', 'I swear.'],
    brash: ['Ha. Alright.', 'Listen, mate,', 'No idea.'],
    dramatic: ['Darling, please.', 'What a dreadful night.', 'Mon dieu.'],
    calm: ['Of course.', 'Let me be precise.', 'I see.'],
    sultry: ['Mm. Ask away, honey.', 'Sugar, I sing for a living, I notice things.', 'Oh, I don\'t know.'],
  }[tone];
  if (q === 'alibi') {
    if (K) {
      const s = C.claim.with ? `I was in ${PLACE_NAME[C.claim.place]} with ${who(C.claim.with).name}. We were together the whole time.` : `I was in ${placeName(id, C.claim.place)}. Alone. I needed some quiet after that dinner.`;
      return `${flavor[0]} At twenty to eleven? ${s}`;
    }
    const pl = C.where[id], partner = C.with[id];
    if (partner) return `${flavor[0]} I was in ${placeName(id, pl)} with ${who(partner).name}, from about half ten until we heard the scream.`;
    return `${flavor[0]} I was in ${placeName(id, pl)}, on my own. Nobody can vouch for me, I'm afraid.`;
  }
  if (q === 'seen') {
    // someone the killer falsely named will deny it
    if (!K && C.claim.with === id) return `${cap(who(C.killer).short)} says that? That's a lie. I was ${C.with[id] ? 'with ' + who(C.with[id]).name : 'alone'} in ${placeName(id, C.where[id])}. I didn't see ${who(C.killer).he ? 'him' : 'her'} at all tonight after dinner.`;
    if (!K && C.witness === id) return `Around twenty to eleven I heard a door on the ground floor, then quick footsteps. Someone in a hurry. I couldn't see who.`;
    if (!K && C.with[id]) return `${who(C.with[id]).name} was with me the whole time. We didn't see anyone else.`;
    if (!K && C.logFor === id) return `Only Graves, when he brought cocoa. He stayed a while, fussing with the fire.`;
    if (K) return `${flavor[2]} I didn't see a thing. This house is so big, people could be anywhere.`;
    return `${flavor[2]} I didn't see anyone. I wish I had.`;
  }
  if (q === 'smoke') {
    const h = C.habit[id];
    if (K) return pick2(C, id, ['Me? No. Filthy habit.', 'Only the occasional cigar, after dinner.', 'I gave up years ago.']);
    return HABITS[h].yes;
  }
  if (q === 'victim') {
    const lines = {
      graves: 'I served His Lordship for thirty-one years. He was... a demanding man. I knew my place.',
      hale: 'We built a company together. Business partners argue. That\'s all it was.',
      leo: 'He was my uncle. He paid for everything. We... didn\'t always get along.',
      turner: 'I taught him tennis. He was a good sport. Mostly.',
      moreau: 'We were friends, once. Long ago, before I was famous.',
      chen: 'I was his doctor for nine years. His heart was weak. I never expected it to end like this.',
      vane: 'He came to all my shows. He liked my voice. That\'s all there was to it.',
    };
    return lines[id];
  }
  if (q === 'motive') {
    const confess = {
      graves: 'You found the letter. Yes, he was dismissing me. After thirty-one years. But I would never raise a hand to him. Never.',
      hale: 'Fine. He was going to the police with the accounts. It would have ruined me. That is exactly why I needed him alive, to negotiate.',
      leo: 'So he was cutting me out. I knew. I was angry, sure. But I came here tonight to beg, not to kill him.',
      turner: 'Forty grand. Yeah. I was going to ask for more time. A dead man can\'t give you more time, can he?',
      moreau: 'Those letters could end my career. I came to buy them back. I brought a cheque, it\'s in my bag. Look for yourself.',
      chen: 'His complaint was unfair and he knew it. I hoped to talk him out of it. I don\'t kill my patients, detective.',
      vane: 'He was my father. Yes. I wanted him to say it, just once. Now he never will.',
    };
    const k = K ? ' ...Why are you looking at me like that?' : '';
    return confess[id] + k;
  }
  if (q === 'lie') {
    // confronted with evidence that contradicts their story
    if (K) return pick2(C, id, ['I... I must have been confused about the time. It\'s been a terrible night.', 'That proves nothing! Anyone could have — I need to sit down.', 'You\'re twisting things. I want a lawyer.']);
    return 'I told you the truth. Check it with the others.';
  }
  return '...';
}
function pick2(C, id, arr) { return arr[(C.seed + id.length * 7) % arr.length]; }

// the solution, told at the end
export function solution(C) {
  const K = who(C.killer);
  const p = K.he ? 'he' : 'she', P = K.he ? 'He' : 'She', hisher = K.he ? 'his' : 'her';
  const lines = [
    `At twenty to eleven, ${K.name} slipped into the study. Lord Blackwood poured two drinks: he knew his visitor.`,
    `When he turned away, ${p} struck him from behind with ${C.weapon.name}, swinging left-handed.`,
    `${P} had been smoking ${hisher} gold-tipped cigarettes while they argued, and crushed one into the rug without thinking.`,
  ];
  if (C.useFibre) lines.push(`Hurrying out, ${p} caught ${hisher} ${K.clothDesc} on the door hinge.`);
  lines.push(`${P} hid the weapon and then claimed to have been ${C.claim.with ? 'with ' + who(C.claim.with).name : 'alone'} in ${placeOther(C.killer, C.claim.place)}.`);
  lines.push(`The motive: ${K.short} ${MOTIVES[C.killer].short}.`);
  return lines;
}

// fixed lines (spoken outside the question/answer system)
export const GREET = {
  graves: 'Good evening, sir. A terrible business. I am at your service.', hale: 'Finally. I hope you\'re quicker than you look.', leo: 'Oh God. You\'re the detective? Look, I didn\'t — what do you need?',
  turner: 'About time somebody official turned up. Go on then, ask.', moreau: 'Detective! Thank heavens. I haven\'t stopped shaking since we heard.', chen: 'Detective. I examined him when he was found. I\'ll help however I can.', vane: 'Well, hello. They sent a real one. Ask me anything, honey.',
};
export const CONFESS = { graves: 'Thirty-one years. He threw me away like a broken plate.', hale: 'He would have destroyed everything I built. I did what I had to.', leo: 'Nothing. He was going to leave me nothing!', turner: 'Forty thousand. I didn\'t have it. I panicked.', moreau: 'He would have ruined me. I wanted my letters back. He laughed at me.', chen: 'Nine years I kept him alive. And he wanted to take my life\'s work.', vane: 'He looked at me and said he had no daughter. So I made sure he had no tomorrow.' };
export const LINES = {
  again: 'Yes, detective?',
  caught: id => `...You can't prove — no. No, you can. ${CONFESS[id]}`,
  wrongFinal: 'Me? You\'re making a terrible mistake, detective.',
  wrongTry: 'Me? Absolutely not. I was nowhere near that study, and you\'ll find I can prove it.',
};
export { MOTIVES, HABITS, PLACE_NAME };
