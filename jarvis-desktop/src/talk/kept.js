'use strict';
// R1: one capture for what Kelly does not want to forget (founder rulings
// 2026-12-10: "Yes, both" and "Yes, proceed with R1 as designed").
//
// This module only reads words and shapes items. It has no file, network or
// model access. kept-store.js keeps the items; talk-controller.js decides when
// Kelly's words are a capture, a correction or a read-back.
//
// The rules held here, each pinned by test/kept.test.mjs:
//   - Kelly's words are kept whole and unchanged: the file body IS his words.
//   - One capture, two kinds: "thought" or "commitment". JARVIS proposes the
//     kind (kind_proposed_by: jarvis); Kelly can correct it in one sentence.
//   - A commitment is open or closed (Commitments stage, Kelly 2026-12-11:
//     "Approve scope"). R1's "held" still reads, and means open; no file is
//     rewritten to change it. side says whose it is: "mine" (Kelly owes it),
//     "theirs" (owed_by owes it to Kelly) or "decision" (waiting on a decision
//     still to be made; making one never writes decisions.md). owed_to,
//     owed_by and by_when are set only from his own words, as written, never
//     inferred; an item whose names or dates are not in his words does not
//     validate. Closing never deletes: the file stays, with closed_at.
//   - A thought carries the research fields of the design (DESIGN_AND_ROADMAP
//     §2.1). library_category "canon" can only be set by Kelly (invariant 3).
//   - Nothing here sets a reminder, writes now.md or decisions.md, opens
//     anything, or sends anything to a model (invariants 1, 2 and 4).

const FORGIVE = require('./forgive.js');

const SCHEMA = 'jarvis-kept.v1';
const KINDS = Object.freeze(['thought', 'commitment']);
const SIDES = Object.freeze(['mine', 'theirs', 'decision']);
const STATUSES = Object.freeze(['held', 'open', 'closed']);
const BY = Object.freeze(['jarvis', 'kelly']);
const HORIZONS = Object.freeze(['past', 'present', 'next', 'future']);
const CATEGORIES = Object.freeze(['canon', 'research', 'teachings', 'inquiry']);
const DISPOSITIONS = Object.freeze(['capture', 'connect', 'apply-now', 'prepare', 'incubate', 'revisit', 'complete']);
const ATTENTION = Object.freeze(['foreground', 'background', 'peripheral']);
const SOURCE_STATUS = Object.freeze(['UNOPENED', 'OPENED']);
const MAX_WORDS = 150000;
const TITLE_CHARS = 80;
const READBACK_SHOWN = 12;

const str = (x, n) => (typeof x === 'string' ? x.slice(0, n) : '');
const oneOf = (x, list, dflt) => (list.includes(x) ? x : dflt);
const isIso = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?Z$/.test(s) && !Number.isNaN(Date.parse(s));
const strList = (x, max, n) => (Array.isArray(x) ? x.filter((v) => typeof v === 'string' && v.trim()).slice(0, max).map((v) => v.slice(0, n)) : null);

function titleOf(words) {
  const flat = String(words || '').replace(/\s+/g, ' ').trim();
  if (flat.length <= TITLE_CHARS) return flat;
  const cut = flat.slice(0, TITLE_CHARS);
  const sp = cut.lastIndexOf(' ');
  return `${(sp > 40 ? cut.slice(0, sp) : cut).replace(/[\s,.;:—–-]+$/, '')}…`;
}

// ------------------------------------------------------------ proposing a kind
const DAYS = 'monday|tuesday|wednesday|thursday|friday|saturday|sunday';
const MONTHS = 'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const WHEN_RE = new RegExp(
  `\\b(?:by|before|on|due|until)\\s+(?:today|tonight|tomorrow(?:\\s+(?:morning|afternoon|evening|night))?|`
  + `(?:this|next)\\s+(?:week|weekend|month|${DAYS})|${DAYS}|(?:the\\s+)?end\\s+of\\s+(?:the\\s+)?(?:day|week|month)|`
  + `(?:${MONTHS})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|the\\s+\\d{1,2}(?:st|nd|rd|th))\\b`, 'i');
const COMMIT_RE = new RegExp(
  `\\b(?:i\\s+(?:need|have|must|should|promised|owe|said\\s+i\\s*(?:'d|would))|i've\\s+got\\s+to|i\\s+got\\s+to|i'll|i\\s+will|`
  + `remind\\s+me|don't\\s+forget\\s+to|do\\s+not\\s+forget\\s+to|need\\s+to|have\\s+to|gotta|deadline|due|owe|promised)\\b`, 'i');
const IMPERATIVE_RE = /^(?:to\s+)?(?:call|email|e-mail|text|message|pay|send|reply|respond|book|schedule|renew|buy|pick\s+up|follow\s+up|get\s+back\s+to|ask|tell|check\s+on|sign|file|submit|cancel|return)\b/i;
const NOT_A_NAME = new Set(['I', 'George', 'Jarvis', 'JARVIS', 'The', 'A', 'An', 'It', 'That', 'This', 'Today', 'Tomorrow', 'Tonight',
  'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday', 'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December', 'Soullab', 'MAIA']);
// The verb may start a sentence ("Call Morgan"); the name must be capitalised.
const OWED_VERBS = ['promised', 'owe', 'told', 'back to', 'reply to', 'respond to', 'email', 'e-mail', 'call', 'text', 'message', 'send', 'pay', 'ask', 'tell', 'remind']
  .map((v) => `[${v[0].toUpperCase()}${v[0]}]${v.slice(1).replace(/ /g, '\\s+')}`).join('|');
const OWED_RE = new RegExp(`\\b(?:${OWED_VERBS})\\s+([A-Z][a-z]+(?:\\s[A-Z][a-z]+)?)`);

function proposeKind(words) {
  const w = String(words || '').trim();
  return COMMIT_RE.test(w) || IMPERATIVE_RE.test(w) || WHEN_RE.test(w) ? 'commitment' : 'thought';
}

// His own words, exactly as written, or null. Never inferred.
function byWhen(words) {
  const m = WHEN_RE.exec(String(words || ''));
  return m ? m[0] : null;
}
function owedTo(words) {
  const m = OWED_RE.exec(String(words || ''));
  if (!m) return null;
  const name = m[1].split(' ').filter((p) => !NOT_A_NAME.has(p)).join(' ');
  return name && String(words).includes(name) ? name : null;
}

// Whose commitment the words describe. Only Kelly's words name owed_by.
const NAME = "([A-Z][a-z]+(?:\\s[A-Z][a-z]+)?)";
const THEIRS_RES = [
  new RegExp(`^${NAME}\\s+(?:said|says|told me|promised)\\s+(?:(?:she|he|they|that she|that he|that they|it)\\s*(?:'d|’d|would|will|'ll|’ll)|to)\\b`),
  new RegExp(`^${NAME}\\s+(?:owes|still owes)\\s+me\\b`),
  new RegExp(`\\b(?:[Ii]['’]?m|[Ii]\\s+am|[Ww]e['’]?re|[Ww]e\\s+are|[Ss]till)\\s+waiting\\s+(?:on|for)\\s+${NAME}\\s+to\\b`),
  new RegExp(`\\b(?:[Ii]['’]?m|[Ii]\\s+am|[Ww]e['’]?re|[Ww]e\\s+are|[Ss]till)\\s+waiting\\s+(?:on|for)\\s+[\\s\\S]+?\\s+from\\s+${NAME}\\b`),
];
const DECISION_RE = /^(?:i\s+(?:still\s+)?(?:need|have|ought)\s+to|i\s+(?:must|should)|i'?ve\s+got\s+to|we\s+(?:still\s+)?(?:need|have)\s+to)\s+(?:decide|make\s+(?:a|the)\s+(?:decision|call))\b/i;
function proposeSide(words) {
  const w = String(words || '').trim().replace(/^(?:that|to)\s+/i, '');
  for (const re of THEIRS_RES) {
    const m = re.exec(w);
    if (m && !NOT_A_NAME.has(m[1].split(' ')[0])) return { side: 'theirs', owed_by: m[1] };
  }
  if (DECISION_RE.test(w)) return { side: 'decision', owed_by: null };
  return { side: 'mine', owed_by: null };
}

function proposeHorizon(words) {
  const w = String(words || '').toLowerCase();
  if (/\b(?:used to|back when|last (?:year|month|week)|years ago|in the past)\b/.test(w)) return 'past';
  if (/\b(?:someday|some day|one day|eventually|in the future|what if|imagine|could become|might become|long[- ]term)\b/.test(w)) return 'future';
  return 'present';
}

// ------------------------------------------------------------ items
// Builds a new item from Kelly's words. kind is his if he named it.
function buildItem({ words, heard = false, now = new Date(), kind = null, by = null, side = null, owedBy = null }) {
  const text = String(words || '').trim();
  const k = KINDS.includes(kind) ? kind : proposeKind(text);
  const base = {
    schema: SCHEMA,
    kind: k,
    kind_proposed_by: KINDS.includes(kind) ? (by === 'kelly' ? 'kelly' : 'jarvis') : 'jarvis',
    captured: (now instanceof Date ? now : new Date(now)).toISOString(),
    heard: Boolean(heard),
    title: titleOf(text),
    words: text,
  };
  const shaped = withKindFields(base, k);
  if (k === 'commitment') {
    const seen = proposeSide(text);
    shaped.side = SIDES.includes(side) ? side : seen.side;
    shaped.owed_by = shaped.side === 'theirs' ? (owedBy || seen.owed_by) : null;
    if (shaped.side !== 'mine') shaped.owed_to = null;
  }
  return validate(shaped);
}

function withKindFields(item, kind) {
  const words = item.words;
  if (kind === 'commitment') {
    const seen = proposeSide(words);
    return { ...pick(item, ['schema', 'kind_proposed_by', 'captured', 'heard', 'title', 'words']), kind, status: 'open', side: seen.side, owed_to: seen.side === 'mine' ? owedTo(words) : null, owed_by: seen.owed_by, by_when: byWhen(words), closed_at: null };
  }
  return {
    ...pick(item, ['schema', 'kind_proposed_by', 'captured', 'heard', 'title', 'words']),
    kind,
    captured_during: '',
    why_it_caught_me: '',
    source: '',
    source_status: 'UNOPENED',
    evidence_class: 'hypothesis',
    horizon: proposeHorizon(words),
    domains: [],
    library_category: 'research',
    disposition: 'capture',
    attention: 'peripheral',
    connects_to: [],
    resurface_when: '',
    proposed_by: 'jarvis',
  };
}

function pick(o, keys) {
  const out = {};
  for (const k of keys) if (k in o) out[k] = o[k];
  return out;
}

// Kelly corrected the kind: the item is reshaped for the new kind, his words
// and the moment of capture unchanged, and the kind is now his.
function rekind(item, kind) {
  if (!KINDS.includes(kind)) return null;
  return validate(withKindFields({ ...item, kind_proposed_by: 'kelly' }, kind));
}

// Every item is checked whole, whether just made or read from a file. Anything
// that does not fit is refused, never repaired.
function validate(raw) {
  if (!raw || typeof raw !== 'object') return null;
  if (raw.schema !== SCHEMA) return null;
  if (!KINDS.includes(raw.kind) || !BY.includes(raw.kind_proposed_by)) return null;
  if (!isIso(raw.captured)) return null;
  if (typeof raw.words !== 'string' || !raw.words.trim() || raw.words.length > MAX_WORDS) return null;
  const common = {
    schema: SCHEMA,
    kind: raw.kind,
    kind_proposed_by: raw.kind_proposed_by,
    captured: raw.captured,
    heard: raw.heard === true,
    title: titleOf(raw.words),
    words: raw.words,
  };
  if (raw.kind === 'commitment') {
    if (!STATUSES.includes(raw.status)) return null;
    const side = raw.side === undefined || raw.side === null ? 'mine' : raw.side;   // R1 items are Kelly's own
    if (!SIDES.includes(side)) return null;
    const said = (v) => v === null || v === undefined || (typeof v === 'string' && v.trim() !== '' && raw.words.includes(v));
    if (!said(raw.owed_to) || !said(raw.by_when) || !said(raw.owed_by)) return null;
    if (side !== 'theirs' && raw.owed_by) return null;
    const closed = raw.status === 'closed';
    if (closed !== isIso(raw.closed_at)) return null;   // closed exactly when it says when
    return { ...common, status: raw.status, side, owed_to: raw.owed_to ?? null, owed_by: raw.owed_by ?? null, by_when: raw.by_when ?? null, closed_at: closed ? raw.closed_at : null };
  }
  const proposedBy = oneOf(raw.proposed_by, BY, null);
  if (!proposedBy) return null;
  const category = oneOf(raw.library_category, CATEGORIES, null);
  if (!category) return null;
  // Invariant 3: only Kelly can propose canon, and canon here only ever means
  // "proposed for ratification".
  if (category === 'canon' && proposedBy !== 'kelly') return null;
  const domains = strList(raw.domains, 3, 60);
  const connects = strList(raw.connects_to, 20, 300);
  if (!domains || !connects) return null;
  const horizon = oneOf(raw.horizon, HORIZONS, null);
  const disposition = oneOf(raw.disposition, DISPOSITIONS, null);
  const attention = oneOf(raw.attention, ATTENTION, null);
  const sourceStatus = oneOf(raw.source_status, SOURCE_STATUS, null);
  if (!horizon || !disposition || !attention || !sourceStatus) return null;
  return {
    ...common,
    captured_during: str(raw.captured_during, 300),
    why_it_caught_me: str(raw.why_it_caught_me, 2000),
    source: str(raw.source, 600),
    source_status: sourceStatus,
    evidence_class: str(raw.evidence_class, 60) || 'hypothesis',
    horizon,
    domains,
    library_category: category,
    disposition,
    attention,
    connects_to: connects,
    resurface_when: str(raw.resurface_when, 300),
    proposed_by: proposedBy,
  };
}

// ------------------------------------------------------------ the file
// Front matter of one JSON value per line (valid YAML), then Kelly's words
// whole. The words are the record; everything above them describes them.
const FIELD_ORDER = ['schema', 'kind', 'kind_proposed_by', 'captured', 'heard', 'title', 'status', 'side', 'owed_to', 'owed_by', 'by_when', 'closed_at',
  'captured_during', 'why_it_caught_me', 'source', 'source_status', 'evidence_class', 'horizon', 'domains',
  'library_category', 'disposition', 'attention', 'connects_to', 'resurface_when', 'proposed_by'];

function serialize(item) {
  const v = validate(item);
  if (!v) throw new Error('item refused');
  const lines = FIELD_ORDER.filter((k) => k in v).map((k) => `${k}: ${JSON.stringify(v[k])}`);
  return `---\n${lines.join('\n')}\n---\n${v.words}\n`;
}

function parse(raw) {
  if (typeof raw !== 'string' || !raw.startsWith('---\n')) return null;
  const end = raw.indexOf('\n---\n', 3);
  if (end < 0) return null;
  const head = raw.slice(4, end);
  let body = raw.slice(end + 5);
  if (body.endsWith('\n')) body = body.slice(0, -1);
  const fields = {};
  for (const line of head.split('\n')) {
    const m = /^([a-z_]+): (.*)$/.exec(line);
    if (!m || !FIELD_ORDER.includes(m[1]) || m[1] in fields) return null;
    try { fields[m[1]] = JSON.parse(m[2]); } catch { return null; }
  }
  return validate({ ...fields, words: body });
}

function fileName(item, random = Math.random) {
  const stamp = item.captured.slice(0, 19).replace(/:/g, '-');
  let tag = '';
  while (tag.length < 4) tag += Math.floor(random() * 36).toString(36);
  const slug = item.title.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40).replace(/-+$/, '');
  return `${stamp}-${tag.slice(0, 4)}${slug ? `-${slug}` : ''}.md`;
}

// ------------------------------------------------------------ hearing intent
const ADDRESS_RE = /^\s*(?:(?:hey|hi|ok|okay|so|and)\s*,?\s+)?(?:george|jarvis)\s*[,.!:;—–-]*\s*/i;
const LEAD = '[\\s,:;.!—–-]*';
// "Keep this for me" is Kelly's own phrase (2026-12-10): "for me" is never part of the thing kept.
const FOR_ME = '(?:\\s+(?:for\\s+me|in\\s+mind)\\b)?';
// After "keep this / keep that": "for me", a pause mark, or the end. So "keep that
// going" or "keep this simple" is ordinary conversation, never a capture.
const THEN = '(?:\\s+(?:for\\s+me|in\\s+mind)\\b[\\s,:;.!—–-]*|\\s*[,:;.!—–-][\\s,:;.!—–-]*|\\s*$)';
const ASK_YOU = '(?:i\\s+(?:want|need)\\s+you\\s+to\\s+)?';
const KEEP_VERB = '(?:capture|keep|save|note|hold\\s+on(?:\\s+|)to)';
// Families of phrasing, not fixed commands (Kelly, 2026-12-10: "Natural language
// must be the interface, not a set of commands you have to memorize").
// [pattern, kind it implies (or null), whether a trailing "?" makes it a question]
const CAPTURES = [
  [new RegExp(`^(?:i\\s+(?:have|'ve\\s+got|got)\\s+(?:something|a\\s+thing)\\s+i\\s+(?:don't|do\\s+not|dont)\\s+want\\s+to\\s+forget)${LEAD}(?:it'?s\\s+|that\\s+)?([\\s\\S]*)$`, 'i'), null, false],
  [new RegExp(`^(?:i\\s+(?:don't|do\\s+not|dont)\\s+want\\s+to\\s+forget)${LEAD}(?:that\\s+|this${LEAD})?([\\s\\S]*)$`, 'i'), null, false],
  [new RegExp(`^(?:please\\s+)?${ASK_YOU}${KEEP_VERB}\\s+(?:this|that)${THEN}([\\s\\S]*)$`, 'i'), null, false],
  [new RegExp(`^(?:please\\s+)?${ASK_YOU}remember\\s+(?:this|that)${FOR_ME}${LEAD}([\\s\\S]*)$`, 'i'), null, true],
  [new RegExp(`^(?:please\\s+)?${ASK_YOU}(?:remember|keep|note|save|hold\\s+on(?:\\s+|)to)\\s+(?:what\\s+i'?m\\s+(?:about|going)\\s+to\\s+(?:tell|say)(?:\\s+(?:to\\s+)?you)?|something(?:\\s+for\\s+me)?)${LEAD}([\\s\\S]*)$`, 'i'), null, true],
  [new RegExp(`^(?:please\\s+)?(?:make|take)\\s+a\\s+note${FOR_ME}${LEAD}(?:that\\s+|of\\s+this${LEAD})?([\\s\\S]*)$`, 'i'), null, false],
  [new RegExp(`^(?:please\\s+)?(remind\\s+me\\s+(?:to|that|about)\\s+[\\s\\S]+)$`, 'i'), 'commitment', false],
  [new RegExp(`^(?:please\\s+)?(?:don't|dont|do\\s+not)\\s+let\\s+me\\s+forget\\s+to\\b${LEAD}([\\s\\S]*)$`, 'i'), 'commitment', false],
  [new RegExp(`^(?:please\\s+)?(?:don't|dont|do\\s+not)\\s+let\\s+me\\s+forget(?:\\s+(?:this|that|about\\s+this))?${FOR_ME}${LEAD}(?:that\\s+|about\\s+)?([\\s\\S]*)$`, 'i'), null, false],
];

const stripAddress = (t) => String(t || '').replace(ADDRESS_RE, '');
const norm = (t) => String(t || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// null, or { words } (words may be '' when the thing itself comes next), plus
// a kind when the phrasing itself says it.
// `start` is where the words to keep begin in `text` itself.
function captureCore(text) {
  const s1 = stripAddress(text);
  const t = s1.trim();
  const from = (String(text || '').length - s1.length) + (s1.length - s1.trimStart().length);
  if (parseReadBack(t)) return null;   // asking for what is kept never keeps the question
  for (const [re, kind, questionable] of CAPTURES) {
    const m = re.exec(t);
    if (!m) continue;
    const words = (m[1] || '').trim();
    if (questionable && /\?\s*$/.test(t)) return null;   // "remember that meeting?" is a question
    return { words, kind, start: from + m.index + m[0].length - (m[1] || '').length };
  }
  return null;
}

// One slip in a command word still counts ("Remeber that…"), but the words
// kept are always taken from what Kelly actually said (forgive.js).
function parseCapture(text) {
  const plain = captureCore(text);
  if (plain) return { words: plain.words, kind: plain.kind };
  const tidy = FORGIVE.tidy(text);
  if (!tidy.changed) return null;
  const mended = captureCore(tidy.text);
  if (!mended) return null;
  const words = mended.words ? String(text).slice(tidy.original(mended.start)).trim() : '';
  return { words, kind: mended.kind };
}

const CANCEL = new Set(['never mind', 'nevermind', 'cancel', 'nothing', 'forget it', 'no', 'not now']);
function isCancel(text) { return CANCEL.has(norm(stripAddress(text))); }

function parseCorrection(text) {
  const t = norm(stripAddress(text));
  const m = /^(?:no )?(?:actually )?(?:thats|that is|its|it is|make (?:it|that)|mark (?:it|that)(?: as)?|change (?:it|that) to|keep (?:it|that) as|file (?:it|that) as|that should be|it should be)(?: a| an)? (thought|commitment)(?: not a (?:thought|commitment))?(?: please)?$/.exec(t);
  return m ? m[1] : null;
}

// Asking for what is kept is an intent, recognised as two parts (Kelly, 2026-12-10:
// "families of conversational intent, not more hardcoded phrases"):
//   a REQUEST that opens the sentence: a what/which question, "remind me what…",
//   "tell / show / read / list me…", or a yes/no "have I / did I / do you…";
//   and a TARGET naming the keeping itself: Kelly asked / told / wanted JARVIS to
//   remember, keep, hold or not forget; JARVIS was asked to; JARVIS is keeping or
//   holding things (for Kelly); or Kelly's kept thoughts or commitments.
// Both must be there. So "Do you remember what we decided about pricing?" or
// "What are you keeping an eye on?" is ordinary conversation, never a read-back.
// Text is norm()'d first: lower case, apostrophes gone ("I've" is "ive").
const RB_OPEN = '^(?:(?:so|ok|okay|and|hey|um|well|now|just|quickly)\\s+)*(?:(?:can|could|would|will)\\s+you\\s+)?(?:please\\s+)?';
const RB_REQUEST = '(?:what|whats|which|remind me(?: (?:of|about))? (?:what|everything|all|anything)|(?:tell|show|give|read|list|run through|go over)(?: me)?(?: back)?|(?:have|did|do|had) (?:i|we|you)|is there anything|anything)\\b';
const RB_KEEP = '(?:remember|keep|hold(?: on ?to)?|hang on ?to|save|note|capture|store|keep track of)';
const RB_TARGETS = [
  // Kelly asked / told / wanted JARVIS to keep it: "what did I ask you to remember",
  // "what have I told you not to forget", "what Ive asked you to keep".
  `\\b(?:i|ive|id|we|weve)(?: have| had| did)? (?:ask|asked|tell|told|want|wanted|need|needed|get|got|have|had|give|gave)(?: you)? (?:to ${RB_KEEP}|not to forget|to not forget)\\b`,
  // JARVIS was asked to: "what were you asked to remember".
  `\\byou(?: were| have been|ve been| got| been)? (?:asked|told|given) (?:to ${RB_KEEP}|not to forget|to not forget)\\b`,
  // JARVIS is keeping things: "what are you keeping for me", "what have you kept".
  // Only at the end or with "for me", so "keeping an eye on" or "kept from the old design" is not this.
  '\\b(?:(?:are|have|did|were|do) you|you(?:re|ve)?|you (?:are|have|were))(?: been| still)? (?:keeping|kept|keep|holding|held|hold|saving|saved|capturing|captured|storing|stored|noting|noted)(?: on ?to)?(?: for (?:me|us))?(?: (?:so far|right now|now|today|at the moment|lately|at all))?$',
  '\\b(?:(?:are|have|did|were|do) you|you(?:re|ve)?|you (?:are|have|were))(?: been| still)? (?:remembering|remembered|remember) for (?:me|us)\\b',
  // Kelly did the keeping: "what have I captured", "what did I keep".
  '\\b(?:i|ive|we|weve)(?: have| did)? (?:captured|capture|kept|saved)\\b',
  // Kelly's kept things by name: "read me back my thoughts", "which commitments have I".
  // Only as the whole object, so "What are my thoughts on pricing?" stays conversation.
  '\\b(?:my|the)(?: kept)? (?:thoughts|commitments)(?: (?:so far|for me|you have|youre keeping))?$',
].map((s) => new RegExp(s));
const RB_REQUEST_RE = new RegExp(RB_OPEN + RB_REQUEST);

// null, or { only: null | 'thought' | 'commitment' }. One slip in a command
// word still counts ("What did I ask you to remeber?").
function parseReadBack(text) {
  return readBackCore(text) || (() => { const t = FORGIVE.tidy(text); return t.changed ? readBackCore(t.text) : null; })();
}
function readBackCore(text) {
  const t = norm(stripAddress(text));
  const asks = RB_REQUEST_RE.test(t) && RB_TARGETS.some((re) => re.test(t));
  if (!asks) return null;
  const c = /\bcommitments?\b/.test(t);
  const th = /\bthoughts?\b/.test(t);
  return { only: c && !th ? 'commitment' : th && !c ? 'thought' : null };
}

// ------------------------------------------------------------ what George says
function echo(item) {
  if (item.kind === 'commitment') {
    const when = item.by_when ? ` (${item.by_when})` : '';
    return `Kept as a commitment: "${item.title}"${when}. I'm holding it as you said it, with no reminders for now. If it's really just a thought, say so.`;
  }
  return `Kept as a thought: "${item.title}". If it's really a commitment, say so.`;
}

const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const day = (iso) => { const d = new Date(iso); return `${MONTH_NAMES[d.getMonth()]} ${d.getDate()}`; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

function readBack(listing, only = null) {
  if (!listing || listing.status === 'unreadable') {
    return "I can't read what you've asked me to keep on this Mac right now, so I can't tell you what's there. Nothing in it has been changed.";
  }
  // A closed commitment is done: it stays in its file but leaves the read-back.
  const all = (listing.items || []).filter((i) => i.status !== 'closed');
  const items = only ? all.filter((i) => i.kind === only) : all;
  const unread = (listing.unreadable || []).length;
  const unreadNote = unread ? ` ${plural(unread, 'kept file', 'kept files')} couldn't be read; ${unread === 1 ? 'it is' : 'they are'} untouched in the kept folder.` : '';
  if (!items.length) {
    const what = only ? `${only}s` : 'anything';
    return `You haven't asked me to keep ${what} yet. Say "George, remember this" and then the thing, and I'll keep it.${unreadNote}`;
  }
  let head;
  if (only) head = `You've asked me to keep ${plural(items.length, only, `${only}s`)}.`;
  else {
    const c = items.filter((i) => i.kind === 'commitment').length;
    const parts = [c ? plural(c, 'commitment', 'commitments') : '', items.length - c ? plural(items.length - c, 'thought', 'thoughts') : ''].filter(Boolean);
    head = `You've asked me to keep ${plural(items.length, 'thing', 'things')}: ${parts.join(' and ')}.`;
  }
  // One paragraph: replies are shown and spoken as plain text.
  const lines = items.slice(0, READBACK_SHOWN).map((i) => {
    const kind = only ? '' : `${i.kind === 'commitment' ? 'Commitment' : 'Thought'}, `;
    const t = /[.!?…]$/.test(i.title) ? i.title : `${i.title}.`;
    return `${kind}${day(i.captured)}: ${t}`;
  });
  const more = items.length > READBACK_SHOWN ? ` And ${plural(items.length - READBACK_SHOWN, 'older one', 'older ones')}, all still kept.` : '';
  const cut = listing.cut ? ' There are more files than I look through at once; the oldest are still in the folder.' : '';
  return `${head} Newest first. ${lines.join(' ')}${more}${cut}${unreadNote}`;
}

module.exports = {
  SCHEMA, KINDS, SIDES, HORIZONS, CATEGORIES, DISPOSITIONS, READBACK_SHOWN,
  titleOf, proposeKind, proposeSide, byWhen, owedTo, proposeHorizon,
  buildItem, rekind, validate, serialize, parse, fileName,
  parseCapture, parseCorrection, parseReadBack, isCancel, stripAddress,
  echo, readBack,
};
