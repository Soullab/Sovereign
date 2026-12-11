'use strict';
// Commitments stage (Kelly, 2026-12-11: "Approve scope"). George helps Kelly
// carry what Kelly owes, what others owe Kelly and what waits on a decision,
// by talking, in the same kept store as R1 (no second place).
//
// This module only reads words and shapes answers. It has no file, network or
// model access; talk-controller.js keeps and closes items through kept-store.js.
//
// The rules held here, each pinned by test/commitments.test.mjs:
//   - Saying something never keeps it (combined candidate, 2026-12-11): the
//     families below are only NOTICED; the model may ask once, and Kelly's
//     "keep it" keeps it. A question is never even noticed.
//   - Read-backs list only open items, in Kelly's own words, numbered so Kelly
//     can name one, and say plainly when there are none.
//   - Closing names the item it closes. An unclear "it" makes George ask which,
//     never guess. "Undo" reopens. Nothing is ever deleted.
//   - No reminders, no connectors, nothing written to now.md or decisions.md,
//     nothing sent to the model.

const FORGIVE = require('./forgive.js');
const { stripAddress, titleOf } = require('./kept.js');

const norm = (t) => String(t || '').toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const withSlips = (fn) => (text) => fn(text) || (() => { const t = FORGIVE.tidy(text); return t.changed ? fn(t.text) : null; })();
const isQuestion = (text) => /\?\s*$/.test(String(text || ''));

// ------------------------------------------------------------ keeping
// Kelly's own words (address removed) are what is kept, whole.
const NAME = '[A-Z][a-z]+(?:\\s[A-Z][a-z]+)?';
const PERSON = `(?:${NAME}|(?:the|my|our)\\s+[a-z]+(?:\\s+[a-z]+)?)`;
const MINE_RE = new RegExp(
  `^(?:[Ii]\\s+(?:still\\s+)?(?:need|have|ought)\\s+to|[Ii]\\s+(?:must|should)|[Ii]['’]?ve\\s+got\\s+to|[Ii]\\s+promised\\s+(?:to|I['’]?d|I\\s+would))\\s+`
  + `(?:get\\s+back\\s+to|reply\\s+to|respond\\s+to|follow\\s+up\\s+with|write\\s+back\\s+to|call\\s+back)\\s+${PERSON}\\b`);
const OWE_RE = new RegExp(`^[Ii]\\s+(?:still\\s+)?owe\\s+${PERSON}\\s+\\S`);
const THEIRS_RE = [
  new RegExp(`^${NAME}\\s+(?:said|says|told me|promised)\\s+(?:(?:she|he|they|that she|that he|that they)\\s*(?:['’]d|would|will|['’]ll)|to)\\s+\\S`),
  new RegExp(`^${NAME}\\s+(?:still\\s+)?owes\\s+me\\s+\\S`),
  new RegExp(`^(?:[Ii]['’]?m|[Ii]\\s+am|[Ww]e['’]?re|[Ww]e\\s+are)\\s+(?:still\\s+)?waiting\\s+(?:on|for)\\s+\\S[\\s\\S]*?\\s+from\\s+${NAME}\\b`),
  new RegExp(`^(?:[Ii]['’]?m|[Ii]\\s+am|[Ww]e['’]?re|[Ww]e\\s+are)\\s+(?:still\\s+)?waiting\\s+(?:on|for)\\s+${NAME}\\s+to\\s+\\S`),
];
const DECIDE_RE = /^(?:[Ii]\s+(?:still\s+)?(?:need|have|ought)\s+to|[Ii]\s+(?:must|should)|[Ii]['’]?ve\s+got\s+to|[Ww]e\s+(?:still\s+)?(?:need|have)\s+to)\s+(?:decide|make\s+(?:a|the)\s+(?:decision|call))\s+(?:whether|if|on|about|between|what|which|how|who|when)\b/;
const NOT_NAMES = new Set(['I', 'George', 'Jarvis', 'JARVIS', 'It', 'That', 'This', 'There', 'We', 'You', 'They', 'He', 'She']);

// null, or { words, side }. Ending with "?" is always conversation.
function parseCommitCore(text) {
  const words = stripAddress(text).trim();
  if (!words || isQuestion(words)) return null;
  const first = words.split(/\s+/)[0].replace(/[^A-Za-z]/g, '');
  if (DECIDE_RE.test(words)) return { words, side: 'decision' };
  if (MINE_RE.test(words) || OWE_RE.test(words)) return { words, side: 'mine' };
  if (!NOT_NAMES.has(first) && THEIRS_RE.slice(0, 2).some((re) => re.test(words))) return { words, side: 'theirs' };
  if (THEIRS_RE.slice(2).some((re) => re.test(words))) return { words, side: 'theirs' };
  return null;
}
// Slips are mended for matching only: the words kept are always as said.
function parseCommit(text) {
  const plain = parseCommitCore(text);
  if (plain) return plain;
  const t = FORGIVE.tidy(text);
  if (!t.changed) return null;
  const mended = parseCommitCore(t.text);
  return mended ? { words: stripAddress(text).trim(), side: mended.side } : null;
}

// "No, they owe me that" and the like, just after something was kept.
function parseSideCorrection(text) {
  const t = norm(stripAddress(text));
  if (/^(?:no )?(?:actually )?(?:(?:they|he|she) owes? me (?:that|this|it)|(?:thats|that is|its|it is) (?:theirs|owed to me|something (?:theyre|they are) doing))$/.test(t)) return 'theirs';
  if (/^(?:no )?(?:actually )?(?:(?:thats|that is|its|it is) (?:mine|on me|for me to do)|i owe (?:that|it|them))$/.test(t)) return 'mine';
  if (/^(?:no )?(?:actually )?(?:(?:thats|that is|its|it is) (?:a decision|something i need to decide|still to decide)|i still need to decide (?:that|it))$/.test(t)) return 'decision';
  return null;
}

// ------------------------------------------------------------ asking
const ASK_OPEN = '^(?:(?:so|ok|okay|and|hey|um|well|now|just|quickly)\\s+)*(?:(?:can|could|would)\\s+you\\s+(?:tell me\\s+)?)?';
const ASKS = [
  ['week', new RegExp(`${ASK_OPEN}(?:what (?:have|did) i (?:committed|commit|promised|promise) to(?: do)?|what (?:are|re) my commitments|what do i (?:owe|have to do)|what am i on the hook for)(?: for| by)? (?:this|the) week$`)],
  ['week', new RegExp(`${ASK_OPEN}what (?:have|did) i (?:committed|commit) to$`)],
  ['waiting', new RegExp(`${ASK_OPEN}(?:what am i (?:still )?waiting (?:for|on)(?: from (?:other people|others|people|anyone|everyone))?|who (?:still )?owes me (?:anything|something|what)|what do (?:other people|others|people) (?:still )?owe me|who am i (?:still )?waiting (?:for|on))$`)],
  ['unfinished', new RegExp(`${ASK_OPEN}(?:what (?:have|did) i (?:leave|left) (?:unfinished|undone|open|hanging)|whats? (?:still )?(?:unfinished|outstanding|undone)(?: for me)?|what (?:is|s) (?:still )?(?:on my plate|open for me)|what (?:havent|have not) i (?:finished|done))$`)],
  ['decisions', new RegExp(`${ASK_OPEN}(?:what (?:do i|have i) (?:still )?(?:need|got|have) to decide|what decisions (?:am i|are) (?:still )?(?:waiting|open|pending|waiting on me)|what am i (?:still )?waiting to decide)$`)],
  ['closed', new RegExp(`${ASK_OPEN}what (?:did|have) i (?:close|closed|finish|finished|get done|got done|done)(?: this week| today| lately)?$`)],
];
const parseAsk = withSlips((text) => {
  const t = norm(stripAddress(text));
  for (const [list, re] of ASKS) if (re.test(t)) return { list };
  return null;
});

// ------------------------------------------------------------ closing
const DONE = '(?:(?:thats|that is|its|it is|this is) (?:done|finished|handled|sorted|taken care of|complete)(?: now)?)';
const CLOSE_IT = '(?:(?:you can |please )?(?:close|mark|tick off|check off|cross off) (?:it|that|this)(?: one)?(?: off)?(?: (?:as )?(?:done|closed|finished|complete))?)';
const CLOSE_IT_RE = new RegExp(`^(?:(?:ok|okay|so|right|great|good|yes|yep|and)\\s+)*(?:${DONE}(?: ${CLOSE_IT})?|${CLOSE_IT}|i (?:did|finished|handled) (?:it|that)(?: ${CLOSE_IT})?)(?: please)?$`);
const ORDINALS = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, last: -1 };
const PICK_RE = /^(?:(?:ok|okay|so|and|yes)\s+)*(?:(?:close|its|it is|i mean|the)\s+)?(?:number\s+|the\s+)?(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|last)(?:\s+one)?(?:\s+please)?$/;
const CLOSE_NAMED_RE = /^(?:(?:ok|okay|so|and)\s+)*(?:close|tick off|check off|cross off|mark (?:done|as done)?)\s+(?:the\s+)?(.+?)(?:\s+one)?(?:\s+(?:as\s+)?(?:done|closed))?(?:\s+please)?$/;
const UNDO_RE = /^(?:(?:no|oops|wait|sorry)\s+)*(?:undo(?: (?:that|it|the close))?|reopen (?:it|that)|open (?:it|that) (?:again|back up)|put (?:it|that) back|that wasnt done|not done(?: yet)?)(?: please)?$/;
const REOPEN_NAMED_RE = /^(?:(?:ok|okay|so|and)\s+)*reopen\s+(?:the\s+)?(.+?)(?:\s+one)?(?:\s+please)?$/;

// null, or { close: 'it', explicit } | { close: 'pick', n } | { close: 'named', words }.
const parseClose = withSlips((text) => {
  const t = norm(stripAddress(text));
  // explicit: Kelly said to close it, not only that something is done.
  if (CLOSE_IT_RE.test(t)) return { close: 'it', explicit: /\b(?:close|mark|tick|check|cross)\b/.test(t) };
  const named = CLOSE_NAMED_RE.exec(t);
  if (named) {
    const pick = PICK_RE.exec(named[1]);
    if (pick) return { close: 'pick', n: toNumber(pick[1]) };
    if (!/^(?:it|that|this|the door|the window|the app|jarvis|george)$/.test(named[1])) return { close: 'named', words: named[1] };
  }
  return null;
});
// A bare "2" or "the second one", only while George is asking which.
function parsePick(text) {
  const m = PICK_RE.exec(norm(stripAddress(text)));
  return m ? toNumber(m[1]) : null;
}
function toNumber(w) { return /^\d+$/.test(w) ? Number(w) : ORDINALS[w]; }
// null, or { undo: true } | { reopen: words }.
const parseUndo = withSlips((text) => {
  const t = norm(stripAddress(text));
  if (UNDO_RE.test(t)) return { undo: true };
  const m = REOPEN_NAMED_RE.exec(t);
  if (m && !/^(?:it|that|this|the app|jarvis)$/.test(m[1])) return { reopen: m[1] };
  return null;
});

// "Keep it" after George asked: { as: null | 'thought' | 'commitment' | 'mine' | 'theirs' | 'decision' }.
const KEEP_IT_RE = /^(?:(?:yes|yeah|yep|ok|okay|sure|please)\s+)*(?:(?:yes|please)\s+)?(?:keep|save|capture|hold on to) (?:it|that|this)(?: (?:as|for) (?:a |an )?(thought|commitment|decision|mine|theirs|something (?:i owe|they owe me)))?(?: please| for me)?$/;
const parseKeepIt = withSlips((text) => {
  const m = KEEP_IT_RE.exec(norm(stripAddress(text)));
  if (!m) return null;
  const as = m[1] === 'something i owe' ? 'mine' : m[1] === 'something they owe me' ? 'theirs' : (m[1] || null);
  return { as };
});
// Taking back what was just kept.
const WITHDRAW_RE = /^(?:(?:no|wait|sorry|actually|oops)\s+)*(?:(?:forget|withdraw|scratch|drop|unkeep) (?:that|it|this)|take (?:that|it) back|dont keep (?:that|it|this)|do not keep (?:that|it|this)|i didnt mean to keep (?:that|it)|never mind dont keep (?:that|it))(?: please)?$/;
const parseWithdraw = withSlips((text) => WITHDRAW_RE.test(norm(stripAddress(text))));
// Deleting for good: { it: true } | { words } | { place: true }.
const DELETE_RE = /^(?:(?:please|ok|okay|and|so)\s+)*(?:delete|erase|remove|permanently delete|wipe)\s+(.+?)(?:\s+(?:for good|permanently|completely|from (?:this mac|my mac|jarvis|your memory)))?(?: please)?$/;
const parseDelete = withSlips((text) => {
  const t = norm(stripAddress(text));
  if (/^(?:(?:please|ok|okay)\s+)*(?:delete|forget|erase|remove) (?:my|that|this|the) (?:held )?place(?: for good| permanently)?(?: please)?$/.test(t)) return { place: true };
  const m = DELETE_RE.exec(t);
  if (!m) return null;
  const what = m[1].replace(/^(?:the|my)\s+/, '').replace(/\s+one$/, '');
  if (/^(?:it|that|this|that one|this one|that thought|that commitment|it from memory)$/.test(what)) return { it: true };
  return { words: what.replace(/^(?:thought|commitment) (?:about|on)\s+/, '') };
});
const parseConfirmDelete = (text) => /^(?:(?:yes|yeah|yep|ok|okay|sure)\s+)*(?:yes|delete it|yes delete it|go ahead(?: and delete it)?|do it|delete it for good)(?: please)?$/.test(norm(stripAddress(text)));

// Items whose words contain every meaningful word Kelly named.
const STOP = new Set(['the', 'a', 'an', 'to', 'about', 'of', 'for', 'with', 'on', 'my', 'one', 'that', 'thing', 'item', 'commitment', 'thought', 'place', 'note']);
function matchByWords(items, words) {
  const want = norm(words).split(' ').filter((w) => w && !STOP.has(w));
  if (!want.length) return [];
  return items.filter((i) => { const have = new Set(norm(i.words).split(' ')); return want.every((w) => have.has(w) || [...have].some((h) => h.startsWith(w) && w.length >= 4)); });
}

// ------------------------------------------------------------ which items
const isOpen = (i) => i.kind === 'commitment' && i.status !== 'closed';
const DAY_RE = /\b(?:today|tonight|tomorrow|this week|end of (?:the )?week|this weekend|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/i;
function startOfWeek(now) {
  const d = new Date(now);
  const back = (d.getDay() + 6) % 7;   // Monday
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - back);
  return d;
}
function selectFor(list, items, now = new Date()) {
  const week = startOfWeek(now);
  const inWeek = (iso) => iso && new Date(iso) >= week;
  switch (list) {
    case 'week': return items.filter((i) => isOpen(i) && i.side === 'mine' && ((i.by_when && DAY_RE.test(i.by_when) && !/\bnext\b/i.test(i.by_when)) || inWeek(i.captured)));
    case 'waiting': return items.filter((i) => isOpen(i) && i.side === 'theirs');
    case 'unfinished': return items.filter((i) => isOpen(i) && i.side !== 'theirs');
    case 'decisions': return items.filter((i) => isOpen(i) && i.side === 'decision');
    case 'closed': return items.filter((i) => i.kind === 'commitment' && i.status === 'closed' && inWeek(i.closed_at));
    case 'open': return items.filter(isOpen);
    default: return [];
  }
}

// ------------------------------------------------------------ what George says
const SHOWN = 9;
const label = (i) => { const t = String(i.title || titleOf(i.words)).replace(/[.!?…]+$/, ''); return i.side === 'theirs' && i.owed_by && !t.startsWith(i.owed_by) ? `${i.owed_by}: ${t}` : t; };
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const EMPTY = {
  week: "Nothing you've told me you're committed to this week. When something comes up, say it, like \"I need to get back to Alex about the venue\".",
  waiting: "You're not waiting on anyone that you've told me about. When someone says they'll do something, tell me, like \"Alex said they'd send the draft\".",
  unfinished: "Nothing is left open that you've told me about.",
  decisions: "No decisions are waiting that you've told me about. Say \"I need to decide whether…\" and I'll keep it.",
  closed: "You haven't closed anything this week.",
  open: 'Nothing is open to close.',
};
const HEAD = {
  week: (n) => `This week you've committed to ${plural(n, 'thing', 'things')}.`,
  waiting: (n) => `You're waiting on ${plural(n, 'thing', 'things')} from other people.`,
  unfinished: (n) => `You have ${plural(n, 'thing', 'things')} still open.`,
  decisions: (n) => `${plural(n, 'decision is', 'decisions are')} waiting.`,
  closed: (n) => `This week you closed ${plural(n, 'thing', 'things')}.`,
};
function numbered(items) {
  return items.slice(0, SHOWN).map((i, k) => {
    const tag = i.side === 'decision' && items.some((x) => x.side !== 'decision') ? 'To decide: ' : '';
    return `${k + 1}, ${tag}${label(i)}.`;
  }).join(' ');
}
function listReply(list, items) {
  if (!items.length) return EMPTY[list];
  const more = items.length > SHOWN ? ` And ${plural(items.length - SHOWN, 'more', 'more')}, all still kept.` : '';
  const tail = list === 'closed' ? ' Say "reopen" and its name if one isn\'t really done.' : ' When one is done, say "close" and its number.';
  return `${HEAD[list](items.length)} ${numbered(items)}${more}${tail}`;
}
function keptReply(item) {
  const t = label(item);
  if (item.side === 'theirs') return `Kept: you're waiting on ${item.owed_by ? `${item.owed_by} for this` : 'this'}: "${t}". If it's really yours to do, say "that's mine".`;
  if (item.side === 'decision') return `Kept as a decision still to make: "${t}". Nothing is decided or recorded. Say "that's done" when you've decided.`;
  return `Kept as yours to do: "${t}". Say "that's done" when it is.`;
}
const askWhich = (items) => `Which one? ${numbered(items)} Say its number.`;
const closed = (item) => `Closed: "${label(item)}". Say "undo" to reopen it.`;
const reopened = (item) => `Reopened: "${label(item)}". It's open again.`;
const KEEP_UNREADABLE = "I can't read what you've kept on this Mac right now, so I haven't changed anything.";
const CHANGE_FAILED = "I couldn't change that on this Mac just now. It's still as it was.";

module.exports = {
  parseCommit, parseSideCorrection, parseAsk, parseClose, parsePick, parseUndo,
  parseKeepIt, parseWithdraw, parseDelete, parseConfirmDelete,
  matchByWords, selectFor, isOpen, startOfWeek,
  listReply, keptReply, askWhich, closed, reopened, EMPTY, KEEP_UNREADABLE, CHANGE_FAILED, SHOWN,
};
