'use strict';
// Forgiving one slip in a command phrase (Kelly, 2026-12-11: "Fix both first",
// after "Hold my placve" fell through). Kelly's principle is conversational
// freedom, not memorising commands, so one mistyped or misheard letter in a
// command word still counts: "Hold my placve", "Take me bakc", "Remeber that…".
//
// The rules held here, each pinned by test/forgive.test.mjs:
//   - Only words one edit away (a letter added, dropped, changed, or two
//     letters swapped) from a COMMAND WORD below are ever changed, and only
//     when exactly one command word is that close.
//   - A real English word is never changed: "plate", "pace", "here", "held",
//     "have" and the rest of REAL stay as said. REAL was generated from the
//     system word list (/usr/share/dict/words) plus common inflections, so the
//     app does not depend on that file at run time.
//   - The words Kelly asks to keep are never changed: callers match on the
//     tidied text but take the kept words from what Kelly actually said.
//   - Words of one or two letters are never changed.

const COMMAND_WORDS = Object.freeze([
  'hold', 'mark', 'save', 'keep', 'bookmark', 'remember', 'park', 'place', 'spot', 'thread',
  'take', 'bring', 'back', 'where', 'left', 'pick', 'carry', 'capture', 'note', 'forget',
  'remind', 'asked', 'told', 'kept', 'keeping', 'holding', 'remembering', 'commitments', 'thoughts', 'george',
  'jarvis', 'something', 'wanted', 'about', 'going', 'tell', 'committed', 'waiting', 'unfinished', 'decide',
  'close', 'reopen', 'owes',
]);
const REAL = new Set([
  'aback', 'abort', 'abouts', 'abut', 'agoing', 'aiting', 'ake', 'aked', 'aleft', 'alked',
  'alose', 'anted', 'aoing', 'apout', 'aring', 'ark', 'arked', 'arry', 'asaed', 'asaked',
  'ased', 'aseed', 'ashed', 'asker', 'askes', 'askew', 'askred', 'asoked', 'asped', 'assed',
  'asted', 'auked', 'ave', 'awaiting', 'awes', 'bac', 'bach', 'backs', 'bacs', 'baing',
  'baiting', 'bake', 'balk', 'bank', 'banted', 'baring', 'bark', 'barry', 'bask', 'basked',
  'beck', 'beep', 'being', 'bell', 'bering', 'bick', 'bing', 'black', 'bock', 'boing',
  'bold', 'bolding', 'bookmarks', 'boring', 'bote', 'bout', 'bowes', 'brack', 'braing', 'brig',
  'brin', 'brine', 'brings', 'brink', 'brins', 'briny', 'buck', 'buing', 'buring', 'bying',
  'cack', 'cake', 'canted', 'capturer', 'captures', 'cark', 'carr', 'carrs', 'carrys', 'carty',
  'cary', 'casked', 'cave', 'cell', 'charry', 'chold', 'cholding', 'chose', 'cleft', 'clone',
  'closed', 'closen', 'closer', 'closes', 'closet', 'closh', 'clote', 'clove', 'cold', 'colding',
  'commited', 'commitment', 'commitmentes', 'committee', 'committents', 'committer', 'commixted', 'cote', 'cowes', 'curry',
  'dark', 'dave', 'decade', 'decided', 'decider', 'decides', 'decile', 'decode', 'deep', 'deeping',
  'deft', 'deicide', 'dell', 'deride', 'dick', 'doing', 'dote', 'dowes', 'eave', 'eft',
  'egoing', 'ell', 'ering', 'ewes', 'fack', 'fake', 'fanted', 'fell', 'foing', 'fold',
  'folding', 'forge', 'forged', 'forger', 'forges', 'forgets', 'forgot', 'forlet', 'forpet', 'forset',
  'fowes', 'gaing', 'gaiting', 'ganted', 'gave', 'geing', 'gell', 'geoing', 'georges', 'georgie',
  'giing', 'ging', 'gioing', 'glace', 'goaing', 'gobing', 'goding', 'goging', 'goiing', 'goings',
  'gold', 'golding', 'goling', 'gong', 'goning', 'gooing', 'gorge', 'gorget', 'goring', 'gosing',
  'gote', 'goting', 'goying', 'hack', 'hake', 'hanted', 'hark', 'harry', 'hasked', 'have',
  'heft', 'held', 'hell', 'here', 'hick', 'hilding', 'hod', 'hoding', 'hoed', 'hoing',
  'holdings', 'holds', 'hole', 'holeing', 'holing', 'holl', 'holling', 'holm', 'holming', 'holt',
  'holting', 'holy', 'holying', 'hood', 'hooding', 'howes', 'ioing', 'jack', 'jake', 'jarry',
  'jarviss', 'jeep', 'jeeping', 'jell', 'joing', 'jowes', 'kee', 'keeing', 'keek', 'keeking',
  'keel', 'keeling', 'keen', 'keening', 'keepings', 'keeps', 'kees', 'keesing', 'keet', 'keeting',
  'kelep', 'keleping', 'kell', 'kelp', 'kelping', 'kelt', 'kemp', 'kemping', 'kempt', 'kent',
  'kep', 'kepi', 'keping', 'keps', 'kepts', 'ket', 'keup', 'keuping', 'kick', 'koing',
  'lace', 'lack', 'lake', 'lanted', 'lark', 'larry', 'lasked', 'lave', 'leat', 'leep',
  'leeping', 'leet', 'lefts', 'lefty', 'lent', 'lest', 'let', 'lett', 'lick', 'lift',
  'loft', 'loing', 'lose', 'lote', 'lowes', 'mack', 'make', 'mank', 'manted', 'mar',
  'mara', 'marc', 'mare', 'marek', 'mari', 'marka', 'marko', 'marks', 'marl', 'marm',
  'maro', 'marok', 'marry', 'mars', 'mart', 'maru', 'mary', 'mask', 'masked', 'mawk',
  'mell', 'merk', 'mick', 'mirk', 'moing', 'mold', 'molding', 'mote', 'mowes', 'mring',
  'murk', 'nake', 'nanted', 'nark', 'nate', 'nave', 'neep', 'neeping', 'nell', 'nete',
  'nick', 'node', 'noing', 'nome', 'none', 'nope', 'nose', 'not', 'noted', 'noter',
  'notes', 'nots', 'nowes', 'obes', 'odes', 'oees', 'oes', 'ofes', 'oges', 'oging',
  'ohes', 'oing', 'okes', 'old', 'olding', 'oles', 'omes', 'ones', 'opes', 'ores',
  'oring', 'oses', 'owdes', 'owds', 'owe', 'owed', 'owees', 'owen', 'owens', 'ower',
  'owers', 'owkes', 'owks', 'owles', 'owls', 'ownes', 'owns', 'ows', 'owse', 'owses',
  'oxes', 'pace', 'pack', 'paik', 'palace', 'pank', 'panted', 'par', 'para', 'pard',
  'pare', 'pari', 'parka', 'parks', 'parky', 'parr', 'parry', 'pars', 'part', 'parvis',
  'pave', 'pawk', 'peace', 'peck', 'peep', 'peeping', 'pell', 'perk', 'pic', 'pica',
  'pice', 'pici', 'picks', 'picky', 'pico', 'pics', 'pict', 'pik', 'pink', 'pisk',
  'placer', 'places', 'placet', 'plack', 'plage', 'plaice', 'plane', 'plate', 'ploce', 'pock',
  'poing', 'pork', 'pot', 'pote', 'powes', 'preopen', 'prick', 'puck', 'rack', 'rake',
  'ranted', 'rapture', 'rave', 'rebind', 'refind', 'reft', 'remand', 'remembers', 'remend', 'remied',
  'reminds', 'remint', 'reopens', 'repen', 'rewind', 'rick', 'ring', 'roing', 'rote', 'rowes',
  'sabe', 'sack', 'sade', 'safe', 'sage', 'sake', 'saked', 'sale', 'salve', 'same',
  'sane', 'santed', 'sare', 'sark', 'sate', 'sauve', 'saved', 'saver', 'saves', 'saxe',
  'scarry', 'scot', 'seave', 'seep', 'seeping', 'sell', 'sept', 'shave', 'shot', 'sick',
  'slave', 'slot', 'smething', 'snot', 'soing', 'sold', 'solding', 'somethings', 'soot', 'sot',
  'sowes', 'spark', 'spat', 'spave', 'spet', 'spick', 'spit', 'spoe', 'spoot', 'spor',
  'sport', 'spots', 'spout', 'sput', 'stake', 'stave', 'stell', 'stot', 'suave', 'swot',
  'tack', 'tade', 'tae', 'taiting', 'taken', 'taker', 'takes', 'takt', 'taku', 'taky',
  'tald', 'tale', 'tall', 'tame', 'tane', 'tape', 'tare', 'tarry', 'tasked', 'tate',
  'tave', 'teal', 'teel', 'teil', 'tele', 'teli', 'tells', 'tellt', 'telly', 'telt',
  'thaughts', 'there', 'thoughes', 'thoughs', 'thought', 'thoughtes', 'thoughty', 'thoughtys', 'threads', 'thready',
  'threap', 'threat', 'tick', 'tike', 'till', 'toad', 'tod', 'todd', 'toed', 'toing',
  'toke', 'tol', 'tolding', 'toldo', 'tolds', 'tole', 'toled', 'toll', 'tols', 'tolt',
  'tolu', 'tote', 'toughts', 'tould', 'towd', 'towes', 'tread', 'tuke', 'twanted', 'tyke',
  'unfinisheds', 'unfinishes', 'unminished', 'uring', 'veep', 'veeping', 'vell', 'vick', 'vote', 'vowes',
  'wack', 'wafted', 'wafting', 'waifing', 'waiking', 'wailing', 'waining', 'waisting', 'waited', 'waitings',
  'wake', 'walted', 'walting', 'wanded', 'waned', 'waneed', 'wanged', 'wanter', 'wantes', 'wanting',
  'wantyed', 'wanyed', 'wark', 'warnted', 'warted', 'warting', 'wasnted', 'wasted', 'wasting', 'wated',
  'wating', 'watted', 'watting', 'wave', 'weep', 'weeping', 'weft', 'well', 'wented', 'wept',
  'were', 'wes', 'whare', 'whee', 'wheer', 'wheres', 'whiting', 'whore', 'wick', 'winted',
  'witing', 'woes', 'woing', 'wold', 'wolding', 'wonted', 'wote', 'wowes', 'wring', 'writing',
  'yark', 'yell', 'yoing', 'yote', 'yowes', 'yring', 'zanted', 'zoing',
]);

// One edit apart: one insertion, deletion, substitution or adjacent swap.
function oneEdit(a, b) {
  if (a === b) return false;
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1) return false;
  if (la === lb) {
    const diff = [];
    for (let i = 0; i < la; i += 1) if (a[i] !== b[i]) diff.push(i);
    if (diff.length === 1) return true;
    return diff.length === 2 && diff[1] === diff[0] + 1 && a[diff[0]] === b[diff[1]] && a[diff[1]] === b[diff[0]];
  }
  const [s, l] = la < lb ? [a, b] : [b, a];
  let i = 0;
  while (i < s.length && s[i] === l[i]) i += 1;
  return s.slice(i) === l.slice(i + 1);
}

// The command word a slip was meant to be, or null.
function meant(word) {
  const w = word.toLowerCase();
  if (w.length < 3 || COMMAND_WORDS.includes(w) || REAL.has(w)) return null;
  const hits = COMMAND_WORDS.filter((k) => k.length >= 4 && oneEdit(w, k));
  return hits.length === 1 ? hits[0] : null;
}

const keepCase = (orig, word) => (orig[0] === orig[0].toUpperCase() && orig[0] !== orig[0].toLowerCase() ? word[0].toUpperCase() + word.slice(1) : word);

// { text, changed, original(i) }: the text with slips mended, and a way back
// from a position in it to the same position in what Kelly said.
function tidy(text) {
  const src = String(text || '');
  const swaps = [];   // [tidiedStart, originalStart, tidiedLength, originalLength]
  let out = '';
  let last = 0;
  const re = /[A-Za-z]+/g;
  let m;
  while ((m = re.exec(src))) {
    const want = meant(m[0]);
    if (!want) continue;
    out += src.slice(last, m.index);
    swaps.push([out.length, m.index, want.length, m[0].length]);
    out += keepCase(m[0], want);
    last = m.index + m[0].length;
  }
  out += src.slice(last);
  function original(i) {
    let delta = 0;
    for (const [ts, os, tl, ol] of swaps) {
      if (i < ts) break;
      if (i < ts + tl) return os;
      delta = (os + ol) - (ts + tl);
    }
    return i + delta;
  }
  return { text: out, changed: swaps.length > 0, original };
}

module.exports = { tidy, meant, oneEdit, COMMAND_WORDS, REAL };
