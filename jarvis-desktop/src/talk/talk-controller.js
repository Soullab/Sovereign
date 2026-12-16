'use strict';
// JARVIS talk controller — the only place that joins ears, mind, voice and the
// brief hand-off. Everything privileged happens here in MAIN; the renderer sends
// words, audio bytes, or an id MAIN issued (listen, brief, work item, decision),
// and nothing else.
//
// Rules held here:
//   V-2  Spoken and typed words enter through ONE door: ask({ text }). Listening
//        only turns audio into text and hands it back to be shown; the renderer
//        then asks with that text exactly as if it had been typed. ask() has no
//        notion of where the words came from.
//   V-2  "Stop" (spoken or typed) and the Stop button always stop.
//   V-1  The only outward act is opening a main-composed brief in Claude Code's
//        new-session box, by brief id, after a click. Nothing is sent, executed,
//        or launched; Kelly presses Send in Claude Code himself.
//   #1974 gate 3  The microphone opens only when the talk gate says no speech
//        process is alive. A stop whose exit is not observed in time leaves
//        listening refused (fail closed).

const { createTalkGate } = require('./talk-gate.js');
const SHAPE = require('./reply-shape.js');
const { forPrompt } = require('./shared-work.js');
// One rule for what is private, shared with the cockpit's Presentation mode.
const PRIVACY = require('../cockpit-model.js');
const KEPT = require('./kept.js');
const COMMIT = require('./commitments.js');
const RECALL = require('./recall.js');
const PLACE = require('./place.js');
// Two refusals, deliberately not one sentence. One sentence served both, so in
// eight of its ten uses JARVIS stated a finding it had never reached: asked how
// to use Presentation mode during a live showing (2026-12-16), it answered
// "that touches something private" — a claim about the question that was false.
// WITHHELD is a finding ABOUT A REPLY: something private was detected in it.
// NOT_HERE is a rule ABOUT AN ACT: this is not done in front of the room.
const PRESENTING_WITHHELD = "That touches something private, so I'll keep it for when we're not presenting.";
const PRESENTING_NOT_HERE = "I don't do that while we're presenting. Ask me again once we're done.";

// Presentation mode must be able to explain itself. PRIVATE_RE names 'private',
// 'personal', 'access' and 'account' among its terms and runs over every reply,
// so a plain answer to "how do I use this?" was caught by it and replaced: the
// feature's own help text was unspeakable by the feature's own detector, and
// there was no way to learn the control from inside it.
//
// The design note on PRIVATE_RE is right that a false hide costs nothing on
// stage and a false show cannot be taken back. That asymmetry holds for work
// content. It does not hold for the interface: a false hide there costs Kelly
// the ability to operate the tool while standing in front of the room.
//
// The answer is a fixed sentence, never a model reply. A constant cannot carry
// Kelly's work, so it needs no privacy test and is given none. It is also true
// whenever Presentation mode is on, whatever was asked — so a recognizer that
// fires too eagerly yields an unhelpful answer, never an untrue one.
const PRESENTING_HELP = "Presentation mode is on, so I'm keeping the detail off screen and speaking only about the work. Switch Presenting off and I'll give you the whole picture.";

const MODE = '(presentation mode|presenting mode|presenting)';
const ASKS_ABOUT_PRESENTING = new RegExp([
  `\\b(how|what|whats|what's|why|when)\\b[^?.!]{0,48}\\b${MODE}\\b`,
  `\\b${MODE}\\b[^?.!]{0,48}\\b(mean|means|do|does|doing|work|works|for|on|off|button|toggle|switch|field|mode)\\b`,
  `\\b(understand|explain|confused)\\b[^?.!]{0,48}\\b${MODE}\\b`,
].join('|'), 'i');

// A question about the mode itself, asked while the mode is on. Outside a
// showing nothing is gated, so the model answers as it always did.
function presentingHelp(text, presenting) {
  if (!presenting) return null;
  return ASKS_ABOUT_PRESENTING.test(String(text || '')) ? PRESENTING_HELP : null;
}

// Long text (founder, 2026-12-07: "we need to be able to upload a lot of
// text without it getting cut off"). One message may be up to 150,000
// characters, about 40,000 tokens for English text: a long transcript fits
// whole, with room left in the model's context for up to 200,000 characters
// of earlier conversation and the project standing.
// Nothing is ever cut: a longer message is refused, with a plain notice, and
// Kelly's text stays in the typing box.
const MAX_TEXT = 150000;
const MAX_BRIEFS = 20;
const MAX_HISTORY = 24;
const MAX_TURNS = 200;
// What goes back to the model as earlier conversation: whole exchanges only,
// newest first, up to this many characters. An older long exchange leaves
// the model's view whole, never shortened; it stays whole on screen and in
// the saved conversation.
const HISTORY_CHARS = 200000;
// What is kept on this Mac: the oldest turns leave first once the kept text
// passes this size, so the saved file stays within the store's limit.
const KEPT_CHARS = 3000000;
const CLAUDE_CODE_NEW = 'claude://code/new';
const tooLong = (n) => `That is ${n.toLocaleString('en-US')} characters. JARVIS can take up to ${MAX_TEXT.toLocaleString('en-US')} at once, so nothing was sent. Shorten it or send it in parts.`;

function createTalkController(deps) {
  // Combined candidate state (declared first: ask() may run before the sections below).
  let noticed = null;        // this turn's words that may be a commitment
  let keepOffer = null;      // last turn's, which "keep it" keeps
  let pendingDelete = null;  // { file } or { place: true }, awaiting "yes, delete it"
  let deleteChoices = null;  // { files, turn }: George just asked Kelly which to delete
  let turnNo = 0;            // counts Kelly's turns, so a pending question expires
  const gate = deps.gate || createTalkGate();
  const { stt, thinker, speaker } = deps;
  const getStanding = deps.getStanding || (async () => '');
  const openExternal = deps.openExternal;
  const emit = deps.emit || (() => {});
  const stopTimeoutMs = deps.stopTimeoutMs ?? 1500;
  const setTimer = deps.setTimeout || setTimeout;
  const store = deps.store || null;   // conversation-store.js; null keeps nothing
  const shared = deps.shared || null; // shared-work.js: the bridge to JARVIS in Claude Code
  // brief-library.js: a durable record of every brief drafted (founder request
  // 2026-12-07). Read and record only; it can never open or send a brief, and
  // "Start over" never clears it.
  const briefLibrary = deps.library || null;
  // kept-store.js (R1, founder rulings 2026-12-10): what Kelly asked JARVIS to
  // keep, one file per item. Capture, correction and read-back are answered
  // here, on this Mac: none of them goes to the model, writes the work list or
  // decisions, or opens anything. "Start over" never reaches it.
  const kept = deps.kept || null;
  const places = deps.place || null;   // place-store.js (R2); null holds nothing
  const clock = deps.now || (() => new Date());

  let child = null;           // the live playback process, if any
  let history = [];            // the model's view of the conversation
  let presentFrom = null;      // where Presentation mode began in history
  let turns = [];              // what Kelly sees: the same conversation, in order
  let note = null;             // a plain-language note about the last voice attempt
  const briefs = new Map();    // brief_id -> brief (main-composed)
  let briefSeq = 0;
  let epoch = 0;
  let decisionSeq = 0;               // bumped by Start over; a reply begun before it is dropped

  // ---- the conversation survives closing the app (2026-12-06, R3) ----------
  // Everything loaded is re-validated, so an edited file cannot add an action.
  // A damaged file never stops the app from opening: anything that does not
  // validate is dropped, and if the file cannot be used at all JARVIS starts
  // fresh (review of #2591, 2026-12-06).
  function restore() {
    let saved = null;
    let found = 'unreadable';   // until the file has actually been looked at
    try {
      const r = store ? (typeof store.read === 'function' ? store.read() : { status: 'ok', data: store.load() }) : { status: 'missing', data: null };
      saved = r.data; found = r.status;
      restoreFrom(saved);
    } catch {
      history = []; turns = []; briefs.clear(); briefSeq = 0; presentFrom = null;
      note = 'The saved conversation could not be read, so JARVIS started fresh.';
    }
    // The Library is seeded once from the briefs this file already holds, but
    // only when the file was read, or truly is not there. A file that was
    // refused, damaged or too large leaves the seeding pending, so a later start
    // can try again. It never stops the app from opening.
    try { if (briefLibrary && (found === 'ok' || found === 'missing')) briefLibrary.seedOnce(saved); } catch { /* the Library is optional */ }
  }

  // The model's context is re-checked too: only "Kelly says" turns and replies
  // that pass the reply shape go back to Claude.
  function validHistoryEntry(m) {
    if (!m || typeof m !== 'object' || typeof m.content !== 'string') return null;
    // A user entry must be exactly one of Kelly's restored, visible turns.
    if (m.role === 'user') return m.content.startsWith('Kelly says: ') && kellySaid.has(m.content.slice('Kelly says: '.length)) ? { role: 'user', content: m.content } : null;
    if (m.role === 'assistant') {
      try { return { role: 'assistant', content: JSON.stringify(SHAPE.validateReply(JSON.parse(m.content))) }; } catch { return null; }
    }
    return null;
  }

  let kellySaid = new Set();
  function restoreFrom(saved) {
    if (!saved || typeof saved !== 'object') return;
    kellySaid = new Set((Array.isArray(saved.turns) ? saved.turns.slice(-MAX_TURNS) : [])
      .filter((t) => t && t.who === 'kelly' && typeof t.text === 'string').map((t) => t.text.slice(0, MAX_TEXT)));
    for (const entry of Array.isArray(saved.briefs) ? saved.briefs.slice(-MAX_BRIEFS) : []) {
      if (!Array.isArray(entry) || entry.length !== 2) continue;
      const [id, b] = entry;
      const brief = SHAPE.validateBrief(b);
      if (typeof id === 'string' && /^b\d+-[a-z0-9]+$/.test(id) && brief) briefs.set(id, brief);
    }
    briefSeq = briefs.size;
    // Only whole exchanges survive: Kelly's turn followed by JARVIS's reply,
    // so what goes back to the model never starts or ends mid-exchange.
    // Only the newest entries are checked, so a large saved file stays quick to open.
    const checked = (Array.isArray(saved.history) ? saved.history.slice(-MAX_HISTORY * 4) : []).map(validHistoryEntry);
    const pairs = [];
    for (let i = 0; i + 1 < checked.length; i += 1) {
      if (checked[i] && checked[i].role === 'user' && checked[i + 1] && checked[i + 1].role === 'assistant') {
        pairs.push(checked[i], checked[i + 1]);
        i += 1;
      }
    }
    history = withinBudget(pairs.slice(-MAX_HISTORY));
    turns = [];
    for (const t of Array.isArray(saved.turns) ? saved.turns.slice(-MAX_TURNS) : []) {
      if (!t || typeof t !== 'object') continue;
      if (t.who === 'kelly' && typeof t.text === 'string') {
        turns.push({ who: 'kelly', text: t.text.slice(0, MAX_TEXT), heard: Boolean(t.heard) });
      } else if (t.who === 'jarvis' && t.reply) {
        let reply;
        try { reply = SHAPE.validateReply(t.reply); } catch { continue; }
        // A card is only kept if the brief it opens is the brief it shows.
        const briefId = typeof t.brief_id === 'string' && briefs.has(t.brief_id) && reply.brief
          && sameBrief(briefs.get(t.brief_id), reply.brief) ? t.brief_id : null;
        const decisionId = reply.decision && typeof t.decision_id === 'string' && /^d\d+-[a-z0-9]+$/.test(t.decision_id) ? t.decision_id : null;
        turns.push({
          who: 'jarvis', reply, brief_id: briefId, opened: Boolean(t.opened) && Boolean(briefId),
          decision_id: decisionId,
          // Kelly's words for a decision are always the visible turn just
          // before it, never a hidden field from the file (security review).
          decision_words: decisionId && turns.length && turns[turns.length - 1].who === 'kelly' ? turns[turns.length - 1].text : '',
          recorded: Boolean(decisionId && t.recorded),
        });
      } else if (t.who === 'jarvis' && typeof t.text === 'string') {
        turns.push({ who: 'jarvis', text: t.text.slice(0, 600) });
      }
    }
    // The kept-text budget applies to a restored conversation too.
    keepWithinBudget();
  }

  function persist() {
    if (!store) return true;
    try {
      if (store.save({ turns, history, briefs: [...briefs.entries()] }) === false) throw new Error('not saved');
      return true;
    } catch {
      // Keep talking, but say so: the conversation may not survive closing.
      note = 'This conversation could not be saved on this Mac, so it may be lost when JARVIS closes.';
      publish();
      return false;
    }
  }

  // Drops the oldest whole exchanges until the model's view fits; the latest
  // exchange is always kept.
  let leftView = false;          // an older exchange left the model's view for size
  let leftKept = false;          // the oldest turns were no longer kept, for size
  function withinBudget(h) {
    let out = h;
    const size = (list) => list.reduce((n, m) => n + m.content.length, 0);
    while (out.length > 2 && size(out) > HISTORY_CHARS) { out = out.slice(2); leftView = true; }
    return out;
  }

  function keepWithinBudget() {
    const size = (x) => (typeof x.text === 'string' ? x.text.length : 0) + (x.reply ? JSON.stringify(x.reply).length : 0);
    let total = turns.reduce((n, x) => n + size(x), 0);
    while (turns.length > 1 && total > KEPT_CHARS) { total -= size(turns[0]); turns = turns.slice(1); leftKept = true; }
  }

  function addTurn(t) {
    turns = [...turns, t].slice(-MAX_TURNS);
    keepWithinBudget();
  }

  function conversation() {
    return { turns: JSON.parse(JSON.stringify(turns)) };
  }

  restore();

  const publish = () => {
    const s = { ...gate.snapshot(), note };
    emit(s);
    return s;
  };

  function state() { return { ...gate.snapshot(), note }; }

  async function availability() {
    const [voice] = await Promise.all([speaker.availability()]);
    return {
      ears: stt.availability(),
      mind: thinker.keyAvailability(),
      voice,
    };
  }

  function listenBegin() {
    const r = gate.beginListen();
    publish();
    return r;
  }

  function listenCancel() {
    gate.cancelListen();
    return publish();
  }

  // Audio → text only. Returns the transcript to be shown; it does NOT think.
  async function listenEnd(req) {
    const id = req && typeof req === 'object' ? req.listen_id : null;
    const ended = gate.endListen(id);
    if (!ended.ok) { publish(); return { ok: false, reason: ended.reason }; }
    publish();
    const wav = req.wav;
    const buf = Buffer.isBuffer(wav) ? wav : (wav instanceof Uint8Array ? Buffer.from(wav) : null);
    const result = await stt.transcribe(buf);
    gate.transcribed();
    publish();
    return result.ok ? { ok: true, text: result.text } : { ok: false, reason: result.reason };
  }

  function stop() {
    const r = gate.requestStop();
    if (r.kill && child) {
      const c = child;
      try { c.kill('SIGKILL'); } catch { /* exit or the timeout below decides */ }
      setTimer(() => {
        if (child === c) { gate.stopTimedOut(); note = 'Speech stop could not be confirmed, so listening stays off. Close and reopen JARVIS if this persists.'; publish(); }
      }, stopTimeoutMs);
    }
    note = null;
    return publish();
  }

  function sameBrief(a, b) {
    return JSON.stringify(SHAPE.validateBrief(a)) === JSON.stringify(SHAPE.validateBrief(b));
  }

  function rememberBrief(brief) {
    if (!brief) return null;
    // The same work drafted again keeps its one card (founder, 2026-12-06:
    // "organize this better"), but only if every part of it is the same, so
    // the card shown is always the brief opened (review of #2595).
    for (const [id, b] of briefs) {
      if (sameBrief(b, brief)) return id;
    }
    const id = `b${++briefSeq}-${Date.now().toString(36)}`;
    briefs.set(id, brief);
    while (briefs.size > MAX_BRIEFS) briefs.delete(briefs.keys().next().value);
    // The conversation keeps 20; the Library keeps the record.
    try { if (briefLibrary && !briefLibrary.record(id, brief) && !briefLibrary.saved) libraryNote(); } catch { /* the Library never blocks a brief */ }
    return id;
  }

  function libraryNote() {
    note = 'Soullab\'s Akashic could not be saved on this Mac, so a new brief may be missing from it after JARVIS closes.';
  }

  async function speak(reply, generation) {
    const synth = await speaker.synthesize(SHAPE.speechText(reply));
    if (!synth.ok) { note = synth.reason; publish(); return; }
    const began = gate.beginSpeaking(generation);
    if (!began.ok) { publish(); return; }
    let c;
    try {
      c = speaker.play(synth.audio);
    } catch {
      gate.speechExited();
      note = 'George\'s voice could not play on this Mac.';
      publish();
      return;
    }
    child = c;
    const exited = () => {
      if (child === c) child = null;
      gate.speechExited();
      publish();
    };
    c.once('exit', exited);
    c.once('error', exited);
    publish();
  }

  // THE one door for words, whether Kelly spoke or typed them (V-2).
  async function ask(req) {
    const text = String(req && typeof req === 'object' ? req.text || '' : '').trim();
    const heard = Boolean(req && typeof req === 'object' && req.heard);
    // Presentation mode (show-ready build): Kelly is showing JARVIS to the
    // team. JARVIS sees nothing private and none of the earlier conversation,
    // and a reply that still touches anything private is neither shown nor
    // spoken.
    const presenting = Boolean(req && typeof req === 'object' && req.presentation === true);
    if (presenting && presentFrom === null) presentFrom = history.length;
    if (!presenting) presentFrom = null;
    if (!text) return { ok: false, reason: 'Say or type something first.' };
    // Never cut: too long is refused whole, and says so.
    if (text.length > MAX_TEXT) return { ok: false, too_long: true, reason: tooLong(text.length) };
    if (SHAPE.isStopUtterance(text)) { pendingCapture = null; pendingNext = false; pendingClose = null; commitCtx = null; pendingDelete = null; deleteChoices = null; keepOffer = null; noticed = null; stop(); return { ok: true, stopped: true }; }

    // George must be free to answer BEFORE anything is kept or a place held:
    // words sent while he is still speaking are refused whole, visibly, and
    // nothing is saved (Kelly, 2026-12-11: "fix the save order").
    const began = gate.beginThinking();
    if (!began.ok) return { ok: false, reason: began.reason };
    // A deletion question is answered on the very next turn or not at all, so a
    // late "yes" can never delete something else (privacy review, 2026-12-11).
    turnNo += 1;
    if (pendingDelete && pendingDelete.turn !== turnNo - 1) pendingDelete = null;
    if (deleteChoices && deleteChoices.turn !== turnNo - 1) deleteChoices = null;

    let here = null;
    try { here = presentingHelp(text, presenting) || placeReply(text, presenting) || keptReply(text, heard, presenting); } catch { gate.endThinking(); publish(); return { ok: false, reason: 'JARVIS could not do that just now.' }; }
    if (here) return answerHere(text, heard, here, began);
    lastKept = null;   // a correction applies only to the turn just after a capture
    commitCtx = null; pendingClose = null; lastClosed = null; pendingDelete = null;   // "it" means only what was just said or listed
    keepOffer = noticed; noticed = null;   // words that may be a commitment: offered, never kept, until Kelly says "keep it"
    const myEpoch = epoch;
    leftView = false; leftKept = false;
    addTurn({ who: 'kelly', text, heard });
    persist();
    note = null;
    publish();
    let result;
    try {
      const standing = presenting ? presentingStanding() : withRecall(withSharedWork(await getStanding(text)), text);
      result = await thinker.think({ text, history: presenting ? history.slice(Math.min(presentFrom, history.length)) : history, standing });
    } catch (e) {
      // The real cause, in a few plain words, rather than a bare failure.
      const why = String((e && e.message) || '').replace(/\s+/g, ' ').slice(0, 160);
      result = { ok: false, reason: why ? `JARVIS could not answer (${why}).` : 'JARVIS could not answer.' };
    } finally {
      gate.endThinking();
      publish();
    }
    // Start over while this was being answered: the reply belongs to a
    // conversation that no longer exists, so nothing is kept or saved.
    if (myEpoch !== epoch) return { ok: false, reason: 'Started over.' };
    if (!result.ok) {
      addTurn({ who: 'jarvis', text: `I couldn't answer that just now. ${result.reason || ''}`.trim() });
      persist();
      return { ok: false, reason: result.reason, code: result.code };
    }

    let reply = result.reply;
    if (presenting && PRIVACY.isPrivate(JSON.stringify(reply))) reply = { answer: PRESENTING_WITHHELD, options: [], brief: null, decision: null };
    history = withinBudget([...history, { role: 'user', content: `Kelly says: ${text}` }, { role: 'assistant', content: JSON.stringify(reply) }].slice(-MAX_HISTORY));
    const briefId = rememberBrief(reply.brief);
    const willSpeak = began.generation === gate.generation;
    // A decision is only offered, with "Record this"; nothing is written down
    // until Kelly clicks (founder decision 2026-12-06: "Yes, click to record").
    // Nothing is offered for a reply that arrived after Stop.
    // Offered once: never again for a decision already offered or written down
    // in the same words. A revised decision reads differently, so it is offered
    // (founder refinement 2026-12-06: "continuity must remain open to correction").
    const offer = reply.decision && willSpeak && !alreadyOffered(reply.decision);
    const decisionId = offer ? `d${++decisionSeq}-${Date.now().toString(36)}` : null;
    addTurn({
      who: 'jarvis', reply, brief_id: briefId, opened: false,
      decision_id: decisionId, decision_words: decisionId ? text : '', recorded: false,
    });
    persist();
    // Said plainly, never silent (founder, 2026-12-07): what left, and that it
    // left whole.
    if (leftKept) note = 'The oldest part of this conversation is no longer kept on this Mac, to make room for long text.';
    else if (leftView) note = 'An earlier long piece is no longer in what JARVIS sees of this conversation. It is still here; paste it again if JARVIS needs it.';
    if (leftKept || leftView) publish();
    if (willSpeak) speak(reply, began.generation).catch(() => { note = 'George\'s voice failed for this reply.'; publish(); });
    return { ok: true, reply, brief_id: briefId, spoken: willSpeak ? 'starting' : 'stopped' };
  }

  // ---- R1: keeping what Kelly does not want to forget ------------------------
  let pendingCapture = null;   // "George, remember this." with the thing still to come
  let lastKept = null;         // the file just kept, which Kelly may correct next turn
  const KEEP_FAILED = "I couldn't keep that on this Mac just now, so it isn't saved. Please jot it down somewhere until this is fixed.";

  function keepWords(words, kind, heard, presenting) {
    const item = KEPT.buildItem({ words, heard, now: clock(), kind, by: null });
    if (!kept || !item) { lastKept = null; return KEEP_FAILED; }
    let saved;
    try { saved = kept.add(item); } catch { lastKept = null; return KEEP_FAILED; }
    lastKept = saved.file;
    commitCtx = saved.kind === 'commitment' ? [saved.file] : null;
    // While presenting, nothing Kelly kept is repeated to the room.
    return presenting ? 'Kept.' : KEPT.echo(saved);
  }

  // ---- Commitments: what Kelly owes, is owed, and has still to decide ---------
  // (Kelly, 2026-12-11: "Approve scope"). Same kept store as R1. "It" means only
  // the one item just kept or listed alone; otherwise George asks which.
  let commitCtx = null;      // files just kept or listed, in the order said
  let pendingClose = null;   // files George just asked Kelly to choose among
  let lastClosed = null;     // the file just closed, which "undo" reopens

  function listKept() {
    if (!kept) return null;
    try { const l = kept.list(); return l.status === 'unreadable' ? null : l.items; } catch { return null; }
  }
  function byFile(files, items) { return files.map((f) => items.find((i) => i.file === f)).filter(Boolean); }
  function closeOne(item, presenting) {
    try { kept.update(item.file, { status: 'closed', closed_at: clock().toISOString() }); } catch { return COMMIT.CHANGE_FAILED; }
    lastClosed = item.file; commitCtx = null; pendingClose = null; lastKept = null;
    return presenting ? 'Closed.' : COMMIT.closed(item);
  }
  function reopenOne(item, presenting) {
    try { kept.update(item.file, { status: 'open', closed_at: null }); } catch { return COMMIT.CHANGE_FAILED; }
    lastClosed = null; commitCtx = [item.file];
    return presenting ? 'Reopened.' : COMMIT.reopened(item);
  }
  function chooseAmong(candidates, presenting) {
    if (candidates.length === 1) return closeOne(candidates[0], presenting);
    pendingClose = candidates.slice(0, COMMIT.SHOWN).map((i) => i.file);
    commitCtx = null;
    return presenting ? PRESENTING_NOT_HERE : COMMIT.askWhich(candidates.slice(0, COMMIT.SHOWN));
  }

  // ---- Keeping only when asked; withdrawing; deliberate deletion ---------------
  // (Kelly, 2026-12-11: "Distinguish exploration, intention, commitment and
  // decision without automatically turning everything I say into a
  // responsibility"; "Preserve correction, withdrawal and deliberate deletion.
  // Closing a commitment is not the same as deleting private information.")

  function keepOffered(o, as, heard, presenting) {
    const kind = as === 'thought' ? 'thought' : 'commitment';
    const side = ['mine', 'theirs', 'decision'].includes(as) ? as : o.side;
    const item = KEPT.buildItem({ words: o.words, heard: o.heard || heard, now: clock(), kind, by: as ? 'kelly' : null, side: kind === 'commitment' ? side : null });
    if (!kept || !item) { lastKept = null; return KEEP_FAILED; }
    let saved;
    try { saved = kept.add(item); } catch { lastKept = null; return KEEP_FAILED; }
    lastKept = saved.file; commitCtx = kind === 'commitment' ? [saved.file] : null;
    if (presenting) return 'Kept.';
    return kind === 'commitment' ? COMMIT.keptReply(saved) : KEPT.echo(saved);
  }
  function confirmDelete(item, presenting) {
    deleteChoices = null;
    if (presenting) return PRESENTING_NOT_HERE;   // never confirmed blind, never while presenting
    pendingDelete = { file: item.file, words: item.words, title: item.title, turn: turnNo };
    const what = item.kind === 'thought' ? 'the thought' : 'the commitment';
    return `Delete ${what} "${String(item.title).replace(/[.!?…]+$/, '')}" from this Mac? It can't be brought back. Say "yes, delete it" to go ahead. (To mark a commitment done instead, say "close it".)`;
  }

  // After a deletion or withdrawal: every turn of this conversation that holds
  // the words is replaced, on screen, in the saved copy and in what is sent to
  // Claude later. What was already sent cannot be called back, and is said so.
  const REMOVED = "(removed at Kelly's request)";
  const ALREADY_SENT = "Anything already sent to Claude in earlier messages can't be called back.";
  // Needles are Kelly's own kept words (never a short title on its own, which
  // could match unrelated turns). Matching ignores case, spacing, quotes and
  // JSON escapes, and is by whole words. A short needle (under five words)
  // matches a turn only when it is most of that turn, so "the studio plan"
  // never blanks "The studio plan needs a new budget line for the kiln".
  // Held places that quote the words are redacted too. Returns what was done
  // and what still holds the words, so George says only what is true.
  function purgeConversation(needles, { title = null, places: alsoPlaces = true } = {}) {
    const norm = (s) => String(s || '').toLowerCase().replace(/\\n|\\t|\\"/g, ' ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const list = needles.map((n) => norm(String(n || '').replace(/[.!?…]+$/, ''))).filter((n) => n.length >= 12);
    const out = { saved: true, matched: 0, places: false, library: false, decisions: false, recorded: false };
    if (!list.length) return out;
    const has = (s) => {
      const t = ` ${norm(s)} `;
      return list.some((n) => t.includes(` ${n} `) && (n.split(' ').length >= 5 || n.length / t.trim().length >= 0.5));
    };
    // A long item's title (cut with "…") appears in George's own echo replies.
    const echo = title && /…$/.test(title) ? `"${title.replace(/…$/, '')}` : null;
    const echoed = (s) => Boolean(echo && String(s || '').includes(echo));
    history = history.map((h) => {
      if (!has(h.content)) return h;
      out.matched += 1;
      return h.role === 'user' ? { ...h, content: `Kelly says: ${REMOVED}` } : { ...h, content: JSON.stringify({ answer: REMOVED, options: [], brief: null, decision: null }) };
    });
    for (const [id, b] of [...briefs]) if (has(JSON.stringify(b))) briefs.delete(id);
    turns = turns.map((t) => {
      if (t.who === 'kelly') { if (!has(t.text)) return t; out.matched += 1; return { ...t, text: REMOVED }; }
      const hit = has(t.text) || has(JSON.stringify(t.reply || '')) || has(t.decision_words) || echoed(t.text) || echoed(t.reply && t.reply.answer);
      if (!hit) return t;
      out.matched += 1;
      if (t.recorded) out.recorded = true;
      return { ...t, text: t.text ? REMOVED : t.text, decision_words: '', decision_id: t.recorded ? t.decision_id : null,
        reply: t.reply ? { ...t.reply, answer: REMOVED, options: [], decision: null, brief: null } : t.reply };
    });
    out.saved = persist();
    if (alsoPlaces && places) {
      const now = readPlaces();
      if (now.status === 'ok') {
        // Every text field of a held place (thread, question, found, unresolved,
        // next step) that holds the words is redacted; its time is kept.
        const fix = (pl) => {
          if (!pl || !has(JSON.stringify(pl))) return pl;
          const o = { ...pl };
          for (const [k, v] of Object.entries(pl)) {
            if (k === 'since') continue;
            if (typeof v === 'string' && has(v)) o[k] = k === 'next_intended' ? '' : REMOVED;
            else if (Array.isArray(v)) o[k] = v.filter((x) => !has(typeof x === 'string' ? x : JSON.stringify(x)));
          }
          return o;
        };
        const doc = { ...now.doc, foreground: fix(now.doc.foreground), paused: (now.doc.paused || []).map(fix) };
        if (JSON.stringify(doc) !== JSON.stringify(now.doc)) {
          try { places.write(doc); out.places = 'done'; } catch { out.places = 'failed'; }
        }
      }
    }
    if (places) { const after = readPlaces(); if (after.status === 'ok') out.held = [after.doc.foreground, ...(after.doc.paused || [])].filter(Boolean).length; }
    try { if (briefLibrary && has(JSON.stringify(briefLibrary.list(null)))) out.library = true; } catch { /* the Library is optional */ }
    try { if (shared && has(JSON.stringify(shared.read().decisions))) out.decisions = true; } catch { /* unreadable: nothing claimed */ }
    return out;
  }
  // What George says after a deletion or withdrawal: only what is true.
  function afterPurge(head, r) {
    const parts = [head];
    if (!r.matched) parts.push('Nothing else in this conversation used those exact words.');
    else parts.push(r.saved ? "I've removed those exact words from this conversation." : "I removed those exact words from this conversation on screen, but couldn't save that, so the saved copy may still hold them.");
    if (r.places === 'done') parts.push('I also removed them from a place you held.');
    // Matching is by the exact words kept: said honestly, never implied otherwise.
    parts.push('Anything said about it in other words is still there; click New chat to clear the whole conversation.');
    // New chat never touches held places, so say how to clear one.
    if (r.held) parts.push(`New chat doesn't clear ${r.held === 1 ? 'the place you held' : 'the places you held'}: say "delete my place" to remove the current one.`);
    if (r.places === 'failed') parts.push("A place you held still mentions it: I couldn't change it just now.");
    if (r.library) parts.push('A brief in your Library still contains these words.');
    if (r.decisions) parts.push("A decision you recorded still contains these words and is still sent to Claude with each message; I don't change recorded decisions.");
    else if (r.recorded) parts.push('A decision you recorded is not changed.');
    parts.push(ALREADY_SENT);
    return parts.join(' ');
  }
  function deleteReply(text, presenting) {
    if (pendingDelete) {
      const p = pendingDelete;
      pendingDelete = null;
      if (presenting) return COMMIT.parseConfirmDelete(text) ? PRESENTING_NOT_HERE : null;   // never confirmed in front of the room
      if (COMMIT.parseConfirmDelete(text)) {
        if (p.place) {
          const now = readPlaces();
          if (now.status !== 'ok' || !now.doc.foreground) return PLACE.PLACE_FAILED;
          // Bound to the place George named: if it has changed since, nothing is deleted.
          const fg = now.doc.foreground;
          if (fg.since !== p.since || fg.question !== p.question || fg.next_intended !== p.next_intended) return "That place has changed since I asked, so I haven't deleted anything.";
          const next = now.doc.paused[0] || null;
          try { places.write({ ...now.doc, foreground: next, paused: now.doc.paused.slice(1) }); } catch { return PLACE.PLACE_FAILED; }
          const head = `Deleted that held place from this Mac.${next ? ` Your current place is now "${String(next.question).replace(/[.!?]+$/, '')}".` : ''}`;
          return afterPurge(head, purgeConversation([p.question, p.next_intended], { places: false }));
        }
        try { kept.remove(p.file); } catch { return COMMIT.CHANGE_FAILED; }
        if (lastKept === p.file) lastKept = null;
        commitCtx = null;
        return afterPurge('Deleted. It is no longer kept on this Mac.', purgeConversation([p.words], { title: p.title }));
      }
      if (KEPT.isCancel(text) || /^(?:no|nope|dont|don't|do not)\b/i.test(KEPT.stripAddress(text).trim())) return 'Okay, nothing deleted.';
    }
    const items = () => { const l = listKept(); return l; };
    // Withdrawing what was just kept: immediate, it was only just said.
    if (lastKept && COMMIT.parseWithdraw(text)) {
      const file = lastKept;
      lastKept = null; commitCtx = null;
      let gone;
      try { gone = kept.remove(file); } catch { return COMMIT.CHANGE_FAILED; }
      const r = purgeConversation([gone.words], { title: gone.title });
      if (presenting) return r.saved ? 'Withdrawn.' : "Withdrawn. This conversation couldn't be saved just now.";
      return afterPurge('Withdrawn: it is no longer kept.', r);
    }
    if (deleteChoices) {
      const files = deleteChoices.files;
      deleteChoices = null;
      const n = COMMIT.parsePick(text);
      const list = items();
      if (n && list) {
        const chosen = byFile(files, list)[n === -1 ? files.length - 1 : n - 1];
        if (chosen) return confirmDelete(chosen, presenting);
      }
    }
    const del = COMMIT.parseDelete(text);
    if (!del) return null;
    if (presenting) return PRESENTING_NOT_HERE;   // deleting is never done in front of the room
    if (del.place) {
      const now = readPlaces();
      if (now.status !== 'ok' || !now.doc.foreground) return PLACE.NOTHING_HELD;
      const fg = now.doc.foreground;
      pendingDelete = { place: true, since: fg.since, question: fg.question, next_intended: fg.next_intended, turn: turnNo };
      return `Delete the place you held on "${String(fg.question).replace(/[.!?]+$/, '')}" from this Mac? Say "yes, delete it" to go ahead.`;
    }
    const list = items();
    if (!list) return kept ? COMMIT.KEEP_UNREADABLE : null;
    let candidates;
    if (del.it) {
      const ctx = lastKept ? [lastKept] : (commitCtx || []);
      candidates = byFile(ctx, list);
      if (!candidates.length) return null;
    } else {
      candidates = COMMIT.matchByWords(list, del.words);
      if (!candidates.length) return null;   // "delete the old draft" with nothing kept about it is conversation
    }
    if (candidates.length === 1) return confirmDelete(candidates[0], presenting);
    deleteChoices = { files: candidates.slice(0, COMMIT.SHOWN).map((i) => i.file), turn: turnNo };
    return `Which one should I delete? ${candidates.slice(0, COMMIT.SHOWN).map((i, k) => `${k + 1}, ${String(i.title).replace(/[.!?…]+$/, '')}.`).join(' ')} Say its number.`;
  }

  function commitReply(text, heard, presenting) {
    const o = keepOffer;
    keepOffer = null;
    if (o) {
      const keep = COMMIT.parseKeepIt(text);
      if (keep) return keepOffered(o, keep.as, heard, presenting);
    }
    const deleted = deleteReply(text, presenting);
    if (deleted) return deleted;
    // George asked which one: a number or a name answers it; anything else is itself.
    if (pendingClose) {
      const files = pendingClose;
      pendingClose = null;
      const n = COMMIT.parsePick(text);
      const named = n ? null : COMMIT.parseClose(text);
      const items = listKept();
      const open = items ? byFile(files, items).filter(COMMIT.isOpen) : [];
      // A plain name answers too ("the lease one"), if it fits one they were asked about.
      const byName = !n && !named && !/\?\s*$/.test(text) ? COMMIT.matchByWords(open, text) : [];
      if (byName.length) return chooseAmong(byName, presenting);
      if (n || (named && named.close !== 'it')) {
        if (!items) return COMMIT.KEEP_UNREADABLE;
        const pickN = n || (named.close === 'pick' ? named.n : null);
        if (pickN) {
          const item = open[pickN === -1 ? open.length - 1 : pickN - 1];
          if (item) return closeOne(item, presenting);
          return chooseAmong(open, presenting);
        }
        const hits = COMMIT.matchByWords(open, named.words);
        if (hits.length) return chooseAmong(hits, presenting);
        return chooseAmong(open, presenting);
      }
    }
    if (lastKept) {
      const side = COMMIT.parseSideCorrection(text);
      if (side) {
        const items = listKept();
        const item = items && items.find((i) => i.file === lastKept);
        if (!item) return null;
        const owedBy = side === 'theirs' ? KEPT.proposeSide(item.words).owed_by : null;
        try {
          kept.update(item.file, { kind: 'commitment', kind_proposed_by: 'kelly', status: item.status && item.kind === 'commitment' ? item.status : 'open', side, owed_by: owedBy, owed_to: side === 'mine' ? (item.owed_to ?? KEPT.owedTo(item.words)) : null, by_when: item.by_when ?? KEPT.byWhen(item.words), closed_at: item.closed_at ?? null });
        } catch { return COMMIT.CHANGE_FAILED; }
        lastKept = null; commitCtx = [item.file];
        return side === 'theirs' ? "Changed: you're waiting on that from someone else." : side === 'decision' ? 'Changed: that is now a decision still to make.' : "Changed: that's yours to do.";
      }
    }
    const undo = COMMIT.parseUndo(text);
    if (undo) {
      const items = listKept();
      if (undo.undo) {
        if (!lastClosed) return null;
        if (!items) return COMMIT.KEEP_UNREADABLE;
        const item = items.find((i) => i.file === lastClosed);
        return item ? reopenOne(item, presenting) : COMMIT.CHANGE_FAILED;
      }
      if (!items) return null;
      const hits = COMMIT.matchByWords(items.filter((i) => i.kind === 'commitment' && i.status === 'closed'), undo.reopen);
      if (hits.length === 1) return reopenOne(hits[0], presenting);
      if (hits.length > 1) return presenting ? PRESENTING_NOT_HERE : `More than one closed item matches that. ${hits.slice(0, 3).map((i, k) => `${k + 1}, ${i.title.replace(/[.!?]+$/, '')}.`).join(' ')} Say "reopen" with more of its words.`;
      return null;
    }
    const close = COMMIT.parseClose(text);
    if (close) {
      // A bare "that's done" with nothing just kept or listed is ordinary talk.
      if (close.close === 'it' && !close.explicit && !commitCtx) return null;
      const items = listKept();
      if (!items) return kept ? COMMIT.KEEP_UNREADABLE : null;
      const open = COMMIT.selectFor('open', items);
      if (close.close === 'named') {
        const hits = COMMIT.matchByWords(open, close.words);
        if (!hits.length) return null;   // "close the door" is conversation
        return chooseAmong(hits, presenting);
      }
      const shown = commitCtx ? byFile(commitCtx, items).filter(COMMIT.isOpen) : [];
      if (close.close === 'pick') {
        const from = shown.length ? shown : open;
        const item = from[close.n === -1 ? from.length - 1 : close.n - 1];
        if (item) return closeOne(item, presenting);
        return open.length ? chooseAmong(open, presenting) : COMMIT.EMPTY.open;
      }
      if (shown.length === 1) return closeOne(shown[0], presenting);
      if (!open.length) return COMMIT.EMPTY.open;
      return chooseAmong(shown.length ? shown : open, presenting);
    }
    const ask = COMMIT.parseAsk(text);
    if (ask) {
      lastKept = null;
      if (presenting) return PRESENTING_NOT_HERE;
      const items = listKept();
      if (!items) return KEPT.readBack({ status: 'unreadable' });
      const chosen = COMMIT.selectFor(ask.list, items, clock());
      commitCtx = ask.list === 'closed' ? null : chosen.slice(0, COMMIT.SHOWN).map((i) => i.file);
      return COMMIT.listReply(ask.list, chosen);
    }
    // Saying something is never keeping it: the words are only noticed, the
    // model may ask once, and "keep it" next turn keeps them.
    const commit = COMMIT.parseCommit(text);
    if (commit) noticed = { words: commit.words, side: commit.side, heard };
    return null;
  }

  // The answer, when Kelly's words are about keeping something; otherwise null
  // and the words go to the model as usual.
  function keptReply(text, heard, presenting) {
    if (pendingCapture) {
      const p = pendingCapture;
      pendingCapture = null;
      if (KEPT.isCancel(text)) return 'Okay, nothing kept.';
      return keepWords(text, p.kind, heard, presenting);
    }
    const said = commitReply(text, heard, presenting);
    if (said) return said;
    if (lastKept) {
      const kind = KEPT.parseCorrection(text);
      if (kind) {
        const file = lastKept;
        lastKept = null;
        if (!kept) return KEEP_FAILED;
        try {
          const listing = kept.list();
          const current = listing.items.find((i) => i.file === file);
          if (!current) throw new Error('gone');
          const next = KEPT.rekind(current, kind);
          if (!next) throw new Error('refused');
          kept.update(file, next);
          if (current.kind === kind) return `Yes, it's kept as a ${kind}.`;
        } catch {
          return "I couldn't change that one on this Mac just now. It's still kept as it was.";
        }
        return `Changed: that's now kept as a ${kind}.`;
      }
    }
    const capture = KEPT.parseCapture(text);
    if (capture) {
      if (!capture.words) { pendingCapture = { kind: capture.kind }; lastKept = null; return "I'm listening. What would you like me to keep?"; }
      return keepWords(capture.words, capture.kind, heard, presenting);
    }
    const readBack = KEPT.parseReadBack(text);
    if (readBack) {
      lastKept = null;
      if (presenting) return PRESENTING_NOT_HERE;
      let listing;
      try { listing = kept ? kept.list() : { status: 'unreadable', items: [], unreadable: [] }; } catch { listing = { status: 'unreadable', items: [], unreadable: [] }; }
      return KEPT.readBack(listing, readBack.only);
    }
    return null;
  }

  // ---- R2: the place-keeper, "take me back" -----------------------------------
  // Holding a place asks one thing next ("what were you about to do next?").
  // The answer is taken only if it is plainly an answer: a question, another
  // capture, read-back, hold or take-me-back is handled as itself instead.
  let pendingNext = false;

  function readPlaces() {
    if (!places) return { status: 'unreadable', doc: null };
    try { return places.read(); } catch { return { status: 'unreadable', doc: null }; }
  }

  function placeReply(text, presenting) {
    const hold = PLACE.parseHold(text);
    const back = hold ? null : PLACE.parseBack(text);
    if (pendingNext) {
      pendingNext = false;
      const isAnswer = !hold && !back && !/\?\s*$/.test(text) && !KEPT.parseCapture(text) && !KEPT.parseReadBack(text);
      if (isAnswer) {
        const now = readPlaces();
        if (PLACE.isSkip(text)) {
          const nextKept = now.status === 'ok' && now.doc.foreground ? now.doc.foreground.next_intended : '';
          return nextKept ? `Okay. Your next step stays: "${nextKept.replace(/[.!?]+$/, '')}". Say "take me back" when you return.` : 'Okay, held without a next step. Say "take me back" when you return.';
        }
        if (now.status !== 'ok' || !now.doc.foreground) return PLACE.PLACE_FAILED;
        try {
          const doc = places.write({ ...now.doc, foreground: { ...now.doc.foreground, next_intended: PLACE.stripAddress(text).trim() } });
          return PLACE.noted(doc.foreground);
        } catch { return PLACE.PLACE_FAILED; }
      }
    }
    if (hold) {
      pendingCapture = null; lastKept = null;
      const place = PLACE.buildPlace({ words: hold.words, thread: hold.thread, history, now: clock() });
      if (!place) return PLACE.NOTHING_TO_HOLD;
      const now = readPlaces();
      if (now.status === 'unreadable') return places ? PLACE.PLACE_UNREADABLE : PLACE.PLACE_FAILED;
      let doc;
      try { doc = places.write(PLACE.hold(now.doc, place)); } catch { return PLACE.PLACE_FAILED; }
      // While presenting, nothing about the place is said to the room, and no question is asked.
      if (presenting) return 'Held your place.';
      pendingNext = true;
      return PLACE.held(doc.foreground);
    }
    if (back) {
      const now = readPlaces();
      // A named thread counts only if a held place matches it; otherwise the
      // words are ordinary conversation ("take me back to 2019").
      let index = -1;
      if (back.to) {
        if (now.status !== 'ok') return null;
        const found = PLACE.findPlace(now.doc, back.to);
        if (found === null) return null;
        index = found;
      }
      pendingCapture = null; lastKept = null;
      if (presenting) return PRESENTING_NOT_HERE;
      if (now.status === 'unreadable') return places ? PLACE.PLACE_UNREADABLE.replace(' Nothing new is held.', '') : PLACE.NOTHING_HELD;
      let doc = now.doc;
      if (!doc || !doc.foreground) return PLACE.NOTHING_HELD;
      if (index >= 0) {
        try { doc = places.write(PLACE.bringForward(doc, index)); } catch { doc = { ...doc, foreground: doc.paused[index], paused: doc.paused.filter((_, i) => i !== index) }; }
      }
      return PLACE.takeBack(doc.foreground, doc.paused.length);
    }
    return null;
  }

  // Shown, saved with the conversation and spoken like any reply, but never
  // added to what the model sees (invariant 4: kept items are not sent wholesale).
  function answerHere(text, heard, answer, began) {
    addTurn({ who: 'kelly', text, heard });
    const reply = SHAPE.validateReply({ answer, options: [], brief: null, decision: null });
    addTurn({ who: 'jarvis', reply, brief_id: null, opened: false, decision_id: null, decision_words: '', recorded: false });
    gate.endThinking();
    note = null;
    persist();
    publish();
    const willSpeak = began.generation === gate.generation;
    if (willSpeak) speak(reply, began.generation).catch(() => { note = 'George\'s voice failed for this reply.'; publish(); });
    return { ok: true, reply, brief_id: null, spoken: willSpeak ? 'starting' : 'stopped', kept: true };
  }

  const sameWords = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  // The decision part of a kept line: "date · <decision> (JARVIS's wording…".
  const keptPart = (line) => {
    const m = /·\s(.*?)\s\((?:JARVIS's wording|JARVIS's note|Kelly[:,])/.exec(line);
    return m ? m[1] : line;
  };

  // A light backstop for "Revises the earlier decision (…):" (review of
  // #2595, B4). Only when JARVIS marked the decision a revision: the kept line
  // it names is looked for, newest first, and its date returned only when the
  // whole decision matches word for word. Otherwise 'unknown'; the subject is
  // never guessed.
  function revisionOf(decision) {
    const m = /^\s*Revises the earlier decision\s*\(([^)]*)\)\s*:/i.exec(String(decision || ''));
    if (!m) return '';
    const q = sameWords(m[1]);
    if (q.length < 8) return 'unknown';
    let kept = [];
    try { kept = shared ? shared.read().decisions : []; } catch { kept = []; }
    for (const line of [...kept].reverse()) {
      const part = sameWords(keptPart(line));
      if (part === q) {   // the whole decision, word for word: no near matches
        const d = /^(\d{4}-\d{2}-\d{2})\s·/.exec(line);
        return d ? d[1] : 'unknown';
      }
    }
    return 'unknown';
  }

  // Offered once: a decision is not offered again while it is still the latest
  // one offered here or the latest one kept. Going back to an earlier decision
  // (A, then B, then A again) is a real change of mind and is offered again
  // (review of #2595: "Continuity must remain open to correction").
  function alreadyOffered(decision) {
    const d = sameWords(decision);
    if (!d) return true;
    const lastOffered = [...turns].reverse().find((t) => t.decision_id && t.reply);
    if (lastOffered && sameWords(lastOffered.reply.decision) === d) return true;
    let kept = [];
    try { kept = shared ? shared.read().decisions : []; } catch { kept = []; }
    const line = kept[kept.length - 1];
    if (!line) return false;
    return sameWords(keptPart(line)) === d;
  }

  // "Record this": Kelly's click is the only thing that writes a decision down.
  // The renderer names a decision id MAIN issued; MAIN finds the reply it came
  // with and writes that, with Kelly's own words from that turn.
  function recordDecision(req) {
    const id = req && typeof req === 'object' ? req.decision_id : null;
    if (typeof id !== 'string' || !/^d\d+-[a-z0-9]+$/.test(id)) return { ok: false, reason: 'That decision is no longer available.' };
    const turn = turns.find((t) => t.decision_id === id && t.reply && t.reply.decision);
    if (!turn) return { ok: false, reason: 'That decision is no longer available.' };
    if (turn.recorded) return { ok: true, already: true };
    if (!shared) return { ok: false, reason: 'There is nowhere to write it down on this Mac.' };
    let r;
    try { r = shared.appendDecision(turn.reply.decision, turn.decision_words, undefined, revisionOf(turn.reply.decision)); } catch {
      return { ok: false, reason: 'That decision could not be written down on this Mac.' };
    }
    if (!r) return { ok: false, reason: 'That decision is empty.' };
    turns = turns.map((t) => (t.decision_id === id ? { ...t, recorded: true } : t));
    persist();
    return { ok: true, duplicate: r.duplicate };
  }

  // The shared list and decisions, added to the standing as data. Every line
  // is cleaned and its angle brackets neutralised, so nothing in the list can
  // close the standing block or pose as Kelly (review of #2595).
  function withSharedWork(standing) {
    if (!shared) return standing;
    let w;
    try { w = shared.read(); } catch { w = null; }
    const parts = [String(standing || '')];
    const say = (status, list, empty) => {
      if (status === 'unreadable') return '(COULD NOT BE READ just now. Say plainly that you cannot see it; never say nothing is happening.)';
      if (status === 'missing') return '(no list kept yet)';
      return list.length ? list.map((x) => `- ${forPrompt(x)}`).join('\n') : empty;
    };
    if (!w) w = { now: [], decisions: [], status: { now: 'unreadable', decisions: 'unreadable' } };
    const cutNote = (c) => (c ? '\n(The file is longer than JARVIS Desktop reads; say so if asked about anything not listed.)' : '');
    parts.push(`Work in progress, kept by JARVIS in Claude Code (the whole list${w.updated ? `, last updated ${w.updated}` : ''}):\n${say(w.status?.now, w.now, '(nothing listed)')}${cutNote(w.cut?.now)}`);
    // Every kept decision, newest last. Lines marked NOT YET RECORDED were
    // heard in conversation; the others were recorded by JARVIS in Claude
    // Code. Either way Kelly has decided them: never ask again (Stage 1).
    parts.push(`Decisions Kelly has already made (the decisions record, newest last; a line marked NOT YET RECORDED is not yet in the project record). Never ask Kelly to make any of these again, and never offer them as options; cite the decision instead, unless something has materially changed, and then say what changed:\n${say(w.status?.decisions, w.decisions, '(none)')}${cutNote(w.cut?.decisions)}`);
    parts.push(`Today is ${new Date().toISOString().slice(0, 10)}. When the project record above and the work list disagree, the work list's dated "standing as of" lines are usually newer: use the newest, and always say the date of what you are relying on. Never present older information as current.`);
    return parts.filter(Boolean).join('\n\n');
  }

  // Selective recall: only the few kept things that relate to what Kelly just
  // said, chosen on this Mac, added as quoted data to this one turn's standing
  // (never while presenting). Never stored in the model's history.
  function withRecall(standing, text) {
    let items = [];
    let unreadable = false;
    let partial = 0;
    if (kept) {
      try {
        const l = kept.list();
        if (l.status === 'unreadable') unreadable = true;
        else { items = l.items; partial += (l.unreadable || []).length + (l.cut ? 1 : 0); }
      } catch { unreadable = true; }
    }
    const now = places ? readPlaces() : { status: 'missing', doc: null };
    if (now.status === 'unreadable') partial += 1;
    const parts = [String(standing || ''), RECALL.block(text, { items, places: now.status === 'ok' ? now.doc : null, unreadable, partial }, forPrompt)];
    if (keepOffer) {
      const what = keepOffer.side === 'theirs' ? 'something someone owes Kelly' : keepOffer.side === 'decision' ? 'a decision Kelly has still to make' : 'something Kelly means to do';
      parts.push(`The app noticed that what Kelly just said may be ${what}. It is NOT kept: talking about something never makes it a responsibility. If, and only if, it helps, end with one short question such as "Do you want me to keep that as a commitment?"; Kelly keeps it by saying "keep it". Never say it is kept.`);
    }
    return parts.filter(Boolean).join('\n\n');
  }

  // What JARVIS may draw on while Kelly presents: only the work-list items
  // with nothing private in them, and an instruction to keep to that.
  function presentingStanding() {
    let w;
    try { w = shared ? shared.read() : null; } catch { w = null; }
    const clean = w && Array.isArray(w.now) ? w.now.filter((x) => !PRIVACY.isPrivate(x)) : [];
    return [
      'PRESENTATION MODE: Kelly is showing JARVIS to the team right now. Speak to the room warmly and briefly about the work and where each project stands. Mention nothing private: no security or safety matters, no members, testers or named people outside the team, no access or accounts, no credentials, machines, hosts or servers, no money, nothing marked private, and no engineering detail such as links, issue or pull request numbers or commit hashes. Offer no decisions or options. If asked about any of that, say you will keep it for when you are not presenting.',
      `Work that may be spoken about:\n${clean.length ? clean.map((x) => `- ${forPrompt(x)}`).join('\n') : '(nothing to show)'}`,
    ].join('\n\n');
  }

  function work() {
    const unread = { now: [], decisions: [], items: [], status: { now: 'unreadable', decisions: 'unreadable' } };
    if (!shared) return unread;
    if (watchOpts && !watcher) watchWork(watchOpts);
    let w;
    try { w = shared.read(); } catch { return unread; }
    // The screen is told which items Resolve may hand over, decided here by
    // the same rule resolveItem applies; the full text stays in MAIN.
    return { ...w, items: w.items.map((it) => ({ id: it.id, text: it.text, resolvable: it.whole !== false && SHAPE.isResolvable(it.raw) })) };
  }

  function briefUrl(brief) {
    return `${CLAUDE_CODE_NEW}?q=${encodeURIComponent(SHAPE.briefMarkdown(brief))}`;
  }

  // V-1: open the main-composed brief in a new Claude Code session box. The
  // renderer names a brief id only; it cannot supply text or a URL.
  async function openBrief(req) {
    const id = req && typeof req === 'object' ? req.brief_id : null;
    const brief = typeof id === 'string' ? briefs.get(id) : null;
    if (!brief) return { ok: false, reason: 'That brief is no longer available. Ask JARVIS again.' };
    const url = briefUrl(brief);
    if (!url.startsWith(`${CLAUDE_CODE_NEW}?q=`)) return { ok: false, reason: 'Refused.' };
    await openExternal(url);
    turns = turns.map((t) => (t.brief_id === id ? { ...t, opened: true } : t));
    persist();
    try { if (briefLibrary) { briefLibrary.markOpened(id); if (!briefLibrary.saved) libraryNote(); } } catch { /* the Library never blocks opening */ }
    return { ok: true, markdown: SHAPE.briefMarkdown(brief) };
  }

  // The Library, newest first, each brief with its place on the work list.
  // Read only: the work list is read here, never written, and nothing in the
  // result can open or send a brief.
  function library() {
    if (!briefLibrary) return { ok: true, entries: [], work_list: 'unreadable', list_may_be_cut: false, saved: true, set_aside_at: null };
    let w = null;
    try { w = shared ? shared.read() : null; } catch { w = null; }
    return briefLibrary.list(w);
  }

  // Resolve: hand one work-list item to JARVIS in Claude Code. The renderer
  // names an item id only; MAIN finds the item in the shared list and composes
  // the text. Kelly presses Send in Claude Code (V-1).
  async function resolveItem(req) {
    const id = req && typeof req === 'object' ? req.item_id : null;
    const item = shared ? shared.findItem(id) : null;
    if (!item) return { ok: false, reason: 'That item has changed or is no longer on the list.' };
    // Only work not yet started can be handed over: ready, needs you, or no
    // state at all. Anything else (running, in review, blocked, …) is refused.
    if (item.whole === false || !SHAPE.isResolvable(item.raw)) {
      return { ok: false, reason: 'That work has already started or is not ready, so it was not handed over.' };
    }
    const url = `${CLAUDE_CODE_NEW}?q=${encodeURIComponent(SHAPE.resolveMarkdown(item.raw))}`;
    await openExternal(url);
    return { ok: true };
  }

  function forget() {
    epoch += 1;
    history = [];
    turns = [];
    briefs.clear();
    briefSeq = 0;
    pendingCapture = null;
    pendingNext = false;
    pendingClose = null; commitCtx = null; lastClosed = null;
    noticed = null; keepOffer = null; pendingDelete = null; deleteChoices = null;
    lastKept = null;   // what was kept stays kept: Start over never reaches it (nor the held place)
    if (store) { try { store.clear(); } catch { /* nothing to clear */ } }
    return publish();
  }

  // Window closing / app quitting: nothing keeps speaking or listening.
  // Live work list (founder, 2026-12-06: "yes add"): when the shared folder
  // changes, MAIN re-reads it through the same checked path and pushes it out
  // on the existing one-way state channel. The renderer gains no new verb.
  // The window's focus refresh stays as a fallback for a missed event.
  let watcher = null;
  let watchTimer = null;
  let watchOpts = null;   // set once MAIN asks to watch; a later read retries if the folder was missing
  function watchWork(opts = {}) {
    watchOpts = opts;
    if (!shared || watcher) return false;
    const watch = opts.watch || require('node:fs').watch;
    const delay = opts.delay ?? 300;
    try {
      watcher = watch(shared.dir, { persistent: false }, () => {
        // Debounced, but a file changed without pause still shows within a
        // few beats: the first change in a burst sets the deadline.
        if (watchTimer) return;
        watchTimer = setTimeout(() => { watchTimer = null; emit({ ...state(), work: work() }); }, delay);
      });
      if (watcher && typeof watcher.on === 'function') watcher.on('error', () => { stopWatching(); });
      if (opts.late) emit({ ...state(), work: work() });   // attached after the folder appeared: show it now
      return true;
    } catch {
      // No folder yet: look again shortly, so the list goes live as soon as
      // JARVIS in Claude Code creates it. The focus refresh still works.
      watcher = null;
      if (!retryTimer && watchOpts) {
        retryTimer = setTimeout(() => { retryTimer = null; if (watchOpts && !watcher) watchWork({ ...watchOpts, late: true }); }, opts.retry ?? 5000);
        if (retryTimer && typeof retryTimer.unref === 'function') retryTimer.unref();
      }
      return false;
    }
  }
  let retryTimer = null;
  function stopWatching() {
    if (retryTimer) { clearTimeout(retryTimer); retryTimer = null; }
    if (watchTimer) { clearTimeout(watchTimer); watchTimer = null; }
    if (watcher) { try { watcher.close(); } catch { /* ignore */ } watcher = null; }
  }

  function shutdown() {
    gate.requestStop();
    watchOpts = null;   // no late read restarts the watcher after shutdown
    stopWatching();
    if (child) { try { child.kill('SIGKILL'); } catch { /* ignore */ } }
  }

  return { state, availability, listenBegin, listenEnd, listenCancel, ask, stop, openBrief, forget, conversation, work, library, resolveItem, recordDecision, watchWork,
    // Stopping from outside is final: no later read restarts the watcher.
    stopWatching: () => { watchOpts = null; stopWatching(); },
    shutdown, briefUrl, gate };
}

module.exports = { createTalkController, CLAUDE_CODE_NEW, MAX_TEXT, presentingHelp, PRESENTING_HELP, PRESENTING_WITHHELD, PRESENTING_NOT_HERE };
