'use strict';
// R2: the place-keeper, "take me back" (DESIGN_AND_ROADMAP §2.3; founder ruling
// 2026-12-10 on #1974 and #1913: R2 follows an accepted R1; Kelly: "Yes, start R2").
//
// This module only reads words and shapes places. It has no file, network or
// model access. place-store.js keeps the place; talk-controller.js decides when
// Kelly's words hold a place, answer the one next-step question, or ask to go back.
//
// The rules held here, each pinned by test/place.test.mjs:
//   - A place is held only when Kelly asks ("hold my place"). Nothing is held
//     on its own, on Start over, or on quitting (no passive capture).
//   - Every field is words already said, kept as said: the question is Kelly's
//     own words (or the last thing Kelly asked), "found" is JARVIS's last
//     answer, "still open" is the choices that answer left open, and "next" is
//     Kelly's answer to the one question. Nothing is summarised or invented.
//   - "Take me back" answers from the kept place alone. The place is never
//     sent to a model (the same rule as R1's invariant 4).
//   - Holding a new place moves the current one to paused; the newest 7
//     paused places are kept. Going back to a paused place brings it forward.

const SCHEMA = 'place.v1';
const MAX_PAUSED = 7;
const MAX_FIELD = 20000;
const THREAD_CHARS = 80;
const FOUND_SPOKEN = 320;

const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
const isIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s) && !Number.isNaN(Date.parse(s));
const flat = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const norm = (t) => String(t || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const { stripAddress } = require('./kept.js');
const FORGIVE = require('./forgive.js');   // "George, …" / "Hey Jarvis, …": the same address R1 hears

function titleOf(words) {
  const f = flat(words);
  if (f.length <= THREAD_CHARS) return f;
  const cut = f.slice(0, THREAD_CHARS);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > 40 ? cut.slice(0, sp) : cut).trim()}…`;
}

// ------------------------------------------------------------------ the shape
function validPlace(p) {
  if (!p || typeof p !== 'object') return null;
  const question = str(p.question, MAX_FIELD);
  const since = isIso(p.since) ? p.since : null;
  if (!question.trim() || !since) return null;
  const unresolved = Array.isArray(p.unresolved)
    ? p.unresolved.filter((u) => typeof u === 'string' && u.trim()).slice(0, 8).map((u) => u.slice(0, 600))
    : [];
  return {
    thread: str(p.thread, THREAD_CHARS + 1) || titleOf(question),
    question,
    found: str(p.found, MAX_FIELD),
    unresolved,
    next_intended: str(p.next_intended, MAX_FIELD),
    since,
  };
}

function validate(doc) {
  if (!doc || typeof doc !== 'object' || doc.schema !== SCHEMA) return null;
  const foreground = doc.foreground === null ? null : validPlace(doc.foreground);
  if (doc.foreground !== null && !foreground) return null;
  if (!Array.isArray(doc.paused)) return null;
  const paused = [];
  for (const p of doc.paused.slice(0, MAX_PAUSED)) {
    const v = validPlace(p);
    if (!v) return null;   // one bad entry: the whole file is unreadable, never silently thinned
    paused.push(v);
  }
  return { schema: SCHEMA, foreground, paused };
}

const empty = () => ({ schema: SCHEMA, foreground: null, paused: [] });

// A new place becomes the foreground; the old foreground goes to the front of paused.
// Holding the same question again updates that place instead of adding a copy
// (Kelly, 2026-12-11: "Yes, fix both"): any held copy of it, foreground or
// paused, is replaced, and a next step already given is kept until a new one is.
const sameQuestion = (a, b) => norm(a.question) === norm(b.question);
function hold(doc, place) {
  const cur = validate(doc) || empty();
  let next = validPlace(place);
  if (!next) return null;
  const earlier = [cur.foreground, ...cur.paused].find((p) => p && sameQuestion(p, next));
  if (earlier && !next.next_intended && earlier.next_intended) next = { ...next, next_intended: earlier.next_intended };
  const others = [cur.foreground, ...cur.paused].filter((p) => p && !sameQuestion(p, next));
  return { schema: SCHEMA, foreground: next, paused: others.slice(0, MAX_PAUSED) };
}

// Going back to a paused place brings it forward, and the foreground takes its spot.
function bringForward(doc, index) {
  const cur = validate(doc);
  if (!cur || index < 0 || index >= cur.paused.length) return cur;
  const chosen = cur.paused[index];
  const rest = cur.paused.filter((_, i) => i !== index);
  const paused = cur.foreground ? [cur.foreground, ...rest] : rest;
  return { schema: SCHEMA, foreground: chosen, paused: paused.slice(0, MAX_PAUSED) };
}

// ------------------------------------------------------- building a place
// From the conversation the model saw: Kelly's last words to it and its last
// answer, word for word. `history` is talk-controller's model history.
function lastExchange(history) {
  let question = '';
  let found = '';
  let unresolved = [];
  for (let i = (history || []).length - 1; i >= 0; i -= 1) {
    const m = history[i];
    if (!found && m && m.role === 'assistant') {
      try {
        const r = JSON.parse(m.content);
        found = typeof r.answer === 'string' ? r.answer : '';
        unresolved = Array.isArray(r.options)
          ? r.options.map((o) => (typeof o === 'string' ? o : o && typeof o.label === 'string' ? o.label : '')).filter((o) => o.trim())
          : [];
      } catch { found = ''; }
      continue;
    }
    if (m && m.role === 'user' && typeof m.content === 'string' && m.content.startsWith('Kelly says: ')) {
      question = m.content.slice('Kelly says: '.length);
      break;
    }
  }
  return { question, found, unresolved };
}

function buildPlace({ words, thread, history, now }) {
  const ex = lastExchange(history);
  const own = flat(words);
  const question = own || ex.question;
  if (!question.trim()) return null;
  return validPlace({
    thread: flat(thread) ? titleOf(thread) : titleOf(question),
    question,
    found: ex.found,
    unresolved: ex.unresolved,
    next_intended: '',
    since: (now instanceof Date ? now : new Date(now)).toISOString().replace(/\.\d{3}Z$/, 'Z'),
  });
}

// ------------------------------------------------------------------ hearing
// Holding a place is an intent: a request to hold, mark, save, keep, park or
// bookmark "my place" / "my spot" / "this thread", optionally "on <thread>",
// optionally followed by Kelly's own words for what they were working on.
const HOLD_RE = new RegExp(
  '^(?:(?:ok|okay|so|right|alright|before (?:i|we) (?:switch|go|stop)|quickly)[\\s,:;.!—–-]+)*'
  + '(?:(?:can|could|would|will)\\s+you\\s+)?(?:please\\s+)?'
  + '(?:hold|mark|save|keep|bookmark|remember|park)\\s+'
  + '(?:(?:my|our)\\s+(?:place|spot|thread)|this\\s+(?:place|spot|thread))'
  + '(?:\\s+(?:on|in|about)\\s+([^,:;.!?—–]{1,80}?))?'
  + '(?:\\s+(?:for\\s+me|please))?'
  + '(?:\\s*[?]?\\s*$|[\\s]*[,:;.!—–-][\\s,:;.!—–-]*([\\s\\S]*)$)',
  'i',
);

function holdCore(text) {
  const s1 = stripAddress(text);
  const t = s1.trim();
  const from = (String(text || '').length - s1.length) + (s1.length - s1.trimStart().length);
  const m = HOLD_RE.exec(t);
  if (!m) return null;
  return { thread: (m[1] || '').trim(), words: (m[2] || '').trim(), start: from + m.index + m[0].length - (m[2] || '').length };
}

// One slip in a command word still counts ("Hold my placve"); Kelly's own words
// for the question are taken from what Kelly actually said (forgive.js).
function parseHold(text) {
  const plain = holdCore(text);
  if (plain) return { thread: plain.thread, words: plain.words };
  const tidy = FORGIVE.tidy(text);
  if (!tidy.changed) return null;
  const mended = holdCore(tidy.text);
  if (!mended) return null;
  return { thread: mended.thread, words: mended.words ? String(text).slice(tidy.original(mended.start)).trim() : '' };
}

// Going back is an intent too, and only whole short forms count, so "Where was
// I born?" or "What was I doing in March?" stay ordinary conversation.
const BACK_OPEN = '^(?:(?:so|ok|okay|hey|um|right|alright|well|now|and)\\s+)*(?:(?:can|could|would|will)\\s+you\\s+)?(?:please\\s+)?';
const BACK_TAIL = '(?:\\s+(?:please|again|now))?$';
const BACK_PLAIN = [
  `${BACK_OPEN}(?:take|bring|get) me back${BACK_TAIL}`,
  `${BACK_OPEN}(?:take|bring|get) (?:us|me) back (?:to )?(?:where (?:i|we) (?:was|were|left off)|my place|our place|my spot|it|that)${BACK_TAIL}`,
  `${BACK_OPEN}(?:remind me )?where (?:was i|were we|i was|we were|did i leave off|did we leave off|i left off|we left off)(?: (?:up to|at))?(?: with (?:this|that|it))?(?: before)?${BACK_TAIL}`,
  `${BACK_OPEN}what (?:was i|were we) (?:doing|working on|in the middle of|about to do)(?: before| just now| a minute ago)?${BACK_TAIL}`,
  `${BACK_OPEN}(?:lets |let us )?(?:pick up|carry on) (?:where (?:i|we) left off|from (?:where (?:i|we) (?:was|were|left off)|my place))${BACK_TAIL}`,
  `${BACK_OPEN}(?:lets |let us )?(?:go|get) back to (?:where (?:i|we) (?:was|were|left off)|my place|our place)${BACK_TAIL}`,
].map((s) => new RegExp(s));
const BACK_TO = [
  new RegExp(`${BACK_OPEN}(?:take|bring|get) me back to (?:the |my |our )?(.+?)${BACK_TAIL}`),
  new RegExp(`${BACK_OPEN}(?:lets |let us )?(?:go|get) back to (?:the |my |our )?(.+?)${BACK_TAIL}`),
];

// null, or { to: '' } (the foreground) or { to: '<words>' } (a named thread,
// which counts only if a held place matches it; see findPlace).
function parseBack(text) {
  return backCore(text) || (() => { const t = FORGIVE.tidy(text); return t.changed ? backCore(t.text) : null; })();
}
function backCore(text) {
  const t = norm(stripAddress(text));
  if (BACK_PLAIN.some((re) => re.test(t))) return { to: '' };
  for (const re of BACK_TO) {
    const m = re.exec(t);
    if (m) return { to: m[1].replace(/\s+(?:thread|question|conversation|topic)$/, '').trim() };
  }
  return null;
}

const STOP = new Set(['the', 'a', 'an', 'of', 'on', 'to', 'for', 'in', 'my', 'our', 'about', 'with', 'and', 'that', 'this', 'thing', 'stuff', 'thread', 'question']);
// Which held place a named thread means: every meaningful word must appear in
// its thread or question. -1 the foreground, 0.. a paused index, null none.
function findPlace(doc, to) {
  const cur = validate(doc);
  if (!cur) return null;
  const want = norm(to).split(' ').filter((w) => w && !STOP.has(w));
  if (!want.length) return cur.foreground ? -1 : null;
  const hit = (p) => { const hay = ` ${norm(`${p.thread} ${p.question}`)} `; return want.every((w) => hay.includes(` ${w} `) || hay.includes(` ${w}s `)); };
  if (cur.foreground && hit(cur.foreground)) return -1;
  const i = cur.paused.findIndex(hit);
  return i >= 0 ? i : null;
}

const SKIP = new Set(['skip', 'skip it', 'no', 'nothing', 'not sure', 'im not sure', 'dont know', 'i dont know', 'no idea', 'pass', 'not now', 'later', 'cancel', 'forget it', 'nevermind', 'never mind']);
function isSkip(text) { return SKIP.has(norm(stripAddress(text))); }

// ------------------------------------------------------------ what George says
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
function when(iso) {
  const d = new Date(iso);
  let h = d.getHours();
  const ampm = h < 12 ? 'am' : 'pm';
  h = h % 12 || 12;
  return `${MONTHS[d.getMonth()]} ${d.getDate()} at ${h}:${String(d.getMinutes()).padStart(2, '0')} ${ampm}`;
}

// A long answer is read back from its start, cut at a sentence, never mid-word.
function spokenFound(found) {
  const f = flat(found);
  if (f.length <= FOUND_SPOKEN) return f;
  const cut = f.slice(0, FOUND_SPOKEN);
  const dot = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('? '), cut.lastIndexOf('! '));
  if (dot > 80) return `${cut.slice(0, dot + 1)} …`;
  const sp = cut.lastIndexOf(' ');
  return `${cut.slice(0, sp > 80 ? sp : FOUND_SPOKEN)}…`;
}

const quoted = (s) => `"${flat(s).replace(/[.!?]+$/, '')}"`;

function held(place) {
  return `Held your place on ${quoted(place.thread)}. Before we switch, what were you about to do next? Or say "skip".`;
}

function noted(place) {
  return place.next_intended ? `Got it. Next: ${quoted(place.next_intended)}. Say "take me back" when you return.` : 'Okay, held without a next step. Say "take me back" when you return.';
}

function takeBack(place, pausedCount) {
  const parts = [`Here's where you were, ${when(place.since)}. Your question: ${quoted(place.question)}.`];
  parts.push(place.found ? `What we'd found: ${quoted(spokenFound(place.found))}.` : "What we'd found: nothing yet.");
  parts.push(place.unresolved.length ? `Still open: ${place.unresolved.map(quoted).join('; ')}.` : 'Still open: nothing was left open.');
  parts.push(place.next_intended ? `Next, you were going to: ${quoted(place.next_intended)}.` : "Next: you didn't say.");
  if (pausedCount > 0) parts.push(`I'm holding ${pausedCount} earlier ${pausedCount === 1 ? 'place' : 'places'} too.`);
  return parts.join(' ');
}

const NOTHING_HELD = 'I\'m not holding a place for you yet. When you\'re about to switch, say "hold my place" and I\'ll keep where you were.';
const NOTHING_TO_HOLD = 'There\'s nothing in this conversation to hold yet. Say "hold my place" followed by what you\'re working on, and I\'ll keep it.';
const PLACE_FAILED = "I couldn't hold your place on this Mac just now, so it isn't saved. Please jot down where you were until this is fixed.";
const PLACE_UNREADABLE = "I can't read the place I was holding, so I've left it untouched rather than overwrite it. Nothing new is held.";

module.exports = {
  SCHEMA, MAX_PAUSED,
  validate, empty, hold, bringForward, buildPlace, lastExchange,
  parseHold, parseBack, findPlace, isSkip, stripAddress,
  held, noted, takeBack, spokenFound,
  NOTHING_HELD, NOTHING_TO_HOLD, PLACE_FAILED, PLACE_UNREADABLE,
};
